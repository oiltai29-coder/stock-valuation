// เทสต์ส่วนคำนวณ: รันด้วย  node --test   (ต้องใช้ Node 18 ขึ้นไป ไม่ต้องติดตั้งแพ็กเกจเพิ่ม)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('./calc.js');

const close = (actual, expected, eps = 1e-6, msg) =>
  assert.ok(Math.abs(actual - expected) <= eps, (msg || '') + ' คาด ' + expected + ' ได้ ' + actual);
const CRIT = { mosCheap: 15, mosPricey: -10 };
const seq = (n) => { let x = 12345; return () => (x = (x * 1664525 + 1013904223) % 4294967296) / 4294967296; };  // สุ่มแบบกำหนดผลได้
let idn = 0;
const newId = () => 'id' + (++idn);

// =============================================================== พื้นฐาน
test('cleanNum / normSymbol', () => {
  assert.equal(C.cleanNum('12.5'), 12.5);
  assert.equal(C.cleanNum(''), null);
  assert.equal(C.cleanNum('abc'), null);
  assert.equal(C.cleanNum(null), null);
  assert.equal(C.cleanNum(-3), -3);
  assert.equal(C.normSymbol('  ptt '), 'PTT');
  assert.equal(C.normSymbol('brk-b'), 'BRK-B');
  assert.equal(C.normSymbol('a<b>c$'), 'ABC');
  assert.equal(C.normSymbol(undefined), '');
});

// =============================================================== ราคาเหมาะสม
test('fairValueFor: กำไรคงที่ ผลลัพธ์ต้องเท่ากับ EPS ÷ ผลตอบแทนที่ต้องการ (perpetuity)', () => {
  // g=0, r=10% → ผลรวมคิดลด 5 ปี + มูลค่าปลายทาง 10 เท่า = 100 พอดี
  close(C.fairValueFor(10, 0, 10), 100, 1e-9);
});

test('fairValueFor: ค่าที่คำนวณมือ (PTT ตัวอย่าง EPS 5.1, g=5, r=10)', () => {
  // คิดทีละปี: EPS_t = 5.1×1.05^t ; PV = EPS_t / 1.1^t ; มูลค่าปลายทาง = EPS_5 × (1/0.1 × 1.025 = 10.25)
  let pv = 0, e = 5.1;
  for (let t = 1; t <= 5; t++) { e *= 1.05; pv += e / Math.pow(1.1, t); }
  const expected = pv + (e * 10.25) / Math.pow(1.1, 5);
  close(C.fairValueFor(5.1, 5, 10), expected, 1e-9);
  close(C.fairValueFor(5.1, 5, 10), 63.6528, 1e-3);   // ตรงกับค่าที่แอพแสดงจริง
});

test('fairValueFor: ตัวคูณปลายทางถูกบีบอยู่ระหว่าง 8–25 เท่า', () => {
  const annuity = (r) => (1 - Math.pow(1 + r, -5)) / r;
  // r สูง (ตัวคูณดิบ 2 เท่า) → ใช้ 8 เท่า
  close(C.fairValueFor(1, 0, 50), annuity(0.5) + 8 / Math.pow(1.5, 5), 1e-9);
  // r ต่ำ (ตัวคูณดิบ 50 เท่า) → ใช้ 25 เท่า
  close(C.fairValueFor(1, 0, 2), annuity(0.02) + 25 / Math.pow(1.02, 5), 1e-9);
});

test('fairValueFor: สัดส่วนตรงกับ EPS และเป็นไปตามทิศทางที่ควรเป็น', () => {
  close(C.fairValueFor(10, 7, 9), 2 * C.fairValueFor(5, 7, 9), 1e-9);
  const rnd = seq();
  for (let i = 0; i < 200; i++) {
    const eps = 0.5 + rnd() * 20, g = rnd() * 25, r = 5 + rnd() * 15;
    assert.ok(C.fairValueFor(eps, g + 1, r) > C.fairValueFor(eps, g, r), 'โตเร็วขึ้นต้องมีมูลค่ามากขึ้น');
    assert.ok(C.fairValueFor(eps, g, r + 1) < C.fairValueFor(eps, g, r), 'ต้องการผลตอบแทนสูงขึ้นต้องมีมูลค่าน้อยลง');
    assert.ok(C.fairValueFor(eps, g, r) > 0);
  }
});

test('statusOfMos: ขอบเกณฑ์ (ค่าตั้งต้น 15% / −10%)', () => {
  assert.equal(C.statusOfMos(15, CRIT), 'undervalued');
  assert.equal(C.statusOfMos(14.999, CRIT), 'fair');
  assert.equal(C.statusOfMos(0, CRIT), 'fair');
  assert.equal(C.statusOfMos(-10, CRIT), 'fair');
  assert.equal(C.statusOfMos(-10.001, CRIT), 'overvalued');
  assert.equal(C.statusOfMos(40, { mosCheap: 40, mosPricey: -25 }), 'undervalued');
  assert.equal(C.statusOfMos(-20, { mosCheap: 40, mosPricey: -25 }), 'fair');
});

test('buyBelowOf', () => {
  close(C.buyBelowOf(100, 15), 85);
  close(C.buyBelowOf(63.6528, 30), 63.6528 * 0.7);
  assert.equal(C.buyBelowOf(null, 15), null);
  assert.equal(C.buyBelowOf(0, 15), null);
  assert.equal(C.buyBelowOf(-5, 15), null);
});

// =============================================================== อัตราส่วนหลัก
test('computeMetrics: กรณีปกติ', () => {
  const m = C.computeMetrics({ price: 37, eps: 5.1, bvps: 42.05, dps: 2, growth: 5, discount: 10, de: 0.8, fcf: 3 }, CRIT);
  close(m.pe, 37 / 5.1);
  close(m.pbv, 37 / 42.05);
  close(m.divYield, 2 / 37 * 100);
  close(m.roe, 5.1 / 42.05 * 100);
  close(m.peg, (37 / 5.1) / 5);
  close(m.fairValue, C.fairValueFor(5.1, 5, 10));
  close(m.mos, (m.fairValue - 37) / m.fairValue * 100);
  assert.equal(m.statusClass, 'undervalued');
  assert.equal(m.statusText, 'ต่ำกว่ามูลค่า');
  assert.equal(m.de, 0.8);
  assert.equal(m.fcf, 3);
});

test('computeMetrics: บริษัทขาดทุน (EPS ติดลบ) ต้องไม่ให้ราคาเหมาะสม', () => {
  const m = C.computeMetrics({ price: 50, eps: -2, bvps: 20, dps: 0, growth: 5, discount: 10, de: NaN, fcf: NaN }, CRIT);
  assert.equal(m.eps, -2);
  assert.equal(m.pe, null);
  assert.equal(m.peg, null);
  assert.equal(m.roe, null);
  assert.equal(m.fairValue, null);
  assert.equal(m.mos, null);
  assert.equal(m.statusClass, '');
  assert.equal(m.statusText, 'รอการกรอกข้อมูล');
  close(m.pbv, 2.5);
});

test('computeMetrics: ข้อมูลไม่ครบ / ค่าขอบ', () => {
  const blank = C.computeMetrics({ price: NaN, eps: NaN, bvps: NaN, dps: NaN, growth: 0, discount: 10, de: NaN, fcf: NaN }, CRIT);
  assert.equal(blank.price, null); assert.equal(blank.eps, null); assert.equal(blank.fairValue, null);
  const noPrice = C.computeMetrics({ price: NaN, eps: 5, bvps: 20, dps: 1, growth: 5, discount: 10 }, CRIT);
  assert.ok(noPrice.fairValue > 0); assert.equal(noPrice.mos, null); assert.equal(noPrice.pe, null);
  const zeroDiv = C.computeMetrics({ price: 100, eps: 5, bvps: 20, dps: 0, growth: 5, discount: 10 }, CRIT);
  assert.equal(zeroDiv.divYield, 0);                       // ปันผล 0 ≠ ไม่มีข้อมูล
  const noDiv = C.computeMetrics({ price: 100, eps: 5, bvps: 20, dps: NaN, growth: 5, discount: 10 }, CRIT);
  assert.equal(noDiv.divYield, null);
  const noGrowth = C.computeMetrics({ price: 100, eps: 5, bvps: 20, dps: 1, growth: 0, discount: 10 }, CRIT);
  assert.equal(noGrowth.peg, null);                        // PEG ต้องมี growth > 0
  const zeroBv = C.computeMetrics({ price: 100, eps: 5, bvps: 0, dps: 1, growth: 5, discount: 10 }, CRIT);
  assert.equal(zeroBv.pbv, null); assert.equal(zeroBv.roe, null); assert.equal(zeroBv.bvps, null);
  const zeroDisc = C.computeMetrics({ price: 100, eps: 5, bvps: 20, dps: 1, growth: 5, discount: 0 }, CRIT);
  assert.equal(zeroDisc.fairValue, null);
  assert.equal(C.computeMetrics({ price: 1, eps: 1, de: -1, fcf: -2, growth: 0, discount: 10 }, CRIT).de, null);
  assert.equal(C.computeMetrics({ price: 1, eps: 1, de: 0, fcf: -2, growth: 0, discount: 10 }, CRIT).fcf, -2);   // FCF ติดลบต้องคงไว้
});

test('computeMetrics: สถานะเปลี่ยนตามเกณฑ์ที่ส่งเข้ามา', () => {
  const inp = { price: 50, eps: 5.1, bvps: 42, dps: 2, growth: 5, discount: 10 };   // MOS ≈ 21%
  assert.equal(C.computeMetrics(inp, CRIT).statusClass, 'undervalued');
  assert.equal(C.computeMetrics(inp, { mosCheap: 30, mosPricey: -10 }).statusClass, 'fair');
});

// =============================================================== วิธีเทียบ + ตาราง
test('grahamNumber', () => {
  close(C.grahamNumber(6, 30), Math.sqrt(22.5 * 6 * 30));
  assert.equal(C.grahamNumber(-1, 30), null);
  assert.equal(C.grahamNumber(6, null), null);
  assert.equal(C.grahamNumber(null, 30), null);
  assert.equal(C.grahamNumber(0, 30), null);
});

