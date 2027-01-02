// Jungto 법구경: 하루 한 장 카드 (한글만). 내용은 sync.js가 불러와 setSutra()로 넘겨 줌
//  - 날짜가 아니라 순서대로: "읽었어요"를 누르면 그날은 그 카드, 다음 날 열면 다음 절. 쉬어도 이어지고 목차로 건너뛰어 읽어도 순서는 그대로
//  - 읽은 표시는 강의 진도와 따로 저장함 (기기 jungto.bupgu, Firebase meta/progress-bupgu).
//    따로 둔 까닭: 옛 버전 앱이 meta/progress를 통째로 다시 쓰면서 법구경 표시를 지우지 않게
const SUTRA_KEY = 'jungto.bupgu';
let SUTRA = null;     // {title, chapters:[{no, title, sub}], verses:[{n, c, ko, han, en}]}
let R = {};           // {절 번호: {v: 읽음, t: 바꾼 시각}}
let verse = 0;        // 지금 보는 절
let verseDay = '';    // 카드를 연 날 (날짜가 바뀌면 오늘의 카드로)
try { R = JSON.parse(localStorage.getItem(SUTRA_KEY)) || {}; } catch (e) {}
function saveSutra() { try { localStorage.setItem(SUTRA_KEY, JSON.stringify(R)); } catch (e) {} }

const dayOf = t => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const isRead = n => !!(R[n] && R[n].v);
// 오늘의 카드: 순서대로. 안 읽은 절 중 가장 앞의 것 (목차로 가서 미리 읽은 절은 차례가 오면 건너뜀)
// 그 앞에서 오늘 읽은 절이 있으면 오늘은 그 절에 머물고, 다음 날 넘어감
function todayVerse() {
  const total = SUTRA.verses.length, today = dayOf(Date.now());
  let f = 1;
  while (f <= total && isRead(f)) f++;
  for (let n = f - 1; n >= 1; n--) if (dayOf(R[n].t) === today) return n;
  return Math.min(f, total);
}
const placeOf = n => `${SUTRA.chapters[SUTRA.verses[n - 1].c].no} ${n}절`;   // 제1장 10절

// 진도 합치기: 절마다 더 나중에 바꾼 쪽
function mergeSutra(remote) {
  const out = { ...((remote && remote.read) || {}) };
  let push = false;
  new Set([...Object.keys(R), ...Object.keys(out)]).forEach(n => {
    const lt = R[n] ? R[n].t : 0, rt = out[n] ? out[n].t : 0;
    if (rt > lt) R[n] = { v: !!out[n].v, t: rt };
    else if (lt > rt) { out[n] = { v: R[n].v, t: lt }; push = true; }
  });
  saveSutra();
  return { out: { read: out }, push };
}

function setSutra(data) { SUTRA = data && data.verses && data.verses.length ? data : null; }

