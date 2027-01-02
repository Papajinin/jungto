// Jungto: 로그인 + 강의 내용 불러오기 (Firebase Auth + Firestore)
//  - 클라우드 위치: lectures/{01..} 문서 = 강의 하나 (원문·설명·연결), meta/bigpicture = 큰 그림
//  - meta/bupgu = 법구경 카드, meta/progress-bupgu = 법구경 읽은 표시 (sutra.js)
//  - meta/progress = 읽던 곳·다 읽음 (기기끼리 이어 보기). 항목마다 더 나중에 바꾼 쪽을 따름
//    (강의는 tools/upload.html로 올림. 누가 읽을 수 있는지는 firestore.rules에서 내 계정만 허락)
//  - sync-config.js 설정값이 비어 있으면 로그인 없이 이 컴퓨터의 data/out/ 폴더에서 읽음 (맥에서 만들며 확인용)
//    data/ 폴더는 저작권 자료라 GitHub에 올리지 않으므로, 인터넷 주소에서는 Firebase를 연결해야 내용이 보임

const cloud = { auth: null, db: null, user: null };
const UID_KEY = 'jungto.uid';
function cloudConfigured() { return !!FIREBASE_CONFIG.apiKey; }

function loadingScreen(text) {
  showOnly(home);
  $('books').innerHTML = `<div class="loading">${text}</div>`;
  $('resume').classList.add('hidden');
  $('foot').textContent = '';
}

function boot() {
  if (!cloudConfigured()) return loadLocal();
  if (!window.firebase) return loadingScreen('인터넷 연결을 확인해 주세요.');
  firebase.initializeApp(FIREBASE_CONFIG);
  cloud.auth = firebase.auth();
  cloud.db = firebase.firestore();
  cloud.db.settings({ experimentalAutoDetectLongPolling: true, merge: true }); // Safari·아이폰에서 연결이 멈추는 것 막기
  cloud.db.enablePersistence({ synchronizeTabs: true }).catch(() => {});      // 한 번 받은 내용은 기기에 보관
  cloud.auth.getRedirectResult().catch(showLoginError);
  if (localStorage.getItem(UID_KEY)) loadingScreen('강의를 불러오는 중…');
  else showLogin();
  cloud.auth.onAuthStateChanged(user => {
    if (user) startCloud(user);
    else { cloud.user = null; stopProgress(); showLogin(); }
  });
}

// 맥에서 만들 때: data/out/NN.json 직접 읽기
function loadLocal() {
  loadingScreen('맥에 있는 강의를 읽는 중…');
  const ns = [];
  for (let n = 1; n <= 40; n++) ns.push(n);
  Promise.all(ns.map(n => fetch(`data/out/${String(n).padStart(2, '0')}.json`, { cache: 'no-store' })
    .then(r => r.ok ? r.json() : null).catch(() => null)))
    .then(list => fetch('data/out/bigpicture.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null)
      .then(bigp => fetch('data/out/bupgu.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null).then(bk => {
        const lectures = list.filter(Boolean);
        if (!lectures.length) return loadingScreen('강의 파일이 없어요.<br>Firebase 연결(sync-config.js)을 확인해 주세요.');
        setSutra(bk);
        setContent(lectures, bigp);
        fetch('data/audio/list.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null).then(l => {
          if (l) setAudio(l, key => fetch(`data/audio/${key}.m4a`).then(r => r.blob()));
        });
      })));
}

// ---------- 로그인 ----------
function showLogin(msg) {
  showOnly($('login'));
  $('loginError').textContent = msg || '';
  $('loginError').classList.toggle('hidden', !msg);
}
function showLoginError(err) {
  console.warn(err);
  showLogin('로그인하지 못했어요. 잠시 뒤 다시 해 주세요.' + (err && err.code ? ` (${err.code})` : ''));
}
$('loginBtn').addEventListener('click', () => {
  if (!cloud.auth) return;
  const provider = new firebase.auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  cloud.auth.signInWithPopup(provider).catch(err => {
    // 팝업이 막힌 환경(홈 화면 앱 등)이면 페이지 이동 방식으로 다시
    if (err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment') {
      return cloud.auth.signInWithRedirect(provider).catch(showLoginError);
    }
    if (err.code !== 'auth/popup-closed-by-user' && err.code !== 'auth/cancelled-popup-request') showLoginError(err);
  });
});

// ---------- 진도 이어 보기 ----------
// 저장은 트랜잭션(읽고 합친 뒤 쓰기)으로만 함. 인터넷이 없으면 실패하고 폰에 남아 있다가 나중에 다시 올림
// (그냥 쓰면 오프라인 때 쌓인 옛 진도가 나중에 새 진도를 덮을 수 있음)
const prog = { timer: 0, busy: false, dirty: false, stop: null, warned: false };
function progRef() { return cloud.db.collection('meta').doc('progress'); }
function sutraRef() { return cloud.db.collection('meta').doc('progress-bupgu'); }

