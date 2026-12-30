#!/usr/bin/env node
// Ghép lõi quy trình từ app.html vào giao diện TMJ Studio (tool-src.html) → tool.html.
// Chạy lại mỗi khi sửa app.html hoặc tool-src.html.
const fs = require('fs');
const path = require('path');
const app = fs.readFileSync(path.join(__dirname, 'app.html'), 'utf8');
const a = app.indexOf('/* ============ 1.'), b = app.indexOf('/* ============ 11.');
if (a < 0 || b < 0) throw new Error('app.html không đúng cấu trúc');
const src = fs.readFileSync(path.join(__dirname, 'tool-src.html'), 'utf8');
if (!src.includes('/*ENGINE*/')) throw new Error('tool-src.html thiếu /*ENGINE*/');
const out = src.replace('/*ENGINE*/', () => app.slice(a, b));
fs.writeFileSync(path.join(__dirname, 'tool.html'), out);
console.log('Đã tạo tool.html (' + Math.round(out.length / 1024) + ' KB)');
