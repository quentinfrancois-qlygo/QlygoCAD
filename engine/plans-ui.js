/* QlygoCAD — page « Création de plans » : UNE vue à la fois sur toute la page. En haut, les onglets
 * Face avant | Face arrière | Pignon gauche | Pignon droit + le bouton « ⇄ Miroir » (la vue reprend en
 * miroir les extensions et l'ITE de la vue opposée ; les menuiseries restent propres à chaque vue).
 * Sections : 🏠 Maison (commun aux 4 vues) · ➕ Extensions · 🪟 Menuiseries (tableau large) · 🟦 Isolation.
 * Utilisée dans le panneau de l'éditeur ET dans la fenêtre séparée (engine/plans-window.html) :
 * le formulaire modifie l'objet de données puis appelle bridge.change() ; l'éditeur dessine en direct.
 * bridge = { data(), change(), focus(), preview(m) -> Promise<{url,label}|null>, notes(vue) -> [texte],
 *            detach?(), close(), detached? }
 * ⚠ Toute nouvelle commande / touche / geste : mettre à jour HELP_SECTIONS (app-poc.js). */
(function (root) {
  const PG_VIEWS = [['avant', 'Face avant'], ['arriere', 'Face arrière'], ['pignon-g', 'Pignon gauche'], ['pignon-d', 'Pignon droit']];
  const OPP = { avant: 'arriere', arriere: 'avant', 'pignon-g': 'pignon-d', 'pignon-d': 'pignon-g' };   // vue opposée (miroir)
  const FAC_TYPES = { fenetre: 'Fenêtre', pf: 'Porte-fenêtre', porte: 'Porte d’entrée', garage: 'Porte de garage' };
  const FAC_MDEF = { fenetre: { w: 1.0, h: 1.15, all: 0.9 }, pf: { w: 0.9, h: 2.15, all: 0 }, porte: { w: 0.9, h: 2.15, all: 0 }, garage: { w: 2.4, h: 2.0, all: 0 } };
  const EXT_KINDS = [['cote:extension', 'Extension accolée (côté)'], ['cote:garage', 'Garage accolé (côté)'], ['cote:veranda', 'Véranda accolée (côté)'], ['aile:pignon', 'Aile en L devant — pignon visible'], ['aile:facade', 'Aile en L devant — façade visible']];
  const EXT_ROOFS = [['tuiles', 'Toit en tuiles (hachuré)'], ['pignon', '2 pans — pignon visible'], ['1pan', 'Appentis (pente)'], ['plat', 'Plat']];
  const NEI = { avant: ['pignon-g', 'pignon-d'], arriere: ['pignon-d', 'pignon-g'], 'pignon-g': ['arriere', 'avant'], 'pignon-d': ['avant', 'arriere'] };   // voisins [gauche, droite]
  const VOL = [['vierge', 'Aucun'], ['battant', 'Battant'], ['roulant', 'Roulant']];
  const VT = [['', 'auto'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']];   // nombre de vantaux (fenêtre, porte-fenêtre)
  const FINS = [['ite', 'ITE (bleu)'], ['d3', 'Enduit simple D3 (vert)'], ['non', 'Aucune']];
  function finOf(V, b) {   // même règle que pgFin (app-poc.js) : choix explicite, sinon ITE si la vue ET le volume sont isolés
    const o = V && V.fin && V.fin[b.key]; if (o === 'ite' || o === 'd3') return o; if (o === 'non') return '';
    return V && V.ite && b.ite ? 'ite' : '';
  }
  const NATS = [['', 'À préciser…'], ['garage', 'Garage'], ['veranda', 'Véranda'], ['perron', 'Perron'], ['extension', 'Extension'], ['aile', 'Aile'], ['appentis', 'Appentis'], ['abri', 'Abri / carport'], ['autre', 'Autre']];   // nature d'un volume accolé
  const natName = a => a.nom || (NATS.find(n => n[0] === a.nature && n[0]) || [, 'Volume'])[1];
  const ROOFS = [['2pans', '2 pans'], ['4pans', '4 pans (croupe)'], ['1pan', '1 pan (monopente)'], ['plat', 'Toit plat (acrotère)']];
  const RIDGE = [['x', 'parallèle à la face avant'], ['y', 'vers l’arrière (pignon sur la face avant)']];
  const RIDGE1 = [['x', 'entre face avant et face arrière'], ['y', 'entre pignon gauche et pignon droit']];
  // monopente du corps principal : côtés qui portent les deux égouts, et côté BAS (M.bas1 ; défaut face avant / pignon gauche)
  const sides1 = M => M.faitage === 'y' ? ['pignon-g', 'pignon-d'] : ['avant', 'arriere'];
  const low1 = M => { const S = sides1(M); return S.includes(M.bas1) ? M.bas1 : S[0]; };
  // passage en monopente : reprend les égouts de chaque côté lus dans le repérage (M.egouts) s'ils sont différents
  function apply1pan(M) {
    if (!M || M.toit !== '1pan') return false; const E = M.egouts || {}, [a, b] = sides1(M), ea = +E[a], eb = +E[b];
    if (!(ea > 0 && eb > 0) || Math.abs(ea - eb) < 0.05) return false;
    M.He = Math.min(ea, eb); M.Hf = Math.max(ea, eb); M.bas1 = ea < eb ? a : b; return true;
  }
  // ---- géométrie commune (m) : volumes vus de chaque façade + correspondance avec une cote du repérage ----
  function boxesOf(M, A) { return [{ x: 0, y: 0, w: +M.L || 0, d: +M.P || 0, main: true, nom: 'Maison' }].concat((A || []).filter(a => +a.w > 0 && +a.d > 0).map((a, i) => ({ x: +a.x || 0, y: +a.y || 0, w: +a.w, d: +a.d, nom: a.nom || ('Volume ' + (i + 2)) }))); }
  function facesOf(B, vk) {   // faces vues depuis la façade vk : u de gauche à droite (0 = bord gauche de toute la façade), dep = recul
    const X0 = Math.min(...B.map(b => b.x)), X1 = Math.max(...B.map(b => b.x + b.w)), Y0 = Math.min(...B.map(b => b.y)), Y1 = Math.max(...B.map(b => b.y + b.d));
    const F = B.map(b => vk === 'avant' ? { u0: b.x, w: b.w, dep: b.y - Y0, b } : vk === 'arriere' ? { u0: X1 - b.x - b.w, w: b.w, dep: Y1 - b.y - b.d, b } : vk === 'pignon-g' ? { u0: Y1 - b.y - b.d, w: b.d, dep: b.x - X0, b } : { u0: b.y - Y0, w: b.d, dep: X1 - b.x - b.w, b });
    const sh = Math.min(...F.map(f => f.u0)); F.forEach(f => { f.u0 -= sh; f.u1 = f.u0 + f.w; });
    return visible(F, 0.02);
  }
  // ne garde que la partie VUE de chaque face : une face cachée derrière une face plus proche est retirée (ou raccourcie)
  // (tol = tolérance dans l'unité des faces : 0,02 m ou 20 mm)
  function visible(F, tol) {
    const out = [];
    F.forEach(f => {
      let segs = [[f.u0, f.u1]];
      F.forEach(g => { if (g === f || g.dep >= f.dep - tol) return; segs = [].concat(...segs.map(([a, b]) => { if (g.u1 <= a + tol || g.u0 >= b - tol) return [[a, b]]; const r = []; if (g.u0 > a + tol) r.push([a, g.u0]); if (g.u1 < b - tol) r.push([g.u1, b]); return r; })); });
      if (!segs.length) return; const [a, b] = segs.sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]))[0];
      out.push(a === f.u0 && b === f.u1 ? f : Object.assign({}, f, { u0: a, u1: b, w: b - a }));
    });
    return out.sort((a, b) => a.u0 - b.u0);
  }
  function runMatch(F, want, flush) {   // face (ou suite de faces collées ; flush = au même nu, un vrai mur continu) dont la largeur est la plus proche de want
    let best = null, bd = Infinity;
    for (let i = 0; i < F.length; i++) { let u1 = F[i].u1; for (let j = i; j < F.length; j++) { if (j > i) { if (F[j].u0 > u1 + want * 0.002 + 0.03 || (flush && Math.abs(F[j].dep - F[i].dep) > want * 0.004 + 0.05)) break; u1 = Math.max(u1, F[j].u1); } const d = Math.abs(u1 - F[i].u0 - want); if (d < bd) { bd = d; best = { u0: F[i].u0, u1 }; } } }
    return best ? Object.assign(best, { err: bd, ok: bd <= Math.max(0.3, want * 0.08) }) : null;
  }
  // Contrôle « repérage <-> volumes » : chaque cote de largeur du repérage doit correspondre à une partie de la façade
  function checkRep(G0) {
    const mp = G0.rep && G0.rep.map; if (!mp) return [];
    const B = boxesOf(G0.maison, (G0.vol || {}).annexes), f = v => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
    return PG_VIEWS.filter(([k]) => mp[k] && mp[k].w).map(([k, n]) => {
      const want = mp[k].w / 100, F = facesOf(B, k), tot = Math.max(...F.map(x => x.u1)), m = runMatch(F, want);
      if (!m || !m.ok) return { k, ok: false, t: n + ' : repérage ' + f(want) + ' m ≠ volumes ' + f(tot) + ' m — écart de ' + f(Math.abs(tot - want)) + ' m : quelque chose n’est pas pris en compte (garage, véranda, aile…) → 📐 Lire le plan masse ou ajoute / corrige un volume' };
      if (Math.abs(tot - want) <= Math.max(0.3, want * 0.08)) return { k, ok: true, t: n + ' : repérage ' + f(want) + ' m = toute la façade (' + f(tot) + ' m)' };
      const out = F.filter(x => x.u1 <= m.u0 + 0.05 || x.u0 >= m.u1 - 0.05).map(x => x.b.nom);
      return { k, ok: true, t: n + ' : repérage ' + f(want) + ' m = la partie de ' + f(m.u0) + ' à ' + f(m.u1) + ' m — façade totale ' + f(tot) + ' m' + (out.length ? ' (avec ' + [...new Set(out)].join(', ') + ')' : '') };
    });
  }
  // Croquis VU DE DESSUS des volumes (face avant en bas) : pour vérifier la lecture du plan masse d'un coup d'œil.
  // Cotes de TOUS les côtés concernés (sides = { avant, arriere, 'pignon-g', 'pignon-d' } -> true) : chaîne des
  // décrochements de chaque face (chaque mur extérieur tourné vers ce côté) + cote totale s'il y en a plusieurs.
  function outlineEdges(B) {   // murs extérieurs de l'union des rectangles, groupés par côté (m)
    const xs = [...new Set(B.flatMap(b => [b.x, b.x + b.w]).map(v => Math.round(v * 1000) / 1000))].sort((p, q) => p - q);
    const ys = [...new Set(B.flatMap(b => [b.y, b.y + b.d]).map(v => Math.round(v * 1000) / 1000))].sort((p, q) => p - q);
    const inC = (i, j) => { if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return false; const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2; return B.some(b => cx > b.x && cx < b.x + b.w && cy > b.y && cy < b.y + b.d); };
    const E = { avant: [], arriere: [], 'pignon-g': [], 'pignon-d': [] }, add = (k, a0, a1, at) => { const L = E[k], l = L[L.length - 1]; if (l && Math.abs(l.at - at) < 1e-6 && Math.abs(l.a1 - a0) < 1e-6) l.a1 = a1; else L.push({ a0, a1, at }); };
    for (let j = 0; j < ys.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) if (inC(i, j)) { if (!inC(i, j - 1)) add('avant', xs[i], xs[i + 1], ys[j]); }
    for (let j = ys.length - 2; j >= 0; j--) for (let i = 0; i < xs.length - 1; i++) if (inC(i, j)) { if (!inC(i, j + 1)) add('arriere', xs[i], xs[i + 1], ys[j + 1]); }
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) if (inC(i, j)) { if (!inC(i - 1, j)) add('pignon-g', ys[j], ys[j + 1], xs[i]); }
    for (let i = xs.length - 2; i >= 0; i--) for (let j = 0; j < ys.length - 1; j++) if (inC(i, j)) { if (!inC(i + 1, j)) add('pignon-d', ys[j], ys[j + 1], xs[i + 1]); }
    Object.keys(E).forEach(k => { const L = E[k].sort((p, q) => p.a0 - q.a0 || p.at - q.at), M2 = []; L.forEach(e => { const l = M2[M2.length - 1]; if (l && Math.abs(l.at - e.at) < 1e-6 && Math.abs(l.a1 - e.a0) < 1e-6) l.a1 = e.a1; else M2.push(Object.assign({}, e)); }); E[k] = M2; });
    return E;
  }
  function sketch(M, A, sides, PL) {   // PL = contour RÉEL du plan masse (cadastre / emprise), m, même repère que les volumes
    const B = [{ x: 0, y: 0, w: +M.L || 0, d: +M.P || 0, nom: 'Maison', ite: true }].concat(A.filter(a => +a.w > 0 && +a.d > 0).map((a, i) => ({ x: +a.x || 0, y: +a.y || 0, w: +a.w, d: +a.d, nom: a.nature || !/^Volume/.test(a.nom || '') ? natName(a) : 'Volume ?', ite: a.ite !== false })));
    const S = sides || { avant: 1, arriere: 1, 'pignon-g': 1, 'pignon-d': 1 };
    const PP = (PL || []).filter(pl => pl && pl.length >= 3), xs0 = B.flatMap(b => [b.x, b.x + b.w]).concat(PP.flatMap(pl => pl.map(q => q[0]))), ys0 = B.flatMap(b => [b.y, b.y + b.d]).concat(PP.flatMap(pl => pl.map(q => q[1])));
    const X0 = Math.min(...xs0), X1 = Math.max(...xs0), Y0 = Math.min(...ys0), Y1 = Math.max(...ys0);
    const E = outlineEdges(B), many = k => !PP.length && S[k] && E[k].length > 1;
    const W = 460, H = 320, pad = k => PP.length ? 26 : S[k] ? (many(k) ? 58 : 36) : 16, pl = pad('pignon-g') + 6, pr = pad('pignon-d') + 6, pt = pad('arriere') + 8, pb = pad('avant') + 8;
    const sc = Math.min((W - pl - pr) / Math.max(1, X1 - X0), (H - pt - pb) / Math.max(1, Y1 - Y0)), ox = pl + (W - pl - pr - (X1 - X0) * sc) / 2, oy = pt + (H - pt - pb - (Y1 - Y0) * sc) / 2;
    const f = v => (Math.round(v * 100) / 100).toFixed(2).replace('.', ','), Y = '#E8C547';
    const X = x => ox + (x - X0) * sc, Yp = y => oy + (Y1 - y) * sc;   // y = 0 : face avant de la maison (en bas)
    // contour réel du plan masse (jaune) + cote de CHAQUE mur (côtés concernés) ; clic sur un mur = c'est la FACE AVANT
    let pgon = '', pe = '', pc = '';
    PP.forEach((pl, pi) => {
      const n = pl.length; let ar = 0; pl.forEach((a, i) => { const b = pl[(i + 1) % n]; ar += a[0] * b[1] - b[0] * a[1]; }); const sg = ar > 0 ? 1 : -1;   // sens du contour (plan, y vers le fond)
      pgon += '<polygon points="' + pl.map(q => X(q[0]) + ',' + Yp(q[1])).join(' ') + '" fill="rgba(232,197,71,.30)" stroke="#E8C547" stroke-width="1.4"/>';
      pl.forEach((a, i) => { const b = pl[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l < 0.3) return;
        const nx = sg * dy / l, ny = -sg * dx / l, side = Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? 'pignon-d' : 'pignon-g') : (ny > 0 ? 'arriere' : 'avant');   // normale extérieure -> côté
        const x1 = X(a[0]), y1 = Yp(a[1]), x2 = X(b[0]), y2 = Yp(b[1]), mx = (x1 + x2) / 2 + nx * 13, my = (y1 + y2) / 2 - ny * 13 + 4;
        pe += '<line class="pg-ske' + (side === 'avant' ? ' av' : '') + '" data-pe="' + pi + '|' + i + '" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"><title>' + f(l) + ' m — clic = c’est la FACE AVANT</title></line>';
        if (S[side]) pc += '<text x="' + mx + '" y="' + my + '" text-anchor="middle" font-size="10.5" font-weight="700" fill="' + Y + '">' + f(l) + '</text>'; });
    });
    const r = pgon + B.map((b, i) => { const x = X(b.x), y = Yp(b.y + b.d), w = b.w * sc, h = b.d * sc;
      return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + (PP.length ? 'none' : i ? 'rgba(232,197,71,.12)' : 'rgba(232,197,71,.26)') + '" stroke="' + (b.ite ? '#2F80ED' : '#EDA020') + '" stroke-width="' + (PP.length ? 1 : 1.6) + '"' + (PP.length ? ' stroke-dasharray="4 3"' : '') + '/>' +
        (w < 60 && h > w ? '<text transform="rotate(-90 ' + (x + w / 2) + ' ' + (y + h / 2) + ')" x="' + (x + w / 2) + '" y="' + (y + h / 2 + 4) + '" text-anchor="middle" font-size="10" font-weight="600" fill="currentColor">' + esc(b.nom) + '</text>'
          : '<text x="' + (x + w / 2) + '" y="' + (y + h / 2 + 4) + '" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">' + esc(b.nom) + '</text>'); }).join('');
    // une chaîne de cotes : axe horizontal (y écran fixe) ou vertical (x écran fixe), points de rupture en coordonnées écran
    const tick = (x, y, v) => v ? '<line x1="' + (x - 4) + '" y1="' + y + '" x2="' + (x + 4) + '" y2="' + y + '" stroke="' + Y + '"/>' : '<line x1="' + x + '" y1="' + (y - 4) + '" x2="' + x + '" y2="' + (y + 4) + '" stroke="' + Y + '"/>';
    const chainH = (pts, y, out, vals, big) => '<line x1="' + pts[0] + '" y1="' + y + '" x2="' + pts[pts.length - 1] + '" y2="' + y + '" stroke="' + Y + '"/>' + pts.map(x => tick(x, y)).join('') +
      vals.map((t, i) => '<text x="' + (pts[i] + pts[i + 1]) / 2 + '" y="' + (y + (out > 0 ? 12 : -4)) + '" text-anchor="middle" font-size="' + (big ? 11 : 9.5) + '" font-weight="' + (big ? 700 : 600) + '" fill="' + Y + '">' + t + '</text>').join('');
    const chainV = (pts, x, out, vals, big) => '<line x1="' + x + '" y1="' + pts[0] + '" x2="' + x + '" y2="' + pts[pts.length - 1] + '" stroke="' + Y + '"/>' + pts.map(y => tick(x, y, 1)).join('') +
      vals.map((t, i) => { const cy = (pts[i] + pts[i + 1]) / 2, tx = x + (out > 0 ? 11 : -5); return '<text transform="rotate(-90 ' + tx + ' ' + cy + ')" x="' + tx + '" y="' + cy + '" text-anchor="middle" font-size="' + (big ? 11 : 9.5) + '" font-weight="' + (big ? 700 : 600) + '" fill="' + Y + '">' + t + '</text>'; }).join('');
    const brk = L => { const p = [...new Set(L.flatMap(e => [e.a0, e.a1]).map(v => Math.round(v * 1000) / 1000))].sort((a, b) => a - b); return p; };
    let dims = pc;
    if (!PP.length && S.avant) { const p = brk(E.avant), y0 = Yp(Y0) + 14; dims += chainH(p.map(X), y0, 1, p.slice(1).map((v, i) => f(v - p[i])), p.length === 2); if (p.length > 2) dims += chainH([X(p[0]), X(p[p.length - 1])], y0 + 20, 1, [f(p[p.length - 1] - p[0])], 1); }
    if (!PP.length && S.arriere) { const p = brk(E.arriere), y0 = Yp(Y1) - 14; dims += chainH(p.map(X), y0, -1, p.slice(1).map((v, i) => f(v - p[i])), p.length === 2); if (p.length > 2) dims += chainH([X(p[0]), X(p[p.length - 1])], y0 - 20, -1, [f(p[p.length - 1] - p[0])], 1); }
    if (!PP.length && S['pignon-g']) { const p = brk(E['pignon-g']), x0 = X(X0) - 14; dims += chainV(p.map(Yp), x0, -1, p.slice(1).map((v, i) => f(v - p[i])), p.length === 2); if (p.length > 2) dims += chainV([Yp(p[0]), Yp(p[p.length - 1])], x0 - 20, -1, [f(p[p.length - 1] - p[0])], 1); }
    if (!PP.length && S['pignon-d']) { const p = brk(E['pignon-d']), x0 = X(X1) + 14; dims += chainV(p.map(Yp), x0, 1, p.slice(1).map((v, i) => f(v - p[i])), p.length === 2); if (p.length > 2) dims += chainV([Yp(p[0]), Yp(p[p.length - 1])], x0 + 20, 1, [f(p[p.length - 1] - p[0])], 1); }
    const lab = (t, x, y, rot) => '<text' + (rot ? ' transform="rotate(-90 ' + x + ' ' + y + ')"' : '') + ' x="' + x + '" y="' + y + '" text-anchor="middle" font-size="9" fill="currentColor" opacity=".55">' + t + '</text>';
    return '<svg class="pg-sk" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet">' + r + dims + pe +
      lab('FACE AVANT', W / 2, H - 3) + lab('face arrière', W / 2, 9) + lab('pignon G', 8, H / 2, 1) + lab('pignon D', W - 3, H / 2, 1) + '</svg>';
  }
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const row = (type, x) => Object.assign({ type, x: x == null ? '' : x, vol: 'vierge', volA: 'vierge' }, FAC_MDEF[type]);
  function defaults() {
    const v = () => ({ ite: true, menus: [], ext: [] });
    return { maison: { L: 10, P: 8, He: 2.7, Hf: 6, D: 0.4, T: 0.2, Hs: 0, toit: '2pans', ite: 0.14, d3: 0.01, rail: 0.2 }, vues: { avant: v(), arriere: v(), 'pignon-g': v(), 'pignon-d': v() } };
  }
  let prevBox = null, prevTok = 0; const thumbCache = {};
  function hidePreview() { prevTok++; if (prevBox) { prevBox.remove(); prevBox = null; } }
  function showPreview(bridge, el, m, mx) {
    hidePreview(); if (!m) return; const tok = prevTok;
    Promise.resolve(bridge.preview(m)).then(r => {
      if (tok !== prevTok || !r || !r.url || !el.isConnected) return;
      const doc = el.ownerDocument, box = doc.createElement('div'); box.className = 'pg-prev';
      box.innerHTML = '<img src="' + r.url + '" width="220" height="190"><div>' + esc(r.label || '') + '</div>';
      doc.body.appendChild(box);
      const rr = el.getBoundingClientRect(), vw = doc.defaultView.innerWidth;
      const vh = doc.defaultView.innerHeight, x = mx == null ? rr.left : mx;   // SOUS la ligne survolée, près de la souris (ne cache pas les champs)
      box.style.left = Math.max(6, Math.min(vw - 240, x + 16)) + 'px'; box.style.top = (rr.bottom + 230 < vh ? rr.bottom + 6 : Math.max(6, rr.top - 232)) + 'px';
      prevBox = box;
    });
  }
  function refreshNotes(host, bridge) {
    if (!host || !bridge.data()) return;
    const G0 = bridge.data();
    host.querySelectorAll('[data-mlib]').forEach(el => { const [vk, i] = el.dataset.mlib.split('|'), t = (bridge.notes(vk) || [])[+i], m = ((G0.vues[vk] || {}).menus || [])[+i];
      el.innerHTML = '<span class="pg-thw"></span><span class="pg-tht">' + esc(t ? t : '') + '</span>';
      if (!m || !bridge.preview) return; const key = [m.type, m.w, m.h, m.vt || '', m.vol || ''].join('|'), wrap = el.querySelector('.pg-thw');
      const put = u => { if (u && wrap.isConnected) wrap.innerHTML = '<img class="pg-th" src="' + u + '" alt="">'; };
      if (thumbCache[key]) return put(thumbCache[key]);
      Promise.resolve(bridge.preview(m)).then(r => { if (r && r.url) { thumbCache[key] = r.url; put(r.url); } });
    });
  }
  let curView = 'avant'; try { const v = localStorage.getItem('qlygocad.plansView'); if (v && OPP[v]) curView = v; } catch (e) { }
  const vName = vk => (PG_VIEWS.find(x => x[0] === vk) || [vk, vk])[1];
  function render(host, bridge) {
    if (!host) return; hidePreview();
    const G0 = bridge.data(); if (!G0) { host.innerHTML = '<div class="pg-wait">Connexion à l’éditeur QlygoCAD…</div>'; return; }
    const M = G0.maison; if (M.rail == null) M.rail = 0.2; if (!M.faitage) M.faitage = 'x'; if (M.d3 == null) M.d3 = 0.01;
    const A = (G0.vol || (G0.vol = { annexes: [] })).annexes || (G0.vol.annexes = []);
    A.forEach(a => {   // anciens volumes : « collé à » retrouvé d'après la position ; toit prolongé par défaut pour un garage bas sur le côté
      const L = +M.L || 0, P = +M.P || 0, e = 0.03;
      if (!a.attach) a.attach = Math.abs(+a.x + +a.w) < e ? 'g' : Math.abs(+a.x - L) < e ? 'd' : Math.abs(+a.y + +a.d) < e ? 'av' : Math.abs(+a.y - P) < e ? 'ar' : 'libre';
      if (a.sousToit == null) a.sousToit = (M.faitage === 'y' ? (a.attach === 'av' || a.attach === 'ar') : (a.attach === 'g' || a.attach === 'd')) && +a.hf < +M.Hf;
      ['x', 'y', 'w', 'd', 'he', 'hf'].forEach(k => { if (a[k] !== '' && a[k] != null && !isNaN(+a[k])) a[k] = Math.round(+a[k] * 100) / 100; });
      const r = v => Math.round(v * 100) / 100; if (a.attach === 'g') a.x = r(-a.w); else if (a.attach === 'd') a.x = r(L); else if (a.attach === 'av') a.y = r(-a.d); else if (a.attach === 'ar') a.y = r(P);
    });
    PG_VIEWS.forEach(([k]) => { const V = G0.vues[k] || (G0.vues[k] = { ite: true, menus: [], ext: [] }); V.menus = V.menus || []; V.ext = V.ext || []; });
    const vk = curView, V = G0.vues[vk], op = OPP[vk], mir = !!V.mirror && !G0.vues[op].mirror;
    const opt = (list, v) => list.map(o => '<option value="' + o[0] + '"' + (v === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('');
    const num = (k, lbl, hint) => '<label class="pg-f"' + (hint ? ' title="' + esc(hint) + '"' : '') + '><span>' + lbl + (hint ? ' <i>ⓘ</i>' : '') + '</span><div><input type="number" step="0.05" min="0" data-mk="' + k + '" value="' + M[k] + '"><em>m</em></div></label>';
    // MONOPENTE : une hauteur d'égout PAR CÔTÉ (avant / arrière, ou pignon gauche / droit) — le côté le plus bas porte la pente
    const hts1 = () => { const S1 = sides1(M), low = low1(M);
      return S1.map(s => '<label class="pg-f" title="monopente : hauteur à l’égout de CE côté (du sol au dessous de la gouttière), indépendante de l’autre côté — le côté le plus BAS est celui vers lequel descend la pente"><span>Égout ' + vName(s).replace('Face ', '').replace('Pignon ', 'pignon ') + ' <i>ⓘ</i></span><div><input type="number" step="0.05" min="0" data-h1="' + s + '" value="' + (s === low ? M.He : M.Hf) + '"><em>m</em></div></label>').join('') +
        '<div class="pg-mut pg-1p">↘ la pente descend vers : ' + vName(low) + '</div>'; };
    const extCard = (x, i) => {
      const kind = (x.kind || 'cote') + ':' + ((x.kind || 'cote') === 'aile' ? (x.forme || 'pignon') : (x.type || 'extension')), aile = (x.kind || 'cote') === 'aile';
      return '<div class="pg-card" data-e="' + i + '"><div class="pg-cr"><select data-x="kind">' + opt(EXT_KINDS, kind) + '</select><button data-a="ext2vol" class="pg-x2v" title="La transformer en volume de la maison : visible sur toutes les vues">→ en faire un volume</button><button data-a="dele" title="Retirer">✕</button></div>' +
        '<div class="pg-cg">' + (aile ? '<label>Position (m)<input type="number" step="0.05" data-x="x" value="' + (x.x || 0) + '" title="du bord gauche du mur à l’aile (m)"></label>' : '<label>Côté<select data-x="cote">' + opt([['d', 'Droite'], ['g', 'Gauche']], x.cote) + '</select></label>') +
        '<label>Largeur (m)<input type="number" step="0.05" data-x="w" value="' + x.w + '"></label><label>H. égout (m)<input type="number" step="0.05" data-x="he" value="' + x.he + '"></label>' +
        '<label>' + (aile ? 'H. faîtage' : 'H. haute') + ' (m)<input type="number" step="0.05" data-x="hh" value="' + x.hh + '"></label>' +
        (aile ? '' : '<label>Toit<select data-x="toit">' + opt(EXT_ROOFS, x.toit) + '</select></label>') + '</div></div>';
    };
    const r2 = v => Math.round((+v || 0) * 100) / 100;
    const ATT = [['g', 'au côté GAUCHE de la maison'], ['d', 'au côté DROIT de la maison'], ['av', 'DEVANT la maison (face avant)'], ['ar', 'DERRIÈRE la maison (face arrière)'], ['libre', 'position libre (X / Y)']];
    const annCard = (a, i) => {
      const at = a.attach || 'libre', side = at === 'g' || at === 'd', fld = (k, lbl, v, tip) => '<label' + (tip ? ' title="' + esc(tip) + '"' : '') + '>' + lbl + '<input type="number" step="0.05" data-n="' + k + '" value="' + r2(v) + '"></label>';
      return '<div class="pg-card pg-vcard" data-ni="' + i + '"><div class="pg-cr"><select data-n="nature" class="pg-nat' + (a.nature ? '' : ' pg-todo') + '" title="ce que c’est : garage, véranda, perron…">' + opt(NATS, a.nature || '') + '</select><input data-n="nom" value="' + esc(a.nom || '') + '" placeholder="Nom (facultatif)"><label class="pg-ck" title="décoché = volume NON isolé (garage…) : trait bleu vertical à la jonction"><input type="checkbox" data-n="ite"' + (a.ite !== false ? ' checked' : '') + '> isolé (ITE)</label><button data-a="deln" title="Retirer">✕</button></div>' +
        '<div class="pg-cg"><label class="pg-span">Collé<select data-n="attach">' + opt(ATT, at) + '</select></label>' +
        fld('w', 'Largeur (m)', a.w, side ? 'largeur le long de la face avant' : '') + fld('d', side || at === 'libre' ? 'Profondeur (m)' : 'Avancée (m)', a.d, side ? 'profondeur vers l’arrière' : 'avancée / profondeur du volume') +
        (side ? fld('av', 'Dépasse devant (m)', -(+a.y || 0), 'de combien il dépasse DEVANT la face avant : 0 = au même nu ; 1 = 1 m plus en avant ; négatif = en retrait') :
          at === 'av' || at === 'ar' ? fld('x', 'Depuis bord G (m)', a.x, 'distance entre le bord gauche de la maison et le bord gauche du volume') :
          fld('x', 'X (m)', a.x, 'depuis l’angle avant-gauche de la maison, vers la droite (négatif = à gauche)') + fld('y', 'Y (m)', a.y, 'depuis la face avant de la maison, vers l’arrière (négatif = plus en avant)')) +
        (side || at === 'av' || at === 'ar' ? '<div class="pg-algn"><span>Placer</span><div class="pg-algb">' + (side ? [['debut', '⇤ côté face avant'], ['centre', '⇔ centré'], ['fin', 'côté face arrière ⇥']] : [['debut', '⇤ côté pignon G'], ['centre', '⇔ centré'], ['fin', 'côté pignon D ⇥']]).map(o => '<button data-al="' + o[0] + '"' + (a.align === o[0] ? ' class="on"' : '') + ' title="' + (a.align === o[0] ? 'placement gardé si la maison change de taille — taper une distance à la main le libère' : 'place le volume puis ajuste en mètres si besoin') + '">' + o[1] + '</button>').join('') + '</div></div>' : '') +
        fld('he', 'H. égout (m)', a.he) + fld('hf', (a.toit === '1pan' ? 'H. haute (m)' : 'H. faîtage (m)'), a.hf, a.toit === '1pan' ? 'hauteur du haut de la pente, contre la maison' : '') + fld('D', 'Débord (m)', a.D != null && a.D !== '' ? a.D : M.D, 'débord du toit de CE volume (indépendant de la maison)') +
        '<label>Toit<select data-n="toit">' + opt(ROOFS, a.toit || '2pans') + '</select></label>' + (a.toit === '1pan' && at !== 'libre' ? '<label>Pente<span class="pg-mut pg-pente">vers l’extérieur</span></label>' : '<label>Faîtage<select data-n="faitage">' + opt(RIDGE, a.faitage || 'x') + '</select></label>') +
        '<label class="pg-ck pg-span" title="le toit de la maison continue au-dessus du volume (jusqu’à son faîtage) ; son pignon reste devant"><input type="checkbox" data-n="sousToit"' + (a.sousToit ? ' checked' : '') + '> toit de la maison prolongé au-dessus</label></div></div>';
    };
    const menuRow = (m, i) => '<tr class="pg-mc" data-i="' + i + '"><td class="pg-ref">' + esc(m.ref || ('M' + (i + 1))) + '</td><td><select data-m="type">' + opt(Object.keys(FAC_TYPES).map(t => [t, FAC_TYPES[t]]), m.type) + '</select></td>' + (ET.length && +M.hm > 0 ? '<td>' + (m.type === 'garage' ? '<span class="pg-mut">RDC</span>' : '<select data-m="niv" class="pg-niv' + (+m.niv > 0 ? ' up' : '') + '">' + opt(NIVS, String(Math.min(+m.niv || 0, ET.length))) + '</select>') + '</td>' : '') +
      '<td><input type="number" step="0.05" data-m="w" value="' + m.w + '"></td><td>' + ((m.type === 'pf' || m.type === 'porte') && +M.hm > 0 ? (m.allLibre ? '<span class="pg-al"><input type="number" step="0.05" data-m="h" value="' + m.h + '" title="hauteur réglée à la main"><button data-a="realign" title="Monter jusqu’à la ligne des menuiseries">⤒</button></span>' : '<span class="pg-al on" title="monte jusqu’à la ligne des menuiseries (' + M.hm + ' m) — taper une hauteur la libère"><input type="number" step="0.05" data-m="h" value="' + m.h + '">📏</span>') : '<input type="number" step="0.05" data-m="h" value="' + m.h + '">') + '</td>' +
      '<td>' + (m.type === 'fenetre' || m.type === 'pf' ? '<select data-m="vt">' + opt(VT, m.vt == null ? '' : String(m.vt)) + '</select>' : '<span class="pg-mut">1</span>') + '</td><td>' + (m.type === 'fenetre' && +M.hm > 0 ? (m.allLibre ? '<span class="pg-al"><input type="number" step="0.05" data-m="all" value="' + m.all + '" title="allège réglée à la main"><button data-a="realign" title="Reposer sous la ligne des menuiseries">⤒</button></span>' : '<span class="pg-al on" title="alignée sous la ligne des menuiseries (' + M.hm + ' m) — taper une allège la libère"><input type="number" step="0.05" data-m="all" value="' + m.all + '">📏</span>') : '<input type="number" step="0.05" data-m="all" value="' + ((m.type === 'pf' || m.type === 'porte') && +M.hm > 0 && !m.allLibre ? Math.round(((HL[Math.min(+m.niv || 0, HL.length - 1)] || 0) - +M.hm) * 100) / 100 : m.all) + '">') + '</td>' +
      '<td><input type="number" step="0.05" data-m="x" value="' + (m.x === '' || m.x == null ? '' : m.x) + '" placeholder="auto"></td>' +
      '<td><select data-m="vol">' + opt(VOL, m.vol) + '</select></td><td><select data-m="volA">' + opt(VOL, m.volA || m.vol) + '</select></td>' +
      '<td class="pg-lib" data-mlib="' + vk + '|' + i + '"></td><td><button data-a="delm" title="Retirer">✕</button></td></tr>';
    const [nl, nr] = NEI[vk];
    const vols = [{ key: 'm', nom: 'Maison (corps principal)', ite: true }].concat(A.map((a, i) => ({ key: 'a' + i, nom: a.nom || ('Volume ' + (i + 2)), ite: a.ite !== false })));
    // faces CONCERNÉES par les travaux (ITE ou enduit sur au moins un volume) : seules elles sont cotées sur le plan masse ; aucune = toutes
    const SIDES = (() => { const o = {}; PG_VIEWS.forEach(([k]) => { o[k] = vols.some(b => !!finOf(G0.vues[k], b)); }); return PG_VIEWS.some(([k]) => o[k]) ? o : null; })();
    const ET = Array.isArray(M.etages) ? M.etages : (M.etages = []), HL = [+M.hm || 0]; ET.forEach(d => HL.push(Math.round((HL[HL.length - 1] + (+d || 0)) * 100) / 100));
    const fm2 = v => (Math.round((+v || 0) * 100) / 100).toFixed(2).replace('.', ',');
    const NIVS = HL.map((h, n) => [String(n), n ? 'Étage ' + n : 'RDC']);
    const cmTxt = v => String(Math.round((+v || 0) * 1000) / 10).replace('.', ',') + ' cm';
    const finTxt = F => F === 'ite' ? 'ITE → trait bleu à ' + cmTxt(M.ite) : F === 'd3' ? 'enduit D3 → trait vert à ' + cmTxt(M.d3) : 'sans finition → pas de trait';
    host.innerHTML =
      '<div class="pg-head"><b>🏗 Création de plans</b><span class="pg-sub">tout se dessine en direct dans le tableau « DPC04 - PLANS FACADES » (rangée AVANT + rangée APRÈS)</span><span style="flex:1"></span>' +
      (bridge.importRep ? '<button data-a="rep" title="Reprendre les cotes, menuiseries et l’ITE du repérage travaux du dossier QLYGO (remplace les largeurs, menuiseries et ITE ; garde les extensions)">📥 Repérage travaux</button>' : '') +
      (bridge.open3d ? '<button data-a="open3d" title="La maison en 3D, dans une fenêtre à côté (suit en direct)">🧊 Vue 3D</button>' : '') + '<button data-a="see" title="Centrer la vue de l’éditeur sur les façades">🎯 Voir les plans</button>' + (bridge.detach ? '<button data-a="detach" title="Ouvrir dans une fenêtre séparée (2e écran)">↗ Fenêtre séparée</button>' : '') + '<button data-a="x" title="Fermer">✕</button></div>' +
      '<div class="pg-tabs">' + PG_VIEWS.map(([k, n]) => '<button data-tab="' + k + '" class="' + (k === vk ? 'on' : '') + '">' + n + (G0.vues[k].mirror && !G0.vues[OPP[k]].mirror ? ' <small>⇄</small>' : '') + '</button>').join('') +
      '<span style="flex:1"></span><button data-a="mir" class="pg-mirb' + (mir ? ' on' : '') + '" title="Cette vue reprend en MIROIR les extensions de ' + esc(vName(op)) + ' (menuiseries et ITE restent propres à chaque vue). Re-clic = annuler.">⇄ Miroir de ' + vName(op) + (mir ? ' ✓' : '') + '</button></div>' +
      '<div class="pg-scroll">' +
      (G0.rep && (G0.rep.notes || []).length ? '<details class="pg-rep"' + (G0.rep.open === false ? '' : ' open') + '><summary>📥 Repris du repérage travaux du dossier ' + esc(G0.rep.numero) + ' — à vérifier</summary><ul>' + G0.rep.notes.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul></details>' : '') +
      '<div class="pg-top">' +
      '<section class="pg-s pg-c-maison"><h3>🏠 Maison <small>corps principal · commun aux 4 vues</small></h3><div class="pg-cols">' +
      '<div class="pg-col"><h4>Dimensions</h4>' + num('L', 'Longueur (face avant)') + num('P', 'Profondeur (pignons)') + '</div>' +
      '<div class="pg-col"><h4>Hauteurs</h4>' + (M.toit === '1pan' ? hts1() : num('He', 'À l’égout', 'du sol au dessous de la gouttière') + num('Hf', 'Au faîtage', 'du sol au sommet du toit')) + num('Hs', 'Soubassement', 'hauteur AJOUTÉE SOUS la maison (sous-sol, garage…) ; égout et faîtage restent mesurés depuis le niveau 0 ; 0 = aucun') + '</div>' +
      '<div class="pg-col"><h4>Toiture</h4><label class="pg-f"><span>Toit</span><div><select data-mk="toit">' + opt(ROOFS, M.toit) + '</select></div></label>' +
      (M.toit === '1pan' ? '<label class="pg-f"><span>Sens de la pente</span><div><select data-mk="faitage">' + opt(RIDGE1, M.faitage) + '</select></div></label>' : '<label class="pg-f"><span>Faîtage</span><div><select data-mk="faitage">' + opt(RIDGE, M.faitage) + '</select></div></label>') + num('D', 'Débord de toit', 'le même tout autour : gouttières ET rives des pignons') + num('T', 'Gouttière', 'bande plate sous le toit') + '</div>' +
      '</div></section>' +
      '<section class="pg-s pg-c-masse"><h3>📐 Plan masse <small>vu de dessus · face avant en bas · les cotes suivent ce que tu tapes</small></h3>' +
      '<div class="pg-skw">' + sketch(M, A, SIDES, G0.vol.poly) + '</div><div class="pg-vbtn">' + (bridge.masse ? '<button data-a="masse" class="pg-add" title="Clique la maison sur le plan masse (garage compris), puis le bord de la face avant : les volumes sont mesurés automatiquement">📐 Lire le plan masse</button>' : '') + (bridge.masseCad ? '<button data-a="masseCad" class="pg-add" title="Reprend le bâtiment JAUNE du cadastre (parcelle du projet) et choisit la face avant d’après les cotes du repérage">🗺 Plan masse du cadastre</button>' : '') + '<button data-a="addn" class="pg-add">＋ Volume accolé (garage, véranda…)</button></div>' +
      '<div class="pg-note">' + (G0.vol.src ? 'Lu sur le ' + esc(G0.vol.src) + ' — vérifie les hauteurs. ' : '') + (G0.vol.poly ? 'Jaune = vrai contour du plan masse, pointillés = volumes dessinés · <b>clic sur un mur du croquis = c’est la FACE AVANT</b>. ' : '') + 'Bord bleu = isolé, orange = non isolé. ' + (SIDES && PG_VIEWS.some(([k]) => !SIDES[k]) ? 'Cotes : seulement les faces avec travaux (' + PG_VIEWS.filter(([k]) => SIDES[k]).map(x => x[1]).join(', ') + ').' : 'Cotes de tous les côtés.') + '</div>' +
      (G0.rep && G0.rep.map ? '<div class="pg-ctl"><b>📏 Contrôle des cotes du repérage</b>' + checkRep(G0).map(c => '<div class="' + (c.ok ? 'ok' : 'ko') + '">' + (c.ok ? '✓ ' : '⚠ ') + esc(c.t) + '</div>').join('') + '</div>' : '') +
      '</section></div>' +
      (A.length ? '<section class="pg-s pg-c-masse"><h3>🧱 Volumes accolés <small>garage, véranda, aile… — il n’y en a pas toujours ; chacun apparaît sur toutes les vues</small></h3><div class="pg-cards">' + A.map(annCard).join('') + '</div></section>' : '') +
      '<section class="pg-s pg-c-menu"><h3>🪟 Menuiseries — ' + vName(vk) + ' <small>survole une ligne pour voir la menuiserie de la bibliothèque · Position = depuis le bord GAUCHE de toute la façade (vide = réparti) · une porte de garage se pose sur le garage · sur le plan : glisser la menuiserie = gauche / droite, Maj = haut / bas</small></h3>' +
      '<div class="pg-fields pg-hm"><label class="pg-f" title="grand trait blanc (non imprimé) à cette hauteur depuis le niveau 0 : toutes les fenêtres du rez-de-chaussée viennent se poser dessous (même hauteur de linteau), portes et portes-fenêtres montent jusqu’à lui. Par défaut = hauteur de la porte d’entrée. Commun aux 4 vues."><span>📏 Ligne des menuiseries — RDC <i>ⓘ</i></span><div><input type="number" step="0.05" min="0" data-mk="hm" value="' + (M.hm == null ? '' : M.hm) + '"><em>m</em></div></label><span class="pg-mut">📏 = menuiserie sur la ligne de son niveau · ⤒ = l’y remettre · 0 = pas de ligne</span></div>' +
      (+M.hm > 0 ? '<div class="pg-ets">' + ET.map((d, i) => '<label class="pg-f pg-et" title="hauteur AJOUTÉE à la ligne du niveau du dessous (hauteur d’un étage, souvent 2,70 à 3 m)"><span>📏 Étage ' + (i + 1) + ' : ligne du dessous +</span><div><input type="number" step="0.05" min="0" data-et="' + i + '" value="' + d + '"><em>m</em></div><b class="pg-etl">→ ligne à ' + fm2(HL[i + 1]) + ' m</b><button data-a="delet" data-k="' + i + '" title="Retirer cet étage (ses menuiseries reviennent au niveau du dessous)">✕</button></label>').join('') +
        '<button data-a="addet" class="pg-add" title="Ajoute un 2e trait blanc (ligne du dessous + 2,80 m, modifiable) : chaque menuiserie se règle au RDC ou à l’étage">＋ Ajouter un étage</button></div>' : '') +
      '<table class="pg-tab"><thead><tr><th>Réf.</th><th>Type</th>' + (ET.length && +M.hm > 0 ? '<th title="sur quelle ligne blanche se cale la menuiserie">Niveau</th>' : '') + '<th>Largeur (m)</th><th>Hauteur (m)</th><th title="nombre de vantaux (auto = le plus proche en taille dans la bibliothèque)">Vantaux</th><th title="depuis le niveau 0 (négatif = dans le soubassement)">Allège (m)</th><th>Position (m)</th><th>Volet avant</th><th>Volet après</th><th>Bibliothèque</th><th></th></tr></thead><tbody>' +
      V.menus.map(menuRow).join('') + '</tbody></table>' +
      '<div class="pg-addrow">' + Object.keys(FAC_TYPES).map(t => '<button data-a="addm" data-t="' + t + '" class="pg-add">＋ ' + FAC_TYPES[t] + '</button>').join('') + '</div></section>' +
      '<section class="pg-s pg-c-ext"><h3>➕ Extension (garage, véranda…) — ' + vName(vk) + ' <small>elle devient un VOLUME de la maison : elle apparaît sur TOUTES les vues (de face sur le pignon où elle est collée), en miroir derrière, en 3D et sur le plan masse</small></h3>' +
      '<div class="pg-vbtn pg-extb"><button data-a="addx" data-s="g" class="pg-add">＋ Extension collée à GAUCHE (vue de cette face)</button><button data-a="addx" data-s="d" class="pg-add">＋ Extension collée à DROITE (vue de cette face)</button></div>' +
      (mir ? (G0.vues[op].ext.length ? '<div class="pg-note">⇄ Miroir de ' + vName(op) + ' : ' + G0.vues[op].ext.length + ' ancienne(s) extension(s) dessinée(s) seulement sur les faces — passe sur ' + vName(op) + ' pour les convertir en volume.</div>' : '')
        : (V.ext.length ? '<div class="pg-note pg-warn">Ancienne(s) extension(s) dessinée(s) SEULEMENT sur cette face : « → en faire un volume » pour qu’elle(s) apparaisse(nt) aussi sur les autres vues.</div><div class="pg-cards">' + V.ext.map(extCard).join('') + '</div>' : '')) + '</section>' +
      '<section class="pg-s pg-c-ite"><h3>🟦 Isolation (ITE) — rangée APRÈS <small>calque X - ISOLANT · trait du bas au rail de départ (coupé aux menuiseries) · aux angles, trait décalé de l’épaisseur de la face VOISINE · rien sur le toit</small></h3>' +
      '<div class="pg-fields">' + num('ite', 'Épaisseur d’ITE (toutes les vues)') + num('rail', 'Hauteur du rail de départ', 'du sol au rail (bas de l’isolant et de l’enduit)') + '</div>' +
      '<label class="pg-chk"><input type="checkbox" data-ite="1"' + (V.ite ? ' checked' : '') + '> ITE sur ' + vName(vk) + (mir ? ' <small>(propre à cette vue, même en miroir)</small>' : '') + '</label>' +
      '<div class="pg-note">Angles de la maison — à gauche : ' + vName(nl) + ' (' + finTxt(finOf(G0.vues[nl], vols[0])) + ') · à droite : ' + vName(nr) + ' (' + finTxt(finOf(G0.vues[nr], vols[0])) + ')</div></section>' +
      '<section class="pg-s pg-c-d3"><h3>🟩 Enduit simple (D3) — rangée APRÈS <small>calque X - D3 · même mécanique que l’ITE (trait du bas au rail, traits d’angle), seule l’épaisseur change · là où un trait vert et un trait bleu se superposent, le vert l’emporte</small></h3>' +
      '<div class="pg-fields"><label class="pg-f" title="enduit simple (calque D3, vert) : 1 cm par défaut"><span>Épaisseur enduit simple D3 <i>ⓘ</i></span><div><input type="number" step="0.005" min="0" data-mk="d3" value="' + M.d3 + '"><em>m</em></div></label></div>' +
      '<div class="pg-fins"><b>Finition de chaque volume sur ' + vName(vk) + ' (ITE bleu / enduit vert)</b>' + vols.map(b => '<label class="pg-f"><span>' + esc(b.nom) + '</span><div><select data-fin="' + b.key + '">' + opt(FINS, finOf(V, b) || 'non') + '</select></div></label>').join('') + '</div>' +
      '<div class="pg-note">Les zones D3 du repérage travaux choisissent « Enduit simple » toutes seules.</div>' +
      '</section></div>';
    const q = sel => host.querySelectorAll(sel), on = (sel, fn) => q(sel).forEach(el => el.onclick = () => fn(el));
    const chg = re => { if (re) { const sc = host.querySelector('.pg-scroll'), top = sc ? sc.scrollTop : 0; render(host, bridge); const sc2 = host.querySelector('.pg-scroll'); if (sc2) sc2.scrollTop = top; } bridge.change(); };
    on('[data-a="x"]', () => bridge.close());
    on('[data-a="see"]', () => bridge.focus());
    on('[data-a="rep"]', el => {   // 2 clics si la page contient déjà des données (pas de boîte native : bloquée dans l'application)
      const busy = PG_VIEWS.some(([k]) => G0.vues[k].menus.length) || G0.rep;
      if (busy && !el.dataset.armed) { el.dataset.armed = '1'; const t0 = el.textContent; el.textContent = '⚠ Re-cliquer : remplace largeurs, menuiseries, ITE'; el.classList.add('pg-warn'); setTimeout(() => { if (el.isConnected) { delete el.dataset.armed; el.textContent = t0; el.classList.remove('pg-warn'); } }, 4000); return; }
      bridge.importRep && bridge.importRep();
    });
    q('details.pg-rep').forEach(d => d.addEventListener('toggle', () => { if (G0.rep) G0.rep.open = d.open; }));
    on('[data-a="masse"]', () => bridge.masse && bridge.masse());
    on('[data-a="masseCad"]', () => bridge.masseCad && bridge.masseCad());
    const bindSk = () => q('.pg-ske').forEach(el => el.onclick = () => { const [pi, i] = el.dataset.pe.split('|').map(Number); bridge.masseFront && bridge.masseFront(pi, i); });
    bindSk();
    on('[data-a="addn"]', () => { G0.vol.manual = true; const L = +M.L || 10, right = A.some(a => a.attach === 'g'); A.push({ nom: 'Garage', attach: right ? 'd' : 'g', x: right ? L : -3, y: 0, w: 3, d: Math.min(6, +M.P || 6), he: 2.5, hf: 3.5, toit: '2pans', faitage: 'y', ite: false, sousToit: M.faitage !== 'y' }); chg(true); });
    // nouvelle extension = VOLUME collé du côté choisi (gauche / droite de la vue regardée)
    const S2A = { avant: { g: 'g', d: 'd' }, arriere: { g: 'd', d: 'g' }, 'pignon-g': { g: 'ar', d: 'av' }, 'pignon-d': { g: 'av', d: 'ar' } }, FRONT = { avant: 'av', arriere: 'ar', 'pignon-g': 'g', 'pignon-d': 'd' };
    const place = a => { const r = v => Math.round(v * 100) / 100, f = a.align === 'debut' ? 0 : a.align === 'centre' ? 0.5 : a.align === 'fin' ? 1 : null; if (a.attach === 'g') a.x = r(-a.w); else if (a.attach === 'd') a.x = r(+M.L); else if (a.attach === 'av') a.y = r(-a.d); else if (a.attach === 'ar') a.y = r(+M.P);
      if (f != null && (a.attach === 'g' || a.attach === 'd')) a.y = r(((+M.P || 0) - a.d) * f); else if (f != null && (a.attach === 'av' || a.attach === 'ar')) a.x = r(((+M.L || 0) - a.w) * f); return a; };
    const newVol = (at, o) => { const side = at === 'g' || at === 'd'; A.push(place(Object.assign({ nom: 'Garage', nature: 'garage', attach: at, x: 0, y: 0, w: 3, d: side ? Math.min(6, +M.P || 6) : 3, he: 2.5, hf: 3.2, toit: '1pan', faitage: side ? 'y' : 'x', ite: false, sousToit: false, D: 0.3, align: 'debut' }, o || {}))); G0.vol.manual = true; };
    on('[data-a="addx"]', el => { newVol(S2A[vk][el.dataset.s]); chg(true); const c = host.querySelectorAll('.pg-vcard'); if (c.length) c[c.length - 1].scrollIntoView({ block: 'center' }); });
    on('[data-a="ext2vol"]', el => {   // ancienne extension dessinée sur une seule face -> volume (toutes les vues)
      const x = V.ext[+el.closest('[data-e]').dataset.e]; if (!x) return; const pgn = vk.indexOf('pignon') === 0, w = Math.max(0.3, +x.w || 3), he = +x.he || 2.5, hf = Math.max(he, +x.hh || he + 0.7);
      const along = r => (pgn ? (r ? 'x' : 'y') : (r ? 'y' : 'x'));   // faîtage parallèle (r=0) ou perpendiculaire (r=1) à cette face
      if ((x.kind || 'cote') === 'aile') {
        const at = FRONT[vk], o = { nom: 'Aile', nature: 'aile', toit: '2pans', faitage: along(x.forme === 'facade' ? 0 : 1), he, hf, ite: true, D: +M.D || 0.3, align: '' }, p0 = +x.x || 0;
        if (vk === 'avant') Object.assign(o, { x: p0, w, d: 3 }); else if (vk === 'arriere') Object.assign(o, { x: (+M.L || 0) - p0 - w, w, d: 3 }); else if (vk === 'pignon-g') Object.assign(o, { y: (+M.P || 0) - p0 - w, d: w, w: 3 }); else Object.assign(o, { y: p0, d: w, w: 3 });
        newVol(at, o);
      } else {
        const at = S2A[vk][x.cote === 'g' ? 'g' : 'd'], side = at === 'g' || at === 'd', nat = x.type || 'extension', NM = { garage: 'Garage', veranda: 'Véranda', extension: 'Extension' };
        const o = { nom: NM[nat] || 'Extension', nature: nat, he, hf, toit: x.toit === '1pan' ? '1pan' : x.toit === 'plat' ? 'plat' : '2pans', faitage: along(x.toit === 'pignon' ? 1 : 0), ite: nat !== 'garage' && nat !== 'veranda', D: x.toit === 'plat' ? 0.1 : 0.3 };
        if (side) Object.assign(o, { w, d: Math.min(6, +M.P || 6) }); else Object.assign(o, { d: w, w: 3 });   // la largeur vue sur cette face
        newVol(at, o);
      }
      V.ext.splice(V.ext.indexOf(x), 1); chg(true);
    });
    q('[data-al]').forEach(el => el.onclick = () => { const a = A[+el.closest('[data-ni]').dataset.ni]; if (!a) return; a.align = el.dataset.al; place(a); G0.vol.manual = true; chg(true); });
    on('[data-a="deln"]', el => { G0.vol.manual = true; A.splice(+el.closest('[data-ni]').dataset.ni, 1); chg(true); });
    q('[data-n]').forEach(el => { const i = +el.closest('[data-ni]').dataset.ni, k = el.dataset.n; const upd = () => { const a = A[i]; G0.vol.manual = true; if (k === 'x' || k === 'y' || k === 'av') delete a.align; if (k === 'ite' || k === 'sousToit') { a[k] = el.checked; chg(true); return; }
        if (k === 'nature') { const was = a.nature, lbl = n => (NATS.find(x => x[0] === n) || [, ''])[1]; a.nature = el.value;
          if (!a.nom || /^Volume|^Garage \/ annexe|^Aile \d/.test(a.nom) || (was && a.nom === lbl(was))) a.nom = a.nature ? lbl(a.nature) : a.nom;
          if (a.nature === 'perron') Object.assign(a, { he: 0.6, hf: 0.6, toit: 'plat', ite: false, sousToit: false }); else if (['garage', 'veranda', 'abri', 'appentis'].includes(a.nature)) a.ite = false;
          chg(true); return; }
        if (k === 'attach') { a.attach = el.value; if (a.attach === 'g' || a.attach === 'd') { a.y = 0; a.x = a.attach === 'g' ? -a.w : +M.L || 0; } else if (a.attach === 'av' || a.attach === 'ar') { a.x = 0; a.y = a.attach === 'av' ? -a.d : +M.P || 0; } chg(true); return; }
        const v = isNaN(val(el)) ? 0 : val(el);
        if (k === 'nom' || k === 'toit' || k === 'faitage') a[k] = el.value; else if (k === 'av') a.y = -v; else a[k] = v;
        if (k === 'w' && a.attach === 'g') a.x = -v; if (k === 'd' && a.attach === 'av') a.y = -v;
        if (k !== 'nom' && host.querySelector('.pg-skw')) { host.querySelector('.pg-skw').innerHTML = sketch(M, A, SIDES, G0.vol.poly); bindSk(); }
        chg(k === 'toit' || k === 'faitage'); }; el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', upd); if (el.type !== 'checkbox') el.addEventListener('change', () => { upd(); chg(true); }); });
    on('[data-a="detach"]', () => bridge.detach && bridge.detach());
    on('[data-a="open3d"]', () => bridge.open3d && bridge.open3d());
    on('[data-tab]', el => { curView = el.dataset.tab; try { localStorage.setItem('qlygocad.plansView', curView); } catch (e) { } render(host, bridge); });
    on('[data-a="mir"]', () => { V.mirror = !mir; if (V.mirror) G0.vues[op].mirror = false; chg(true); });
    on('[data-a="addm"]', el => { V.menus.push(row(el.dataset.t || 'fenetre')); chg(true); });
    on('[data-a="delm"]', el => { V.menus.splice(+el.closest('[data-i]').dataset.i, 1); chg(true); });
    on('[data-a="addet"]', () => { ET.push(2.8); const L1 = HL[HL.length - 1] + 2.8; PG_VIEWS.forEach(([k]) => G0.vues[k].menus.forEach(m => { if (m.type === 'fenetre' && m.allLibre && (+m.all || 0) + (+m.h || 0) > HL[HL.length - 1] + 1.2) { m.niv = ET.length; delete m.allLibre; } })); chg(true); });
    on('[data-a="delet"]', el => { const k = +el.dataset.k; ET.splice(k, 1); PG_VIEWS.forEach(([v]) => G0.vues[v].menus.forEach(m => { if (+m.niv > k) m.niv = +m.niv - 1; })); chg(true); });
    q('[data-et]').forEach(el => { const k = +el.dataset.et; el.addEventListener('input', () => { ET[k] = val(el) || 0; chg(false); }); el.addEventListener('change', () => { ET[k] = val(el) || 0; chg(true); }); });
    on('[data-a="realign"]', el => { const m = V.menus[+el.closest('[data-i]').dataset.i]; if (m) delete m.allLibre; chg(true); });
    on('[data-a="adde"]', () => { V.ext.push({ kind: 'cote', type: 'garage', cote: 'd', x: 0, w: 3, he: 2.5, hh: 3.2, toit: 'tuiles', forme: 'pignon' }); chg(true); });
    on('[data-a="dele"]', el => { V.ext.splice(+el.closest('[data-e]').dataset.e, 1); chg(true); });
    const val = el => parseFloat(String(el.value).replace(',', '.'));
    const skUpd = () => { const w = host.querySelector('.pg-skw'); if (w) { w.innerHTML = sketch(M, A, SIDES, G0.vol.poly); bindSk(); } };
    q('[data-h1]').forEach(el => { const upd = re => { const v = {}; q('[data-h1]').forEach(e2 => { v[e2.dataset.h1] = val(e2) || 0; }); const [a, b] = Object.keys(v); if (!b) return;
      M.He = Math.min(v[a], v[b]); M.Hf = Math.max(v[a], v[b]); if (Math.abs(v[a] - v[b]) > 0.001) M.bas1 = v[a] < v[b] ? a : b; chg(re); };
      el.addEventListener('input', () => upd(false)); el.addEventListener('change', () => upd(true)); });
    q('[data-mk]').forEach(el => { const upd = () => { const k = el.dataset.mk; M[k] = k === 'toit' || k === 'faitage' ? el.value : (val(el) || 0); if ((k === 'toit' || k === 'faitage') && M.toit === '1pan') apply1pan(M); if (k === 'L' || k === 'P') { A.forEach(a => { if (a.attach === 'd') a.x = Math.round((+M.L || 0) * 100) / 100; else if (a.attach === 'ar') a.y = Math.round((+M.P || 0) * 100) / 100; }); skUpd(); } chg(k === 'toit' || k === 'faitage'); }; el.addEventListener('input', upd); el.addEventListener('change', () => { upd(); const k = el.dataset.mk; if (k === 'L' || k === 'P' || k === 'd3' || k === 'ite' || k === 'hm') chg(true); }); });
    q('[data-ite]').forEach(el => el.addEventListener('change', () => { V.ite = el.checked; chg(true); }));
    q('[data-fin]').forEach(el => el.addEventListener('change', () => { const key = el.dataset.fin; V.fin = V.fin || {}; V.fin[key] = el.value; V.finRep = (V.finRep || []).filter(k2 => k2 !== key); chg(true); }));
    q('[data-m]').forEach(el => { const i = +el.closest('[data-i]').dataset.i, k = el.dataset.m; const upd = () => { const m = V.menus[i]; if (k === 'type') { m.type = el.value; Object.assign(m, FAC_MDEF[m.type]); chg(true); return; } else if (k === 'niv') { m.niv = +el.value || 0; chg(true); return; } else if (k === 'vol' || k === 'volA') m[k] = el.value; else if (k === 'vt') m.vt = el.value === '' ? '' : +el.value; else if (k === 'x') m.x = el.value === '' ? '' : val(el); else { m[k] = val(el) || 0; if (((k === 'all' && m.type === 'fenetre') || (k === 'h' && (m.type === 'pf' || m.type === 'porte'))) && !m.allLibre && el.matches(':focus')) { m.allLibre = true; chg(false); return; } } chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    q('[data-x]').forEach(el => { const i = +el.closest('[data-e]').dataset.e, k = el.dataset.x; const upd = () => { const x = V.ext[i]; if (k === 'kind') { const [kd, t] = el.value.split(':'); x.kind = kd; if (kd === 'aile') { x.forme = t; if (!(x.hh > x.he)) x.hh = x.he + 2; } else x.type = t; chg(true); return; } x[k] = (k === 'cote' || k === 'toit') ? el.value : (val(el) || 0); chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    q('.pg-mc').forEach(c => { c.addEventListener('mouseenter', ev => { showPreview(bridge, c, V.menus[+c.dataset.i], ev.clientX); bridge.hl && bridge.hl(vk, +c.dataset.i); }); c.addEventListener('mouseleave', () => { hidePreview(); bridge.hl && bridge.hl(null); }); });
    q('input,select').forEach(el => el.addEventListener('keydown', e => e.stopPropagation()));
    refreshNotes(host, bridge);
  }
  function hot(host, v, i) {   // menuiserie survolée sur le plan -> sa ligne du tableau en surbrillance
    if (!host) return; host.querySelectorAll('.pg-mc.pg-hot').forEach(r => r.classList.remove('pg-hot'));
    if (v == null || v !== curView) return; const r = host.querySelector('.pg-mc[data-i="' + i + '"]'); if (r) { r.classList.add('pg-hot'); if (r.scrollIntoViewIfNeeded) r.scrollIntoViewIfNeeded(false); }
  }
  root.QCAD_PLANS_UI = { hot, render, apply1pan, low1, refreshNotes, defaults, row, PG_VIEWS, FAC_TYPES, FAC_MDEF, OPP, NEI, boxesOf, facesOf, runMatch, checkRep, visible };
})(typeof window !== 'undefined' ? window : globalThis);