function pushProgress() {
  clearTimeout(prog.timer);
  if (!cloud.user || !prog.stop) return;
  if (prog.busy) { prog.dirty = true; return; }
  prog.busy = true;
  prog.dirty = false;
  cloud.db.runTransaction(tx => Promise.all([tx.get(progRef()), tx.get(sutraRef())]).then(([d, b]) => {
    const m = mergeProgress(d.exists ? d.data() : null);
    const mb = mergeSutra(b.exists ? b.data() : null);
    if (m.push) tx.set(progRef(), m.out);
    if (mb.push) tx.set(sutraRef(), mb.out);
  })).then(() => { refreshProgress(); refreshSutra(); }).catch(err => {
    console.warn(err);
    if (err.code === 'permission-denied' && !prog.warned) {
      prog.warned = true;
      toast('진도를 저장할 권한이 없어요');
    }
  }).then(() => {
    prog.busy = false;
    if (prog.dirty) onProgress();
  });
}
onProgress = () => {
  prog.dirty = true;
  clearTimeout(prog.timer);
  prog.timer = setTimeout(pushProgress, 2000);   // 읽는 동안 너무 자주 올리지 않게 모아서
};
// 처음 한 번 받아서 합침 (강의를 보여 주기 전에). 느리면 기다리지 않음
function pullProgress() {
  const got = Promise.all([
    progRef().get().then(d => { if (d.exists) mergeProgress(d.data()); }).catch(err => console.warn(err)),
    sutraRef().get().then(d => { if (d.exists) mergeSutra(d.data()); }).catch(err => console.warn(err))
  ]);
  return Promise.race([got, new Promise(r => setTimeout(r, 4000))]);
}
function watchProgress() {
  if (prog.stop) return;
  const stops = [
    progRef().onSnapshot(d => {
      if (d.exists) { mergeProgress(d.data()); refreshProgress(); }
    }, err => console.warn(err)),
    sutraRef().onSnapshot(d => {
      if (d.exists) { mergeSutra(d.data()); refreshSutra(); }
    }, err => console.warn(err))
  ];
  prog.stop = () => stops.forEach(f => f());
  pushProgress();   // 이 기기에만 있던 진도 올리기
}
function stopProgress() {
  clearTimeout(prog.timer);
  if (prog.stop) prog.stop();
  prog.stop = null;
}
window.addEventListener('online', pushProgress);
document.addEventListener('visibilitychange', () => {
  // 앱을 나갈 때 바로 올리고, 돌아오면 못 올린 것을 다시 올림
  if (document.visibilityState === 'visible' || prog.dirty) pushProgress();
});

// ---------- 음성 (듣기) ----------
// meta/audio = 음성 목록, meta/<id>-0,1… = 음성 조각 (Firestore 문서 하나가 1MB까지라 나눔). 올리기는 tools/push/push-audio.mjs
function setAudio(list, load) { AUDIO = list; loadAudio = load; showListen(); }
function startAudio() {
  const meta = cloud.db.collection('meta');
  meta.doc('audio').get().then(d => {
    if (!d.exists) return;
    setAudio(d.data().list || {}, (key, info) => Promise.all(Array.from({ length: info.parts }, (_, i) => {
      const ref = meta.doc(`${info.id}-${i}`);
      // 조각은 내용이 바뀌면 이름도 바뀌므로, 폰에 있으면 그대로 씀
      return ref.get({ source: 'cache' }).catch(() => ref.get({ source: 'server' })).then(p => {
        if (!p.exists) throw new Error('음성 조각이 없음: ' + ref.id);
        return p.data().b.toUint8Array();
      });
    })).then(list => new Blob(list, { type: 'audio/mp4' })));
  }).catch(err => console.warn(err));
}

// ---------- 강의 불러오기 ----------
function startCloud(user) {
  cloud.user = user;
  try { localStorage.setItem(UID_KEY, user.uid); } catch (e) {}
  $('acct').classList.remove('hidden');
  $('acctEmail').textContent = user.email || '';
  if (!LECS.length) loadingScreen('강의를 불러오는 중…<br>처음 한 번은 조금 걸려요.');
  const slow = setTimeout(() => {
    if (!LECS.length) loadingScreen('강의를 불러오지 못하고 있어요.<br>인터넷 연결을 확인하고 앱을 다시 열어 주세요.');
  }, 20000);
  Promise.all([
    cloud.db.collection('lectures').get(),
    cloud.db.collection('meta').doc('bigpicture').get().catch(() => null),
    cloud.db.collection('meta').doc('bupgu').get().catch(() => null),
    pullProgress()
  ]).then(([snap, bp, bk]) => {
    clearTimeout(slow);
    const lectures = [];
    snap.forEach(d => lectures.push(d.data()));
    if (!lectures.length) return loadingScreen('아직 올린 강의가 없어요.<br>맥에서 tools/upload.html로 올려 주세요.');
    const keep = cur ? { n: cur.n } : null;
    setSutra(bk && bk.exists ? bk.data() : null);
    setContent(lectures, bp && bp.exists ? bp.data() : null);
    if (keep) openLecture(keep.n);
    watchProgress();
    startAudio();
  }).catch(err => {
    clearTimeout(slow);
    console.warn(err);
    if (err.code === 'permission-denied') {
      try { localStorage.removeItem(UID_KEY); } catch (e) {}
      cloud.auth.signOut();
      showLogin('이 계정은 사용할 수 없어요.');
    } else loadingScreen('강의를 불러오지 못했어요.<br>인터넷 연결을 확인하고 앱을 다시 열어 주세요.');
  });
}

$('logoutBtn').addEventListener('click', () => {
  if (!cloud.auth) return;
  try { localStorage.removeItem(UID_KEY); } catch (e) {}
  closeOv($('optOv'));
  LECS = [];
  stopProgress();
  $('acct').classList.add('hidden');
  cloud.auth.signOut();
});

boot();
