/* QlygoCAD — COUCHE TACTILE (tablette, écran tactile) — chargée par poc.html, plans-window.html et vue3d.html.
   Les zones de dessin de QlygoCAD écoutent la SOURIS. Sur une tablette, un doigt qui glisse ne donne pas d'événements souris
   (la page défile). Ici, dans les zones listées (ZONES), le doigt est traduit en souris :
     1 doigt qui glisse      = clic gauche maintenu (glisser une menuiserie, un objet, une poignée, un bouton ＋ vers le plan…)
     toucher bref            = clic ; deux touchers rapides = double-clic
     appui long (0,55 s)     = clic droit
     2 doigts                = déplacer la vue (bouton du milieu) ; pincer / écarter = zoom (molette)
   Ailleurs (panneaux, listes, champs), le tactile reste celui du navigateur : défilement, saisie.
   + une BARRE DE TOUCHES (Échap, Entrée, Suppr, Annuler, Rétablir, Maj, Alt) pour remplacer le clavier.
   Les zones qui écoutent déjà les événements « pointer » (vue 3D, croquis vu de dessus, cartes) n'ont besoin que de touch-action: none. */
(function () {
  'use strict';
  if (window.QCAD_TOUCH) return;
  const doc = document, TOUCH = ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;
  const ZONES = '#cv, .pg-shw, .pm-svg, .pg-head, [data-a="addm"], [data-a="objAdd"], [data-touch="mouse"]';
  const NATIVE = 'input, select, textarea, option, [contenteditable="true"], .qt-bar';
  const LONG = 550, SLOP = 8, DBL = 320;
  const mods = { shift: false, alt: false, ctrl: false };
  let st = null, g = null, dead = false, lastTap = null;

  const fire = (el, type, x, y, button, buttons, extra) => {
    if (!el) return;
    const o = Object.assign({ bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y, button: button || 0, buttons: buttons || 0, shiftKey: mods.shift, altKey: mods.alt, ctrlKey: mods.ctrl, metaKey: false, detail: type === 'dblclick' ? 2 : 1 }, extra || {});
    const ev = type === 'wheel' ? new WheelEvent('wheel', o) : new MouseEvent(type, o); if (extra && extra.qtScale) ev.qtScale = extra.qtScale; el.dispatchEvent(ev);
  };
  const under = (x, y, fb) => doc.elementFromPoint(x, y) || fb || doc.documentElement;
  // fond VIDE de l'aperçu de façade (hors mode « poser un objet ») : le doigt fait défiler la page, un toucher reste un clic (désélection)
  const scrollOk = t => t.closest('.pg-shw') && !t.closest('.pg-oplace') && (t.tagName === 'IMG' || t.classList.contains('pg-shw'));
  const zoneOf = t => (t && t.closest && !t.closest(NATIVE) && !scrollOk(t)) ? t.closest(ZONES) : null;
  const mid = T => ({ x: (T[0].clientX + T[1].clientX) / 2, y: (T[0].clientY + T[1].clientY) / 2, d: Math.hypot(T[0].clientX - T[1].clientX, T[0].clientY - T[1].clientY) });
  const clearLong = () => { if (st && st.lt) { clearTimeout(st.lt); st.lt = 0; } };

  function start1(e, t, z) {
    const x = t.clientX, y = t.clientY, target = e.target;
    st = { x, y, lx: x, ly: y, target, zone: z, down: false, long: false, lt: 0 };
    st.lt = setTimeout(() => { if (!st || st.down || g) return; st.long = true; st.lt = 0;   // APPUI LONG = clic droit
      fire(target, 'mousemove', x, y); fire(target, 'mousedown', x, y, 2, 2); fire(under(x, y, target), 'mouseup', x, y, 2, 0); fire(target, 'contextmenu', x, y, 2, 0);
      try { navigator.vibrate && navigator.vibrate(15); } catch (_) { } }, LONG);
  }
  function startPinch(e) {
    clearLong();
    if (st && st.down) fire(under(st.lx, st.ly, st.target), 'mouseup', st.lx, st.ly, 0, 0);   // un glisser en cours se termine là
    const m = mid(e.touches), el = st ? st.zone : zoneOf(e.target);
    g = { el, x: m.x, y: m.y, d0: m.d, dRef: m.d };
    if (el) { fire(el, 'mousedown', m.x, m.y, 1, 4); }   // 2 doigts = bouton du MILIEU (déplacer la vue)
    st = null;
  }

  // Le plan est souvent REDESSINÉ pendant le geste (zoom du plan masse, glisser…) : l'élément touché sort du document
  // et ses événements tactiles ne remontent plus jusqu'au document → on écoute aussi directement sur l'élément touché.
  const bound = new Set(), once = f => e => { if (e.__qt) return; e.__qt = 1; f(e); };
  const bindT = t => { if (!t || bound.has(t) || !t.addEventListener) return; bound.add(t);
    t.addEventListener('touchmove', onMove, { passive: false }); t.addEventListener('touchend', onEnd, { passive: false }); t.addEventListener('touchcancel', onEnd, { passive: false }); };
  const unbind = () => { bound.forEach(t => { t.removeEventListener('touchmove', onMove); t.removeEventListener('touchend', onEnd); t.removeEventListener('touchcancel', onEnd); }); bound.clear(); };
  doc.addEventListener('touchstart', e => {
    if (e.touches.length === 1 && (dead || g)) { if (g) fire(under(g.x, g.y, g.el), 'mouseup', g.x, g.y, 1, 0); dead = false; g = null; clearLong(); st = null; }   // UN seul doigt posé : le geste précédent est fini, même si l'iPad n'a pas dit que l'autre doigt était parti
    if (zoneOf(e.target)) bindT(e.target);
    if (dead) { if (e.touches.length >= 2 && g) e.preventDefault(); return; }
    if (e.touches.length === 1) {
      const z = zoneOf(e.target); if (!z) return;
      e.preventDefault(); start1(e, e.touches[0], z);
    } else if (e.touches.length === 2 && (st || zoneOf(e.target))) { e.preventDefault(); startPinch(e); }
  }, { passive: false, capture: true });

  const onMove = once(e => {
    if (g && e.touches.length >= 2) { e.preventDefault();
      const m = mid(e.touches); if (g.el && !g.el.isConnected) g.el = zoneOf(under(m.x, m.y));   // la vue a été redessinée (plan masse…) : on reprend le nouvel élément
      const tgt = g.el || under(m.x, m.y);
      fire(under(m.x, m.y, tgt), 'mousemove', m.x, m.y, 1, 4); g.x = m.x; g.y = m.y;
      const k = m.d / Math.max(1, g.dRef), fine = tgt && tgt.closest && tgt.closest('.pm-svg, .pg-shot');   // PINCER : un cran de molette tous les 12 % ;
      if (fine ? k > 1.025 || k < 1 / 1.025 : k > 1.12 || k < 1 / 1.12) { fire(tgt, 'wheel', m.x, m.y, 0, 0, { deltaY: k > 1 ? -100 : 100, deltaMode: 0, qtScale: fine ? k : 0 }); g.dRef = m.d; }   //   le plan masse suit les doigts exactement (qtScale)
      return; }
    if (!st) { if (g || dead) e.preventDefault(); return; }
    e.preventDefault();
    const t = e.touches[0], x = t.clientX, y = t.clientY;
    if (!st.down) { if (st.long || Math.hypot(x - st.x, y - st.y) < SLOP) return;
      clearLong(); st.down = true; fire(st.target, 'mousemove', st.x, st.y); fire(st.target, 'mousedown', st.x, st.y, 0, 1); }
    st.lx = x; st.ly = y; fire(under(x, y, st.target), 'mousemove', x, y, 0, 1);
  });
  doc.addEventListener('touchmove', onMove, { passive: false, capture: true });

  const end = e => {
    if (!e.touches.length) setTimeout(unbind, 0);
    if (g) { if (e.touches.length < 2) { fire(under(g.x, g.y, g.el), 'mouseup', g.x, g.y, 1, 0); g = null; dead = e.touches.length > 0; } e.preventDefault(); return; }
    if (dead) { if (!e.touches.length) dead = false; e.preventDefault(); return; }
    if (!st) return;
    e.preventDefault(); clearLong(); const s = st; st = null;
    if (s.long) return;
    if (s.down) { fire(under(s.lx, s.ly, s.target), 'mouseup', s.lx, s.ly, 0, 0);
      const w = s.target && s.target.closest && s.target.closest('.pg-oplace'); if (w && w.isConnected && e.type !== 'touchcancel') fire(w, 'click', s.lx, s.ly, 0, 0);   // pose d'un objet : on GLISSE le doigt pour viser (le repère s'accroche aux traits), on lâche pour poser
      return; }
    if (e.type === 'touchcancel') return;
    // TOUCHER BREF = clic (et double-clic si deux touchers rapides au même endroit)
    fire(s.target, 'mousemove', s.x, s.y); fire(s.target, 'mousedown', s.x, s.y, 0, 1); fire(s.target, 'mouseup', s.x, s.y, 0, 0); fire(s.target, 'click', s.x, s.y, 0, 0);
    const now = Date.now();
    if (lastTap && now - lastTap.t < DBL && Math.hypot(s.x - lastTap.x, s.y - lastTap.y) < 30) { fire(s.target, 'dblclick', s.x, s.y, 0, 0); lastTap = null; }
    else lastTap = { t: now, x: s.x, y: s.y };
    if (s.target && s.target.focus && s.zone && s.zone.id === 'cv') try { s.zone.focus({ preventScroll: true }); } catch (_) { }
  };
  const onEnd = once(end);
  doc.addEventListener('touchend', onEnd, { passive: false, capture: true });
  doc.addEventListener('touchcancel', onEnd, { passive: false, capture: true });
  // pas de zoom de la PAGE entière au pincer (iOS) : le zoom est celui du plan
  ['gesturestart', 'gesturechange'].forEach(k => doc.addEventListener(k, e => e.preventDefault(), { passive: false }));

  // ---- BARRE DE TOUCHES : remplace le clavier (visible sur un appareil tactile) ----
  const key = (k, o) => { const t = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : (doc.getElementById('cv') || doc);
    const ev = Object.assign({ key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, bubbles: true, cancelable: true, shiftKey: mods.shift, altKey: mods.alt, ctrlKey: mods.ctrl }, o || {});
    t.dispatchEvent(new KeyboardEvent('keydown', ev)); t.dispatchEvent(new KeyboardEvent('keyup', ev)); };
  const KEYS = [['Échap', () => key('Escape'), 'Échap : annuler la commande en cours / désélectionner'], ['↩', () => key('Enter'), 'Entrée : valider / répéter'],
    ['⌫', () => key('Delete'), 'Suppr : retirer la sélection'], ['↶', () => key('z', { ctrlKey: true }), 'Annuler (Ctrl+Z)'], ['↷', () => key('y', { ctrlKey: true }), 'Rétablir (Ctrl+Y)'],
    ['⇧', 'shift', 'Maj maintenue : reste active pour les prochains gestes (toucher de nouveau pour la relâcher)'], ['Alt', 'alt', 'Alt maintenue : glisser sans accroche'], ['Ctrl', 'ctrl', 'Ctrl maintenue (Ctrl+C / Ctrl+V : toucher Ctrl puis la lettre au clavier)']];
  const PAL = [['LIGNE', '✏️ Ligne'], ['POLYLIGNE', '〰️ Polyligne'], ['RECTANGLE', '▭ Rectangle'], ['CERCLE', '◯ Cercle'], ['DEPLACER', '✛ Déplacer'], ['COPIER', '⧉ Copier'],
    ['ROTATION', '⟳ Rotation'], ['MIROIR', '🪞 Miroir'], ['DECALER', '⇉ Décaler'], ['ECHELLE', '⤢ Échelle'], ['AJUSTER', '✂ Ajuster'], ['PROLONGER', '⟶ Prolonger'],
    ['EFFACER', '🗑 Effacer'], ['COTE', '↔ Cote'], ['TEXTE', '🅰 Texte'], ['HACHURES', '▦ Hachures'], ['ZE', '🔍 Tout voir (ZE)']];
  function bar() {
    if (doc.querySelector('.qt-bar') || !doc.body) return;
    const b = doc.createElement('div'); b.className = 'qt-bar'; b.setAttribute('role', 'toolbar');
    b.innerHTML = '<button class="qt-grip" title="Glisser pour déplacer la barre">⠿</button>' + KEYS.map((k, i) => '<button data-qk="' + i + '" title="' + k[2] + '">' + k[0] + '</button>').join('') + '<button class="qt-min" title="Replier / déplier la barre">▾</button>';
    doc.body.appendChild(b);
    // ÉDITEUR (ligne de commande présente) : ⌨ = ouvrir le clavier de l'écran sur la ligne de commande · ☰ = commandes courantes au doigt
    const cmd = doc.getElementById('cmd');
    if (cmd) { const mk = (t, ti, cls) => { const x = doc.createElement('button'); x.className = cls; x.textContent = t; x.title = ti; b.insertBefore(x, b.querySelector('.qt-min')); return x; };
      mk('⌨', 'Ouvrir le clavier sur la ligne de commande (taper une commande, une longueur, des coordonnées…)', 'qt-kb').addEventListener('click', e => { e.preventDefault(); try { cmd.focus(); cmd.click(); } catch (_) { } });
      const pal = doc.createElement('div'); pal.className = 'qt-pal'; pal.innerHTML = PAL.map(c => '<button data-c="' + c[0] + '">' + c[1] + '</button>').join(''); doc.body.appendChild(pal);
      mk('☰', 'Commandes courantes (sans clavier)', 'qt-pb').addEventListener('click', e => { e.preventDefault(); const r = b.getBoundingClientRect(); pal.style.left = Math.max(6, Math.min(innerWidth - 330, r.left)) + 'px'; pal.style.bottom = (innerHeight - r.top + 6) + 'px'; pal.classList.toggle('open'); });
      pal.addEventListener('click', e => { const x = e.target.closest('button[data-c]'); if (!x) return; pal.classList.remove('open'); cmd.value = x.dataset.c;
        cmd.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true })); }); }
    b.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
    b.querySelectorAll('[data-qk]').forEach(btn => btn.addEventListener('click', e => { e.preventDefault(); const k = KEYS[+btn.dataset.qk];
      if (typeof k[1] === 'string') { mods[k[1]] = !mods[k[1]]; btn.classList.toggle('on', mods[k[1]]); } else k[1](); }));
    b.querySelector('.qt-min').addEventListener('click', () => { b.classList.toggle('min'); b.querySelector('.qt-min').textContent = b.classList.contains('min') ? '⌨' : '▾'; });
    const gr = b.querySelector('.qt-grip'); let gd = null;   // la barre se déplace au doigt (pour ne rien cacher)
    gr.addEventListener('pointerdown', e => { gd = { x: e.clientX, y: e.clientY, r: b.getBoundingClientRect() }; gr.setPointerCapture(e.pointerId); });
    gr.addEventListener('pointermove', e => { if (!gd) return; b.style.left = Math.max(0, Math.min(innerWidth - gd.r.width, gd.r.left + e.clientX - gd.x)) + 'px'; b.style.top = Math.max(0, Math.min(innerHeight - gd.r.height, gd.r.top + e.clientY - gd.y)) + 'px'; b.style.bottom = 'auto'; b.style.transform = 'none'; });
    gr.addEventListener('pointerup', () => { gd = null; });
  }
  // COTES AU DOIGT : tout champ numérique (type="number") devient un champ texte avec le PAVÉ DE CHIFFRES (chiffres + virgule).
  // La virgule s'affiche, le code lit toujours un point (valeur interceptée sur l'élément) -> rien à changer dans les calculs.
  const VD = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  function numPad(el) {
    if (el.__qtNum || el.type !== 'number' || !el.closest('#plansPanel, .pg-full')) return; el.__qtNum = 1;   // cotes de la Création de plans
    const v = VD.get.call(el); el.type = 'text'; el.setAttribute('inputmode', 'decimal'); el.dataset.qtn = '1'; kpPrep(el);   // tablette : notre pavé, pas le clavier de l'iPad el.setAttribute('enterkeyhint', 'done'); el.autocomplete = 'off';
    Object.defineProperty(el, 'value', { configurable: true, get() { return VD.get.call(this).replace(/\s/g, '').replace(',', '.'); }, set(x) { VD.set.call(this, x == null ? '' : String(x).replace('.', ',')); } });
    el.value = v;
    el.addEventListener('input', () => { const r = VD.get.call(el), c = r.replace(/[^0-9,.\-]/g, '').replace('.', ','); if (c !== r) VD.set.call(el, c); });
  }
  // ===== PAVÉ NUMÉRIQUE QlygoCAD (mode tablette html.qt-plans) : les cotes se tapent sur NOTRE pavé, le clavier de l'iPad ne s'ouvre JAMAIS
  //   (champ en lecture seule = pas de clavier système, pas d'écran qui saute, plan toujours visible). Le code lit la valeur comme avant :
  //   à « OK » / « Suivant » / toucher ailleurs, le champ reçoit ses événements input + change, comme si on l'avait tapé.
  const KP_ON = () => doc.documentElement.classList.contains('qt-plans');
  const KP_SEL = '#plansPanel input[data-qtn]';
  // le champ est mis en lecture seule + inputmode « none » AVANT tout toucher : sinon l'iPad ouvre son clavier par-dessus le nôtre
  //   (le passer en lecture seule au moment du focus est trop tard ; un focus() venu du code — clic sur un trait du plan — aussi)
  function kpPrep(el) { if (KP_ON()) { el.readOnly = true; el.setAttribute('inputmode', 'none'); } }
  let kp = null, kpEl = null, kpFresh = false, kpOrig = '', kpT = 0;
  const kpFields = () => { numPads(doc.querySelector('#plansPanel')); return [...doc.querySelectorAll(KP_SEL)].filter(e => e.offsetParent && !e.disabled); };   // (le panneau vient peut-être d'être redessiné)
  function kpLabel(el) {
    const cd = el.closest('.pm-card'), ct = cd && cd.querySelector('.pm-ch b'), lb = el.closest('label'); if (cd && el.dataset.pc) return (ct ? ct.firstChild.textContent + ' · ' : '') + 'Vraie longueur'; if (lb) { const sp = lb.querySelector('span'); return (sp || lb).textContent.replace(/ⓘ/g, '').trim(); }
    const td = el.closest('td'), tr = el.closest('tr'), tb = el.closest('table'); if (td && tr) { const n = [...tr.children].indexOf(td), th = tb && tb.querySelectorAll('thead th')[n], c0 = tr.children[0];
      return ((c0 && c0 !== td ? [...c0.childNodes].filter(n => !(n.classList && n.classList.contains('tbm-sum'))).map(n => n.textContent).join('').trim() + ' · ' : '') + (td.dataset.l || (th && th.textContent.trim()) || '')).trim(); }
    return el.placeholder || el.title || 'Valeur'; }
  function kpShow() { if (!kp || !kpEl) return; const t = VD.get.call(kpEl); kp.querySelector('.qt-kp-l').textContent = kpLabel(kpEl);
    const v = kp.querySelector('.qt-kp-v'); v.textContent = t === '' ? '—' : t; v.classList.toggle('fresh', kpFresh && t !== ''); }
  function kpBuild() {
    if (kp) return kp; kp = doc.createElement('div'); kp.className = 'qt-kp'; kp.setAttribute('role', 'dialog');
    const K = [['1'], ['2'], ['3'], ['C', 'clr'], ['4'], ['5'], ['6'], ['−', 'neg'], ['7'], ['8'], ['9'], ['◀', 'prev'], [','], ['0'], ['⌫', 'bs'], ['▶', 'next']];   // comme une calculatrice (et comme le pavé de la fiche QLYGO) : 3 par 3, puis virgule, zéro, effacer ; la 4e colonne = le reste. Valeur et OK à gauche : le pavé reste bas, le plan se voit
    kp.innerHTML = '<div class="qt-kp-top"><div class="qt-kp-d"><small class="qt-kp-l"></small><b class="qt-kp-v"></b></div><button type="button" data-kp="ok" class="qt-kp-ok">OK ✓</button></div><div class="qt-kp-g">' +
      K.map(([t, k]) => '<button type="button" data-kp="' + (k || t) + '"' + (k ? ' class="qt-kp-f"' : '') + '>' + t + '</button>').join('') + '</div>';
    const act = k => { if (!kpEl) return; let t = VD.get.call(kpEl);
      if (k === 'ok') return kpClose(true); if (k === 'next') return kpMove(1); if (k === 'prev') return kpMove(-1);
      if (k === 'bs') { t = kpFresh ? '' : t.slice(0, -1); } else if (k === 'clr') t = ''; else if (k === 'neg') t = kpFresh ? '-' : t.startsWith('-') ? t.slice(1) : '-' + t;   // − en premier = nouvelle valeur négative
      else if (k === ',') { if (kpFresh) t = '0,'; else if (t.indexOf(',') < 0) t = (t === '' || t === '-' ? t + '0' : t) + ','; }
      else { t = kpFresh ? k : (t === '0' ? k : t === '-0' ? '-' + k : t + k); }
      kpFresh = false; VD.set.call(kpEl, t); kpShow(); };
    // un toucher ne compte qu'UNE fois (le navigateur peut envoyer ensuite un mousedown / click « de compatibilité ») ; ce clic FANTÔME,
    //   qui tomberait sur ce qui est sous le pavé après un changement de champ (titre d'étape…), est avalé
    //   (un clic qui suit un NOUVEAU toucher, lui, est voulu : taper « OK » puis aussitôt un bouton doit marcher du premier coup)
    let neuf = 0; doc.addEventListener('touchstart', e => { if (!(e.target.closest && e.target.closest('.qt-kp'))) neuf = Date.now(); }, { capture: true, passive: true });
    ['click', 'mousedown'].forEach(ty => doc.addEventListener(ty, e => { if (Date.now() - kpT < 500 && neuf <= kpT && !(e.target.closest && e.target.closest('.qt-kp'))) { e.preventDefault(); e.stopImmediatePropagation(); } }, true));
    const hit = e => { const b = e.target.closest && e.target.closest('[data-kp]'); e.preventDefault(); e.stopPropagation(); const now = Date.now();
      if (e.type !== 'touchstart' && now - kpT < 800) return; kpT = now; if (b) { b.classList.add('down'); setTimeout(() => b.classList.remove('down'), 120); act(b.dataset.kp); } };
    kp.addEventListener('touchstart', hit, { passive: false }); kp.addEventListener('mousedown', hit);
    kp.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); });
    doc.body.appendChild(kp); return kp; }
  function kpCommit() { const el = kpEl; if (!el || !el.isConnected || VD.get.call(el) === kpOrig) return false; kpOrig = VD.get.call(el);
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; }
  function kpOpen(el) {
    if (el === kpEl) return; let L = kpFields(), i = L.indexOf(el);
    if (kpEl && kpCommit()) { L = kpFields(); el = el.isConnected ? el : L[i]; }   // le champ précédent est validé (le panneau a pu se redessiner)
    if (kpEl) kpEl.classList.remove('qt-kp-on'); if (!el) return kpClose(false);
    kpBuild(); kpEl = el; kpFresh = true; kpOrig = VD.get.call(el); el.readOnly = true; el.classList.add('qt-kp-on');
    doc.documentElement.classList.add('qt-kp-open'); kp.classList.add('open'); kpShow();
    setTimeout(() => { if (kpEl === el && el.isConnected) kpVoir(el); }, 30); }
  // la case touchée au MILIEU de ce qui se voit vraiment : sous le plan (collé en haut sur une tablette debout) et au-dessus du pavé
  function kpVoir(el) { let sc = el.parentElement; while (sc && sc !== doc.body && !(/auto|scroll/.test(getComputedStyle(sc).overflowY) && sc.scrollHeight > sc.clientHeight + 1)) sc = sc.parentElement;
    if (!sc || sc === doc.body) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    const r = el.getBoundingClientRect(), b = sc.getBoundingClientRect(), k = kp.getBoundingClientRect(); let haut = Math.max(b.top, 0), bas = Math.min(b.bottom, innerHeight);
    if (k.height && k.left < r.right && k.right > r.left) bas = Math.min(bas, k.top);
    sc.querySelectorAll('.pg-c-masse,.pm-map,.tb-tnav,.pg-tabs').forEach(e => { if (e.contains(el) || getComputedStyle(e).position !== 'sticky') return; const q = e.getBoundingClientRect(), t = parseFloat(getComputedStyle(e).top) || 0; if (q.height && q.left < r.right && q.right > r.left) haut = Math.max(haut, b.top + t + q.height); });
    if (bas - haut < r.height + 8) haut = Math.max(b.top, bas - r.height - 60);
    sc.scrollBy({ top: (r.top + r.bottom) / 2 - (haut + bas) / 2, behavior: 'smooth' }); }
  function kpClose(commit) { if (commit) kpCommit(); if (kpEl) { kpEl.classList.remove('qt-kp-on'); try { kpEl.blur(); } catch (e) { } } kpEl = null;
    if (kp) kp.classList.remove('open'); doc.documentElement.classList.remove('qt-kp-open'); }
  function kpMove(d) { const pc = kpEl && kpEl.closest('.pm-card') && kpEl.dataset.pc, tw = () => pc ? L.findIndex(x => x.dataset.pc === pc && !x.closest('.pm-card')) : -1;   // depuis la fiche d'un trait : trait suivant du tableau
    let L = kpFields(), i = L.indexOf(kpEl); if (tw() >= 0) i = tw(); if (kpCommit()) L = kpFields(); const t = L[i + d]; kpEl && kpEl.classList.remove('qt-kp-on'); kpEl = null;
    if (t) kpOpen(t); else kpClose(false); }   // (pas de focus() : il rouvrirait le clavier de l'iPad)
  if (TOUCH) {
    // un TAP sur une cote ouvre le pavé SANS donner le focus au champ (touchend annulé = ni focus, ni clavier système, ni clic fantôme) ;
    //   le doigt qui glisse pour faire défiler le formulaire n'ouvre rien
    let kpTs = null; const KP_NEW = '#plansPanel input[type="number"], #plansPanel input[inputmode="decimal"]';   // champ tout juste dessiné, pas encore converti
    doc.addEventListener('touchstart', e => { const el = e.target, t = e.touches[0]; if (KP_ON() && el.matches && el.matches(KP_NEW)) numPads(el); kpTs = KP_ON() && t && el.matches && el.matches(KP_SEL) && !el.disabled ? { el, x: t.clientX, y: t.clientY } : null; }, { capture: true, passive: true });
    doc.addEventListener('touchmove', e => { const t = e.touches[0]; if (kpTs && t && Math.hypot(t.clientX - kpTs.x, t.clientY - kpTs.y) > 10) kpTs = null; }, { capture: true, passive: true });
    doc.addEventListener('touchend', e => { const s = kpTs; kpTs = null; if (!s || !s.el.isConnected) return; e.preventDefault(); kpT = Date.now(); kpPrep(s.el);
      const a = doc.activeElement; if (a && a !== doc.body && a !== s.el && a.blur) a.blur();   // un autre champ gardait le clavier ouvert
      kpOpen(s.el); }, { capture: true, passive: false });
    // focus venu d'ailleurs (code, clavier physique…) : notre pavé s'ouvre et le champ rend aussitôt le focus -> le clavier système se referme
    doc.addEventListener('focusin', e => { const el = e.target; if (KP_ON() && el.matches && el.matches(KP_NEW)) numPads(el); if (KP_ON() && el.matches && el.matches(KP_SEL)) { kpPrep(el); kpOpen(el); setTimeout(() => { if (doc.activeElement === el) try { el.blur(); } catch (x) { } }, 0); } }, true);
    const out = e => { if (!kpEl || Date.now() - kpT < 500) return; const t = e.target; if (t.closest && (t.closest('.qt-kp') || (t.matches && t.matches(KP_SEL)))) return; kpClose(true); };
    doc.addEventListener('touchstart', out, true); doc.addEventListener('mousedown', out, true);
    window.QCAD_KP = { open: kpOpen, close: kpClose, el: () => kpEl };
  }
  // champs déjà en texte « décimal » (cotes du plan masse…) : eux aussi passent sur notre pavé
  const decPad = el => { if (el.dataset.qtn || !el.closest('#plansPanel')) return; el.dataset.qtn = '1'; kpPrep(el); };
  function numPads(root) { if (root && root.querySelectorAll) { if (root.matches && root.matches('input[type="number"]')) numPad(root); root.querySelectorAll('input[type="number"]').forEach(numPad);
    if (root.matches && root.matches('input[inputmode="decimal"]')) decPad(root); root.querySelectorAll('input[inputmode="decimal"]').forEach(decPad); } }
  if (TOUCH) { const mo = new MutationObserver(L => L.forEach(m => m.addedNodes.forEach(n => n.nodeType === 1 && numPads(n))));
    const go = () => { numPads(doc.body); mo.observe(doc.body, { childList: true, subtree: true }); }; if (doc.body) go(); else doc.addEventListener('DOMContentLoaded', go); }
  const css = doc.createElement('style');
  css.textContent = '.qt-kp{position:fixed;right:max(10px,env(safe-area-inset-right,0px));bottom:max(10px,env(safe-area-inset-bottom,0px));width:min(460px,calc(50vw - 22px));z-index:100000;display:none;gap:8px;padding:8px;border-radius:14px;background:rgba(17,21,31,.97);border:1px solid #EDA020;box-shadow:0 10px 34px rgba(0,0,0,.6);touch-action:none;-webkit-user-select:none;user-select:none;font-family:Inter,system-ui,sans-serif}' +
    '.qt-kp.open{display:flex}.qt-kp-top{display:flex;flex:1;min-width:0;flex-direction:column;gap:6px}.qt-kp-d{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;padding:4px 10px;border-radius:9px;background:#0D1117;border:1px solid #2A3348}' +
    '.qt-kp-l{color:#8892B0;font-size:12px;line-height:1.3;max-height:3.9em;overflow:hidden}.qt-kp-v{color:#F0F0F0;font-size:28px;max-width:100%;overflow:hidden;font-weight:800;line-height:1.15}.qt-kp-v.fresh{background:rgba(237,160,32,.3);border-radius:4px;align-self:flex-start;padding:0 4px}' +
    '.qt-kp-g{display:grid;flex:0 0 66%;grid-template-columns:repeat(4,1fr);gap:6px}.qt-kp button{height:50px;border-radius:10px;border:1px solid #2A3348;background:#1E2535;color:#F0F0F0;font:700 22px Inter,system-ui,sans-serif;touch-action:manipulation}' +
    '.qt-kp button.qt-kp-f{background:#161B27;color:#EDA020;font-size:17px}.qt-kp button.down{background:#EDA020;color:#111}.qt-kp .qt-kp-ok{height:auto;min-height:62px;background:#EDA020;color:#111;border-color:#EDA020;font-size:18px}' +
    'html.qt-kp-open #plansPanel .pg-scroll:not(.pg-noscr),html.qt-kp-open #plansPanel .pg-sr{padding-bottom:245px!important}#plansPanel input.qt-kp-on{border-color:#EDA020!important;box-shadow:0 0 0 2px #EDA020;background:#2a2412!important}html.qt-soleil #plansPanel input.qt-kp-on{background:#FFF1D6!important;color:#0B0F17!important}html.qt-soleil .qt-kp .qt-kp-d{background:#fff;border:2px solid #1F2937}' +
    '#plansPanel input[readonly][data-qtn]{cursor:pointer;-webkit-user-select:none;user-select:none}' +
    '.pg-shw{touch-action:pan-x pan-y;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}.pg-shw.pg-oplace{touch-action:none}#cv,.pm-svg,.pg-osvg,.pg-psep,.pg-ohd,.pg-knee,.pg-shb,[data-touch="mouse"]{touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}' +
    '.qt-bar{position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:99999;display:flex;gap:4px;padding:5px;border-radius:12px;background:rgba(22,27,39,.94);border:1px solid #2A3348;box-shadow:0 6px 22px rgba(0,0,0,.45);touch-action:none;-webkit-user-select:none;user-select:none}' +
    '.qt-bar button{min-width:46px;height:42px;border-radius:9px;border:1px solid #2A3348;background:#1E2535;color:#F0F0F0;font:600 15px system-ui,sans-serif;padding:0 8px}' +
    '.qt-bar button.on{background:#EDA020;color:#10141d;border-color:#EDA020}.qt-bar .qt-grip{min-width:28px;background:transparent;border-color:transparent;color:#8892B0;cursor:grab}' +
    '.qt-bar.min button:not(.qt-min):not(.qt-grip){display:none}' +
    '.qt-pal{position:fixed;z-index:99999;display:none;grid-template-columns:repeat(3,1fr);gap:5px;padding:7px;width:320px;border-radius:12px;background:rgba(22,27,39,.97);border:1px solid #2A3348;box-shadow:0 8px 26px rgba(0,0,0,.5)}' +
    '.qt-pal.open{display:grid}.qt-pal button{height:44px;border-radius:8px;border:1px solid #2A3348;background:#1E2535;color:#F0F0F0;font:600 12.5px system-ui,sans-serif;padding:0 4px;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    // RUBAN au doigt : pas de réduction, boutons plus hauts, la rangée défile au doigt
    'html.qt-touch .ribbon{overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch}html.qt-touch .titem{height:31px;font-size:12px;padding:0 9px}html.qt-touch .titem .ic{font-size:15px;width:18px}' +
    'html.qt-touch .tfield{height:31px;font-size:11px}html.qt-touch .tfield select{height:28px;font-size:12px}html.qt-touch .titem-xl{height:66px;width:66px}html.qt-touch .rtab{padding:8px 18px;font-size:13px}' +
    'html.qt-touch #cmd{font-size:16px;min-height:34px}html.qt-touch.qt-web [data-a="detach"]{display:none}' +
    // MODE TABLETTE (qt-plans, posé par app-poc.js) : Création de plans SEULE — pas de dessin classique, barre de titre réduite à Accueil / Enregistrer
    'html.qt-plans .titlebar>button:not(#homeBtn):not(#saveBtn),html.qt-plans #planBadge,html.qt-plans #home-dev,html.qt-plans .qt-kb,html.qt-plans .qt-pb,html.qt-plans .qt-bar [data-qk="5"],html.qt-plans .qt-bar [data-qk="6"],html.qt-plans .qt-bar [data-qk="7"],' +
    'html.qt-plans #plansPanel [data-a="see"],html.qt-plans #plansPanel [data-a="x"],html.qt-plans #plansPanel [data-a="detach"],html.qt-plans #plansPanel [data-a="masse"]{display:none!important}';
  (doc.head || doc.documentElement).appendChild(css);
  // iPad : le pincer à 2 doigts ne doit pas zoomer toute la PAGE (gestes WebKit) : seul le plan zoome
  if (TOUCH) ['gesturestart', 'gesturechange'].forEach(t => doc.addEventListener(t, e => { if (doc.documentElement.classList.contains('qt-plans')) e.preventDefault(); }, { passive: false }));
  if (TOUCH) { doc.documentElement.classList.add('qt-touch'); if (!window.__TAURI__ && location.hostname !== 'tauri.localhost') doc.documentElement.classList.add('qt-web'); if (doc.body) bar(); else doc.addEventListener('DOMContentLoaded', bar); }
  window.QCAD_TOUCH = { mods, bar, TOUCH };
})();
