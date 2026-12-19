// เทสต์หน้าจอ (เปิดเบราว์เซอร์จริง) — รันด้วย  npm run test:e2e
//   ติดตั้งครั้งแรก:  npm install   แล้ว   npx playwright-core install chromium
//   ใช้ Chromium ที่มีอยู่แล้วได้:  CHROMIUM_PATH=/path/to/chrome npm run test:e2e
//   ทดสอบไฟล์เดียวใน dist แทน:     E2E_TARGET=dist npm run test:e2e
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const { createMockProxy } = require('../tools/mock-proxy.js');
let chromium, axeSource = null;
try { chromium = require('playwright-core').chromium; } catch (e) { /* ไม่มีแพ็กเกจ */ }
try { axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); } catch (e) { /* ไม่มี axe */ }

const target = process.env.E2E_TARGET === 'dist' ? path.join(__dirname, '..', 'dist', 'index.html') : path.join(__dirname, '..', 'index.html');
const URL = 'file://' + target;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stockval-e2e-'));
let browser = null, skipReason = null;

test.before(async () => {
  if (!chromium) { skipReason = 'ไม่ได้ติดตั้ง playwright-core (รัน npm install)'; return; }
  if (!fs.existsSync(target)) { skipReason = 'ไม่พบ ' + target + ' (รัน node build.js ก่อน)'; return; }
  try { browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined }); }
  catch (e) { skipReason = 'เปิด Chromium ไม่ได้: ' + String(e.message).split('\n')[0]; }
});
test.after(async () => { if (browser) await browser.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

// เปิดหน้าใหม่ทุกครั้ง (ที่เก็บข้อมูลว่างเปล่า) และเก็บ error ของหน้า
async function open(t, opts) {
  if (skipReason) { t.skip(skipReason); return null; }
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true }, opts || {}));
  const pg = await ctx.newPage();
  pg.errors = []; pg.requests = [];
  pg.on('pageerror', e => pg.errors.push(String(e)));
  pg.on('request', r => pg.requests.push(r.url()));
  await pg.goto(URL);
  pg.ctx = ctx;
  return pg;
}
// รอให้หน้านิ่งก่อนตรวจ: ปุ่มค้นหาไม่ถูกล็อก + เฟรมวาดเสร็จ 2 รอบ + หน่วงขั้นต่ำ (กันเทสต์สะดุดตอนเครื่องช้า)
const settle = async (pg, ms) => {
  await pg.waitForFunction(() => { const b = document.getElementById('fetchPriceBtn'); return !b || !b.disabled; });
  await pg.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  await pg.waitForTimeout(ms || 60);
};
const fill = async (pg, id, v) => { await pg.fill('#' + id, String(v)); await pg.dispatchEvent('#' + id, 'input'); };
const search = async (pg, sym) => { await pg.fill('#symbolInput', sym); await pg.click('#fetchPriceBtn'); await settle(pg, 450); };
const addTx = async (pg, type, date, sym, o, cur) => {
  await pg.selectOption('#pfType', type); await pg.fill('#pfDate', date); await pg.fill('#pfSymbol', sym); await pg.dispatchEvent('#pfSymbol', 'change');
  if (cur) await pg.selectOption('#pfCurrency', cur);
  for (const [k, v] of Object.entries(o || {})) await pg.fill('#' + k, String(v));
  await pg.click('#pfForm button[type=submit]'); await settle(pg, 90);
};
const text = (pg, sel) => pg.innerText(sel);
const visible = (pg, sel) => pg.isVisible(sel);
const writeTmp = (name, content) => { const p = path.join(tmp, name); fs.writeFileSync(p, content); return p; };

// ------------------------------------------------------------------ พื้นฐาน
test('เปิดหน้าแล้วไม่มี error, ไม่ส่งคำขอออกนอกเครื่อง และฟอนต์ฝังในไฟล์โหลดได้', async (t) => {
  const pg = await open(t); if (!pg) return;
  await settle(pg, 500);
  const external = pg.requests.filter(u => !u.startsWith('file:') && !u.startsWith('data:'));
  assert.deepEqual(external, [], 'ต้องไม่มีคำขอออกนอกเครื่อง');
  assert.deepEqual(pg.errors, []);
  assert.ok(await pg.evaluate(() => document.fonts.check('16px "IBM Plex Sans Thai"', 'ก')), 'ฟอนต์ไทยต้องโหลดได้');
  await pg.ctx.close();
});

