// Jungto: 홈(책장) · 단원(강의 목록) · 읽기(원문/설명/심화 또는 연결) · 큰 그림 · 검색 · 목차 · 보기 설정
// 강의 내용은 sync.js가 불러와 setContent()로 넘겨 줌 (Firebase, 또는 맥에서는 data/out)
// 읽던 곳·다 읽음은 이 기기(localStorage)와 Firebase(meta/progress)에 저장해 기기끼리 이어짐
// 보기 설정(글자 크기·화면)은 이 기기에만

const STORE_KEY = 'jungto.state';
const MODES = { orig: '원문', exp: '설명', link: '연결' };   // 셋째 탭(link)은 심화가 있는 강의에서는 '심화'
let S = { mode: 'exp', fs: 17, theme: 'auto', last: null, pos: {}, done: {}, doneT: {} };
try { Object.assign(S, JSON.parse(localStorage.getItem(STORE_KEY)) || {}); } catch (e) {}
function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) {} }

// ---------------------------------------------------------------- 진도 합치기 (기기 ↔ Firebase)
// 항목마다 바꾼 시각 t를 두고 더 나중 것을 따름. 시각이 없던 옛 진도는 t=1로 봄.
// 시각이 같으면: 다 읽음은 "읽음" 쪽, 읽던 곳은 각자 그대로 (서로 지우지 않음)
let onProgress = () => {};   // 진도가 바뀌면 sync.js에 알림
function stampOf(x) { return x ? (x.t || 1) : 0; }
function doneStamp(n) { return S.doneT[n] || (n in S.done ? 1 : 0); }
// remote(Firebase에 있던 것)를 S에 합치고, Firebase에 있어야 할 모습 out과 올릴 것이 있는지 push를 돌려줌
function mergeProgress(remote) {
  const r = remote || {};
  const out = { done: { ...(r.done || {}) }, pos: { ...(r.pos || {}) }, last: r.last || null };
  let push = false;
  new Set([...Object.keys(S.done), ...Object.keys(out.done)]).forEach(n => {
    const lt = doneStamp(n), rd = out.done[n], rt = stampOf(rd);
    if (rt > lt) { S.done[n] = !!rd.v; S.doneT[n] = rt; }
    else if (lt > rt) { out.done[n] = { v: !!S.done[n], t: lt }; push = true; }
    else if (!!S.done[n] !== !!rd.v) {
      if (!rd.v) { out.done[n] = { v: true, t: rt }; push = true; }
      S.done[n] = true;
    }
  });
  new Set([...Object.keys(S.pos), ...Object.keys(out.pos)]).forEach(n => {
    const l = S.pos[n], rp = out.pos[n], lt = stampOf(l), rt = stampOf(rp);
    if (rt > lt) S.pos[n] = { mode: rp.mode, sec: rp.sec || '', t: rt };
    else if (lt > rt) { out.pos[n] = { mode: l.mode || 'exp', sec: l.sec || '', t: lt }; push = true; }
  });
  const lt = stampOf(S.last), rt = stampOf(out.last);
  if (rt > lt) S.last = { n: out.last.n, t: rt };
  else if (lt > rt) { out.last = { n: S.last.n, t: lt }; push = true; }
  save();
  return { out, push };
}
// 다른 기기에서 바뀐 진도를 화면에 반영 (읽는 중인 자리는 갑자기 옮기지 않음)
function refreshProgress() {
  if (!LECS.length) return;
  if (!home.classList.contains('hidden')) renderHome();
  if (!unit.classList.contains('hidden')) renderUnit();
  const b = $('doneBtn');
  if (cur && b) b.textContent = S.done[cur.n] ? `${nm(cur)} 다 읽음 ✓` : `${nm(cur)} 다 읽음`;
}

