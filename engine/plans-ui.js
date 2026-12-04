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
  const ROOFS = [['2pans', '2 pans'], ['4pans', '4 pans (croupe)'], ['1pan', '1 pan (monopente)'], ['plat', 'Toit plat (acrotère)']];
  const RIDGE = [['x', 'parallèle à la face avant'], ['y', 'vers l’arrière (pignon sur la face avant)']];
  // ---- géométrie commune (m) : volumes vus de chaque façade + correspondance avec une cote du repérage ----
  function boxesOf(M, A) { return [{ x: 0, y: 0, w: +M.L || 0, d: +M.P || 0, main: true, nom: 'Maison' }].concat((A || []).filter(a => +a.w > 0 && +a.d > 0).map((a, i) => ({ x: +a.x || 0, y: +a.y || 0, w: +a.w, d: +a.d, nom: a.nom || ('Volume ' + (i + 2)) }))); }
  function facesOf(B, vk) {   // faces vues depuis la façade vk : u de gauche à droite (0 = bord gauche de toute la façade), dep = recul
    const X0 = Math.min(...B.map(b => b.x)), X1 = Math.max(...B.map(b => b.x + b.w)), Y0 = Math.min(...B.map(b => b.y)), Y1 = Math.max(...B.map(b => b.y + b.d));
    const F = B.map(b => vk === 'avant' ? { u0: b.x, w: b.w, dep: b.y - Y0, b } : vk === 'arriere' ? { u0: X1 - b.x - b.w, w: b.w, dep: Y1 - b.y - b.d, b } : vk === 'pignon-g' ? { u0: Y1 - b.y - b.d, w: b.d, dep: b.x - X0, b } : { u0: b.y - Y0, w: b.d, dep: X1 - b.x - b.w, b });
    const sh = Math.min(...F.map(f => f.u0)); F.forEach(f => { f.u0 -= sh; f.u1 = f.u0 + f.w; });
    return F.sort((a, b) => a.u0 - b.u0);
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
  function sketch(M, A) {
    const B = [{ x: 0, y: 0, w: +M.L || 0, d: +M.P || 0, nom: 'Maison', ite: true }].concat(A.filter(a => +a.w > 0 && +a.d > 0).map((a, i) => ({ x: +a.x || 0, y: +a.y || 0, w: +a.w, d: +a.d, nom: a.nom || ('Volume ' + (i + 2)), ite: a.ite !== false })));
    const X0 = Math.min(...B.map(b => b.x)), X1 = Math.max(...B.map(b => b.x + b.w)), Y0 = Math.min(...B.map(b => b.y)), Y1 = Math.max(...B.map(b => b.y + b.d));
    const W = 300, H = 170, pad = 22, sc = Math.min((W - 2 * pad) / Math.max(1, X1 - X0), (H - 2 * pad) / Math.max(1, Y1 - Y0)), ox = (W - (X1 - X0) * sc) / 2, oy = (H - (Y1 - Y0) * sc) / 2;
    const f = v => (Math.round(v * 100) / 100).toString().replace('.', ',');
    const r = B.map((b, i) => { const x = ox + (b.x - X0) * sc, y = oy + (Y1 - b.y - b.d) * sc, w = b.w * sc, h = b.d * sc;
      return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + (i ? 'rgba(237,160,32,.18)' : 'rgba(237,160,32,.35)') + '" stroke="' + (b.ite ? '#1b5cff' : '#EDA020') + '" stroke-width="1.5"/>' +
        '<text x="' + (x + w / 2) + '" y="' + (y + h / 2) + '" text-anchor="middle" font-size="10" fill="currentColor">' + esc(b.nom) + '</text><text x="' + (x + w / 2) + '" y="' + (y + h / 2 + 12) + '" text-anchor="middle" font-size="9" fill="currentColor" opacity=".7">' + f(b.w) + ' × ' + f(b.d) + '</text>'; }).join('');
    return '<svg class="pg-sk" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '">' + r +
      '<text x="' + W / 2 + '" y="' + (H - 4) + '" text-anchor="middle" font-size="10" font-weight="700" fill="#EDA020">FACE AVANT ' + f(X1 - X0) + ' m</text><text x="4" y="' + H / 2 + '" font-size="9" fill="currentColor" opacity=".7" transform="rotate(-90 8 ' + H / 2 + ')">pignon G ' + f(Y1 - Y0) + '</text>' +
      '<text x="' + (W - 6) + '" y="' + H / 2 + '" font-size="9" fill="currentColor" opacity=".7" text-anchor="end">pignon D</text><text x="' + W / 2 + '" y="11" text-anchor="middle" font-size="9" fill="currentColor" opacity=".7">face arrière</text></svg>';
  }
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const row = (type, x) => Object.assign({ type, x: x == null ? '' : x, vol: 'vierge', volA: 'vierge' }, FAC_MDEF[type]);
  function defaults() {
    const v = () => ({ ite: true, menus: [], ext: [] });
    return { maison: { L: 10, P: 8, He: 2.7, Hf: 6, D: 0.4, T: 0.2, Hs: 0, toit: '2pans', ite: 0.14, d3: 0.01, rail: 0.2 }, vues: { avant: v(), arriere: v(), 'pignon-g': v(), 'pignon-d': v() } };
  }
  let prevBox = null, prevTok = 0;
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
    host.querySelectorAll('[data-mlib]').forEach(el => { const [vk, i] = el.dataset.mlib.split('|'), t = (bridge.notes(vk) || [])[+i]; el.textContent = t ? '→ ' + t : ''; });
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
    const extCard = (x, i) => {
      const kind = (x.kind || 'cote') + ':' + ((x.kind || 'cote') === 'aile' ? (x.forme || 'pignon') : (x.type || 'extension')), aile = (x.kind || 'cote') === 'aile';
      return '<div class="pg-card" data-e="' + i + '"><div class="pg-cr"><select data-x="kind">' + opt(EXT_KINDS, kind) + '</select><button data-a="dele" title="Retirer">✕</button></div>' +
        '<div class="pg-cg">' + (aile ? '<label>Position (m)<input type="number" step="0.05" data-x="x" value="' + (x.x || 0) + '" title="du bord gauche du mur à l’aile (m)"></label>' : '<label>Côté<select data-x="cote">' + opt([['d', 'Droite'], ['g', 'Gauche']], x.cote) + '</select></label>') +
        '<label>Largeur (m)<input type="number" step="0.05" data-x="w" value="' + x.w + '"></label><label>H. égout (m)<input type="number" step="0.05" data-x="he" value="' + x.he + '"></label>' +
        '<label>' + (aile ? 'H. faîtage' : 'H. haute') + ' (m)<input type="number" step="0.05" data-x="hh" value="' + x.hh + '"></label>' +
        (aile ? '' : '<label>Toit<select data-x="toit">' + opt(EXT_ROOFS, x.toit) + '</select></label>') + '</div></div>';
    };
    const r2 = v => Math.round((+v || 0) * 100) / 100;
    const ATT = [['g', 'au côté GAUCHE de la maison'], ['d', 'au côté DROIT de la maison'], ['av', 'DEVANT la maison (face avant)'], ['ar', 'DERRIÈRE la maison (face arrière)'], ['libre', 'position libre (X / Y)']];
    const annCard = (a, i) => {
      const at = a.attach || 'libre', side = at === 'g' || at === 'd', fld = (k, lbl, v, tip) => '<label' + (tip ? ' title="' + esc(tip) + '"' : '') + '>' + lbl + '<input type="number" step="0.05" data-n="' + k + '" value="' + r2(v) + '"></label>';
      return '<div class="pg-card pg-vcard" data-ni="' + i + '"><div class="pg-cr"><input data-n="nom" value="' + esc(a.nom || '') + '" placeholder="Nom (garage, véranda…)"><label class="pg-ck" title="décoché = volume NON isolé (garage…) : trait bleu vertical à la jonction"><input type="checkbox" data-n="ite"' + (a.ite !== false ? ' checked' : '') + '> isolé (ITE)</label><button data-a="deln" title="Retirer">✕</button></div>' +
        '<div class="pg-cg"><label class="pg-span">Collé<select data-n="attach">' + opt(ATT, at) + '</select></label>' +
        fld('w', side ? 'Largeur (le long de la face avant, m)' : at === 'libre' ? 'Largeur (m)' : 'Largeur (m)', a.w) + fld('d', side ? 'Profondeur (vers l’arrière, m)' : at === 'libre' ? 'Profondeur (m)' : 'Avancée / profondeur (m)', a.d) +
        (side ? fld('av', 'Dépasse DEVANT la face avant de (m)', -(+a.y || 0), '0 = au même nu que la face avant ; 1 = 1 m plus en avant ; négatif = en retrait') :
          at === 'av' || at === 'ar' ? fld('x', 'Depuis le bord gauche de la maison (m)', a.x, 'distance entre le bord gauche de la maison et le bord gauche du volume') :
          fld('x', 'X (m)', a.x, 'depuis l’angle avant-gauche de la maison, vers la droite (négatif = à gauche)') + fld('y', 'Y (m)', a.y, 'depuis la face avant de la maison, vers l’arrière (négatif = plus en avant)')) +
        fld('he', 'H. égout (m)', a.he) + fld('hf', 'H. faîtage (m)', a.hf) +
        '<label>Toit<select data-n="toit">' + opt(ROOFS, a.toit || '2pans') + '</select></label><label>Faîtage<select data-n="faitage">' + opt(RIDGE, a.faitage || 'x') + '</select></label>' +
        '<label class="pg-ck pg-span" title="le toit de la maison continue au-dessus du volume (jusqu’à son faîtage) ; son pignon reste devant"><input type="checkbox" data-n="sousToit"' + (a.sousToit ? ' checked' : '') + '> toit de la maison prolongé au-dessus</label></div></div>';
    };
    const menuRow = (m, i) => '<tr class="pg-mc" data-i="' + i + '"><td class="pg-ref">' + esc(m.ref || ('M' + (i + 1))) + '</td><td><select data-m="type">' + opt(Object.keys(FAC_TYPES).map(t => [t, FAC_TYPES[t]]), m.type) + '</select></td>' +
      '<td><input type="number" step="0.05" data-m="w" value="' + m.w + '"></td><td><input type="number" step="0.05" data-m="h" value="' + m.h + '"></td>' +
      '<td>' + (m.type === 'fenetre' || m.type === 'pf' ? '<select data-m="vt">' + opt(VT, m.vt == null ? '' : String(m.vt)) + '</select>' : '<span class="pg-mut">1</span>') + '</td><td>' + (m.type === 'fenetre' && +M.hm > 0 ? (m.allLibre ? '<span class="pg-al"><input type="number" step="0.05" data-m="all" value="' + m.all + '" title="allège réglée à la main"><button data-a="realign" title="Reposer sous la ligne des menuiseries">⤒</button></span>' : '<span class="pg-al on" title="alignée sous la ligne des menuiseries (' + M.hm + ' m) — taper une allège la libère"><input type="number" step="0.05" data-m="all" value="' + m.all + '">📏</span>') : '<input type="number" step="0.05" data-m="all" value="' + m.all + '">') + '</td>' +
      '<td><input type="number" step="0.05" data-m="x" value="' + (m.x === '' || m.x == null ? '' : m.x) + '" placeholder="auto"></td>' +
      '<td><select data-m="vol">' + opt(VOL, m.vol) + '</select></td><td><select data-m="volA">' + opt(VOL, m.volA || m.vol) + '</select></td>' +
      '<td class="pg-lib" data-mlib="' + vk + '|' + i + '"></td><td><button data-a="delm" title="Retirer">✕</button></td></tr>';
    const [nl, nr] = NEI[vk];
    const vols = [{ key: 'm', nom: 'Maison (corps principal)', ite: true }].concat(A.map((a, i) => ({ key: 'a' + i, nom: a.nom || ('Volume ' + (i + 2)), ite: a.ite !== false })));
    const cmTxt = v => String(Math.round((+v || 0) * 1000) / 10).replace('.', ',') + ' cm';
    const finTxt = F => F === 'ite' ? 'ITE → trait bleu à ' + cmTxt(M.ite) : F === 'd3' ? 'enduit D3 → trait vert à ' + cmTxt(M.d3) : 'sans finition → pas de trait';
    host.innerHTML =
      '<div class="pg-head"><b>🏗 Création de plans</b><span class="pg-sub">tout se dessine en direct dans le tableau « DPC04 - PLANS FACADES » (rangée AVANT + rangée APRÈS)</span><span style="flex:1"></span>' +
      (bridge.importRep ? '<button data-a="rep" title="Reprendre les cotes, menuiseries et l’ITE du repérage travaux du dossier QLYGO (remplace les largeurs, menuiseries et ITE ; garde les extensions)">📥 Repérage travaux</button>' : '') +
      '<button data-a="see" title="Centrer la vue de l’éditeur sur les façades">🎯 Voir les plans</button>' + (bridge.detach ? '<button data-a="detach" title="Ouvrir dans une fenêtre séparée (2e écran)">↗ Fenêtre séparée</button>' : '') + '<button data-a="x" title="Fermer">✕</button></div>' +
      '<div class="pg-tabs">' + PG_VIEWS.map(([k, n]) => '<button data-tab="' + k + '" class="' + (k === vk ? 'on' : '') + '">' + n + (G0.vues[k].mirror && !G0.vues[OPP[k]].mirror ? ' <small>⇄</small>' : '') + '</button>').join('') +
      '<span style="flex:1"></span><button data-a="mir" class="pg-mirb' + (mir ? ' on' : '') + '" title="Cette vue reprend en MIROIR les extensions de ' + esc(vName(op)) + ' (menuiseries et ITE restent propres à chaque vue). Re-clic = annuler.">⇄ Miroir de ' + vName(op) + (mir ? ' ✓' : '') + '</button></div>' +
      '<div class="pg-scroll">' +
      (G0.rep && (G0.rep.notes || []).length ? '<details class="pg-rep"' + (G0.rep.open === false ? '' : ' open') + '><summary>📥 Repris du repérage travaux du dossier ' + esc(G0.rep.numero) + ' — à vérifier</summary><ul>' + G0.rep.notes.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul></details>' : '') +
      '<section class="pg-s"><h3>🏠 Maison <small>commun aux 4 vues</small></h3><div class="pg-fields">' +
      num('L', 'Longueur (le long de la face avant)') + num('P', 'Profondeur (pignons)') + num('He', 'Hauteur à l’égout', 'du sol au dessous de la gouttière') + num('Hf', 'Hauteur au faîtage', 'du sol au sommet du toit') +
      num('D', 'Débord de toit') + num('T', 'Hauteur de gouttière', 'bande plate sous le toit') + num('Hs', 'Soubassement (sous le niveau 0)', 'hauteur AJOUTÉE SOUS la maison (sous-sol, garage…) ; égout et faîtage restent mesurés depuis le niveau 0 ; 0 = aucun') +
      '<label class="pg-f"><span>Toit</span><div><select data-mk="toit">' + opt(ROOFS, M.toit) + '</select></div></label>' +
      '<label class="pg-f"><span>Faîtage</span><div><select data-mk="faitage">' + opt(RIDGE, M.faitage) + '</select></div></label>' +
      '</div></section>' +
      '<section class="pg-s"><h3>🧱 Volumes — plan masse <small>la maison telle qu’elle est sur le plan masse : le corps principal + tout ce qui y est accolé (garage, véranda, aile…). Si les cotes des façades ne collent pas entre elles (ex. avant 5 m, arrière 10 m), c’est qu’il manque un de ces volumes. Les 4 vues sont dessinées à partir d’eux.</small></h3>' +
      '<div class="pg-vol">' + sketch(M, A) + '<div class="pg-vbtn">' + (bridge.masse ? '<button data-a="masse" class="pg-add" title="Clique la maison sur le plan masse (garage compris), puis le bord de la face avant : les volumes sont mesurés automatiquement">📐 Lire le plan masse</button>' : '') +
      '<div class="pg-note">Bord bleu = isolé, orange = non isolé. X / Y : depuis l’angle avant-gauche de la maison (Y négatif = plus en avant, ex. garage avancé).' + (G0.vol.src ? ' Lu sur le ' + esc(G0.vol.src) + ' — vérifie les hauteurs.' : '') + '</div></div></div>' +
      (G0.rep && G0.rep.map ? '<div class="pg-ctl"><b>📏 Contrôle des cotes du repérage</b>' + checkRep(G0).map(c => '<div class="' + (c.ok ? 'ok' : 'ko') + '">' + (c.ok ? '✓ ' : '⚠ ') + esc(c.t) + '</div>').join('') + '</div>' : '') +
      '<div class="pg-cards">' + A.map(annCard).join('') + '<button data-a="addn" class="pg-add pg-addc">＋ Ajouter un volume (garage, aile…)</button></div></section>' +
      '<section class="pg-s"><h3>➕ Extensions propres à cette vue — ' + vName(vk) + ' <small>véranda, auvent… vus seulement sur cette face (pour un garage ou une aile, mieux : un volume ci-dessus, il apparaît sur toutes les vues)</small></h3>' +
      (mir ? '<div class="pg-note">⇄ Miroir de ' + vName(op) + ' : mêmes extensions, inversées gauche / droite (' + G0.vues[op].ext.length + '). Décoche « Miroir » pour les régler ici.</div>'
        : '<div class="pg-cards">' + V.ext.map(extCard).join('') + '<button data-a="adde" class="pg-add pg-addc">＋ Ajouter une extension</button></div>') + '</section>' +
      '<section class="pg-s"><h3>🪟 Menuiseries — ' + vName(vk) + ' <small>survole une ligne pour voir la menuiserie de la bibliothèque · Position = depuis le bord GAUCHE de toute la façade (vide = réparti) · une porte de garage se pose sur le garage · sur le plan : glisser la menuiserie = gauche / droite, Maj = haut / bas</small></h3>' +
      '<div class="pg-fields pg-hm"><label class="pg-f" title="grand trait blanc (non imprimé) à cette hauteur depuis le niveau 0 : toutes les fenêtres viennent se poser dessous (même hauteur de linteau). Par défaut = hauteur de la porte d’entrée. Commun aux 4 vues."><span>📏 Ligne des menuiseries (haut des fenêtres) <i>ⓘ</i></span><div><input type="number" step="0.05" min="0" data-mk="hm" value="' + (M.hm == null ? '' : M.hm) + '"><em>m</em></div></label><span class="pg-mut">📏 = fenêtre alignée sur la ligne · ⤒ = la reposer dessus · 0 = pas de ligne</span></div>' +
      '<table class="pg-tab"><thead><tr><th>Réf.</th><th>Type</th><th>Largeur (m)</th><th>Hauteur (m)</th><th title="nombre de vantaux (auto = le plus proche en taille dans la bibliothèque)">Vantaux</th><th title="depuis le niveau 0 (négatif = dans le soubassement)">Allège (m)</th><th>Position (m)</th><th>Volet avant</th><th>Volet après</th><th>Bibliothèque</th><th></th></tr></thead><tbody>' +
      V.menus.map(menuRow).join('') + '</tbody></table>' +
      '<div class="pg-addrow">' + Object.keys(FAC_TYPES).map(t => '<button data-a="addm" data-t="' + t + '" class="pg-add">＋ ' + FAC_TYPES[t] + '</button>').join('') + '</div></section>' +
      '<section class="pg-s"><h3>🟦 Isolation et enduits — rangée APRÈS <small>ITE = calque X - ISOLANT (bleu) · enduit simple = calque X - D3 (vert) · rien sur le toit · aux angles, trait décalé de l’épaisseur de la finition de la face VOISINE ; il s’arrête sous le toit</small></h3>' +
      '<div class="pg-fields">' + num('ite', 'Épaisseur d’ITE (toutes les vues)') + num('rail', 'Hauteur du rail de départ', 'du sol au rail (bas de l’isolant)') +
      '<label class="pg-f" title="enduit simple (calque D3, vert) : 1 cm par défaut"><span>Épaisseur enduit simple D3 <i>ⓘ</i></span><div><input type="number" step="0.005" min="0" data-mk="d3" value="' + M.d3 + '"><em>m</em></div></label></div>' +
      '<label class="pg-chk"><input type="checkbox" data-ite="1"' + (V.ite ? ' checked' : '') + '> ITE sur ' + vName(vk) + (mir ? ' <small>(propre à cette vue, même en miroir)</small>' : '') + '</label>' +
      '<div class="pg-fins"><b>Finition de chaque volume sur ' + vName(vk) + '</b>' + vols.map(b => '<label class="pg-f"><span>' + esc(b.nom) + '</span><div><select data-fin="' + b.key + '">' + opt(FINS, finOf(V, b) || 'non') + '</select></div></label>').join('') + '</div>' +
      '<div class="pg-note">Le trait au rail (ITE seulement) s’arrête au bord des menuiseries qu’il croise (porte, baie…). Contre un volume de finition différente (garage non isolé, enduit…) : trait vertical à la jonction. Les zones D3 du repérage travaux choisissent « Enduit simple » toutes seules.</div>' +
      '<div class="pg-note">Angles de la maison — à gauche : ' + vName(nl) + ' (' + finTxt(finOf(G0.vues[nl], vols[0])) + ') · à droite : ' + vName(nr) + ' (' + finTxt(finOf(G0.vues[nr], vols[0])) + ')</div>' +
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
    on('[data-a="addn"]', () => { const L = +M.L || 10, right = A.some(a => a.attach === 'g'); A.push({ nom: 'Garage', attach: right ? 'd' : 'g', x: right ? L : -3, y: 0, w: 3, d: Math.min(6, +M.P || 6), he: 2.5, hf: 3.5, toit: '2pans', faitage: 'y', ite: false, sousToit: M.faitage !== 'y' }); chg(true); });
    on('[data-a="deln"]', el => { A.splice(+el.closest('[data-ni]').dataset.ni, 1); chg(true); });
    q('[data-n]').forEach(el => { const i = +el.closest('[data-ni]').dataset.ni, k = el.dataset.n; const upd = () => { const a = A[i]; if (k === 'ite' || k === 'sousToit') { a[k] = el.checked; chg(true); return; }
        if (k === 'attach') { a.attach = el.value; if (a.attach === 'g' || a.attach === 'd') { a.y = 0; a.x = a.attach === 'g' ? -a.w : +M.L || 0; } else if (a.attach === 'av' || a.attach === 'ar') { a.x = 0; a.y = a.attach === 'av' ? -a.d : +M.P || 0; } chg(true); return; }
        const v = isNaN(val(el)) ? 0 : val(el);
        if (k === 'nom' || k === 'toit' || k === 'faitage') a[k] = el.value; else if (k === 'av') a.y = -v; else a[k] = v;
        if (k === 'w' && a.attach === 'g') a.x = -v; if (k === 'd' && a.attach === 'av') a.y = -v;
        chg(k === 'toit' || k === 'faitage'); }; el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', upd); if (el.type !== 'checkbox') el.addEventListener('change', () => { upd(); chg(true); }); });
    on('[data-a="detach"]', () => bridge.detach && bridge.detach());
    on('[data-tab]', el => { curView = el.dataset.tab; try { localStorage.setItem('qlygocad.plansView', curView); } catch (e) { } render(host, bridge); });
    on('[data-a="mir"]', () => { V.mirror = !mir; if (V.mirror) G0.vues[op].mirror = false; chg(true); });
    on('[data-a="addm"]', el => { V.menus.push(row(el.dataset.t || 'fenetre')); chg(true); });
    on('[data-a="delm"]', el => { V.menus.splice(+el.closest('[data-i]').dataset.i, 1); chg(true); });
    on('[data-a="realign"]', el => { const m = V.menus[+el.closest('[data-i]').dataset.i]; if (m) delete m.allLibre; chg(true); });
    on('[data-a="adde"]', () => { V.ext.push({ kind: 'cote', type: 'garage', cote: 'd', x: 0, w: 3, he: 2.5, hh: 3.2, toit: 'tuiles', forme: 'pignon' }); chg(true); });
    on('[data-a="dele"]', el => { V.ext.splice(+el.closest('[data-e]').dataset.e, 1); chg(true); });
    const val = el => parseFloat(String(el.value).replace(',', '.'));
    q('[data-mk]').forEach(el => { const upd = () => { const k = el.dataset.mk; M[k] = k === 'toit' || k === 'faitage' ? el.value : (val(el) || 0); chg(k === 'toit' || k === 'faitage'); }; el.addEventListener('input', upd); el.addEventListener('change', () => { upd(); const k = el.dataset.mk; if (k === 'L' || k === 'P' || k === 'd3' || k === 'ite' || k === 'hm') chg(true); }); });
    q('[data-ite]').forEach(el => el.addEventListener('change', () => { V.ite = el.checked; chg(true); }));
    q('[data-fin]').forEach(el => el.addEventListener('change', () => { const key = el.dataset.fin; V.fin = V.fin || {}; V.fin[key] = el.value; V.finRep = (V.finRep || []).filter(k2 => k2 !== key); chg(true); }));
    q('[data-m]').forEach(el => { const i = +el.closest('[data-i]').dataset.i, k = el.dataset.m; const upd = () => { const m = V.menus[i]; if (k === 'type') { m.type = el.value; Object.assign(m, FAC_MDEF[m.type]); chg(true); return; } else if (k === 'vol' || k === 'volA') m[k] = el.value; else if (k === 'vt') m.vt = el.value === '' ? '' : +el.value; else if (k === 'x') m.x = el.value === '' ? '' : val(el); else { m[k] = val(el) || 0; if (k === 'all' && m.type === 'fenetre' && !m.allLibre && el.matches(':focus')) { m.allLibre = true; chg(false); return; } } chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    q('[data-x]').forEach(el => { const i = +el.closest('[data-e]').dataset.e, k = el.dataset.x; const upd = () => { const x = V.ext[i]; if (k === 'kind') { const [kd, t] = el.value.split(':'); x.kind = kd; if (kd === 'aile') { x.forme = t; if (!(x.hh > x.he)) x.hh = x.he + 2; } else x.type = t; chg(true); return; } x[k] = (k === 'cote' || k === 'toit') ? el.value : (val(el) || 0); chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    q('.pg-mc').forEach(c => { c.addEventListener('mouseenter', ev => { showPreview(bridge, c, V.menus[+c.dataset.i], ev.clientX); bridge.hl && bridge.hl(vk, +c.dataset.i); }); c.addEventListener('mouseleave', () => { hidePreview(); bridge.hl && bridge.hl(null); }); });
    q('input,select').forEach(el => el.addEventListener('keydown', e => e.stopPropagation()));
    refreshNotes(host, bridge);
  }
  function hot(host, v, i) {   // menuiserie survolée sur le plan -> sa ligne du tableau en surbrillance
    if (!host) return; host.querySelectorAll('.pg-mc.pg-hot').forEach(r => r.classList.remove('pg-hot'));
    if (v == null || v !== curView) return; const r = host.querySelector('.pg-mc[data-i="' + i + '"]'); if (r) { r.classList.add('pg-hot'); if (r.scrollIntoViewIfNeeded) r.scrollIntoViewIfNeeded(false); }
  }
  root.QCAD_PLANS_UI = { hot, render, refreshNotes, defaults, row, PG_VIEWS, FAC_TYPES, FAC_MDEF, OPP, NEI, boxesOf, facesOf, runMatch, checkRep };
})(typeof window !== 'undefined' ? window : globalThis);