// ---------------------------------------------------------------- 화면
function showSutra() {
  if (!SUTRA) return;
  verse = todayVerse();
  verseDay = dayOf(Date.now());
  showOnly($('sutra'));
  window.scrollTo(0, 0);
  renderVerse();
}
function renderVerse() {
  const v = SUTRA.verses[verse - 1], c = SUTRA.chapters[v.c], total = SUTRA.verses.length;
  $('sutraTtl').innerHTML = `${esc(SUTRA.title)} <small>${verse} / ${total}</small>`;
  $('verse').innerHTML = `<div class="vh"><i>${esc(c.no)}</i><h1>${esc(c.title)}</h1><p>${esc(c.sub)}</p></div>` +
    `<div class="vn">${verse}</div><div class="vb"><div class="vk" id="vk">${v.ko.split('\n').map(l => `<div>${esc(l)}</div>`).join('')}</div></div>`;
  $('verse').scrollTop = 0;
  $('versePrev').disabled = verse <= 1;
  $('verseNext').disabled = verse >= total;
  renderReadBtn();
  fitVerse();
}
function renderReadBtn() {
  const on = isRead(verse), b = $('readBtn');
  b.textContent = on ? '✓ 읽었어요' : '읽었어요';
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', on);
}
// 시트에서 나눈 줄이 한 줄에 들어가게 글자를 21 → 18까지 줄이고, 그래도 길면 그 줄만 둘로 나눔
function fitVerse() {
  const k = $('vk'), box = $('verse');
  if (!k) return;
  const lines = [...k.children], w = k.clientWidth;
  for (let s = 21; s >= 18; s -= .5) {
    k.style.fontSize = s + 'px';
    k.classList.add('measure');
    const wide = lines.some(x => x.offsetWidth > w);
    k.classList.remove('measure');
    if (!wide && box.scrollHeight <= box.clientHeight) break;
  }
}
function moveVerse(d) {
  const n = verse + d;
  if (n < 1 || n > SUTRA.verses.length) return;
  verse = n;
  renderVerse();
}
// 목차: 장을 누르면 절 번호가 펼쳐짐. 읽은 절은 색칠, 보던 절은 테두리
let openCh = -1;
function buildVerseToc() {
  const t = todayVerse();
  $('verseToc').innerHTML = `<button class="tocday" type="button" data-v="${t}"><span>오늘의 카드</span><span>${placeOf(t)}</span></button>` +
    SUTRA.chapters.map((c, i) => {
      const vs = SUTRA.verses.filter(v => v.c === i), open = openCh === i;
      return `<button class="ch" type="button" data-c="${i}" aria-expanded="${open}"><i>${esc(c.no)}</i><b>${esc(c.title)}</b><small>${vs[0].n}~${vs[vs.length - 1].n}절</small></button>` +
        (open ? `<div class="nums">${vs.map(v => `<button type="button" data-v="${v.n}" class="${isRead(v.n) ? 'rd' : ''}${v.n === verse ? ' now' : ''}" aria-label="${v.n}절${isRead(v.n) ? ' 읽음' : ''}">${v.n}</button>`).join('')}</div>` : '');
    }).join('');
}
$('verseTocBtn').addEventListener('click', () => {
  openCh = SUTRA.verses[verse - 1].c;
  buildVerseToc();
  $('verseOv').classList.add('show');
  $('verseToc').querySelector(`[data-c="${openCh}"]`).scrollIntoView({ block: 'center' });
});
$('verseToc').addEventListener('click', e => {
  const c = e.target.closest('[data-c]'), v = e.target.closest('[data-v]');
  if (c) { openCh = openCh === +c.dataset.c ? -1 : +c.dataset.c; buildVerseToc(); }
  else if (v) { verse = +v.dataset.v; renderVerse(); closeOv($('verseOv')); }
});

// 다른 기기에서 바뀐 표시 반영 (보던 카드는 갑자기 바꾸지 않음)
function refreshSutra() {
  if (!SUTRA) return;
  if (!$('sutra').classList.contains('hidden')) renderReadBtn();
  else if (!home.classList.contains('hidden')) renderHome();
}

$('sutraBack').addEventListener('click', showHome);
$('versePrev').addEventListener('click', () => moveVerse(-1));
$('verseNext').addEventListener('click', () => moveVerse(1));
$('readBtn').addEventListener('click', () => {
  R[verse] = { v: !isRead(verse), t: Date.now() };
  saveSutra();
  onProgress();
  renderReadBtn();
});
window.addEventListener('resize', () => { if (SUTRA && !$('sutra').classList.contains('hidden')) fitVerse(); });
// 앱을 켜 둔 채 날짜가 바뀌었으면 오늘의 카드로
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !SUTRA || !LECS.length) return;
  if (!$('sutra').classList.contains('hidden')) { if (verseDay !== dayOf(Date.now())) showSutra(); }
  else if (!home.classList.contains('hidden')) renderHome();
});
