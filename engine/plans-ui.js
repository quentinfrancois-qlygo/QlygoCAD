/* QlygoCAD — formulaire « Création de plans » (maison + façades / pignons).
 * Utilisé à DEUX endroits : le panneau de l'éditeur (app-poc.js) et la fenêtre séparée
 * (engine/plans-window.html). Le formulaire modifie l'objet de données puis appelle
 * bridge.change() ; c'est l'éditeur qui dessine (en direct) et fournit les aperçus.
 * bridge = { data(), change(), focus(), preview(m) -> Promise<dataURL|null>, notes(vue) -> [texte],
 *            detach?(), close(), detached? }
 * ⚠ Toute nouvelle commande / touche / geste : mettre à jour HELP_SECTIONS (app-poc.js). */
(function (root) {
  const PG_VIEWS = [['avant', 'Face avant'], ['arriere', 'Face arrière'], ['pignon-g', 'Pignon gauche'], ['pignon-d', 'Pignon droit']];
  const FAC_TYPES = { fenetre: 'Fenêtre', pf: 'Porte-fenêtre', porte: 'Porte d’entrée', garage: 'Porte de garage' };
  const FAC_MDEF = { fenetre: { w: 1.0, h: 1.15, all: 0.9 }, pf: { w: 0.9, h: 2.15, all: 0 }, porte: { w: 0.9, h: 2.15, all: 0 }, garage: { w: 2.4, h: 2.0, all: 0 } };
  const EXT_TYPES = { extension: 'Extension', garage: 'Garage accolé', veranda: 'Véranda' };
  const VOL = [['vierge', 'Aucun'], ['battant', 'Battant'], ['roulant', 'Roulant']];
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const row = (type, x) => Object.assign({ type, x: x == null ? '' : x, vol: 'vierge', volA: 'vierge' }, FAC_MDEF[type]);
  function defaults() {
    return { tab: 'avant', maison: { L: 10, P: 8, He: 2.7, Hf: 6, D: 0.4, T: 0.2, Hs: 0, toit: '2pans', ite: 0.14 },
      vues: { avant: { ite: true, menus: [row('porte'), row('fenetre'), row('pf')], ext: [] }, arriere: { ite: true, menus: [row('fenetre'), row('fenetre')], ext: [] },
        'pignon-g': { ite: true, menus: [row('fenetre')], ext: [] }, 'pignon-d': { ite: true, menus: [], ext: [] } } };
  }
  let prevBox = null, prevTok = 0;
  function hidePreview() { prevTok++; if (prevBox) { prevBox.remove(); prevBox = null; } }
  function showPreview(bridge, rowEl, m) {
    hidePreview(); if (!m) return; const tok = prevTok;
    Promise.resolve(bridge.preview(m)).then(r => {
      if (tok !== prevTok || !r || !r.url || !rowEl.isConnected) return;
      const doc = rowEl.ownerDocument, box = doc.createElement('div'); box.className = 'pg-prev';
      box.innerHTML = '<img src="' + r.url + '" width="220" height="190"><div>' + esc(r.label || '') + '</div>';
      doc.body.appendChild(box);
      const rr = rowEl.getBoundingClientRect(), vw = doc.defaultView.innerWidth;
      box.style.top = Math.max(6, rr.top - 40) + 'px'; box.style.left = (rr.left > 260 ? rr.left - 240 : Math.min(vw - 236, rr.right + 10)) + 'px';
      prevBox = box;
    });
  }
  function refreshNotes(host, bridge) {
    const D = bridge.data(); if (!D || !host) return; const n = bridge.notes(D.tab || 'avant') || [];
    host.querySelectorAll('[data-mlib]').forEach(el => { const t = n[+el.dataset.mlib]; el.textContent = t ? '→ ' + t : ''; });
  }
  function render(host, bridge) {
    if (!host) return; hidePreview();
    const G0 = bridge.data(); if (!G0) { host.innerHTML = '<div class="pg-wait">Connexion à l’éditeur QlygoCAD…</div>'; return; }
    const M = G0.maison, tab = G0.tab || 'avant', V = G0.vues[tab] || (G0.vues[tab] = { ite: true, menus: [], ext: [] }), pignon = tab.indexOf('pignon') === 0;
    const num = (k, lbl, hint) => '<label class="pg-row"' + (hint ? ' title="' + hint + '"' : '') + '><span>' + lbl + (hint ? ' <i>ⓘ</i>' : '') + '</span><input type="number" step="0.05" min="0" data-mk="' + k + '" value="' + M[k] + '"><em>m</em></label>';
    const opt = (list, v) => list.map(o => '<option value="' + o[0] + '"' + (v === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('');
    host.innerHTML =
      '<div class="pg-head"><b>🏗 Création de plans</b><span style="flex:1"></span>' +
      '<button data-a="see" title="Centrer la vue de l’éditeur sur les façades">🎯 Voir</button>' + (bridge.detach ? '<button data-a="detach" title="Ouvrir dans une fenêtre séparée (2e écran)">↗ Fenêtre séparée</button>' : '') + '<button data-a="x" title="Fermer">✕</button></div>' +
      '<div class="pg-body"><div class="pg-col pg-m">' +
      '<div class="pg-sec">🏠 Maison</div>' +
      num('L', 'Longueur (faces avant / arrière)') + num('P', 'Largeur (pignons)') +
      num('He', 'Hauteur à l’égout', 'du sol au bas du toit (dessous de gouttière)') + num('Hf', 'Hauteur au faîtage', 'du sol au sommet du toit') +
      num('D', 'Débord de toit') + num('T', 'Hauteur de gouttière', 'bande plate sous le toit') + num('Hs', 'Soubassement', '0 = aucun') +
      '<label class="pg-row"><span>Toit</span><select data-mk="toit">' + opt([['2pans', '2 pans'], ['4pans', '4 pans (croupe)'], ['1pan', '1 pan (monopente)'], ['plat', 'Toit plat (acrotère)']], M.toit) + '</select></label>' +
      '<div class="pg-sec">🟦 Isolation (après travaux)</div>' + num('ite', 'Épaisseur d’ITE', 'traits bleus ajoutés sur la rangée APRÈS') +
      '<div class="pg-note">Les vues arrivent dans le tableau « DPC04 - PLANS FACADES » de l’Objet, sous leur titre de colonne, posées sur le trait de sol : rangée <b>AVANT</b> = l’existant ; rangée <b>APRÈS</b> = la même chose + traits bleus d’ITE sur les vues cochées, et les volets « après ». Faces : toit en bande hachurée (tuiles) au-dessus d’une gouttière plate ; pignons : toit de profil (rives).</div>' +
      '</div><div class="pg-col pg-v">' +
      '<div class="pg-tabs">' + PG_VIEWS.map(([k, n]) => '<button data-tab="' + k + '" class="' + (k === tab ? 'on' : '') + '">' + n + '</button>').join('') + '</div>' +
      '<label class="pg-chk"><input type="checkbox" data-vk="ite"' + (V.ite ? ' checked' : '') + '> ITE sur cette vue (traits bleus sur la rangée APRÈS)</label>' +
      '<div class="pg-sec">🪟 Menuiseries <button data-a="addm" class="pg-mini">＋ Ajouter</button></div>' +
      '<div class="pg-mh"><span>Type</span><span>Larg.</span><span>Haut.</span><span>Allège</span><span>Position</span><span>Volet avant</span><span>Volet après</span><span></span></div>' +
      (V.menus || []).map((m, i) => '<div class="pg-mr" data-i="' + i + '"><select data-m="type">' + opt(Object.keys(FAC_TYPES).map(t => [t, FAC_TYPES[t]]), m.type) + '</select>' +
        '<input type="number" step="0.05" data-m="w" value="' + m.w + '"><input type="number" step="0.05" data-m="h" value="' + m.h + '"><input type="number" step="0.05" data-m="all" value="' + m.all + '">' +
        '<input type="number" step="0.05" data-m="x" value="' + (m.x === '' || m.x == null ? '' : m.x) + '" placeholder="auto">' +
        '<select data-m="vol">' + opt(VOL, m.vol) + '</select><select data-m="volA">' + opt(VOL, m.volA || m.vol) + '</select><button data-a="delm" title="Retirer">✕</button><small data-mlib="' + i + '"></small></div>').join('') +
      '<div class="pg-sec">➕ Extensions / véranda <button data-a="adde" class="pg-mini">＋ Ajouter</button></div>' +
      ((V.ext || []).length ? '<div class="pg-eh"><span>Type</span><span>Côté</span><span>Largeur</span><span>H. basse</span><span>H. haute</span><span>Toit</span><span></span></div>' : '<div class="pg-note">Aucune — extension, garage accolé ou véranda, à gauche ou à droite du mur principal.</div>') +
      (V.ext || []).map((x, i) => '<div class="pg-er" data-e="' + i + '"><select data-x="type">' + opt(Object.keys(EXT_TYPES).map(t => [t, EXT_TYPES[t]]), x.type) + '</select><select data-x="cote">' + opt([['d', 'Droite'], ['g', 'Gauche']], x.cote) + '</select>' +
        '<input type="number" step="0.05" data-x="w" value="' + x.w + '"><input type="number" step="0.05" data-x="he" value="' + x.he + '"><input type="number" step="0.05" data-x="hh" value="' + x.hh + '">' +
        '<select data-x="toit">' + opt([['1pan', 'Appentis'], ['plat', 'Plat']], x.toit) + '</select><button data-a="dele" title="Retirer">✕</button></div>').join('') +
      '<div class="pg-note">Mètres. Allège = du sol au bas de la menuiserie ; Position = du bord gauche du mur au bord gauche de la menuiserie (vide = réparti). Survole une ligne pour voir la menuiserie de la bibliothèque. Une fois posée : sélection + Tab change le volet.' + (pignon ? ' Pignon : largeur = « Largeur (pignons) ».' : '') + '</div>' +
      '</div></div>';
    const q = sel => host.querySelectorAll(sel), on = (sel, fn) => q(sel).forEach(el => el.onclick = () => fn(el));
    const chg = re => { if (re) render(host, bridge); bridge.change(); };
    on('[data-a="x"]', () => bridge.close());
    on('[data-a="see"]', () => bridge.focus());
    on('[data-a="detach"]', () => bridge.detach && bridge.detach());
    on('[data-tab]', el => { G0.tab = el.dataset.tab; render(host, bridge); bridge.change(true); });
    on('[data-a="addm"]', () => { (V.menus = V.menus || []).push(row('fenetre')); chg(true); });
    on('[data-a="delm"]', el => { V.menus.splice(+el.closest('[data-i]').dataset.i, 1); chg(true); });
    on('[data-a="adde"]', () => { (V.ext = V.ext || []).push({ type: 'extension', cote: 'd', w: 3, he: 2.5, hh: 3.2, toit: '1pan' }); chg(true); });
    on('[data-a="dele"]', el => { V.ext.splice(+el.closest('[data-e]').dataset.e, 1); chg(true); });
    const val = el => parseFloat(String(el.value).replace(',', '.'));
    q('[data-mk]').forEach(el => { const upd = () => { const k = el.dataset.mk; M[k] = k === 'toit' ? el.value : (val(el) || 0); chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    q('[data-vk]').forEach(el => el.addEventListener('change', () => { V.ite = el.checked; chg(false); }));
    q('[data-m]').forEach(el => { const i = +el.closest('[data-i]').dataset.i, k = el.dataset.m; const upd = () => { const m = V.menus[i]; if (k === 'type') { m.type = el.value; Object.assign(m, FAC_MDEF[m.type]); chg(true); return; } else if (k === 'vol' || k === 'volA') m[k] = el.value; else if (k === 'x') m.x = el.value === '' ? '' : val(el); else m[k] = val(el) || 0; chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    q('[data-x]').forEach(el => { const i = +el.closest('[data-e]').dataset.e, k = el.dataset.x; const upd = () => { const x = V.ext[i]; x[k] = (k === 'type' || k === 'cote' || k === 'toit') ? el.value : (val(el) || 0); chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    q('.pg-mr').forEach(r => { r.addEventListener('mouseenter', () => showPreview(bridge, r, (V.menus || [])[+r.dataset.i])); r.addEventListener('mouseleave', hidePreview); });
    q('input,select').forEach(el => el.addEventListener('keydown', e => e.stopPropagation()));
    refreshNotes(host, bridge);
  }
  root.QCAD_PLANS_UI = { render, refreshNotes, defaults, row, PG_VIEWS, FAC_TYPES, FAC_MDEF, EXT_TYPES };
})(typeof window !== 'undefined' ? window : globalThis);
