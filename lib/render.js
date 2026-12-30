// Dựng video: vẽ từng khung SVG bằng lõi chung, chụp bằng Playwright, đẩy vào ffmpeg thành MP4.
const fs = require('fs');
const path = require('path');
const A = require('./audio');

let FONT=null;
function fontCSS() {
  if (FONT) return FONT;
  const dir = path.dirname(require.resolve('@fontsource/be-vietnam-pro/package.json')) + '/files/';
  FONT = [600, 800].map(w => ['vietnamese', 'latin'].map(s => `@font-face{font-family:"Be Vietnam Pro";font-weight:${w};src:url(data:font/woff2;base64,${fs.readFileSync(dir+`be-vietnam-pro-${s}-${w}-normal.woff2`).toString('base64')}) format("woff2")}`).join('')).join('');
  return FONT;
}

async function renderVideo(E, L, { out, env, fps = 30, width = 1920, height = 1080, workers = 4, log = () => {} }) {
  const { chromium } = require('playwright');
  const tl = E.timeline(L), total = tl.total, nFrames = Math.ceil(total * fps);
  const tmp = out + '.parts'; fs.mkdirSync(tmp, { recursive: true });
  const browser = await chromium.launch();
  const per = Math.ceil(nFrames / workers); let done = 0; const t0 = Date.now();
  const parts = await Promise.all([...Array(workers)].map(async (_, w) => {
    const a = w * per, b = Math.min(nFrames, a + per); if (a >= b) return null;
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    await page.setContent(`<html><head><style>${fontCSS()}html,body{margin:0;background:#000}#r svg{width:${width}px;height:${height}px;display:block}</style></head><body><div id="r"></div></body></html>`);
    await page.evaluate(() => document.fonts.load('800 40px "Be Vietnam Pro"'));
    const file = path.join(tmp, `p${w}.mp4`);
    const ff = A.spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', String(fps), file]);
    let err = ''; ff.stderr.on('data', d => err += d);
    const ended = new Promise((res, rej) => ff.on('close', c => c === 0 ? res() : rej(new Error('ffmpeg: ' + err))));
    for (let i = a; i < b; i++) {
      const t = i / fps;
      await page.evaluate(s => { document.getElementById('r').innerHTML = s }, E.frameSVG(L, t, { tl, env }));
      const jpg = await page.screenshot({ type: 'jpeg', quality: 90 });
      if (!ff.stdin.write(jpg)) await new Promise(r => ff.stdin.once('drain', r));
      if (++done % (fps * 10) === 0) log(`  khung ${done}/${nFrames} (${Math.round(done / ((Date.now() - t0) / 1000))} khung/giây)`);
    }
    ff.stdin.end(); await ended; await page.close(); return file;
  }));
  await browser.close();
  const list = path.join(tmp, 'list.txt');
  fs.writeFileSync(list, parts.filter(Boolean).map(f => `file '${f}'`).join('\n'));
  A.ff(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', out]);
  fs.rmSync(tmp, { recursive: true, force: true });
  return { frames: nFrames, seconds: (Date.now() - t0) / 1000 };
}

async function htmlToPdf(html, out) {
  const { chromium } = require('playwright');
  const b = await chromium.launch(); const p = await b.newPage();
  await p.setContent(html.replace('</style>', `${fontCSS()}body{font-family:"Be Vietnam Pro",Arial,sans-serif}</style>`), { waitUntil: 'load' });
  await p.evaluate(() => document.fonts.ready);
  await p.pdf({ path: out, format: 'A4', margin: { top: '18mm', bottom: '18mm', left: '16mm', right: '16mm' }, printBackground: true });
  await b.close();
}

module.exports = { renderVideo, htmlToPdf };