test('ค้นหุ้น PTT: แสดงราคาเหมาะสม สถานะ และราคาที่เริ่มน่าสนใจ ตรงกับสูตร', async (t) => {
  const pg = await open(t); if (!pg) return;
  await search(pg, 'PTT');
  assert.match(await text(pg, '#verdictText'), /ต่ำกว่าราคาเหมาะสมที่ประเมินได้ \d/);
  assert.match(await text(pg, '#heroHeadline'), /ราคาเหมาะสม 41\.87%/);
  assert.equal((await text(pg, '#buyBelowDisplay')).trim(), '54.10');
  assert.match(await text(pg, '#fundAgeNote'), /26 พ\.ย\. 2569/);
  assert.match(await text(pg, '#fundMeta'), /ข้อมูลตัวอย่างในไฟล์/);
  assert.deepEqual(pg.errors, []); await pg.ctx.close();
});

test('กรณีขอบ: บริษัทขาดทุน, Discount = 0, ค้นหุ้นไม่มีในคลังต้องล้างข้อมูลย้อนหลังของตัวก่อน', async (t) => {
  const pg = await open(t); if (!pg) return;
  await search(pg, 'PTT');
  await fill(pg, 'epsInput', -2);
  assert.match(await text(pg, '#verdictText'), /บริษัทขาดทุน/);
  await fill(pg, 'epsInput', 5.1); await fill(pg, 'discountNumber', 0);
  assert.match(await text(pg, '#verdictText'), /Discount Rate\) ต้องมากกว่า 0%/);
  assert.match(await text(pg, '#warnList'), /Discount Rate/);
  await fill(pg, 'discountNumber', 10);
  await search(pg, 'AAPL');
  await pg.click('#extraFold summary');
  for (let i = 0; i < 5; i++) await fill(pg, 'epsH' + i, [4.2, 5.6, 6.1, 6.1, 6.5][i]);
  await fill(pg, 'deInput', 3);
  assert.ok(await visible(pg, '#growthHint'));
  await search(pg, 'ZZZ');
  assert.equal(await pg.inputValue('#epsH0'), ''); assert.equal(await pg.inputValue('#deInput'), '');
  assert.ok(!(await visible(pg, '#growthHint'))); assert.ok(!(await visible(pg, '#strengthSection')));
  await pg.ctx.close();
});

test('โมเดลตามประเภท: ธนาคารมีแถว P/BV เทียบ ROE ติด ★ และสรุปช่วงราคา', async (t) => {
  const pg = await open(t); if (!pg) return;
  await search(pg, 'KBANK');
  assert.equal(await pg.inputValue('#sectorSelect'), 'bank');
  const rec = await pg.locator('#xcheckTable tr.is-rec').allInnerTexts();
  assert.ok(rec.some(r => r.includes('P/BV เทียบ ROE')), 'ต้องมีแถว P/BV เทียบ ROE ที่ติด ★');
  assert.match(await text(pg, '#xcheckSector'), /วิธีที่เหมาะกับกลุ่มธนาคาร/);
  assert.match(await text(pg, '#warnList'), /ไม่ใช่วิธีที่เหมาะที่สุดกับกลุ่มนี้/);
  await pg.ctx.close();
});

