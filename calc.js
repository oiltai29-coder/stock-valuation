/*
 * calc.js — ส่วนคำนวณล้วน ๆ ของโปรแกรมวิเคราะห์หุ้น (ไม่แตะ DOM ไม่อ่านเวลา/ที่เก็บข้อมูลเอง)
 *
 * ใช้ได้สองทาง:
 *   - เบราว์เซอร์:  โหลดด้วยแท็ก script ที่ชี้ไปที่ calc.js แล้วเรียก StockCalc.fairValueFor(...)
 *   - Node (เทสต์): const C = require('./calc.js')
 *
 * กติกา: ฟังก์ชันที่ต้องใช้ "วันนี้" หรือ "เกณฑ์ที่ผู้ใช้ตั้ง" จะรับเป็นพารามิเตอร์เสมอ
 *        เพื่อให้เทสต์ได้ผลเหมือนเดิมทุกวัน
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StockCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- พื้นฐาน
  function cleanNum(v) {
    var n = parseFloat(v);
    return Number.isFinite(n) ? n : null;
  }
  function normSymbol(sym) {
    return String(sym || '').trim().toUpperCase().replace(/[^A-Z0-9.\-&]/g, '');
  }

  // ---------------------------------------------------------------- มูลค่า
  var STATUS_TEXT = { undervalued: 'ต่ำกว่ามูลค่า', fair: 'มูลค่าเหมาะสม', overvalued: 'สูงกว่ามูลค่า' };

  // ราคาเหมาะสม: คิดลดกำไร 5 ปี + มูลค่าปลายทาง (terminal multiple จำกัด 8–25 เท่า)
  function fairValueFor(eps, growthPct, discountPct) {
    var g = growthPct / 100;
    var r = discountPct / 100;
    var pvCashFlows = 0;
    var projectedEps = eps;
    for (var yr = 1; yr <= 5; yr++) {
      projectedEps = projectedEps * (1 + g);
      pvCashFlows += projectedEps / Math.pow(1 + r, yr);
    }
    var terminalMultiple = Math.max(8, Math.min(25, (1 / r) * (1 + g * 0.5)));
    var pvTerminal = (projectedEps * terminalMultiple) / Math.pow(1 + r, 5);
    return pvCashFlows + pvTerminal;
  }

  // crit = { mosCheap: 15, mosPricey: -10 }  (MOS เป็น %)
  function statusOfMos(mos, crit) {
    return mos >= crit.mosCheap ? 'undervalued' : (mos >= crit.mosPricey ? 'fair' : 'overvalued');
  }

  // ราคาที่ส่วนเผื่อความปลอดภัยถึงเกณฑ์ "ถูก" พอดี
  function buyBelowOf(fairValue, mosCheap) {
    return (fairValue !== null && fairValue !== undefined && fairValue > 0) ? fairValue * (1 - mosCheap / 100) : null;
  }

  // อัตราส่วนหลักทั้งหมด inp = { price, eps, bvps, dps, growth, discount, de, fcf } (ค่าที่อ่านจากช่องกรอกได้ NaN)
  function computeMetrics(inp, crit) {
    var price = inp.price, eps = inp.eps, bvps = inp.bvps, dps = inp.dps;
    var growth = inp.growth, discount = inp.discount;
    var hasPrice = Number.isFinite(price) && price > 0;
    var hasEps = Number.isFinite(eps) && eps > 0;
    var hasBvps = Number.isFinite(bvps) && bvps > 0;
    var hasDps = Number.isFinite(dps) && dps >= 0;

    var pe = (hasPrice && hasEps) ? (price / eps) : null;
    var pbv = (hasPrice && hasBvps) ? (price / bvps) : null;
    var divYield = (hasPrice && hasDps) ? ((dps / price) * 100) : null;
    var roe = (hasEps && hasBvps) ? ((eps / bvps) * 100) : null;
    var peg = (pe !== null && growth > 0) ? (pe / growth) : null;

    var fairValue = (hasEps && discount > 0) ? fairValueFor(eps, growth, discount) : null;

    var mos = null;
    if (fairValue !== null && fairValue > 0 && hasPrice) {
      mos = ((fairValue - price) / fairValue) * 100;
    }

    var statusText = 'รอการกรอกข้อมูล';
    var statusClass = '';
    if (mos !== null) {
      statusClass = statusOfMos(mos, crit);
      statusText = STATUS_TEXT[statusClass];
    }

    return {
      price: hasPrice ? price : null,
      eps: Number.isFinite(eps) ? eps : null,
      bvps: hasBvps ? bvps : null,
      dps: hasDps ? dps : null,
      growth: growth,
      discount: discount,
      pe: pe, pbv: pbv, divYield: divYield, roe: roe, peg: peg,
      fairValue: fairValue,
      de: Number.isFinite(inp.de) && inp.de >= 0 ? inp.de : null,
      fcf: Number.isFinite(inp.fcf) ? inp.fcf : null,
      mos: mos,
      statusText: statusText,
      statusClass: statusClass
    };
  }

  // วิธีเทียบ: Graham Number
  function grahamNumber(eps, bvps) {
    return (eps !== null && eps > 0 && bvps !== null && bvps > 0) ? Math.sqrt(22.5 * eps * bvps) : null;
  }

  // วิธีเทียบ: โมเดลปันผล (Gordon) — การเติบโตของปันผลระยะยาวจำกัดไม่เกิน 4%
  // คืน { value, gDiv } โดย value = null เมื่อใช้ไม่ได้
  function ddmValue(dps, growthPct, discountPct) {
    var gDiv = Math.min(growthPct, 4);
    if (dps !== null && dps > 0 && discountPct > gDiv + 0.5) {
      return { value: dps * (1 + gDiv / 100) / ((discountPct - gDiv) / 100), gDiv: gDiv };
    }
    return { value: null, gDiv: gDiv };
  }

  // แกนของตารางความอ่อนไหว (ปัดเป็น 0.5 ตัดค่าซ้ำจากการ clamp)
  function sensitivityAxes(growth, discount) {
    var uniq = function (arr) { return arr.filter(function (v, i) { return arr.indexOf(v) === i; }); };
    var round = function (v) { return Math.round(v * 2) / 2; };
    return {
      gs: uniq([-4, -2, 0, 2, 4].map(function (d) { return round(Math.max(0, growth + d)); })),
      rs: uniq([-2, -1, 0, 1, 2].map(function (d) { return round(Math.max(1, discount + d)); })),
      round: round
    };
  }

  // 3 สถานการณ์: แย่ / ปกติ / ดี
  function scenarioCases(growth, discount) {
    return [
      { key: 'bad',  name: 'กรณีแย่',  g: Math.max(0, growth - 3), r: discount + 1 },
      { key: 'base', name: 'กรณีปกติ', g: growth, r: discount },
      { key: 'good', name: 'กรณีดี',   g: growth + 3, r: Math.max(1, discount - 1) }
    ];
  }

  // วิธีสำหรับกลุ่มที่โมเดลคิดลดกำไรไม่เหมาะ ------------------------------------
  // P/BV ที่สมเหตุสมผล (Justified P/BV) = (ROE − g) ÷ (ผลตอบแทนที่ต้องการ − g)   ใช้กับธนาคาร/การเงิน
  // g ระยะยาวจำกัดไม่เกิน 5% ต้องมี ROE > g และผลตอบแทนที่ต้องการ > g + 0.5
  function justifiedPbv(bvps, roePct, growthPct, discountPct) {
    if (!(bvps > 0) || !(roePct > 0)) return null;
    var g = Math.min(growthPct, 5);
    if (!(discountPct > g + 0.5) || !(roePct > g)) return null;
    var pbv = (roePct - g) / (discountPct - g);
    return { value: bvps * pbv, pbv: pbv, g: g };
  }

  // กำไรเฉลี่ยทั้งช่วง (Normalized EPS) ใช้กับหุ้นวัฏจักร: เฉลี่ยทุกปีที่มี (รวมปีขาดทุน) ต้องมีอย่างน้อย 3 ปีและค่าเฉลี่ยเป็นบวก
  // แล้วคิดลดด้วยการเติบโตที่จำกัดไม่เกิน 3% (กำไรวัฏจักรไม่ควรโตต่อเนื่องเร็ว)
  function normalizedValue(pts, growthPct, discountPct) {
    if (!pts || pts.length < 3 || !(discountPct > 0)) return null;
    var mean = pts.reduce(function (a, q) { return a + q.eps; }, 0) / pts.length;
    if (!(mean > 0)) return null;
    var g = Math.min(growthPct, 3);
    return { value: fairValueFor(mean, g, discountPct), eps: mean, n: pts.length, g: g };
  }

  // วิธีที่เหมาะกับแต่ละกลุ่ม (ใช้ติดดาวในตารางเทียบวิธี)
  var SECTOR_METHODS = {
    general:  ['dcf', 'fcf'],
    bank:     ['pbvroe', 'ddm'],
    tech:     ['dcf', 'fcf'],
    cyclical: ['normeps', 'graham'],
    consumer: ['dcf', 'fcf'],
    utility:  ['ddm', 'dcf'],
    reit:     ['ddm']
  };

  // ---- ผลตอบแทนถ่วงเวลาตามจังหวะลงเงิน (XIRR) ----
  // flows = [{ date:'YYYY-MM-DD', amount }]  เงินออก = ติดลบ เงินเข้า/มูลค่าปัจจุบัน = บวก
  // คืน { rate: % ต่อปี, days } หรือ null ถ้าคำนวณไม่ได้ (ไม่มีทั้งเงินออกและเงินเข้า, ช่วงเวลาสั้นเกิน 1 วัน ฯลฯ)
  function dayNumber(iso) { var p = iso.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000; }
  function xirr(flows) {
    if (!flows || flows.length < 2) return null;
    var hasNeg = flows.some(function (f) { return f.amount < 0; });
    var hasPos = flows.some(function (f) { return f.amount > 0; });
    if (!hasNeg || !hasPos) return null;
    var t0 = Math.min.apply(null, flows.map(function (f) { return dayNumber(f.date); }));
    var t1 = Math.max.apply(null, flows.map(function (f) { return dayNumber(f.date); }));
    if (t1 - t0 < 1) return null;
    var pts = flows.map(function (f) { return { t: (dayNumber(f.date) - t0) / 365, a: f.amount }; });
    var npv = function (r) { var s = 0; for (var i = 0; i < pts.length; i++) s += pts[i].a / Math.pow(1 + r, pts[i].t); return s; };
    var lo = -0.999999, hi = 1;
    var flo = npv(lo), fhi = npv(hi);
    var guard = 0;
    while (flo * fhi > 0 && hi < 1e7 && guard++ < 60) { hi *= 2; fhi = npv(hi); }
    if (!(flo * fhi < 0)) return null;
    for (var i = 0; i < 300; i++) {
      var mid = (lo + hi) / 2, fm = npv(mid);
      if (fm === 0) { lo = hi = mid; break; }
      if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
    }
    return { rate: ((lo + hi) / 2) * 100, days: Math.round(t1 - t0) };
  }

  // กระแสเงินสดของพอร์ต (ทุกหุ้นใน symbols) + มูลค่าตลาดวันนี้เป็นเงินเข้าก้อนสุดท้าย
  function portfolioFlows(txs, symbols, marketValue, today) {
    var set = {}; symbols.forEach(function (s) { set[s] = true; });
    var flows = [];
    txs.forEach(function (t) {
      if (!set[t.symbol]) return;
      if (t.type === 'buy') flows.push({ date: t.date, amount: -(t.qty * t.price + t.fee) });
      else if (t.type === 'sell') flows.push({ date: t.date, amount: t.qty * t.price - t.fee });
      else if (t.type === 'dividend') flows.push({ date: t.date, amount: t.amount });
    });
    if (marketValue > 0) flows.push({ date: today, amount: marketValue });
    return flows;
  }

  // ---------------------------------------------------------------- ทำนาย 3/5 ปี
  function projectFuture(price, eps, dps, growthPct, years) {
    var g = growthPct / 100;
    var epsN = eps * Math.pow(1 + g, years);
    var priceN = price * Math.pow(1 + g, years);
    var divAccum = 0;
    for (var i = 1; i <= years; i++) divAccum += dps * Math.pow(1 + g, i);
    return { eps: epsN, price: priceN, divAccum: divAccum, totalReturn: ((priceN + divAccum - price) / price) * 100 };
  }

  // ---------------------------------------------------------------- DCA
  function simulateDca(opts) {
    var gYear = opts.growth / 100;
    var r = gYear / 12;
    var fee = (opts.feePct || 0) / 100;
    var tax = (opts.taxPct || 0) / 100;
    var budget = opts.fx ? opts.amountThb / opts.fx : opts.amountThb;   // งบต่อเดือนในสกุลเงินของหุ้น
    var shares = 0, cash = 0, divCash = 0, divNet = 0, feeTotal = 0, price = opts.price0;
    var buyWith = function (money) {
      if (opts.whole) {
        cash += money;
        var n = Math.floor(cash / (price * (1 + fee)) + 1e-9);
        shares += n;
        feeTotal += n * price * fee;
        cash -= n * price * (1 + fee);
      } else {
        shares += money / (price * (1 + fee));
        feeTotal += money - money / (1 + fee);
      }
    };
    for (var m = 1; m <= opts.months; m++) {
      price = opts.price0 * Math.pow(1 + r, m);
      buyWith(budget);
      // ปันผลจ่ายปีละครั้ง ตามจำนวนหุ้นที่ถือ ณ สิ้นปี และโตตามอัตราเดียวกับกำไร
      if (opts.divMode !== 'none' && opts.dps > 0 && m % 12 === 0) {
        var net = shares * opts.dps * Math.pow(1 + gYear, m / 12) * (1 - tax);
        divNet += net;
        if (opts.divMode === 'reinvest') buyWith(net); else divCash += net;
      }
    }
    var fxMul = opts.fx || 1;
    var valueLocal = shares * price + cash + divCash;
    var principalThb = opts.amountThb * opts.months;
    var valueThb = valueLocal * fxMul;
    return { shares: shares, cashLocal: cash + divCash, cashThb: (cash + divCash) * fxMul, finalPriceLocal: price, finalPriceThb: price * fxMul,
             valueLocal: valueLocal, valueThb: valueThb, principalThb: principalThb, profitThb: valueThb - principalThb,
             profitPct: ((valueThb - principalThb) / principalThb) * 100,
             divNetLocal: divNet, divNetThb: divNet * fxMul, feeThb: feeTotal * fxMul };
  }

  // ---------------------------------------------------------------- ข้อมูลย้อนหลัง (CAGR / P/E band)
  // inp = { year, eps: [5], price: [5], currentEps }  (ค่าว่างเป็น null)
  function analyzeHistory(inp) {
    var E = inp.year;
    var pts = [];
    inp.eps.forEach(function (v, i) { if (v !== null) pts.push({ year: E - 5 + i, eps: v }); });
    if (inp.currentEps !== null) pts.push({ year: E, eps: inp.currentEps });
    var out = { pts: pts, cagr: null, cagrYears: 0, rises: 0, steps: 0, lossYears: 0, pes: [], band: null };
    out.lossYears = pts.filter(function (q) { return q.eps <= 0; }).length;
    for (var k = 1; k < pts.length; k++) { out.steps++; if (pts[k].eps > pts[k - 1].eps) out.rises++; }
    var first = pts.find(function (q) { return q.eps > 0; });
    var last = pts[pts.length - 1];
    if (first && last && last !== first && last.eps > 0 && last.year - first.year >= 2) {
      out.cagrYears = last.year - first.year;
      out.cagr = (Math.pow(last.eps / first.eps, 1 / out.cagrYears) - 1) * 100;
    }
    inp.eps.forEach(function (e, i) {
      var pr = inp.price[i];
      if (e !== null && e > 0 && pr !== null) out.pes.push({ year: E - 5 + i, pe: pr / e });
    });
    if (out.pes.length >= 2) {
      var v = out.pes.map(function (o) { return o.pe; });
      out.band = { mean: v.reduce(function (a, b) { return a + b; }, 0) / v.length, min: Math.min.apply(null, v), max: Math.max.apply(null, v) };
    }
    return out;
  }

  // ค่า Growth ที่เสนอจาก CAGR: ปัดครึ่งหน่วย ไม่ต่ำกว่า 0 ไม่เกิน 30 (ช่วงของแถบเลื่อน)
  function suggestGrowth(cagr) {
    return Math.max(0, Math.min(30, Math.round(cagr * 2) / 2));
  }

  // ---------------------------------------------------------------- ตารางเปรียบเทียบ: คิดใหม่เมื่อราคาเปลี่ยน
  // คืนเฉพาะฟิลด์ที่เปลี่ยน (ผู้เรียกเป็นคนเขียนทับ item)
  function recalcAtPrice(item, price, crit) {
    var pe = item.eps > 0 ? price / item.eps : null;
    var mos = item.fairValue > 0 ? ((item.fairValue - price) / item.fairValue) * 100 : null;
    var statusClass = mos !== null ? statusOfMos(mos, crit) : '';
    return {
      price: price,
      pe: pe,
      pbv: item.bvps > 0 ? price / item.bvps : null,
      divYield: (item.dps !== null && item.dps !== undefined && item.dps >= 0) ? (item.dps / price) * 100 : null,
      peg: (pe !== null && item.growth > 0) ? pe / item.growth : null,
      mos: mos,
      statusClass: statusClass,
      statusText: statusClass ? STATUS_TEXT[statusClass] : 'รอการกรอกข้อมูล'
    };
  }

  // ---------------------------------------------------------------- CSV / พอร์ต
  function csvCell(v) {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 1e8) / 1e8) : '';   // 8 ตำแหน่ง: เศษหุ้น 6 ตำแหน่งต้องไม่ถูกปัด
    var t = String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;   // กันสูตรใน Excel / Sheets
    return '"' + t.replace(/"/g, '""') + '"';
  }

  function isTruthy(v) {
    if (v === true || v === 1) return true;
    return typeof v === 'string' && /^(true|1|yes|y|ใช่|dca)$/i.test(v.trim());
  }

  // ซื้อตามจำนวนเงิน (DCA เศษหุ้น): จำนวนเงินที่จ่ายจริงรวมค่าธรรมเนียม → จำนวนหุ้น (ปัดทศนิยม 6 ตำแหน่ง)
  // คืน null ถ้าคำนวณไม่ได้ (เงินไม่เกินค่าธรรมเนียม หรือราคาไม่ถูกต้อง)
  function sharesFromAmount(amount, price, fee) {
    fee = fee || 0;
    if (!(amount > fee) || !(price > 0)) return null;
    var q = Math.round(((amount - fee) / price) * 1e6) / 1e6;
    return q > 0 ? q : null;
  }

  // สรุปการซื้อแบบ DCA ของหุ้นตัวหนึ่ง (เฉพาะรายการที่ติดธง dca)
  function dcaStats(txs, symbol) {
    var buys = txs.filter(function (t) { return t.symbol === symbol && t.type === 'buy' && t.dca; });
    if (!buys.length) return null;
    var invested = buys.reduce(function (a, t) { return a + t.qty * t.price + (t.fee || 0); }, 0);
    var dates = buys.map(function (t) { return t.date; }).sort();
    return { count: buys.length, invested: invested, avg: invested / buys.length, first: dates[0], last: dates[dates.length - 1] };
  }

  // tx: { id, date:'YYYY-MM-DD', symbol, type:'buy|sell|dividend', currency, qty, price, fee, amount, gross, tax, note }
  // newId: ฟังก์ชันสร้าง id เมื่อรายการไม่มี id
  function sanitizeTx(t, newId) {
    if (!t || typeof t !== 'object') return null;
    var type = (t.type === 'buy' || t.type === 'sell' || t.type === 'dividend' || t.type === 'split') ? t.type : null;
    var date = typeof t.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.date) ? t.date : null;
    var symbol = normSymbol(t.symbol);
    if (!type || !date || !symbol) return null;
    var qty = cleanNum(t.qty), price = cleanNum(t.price), fee = cleanNum(t.fee), amount = cleanNum(t.amount);
    var factor = cleanNum(t.factor);
    if (type === 'dividend') { if (amount === null || amount <= 0) return null; }
    else if (type === 'split') { if (factor === null || !(factor > 0) || factor === 1 || factor > 1000) return null; }
    else if (qty === null || qty <= 0 || price === null || price < 0) return null;
    return {
      id: (typeof t.id === 'string' && t.id) ? t.id.slice(0, 40) : newId(),
      date: date, symbol: symbol, type: type, currency: t.currency === 'USD' ? 'USD' : 'THB',
      qty: (type === 'dividend' || type === 'split') ? null : qty, price: (type === 'dividend' || type === 'split') ? null : price,
      fee: (type === 'dividend' || type === 'split') ? 0 : ((fee !== null && fee > 0) ? fee : 0),
      factor: type === 'split' ? factor : null,
      amount: type === 'dividend' ? amount : null,
      gross: (type === 'dividend' && cleanNum(t.gross) > 0) ? cleanNum(t.gross) : null,
      tax: (type === 'dividend' && cleanNum(t.tax) > 0) ? cleanNum(t.tax) : null,
      dca: type === 'buy' && isTruthy(t.dca),
      note: typeof t.note === 'string' ? t.note.slice(0, 80) : ''
    };
  }

  // เศษหุ้นละเอียดถึง 6 ตำแหน่ง: ความต่างไม่เกินนี้ถือว่าเท่ากัน (กันปัญหาทศนิยมตอนขายหมดพอร์ต)
  var QTY_EPS = 1e-7;

  // ต้นทุนเฉลี่ยแบบถัวเฉลี่ยถ่วงน้ำหนัก ค่าธรรมเนียมซื้อรวมในต้นทุน ค่าธรรมเนียมขายหักจากรายรับ
  // today = 'YYYY-MM-DD' ใช้ตัดช่วงปันผล 12 เดือนล่าสุด
  // error (ถ้ามี) = { symbol, date, qty, held } เมื่อขายมากกว่าที่ถืออยู่ ณ วันนั้น
  function computeHoldings(txs, today) {
    var sorted = txs.map(function (t, i) { return { t: t, i: i }; }).sort(function (a, b) {
      if (a.t.date !== b.t.date) return a.t.date < b.t.date ? -1 : 1;
      var rank = { split: -1, buy: 0, dividend: 1, sell: 2 };      // วันเดียวกัน: ปรับหุ้นก่อน แล้วซื้อ ปันผล ขาย
      return rank[a.t.type] - rank[b.t.type] || a.i - b.i;
    }).map(function (o) { return o.t; });
    var p = today.split('-');
    var ya = new Date(+p[0], +p[1] - 1, +p[2]); ya.setFullYear(ya.getFullYear() - 1);
    var cut = ya.getFullYear() + '-' + String(ya.getMonth() + 1).padStart(2, '0') + '-' + String(ya.getDate()).padStart(2, '0');
    var h = {};
    var error = null;
    sorted.forEach(function (t) {
      if (error) return;
      var st = h[t.symbol] || (h[t.symbol] = { symbol: t.symbol, currency: t.currency, qty: 0, cost: 0, bought: 0, realized: 0, div: 0, div12: 0, tax: 0, lastPrice: null });
      if (t.type === 'split') {
        // แตกพาร์ / หุ้นปันผล: จำนวนหุ้นคูณตามอัตรา ต้นทุนรวมไม่เปลี่ยน (ต้นทุนต่อหุ้นจึงลดลงตามสัดส่วน)
        st.qty *= t.factor;
        if (st.lastPrice !== null) st.lastPrice /= t.factor;
      } else if (t.type === 'buy') {
        var c = t.qty * t.price + t.fee;
        st.qty += t.qty; st.cost += c; st.bought += c; st.lastPrice = t.price;
      } else if (t.type === 'sell') {
        if (t.qty > st.qty + QTY_EPS) {
          error = { symbol: t.symbol, date: t.date, qty: t.qty, held: st.qty };
          return;
        }
        var out = (st.cost / st.qty) * t.qty;
        st.realized += (t.qty * t.price - t.fee) - out;
        st.cost -= out; st.qty -= t.qty; st.lastPrice = t.price;
        if (st.qty < QTY_EPS) { st.qty = 0; st.cost = 0; }
      } else {
        st.div += t.amount;
        st.tax += t.tax || 0;
        if (t.date >= cut) st.div12 += t.amount;
      }
    });
    return { holdings: h, error: error };
  }

  // ---- นำเข้า CSV ----
  var ALIASES = {
    date: ['วันที่', 'date', 'tradedate', 'วันที่ซื้อขาย', 'วันที่ทำรายการ', 'วันที่ซื้อ', 'transactiondate'],
    symbol: ['ชื่อย่อหุ้น', 'symbol', 'ticker', 'หลักทรัพย์', 'security', 'securities', 'หุ้น', 'ชื่อหลักทรัพย์', 'stock', 'instrument', 'ชื่อย่อ'],
    type: ['ประเภท', 'type', 'side', 'action', 'buysell', 'ซื้อขาย', 'รายการ', 'ประเภทรายการ', 'transactiontype'],
    currency: ['สกุลเงิน', 'currency', 'ccy', 'สกุล'],
    qty: ['จำนวนหุ้น', 'จำนวน', 'qty', 'quantity', 'shares', 'volume', 'units', 'จำนวนหน่วย', 'matchedvolume'],
    price: ['ราคาต่อหุ้น', 'ราคา', 'price', 'avgprice', 'averageprice', 'ราคาเฉลี่ย', 'ราคาซื้อขาย', 'matchedprice', 'unitprice'],
    fee: ['ค่าธรรมเนียม', 'fee', 'fees', 'commission', 'ค่าคอมมิชชั่น', 'ค่านายหน้า', 'ค่าธรรมเนียมรวม'],
    amount: ['ปันผลที่ได้รับ', 'ปันผลสุทธิ', 'amount', 'netamount', 'ยอดสุทธิ', 'dividend', 'netdividend', 'จำนวนเงิน'],
    gross: ['ปันผลก่อนภาษี', 'gross', 'grossamount', 'grossdividend', 'ยอดก่อนภาษี'],
    tax: ['ภาษีที่หัก', 'ภาษี', 'tax', 'withholdingtax', 'ภาษีหักณที่จ่าย', 'wht'],
    invest: ['เงินลงทุน', 'จำนวนเงินที่ลงทุน', 'invest', 'invested', 'investment', 'investedamount', 'cashamount', 'จำนวนเงินซื้อ', 'มูลค่าซื้อ'],
    dca: ['dca', 'ซื้อแบบdca', 'ซื้อตามจำนวนเงิน'],
    factor: ['อัตราปรับหุ้น', 'factor', 'ratio', 'splitratio', 'อัตราแตกพาร์'],
    note: ['หมายเหตุ', 'note', 'notes', 'remark', 'remarks', 'memo', 'comment']
  };
  var ALIAS_LABEL = { date: 'วันที่', symbol: 'ชื่อหุ้น', type: 'ประเภท', currency: 'สกุลเงิน', qty: 'จำนวนหุ้น', price: 'ราคา', fee: 'ค่าธรรมเนียม', invest: 'เงินลงทุน', dca: 'DCA', factor: 'อัตราปรับหุ้น', amount: 'ปันผลสุทธิ', gross: 'ปันผลก่อนภาษี', tax: 'ภาษี', note: 'หมายเหตุ' };

  function normHeader(h) { return String(h || '').toLowerCase().replace(/[\s_\-\/\.()]/g, ''); }

  function parseCsv(text) {
    text = text.replace(/^\uFEFF/, '');
    var first = text.split(/\r?\n/, 1)[0] || '';
    var count = function (ch) { var n = 0, q = false; for (var i = 0; i < first.length; i++) { var c = first[i]; if (c === '"') q = !q; else if (!q && c === ch) n++; } return n; };
    var delim = [',', ';', '\t'].map(function (d) { return [d, count(d)]; }).sort(function (a, b) { return b[1] - a[1]; })[0][0];
    var rows = [];
    var row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); cur = '';
        if (row.some(function (x) { return x.trim() !== ''; })) rows.push(row);
        row = [];
      } else cur += c;
    }
    row.push(cur);
    if (row.some(function (x) { return x.trim() !== ''; })) rows.push(row);
    return rows;
  }
  // รองรับ YYYY-MM-DD, YYYY/MM/DD, DD/MM/YYYY (วัน/เดือน/ปี) และปี พ.ศ.
  function parseDate(v) {
    v = String(v || '').trim().split(/[ T]/)[0];
    var y, mo, d, m;
    if ((m = v.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = v.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
    else return null;
    if (y > 2400) y -= 543;
    if (mo < 1 || mo > 12 || d < 1 || d > new Date(y, mo, 0).getDate()) return null;
    return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  function parseNum(v) {
    var t = String(v === undefined || v === null ? '' : v).trim().replace(/^'(?=[=+\-@])/, '').replace(/[,\s฿$]/g, '');
    if (t === '') return null;
    var n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  // อัตรา: ตัวเลข (2, 0.1) หรือ "ใหม่:เดิม" (2:1 = 2 เท่า, 1:10 = 0.1 เท่า)
  function parseRatio(v) {
    var t = String(v === undefined || v === null ? '' : v).trim();
    var m = t.match(/^([\d.,]+)\s*[:\/]\s*([\d.,]+)$/);
    if (m) { var a = parseNum(m[1]), b = parseNum(m[2]); return (a > 0 && b > 0) ? a / b : null; }
    return parseNum(t);
  }
  function normType(v) {
    var t = String(v || '').toLowerCase().trim();
    if (!t) return null;
    if (t.indexOf('split') >= 0 || t.indexOf('แตกพาร์') >= 0 || t.indexOf('ปรับหุ้น') >= 0 || t.indexOf('bonus') >= 0 || t.indexOf('หุ้นปันผล') >= 0) return 'split';
    if (t.indexOf('div') >= 0 || t.indexOf('ปันผล') >= 0) return 'dividend';
    if (t === 'b' || t.indexOf('buy') >= 0 || t.indexOf('ซื้อ') >= 0 || t.indexOf('purchase') >= 0) return 'buy';
    if (t === 's' || t.indexOf('sell') >= 0 || t.indexOf('ขาย') >= 0) return 'sell';
    return null;
  }
  function txKey(t) { return [t.date, t.symbol, t.type, t.qty, t.price, t.fee, t.amount, t.factor || ''].join('|'); }

  // ctx = { existing: [tx], today:'YYYY-MM-DD', marketOf(symbol) → 'US'|'TH'|null, newId() }
  function buildImport(rows, ctx) {
    var head = rows[0].map(normHeader);
    var idx = {}, mapped = [];
    Object.keys(ALIASES).forEach(function (k) {
      idx[k] = head.findIndex(function (h) { return ALIASES[k].indexOf(h) >= 0; });
      if (idx[k] >= 0) mapped.push(ALIAS_LABEL[k] + ' ← "' + rows[0][idx[k]].trim() + '"');
    });
    var missing = ['date', 'symbol', 'type'].filter(function (k) { return idx[k] < 0; }).map(function (k) { return ALIAS_LABEL[k]; });
    if (missing.length) return { fatal: 'ไม่พบคอลัมน์ที่จำเป็น: ' + missing.join(', ') + ' (พบหัวคอลัมน์: ' + rows[0].map(function (h) { return h.trim(); }).join(' | ') + ')', mapped: mapped };
    var existing = {};
    ctx.existing.forEach(function (t) { existing[txKey(t)] = true; });
    var curOf = {};
    ctx.existing.forEach(function (t) { curOf[t.symbol] = t.currency; });
    var list = [], errors = [];
    var dup = 0;
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i];
      var cell = function (k) { return idx[k] >= 0 ? String(r[idx[k]] === undefined ? '' : r[idx[k]]).trim().replace(/^'(?=[=+\-@])/, '') : ''; };
      var bad = function (msg) { errors.push('แถว ' + (i + 1) + ': ' + msg); };
      var type = normType(cell('type'));
      if (!type) { bad('อ่านประเภทรายการไม่ได้ ("' + cell('type') + '")'); continue; }
      var date = parseDate(cell('date'));
      if (!date) { bad('อ่านวันที่ไม่ได้ ("' + cell('date') + '")'); continue; }
      if (date > ctx.today) { bad('วันที่อยู่ในอนาคต'); continue; }
      var symbol = normSymbol(cell('symbol'));
      if (!symbol) { bad('ไม่มีชื่อหุ้น'); continue; }
      var cur = null;
      var cc = cell('currency');
      if (/usd|\$|ดอลลาร์/i.test(cc)) cur = 'USD'; else if (/thb|฿|บาท/i.test(cc)) cur = 'THB';
      if (!cur) cur = curOf[symbol] || (ctx.marketOf(symbol) === 'US' ? 'USD' : 'THB');
      if (curOf[symbol] && curOf[symbol] !== cur) { bad(symbol + ' ใช้สกุลเงินไม่ตรงกับรายการที่มีอยู่'); continue; }
      var raw = { id: ctx.newId(), date: date, symbol: symbol, type: type, currency: cur, note: cell('note') };
      if (type === 'split') {
        var fac = parseRatio(cell('factor'));
        if (fac === null || !(fac > 0) || fac === 1) { bad('อัตราปรับหุ้นไม่ถูกต้อง (ใส่ตัวคูณจำนวนหุ้น เช่น 2 หรือ 2:1)'); continue; }
        raw.factor = fac;
      } else if (type === 'dividend') {
        var amount = parseNum(cell('amount')), gross = parseNum(cell('gross')), tax = parseNum(cell('tax'));
        if (amount === null && gross !== null) amount = gross - (tax || 0);
        if (gross === null && tax !== null && amount !== null) gross = amount + tax;
        if (amount === null || amount <= 0) { bad('ไม่พบจำนวนเงินปันผล'); continue; }
        raw.amount = amount; raw.gross = gross; raw.tax = tax;
      } else {
        var qty = parseNum(cell('qty')), price = parseNum(cell('price')), fee = parseNum(cell('fee'));
        var invest = parseNum(cell('invest'));
        if ((qty === null || qty <= 0) && type === 'buy' && invest !== null && invest > 0) {
          // ไม่มีจำนวนหุ้น แต่มีเงินลงทุน → คำนวณเศษหุ้นให้ (ซื้อแบบ DCA)
          qty = sharesFromAmount(invest, price, fee);
          if (qty === null) { bad('คำนวณจำนวนหุ้นจากเงินลงทุนไม่ได้ (ตรวจราคาและค่าธรรมเนียม)'); continue; }
          raw.dca = true;
        }
        if (qty === null || qty <= 0) { bad('จำนวนหุ้นไม่ถูกต้อง'); continue; }
        if (price === null || price < 0) { bad('ราคาไม่ถูกต้อง'); continue; }
        raw.qty = qty; raw.price = price; raw.fee = fee;
        if (type === 'buy' && cell('dca')) raw.dca = isTruthy(cell('dca')) || raw.dca === true;
      }
      var t = sanitizeTx(raw, ctx.newId);
      if (!t) { bad('ข้อมูลไม่ถูกต้อง'); continue; }
      if (existing[txKey(t)]) { dup++; continue; }
      list.push(t);
      curOf[symbol] = cur;
    }
    var simError = null;
    if (list.length) { var chk = computeHoldings(ctx.existing.concat(list), ctx.today); if (chk.error) simError = chk.error; }
    return { list: list, errors: errors, dup: dup, total: rows.length - 1, mapped: mapped, simError: simError };
  }

  return {
    cleanNum: cleanNum, normSymbol: normSymbol,
    STATUS_TEXT: STATUS_TEXT, fairValueFor: fairValueFor, statusOfMos: statusOfMos, buyBelowOf: buyBelowOf,
    computeMetrics: computeMetrics, grahamNumber: grahamNumber, ddmValue: ddmValue,
    sharesFromAmount: sharesFromAmount, dcaStats: dcaStats,
    sensitivityAxes: sensitivityAxes, scenarioCases: scenarioCases,
    projectFuture: projectFuture, simulateDca: simulateDca,
    analyzeHistory: analyzeHistory, suggestGrowth: suggestGrowth, recalcAtPrice: recalcAtPrice,
    csvCell: csvCell, sanitizeTx: sanitizeTx, computeHoldings: computeHoldings,
    parseCsv: parseCsv, parseDate: parseDate, parseNum: parseNum, parseRatio: parseRatio, normType: normType, txKey: txKey, buildImport: buildImport,
    justifiedPbv: justifiedPbv, normalizedValue: normalizedValue, SECTOR_METHODS: SECTOR_METHODS,
    xirr: xirr, portfolioFlows: portfolioFlows
  };
});
