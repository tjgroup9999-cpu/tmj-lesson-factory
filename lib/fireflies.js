// Lấy bản chép lời từ Fireflies theo mã bài (tên cuộc họp phải chứa mã bài). Khóa: FIREFLIES_API_KEY.
const mmss = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0');
async function fetchTranscript(lessonId) {
  const key = process.env.FIREFLIES_API_KEY;
  if (!key) throw new Error('Thiếu FIREFLIES_API_KEY');
  const query = `query T($title: String) { transcripts(title: $title) { id title date sentences { text start_time speaker_name } } }`;
  const r = await fetch('https://api.fireflies.ai/graphql', { method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: JSON.stringify({ query, variables: { title: lessonId } }) });
  if (!r.ok) throw new Error('Fireflies ' + r.status + ': ' + (await r.text()).slice(0, 200));
  const j = await r.json();
  if (j.errors) throw new Error('Fireflies: ' + j.errors.map(e => e.message).join('; '));
  const list = (j.data?.transcripts || []).filter(t => (t.title || '').includes(lessonId)).sort((a, b) => (b.date || 0) - (a.date || 0));
  if (!list.length) throw new Error('Fireflies chưa có bản chép lời nào có tên chứa ' + lessonId);
  return { id: list[0].id, title: list[0].title, lines: (list[0].sentences || []).map(s => ({ t: mmss(+s.start_time || 0), text: String(s.text || '').trim() })).filter(x => x.text) };
}
// Đọc file chép lời: mỗi dòng có mốc mm:ss (bản xuất Fireflies dạng "Tên (mm:ss): câu" cũng được)
function parseText(txt) {
  return String(txt).split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const m = l.match(/^(?:\[?\s*)?(?:([^:(\[]{1,30})\s*)?[\[(]?\s*(\d{1,2}:\d{2})(?::\d{2})?\s*[\])]?\s*[:\-–]?\s*(.*)$/);
    return m && m[3] ? { t: m[2].padStart(5, '0'), text: m[3].trim() } : null;
  }).filter(Boolean);
}
module.exports = { fetchTranscript, parseText };
