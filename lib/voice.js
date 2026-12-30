// Lớp giọng chung (đặc tả 9.3): synthesize(text, voice_config) -> {audio_file, duration, word_timings?}
// Nhà cung cấp: elevenlabs, vbee (khóa trong biến môi trường), espeak (giọng máy cục bộ, miễn phí, chỉ để thử dây chuyền).
const fs = require('fs');
const path = require('path');
const A = require('./audio');

async function elevenlabs(text, cfg, out) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error('Thiếu ELEVENLABS_API_KEY');
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(cfg.voice_id)}/with-timestamps?output_format=mp3_44100_128`;
  const r = await fetch(url, { method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ text, model_id: process.env.ELEVENLABS_MODEL || 'eleven_flash_v2_5', language_code: 'vi', voice_settings: { speed: +cfg.speed || 1 } }) });
  if (!r.ok) throw new Error('ElevenLabs ' + r.status + ': ' + (await r.text()).slice(0, 200));
  const j = await r.json();
  fs.writeFileSync(out, Buffer.from(j.audio_base64, 'base64'));
  const al = j.alignment, wt = [];
  if (al?.characters) { let w = '', s = null; al.characters.forEach((c, i) => { if (/\s/.test(c)) { if (w) wt.push({ word: w, start: s, end: al.character_end_times_seconds[i - 1] }); w = ''; s = null } else { if (s == null) s = al.character_start_times_seconds[i]; w += c } }); if (w) wt.push({ word: w, start: s, end: al.character_end_times_seconds.at(-1) }) }
  return wt;
}

// Vbee: gửi yêu cầu rồi chờ link file. Địa chỉ và tham số theo tài liệu API của Vbee; đổi bằng biến môi trường nếu Vbee cập nhật.
async function vbee(text, cfg, out) {
  const token = process.env.VBEE_API_TOKEN, appId = process.env.VBEE_APP_ID;
  if (!token || !appId) throw new Error('Thiếu VBEE_API_TOKEN hoặc VBEE_APP_ID');
  const base = process.env.VBEE_API_URL || 'https://vbee.vn/api/v1/tts';
  const H = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
  const r = await fetch(base, { method: 'POST', headers: H, body: JSON.stringify({ app_id: appId, response_type: 'indirect', callback_url: process.env.VBEE_CALLBACK_URL || 'https://example.invalid/callback', input_text: text, voice_code: cfg.voice_id, audio_type: 'mp3', bitrate: 128, speed_rate: String(+cfg.speed || 1) }) });
  if (!r.ok) throw new Error('Vbee ' + r.status + ': ' + (await r.text()).slice(0, 200));
  const j = await r.json(); const id = j.result?.request_id || j.request_id;
  if (!id) throw new Error('Vbee không trả request_id: ' + JSON.stringify(j).slice(0, 200));
  for (let i = 0; i < 60; i++) {
    await new Promise(s => setTimeout(s, 1500));
    const q = await fetch(base + '/' + id, { headers: H }); const k = await q.json(); const link = k.result?.audio_link || k.audio_link;
    if (link) { const a = await fetch(link); fs.writeFileSync(out, Buffer.from(await a.arrayBuffer())); return null }
    if ((k.result?.status || k.status) === 'FAILURE') throw new Error('Vbee báo lỗi khi tạo giọng');
  }
  throw new Error('Vbee quá thời gian chờ');
}

function espeak(text, cfg, out, wpm) {
  const v = process.env.ESPEAK_VOICE || 'vi';
  // -g: khoảng ngắt giữa các tiếng (đơn vị 10 ms) để tiếng không dính vào nhau
  A.run('espeak-ng', ['-v', v, '-s', String(Math.round(150 * (+cfg.speed || 1))), '-g', '4', '-w', out + '.wav', text]);
  A.ff(['-i', out + '.wav', '-ar', String(A.SR), '-ac', '1', out]); fs.unlinkSync(out + '.wav');
  return null;
}

// Piper: giọng nơ-ron chạy cục bộ, miễn phí. Cần PIPER_MODEL (file .onnx giọng tiếng Việt) và PIPER_BIN nếu piper không nằm trong PATH.
function piper(text, cfg, out) {
  const model = process.env.PIPER_MODEL;
  if (!model || !fs.existsSync(model)) throw new Error('Thiếu PIPER_MODEL (đường dẫn file giọng .onnx, ví dụ vi_VN-vais1000-medium.onnx)');
  const raw = out + '.raw.wav';
  A.run(process.env.PIPER_BIN || 'piper', ['-m', model, '-f', raw, '--length-scale', String(1 / (+cfg.speed || 1)), '--sentence-silence', '0.25'], { input: text });
  A.ff(['-i', raw, '-ar', String(A.SR), '-ac', '1', out]); fs.unlinkSync(raw);
  return null;
}

// Kéo tốc độ đọc về khoảng mục tiêu (mặc định 225 tiếng/phút) mà không đổi cao độ.
function trimSilence(file) {
  const tmp = file + '.trim.wav';
  const f = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.06,areverse';
  A.ff(['-i', file, '-af', f, '-ar', String(A.SR), '-ac', '1', tmp]);
  fs.renameSync(tmp, file);
}
function fitTempo(file, syllables, target, lo = 0.8, hi = 1.25, tol = 10) {
  trimSilence(file);
  const d = A.duration(file), wpm = syllables / (d / 60);
  if (!syllables || Math.abs(wpm - target) <= tol) return 1;
  const f = Math.min(hi, Math.max(lo, target / wpm));
  const tmp = file + '.tmp.wav';
  A.ff(['-i', file, '-af', `atempo=${f.toFixed(4)}`, '-ar', String(A.SR), '-ac', '1', tmp]);
  fs.renameSync(tmp, file);
  return f;
}

const EXT = { elevenlabs: 'mp3', vbee: 'mp3', piper: 'wav', espeak: 'wav' };
function pick(mascot) {
  const forced = process.env.VOICE_PROVIDER;
  const p = forced || mascot.provider || (process.env.PIPER_MODEL ? 'piper' : 'espeak');
  return EXT[p] ? p : 'espeak';
}

// Tạo (hoặc lấy từ bộ nhớ đệm) một câu. Bộ nhớ đệm theo nội dung + nhà cung cấp + giọng: câu không đổi thì không tạo lại.
async function synthesize(text, mascot, dir, hashFn, wpm) {
  const provider = pick(mascot), cfg = { voice_id: mascot.voice_id, speed: mascot.speed };
  const h = hashFn(text + '|' + provider + '|' + (cfg.voice_id || process.env.PIPER_MODEL || '') + '|' + (cfg.speed || 1) + '|v3');
  const file = path.join(dir, h + '.' + EXT[provider]);
  let cached = fs.existsSync(file), word_timings = null;
  const meta = file + '.json';
  if (!cached) {
    fs.mkdirSync(dir, { recursive: true });
    if (provider === 'elevenlabs') word_timings = await elevenlabs(text, cfg, file);
    else if (provider === 'vbee') await vbee(text, cfg, file);
    else if (provider === 'piper') piper(text, cfg, file);
    else espeak(text, cfg, file, wpm);
    if (word_timings) fs.writeFileSync(meta, JSON.stringify(word_timings));
  } else if (fs.existsSync(meta)) word_timings = JSON.parse(fs.readFileSync(meta, 'utf8'));
  // Chỉnh tốc độ về mục tiêu trên một bản sao (.fit.wav): file gốc giữ nguyên làm bộ nhớ đệm,
  // nên chỉnh lại không phải gọi nhà cung cấp lần nữa, không tốn thêm ký tự.
  const syl = text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
  const local = provider === 'espeak' || provider === 'piper';
  const fit = path.join(dir, h + '.fit.wav');
  if (!fs.existsSync(fit)) {
    A.ff(['-i', file, '-ar', String(A.SR), '-ac', '1', fit]);
    const f = fitTempo(fit, syl, wpm || 225, local ? 0.8 : 0.85, local ? 1.25 : 1.15, local ? 10 : 15);
    if (word_timings && f !== 1) word_timings = word_timings.map(w => ({ ...w, start: w.start / f, end: w.end / f }));
  }
  return { audio_file: fit, source_file: file, duration: A.duration(fit), word_timings, cached, provider, hash: h };
}

module.exports = { synthesize, pick };