let LECS = [];      // [{n, title, goals, orig, exp, link, deep, origToc, expToc, linkToc, deepToc, emap}]
let BIG = null;     // {themes:[{title, note, steps:[{n, text, sec}]}]}
let cur = null;     // 지금 읽는 강의

const $ = id => document.getElementById(id);
const home = $('home'), unit = $('unit'), reader = $('reader'), big = $('big'), search = $('search'), doc = $('doc');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const lec = n => LECS.find(l => l.n === n);
// 대단원: 1~12는 실천적 불교사상, 그 뒤는 단원마다 1강부터 (옛 내용엔 unit·no가 없어 n을 씀)
const UNIT1 = '실천적 불교사상';
const unitOf = L => L.unit || UNIT1;
const noOf = L => L.no || L.n;
const nm = L => `${noOf(L)}강`;

function setContent(lectures, bigpicture) {
  LECS = lectures.slice().sort((a, b) => a.n - b.n);
  BIG = bigpicture || null;
  IDX = null;   // 내용이 바뀌면 검색 목록도 새로
  showHome();
}

function toast(t) {
  const m = $('msg');
  m.textContent = t;
  m.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => m.classList.remove('show'), 2200);
}

// ---------------------------------------------------------------- 화면 바꾸기
function showOnly(el) {
  if (el !== reader) ttsStop();   // tts.js
  [home, unit, reader, big, search, $('sutra'), $('login')].forEach(x => x.classList.toggle('hidden', x !== el));
}

function showHome() {
  fromSearch = false;
  backTo = 'home';
  showOnly(home);
  cur = null;
  renderHome();
  window.scrollTo(0, 0);
}
function renderHome() {
  const r = $('resume');
  const L = S.last && lec(S.last.n);
  if (L) {
    const p = S.pos[L.n] || {};
    r.innerHTML = `<small>이어 읽기</small><b>${unitOf(L) === UNIT1 ? '' : esc(unitOf(L)) + ' '}${nm(L)} · ${esc(L.title)}</b><span>${modeName(L, p.mode)} · ${esc(labelOf(L, p.mode, p.sec) || '처음부터')}</span>`;
    r.classList.remove('hidden');
  } else r.classList.add('hidden');
  // 책장: 강의 단원마다 한 권 + 경전
  const book = (attr, title, sub) => `<button class="book" type="button" ${attr}><span><b>${esc(title)}</b><small>${esc(sub)}</small></span><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>`;
  const units = [...new Set(LECS.map(unitOf))];
  let html = '<div class="list-h">강의</div>' + units.map((u, i) => {
    const ls = LECS.filter(l => unitOf(l) === u), d = ls.filter(l => S.done[l.n]).length;
    return book(`data-unit="${i}"`, u, `${ls.length}강` + (d ? ` · ${d}강 다 읽음` : ''));
  }).join('');
  if (SUTRA) {
    const n = todayVerse();
    html += '<div class="list-h">경전</div>' + book('data-sutra', SUTRA.title, isRead(n) ? `${placeOf(n)} · ✓ 오늘 읽었어요` : `오늘의 카드 · ${placeOf(n)}`);
  }
  $('books').innerHTML = html;
  const nDone = LECS.filter(l => S.done[l.n]).length;
  $('foot').textContent = LECS.length ? `강의 ${LECS.length}개 · 다 읽은 강의 ${nDone}개` : '아직 넣은 강의가 없어요';
}

// 단원: 그 단원의 강의 목록. 큰 그림은 실천적 불교사상 1~12강의 내용이라 그 안에 둠
let unitName = UNIT1, unitY = 0;
function renderUnit() {
  $('unitTtl').textContent = unitName;
  $('bigBtn').classList.toggle('hidden', !(BIG && unitName === UNIT1));
  $('weeks').innerHTML = LECS.filter(l => unitOf(l) === unitName).map(l => {
    const st = S.done[l.n] ? '✓ 다 읽음' : (S.pos[l.n] ? '읽는 중' : '');
    return `<button class="week${S.done[l.n] ? ' done' : ''}" type="button" data-open="${l.n}"><span class="no">${noOf(l)}</span><span class="t"><b>${esc(l.title)}</b></span><span class="st">${st}</span></button>`;
  }).join('');
}
function showUnit(name, y) {
  fromSearch = false;
  backTo = 'unit';
  unitName = name;
  cur = null;
  showOnly(unit);
  renderUnit();
  window.scrollTo(0, y || 0);
}

