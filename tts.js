// Jungto 듣기: 원문 탭을 기기에 들어 있는 한국어 목소리로 읽어 줌 (글을 바깥으로 보내지 않음)
//  - 문단마다 색칠하고 화면이 따라감. 한 문단은 문장 몇 개씩(조각) 나눠 읽음 (긴 글을 한 번에 넘기면 멈추는 기기가 있음)
//  - 멈춤은 speechSynthesis.pause() 대신 끊었다가 그 조각부터 다시 읽음 (아이폰에서 pause가 불안정)
//  - app.js의 render()가 ttsReset(), showOnly()가 ttsStop()을 부름

const TTS_OK = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
const RATES = [0.8, 1, 1.2, 1.5];
const T = { on: false, playing: false, blocks: [], i: 0, parts: [], k: 0, run: 0, utt: null, lock: null, touched: 0 };

// ---------------------------------------------------------------- 읽을 글 다듬기 (화면의 글은 그대로)
const HAN = '\\u2E80-\\u2FDF\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF';
function speechText(s) {
  return s
    .replace(new RegExp(`[${HAN}]+`, 'g'), '')                         // 한글 옆 한자: 팔경계八敬戒 → 팔경계
    .replace(/\([^()가-힣0-9]*\)/g, '')                                  // 한자나 로마자만 있던 괄호
    .replace(/\(\s*[,·]\s*/g, '(')                                       // (識, 앎) → (앎)
    .replace(/[①-⑳]/g, c => ` ${c.charCodeAt(0) - 0x245F}, `)
    .replace(/B\.\s?C\.\s*/g, '기원전 ')
    .replace(/(\d)\s*~\s*(기원전 )?(\d)/g, (m, x, b, y) => `${x}에서 ${b || ''}${y}`)
    .replace(/[→▶◆■▪·\/=―—]+/g, ', ')
    .replace(/[『』"“”'‘’]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.?!)])/g, '$1')
    .replace(/([,.?!:])(?:\s*,)+/g, '$1')
    .replace(/^[\s,.:)]+/, '')
    .trim();
}
function blockText(el) {
  const c = el.cloneNode(true);
  // 줄바꿈·칸·꼬리표 사이는 잠깐 쉬게
  c.querySelectorAll('br').forEach(b => b.replaceWith(' , '));
  c.querySelectorAll('td, th, small, .tagk, .emo span, .ex span').forEach(e => { e.prepend(' , '); e.append(' , '); });
  return speechText(c.textContent);
}
function splitParts(text) {
  const out = [];
  let buf = '';
  const push = s => { if (buf && buf.length + s.length > 120) { out.push(buf.trim()); buf = ''; } buf += s; };
  (text.match(/.+?(?:[.?!…]+(?=\s|$)|$)\s*/g) || []).forEach(s => {
    if (s.length <= 160) push(s);
    else (s.match(/.{1,120}(?:[,\s]|$)|.{1,120}/g) || []).forEach(push);
  });
  if (buf.trim()) out.push(buf.trim());
  return out.filter(p => /[가-힣a-zA-Z0-9]/.test(p));
}

// ---------------------------------------------------------------- 목소리
function koVoices() { return TTS_OK ? speechSynthesis.getVoices().filter(v => /^ko/i.test(v.lang)) : []; }
function pickVoice() {
  const vs = koVoices();
  const yuna = vs.filter(v => /yuna|유나/i.test(v.name));
  return vs.find(v => v.voiceURI === S.voice) ||
    yuna.find(v => /premium|enhanced|프리미엄|고품질|향상/i.test(v.name + v.voiceURI)) || yuna[0] || vs[0] || null;
}
function newUtt(text) {
  const u = new SpeechSynthesisUtterance(text);
  const v = pickVoice();
  if (v) u.voice = v;
  u.lang = 'ko-KR';
  u.rate = S.rate || 1;
  return u;
}
function renderVoices() {
  const vs = koVoices(), now = pickVoice();
  $('voiceOpt').classList.toggle('hidden', vs.length < 2);   // 고를 것이 있을 때만
  $('voiceBtns').innerHTML = vs.map(v => `<button type="button" data-v="${esc(v.voiceURI)}" class="${v === now ? 'on' : ''}">${esc(v.name)}</button>`).join('');
}

// ---------------------------------------------------------------- 화면 켜 두기
async function keepAwake(on) {
  if (!on) { if (T.lock) T.lock.release().catch(() => {}); T.lock = null; return; }
  if (T.lock || !navigator.wakeLock) return;
  try {
    const l = await navigator.wakeLock.request('screen');
    if (!T.playing || T.lock) { l.release().catch(() => {}); return; }
    T.lock = l;
    l.addEventListener('release', () => { if (T.lock === l) T.lock = null; });
  } catch (e) {}
}

// ---------------------------------------------------------------- 읽기
function silence() {
  T.run++;   // 끊긴 조각이 뒤늦게 보내는 신호는 무시
  clearTimeout(T.wait);
  clearTimeout(T.guard);
  const busy = speechSynthesis.speaking || speechSynthesis.pending;
  if (busy) speechSynthesis.cancel();
  return busy;
}
function setPlaying(p) {
  T.playing = p;
  $('player').classList.toggle('playing', p);
  $('ttsPlay').setAttribute('aria-label', p ? '멈춤' : '재생');
  keepAwake(p);
}
function mark(follow) {
  doc.querySelectorAll('.tts-on').forEach(e => e.classList.remove('tts-on'));
  const b = T.blocks[T.i];
  if (!b) return;
  b.el.classList.add('tts-on');
  if (!follow || Date.now() - T.touched < 4000) return;   // 손으로 넘겨 보는 중이면 끌고 가지 않음
  const r = b.el.getBoundingClientRect(), top = barH() + 16, bottom = innerHeight - $('player').offsetHeight - 16;
  if (r.top < top || r.bottom > bottom) window.scrollTo({ top: r.top + scrollY - top - 24, behavior: 'smooth' });
}
function setBlock(i, follow) {
  T.i = i;
  T.k = 0;
  T.parts = splitParts(T.blocks[i].text);
  mark(follow);
}
function speak() {
  const wasBusy = silence();
  const run = T.run;
  setPlaying(true);
  const u = T.utt = newUtt(T.parts[T.k]);   // T.utt에 잡아 두지 않으면 끝 신호가 안 오는 기기가 있음
  u.onstart = () => { if (run === T.run) clearTimeout(T.guard); };
  u.onend = () => { if (run === T.run) next(); };
  u.onerror = () => { if (run === T.run) fail(); };
  T.guard = setTimeout(() => { if (run === T.run && !speechSynthesis.speaking) fail(); }, 5000);
  // 막 끊은 뒤에 곧바로 말하게 하면 소리가 안 나는 기기가 있어 잠깐 기다림
  if (wasBusy) T.wait = setTimeout(() => speechSynthesis.speak(u), 80);
  else speechSynthesis.speak(u);
}
function next() {
  if (T.k + 1 < T.parts.length) { T.k++; speak(); return; }
  if (T.i + 1 < T.blocks.length) { setBlock(T.i + 1, true); speak(); return; }
  ttsStop();
  toast('원문을 끝까지 읽었어요');
}
function fail() {
  pause();
  toast('소리가 끊겼어요. ▶를 다시 눌러 주세요');
}
function pause() { silence(); setPlaying(false); }
function playFrom(i) { T.touched = 0; setBlock(i, true); speak(); }
function move(d) {
  const i = Math.max(0, Math.min(T.blocks.length - 1, T.i + d));
  T.touched = 0;
  setBlock(i, true);
  if (T.playing) speak();
}

function ttsStart() {
  T.blocks = [...doc.querySelectorAll('h1,h2,h3,h4,p,li,tr,.emo')]
    .map(el => ({ el, text: blockText(el) }))
    .filter(b => splitParts(b.text).length);
  if (!T.blocks.length) return;
  T.on = true;
  $('player').classList.remove('hidden');
  $('listenBtn').classList.add('hidden');
  document.body.classList.add('tts');
  // 지금 보는 곳부터
  const top = barH() + 4;
  const i = T.blocks.findIndex(b => b.el.getBoundingClientRect().bottom > top + 12);
  playFrom(i < 0 ? T.blocks.length - 1 : i);
}
function ttsStop() {
  if (!T.on) return;
  pause();
  T.on = false;
  doc.querySelectorAll('.tts-on').forEach(e => e.classList.remove('tts-on'));
  $('player').classList.add('hidden');
  $('listenBtn').classList.toggle('hidden', S.mode !== 'orig');
  document.body.classList.remove('tts');
}
// 강의나 탭이 바뀌어 글을 새로 그렸을 때
function ttsReset() {
  ttsStop();
  $('listenBtn').classList.toggle('hidden', !TTS_OK || S.mode !== 'orig');
}
// 목차로 옮기면 듣기도 그 자리로
function ttsGo(sec) {
  if (!T.on) return;
  const el = doc.querySelector(`[data-sec="${sec}"]`);
  const i = T.blocks.findIndex(b => el && el.contains(b.el));
  if (i < 0) return;
  if (T.playing) playFrom(i); else setBlock(i, false);
}

if (TTS_OK) {
  const showRate = () => { $('ttsRate').textContent = `${(S.rate || 1).toFixed(1)}배`; };
  $('listenBtn').addEventListener('click', ttsStart);
  $('ttsPlay').addEventListener('click', () => { if (T.playing) pause(); else { mark(true); speak(); } });
  $('ttsPrev').addEventListener('click', () => move(-1));
  $('ttsNext').addEventListener('click', () => move(1));
  $('ttsClose').addEventListener('click', ttsStop);
  $('ttsRate').addEventListener('click', () => {
    S.rate = RATES[(RATES.indexOf(S.rate || 1) + 1) % RATES.length];
    save();
    showRate();
    if (T.playing) speak();   // 지금 조각부터 새 속도로
  });
  showRate();
  doc.addEventListener('click', e => {
    if (!T.on || String(getSelection())) return;
    const i = T.blocks.findIndex(b => b.el.contains(e.target));
    if (i >= 0) playFrom(i);
  });
  ['touchmove', 'wheel'].forEach(n => window.addEventListener(n, () => { T.touched = Date.now(); }, { passive: true }));
  // 화면을 끄거나 다른 앱으로 가면 멈춤 → 돌아와서 ▶로 이어 듣기
  document.addEventListener('visibilitychange', () => { if (document.hidden && T.playing) pause(); });
  window.addEventListener('pagehide', () => speechSynthesis.cancel());

  $('voiceBtns').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    S.voice = b.dataset.v;
    save();
    renderVoices();
    if (T.playing) { speak(); return; }
    const busy = silence();
    const u = T.utt = newUtt('안녕하세요. 이 목소리로 원문을 읽어 드려요.');
    setTimeout(() => speechSynthesis.speak(u), busy ? 80 : 0);
  });
  renderVoices();
  if (speechSynthesis.addEventListener) speechSynthesis.addEventListener('voiceschanged', renderVoices);
  ['optBtn', 'homeOpt'].forEach(id => $(id).addEventListener('click', renderVoices));
}