test('ddmValue: จำกัดการเติบโตระยะยาวของปันผลที่ 4%', () => {
  let r = C.ddmValue(2, 10, 10);                       // g_ปันผล = 4 → 2×1.04 ÷ 0.06
  close(r.value, 2 * 1.04 / 0.06); assert.equal(r.gDiv, 4);
  r = C.ddmValue(2, 2, 10);                            // g ต่ำกว่า 4 ใช้ตามจริง
  close(r.value, 2 * 1.02 / 0.08); assert.equal(r.gDiv, 2);
  assert.equal(C.ddmValue(2, 10, 4.5).value, null);    // discount ต้องมากกว่า g + 0.5
  assert.ok(C.ddmValue(2, 10, 4.51).value > 0);
  assert.equal(C.ddmValue(0, 5, 10).value, null);
  assert.equal(C.ddmValue(null, 5, 10).value, null);
  assert.equal(C.ddmValue(2, 0, 10).gDiv, 0);
});

test('sensitivityAxes: ปัดครึ่งหน่วย, บีบขอบล่าง, ตัดค่าซ้ำ', () => {
  let a = C.sensitivityAxes(5, 10);
  assert.deepEqual(a.gs, [1, 3, 5, 7, 9]); assert.deepEqual(a.rs, [8, 9, 10, 11, 12]);
  a = C.sensitivityAxes(1, 2);                         // growth ถูกบีบที่ 0, discount ถูกบีบที่ 1
  assert.deepEqual(a.gs, [0, 1, 3, 5]); assert.deepEqual(a.rs, [1, 2, 3, 4]);
  a = C.sensitivityAxes(5.3, 9.74);
  assert.deepEqual(a.gs, [1.5, 3.5, 5.5, 7.5, 9.5]); assert.deepEqual(a.rs, [7.5, 8.5, 9.5, 10.5, 11.5]);
  assert.equal(a.round(5.26), 5.5); assert.equal(a.round(5.24), 5);
});

test('scenarioCases: แย่ / ปกติ / ดี', () => {
  let c = C.scenarioCases(10, 9.5);
  assert.deepEqual(c.map(x => [x.key, x.g, x.r]), [['bad', 7, 10.5], ['base', 10, 9.5], ['good', 13, 8.5]]);
  c = C.scenarioCases(1, 1.5);                         // บีบ growth ≥ 0 และ discount ≥ 1
  assert.deepEqual(c.map(x => [x.g, x.r]), [[0, 2.5], [1, 1.5], [4, 1]]);
  const v = c.map(x => C.fairValueFor(5, x.g, x.r));   // กรณีแย่ต้องได้มูลค่าต่ำสุด กรณีดีสูงสุด
  assert.ok(v[0] < v[1] && v[1] < v[2]);
});

// =============================================================== ทำนาย 3/5 ปี
test('projectFuture', () => {
  const p3 = C.projectFuture(100, 10, 2, 10, 3);
  close(p3.price, 133.1); close(p3.eps, 13.31);
  close(p3.divAccum, 2 * (1.1 + 1.21 + 1.331));
  close(p3.totalReturn, (133.1 + 7.282 - 100) / 100 * 100);
  const p5 = C.projectFuture(100, 10, 0, 0, 5);        // โต 0% ไม่มีปันผล → ไม่เปลี่ยน
  close(p5.price, 100); close(p5.totalReturn, 0); close(p5.divAccum, 0);
  assert.ok(C.projectFuture(100, 10, 2, 8, 5).price > C.projectFuture(100, 10, 2, 8, 3).price);
});

// =============================================================== DCA
const dca = (o) => C.simulateDca(Object.assign({ amountThb: 1000, months: 12, price0: 100, growth: 0, fx: null, whole: false, dps: 0, divMode: 'none', taxPct: 0, feePct: 0 }, o));

test('simulateDca: ราคานิ่ง ไม่มีค่าธรรมเนียม ไม่มีปันผล → กำไร 0', () => {
  const r = dca({});
  close(r.shares, 120); close(r.valueThb, 12000); close(r.principalThb, 12000);
  close(r.profitThb, 0); close(r.profitPct, 0); close(r.finalPriceLocal, 100);
});

test('simulateDca: ราคาโตเดือนละ 1% (12% ต่อปี)', () => {
  const r = dca({ growth: 12 });
  let shares = 0;
  for (let m = 1; m <= 12; m++) shares += 1000 / (100 * Math.pow(1.01, m));
  close(r.shares, shares, 1e-9);
  close(r.finalPriceLocal, 100 * Math.pow(1.01, 12), 1e-9);
  close(r.valueThb, shares * 100 * Math.pow(1.01, 12), 1e-6);
  assert.ok(r.profitThb > 0);
});

test('simulateDca: ค่าธรรมเนียมซื้อ', () => {
  const r = dca({ feePct: 1 });
  close(r.shares, 12000 / 101, 1e-9);
  close(r.feeThb, 12000 * 0.01 / 1.01, 1e-9);
  assert.ok(r.profitThb < 0);
});

test('simulateDca: ซื้อหุ้นเต็มหน่วย เหลือเศษเงินสด', () => {
  const r = dca({ whole: true, price0: 70, amountThb: 1000, months: 6 });
  assert.equal(r.shares, Math.floor(6000 / 70));                           // 85 หุ้น
  close(r.cashLocal, 6000 - 85 * 70, 1e-9);                                 // เศษ 50
  close(r.valueThb, 85 * 70 + 50, 1e-9);                                    // ราคานิ่ง → มูลค่ารวม = เงินต้น
  assert.ok(Number.isInteger(r.shares));
  const rnd = seq();
  for (let i = 0; i < 100; i++) {                                           // เศษเงินต้องน้อยกว่าราคาหุ้นหนึ่งหน่วยเสมอ
    const x = dca({ whole: true, price0: 20 + rnd() * 400, amountThb: 500 + rnd() * 5000, months: 12 + Math.floor(rnd() * 100), growth: rnd() * 20, feePct: rnd() });
    assert.ok(Number.isInteger(x.shares)); assert.ok(x.cashLocal >= -1e-9);
    assert.ok(x.cashLocal < x.finalPriceLocal * 1.01 + 1e-6, 'เศษเงินเกินราคาหุ้นหนึ่งหน่วย');
  }
});

test('simulateDca: หุ้นต่างประเทศแปลงเป็นบาทตามอัตรา', () => {
  const r = dca({ amountThb: 3500, fx: 35, price0: 100 });                  // เดือนละ $100 → 1 หุ้น
  close(r.shares, 12); close(r.valueThb, 12 * 100 * 35); close(r.principalThb, 42000); close(r.profitThb, 0);
  close(r.valueLocal, 1200); close(r.finalPriceThb, 3500);
});

test('simulateDca: ปันผล (นำไปซื้อเพิ่ม / เก็บเงินสด / ไม่นับ) และภาษี', () => {
  // ราคานิ่ง ถือ 120 หุ้นครบปี ปันผล 5 ต่อหุ้น หักภาษี 10% → สุทธิ 540
  const none = dca({ dps: 5, divMode: 'none', taxPct: 10 });
  close(none.divNetLocal, 0); close(none.shares, 120);
  const cash = dca({ dps: 5, divMode: 'cash', taxPct: 10 });
  close(cash.divNetLocal, 540); close(cash.cashLocal, 540); close(cash.shares, 120); close(cash.valueLocal, 12000 + 540);
  const re = dca({ dps: 5, divMode: 'reinvest', taxPct: 10 });
  close(re.divNetLocal, 540); close(re.shares, 120 + 5.4, 1e-9); close(re.valueLocal, 12540, 1e-9);
  close(re.cashLocal, 0, 1e-9);
  // ไม่มี DPS → ไม่มีปันผลไม่ว่าโหมดไหน
  close(dca({ dps: 0, divMode: 'reinvest' }).divNetLocal, 0);
  // 24 เดือน ไม่หักภาษี ไม่นำไปซื้อเพิ่ม: ปีแรก 120 หุ้น ปีสอง 240 หุ้น
  close(dca({ months: 24, dps: 5, divMode: 'cash' }).divNetLocal, 120 * 5 + 240 * 5);
  // ปันผลโตตามอัตราเติบโต: ปีสอง DPS ×1.1
  close(dca({ months: 24, dps: 5, growth: 0, divMode: 'cash' }).divNetLocal, 1800);
  // ไม่ถึงครบปีไม่มีปันผล
  close(dca({ months: 11, dps: 5, divMode: 'cash' }).divNetLocal, 0);
});

test('simulateDca: ปันผลเมื่อซื้อเต็มหน่วยและมีค่าธรรมเนียม ไม่ทำให้เงินหาย', () => {
  const r = dca({ whole: true, dps: 5, divMode: 'reinvest', taxPct: 10, feePct: 0.5, price0: 83, months: 36, growth: 6 });
  assert.ok(Number.isInteger(r.shares)); assert.ok(r.cashLocal >= -1e-9); assert.ok(r.feeThb > 0);
});

// =============================================================== ข้อมูลย้อนหลัง
test('analyzeHistory: CAGR, จำนวนปีที่กำไรโต, P/E band', () => {
  const h = C.analyzeHistory({ year: 2026, eps: [4.2, 5.6, 6.1, 6.1, 6.5], price: [100, 120, 150, 150, 180], currentEps: 9 });
  assert.equal(h.pts.length, 6);
  assert.equal(h.cagrYears, 5);
  close(h.cagr, (Math.pow(9 / 4.2, 1 / 5) - 1) * 100, 1e-9);
  assert.equal(h.steps, 5); assert.equal(h.rises, 4); assert.equal(h.lossYears, 0);
  assert.equal(h.pes.length, 5);
  const pe = [100 / 4.2, 120 / 5.6, 150 / 6.1, 150 / 6.1, 180 / 6.5];
  close(h.band.mean, pe.reduce((a, b) => a + b) / 5, 1e-9);
  close(h.band.min, Math.min(...pe), 1e-9); close(h.band.max, Math.max(...pe), 1e-9);
  assert.deepEqual(h.pes.map(p => p.year), [2021, 2022, 2023, 2024, 2025]);
});

test('analyzeHistory: ปีขาดทุน / ข้อมูลไม่พอ', () => {
  let h = C.analyzeHistory({ year: 2026, eps: [-1, 2, 3, null, null], price: [10, 20, 30, null, null], currentEps: 4 });
  assert.equal(h.lossYears, 1);
  assert.equal(h.cagrYears, 4);                                  // เริ่มนับจากปีแรกที่ EPS > 0 (2022)
  close(h.cagr, (Math.pow(4 / 2, 1 / 4) - 1) * 100, 1e-9);
  assert.equal(h.pes.length, 2);                                 // ปีขาดทุนไม่นับ P/E
  h = C.analyzeHistory({ year: 2026, eps: [null, null, null, null, 5], price: [null, null, null, null, 100], currentEps: 6 });
  assert.equal(h.cagr, null);                                    // ห่างกันแค่ 1 ปี ไม่พอคำนวณ
  assert.equal(h.band, null);
  h = C.analyzeHistory({ year: 2026, eps: [1, 2, 3, 4, 5], price: [null, null, null, null, null], currentEps: -2 });
  assert.equal(h.cagr, null);                                    // EPS ปัจจุบันติดลบ
  assert.equal(h.lossYears, 1);
  h = C.analyzeHistory({ year: 2026, eps: [null, null, null, null, null], price: [null, null, null, null, null], currentEps: 5 });
  assert.equal(h.pts.length, 1); assert.equal(h.cagr, null); assert.equal(h.steps, 0);
});