// 단원이 끝난 강의는 내용에 deep이 있음 (쓸 것이 없으면 빈 글)
function hasDeep(L) { return typeof L.deep === 'string'; }
function modeName(L, mode) { return mode === 'link' && hasDeep(L) ? '심화' : MODES[mode] || '설명'; }
function labelOf(L, mode, sec) {
  if (!L || !sec) return '';
  const toc = tocOf(L, mode || 'exp');
  const t = toc.find(x => x.id === sec);
  return t ? t.label : '';
}
function tocOf(L, mode) {
  return mode === 'orig' ? L.origToc : mode === 'link' ? ((hasDeep(L) ? L.deepToc : L.linkToc) || []) : L.expToc;
}

$('weeks').addEventListener('click', e => {
  const b = e.target.closest('[data-open]');
  if (!b) return;
  unitY = window.scrollY;
  openLecture(+b.dataset.open);
});
$('books').addEventListener('click', e => {
  const b = e.target.closest('.book');
  if (!b) return;
  if (b.dataset.unit) showUnit([...new Set(LECS.map(unitOf))][+b.dataset.unit]);
  else showSutra();
});
$('unitBack').addEventListener('click', showHome);
$('resume').addEventListener('click', () => S.last && openLecture(S.last.n));
// 읽기에서 뒤로: 연 곳으로 (검색 결과 · 단원 목록 · 홈의 이어 읽기)
let backTo = 'home';
$('back').addEventListener('click', () => {
  if (fromSearch) return showSearch(true);
  if (backTo !== 'unit' || !cur) return showHome();
  const u = unitOf(cur);   // 다음 강의로 단원이 넘어갔으면 그 단원으로
  showUnit(u, u === unitName ? unitY : 0);
});

// ---------------------------------------------------------------- 읽기
function openLecture(n, mode, sec) {
  const L = lec(n);
  if (!L) return;
  cur = L;
  const p = S.pos[n] || {};
  S.mode = mode || p.mode || S.mode || 'exp';
  S.last = { n, t: Date.now() };
  save();
  onProgress();
  showOnly(reader);
  $('ttl').textContent = `${nm(L)} · ${L.title}`;
  render();
  const target = sec || (mode ? null : p.sec);
  if (target) goSec(target); else window.scrollTo(0, 0);
  remember();
}

function render() {
  const L = cur;
  const top = `<div class="kicker">${esc(unitOf(L))} · ${nm(L)}</div><h1>${esc(L.title)}</h1>` +
    (L.goals && L.goals.length ? `<div class="box"><h2>학습 목표</h2><ul>${L.goals.map(g => `<li>${esc(g)}</li>`).join('')}</ul></div>` : '');
  let body;
  if (S.mode === 'orig') body = L.orig;
  else if (S.mode === 'link' && hasDeep(L)) {
    body = L.deep || '<div class="empty-note">이 강의는 더 덧붙일 이야기가 없어요.<br>원문과 설명을 천천히 다시 읽어 보세요.</div>';
  } else if (S.mode === 'link') {
    body = L.link
      ? `<p class="modehint">설명에서 앞 강의 이야기를 따로 모아 둔 곳이에요.</p>${L.link}`
      : `<div class="empty-note">${L.n === 1 ? '1강은 첫 강의라 앞 강의와 이어지는 이야기가 없어요.' : '이 강의는 따로 모아 둔 연결 이야기가 없어요.'}</div>`;
  } else body = L.exp;
  const next = lec(L.n + 1);
  doc.innerHTML = top + body +
    `<button class="done-btn" id="doneBtn" type="button">${S.done[L.n] ? `${nm(L)} 다 읽음 ✓` : `${nm(L)} 다 읽음`}</button>` +
    (next ? `<button class="next-btn" id="nextBtn" type="button">다음 강의 · ${unitOf(next) !== unitOf(L) ? esc(unitOf(next)) + ' ' : ''}${nm(next)} ${esc(next.title)}</button>` : '');
  document.querySelectorAll('#seg button').forEach(b => {
    b.classList.toggle('on', b.dataset.m === S.mode);
    b.textContent = modeName(L, b.dataset.m);
  });
  ttsReset();   // tts.js: 듣던 것은 멈추고, 음성이 있는 탭이면 듣기 버튼 보이기
  updateProg();
}

