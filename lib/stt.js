// Chuyển giọng thành chữ bằng ElevenLabs (scribe_v1): tiếng Việt, mốc thời gian từng từ, phân biệt người nói.
const fs = require('fs');
const path = require('path');
const mmss = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0');
async function transcribe(file, { speakers } = {}) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error('Máy chủ chưa có ELEVENLABS_API_KEY');
  const fd = new FormData();
  fd.append('model_id', process.env.ELEVENLABS_STT_MODEL || 'scribe_v1');
  fd.append('language_code', 'vie'); fd.append('diarize', 'true'); fd.append('tag_audio_events', 'false');
  if (speakers) fd.append('num_speakers', String(speakers));
  fd.append('file', new Blob([fs.readFileSync(file)]), path.basename(file));
  const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': key }, body: fd });
  const t = await r.text();
  if (!r.ok) { let m = t; try { const j = JSON.parse(t); m = j.detail?.message || j.detail?.status || t } catch (e) {} throw new Error('ElevenLabs chuyển giọng thành chữ: ' + r.status + ' ' + String(m).slice(0, 200)) }
  const j = JSON.parse(t), words = (j.words || []).filter(w => w.type === 'word' || w.type === 'spacing');
  // gom từ thành câu: cắt ở dấu chấm câu, đổi người nói, hoặc ngừng quá 1,2 giây
  const lines = []; let cur = null, last = null;
  for (const w of words) {
    if (w.type === 'spacing') { if (cur) cur.text += ' '; continue }
    const brk = !cur || w.speaker_id !== cur.speaker || (last && w.start - last.end > 1.2) || /[.?!…]$/.test(cur.text.trim()) && cur.text.length > 40;
    if (brk) { if (cur) lines.push(cur); cur = { start: w.start, speaker: w.speaker_id, text: '' } }
    cur.text += w.text; last = w;
  }
  if (cur) lines.push(cur);
  const names = {}; let n = 0;
  return { language: j.language_code, lines: lines.map(l => ({ t: mmss(l.start), text: l.text.replace(/\s+/g, ' ').trim(), speaker: names[l.speaker] || (names[l.speaker] = 'Người ' + (++n)) })).filter(l => l.text) };
}
module.exports = { transcribe };