// ------------------------------------------------------------------ แท็บ + คีย์บอร์ด
test('แท็บ: ลูกศร Home End วนรอบ และ ARIA ตรงกับสถานะจริง', async (t) => {
  const pg = await open(t); if (!pg) return;
  const st = () => pg.evaluate(() => ({
    focus: document.activeElement.id,
    sel: [...document.querySelectorAll('[role=tab]')].filter(b => b.getAttribute('aria-selected') === 'true').map(b => b.id),
    tabindex: [...document.querySelectorAll('[role=tab]')].map(b => b.tabIndex).join(','),
    panels: [...document.querySelectorAll('.tab-content.active')].map(p => p.id)
  }));
  await pg.focus('#tabbtn-valuation');
  await pg.keyboard.press('ArrowRight');
  assert.deepEqual(await st(), { focus: 'tabbtn-projection', sel: ['tabbtn-projection'], tabindex: '-1,0,-1,-1,-1', panels: ['tab-projection'] });
  await pg.keyboard.press('End'); assert.equal((await st()).focus, 'tabbtn-guide');
  await pg.keyboard.press('ArrowRight'); assert.equal((await st()).focus, 'tabbtn-valuation');
  await pg.keyboard.press('ArrowLeft'); assert.equal((await st()).focus, 'tabbtn-guide');
  await pg.keyboard.press('Home'); assert.equal((await st()).focus, 'tabbtn-valuation');
  await pg.keyboard.press('Tab');
  assert.equal(await pg.evaluate(() => document.activeElement.getAttribute('aria-labelledby')), 'tabbtn-valuation', 'Tab ต้องข้ามไปที่แผงเนื้อหา');
  await pg.ctx.close();
});

// ------------------------------------------------------------------ ตารางเปรียบเทียบ + สำรองข้อมูล
test('ตารางเปรียบเทียบ: บันทึก เรียง ลบสองจังหวะ และส่งออก CSV', async (t) => {
  const pg = await open(t); if (!pg) return;
  for (const s of ['PTT', 'AAPL', 'KBANK']) { await search(pg, s); await pg.click('button[type=submit]'); await settle(pg, 80); }
  assert.equal(await pg.locator('#watchlistBody tr').count(), 3);
  await pg.click('th[data-sort=mos] .th-sort');
  const order = await pg.locator('#watchlistBody td.symbol-cell').allInnerTexts();
  assert.equal(order[0], 'AAPL', 'MOS ต่ำสุด (แพงที่สุด) ต้องมาก่อนเมื่อเรียงจากน้อยไปมาก');
  const del = pg.locator('#watchlistBody tr').first().locator('button.btn-danger-ghost');
  await del.click(); assert.equal(await pg.locator('#watchlistBody tr').count(), 3, 'กดครั้งแรกต้องยังไม่ลบ');
  await del.click(); assert.equal(await pg.locator('#watchlistBody tr').count(), 2);
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#exportCsvBtn')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  assert.ok(csv.startsWith('\uFEFF"ชื่อย่อหุ้น"')); assert.equal(csv.trim().split(/\r?\n/).length, 3);
  await pg.ctx.close();
});

test('เตือนสำรองข้อมูล: ขึ้นหลังบันทึก 5 ครั้ง หายเมื่อส่งออก และไฟล์สำรองรวมตารางเปรียบเทียบ+พอร์ต', async (t) => {
  const pg = await open(t); if (!pg) return;
  await search(pg, 'PTT');
  for (let i = 0; i < 4; i++) await pg.click('button[type=submit]');
  assert.ok(!(await visible(pg, '#backupBanner')), 'ยังไม่ครบ 5 ครั้ง');
  await pg.click('button[type=submit]');
  assert.ok(await visible(pg, '#backupBanner'));
  await pg.click('#tabbtn-portfolio'); await addTx(pg, 'buy', '2026-01-10', 'PTT', { pfQty: 10, pfPrice: 30 });
  await pg.click('#tabbtn-valuation');
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#backupNowBtn')]);
  const j = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  assert.equal(j.watchlist.length, 1); assert.equal(j.portfolio.tx.length, 1);
  assert.ok(!(await visible(pg, '#backupBanner')));
  // นำเข้าในเบราว์เซอร์ใหม่
  const p2 = await open(t); await p2.evaluate(() => { document.getElementById('dataSettings').open = true; });
  await p2.setInputFiles('#importDbFile', await dl.path()); await settle(p2, 350);
  assert.equal(await p2.locator('#watchlistBody tr').count(), 1);
  await p2.click('#tabbtn-portfolio'); assert.equal(await p2.locator('#pfTxTable tbody tr').count(), 1);
  await pg.ctx.close(); await p2.ctx.close();
});

