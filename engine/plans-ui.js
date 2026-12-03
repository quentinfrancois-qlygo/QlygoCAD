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
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const row = (type, x) => Object.assign({ type, x: x == null ? '' : x, vol: 'vierge', volA: 'vierge' }, FAC_MDEF[type]);
  function defaults() {
    const v = () => ({ ite: true, menus: [], ext: [] });
    return { maison: { L: 10, P: 8, He: 2.7, Hf: 6, D: 0.4, T: 0.2, Hs: 0, toit: '2pans', ite: 0.14, rail: 0.2 }, vues: { avant: v(), arriere: v(), 'pignon-g': v(), 'pignon-d': v() } };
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
    const M = G0.maison; if (M.rail == null) M.rail = 0.2;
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
    const menuRow = (m, i) => '<tr class="pg-mc" data-i="' + i + '"><td class="pg-ref">' + esc(m.ref || ('M' + (i + 1))) + '</td><td><select data-m="type">' + opt(Object.keys(FAC_TYPES).map(t => [t, FAC_TYPES[t]]), m.type) + '</select></td>' +
      '<td><input type="number" step="0.05" data-m="w" value="' + m.w + '"></td><td><input type="number" step="0.05" data-m="h" value="' + m.h + '"></td><td><input type="number" step="0.05" data-m="all" value="' + m.all + '"></td>' +
      '<td><input type="number" step="0.05" data-m="x" value="' + (m.x === '' || m.x == null ? '' : m.x) + '" placeholder="auto"></td>' +
      '<td><select data-m="vol">' + opt(VOL, m.vol) + '</select></td><td><select data-m="volA">' + opt(VOL, m.volA || m.vol) + '</select></td>' +
      '<td class="pg-lib" data-mlib="' + vk + '|' + i + '"></td><td><button data-a="delm" title="Retirer">✕</button></td></tr>';
    const [nl, nr] = NEI[vk], isoOf = k => !!G0.vues[k].ite;
    host.innerHTML =
      '<div class="pg-head"><b>🏗 Création de plans</b><span class="pg-sub">tout se dessine en direct dans le tableau « DPC04 - PLANS FACADES » (rangée AVANT + rangée APRÈS)</span><span style="flex:1"></span>' +
      (bridge.importRep ? '<button data-a="rep" title="Reprendre les cotes, menuiseries et l’ITE du repérage travaux du dossier QLYGO (remplace les largeurs, menuiseries et ITE ; garde les extensions)">📥 Repérage travaux</button>' : '') +
      '<button data-a="see" title="Centrer la vue de l’éditeur sur les façades">🎯 Voir les plans</button>' + (bridge.detach ? '<button data-a="detach" title="Ouvrir dans une fenêtre séparée (2e écran)">↗ Fenêtre séparée</button>' : '') + '<button data-a="x" title="Fermer">✕</button></div>' +
      '<div class="pg-tabs">' + PG_VIEWS.map(([k, n]) => '<button data-tab="' + k + '" class="' + (k === vk ? 'on' : '') + '">' + n + (G0.vues[k].mirror && !G0.vues[OPP[k]].mirror ? ' <small>⇄</small>' : '') + '</button>').join('') +
      '<span style="flex:1"></span><button data-a="mir" class="pg-mirb' + (mir ? ' on' : '') + '" title="Cette vue reprend en MIROIR les extensions de ' + esc(vName(op)) + ' (menuiseries et ITE restent propres à chaque vue). Re-clic = annuler.">⇄ Miroir de ' + vName(op) + (mir ? ' ✓' : '') + '</button></div>' +
      '<div class="pg-scroll">' +
      (G0.rep && (G0.rep.notes || []).length ? '<details class="pg-rep"' + (G0.rep.open === false ? '' : ' open') + '><summary>📥 Repris du repérage travaux du dossier ' + esc(G0.rep.numero) + ' — à vérifier</summary><ul>' + G0.rep.notes.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul></details>' : '') +
      '<section class="pg-s"><h3>🏠 Maison <small>commun aux 4 vues</small></h3><div class="pg-fields">' +
      num('L', 'Longueur — Face avant / arrière') + num('P', 'Largeur — Pignons') + num('He', 'Hauteur à l’égout', 'du sol au dessous de la gouttière') + num('Hf', 'Hauteur au faîtage', 'du sol au sommet du toit') +
      num('D', 'Débord de toit') + num('T', 'Hauteur de gouttière', 'bande plate sous le toit') + num('Hs', 'Soubassement (sous le niveau 0)', 'hauteur AJOUTÉE SOUS la maison (sous-sol, garage…) ; égout et faîtage restent mesurés depuis le niveau 0 ; 0 = aucun') +
      '<label class="pg-f"><span>Toit</span><div><select data-mk="toit">' + opt([['2pans', '2 pans'], ['4pans', '4 pans (croupe)'], ['1pan', '1 pan (monopente)'], ['plat', 'Toit plat (acrotère)']], M.toit) + '</select></div></label>' +
      '</div></section>' +
      '<section class="pg-s"><h3>📏 ' + vName(vk) + ' <small>largeur propre à cette vue si la maison est irrégulière (vide = celle de la maison)</small></h3><div class="pg-fields"><label class="pg-f"><span>Largeur de cette vue</span><div><input type="number" step="0.05" min="0" data-vw="1" value="' + (+V.W > 0 ? V.W : '') + '" placeholder="' + (vk.indexOf('pignon') === 0 ? M.P : M.L) + '"><em>m</em></div></label></div></section>' +
      '<section class="pg-s"><h3>➕ Extensions — ' + vName(vk) + ' <small>accolée sur le côté (derrière le débord du toit) ou aile en L devant la vue (on voit son pignon ou sa façade)</small></h3>' +
      (mir ? '<div class="pg-note">⇄ Miroir de ' + vName(op) + ' : mêmes extensions, inversées gauche / droite (' + G0.vues[op].ext.length + '). Décoche « Miroir » pour les régler ici.</div>'
        : '<div class="pg-cards">' + V.ext.map(extCard).join('') + '<button data-a="adde" class="pg-add pg-addc">＋ Ajouter une extension</button></div>') + '</section>' +
      '<section class="pg-s"><h3>🪟 Menuiseries — ' + vName(vk) + ' <small>survole une ligne pour voir la menuiserie de la bibliothèque · Position = du bord gauche du mur (vide = réparti) · sur le plan : glisser la menuiserie = gauche / droite, Maj = haut / bas</small></h3>' +
      '<table class="pg-tab"><thead><tr><th>Réf.</th><th>Type</th><th>Largeur (m)</th><th>Hauteur (m)</th><th title="depuis le niveau 0 (négatif = dans le soubassement)">Allège (m)</th><th>Position (m)</th><th>Volet avant</th><th>Volet après</th><th>Bibliothèque</th><th></th></tr></thead><tbody>' +
      V.menus.map(menuRow).join('') + '</tbody></table>' +
      '<div class="pg-addrow">' + Object.keys(FAC_TYPES).map(t => '<button data-a="addm" data-t="' + t + '" class="pg-add">＋ ' + FAC_TYPES[t] + '</button>').join('') + '</div></section>' +
      '<section class="pg-s"><h3>🟦 Isolation (ITE) — rangée APRÈS <small>pas d’ITE sur le toit : trait à la hauteur du rail de départ, trait à gauche / à droite seulement si la vue VOISINE de ce côté est isolée ; il s’arrête sous le toit</small></h3>' +
      '<div class="pg-fields">' + num('ite', 'Épaisseur d’ITE (toutes les vues)') + num('rail', 'Hauteur du rail de départ', 'du sol au rail (bas de l’isolant)') + '</div>' +
      '<label class="pg-chk"><input type="checkbox" data-ite="1"' + (V.ite ? ' checked' : '') + '> ITE sur ' + vName(vk) + (mir ? ' <small>(propre à cette vue, même en miroir)</small>' : '') + '</label>' +
      (V.ite ? '<div class="pg-fields"><label class="pg-f" title="ITE partielle (ex. garage non isolé) : début de l’isolant depuis le bord gauche du mur ; vide = depuis le bord"><span>ITE de <i>ⓘ</i></span><div><input type="number" step="0.05" data-iv="iteA" value="' + (V.iteA == null ? '' : V.iteA) + '" placeholder="bord"><em>m</em></div></label><label class="pg-f" title="fin de l’isolant depuis le bord gauche du mur ; vide = jusqu’au bord droit"><span>à <i>ⓘ</i></span><div><input type="number" step="0.05" data-iv="iteB" value="' + (V.iteB == null ? '' : V.iteB) + '" placeholder="bord"><em>m</em></div></label></div>' : '') +
      '<div class="pg-note">À gauche : ' + vName(nl) + ' (' + (isoOf(nl) ? 'isolée → trait' : 'non isolée → pas de trait') + ') · à droite : ' + vName(nr) + ' (' + (isoOf(nr) ? 'isolée → trait' : 'non isolée → pas de trait') + ')</div>' +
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
    q('[data-vw]').forEach(el => { const upd = () => { V.W = el.value === '' ? '' : (val(el) || ''); chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    q('[data-iv]').forEach(el => { const upd = () => { V[el.dataset.iv] = el.value === '' ? '' : val(el); chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    on('[data-a="detach"]', () => bridge.detach && bridge.detach());
    on('[data-tab]', el => { curView = el.dataset.tab; try { localStorage.setItem('qlygocad.plansView', curView); } catch (e) { } render(host, bridge); });
    on('[data-a="mir"]', () => { V.mirror = !mir; if (V.mirror) G0.vues[op].mirror = false; chg(true); });
    on('[data-a="addm"]', el => { V.menus.push(row(el.dataset.t || 'fenetre')); chg(true); });
    on('[data-a="delm"]', el => { V.menus.splice(+el.closest('[data-i]').dataset.i, 1); chg(true); });
    on('[data-a="adde"]', () => { V.ext.push({ kind: 'cote', type: 'garage', cote: 'd', x: 0, w: 3, he: 2.5, hh: 3.2, toit: 'tuiles', forme: 'pignon' }); chg(true); });
    on('[data-a="dele"]', el => { V.ext.splice(+el.closest('[data-e]').dataset.e, 1); chg(true); });
    const val = el => parseFloat(String(el.value).replace(',', '.'));
    q('[data-mk]').forEach(el => { const upd = () => { const k = el.dataset.mk; M[k] = k === 'toit' ? el.value : (val(el) || 0); chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    q('[data-ite]').forEach(el => el.addEventListener('change', () => { V.ite = el.checked; chg(true); }));
    q('[data-m]').forEach(el => { const i = +el.closest('[data-i]').dataset.i, k = el.dataset.m; const upd = () => { const m = V.menus[i]; if (k === 'type') { m.type = el.value; Object.assign(m, FAC_MDEF[m.type]); chg(true); return; } else if (k === 'vol' || k === 'volA') m[k] = el.value; else if (k === 'x') m.x = el.value === '' ? '' : val(el); else m[k] = val(el) || 0; chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    q('[data-x]').forEach(el => { const i = +el.closest('[data-e]').dataset.e, k = el.dataset.x; const upd = () => { const x = V.ext[i]; if (k === 'kind') { const [kd, t] = el.value.split(':'); x.kind = kd; if (kd === 'aile') { x.forme = t; if (!(x.hh > x.he)) x.hh = x.he + 2; } else x.type = t; chg(true); return; } x[k] = (k === 'cote' || k === 'toit') ? el.value : (val(el) || 0); chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    q('.pg-mc').forEach(c => { c.addEventListener('mouseenter', ev => showPreview(bridge, c, V.menus[+c.dataset.i], ev.clientX)); c.addEventListener('mouseleave', hidePreview); });
    q('input,select').forEach(el => el.addEventListener('keydown', e => e.stopPropagation()));
    refreshNotes(host, bridge);
  }
  root.QCAD_PLANS_UI = { render, refreshNotes, defaults, row, PG_VIEWS, FAC_TYPES, FAC_MDEF, OPP, NEI };
})(typeof window !== 'undefined' ? window : globalThis);
