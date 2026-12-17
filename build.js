// รวม calc.js และฟอนต์เข้าไปใน index.html เป็นไฟล์เดียว  →  dist/index.html
// ใช้เมื่อต้องการส่งไฟล์เดียวให้ผู้อื่น/อัปโหลดขึ้นเว็บ (เปิดได้โดยไม่ต้องมี calc.js หรือโฟลเดอร์ fonts และไม่ต้องต่ออินเทอร์เน็ต)
// วิธีใช้:  node build.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

let html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const calc = fs.readFileSync(path.join(__dirname, 'calc.js'), 'utf8');
const tag = '<script src="calc.js"></script>';

if (html.split(tag).length !== 2) throw new Error('ต้องมี ' + tag + ' ใน index.html เพียงจุดเดียว');
if (/<\/script/i.test(calc)) throw new Error('calc.js มี </script> ซึ่งจะทำให้สคริปต์ที่ฝังขาดกลางคัน');
html = html.replace(tag, function () { return '<script>\n' + calc + '\n  </script>'; });

// ฟอนต์: url(fonts/xxx.woff2) → data URI
let fontCount = 0;
html = html.replace(/url\(fonts\/([\w.\-]+\.woff2)\)/g, function (_, file) {
  const buf = fs.readFileSync(path.join(__dirname, 'fonts', file));
  fontCount++;
  return 'url(data:font/woff2;base64,' + buf.toString('base64') + ')';
});

fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', 'index.html'), html);
console.log('สร้าง dist/index.html แล้ว (' + Math.round(Buffer.byteLength(html) / 1024) + ' KB, ฝังฟอนต์ ' + fontCount + ' ไฟล์) ไม่ต้องมีไฟล์อื่นข้างกัน');
