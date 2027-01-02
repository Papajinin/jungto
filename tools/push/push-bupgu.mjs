// 법구경을 Firebase meta/bupgu에 올리기 (강의는 건드리지 않음). 열쇠는 push.mjs와 같음
// 쓰는 법: python3 tools/bupgu.py && node tools/push/push-bupgu.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import admin from 'firebase-admin';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => JSON.parse(readFileSync(path.join(ROOT, 'data', f), 'utf8'));
admin.initializeApp({ credential: admin.credential.cert(read('firebase-key.json')) });
const ref = admin.firestore().collection('meta').doc('bupgu');
await ref.set(read('out/bupgu.json'));
const d = (await ref.get()).data();
console.log(`올림: ${d.title} ${d.chapters.length}장 ${d.verses.length}절`);
process.exit(0);
