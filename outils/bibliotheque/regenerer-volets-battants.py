# Régénère les volets battants des PORTES-FENÊTRES au modèle des FENÊTRES (traverses + écharpe en Z
# à double trait + planches coupées). Mesures relevées sur les fenêtres de la bibliothèque :
# épaisseur 50 mm, traverse à (0,12 × H − 25) mm du bord, écharpe ancrée à t/2 des traverses.
import gzip, json, math, sys, collections
SRC = sys.argv[1]; DST = sys.argv[2]
doc = json.load(gzip.open(SRC)); items = doc['items']
def key(o): return (tuple(round(v, 1) for v in o['p']), bool(o.get('k')))
T = 50.0
def volet(x0, x1, y0, y1, kval):
    W, H = x1 - x0, y1 - y0
    o = max(20.0, 0.12 * H - 25.0)
    yb0 = y0 + o; yb1 = yb0 + T; yt1 = y1 - o; yt0 = yt1 - T
    Hd = yt0 - yb1; e = T / 2
    f = lambda s: 2 * e - Hd + s * W - T * math.sqrt(1 + s * s)
    lo, hi = 1e-4, 200.0
    if f(lo) > 0 or f(hi) < 0: return None
    for _ in range(80):
        m = (lo + hi) / 2
        if f(m) > 0: hi = m
        else: lo = m
    s = (lo + hi) / 2; dx = W - (Hd - e) / s
    if not (0 < dx < W * 0.45): return None
    r = lambda v: round(v, 2)
    out = [{'p': [r(x0), r(y0), r(x1), r(y0), r(x1), r(y1), r(x0), r(y1)], 'k': kval}]
    n = max(3, round(W / 110.0))
    l1 = lambda x: yb1 + e + s * (x1 - x)          # bord haut de l'écharpe
    l2 = lambda x: yt0 - e - s * (x - x0)          # bord bas de l'écharpe
    for k in range(1, n):
        x = x0 + W * k / n
        cut = [(yb0, yb1), (yt0, yt1), (max(yb1, l2(x)), min(yt0, l1(x)))]
        cut = sorted(c for c in cut if c[1] > c[0])
        y = y0
        for a, b in cut:
            if a > y + 0.5: out.append({'p': [r(x), r(y), r(x), r(a)]})
            y = max(y, b)
        if y1 > y + 0.5: out.append({'p': [r(x), r(y), r(x), r(y1)]})
    out.append({'p': [r(v) for v in [x1, yt0, x0 + dx, yt0, x1, yb1 + e, x1, yb0, x0, yb0, x0, yb1, x1 - dx, yb1, x0, yt0 - e, x0, yt1, x1, yt1]], 'k': kval})
    return out
stats = collections.Counter(); bad = []
for it in items:
    if it.get('type') not in ('pf', 'fenetre') or not it.get('battant'): continue
    vs = set(key(o) for o in it['vierge'])
    common = [o for o in it['battant'] if key(o) in vs]
    vo = [o for o in it['battant'] if key(o) not in vs]
    boxes = []
    if it['type'] == 'fenetre':
        # Fenêtres : déjà au bon modèle, SAUF celles dont le volet n'a ni cadre ni Z (planches seules).
        if any(o.get('k') for o in vo) or not vo: continue
        px = [v for o in vo for v in o['p'][0::2]]; py = [v for o in vo for v in o['p'][1::2]]
        fx = min(v for o in it['vierge'] for v in o['p'][0::2])
        if fx > max(px): boxes = [(min(px), fx, min(py), max(py), 1)]
        else: stats['fenetre ignoree'] += 1; continue
    for o in vo:
        if not o.get('k'): continue
        p = o['p']; xs = p[0::2]; ys = p[1::2]
        if len(set(zip([round(v) for v in xs], [round(v) for v in ys]))) == 4:
            boxes.append((min(xs), max(xs), min(ys), max(ys), o['k']))
    new = []
    for b in boxes:
        g = volet(*b)
        if g is None: bad.append((it['v'], it['w'], it['h'], b)); break
        new += g
    else:
        if boxes: it['battant'] = common + new; stats['refait'] += 1
        else: stats['sans volet'] += 1
        continue
    stats['echec'] += 1
json.dump(doc, gzip.open(DST, 'wt', encoding='utf-8'), separators=(',', ':'))
print(dict(stats), 'echecs:', bad[:5])
