#!/usr/bin/env node
// TMJ Lesson Factory: máy chủ. Phục vụ web app, lưu dữ liệu dùng chung, tự chạy các bước máy thật.
//   PORT=8080 FACTORY_DIR=./data node server.js
// Khóa đặt trong biến môi trường: ANTHROPIC_API_KEY, ELEVENLABS_API_KEY, FIREFLIES_API_KEY, TMJ_PASSWORD (tùy chọn).
if ((process.env.HTTPS_PROXY || process.env.https_proxy) && !process.env.NODE_USE_ENV_PROXY) {
  const env = { ...process.env, NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' };
  if (!env.NODE_EXTRA_CA_CERTS && env.SSL_CERT_FILE) env.NODE_EXTRA_CA_CERTS = env.SSL_CERT_FILE;
  const r = require('child_process').spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env });
  process.exit(r.status ?? 1);
}
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
process.env.FACTORY_DIR = path.resolve(process.env.FACTORY_DIR || path.join(__dirname, 'data'));
fs.mkdirSync(process.env.FACTORY_DIR, { recursive: true });
const F = require('./factory');
const A = require('./lib/audio');
const V = require('./lib/voice');
const FF = require('./lib/fireflies');
const STT = require('./lib/stt');
const { E } = F;

const PORT = +process.env.PORT || 8080;
const PASS = process.env.TMJ_PASSWORD || '';
const APP = path.join(__dirname, 'app.html');
const TOOL = path.join(__dirname, 'tool.html');
const PUB = path.join(__dirname, 'public');
const log = (...a) => console.log(new Date().toLocaleTimeString('vi-VN'), ...a);

/* ---------- dữ liệu ---------- */
E.S.cfg = F.loadCfg(); E.S.lessons = F.loadAll();
if (!fs.existsSync(path.join(process.env.FACTORY_DIR, 'config', 'factory.json'))) F.saveCfg(E.S.cfg);
F.setupAI();
const INTEG = () => ({ claude: !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN), elevenlabs: !!process.env.ELEVENLABS_API_KEY, fireflies: !!process.env.FIREFLIES_API_KEY, webhook: !!process.env.PUBLISH_WEBHOOK_URL, model: require('./lib/claude').MODEL });

/* ---------- buổi record của TMJ Studio ---------- */
const SDIR = path.join(process.env.FACTORY_DIR, 'sessions'); fs.mkdirSync(SDIR, { recursive: true });
const SESS = {}; for (const f of fs.readdirSync(SDIR)) if (f.endsWith('.json')) { try { const x = JSON.parse(fs.readFileSync(path.join(SDIR, f), 'utf8')); SESS[x.id] = x } catch (e) {} }
const saveSess = x => fs.writeFileSync(path.join(SDIR, x.id + '.json'), JSON.stringify(x, null, 2));

