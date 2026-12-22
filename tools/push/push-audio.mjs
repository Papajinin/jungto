// 강의 음성(data/audio)을 Firebase에 비공개로 올리기. meta/ 아래라 내 계정만 읽을 수 있음 (firestore.rules)
//  - Firestore 문서 하나는 1MB까지라 900KB씩 나눔: meta/audio-01-orig-<표>-0, -1 …
//  - meta/audio = 목록 { list: { '01-orig': { hash, dur, id, parts, marks } } }. 조각을 다 올린 뒤 목록을 바꾸고, 옛 조각을 지움
// 쓰는 법: node tools/push/push-audio.mjs        → 전체
//          node tools/push/push-audio.mjs 1 13   → 그 강의만
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import admin from 'firebase-admin';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIR = path.join(ROOT, 'data', 'audio');
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(readFileSync(path.join(ROOT, 'data', 'firebase-key.json'), 'utf8'))) });
const meta = admin.firestore().collection('meta');
const only = process.argv.slice(2).map(Number).filter(Boolean);
const list = ((await meta.doc('audio').get()).data() || {}).list || {};
const SIZE = 900 * 1024;

for (const f of readdirSync(DIR).filter(f => /^\d\d-(orig|exp)\.json$/.test(f)).sort()) {
  const key = f.slice(0, -5);
  if (only.length && !only.includes(parseInt(key, 10))) continue;
  const info = JSON.parse(readFileSync(path.join(DIR, f), 'utf8'));
  const buf = readFileSync(path.join(DIR, key + '.m4a'));
  const id = `audio-${key}-${createHash('sha1').update(buf).digest('hex').slice(0, 10)}`;
  const old = list[key];
  const parts = Math.ceil(buf.length / SIZE);
  if (!old || old.id !== id) {
    for (let i = 0; i < parts; i++) await meta.doc(`${id}-${i}`).set({ b: buf.subarray(i * SIZE, (i + 1) * SIZE) });
  }
  // marks는 [문단, 초]의 배열인데 Firestore는 배열 속 배열을 못 담아 한 줄로 폄
  list[key] = { hash: info.hash, dur: info.dur, id, parts, marks: info.marks.flat() };
  await meta.doc('audio').set({ list });
  if (old && old.id !== id) for (let i = 0; i < old.parts; i++) await meta.doc(`${old.id}-${i}`).delete();
  console.log(old && old.id === id ? '그대로:' : '올림:', key, (buf.length / 1e6).toFixed(1) + 'MB', parts + '조각');
}
process.exit(0);
