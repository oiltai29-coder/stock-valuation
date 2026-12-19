// ตัวจำลอง Proxy ราคา/งบ สำหรับ "ทดสอบฝั่งแอพ" เท่านั้น — ห้ามใช้เป็น Proxy จริง (ข้อมูลเป็นค่าสมมติ)
// ทำตามข้อกำหนดใน docs/PROXY.md ทุกข้อ ใช้ในเทสต์หน้าจอ (e2e) และใช้ลองเล่นเองได้:
//     node tools/mock-proxy.js 8787     แล้วนำ http://127.0.0.1:8787 ไปวางในช่อง Proxy ของแอพ (เปิดแอพจากไฟล์ในเครื่อง)
'use strict';
const http = require('node:http');

const DEFAULT_QUOTES = {
  'AAPL': { price: 250.5, currency: 'USD', time: 1797300000, prevClose: 248 },
  'PTT.BK': { price: 38.25, currency: 'THB', time: 1797300000, prevClose: 37.75 },
  'KBANK.BK': { price: 160, currency: 'THB', time: 1797300000, prevClose: 158 }
};
const DEFAULT_FUND = {
  'AAPL': { eps: 6.9, bvps: 4.2, dps: 1.0, source: 'Finnhub' },
  'PTT.BK': { eps: 5.4, bvps: 42.5, dps: 2.1, source: 'Yahoo Finance' }
};

// opts: quotes, fundamentals, errors {สัญลักษณ์: รหัสข้อผิดพลาด}, delays {สัญลักษณ์: มิลลิวินาที ถ้าอยู่ในคำขอจะตอบช้าตามนั้น},
//       allowedOrigin (ถ้าตั้ง จะตอบ 403 เมื่อ Origin ไม่ตรง และ CORS ไม่ตรง เหมือน Worker จริงที่ตั้ง ALLOWED_ORIGIN),
//       reject403 (ตอบ 403 ทุกคำขอ แต่ส่ง CORS ปกติ), finnhubKey (ค่าเริ่มต้น true), yahooFundamentals (ค่าเริ่มต้น true)
function createMockProxy(opts) {
  opts = opts || {};
  const quotes = opts.quotes || DEFAULT_QUOTES;
  const fundamentals = opts.fundamentals || DEFAULT_FUND;
  const errors = opts.errors || {};
  const delays = opts.delays || {};
  const log = [];
  const send = (res, status, body, origin) => {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': (opts.allowedOrigin && !opts.reject403) ? opts.allowedOrigin : (origin || '*'),
      'Access-Control-Allow-Headers': 'Accept, Content-Type',
      'Vary': 'Origin'
    });
    res.end(JSON.stringify(body));
  };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const origin = req.headers.origin;
    log.push({ method: req.method, path: u.pathname, symbols: u.searchParams.get('symbols'), origin: origin || null });
    if (req.method === 'OPTIONS') return send(res, 204, {}, origin);
    if (opts.reject403) return send(res, 403, { error: 'forbidden' }, origin);   // 403 พร้อม CORS ปกติ (แอพอ่านสถานะได้)
    if (opts.allowedOrigin && origin !== opts.allowedOrigin) return send(res, 403, { error: 'forbidden' }, origin);   // ACAO ไม่ตรง → เบราว์เซอร์บล็อกเป็น CORS
    const syms = (u.searchParams.get('symbols') || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 10);
    const wait = Math.max.apply(null, [0].concat(syms.map(x => delays[x] || 0)));   // ช้าตามสัญลักษณ์ที่ช้าที่สุดในคำขอ
    if (wait) await new Promise(r => setTimeout(r, wait));
    if (u.pathname === '/health') return send(res, 200, { ok: true, finnhubKey: opts.finnhubKey !== false, yahooFundamentals: opts.yahooFundamentals !== false }, origin);
    if (u.pathname === '/quote') {
      const out = {};
      syms.forEach(s => { if (quotes[s]) out[s] = quotes[s]; });
      return send(res, 200, { quotes: out }, origin);
    }
    if (u.pathname === '/fundamentals') {
      const out = {}, errs = {};
      syms.forEach(s => { if (fundamentals[s] && !errors[s]) out[s] = fundamentals[s]; else errs[s] = errors[s] || 'no-data'; });
      return send(res, 200, { fundamentals: out, errors: errs }, origin);
    }
    return send(res, 404, { error: 'not-found' }, origin);
  });
  return new Promise(resolve => server.listen(opts.port || 0, '127.0.0.1', () => {
    const port = server.address().port;
    resolve({ url: 'http://127.0.0.1:' + port, log: log, close: () => new Promise(r => { server.close(r); if (server.closeAllConnections) server.closeAllConnections(); }) });
  }));
}

module.exports = { createMockProxy, DEFAULT_QUOTES, DEFAULT_FUND };

if (require.main === module) {
  createMockProxy({ port: parseInt(process.argv[2], 10) || 8787 }).then(p => {
    console.log('ตัวจำลอง Proxy (ข้อมูลสมมติ ใช้ทดสอบเท่านั้น) พร้อมที่ ' + p.url);
    console.log('ลอง:  ' + p.url + '/health   ' + p.url + '/quote?symbols=AAPL,PTT.BK');
  });
}