/* ---------- đẩy cập nhật trực tiếp (SSE) ---------- */
const clients = new Set();
function send(ev, data) { const msg = `event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) c.write(msg) }
setInterval(() => { for (const c of clients) c.write(': ping\n\n') }, 25000);

/* ---------- tiến trình máy ---------- */
const W = { current: null, step: null, startedAt: null, last: null };
const wstate = () => ({ current: W.current, step: W.step, startedAt: W.startedAt, progress: W.progress, last: W.last, queue: queue().map(L => L.id) });
function queue() { return Object.values(E.S.lessons).filter(L => E.MACHINE.includes(L.status) && !(L.status === 'voiced' && L.qaBlocked) && !L.machineError).sort((a, b) => (a.since || 0) - (b.since || 0)) }
const CMD = { draft_submitted: 'check-intake', recorded: 'build-master', master_approved: 'write-scripts', scripts_approved: 'voice', voiced: 'render', rendered: 'qa' };
const { spawn } = require('child_process');
// Mỗi bước máy chạy trong một tiến trình con (factory.js), để máy chủ web luôn trả lời được trong lúc dựng.
async function tick() {
  if (W.current) return; let L = queue()[0]; if (!L) return;
  const id = L.id, before = L.status;
  W.current = id; W.step = E.SL[before].act; W.startedAt = Date.now(); W.progress = null; send('worker', wstate()); log(`▶ ${id}: ${W.step}`);
  const args = [path.join(__dirname, 'factory.js'), CMD[before], id];
  if (before === 'voiced' && (E.S.cfg.renderQuality || 'draft') !== 'full') args.push('--draft');
  // bài chuyển từ bản thử sang máy chủ: giọng hoặc video chỉ là ước tính thì làm lại thật
  if ((before === 'voiced' || before === 'rendered') && !L.voice?.real) { L.status = 'scripts_approved'; F.save(L); args.splice(1, 1, 'voice'); args.push('--force') }
  else if (before === 'rendered' && !L.render?.real) { L.status = 'voiced'; F.save(L); args.splice(1, 1, 'render'); args.push('--force') }
  let err = '';
  const code = await new Promise(ok => {
    const ch = spawn(process.execPath, args, { env: { ...process.env, FACTORY_DIR: process.env.FACTORY_DIR }, stdio: ['ignore', 'pipe', 'pipe'] });
    const onLine = d => { for (const ln of String(d).split(/[\r\n]+/)) { if (!ln.trim()) continue; const m = ln.match(/khung (\d+)\/(\d+)|giọng (\d+)\/(\d+)/); if (m) { W.progress = m[1] ? { what: 'Dựng hình', n: +m[1], of: +m[2] } : { what: 'Tạo giọng', n: +m[3], of: +m[4] }; send('worker', wstate()) } else log('   ' + ln.trim()) } };
    ch.stdout.on('data', onLine); ch.stderr.on('data', d => { err += d; onLine(d) }); ch.on('close', ok);
  });
  try { const f = path.join(F.ldir(id), 'lesson.json'); E.S.lessons[id] = JSON.parse(fs.readFileSync(f, 'utf8')) } catch (e) {}
  L = E.S.lessons[id];
  if (code === 0) {
    if (before === 'rendered' && L.status === 'voiced') L.qaBlocked = true;
    delete L.machineError; F.save(L); W.last = { id, ok: true, at: Date.now(), msg: E.SL[L.status].l }; log(`✓ ${id}: ${E.SL[L.status].l}`);
  } else {
    const msg = (err.match(/Lỗi: (.*)/) || [, err.trim().split('\n').pop() || 'Lỗi không rõ'])[1].slice(0, 400);
    L.status = before; L.machineError = { at: Date.now(), step: E.SL[before].act, msg }; F.save(L); W.last = { id, ok: false, at: Date.now(), msg }; log(`✗ ${id}: ${msg}`);
  }
  W.current = null; W.step = null; W.progress = null; send('lesson', L); send('worker', wstate());
}
setInterval(() => { tick().catch(e => log('worker', e)) }, 1500);

/* ---------- HTTP ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.srt': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.webm': 'video/webm', '.png': 'image/png' };
const json = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)) };
function body(req, limit = 600 << 20) { return new Promise((ok, no) => { const ch = []; let n = 0; req.on('data', d => { n += d.length; if (n > limit) { no(new Error('Quá lớn')); req.destroy() } else ch.push(d) }); req.on('end', () => ok(Buffer.concat(ch))); req.on('error', no) }) }
function serveFile(req, res, file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return json(res, 404, { error: 'Không có file' });
  const st = fs.statSync(file), type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', rng = req.headers.range;
  const head = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-cache' };
  if (/\bdl=1\b/.test(req.url)) head['content-disposition'] = `attachment; filename="${path.basename(file)}"`;
  if (rng) { const m = rng.match(/bytes=(\d*)-(\d*)/); let a = m[1] ? +m[1] : 0, b = m[2] ? +m[2] : st.size - 1; b = Math.min(b, st.size - 1);
    res.writeHead(206, { ...head, 'content-range': `bytes ${a}-${b}/${st.size}`, 'content-length': b - a + 1 }); fs.createReadStream(file, { start: a, end: b }).pipe(res) }
  else { res.writeHead(200, { ...head, 'content-length': st.size }); fs.createReadStream(file).pipe(res) }
}
const safeJoin = (base, rel) => { const p = path.resolve(base, rel); return p.startsWith(path.resolve(base) + path.sep) ? p : null };
const validId = id => /^[A-Za-z0-9.\-]{3,40}$/.test(id);
function appHTML() { return fs.readFileSync(APP, 'utf8').replace('<script>\n{', '<script>window.TMJ_SERVER=1</script>\n<script>\n{') }

const server = http.createServer(async (req, res) => {
  try {
    if (PASS) { const h = req.headers.authorization || ''; const ok = h.startsWith('Basic ') && Buffer.from(h.slice(6), 'base64').toString().split(':').slice(1).join(':') === PASS;
      if (!ok) { res.writeHead(401, { 'www-authenticate': 'Basic realm="TMJ Lesson Factory"' }); return res.end('Cần mật khẩu') } }
    const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname), M = req.method;
    if (M === 'GET' && (p === '/' || p === '/index.html')) { res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-cache' }); return res.end(appHTML()) }
    if (M === 'GET' && (p === '/studio' || p === '/tool')) { if (!fs.existsSync(TOOL)) return json(res, 404, { error: 'Chưa build tool.html (node build-tool.js)' }); res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-cache' }); return res.end(fs.readFileSync(TOOL, 'utf8').replace('<script>\n{', '<script>window.TMJ_SERVER=1</script>\n<script>\n{')) }
    if (M === 'GET' && p.startsWith('/samples/')) { const f = safeJoin(path.join(PUB, 'samples'), p.slice(9)); return f ? serveFile(req, res, f) : json(res, 404, {}) }
    if (M === 'GET' && p === '/api/state') return json(res, 200, { lessons: E.S.lessons, cfg: E.S.cfg, sessions: SESS, worker: wstate(), integrations: INTEG() });
    if (M === 'GET' && p === '/api/events') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' }); res.write(`event: worker\ndata: ${JSON.stringify(wstate())}\n\n`); clients.add(res); req.on('close', () => clients.delete(res)); return }
    let m;
    if ((m = p.match(/^\/api\/lessons\/([^/]+)$/))) { const id = m[1]; if (!validId(id)) return json(res, 400, { error: 'Mã bài không hợp lệ' });
      if (M === 'PUT') { if (W.current === id) return json(res, 409, { error: 'Máy đang xử lý bài này, chờ vài giây rồi thử lại.' });
        const L = JSON.parse((await body(req, 20 << 20)).toString()); if (!L || L.id !== id || !E.STATES.includes(L.status)) return json(res, 400, { error: 'Dữ liệu bài không hợp lệ' });
        E.S.lessons[id] = L; F.save(L); send('lesson', L); setTimeout(tick, 50); return json(res, 200, { ok: true, updated: L.updated }) }
      if (M === 'DELETE') { if (W.current === id) return json(res, 409, { error: 'Máy đang xử lý bài này.' }); const d = F.ldir(id); if (fs.existsSync(d)) { const t = path.join(F.LDIR, '.trash'); fs.mkdirSync(t, { recursive: true }); fs.renameSync(d, path.join(t, id + '_' + Date.now())) } delete E.S.lessons[id]; send('delete', { id }); return json(res, 200, { ok: true }) } }
    if ((m = p.match(/^\/api\/sessions\/([\w-]{3,40})$/))) { const id = m[1];
      if (M === 'PUT') { const x = JSON.parse((await body(req, 20 << 20)).toString()); if (x.id !== id) return json(res, 400, { error: 'Sai mã buổi' }); SESS[id] = x; saveSess(x); send('session', x); return json(res, 200, { ok: true }) }
      if (M === 'DELETE') { delete SESS[id]; try { fs.unlinkSync(path.join(SDIR, id + '.json')) } catch (e) {} send('session-delete', { id }); return json(res, 200, { ok: true }) } }
    if (M === 'POST' && p === '/api/transcribe') { const name = path.basename(decodeURIComponent(String(req.headers['x-filename'] || 'audio.wav'))).replace(/[^\w.\-]/g, '_'); const d = path.join(process.env.FACTORY_DIR, 'uploads'); fs.mkdirSync(d, { recursive: true });
      const f = path.join(d, Date.now() + '_' + name); fs.writeFileSync(f, await body(req)); const r = await STT.transcribe(f, { speakers: +req.headers['x-speakers'] || undefined }); return json(res, 200, { ...r, duration: A.duration(f) }) }
    if (M === 'PUT' && p === '/api/config') { const c = JSON.parse((await body(req, 2 << 20)).toString()); E.S.cfg = Object.assign(E.clone(E.DEF_CFG), c); F.saveCfg(E.S.cfg); send('config', E.S.cfg); return json(res, 200, { ok: true }) }
    if (M === 'POST' && (m = p.match(/^\/api\/lessons\/([^/]+)\/retry$/))) { const L = E.S.lessons[m[1]]; if (!L) return json(res, 404, {}); delete L.machineError; F.save(L); send('lesson', L); setTimeout(tick, 50); return json(res, 200, { ok: true }) }
    if (M === 'POST' && (m = p.match(/^\/api\/lessons\/([^/]+)\/record$/))) { const id = m[1]; if (!validId(id)) return json(res, 400, {});
      const name = path.basename(decodeURIComponent(String(req.headers['x-filename'] || 'record.wav'))).replace(/[^\w.\-]/g, '_'); const d = path.join(F.ldir(id), 'record'); fs.mkdirSync(d, { recursive: true });
      const f = path.join(d, name); fs.writeFileSync(f, await body(req)); const an = A.analyzeRecord(f); return json(res, 200, { file: name, ...an }) }
    if (M === 'POST' && p === '/api/split-titles') { const o = JSON.parse((await body(req, 20 << 20)).toString()); const ls = (o.lessons || []).slice(0, 30).map((x, i) => ({ id: 'L' + i, title: String(x.title || ''), main_question: '' })); if (!ls.length) return json(res, 400, { error: 'Không có bài' }); return json(res, 200, await E.splitSession(ls, o.transcript || [])) }
    if (M === 'POST' && p === '/api/split') { const o = JSON.parse((await body(req, 20 << 20)).toString()); const ls = (o.ids || []).map(id => E.S.lessons[id]).filter(Boolean); if (!ls.length) return json(res, 400, { error: 'Không có bài' }); return json(res, 200, await E.splitSession(ls, o.transcript || [])) }
    if (M === 'POST' && p === '/api/session-audio') { const ids = String(req.headers['x-ids'] || '').split(',').filter(validId); if (!ids.length) return json(res, 400, { error: 'Thiếu mã bài' });
      const name = path.basename(decodeURIComponent(String(req.headers['x-filename'] || 'session.wav'))).replace(/[^\w.\-]/g, '_'); const buf = await body(req); let first = null;
      for (const id of ids) { const d = path.join(F.ldir(id), 'record'); fs.mkdirSync(d, { recursive: true }); const f = path.join(d, name); if (!first) { fs.writeFileSync(f, buf); first = f } else { try { fs.linkSync(first, f) } catch (e) { fs.copyFileSync(first, f) } } }
      return json(res, 200, { file: name, ...A.analyzeRecord(first) }) }
    if (M === 'GET' && (m = p.match(/^\/api\/fireflies\/([^/]+)$/))) { if (!process.env.FIREFLIES_API_KEY) return json(res, 400, { error: 'Máy chủ chưa có FIREFLIES_API_KEY' }); const r = await FF.fetchTranscript(m[1]); return json(res, 200, r) }
    if (M === 'POST' && p === '/api/voice-preview') { const o = JSON.parse((await body(req, 1 << 20)).toString()); const text = String(o.text || '').slice(0, 400); if (!text) return json(res, 400, {});
      const L = o.lesson && E.S.lessons[o.lesson]; const vc = L ? E.voiceCfg(L) : (E.S.cfg.mascots.anh_tri || {}); const mc = o.voice_id ? { ...vc, provider: 'elevenlabs', voice_id: o.voice_id } : vc;
      const dir = path.join(process.env.FACTORY_DIR, 'cache', 'preview'); fs.mkdirSync(dir, { recursive: true });
      const r = await V.synthesize(E.applyPron(E.normalize(text)), mc, dir, E.hash, E.S.cfg.wpm); res.setHeader('x-provider', r.provider); return serveFile(req, res, r.audio_file) }
    if (M === 'POST' && (m = p.match(/^\/api\/clone\/([^/]+)$/))) { F.pos.length = 0; F.pos.push(m[1]); Object.keys(F.opt).forEach(k => delete F.opt[k]); await F.cloneVoice(); send('config', E.S.cfg); return json(res, 200, { ok: true, voice_id: E.S.cfg.experts[m[1]].voice_id }) }
    if (M === 'POST' && p === '/api/ai-test') { const CL = E.getCL(); if (!CL) return json(res, 400, { error: 'Máy chủ chưa có ANTHROPIC_API_KEY' }); return json(res, 200, await CL.json('Trả JSON {"ok":true,"loi_chao":"một câu chào ngắn bằng tiếng Việt"}')) }
    if (M === 'GET' && (m = p.match(/^\/files\/([^/]+)\/(.+)$/))) { if (!validId(m[1])) return json(res, 400, {}); const f = safeJoin(F.ldir(m[1]), m[2]); if (!f || !/^(build|record|voice)\//.test(m[2])) return json(res, 403, {}); return serveFile(req, res, f) }
    json(res, 404, { error: 'Không có' });
  } catch (e) { log('Lỗi', req.method, req.url, e.message); if (!res.headersSent) json(res, e.factory ? 400 : 500, { error: e.message }) }
});
server.listen(PORT, () => log(`TMJ Lesson Factory chạy ở http://localhost:${PORT} · dữ liệu: ${process.env.FACTORY_DIR} · ${Object.keys(E.S.lessons).length} bài · Claude ${INTEG().claude ? 'có' : 'chưa'} · ElevenLabs ${INTEG().elevenlabs ? 'có' : 'chưa'} · Fireflies ${INTEG().fireflies ? 'có' : 'chưa'}${PASS ? ' · có mật khẩu' : ''}`));
