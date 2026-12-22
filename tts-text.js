// Jungto 듣기: 앱(tts.js)과 음성 만드는 도구(tools/audio/make.swift)가 같이 쓰는 것
// 음성 파일은 "몇 번째 문단이 몇 초에 시작하는지"를 갖고 있으므로, 문단 세는 법이 두 곳에서 똑같아야 함
const TTS_SEL = 'h1,h2,h3,h4,p,li,tr,.emo';
// 이 글로 만든 음성인지 확인하는 표. 글이 한 글자라도 바뀌면 달라짐 → 앱은 듣기 버튼을 숨김
function ttsHash(L, mode) {
  const s = [L.unit || '', L.no || L.n, L.title, ...(L.goals || []), L[mode] || ''].join('\n');
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
