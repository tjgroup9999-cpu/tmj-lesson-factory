// Tiện ích âm thanh dùng ffmpeg/ffprobe: đọc PCM, đo độ to, cắt, ghép, chuẩn hóa.
const { spawnSync, spawn } = require('child_process');
const fs = require('fs');

const SR = 48000;
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { maxBuffer: 1 << 30, ...opts });
  if (r.status !== 0) throw new Error(cmd + ' lỗi: ' + String(r.stderr || '').split('\n').slice(-6).join('\n'));
  return r;
}
const ff = args => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);

function duration(file) {
  const r = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file]);
  return parseFloat(String(r.stdout)) || 0;
}
function sampleRate(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate', '-of', 'default=nw=1:nk=1', file]);
  return parseInt(String(r.stdout)) || 0;
}
// PCM mono float32 ở SR
function readPCM(file, { start, end, sr = SR } = {}) {
  const a = [];
  if (start != null) a.push('-ss', String(start));
  if (end != null) a.push('-to', String(end));
  const r = run('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...a, '-i', file, '-ac', '1', '-ar', String(sr), '-f', 'f32le', '-']);
  const b = r.stdout;
  return new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4));
}
function writeWav(file, pcm, sr = SR) {
  const n = pcm.length, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(pcm[i] * 32767))), 44 + i * 2);
  fs.writeFileSync(file, buf);
}
// Độ to theo EBU R128 (LUFS tích hợp, đỉnh thật dBTP)
function loudness(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-filter_complex', 'ebur128=peak=true', '-f', 'null', '-'], { maxBuffer: 1 << 28 });
  const s = String(r.stderr);
  const I = s.match(/Integrated loudness:[\s\S]*?I:\s*(-?[\d.]+) LUFS/), P = s.match(/True peak:[\s\S]*?Peak:\s*(-?[\d.]+) dBFS/);
  return { lufs: I ? +I[1] : null, peak: P ? +P[1] : null };
}
// Chuẩn hóa 2 lượt về -16 LUFS, đỉnh -1,5 dBTP
function normalize(inp, out, I = -16, TP = -2.2) {
  normalizeOnce(inp, out, I, TP);
  const m = loudness(out);
  if (m.lufs == null || Math.abs(m.lufs - I) <= 0.5) return m;
  // Lượt tuyến tính không đạt (bị giới hạn bởi đỉnh): nén nhẹ đỉnh rồi chuẩn hóa động
  const tmp = out + '.lim.wav';
  ff(['-i', inp, '-af', `alimiter=limit=0.5:level=false,loudnorm=I=${I}:TP=${TP}:LRA=11`, '-ar', String(SR), tmp]);
  fs.renameSync(tmp, out);
  return loudness(out);
}
function normalizeOnce(inp, out, I, TP) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', inp, '-af', `loudnorm=I=${I}:TP=${TP}:LRA=11:print_format=json`, '-f', 'null', '-'], { maxBuffer: 1 << 28 });
  const m = String(r.stderr).match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
  if (!m) { ff(['-i', inp, '-af', `loudnorm=I=${I}:TP=${TP}:LRA=11`, '-ar', String(SR), out]); return; }
  const j = JSON.parse(m[0]);
  ff(['-i', inp, '-af', `loudnorm=I=${I}:TP=${TP}:LRA=11:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true`, '-ar', String(SR), out]);
}
// Đường bao âm lượng 30 khung/giây, 0..1, để khớp miệng
function envelope(pcm, fps = 30, sr = SR) {
  const step = Math.round(sr / fps), n = Math.ceil(pcm.length / step), env = new Array(n);
  let mx = 1e-9;
  for (let i = 0; i < n; i++) { let s = 0; const a = i * step, b = Math.min(pcm.length, a + step); for (let j = a; j < b; j++) s += pcm[j] * pcm[j]; env[i] = Math.sqrt(s / Math.max(1, b - a)); }
  const sorted = [...env].sort((a, b) => a - b); mx = sorted[Math.floor(n * 0.97)] || 1e-9;
  return env.map(v => +Math.min(1, v / mx).toFixed(2));
}
// Phân tích file record: độ to, nền ồn, tần số mẫu, gợi ý đoạn Insight (khúc nói liền 45–150 giây cuối bài)
function analyzeRecord(file) {
  const pcm = readPCM(file, { sr: 8000 }), fr = 400, n = Math.floor(pcm.length / fr), db = [];
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * fr; j < (i + 1) * fr; j++) s += pcm[j] * pcm[j]; db.push(20 * Math.log10(Math.sqrt(s / fr) + 1e-9)); }
  const noise = [...db].sort((a, b) => a - b)[Math.floor(n * 0.1)] ?? -90;
  const segs = []; let st = -1, gap = 0;
  for (let i = 0; i < n; i++) { if (db[i] > noise + 12) { if (st < 0) st = i; gap = 0 } else if (st >= 0) { gap++; if (gap > 30) { segs.push([st * .05, (i - gap) * .05]); st = -1; gap = 0 } } }
  if (st >= 0) segs.push([st * .05, n * .05]);
  const dur = duration(file); let ins = null;
  for (let i = segs.length - 1; i >= 0; i--) { const L = segs[i][1] - segs[i][0]; if (L >= 45 && L <= 150) { ins = { start: +segs[i][0].toFixed(1), end: +segs[i][1].toFixed(1) }; break } }
  if (!ins) { const e = segs.length ? segs[segs.length - 1][1] : dur; ins = { start: +Math.max(0, e - 90).toFixed(1), end: +e.toFixed(1) } }
  const L = loudness(file);
  return { duration: +dur.toFixed(1), sr: sampleRate(file), lufs: L.lufs, peak: L.peak, noise: +noise.toFixed(1), insight: { ...ins, confirmed: false } };
}

module.exports = { SR, ff, run, duration, sampleRate, readPCM, writeWav, loudness, normalize, envelope, analyzeRecord, spawn };
