#!/usr/bin/env node
// TMJ Lesson Factory: lệnh chạy các bước máy (đặc tả mục 9.5). Dữ liệu nằm ở lessons/{lesson_id}/ (mục 9.4).
// Máy chủ đi Internet qua proxy: fetch của Node chỉ dùng HTTPS_PROXY khi bật NODE_USE_ENV_PROXY lúc khởi động.
if (require.main === module && (process.env.HTTPS_PROXY || process.env.https_proxy) && !process.env.NODE_USE_ENV_PROXY) {
  const env = { ...process.env, NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' };
  if (!env.NODE_EXTRA_CA_CERTS && env.SSL_CERT_FILE) env.NODE_EXTRA_CA_CERTS = env.SSL_CERT_FILE;
  const r = require('child_process').spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env });
  process.exit(r.status ?? 1);
}
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const A = require('./lib/audio');
const V = require('./lib/voice');
const FF = require('./lib/fireflies');
const R = require('./lib/render');
const E = require('./lib/engine').load(path.join(__dirname, 'app.html'));

const ROOT = path.resolve(process.env.FACTORY_DIR || process.cwd());
const LDIR = path.join(ROOT, 'lessons'), CFG = path.join(ROOT, 'config', 'factory.json');
const log = (...a) => console.log(...a), warn = (...a) => console.error(...a);
const J = o => JSON.stringify(o, null, 2);
const die = m => { throw Object.assign(new Error(m), { factory: true }) };

/* ---------- tham số ---------- */
const argv = require.main === module ? process.argv.slice(2) : [], cmd = argv[0], pos = [], opt = {};
for (let i = 1; i < argv.length; i++) { const a = argv[i]; if (a.startsWith('--')) { const k = a.slice(2); const nx = argv[i + 1]; if (nx != null && !nx.startsWith('--')) { opt[k] = nx; i++ } else opt[k] = true } else pos.push(a) }

/* ---------- lưu trữ ---------- */
function loadCfg() { let c = {}; try { c = JSON.parse(fs.readFileSync(CFG, 'utf8')) } catch (e) {} return Object.assign(E.clone(E.DEF_CFG), c) }
function saveCfg(c) { fs.mkdirSync(path.dirname(CFG), { recursive: true }); fs.writeFileSync(CFG, J(c)) }
const ldir = id => path.join(LDIR, id);
function loadAll() { const o = {}; if (fs.existsSync(LDIR)) for (const d of fs.readdirSync(LDIR)) { const f = path.join(LDIR, d, 'lesson.json'); if (fs.existsSync(f)) { const L = JSON.parse(fs.readFileSync(f, 'utf8')); o[L.id] = L } } return o }
function save(L) {
  const d = ldir(L.id); fs.mkdirSync(d, { recursive: true }); L.updated = Date.now();
  fs.writeFileSync(path.join(d, 'lesson.json'), J(L));
  fs.writeFileSync(path.join(d, 'intake.json'), J({ lesson_id: L.id, brand: L.brand, title: L.title, audience: L.audience, main_question: L.main_question, references: L.intake.references, expert: L.intake.expert, legal: L.intake.legal }));
  for (const h of L.masterHistory || []) fs.writeFileSync(path.join(d, `master.v${h.version}.json`), J(h));
  if (L.master && !L.master.locked) fs.writeFileSync(path.join(d, `master.v${L.master.version}.draft.json`), J(L.master));
  if (L.scripts) {
    fs.writeFileSync(path.join(d, 'video_script.json'), J(L.scripts.video)); fs.writeFileSync(path.join(d, 'audio_script.json'), J(L.scripts.audio));
    fs.writeFileSync(path.join(d, 'ebook.md'), L.scripts.ebook); fs.writeFileSync(path.join(d, 'quiz.json'), J(L.scripts.quiz)); fs.writeFileSync(path.join(d, 'ai_faq.json'), J(L.scripts.faq));
  }
  if (L.qa) fs.writeFileSync(path.join(d, 'qa_report.json'), J(L.qa));
  fs.writeFileSync(path.join(d, 'log.json'), J({ log: L.log, returns: L.returns, publish: L.publish }));
}
function get(id) { const L = E.S.lessons[id]; if (!L) die('Không có bài ' + id + '. Xem: factory status'); return L }
function need(L, ...st) { if (!st.includes(L.status) && !opt.force) die(`${L.id} đang ở “${E.SL[L.status].l}”, bước này cần “${st.map(s => E.SL[s].l).join('” hoặc “')}”. Thêm --force để chạy lại.`) }
function placeholders(cfg, L) {
  const m = cfg.mascots[L.mascot] || {}, miss = [];
  for (const k of cfg.voiceMode === 'expert_clone' ? ['personality', 'accent_color'] : ['personality', 'accent_color', 'provider', 'voice_id', 'license_note']) if (!m[k]) miss.push('mascot.' + k);
  if (!m.official) miss.push('bộ vẽ mascot chính thức'); if (!cfg.price) miss.push('đơn giá giọng');
  if (miss.length) warn(`  Cảnh báo [CẦN ĐIỀN]: ${miss.join(', ')}. App dùng giá trị tạm và gắn cảnh báo lên sản phẩm.`);
}

