/* NUANCIER DE TEINTES (même sélecteur que la page Renseignements du dossier QLYGO) :
   à gauche les fournisseurs STO / Parex / PRB, « Récentes » (+ teintes de la société) et « Autre / Palette »,
   une recherche par référence ; à droite les cartes (référence + pastille). Les teintes viennent du serveur QLYGO
   (GET /api/teintes?f=STO&q=…, GET /api/teintes-societe) par la fonction `api(path)` fournie par la page
   (éditeur : appel direct ; fenêtres séparées : relayé par l'éditeur). Utilisé par la Création de plans et la Vue 3D. */
(function (root) {
  'use strict';
  const FOURS = ['STO', 'Parex', 'PRB'], RK = 'qlygocad.teintesRecentes';
  const N = s => String(s || '').toUpperCase().replace(/\s+/g, '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function recentes() { try { const a = JSON.parse(localStorage.getItem(RK) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function memo(t) { if (!t || !t.code) return; try { const a = recentes().filter(x => N(x.code) !== N(t.code)); a.unshift({ code: t.code, hex: t.hex || '', nom: t.nom || '', four: t.four || '' }); localStorage.setItem(RK, JSON.stringify(a.slice(0, 16))); } catch (e) { } }
  function css() {
    if (document.getElementById('qt-css')) return; const st = document.createElement('style'); st.id = 'qt-css';
    st.textContent = `
.qt-ov{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:100000;display:flex;align-items:flex-start;justify-content:center;padding:6vh 12px;font:13px system-ui,-apple-system,Segoe UI,sans-serif}
.qt-box{width:min(860px,96vw);max-height:86vh;background:#161B27;color:#F0F0F0;border:1px solid #2A3348;border-radius:12px;box-shadow:0 16px 50px rgba(0,0,0,.5);display:flex;flex-direction:column;overflow:hidden}
.qt-hd{padding:12px 16px;border-bottom:1px solid #2A3348;display:flex;align-items:center;gap:10px}
.qt-hd strong{font-size:15px}.qt-hd small{color:#8892B0}
.qt-x{margin-left:auto;border:0;background:transparent;font-size:20px;cursor:pointer;color:#8892B0}
.qt-bd{display:flex;min-height:0;flex:1}
.qt-side{width:190px;border-right:1px solid #2A3348;padding:14px;flex:0 0 auto;background:#0D1117;overflow-y:auto}
.qt-lab{font-size:11px;font-weight:700;color:#8892B0;margin:14px 0 6px;letter-spacing:.03em}.qt-lab:first-child{margin-top:0}
.qt-side button{display:block;width:100%;text-align:left;padding:8px 10px;margin-bottom:6px;border-radius:6px;cursor:pointer;border:1px solid #2A3348;background:#1E2535;color:#F0F0F0;font:inherit}
.qt-side button.on{background:#EDA020;border-color:#EDA020;color:#1a1205;font-weight:700}
.qt-side input{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #2A3348;border-radius:6px;background:#1E2535;color:#F0F0F0;font:inherit}
.qt-n{font-size:11px;color:#8892B0;margin-top:8px}
.qt-main{flex:1;overflow-y:auto;padding:14px}
.qt-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:10px;align-content:start}
.qt-card{border:2px solid #d5d5d5;background:#fff;cursor:pointer;padding:5px;text-align:center;display:flex;flex-direction:column;gap:4px;border-radius:4px}
.qt-card:hover,.qt-card.on{border-color:#EDA020}
.qt-card b{font-size:11.5px;color:#111;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.2}
.qt-card i{display:block;width:100%;aspect-ratio:1/1;border:1px solid #b0b0b0}
.qt-card small{font-size:10px;color:#666;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.qt-empty{grid-column:1/-1;color:#8892B0;padding:20px;text-align:center}
.qt-pal label{display:block;color:#8892B0;font-size:12px;margin:10px 0 4px}
.qt-pal input[type=text]{width:100%;max-width:320px;box-sizing:border-box;padding:8px 10px;border:1px solid #2A3348;border-radius:6px;background:#1E2535;color:#F0F0F0}
.qt-pal input[type=color]{width:90px;height:60px;border:1px solid #2A3348;background:none;cursor:pointer;padding:0}
.qt-pal .qt-go{margin-top:16px;padding:10px 16px;border:0;border-radius:6px;background:#EDA020;color:#1a1205;font-weight:700;cursor:pointer}`;
    document.head.appendChild(st);
  }
  // opt : { value, four, api(path) -> Promise<json|null>, onPick({code, hex, nom, four}), titre }
  function open(opt) {
    css(); opt = opt || {}; const api = opt.api || (() => Promise.resolve(null));
    let four = (FOURS.find(f => N(f) === N(opt.four)) || 'STO'), mode = 'nuancier', q = '', list = [], timer = null, soc = null, offline = false;
    const ov = document.createElement('div'); ov.className = 'qt-ov';
    ov.innerHTML = '<div class="qt-box"><div class="qt-hd"><strong>' + esc(opt.titre || 'Choisir une teinte') + '</strong><small>' + (opt.value ? 'actuelle : ' + esc(opt.value) : '') + '</small><button class="qt-x" title="Fermer (Échap)">✕</button></div>' +
      '<div class="qt-bd"><div class="qt-side"></div><div class="qt-main"></div></div></div>';
    document.body.appendChild(ov);
    const side = ov.querySelector('.qt-side'), main = ov.querySelector('.qt-main');
    const close = () => { ov.remove(); document.removeEventListener('keydown', key, true); };
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } else e.stopPropagation(); };
    document.addEventListener('keydown', key, true);
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    ov.querySelector('.qt-x').onclick = close;
    const pick = t => { memo(t); close(); opt.onPick && opt.onPick({ code: t.code, hex: t.hex || '', nom: t.nom || '', four: t.four || '' }); };
    const card = t => '<button class="qt-card' + (N(opt.value) && N(opt.value) === N(t.code) ? ' on' : '') + '" data-c="' + esc(t.code) + '" title="' + esc(t.nom ? t.code + ' — ' + t.nom : t.code) + '"><b>' + esc(t.code) + '</b><i style="background:' + esc(t.hex || '#eef0f4') + '"></i>' + (t.four ? '<small>' + esc(t.four) + '</small>' : '') + '</button>';
    const wire = arr => main.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { const t = arr.find(x => x.code === b.dataset.c); if (t) pick(t); });
    function drawSide() {
      side.innerHTML = '<div class="qt-lab">FOURNISSEUR</div>' + FOURS.map(f => '<button data-f="' + f + '" class="' + (mode === 'nuancier' && f === four ? 'on' : '') + '">' + f + '</button>').join('') +
        '<div class="qt-lab">AUTRES</div><button data-m="recentes" class="' + (mode === 'recentes' ? 'on' : '') + '">Récentes</button><button data-m="palette" class="' + (mode === 'palette' ? 'on' : '') + '">Autre / Palette</button>' +
        (mode === 'nuancier' ? '<div class="qt-lab">RECHERCHE</div><input class="qt-q" placeholder="Réf. (ex : 0-001, 71, G…)" value="' + esc(q) + '"><div class="qt-n"></div>' : '');
      side.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { four = b.dataset.f; mode = 'nuancier'; drawSide(); load(); });
      side.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { mode = b.dataset.m; drawSide(); drawMain(); });
      const qi = side.querySelector('.qt-q'); if (qi) { qi.oninput = () => { q = qi.value; clearTimeout(timer); timer = setTimeout(load, 160); }; setTimeout(() => qi.focus(), 30); }
    }
    function drawMain() {
      const nEl = side.querySelector('.qt-n');
      if (mode === 'nuancier') {
        if (nEl) nEl.textContent = offline ? 'nuancier injoignable' : list.length + ' teinte' + (list.length > 1 ? 's' : '');
        main.innerHTML = '<div class="qt-grid">' + (offline ? '<div class="qt-empty">Nuancier QLYGO injoignable (connexion au serveur QLYGO ?) — utilise « Récentes » ou « Autre / Palette ».</div>' : list.length ? list.map(card).join('') : '<div class="qt-empty">Aucune teinte — tape une référence.</div>') + '</div>'; wire(list);
      } else if (mode === 'recentes') {
        const R = recentes(), S = soc || [];
        main.innerHTML = '<div class="qt-lab">LES VÔTRES (ce poste)</div><div class="qt-grid">' + (R.length ? R.map(card).join('') : '<div class="qt-empty">Aucune teinte récente pour l’instant.</div>') + '</div>' +
          '<div class="qt-lab" style="margin-top:18px">DE VOTRE SOCIÉTÉ</div><div class="qt-grid">' + (soc == null ? '<div class="qt-empty">Chargement…</div>' : S.length ? S.map(card).join('') : '<div class="qt-empty">Aucune teinte maison (elles se créent dans la page Renseignements, « Autre / Palette »).</div>') + '</div>';
        wire(R.concat(S));
        if (soc == null) api('/api/teintes-societe').then(j => { soc = (j && Array.isArray(j.teintes)) ? j.teintes : []; if (mode === 'recentes') drawMain(); }).catch(() => { soc = []; });
      } else {
        const hx = /^#[0-9a-f]{6}$/i.test(opt.hex || '') ? opt.hex : '#efe5cf';
        main.innerHTML = '<div class="qt-pal"><div style="color:#8892B0;line-height:1.5;max-width:420px">Teinte hors nuancier : donne son nom ou sa référence, puis sa couleur (elle sert au visuel).</div>' +
          '<label>Nom / référence</label><input type="text" class="qt-pn" placeholder="ex : Blanc pur, RAL 9010, réf. fournisseur"><label>Couleur</label><input type="color" class="qt-pc" value="' + hx + '"><br><button class="qt-go">Utiliser cette teinte</button></div>';
        main.querySelector('.qt-go').onclick = () => { const c = main.querySelector('.qt-pc').value.toLowerCase(), n = main.querySelector('.qt-pn').value.trim(); pick({ code: n || c, hex: c, nom: n, four: '' }); };
      }
    }
    function load() {
      if (mode !== 'nuancier') return; const f0 = four, q0 = q;
      Promise.resolve(api('/api/teintes?f=' + encodeURIComponent(f0.toUpperCase()) + '&q=' + encodeURIComponent(q0))).then(j => {
        if (f0 !== four || q0 !== q || mode !== 'nuancier') return; offline = !Array.isArray(j); list = Array.isArray(j) ? j.map(t => Object.assign({ four: f0 }, t)) : []; drawMain();
      }).catch(() => { offline = true; list = []; drawMain(); });
    }
    drawSide(); drawMain(); load();
    return { close };
  }
  // couleur EXACTE d'une référence (celle tapée dans la page Renseignements) : fournisseur du dossier d'abord, puis les autres, puis la société
  async function resolve(api, code, four) {
    const c = String(code || '').trim(); if (!c) return null; if (/^#?[0-9a-f]{6}$/i.test(c)) return { code: c, hex: (c[0] === '#' ? c : '#' + c).toLowerCase(), four: '' };
    const order = [FOURS.find(f => N(f) === N(four)) || 'STO'].concat(FOURS).filter((f, i, a) => a.indexOf(f) === i); let reached = false;
    for (const f of order) { let j = null; try { j = await api('/api/teintes?f=' + f.toUpperCase() + '&q=' + encodeURIComponent(c)); } catch (e) { } if (!Array.isArray(j)) continue; reached = true; const t = j.find(x => N(x.code) === N(c)); if (t && t.hex) return { code: t.code, hex: t.hex.toLowerCase(), four: f }; }
    try { const j = await api('/api/teintes-societe'); const t = j && Array.isArray(j.teintes) && j.teintes.find(x => N(x.code) === N(c)); if (t && t.hex) return { code: t.code, hex: t.hex.toLowerCase(), four: '' }; } catch (e) { }
    const r = recentes().find(x => N(x.code) === N(c)); if (r && r.hex) return { code: r.code, hex: r.hex, four: r.four || '' };
    return reached ? { code: c, hex: null } : null;
  }
  root.QCAD_TEINTES = { open, resolve, recentes, FOURS };
})(typeof window !== 'undefined' ? window : this);
