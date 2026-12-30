// Nạp lõi quy trình từ app.html để web app và lệnh factory dùng chung MỘT bộ quy tắc.
// Lấy phần mã từ mục 1 tới hết mục 10 (dữ liệu, chuẩn hóa, các bước máy, kiểm tra, vẽ cảnh)
// và hai hàm ebook ở mục 11. Không chạy phần giao diện.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function slice(src, from, to) {
  const a = src.indexOf(from), b = src.indexOf(to, a + 1);
  if (a < 0 || b < 0) throw new Error('app.html không đúng cấu trúc: thiếu mốc "' + (a < 0 ? from : to) + '"');
  return src.slice(a, b);
}

function load(appPath = path.join(__dirname, '..', 'app.html')) {
  const html = fs.readFileSync(appPath, 'utf8');
  const core = slice(html, '/* ============ 1.', '/* ============ 11.');
  const ebook = slice(html, 'function mdInline', 'const xe=') + slice(html, 'function ebookHTML', 'const WEBM=');
  const exportsList = `S,STATES,SL,ROLE,MACHINE,FIELDS,PARTS,PROPS,POSES,OUTFITS,DEF_CFG,newLesson,seedAll,sampleRecord,
    stepReview,stepMaster,approveMaster,stepScripts,stepVoice,stepRender,stepQA,stepPublish,runChecks,timeline,subs,toSRT,
    frameSVG,voiceEstimate,applyPron,normalize,hash,words,mmss,parseMMSS,move,logIt,fieldsFlagged,legalMissing,audioFrom,
    ebookFrom,mdHTML,ebookHTML,clone,rate,voiceCfg,voiceLabel,cloneProblems,expertOf,stepDemo,splitSession,sampleSession,extractIntake,demoFlow`;
  const code = `{${core}\n${ebook}\nglobalThis.__E={${exportsList},setCL:c=>{CL=c},getCL:()=>CL};}`;
  const noop = () => {};
  const dummy = new Proxy(function () {}, { get: () => dummy, apply: () => dummy, set: () => true });
  const ctx = {
    console, setTimeout, clearTimeout, URL,
    localStorage: { getItem: () => null, setItem: noop },
    document: { querySelector: () => dummy, querySelectorAll: () => [] },
    window: {}, render: noop,
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(code, ctx, { filename: 'app.html#engine' });
  const E = ctx.__E;
  E.S.role = 'product';
  return E;
}

module.exports = { load };
