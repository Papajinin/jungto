// 음성으로 읽을 글 만들기 (make.swift가 화면 없는 사파리 엔진에서 tts-text.js 다음에 불러 씀)
// 화면의 글은 그대로 두고 읽을 때만 다듬음
const HAN = '\\u2E80-\\u2FDF\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF';
// 이상하게 읽는 말은 여기에 [화면의 말, 읽을 말]로 추가
const SAY = [['dhūta', '두타'], ['avihiṁsāka, ', ''], ['○○제일', '무슨 제일'], [' vs ', ' 대 ']];
function speechText(s) {
  s = s
    .replace(new RegExp(`[${HAN}]+`, 'g'), '')                         // 팔경계八敬戒 → 팔경계
    .replace(/\([^()가-힣0-9]*\)/g, '')                                  // 한자나 로마자만 있던 괄호
    .replace(/\(\s*[,·:]\s*/g, '(')                                      // (識, 앎) → (앎)
    .replace(/\p{Extended_Pictographic}️?/gu, m => '↔'.includes(m) ? ', ' : '')
    .replace(/[①-⑳]/g, c => ` ${c.charCodeAt(0) - 0x245F}, `)
    .replace(/B\.\s?C\.\s*/g, '기원전 ')
    .replace(/(\d)\s*~\s*(기원전 )?(\d)/g, (m, x, b, y) => `${x}에서 ${b || ''}${y}`)
    .replace(/[→←↓↑↔▶◆■▪·\/=+―—|]+/g, ', ')
    .replace(/([^\s.?!…"”'’])(["”'’]?)\s*『([^』]+)』\s*$/, '$1$2. $3')          // 인용 끝의 경전 이름 앞에서 쉼
    .replace(/[『』「」〈〉【】<>✗~\[\]"“”'‘’]/g, '')
    .replace(/\s+-\s+/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/\([\s,]+/g, '(')
    .replace(/\s+([,.?!)])/g, '$1')
    .replace(/([,.?!:])(?:\s*,)+/g, '$1')
    .replace(/^[\s,.:)]+/, '')
    .replace(/[\s,:]+$/, '')
    .trim();
  SAY.forEach(([a, b]) => { s = s.split(a).join(b); });
  return s;
}
function blockText(el) {
  const c = el.cloneNode(true);
  c.querySelectorAll(el.tagName === 'TR' ? 'ul,ol' : TTS_SEL).forEach(e => e.remove());   // 안쪽 목록은 따로 읽음
  c.querySelectorAll('br').forEach(b => b.replaceWith(' , '));
  c.querySelectorAll('td, th, small, .tagk, .emo span, .ex span').forEach(e => { e.prepend(' , '); e.append(' , '); });
  return speechText(c.textContent);
}
// 맥의 Siri 음성은 한 번에 30초쯤까지만 읽고 뒤를 잘라 버림 → 긴 문단은 문장에서 나눠 \n으로 이음 (make.swift가 따로 읽어 붙임)
const PART = 130;
function splitLong(t) {
  if (t.length <= PART) return t;
  const out = [];
  let buf = '';
  const add = s => { if (buf && buf.length + s.length > PART) { out.push(buf.trim()); buf = ''; } buf += s; };
  (t.match(/.+?(?:[.?!…]+(?=\s|$)|$)\s*/g) || []).forEach(s => {
    if (s.length <= 180) add(s);   // 조금 긴 한 문장은 그대로 (180자 = 약 24초)
    else (s.match(/.{1,100}(?:,\s|$)|.{1,100}(?:\s|$)/g) || [s]).forEach(add);
  });
  if (buf.trim()) out.push(buf.trim());
  return out.join('\n');
}
// → {hash, blocks:[[몇 번째 문단, 읽을 글, 제목인지]]}
function speechOf(L, mode) {
  const e = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  // app.js render()의 맨 위와 같은 차례
  document.body.innerHTML = `<h1>${e(L.title)}</h1>` +
    (L.goals && L.goals.length ? `<div class="box"><h2>학습 목표</h2><ul>${L.goals.map(g => `<li>${e(g)}</li>`).join('')}</ul></div>` : '') + L[mode];
  const blocks = [];
  document.querySelectorAll(TTS_SEL).forEach((el, i) => {
    let t = blockText(el);
    if (el.tagName === 'H1') t = `${L.unit || '실천적 불교사상'} ${L.no || L.n}강. ${t}.`;
    else if (el.closest('.box') && mode === 'exp') return;   // 학습 목표는 원문에서만
    if (/[가-힣a-zA-Z0-9]/.test(t)) blocks.push([i, splitLong(t), /^H\d$/.test(el.tagName)]);
  });
  // 어느 문단에도 안 들어간 글이 있는지 (흐름 그림은 일부러 건너뜀)
  document.querySelectorAll(TTS_SEL + ',pre').forEach(x => x.remove());
  return { hash: ttsHash(L, mode), say: ttsHash({ n: 0, title: JSON.stringify(blocks) }, ''), blocks, left: document.body.textContent.trim() };
}
