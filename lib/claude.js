// Lõi AI qua Claude API. Khóa lấy từ môi trường (ANTHROPIC_API_KEY) hoặc từ `ant auth login`.
// Trả về đối tượng có hàm json(prompt) giống năng lực `sample` của web app, để lõi dùng chung một prompt.
const Anthropic = require('@anthropic-ai/sdk').default || require('@anthropic-ai/sdk');

const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';

function parseJSON(text) {
  const t = text.replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
  try { return JSON.parse(t); } catch (e) {}
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error('Claude không trả JSON hợp lệ');
}

function create({ log = console.error } = {}) {
  const client = new Anthropic({ maxRetries: 2 });
  return {
    async json(prompt) {
      try {
        const stream = client.beta.messages.stream({
          model: MODEL,
          max_tokens: 64000,
          output_config: { effort: 'high' },
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: 'Bạn là lõi AI của xưởng sản xuất bài học TMJ. Chỉ trả lời bằng MỘT đối tượng JSON hợp lệ, không thêm chữ nào ngoài JSON.',
          messages: [{ role: 'user', content: prompt }],
        });
        const msg = await stream.finalMessage();
        if (msg.stop_reason === 'refusal') throw Object.assign(new Error('Claude từ chối: ' + (msg.stop_details?.category || '')), { code: 'refusal' });
        if (msg.stop_reason === 'max_tokens') throw Object.assign(new Error('Câu trả lời bị cắt (max_tokens)'), { code: 'truncated' });
        const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
        return parseJSON(text);
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError) { log('  Claude: chưa có khóa hợp lệ (ANTHROPIC_API_KEY hoặc ant auth login). Dùng bộ quy tắc.'); throw Object.assign(e, { code: 'not_granted' }); }
        if (e instanceof Anthropic.RateLimitError) { log('  Claude: đang bị giới hạn tần suất. Dùng bộ quy tắc cho lần này.'); throw Object.assign(e, { code: 'rate_limited' }); }
        if (e instanceof Anthropic.APIConnectionError) { log('  Claude: không kết nối được tới API.'); throw Object.assign(e, { code: 'unavailable' }); }
        log('  Claude: ' + (e.message || e) + '. Dùng bộ quy tắc.');
        throw e;
      }
    },
  };
}

module.exports = { create, MODEL, parseJSON };