function anchors() { return [...doc.querySelectorAll('[data-sec]')]; }
function currentSec() {
  let c = null;
  for (const el of anchors()) {
    if (el.getBoundingClientRect().top <= 140) c = el; else break;
  }
  return c;
}
function barH() { return reader.querySelector('.bar').getBoundingClientRect().height; }
function goSec(id) {
  const el = doc.querySelector(`[data-sec="${id}"]`);
  if (!el) { window.scrollTo(0, 0); return; }
  window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - barH() - 8, behavior: 'auto' });
}

// 원문 ↔ 설명 ↔ 연결: 보던 자리를 따라감
function expToOrig(L, eid) { return L.emap[eid] || ''; }
function origToExp(L, oid) {
  const order = L.origToc.map(o => o.id);
  let i = order.indexOf(oid);
  for (; i >= 0; i--) {
    const hit = L.expToc.find(e => L.emap[e.id] === order[i]);
    if (hit) return hit.id;
  }
  return '';
}
function expToLink(L, eid) {
  if (hasDeep(L)) return '';   // 심화는 설명과 짝이 없어 맨 위부터
  const toc = L.linkToc || [];
  if (!eid) return '';
  // 지금 보던 설명 섹션 또는 그 앞의 가장 가까운 큰 섹션에서 옮긴 것
  const order = L.expToc.filter(e => (e.lv ?? 1) <= 1).map(e => e.id);
  const h2 = eid.split('-')[0];
  let i = order.indexOf(h2);
  for (; i >= 0; i--) {
    const hit = toc.find(l => l.e === order[i]);
    if (hit) return hit.id;
  }
  return '';
}
function linkToExp(L, lid) {
  const t = (L.linkToc || []).find(l => l.id === lid);
  return t && t.e ? t.e : '';
}
let deepFrom = { n: 0, eid: '' };   // 심화로 건너오기 전에 보던 설명 자리 (돌아갈 때 씀)
function switchMode(m) {
  if (m === S.mode || !cur) return;
  const c = currentSec();
  const id = c ? c.dataset.sec : '';
  let eid = '';
  if (id) eid = S.mode === 'exp' ? id : S.mode === 'orig' ? origToExp(cur, id) : linkToExp(cur, id);
  if (hasDeep(cur)) {
    if (m === 'link') deepFrom = { n: cur.n, eid };
    else if (S.mode === 'link') eid = deepFrom.n === cur.n ? deepFrom.eid : '';
  }
  let target = '';
  if (m === 'exp') target = eid;
  else if (m === 'orig') target = eid ? expToOrig(cur, eid) : '';
  else target = expToLink(cur, eid);
  S.mode = m;
  save();
  render();
  if (target) goSec(target); else window.scrollTo(0, 0);
  remember();
}
$('seg').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) switchMode(b.dataset.m);
});