/* ---------- AI ---------- */
function setupAI() {
  if (opt['no-ai']) { E.S.cfg.useClaude = false; return }
  const has = process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || spawnSync('ant', ['auth', 'status']).status === 0;
  if (!has) { log('  Lõi AI: bộ quy tắc (chưa có ANTHROPIC_API_KEY hoặc ant auth login)'); return }
  E.setCL(require('./lib/claude').create({ log: warn })); E.S.cfg.useClaude = true;
  log('  Lõi AI: Claude (' + require('./lib/claude').MODEL + ') + bộ quy tắc');
}
const M = { who: 'Máy', role: 'machine' };

/* ---------- các bước ---------- */
async function checkIntake(L) { need(L, 'draft_submitted'); await E.stepReview(L, false); save(L);
  log(`${L.id}: ${E.SL[L.status].l}`); for (const x of L.review.issues) log(`  [${{ b: 'Thiếu', w: 'Cần rõ', i: 'Kiểm căn cứ' }[x.lvl]}] ${x.text}`); log('  Câu hỏi record:'); L.review.questions.forEach((q, i) => log(`   ${i + 1}. ${q}`)) }

async function record(L) {
  need(L, 'ready_to_record'); const d = path.join(ldir(L.id), 'record'); fs.mkdirSync(d, { recursive: true });
  let tx = [], src = '';
  if (opt.fireflies) { const r = await FF.fetchTranscript(L.id); tx = r.lines; src = 'Fireflies: ' + r.title }
  else if (opt.transcript) { tx = FF.parseText(fs.readFileSync(opt.transcript, 'utf8')); src = path.basename(opt.transcript) }
  else die('Cần --fireflies hoặc --transcript <file>');
  if (tx.length < 3) die('Bản chép lời có ' + tx.length + ' dòng có mốc thời gian, cần ít nhất 3');
  fs.writeFileSync(path.join(d, 'transcript.json'), J(tx));
  let an = null, file = '(chưa có file tiếng sạch)';
  if (opt.audio) { file = path.basename(opt.audio); fs.copyFileSync(opt.audio, path.join(d, file)); an = A.analyzeRecord(path.join(d, file));
    log(`  File tiếng: ${mmss(an.duration)} · ${an.sr} Hz${an.sr !== 48000 ? ' (nên 48 kHz)' : ''} · ${an.lufs} LUFS · đỉnh ${an.peak} dBTP · nền ồn ${an.noise} dB`) }
  let ins = an?.insight;
  if (opt.insight) { const [a, b] = String(opt.insight).split('-'); ins = { start: E.parseMMSS(a), end: E.parseMMSS(b), confirmed: true } }
  if (!ins) { const a = tx.find(x => /insight/i.test(x.text)), e = a && tx.find(x => E.parseMMSS(x.t) > E.parseMMSS(a.t) && /^hết/i.test(x.text)); ins = a ? { start: E.parseMMSS(a.t), end: e ? E.parseMMSS(e.t) : E.parseMMSS(a.t) + 95, confirmed: false } : null }
  log(`  Insight: ${ins ? mmss(ins.start) + '–' + mmss(ins.end) + (ins.confirmed ? ' (đã xác nhận)' : ' (đề xuất, cần người nghe xác nhận: --insight mm:ss-mm:ss)') : 'không tìm thấy'}`);
  const first = tx[0].text; const ok = first.includes(L.id);
  if (!ok) warn('  Cảnh báo: câu đầu chưa đọc mã bài ' + L.id);
  L.record = { file, duration: an?.duration || E.parseMMSS(tx.at(-1).t), lufs: an?.lufs ?? null, peak: an?.peak ?? null, noise: an?.noise ?? null, sr: an?.sr || null, insight: ins, transcript: tx, source: src, firstLineOk: ok };
  E.move(L, 'recorded', 'Đã record, gắn bản chép lời (' + tx.length + ' dòng)', { who: opt.by || 'Product', role: 'product' }); save(L); log(`${L.id}: ${E.SL[L.status].l}`) }

async function buildMaster(L) { need(L, 'recorded'); if (E.demoFlow()) { await E.stepDemo(L, false); save(L); log(`${L.id}: luồng demo · ý rút bởi ${L.intake.extractedBy} · kịch bản ${L.scripts?.video?.scenes?.length || 0} cảnh, viết bởi ${L.scripts?.by}`); return } await E.stepMaster(L, false); save(L);
  log(`${L.id}: Bản gốc v${L.master.version} · cần chuyên gia xem: ${E.fieldsFlagged(L).join(', ') || 'không'}`) }