test('suggestGrowth: ปัดครึ่งหน่วย จำกัด 0–30', () => {
  assert.equal(C.suggestGrowth(16.47), 16.5);
  assert.equal(C.suggestGrowth(7.24), 7);
  assert.equal(C.suggestGrowth(7.26), 7.5);
  assert.equal(C.suggestGrowth(-5), 0);
  assert.equal(C.suggestGrowth(45), 30);
});

// =============================================================== ตารางเปรียบเทียบ
test('recalcAtPrice: คิดตัวชี้วัดใหม่เมื่อราคาเปลี่ยน', () => {
  const item = { eps: 5, bvps: 20, dps: 1, growth: 5, fairValue: 80 };
  const r = C.recalcAtPrice(item, 40, CRIT);
  close(r.pe, 8); close(r.pbv, 2); close(r.divYield, 2.5); close(r.peg, 1.6); close(r.mos, 50);
  assert.equal(r.statusClass, 'undervalued'); assert.equal(r.statusText, 'ต่ำกว่ามูลค่า');
  assert.equal(C.recalcAtPrice(item, 100, CRIT).statusClass, 'overvalued');
  assert.equal(C.recalcAtPrice(item, 80, CRIT).statusClass, 'fair');
  assert.equal(C.recalcAtPrice({ eps: 5, bvps: 20, dps: 1, growth: 0, fairValue: 80 }, 40, CRIT).peg, null);   // PEG ต้องมี growth > 0
  const loss = C.recalcAtPrice({ eps: -1, bvps: 0, dps: null, growth: 5, fairValue: null }, 40, CRIT);
  assert.equal(loss.pe, null); assert.equal(loss.pbv, null); assert.equal(loss.divYield, null);
  assert.equal(loss.peg, null); assert.equal(loss.mos, null); assert.equal(loss.statusClass, ''); assert.equal(loss.statusText, 'รอการกรอกข้อมูล');
});

