// Jungto 듣기: 원문·설명 탭을 미리 만들어 둔 음성(Siri 음성 1)으로 들음
//  - 음성은 맥에서 만들어(tools/audio/make.swift) Firebase에 비공개로 둠. 듣기를 누른 것만 받고, 받은 것은 폰에 보관
//  - 문단마다 시작하는 때(marks)를 알고 있어서 읽는 문단을 색칠하고 화면이 따라감
//  - 음성을 만든 뒤 글이 바뀌었으면(표 hash가 다름) 듣기 버튼을 숨김
//  - app.js의 render()가 ttsReset(), showOnly()가 ttsStop()을 부름. sync.js가 AUDIO와 loadAudio를 채움

const RATES = [0.8, 1, 1.2, 1.5];
let AUDIO = {};                    // '01-orig': { hash, dur, id, parts, marks:[문단, 초, 문단, 초 …] }
let loadAudio = null;              // (key, info) => Promise<Blob>
const player = new Audio();        // 하나를 계속 씀 (아이폰은 한 번 눌러 허락받은 것만 나중에도 소리를 냄)
player.preload = 'auto';
const T = { on: false, ready: false, blocks: [], i: 0, run: 0, lock: null, touched: 0, id: '', url: '' };

const audioKey = () => cur ? `${String(cur.n).padStart(2, '0')}-${S.mode}` : '';
function audioInfo() {
  const a = AUDIO[audioKey()];
  if (!a || !loadAudio || (S.mode !== 'orig' && S.mode !== 'exp')) return null;
  return a.hash === ttsHash(cur, S.mode) ? a : null;
}
// 소리 없는 아주 짧은 파일: 누른 순간 재생해 허락을 받아 두고, 음성을 다 받으면 바꿔 끼움
const SILENT = (() => {
  const n = 800, b = new Uint8Array(44 + n).fill(128), v = new DataView(b.buffer);
  const str = (o, s) => [...s].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
  str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); str(36, 'data'); v.setUint32(40, n, true);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
})();

// ---------------------------------------------------------------- 화면 켜 두기 (따라 읽을 때 저절로 꺼지지 않게)
async function keepAwake(on) {
  if (!on) { if (T.lock) T.lock.release().catch(() => {}); T.lock = null; return; }
  if (T.lock || !navigator.wakeLock || document.hidden) return;
  try {
    const l = await navigator.wakeLock.request('screen');
    if (player.paused || !T.ready || T.lock) { l.release().catch(() => {}); return; }
    T.lock = l;
    l.addEventListener('release', () => { if (T.lock === l) T.lock = null; });
  } catch (e) {}
}

// ---------------------------------------------------------------- 문단 색칠
function mark(follow) {
  doc.querySelectorAll('.tts-on').forEach(e => e.classList.remove('tts-on'));
  const b = T.blocks[T.i];
  if (!b) return;
  b.el.classList.add('tts-on');
  if (!follow || Date.now() - T.touched < 4000) return;   // 손으로 넘겨 보는 중이면 끌고 가지 않음
  const r = b.el.getBoundingClientRect(), top = barH() + 16, bottom = innerHeight - $('player').offsetHeight - 16;
  if (r.top < top || r.bottom > bottom) window.scrollTo({ top: r.top + scrollY - top - 24, behavior: document.hidden ? 'auto' : 'smooth' });
}
function blockAt(t) {
  let i = 0;
  while (i + 1 < T.blocks.length && T.blocks[i + 1].t <= t + 0.05) i++;
  return i;
}
function setRate() { player.defaultPlaybackRate = player.playbackRate = S.rate || 1; }
function showState() {
  const p = T.ready && !player.paused;
  $('player').classList.toggle('playing', p);
  $('player').classList.toggle('loading', T.on && !T.ready);
  $('ttsPlay').setAttribute('aria-label', p ? '멈춤' : '재생');
  keepAwake(p);
}
function play() {
  setRate();
  player.play().catch(err => {
    if (err.name === 'AbortError' || !T.on) return;
    console.warn(err);
    showState();
    toast('▶를 한 번 더 눌러 주세요');
  });
}
// i번째 문단으로 (음성을 아직 받는 중이면 자리만 바꿔 두고, 다 받으면 거기서 시작)
function goBlock(i, start) {
  T.i = Math.max(0, Math.min(T.blocks.length - 1, i));
  T.touched = 0;
  mark(true);
  if (!T.ready) return;
  player.currentTime = T.blocks[T.i].t;
  if (start && player.paused) play();
}