async function writeScripts(L) { need(L, 'master_approved'); await E.stepScripts(L, false); save(L);
  const tl = E.timeline(L); log(`${L.id}: ${L.scripts.video.scenes.length} cảnh, ${mmss(tl.total)} (ước tính), viết bởi ${L.scripts.by}`);
  for (const r of E.runChecks(L, 'script').filter(r => !r.pass)) log(`  [${r.lvl === 'b' ? 'Chặn' : 'Cảnh báo'}] ${r.check}: ${r.detail}`) }

const mmss = E.mmss;
function recordFile(L) { const f = L.record?.file && path.join(ldir(L.id), 'record', path.basename(L.record.file)); return f && fs.existsSync(f) ? f : null }
async function clipFor(L, line, dir) {
  const rf = recordFile(L), a = E.parseMMSS(line.clip?.start), b = E.parseMMSS(line.clip?.end);
  const out = path.join(dir, `expert_${a}_${b}.wav`);
  if (rf) { if (!fs.existsSync(out)) A.ff(['-ss', String(a), '-to', String(b), '-i', rf, '-ac', '1', '-ar', String(A.SR), out]); return { file: out, real: true } }
  if (!fs.existsSync(out)) A.writeWav(out, new Float32Array(Math.round(Math.max(2, b - a) * A.SR)));
  return { file: out, real: false };
}

async function voice(L) {
  const cfg = E.S.cfg, m = E.voiceCfg(L), prov = V.pick(m);
  if (cfg.voiceMode === 'expert_clone') { const p = E.cloneProblems(L); if (p.length && !opt.estimate) die('Giọng chuyên gia 100%: ' + p.join('; ')); log(`  Giọng: nhân bản của ${m.display_name} (${m.voice_id})`) }
  if (opt.estimate) { const e = E.voiceEstimate(L); log(`${L.id}: ${e.n} câu, dùng lại ${e.cached}, ${e.newC.toLocaleString('vi-VN')} ký tự cần tạo · nhà cung cấp ${prov}${prov === 'espeak' ? ' (giọng máy thử nghiệm)' : ''} · ${e.cost == null ? 'chưa có đơn giá' : e.cost.toLocaleString('vi-VN') + ' đ'}`); return }
  need(L, 'scripts_approved'); placeholders(cfg, L);
  const d = path.join(ldir(L.id), 'voice'); fs.mkdirSync(d, { recursive: true });
  L.voice = null; const est = E.timeline(L); const items = []; let gen = 0, reuse = 0, chars = 0, noClip = false;
  for (const x of est.lines) {
    if (x.voice === 'expert') { const sc = L.scripts.video.scenes[x.si].lines[x.li]; const c = await clipFor(L, sc, d); if (!c.real) noClip = true; items.push({ text: x.text, expert: true, file: path.relative(ldir(L.id), c.file), dur: +A.duration(c.file).toFixed(3) }); continue }
    const tts = E.applyPron(x.speak); const r = await V.synthesize(tts, m, d, E.hash, cfg.wpm);
    r.cached ? reuse++ : (gen++, chars += tts.length);
    items.push({ text: x.text, tts, hash: r.hash, file: path.relative(ldir(L.id), r.audio_file), dur: +r.duration.toFixed(3), wpm: Math.round(E.words(x.speak).length / (r.duration / 60)), word_timings: r.word_timings || undefined });
    process.stdout.write(`\r  giọng ${items.length}/${est.lines.length}`);
  }
  process.stdout.write('\n');
  if (noClip) warn('  Cảnh báo: chưa có file record, đoạn giọng thật của chuyên gia đang là khoảng lặng.');
  const price = parseFloat(cfg.price);
  L.voice = { real: true, at: Date.now(), provider: prov, voice_id: m.voice_id || (prov === 'espeak' ? 'espeak-ng vi' : '[CẦN ĐIỀN]'), items, generated: gen, reused: reuse, cost: isFinite(price) ? Math.round(chars / 1000 * price) : null, placeholder: prov === 'espeak' };
  // ghép thành một đường giọng theo mốc thời gian thật
  const tl = E.timeline(L), track = new Float32Array(Math.ceil(tl.total * A.SR));
  tl.lines.forEach((ln, i) => { const pcm = A.readPCM(path.join(ldir(L.id), items[i].file)); track.set(pcm.subarray(0, Math.max(0, Math.min(pcm.length, track.length - Math.round(ln.start * A.SR)))), Math.round(ln.start * A.SR)) });
  const env = A.envelope(track); tl.lines.forEach(ln => { if (ln.voice === 'expert') for (let f = Math.floor(ln.start * 30); f < Math.ceil(ln.end * 30); f++) env[f] = 0 });
  A.writeWav(path.join(d, 'track_raw.wav'), track); A.normalize(path.join(d, 'track_raw.wav'), path.join(d, 'track.wav'));
  Object.assign(L.voice, A.loudness(path.join(d, 'track.wav')), { total: +tl.total.toFixed(2) });
  fs.writeFileSync(path.join(d, 'envelope.json'), JSON.stringify(env));
  fs.writeFileSync(path.join(d, 'timings.json'), J(tl.lines.map((l, i) => ({ text: l.text, start: +l.start.toFixed(3), end: +l.end.toFixed(3), file: items[i].file, word_timings: items[i].word_timings }))));
  E.move(L, 'voiced', `Tạo giọng ${gen} câu mới, dùng lại ${reuse} câu (${prov})`, M); save(L);
  log(`${L.id}: giọng ${mmss(tl.total)} · ${L.voice.lufs} LUFS · đỉnh ${L.voice.peak} dBTP · tạo ${gen}, dùng lại ${reuse}${L.voice.cost != null ? ' · ' + L.voice.cost.toLocaleString('vi-VN') + ' đ' : ''}`);
}

