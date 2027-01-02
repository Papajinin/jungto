# 법구경 만들기: data/bupgu/sheet.json(시트 "필사" A~E열 그대로) → data/out/bupgu.json
# 시트를 고치면 sheet.json을 다시 받아 이것을 돌리고 node tools/push/push-bupgu.mjs 로 올림
# 화면에는 한글만 나옴. 한문(han)·영어(en)는 나중을 위해 같이 담아 둠
import json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
rows = json.load(open(ROOT + '/data/bupgu/sheet.json'))['values']
clean = lambda s: '\n'.join(x.strip() for x in s.replace('\r', '').strip().split('\n') if x.strip())
chapters, verses, bad = [], [], []
for i, r in enumerate(rows):
    r = r + [''] * (5 - len(r))
    if r[0].strip():
        p = clean(r[0]).split('\n')
        if len(p) != 3 or p[0] != f'제{len(chapters) + 1}장': bad.append(f'{i+1}행 장 이름: {p}')
        chapters.append({'no': p[0], 'title': p[1], 'sub': p[2] if len(p) > 2 else ''})
    if r[1].strip() != str(i + 1): bad.append(f'{i+1}행 절 번호: {r[1]!r}')
    if not r[2].strip(): bad.append(f'{i+1}행 한글이 비었음')
    verses.append({'n': i + 1, 'c': len(chapters) - 1, 'ko': clean(r[2]), 'han': clean(r[3]), 'en': clean(r[4])})
if bad: print('확인할 것:', *bad, sep='\n  '); sys.exit(1)
out = ROOT + '/data/out/bupgu.json'
json.dump({'title': '법구경', 'chapters': chapters, 'verses': verses}, open(out, 'w'), ensure_ascii=False)
print(f'{len(chapters)}장 {len(verses)}절, {os.path.getsize(out) // 1024}KB')