// ------------------------------------------------------------------ พอร์ต
test('พอร์ต: DCA เศษหุ้น, ขายทั้งหมด, XIRR, แตกพาร์, แก้ไข และกันแก้จนขัดแย้ง', async (t) => {
  const pg = await open(t); if (!pg) return;
  await pg.click('#tabbtn-portfolio');
  // DCA 4 งวด
  await pg.selectOption('#pfType', 'dca'); await pg.fill('#pfSymbol', 'AAPL'); await pg.dispatchEvent('#pfSymbol', 'change');
  await pg.fill('#pfDate', '2026-01-05'); await pg.fill('#pfInvest', '100'); await pg.fill('#pfPrice', '190.25'); await pg.fill('#pfFee', '0.5');
  assert.match(await text(pg, '#pfDcaPreview'), /ได้ 0\.522996 หุ้น/);
  await pg.click('#pfForm button[type=submit]'); await settle(pg, 100);
  assert.equal(await pg.inputValue('#pfInvest'), '100', 'งวดต่อไปต้องคงเงินลงทุนไว้');
  assert.equal(await pg.inputValue('#pfDate'), '2026-02-05', 'วันที่เลื่อนไปเดือนถัดไป');
  for (const [d, p] of [['2026-02-05', 205.1], ['2026-03-05', 180], ['2026-04-05', 230.4]]) { await pg.fill('#pfDate', d); await pg.fill('#pfPrice', String(p)); await pg.click('#pfForm button[type=submit]'); await settle(pg, 80); }
  assert.match(await text(pg, '#pfHoldings tbody tr'), /DCA 4 งวด/);
  assert.match(await text(pg, '#pfSummary'), /\$400\.00/);
  // XIRR + ปรับราคา
  const row = pg.locator('#pfHoldings tbody tr', { hasText: 'AAPL' });
  await row.locator('input.pf-price-input').fill('250'); await row.locator('input.pf-price-input').dispatchEvent('change'); await settle(pg, 150);
  assert.match(await text(pg, '#pfSummary'), /ผลตอบแทนต่อปี \(XIRR\)/);
  assert.match(await text(pg, '#pfSummary'), /ถือไม่ถึง 1 ปี/);
  // แตกพาร์ 2:1 แล้วขายทั้งหมด
  await pg.selectOption('#pfType', 'split'); await pg.fill('#pfDate', '2026-05-01'); await pg.fill('#pfSymbol', 'AAPL'); await pg.dispatchEvent('#pfSymbol', 'input');
  await pg.fill('#pfRatioNew', '2'); await pg.fill('#pfRatioOld', '1');
  assert.match(await text(pg, '#pfSplitPreview'), /คูณ 2 เท่า/);
  await pg.click('#pfForm button[type=submit]'); await settle(pg, 100);
  await pg.selectOption('#pfType', 'sell'); await pg.fill('#pfDate', '2026-06-01'); await pg.fill('#pfSymbol', 'AAPL'); await pg.dispatchEvent('#pfSymbol', 'input');
  await pg.click('#pfSellAllBtn'); await pg.fill('#pfPrice', '130');
  await pg.click('#pfForm button[type=submit]'); await settle(pg, 100);
  assert.ok(!(await visible(pg, '#pfError')), 'ขายทั้งหมดต้องผ่าน ไม่ติดเศษทศนิยม');
  assert.match(await text(pg, '#pfHoldings tbody tr'), /ขายหมดแล้ว/);
  // แก้ไขรายการแรกให้เป็นจำนวนมากเกินจนขัดแย้ง ต้องถูกปฏิเสธ แต่แก้ที่ไม่ขัดแย้งต้องผ่าน
  const rows = pg.locator('#pfTxTable tbody tr');
  const find = async (needle) => { for (let i = 0; i < await rows.count(); i++) if ((await rows.nth(i).innerText()).includes(needle)) return rows.nth(i); };
  await (await find('5 ม.ค. 69')).locator('button:has-text("แก้ไข")').click();
  assert.ok(await visible(pg, '#pfEditBar')); assert.equal(await pg.inputValue('#pfType'), 'dca');
  await pg.fill('#pfInvest', '0.6'); await pg.click('#pfForm button[type=submit]'); await settle(pg, 100);
  assert.match(await text(pg, '#pfError'), /มากกว่าจำนวนที่ถืออยู่/, 'ลดจำนวนซื้อจนขายตามมาเกิน ต้องปฏิเสธ');
  assert.ok(await visible(pg, '#pfEditBar'));
  await pg.fill('#pfInvest', '1000'); await pg.click('#pfForm button[type=submit]'); await settle(pg, 100);
  assert.ok(!(await visible(pg, '#pfEditBar'))); assert.ok(!(await visible(pg, '#pfError')));
  assert.deepEqual(pg.errors, []); await pg.ctx.close();
});