async function audiobook(L, cfg, bdir) {
  const m = E.voiceCfg(L), vd = path.join(ldir(L.id), 'voice'), parts = [], gap = new Float32Array(Math.round(.35 * A.SR));
  const music = cfg.musicFile && fs.existsSync(cfg.musicFile) ? cfg.musicFile : null;
  for (const s of L.scripts.audio.segments) {
    if (s.type === 'pause') parts.push(new Float32Array(Math.round((s.dur || 1) * A.SR)));
    else if (s.type === 'music') parts.push(music ? A.readPCM(music, { start: 0, end: s.dur || 6 }).map(v => v * .5) : new Float32Array(Math.round(1.5 * A.SR)));
    else if (s.type === 'expert') { const c = await clipFor(L, { clip: s.clip }, vd); parts.push(A.readPCM(c.file)) }
    else { const r = await V.synthesize(E.applyPron(s.speak || s.text), m, vd, E.hash, cfg.wpm); parts.push(A.readPCM(r.audio_file)) }
    parts.push(gap);
  }
  const n = parts.reduce((a, p) => a + p.length, 0), all = new Float32Array(n); let o = 0; for (const p of parts) { all.set(p, o); o += p.length }
  const raw = path.join(bdir, 'audio_raw.wav'), norm = path.join(bdir, 'audio_norm.wav'); A.writeWav(raw, all); A.normalize(raw, norm);
  A.ff(['-i', norm, '-codec:a', 'libmp3lame', '-b:a', '128k', '-metadata', `title=${L.id} ${L.title}`, '-metadata', `album=${L.module}`, '-metadata', `comment=${E.voiceLabel(L) || ''}`, path.join(bdir, 'audio.mp3')]);
  fs.unlinkSync(raw); fs.unlinkSync(norm); return A.duration(path.join(bdir, 'audio.mp3'));
}

