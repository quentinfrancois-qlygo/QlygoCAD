/* QlygoCAD — page « Création de plans » (maison + façades / pignons), en sections empilées sur toute la
 * largeur : 🏠 Maison · ➕ Extensions · 🪟 Menuiseries · 🟦 Isolation, chaque section avec les 4 vues
 * côte à côte (Face avant | Face arrière | Pignon gauche | Pignon droit).
 * Utilisée dans le panneau de l'éditeur ET dans la fenêtre séparée (engine/plans-window.html) :
 * le formulaire modifie l'objet de données puis appelle bridge.change() ; l'éditeur dessine en direct.
 * bridge = { data(), change(), focus(), preview(m) -> Promise<{url,label}|null>, notes(vue) -> [texte],
 *            detach?(), close(), detached? }
 * ⚠ Toute nouvelle commande / touche / geste : mettre à jour HELP_SECTIONS (app-poc.js). */
(function (root) {
  const PG_VIEWS = [['avant', 'Face avant'], ['arriere', 'Face arrière'], ['pignon-g', 'Pignon gauche'], ['pignon-d', 'Pignon droit']];
  const MIRROR = { arriere: ['avant', 'Face avant'], 'pignon-d': ['pignon-g', 'Pignon gauche'] };
  const FAC_TYPES = { fenetre: 'Fenêtre', pf: 'Porte-fenêtre', porte: 'Porte d’entrée', garage: 'Porte de garage' };
  const FAC_MDEF = { fenetre: { w: 1.0, h: 1.15, all: 0.9 }, pf: { w: 0.9, h: 2.15, all: 0 }, porte: { w: 0.9, h: 2.15, all: 0 }, garage: { w: 2.4, h: 2.0, all: 0 } };
  const EXT_KINDS = [['cote:extension', 'Extension accolée (côté)'], ['cote:garage', 'Garage accolé (côté)'], ['cote:veranda', 'Véranda accolée (côté)'], ['aile:pignon', 'Aile en L devant — pignon visible'], ['aile:facade', 'Aile en L devant — façade visible']];
  const VOL = [['vierge', 'Aucun'], ['battant', 'Battant'], ['roulant', 'Roulant']];
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const row = (type, x) => Object.assign({ type, x: x == null ? '' : x, vol: 'vierge', volA: 'vierge' }, FAC_MDEF[type]);
  function defaults() {
    const v = () => ({ ite: true, menus: [], ext: [] });
    return { maison: { L: 10, P: 8, He: 2.7, Hf: 6, D: 0.4, T: 0.2, Hs: 0, toit: '2pans', ite: 0.14, rail: 0.2 }, vues: { avant: v(), arriere: v(), 'pignon-g': v(), 'pignon-d': v() } };
  }
  let prevBox = null, prevTok = 0;
  function hidePreview() { prevTok++; if (prevBox) { prevBox.remove(); prevBox = null; } }
  function showPreview(bridge, el, m) {
    hidePreview(); if (!m) return; const tok = prevTok;
    Promise.resolve(bridge.preview(m)).then(r => {
      if (tok !== prevTok || !r || !r.url || !el.isConnected) return;
      const doc = el.ownerDocument, box = doc.createElement('div'); box.className = 'pg-prev';
      box.innerHTML = '<img src="' + r.url + '" width="220" height="190"><div>' + esc(r.label || '') + '</div>';
      doc.body.appendChild(box);
      const rr = el.getBoundingClientRect(), vw = doc.defaultView.innerWidth;
      box.style.top = Math.max(6, rr.top - 30) + 'px'; box.style.left = (rr.right + 240 < vw ? rr.right + 8 : Math.max(6, rr.left - 236)) + 'px';
      prevBox = box;
    });
  }
  function refreshNotes(host, bridge) {
    if (!host || !bridge.data()) return;
    host.querySelectorAll('[data-mlib]').forEach(el => { const [vk, i] = el.dataset.mlib.split('|'), t = (bridge.notes(vk) || [])[+i]; el.textContent = t ? '→ ' + t : ''; });
  }
  function render(host, bridge) {
    if (!host) return; hidePreview();
    const G0 = bridge.data(); if (!G0) { host.innerHTML = '<div class="pg-wait">Connexion à l’éditeur QlygoCAD…</div>'; return; }
    const M = G0.maison; if (M.rail == null) M.rail = 0.2;
    PG_VIEWS.forEach(([k]) => { const V = G0.vues[k] || (G0.vues[k] = { ite: true, menus: [], ext: [] }); V.menus = V.menus || []; V.ext = V.ext || []; });
    const opt = (list, v) => list.map(o => '<option value="' + o[0] + '"' + (v === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('');
    const num = (k, lbl, hint) => '<label class="pg-f"' + (hint ? ' title="' + esc(hint) + '"' : '') + '><span>' + lbl + (hint ? ' <i>ⓘ</i>' : '') + '</span><div><input type="number" step="0.05" min="0" data-mk="' + k + '" value="' + M[k] + '"><em>m</em></div></label>';
    const isMir = vk => !!(MIRROR[vk] && G0.vues[vk].mirror);
    const colHead = (vk, name, withMirror) => '<div class="pg-ch"><b>' + name + '</b>' + (withMirror && MIRROR[vk] ? '<label class="pg-mir" title="Mêmes extensions et même ITE que ' + MIRROR[vk][1] + ', en miroir (les menuiseries restent propres à cette vue)"><input type="checkbox" data-mir="' + vk + '"' + (isMir(vk) ? ' checked' : '') + '> = miroir de ' + MIRROR[vk][1] + '</label>' : '') + '</div>';
    const extCard = (vk, x, i) => {
      const kind = (x.kind || 'cote') + ':' + ((x.kind || 'cote') === 'aile' ? (x.forme || 'pignon') : (x.type || 'extension')), aile = (x.kind || 'cote') === 'aile';
      return '<div class="pg-card" data-v="' + vk + '" data-e="' + i + '"><div class="pg-cr"><select data-x="kind">' + opt(EXT_KINDS, kind) + '</select><button data-a="dele" title="Retirer">✕</button></div>' +
        '<div class="pg-cg">' + (aile ? '<label>Position<input type="number" step="0.05" data-x="x" value="' + (x.x || 0) + '" title="du bord gauche du mur à l’aile (m)"></label>' : '<label>Côté<select data-x="cote">' + opt([['d', 'Droite'], ['g', 'Gauche']], x.cote) + '</select></label>') +
        '<label>Largeur<input type="number" step="0.05" data-x="w" value="' + x.w + '"></label><label>H. égout<input type="number" step="0.05" data-x="he" value="' + x.he + '"></label>' +
        '<label>' + (aile ? 'H. faîtage' : 'H. haute') + '<input type="number" step="0.05" data-x="hh" value="' + x.hh + '"></label>' + (aile ? '' : '<label>Toit<select data-x="toit">' + opt([['1pan', 'Appentis'], ['plat', 'Plat']], x.toit) + '</select></label>') + '</div></div>';
    };
    const menuCard = (vk, m, i) => '<div class="pg-card pg-mc" data-v="' + vk + '" data-i="' + i + '"><div class="pg-cr"><select data-m="type">' + opt(Object.keys(FAC_TYPES).map(t => [t, FAC_TYPES[t]]), m.type) + '</select><button data-a="delm" title="Retirer">✕</button></div>' +
      '<div class="pg-cg"><label>Larg.<input type="number" step="0.05" data-m="w" value="' + m.w + '"></label><label>Haut.<input type="number" step="0.05" data-m="h" value="' + m.h + '"></label><label>Allège<input type="number" step="0.05" data-m="all" value="' + m.all + '"></label><label>Position<input type="number" step="0.05" data-m="x" value="' + (m.x === '' || m.x == null ? '' : m.x) + '" placeholder="auto"></label>' +
      '<label>Volet avant<select data-m="vol">' + opt(VOL, m.vol) + '</select></label><label>Volet après<select data-m="volA">' + opt(VOL, m.volA || m.vol) + '</select></label></div><small data-mlib="' + vk + '|' + i + '"></small></div>';
    host.innerHTML =
      '<div class="pg-head"><b>🏗 Création de plans</b><span class="pg-sub">tout se dessine en direct dans le tableau « DPC04 - PLANS FACADES » (rangée AVANT + rangée APRÈS)</span><span style="flex:1"></span>' +
      '<button data-a="see" title="Centrer la vue de l’éditeur sur les façades">🎯 Voir les plans</button>' + (bridge.detach ? '<button data-a="detach" title="Ouvrir dans une fenêtre séparée (2e écran)">↗ Fenêtre séparée</button>' : '') + '<button data-a="x" title="Fermer">✕</button></div>' +
      '<div class="pg-scroll">' +
      '<section class="pg-s"><h3>🏠 Maison</h3><div class="pg-fields">' +
      num('L', 'Longueur — Face avant / arrière') + num('P', 'Largeur — Pignons') + num('He', 'Hauteur à l’égout', 'du sol au dessous de la gouttière') + num('Hf', 'Hauteur au faîtage', 'du sol au sommet du toit') +
      num('D', 'Débord de toit') + num('T', 'Hauteur de gouttière', 'bande plate sous le toit') + num('Hs', 'Soubassement', '0 = aucun') +
      '<label class="pg-f"><span>Toit</span><div><select data-mk="toit">' + opt([['2pans', '2 pans'], ['4pans', '4 pans (croupe)'], ['1pan', '1 pan (monopente)'], ['plat', 'Toit plat (acrotère)']], M.toit) + '</select></div></label>' +
      '</div></section>' +
      '<section class="pg-s"><h3>➕ Extensions <small>accolée sur le côté (derrière le débord du toit) ou aile en L devant la vue (on voit son pignon ou sa façade)</small></h3><div class="pg-grid4">' +
      PG_VIEWS.map(([vk, n]) => '<div class="pg-col4">' + colHead(vk, n, true) + (isMir(vk) ? '<div class="pg-note">Copie miroir de ' + MIRROR[vk][1] + '.</div>' : (G0.vues[vk].ext.map((x, i) => extCard(vk, x, i)).join('') + '<button data-a="adde" data-v="' + vk + '" class="pg-add">＋ Ajouter une extension</button>')) + '</div>').join('') +
      '</div></section>' +
      '<section class="pg-s"><h3>🪟 Menuiseries <small>survole une menuiserie pour voir celle de la bibliothèque · une fois posée : sélection + Tab change le volet</small></h3><div class="pg-grid4">' +
      PG_VIEWS.map(([vk, n]) => '<div class="pg-col4">' + colHead(vk, n, false) + G0.vues[vk].menus.map((m, i) => menuCard(vk, m, i)).join('') + '<button data-a="addm" data-v="' + vk + '" class="pg-add">＋ Ajouter une menuiserie</button></div>').join('') +
      '</div></section>' +
      '<section class="pg-s"><h3>🟦 Isolation (ITE) — rangée APRÈS <small>pas d’ITE sur le toit : un trait à la hauteur du rail de départ sur chaque vue isolée, et un trait à gauche / à droite seulement si la vue VOISINE de ce côté est isolée</small></h3>' +
      '<div class="pg-fields">' + num('ite', 'Épaisseur d’ITE') + num('rail', 'Hauteur du rail de départ', 'du sol au rail (bas de l’isolant)') + '</div><div class="pg-grid4">' +
      PG_VIEWS.map(([vk, n]) => '<div class="pg-col4">' + colHead(vk, n, false) + (isMir(vk) ? '<div class="pg-note">Comme ' + MIRROR[vk][1] + ' (miroir) : ' + (G0.vues[MIRROR[vk][0]].ite ? 'isolée' : 'non isolée') + '.</div>' : '<label class="pg-chk"><input type="checkbox" data-ite="' + vk + '"' + (G0.vues[vk].ite ? ' checked' : '') + '> ITE sur cette vue</label>') + '</div>').join('') +
      '</div></section></div>';
    const q = sel => host.querySelectorAll(sel), on = (sel, fn) => q(sel).forEach(el => el.onclick = () => fn(el));
    const chg = re => { if (re) { const sc = host.querySelector('.pg-scroll'), top = sc ? sc.scrollTop : 0; render(host, bridge); const sc2 = host.querySelector('.pg-scroll'); if (sc2) sc2.scrollTop = top; } bridge.change(); };
    const VV = el => G0.vues[el.closest('[data-v]').dataset.v];
    on('[data-a="x"]', () => bridge.close());
    on('[data-a="see"]', () => bridge.focus());
    on('[data-a="detach"]', () => bridge.detach && bridge.detach());
    on('[data-a="addm"]', el => { VV(el).menus.push(row('fenetre')); chg(true); });
    on('[data-a="delm"]', el => { VV(el).menus.splice(+el.closest('[data-i]').dataset.i, 1); chg(true); });
    on('[data-a="adde"]', el => { VV(el).ext.push({ kind: 'cote', type: 'extension', cote: 'd', x: 0, w: 3, he: 2.5, hh: 3.2, toit: '1pan', forme: 'pignon' }); chg(true); });
    on('[data-a="dele"]', el => { VV(el).ext.splice(+el.closest('[data-e]').dataset.e, 1); chg(true); });
    const val = el => parseFloat(String(el.value).replace(',', '.'));
    q('[data-mk]').forEach(el => { const upd = () => { const k = el.dataset.mk; M[k] = k === 'toit' ? el.value : (val(el) || 0); chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    q('[data-mir]').forEach(el => el.addEventListener('change', () => { G0.vues[el.dataset.mir].mirror = el.checked; chg(true); }));
    q('[data-ite]').forEach(el => el.addEventListener('change', () => { G0.vues[el.dataset.ite].ite = el.checked; chg(true); }));
    q('[data-m]').forEach(el => { const V = VV(el), i = +el.closest('[data-i]').dataset.i, k = el.dataset.m; const upd = () => { const m = V.menus[i]; if (k === 'type') { m.type = el.value; Object.assign(m, FAC_MDEF[m.type]); chg(true); return; } else if (k === 'vol' || k === 'volA') m[k] = el.value; else if (k === 'x') m.x = el.value === '' ? '' : val(el); else m[k] = val(el) || 0; chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    q('[data-x]').forEach(el => { const V = VV(el), i = +el.closest('[data-e]').dataset.e, k = el.dataset.x; const upd = () => { const x = V.ext[i]; if (k === 'kind') { const [kd, t] = el.value.split(':'); x.kind = kd; if (kd === 'aile') { x.forme = t; if (!(x.hh > x.he)) x.hh = x.he + 2; } else x.type = t; chg(true); return; } x[k] = (k === 'cote' || k === 'toit') ? el.value : (val(el) || 0); chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    q('.pg-mc').forEach(c => { c.addEventListener('mouseenter', () => showPreview(bridge, c, G0.vues[c.dataset.v].menus[+c.dataset.i])); c.addEventListener('mouseleave', hidePreview); });
    q('input,select').forEach(el => el.addEventListener('keydown', e => e.stopPropagation()));
    refreshNotes(host, bridge);
  }
  root.QCAD_PLANS_UI = { render, refreshNotes, defaults, row, PG_VIEWS, FAC_TYPES, FAC_MDEF };
})(typeof window !== 'undefined' ? window : globalThis);