test('พอร์ต: นำเข้า CSV ของโบรกเกอร์ (TIS-620, พ.ศ., ตัวคั่น ;) และส่งออก-นำเข้ากลับได้ผลเดิม', async (t) => {
  const pg = await open(t); if (!pg) return;
  await pg.click('#tabbtn-portfolio');
  const broker = 'วันที่ทำรายการ;หลักทรัพย์;ซื้อ/ขาย;จำนวน;ราคาเฉลี่ย;ค่าคอมมิชชั่น\n10/01/2569;PTT;ซื้อ;"1,000";35.50;50\n01/06/2569;PTT;ขาย;400;40;40\n';
  // เข้ารหัสเป็น TIS-620 / Windows-874 จริง (ไฟล์ภาษาไทยจาก Excel และโบรกเกอร์บางเจ้า)
  const tis = Buffer.from(Array.from(broker).map(ch => {
    const c = ch.codePointAt(0);
    if (c < 0x80) return c;
    if (c >= 0x0E01 && c <= 0x0E3A) return c - 0x0E01 + 0xA1;
    if (c >= 0x0E3F && c <= 0x0E5B) return c - 0x0E3F + 0xDF;
    return 0x3F;
  }));
  await pg.setInputFiles('#pfImportFile', writeTmp('broker.csv', tis)); await settle(pg, 250);
  assert.match(await text(pg, '#pfImportBox'), /พร้อมนำเข้า 2 รายการ/);
  await pg.click('#pfImportBox button:has-text("นำเข้า")'); await settle(pg, 200);
  const before = await text(pg, '#pfHoldings tbody tr');
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#pfExportTxBtn')]);
  const p2 = await open(t); await p2.click('#tabbtn-portfolio');
  await p2.setInputFiles('#pfImportFile', await dl.path()); await settle(p2, 250);
  await p2.click('#pfImportBox button:has-text("นำเข้า")'); await settle(p2, 200);
  assert.equal(await text(p2, '#pfHoldings tbody tr'), before);
  await pg.ctx.close(); await p2.ctx.close();
});

test('ความปลอดภัย: ข้อมูลโจมตีในไฟล์นำเข้าไม่ถูกรันเป็นโค้ด', async (t) => {
  const pg = await open(t); if (!pg) return;
  const evil = { app: 'stockval', version: 1, stocks: { EVIL: { symbol: 'EVIL', name: '<img src=x onerror=window.__xss=1>', price: 10, eps: 1, bvps: 5, dps: 0.5, growth: 5, discount: 10 } },
    watchlist: [{ symbol: '<img src=x onerror=window.__xss=2>', price: 1, fairValue: 2, statusText: '<img src=x onerror=window.__xss=3>' }],
    portfolio: { tx: [{ id: 'x', date: '2026-01-01', symbol: '<b>X</b>', type: 'buy', qty: 1, price: 1, note: '<img src=x onerror=window.__xss=4>' }] } };
  await pg.evaluate(() => { document.getElementById('dataSettings').open = true; });
  await pg.setInputFiles('#importDbFile', writeTmp('evil.json', JSON.stringify(evil))); await settle(pg, 350);
  await search(pg, 'EVIL'); await pg.click('#tabbtn-portfolio'); await settle(pg, 200);
  assert.equal(await pg.evaluate(() => window.__xss), undefined);
  assert.equal(await pg.evaluate(() => document.querySelectorAll('img[src="x"]').length), 0);
  await pg.ctx.close();
});