// 스크롤: 진행 막대, 읽던 곳 기억
function updateProg() {
  const h = document.documentElement.scrollHeight - innerHeight;
  $('prog').style.width = (h > 0 ? Math.min(100, scrollY / h * 100) : 0) + '%';
  $('topBtn').classList.toggle('show', scrollY > 400);
}
$('topBtn').addEventListener('click', () => {
  T.touched = Date.now();   // tts.js: 듣는 중이면 손으로 넘긴 것처럼 잠깐 따라가지 않음
  window.scrollTo({ top: 0, behavior: 'smooth' });
});
function remember() {
  if (!cur) return;
  const c = currentSec();
  const sec = c ? c.dataset.sec : '';
  const p = S.pos[cur.n];
  if (p && p.mode === S.mode && p.sec === sec) return;   // 자리가 그대로면 시각도 그대로
  S.pos[cur.n] = { mode: S.mode, sec, t: Date.now() };
  save();
  onProgress();
}
let tick = 0;
window.addEventListener('scroll', () => {
  if (reader.classList.contains('hidden')) return;
  updateProg();
  clearTimeout(tick);
  tick = setTimeout(remember, 250);
}, { passive: true });

doc.addEventListener('click', e => {
  if (e.target.id === 'doneBtn') {
    S.done[cur.n] = !S.done[cur.n];
    S.doneT[cur.n] = Date.now();
    save();
    onProgress();
    e.target.textContent = S.done[cur.n] ? `${nm(cur)} 다 읽음 ✓` : `${nm(cur)} 다 읽음`;
    toast(S.done[cur.n] ? '다 읽음으로 표시했어요' : '다 읽음 표시를 지웠어요');
  }
  if (e.target.id === 'nextBtn') openLecture(cur.n + 1, S.mode);
});

// ---------------------------------------------------------------- 큰 그림
$('bigBtn').addEventListener('click', showBig);
$('bigBack').addEventListener('click', () => showUnit(UNIT1));
function showBig() {
  if (!BIG) return;
  showOnly(big);
  $('bigDoc').innerHTML = `<p class="big-intro">강의를 넘나들며 이어지는 주제예요. 누르면 그 강의 설명의 그 자리로 가요.</p>` +
    BIG.themes.map(t => `<div class="theme"><h3>${esc(t.title)}</h3>${t.note ? `<p class="tnote">${esc(t.note)}</p>` : ''}` +
      t.steps.map(s => `<button class="step" type="button" data-n="${s.n}" data-sec="${esc(s.sec || '')}"${lec(s.n) ? '' : ' disabled'}><span class="sn">${lec(s.n) ? nm(lec(s.n)) : s.n + '강'}</span><span>${esc(s.text)}</span></button>`).join('') +
      `</div>`).join('');
  window.scrollTo(0, 0);
}
$('bigDoc').addEventListener('click', e => {
  const b = e.target.closest('.step');
  if (b && !b.disabled) openLecture(+b.dataset.n, 'exp', b.dataset.sec);
});