async function ttsStart() {
  const info = audioInfo();
  if (!info) return;
  const els = doc.querySelectorAll(TTS_SEL);
  T.blocks = [];
  for (let k = 0; k < info.marks.length; k += 2) if (els[info.marks[k]]) T.blocks.push({ el: els[info.marks[k]], t: info.marks[k + 1] });
  if (!T.blocks.length) return;
  const run = ++T.run;
  T.on = true;
  T.ready = false;
  $('player').classList.remove('hidden');
  $('listenBtn').classList.add('hidden');
  document.body.classList.add('tts');
  showState();
  // 지금 보는 곳부터
  const top = barH() + 16;
  const i = T.blocks.findIndex(b => b.el.getBoundingClientRect().bottom > top);
  goBlock(i < 0 ? T.blocks.length - 1 : i);
  if (T.id !== info.id) {
    player.src = SILENT;
    player.play().catch(() => {});
    try {
      const blob = await loadAudio(audioKey(), info);
      if (run !== T.run) return;
      if (T.url) URL.revokeObjectURL(T.url);
      T.url = URL.createObjectURL(blob);
      T.id = info.id;
    } catch (err) {
      if (run !== T.run) return;
      console.warn(err);
      ttsStop();
      toast('음성을 받지 못했어요. 인터넷 연결을 확인해 주세요');
      return;
    }
  }
  player.src = T.url;
  player.onloadedmetadata = () => {
    if (run !== T.run) return;
    player.onloadedmetadata = null;
    T.ready = true;
    player.currentTime = T.blocks[T.i].t;
    showState();
  };
  play();
  if ('mediaSession' in navigator && window.MediaMetadata) {   // 잠금 화면에 보일 이름
    navigator.mediaSession.metadata = new MediaMetadata({ title: `${nm(cur)} · ${cur.title}`, artist: `${unitOf(cur)} · ${modeName(cur, S.mode)}`, artwork: [{ src: 'icon-512.png?v=3', sizes: '512x512', type: 'image/png' }] });
  }
}
function ttsStop() {
  if (!T.on) return;
  T.run++;
  T.on = T.ready = false;
  player.pause();
  player.onloadedmetadata = null;
  showState();
  doc.querySelectorAll('.tts-on').forEach(e => e.classList.remove('tts-on'));
  $('player').classList.add('hidden');
  document.body.classList.remove('tts');
  showListen();
}
function showListen() { $('listenBtn').classList.toggle('hidden', T.on || !audioInfo()); }
// 강의나 탭이 바뀌어 글을 새로 그렸을 때
function ttsReset() { ttsStop(); showListen(); }
// 목차로 옮기면 듣기도 그 자리로
function ttsGo(sec) {
  if (!T.on) return;
  const el = doc.querySelector(`[data-sec="${sec}"]`);
  const i = T.blocks.findIndex(b => el && (el === b.el || el.contains(b.el)));
  if (i >= 0) goBlock(i);
}

player.addEventListener('timeupdate', () => {
  if (!T.ready || player.seeking) return;
  const i = blockAt(player.currentTime);
  if (i !== T.i) { T.i = i; mark(true); }
});
player.addEventListener('play', showState);
player.addEventListener('pause', showState);
player.addEventListener('ended', () => {
  if (!T.ready) return;
  const what = modeName(cur, S.mode);
  ttsStop();
  toast(`${what}을 끝까지 들었어요`);
});
player.addEventListener('error', () => {
  if (!T.on || player.src !== T.url) return;
  T.id = '';
  ttsStop();
  toast('음성을 재생하지 못했어요. 다시 눌러 주세요');
});

const toggle = () => { if (!T.ready) return; if (player.paused) { T.touched = 0; mark(true); play(); } else player.pause(); };
const showRate = () => { $('ttsRate').textContent = `${(S.rate || 1).toFixed(1)}배`; };
$('listenBtn').addEventListener('click', ttsStart);
$('ttsPlay').addEventListener('click', toggle);
$('ttsPrev').addEventListener('click', () => goBlock(T.i - 1));
$('ttsNext').addEventListener('click', () => goBlock(T.i + 1));
$('ttsClose').addEventListener('click', ttsStop);
$('ttsRate').addEventListener('click', () => {
  S.rate = RATES[(RATES.indexOf(S.rate || 1) + 1) % RATES.length];
  save();
  showRate();
  setRate();
});
showRate();
doc.addEventListener('click', e => {
  if (!T.on || String(getSelection())) return;
  const el = e.target.closest(TTS_SEL);
  const i = T.blocks.findIndex(b => b.el === el);
  if (i >= 0) goBlock(i, true);
});
['touchmove', 'wheel'].forEach(n => window.addEventListener(n, () => { T.touched = Date.now(); }, { passive: true }));
document.addEventListener('visibilitychange', () => { if (!document.hidden && T.on) { mark(true); showState(); } });   // 돌아오면 듣던 문단으로
if ('mediaSession' in navigator) {
  Object.entries({ play: () => { if (T.ready) play(); }, pause: () => player.pause(), previoustrack: () => goBlock(T.i - 1), nexttrack: () => goBlock(T.i + 1) })
    .forEach(([a, f]) => { try { navigator.mediaSession.setActionHandler(a, () => { if (T.on) f(); }); } catch (e) {} });
}