test('ที่เก็บข้อมูลของเบราว์เซอร์ถูกบล็อก: ยังใช้งานได้ไม่มี error', async (t) => {
  if (skipReason) return t.skip(skipReason);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await ctx.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } }); });
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.goto(URL); await search(pg, 'PTT'); await pg.click('button[type=submit]');
  await pg.click('#tabbtn-portfolio'); await addTx(pg, 'buy', '2026-01-10', 'PTT', { pfQty: 5, pfPrice: 30 });
  assert.equal(await pg.locator('#pfTxTable tbody tr').count(), 1); assert.deepEqual(errs, []); await ctx.close();
});

// ------------------------------------------------------------------ Proxy ราคาสด/งบ (ใช้ตัวจำลองตาม docs/PROXY.md)
const setProxy = async (pg, url) => {
  await pg.evaluate(() => { document.getElementById('dataSettings').open = true; });
  await pg.fill('#proxyUrlInput', url); await pg.click('#saveProxyBtn'); await settle(pg, 100);
};

test('Proxy: ปุ่มทดสอบ ราคาสด และงบจาก API ทำงานตามข้อกำหนด', async (t) => {
  const pg = await open(t); if (!pg) return;
  const mock = await createMockProxy();
  try {
    await setProxy(pg, mock.url);
    await pg.click('#testProxyBtn');
    await pg.waitForFunction(() => /เชื่อมต่อสำเร็จ/.test(document.getElementById('toastTitle').textContent));
    assert.match(await text(pg, '#toastMessage'), /AAPL ราคา 250\.5/);
    await search(pg, 'AAPL');
    await pg.waitForFunction(() => document.getElementById('priceInput').value === '250.5');
    assert.equal(await pg.inputValue('#epsInput'), '6.9', 'EPS ต้องมาจากงบของ Proxy');
    assert.equal(await pg.inputValue('#bvpsInput'), '4.2');
    assert.match(await text(pg, '#fundMeta'), /Finnhub/);
    assert.ok(!/ไม่ใช่ราคาสด/.test(await text(pg, '#priceMeta')), 'ราคาต้องเป็นราคาสด ไม่ใช่ราคาจากคลัง');
    const paths = mock.log.map(r => r.path);
    assert.ok(paths.includes('/health') && paths.includes('/quote') && paths.includes('/fundamentals'));
    assert.ok(mock.log.some(r => r.path === '/quote' && r.symbols === 'AAPL'), 'หุ้นสหรัฐส่งชื่อปกติ');
    await search(pg, 'PTT');
    assert.ok(mock.log.some(r => r.path === '/quote' && r.symbols === 'PTT.BK'), 'หุ้นไทยต้องต่อท้าย .BK');
    assert.equal(await pg.inputValue('#priceInput'), '38.25');
    assert.deepEqual(pg.errors, []);
  } finally { await mock.close(); await pg.ctx.close(); }
});

test('Proxy: ตอบ 403 พร้อม CORS ปกติ แอพต้องบอกว่า Worker ปฏิเสธและอธิบายวิธีแก้', async (t) => {
  const pg = await open(t); if (!pg) return;
  const mock = await createMockProxy({ reject403: true });
  try {
    await setProxy(pg, mock.url);
    await pg.click('#testProxyBtn');
    await pg.waitForFunction(() => /เชื่อมต่อไม่สำเร็จ/.test(document.getElementById('toastTitle').textContent));
    assert.match(await text(pg, '#toastMessage'), /Worker ปฏิเสธคำขอ \(403\) ค่า ALLOWED_ORIGIN ไม่ตรงกับหน้านี้ \(หน้านี้ส่ง Origin: null \(เปิดไฟล์จากเครื่องโดยตรง\)\)/);
  } finally { await pg.ctx.close(); await mock.close(); }
});