// ---------------------------------------------------------------- 검색
// 폰에 받아 둔 강의 내용(원문·설명·셋째 탭)에서 찾음. 큰 그림은 찾지 않음
// 결과는 제목(섹션)마다 하나: 단원 · 몇 강 · 탭 · 제목 · 찾은 말 앞뒤 글. 누르면 그 탭의 그 제목 자리로
let IDX = null;          // [{L, mode, sec, label, text, low}]
let fromSearch = false;  // 검색 결과에서 강의를 열었으면 뒤로 가기가 검색으로 돌아감
const MAX_HITS = 100;
function buildIndex() {
  IDX = [];
  const tpl = document.createElement('template');
  LECS.forEach(L => {
    const third = hasDeep(L) ? L.deep : L.link;
    [['orig', L.orig], ['exp', L.exp], ['link', third]].forEach(([mode, html]) => {
      if (!html) return;
      tpl.innerHTML = html;
      // 문단·칸 사이가 붙지 않게 띄어 씀
      tpl.content.querySelectorAll('p,li,h1,h2,h3,h4,td,th,div,pre,blockquote').forEach(e => e.append(' '));
      tpl.content.querySelectorAll('.from').forEach(e => e.remove());   // 연결 탭의 "설명의 이 부분에서 옮겼어요"
      // 글의 차례대로 읽으며, 가장 최근에 지난 제목(data-sec) 아래 글로 모음 (설명 탭은 작은 제목이 큰 섹션 안에 있음)
      const chunks = [];
      let c = { sec: '', label: '', text: '' };
      chunks.push(c);
      const w = document.createTreeWalker(tpl.content, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      for (let nd = w.nextNode(); nd; nd = w.nextNode()) {
        if (nd.nodeType === 1) {
          if (nd.dataset.sec) { c = { sec: nd.dataset.sec, label: nd.dataset.label || '', text: '' }; chunks.push(c); }
        } else c.text += nd.nodeValue;
      }
      chunks.forEach(ch => {
        const text = ch.text.replace(/\s+/g, ' ').trim();
        if (text) IDX.push({ L, mode, sec: ch.sec, label: ch.label, text, low: text.toLowerCase() });
      });
    });
  });
}
function snippet(text, low, q) {
  const i = low.indexOf(q);
  const a = Math.max(0, i - 30), b = Math.min(text.length, i + q.length + 50);
  return (a > 0 ? '…' : '') + esc(text.slice(a, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' +
    esc(text.slice(i + q.length, b)) + (b < text.length ? '…' : '');
}
// 제목 줄 + 찾은 말 앞뒤 글. 찾은 말이 제목에만 있으면 제목에 색칠하고 본문 앞부분을 보여 줌 (제목이 두 번 나오지 않게)
function hitBody(x, q) {
  let text = x.text, low = x.low, label = x.label;
  if (label && text.startsWith(label)) { text = text.slice(label.length).trim(); low = text.toLowerCase(); }
  if (low.includes(q)) return (label ? `<div class="sl">${esc(label)}</div>` : '') + `<div class="sn">${snippet(text, low, q)}</div>`;
  const ll = label.toLowerCase(), i = ll.indexOf(q);
  const head = i < 0 ? esc(label) : esc(label.slice(0, i)) + '<mark>' + esc(label.slice(i, i + q.length)) + '</mark>' + esc(label.slice(i + q.length));
  return `<div class="sn">${head}</div>` + (text ? `<div class="sl">${esc(text.slice(0, 60))}${text.length > 60 ? '…' : ''}</div>` : '');
}
function runSearch() {
  const raw = $('q').value.replace(/\s+/g, ' ').trim();
  $('qClear').classList.toggle('hidden', !$('q').value);
  const box = $('results');
  if (!raw) { box.innerHTML = '<p class="s-count">강의의 원문·설명·연결·심화에서 찾아요.</p>'; return; }
  if (!IDX) buildIndex();
  const q = raw.toLowerCase();
  const hits = IDX.filter(x => x.low.includes(q));
  if (!hits.length) { box.innerHTML = `<p class="s-count">"${esc(raw)}"을(를) 찾지 못했어요.</p>`; return; }
  box.innerHTML = `<p class="s-count">결과 ${hits.length}개</p><div class="s-list">` +
    hits.slice(0, MAX_HITS).map(x => {
      const i = IDX.indexOf(x);
      return `<button class="hit" type="button" data-i="${i}"><div class="where"><b>${esc(unitOf(x.L))} ${nm(x.L)}</b><span class="md ${x.mode}">${modeName(x.L, x.mode)}</span></div>` +
        hitBody(x, q) + '</button>';
    }).join('') + '</div>' +
    (hits.length > MAX_HITS ? `<p class="s-more">앞의 ${MAX_HITS}개만 보여 줘요. 말을 더 길게 적어 보세요.</p>` : '');
}
function showSearch(back) {
  showOnly(search);
  cur = null;
  if (back) { window.scrollTo(0, searchY); return; }
  runSearch();
  window.scrollTo(0, 0);
  $('q').focus();
}
let searchY = 0, qTick = 0;
$('searchBtn').addEventListener('click', () => showSearch(false));
$('searchBack').addEventListener('click', showHome);
$('q').addEventListener('input', () => { clearTimeout(qTick); qTick = setTimeout(runSearch, 200); });
$('q').addEventListener('keydown', e => { if (e.key === 'Enter') { $('q').blur(); } });
$('qClear').addEventListener('click', () => { $('q').value = ''; runSearch(); $('q').focus(); });
$('results').addEventListener('click', e => {
  const b = e.target.closest('.hit');
  if (!b) return;
  const x = IDX[+b.dataset.i];
  searchY = window.scrollY;
  openLecture(x.L.n, x.mode, x.sec || null);
  fromSearch = true;
  if (!x.sec) window.scrollTo(0, 0);
});

// ---------------------------------------------------------------- 목차 · 보기 설정
function openOv(id) {
  if (id === 'tocOv') buildToc();
  $(id).classList.add('show');
}
function closeOv(el) { el.classList.remove('show'); }
document.querySelectorAll('.ov').forEach(ov => ov.addEventListener('click', e => { if (e.target === ov) closeOv(ov); }));
$('tocBtn').addEventListener('click', () => openOv('tocOv'));
$('optBtn').addEventListener('click', () => openOv('optOv'));
$('homeOpt').addEventListener('click', () => openOv('optOv'));

function buildToc() {
  const L = cur;
  const c = currentSec();
  const toc = tocOf(L, S.mode);
  $('tocTitle').textContent = `목차 · ${modeName(cur, S.mode)}`;
  $('toc').innerHTML = toc.length
    ? toc.map(t => `<a href="#" data-go="${t.id}" class="l${t.lv ?? 1}${c && c.dataset.sec === t.id ? ' cur' : ''}">${esc(t.label)}</a>`).join('')
    : '<p class="from">목차가 없어요.</p>';
  const on = $('toc').querySelector('.cur');
  if (on) setTimeout(() => on.scrollIntoView({ block: 'center' }), 0);
}
$('toc').addEventListener('click', e => {
  const a = e.target.closest('[data-go]');
  if (!a) return;
  e.preventDefault();
  closeOv($('tocOv'));
  goSec(a.dataset.go);
  ttsGo(a.dataset.go);
  remember();
});

function applyView() {
  document.documentElement.style.setProperty('--fs', S.fs + 'px');
  if (S.theme === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', S.theme);
  const dark = S.theme === 'dark' || (S.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name="theme-color"]').setAttribute('content', dark ? '#1A1815' : '#F7F3EA');
  document.querySelectorAll('#fsBtns button').forEach(b => b.classList.toggle('on', +b.dataset.fs === S.fs));
  document.querySelectorAll('#thBtns button').forEach(b => b.classList.toggle('on', b.dataset.th === S.theme));
}
$('fsBtns').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const c = cur && !reader.classList.contains('hidden') ? currentSec() : null;
  S.fs = +b.dataset.fs;
  save();
  applyView();
  if (c) goSec(c.dataset.sec);
});
$('thBtns').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  S.theme = b.dataset.th;
  save();
  applyView();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyView);

// 시작 화면: 그림이 나타나고 약 1.4초 뒤 사라짐
(function () {
  const sp = $('splash');
  if (!sp) return;
  const img = new Image();
  let gone = false;
  const hide = () => { if (gone) return; gone = true; sp.classList.add('out'); setTimeout(() => sp.remove(), 750); };
  img.onload = () => setTimeout(hide, 1400);
  img.onerror = hide;
  img.src = 'splash.jpg?v=2';
  setTimeout(hide, 3500); // 그림이 늦게 오면 기다리지 않음
})();
applyView();