// =============================================================== CSV
test('csvCell: ใส่เครื่องหมายคำพูด ป้องกันสูตร Excel และปัดตัวเลข', () => {
  assert.equal(C.csvCell(null), ''); assert.equal(C.csvCell(undefined), ''); assert.equal(C.csvCell(''), '');
  assert.equal(C.csvCell(12.345678), '12.345678'); assert.equal(C.csvCell(0.522966), '0.522966'); assert.equal(C.csvCell(1 / 3), '0.33333333'); assert.equal(C.csvCell(0.1 + 0.2), '0.3'); assert.equal(C.csvCell(0), '0'); assert.equal(C.csvCell(-5.5), '-5.5');
  assert.equal(C.csvCell(NaN), ''); assert.equal(C.csvCell(Infinity), '');
  assert.equal(C.csvCell('PTT'), '"PTT"');
  assert.equal(C.csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(C.csvCell('=SUM(A1)'), '"\'=SUM(A1)"');
  assert.equal(C.csvCell('+1'), '"\'+1"'); assert.equal(C.csvCell('-x'), '"\'-x"'); assert.equal(C.csvCell('@a'), '"\'@a"');
  assert.equal(C.csvCell('a,b'), '"a,b"');
});

test('parseCsv: เครื่องหมายคำพูด, ตัวคั่น, บรรทัดใหม่, BOM', () => {
  assert.deepEqual(C.parseCsv('a,b\n1,2\n'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(C.parseCsv('\uFEFFa,b\r\n1,2\r\n\r\n3,4'), [['a', 'b'], ['1', '2'], ['3', '4']]);
  assert.deepEqual(C.parseCsv('a,b\n"x,y","he said ""hi"""\n'), [['a', 'b'], ['x,y', 'he said "hi"']]);
  assert.deepEqual(C.parseCsv('a;b\n1;2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(C.parseCsv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(C.parseCsv('a,b\n"line1\nline2",2'), [['a', 'b'], ['line1\nline2', '2']]);
  assert.deepEqual(C.parseCsv('a,b\n1,\n'), [['a', 'b'], ['1', '']]);
  assert.deepEqual(C.parseCsv(''), []);
  assert.deepEqual(C.parseCsv('"a,1";"b"\n1;2'), [['a,1', 'b'], ['1', '2']]);   // ตัวคั่นนับเฉพาะนอกเครื่องหมายคำพูด
});

test('parseDate: รูปแบบวันที่ที่พบบ่อย', () => {
  assert.equal(C.parseDate('2026-02-01'), '2026-02-01');
  assert.equal(C.parseDate('2026/2/1'), '2026-02-01');
  assert.equal(C.parseDate('01/02/2026'), '2026-02-01');        // วัน/เดือน/ปี
  assert.equal(C.parseDate('31-12-2026'), '2026-12-31');
  assert.equal(C.parseDate('10/01/2569'), '2026-01-10');        // พ.ศ.
  assert.equal(C.parseDate('2026-02-01 14:30:00'), '2026-02-01');
  assert.equal(C.parseDate('2026-02-01T14:30:00'), '2026-02-01');
  assert.equal(C.parseDate('31/02/2026'), null);
  assert.equal(C.parseDate('2026-13-01'), null);
  assert.equal(C.parseDate('29/02/2024'), '2024-02-29');
  assert.equal(C.parseDate('29/02/2026'), null);
  assert.equal(C.parseDate('hello'), null); assert.equal(C.parseDate(''), null); assert.equal(C.parseDate(null), null);
});

test('parseNum / normType', () => {
  assert.equal(C.parseNum('1,234.50'), 1234.5);
  assert.equal(C.parseNum('฿1,000'), 1000);
  assert.equal(C.parseNum(' $ 12 '), 12);
  assert.equal(C.parseNum("'-5"), -5);
  assert.equal(C.parseNum(''), null); assert.equal(C.parseNum('abc'), null); assert.equal(C.parseNum(null), null);
  assert.equal(C.parseNum(7), 7);
  ['buy', 'BUY', 'Buy to open', 'B', 'ซื้อ', 'ซื้อหุ้น', 'purchase'].forEach(v => assert.equal(C.normType(v), 'buy', v));
  ['sell', 'SELL', 'S', 'ขาย', 'ขายหุ้น'].forEach(v => assert.equal(C.normType(v), 'sell', v));
  ['dividend', 'DIV', 'ปันผล', 'รับปันผล', 'Cash Dividend'].forEach(v => assert.equal(C.normType(v), 'dividend', v));
  ['hold', '', null, 'transfer'].forEach(v => assert.equal(C.normType(v), null, String(v)));
});

// =============================================================== พอร์ต
const tx = (o) => Object.assign({ id: newId(), date: '2026-01-01', symbol: 'PTT', type: 'buy', currency: 'THB', qty: 0, price: 0, fee: 0, amount: null, gross: null, tax: null, note: '' }, o);
const TODAY = '2026-12-13';

test('sanitizeTx: รับ/ปฏิเสธรายการ', () => {
  const ok = C.sanitizeTx({ date: '2026-01-10', symbol: ' ptt ', type: 'buy', qty: '1000', price: '35.5', fee: '50' }, newId);
  assert.equal(ok.symbol, 'PTT'); assert.equal(ok.qty, 1000); assert.equal(ok.price, 35.5); assert.equal(ok.fee, 50);
  assert.equal(ok.currency, 'THB'); assert.match(ok.id, /^id\d+$/); assert.equal(ok.amount, null);
  assert.equal(C.sanitizeTx({ id: 'keep', date: '2026-01-10', symbol: 'A', type: 'buy', qty: 1, price: 1 }, newId).id, 'keep');
  assert.equal(C.sanitizeTx({ date: '2026-01-10', symbol: 'A', type: 'buy', qty: 1, price: 1, currency: 'USD' }, newId).currency, 'USD');
  assert.equal(C.sanitizeTx({ date: '2026-01-10', symbol: 'A', type: 'buy', qty: 1, price: 1, currency: 'EUR' }, newId).currency, 'THB');
  assert.equal(C.sanitizeTx({ date: '2026-01-10', symbol: 'A', type: 'buy', qty: 1, price: 0 }, newId).price, 0);               // ราคา 0 ได้ (หุ้นแจก)
  assert.equal(C.sanitizeTx({ date: '2026-01-10', symbol: 'A', type: 'buy', qty: 1, price: 1, fee: -5 }, newId).fee, 0);        // ค่าธรรมเนียมติดลบ → 0
  const bad = [
    { date: '2026-01-10', symbol: 'A', type: 'buy', qty: 0, price: 1 },
    { date: '2026-01-10', symbol: 'A', type: 'buy', qty: -1, price: 1 },
    { date: '2026-01-10', symbol: 'A', type: 'buy', qty: 1, price: -1 },
    { date: '2026-01-10', symbol: 'A', type: 'buy', qty: 1 },
    { date: '10/01/2026', symbol: 'A', type: 'buy', qty: 1, price: 1 },
    { date: '2026-01-10', symbol: '', type: 'buy', qty: 1, price: 1 },
    { date: '2026-01-10', symbol: 'A', type: 'hold', qty: 1, price: 1 },
    { date: '2026-01-10', symbol: 'A', type: 'dividend', amount: 0 },
    { date: '2026-01-10', symbol: 'A', type: 'dividend' }, null, 'x', 5
  ];
  bad.forEach((b, i) => assert.equal(C.sanitizeTx(b, newId), null, 'ควรปฏิเสธรายการที่ ' + i));
  const d = C.sanitizeTx({ date: '2026-01-10', symbol: 'A', type: 'dividend', amount: 900, gross: 1000, tax: 100, qty: 5, price: 5, fee: 9 }, newId);
  assert.equal(d.amount, 900); assert.equal(d.gross, 1000); assert.equal(d.tax, 100);
  assert.equal(d.qty, null); assert.equal(d.price, null); assert.equal(d.fee, 0);                                               // ปันผลไม่มีจำนวนหุ้น/ราคา
  assert.equal(C.sanitizeTx({ date: '2026-01-10', symbol: 'A', type: 'buy', qty: 1, price: 1, gross: 5, tax: 1 }, newId).gross, null);
  assert.equal(C.sanitizeTx({ date: '2026-01-10', symbol: 'A', type: 'buy', qty: 1, price: 1, note: 'x'.repeat(200) }, newId).note.length, 80);
});

test('computeHoldings: ต้นทุนเฉลี่ยถ่วงน้ำหนัก กำไรที่ขายแล้ว ปันผล (ตัวอย่าง PTT คำนวณมือ)', () => {
  const r = C.computeHoldings([
    tx({ date: '2026-01-10', qty: 1000, price: 35, fee: 50 }),
    tx({ date: '2026-03-01', qty: 500, price: 38, fee: 30 }),
    tx({ date: '2026-06-01', type: 'sell', qty: 400, price: 40, fee: 40 }),
    tx({ date: '2026-08-01', type: 'dividend', amount: 900, gross: 1000, tax: 100 })
  ], TODAY);
  assert.equal(r.error, null);
  const h = r.holdings.PTT;
  close(h.bought, 35050 + 19030);                              // 54,080
  assert.equal(h.qty, 1100);
  close(h.cost, 54080 - (54080 / 1500) * 400, 1e-9);           // 39,658.67
  close(h.realized, (400 * 40 - 40) - (54080 / 1500) * 400, 1e-9);   // 1,538.67
  close(h.div, 900); close(h.div12, 900); close(h.tax, 100);
  close(h.lastPrice, 40);
});

test('computeHoldings: ขายหมดแล้วต้นทุนรีเซ็ต แล้วซื้อใหม่เริ่มนับใหม่', () => {
  const r = C.computeHoldings([
    tx({ date: '2026-01-01', qty: 100, price: 10 }),
    tx({ date: '2026-02-01', type: 'sell', qty: 100, price: 12 }),
    tx({ date: '2026-03-01', qty: 50, price: 20 })
  ], TODAY);
  const h = r.holdings.PTT;
  assert.equal(h.qty, 50); close(h.cost, 1000); close(h.realized, 200);
  const all = C.computeHoldings([tx({ qty: 100, price: 10 }), tx({ date: '2026-02-01', type: 'sell', qty: 100, price: 12 })], TODAY).holdings.PTT;
  assert.equal(all.qty, 0); assert.equal(all.cost, 0);
});

test('computeHoldings: ขายเกินที่ถือ → คืน error (ไม่โยนข้อผิดพลาด)', () => {
  let r = C.computeHoldings([tx({ qty: 100, price: 10 }), tx({ date: '2026-02-01', type: 'sell', qty: 101, price: 12 })], TODAY);
  assert.deepEqual(r.error, { symbol: 'PTT', date: '2026-02-01', qty: 101, held: 100 });
  r = C.computeHoldings([tx({ date: '2026-02-01', type: 'sell', qty: 1, price: 12 })], TODAY);        // ขายก่อนซื้อ
  assert.equal(r.error.held, 0);
  r = C.computeHoldings([tx({ qty: 100, price: 10 }), tx({ date: '2026-02-01', type: 'sell', qty: 100, price: 12 })], TODAY);
  assert.equal(r.error, null);                                                                         // ขายพอดีได้
  r = C.computeHoldings([tx({ qty: 0.1, price: 10 }), tx({ date: '2026-02-01', type: 'sell', qty: 0.1 + 1e-12, price: 12 })], TODAY);
  assert.equal(r.error, null);                                                                         // ทนความคลาดเคลื่อนทศนิยม
});

test('computeHoldings: วันเดียวกันนับซื้อก่อนขาย ไม่ขึ้นกับลำดับในไฟล์', () => {
  const r = C.computeHoldings([
    tx({ date: '2026-05-05', type: 'sell', qty: 100, price: 12 }),
    tx({ date: '2026-05-05', qty: 100, price: 10 })
  ], TODAY);
  assert.equal(r.error, null); close(r.holdings.PTT.realized, 200);
});

test('computeHoldings: เศษหุ้น ปันผล 12 เดือนล่าสุด และหลายสกุลเงิน', () => {
  const r = C.computeHoldings([
    tx({ symbol: 'AAPL', currency: 'USD', date: '2026-02-01', qty: 10.5, price: 200, fee: 1 }),
    tx({ symbol: 'AAPL', currency: 'USD', date: '2026-07-01', type: 'sell', qty: 2.25, price: 310, fee: 0.5 }),
    tx({ symbol: 'AAPL', currency: 'USD', date: '2025-12-12', type: 'dividend', amount: 1 }),    // เกิน 12 เดือน
    tx({ symbol: 'AAPL', currency: 'USD', date: '2025-12-13', type: 'dividend', amount: 2 }),    // พอดีขอบ นับ
    tx({ symbol: 'AAPL', currency: 'USD', date: '2026-05-05', type: 'dividend', amount: 12.34 }),
    tx({ symbol: 'PTT', qty: 10, price: 30 })
  ], TODAY);
  const a = r.holdings.AAPL;
  close(a.qty, 8.25); close(a.cost, 2101 - (2101 / 10.5) * 2.25, 1e-9);
  close(a.div, 15.34); close(a.div12, 14.34);
  assert.equal(a.currency, 'USD'); assert.equal(r.holdings.PTT.currency, 'THB');
  assert.equal(Object.keys(r.holdings).length, 2);
});

test('computeHoldings: ผลต่างบัญชี — กำไรที่ขายแล้ว = รายรับ − (เงินที่ซื้อ − ต้นทุนคงเหลือ) (สุ่ม 300 ชุด)', () => {
  const rnd = seq();
  for (let n = 0; n < 300; n++) {
    const list = []; let held = 0, proceeds = 0, day = 1;
    const k = 3 + Math.floor(rnd() * 12);
    for (let i = 0; i < k; i++) {
      const date = '2026-' + String(1 + Math.floor(day / 28)).padStart(2, '0') + '-' + String(1 + (day % 28)).padStart(2, '0'); day += 1 + Math.floor(rnd() * 3);
      if (held > 0 && rnd() < 0.4) {
        const q = Math.min(held, Math.round(rnd() * held * 100) / 100 || 1); const price = 5 + rnd() * 90, fee = rnd() * 20;
        list.push(tx({ date, type: 'sell', qty: q, price, fee })); held -= q; proceeds += q * price - fee;
      } else {
        const q = Math.round((1 + rnd() * 500) * 100) / 100; list.push(tx({ date, qty: q, price: 5 + rnd() * 90, fee: rnd() * 20 })); held += q;
      }
    }
    const h = C.computeHoldings(list, TODAY).holdings.PTT;
    close(h.realized, proceeds - (h.bought - h.cost), 1e-6, 'ชุดที่ ' + n);
    close(h.qty, held, 1e-6);
  }
});

// =============================================================== นำเข้า CSV
const ctxOf = (existing) => ({ existing: existing || [], today: TODAY, newId, marketOf: (s) => (s === 'AAPL' ? 'US' : null) });
const rowsOf = (t) => C.parseCsv(t);

test('buildImport: หัวคอลัมน์ภาษาไทย/อังกฤษ ปี พ.ศ. และเลขมีจุลภาค', () => {
  const r = C.buildImport(rowsOf('วันที่ทำรายการ;หลักทรัพย์;ซื้อ/ขาย;จำนวน;ราคาเฉลี่ย;ค่าคอมมิชชั่น\n10/01/2569;ptt;ซื้อ;"1,000";35.50;50\n01/06/2569;PTT;ขาย;400;40;40\n'), ctxOf());
  assert.equal(r.fatal, undefined); assert.equal(r.list.length, 2); assert.equal(r.errors.length, 0); assert.equal(r.simError, null);
  assert.deepEqual(r.list.map(t => [t.date, t.symbol, t.type, t.qty, t.price, t.fee, t.currency]),
    [['2026-01-10', 'PTT', 'buy', 1000, 35.5, 50, 'THB'], ['2026-06-01', 'PTT', 'sell', 400, 40, 40, 'THB']]);
  assert.ok(r.mapped.some(m => m.includes('วันที่ทำรายการ')));
});

test('buildImport: ขาดคอลัมน์จำเป็น → fatal พร้อมรายชื่อหัวคอลัมน์ที่พบ', () => {
  const r = C.buildImport(rowsOf('a,b,c\n1,2,3'), ctxOf());
  assert.match(r.fatal, /วันที่, ชื่อหุ้น, ประเภท/); assert.match(r.fatal, /a \| b \| c/);
  const r2 = C.buildImport(rowsOf('date,symbol\n2026-01-01,PTT'), ctxOf());
  assert.match(r2.fatal, /ประเภท/); assert.doesNotMatch(r2.fatal, /วันที่,/);
});

test('buildImport: แถวเสียถูกข้ามพร้อมเหตุผลและเลขแถว', () => {
  const r = C.buildImport(rowsOf('date,symbol,side,qty,price,fee\n2026-02-01,CPALL,buy,100,60,10\nnot-a-date,CPALL,buy,100,60,10\n2026-02-03,CPALL,hold,1,1,0\n2026-02-04,CPALL,buy,-5,60,0\n2026-02-05,,buy,1,1,0\n2099-01-01,CPALL,buy,1,1,0\n2026-02-06,CPALL,buy,1,abc,0'), ctxOf());
  assert.equal(r.list.length, 1); assert.equal(r.total, 7);
  assert.deepEqual(r.errors.map(e => e.split(':')[0]), ['แถว 3', 'แถว 4', 'แถว 5', 'แถว 6', 'แถว 7', 'แถว 8']);
  assert.match(r.errors[0], /วันที่/); assert.match(r.errors[1], /ประเภท/); assert.match(r.errors[2], /จำนวนหุ้น/);
  assert.match(r.errors[3], /ชื่อหุ้น/); assert.match(r.errors[4], /อนาคต/); assert.match(r.errors[5], /ราคา/);
});

test('buildImport: ข้ามรายการซ้ำกับที่มีอยู่ แต่ไม่ข้ามรายการซ้ำกันเองในไฟล์', () => {
  const existing = [tx({ date: '2026-01-10', qty: 1000, price: 35.5, fee: 50 })];
  const r = C.buildImport(rowsOf('date,symbol,side,qty,price,fee\n2026-01-10,PTT,buy,1000,35.5,50\n2026-02-10,PTT,buy,10,36,0\n2026-02-10,PTT,buy,10,36,0'), ctxOf(existing));
  assert.equal(r.dup, 1); assert.equal(r.list.length, 2);
});

test('buildImport: สกุลเงิน — ระบุเอง / ตามรายการเดิม / เดาจากตลาด / ขัดแย้ง', () => {
  const r = C.buildImport(rowsOf('date,symbol,side,qty,price,currency\n2026-01-01,AAPL,buy,1,100,\n2026-01-02,XYZ,buy,1,100,USD\n2026-01-03,ABC,buy,1,100,บาท'), ctxOf());
  assert.deepEqual(r.list.map(t => t.currency), ['USD', 'USD', 'THB']);
  const r2 = C.buildImport(rowsOf('date,symbol,side,qty,price,currency\n2026-01-01,PTT,buy,1,100,USD'), ctxOf([tx({ qty: 1, price: 1 })]));
  assert.equal(r2.list.length, 0); assert.match(r2.errors[0], /สกุลเงิน/);
  const r3 = C.buildImport(rowsOf('date,symbol,side,qty,price\n2026-01-01,PTT,buy,1,100'), ctxOf([tx({ qty: 1, price: 1, currency: 'USD' })]));
  assert.equal(r3.list[0].currency, 'USD');                                  // ไม่ระบุ → ตามรายการเดิมของหุ้นตัวเดียวกัน
});

test('buildImport: ปันผล — ก่อนภาษี/ภาษี/สุทธิ', () => {
  const r = C.buildImport(rowsOf('date,symbol,type,amount,gross,tax\n2026-05-01,PTT,dividend,900,1000,100\n2026-05-02,PTT,ปันผล,,1000,100\n2026-05-03,PTT,dividend,900,,100\n2026-05-04,PTT,dividend,,,\n2026-05-05,PTT,dividend,500,,'), ctxOf());
  assert.deepEqual(r.list.map(t => [t.amount, t.gross, t.tax]), [[900, 1000, 100], [900, 1000, 100], [900, 1000, 100], [500, null, null]]);
  assert.match(r.errors[0], /แถว 5/); assert.match(r.errors[0], /ปันผล/);
});

test('buildImport: ขายเกินที่ถือทั้งไฟล์ → simError (ไม่นำเข้า)', () => {
  const r = C.buildImport(rowsOf('date,symbol,side,qty,price\n2026-02-01,KBANK,sell,100,150'), ctxOf());
  assert.equal(r.list.length, 1); assert.deepEqual(r.simError, { symbol: 'KBANK', date: '2026-02-01', qty: 100, held: 0 });
  const ok = C.buildImport(rowsOf('date,symbol,side,qty,price\n2026-02-01,KBANK,sell,100,150'), ctxOf([tx({ symbol: 'KBANK', qty: 100, price: 100 })]));
  assert.equal(ok.simError, null);                                           // มีหุ้นอยู่แล้วในพอร์ต ขายได้
});

test('ส่งออก → นำเข้ากลับ ได้รายการเดิมครบ (round trip)', () => {
  const list = [
    tx({ date: '2026-01-10', qty: 1000, price: 35.5, fee: 50, note: 'ตัวอย่าง, มีจุลภาค และ "คำพูด"' }),
    tx({ date: '2026-03-20', type: 'sell', qty: 200, price: 38, fee: 30 }),
    tx({ date: '2026-05-02', type: 'dividend', amount: 900, gross: 1000, tax: 100, note: '=ห้ามเป็นสูตร' }),
    tx({ symbol: 'AAPL', currency: 'USD', date: '2026-02-05', qty: 5.5, price: 190.25, fee: 0.5 })
  ].map(t => C.sanitizeTx(t, newId));                              // ทำให้เป็นรูปแบบมาตรฐานก่อน (ปันผลไม่มีจำนวนหุ้น/ราคา)
  const head = ['วันที่', 'ชื่อย่อหุ้น', 'ประเภท', 'สกุลเงิน', 'จำนวนหุ้น', 'ราคาต่อหุ้น', 'ค่าธรรมเนียม', 'ปันผลที่ได้รับ', 'ปันผลก่อนภาษี', 'ภาษีที่หัก', 'หมายเหตุ'];
  const lines = [head.map(C.csvCell).join(',')].concat(list.map(t => [t.date, t.symbol, t.type === 'buy' ? 'ซื้อ' : t.type === 'sell' ? 'ขาย' : 'ปันผล', t.currency, t.qty, t.price, t.fee || null, t.amount, t.gross, t.tax, t.note].map(C.csvCell).join(',')));
  const r = C.buildImport(C.parseCsv('\uFEFF' + lines.join('\r\n')), ctxOf());
  assert.equal(r.errors.length, 0); assert.equal(r.list.length, 4); assert.equal(r.simError, null);
  list.forEach((t, i) => {
    const g = r.list[i];
    ['date', 'symbol', 'type', 'currency', 'qty', 'price', 'fee', 'amount', 'gross', 'tax'].forEach(k => assert.equal(g[k], t[k], k + ' ของรายการที่ ' + i));
  });
  assert.equal(r.list[0].note, list[0].note);
  assert.equal(r.list[2].note, '=ห้ามเป็นสูตร');                              // เครื่องหมายกันสูตรถูกเอาออกตอนอ่านกลับ
});

// =============================================================== ผูกกับ index.html
test('index.html: โหลด calc.js และไม่มีสูตรซ้ำซ้อนค้างอยู่', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.ok(html.includes('<script src="calc.js"></script>'), 'ต้องโหลด calc.js ก่อนสคริปต์หลัก');
  assert.ok(html.indexOf('calc.js') < html.indexOf('<script>'), 'calc.js ต้องมาก่อนสคริปต์หลัก');
  // ฟังก์ชันที่ย้ายไป calc.js แล้ว ห้ามมีนิยามซ้ำใน index.html (กันสองที่ไม่ตรงกัน)
  const moved = ['cleanNum', 'normSymbol', 'fairValueFor', 'simulateDca', 'csvCell', 'pfParseCsv', 'pfParseDate', 'pfParseNum', 'pfNormType', 'pfTxKey'];
  moved.forEach(n => assert.ok(!new RegExp('function\\s+' + n + '\\s*\\(').test(html), n + ' ถูกนิยามซ้ำใน index.html'));
});

test('index.html: ทุกชื่อที่เรียกผ่าน StockCalc มีอยู่จริงใน calc.js', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const used = new Set();
  for (const m of html.matchAll(/StockCalc\.([A-Za-z_]\w*)/g)) used.add(m[1]);
  const destr = html.match(/const \{([^}]+)\} = StockCalc;/);
  assert.ok(destr, 'ไม่พบการดึงชื่อจาก StockCalc');
  destr[1].split(',').map(s => s.trim()).filter(Boolean).forEach(n => used.add(n));
  assert.ok(used.size >= 15);
  used.forEach(n => assert.ok(n in C, 'index.html เรียก StockCalc.' + n + ' แต่ calc.js ไม่มี'));
});

test('calc.js: ไม่แตะ DOM / เวลา / ที่เก็บข้อมูล (ต้องเป็นฟังก์ชันล้วน)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'calc.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//, '').replace(/\/\/.*$/gm, '');
  [/\bdocument\b/, /\bwindow\b/, /localStorage/, /sessionStorage/, /Date\.now\(/, /new Date\(\)/, /Math\.random/, /\bfetch\(/].forEach(re =>
    assert.ok(!re.test(src), 'พบการใช้ ' + re + ' ใน calc.js'));
});

test('index.html: แท็บตามมาตรฐาน WAI-ARIA (aria-controls / aria-labelledby / roving tabindex)', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map(m => m[0]);
  assert.ok(tabs.length >= 5, 'ต้องมีแท็บอย่างน้อย 5 อัน');
  assert.ok(/role="tablist"[^>]*aria-label="/.test(html), 'tablist ต้องมี aria-label');
  const attr = (tag, name) => (tag.match(new RegExp('\\s' + name + '="([^"]*)"')) || [])[1];
  const ids = new Set();
  let selected = 0, zero = 0;
  tabs.forEach(t => {
    const id = attr(t, 'id'), ctl = attr(t, 'aria-controls');
    assert.ok(id && !ids.has(id), 'แท็บต้องมี id ไม่ซ้ำ: ' + t);
    ids.add(id);
    assert.ok(ctl, 'แท็บต้องมี aria-controls: ' + id);
    const panel = html.match(new RegExp('<div id="' + ctl + '"[^>]*>'));
    assert.ok(panel, 'ไม่พบแผงเนื้อหา ' + ctl);
    assert.match(panel[0], /role="tabpanel"/);
    assert.equal(attr(panel[0], 'aria-labelledby'), id, 'แผง ' + ctl + ' ต้องชี้กลับมาที่แท็บ');
    if (attr(t, 'aria-selected') === 'true') selected++;
    if (attr(t, 'tabindex') === '0') zero++; else assert.equal(attr(t, 'tabindex'), '-1');
  });
  assert.equal(selected, 1, 'ต้องเลือกอยู่ 1 แท็บ');
  assert.equal(zero, 1, 'มีแท็บที่รับโฟกัสด้วย Tab ได้เพียง 1 อัน (roving tabindex)');
  assert.ok(/ArrowRight/.test(html) && /ArrowLeft/.test(html) && /'Home'/.test(html) && /'End'/.test(html), 'ต้องมีตัวจัดการปุ่มลูกศร Home End');
  assert.ok(/setAttribute\('aria-selected'/.test(html), 'ต้องอัปเดต aria-selected ตอนเปลี่ยนแท็บ');
});

test('index.html: id ไม่ซ้ำ, ทุกการอ้างอิง id มีปลายทางจริง และช่องกรอกทุกช่องมีชื่อสำหรับโปรแกรมอ่านหน้าจอ', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const body = html.slice(0, html.indexOf('<script src'));
  const ids = [...body.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  const dup = ids.filter((v, i) => ids.indexOf(v) !== i);
  assert.deepEqual(dup, [], 'id ซ้ำ: ' + dup.join(', '));
  const has = new Set(ids);
  const dangling = [];
  for (const m of body.matchAll(/<label[^>]*\sfor="([^"]+)"/g)) if (!has.has(m[1])) dangling.push('label for=' + m[1]);
  for (const m of body.matchAll(/\s(aria-controls|aria-labelledby|aria-describedby|list)="([^"]+)"/g)) m[2].split(/\s+/).forEach(r => { if (!has.has(r)) dangling.push(m[1] + '=' + r); });
  assert.deepEqual(dangling, [], 'อ้างอิง id ที่ไม่มีอยู่');
  const unnamed = [];
  for (const m of body.matchAll(/<(input|select|textarea)\b([^>]*)>/g)) {
    const a = m[2];
    if (/type="hidden"/.test(a) || /type="file"/.test(a)) continue;
    const id = (a.match(/\sid="([^"]+)"/) || [])[1];
    if (/aria-label="[^"]+"/.test(a)) continue;
    if (id && new RegExp('<label[^>]*\\sfor="' + id + '"').test(body)) continue;
    unnamed.push(id || a.slice(0, 40));
  }
  assert.deepEqual(unnamed, [], 'ช่องกรอกที่ไม่มีชื่อ: ' + unnamed.join(', '));
  assert.equal([...body.matchAll(/<button(?![^>]*\stype=)/g)].length, 0, 'ปุ่มต้องระบุ type เพื่อไม่ให้ส่งฟอร์มโดยไม่ตั้งใจ');
});

// =============================================================== DCA จริง (ซื้อตามจำนวนเงิน / เศษหุ้น)
test('sharesFromAmount: เงินที่ลงทุน → เศษหุ้น 6 ตำแหน่ง', () => {
  assert.equal(C.sharesFromAmount(5000, 36.25, 0), 137.931034);
  assert.equal(C.sharesFromAmount(5000, 36.25, 7), Math.round((4993 / 36.25) * 1e6) / 1e6);   // ค่าธรรมเนียมอยู่ในเงินที่จ่าย
  assert.equal(C.sharesFromAmount(100, 190.25, 0.5), Math.round((99.5 / 190.25) * 1e6) / 1e6);
  assert.equal(C.sharesFromAmount(10, 2), 5);
  assert.equal(C.sharesFromAmount(5, 10, 5), null);                 // เงินไม่เกินค่าธรรมเนียม
  assert.equal(C.sharesFromAmount(5, 10, 6), null);
  assert.equal(C.sharesFromAmount(100, 0, 0), null);
  assert.equal(C.sharesFromAmount(100, -1, 0), null);
  assert.equal(C.sharesFromAmount(NaN, 10, 0), null);
  assert.equal(C.sharesFromAmount(1e-7, 1, 0), null);               // ปัดแล้วเหลือ 0 หุ้น ไม่รับ
  assert.equal(C.sharesFromAmount(100, 3, undefined), 33.333333);
});

test('sanitizeTx: ธง dca ใช้ได้เฉพาะรายการซื้อ', () => {
  const mk = (o) => C.sanitizeTx(Object.assign({ date: '2026-01-01', symbol: 'A', type: 'buy', qty: 1.5, price: 2 }, o), newId);
  assert.equal(mk({}).dca, false);
  assert.equal(mk({ dca: true }).dca, true);
  assert.equal(mk({ dca: 'ใช่' }).dca, true);
  assert.equal(mk({ dca: 'true' }).dca, true);
  assert.equal(mk({ dca: 'no' }).dca, false);
  assert.equal(mk({ type: 'sell', dca: true }).dca, false);
  assert.equal(mk({ type: 'dividend', amount: 5, qty: null, price: null, dca: true }).dca, false);
});

test('DCA จริง: ซื้อรายเดือนด้วยเงินเท่ากัน ราคาเปลี่ยน → ต้นทุนเฉลี่ยถ่วงน้ำหนัก (ต่ำกว่าราคาเฉลี่ยเลขคณิต)', () => {
  const prices = [40, 50, 62.5, 31.25];
  const list = prices.map((p, i) => tx({ date: '2026-0' + (i + 1) + '-05', symbol: 'AAPL', currency: 'USD', dca: true,
    qty: C.sharesFromAmount(100, p, 0.5), price: p, fee: 0.5 }));
  const h = C.computeHoldings(list, TODAY).holdings.AAPL;
  const qty = prices.reduce((a, p) => a + (99.5 / p), 0);
  close(h.qty, qty, 1e-4);
  close(h.cost, 400, 1e-3);                                         // เงินที่จ่ายจริง 4 งวด × 100
  close(h.cost / h.qty, 400 / qty, 1e-3);
  assert.ok(h.cost / h.qty < prices.reduce((a, b) => a + b) / prices.length);   // DCA ได้ราคาเฉลี่ยดีกว่าเฉลี่ยเลขคณิต
  const st = C.dcaStats(list, 'AAPL');
  assert.equal(st.count, 4); close(st.invested, 400, 1e-3); close(st.avg, 100, 1e-3);
  assert.equal(st.first, '2026-01-05'); assert.equal(st.last, '2026-04-05');
});

test('dcaStats: นับเฉพาะรายการซื้อที่ติดธง DCA ของหุ้นตัวนั้น', () => {
  const list = [
    tx({ symbol: 'A', date: '2026-02-01', qty: 1, price: 10, dca: true }),
    tx({ symbol: 'A', date: '2026-01-01', qty: 2, price: 10, dca: true, fee: 1 }),
    tx({ symbol: 'A', date: '2026-03-01', qty: 5, price: 10 }),                       // ซื้อปกติ ไม่นับ
    tx({ symbol: 'B', date: '2026-03-01', qty: 5, price: 10, dca: true })
  ];
  const s = C.dcaStats(list, 'A');
  assert.equal(s.count, 2); close(s.invested, 10 + 21); close(s.avg, 15.5);
  assert.equal(s.first, '2026-01-01'); assert.equal(s.last, '2026-02-01');
  assert.equal(C.dcaStats(list, 'C'), null);
  assert.equal(C.dcaStats([tx({ qty: 1, price: 1 })], 'PTT'), null);
});

test('เศษหุ้น: ขายทั้งหมดด้วยจำนวนที่ปัดทศนิยม 8 ตำแหน่ง ต้องไม่ติดว่าขายเกิน และไม่เหลือเศษ', () => {
  const buys = [0.123457, 10.5, 137.931034, 0.000001, 33.333333].map((q, i) => tx({ date: '2026-01-0' + (i + 1), qty: q, price: 10 + i, dca: true }));
  const held = C.computeHoldings(buys, TODAY).holdings.PTT.qty;
  const sellQty = +held.toFixed(8);
  const r = C.computeHoldings(buys.concat([tx({ date: '2026-02-01', type: 'sell', qty: sellQty, price: 20 })]), TODAY);
  assert.equal(r.error, null);
  assert.equal(r.holdings.PTT.qty, 0); assert.equal(r.holdings.PTT.cost, 0);
  const over = C.computeHoldings(buys.concat([tx({ date: '2026-02-01', type: 'sell', qty: held + 0.000002, price: 20 })]), TODAY);
  assert.ok(over.error, 'ขายเกินที่ถือแม้เพียง 0.000002 หุ้น ต้องแจ้งเตือน');
});

test('buildImport: มีเงินลงทุนแต่ไม่มีจำนวนหุ้น → คำนวณเศษหุ้นและติดธง DCA', () => {
  const r = C.buildImport(rowsOf('date,symbol,side,price,invest,fee\n2026-01-05,AAPL,buy,190.25,100,0.5\n2026-02-05,AAPL,ซื้อ,205.1,100,0.5\n2026-03-05,AAPL,buy,210,0.4,0.5\n2026-03-06,AAPL,buy,0,100,0'), ctxOf());
  assert.equal(r.list.length, 2);
  assert.deepEqual(r.list.map(t => [t.qty, t.dca, t.currency]), [[C.sharesFromAmount(100, 190.25, 0.5), true, 'USD'], [C.sharesFromAmount(100, 205.1, 0.5), true, 'USD']]);
  assert.equal(r.errors.length, 2);
  assert.match(r.errors[0], /แถว 4/); assert.match(r.errors[0], /เงินลงทุน/);
  assert.match(r.errors[1], /แถว 5/);
});

test('buildImport: มีจำนวนหุ้นแล้วใช้ตามนั้น (เงินลงทุนไม่ทับ) และอ่านธง DCA จากคอลัมน์', () => {
  const r = C.buildImport(rowsOf('date,symbol,side,qty,price,invest,dca\n2026-01-05,PTT,buy,10.5,30,999,\n2026-02-05,PTT,buy,2.25,31,,ใช่\n2026-03-05,PTT,buy,1,32,,no'), ctxOf());
  assert.deepEqual(r.list.map(t => [t.qty, t.dca]), [[10.5, false], [2.25, true], [1, false]]);
});

test('ส่งออก → นำเข้ากลับ: ธง DCA และเศษหุ้นไม่หาย', () => {
  const list = [
    tx({ symbol: 'AAPL', currency: 'USD', date: '2026-01-05', qty: 0.522966, price: 190.25, fee: 0.5, dca: true }),
    tx({ symbol: 'AAPL', currency: 'USD', date: '2026-02-05', qty: 2, price: 205.1 })
  ].map(t => C.sanitizeTx(t, newId));
  const head = ['วันที่', 'ชื่อย่อหุ้น', 'ประเภท', 'สกุลเงิน', 'จำนวนหุ้น', 'ราคาต่อหุ้น', 'ค่าธรรมเนียม', 'ปันผลที่ได้รับ', 'ปันผลก่อนภาษี', 'ภาษีที่หัก', 'DCA', 'หมายเหตุ'];
  const lines = [head.map(C.csvCell).join(',')].concat(list.map(t => [t.date, t.symbol, 'ซื้อ', t.currency, t.qty, t.price, t.fee || null, t.amount, t.gross, t.tax, t.dca ? 'ใช่' : null, t.note].map(C.csvCell).join(',')));
  const r = C.buildImport(C.parseCsv(lines.join('\r\n')), ctxOf());
  assert.equal(r.errors.length, 0);
  assert.deepEqual(r.list.map(t => [t.qty, t.dca]), [[0.522966, true], [2, false]]);
});

test('index.html: ฟอร์มพอร์ตมีโหมดซื้อแบบ DCA และปุ่มขายทั้งหมดครบ', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.ok(html.includes('<option value="dca">'), 'ต้องมีตัวเลือกซื้อแบบ DCA');
  ['pfInvest', 'pfDcaPreview', 'pfSellAllBtn'].forEach(id => assert.ok(html.includes('id="' + id + '"'), 'ขาด #' + id));
  const field = (id) => html.match(new RegExp('<div class="form-field"[^>]*data-pf-types="([^"]*)"[^>]*>\\s*<label for="' + id + '"'));
  assert.deepEqual(field('pfInvest')[1].split(' '), ['dca']);
  assert.deepEqual(field('pfQty')[1].split(' ').sort(), ['buy', 'sell']);
  assert.deepEqual(field('pfPrice')[1].split(' ').sort(), ['buy', 'dca', 'sell']);
  assert.ok(/StockCalc\.sharesFromAmount/.test(html), 'ฟอร์มต้องคำนวณเศษหุ้นผ่าน calc.js');
});

test('เศษหุ้น: ส่วนต่างต่ำกว่า 0.0000001 หุ้นถือว่าเท่ากัน (กรอกเศษละเอียดเกิน 6 ตำแหน่ง)', () => {
  const buy = tx({ date: '2026-01-01', qty: 1.00000005, price: 10, dca: true });
  // ขายเกินที่ถือเพียง 5e-8 → ยอมรับและปิดสถานะเป็น 0 ไม่ใช่ error
  const a = C.computeHoldings([buy, tx({ date: '2026-02-01', type: 'sell', qty: 1.0000001, price: 12 })], TODAY);
  assert.equal(a.error, null); assert.equal(a.holdings.PTT.qty, 0); assert.equal(a.holdings.PTT.cost, 0);
  // ขาย 1 หุ้นเป๊ะ เหลือเศษ 5e-8 → ปัดเป็น 0 (ไม่ค้างหุ้นเศษฝุ่นในพอร์ต)
  const b = C.computeHoldings([buy, tx({ date: '2026-02-01', type: 'sell', qty: 1, price: 12 })], TODAY);
  assert.equal(b.error, null); assert.equal(b.holdings.PTT.qty, 0); assert.equal(b.holdings.PTT.cost, 0);
  // แต่เกินเกณฑ์ 1e-7 ต้องแจ้งว่าขายเกิน
  const c = C.computeHoldings([buy, tx({ date: '2026-02-01', type: 'sell', qty: 1.0000002, price: 12 })], TODAY);
  assert.ok(c.error);
});

// =============================================================== XIRR
test('xirr: ค่าที่คำนวณมือ', () => {
  // ลงทุน 1,000 ได้คืน 1,100 หลัง 365 วัน → 10% ต่อปีพอดี
  let r = C.xirr([{ date: '2021-01-01', amount: -1000 }, { date: '2022-01-01', amount: 1100 }]);
  close(r.rate, 10, 1e-9); assert.equal(r.days, 365);
  // ติดลบ: ลงทุน 100 เหลือ 50 หลัง 365 วัน → −50%
  close(C.xirr([{ date: '2021-01-01', amount: -100 }, { date: '2022-01-01', amount: 50 }]).rate, -50, 1e-9);
  // −100 (ปี 0), −100 (ปี 1), +230 (ปี 2): 230x² − 100x − 100 = 0 โดย x = 1/(1+r)
  const x = (100 + Math.sqrt(100 * 100 + 4 * 230 * 100)) / (2 * 230);
  r = C.xirr([{ date: '2021-01-01', amount: -100 }, { date: '2022-01-01', amount: -100 }, { date: '2023-01-01', amount: 230 }]);
  close(r.rate, (1 / x - 1) * 100, 1e-8);
  // ลงทุนครึ่งปี ได้ 5% ในครึ่งปี → ต่อปีมากกว่า 5% (ทบต้น)
  const half = C.xirr([{ date: '2021-01-01', amount: -100 }, { date: '2021-07-02', amount: 105 }]);   // 182 วัน
  close(half.rate, (Math.pow(1.05, 365 / 182) - 1) * 100, 1e-8);
});

test('xirr: ลำดับรายการไม่มีผล, คำนวณไม่ได้ต้องคืน null', () => {
  const f = [{ date: '2021-01-01', amount: -100 }, { date: '2022-01-01', amount: -100 }, { date: '2023-01-01', amount: 230 }];
  close(C.xirr(f.slice().reverse()).rate, C.xirr(f).rate, 1e-9);
  assert.equal(C.xirr([]), null);
  assert.equal(C.xirr([{ date: '2021-01-01', amount: -100 }]), null);
  assert.equal(C.xirr([{ date: '2021-01-01', amount: -100 }, { date: '2022-01-01', amount: -50 }]), null);   // ไม่มีเงินเข้า
  assert.equal(C.xirr([{ date: '2021-01-01', amount: 100 }, { date: '2022-01-01', amount: 50 }]), null);     // ไม่มีเงินออก
  assert.equal(C.xirr([{ date: '2021-01-01', amount: -100 }, { date: '2021-01-01', amount: 110 }]), null);   // วันเดียวกัน
  assert.equal(C.xirr(null), null);
});

test('xirr: ผลตอบแทนสูงมาก/ต่ำมากยังหาคำตอบได้ และยืนยันว่าคำตอบทำให้ NPV = 0 (สุ่ม 200 ชุด)', () => {
  const rnd = seq();
  for (let n = 0; n < 200; n++) {
    const flows = [{ date: '2020-01-01', amount: -(100 + rnd() * 900) }];
    const k = 1 + Math.floor(rnd() * 5);
    for (let i = 0; i < k; i++) flows.push({ date: '2020-' + String(2 + Math.floor(rnd() * 10)).padStart(2, '0') + '-15', amount: (rnd() < 0.5 ? -1 : 1) * rnd() * 300 });
    flows.push({ date: '2023-06-01', amount: 50 + rnd() * 3000 });
    const r = C.xirr(flows);
    if (r === null) continue;
    let npv = 0;
    const t0 = Date.UTC(2020, 0, 1) / 86400000;
    flows.forEach(f => { const p = f.date.split('-'); npv += f.amount / Math.pow(1 + r.rate / 100, (Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000 - t0) / 365); });
    assert.ok(Math.abs(npv) < 1e-4, 'NPV ควรเป็น 0 แต่ได้ ' + npv + ' ที่ชุด ' + n);
  }
  assert.ok(C.xirr([{ date: '2021-01-01', amount: -100 }, { date: '2021-02-01', amount: 200 }]).rate > 1000);   // +100% ใน 1 เดือน
});

test('portfolioFlows: ซื้อ=ออก ขาย/ปันผล/มูลค่าตลาด=เข้า และกรองตามหุ้น', () => {
  const list = [
    tx({ date: '2026-01-10', qty: 100, price: 10, fee: 5 }),
    tx({ date: '2026-03-10', type: 'sell', qty: 40, price: 12, fee: 3 }),
    tx({ date: '2026-05-10', type: 'dividend', amount: 20 }),
    tx({ symbol: 'KBANK', date: '2026-02-10', qty: 10, price: 100 })
  ];
  const f = C.portfolioFlows(list, ['PTT'], 700, TODAY);
  assert.deepEqual(f.map(x => [x.date, x.amount]), [['2026-01-10', -1005], ['2026-03-10', 477], ['2026-05-10', 20], [TODAY, 700]]);
  assert.equal(C.portfolioFlows(list, ['PTT'], 0, TODAY).length, 3);          // ขายหมดแล้ว ไม่มีมูลค่าคงเหลือ
  assert.equal(C.portfolioFlows(list, ['KBANK', 'PTT'], 1, TODAY).length, 5);
});

test('XIRR กับ DCA รายเดือน: ราคานิ่งแล้วได้ผลตอบแทนใกล้ 0 ราคาโตได้บวก', () => {
  const buys = [];
  for (let m = 1; m <= 12; m++) buys.push(tx({ date: '2025-' + String(m).padStart(2, '0') + '-10', qty: 10, price: 100, dca: true }));
  const h = C.computeHoldings(buys, '2026-01-10').holdings.PTT;
  const flat = C.xirr(C.portfolioFlows(buys, ['PTT'], h.qty * 100, '2026-01-10'));
  close(flat.rate, 0, 1e-6);
  const up = C.xirr(C.portfolioFlows(buys, ['PTT'], h.qty * 110, '2026-01-10'));
  assert.ok(up.rate > 10, 'มูลค่าเพิ่ม 10% แต่เงินทยอยลงทุน ผลต่อปีต้องมากกว่า 10%');
});

// =============================================================== แตกพาร์ / หุ้นปันผล
test('sanitizeTx: รายการปรับหุ้น (split)', () => {
  const ok = C.sanitizeTx({ date: '2026-03-01', symbol: 'ptt', type: 'split', factor: '2' }, newId);
  assert.equal(ok.type, 'split'); assert.equal(ok.factor, 2); assert.equal(ok.qty, null); assert.equal(ok.price, null); assert.equal(ok.fee, 0);
  assert.equal(C.sanitizeTx({ date: '2026-03-01', symbol: 'A', type: 'split', factor: 0.1 }, newId).factor, 0.1);        // รวมหุ้น 1:10
  [0, 1, -2, 1001, null, 'x'].forEach(f => assert.equal(C.sanitizeTx({ date: '2026-03-01', symbol: 'A', type: 'split', factor: f }, newId), null, 'factor ' + f));
  assert.equal(C.sanitizeTx({ date: '2026-03-01', symbol: 'A', type: 'buy', qty: 1, price: 1, factor: 2 }, newId).factor, null);
});

test('computeHoldings: แตกพาร์ 2:1 จำนวนหุ้นคูณ 2 ต้นทุนรวมเท่าเดิม ต้นทุนต่อหุ้นลดครึ่ง', () => {
  const r = C.computeHoldings([
    tx({ date: '2026-01-01', qty: 100, price: 50, fee: 10 }),
    tx({ date: '2026-02-01', type: 'split', factor: 2 })
  ], TODAY);
  const h = r.holdings.PTT;
  assert.equal(h.qty, 200); close(h.cost, 5010); close(h.cost / h.qty, 25.05); close(h.lastPrice, 25);
  // ขายหลังแตกพาร์ใช้ต้นทุนเฉลี่ยใหม่
  const r2 = C.computeHoldings([
    tx({ date: '2026-01-01', qty: 100, price: 50 }), tx({ date: '2026-02-01', type: 'split', factor: 2 }),
    tx({ date: '2026-03-01', type: 'sell', qty: 50, price: 30 })
  ], TODAY);
  close(r2.holdings.PTT.realized, 50 * 30 - 50 * 25); assert.equal(r2.holdings.PTT.qty, 150);
});

test('computeHoldings: หุ้นปันผล 10:1 (ตัวคูณ 1.1) และรวมหุ้น 1:10 (ตัวคูณ 0.1) กับเศษหุ้น', () => {
  let h = C.computeHoldings([tx({ qty: 1000, price: 20 }), tx({ date: '2026-02-01', type: 'split', factor: 1.1 })], TODAY).holdings.PTT;
  close(h.qty, 1100); close(h.cost, 20000); close(h.cost / h.qty, 20000 / 1100);
  h = C.computeHoldings([tx({ qty: 1000, price: 2 }), tx({ date: '2026-02-01', type: 'split', factor: 0.1 })], TODAY).holdings.PTT;
  close(h.qty, 100); close(h.cost, 2000); close(h.cost / h.qty, 20);
  // ขายหมดหลังปรับหุ้น ต้องไม่ติด "ขายเกิน"
  const r = C.computeHoldings([tx({ qty: 1000, price: 2 }), tx({ date: '2026-02-01', type: 'split', factor: 0.1 }), tx({ date: '2026-03-01', type: 'sell', qty: 100, price: 25 })], TODAY);
  assert.equal(r.error, null); assert.equal(r.holdings.PTT.qty, 0);
  // ขายตามจำนวนก่อนปรับหุ้นหลังวันปรับ → ขายเกิน
  const bad = C.computeHoldings([tx({ qty: 1000, price: 2 }), tx({ date: '2026-02-01', type: 'split', factor: 0.1 }), tx({ date: '2026-03-01', type: 'sell', qty: 1000, price: 25 })], TODAY);
  assert.ok(bad.error);
});

test('computeHoldings: วันเดียวกันนับการปรับหุ้นก่อนซื้อขาย (ราคาวันนั้นเป็นราคาหลังปรับ)', () => {
  const r = C.computeHoldings([
    tx({ date: '2026-01-01', qty: 100, price: 50 }),
    tx({ date: '2026-02-01', type: 'sell', qty: 200, price: 26 }),
    tx({ date: '2026-02-01', type: 'split', factor: 2 })
  ], TODAY);
  assert.equal(r.error, null); assert.equal(r.holdings.PTT.qty, 0); close(r.holdings.PTT.realized, 200 * 26 - 5000);
});

test('นำเข้า CSV: แตกพาร์ ใช้ตัวคูณหรือรูปแบบ ใหม่:เดิม', () => {
  assert.equal(C.parseRatio('2:1'), 2); assert.equal(C.parseRatio('1:10'), 0.1); assert.equal(C.parseRatio('1.1'), 1.1);
  assert.equal(C.parseRatio('0:5'), null); assert.equal(C.parseRatio('x'), null);
  assert.equal(C.normType('แตกพาร์'), 'split'); assert.equal(C.normType('หุ้นปันผล'), 'split'); assert.equal(C.normType('Split'), 'split');
  assert.equal(C.normType('ปันผล'), 'dividend');                                  // ปันผลเงินสดยังเป็น dividend
  const r = C.buildImport(rowsOf('date,symbol,side,qty,price,factor\n2026-01-01,PTT,buy,100,50,\n2026-02-01,PTT,แตกพาร์,,,2:1\n2026-03-01,PTT,split,,,1\n2026-04-01,PTT,bonus,,,1.1'), ctxOf());
  assert.deepEqual(r.list.map(t => [t.type, t.factor]), [['buy', null], ['split', 2], ['split', 1.1]]);
  assert.equal(r.errors.length, 1); assert.match(r.errors[0], /แถว 4/); assert.match(r.errors[0], /อัตรา/);
});

// =============================================================== โมเดลตามประเภทหุ้น
test('justifiedPbv: (ROE − g) ÷ (r − g)', () => {
  let r = C.justifiedPbv(50, 12, 5, 10);                     // (12−5)/(10−5) = 1.4
  close(r.pbv, 1.4); close(r.value, 70); assert.equal(r.g, 5);
  r = C.justifiedPbv(50, 12, 9, 10);                         // g ถูกจำกัดที่ 5 แม้ตั้ง Growth 9
  assert.equal(r.g, 5); close(r.pbv, 1.4);
  r = C.justifiedPbv(50, 12, 2, 10); close(r.pbv, 10 / 8);
  assert.equal(C.justifiedPbv(50, 4, 5, 10), null);          // ROE ไม่เกิน g
  assert.equal(C.justifiedPbv(50, 12, 5, 5.4), null);        // ผลตอบแทนที่ต้องการต้องมากกว่า g + 0.5
  assert.equal(C.justifiedPbv(0, 12, 5, 10), null);
  assert.equal(C.justifiedPbv(50, -3, 5, 10), null);
  assert.ok(C.justifiedPbv(50, 20, 5, 10).value > C.justifiedPbv(50, 12, 5, 10).value);   // ROE สูงกว่า → มูลค่าสูงกว่า
});

test('normalizedValue: กำไรเฉลี่ยทั้งวัฏจักร (รวมปีขาดทุน) จำกัด growth ไม่เกิน 3%', () => {
  const pts = [{ year: 2022, eps: 10 }, { year: 2023, eps: -2 }, { year: 2024, eps: 6 }, { year: 2025, eps: 4 }];   // เฉลี่ย 4.5
  const r = C.normalizedValue(pts, 12, 10);
  close(r.eps, 4.5); assert.equal(r.n, 4); assert.equal(r.g, 3);
  close(r.value, C.fairValueFor(4.5, 3, 10), 1e-9);
  assert.equal(C.normalizedValue(pts.slice(0, 2), 5, 10), null);                       // ข้อมูลน้อยกว่า 3 ปี
  assert.equal(C.normalizedValue([{ eps: -5 }, { eps: 1 }, { eps: 2 }], 5, 10), null);  // เฉลี่ยติดลบ
  assert.equal(C.normalizedValue(null, 5, 10), null);
  assert.equal(C.normalizedValue(pts, 1, 10).g, 1);                                    // growth ต่ำกว่า 3 ใช้ตามจริง
});

test('SECTOR_METHODS: ทุกกลุ่มมีวิธีที่เหมาะสมอย่างน้อย 1 วิธี และธนาคารใช้ P/BV–ROE', () => {
  Object.keys(C.SECTOR_METHODS).forEach(k => assert.ok(C.SECTOR_METHODS[k].length >= 1, k));
  assert.ok(C.SECTOR_METHODS.bank.includes('pbvroe')); assert.ok(C.SECTOR_METHODS.cyclical.includes('normeps'));
  assert.ok(C.SECTOR_METHODS.reit.includes('ddm'));
});

test('ฟอนต์: ไม่เรียกทรัพยากรออกนอกเครื่อง ไฟล์ฟอนต์ที่อ้างถึงมีอยู่จริง และ dist ฝังครบ', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.ok(!/fonts\.(googleapis|gstatic)\.com/.test(html), 'ต้องไม่เรียก Google Fonts');
  assert.ok(!/<(link|script|img)[^>]+(src|href)="https?:/.test(html), 'ต้องไม่โหลดทรัพยากรจากเว็บอื่น');
  const files = [...html.matchAll(/url\(fonts\/([\w.\-]+\.woff2)\)/g)].map(m => m[1]);
  assert.ok(files.length >= 8, 'ต้องมี @font-face อย่างน้อย 8 ชุด (ไทย+ละติน × 4 น้ำหนัก)');
  files.forEach(f => assert.ok(fs.existsSync(path.join(__dirname, 'fonts', f)), 'ไม่พบ fonts/' + f));
  assert.ok(fs.existsSync(path.join(__dirname, 'fonts', 'LICENSE-IBM-Plex-OFL.txt')), 'ต้องแนบสัญญาอนุญาตฟอนต์ (OFL)');
  const dist = path.join(__dirname, 'dist', 'index.html');
  if (fs.existsSync(dist)) {
    const d = fs.readFileSync(dist, 'utf8');
    assert.ok(!/url\(fonts\//.test(d), 'dist ต้องฝังฟอนต์แล้ว');
    assert.equal([...d.matchAll(/url\(data:font\/woff2;base64,/g)].length, files.length);
    assert.ok(!/src="calc\.js"/.test(d), 'dist ต้องฝัง calc.js แล้ว');
  }
});

test('index.html: ฟอร์มพอร์ตมีโหมดปรับหุ้น แก้ไขรายการ และกล่องเตือนสำรองข้อมูลครบ', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  ['pfSplitKind', 'pfRatioNew', 'pfRatioOld', 'pfSplitPreview', 'pfEditBar', 'pfEditCancel', 'pfSubmitBtn', 'backupBanner', 'backupNowBtn', 'backupSnoozeBtn', 'xcheckSector']
    .forEach(id => assert.ok(html.includes('id="' + id + '"'), 'ขาด #' + id));
  assert.ok(html.includes('<option value="split">'), 'ต้องมีประเภทปรับหุ้น');
  assert.ok(/StockCalc\.xirr/.test(html) && /StockCalc\.portfolioFlows/.test(html), 'ต้องคำนวณ XIRR ผ่าน calc.js');
  assert.ok(/StockCalc\.justifiedPbv/.test(html) && /StockCalc\.normalizedValue/.test(html) && /SECTOR_METHODS/.test(html), 'ต้องใช้โมเดลตามประเภทหุ้นจาก calc.js');
});

test('เอกสารและสัญญาอนุญาต: ไม่อ้างถึงไฟล์ที่ไม่มีในรีโป และไฟล์ที่ต้องมีครบ', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.ok(!/worker\.js/.test(html), 'ข้อความในแอพต้องไม่อ้างถึง worker.js ที่ไม่ได้อยู่ในรีโป');
  assert.ok(html.includes('docs/PROXY.md'), 'ข้อความในแอพต้องชี้ไปที่ docs/PROXY.md');
  ['LICENSE', 'docs/PROXY.md', 'tools/mock-proxy.js', 'README.md', 'fonts/LICENSE-IBM-Plex-OFL.txt'].forEach(f =>
    assert.ok(fs.existsSync(path.join(__dirname, f)), 'ขาดไฟล์ ' + f));
  const readme = fs.readFileSync(path.join(__dirname, 'README.md'), 'utf8');
  assert.ok(/actions\/workflows\/ci\.yml\/badge\.svg/.test(readme), 'README ต้องมีป้ายสถานะ CI');
  assert.ok(/ไม่ใช่คำแนะนำการลงทุน/.test(readme) && /ไม่ได้ตรวจกับงบจริง/.test(readme), 'README ต้องมีคำเตือนเรื่องข้อมูลตัวอย่างและไม่ใช่คำแนะนำ');
  assert.ok(/^MIT License/m.test(fs.readFileSync(path.join(__dirname, 'LICENSE'), 'utf8')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).license, 'MIT');
  // เอกสารต้องระบุทุก endpoint และรหัสข้อผิดพลาดที่แอพรู้จัก
  const doc = fs.readFileSync(path.join(__dirname, 'docs', 'PROXY.md'), 'utf8');
  ['/health', '/quote', '/fundamentals', 'ALLOWED_ORIGIN', 'no-key', 'rate', 'yahoo-429', 'yahoo-http-'].forEach(k => assert.ok(doc.includes(k), 'PROXY.md ไม่กล่าวถึง ' + k));
  const known = [...html.matchAll(/case '([a-z0-9\-]+)':\s*return '/g)].map(m => m[1]);
  ['no-key', 'auth', 'plan', 'rate', 'no-data', 'yahoo-no-data', 'yahoo-429'].forEach(c => { assert.ok(known.includes(c), 'แอพไม่รู้จักรหัส ' + c); assert.ok(doc.includes('`' + c + '`'), 'PROXY.md ไม่ระบุรหัส ' + c); });
});