async function render(L) {
  need(L, 'voiced'); const cfg = E.S.cfg; if (!L.voice?.real) die('Cần chạy factory voice trước (giọng thật)');
  const d = ldir(L.id), b = path.join(d, 'build'), h = path.join(b, 'handoff'); fs.mkdirSync(h, { recursive: true });
  const draft = !!opt.draft, env = JSON.parse(fs.readFileSync(path.join(d, 'voice', 'envelope.json'), 'utf8'));
  const W = draft ? 960 : 1920, H = draft ? 540 : 1080, fps = draft ? 15 : 30;
  log(`  Dựng hình ${W}×${H} ${fps} fps…`);
  const silent = path.join(b, 'video_noaudio.mp4');
  const st = await R.renderVideo(E, L, { out: silent, env, fps, width: W, height: H, workers: +opt.workers || 4, log });
  log(`  ${st.frames} khung trong ${Math.round(st.seconds)} giây`);
  const track = path.join(d, 'voice', 'track.wav'), music = cfg.musicFile && fs.existsSync(cfg.musicFile) ? cfg.musicFile : null;
  const mixed = path.join(b, 'mix.wav');
  if (music) { A.ff(['-i', track, '-stream_loop', '-1', '-i', music, '-filter_complex', '[1:a]volume=0.35[m];[m][0:a]sidechaincompress=threshold=0.02:ratio=10:attack=30:release=500[d];[0:a][d]amix=inputs=2:duration=first:normalize=0[o]', '-map', '[o]', '-ar', String(A.SR), path.join(b, 'mix_raw.wav')]); A.normalize(path.join(b, 'mix_raw.wav'), mixed); fs.unlinkSync(path.join(b, 'mix_raw.wav')) }
  else fs.copyFileSync(track, mixed);
  A.ff(['-i', silent, '-i', mixed, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-metadata', `title=${L.id} ${L.title}`, '-metadata', `comment=${E.voiceLabel(L) || ''}`, path.join(b, 'video.mp4')]);
  const loud = A.loudness(path.join(b, 'video.mp4')); Object.assign(L.voice, loud);
  fs.writeFileSync(path.join(b, 'subs.srt'), E.toSRT(L));
  const ad = (cfg.flow === 'full' || cfg.makeAudiobook) ? await audiobook(L, cfg, b) : null;
  fs.writeFileSync(path.join(b, 'ebook.md'), L.scripts.ebook); const eh = E.ebookHTML(L); fs.writeFileSync(path.join(b, 'ebook.html'), eh);
  const pd = spawnSync('pandoc', [path.join(b, 'ebook.md'), '-o', path.join(b, 'ebook.docx')]); if (pd.status !== 0) warn('  Không tạo được ebook.docx (cần pandoc)');
  await R.htmlToPdf(eh, path.join(b, 'ebook.pdf'));
  fs.renameSync(silent, path.join(h, 'video_khong_nhac.mp4')); fs.renameSync(mixed, path.join(h, 'giong.wav'));
  if (music) fs.copyFileSync(music, path.join(h, 'nhac' + path.extname(music)));
  fs.copyFileSync(path.join(b, 'subs.srt'), path.join(h, 'subs.srt')); fs.writeFileSync(path.join(h, 'scenes.json'), J(L.scripts.video));
  fs.writeFileSync(path.join(h, 'README.txt'), `Gói bàn giao cho người dựng (CapCut hoặc phần mềm khác) - ${L.id}\n\nvideo_khong_nhac.mp4: hình đã dựng, không tiếng\ngiong.wav: giọng đã ghép và chuẩn hóa -16 LUFS\nsubs.srt: phụ đề\nscenes.json: kịch bản cảnh\n\nNhãn bắt buộc: "${E.voiceLabel(L)}". Không dùng công cụ cộng đồng để sinh dự án CapCut cho sản xuất hàng loạt (đặc tả 9.2).\n`);
  L.render = { at: Date.now(), duration: +A.duration(path.join(b, 'video.mp4')).toFixed(1), frames: st.frames, spec: `${W}×${H} · ${fps} fps · H.264 + AAC`, draft, aiLabel: !!cfg.aiLabel, mascotOfficial: !!(cfg.mascots[L.mascot] || {}).official, real: true,
    outputs: ['build/video.mp4', ...(ad ? ['build/audio.mp3'] : []), 'build/ebook.docx', 'build/ebook.pdf', 'build/subs.srt', 'build/handoff/'], audiobook: ad ? +ad.toFixed(1) : null };
  E.move(L, 'rendered', `Dựng video ${mmss(L.render.duration)}${draft ? ' (nháp)' : ''}${ad ? ', sách nói ' + mmss(ad) : ''}, ebook DOCX/PDF`, M); save(L);
  log(`${L.id}: build/video.mp4 ${mmss(L.render.duration)} · ${loud.lufs} LUFS · đỉnh ${loud.peak} dBTP${ad ? ' · sách nói ' + mmss(ad) : ''}`);
}

function qa(L) { need(L, 'rendered'); E.stepQA(L); save(L); for (const r of L.qa.results) if (!r.pass || opt.all) log(`  [${r.pass ? 'Đạt' : r.lvl === 'b' ? 'Chặn' : 'Cảnh báo'}] ${r.group} · ${r.check}: ${r.detail}`);
  log(`${L.id}: ${E.SL[L.status].l}`) }

async function publish(L) {
  need(L, 'final_approved'); if (L.voice && !E.voiceLabel(L)) die('Sản phẩm có giọng AI phải có nhãn (aiLabel hoặc cloneLabel trong config)'); const cp = E.cloneProblems(L); if (cp.length) die('Giọng nhân bản: ' + cp.join('; '));
  E.stepPublish(L, { label: true, platform: process.env.PUBLISH_WEBHOOK_URL ? 'Nền tảng học (webhook)' : 'Lưu trữ' });
  const v = 'v' + L.publish.masterVersion, arc = path.join(ROOT, 'archive', L.id, v); fs.mkdirSync(arc, { recursive: true });
  const b = path.join(ldir(L.id), 'build'); if (fs.existsSync(b)) fs.cpSync(b, arc, { recursive: true });
  L.publish.archive = path.relative(ROOT, arc); const manifest = { lesson_id: L.id, title: L.title, brand: L.brand, publish: L.publish, files: fs.existsSync(arc) ? fs.readdirSync(arc) : [] };
  fs.writeFileSync(path.join(arc, 'manifest.json'), J(manifest));
  if (process.env.PUBLISH_WEBHOOK_URL) { const r = await fetch(process.env.PUBLISH_WEBHOOK_URL, { method: 'POST', headers: { 'content-type': 'application/json', ...(process.env.PUBLISH_WEBHOOK_TOKEN ? { authorization: 'Bearer ' + process.env.PUBLISH_WEBHOOK_TOKEN } : {}) }, body: J(manifest) }); log('  Webhook nền tảng: ' + r.status) }
  save(L); log(`${L.id}: đã xuất bản, lưu ở ${L.publish.archive}`) }

// Duyệt bằng dòng lệnh: vẫn là NGƯỜI duyệt, ghi tên vào nhật ký. Không bao giờ tự duyệt.
function approve(L) {
  const g = +opt.gate, by = opt.by; if (!by || by === true) die('Cần --by "Tên người duyệt"');
  if (g === 1) { need(L, 'master_draft'); const cf = E.fieldsFlagged(L).filter(f => { const [k, i] = f.split('#'); const x = Array.isArray(L.master.fields[k]) ? L.master.fields[k][i - 1] : L.master.fields[k]; return (x.flags || []).includes('conflict') }); if (cf.length) die('Còn mâu thuẫn chưa chọn: ' + cf.join(', ') + '. Giải ở web app.'); const lm = E.legalMissing(L); if (lm.length) die('Bài Tax thiếu căn cứ: ' + lm.join(', ')); E.approveMaster(L, by) }
  else if (g === 2) { need(L, 'scripts_draft'); const blk = E.runChecks(L, 'script').filter(r => !r.pass && r.lvl === 'b'); if (blk.length) die('Kịch bản còn lỗi chặn: ' + blk.map(r => r.check + ' (' + r.detail + ')').join('; ')); E.move(L, 'scripts_approved', 'Cổng 2: biên tập duyệt kịch bản', { who: by, role: 'editor' }) }
  else if (g === 3) { need(L, 'qa_passed'); if ((L.notes || []).some(n => !n.fixed)) die('Còn ghi chú lỗi chưa sửa'); E.move(L, 'final_approved', 'Cổng 3: duyệt cuối', { who: by, role: 'product' }) }
  else die('--gate 1, 2 hoặc 3'); save(L); log(`${L.id}: ${E.SL[L.status].l} (duyệt bởi ${by})`) }

/* ---------- chuyên gia và giọng nhân bản ---------- */
function slug(n) { return n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') }
function expertCmd() {
  const cfg = E.S.cfg; cfg.experts = cfg.experts || {}; const sub = pos[0];
  if (sub === 'add') { const name = pos.slice(1).join(' ') || opt.name; if (!name || name === true) die('factory expert add "Tên chuyên gia"'); const id = opt.id || slug(name); cfg.experts[id] = Object.assign({ name, voice_id: '', clone_type: '', speed: 1, consent_signed: false, consent_date: '', consent_scope: '' }, cfg.experts[id] || {}, { name }); saveCfg(cfg); return log('Đã thêm chuyên gia ' + id) }
  if (sub === 'set') { const x = cfg.experts[pos[1]] || die('Không có chuyên gia ' + pos[1]); for (const k of ['voice_id', 'clone_type', 'speed', 'consent_date', 'consent_scope']) if (opt[k.replace('_', '-')] != null) x[k] = k === 'speed' ? +opt.speed : opt[k.replace('_', '-')];
    if (opt.consent != null) x.consent_signed = opt.consent === true || opt.consent === 'yes'; saveCfg(cfg); return log(J(x)) }
  const ls = Object.entries(cfg.experts); if (!ls.length) return log('Chưa có chuyên gia. factory expert add "Tên"');
  for (const [id, x] of ls) log(`${id.padEnd(16)} ${x.name.padEnd(22)} giọng: ${x.voice_id || '[CẦN ĐIỀN]'}  đồng ý: ${x.consent_signed && x.consent_date ? 'có (' + x.consent_date + ')' : 'CHƯA'}  bài: ${Object.values(E.S.lessons).filter(L => L.expert_id === id).map(L => L.id).join(', ') || '—'}`);
  log(`Chế độ giọng: ${cfg.voiceMode === 'expert_clone' ? 'chuyên gia 100%' : 'mascot'} (đổi: factory voice-mode expert_clone|mascot)`) }
function setExpert() { const L = get(pos[0]), x = pos[1]; if (!E.S.cfg.experts?.[x]) die('Không có chuyên gia ' + x); L.expert_id = x; E.logIt(L, 'Gắn chuyên gia: ' + E.S.cfg.experts[x].name, { who: opt.by || 'Product', role: 'product' }); save(L); log(`${L.id} → ${E.S.cfg.experts[x].name}`) }
function voiceMode() { const m = pos[0]; if (!['mascot', 'expert_clone'].includes(m)) die('factory voice-mode mascot|expert_clone'); E.S.cfg.voiceMode = m; saveCfg(E.S.cfg); log('Chế độ giọng: ' + m) }

// Nhân bản nhanh (Instant Voice Cloning) qua API ElevenLabs. Mặc định lấy đoạn Insight của các bài
// (chỉ có chuyên gia nói, không lẫn tiếng người dẫn), hoặc file ghi âm riêng qua --audio a.wav,b.wav.
async function cloneVoice() {
  const cfg = E.S.cfg, id = pos[0], x = cfg.experts?.[id] || die('Không có chuyên gia ' + id + '. factory expert add "Tên"');
  if (!x.consent_signed || !x.consent_date) die(`Chưa có văn bản đồng ý của ${x.name}. Ghi nhận trước: factory expert set ${id} --consent yes --consent-date YYYY-MM-DD --consent-scope "..."`);
  const key = process.env.ELEVENLABS_API_KEY || die('Thiếu ELEVENLABS_API_KEY');
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'clone-')), files = []; let total = 0; const maxS = (+opt.minutes || 10) * 60;
  const add = (src, a, b, label) => { if (total >= maxS) return; const out = path.join(tmp, `s${files.length}.mp3`); const args = []; if (a != null) args.push('-ss', String(a), '-to', String(b)); A.ff([...args, '-i', src, '-af', 'silenceremove=stop_periods=-1:stop_duration=0.8:stop_threshold=-45dB,highpass=f=70', '-ac', '1', '-ar', '44100', '-b:a', '192k', out]); const d = A.duration(out); total += d; files.push(out); log(`  + ${label}: ${mmss(d)}`) };
  if (opt.audio) for (const f of String(opt.audio).split(',')) add(f.trim(), null, null, path.basename(f));
  else { const ls = (opt.from ? String(opt.from).split(',') : Object.values(E.S.lessons).filter(L => L.expert_id === id).map(L => L.id)).map(get);
    for (const L of ls) { const rf = recordFile(L), ins = L.record?.insight; if (rf && ins) add(rf, ins.start, ins.end, L.id + ' Insight'); else warn(`  Bỏ qua ${L.id}: ${rf ? 'chưa có mốc Insight' : 'chưa có file record'}`) } }
  if (!files.length) die('Không có đoạn ghi âm nào. Dùng --audio file.wav (chỉ giọng chuyên gia) hoặc --from <mã bài có record>');
  if (total < 60) warn(`  Cảnh báo: mới có ${mmss(total)} ghi âm; nên có 1–3 phút sạch cho nhân bản nhanh.`);
  const fd = new FormData(); fd.append('name', `TMJ ${x.name}`); fd.append('remove_background_noise', 'true');
  fd.append('description', `Giọng nhân bản của chuyên gia ${x.name} cho bài học TMJ. Đồng ý ngày ${x.consent_date}; phạm vi: ${x.consent_scope || ''}`);
  fd.append('labels', JSON.stringify({ language: 'vi', use: 'tmj-lessons' }));
  for (const f of files) fd.append('files', new Blob([fs.readFileSync(f)], { type: 'audio/mpeg' }), path.basename(f));
  log(`  Gửi ${files.length} đoạn (${mmss(total)}) lên ElevenLabs…`);
  const r = await fetch('https://api.elevenlabs.io/v1/voices/add', { method: 'POST', headers: { 'xi-api-key': key }, body: fd });
  const t = await r.text(); fs.rmSync(tmp, { recursive: true, force: true });
  if (!r.ok) { let m = t; try { const j = JSON.parse(t); m = j.detail?.message || j.detail?.status || t } catch (e) {} die('ElevenLabs từ chối (' + r.status + '): ' + m) }
  const j = JSON.parse(t); x.voice_id = j.voice_id; x.clone_type = 'instant'; saveCfg(cfg);
  log(`Đã tạo giọng nhân bản ${x.name}: ${j.voice_id}${j.requires_verification ? ' (ElevenLabs yêu cầu xác minh)' : ''}`) }

async function step(L) { const s = L.status; if (s === 'draft_submitted') await checkIntake(L); else if (s === 'recorded') await buildMaster(L); else if (s === 'master_approved') await writeScripts(L); else if (s === 'scripts_approved') await voice(L); else if (s === 'voiced') await render(L); else if (s === 'rendered') qa(L); else return false; return true }

/* ---------- lệnh ---------- */
const HELP = `TMJ Lesson Factory

  factory init [--samples]                 tạo config/ (và 6 bài mẫu)
  factory status                           bảng trạng thái mọi bài
  factory import <app-export.json>         nhận dữ liệu xuất từ web app (Cấu hình > Xuất toàn bộ)
  factory export [file.json]               xuất để web app nhập lại (Cấu hình > Nhập từ .json)
  factory check-intake <id|--module X>     bước 3: soát phiếu
  factory record <id> --transcript f.txt|--fireflies [--audio f.wav] [--insight 11:05-12:40]
  factory build-master <id>                bước 5: lập Bản gốc
  factory approve <id> --gate 1|2|3 --by "Tên"   người duyệt ở dòng lệnh (thay cho web app)
  factory write-scripts <id>               bước 6: ba kịch bản + quiz + dữ liệu AI
  factory voice <id> [--estimate]          bước 7: tạo giọng, ghép, chuẩn hóa -16 LUFS
  factory render <id> [--draft] [--workers 4]   bước 8: MP4, sách nói MP3, ebook DOCX/PDF, SRT, gói bàn giao
  factory qa <id> [--all]                  bước 9: kiểm tra tự động
  factory publish <id>                     bước 10: lưu trữ + webhook nền tảng
  factory run --status X [--until Y]       chạy hàng loạt tới điểm dừng cần người
  factory voice-mode mascot|expert_clone   giọng mascot, hoặc giọng chuyên gia 100% (nhân bản)
  factory expert [add "Tên" | set <id> --voice-id X --consent yes --consent-date YYYY-MM-DD --consent-scope "..."]
  factory set-expert <lesson_id> <expert_id>
  factory clone-voice <expert_id> [--from id1,id2 | --audio a.wav,b.wav] [--minutes 10]
  factory selftest                         chạy thử trọn dây chuyền trên bài mẫu (giọng espeak, bản nháp)

Chung: --no-ai (chỉ dùng bộ quy tắc), --force (chạy lại bước), FACTORY_DIR=thư mục dữ liệu`;

if (require.main === module) (async () => {
  if (!cmd || cmd === 'help' || opt.help) return log(HELP);
  if (cmd === 'selftest') return selftest();
  E.S.cfg = loadCfg(); E.S.lessons = loadAll();
  if (cmd === 'init') { saveCfg(E.S.cfg); fs.mkdirSync(LDIR, { recursive: true }); if (opt.samples) { E.S.cfg.useClaude = false; for (const L of await E.seedAll()) save(L) } return log('Đã tạo ' + path.relative(process.cwd(), CFG) + (opt.samples ? ' và 6 bài mẫu' : '')) }
  if (cmd === 'status') { const ls = Object.values(E.S.lessons).sort((a, b) => a.id.localeCompare(b.id)); if (!ls.length) return log('Chưa có bài. factory init --samples hoặc factory import'); for (const L of ls) log(`${L.id.padEnd(14)} ${E.SL[L.status].l.padEnd(20)} ${L.status === 'published' ? '' : 'chờ ' + E.ROLE[E.SL[L.status].who]}  ${L.title}`); return }
  if (cmd === 'import') { const o = JSON.parse(fs.readFileSync(pos[0] || die('Thiếu file'), 'utf8')); let n = 0; for (const L of Object.values(o.lessons || {})) if (L && L.id && L.status) { save(L); n++ } if (o.cfg) saveCfg(Object.assign(loadCfg(), o.cfg)); return log(`Đã nhận ${n} bài`) }
  if (cmd === 'export') { const f = pos[0] || 'tmj_factory_export.json'; fs.writeFileSync(f, J({ lessons: E.S.lessons, cfg: E.S.cfg })); return log('Đã xuất ' + f + '. Trong web app: Cấu hình > Nhập từ .json') }
  if (cmd === 'run') {
    const st = opt.status; if (!E.MACHINE.includes(st)) die('--status phải là một trong: ' + E.MACHINE.join(', '));
    setupAI(); const ls = Object.values(E.S.lessons).filter(L => L.status === st); if (!ls.length) return log('Không có bài ở ' + st);
    for (const L of ls) { let g = 0; while (g++ < 8 && L.status !== opt.until && E.MACHINE.includes(L.status) && await step(L)); log(`→ ${L.id}: ${E.SL[L.status].l}${E.MACHINE.includes(L.status) ? '' : ', chờ ' + E.ROLE[E.SL[L.status].who]}`) }
    return }
  if (cmd === 'expert') return expertCmd();
  if (cmd === 'set-expert') return setExpert();
  if (cmd === 'voice-mode') return voiceMode();
  if (cmd === 'clone-voice') return cloneVoice();
  const map = { 'check-intake': checkIntake, record, 'build-master': buildMaster, 'write-scripts': writeScripts, voice, render, qa, publish, approve };
  if (!map[cmd]) { warn('Không có lệnh ' + cmd + '\n'); return log(HELP) }
  if (['check-intake', 'build-master', 'write-scripts'].includes(cmd)) setupAI();
  let ids = pos.length ? pos : []; if (opt.module) ids = Object.values(E.S.lessons).filter(L => L.module.startsWith(opt.module) || L.id.includes(opt.module)).map(L => L.id);
  if (!ids.length) die('Thiếu mã bài');
  for (const id of ids) await map[cmd](get(id));
})().catch(e => { warn('Lỗi: ' + (e.factory ? e.message : (e.stack || e.message || e))); process.exit(1) });

async function selftest() {
  const os = require('os'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmj-selftest-'));
  const me = (args, env = {}) => { log('$ factory ' + args.join(' ')); const r = spawnSync(process.execPath, [__filename, ...args], { cwd: dir, stdio: 'inherit', env: { ...process.env, ...env } }); if (r.status !== 0) throw new Error('Thất bại: ' + args.join(' ')) };
  me(['init', '--samples']); me(['status']);
  me(['approve', 'SM-05.01-B2', '--gate', '2', '--by', 'Kiểm thử']);
  me(['voice', 'SM-05.01-B2'], { VOICE_PROVIDER: 'espeak' });
  me(['render', 'SM-05.01-B2', '--draft']);
  me(['qa', 'SM-05.01-B2', '--all']);
  log('\nThư mục thử: ' + dir + '\nVideo: ' + path.join(dir, 'lessons/SM-05.01-B2/build/video.mp4'));
}

module.exports = { E, ROOT, LDIR, opt, loadCfg, saveCfg, loadAll, save, ldir, step, record, approve, setupAI, cloneVoice, recordFile, pos };