test('Proxy: ALLOWED_ORIGIN ไม่ตรง (เบราว์เซอร์บล็อกเป็น CORS) แอพต้องอธิบายสาเหตุ และ Proxy ล่มต้องไม่ค้าง', async (t) => {
  const pg = await open(t); if (!pg) return;
  const mock = await createMockProxy({ allowedOrigin: 'https://example.com' });
  try {
    await setProxy(pg, mock.url);
    await pg.click('#testProxyBtn');
    await pg.waitForFunction(() => /เชื่อมต่อไม่สำเร็จ/.test(document.getElementById('toastTitle').textContent));
    assert.match(await text(pg, '#toastMessage'), /ALLOWED_ORIGIN ไม่ตรงกับหน้านี้ \(หน้านี้ส่ง Origin: null/);
  } finally { await mock.close(); }
  await setProxy(pg, mock.url);                     // เซิร์ฟเวอร์ปิดแล้ว = Proxy ล่ม
  await search(pg, 'PTT');
  await pg.waitForFunction(() => !document.getElementById('fetchPriceBtn').disabled, null, { timeout: 15000 });
  assert.equal(await pg.inputValue('#priceInput'), '37', 'ใช้ราคาจากคลังเมื่อ Proxy ล่ม');
  assert.match(await text(pg, '#priceMeta'), /ไม่ใช่ราคาสด/);
  await pg.ctx.close();
});

test('Proxy: งบที่ดึงไม่ได้ ต้องบอกรหัสสาเหตุเป็นภาษาไทย และราคาสดยังใช้ได้', async (t) => {
  const pg = await open(t); if (!pg) return;
  const mock = await createMockProxy({ errors: { 'AAPL': 'rate' } });
  try {
    await setProxy(pg, mock.url);
    await search(pg, 'AAPL');
    await pg.waitForFunction(() => document.getElementById('priceInput').value === '250.5');
    assert.match(await text(pg, '#fundMeta'), /เรียก Finnhub ถี่เกินกำหนด/);
  } finally { await mock.close(); await pg.ctx.close(); }
});

test('Proxy: ค้นหุ้นสองตัวติดกัน คำตอบที่ช้ากว่าต้องไม่ทับตัวหลัง (race)', async (t) => {
  const pg = await open(t); if (!pg) return;
  const mock = await createMockProxy({
    quotes: { AAA: { price: 111, currency: 'USD', time: 1797300000 }, BBB: { price: 222, currency: 'USD', time: 1797300000 } },
    fundamentals: {}, delays: { AAA: 1200 } });
  try {
    await setProxy(pg, mock.url);
    // ปุ่มค้นหาถูกล็อกระหว่างค้น แต่กด Enter ในช่องชื่อหุ้นได้ จึงเกิดคำขอซ้อนกันได้จริง
    await pg.fill('#symbolInput', 'AAA'); await pg.press('#symbolInput', 'Enter');
    await pg.fill('#symbolInput', 'BBB'); await pg.press('#symbolInput', 'Enter');
    await pg.waitForFunction(() => document.getElementById('priceInput').value === '222');
    await pg.waitForTimeout(2800);                       // รอให้คำตอบที่ช้าของ AAA มาถึง
    assert.ok(mock.log.some(r => r.symbols && r.symbols.includes('AAA')), 'ต้องมีคำขอของ AAA จริง');
    assert.equal(await pg.inputValue('#symbolInput'), 'BBB'); assert.equal(await pg.inputValue('#priceInput'), '222', 'คำตอบช้าของ AAA ต้องไม่ทับ');
  } finally { await pg.ctx.close(); await mock.close(); }
});

test('Proxy: อัปเดตราคาทั้งหมดในตารางเปรียบเทียบ และอัปเดตราคาสดในพอร์ต', async (t) => {
  const pg = await open(t); if (!pg) return;
  const mock = await createMockProxy();
  try {
    for (const s of ['PTT', 'AAPL']) { await search(pg, s); await pg.click('button[type=submit]'); await settle(pg, 80); }
    await pg.click('#tabbtn-portfolio');
    await addTx(pg, 'buy', '2026-01-10', 'PTT', { pfQty: 100, pfPrice: 30 });
    await addTx(pg, 'buy', '2026-01-10', 'AAPL', { pfQty: 2, pfPrice: 200 }, 'USD');
    await pg.click('#tabbtn-valuation');
    await setProxy(pg, mock.url);
    await pg.click('#refreshAllBtn');
    await pg.waitForFunction(() => { const t = document.getElementById('watchlistBody').textContent; return t.includes('฿38.25') && t.includes('$250.50'); });
    const rows = await pg.locator('#watchlistBody tr').allInnerTexts();
    assert.ok(rows.some(r => r.includes('PTT') && r.includes('฿38.25')), 'PTT ต้องได้ราคาใหม่');
    assert.ok(rows.some(r => r.includes('AAPL') && r.includes('$250.50')), 'AAPL ต้องได้ราคาใหม่');
    await pg.click('#tabbtn-portfolio'); await pg.click('#pfRefreshBtn');
    await pg.waitForFunction(() => [...document.querySelectorAll('.pf-price-input')].map(e => e.value).sort().join(',') === '250.5,38.25');
    const prices = await pg.locator('.pf-price-input').evaluateAll(els => els.map(e => e.value).sort());
    assert.deepEqual(prices, ['250.5', '38.25']);
    assert.match(await text(pg, '#pfHoldings'), /ราคาสด/);
    assert.deepEqual(pg.errors, []);
  } finally { await mock.close(); await pg.ctx.close(); }
});

// ------------------------------------------------------------------ จอมือถือ + การเข้าถึง
test('จอมือถือ: ไม่มีเนื้อหาล้นแนวนอนในทุกแท็บ', async (t) => {
  const pg = await open(t, { viewport: { width: 390, height: 800 } }); if (!pg) return;
  await search(pg, 'KBANK');
  for (const tab of ['valuation', 'projection', 'dca', 'portfolio', 'guide']) {
    await pg.click('#tabbtn-' + tab); await settle(pg, 150);
    assert.equal(await pg.evaluate(() => document.documentElement.scrollWidth), 390, 'แท็บ ' + tab + ' ล้นจอ');
  }
  await pg.ctx.close();
});

for (const scheme of ['light', 'dark']) {
  test('การเข้าถึง (axe-core WCAG 2.1 AA + best-practice) ไม่พบข้อผิดพลาดทุกแท็บ โหมด ' + scheme, async (t) => {
    if (!axeSource) return t.skip('ไม่ได้ติดตั้ง axe-core');
    const pg = await open(t, { colorScheme: scheme, reducedMotion: 'reduce' }); if (!pg) return;
    await pg.evaluate(axeSource);
    await search(pg, 'AAPL');
    await pg.evaluate(() => { document.getElementById('extraFold').open = true; document.getElementById('critFold').open = true; });
    for (let i = 0; i < 5; i++) await fill(pg, 'epsH' + i, [4.2, 5.6, 6.1, 6.1, 6.5][i]);
    await fill(pg, 'deInput', 3); await fill(pg, 'fcfInput', -1);
    for (let i = 0; i < 3; i++) await pg.click('button[type=submit]');
    const problems = [];
    const run = async (label) => {
      await settle(pg, 350);
      const r = await pg.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'] }));
      r.violations.forEach(v => problems.push(label + ': ' + v.id + ' (' + v.nodes.length + ') ' + v.nodes[0].target.join(' ')));
    };
    await run('valuation');
    for (const tab of ['projection', 'dca', 'guide']) { await pg.click('#tabbtn-' + tab); await settle(pg, 200); await run(tab); }
    await pg.click('#tabbtn-portfolio');
    await addTx(pg, 'buy', '2025-01-10', 'PTT', { pfQty: 1000, pfPrice: 30 });
    await addTx(pg, 'dca', '2025-06-10', 'AAPL', { pfInvest: 100, pfPrice: 190, pfFee: 0.5 }, 'USD');
    await addTx(pg, 'sell', '2026-02-10', 'PTT', { pfQty: 200, pfPrice: 38 });
    await run('portfolio');
    await pg.locator('#pfTxTable tbody tr button:has-text("แก้ไข")').first().click(); await settle(pg, 120);
    await run('portfolio (edit)');
    assert.deepEqual(problems, []); await pg.ctx.close();
  });
}
