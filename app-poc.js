/* QlygoCAD — app-poc.js
 * Shell type "poste de travail CAO" (façon AutoCAD) : ruban, ligne de commande,
 * barre d'état, espace objet sombre + réticule. Pilote le moteur QCAD.*.
 * SAISIE EN MÈTRES : ce que l'utilisateur tape est en mètres (7 => 7 m) ;
 * en interne tout reste en millimètres réels (précision).
 */
(function () {
  const G = QCAD.geometry, R = QCAD.render, U = QCAD.units, SN = QCAD.snap;
  const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
  const dyn = $('dyn'), dynread = $('dynread'), dynedit = $('dynedit'), dyninput = $('dyninput');
  const cmd = $('cmd'), cmdhist = $('cmdhist');

  const scene = G.createScene();
  let ltOnSel = false;
  let empHover = null, empPicks = [], empMode = null, empDrag = null, _empHit = null, _empHoverT = 0;   // emprise au sol (voir « EMPRISE AU SOL »)   // type de trait réglé pour une sélection (voir resetLinetypeAfterSel)
  const view = { pxPerMm: 0.05, panXmm: -3000, panYmm: -3000, canvasW: 0, canvasH: 0 };
  let tool = 'select';
  let draft = [];
  let cursor = { x: 0, y: 0 }, rawCursor = { x: 0, y: 0 };
  let snapInfo = null, guide = null, dimHover = null, dimPreview = null, ghost = null;
  let editing = false, overCanvas = false;
  let lastScreen = { x: 0, y: 0 };
  let panning = false, panStart = null;
  let offsetDist = 200;         // mm (0,20 m par défaut)
  let pendingOffset = null;
  let lastCmd = '';
  let selected = [];            // objets sélectionnés
  let selecting = false, selStart = null, selRect = null;
  let lastSelBox = null;   // dernière zone de sélection (cadre) — sert à ÉTIRER : seuls les sommets DEDANS bougent
  let boxPending = null;        // sélection « clic → déplace → clic » (sans maintenir le bouton)
  let pasteOp = null;           // collage en cours : l'objet suit le curseur jusqu'au clic
  let currentLayer = 'calque-0';   // calque EFFECTIF (temporairement celui du trait sélectionné)
  let baseLayer = 'calque-0';      // calque CHOISI par l'utilisateur (on y revient après Échap)
  let offsetTarget = null;      // segment cible pour Décaler (si présélection)
  let gripDrag = null, hotGrip = null, hatchHover = null, hatchGaps = null, hoverEnt = null;
  let currentDimSize = 2.5;     // hauteur texte cote (mm papier)
  let op = null;                // opération en cours (move/copy/rotate/mirror)
  let circleCenter = null;      // centre en attente (outil Cercle)
  let opGhost = null, circlePreview = null;
  let shiftDown = false;        // Maj enfoncée (Ajuster <-> Prolonger)
  let altDown = false;          // Alt enfoncée (Ajuster/Prolonger intelligent)
  const SETTINGS_DEFAULTS = { bg: '#1b1f28', grid: '#3b4252', axisX: '#e06c75', axisY: '#98c379', crosshairColor: '#aeb6c6', crosshairSize: 'full', pickbox: true };
  let settings = loadSettings();
  let pages = [];               // présentations (DP02, DP04…) — affichent le dessin
  let activePage = 'model';     // 'model' = espace objet (dessin)
  let pageDrag = null, vpDrag = null, lastMidDown = 0;
  let selVp = -1;   // zone de plan sélectionnée sur une mise en page (contour jaune, zoom ciblé)
  let hatchPattern = 'lines', hatchSpacing = 300; // motif + échelle (mm) des hachures
  let trimPreview = null;       // aperçu Ajuster/Prolonger (projection colorée)
  let trimDrag = null;          // Ajuster « au lasso » : clic gauche maintenu + glisser pour effacer les traits croisés
  let history = [], redoStack = []; // pile d'annulation (Ctrl+Z / Ctrl+Y)
  let textPt = null, currentTextH = 800, txtEl = null; // outil Texte : point d'insertion + hauteur + champ de saisie
  let textStart = null, textZone = null, textZoneGhost = null; // Texte : tracé d'une ZONE (rectangle) + alignement
  function curTxtAlign() { const el = $('txtalign'); return el ? el.value : 'left'; }
  function curTxtVAlign() { const el = $('txtvalign'); return el ? el.value : 'top'; }
  let dimSeg = null;            // outil Cote : segment verrouillé (clic 1) dont on règle l'écartement
  let dimPts = [];              // outil Cote « point à point » : 1er point capturé (clic hors trait)
  // --- Nouveaux automatismes AutoCAD (v0.29) ---
  let polySides = 4;           // POLYGONE : nombre de côtés
  let filletRadius = 0, filletFirst = null;   // RACCORD (fillet) : rayon + 1er trait choisi
  let matchSrc = null;         // COPIERPROP : objet source dont on copie le style
  let alignText = null;        // ALIGNER : texte choisi, en attente du trait de référence
  let arrayPolar = null;       // RÉSEAU POLAIRE : { count, ang } en attente du centre
  let viewStack = [];          // ZOOM précédent : pile des vues
  let stretchOp = null;        // ÉTIRER : { pts:[...], base }
  let editingText = null;      // DDEDIT : entité texte en cours d'édition in-situ
  let rightDown = null;        // clic droit : répéter la dernière commande

  function $(id) { return document.getElementById(id); }
  const isOn = id => $(id).classList.contains('active');
  // BYLAYER par défaut : si la couleur de la barre = couleur du calque courant, on n'impose
  // AUCUNE couleur propre (color:null) -> le trait suit TOUJOURS la couleur du calque (jamais
  // de version « figée » qui pourrait paraître plus fade). Couleur propre seulement si
  // l'utilisateur a choisi une couleur DIFFÉRENTE du calque (= modification manuelle).
  function bylayerColor() {
    const tc = ($('color').value || '').toLowerCase(), lc = ((layerById(currentLayer) || {}).color || '').toLowerCase();
    return (tc && tc === lc) ? null : $('color').value;
  }
  // Épaisseur BYLAYER : si la barre = épaisseur du calque courant, on n'impose rien
  // (null) -> le trait prend TOUJOURS l'épaisseur de son calque (chaque calque garde la sienne).
  function bylayerPen() {
    const tp = parseFloat($('pen').value), lp = (layerById(currentLayer) || {}).penMm;
    return (lp != null && Math.abs(tp - lp) < 1e-6) ? null : tp;
  }
  function opts() { return { color: bylayerColor(), penMm: bylayerPen(), layer: currentLayer, dash: $('linetype') ? $('linetype').value : 'solid' }; }

  // ---------- Calques (visibilité / gel / verrou) ----------
  function layerById(id) { return scene.layers.find(l => l.id === id) || scene.layers[0]; }
  function layVisible(id) { const l = layerById(id); return l.visible && !l.frozen; }
  // SÉLECTIONNABLE : même verrouillé, on peut le sélectionner (pour voir son calque)
  // et s'y accrocher. MODIFIABLE : seulement si non verrouillé (déplacement/édition).
  function layPickable(id) { const l = layerById(id); return l.visible && !l.frozen; }
  function layMovable(id) { const l = layerById(id); return l.visible && !l.frozen && !l.locked; }
  function visibleScene() { const m = {}; for (const l of scene.layers) m[l.id] = l.visible && !l.frozen; return { layers: scene.layers, entities: scene.entities.filter(e => m[e.layer] && !e._lib) }; }
  // Scène POUR L'IMPRESSION : exclut en plus les calques « guides » (noPrint) et les entités guides.
  function printableScene() { const m = {}; for (const l of scene.layers) m[l.id] = l.visible && !l.frozen && !l.noPrint; return { layers: scene.layers, entities: scene.entities.filter(e => m[e.layer] && !e._lib && !e.noPrint) }; }
  function pickScene() { return { layers: scene.layers, entities: scene.entities.filter(e => layPickable(e.layer) && entInView(e)) }; }
  // Entités PICKABLES proches d'un point (fenêtre locale). Indispensable pour que
  // l'accrochage/osnap ne calcule pas en O(n²) sur 100k+ entités (sinon crash instantané).
  function pickFlagMap() { const m = {}; for (const l of scene.layers) m[l.id] = l.visible && !l.frozen; return m; }

  // ---------- Index spatial (grille de hachage) ----------
  // Sans ça, chaque survol/accroche/zoom parcourait les 135 000 entités (O(n)) =>
  // ça rame « de fou ». L'index range les entités par cellules ; une requête ne
  // regarde que les cellules proches -> survol/accroche/culling fluides (O(k)).
  let gridIndex = null, gridBuiltV = -1, gridBuiltLen = -1;
  function markSceneDirty() { scene._v = (scene._v || 0) + 1; }
  function indexStale() { return gridBuiltV !== (scene._v || 0) || gridBuiltLen !== scene.entities.length || !gridIndex; }
  function buildIndex() {
    const ents = scene.entities; gridBuiltLen = ents.length;
    let minX = 1e18, minY = 1e18, maxX = -1e18, maxY = -1e18;
    for (let i = 0; i < ents.length; i++) { const b = R._bbox(ents[i]); if (b[0] < -1e16) continue; if (b[0] < minX) minX = b[0]; if (b[1] < minY) minY = b[1]; if (b[2] > maxX) maxX = b[2]; if (b[3] > maxY) maxY = b[3]; }
    gridBuiltV = scene._v || 0;
    if (!(maxX > minX && maxY > minY) || !ents.length) { gridIndex = null; return; }
    const cols = Math.max(1, Math.min(600, Math.round(Math.sqrt(ents.length / 3)) || 1));
    const cw = (maxX - minX) / cols || 1, ch = (maxY - minY) / cols || 1;
    const cells = new Map(), big = [];
    for (let i = 0; i < ents.length; i++) {
      const e = ents[i]; e._ix = i;   // ordre d'insertion (pour « le plus récent sélectionnable en premier »)
      const b = R._bbox(e); if (b[0] < -1e16) continue;
      const x0 = Math.floor((b[0] - minX) / cw), x1 = Math.floor((b[2] - minX) / cw), y0 = Math.floor((b[1] - minY) / ch), y1 = Math.floor((b[3] - minY) / ch);
      if ((x1 - x0) > cols * 0.5 || (y1 - y0) > cols * 0.5) { big.push(e); continue; }   // entité très étendue : liste à part
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) { const k = cx * 100000 + cy; let a = cells.get(k); if (!a) { a = []; cells.set(k, a); } a.push(e); }
    }
    gridIndex = { cells, big, minX, minY, cw, ch, cols };
  }
  // Renvoie les entités candidates recouvrant la fenêtre [x0,y0,x1,y1] (surensemble).
  function queryIndex(x0, y0, x1, y1) {
    if (indexStale()) buildIndex();
    const g = gridIndex; if (!g) return scene.entities;
    const cx0 = Math.floor((x0 - g.minX) / g.cw), cx1 = Math.floor((x1 - g.minX) / g.cw), cy0 = Math.floor((y0 - g.minY) / g.ch), cy1 = Math.floor((y1 - g.minY) / g.ch);
    // Fenêtre couvrant tout l'index : on rend directement la scène (zoom arrière).
    if (cx0 <= 0 && cy0 <= 0 && cx1 >= g.cols - 1 && cy1 >= g.cols - 1) return scene.entities;
    const out = g.big.slice(); const seen = out.length ? new Set(out) : new Set();
    for (let cx = Math.max(0, cx0); cx <= Math.min(g.cols, cx1); cx++) for (let cy = Math.max(0, cy0); cy <= Math.min(g.cols, cy1); cy++) {
      const a = g.cells.get(cx * 100000 + cy); if (!a) continue;
      for (let i = 0; i < a.length; i++) { const e = a[i]; if (!seen.has(e)) { seen.add(e); out.push(e); } }
    }
    return out;
  }
  function nearScene(pt, padMm) {
    const r = padMm != null ? padMm : (50 / view.pxPerMm);
    const x0 = pt.x - r, y0 = pt.y - r, x1 = pt.x + r, y1 = pt.y + r, out = [], pick = pickFlagMap();
    const cand = queryIndex(x0, y0, x1, y1);
    for (let i = 0; i < cand.length; i++) { const e = cand[i]; if (!pick[e.layer] || !entInView(e)) continue; const b = R._bbox(e); if (b[2] < x0 || b[0] > x1 || b[3] < y0 || b[1] > y1) continue; out.push(e); }
    return { layers: scene.layers, entities: out };
  }
  // Scène réduite aux entités visibles DANS la fenêtre d'affichage (pour le cache).
  function cullScene() {
    const W = view.canvasW, H = view.canvasH;
    const x0 = view.panXmm, y0 = view.panYmm, x1 = view.panXmm + W / view.pxPerMm, y1 = view.panYmm + H / view.pxPerMm;
    const pad = Math.max(1, (x1 - x0) * 0.04);
    const cand = queryIndex(x0 - pad, y0 - pad, x1 + pad, y1 + pad);
    const m = {}; for (const l of scene.layers) m[l.id] = l.visible && !l.frozen;   // en Objet, on voit tout (y compris le calque « Zones liées »)
    // Pendant les outils Hachures ET Cote, on MASQUE aussi les traits blancs d'aide
    // (guides très clairs — le quadrillage) pour qu'ils ne gênent pas la sélection /
    // la cote intelligente (ils fausseraient le point le plus proche). Rétabli en quittant.
    const hideWhite = (tool === 'hatch' || tool === 'dim');
    const out = [];
    for (let i = 0; i < cand.length; i++) {
      const e = cand[i]; if (!m[e.layer] || !entInView(e)) continue;
      if (hideWhite && hiddenWhileHatching(e)) continue;   // quadrillage + traits blancs d'aide
      out.push(e);
    }
    return { layers: scene.layers, entities: out };
  }
  function nearEnt(ent) { const b = R._bbox(ent), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, r = Math.max(b[2] - b[0], b[3] - b[1]) / 2 + 50 / view.pxPerMm; return nearScene({ x: cx, y: cy }, r).entities; }
  function scaleDenom() { return parseInt($('scale').value, 10); }
  function tolMm() { return 12 / view.pxPerMm; }
  // Tolérance de SÉLECTION serrée (précision au pixel près) : on ne capte qu'un seul
  // trait, celui réellement sous le curseur, même quand plusieurs se côtoient.
  function selTolMm() { return 3 / view.pxPerMm; }
  const M = v => v * 1000;        // mètres -> mm
  const fmtM = mm => (mm / 1000).toFixed(2).replace('.', ',');
  const fmtM3 = mm => (mm / 1000).toFixed(3).replace('.', ',');

  function activePoint() {
    if (tool === 'line' && draft.length) return draft[draft.length - 1];   // chaîne : on part du dernier point posé
    if ((tool === 'polyline' || tool === 'arc' || tool === 'dist' || tool === 'area') && draft.length) return draft[draft.length - 1];
    if ((tool === 'rect' || tool === 'polygon') && draft.length) return draft[0];
    return null;
  }

  function resize() {
    const r = cv.parentElement.getBoundingClientRect();
    cv.width = r.width; cv.height = r.height;
    view.canvasW = r.width; view.canvasH = r.height; paint();
  }
  // Ruban à l'ÉCHELLE : on garde une seule rangée de sections et on la réduit
  // proportionnellement pour tenir sur toute la largeur -> mêmes proportions sur
  // petit et grand écran, et la zone de travail garde toute la place qui reste.
  function fitRibbon() {
    const rp = $('rpanels'); if (!rp) { resize(); return; }
    rp.style.transform = 'none'; rp.style.height = 'auto';
    const natW = rp.scrollWidth || rp.offsetWidth, natH = rp.scrollHeight || rp.offsetHeight;
    const avail = document.documentElement.clientWidth || window.innerWidth;
    let s = natW > 0 ? Math.min(1, avail / natW) : 1; if (!isFinite(s) || s <= 0) s = 1;
    if (document.documentElement.classList.contains('qt-touch')) s = 1;   // tablette : boutons à taille du doigt, le ruban défile (engine/touch.js)
    rp.style.transform = 'scale(' + s + ')';
    rp.style.height = Math.ceil(natH * s) + 'px';
    resize();
  }
  window.addEventListener('resize', fitRibbon);

  function previewPts() {
    if (ghost) return ghost;
    if (!draft.length) return null;
    if (tool === 'rect') { const a = draft[0], c = cursor; return [a, { x: c.x, y: a.y }, c, { x: a.x, y: c.y }, a]; }
    if (tool === 'polygon') { const g = G.regularPolygon(draft[0].x, draft[0].y, cursor.x, cursor.y, polySides); return g.concat([g[0]]); }
    if (tool === 'arc') { if (draft.length === 1) return [draft[0], cursor]; return G.arc3(draft[0], draft[1], cursor); }
    if (tool === 'area' && draft.length >= 2) { return draft.concat([cursor, draft[0]]); }  // aperçu fermé
    return draft.concat([cursor]);
  }

  // Cache du dessin STATIQUE : on ne le reconstruit que si la vue/les entités
  // changent. Le mouvement de souris ne redessine que la surcouche (réticule,
  // survol, aperçus) -> fluide même à 100k+ entités (comme AutoCAD).
  const cacheCv = document.createElement('canvas'); const cacheCtx = cacheCv.getContext('2d'); let cacheDirty = true;
  function sceneOpts() { return { dark: true, theme: theme(), grid: isOn('grid'), gridStepMm: 1000, axes: true }; }
  function overlayOpts() {
    return {
      dark: true, theme: theme(), ucs: true,
      preview: previewPts(), snap: snapInfo, guide, dimHover, dimPreview, selected, selRect, hatchHover, hatchGaps: (tool === 'hatch' ? hatchGaps : null), hotGrip, opGhost, circlePreview, hoverEnt: (['select', 'fillet', 'matchprop', 'align'].indexOf(tool) >= 0 ? hoverEnt : null),
      // Le réticule suit la SOURIS ; la précision vient du marqueur d'accroche (snap) placé,
      // lui, exactement sur le point. (Coller le réticule au point le « bloquait » après annulation.)
      crosshair: overCanvas && !panning ? { x: lastScreen.x, y: lastScreen.y, color: settings.crosshairColor, size: settings.crosshairSize, pickbox: settings.pickbox } : null
    };
  }
  function rebuildCache() {
    if (cacheCv.width !== cv.width || cacheCv.height !== cv.height) { cacheCv.width = cv.width; cacheCv.height = cv.height; }
    R.drawScene(cacheCtx, cullScene(), view, sceneOpts()); cacheDirty = false;
  }
  function paint() {            // changement réel (vue, entités, calques) : reconstruit le cache
    if (ltOnSel && !selected.length) resetLinetypeAfterSel();
    if (activePage !== 'model') return paintPage();
    rebuildCache();
    ctx.drawImage(cacheCv, 0, 0);
    R.drawOverlay(ctx, { layers: scene.layers }, view, overlayOpts());   // surcouche : pas besoin des entités
    drawTrimOverlay(); drawEmpOverlay(); drawPmOverlay(); drawPgHover();
  }
  function paintOverlay() {     // mouvement souris : réutilise le cache, redessine la surcouche
    if (activePage !== 'model') return paintPage();
    if (cacheDirty || cacheCv.width !== cv.width || cacheCv.height !== cv.height) rebuildCache();
    ctx.drawImage(cacheCv, 0, 0);
    R.drawOverlay(ctx, { layers: scene.layers }, view, overlayOpts());
    drawTrimOverlay(); drawEmpOverlay(); drawPmOverlay(); drawPgHover();
  }
  // Peinture coalescée : pour le pan / zoom à la molette, on ne reconstruit le cache
  // qu'une fois par frame (sinon une rafale de 10 events = 10 redessins -> saccades).
  let paintScheduled = false;
  function requestPaint() { if (paintScheduled) return; paintScheduled = true; requestAnimationFrame(() => { paintScheduled = false; paint(); }); }

  // Priorité façon AutoCAD : accrochage OBJET > Ortho/Polaire STRICT > aimant grille.
  // (Seul l'accrochage objet peut "sortir" de l'Ortho ; la grille, jamais.)
  function snapPoint(raw, from) {
    snapInfo = null; guide = null;
    if (isOn('osnap')) {
      const sc = nearScene(raw);
      // Accrochage aux points du tracé EN COURS (ligne/polyligne) : extrémités + milieux
      // des segments déjà posés -> on peut refermer une polyligne sur son 1er point.
      if (draft.length >= 2 && ['polyline', 'line', 'arc', 'polygon', 'area'].indexOf(tool) >= 0) sc.entities = sc.entities.concat([{ type: 'polyline', points: draft, closed: false, layer: '__draft' }]);
      const hit = SN.query(sc, raw, tolMm(), { from, grid: false, types: { end: true, mid: true, center: true, quadrant: true, inter: true, perp: true, near: isOn('osnapnear'), grid: false } });
      if (hit) { snapInfo = hit; return { x: hit.x, y: hit.y }; }
    }
    if (from && (isOn('ortho') || isOn('polar'))) { const c = SN.constrain(from, raw, isOn('ortho') ? 90 : 45); guide = { from, to: c }; return c; }
    if (isOn('snap')) { snapInfo = { x: Math.round(raw.x / 100) * 100, y: Math.round(raw.y / 100) * 100, type: 'grid' }; return { x: snapInfo.x, y: snapInfo.y }; }
    return raw;
  }
  function compute(sx, sy) { const raw = R.screenToWorld(view, sx, sy); rawCursor = raw; return snapPoint(raw, activePoint()); }

  // ---------- Souris ----------
  cv.addEventListener('mouseenter', () => { overCanvas = true; });
  cv.addEventListener('mouseleave', () => { overCanvas = false; hoverEnt = null; hideDyn(); if (typeof hideHoverLen === 'function') hideHoverLen(); paint(); });

  cv.addEventListener('mousemove', e => {
    const r = cv.getBoundingClientRect();
    lastScreen = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (activePage !== 'model') return pageMouseMove(e);
    if (panning && panStart) {
      view.panXmm = panStart.px - (e.clientX - panStart.sx) / view.pxPerMm;
      view.panYmm = panStart.py + (e.clientY - panStart.sy) / view.pxPerMm; requestPaint(); return;
    }
    if (pasteOp) { cursor = pasteOp.pgMenu ? pgPastePt(R.screenToWorld(view, lastScreen.x, lastScreen.y)) : compute(lastScreen.x, lastScreen.y); $('coords').textContent = fmtM3(cursor.x) + ' , ' + fmtM3(cursor.y) + ' m'; updatePasteGhost(); paintOverlay(); return; }
    if (pgMDrag) { pgMenuMove(e.shiftKey); return; }
    if (pgSDrag) { pgSepMove(); return; }
    if (tool === 'select' && pgHoverMove()) return;
    if (tool === 'select') return handleSelectMove();
    if (op) return opMove();
    if (tool === 'circle') return circleMove();
    if (tool === 'text' && textStart) { const raw = snapPoint(R.screenToWorld(view, lastScreen.x, lastScreen.y), null); textZoneGhost = { a: textStart.w, b: raw }; $('coords').textContent = fmtM3(raw.x) + ' , ' + fmtM3(raw.y) + ' m'; paintOverlay(); return; }
    if (tool === 'trim') return trimDrag ? trimDragMove(e) : hoverTrim(e);
    if (tool === 'dim') return hoverDim();
    if (tool === 'offset') return hoverOffset();
    if (tool === 'hatch') return hoverHatch();
    if (tool === 'emprise') return hoverEmp();
    if (tool === 'pgmasse') return pmHover();
    if (tool === 'stretch' && stretchOp && stretchOp.base) return stretchMove();
    if ((tool === 'zoomwin' || (tool === 'stretch' && !stretchOp)) && selecting && selStart) {
      const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y); selRect = { a: selStart.w, b: raw, crossing: true };
      $('coords').textContent = fmtM3(raw.x) + ' , ' + fmtM3(raw.y) + ' m'; paintOverlay(); return;
    }
    if (tool === 'fillet' || tool === 'matchprop' || tool === 'align') {
      const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y);
      hoverEnt = (tool === 'fillet') ? pickLineEnt(raw) : (tool === 'align' && !alignText) ? pickTextAt(raw) : (tool === 'align') ? pickLineEnt(raw) : pickAnyAt(raw);
      $('coords').textContent = fmtM3(raw.x) + ' , ' + fmtM3(raw.y) + ' m'; paintOverlay(); return;
    }
    cursor = compute(lastScreen.x, lastScreen.y);
    // Survol en mode Sélection : on met en évidence le SEUL trait sous le curseur
    // (pick au pixel près) pour montrer exactement ce qui sera sélectionné au clic.
    if (tool === 'select' && !gripDrag && !boxPending && !selecting && !pasteOp) {
      hoverEnt = pickAnyAt(R.screenToWorld(view, lastScreen.x, lastScreen.y));
    } else if (tool === 'select') { hoverEnt = null; }
    $('coords').textContent = fmtM3(cursor.x) + ' , ' + fmtM3(cursor.y) + ' m' + (snapInfo ? '  [' + frType(snapInfo.type) + ']' : '');
    if (activePoint() && !editing) showPassive(); else if (!activePoint() && !editing) hideDyn(); else if (editing) placeDyn();
    paintOverlay();
  });

  function perpSigned(pt, a, b) { const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L; return (pt.x - a.x) * nx + (pt.y - a.y) * ny; }
  function _sameSeg(c, d, a, b) {
    const eq = (p, q) => Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.y - q.y) < 1e-6;
    return (eq(c, a) && eq(d, b)) || (eq(c, b) && eq(d, a));
  }
  // COTE INTELLIGENTE (Alt) : depuis le bout du trait le plus proche du curseur, on
  // prolonge dans l'axe du trait jusqu'au PROCHAIN obstacle, et on cote CETTE extension
  // (ex. le bout d'un mur jusqu'à la limite de terrain) — sans tracer de trait d'aide.
  // Un calque est un « quadrillage » si son nom l'indique (quadrillage/grille/grid/trame).
  // UNE SEULE RÈGLE pour l'écran ET la détection de zone (comme le « jeu de contours » d'AutoCAD
  // = tout ce qui est VISIBLE) : pendant Hachures/Cote, on masque le quadrillage et les traits
  // blancs/très clairs d'aide. Ce qui est masqué à l'écran ne doit JAMAIS fermer une zone.
  function hiddenWhileHatching(e) {
    if (isGridLayer(e.layer)) return true;
    if ((e.type === 'line' || e.type === 'polyline') && !e.closed && isBackgroundFill(e.color || (layerById(e.layer) || {}).color || '#000000')) return true;
    return false;
  }
  function isGridLayer(layerId) {
    const l = layerById(layerId); if (!l) return false;
    return /quadrill|grille|\bgrid\b|trame/i.test(l.name || '');
  }
  // Retire le quadrillage d'une scène — calque « quadrillage » ET traits blancs d'aide —
  // pour que la cote (intelligente ou non) ne s'y accroche jamais, seulement aux vrais traits.
  function noGridScene(sc) {
    return {
      layers: sc.layers,
      entities: sc.entities.filter(e => !isGridLayer(e.layer) &&
        !((e.type === 'line' || e.type === 'polyline') && !e.closed &&
          isBackgroundFill(e.color || (layerById(e.layer) || {}).color || '#000000')))
    };
  }
  // inward = true -> RÉTRÉCIR : l'extrémité côté curseur recule jusqu'au trait le plus proche
  // rencontré en allant vers l'autre extrémité (sans jamais l'atteindre).
  function smartDimExtension(seg, cursor, inward) {
    const a = { x: seg.a.x, y: seg.a.y }, b = { x: seg.b.x, y: seg.b.y };
    const da = Math.hypot(cursor.x - a.x, cursor.y - a.y), db = Math.hypot(cursor.x - b.x, cursor.y - b.y);
    const end = da <= db ? a : b, other = da <= db ? b : a;
    let ux = end.x - other.x, uy = end.y - other.y; const L = Math.hypot(ux, uy) || 1; ux /= L; uy /= L;
    if (inward) { ux = -ux; uy = -uy; }
    const maxD = inward ? L - 1 : Infinity;
    const FAR = 1e8, far = { x: end.x + ux * FAR, y: end.y + uy * FAR };
    const R0 = Math.max(80000, Math.max(view.canvasW, view.canvasH) / view.pxPerMm * 1.2);
    let bestD = Infinity;
    for (const o of noGridScene(nearScene(end, R0)).entities) {
      if (o.type === 'dim' || o.type === 'hatch' || o.type === 'image' || o.type === 'text') continue;
      for (const [c, d] of SN.entitySegments(o)) {
        if (_sameSeg(c, d, seg.a, seg.b)) continue;   // ignore le trait survolé lui-même
        const t = SN.rayParam(end, far, c, d);
        if (t == null || t <= 1e-12) continue;        // seulement VERS L'AVANT (sortant)
        const dd = t * FAR;
        if (dd > 1 && dd < bestD && dd < maxD) bestD = dd;   // >1 mm : pas l'extrémité elle-même
      }
    }
    if (!isFinite(bestD)) return null;
    return { a: { x: end.x, y: end.y }, b: { x: end.x + ux * bestD, y: end.y + uy * bestD } };
  }
  function hoverDim() {
    const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y);
    if (dimSeg) {   // segment choisi : on règle l'écartement en suivant le curseur
      const off = perpSigned(raw, dimSeg.a, dimSeg.b);
      dimHover = { a: dimSeg.a, b: dimSeg.b };
      dimPreview = { type: 'dim', points: [dimSeg.a, dimSeg.b], offMm: off, color: '#b9375e', textMm: currentDimSize };
      dynread.innerHTML = '📏 <b>' + fmtM(dist(dimSeg.a, dimSeg.b)) + ' m</b> — écartement ' + fmtM(Math.abs(off)) + ' m · <b>cliquez pour poser</b>';
      editMode(false); dyn.style.display = 'block'; placeDyn();
    } else if (dimPts.length) {   // mode « point à point » : 2e point en cours (accroché)
      const p = snapPoint(raw, dimPts[0]);
      dimHover = { a: dimPts[0], b: p };
      dimPreview = null;
      dynread.innerHTML = '📏 point à point : <b>' + fmtM(dist(dimPts[0], p)) + ' m</b> — cliquez le 2e point';
      editMode(false); dyn.style.display = 'block'; placeDyn();
    } else {
      // Maj enfoncée -> on N'ACCROCHE PAS le trait : mode « point à point » (on vise un point).
      const seg = shiftDown ? null : SN.pickSegment(noGridScene(nearScene(raw)), raw, 10 / view.pxPerMm);
      const ext = (seg && altDown) ? smartDimExtension(seg, raw) : null;
      if (ext) {
        const side = sideOf(raw, ext);
        dimHover = { a: ext.a, b: ext.b };
        dimPreview = { type: 'dim', points: [ext.a, ext.b], offMm: side * 800, color: '#b9375e', textMm: currentDimSize };
        dynread.innerHTML = '📏✦ <b>' + fmtM(dist(ext.a, ext.b)) + ' m</b> — cote intelligente (prolongation jusqu’à l’obstacle) · cliquez pour poser';
        editMode(false); dyn.style.display = 'block'; placeDyn();
      } else if (seg) {
        const side = sideOf(raw, seg);
        dimHover = { a: seg.a, b: seg.b };
        dimPreview = { type: 'dim', points: [seg.a, seg.b], offMm: side * 800, color: '#b9375e', textMm: currentDimSize };
        dynread.innerHTML = '📏 <b>' + fmtM(dist(seg.a, seg.b)) + ' m</b> — cliquez le trait à coter · <b>Maj</b> = point à point · <b>Alt</b> = prolongation';
        editMode(false); dyn.style.display = 'block'; placeDyn();
      } else {
        // mode point : on montre l'accroche du 1er point (Maj force ce mode même sur un trait)
        snapPoint(raw, null); dimHover = dimPreview = null;
        dynread.innerHTML = '📏 ' + (shiftDown ? '<b>Maj</b> — ' : '') + 'cliquez un point (cote point à point)';
        editMode(false); dyn.style.display = 'block'; placeDyn();
      }
    }
    $('coords').textContent = fmtM3(raw.x) + ' , ' + fmtM3(raw.y) + ' m'; paintOverlay();
  }

  function footOnSeg(P, A, B) { const dx = B.x - A.x, dy = B.y - A.y, L2 = dx * dx + dy * dy || 1; let t = ((P.x - A.x) * dx + (P.y - A.y) * dy) / L2; t = Math.max(0, Math.min(1, t)); return { x: A.x + t * dx, y: A.y + t * dy }; }
  function circlePoly(c, r) { const n = 64, p = []; for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI; p.push({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r }); } return p; }
  // DÉCALER : gère un segment simple, une POLYLIGNE entière (bloc) et un CERCLE.
  function hoverOffset() {
    const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y);
    const ent = offsetTarget || SN.pickEntity(nearScene(raw), raw, 10 / view.pxPerMm);
    pendingOffset = null; ghost = null; dimHover = null;
    if (ent && ent.type === 'circle' && ent.center) {
      const side = (dist(raw, ent.center) >= ent.r) ? 1 : -1, nr = ent.r + side * offsetDist;
      if (nr > 1) { pendingOffset = { kind: 'circle', center: { x: ent.center.x, y: ent.center.y }, r: nr, src: ent }; ghost = circlePoly(ent.center, nr).concat([{ x: ent.center.x + nr, y: ent.center.y }]); }
    } else if (ent && ent.points && ent.points.length >= 2) {
      const p = ent.points, m = ent.closed ? p.length : p.length - 1; let be = null, bd = Infinity;
      for (let i = 0; i < m; i++) { const a = p[i], b = p[(i + 1) % p.length], f = footOnSeg(raw, a, b), d = dist(raw, f); if (d < bd) { bd = d; be = { a, b }; } }
      if (be) {
        const side = sideOf(raw, be);
        if (p.length > 2 || ent.closed) {
          const npts = G.offsetPolyline(p, !!ent.closed, side * offsetDist);
          if (npts) { pendingOffset = { kind: 'poly', points: npts, closed: !!ent.closed, src: ent }; ghost = ent.closed ? npts.concat([npts[0]]) : npts; }
        } else { const off = SN.offset(be.a, be.b, side * offsetDist); pendingOffset = { kind: 'seg', a: off.a, b: off.b, src: ent }; ghost = [off.a, off.b]; }
        dimHover = { a: be.a, b: be.b };
      }
    }
    if (pendingOffset) { if (!editing) { dynread.innerHTML = '⇥ Décaler : <b>' + fmtM(offsetDist) + ' m</b> — cliquez le côté (tape une distance pour changer)'; editMode(false); dyn.style.display = 'block'; placeDyn(); } }
    else if (!editing) hideDyn();
    $('coords').textContent = fmtM3(raw.x) + ' , ' + fmtM3(raw.y) + ' m'; paintOverlay();
  }

  // ---------- Hachures : masquage temporaire du quadrillage + calques de zones ----------
  // Pendant qu'on hachure, on masque le quadrillage de fond et les calques de
  // « zones »/guides (ex. Zones liées, un calque « Quadrillage »…) : ils n'entrent
  // plus dans la détection du contour et ne gênent plus le remplissage. Tout est
  // rétabli dès qu'on quitte l'outil Hachures.
  let hatchHidden = null;
  function enterHatchHide() {
    if (hatchHidden) return;
    const rec = { grid: isOn('grid'), layers: [] };
    if (rec.grid) { const g = $('grid'); if (g) g.classList.remove('active'); }
    scene.layers.forEach(l => {
      const nm = l.name || '';
      const hideIt = l.id === MEP_LAYER_ID || /quadrill/i.test(nm) || /zones?\s*li/i.test(nm) || /zone.*trait|trait.*zone/i.test(nm);
      if (hideIt && l.visible) { rec.layers.push(l.id); l.visible = false; }
    });
    hatchHidden = rec;
    if (rec.grid || rec.layers.length) { renderLayerSelect(); renderLayersPanel(); paint(); echo('▦ Quadrillage et calques de zones masqués le temps de hachurer (rétablis en quittant l’outil).'); }
  }
  function exitHatchHide() {
    if (!hatchHidden) return;
    const rec = hatchHidden; hatchHidden = null;
    if (rec.grid && !isOn('grid')) { const g = $('grid'); if (g) g.classList.add('active'); }
    rec.layers.forEach(id => { const l = scene.layers.find(x => x.id === id); if (l) l.visible = true; });
    if (rec.grid || rec.layers.length) { renderLayerSelect(); renderLayersPanel(); paint(); }
  }
  function hoverHatch() {
    const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y);
    // La zone à hachurer peut être GRANDE (toute une façade) : on cherche le contour
    // sur toute l'étendue VISIBLE, pas juste autour du curseur (sinon les bords
    // éloignés de la zone manquent et aucun contour fermé n'est trouvé).
    const padMm = Math.max(view.canvasW, view.canvasH) / view.pxPerMm;
    // Les TRAITS BLANCS D'AIDE (guides blancs/très clairs, quel que soit leur calque)
    // n'entrent PAS dans la détection du contour : ils ne bloquent plus le remplissage.
    const near = nearScene(raw, padMm);
    // #3 — On n'exclut PLUS les traits blancs/clairs de la détection de zone : ça écartait à tort
    // la LIMITE SÉPARATIVE (souvent sur un calque blanc), qui ferme pourtant le bâtiment à gauche.
    // Résultat : 3 traits + la limite = zone fermée hachurable, sans retracer le 4e côté par-dessus.
    // On n'écarte que les guides NON IMPRIMABLES (noPrint) ET tout ce qui est MASQUÉ à l'écran
    // (calque invisible/gelé — dont les traits d'aide auto-masqués par enterHatchHide). Sinon un
    // trait d'aide INVISIBLE fermait quand même une petite zone -> contour trop petit. La hachure ne
    // doit « voir » que ce que l'utilisateur voit (nearScene filtre par calque sélectionnable, pas visible).
    const hatchScene = { layers: near.layers, entities: near.entities.filter(e => !e.noPrint && layVisible(e.layer) && !hiddenWhileHatching(e)) };   // = exactement ce qui est dessiné à l'écran
    // Détection de la ZONE FERMÉE réelle (contour de traits qui se relient), avec une petite
    // tolérance de soudure (~8 px à l'écran, plafonnée 40 mm) pour les coins pas tout à fait joints.
    // Recherche SANS limite de taille (boîte autour du clic qui s'agrandit jusqu'à contenir toute la
    // zone) : avant, seuls les 1000 traits les plus proches étaient gardés -> sur une grande zone
    // dense, les murs lointains disparaissaient et rien ne se posait.
    // PRÉCISION STRICTE (demande utilisateur — plans de précision) : deux traits ne se raccordent que
    // s'ils se touchent RÉELLEMENT, à 1 mm près. AUCUN soudage des jours (gap = 0).
    const reg = SN.findRegionAuto(hatchScene, raw, 1, 0, 60 / view.pxPerMm);
    // CHAQUE ZONE FERMÉE EST UNIQUE (demande utilisateur) : on remplit la zone visée SEULE ; toute
    // zone fermée à l'intérieur (menuiserie, vitre, rond…) reste vide = trou. Clic dans le mur -> le
    // mur ; sur le cadre d'une fenêtre -> le cadre ; dans une vitre -> la vitre.
    hatchHover = (reg && reg.outer) ? { points: reg.outer, holes: reg.holes || [] } : null;
    // Zone NON fermée : on montre (cercles rouges) les extrémités autour du curseur qui ne touchent
    // rien -> on voit où le dessin n'est pas réellement raccordé, même si l'écart est invisible.
    if (!hatchHover) { const rr = 160 / view.pxPerMm; hatchGaps = SN.openEnds(hatchScene, 1, raw.x - rr, raw.y - rr, raw.x + rr, raw.y + rr).slice(0, 60); }
    else {
      // Zone trouvée : on signale aussi les traits qui s'ARRÊTENT DANS la zone sans rien toucher
      // (ex. un séparateur qui s'arrête 3 mm sous la pente du toit, caché par la toiture) : la zone
      // les traverse alors qu'à l'œil ils semblent la couper -> cercle rouge sur le bout du trait.
      let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      for (const p of reg.outer) { if (p.x < bx0) bx0 = p.x; if (p.y < by0) by0 = p.y; if (p.x > bx1) bx1 = p.x; if (p.y > by1) by1 = p.y; }
      const inZone = q => SN.pointInPolygon(q, reg.outer) && !(reg.holes || []).some(h => SN.pointInPolygon(q, h));
      const ends = SN.openEnds(hatchScene, 1, bx0, by0, bx1, by1).filter(inZone);
      hatchGaps = ends.length ? ends.slice(0, 60) : null;
    }
    $('coords').textContent = fmtM3(raw.x) + ' , ' + fmtM3(raw.y) + ' m';
    dynread.innerHTML = hatchHover ? '▦ <b>cliquez pour hachurer</b> (' + hatchPatternName() + ')' + (hatchGaps && hatchGaps.length ? ' — <span style="color:#ff6b6b">⭕ ' + hatchGaps.length + ' trait(s) s’arrêtent dans la zone sans rien toucher</span>' : '') : (hatchGaps && hatchGaps.length ? '▦ zone <b>non fermée</b> — <span style="color:#ff6b6b">⭕</span> = extrémités qui ne touchent rien' : '▦ survolez une zone fermée (délimitée par des traits)');
    editMode(false); dyn.style.display = 'block'; placeDyn(); paintOverlay();
  }
  function hatchPatternName() { return { solid: 'pleine', lines: 'lignes 45°', vert: 'verticales', horiz: 'horizontales', cross: 'croisées', briques: 'briques', tiles: 'briques', pierre: 'pierre', tuiles: 'tuiles', meuliere: 'meulière', grille: 'panneaux', canal: 'tuiles canal' }[hatchPattern] || hatchPattern; }
  function hatchColor() { const el = $('hcolor'); return el ? el.value : $('color').value; }

  function handleSelectMove() {
    const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y);
    $('coords').textContent = fmtM3(raw.x) + ' , ' + fmtM3(raw.y) + ' m';
    hideHoverLen();
    if (gripDrag) {
      dragGrip(raw);
      if (!editing && gripDrag.kind !== 'dimoff') {
        let d0 = 0;
        if (gripDrag.kind === 'vertex' && gripDrag.ghost) d0 = dist(gripDrag.origAll[gripDrag.index], gripDrag.ghost[gripDrag.index]);
        else if (gripDrag.kind === 'mid' && gripDrag.ghost) d0 = dist(gripDrag.origAll[0], gripDrag.ghost[0]);
        dynread.innerHTML = '⟷ <b>' + fmtM(d0) + ' m</b> — ou tapez une distance (ex. 0,2) puis Entrée';
        editMode(false); dyn.style.display = 'block'; placeDyn();
      }
      paintOverlay(); return;
    }
    if (boxPending) { selRect = { a: boxPending.anchor.w, b: raw, crossing: lastScreen.x < boxPending.anchor.sx }; hoverEnt = null; paintOverlay(); return; }
    if (selecting && selStart) { selRect = { a: selStart.w, b: raw, crossing: lastScreen.x < selStart.sx }; hoverEnt = null; }
    else {
      // Rollover façon AutoCAD : l'objet sous le curseur se met en surbrillance.
      if (selected.length) { const g = hitGrip(lastScreen.x, lastScreen.y); hotGrip = g ? gripPoint(g) : null; }
      hoverEnt = SN.pickEntity(nearScene(raw), raw, 10 / view.pxPerMm) || pickTextAt(raw) || pickHatchAt(raw) || pickImageAt(raw);
      scheduleHoverLen(raw);
    }
    paintOverlay();
  }
  // ---- Survol 1 s = cote du trait (façon AutoCAD) --------------------------
  // On reste ~0,8 s sur un trait sans bouger -> une bulle affiche sa longueur
  // (le segment survolé pour une polyligne), sans rien poser. Disparaît au moindre mouvement.
  let hoverLenTimer = null, hoverLenEl = null;
  function segDist(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2; t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }
  function hideHoverLen() { if (hoverLenTimer) { clearTimeout(hoverLenTimer); hoverLenTimer = null; } if (hoverLenEl) hoverLenEl.style.display = 'none'; }
  function scheduleHoverLen(raw) {
    hideHoverLen();
    const e = hoverEnt;
    if (!e || !e.points || e.points.length < 2) return;
    if (['dim', 'hatch', 'text', 'image', 'circle'].indexOf(e.type) >= 0) return;
    hoverLenTimer = setTimeout(() => {
      hoverLenTimer = null;
      const n = e.points.length, segs = e.closed ? n : n - 1;
      let len = null;
      if (n === 2) len = dist(e.points[0], e.points[1]);
      else { let bd = Infinity; for (let i = 0; i < segs; i++) { const a = e.points[i], b = e.points[(i + 1) % n]; const d = segDist(raw, a, b); if (d < bd) { bd = d; len = dist(a, b); } } }
      if (len == null) return;
      if (!hoverLenEl) {
        hoverLenEl = document.createElement('div');
        hoverLenEl.style.cssText = 'position:fixed;z-index:60;pointer-events:none;display:none;background:#1b2130;color:#eceef5;border:1px solid #2a3348;padding:3px 8px;font:600 12px Inter,system-ui,sans-serif;border-radius:4px;box-shadow:0 4px 14px rgba(0,0,0,.45);white-space:nowrap';
        document.body.appendChild(hoverLenEl);
      }
      hoverLenEl.textContent = '⟷ ' + fmtM(len) + ' m';
      const rect = cv.getBoundingClientRect();
      hoverLenEl.style.left = (rect.left + lastScreen.x + 16) + 'px';
      hoverLenEl.style.top = (rect.top + lastScreen.y + 16) + 'px';
      hoverLenEl.style.display = 'block';
    }, 800);
  }
  function gripPoint(g) {
    const e = g.ent;
    if (g.kind === 'vertex') return { x: e.points[g.index].x, y: e.points[g.index].y };
    if (g.kind === 'mid') return { x: (e.points[0].x + e.points[1].x) / 2, y: (e.points[0].y + e.points[1].y) / 2 };
    if (g.kind === 'edge') return { x: (e.points[g.i].x + e.points[g.j].x) / 2, y: (e.points[g.i].y + e.points[g.j].y) / 2 };
    if (g.kind === 'dimoff') { const gg = G.dimGeometry(e); return { x: gg.txt.x, y: gg.txt.y }; }
    if (g.kind === 'dimend') return { x: e.points[g.index].x, y: e.points[g.index].y };
    return null;
  }

  function hitGrip(sx, sy) {
    const near = (wx, wy) => { const s = R.worldToScreen(view, wx, wy); return Math.hypot(s.x - sx, s.y - sy) <= 11; };
    for (const e of selected) {
      if (e.type === 'hatch' || !layMovable(e.layer)) continue;   // verrouillé : pas de poignées (non déplaçable)
      // Une COTE expose 3 poignées : son ÉCARTEMENT (milieu de la ligne de cote) + ses
      // DEUX EXTRÉMITÉS. Déplacer une extrémité DÉTACHE ce point du trait (copie
      // indépendante) : la cote bouge, le trait non. Redimensionner le trait par SES
      // propres poignées met la cote à jour tant qu'on n'a pas détaché l'extrémité.
      if (e.type === 'dim') {
        const g = G.dimGeometry(e);
        if (near(g.txt.x, g.txt.y)) return { ent: e, kind: 'dimoff' };
        for (let i = 0; i < e.points.length; i++) if (near(e.points[i].x, e.points[i].y)) return { ent: e, kind: 'dimend', index: i };
        continue;
      }
      for (let i = 0; i < e.points.length; i++) if (near(e.points[i].x, e.points[i].y)) return { ent: e, kind: 'vertex', index: i };
      else if (e.type !== 'hatch' && e.points.length === 2) { const m = { x: (e.points[0].x + e.points[1].x) / 2, y: (e.points[0].y + e.points[1].y) / 2 }; if (near(m.x, m.y)) return { ent: e, kind: 'mid' }; }
      else if (e.type !== 'dim' && e.type !== 'hatch' && e.points.length > 2) {   // milieu de côté : déplace tout le côté
        const n = e.points.length, edges = e.closed ? n : n - 1;
        for (let i = 0; i < edges; i++) { const j = (i + 1) % n; const mx = (e.points[i].x + e.points[j].x) / 2, my = (e.points[i].y + e.points[j].y) / 2; if (near(mx, my)) return { ent: e, kind: 'edge', i, j }; }
      }
    }
    return null;
  }
  // Édition par poignée AVEC PROJECTION : le trait d'origine reste FIGÉ (surbrillance
  // bleue) et on affiche un FANTÔME orange (opGhost) à la position future. Rien n'est
  // modifié tant qu'on n'a pas déposé (2e clic) -> on voit toujours « avant / après ».
  function dragGrip(raw) {
    const e = gripDrag.ent, orig = gripDrag.origAll;
    if (gripDrag.kind === 'vertex') {
      // Ortho (F8) : contrainte H/V. Trait = par rapport à l'autre extrémité ; polyligne = par rapport à la position d'origine du sommet.
      const from = orig.length === 2 ? orig[1 - gripDrag.index] : orig[gripDrag.index];
      const p = snapPoint(raw, from);
      const gp = orig.map(q => ({ x: q.x, y: q.y })); gp[gripDrag.index] = { x: p.x, y: p.y };
      opGhost = [{ points: gp, closed: e.closed }]; gripDrag.ghost = gp; hotGrip = { x: p.x, y: p.y };
    } else if (gripDrag.kind === 'mid') {
      const p = snapPoint(raw, gripDrag.start);   // ortho F8 = par rapport au point saisi
      const dx = p.x - gripDrag.start.x, dy = p.y - gripDrag.start.y;
      const gp = orig.map(q => ({ x: q.x + dx, y: q.y + dy }));
      opGhost = [{ points: gp, closed: e.closed }]; gripDrag.ghost = gp; hotGrip = { x: (gp[0].x + gp[1].x) / 2, y: (gp[0].y + gp[1].y) / 2 };
    } else if (gripDrag.kind === 'edge') {   // déplace le côté entier (2 sommets) -> étire le rectangle
      const p = snapPoint(raw, gripDrag.start);   // ortho F8 = étire bien droit (H/V)
      const dx = p.x - gripDrag.start.x, dy = p.y - gripDrag.start.y;
      const gp = orig.map(q => ({ x: q.x, y: q.y })); const i = gripDrag.i, j = gripDrag.j;
      gp[i] = { x: orig[i].x + dx, y: orig[i].y + dy }; gp[j] = { x: orig[j].x + dx, y: orig[j].y + dy };
      opGhost = [{ points: gp, closed: e.closed }]; gripDrag.ghost = gp; hotGrip = { x: (gp[i].x + gp[j].x) / 2, y: (gp[i].y + gp[j].y) / 2 };
    } else if (gripDrag.kind === 'dimoff') {
      const a = orig[0], b = orig[1], dir = G.dimDir({ points: [a, b], dimAngDeg: e.dimAngDeg }), nx = -dir.y, ny = dir.x;
      const proj = (b.x - a.x) * dir.x + (b.y - a.y) * dir.y, L = Math.abs(proj) || 1;
      gripDrag.newOff = (raw.x - a.x) * nx + (raw.y - a.y) * ny;
      // Poignée du TEXTE (façon AutoCAD) : glisser perpendiculairement = écartement de la
      // cote ; glisser le long = déplace la VALEUR sur la ligne (pas forcément au centre).
      // Aimanté au centre quand on en est proche (moins d'une hauteur de texte).
      let t = ((raw.x - a.x) * dir.x + (raw.y - a.y) * dir.y) / (proj || 1);
      t = Math.max(-1, Math.min(2, t));
      if (Math.abs(t - 0.5) * L < (R.dimHmm ? R.dimHmm(e) : 250)) t = null;
      gripDrag.newT = t;
      dimHover = { a: a, b: b };
      dimPreview = { type: 'dim', points: [a, b], offMm: gripDrag.newOff, dimAngDeg: e.dimAngDeg, textT: (t == null ? undefined : t), color: '#eda020', textMm: e.textMm || 2.5, hMm: e.hMm, valMm: e.valMm, dec: e.dec, arrow: e.arrow, textPos: e.textPos };
      hotGrip = null;
    } else if (gripDrag.kind === 'dimend') {   // déplacer une EXTRÉMITÉ de la cote (fantôme)
      const i = gripDrag.index, orig = gripDrag.origAll, other = orig[1 - i];
      const p = snapPoint(raw, other);         // accrochage + ortho par rapport à l'autre extrémité
      const pts = (i === 0) ? [{ x: p.x, y: p.y }, { x: orig[1].x, y: orig[1].y }] : [{ x: orig[0].x, y: orig[0].y }, { x: p.x, y: p.y }];
      // La cote GARDE SON SENS (horizontale reste horizontale…) et sa ligne de cote reste en place :
      // seul le point bouge, sa ligne d'attache s'allonge ou raccourcit (Quentin, 25/11).
      const ang = (e.dimAngDeg != null) ? e.dimAngDeg : Math.atan2(orig[1].y - orig[0].y, orig[1].x - orig[0].x) * 180 / Math.PI;
      const dir = G.dimDir({ points: orig, dimAngDeg: ang }), nx = -dir.y, ny = dir.x;
      const off0 = (e.offMm || 800), lineN = orig[0].x * nx + orig[0].y * ny + off0;   // position de la ligne de cote
      const off = lineN - (pts[0].x * nx + pts[0].y * ny);
      dimHover = { a: pts[0], b: pts[1] };
      gripDrag.newAng = ang; gripDrag.newOffEnd = off;
      dimPreview = { type: 'dim', points: pts, offMm: off, dimAngDeg: ang, textT: e.textT, color: '#eda020', hMm: e.hMm, valMm: e.valMm, dec: e.dec, arrow: e.arrow, textPos: e.textPos };
      gripDrag.newPt = { i, x: p.x, y: p.y }; hotGrip = { x: p.x, y: p.y };
    }
    // Texte en ZONE : fantôme = RECTANGLE (les 2 points sont des coins opposés).
    if (e.type === 'text' && e.zone && gripDrag.ghost && gripDrag.ghost.length >= 2) {
      const g0 = gripDrag.ghost[0], g1 = gripDrag.ghost[1];
      opGhost = [{ points: [{ x: g0.x, y: g0.y }, { x: g1.x, y: g0.y }, { x: g1.x, y: g1.y }, { x: g0.x, y: g1.y }], closed: true }];
    }
  }
  // Dépose : applique au vrai objet la position du fantôme, puis reconstruit le cache.
  function applyGrip() {
    const e = gripDrag.ent;
    if (gripDrag.kind === 'vertex' && gripDrag.ghost) { const i = gripDrag.index; e.points[i].x = gripDrag.ghost[i].x; e.points[i].y = gripDrag.ghost[i].y; }
    else if (gripDrag.kind === 'mid' && gripDrag.ghost) { e.points[0].x = gripDrag.ghost[0].x; e.points[0].y = gripDrag.ghost[0].y; e.points[1].x = gripDrag.ghost[1].x; e.points[1].y = gripDrag.ghost[1].y; }
    else if (gripDrag.kind === 'edge' && gripDrag.ghost) { const i = gripDrag.i, j = gripDrag.j; e.points[i].x = gripDrag.ghost[i].x; e.points[i].y = gripDrag.ghost[i].y; e.points[j].x = gripDrag.ghost[j].x; e.points[j].y = gripDrag.ghost[j].y; }
    else if (gripDrag.kind === 'dimoff' && gripDrag.newOff != null) { e.offMm = gripDrag.newOff; if (gripDrag.newT == null) delete e.textT; else e.textT = gripDrag.newT; }
    else if (gripDrag.kind === 'dimend' && gripDrag.newPt) {
      // on REMPLACE la référence du point par une copie indépendante -> la cote se
      // déplace sans toucher au trait (détachement propre).
      e.points[gripDrag.newPt.i] = { x: gripDrag.newPt.x, y: gripDrag.newPt.y };
      if (gripDrag.newAng != null) { e.dimAngDeg = gripDrag.newAng; e.offMm = gripDrag.newOffEnd; }   // sens figé, ligne de cote immobile
    }
    e._bb = null; markSceneDirty();
  }
  // Poignée + DISTANCE TAPÉE (façon AutoCAD) : on attrape un point, on tape 0,2 et
  // le point s'étire de 20 cm. Pour une extrémité, le déplacement suit la DIRECTION
  // du trait (reste aligné) -> parfait pour un débord de toit.
  function applyGripValue(vm) {   // vm en millimètres
    const e = gripDrag.ent, orig = gripDrag.origAll;
    const cur = R.screenToWorld(view, lastScreen.x, lastScreen.y);   // le curseur donne le sens
    if (gripDrag.kind === 'vertex') {
      const idx = gripDrag.index, o = orig[idx];
      let anchor = null;
      if (orig.length === 2) anchor = orig[1 - idx];
      else if (idx === 0) anchor = orig[1];
      else if (idx === orig.length - 1) anchor = orig[orig.length - 2];
      let dx, dy;
      if (anchor) {   // extrémité : on reste ALIGNÉ sur le trait
        let ux = o.x - anchor.x, uy = o.y - anchor.y; const L = Math.hypot(ux, uy) || 1; ux /= L; uy /= L;
        const sign = ((cur.x - o.x) * ux + (cur.y - o.y) * uy) >= 0 ? 1 : -1;
        dx = ux * sign * vm; dy = uy * sign * vm;
      } else {        // sommet intérieur : direction libre (vers le curseur)
        let ux = cur.x - o.x, uy = cur.y - o.y; const L = Math.hypot(ux, uy) || 1; ux /= L; uy /= L;
        dx = ux * vm; dy = uy * vm;
      }
      e.points[idx].x = o.x + dx; e.points[idx].y = o.y + dy;
    } else if (gripDrag.kind === 'mid') {   // milieu : déplace tout le segment dans le sens visé
      let ux = cur.x - gripDrag.start.x, uy = cur.y - gripDrag.start.y; const L = Math.hypot(ux, uy) || 1; ux /= L; uy /= L;
      e.points[0].x = orig[0].x + ux * vm; e.points[0].y = orig[0].y + uy * vm;
      e.points[1].x = orig[1].x + ux * vm; e.points[1].y = orig[1].y + uy * vm;
    } else if (gripDrag.kind === 'edge') {   // côté : déplace les 2 sommets dans le sens visé (étire de vm)
      let ux = cur.x - gripDrag.start.x, uy = cur.y - gripDrag.start.y; const L = Math.hypot(ux, uy) || 1; ux /= L; uy /= L;
      const i = gripDrag.i, j = gripDrag.j;
      e.points[i].x = orig[i].x + ux * vm; e.points[i].y = orig[i].y + uy * vm;
      e.points[j].x = orig[j].x + ux * vm; e.points[j].y = orig[j].y + uy * vm;
    } else if (gripDrag.kind === 'dimoff') {   // cote : écartement = distance tapée
      const a = orig[0], b = orig[1], dir = G.dimDir({ points: [a, b], dimAngDeg: e.dimAngDeg }), nx = -dir.y, ny = dir.x;
      const s = ((cur.x - a.x) * nx + (cur.y - a.y) * ny) >= 0 ? 1 : -1; e.offMm = s * vm;
    }
    e._bb = null; markSceneDirty();
    gripDrag = null; hotGrip = null; opGhost = null; dimPreview = null; dimHover = null;
    echo('Trait étiré de ' + fmtM(vm) + ' m.');
  }

  function finalizeSelection(add) {
    const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y);
    const moved = Math.hypot(lastScreen.x - selStart.sx, lastScreen.y - selStart.sy);
    let hits;
    if (moved < 4) {                       // clic simple = sélection d'un objet
      const ent = SN.pickEntity(nearScene(selStart.w), selStart.w, 12 / view.pxPerMm) || pickTextAt(selStart.w) || pickHatchAt(selStart.w) || pickImageAt(selStart.w);
      hits = ent ? [ent] : [];
      if (!add) selected = hits;
      else if (ent) { const i = selected.indexOf(ent); i >= 0 ? selected.splice(i, 1) : selected.push(ent); }
      else if (!add) selected = [];
      lastSelBox = null;                   // clic = pas de zone -> Étirer se comporterait comme Déplacer
    } else {                               // fenêtre (bleu) ou capture (vert)
      hits = SN.boxSelect(pickScene(), selStart.w, raw, lastScreen.x < selStart.sx);
      selected = add ? selected.concat(hits.filter(h => selected.indexOf(h) < 0)) : hits;
      // mémorise la ZONE : pour ÉTIRER, seuls les sommets situés DEDANS se déplaceront.
      lastSelBox = { x0: Math.min(selStart.w.x, raw.x), y0: Math.min(selStart.w.y, raw.y), x1: Math.max(selStart.w.x, raw.x), y1: Math.max(selStart.w.y, raw.y) };
    }
    if (hits.some(h => h.lnk)) { selected = selected.filter(h => !h.lnk); if (!selected.length) { echo('🔁 Copie automatique verrouillée : dessine dans la rangée AVANT / APRÈS du haut, cette case suit toute seule (ajuste son cadrage avec le rectangle « Zones liées »).'); refreshProps(); syncCurrentLayer(); syncTextControls(); return; } }
    echo(selMsg()); refreshProps(); syncCurrentLayer(); syncTextControls();
  }
  // Message de sélection : indique le calque (et s'il est verrouillé = non déplaçable).
  function selMsg() {
    const n = selected.length; if (!n) return '*Aucune sélection*';
    if (n === 1) { const l = layerById(selected[0].layer); return '1 objet — calque « ' + l.name + ' »' + (l.locked ? ' 🔒 verrouillé (sélectionnable, non déplaçable)' : ''); }
    const lk = selected.filter(e => !layMovable(e.layer)).length;
    return n + ' objets sélectionnés' + (lk ? ' (dont ' + lk + ' 🔒 verrouillé(s))' : '') + '.';
  }
  // Calque courant = celui du trait sélectionné PENDANT la sélection ; dès qu'on
  // désélectionne (Échap), on revient au calque choisi avant (baseLayer). Façon AutoCAD :
  // on voit sur quel calque est le trait cliqué, sans changer son calque de travail.
  function syncCurrentLayer() {
    const lay = (selected.length && scene.layers.some(l => l.id === selected[0].layer)) ? selected[0].layer : baseLayer;
    currentLayer = scene.layers.some(l => l.id === lay) ? lay : scene.layers[0].id;
    const col = selected.length ? (selected[0].color || layerById(selected[0].layer).color) : layerById(currentLayer).color;
    if (col) { $('color').value = col; updateSwatch('color'); }
    // La barre Épaisseur suit l'épaisseur du CALQUE courant (ou du trait sélectionné) :
    // en changeant de calque, elle n'est plus « coincée » sur l'ancienne valeur.
    const pen = selected.length ? (selected[0].penMm != null ? selected[0].penMm : layerById(selected[0].layer).penMm) : layerById(currentLayer).penMm;
    const penEl = $('pen'); if (penEl && pen != null) { const v = String(pen); if ([...penEl.options].some(o => +o.value === +pen)) penEl.value = v; }
    updateLayerButton();
  }
  function updateLayerButton() {
    const l = layerById(currentLayer), nm = $('ldd-nm'), sw = $('ldd-sw');
    if (nm) nm.textContent = l.name;
    if (sw) sw.style.background = l.color;
  }
  // Sélection d'un texte en cliquant sur sa boîte (sans rotation : boîte simple).
  // (pick* : on n'examine que les entités PROCHES via l'index spatial -> pas de
  // parcours des 135k à chaque survol, sinon lag d'une à deux secondes.)
  // Canvas de mesure (largeur réelle des glyphes) pour ne sélectionner un texte
  // QUE si le curseur est sur les CARACTÈRES, pas sur la zone vide autour.
  let _txtMeasCtx = null;
  function txtMeasure(txt, font) { if (!_txtMeasCtx) _txtMeasCtx = document.createElement('canvas').getContext('2d'); _txtMeasCtx.font = font; return _txtMeasCtx.measureText(txt).width; }
  // Rectangles-glyphes (en pixels écran) d'un texte, ligne par ligne — même mise en
  // page que R.drawText (alignement + zone), avec marge de tolérance de PAD px.
  function textGlyphRects(e, PAD) {
    const px = Math.max(5, (e.hMm || 800) * view.pxPerMm), lineH = px * 1.2;
    const lines = String(e.text).split('\n'), totalH = lines.length * lineH;
    const align = e.align || 'left', valign = e.valign || 'top';
    const font = '600 ' + px + 'px ' + (e.font || 'system-ui,Segoe UI,sans-serif');
    let ax, topY;
    if (e.zone && e.points.length >= 2) {
      const a = R.worldToScreen(view, e.points[0].x, e.points[0].y), b = R.worldToScreen(view, e.points[1].x, e.points[1].y);
      const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
      ax = align === 'center' ? (x0 + x1) / 2 : align === 'right' ? x1 : x0;
      topY = valign === 'middle' ? (y0 + y1) / 2 - totalH / 2 : valign === 'bottom' ? (y1 - totalH) : y0;
    } else {
      const s = R.worldToScreen(view, e.points[0].x, e.points[0].y);
      ax = s.x; topY = valign === 'middle' ? s.y - totalH / 2 : valign === 'bottom' ? s.y - totalH : s.y;
    }
    const rects = [];
    lines.forEach((ln, i) => {
      if (!ln) return;
      const w = txtMeasure(ln, font);
      const lx = align === 'center' ? ax - w / 2 : align === 'right' ? ax - w : ax;
      const top = topY + i * lineH;          // haut de cellule (≈ sommet des capitales)
      rects.push({ x0: lx - PAD, x1: lx + w + PAD, y0: top - PAD, y1: top + px * 1.15 + PAD });
    });
    return rects;
  }
  function pickTextAt(pt) {
    const cand = nearScene(pt, 50 / view.pxPerMm).entities;
    const ps = R.worldToScreen(view, pt.x, pt.y);
    for (let i = cand.length - 1; i >= 0; i--) {
      const e = cand[i]; if (e.type !== 'text' || !e.text) continue;
      const rects = textGlyphRects(e, 4);     // 4 px de tolérance autour des glyphes
      for (const r of rects) if (ps.x >= r.x0 && ps.x <= r.x1 && ps.y >= r.y0 && ps.y <= r.y1) return e;
    }
    return null;
  }
  // Sélection d'une image (fond PDF) en cliquant dans son rectangle.
  function pickImageAt(pt) {
    const cand = nearScene(pt, 50 / view.pxPerMm).entities;
    for (let i = cand.length - 1; i >= 0; i--) {
      const e = cand[i]; if (e.type !== 'image') continue;
      const a = e.points[0], b = e.points[1], x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
      if (pt.x >= x0 && pt.x <= x1 && pt.y >= y0 && pt.y <= y1) return e;
    }
    return null;
  }
  // Sélection d'une hachure en cliquant DANS son aire remplie (plus petite d'abord).
  function pickHatchAt(pt) {
    let best = null, bestArea = Infinity;
    for (const e of nearScene(pt, 50 / view.pxPerMm).entities) {
      if (e.type !== 'hatch' || !e.points || e.points.length < 3) continue;
      if (!SN.pointInPolygon(pt, e.points)) continue;
      let A = 0; for (let i = 0, j = e.points.length - 1; i < e.points.length; j = i++) A += (e.points[j].x + e.points[i].x) * (e.points[j].y - e.points[i].y);
      A = Math.abs(A / 2); if (A < bestArea) { bestArea = A; best = e; }
    }
    return best;
  }

  // Sélection générique d'un objet (trait, texte, hachure, image) au point donné.
  function pickAnyAt(raw) { return pickDimAt(raw) || SN.pickEntity(nearScene(raw), raw, selTolMm()) || pickTextAt(raw) || pickHatchAt(raw) || pickImageAt(raw); }
  // Sélection d'une COTE par sa géométrie VISIBLE (ligne de cote décalée, lignes
  // d'attache, zone du texte) -> on clique vraiment « sur la cote », indépendamment
  // du trait qu'elle mesure.
  function pickDimAt(raw) {
    const tol = selTolMm(); let best = null;
    for (const e of scene.entities) {
      if (e.type !== 'dim' || e._lib || !layPickable(e.layer)) continue;
      const g = G.dimGeometry(e);
      let dmin = Infinity;
      const segs = [[g.da, g.db], [g.extA[0], g.extA[1]], [g.extB[0], g.extB[1]]];
      for (const [a, b] of segs) { const f = footOnSeg(raw, a, b); const d = dist(raw, f); if (d < dmin) dmin = d; }
      // zone du texte (au milieu de la ligne de cote)
      const h = R.dimHmm ? R.dimHmm(e) : 400; if (dist(raw, g.txt) < h * 1.4) dmin = 0;
      if (dmin <= tol && (!best || dmin < best.d)) best = { e, d: dmin };
    }
    return best ? best.e : null;
  }

  // ---------- RACCORD (fillet) : rejoint 2 lignes en un coin (rayon 0) ou avec arrondi ----------
  function applyFillet(f1, f2) {
    const e1 = f1.ent, e2 = f2.ent;
    if (e1 === e2) { echo('RACCORD — cliquez deux traits différents.'); return; }
    const a1 = e1.points[0], b1 = e1.points[1], a2 = e2.points[0], b2 = e2.points[1];
    const X = G.lineLineInt(a1, b1, a2, b2);
    if (!X) { echo('RACCORD impossible : traits parallèles.'); return; }
    pushHistory([e1, e2]);
    // on garde le côté CLIQUÉ : l'extrémité la plus proche du clic reste, l'autre vient au coin
    const keepEnd = (e, click) => (dist(e.points[0], click) <= dist(e.points[1], click)) ? 0 : 1;
    const k1 = keepEnd(e1, f1.click), k2 = keepEnd(e2, f2.click);
    const moveTo = (e, k, pt) => { const mi = 1 - k; e.points[mi].x = pt.x; e.points[mi].y = pt.y; e._bb = null; };
    if (filletRadius <= 0) { moveTo(e1, k1, X); moveTo(e2, k2, X); echo('Coin raccordé (rayon 0).'); }
    else {
      // rayon > 0 : on recule chaque trait de R le long de sa direction depuis le coin, puis arc
      const dirFrom = (e, k) => { const kept = e.points[k]; const L = Math.hypot(kept.x - X.x, kept.y - X.y) || 1; return { x: (kept.x - X.x) / L, y: (kept.y - X.y) / L }; };
      const d1 = dirFrom(e1, k1), d2 = dirFrom(e2, k2);
      const t1 = { x: X.x + d1.x * filletRadius, y: X.y + d1.y * filletRadius };
      const t2 = { x: X.x + d2.x * filletRadius, y: X.y + d2.y * filletRadius };
      moveTo(e1, k1, t1); moveTo(e2, k2, t2);
      // centre de l'arc = intersection des perpendiculaires (approx via bissectrice)
      const bis = { x: d1.x + d2.x, y: d1.y + d2.y }, bl = Math.hypot(bis.x, bis.y) || 1;
      const half = Math.acos(Math.max(-1, Math.min(1, d1.x * d2.x + d1.y * d2.y))) / 2;
      const cdist = filletRadius / Math.sin(half || 1e-3);
      const c = { x: X.x + bis.x / bl * cdist, y: X.y + bis.y / bl * cdist };
      const arc = G.arc3(t1, { x: (t1.x + t2.x) / 2 + (c.x - (t1.x + t2.x) / 2) * 0.0001, y: (t1.y + t2.y) / 2 }, t2);
      // arc par 3 points : milieu réel sur le cercle
      const mid = { x: c.x + (((t1.x + t2.x) / 2) - c.x) / Math.hypot(((t1.x + t2.x) / 2) - c.x, ((t1.y + t2.y) / 2) - c.y) * filletRadius, y: c.y + (((t1.y + t2.y) / 2) - c.y) / Math.hypot(((t1.x + t2.x) / 2) - c.x, ((t1.y + t2.y) / 2) - c.y) * filletRadius };
      G.addPolyline(scene, G.arc3(t1, mid, t2), opts());
      echo('Raccord arrondi R=' + fmtM(filletRadius) + ' m.');
    }
    selected = []; refreshProps();
  }

  // ---------- COPIERPROP : copie calque/couleur/épaisseur/trait d'un objet source ----------
  function applyMatch(src, dst) {
    dst.layer = src.layer;
    if ('color' in src) { if (src.color == null) delete dst.color; else dst.color = src.color; } else delete dst.color;
    if (src.penMm == null) delete dst.penMm; else dst.penMm = src.penMm;
    if (src.dash) dst.dash = src.dash; else delete dst.dash;
    dst._bb = null;
  }

  // ---------- DÉCOMPOSER (explode) : polyligne/rectangle/cercle -> segments indépendants ----------
  function explodeSel() {
    if (!selected.length) { echo('Sélectionnez d’abord un ou plusieurs objets à décomposer.'); return; }
    pushHistory(); const out = [];
    selected.forEach(e => {
      const i = scene.entities.indexOf(e); if (i < 0) { out.push(e); return; }
      if ((e.type === 'polyline' || e.type === 'circle') && e.points.length > 2) {
        scene.entities.splice(i, 1);
        const segs = []; for (let k = 1; k < e.points.length; k++) segs.push([e.points[k - 1], e.points[k]]);
        if (e.closed) segs.push([e.points[e.points.length - 1], e.points[0]]);
        segs.forEach(([a, b]) => out.push(G.addLine(scene, a.x, a.y, b.x, b.y, { color: e.color, penMm: e.penMm, layer: e.layer, dash: e.dash })));
      } else out.push(e);
    });
    selected = out; echo('🧩 Décomposé : ' + selected.length + ' segment(s).'); refreshProps(); syncCurrentLayer(); paint();
  }

  // ---------- JOINDRE (join) : relie les lignes/polylignes sélectionnées en UNE polyligne ----------
  function joinSel() {
    const parts = selected.filter(e => e.type === 'polyline' && e.points.length >= 2 && !e.closed);
    if (parts.length < 2) { echo('JOINDRE — sélectionnez au moins 2 lignes/polylignes ouvertes qui se touchent.'); return; }
    const tol = 5, used = new Array(parts.length).fill(false);   // 5 mm : les extrémités doivent coïncider (indépendant du zoom)
    const ptsOf = e => e.points.map(p => ({ x: p.x, y: p.y }));
    let chain = ptsOf(parts[0]); used[0] = true; let added = true, count = 1;
    const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;
    while (added) {
      added = false;
      for (let i = 0; i < parts.length; i++) {
        if (used[i]) continue; const q = ptsOf(parts[i]); const h = chain[0], t = chain[chain.length - 1];
        if (near(t, q[0])) { chain = chain.concat(q.slice(1)); used[i] = true; added = true; count++; }
        else if (near(t, q[q.length - 1])) { chain = chain.concat(q.slice().reverse().slice(1)); used[i] = true; added = true; count++; }
        else if (near(h, q[q.length - 1])) { chain = q.slice(0, -1).concat(chain); used[i] = true; added = true; count++; }
        else if (near(h, q[0])) { chain = q.slice().reverse().slice(0, -1).concat(chain); used[i] = true; added = true; count++; }
      }
    }
    if (count < 2) { echo('JOINDRE — les traits sélectionnés ne se touchent pas (extrémités trop éloignées).'); return; }
    pushHistory();
    const style = { color: parts[0].color, penMm: parts[0].penMm, layer: parts[0].layer, dash: parts[0].dash };
    const closed = near(chain[0], chain[chain.length - 1]); if (closed) chain.pop();
    parts.forEach((e, i) => { if (used[i]) { const k = scene.entities.indexOf(e); if (k >= 0) scene.entities.splice(k, 1); } });
    const ne = G.addPolyline(scene, chain, Object.assign({ closed }, style));
    selected = [ne]; echo('🔗 ' + count + ' traits joints en une polyligne' + (closed ? ' fermée' : '') + '.'); refreshProps(); paint();
  }

  // ---------- FERMER / OUVRIR une polyligne (referme les rectangles de menuiserie) ----------
  function closeSel(flag) {
    const polys = selected.filter(e => e.type === 'polyline' && e.points.length >= 3);
    if (!polys.length) { echo('Sélectionnez d’abord des polylignes (≥3 points) à ' + (flag ? 'fermer' : 'ouvrir') + '.'); return; }
    pushHistory(polys);
    polys.forEach(e => { if (flag) e.closed = true; else delete e.closed; e._bb = null; });
    echo('▢ ' + polys.length + ' polyligne(s) ' + (flag ? 'fermée(s)' : 'ouverte(s)') + '.'); paint();
  }

  // ---------- RÉSEAU (array) rectangulaire / polaire ----------
  function arrayRect() {
    if (!selected.length) { echo('RÉSEAU — sélectionnez d’abord les objets à répéter.'); return; }
    const cols = parseInt(prompt('Réseau rectangulaire — nombre de COLONNES :', '3'), 10); if (!(cols >= 1)) return;
    const rows = parseInt(prompt('Nombre de LIGNES :', '1'), 10); if (!(rows >= 1)) return;
    const dx = parseFloat((prompt('Espacement entre COLONNES (m, + vers la droite) :', '1') || '').replace(',', '.'));
    const dy = parseFloat((prompt('Espacement entre LIGNES (m, + vers le haut) :', '1') || '').replace(',', '.'));
    if (!isFinite(dx) || !isFinite(dy)) return;
    pushHistory(); const src = selected.slice(), made = [];
    for (let r = 0; r < rows; r++) for (let cc = 0; cc < cols; cc++) {
      if (r === 0 && cc === 0) continue;
      const clones = src.map(cloneEntity); clones.forEach(e => scene.entities.push(e));
      translateEnts(clones, cc * M(dx), r * M(dy)); made.push.apply(made, clones);
    }
    selected = src.concat(made); echo('🔳 Réseau ' + cols + '×' + rows + ' : ' + made.length + ' copie(s).'); refreshProps(); paint();
  }
  function arrayPolarStart() {
    if (!selected.length) { echo('RÉSEAU POLAIRE — sélectionnez d’abord les objets.'); return; }
    const count = parseInt(prompt('Réseau polaire — nombre TOTAL d’éléments (originaux inclus) :', '6'), 10); if (!(count >= 2)) return;
    const ang = parseFloat((prompt('Angle total à remplir (°, 360 = tour complet) :', '360') || '').replace(',', '.')); if (!isFinite(ang)) return;
    setTool('arraypolar'); arrayPolar = { count, ang }; echo('RÉSEAU POLAIRE — cliquez le CENTRE de rotation.');
  }
  function doArrayPolar(center) {
    if (!arrayPolar || !selected.length) { arrayPolar = null; setTool('select'); return; }
    const full = Math.abs(arrayPolar.ang) >= 359.9;
    const step = (arrayPolar.ang * Math.PI / 180) / (full ? arrayPolar.count : (arrayPolar.count - 1));
    pushHistory(); const src = selected.slice(), made = [];
    for (let i = 1; i < arrayPolar.count; i++) { const clones = src.map(cloneEntity); clones.forEach(e => scene.entities.push(e)); rotateEnts(clones, center.x, center.y, step * i); made.push.apply(made, clones); }
    selected = src.concat(made); echo('🔄 Réseau polaire : ' + made.length + ' copie(s) autour du centre.'); arrayPolar = null; refreshProps(); setTool('select'); paint();
  }

  // ---------- ZOOM fenêtre / précédent ----------
  function pushView() { viewStack.push({ pxPerMm: view.pxPerMm, panXmm: view.panXmm, panYmm: view.panYmm }); if (viewStack.length > 40) viewStack.shift(); }
  function zoomPrev() { if (!viewStack.length) { echo('Aucune vue précédente.'); return; } const v = viewStack.pop(); view.pxPerMm = v.pxPerMm; view.panXmm = v.panXmm; view.panYmm = v.panYmm; echo('↩ Zoom précédent.'); paint(); }
  function doZoomWindow(a, b) {
    const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
    if (w < 1 || h < 1) { setTool('select'); return; }
    pushView(); const pad = Math.max(w, h) * 0.03;
    view.pxPerMm = Math.min(view.canvasW / (w + 2 * pad), view.canvasH / (h + 2 * pad));
    view.panXmm = Math.min(a.x, b.x) - pad; view.panYmm = Math.min(a.y, b.y) - pad;
    echo('🔍 Zoom fenêtre.'); setTool('select'); paint();
  }

  // ---------- ÉTIRER (stretch) : déplace les SOMMETS pris dans un cadre de capture ----------
  function buildStretch(a, b) {
    const minx = Math.min(a.x, b.x), maxx = Math.max(a.x, b.x), miny = Math.min(a.y, b.y), maxy = Math.max(a.y, b.y);
    const inside = p => p.x >= minx && p.x <= maxx && p.y >= miny && p.y <= maxy;
    const set = new Set(), ents = new Set();
    for (const e of scene.entities) {
      if (!layMovable(e.layer) || e.type === 'image' || e.type === 'hatch') continue;   // verrouillé = non étirable
      let any = false;
      for (const p of e.points) if (inside(p)) { set.add(p); any = true; }
      if (e.center && inside(e.center)) { set.add(e.center); any = true; }
      if (any) ents.add(e);
    }
    if (!set.size) { echo('ÉTIRER — aucun sommet dans le cadre. Recommencez (tracez le cadre sur des extrémités).'); stretchOp = null; return; }
    stretchOp = { ptsSet: set, ents: Array.from(ents), base: null };
    echo('ÉTIRER — ' + set.size + ' sommet(s) capturé(s). Point de base :');
  }
  function stretchGhost(dx, dy) {
    return stretchOp.ents.map(e => ({ points: e.points.map(p => stretchOp.ptsSet.has(p) ? { x: p.x + dx, y: p.y + dy } : { x: p.x, y: p.y }), closed: e.closed }));
  }
  function stretchMove() {
    const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y);
    cursor = snapPoint(raw, stretchOp.base);
    const dx = cursor.x - stretchOp.base.x, dy = cursor.y - stretchOp.base.y;
    opGhost = stretchGhost(dx, dy);
    $('coords').textContent = fmtM3(cursor.x) + ' , ' + fmtM3(cursor.y) + ' m';
    if (!editing) { dynread.innerHTML = '↔ Étirer <b>' + fmtM(Math.hypot(dx, dy)) + ' m</b>'; editMode(false); dyn.style.display = 'block'; placeDyn(); }
    paintOverlay();
  }
  function commitStretch(dest) {
    const dx = dest.x - stretchOp.base.x, dy = dest.y - stretchOp.base.y;
    pushHistory(stretchOp.ents);
    stretchOp.ptsSet.forEach(p => { p.x += dx; p.y += dy; });
    stretchOp.ents.forEach(e => { e._bb = null; }); markSceneDirty();
    echo('Étiré de ' + fmtM(Math.hypot(dx, dy)) + ' m.');
    stretchOp = null; opGhost = null; hideDyn(); paint();
  }

  // ---------- Transformations : Déplacer / Copier / Pivoter / Miroir ----------
  function cloneEntity(e) { const c = Object.assign({}, e); c.points = e.points.map(p => ({ x: p.x, y: p.y })); if (e.center) c.center = { x: e.center.x, y: e.center.y }; return c; }
  function eachUniquePoint(ents, fn) { const seen = new Set(); ents.forEach(e => { e.points.forEach(p => { if (!seen.has(p)) { seen.add(p); fn(p); } }); if (e.center && !seen.has(e.center)) { seen.add(e.center); fn(e.center); } }); }
  function invalBB(ents) { ents.forEach(e => { e._bb = null; }); markSceneDirty(); }
  function translateEnts(ents, dx, dy) { eachUniquePoint(ents, p => { p.x += dx; p.y += dy; }); invalBB(ents); }
  function rotateEnts(ents, cx, cy, ang) { eachUniquePoint(ents, p => { const q = G.rotatePoint(p, cx, cy, ang); p.x = q.x; p.y = q.y; }); ents.forEach(e => { if (e.type === 'dim' && e.dimAngDeg != null) e.dimAngDeg += ang * 180 / Math.PI; }); invalBB(ents); }
  function mirrorEnts(ents, ax, ay, bx, by) {
    // Cotes : offMm est un décalage perpendiculaire SIGNÉ. Un miroir inverse le sens de la
    // normale -> sans compensation la cote bascule de l'autre côté du trait (au-dessus au lieu
    // d'en dessous). On mémorise un point de la ligne de cote AVANT, on le réfléchit comme un
    // vrai point, puis on recalcule offMm pour viser ce point réfléchi : la cote retombe à la
    // position symétrique, parallèle, du MÊME côté visuel — quel que soit l'axe du miroir.
    const dims = [];
    ents.forEach(e => {
      if (e.type === 'dim' && e.points && e.points.length >= 2 && typeof e.offMm === 'number') {
        const a = e.points[0], d = G.dimDir(e), nx = -d.y, ny = d.x;
        dims.push({ e, ref: G.mirrorPoint({ x: a.x + nx * e.offMm, y: a.y + ny * e.offMm }, ax, ay, bx, by) });
      }
    });
    eachUniquePoint(ents, p => { const q = G.mirrorPoint(p, ax, ay, bx, by); p.x = q.x; p.y = q.y; });
    const axDeg = Math.atan2(by - ay, bx - ax) * 180 / Math.PI;
    dims.forEach(({ e, ref }) => {
      if (e.dimAngDeg != null) e.dimAngDeg = 2 * axDeg - e.dimAngDeg;   // sens de mesure réfléchi
      const a = e.points[0], d = G.dimDir(e), nx = -d.y, ny = d.x;
      e.offMm = (ref.x - a.x) * nx + (ref.y - a.y) * ny;   // distance perpendiculaire signée vers le point réfléchi
    });
    invalBB(ents);
  }
  // Mise à l'échelle autour de (cx,cy) d'un facteur f. Met aussi à l'échelle rayon,
  // hauteur de texte et écartement de cote pour rester cohérent.
  function scaleEnts(ents, cx, cy, f) {
    // On met à l'échelle la GÉOMÉTRIE des non-cotes uniquement. Une cote partage ses
    // points avec son trait : si on mettait ses points à l'échelle, agrandir la cote
    // SEULE agrandirait le trait. Donc une cote ne met à l'échelle que son ANNOTATION
    // (hauteur de texte, écartement) ; sa géométrie suit automatiquement si le trait
    // est aussi sélectionné (points partagés).
    eachUniquePoint(ents.filter(e => e.type !== 'dim'), p => { p.x = cx + (p.x - cx) * f; p.y = cy + (p.y - cy) * f; });
    ents.forEach(e => {
      if (e.type === 'dim') { e.textMm = (e.textMm || 2.5) * f; if (e.hMm != null) e.hMm *= f; if (e.offMm != null) e.offMm *= f; }
      else { if (e.r != null) e.r *= f; if (e.hMm != null) e.hMm *= f; if (e.offMm != null) e.offMm *= f; }
    });
    invalBB(ents);
  }
  // Sous-ensemble DÉPLAÇABLE de la sélection : on peut sélectionner des traits
  // verrouillés (pour voir leur calque), mais ils ne bougent pas — seuls les traits
  // non verrouillés se déplacent. Le trait verrouillé reste en place.
  function movableSel() { return selected.filter(e => layMovable(e.layer)); }
  function ghostOf(fn) { return movableSel().map(e => ({ points: e.points.map(fn), closed: e.closed, ent: e })); }

  function opMove() {
    const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y);
    const from = op.step >= 1 ? (op.cmd === 'mirror' ? op.p1 : op.base) : null;
    cursor = snapPoint(raw, from);
    $('coords').textContent = fmtM3(cursor.x) + ' , ' + fmtM3(cursor.y) + ' m';
    opGhost = null;
    if (op.step >= 1) {
      if (op.cmd === 'move' || op.cmd === 'copy') {
        const dx = cursor.x - op.base.x, dy = cursor.y - op.base.y;
        opGhost = ghostOf(p => ({ x: p.x + dx, y: p.y + dy }));
        if (!editing) { dynread.innerHTML = '⟷ <b>' + fmtM(Math.hypot(dx, dy)) + ' m</b>'; editMode(false); dyn.style.display = 'block'; placeDyn(); }
      } else if (op.cmd === 'rotate') {
        const ang = Math.atan2(cursor.y - op.base.y, cursor.x - op.base.x);
        opGhost = ghostOf(p => G.rotatePoint(p, op.base.x, op.base.y, ang));
        if (!editing) { dynread.innerHTML = '∠ <b>' + Math.round((ang * 180 / Math.PI + 360) % 360) + '°</b>'; editMode(false); dyn.style.display = 'block'; placeDyn(); }
      } else if (op.cmd === 'mirror') {
        opGhost = ghostOf(p => G.mirrorPoint(p, op.p1.x, op.p1.y, cursor.x, cursor.y));
      } else if (op.cmd === 'scale') {
        if (op.step === 1) {        // on choisit le 2e point de référence : on montre la distance mesurée
          guide = { from: op.base, to: cursor };
          if (!editing) { dynread.innerHTML = '⤢ Référence : <b>' + fmtM(dist(op.base, cursor)) + ' m</b> — cliquez le 2e point'; editMode(false); dyn.style.display = 'block'; placeDyn(); }
        } else if (op.step === 2 && op.ref) {   // on vise la nouvelle longueur : aperçu à l'échelle
          const f = dist(op.base, cursor) / op.ref;
          opGhost = ghostOf(p => ({ x: op.base.x + (p.x - op.base.x) * f, y: op.base.y + (p.y - op.base.y) * f }));
          if (!editing) { dynread.innerHTML = '⤢ ×<b>' + f.toFixed(3).replace('.', ',') + '</b> — cliquez, ou tapez la longueur réelle (m)'; editMode(false); dyn.style.display = 'block'; placeDyn(); }
        }
      }
    }
    paintOverlay();
  }
  function opClick(p) {
    if (op.cmd === 'scale') {
      if (op.step === 0) { op.base = { x: p.x, y: p.y }; op.step = 1; echo(OPPROMPT.scale[1]); paint(); return; }
      if (op.step === 1) {
        const d = dist(op.base, p);
        if (d < 1e-6) { echo('Les 2 points sont confondus — recliquez un point distinct.'); return; }
        op.ref = d; op.step = 2;
        echo('ÉTIREZ à la souris pour voir l’aperçu (avant/après), puis CLIQUEZ pour valider — ou tapez la longueur RÉELLE en m + Entrée.');
        paint(); return;
      }
      commitScale(dist(op.base, p) / op.ref); return;   // step 2 : clic = échelle graphique
    }
    if (op.step === 0) {
      if (op.cmd === 'mirror') op.p1 = { x: p.x, y: p.y }; else op.base = { x: p.x, y: p.y };
      op.step = 1; echo(OPPROMPT[op.cmd][1]); paint(); return;
    }
    commitOp(p);
  }
  function commitScale(f) {
    if (!isFinite(f) || f <= 0) { echo('Facteur d’échelle invalide.'); return; }
    const mv = movableSel(); pushHistory(mv.length ? mv : selected);
    scaleEnts(mv, op.base.x, op.base.y, f);
    echo('✅ Mis à l’échelle ×' + f.toFixed(4).replace('.', ',') + ' (' + mv.length + ' objet(s)).');
    opGhost = null; guide = null; endOp(); paint();
  }
  function commitOp(p) {
    const mv = movableSel(); const lockedN = selected.length - mv.length;
    pushHistory(mv.length ? mv : selected);
    const note = lockedN ? ' (' + lockedN + ' verrouillé(s) non déplacé(s))' : '';
    if (op.cmd === 'move') { translateEnts(mv, p.x - op.base.x, p.y - op.base.y); echo('Déplacé.' + note); endOp(); }
    else if (op.cmd === 'copy') { const c = mv.map(cloneEntity); c.forEach(e => scene.entities.push(e)); translateEnts(c, p.x - op.base.x, p.y - op.base.y); echo('Copié (Échap pour finir).' + note); }
    else if (op.cmd === 'rotate') { const ang = Math.atan2(p.y - op.base.y, p.x - op.base.x); rotateEnts(mv, op.base.x, op.base.y, ang); echo('Pivoté de ' + Math.round(ang * 180 / Math.PI) + '°.' + note); endOp(); }
    else if (op.cmd === 'mirror') { const c = mv.map(cloneEntity); c.forEach(e => scene.entities.push(e)); mirrorEnts(c, op.p1.x, op.p1.y, p.x, p.y); selected = c; echo('Miroir créé.' + note); endOp(); }
    opGhost = null; paint();
  }
  function endOp() { op = null; opGhost = null; hideDyn(); tool = 'select'; document.querySelectorAll('.tool').forEach(b => b.classList.toggle('active', b.dataset.tool === 'select')); }

  // ---------- Cercle ----------
  function circleMove() {
    const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y);
    cursor = snapPoint(raw, circleCenter);
    $('coords').textContent = fmtM3(cursor.x) + ' , ' + fmtM3(cursor.y) + ' m';
    if (circleCenter) { const r = dist(circleCenter, cursor); circlePreview = { cx: circleCenter.x, cy: circleCenter.y, r }; if (!editing) { dynread.innerHTML = '◯ rayon <b>' + fmtM(r) + ' m</b>'; editMode(false); dyn.style.display = 'block'; placeDyn(); } }
    else circlePreview = null;
    paint();
  }
  function circleClick(p) {
    if (!circleCenter) { circleCenter = { x: p.x, y: p.y }; echo('Rayon (clic ou valeur en m) :'); }
    else { pushHistory(); G.addCircle(scene, circleCenter.x, circleCenter.y, dist(circleCenter, p), opts()); echo('Cercle créé (Échap pour finir).'); circleCenter = null; circlePreview = null; }
    paint();
  }

  // ---------- Ajuster / Prolonger (Maj = Prolonger) ----------
  function pickLineEnt(raw) {
    const near = nearScene(raw);
    const seg = SN.pickSegment(near, raw, 10 / view.pxPerMm);
    if (!seg) return null;
    for (const e of near.entities) {
      if (e.type === 'dim' || e.type === 'hatch' || e.type === 'circle' || e.type === 'image' || e.type === 'text') continue;
      if (e.points.length === 2 && ((e.points[0] === seg.a && e.points[1] === seg.b) || (e.points[0] === seg.b && e.points[1] === seg.a))) return e;
    }
    return null;
  }
  function hoverTrim(e) {
    const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y);
    const ent = pickLineEnt(raw);
    dimHover = ent ? { a: ent.points[0], b: ent.points[1] } : null;
    const ext = e ? e.shiftKey : shiftDown;
    const alt = e ? e.altKey : altDown;
    trimPreview = ent ? computeTrimPreview(ent, raw, ext, alt) : null;
    dynread.innerHTML = alt
      ? (ext
          ? (ent ? '⤢✦ <b>Prolonger intelligent</b> — jusqu\'au bord le plus loin' : '⤢✦ Prolonger intelligent — cliquez un trait')
          : (ent ? '✂✦ <b>Ajuster intelligent</b> — coupe toute la traversée en un clic' : '✂✦ Ajuster intelligent — cliquez un trait qui traverse'))
      : (ext
          ? (ent ? '⤢ <b>Prolonger</b> ce trait (relâche Maj = Ajuster)' : '⤢ Prolonger — cliquez un trait')
          : (ent ? '✂️ <b>Ajuster</b> · <b>Alt</b> = toute la traversée · glisse = effacer plusieurs' : '✂️ Ajuster — clique un trait · <b>Maj</b> = Prolonger · <b>Alt</b> = ajuster intelligent'));
    editMode(false); dyn.style.display = 'block'; placeDyn();
    $('coords').textContent = fmtM3(raw.x) + ' , ' + fmtM3(raw.y) + ' m'; paintOverlay();
  }
  // Projection d'Ajuster/Prolonger : renvoie le segment à SUPPRIMER (trim, rouge)
  // ou le segment AJOUTÉ jusqu'à la cible (extend, vert), pour l'afficher avant le clic.
  function computeTrimPreview(ent, clickPt, extend, alt) {
    const ax = ent.points[0].x, ay = ent.points[0].y, bx = ent.points[1].x, by = ent.points[1].y;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1;
    const tP = ((clickPt.x - ax) * dx + (clickPt.y - ay) * dy) / len2;
    const P = t => ({ x: ax + dx * t, y: ay + dy * t });
    if (extend) {
      const cands = [];
      for (const o of nearEnt(ent)) {
        if (o === ent || o.type === 'dim' || o.type === 'hatch' || o.type === 'image' || o.type === 'text') continue;
        for (const [c, d] of SN.entitySegments(o)) { const t = SN.rayParam({ x: ax, y: ay }, { x: bx, y: by }, c, d); if (t != null) cands.push(t); }
      }
      // alt = prolonger intelligent (le plus loin) ; sinon = le plus proche
      if (tP < 0.5) { const neg = cands.filter(t => t < -1e-4); if (!neg.length) return null; return { kind: 'ext', seg: [P(0), P(alt ? Math.min.apply(null, neg) : Math.max.apply(null, neg))] }; }
      const pos = cands.filter(t => t > 1 + 1e-4); if (!pos.length) return null; return { kind: 'ext', seg: [P(1), P(alt ? Math.max.apply(null, pos) : Math.min.apply(null, pos))] };
    }
    if (alt) {   // ajuster intelligent : aperçu de toute la traversée
      const L = Math.sqrt(len2), b = smartTrimBounds(lineIntersParams(ent), tP, L);
      if (!b) return null; return { kind: 'cut', seg: [P(b[0]), P(b[1])] };
    }
    const ts = [];
    for (const o of nearEnt(ent)) {
      if (o === ent || o.type === 'dim' || o.type === 'hatch' || o.type === 'image' || o.type === 'text') continue;
      for (const [c, d] of SN.entitySegments(o)) { const t = SN.segParam({ x: ax, y: ay }, { x: bx, y: by }, c, d); if (t != null && t > 1e-4 && t < 1 - 1e-4) ts.push(t); }
    }
    if (!ts.length) return null;
    ts.sort((a, b) => a - b);
    const bounds = [0, ...ts, 1];
    let i = 0; while (i < bounds.length - 1 && tP > bounds[i + 1]) i++;
    return { kind: 'cut', seg: [P(bounds[i]), P(bounds[i + 1])] };
  }
  // Dessin de l'aperçu (overlay direct sur le canvas après le rendu de base)
  function drawTrimOverlay() {
    if (textZoneGhost) {   // zone de texte en cours de tracé
      const a = R.worldToScreen(view, textZoneGhost.a.x, textZoneGhost.a.y), b = R.worldToScreen(view, textZoneGhost.b.x, textZoneGhost.b.y);
      ctx.save(); ctx.strokeStyle = '#eda020'; ctx.lineWidth = 1.2; ctx.setLineDash([6, 4]);
      ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)); ctx.restore();
    }
    if (trimDrag && trimDrag.path.length > 1) {   // traînée du lasso : vert = prolonger (Maj), rouge = effacer
      ctx.save(); ctx.strokeStyle = (shiftDown || trimDrag.shift) ? '#39d353' : '#ff3b30'; ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.lineJoin = 'round';
      ctx.beginPath(); const s0 = R.worldToScreen(view, trimDrag.path[0].x, trimDrag.path[0].y); ctx.moveTo(s0.x, s0.y);
      for (let i = 1; i < trimDrag.path.length; i++) { const s = R.worldToScreen(view, trimDrag.path[i].x, trimDrag.path[i].y); ctx.lineTo(s.x, s.y); }
      ctx.stroke(); ctx.restore();
    }
    if (!trimPreview) return;
    const s = trimPreview.seg.map(p => R.worldToScreen(view, p.x, p.y));
    ctx.save();
    if (trimPreview.kind === 'cut') {
      ctx.strokeStyle = '#ff3b30'; ctx.lineWidth = 3; ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(s[0].x, s[0].y); ctx.lineTo(s[1].x, s[1].y); ctx.stroke();
      // petites croix aux bouts = ce qui disparaît
      ctx.lineWidth = 1.5; [s[0], s[1]].forEach(p => { ctx.beginPath(); ctx.moveTo(p.x - 5, p.y - 5); ctx.lineTo(p.x + 5, p.y + 5); ctx.moveTo(p.x + 5, p.y - 5); ctx.lineTo(p.x - 5, p.y + 5); ctx.stroke(); });
    } else {
      ctx.strokeStyle = '#39d353'; ctx.lineWidth = 2; ctx.setLineDash([8, 5]);
      ctx.beginPath(); ctx.moveTo(s[0].x, s[0].y); ctx.lineTo(s[1].x, s[1].y); ctx.stroke();
      ctx.setLineDash([]); ctx.fillStyle = '#39d353'; const t = s[1];   // marqueur d'arrivée
      ctx.beginPath(); ctx.arc(t.x, t.y, 4, 0, 2 * Math.PI); ctx.fill();
    }
    ctx.restore();
  }
  function trimLine(ent, clickPt) {
    const ax = ent.points[0].x, ay = ent.points[0].y, bx = ent.points[1].x, by = ent.points[1].y;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1;
    const tP = ((clickPt.x - ax) * dx + (clickPt.y - ay) * dy) / len2;
    const ts = [];
    for (const o of nearEnt(ent)) {
      if (o === ent || o.type === 'dim' || o.type === 'hatch' || o.type === 'image' || o.type === 'text') continue;
      for (const [c, d] of SN.entitySegments(o)) { const t = SN.segParam({ x: ax, y: ay }, { x: bx, y: by }, c, d); if (t != null && t > 1e-4 && t < 1 - 1e-4) ts.push(t); }
    }
    if (!ts.length) { echo('Ajuster : aucune intersection sur ce trait.'); return; }
    ts.sort((a, b) => a - b);
    const bounds = [0, ...ts, 1];
    let i = 0; while (i < bounds.length - 1 && tP > bounds[i + 1]) i++;
    const t0 = bounds[i], t1 = bounds[i + 1];
    const P = t => ({ x: ax + dx * t, y: ay + dy * t });
    pushHistory();
    const idx = scene.entities.indexOf(ent); scene.entities.splice(idx, 1);
    const o = { color: ent.color, penMm: ent.penMm, layer: ent.layer };
    if (t0 > 1e-4) { const p = P(0), q = P(t0); G.addLine(scene, p.x, p.y, q.x, q.y, o); }
    if (t1 < 1 - 1e-4) { const p = P(t1), q = P(1); G.addLine(scene, p.x, p.y, q.x, q.y, o); }
    selected = []; echo('Trait ajusté.');
  }
  // Prolonge un trait vers le bord le plus proche. `noHist` : pour le prolonger au lasso (une seule pile).
  // #7 — Cibles d'un PROLONGEMENT : tout le viewport (pas seulement ~50 px autour du trait),
  // pour atteindre le « trait suivant » même éloigné. Indexé spatialement -> rapide. Inclut
  // tous les calques visibles (même verrouillés : on peut prolonger JUSQU'À un trait verrouillé).
  function extendTargets() {
    const x0 = view.panXmm, y0 = view.panYmm,
      x1 = view.panXmm + view.canvasW / view.pxPerMm, y1 = view.panYmm + view.canvasH / view.pxPerMm;
    const pick = pickFlagMap(), cand = queryIndex(x0, y0, x1, y1), out = [];
    for (let i = 0; i < cand.length; i++) { const e = cand[i]; if (pick[e.layer] && !e._lib) out.push(e); }
    return out;
  }
  function extendCore(ent, clickPt, noHist) {
    if (!ent.points || ent.points.length !== 2) return false;   // seulement les traits droits
    const ax = ent.points[0].x, ay = ent.points[0].y, bx = ent.points[1].x, by = ent.points[1].y;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1;
    const tP = ((clickPt.x - ax) * dx + (clickPt.y - ay) * dy) / len2;
    const cands = [];
    for (const o of extendTargets()) {
      if (o === ent || o.type === 'dim' || o.type === 'hatch' || o.type === 'image' || o.type === 'text') continue;
      for (const [c, d] of SN.entitySegments(o)) { const t = SN.rayParam({ x: ax, y: ay }, { x: bx, y: by }, c, d); if (t != null) cands.push(t); }
    }
    if (tP < 0.5) { const neg = cands.filter(t => t < -1e-4); if (!neg.length) return false; const t = Math.max.apply(null, neg); if (!noHist) pushHistory([ent]); ent.points[0].x = ax + dx * t; ent.points[0].y = ay + dy * t; }
    else { const pos = cands.filter(t => t > 1 + 1e-4); if (!pos.length) return false; const t = Math.min.apply(null, pos); if (!noHist) pushHistory([ent]); ent.points[1].x = ax + dx * t; ent.points[1].y = ay + dy * t; }
    ent._bb = null; return true;
  }
  function extendLine(ent, clickPt) {
    if (extendCore(ent, clickPt)) echo('Trait prolongé.');
    else echo('Prolonger : rien à atteindre de ce côté.');
  }
  // Paramètres d'intersection d'un trait droit avec la géométrie voisine (dans (0,1)).
  function lineIntersParams(ent) {
    const ax = ent.points[0].x, ay = ent.points[0].y, bx = ent.points[1].x, by = ent.points[1].y, ts = [];
    for (const o of nearEnt(ent)) {
      if (o === ent || o.type === 'dim' || o.type === 'hatch' || o.type === 'image' || o.type === 'text') continue;
      for (const [c, d] of SN.entitySegments(o)) { const t = SN.segParam({ x: ax, y: ay }, { x: bx, y: by }, c, d); if (t != null && t > 1e-4 && t < 1 - 1e-4) ts.push(t); }
    }
    return ts;
  }
  // Bornes de la « traversée » locale autour du clic : on part des intersections qui
  // encadrent le clic et on étend tant que l'écart entre intersections consécutives
  // reste petit (ponte les lignes de dormant d'un même bloc), sans dépasser MAXSPAN.
  function smartTrimBounds(ts, tP, L) {
    if (!ts.length) return null;
    const GAP = 400 / L, MAXSPAN = 3500 / L;
    const arr = ts.slice().sort((a, b) => a - b);
    let ri = 0; while (ri < arr.length && arr[ri] < tP) ri++;   // 1er >= tP
    let li = ri - 1; if (li < 0) li = 0; if (ri >= arr.length) ri = arr.length - 1;
    let lo = arr[li], hi = arr[ri];
    while (li > 0 && (arr[li] - arr[li - 1]) <= GAP && (hi - arr[li - 1]) <= MAXSPAN) { li--; lo = arr[li]; }
    while (ri < arr.length - 1 && (arr[ri + 1] - arr[ri]) <= GAP && (arr[ri + 1] - lo) <= MAXSPAN) { ri++; hi = arr[ri]; }
    return [lo, hi];
  }
  // AJUSTER INTELLIGENT (Alt) : coupe le trait sur TOUTE la traversée locale en un
  // clic (garde les bouts extérieurs). Ne touche QUE le trait cliqué.
  function smartTrim(ent, clickPt) {
    if (!ent.points || ent.points.length !== 2) { trimLine(ent, clickPt); return; }
    const ax = ent.points[0].x, ay = ent.points[0].y, bx = ent.points[1].x, by = ent.points[1].y;
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
    const tP = ((clickPt.x - ax) * dx + (clickPt.y - ay) * dy) / (L * L);
    const b = smartTrimBounds(lineIntersParams(ent), tP, L);
    if (!b) { echo('Ajuster intelligent : aucune intersection sur ce trait.'); return; }
    const P = t => ({ x: ax + dx * t, y: ay + dy * t });
    pushHistory();
    const idx = scene.entities.indexOf(ent); scene.entities.splice(idx, 1);
    const o = { color: ent.color, penMm: ent.penMm, layer: ent.layer };
    if (b[0] > 1e-4) { const p = P(0), q = P(b[0]); G.addLine(scene, p.x, p.y, q.x, q.y, o); }
    if (b[1] < 1 - 1e-4) { const p = P(b[1]), q = P(1); G.addLine(scene, p.x, p.y, q.x, q.y, o); }
    selected = []; echo('✂✦ Coupé sur toute la traversée.');
  }
  // PROLONGER INTELLIGENT (Alt+Maj) : prolonge l'extrémité côté clic jusqu'au bord le
  // plus LOIN atteignable (au lieu du plus proche).
  function smartExtend(ent, clickPt) {
    if (!ent.points || ent.points.length !== 2) { echo('Prolonger intelligent : trait droit seulement.'); return; }
    const ax = ent.points[0].x, ay = ent.points[0].y, bx = ent.points[1].x, by = ent.points[1].y;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1;
    const tP = ((clickPt.x - ax) * dx + (clickPt.y - ay) * dy) / len2, cands = [];
    for (const o of extendTargets()) {
      if (o === ent || o.type === 'dim' || o.type === 'hatch' || o.type === 'image' || o.type === 'text') continue;
      for (const [c, d] of SN.entitySegments(o)) { const t = SN.rayParam({ x: ax, y: ay }, { x: bx, y: by }, c, d); if (t != null) cands.push(t); }
    }
    if (tP < 0.5) { const neg = cands.filter(t => t < -1e-4); if (!neg.length) { echo('Prolonger intelligent : rien à atteindre.'); return; } const t = Math.min.apply(null, neg); pushHistory([ent]); ent.points[0].x = ax + dx * t; ent.points[0].y = ay + dy * t; }
    else { const pos = cands.filter(t => t > 1 + 1e-4); if (!pos.length) { echo('Prolonger intelligent : rien à atteindre.'); return; } const t = Math.max.apply(null, pos); pushHistory([ent]); ent.points[1].x = ax + dx * t; ent.points[1].y = ay + dy * t; }
    ent._bb = null; echo('⤢✦ Prolongé au plus loin.');
  }
  // ---------- Ajuster « au lasso » : glisser le clic gauche pour effacer les traits croisés ----------
  function segCross(p1, p2, p3, p4) {   // deux segments se croisent-ils ?
    const d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x);
    if (Math.abs(d) < 1e-9) return false;
    const t = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d;
    const u = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1;
  }
  function splitRuns(pts, n, closed, kill) {   // reconstruit les suites de segments survivants
    const segN = closed ? n : n - 1, order = [];
    if (closed) { let s = 0; for (const k of kill) { s = k; break; } for (let j = 1; j <= segN; j++) order.push((s + j) % segN); }
    else { for (let j = 0; j < segN; j++) order.push(j); }
    const runs = []; let cur = null;
    for (const j of order) { const a = pts[j], b = pts[(j + 1) % n]; if (kill.has(j)) { cur = null; continue; } if (!cur) { cur = [{ x: a.x, y: a.y }]; runs.push(cur); } cur.push({ x: b.x, y: b.y }); }
    return runs;
  }
  function trimDragErase(a, b) {   // AJUSTER au lasso : coupe le trait croisé ENTRE ses deux intersections voisines
    let changed = false;
    const P = (p0, p1, t) => ({ x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t });
    for (const o of scene.entities.slice()) {
      if (o._lib || !o.points || o.points.length < 2) continue;
      if (o.type === 'dim' || o.type === 'hatch' || o.type === 'image' || o.type === 'text') continue;
      if (!layMovable(o.layer)) continue;            // on ne touche pas aux calques verrouillés/gelés
      const pts = o.points, n = pts.length, closed = !!o.closed, segN = closed ? n : n - 1, cuts = {};
      for (let j = 0; j < segN; j++) {
        const p0 = pts[j], p1 = pts[(j + 1) % n];
        if (!segCross(a, b, p0, p1)) continue;
        const tc = SN.segParam(p0, p1, a, b);        // où le lasso croise ce segment
        if (tc == null) continue;
        const ts = [];                               // intersections du segment avec les AUTRES traits
        for (const other of nearEnt(o)) {
          if (other === o || other.type === 'dim' || other.type === 'hatch' || other.type === 'image' || other.type === 'text') continue;
          for (const [c, d] of SN.entitySegments(other)) { const t = SN.segParam(p0, p1, c, d); if (t != null && t > 1e-4 && t < 1 - 1e-4) ts.push(t); }
        }
        let t0 = 0, t1 = 1;                           // portion à retirer = autour de tc, bornée par les intersections
        for (const t of ts) { if (t <= tc && t > t0) t0 = t; if (t >= tc && t < t1) t1 = t; }
        cuts[j] = [t0, t1];
      }
      if (!Object.keys(cuts).length) continue;
      if (!trimDrag.committed) { pushHistory(); trimDrag.committed = true; }
      const idx = scene.entities.indexOf(o); if (idx < 0) continue;
      scene.entities.splice(idx, 1);
      const base = { color: o.color, penMm: o.penMm, layer: o.layer, dash: o.dash };
      const runs = []; let cur = null;
      for (let j = 0; j < segN; j++) {
        const p0 = pts[j], p1 = pts[(j + 1) % n];
        if (cuts[j]) {
          const [t0, t1] = cuts[j];
          if (t0 > 1e-4) { if (!cur) { cur = [{ x: p0.x, y: p0.y }]; runs.push(cur); } cur.push(P(p0, p1, t0)); }
          cur = null;                                // trou : on coupe ici
          if (t1 < 1 - 1e-4) { cur = [P(p0, p1, t1)]; runs.push(cur); cur.push({ x: p1.x, y: p1.y }); }
        } else { if (!cur) { cur = [{ x: p0.x, y: p0.y }]; runs.push(cur); } cur.push({ x: p1.x, y: p1.y }); }
      }
      for (const run of runs) if (run.length >= 2) G.addPolyline(scene, run, Object.assign({ closed: false }, base));
      changed = true;
    }
    if (changed) { selected = []; markSceneDirty(); }
    return changed;
  }
  function trimDragExtend(a, b) {   // PROLONGE au lasso : chaque trait droit croisé est étiré vers le bord voisin
    let changed = false; const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    for (const o of scene.entities.slice()) {
      if (o._lib || !o.points || o.points.length !== 2) continue;
      if (!layMovable(o.layer)) continue;
      if (trimDrag.done && trimDrag.done.has(o)) continue;
      if (!segCross(a, b, o.points[0], o.points[1])) continue;
      if (!trimDrag.committed) { pushHistory(); trimDrag.committed = true; }
      if (extendCore(o, mid, true)) { changed = true; (trimDrag.done || (trimDrag.done = new Set())).add(o); }
    }
    if (changed) markSceneDirty();
    return changed;
  }
  function trimDragMove(e) {
    const r = cv.getBoundingClientRect(), raw = R.screenToWorld(view, e.clientX - r.left, e.clientY - r.top);
    const prev = trimDrag.path[trimDrag.path.length - 1];
    trimDrag.path.push(raw); if (trimDrag.path.length > 600) trimDrag.path.shift();
    if (Math.hypot(raw.x - trimDrag.path[0].x, raw.y - trimDrag.path[0].y) > 3 / view.pxPerMm) trimDrag.moved = true;
    // Maj maintenu = PROLONGER (ne supprime pas) ; sinon = AJUSTER/effacer.
    const ext = shiftDown || trimDrag.shift;
    const changed = ext ? trimDragExtend(prev, raw) : trimDragErase(prev, raw);
    $('coords').textContent = fmtM3(raw.x) + ' , ' + fmtM3(raw.y) + ' m';
    if (changed) paint(); else paintOverlay();
  }
  function trimDragEnd() {
    const td = trimDrag; trimDrag = null;
    // #7 — Ajuster/Prolonger autorisé sur tout trait VISIBLE (même sur un calque VERROUILLÉ) :
    // dès qu'un trait est à l'écran, on peut le prolonger/ajuster. (Avant : layMovable exigeait
    // le calque déverrouillé -> impossible de toucher les traits « maison » souvent verrouillés.)
    if (td && !td.moved) { const p = td.path[0], ent = pickLineEnt(p); if (ent) { if (!layVisible(ent.layer)) { echo('👁 Trait sur un calque masqué — rends-le visible pour l’ajuster.'); } else if (td.alt && td.shift) smartExtend(ent, p); else if (td.alt) smartTrim(ent, p); else if (td.shift) extendLine(ent, p); else trimLine(ent, p); } }
    else if (td && td.committed) echo('✂️ Traits ajustés.');
    paint();
  }

  // Alt + clic sur une COTE posée : clic GAUCHE = l'agrandir jusqu'au trait suivant (vers l'extérieur),
  // clic DROIT = la rétrécir jusqu'au trait le plus proche (vers l'intérieur). L'extrémité qui bouge
  // est celle du côté du curseur ; l'autre reste en place.
  function altAdjustDim(sx, sy, inward) {
    const raw = R.screenToWorld(view, sx, sy);
    const dm = pickDimAt(raw);
    if (!dm || !dm.points || dm.points.length !== 2) return false;
    const ext = smartDimExtension({ a: dm.points[0], b: dm.points[1] }, raw, inward);
    if (ext) {
      const a = dm.points[0], b = dm.points[1];
      const da = Math.hypot(raw.x - a.x, raw.y - a.y), db = Math.hypot(raw.x - b.x, raw.y - b.y);
      pushHistory([dm]);
      if (da <= db) { dm.points[0].x = ext.b.x; dm.points[0].y = ext.b.y; }
      else { dm.points[1].x = ext.b.x; dm.points[1].y = ext.b.y; }
      dm._bb = null; markSceneDirty(); selected = [dm]; refreshProps();
      echo(inward ? '📏✦ Cote rétrécie jusqu’au trait le plus proche (Alt + clic droit).' : '📏✦ Cote agrandie jusqu’au trait suivant (Alt + clic gauche).');
    } else echo(inward ? 'Alt + clic droit — aucun trait entre les deux extrémités pour rétrécir cette cote de ce côté.' : 'Alt + clic gauche — aucun trait suivant trouvé pour agrandir cette cote de ce côté.');
    paint(); return true;
  }
  cv.addEventListener('mousedown', e => {
    cv.focus();
    if (activePage !== 'model') { pageMouseDown(e); return; }
    if (e.altKey && e.button === 2 && tool === 'select') { const r = cv.getBoundingClientRect(); if (altAdjustDim(e.clientX - r.left, e.clientY - r.top, true)) { e.preventDefault(); return; } }
    if (e.button === 1 || e.button === 2 || tool === 'pan') {
      // Double-clic MOLETTE = recentrer sur la zone de dessin (zoom étendu), façon AutoCAD.
      if (e.button === 1) {
        const now = Date.now();
        if (now - lastMidDown < 250) { lastMidDown = 0; panning = false; fitContent(); echo('🔍 Recentré sur la zone de dessin.'); e.preventDefault(); return; }
        lastMidDown = now;
      }
      if (e.button === 2) rightDown = { sx: e.clientX, sy: e.clientY };   // pour distinguer clic droit sec / panoramique
      panning = true; panStart = { sx: e.clientX, sy: e.clientY, px: view.panXmm, py: view.panYmm }; e.preventDefault(); return;
    }
    stopEdit();
    if (pasteOp && e.button === 0) { const r = cv.getBoundingClientRect(); const raw = R.screenToWorld(view, e.clientX - r.left, e.clientY - r.top); commitPaste(pasteOp.pgMenu ? pgPastePt(raw) : snapPoint(raw, null)); return; }
    if (tool === 'stretch') {
      const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top; lastScreen = { x: sx, y: sy };
      if (!stretchOp) { selecting = true; selStart = { sx, sy, w: R.screenToWorld(view, sx, sy) }; selRect = null; return; }  // phase 1 : cadre de capture
      const raw = snapPoint(R.screenToWorld(view, sx, sy), stretchOp.base || null);
      if (!stretchOp.base) { stretchOp.base = { x: raw.x, y: raw.y }; echo('ÉTIRER — point de destination (ou tapez la distance) :'); paint(); return; }
      commitStretch(raw); return;
    }
    if (tool === 'zoomwin') { const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top; lastScreen = { x: sx, y: sy }; selecting = true; selStart = { sx, sy, w: R.screenToWorld(view, sx, sy) }; selRect = null; return; }
    if (tool === 'arraypolar') { const r = cv.getBoundingClientRect(); const raw = R.screenToWorld(view, e.clientX - r.left, e.clientY - r.top); doArrayPolar(snapPoint(raw, null)); return; }
    if (tool === 'select') {
      const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
      lastScreen = { x: sx, y: sy };
      // #5 — Alt + clic sur une COTE déjà posée : on l'étend jusqu'au TRAIT PARALLÈLE SUIVANT
      // (même « magie » que l'extension intelligente à la création). On garde l'extrémité
      // opposée au curseur et on déplace l'extrémité côté curseur jusqu'au trait trouvé.
      if (e.altKey && altAdjustDim(sx, sy, false)) return;
      // Sélection « clic → déplace → clic » : si un cadre est en attente, ce clic le VALIDE.
      if (boxPending) {
        const raw = R.screenToWorld(view, sx, sy);
        const hits = SN.boxSelect(pickScene(), boxPending.anchor.w, raw, sx < boxPending.anchor.sx);
        selected = selected.concat(hits.filter(h => selected.indexOf(h) < 0));   // CUMULE (n'annule plus la sélection précédente ; Échap = vider)
        boxPending = null; selRect = null; selecting = false;
        echo(selMsg()); refreshProps(); syncCurrentLayer(); paint(); return;
      }
      // Édition par poignée façon AutoCAD : 1er clic = attrape le point (il suit le
      // curseur SANS maintenir le bouton), 2e clic = le dépose. Échap = annule.
      if (gripDrag) { applyGrip(); gripDrag = null; hotGrip = null; opGhost = null; dimPreview = null; dimHover = null; echo('Objet modifié.'); paint(); return; }
      if (e.button === 0 && !e.altKey && (pgSepStart(sx, sy) || pgMenuStart(sx, sy))) return;   // MODE CRÉATION DE PLANS : la menuiserie (un bloc) se glisse
      if (selected.length) {
        const g = hitGrip(sx, sy);
        if (g) {
          pushHistory([g.ent]);
          gripDrag = g;
          gripDrag.origAll = g.ent.points.map(p => ({ x: p.x, y: p.y }));
          if (g.ent.offMm != null) gripDrag.origOff = g.ent.offMm;
          // base du déplacement = le POINT EXACT de la poignée (milieu réel), pas le
          // point cliqué -> « centre sur centre » tombe PILE, sans décalage.
          if (g.kind === 'mid' || g.kind === 'edge') gripDrag.start = gripPoint(g);
          dragGrip(R.screenToWorld(view, sx, sy)); echo('Point attrapé — déplacez (fantôme orange) puis cliquez pour déposer (Échap = annuler).'); paintOverlay(); return;
        }
      }
      selecting = true; selStart = { sx, sy, w: R.screenToWorld(view, sx, sy) }; selRect = null; return;
    }
    if (tool === 'dim') {
      const r = cv.getBoundingClientRect(); const raw = R.screenToWorld(view, e.clientX - r.left, e.clientY - r.top);
      if (dimSeg) {
        // phase « écartement » : clic = pose la cote
        if (dimPreview) { pushHistory(); const cotId = ensureLayer('Cotation', '#b9375e'); G.addDim(scene, dimPreview.points[0], dimPreview.points[1], dimPreview.offMm, { textMm: currentDimSize, layer: cotId, color: null }); renderLayerSelect(); refreshLayers(); echo('Cote posée : ' + fmtM(dist(dimPreview.points[0], dimPreview.points[1])) + ' m'); dimSeg = null; dimPts = []; paint(); }
      } else if (dimPts.length) {
        // mode « point à point » : ce clic fige le 2e point -> on passe au réglage de l'écartement
        const p = snapPoint(raw, dimPts[0]);
        if (dist(dimPts[0], p) < 1) { echo('Les deux points sont confondus — choisissez un autre point.'); return; }
        dimSeg = { a: { x: dimPts[0].x, y: dimPts[0].y }, b: { x: p.x, y: p.y } }; dimPts = [];
        echo('Cote : éloignez le curseur pour régler l’écartement, puis cliquez pour poser.'); hoverDim();
      } else {
        // Maj -> on ignore l'accroche au trait et on force le mode « point à point ».
        const seg = shiftDown ? null : SN.pickSegment(noGridScene(nearScene(raw)), raw, 10 / view.pxPerMm);
        if (seg) { const ext = altDown ? smartDimExtension(seg, raw) : null; dimSeg = ext || { a: seg.a, b: seg.b }; echo((ext ? '📏✦ Cote intelligente' : 'Cote') + ' : éloignez le curseur pour régler l’écartement, puis cliquez pour poser.'); hoverDim(); }
        else { const p = snapPoint(raw, null); dimPts = [{ x: p.x, y: p.y }]; echo('Cote point à point — cliquez le 2e point (le point s’accroche aux extrémités/milieux).'); hoverDim(); }
      }
      return;
    }
    if (tool === 'offset') {
      if (pendingOffset) {
        pushHistory(); const s = pendingOffset.src, o = { color: s.color, penMm: s.penMm, layer: s.layer, dash: s.dash };
        if (pendingOffset.kind === 'circle') G.addCircle(scene, pendingOffset.center.x, pendingOffset.center.y, pendingOffset.r, o);
        else if (pendingOffset.kind === 'poly') G.addPolyline(scene, pendingOffset.points, Object.assign({ closed: pendingOffset.closed }, o));
        else G.addLine(scene, pendingOffset.a.x, pendingOffset.a.y, pendingOffset.b.x, pendingOffset.b.y, o);
        // On DÉSÉLECTIONNE après le décalage : on reste sur l'outil Décaler, prêt à
        // cibler un AUTRE trait (survol) sans rester collé au trait précédent.
        offsetTarget = null; selected = []; pendingOffset = null; ghost = null;
        echo('⇥ Décalé de ' + fmtM(offsetDist) + ' m — survolez un autre trait pour le décaler.'); refreshProps(); paint();
      }
      return;
    }
    if (tool === 'pgmasse') { const r = cv.getBoundingClientRect(); pmClick(R.screenToWorld(view, e.clientX - r.left, e.clientY - r.top)); return; }
    if (tool === 'emprise') { const r = cv.getBoundingClientRect(); empClick(R.screenToWorld(view, e.clientX - r.left, e.clientY - r.top)); return; }
    if (tool === 'hatch') { if (hatchHover) { pushHistory(); G.addHatch(scene, hatchHover, { pattern: hatchPattern, spacingMm: hatchSpacing, angleDeg: 45, layer: currentLayer, color: hatchColor(), holes: hatchHover.holes }); const nh = (hatchHover.holes || []).length; echo('Hachure « ' + hatchPatternName() + ' » ajoutée' + (nh ? ' (' + nh + ' zone(s) intérieure(s) contournée(s))' : '') + '.'); paint(); } else echo('Survolez une zone fermée (délimitée par des traits) avant de cliquer.'); return; }
    if (op) { const r = cv.getBoundingClientRect(); const raw = R.screenToWorld(view, e.clientX - r.left, e.clientY - r.top); const from = op.step >= 1 ? (op.cmd === 'mirror' ? op.p1 : op.base) : null; opClick(snapPoint(raw, from)); return; }
    if (tool === 'circle') { const r = cv.getBoundingClientRect(); const raw = R.screenToWorld(view, e.clientX - r.left, e.clientY - r.top); circleClick(snapPoint(raw, circleCenter)); return; }
    if (tool === 'trim') { const r = cv.getBoundingClientRect(); const raw = R.screenToWorld(view, e.clientX - r.left, e.clientY - r.top); trimDrag = { path: [raw], moved: false, committed: false, shift: e.shiftKey, alt: e.altKey }; trimPreview = null; return; }
    if (tool === 'fillet') {
      const r = cv.getBoundingClientRect(); const raw = R.screenToWorld(view, e.clientX - r.left, e.clientY - r.top);
      const ent = pickLineEnt(raw);
      if (!ent) { echo('RACCORD — cliquez une LIGNE (segment droit).'); return; }
      if (!filletFirst) { filletFirst = { ent, click: { x: raw.x, y: raw.y } }; echo('RACCORD — 2e trait :'); }
      else { applyFillet(filletFirst, { ent, click: { x: raw.x, y: raw.y } }); filletFirst = null; }
      paint(); return;
    }
    if (tool === 'matchprop') {
      const r = cv.getBoundingClientRect(); const raw = R.screenToWorld(view, e.clientX - r.left, e.clientY - r.top);
      const ent = pickAnyAt(raw);
      if (!matchSrc) { if (ent) { matchSrc = ent; selected = [ent]; echo('COPIERPROP — source définie. Cliquez les objets à aligner (Échap/Entrée = finir).'); refreshProps(); } else echo('COPIERPROP — cliquez l’objet SOURCE.'); }
      else if (ent && ent !== matchSrc) { pushHistory([ent]); applyMatch(matchSrc, ent); echo('✔ Style copié sur l’objet.'); }
      paint(); return;
    }
    if (tool === 'align') {
      const r = cv.getBoundingClientRect(); const raw = R.screenToWorld(view, e.clientX - r.left, e.clientY - r.top);
      if (!alignText) {
        const t = pickTextAt(raw);
        if (t && t.type === 'text') { alignText = t; selected = [t]; echo('ALIGNER — cliquez maintenant le TRAIT de référence (le texte s’orientera dans son sens).'); refreshProps(); }
        else echo('ALIGNER — cliquez d’abord un TEXTE à orienter.');
      } else {
        // #2 — On capte directement le SEGMENT sous le curseur (via SN.pickSegment), ce qui
        // marche pour une ligne 2 points COMME pour un CÔTÉ de polyligne (pickLineEnt, lui, ne
        // renvoyait que les lignes à 2 points -> impossible d'aligner sur une polyligne).
        const seg = SN.pickSegment(nearScene(raw), raw, 10 / view.pxPerMm);
        if (seg && seg.a && seg.b) {
          let ang = Math.atan2(seg.b.y - seg.a.y, seg.b.x - seg.a.x) * 180 / Math.PI;
          while (ang > 90) ang -= 180; while (ang <= -90) ang += 180;   // évite le texte à l'envers
          pushHistory([alignText]); alignText.angleDeg = Math.round(ang * 100) / 100; alignText._bb = null; markSceneDirty();
          echo('✔ Texte aligné sur le côté (' + Math.round(ang) + '°).'); alignText = null; selected = []; refreshProps();
        } else echo('ALIGNER — cliquez un TRAIT droit (ou un côté de polyligne).');
      }
      paint(); return;
    }
    if (tool === 'text' && e.button === 0) {
      // Zone de texte en DEUX CLICS (pas besoin de maintenir le bouton) :
      // 1er clic = 1er coin ; 2e clic = coin opposé (ou même point => texte simple).
      const r = cv.getBoundingClientRect(); const sx = e.clientX - r.left, sy = e.clientY - r.top;
      const w = snapPoint(R.screenToWorld(view, sx, sy), null);
      if (!textStart) { textStart = { w, sx, sy }; textZone = null; textZoneGhost = null; echo('TEXTE — 2e clic : coin opposé de la zone (ou même point = texte simple).'); return; }
      const moved = Math.hypot(sx - textStart.sx, sy - textStart.sy);
      let inSx = textStart.sx, inSy = textStart.sy;
      if (moved >= 5) { textZone = { a: textStart.w, b: w }; textPt = null; inSx = Math.min(textStart.sx, sx); inSy = Math.min(textStart.sy, sy); }
      else { textPt = textStart.w; textZone = null; }
      textStart = null; textZoneGhost = null;
      showTextInput(inSx, inSy);
      return;
    }
    const r = cv.getBoundingClientRect();
    place(compute(e.clientX - r.left, e.clientY - r.top));
  });

  function place(p) {
    if (tool === 'line') {
      // Outil LIGNE façon AutoCAD : on enchaîne les points à l'infini ; CHAQUE clic
      // crée un segment INDÉPENDANT (une entité « ligne » par segment, pas un bloc).
      // Entrée/Échap termine la chaîne, et l'outil reste prêt pour une nouvelle ligne.
      // (Pour un tracé relié en un seul bloc, utiliser POLYLIGNE.)
      if (!draft.length) { draft = [{ x: p.x, y: p.y }]; echo('Point suivant — clic (Entrée/Échap pour finir) :'); }
      else { pushHistory(); G.addLine(scene, draft[draft.length - 1].x, draft[draft.length - 1].y, p.x, p.y, opts()); draft = [{ x: p.x, y: p.y }]; hideDyn(); echo('Point suivant — clic, longueur en m (Entrée/Échap pour finir) :'); }
    } else if (tool === 'polyline') {
      // Clic sur le 1er point (accroché) => on FERME la polyligne en un bloc.
      if (draft.length >= 2 && dist(p, draft[0]) < tolMm()) { finishPoly(true); return; }
      draft.push({ x: p.x, y: p.y }); echo('Point suivant (clic ; clic sur le 1er point = fermer ; Entrée/Échap = finir) :');
    }
    else if (tool === 'rect') {
      if (!draft.length) { draft.push({ x: p.x, y: p.y }); echo('Coin opposé :'); }
      else { const a = draft[0]; pushHistory(); const re = G.addRect(scene, Math.min(a.x, p.x), Math.min(a.y, p.y), Math.abs(p.x - a.x), Math.abs(p.y - a.y), Object.assign({ closed: true }, opts())); draft = []; hideDyn(); echo('Premier coin :'); if (re && re.layer === MEP_LAYER_ID) { paint(); openMepLinkDialog(re, true); return; } }
    }
    else if (tool === 'arc') {
      draft.push({ x: p.x, y: p.y });
      if (draft.length === 1) echo('ARC — 2e point (sur l’arc) :');
      else if (draft.length === 2) echo('ARC — point final :');
      else { const pts = G.arc3(draft[0], draft[1], draft[2]); pushHistory(); G.addPolyline(scene, pts, opts()); draft = []; hideDyn(); echo('Arc créé. ARC — premier point :'); }
    }
    else if (tool === 'polygon') {
      if (!draft.length) { draft.push({ x: p.x, y: p.y }); echo('POLYGONE (' + polySides + ' côtés) — un sommet (rayon) :'); }
      else { pushHistory(); G.addPolyline(scene, G.regularPolygon(draft[0].x, draft[0].y, p.x, p.y, polySides), Object.assign({ closed: true }, opts())); draft = []; hideDyn(); echo('Polygone ' + polySides + ' côtés créé. Centre :'); }
    }
    else if (tool === 'dist') {
      draft.push({ x: p.x, y: p.y });
      if (draft.length === 1) echo('MESURER — 2e point :');
      else { const d = dist(draft[0], draft[1]); echo('📏 Distance : <b>' + fmtM3(d) + ' m</b> · Δx ' + fmtM3(Math.abs(draft[1].x - draft[0].x)) + ' · Δy ' + fmtM3(Math.abs(draft[1].y - draft[0].y)) + ' · angle ' + angleDeg(draft[0], draft[1]).toFixed(1) + '°'); draft = []; hideDyn(); }
    }
    else if (tool === 'area') {
      draft.push({ x: p.x, y: p.y });
      if (draft.length >= 2 && dist(p, draft[0]) < tolMm() && draft.length >= 4) { draft.pop(); finishArea(); return; }
      echo('AIRE — point suivant (' + draft.length + ' pts ; Entrée = calculer, clic sur le 1er point = fermer) :');
    }
    paint();
  }
  function finishArea() {
    if (draft.length < 3) { echo('AIRE — il faut au moins 3 points.'); draft = []; hideDyn(); paint(); return; }
    const a = G.polyArea(draft), per = G.polyPerim(draft, true);
    echo('🟦 Aire : <b>' + (a / 1e6).toFixed(2).replace('.', ',') + ' m²</b> · périmètre <b>' + fmtM(per) + ' m</b> (' + draft.length + ' sommets).');
    draft = []; hideDyn(); paint();
  }

  cv.addEventListener('dblclick', e => {
    if (activePage !== 'model') return;
    if (tool === 'select') {
      const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
      const raw = R.screenToWorld(view, sx, sy);
      const dm = pickDimAt(raw);
      if (dm) {   // double-clic sur une COTE = la sélectionner + ouvrir les Propriétés
        // (le 2e clic du double-clic a pu amorcer un déplacement de poignée : on l'annule)
        gripDrag = null; hotGrip = null; opGhost = null; dimPreview = null; dimHover = null;
        selected = [dm]; syncCurrentLayer();
        const pb = $('props');
        if (pb && pb.style.display !== 'block') toggleProps(); else renderProps();
        echo('Cote sélectionnée — modifie-la dans les Propriétés (valeur, hauteur, lignes d’attache, écartement…).');
        paint(); return;
      }
      const t = pickTextAt(raw);
      if (t) {   // double-clic sur un texte = le modifier (sauf calque verrouillé)
        if (!layMovable(t.layer)) { echo('✎ Texte sur un calque verrouillé — déverrouille-le pour le modifier.'); return; }
        startEditText(t, sx, sy); return;
      }
    }
    finishPoly(false);
  });
  // Modifier la valeur EXACTE d'une cote (indépendante de la longueur mesurée).
  // Vide -> on revient à la valeur mesurée automatiquement.
  function editDimValue(e) {
    // le 2e clic du double-clic a pu amorcer un déplacement de poignée : on l'annule.
    gripDrag = null; hotGrip = null; opGhost = null; dimPreview = null; dimHover = null;
    const measured = G.dimValue(e);
    const cur = (e.valMm != null ? e.valMm : measured) / 1000;
    appInput({
      title: 'Valeur de la cote',
      hint: 'En mètres. Vide = mesure réelle (' + fmtM(measured) + ' m). La taille du trait et de la cote ne change PAS : seul le nombre affiché change.',
      value: String(cur).replace('.', ','),
      placeholder: fmtM(measured),
      onok: ans => {
        const s = String(ans).trim().replace(',', '.');
        pushHistory([e]);
        if (s === '') { delete e.valMm; echo('Cote : valeur remise sur la mesure réelle (' + fmtM(measured) + ' m).'); }
        else { const v = parseFloat(s); if (!isFinite(v)) { echo('Valeur invalide.'); return; } e.valMm = Math.round(v * 1000); echo('Cote : valeur affichée forcée à ' + fmtM(e.valMm) + ' m (le trait garde sa taille réelle).'); }
        e._bb = null; markSceneDirty(); refreshProps(); paint();
      }
    });
  }
  // Petite boîte de saisie INTERNE (remplace prompt() du navigateur).
  function appInput(opts) {
    const ov = $('dlg'); if (!ov) return;
    $('dlg-title').textContent = opts.title || '';
    const hintEl = $('dlg-hint'); hintEl.textContent = opts.hint || ''; hintEl.style.display = opts.hint ? '' : 'none';
    const inp = $('dlg-input'); inp.value = opts.value != null ? opts.value : ''; inp.placeholder = opts.placeholder || '';
    ov.classList.add('open'); setTimeout(() => { inp.focus(); inp.select(); }, 20);
    const close = () => { ov.classList.remove('open'); inp.onkeydown = null; $('dlg-ok').onclick = null; $('dlg-cancel').onclick = null; ov.onclick = null; cv.focus(); };
    const ok = () => { const v = inp.value; close(); if (opts.onok) opts.onok(v); };
    $('dlg-ok').onclick = ok; $('dlg-cancel').onclick = close;
    ov.onclick = ev => { if (ev.target === ov) close(); };   // clic hors de la boîte = annuler
    inp.onkeydown = ev => { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); ok(); } else if (ev.key === 'Escape') { ev.preventDefault(); close(); } };
  }
  cv.addEventListener('contextmenu', e => e.preventDefault());
  // Aucun menu contextuel du NAVIGATEUR dans l'application (sauf champs de saisie, pour copier/coller).
  document.addEventListener('contextmenu', e => { const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return; e.preventDefault(); }, true);
  // ---------- Menu contextuel au style de l'application (clic droit sur le plan) ----------
  function closeCtxMenu() { const m = $('ctxmenu'); if (m) m.classList.remove('open'); }
  function showCtxMenu(sx, sy) {
    const m = $('ctxmenu'); if (!m) return; m.innerHTML = '';
    const item = (label, fn, kbd) => { const b = document.createElement('button'); b.innerHTML = label + (kbd ? '<span class="k">' + kbd + '</span>' : ''); b.onclick = () => { closeCtxMenu(); fn(); }; m.appendChild(b); };
    const sep = () => { const d = document.createElement('div'); d.className = 'sep'; m.appendChild(d); };
    const head = t => { const d = document.createElement('div'); d.className = 'pt-head'; d.textContent = t; m.appendChild(d); };
    if (selected.length) {
      head(selected.length + ' objet' + (selected.length > 1 ? 's' : '') + ' sélectionné' + (selected.length > 1 ? 's' : ''));
      item('📋 Copier', () => copySel(false), 'Ctrl+C');
      item('✂️ Couper', () => copySel(true), 'Ctrl+X');
      item('↔️ Déplacer', () => setTool('move'));
      item('⟳ Pivoter', () => setTool('rotate'));
      item('⇲ Étirer', () => setTool('stretch'));
      item('⚖️ Échelle', () => setTool('scale'));
      item('🗑️ Supprimer', () => eraseSel(), 'Suppr');
      sep();
      item('⚙️ Propriétés', () => { const b = $('props'); if (b && b.style.display !== 'block') toggleProps(); });
    } else {
      if (lastCmd) item('↩️ Répéter : ' + lastCmd, () => acceptOrRepeat(), 'Entrée');
      if (clipboard && clipboard.ents && clipboard.ents.length) item('📌 Coller', () => paste(), 'Ctrl+V');
      item('▦ Tout sélectionner', () => { selected = scene.entities.filter(x => layPickable(x.layer) && !x.lnk); if (tool !== 'select') setTool('select'); echo(selected.length + ' objet(s) sélectionné(s).'); refreshProps(); syncCurrentLayer(); paint(); }, 'Ctrl+A');
      sep();
      item('🔍 Zoom étendu', () => { pushView(); fitContent(); });
      item('🔍 Zoom fenêtre', () => setTool('zoomwin'));
    }
    m.classList.add('open');
    const mw = m.offsetWidth || 230, mh = m.offsetHeight || 220;
    m.style.left = Math.max(6, Math.min(sx, window.innerWidth - mw - 6)) + 'px';
    m.style.top = Math.max(6, Math.min(sy, window.innerHeight - mh - 6)) + 'px';
  }
  document.addEventListener('mousedown', e => { const m = $('ctxmenu'); if (m && m.classList.contains('open') && !m.contains(e.target)) closeCtxMenu(); }, true);
  window.addEventListener('mouseup', e => {
    panning = false;
    if (trimDrag && e.button === 0) { trimDragEnd(); return; }
    if (pgMDrag && e.button === 0) { pgMenuEnd(); return; }
    if (pgSDrag && e.button === 0) { pgSepEnd(); return; }
    // (Le texte se crée désormais en deux clics via le mousedown — rien à faire au relâchement.)
    // Clic droit « sec » (sans glisser) sur le plan = menu contextuel au style de l'appli.
    if (e.button === 2 && rightDown) { const moved = Math.hypot(e.clientX - rightDown.sx, e.clientY - rightDown.sy); rightDown = null; if (moved < 5 && activePage === 'model') { cv.focus(); showCtxMenu(e.clientX, e.clientY); return; } }
    if (empDrag) { const mv = empDrag.moved; empDrag = null; cv.style.cursor = 'grab'; if (mv) { pageDirty(); echo('📐 Encadré « Emprise au sol » déplacé (propre à cette page).'); } paintPage(); return; }
    if (dimDrag) { const mv = dimDrag.moved, all = dimDrag.all; dimDrag = null; cv.style.cursor = 'grab'; paintPage(); if (mv) echo(all ? '📌🟢 Cote placée à la main dans TOUTES les zones (avant + après). Double-clic = placement automatique.' : '📌🔵 Cote placée à la main dans CETTE zone seulement (Maj + glisser = avant et après ensemble). Double-clic = placement automatique.'); return; }
    if (vpDrag) { vpDrag = null; cv.style.cursor = 'grab'; paintPage(); return; }
    if (pageDrag) { pageDrag = null; return; }
    // NB : on NE dépose PAS la poignée au relâchement (mode clic→déplace→clic).
    if (selecting) {
      if (tool === 'stretch' && !stretchOp) { const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y); buildStretch(selStart.w, raw); selecting = false; selRect = null; paint(); return; }
      if (tool === 'zoomwin') { const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y); doZoomWindow(selStart.w, raw); selecting = false; selRect = null; paint(); return; }
      const moved = Math.hypot(lastScreen.x - selStart.sx, lastScreen.y - selStart.sy);
      if (moved >= 5) { finalizeSelection(true); selecting = false; selRect = null; paint(); return; }   // la zone bleue/verte CUMULE (n'annule plus la sélection précédente ; Échap = vider)
      // Clic « sec » : objet sous le curseur => sélection simple ; sinon on DÉMARRE un
      // cadre en attente (clic → déplace → clic) sans devoir maintenir le bouton.
      const ent = pickDimAt(selStart.w) || SN.pickEntity(nearScene(selStart.w), selStart.w, selTolMm()) || pickTextAt(selStart.w) || pickHatchAt(selStart.w) || pickImageAt(selStart.w);
      if (ent) {
        // Chaque clic AJOUTE l'objet à la sélection (ou le retire s'il y est déjà) :
        // on cumule les objets d'un clic à l'autre (textes, traits…). Échap vide tout.
        const i = selected.indexOf(ent);
        if (i >= 0) selected.splice(i, 1); else selected.push(ent);
        boxPending = null; selecting = false; selRect = null; lastSelBox = null;
        echo(selMsg()); refreshProps(); syncCurrentLayer(); syncTextControls(); paint(); return;
      }
      // vide : arme le cadre (le rectangle suivra la souris jusqu'au 2e clic)
      boxPending = { anchor: selStart }; selecting = false;
      echo('Cadre : déplacez puis cliquez pour valider (→ bleu : englobe · ← vert : capture). Échap = annuler.');
      paintOverlay();
    }
  });
  function finishPoly(closed) { if (tool === 'polyline' && draft.length >= 2) { pushHistory(); G.addPolyline(scene, draft, Object.assign({ closed: !!closed }, opts())); echo(closed ? 'Polyligne fermée créée (un bloc).' : 'Polyligne créée (un bloc).'); } draft = []; ghost = null; hideDyn(); paint(); }

  // ---------- Saisie dynamique (en mètres) ----------
  function editMode(on) { dynedit.style.display = on ? '' : 'none'; dynread.style.display = on ? 'none' : ''; }
  function showPassive() {
    const a = activePoint(); if (!a) return;
    dynread.innerHTML = '⟷ <b>' + fmtM(dist(a, cursor)) + ' m</b> &nbsp; ∠ ' + Math.round(angleDeg(a, cursor)) + '°';
    editMode(false); dyn.style.display = 'block'; placeDyn();
  }
  function startEdit(initial) {
    if (!gripDrag && !activePoint() && tool !== 'offset' && !(op && (op.step === 1 || (op.cmd === 'scale' && op.step === 2))) && !(tool === 'circle' && circleCenter) && !(tool === 'stretch' && stretchOp && stretchOp.base)) return;
    editing = true; editMode(true); dyn.style.display = 'block'; placeDyn();
    dyninput.value = initial || '';
    // Focus SYNCHRONE : le champ s'ouvre à la frappe d'un chiffre (keydown), donc
    // aucun mousedown ne vient voler le focus -> on garde tous les chiffres tapés.
    dyninput.focus(); const v = dyninput.value; dyninput.value = ''; dyninput.value = v;
  }
  function stopEdit() { editing = false; editMode(false); }
  function hideDyn() { dyn.style.display = 'none'; editing = false; }
  function placeDyn() { dyn.style.left = (lastScreen.x + 16) + 'px'; dyn.style.top = (lastScreen.y + 18 + cv.offsetTop) + 'px'; }

  // ---------- Outil Texte (saisie flottante à l'emplacement cliqué) ----------
  // Saisie WYSIWYG : le champ est transparent et calé exactement à l'emplacement,
  // à la bonne police/taille/couleur -> on voit le texte s'écrire sur le plan (façon AutoCAD).
  function ensureTextInput() {
    if (txtEl) return txtEl;
    txtEl = document.createElement('input'); txtEl.type = 'text'; txtEl.id = 'txtin';
    txtEl.style.cssText = 'position:absolute;display:none;z-index:30;background:transparent;border:none;border-left:1px dashed var(--primary);padding:0 0 0 1px;margin:0;outline:none;white-space:pre;overflow:visible';
    txtEl.style.caretColor = 'var(--primary)';
    cv.parentElement.appendChild(txtEl);
    txtEl.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') commitText(); else if (ev.key === 'Escape') { hideTextInput(); cv.focus(); paint(); } });
    txtEl.addEventListener('input', () => autoSizeText());
    return txtEl;
  }
  function textFont() { const f = $('txtfont'); return f ? f.value : 'system-ui,Segoe UI,sans-serif'; }
  function textColor() { const c = $('txtcolor'); return c ? c.value : ($('color') ? $('color').value : '#e8ebf2'); }
  function autoSizeText() { if (!txtEl) return; txtEl.style.width = '10px'; txtEl.style.width = Math.max(14, txtEl.scrollWidth + 4) + 'px'; }
  function showTextInput(sx, sy) {
    ensureTextInput();
    const px = Math.max(8, currentTextH * view.pxPerMm);
    txtEl.style.font = '600 ' + px + 'px ' + textFont();
    txtEl.style.lineHeight = px + 'px'; txtEl.style.height = Math.round(px * 1.18) + 'px';
    txtEl.style.color = $('color').value;
    // IMPORTANT : on ajoute cv.offsetLeft comme cv.offsetTop — sinon la saisie (donc l'endroit
    // où le texte apparaît) est décalée horizontalement du ruban de gauche (« endroit random »).
    txtEl.style.left = (sx + cv.offsetLeft) + 'px'; txtEl.style.top = (sy - px + cv.offsetTop) + 'px';
    txtEl.style.display = 'block'; txtEl.value = ''; autoSizeText();
    setTimeout(() => txtEl.focus(), 0);
    echo('TEXTE — tapez directement, Entrée pour valider (Échap pour annuler).');
  }
  function hideTextInput() { if (txtEl) txtEl.style.display = 'none'; editingText = null; }
  // DDEDIT : modifier un texte existant in-situ (double-clic).
  function startEditText(t, sx, sy) {
    editingText = t; ensureTextInput();
    const px = Math.max(8, (t.hMm || currentTextH) * view.pxPerMm);
    txtEl.style.font = '600 ' + px + 'px ' + (t.font || textFont());
    txtEl.style.lineHeight = px + 'px'; txtEl.style.height = Math.round(px * 1.18) + 'px';
    txtEl.style.color = t.color || layerById(t.layer).color;
    const s = R.worldToScreen(view, t.points[0].x, t.points[0].y);
    txtEl.style.left = (s.x + cv.offsetLeft) + 'px'; txtEl.style.top = (s.y - px + cv.offsetTop) + 'px';
    txtEl.style.display = 'block'; txtEl.value = t.text || ''; autoSizeText();
    setTimeout(() => { txtEl.focus(); try { txtEl.select(); } catch (e) { } }, 0);
    echo('Modifier le texte — Entrée pour valider (Échap pour annuler).');
  }
  function commitText() {
    const v = (txtEl.value || '').trim();
    if (editingText) { if (v) { pushHistory([editingText]); editingText.text = v; editingText._bb = null; echo('Texte modifié.'); } hideTextInput(); cv.focus(); paint(); return; }
    // #1 — Tout texte créé part sur le calque « TEXTE » et prend SA couleur (bylayer : color=null),
    // quel que soit le calque actif. Plus besoin de choisir la couleur du texte à la main.
    const texteLayer = ensureLayer('TEXTE', '#09357a');
    const opts = { hMm: currentTextH, color: null, layer: texteLayer, angleDeg: 0, font: textFont(), align: curTxtAlign(), valign: curTxtVAlign() };
    let posed = false;
    if (v && textZone) { pushHistory(); const z = textZone; G.addText(scene, z.a.x, z.a.y, v, Object.assign({ zone: true, p2: z.b }, opts)); echo('Texte « ' + v + ' » posé dans la zone (aligné ' + curTxtAlign() + '/' + curTxtVAlign() + ').'); posed = true; }
    else if (v && textPt) { pushHistory(); G.addText(scene, textPt.x, textPt.y, v, opts); echo('Texte « ' + v + ' » posé.'); posed = true; }
    textZone = null; textPt = null;
    hideTextInput(); cv.focus(); paint();
    // Après validation, on quitte l'outil Texte (évite d'en ajouter plusieurs par mégarde).
    if (posed) setTool('select');
  }

  function commitDyn() {
    const raw = (dyninput.value || '').replace(',', '.').trim();
    if (gripDrag) { const v = parseFloat(raw); if (isFinite(v) && v > 0) applyGripValue(M(v)); stopEdit(); hideDyn(); paint(); return; }
    if (tool === 'stretch' && stretchOp && stretchOp.base) { const v = parseFloat(raw); if (isFinite(v) && v > 0) commitStretch(SN.alongDir(stretchOp.base, cursor, M(v))); stopEdit(); paint(); return; }
    if (op && op.cmd === 'scale') {
      const v = parseFloat(raw);
      if (op.step === 2) { if (isFinite(v) && v > 0) commitScale(M(v) / op.ref); }   // longueur réelle en m
      else if (op.step === 1 && isFinite(v) && v > 0) commitScale(v);                 // facteur direct tapé
      stopEdit(); paint(); return;
    }
    if (op && op.step === 1) {
      if (op.cmd === 'rotate') { const deg = parseFloat(raw); if (isFinite(deg)) { const mv = movableSel(); pushHistory(mv.length ? mv : selected); rotateEnts(mv, op.base.x, op.base.y, deg * Math.PI / 180); echo('Pivoté de ' + deg + '°.'); endOp(); } stopEdit(); paint(); return; }
      const v = parseFloat(raw);
      if (isFinite(v) && v > 0) { const mv = movableSel(); pushHistory(mv.length ? mv : selected); const q = SN.alongDir(op.base, cursor, M(v)); if (op.cmd === 'copy') { const c = mv.map(cloneEntity); c.forEach(e => scene.entities.push(e)); translateEnts(c, q.x - op.base.x, q.y - op.base.y); echo('Copié.'); } else { translateEnts(mv, q.x - op.base.x, q.y - op.base.y); echo('Déplacé.'); endOp(); } }
      stopEdit(); paint(); return;
    }
    if (tool === 'circle' && circleCenter) { const v = parseFloat(raw); if (isFinite(v) && v > 0) { pushHistory(); G.addCircle(scene, circleCenter.x, circleCenter.y, M(v), opts()); echo('Cercle créé.'); circleCenter = null; circlePreview = null; } stopEdit(); paint(); return; }
    if (tool === 'offset') {
      const v = parseFloat(raw);
      if (isFinite(v) && v > 0) { offsetDist = M(v); echo('Distance de décalage : ' + fmtM(offsetDist) + ' m'); }
      stopEdit(); hoverOffset(); return;
    }
    const from = activePoint(); if (!from) { stopEdit(); return; }
    let p = null;
    if (raw.indexOf('<') >= 0) {               // "longueur<angle" (longueur en m)
      const [l, a] = raw.split('<'); const len = parseFloat(l), ang = parseFloat(a);
      if (isFinite(len) && len > 0 && isFinite(ang)) p = SN.polar(from, M(len), ang);
    } else { const len = parseFloat(raw); if (isFinite(len) && len > 0) p = SN.alongDir(from, cursor, M(len)); }
    stopEdit(); if (p) place(p);
  }
  dyninput.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') commitDyn();
    else if (e.key === 'Escape') { stopEdit(); paint(); }
  });

  // ---------- Ligne de commande ----------
  const CMD = {
    LIGNE: 'line', L: 'line', POLYLIGNE: 'polyline', PL: 'polyline', POLY: 'polyline',
    RECTANGLE: 'rect', REC: 'rect', RECT: 'rect', COTE: 'dim', DIM: 'dim', COT: 'dim', DLI: 'dim',
    HACHURES: 'hatch', HACH: 'hatch', HA: 'hatch', BHATCH: 'hatch', HACHURE: 'hatch',
    DECALER: 'offset', DECALAGE: 'offset', DEC: 'offset', O: 'offset', DC: 'offset',
    DEPLACER: 'move', DEPLACE: 'move', M: 'move',
    COPIER: 'copy', CO: 'copy', CP: 'copy',
    PIVOTER: 'rotate', ROTATION: 'rotate', RO: 'rotate',
    MIROIR: 'mirror', MI: 'mirror',
    CERCLE: 'circle', C: 'circle',
    ARC: 'arc', A: 'arc',
    POLYGONE: 'polygon', POL: 'polygon', PG: 'polygon',
    ECHELLE: 'scale', ECH: 'scale', SC: 'scale', MISEALECHELLE: 'scale',
    TEXTE: 'text', TXT: 'text', T: 'text', DT: 'text', MTEXT: 'text', TEXT: 'text',
    AJUSTER: 'trim', AJ: 'trim', TR: 'trim', PROLONGER: 'trim', EX: 'trim',
    RACCORD: 'fillet', RAC: 'fillet', FILLET: 'fillet', CONGE: 'fillet',
    ETIRER: 'stretch', ET: 'stretch', STRETCH: 'stretch',
    COPIERPROP: 'matchprop', COPIERPROPRIETES: 'matchprop', MATCH: 'matchprop',
    ALIGNER: 'align', ALIGN: 'align', ORIENTER: 'align',
    MESURER: 'dist', DISTANCE: 'dist', DI: 'dist', MES: 'dist',
    AIRE: 'area', AREA: 'area', SURFACE: 'area',
    EMPRISE: 'emprise', EMP: 'emprise', EMPRISEAUSOL: 'emprise',
    AIDE: () => openHelp(), HELP: () => openHelp(), RACCOURCIS: () => openHelp(),
    PLANMASSE: () => pmStart(), LIREPLANMASSE: () => pmStart(), VUE3D: () => pg3dOpenWin(), '3D': () => pg3dOpenWin(),
    RECOPIE: () => lnkToggle(), RECOPIEAUTO: () => lnkToggle(), OBJETPLANS: () => goSpace('plans'), OBJET: () => goSpace('classic'), CLASSIQUE: () => goSpace('classic'),
    PLANS: openPlansPanel, CREATION: openPlansPanel, CREATIONPLANS: openPlansPanel, FACADE: openPlansPanel, FACADES: openPlansPanel, FAC: openPlansPanel,
    CADASTRE: () => cadastreCmd(false), CAD: () => cadastreCmd(false), CADASTRETOUT: () => cadastreCmd(false), CADTOUT: () => cadastreCmd(false), CADASTREPARCELLE: () => cadastreCmd(true), CADPARCELLE: () => cadastreCmd(true),
    RUE: () => askStreet(v => { if (!applyStreetName()) echo('🛣 Rue « ' + v + ' » enregistrée — tape VOIRIE pour poser le texte sur le plan masse.'); }),
    VOIRIE: placeStreetText, VOIE: placeStreetText,
    DECOMPOSER: explodeSel, DECOMPOSE: explodeSel, X: explodeSel, EXPLODE: explodeSel,
    JOINDRE: joinSel, JOIN: joinSel, JOINT: joinSel,
    FERMER: () => closeSel(true), FERME: () => closeSel(true), CLOSE: () => closeSel(true),
    OUVRIR: () => closeSel(false), OUVRE: () => closeSel(false), OPEN: () => closeSel(false),
    RESEAU: arrayRect, RESEAURECT: arrayRect, ARRAY: arrayRect, AR: arrayRect,
    RESEAUPOLAIRE: arrayPolarStart, RESEAUP: arrayPolarStart, ARRAYPOLAR: arrayPolarStart,
    PAN: 'pan', PANO: 'pan', P: 'pan',
    SELECTION: 'select', SEL: 'select', S: 'select',
    ANNULER: undo, U: undo, H: undo, REFAIRE: redo, RETABLIR: redo, Y: redo,
    EFFACER: eraseSel, EF: eraseSel, SUPPR: eraseSel, EFFACERTOUT: clearAll,
    ZE: () => { pushView(); fit(); }, ZOOM: () => { pushView(); fit(); }, Z: () => { pushView(); fit(); }, ETENDU: () => { pushView(); fit(); },
    ZF: 'zoomwin', ZOOMFENETRE: 'zoomwin', ZW: 'zoomwin',
    ZP: zoomPrev, ZOOMPRECEDENT: zoomPrev, ZPREV: zoomPrev,
    GRILLE: () => toggle('grid'), ORTHO: () => toggle('ortho', true),
    POLAIRE: () => toggle('polar', true), ACCROBJ: () => toggle('osnap'), RESOL: () => toggle('snap'),
    CALQUES: toggleLayersPanel, CALQUE: toggleLayersPanel, CA: toggleLayersPanel, LA: toggleLayersPanel,
    OPTIONS: toggleOptions, PARAMETRES: toggleOptions, CONFIG: toggleOptions, OP: toggleOptions,
    CLIENT: toggleClient, CLIENTS: toggleClient,
    PROPRIETES: toggleProps, PROP: toggleProps, PR: toggleProps,
    PAGE: createPage, PRESENTATION: createPage, OBJET: () => setActivePage('model'),
    IMPRIMER: plot, PDF: plot, TRACER: plot,
    PLEINECRAN: toggleFullscreen, PLEIN: toggleFullscreen, FULLSCREEN: toggleFullscreen, FS: toggleFullscreen
  };
  // Commandes AutoCAD connues, pas encore implémentées (réponse honnête "à venir")
  const SOON = [];
  const OPPROMPT = {
    move: ['DÉPLACER — cliquez le point de base :', 'Destination : clic, ou tapez la distance en m :'],
    copy: ['COPIER — cliquez le point de base :', 'Destination : clic (répété), ou distance en m · Échap pour finir :'],
    rotate: ['PIVOTER — cliquez le centre de rotation :', 'Angle : bougez + clic, ou tapez les degrés :'],
    mirror: ['MIROIR — 1er point de l’axe :', '2e point de l’axe (clic) → crée la copie miroir :'],
    scale: ['ÉCHELLE — point de base (pivot + 1er point de la distance de référence) :', '2e point de la distance de référence (une longueur que vous connaissez) :']
  };
  // ======================= AIDE : TOUTES LES COMMANDES ET RACCOURCIS =======================
  // ⚠ À METTRE À JOUR à chaque nouvelle commande / touche / geste (règle du dépôt, voir CLAUDE.md).
  const HELP_SECTIONS = [
    { t: '⌨️ Généralités', rows: [
      ['Taper des lettres', 'Écrit dans la ligne de commande (ex. L, PL, COTE…) ; Entrée lance la commande'],
      ['Entrée / Espace', 'Valide l’action en cours, sinon RÉPÈTE la dernière commande'],
      ['Échap', 'Annule l’action en cours / vide la sélection'],
      ['Chiffres pendant un tracé', 'Saisie d’une longueur / distance / rayon en mètres'],
      ['Ctrl+Z / Ctrl+Y (ou Ctrl+Maj+Z)', 'Annuler / rétablir'],
      ['Ctrl+C · Ctrl+X · Ctrl+V', 'Copier · couper · coller (le collage suit le curseur, clic = poser)'],
      ['Ctrl+A', 'Tout sélectionner'],
      ['Suppr', 'Effacer la sélection'],
      ['Ctrl+S / Ctrl+Maj+S', 'Enregistrer / enregistrer sur le disque (.qcad)'],
      ['Ctrl+O', 'Ouvrir un fichier du disque'],
      ['F11', 'Plein écran'],
      ['F1 · AIDE', 'Cette fenêtre'] ] },
    { t: '🖱 Souris et vue', rows: [
      ['Molette', 'Zoom (autour du curseur)'],
      ['Clic molette maintenu / clic droit glissé', 'Déplacer la vue'],
      ['Double-clic molette', 'Zoom étendu (tout le dessin)'],
      ['Clic droit sec', 'Menu contextuel'],
      ['Cadre gauche → droite (bleu)', 'Sélectionne ce qui est ENTIÈREMENT dedans'],
      ['Cadre droite → gauche (vert)', 'Sélectionne ce qui est TOUCHÉ'],
      ['Clic sur une poignée', 'Attrape le point (il suit la souris), 2e clic = le déposer'],
      ['Double-clic sur une cote', 'La sélectionner + ouvrir ses Propriétés'] ] },
    { t: '✏️ Dessin', rows: [
      ['LIGNE · L', 'Ligne (Échap = finir la chaîne)'], ['POLYLIGNE · PL', 'Polyligne (Échap / Entrée = valider)'],
      ['RECTANGLE · REC', 'Rectangle'], ['CERCLE · C', 'Cercle'], ['ARC · A', 'Arc 3 points'], ['POLYGONE · POL', 'Polygone (nombre de côtés dans le ruban)'],
      ['TEXTE · T', 'Texte : clic = point, glisser = zone (alignement H/V dans le ruban)'],
      ['📐 Objet / 🏗 Objet plans (onglets en bas) · OBJET / OBJETPLANS', 'DEUX Objets séparés dans le même fichier : 📐 Objet = le DESSIN CLASSIQUE (tes traits), 🏗 Objet plans = la CRÉATION DE PLANS (plans générés). L’Objet plans naît comme une copie de ton tableau (cadres DPC02 / DPC03 / DPC04, titres, zones liées) sans tes dessins, et les plans générés s’y posent dans les bonnes cases. Les pages DP / PDF montrent l’Objet actif : en dessin classique, rien à valider dans la Création de plans pour télécharger tes PDF. Chaque Objet a son propre Ctrl+Z.'],
      ['🔁 Recopie auto (onglet en bas) · RECOPIE', 'Dans les DEUX Objets : ce que tu dessines dans les rangées AVANT / APRÈS en haut du tableau (DPC02, DPC03, DPC04, chaque colonne de façade) se recopie TOUT SEUL dans les cases du dessous (1:100, 1:150, 1:200…), à la même place dans la case. Les copies sont VERROUILLÉES (ni sélectionnables ni modifiables) : on ne modifie que les rangées du haut, puis on ajuste les rectangles « Zones liées » de chaque case. 1re activation : si les cases du dessous ont déjà des traits, confirmation puis ils sont REMPLACÉS par la copie. Clic sur l’onglet (ou RECOPIE) = éteindre / rallumer dans l’Objet affiché.'],
      ['🏗 Création de plans · PLANS', 'Page entière (détachable sur un 2e écran, molette pour défiler). 5 ÉTAPES en haut : ① Plan masse (commun) → ② Maison & toiture → ③ Menuiseries → ④ Objets (balcons, escaliers, toiture, eaux pluviales, véranda / carport glissés) → ⑤ Isolation & finitions, puis à droite le bouton 🚦 Validation (rouge = points bloquants, vert = prêt) ; aux étapes 2 à 5, onglets Face avant / Face arrière / Pignon gauche / Pignon droit — une seule vue à la fois. Les étapes 2 à 5 (🔒) s’ouvrent quand le plan masse est validé (un dossier déjà dessiné garde l’accès direct ; sans cadastre, on arrive sur ② et « Continuer sans plan masse » au ①). Le dossier repris du repérage = petite pastille 📥 en haut (survol = ses remarques). Tout se dessine en direct dans le tableau « DPC04 - PLANS FACADES » : rangée AVANT et rangée APRÈS (ITE en bleu). Traits noirs, tous en 0,01 mm. « ↗ Fenêtre séparée » = vraie fenêtre pour un 2e écran'],
      ['⇄ Miroir de … (bouton à droite des onglets)', 'La vue affichée reprend en MIROIR les extensions de sa vue opposée (avant ↔ arrière, pignon gauche ↔ pignon droit) ; menuiseries et ITE restent propres à chaque vue (ex. ITE sur le pignon gauche mais pas sur le droit). Re-clic = annuler'],
      ['🚦 Validation des plans (Création de plans)', 'Bouton à DROITE des 4 étapes, rouge tant qu’il reste un point bloquant (⛔ n), vert quand tout est bon (✓ prêt / ✅ validés / ✎ à revalider). Deux cases : à GAUCHE en vert les points bons, à DROITE en rouge les points bloquants (+ en orange ce qui est « à vérifier », sans bloquer). Chaque ligne porte le numéro de son étape ; clic = y aller (bonne étape, bonne façade). Teinte manquante : bouton « 🎨 Choisir la teinte » directement sur la ligne. Plus aucun point rouge → « ✔ Valider les plans pour la DP ». Tant qu’il reste du rouge, l’export DP02 / DP03 / DP04 (Publier PDF, Imprimer / PDF) est refusé ; plans pas validés ou modifiés depuis = question avant d’exporter. La validation est enregistrée dans le plan ; toute modification demande de revalider.'],
      ['🎨 Teinte de l’enduit (④ Isolation & finitions)', 'Reprise TOUTE SEULE de la page Renseignements du dossier QLYGO (teinte 1 + fournisseur), à chaque ouverture : sa couleur exacte vient du nuancier QLYGO. Cadre en haut de l’étape ④ : pastille, référence et d’où elle vient. « 🎨 Nuancier » = le MÊME sélecteur que la page Renseignements : fournisseurs STO / Parex / PRB, recherche par référence, Récentes (ce poste) et teintes de la société, Autre / Palette (nom + couleur). Une teinte choisie ici remplace celle du dossier dans les plans (« ↺ Celle du dossier » pour y revenir). Échap = fermer le nuancier.'],
      ['✂ Zones découpées (① Plan masse)', 'Ciseaux ✂ sur la ligne d’un trait du tableau = découper une ZONE au bout de ce trait (ex. T2 = 16,50 m dont 3 m de garage à partir de la gauche). Carte « ✂ Zones découpées » : longueur (m), depuis la gauche ou la droite du trait, NATURE (garage, véranda, extension, abri, appentis, carport, autre) ou note libre, finition de la zone (rien par défaut : l’ITE s’arrête AVANT la zone, jamais chez le voisin). Sur le plan : zone grisée, trait de coupe pointillé et son nom. ✔ Valider : la maison est raccourcie d’autant et la zone devient un volume accolé (garage…) avec sa propre finition ; × = supprimer la zone.'],
      ['Plan masse chargé tout seul (Création de plans)', 'En ouvrant la Création de plans (ou en passant dans l’espace 🏗 Objet plans), le plan masse du ① est préparé automatiquement à partir du cadastre du dossier, même s’il est rangé dans l’espace 📐 Objet.'],
      ['① Plan masse (Création de plans)', 'Le VRAI cadastre récupéré à l’ouverture du dossier (nord en haut) : parcelle du projet en rouge, voisins en gris, et une COPIE de la maison jaune (le cadastre de la zone cadastre n’est jamais touché). Clic sur un trait (sur le plan ou sur « T1, T2… » dans le tableau) = il passe en orange et sa case « Vraie longueur » s’ouvre : tape la longueur mesurée + Entrée. La 1re cote (de préférence le trait le plus long, souvent la face avant) met TOUT le plan à l’échelle — maison, parcelle et voisins ensemble, sans déformer la maison ; ce trait est marqué 📏 (retaper sa cote = nouvelle échelle). Les VRAIES LONGUEURS tapées sont la référence : chaque cote tapée est respectée, toutes en même temps (la forme se recalcule ; les angles du cadastre proches de l’équerre deviennent de vrais angles droits). Si des cotes sont impossibles ensemble, le trait concerné s’affiche ⚠ en rouge avec la longueur atteinte. FAÇADES OPPOSÉES : si la face avant n’a qu’UN trait et la face arrière aussi, et qu’ils sont parallèles, la cote tapée sur l’un est reprise automatiquement sur l’autre (✓ =T1) ; même chose entre les deux pignons. Si l’autre côté est en plusieurs traits (décroché), rien n’est recopié. Alerte ⚠ « Attention » (au-dessus du tableau et sur les lignes) quand deux façades opposées n’ont pas la même longueur totale : une façade d’UN seul trait de chaque côté (ex. 10,00 devant, 10,05 derrière) → tout écart est signalé ; façades en plusieurs traits (ex. 10 + 5 m devant, 15 m derrière) → seulement un petit écart de 0,5 à 30 cm (erreur de mesure probable), un grand écart (aile plus étroite) étant normal. La colonne « Cadastre » garde la longueur brute d’origine. Survol d’une ligne du tableau = trait surligné. C’est TOI qui choisis la FAÇADE de chaque trait (plusieurs traits pour une même façade = décrochés) ; numérotation : T1 = face avant, T2 = face arrière, T3 = pignon gauche, T4 = pignon droit, puis T5, T6… pour les traits en plus. « ↻ Proposer une façade… » (une fois la face avant choisie) remplit seulement les traits encore vides. FINITION par trait (ITE bleu / enduit D3 vert / rien) ; UNE seule épaisseur d’ITE et UNE seule épaisseur d’enduit D3 pour toute la maison (cases sous le plan, en cm). Résumé par façade sous le tableau. « ✔ Plan masse validé → les façades » : refait la maison et les volumes, la finition de chaque façade (volume par volume), ouvre les étapes 2 à 4, et POSE ce plan masse dans chaque cadre du tableau « DPC02 - MASSE » de l’Objet (calque CADRES : rangée du haut = AVANT, du bas = APRÈS avec l’ITE en bleu et le D3 en vert autour de la maison) — recliquer remplace la pose précédente. « ↺ Repartir du cadastre » (2 clics) = contour d’origine. MAUVAIS BÂTIMENT (cadastre mal récupéré, forme cassée, alerte rouge) : clique la vraie maison sur le plan (bâtiment gris, 2 clics) = c’est elle la maison ; ou « 🗺 Recharger le cadastre » (2 clics) = retélécharge le cadastre IGN du dossier et repart de zéro. Un bâtiment du cadastre qui déborde de la parcelle (maisons en bande) est coupé à la parcelle ; seules les données de la zone cadastre comptent (pas les copies posées dans les cases DP)'],
      ['Parcelle & limites séparatives (① et ② Création de plans)', 'Le plan montre TOUTE la parcelle du projet, entourée en rouge épais (= ses limites séparatives) ; si le cadastre n’a pas de « parcelle du projet », c’est la parcelle qui porte la maison. MOLETTE sur le plan = zoom avant / arrière autour de la souris ; GLISSER le fond (ou bouton du milieu) = déplacer la vue ; boutons « 🗺 Toute la parcelle » et « 🔍 Zoom maison » (en haut à gauche du plan) = se recadrer d’un clic. DISTANCES AUX LIMITES (tirets rouges + valeur en m) : pour chaque mur, la plus courte distance perpendiculaire jusqu’à la limite qui lui fait face ; « en limite » = mur posé sur la limite. Par défaut une distance par façade (la plus courte) ; sur le ① : CLIC sur une distance = la masquer, clic sur une distance pâle (pointillés) = l’afficher. Elles suivent l’échelle et les cotes tapées, et partent dans la DP2 (calque « DP02 - distances limites ») : rangée AVANT depuis le mur, rangée APRÈS depuis la face de l’ITE / de l’enduit. Le ② montre la même chose en lecture seule'],
      ['📍 Position de la maison (① Plan masse)', 'Le cadastre n’est pas juste au cm près (ex. 5 cm entre la maison et la limite alors que tout est collé). Sous le tableau des traits : ⬅ ⬆ ⬇ ➡ déplacent TOUTE la maison de 1 cm (Maj + clic = 10 cm ; haut = nord), ⟲ ⟳ la tournent de 0,1° (Maj + clic = 1°) — la parcelle ne bouge pas. « 🧲 Coller aux limites » pose d’un coup sur la limite chaque mur presque parallèle (± 6°) à moins de 30 cm d’une limite séparative, en déplaçant / tournant la maison d’un seul bloc (le nombre entre parenthèses = murs encore décollés). « ↺ Position du cadastre » annule tout recalage. La ligne du dessous dit le décalage et la rotation actuels et, pour chaque mur près d’une limite, « collé ✓ » ou l’écart en cm. Un mur à moins de 2 cm d’une limite compte « en limite ». Ensuite « ✔ Mettre à jour les façades + la DP2 » ; la Vue 3D suit tout de suite.'],
      ['Voirie (① Plan masse)', '« 🛣 Choisir la voirie » puis CLIC sur un ou plusieurs traits rouges de la parcelle qui bordent la rue (re-clic = retirer ; « ✔ Terminé » pour sortir). Chaque bord de rue reçoit 3 traits décalés de 1, 2 et 3 m vers l’extérieur (le 2e en pointillés) et le nom de la rue entre le 2e et le 3e ; des traits qui se suivent = une seule rue (angles raccordés). Nom repris de l’adresse du dossier, modifiable dans la case « Rue 1 », « Rue 2 »… ; ✕ = ce n’est plus la voirie. Posé aussi en DP2 (calque « DP02 - voirie »)'],
      ['Plan masse dans l’Objet (DP2)', '« ✔ Plan masse validé » pose le plan masse AVANT + APRÈS dans les cadres du tableau « DPC02 - MASSE » ; s’il n’y a pas ce tableau dans l’Objet, 2 cadres à part sont créés au-dessus du tableau DPC04 (sinon à droite du dessin), titrés « DPC02 - PLAN DE MASSE — AVANT / APRÈS TRAVAUX ». « 🎯 Voir le plan masse » (au ①) = l’éditeur se centre dessus'],
      ['②③④⑤ Visuels des étapes (Création de plans)', '② Maison & toiture : le plan masse du ① en lecture seule à côté des volumes (même zoom molette / glisser), avec un TRAIT INDICATIF du toit en pointillés blancs : faîtage (2 pans), faîtage + arêtiers (4 pans), flèche de la pente (1 pan) — il suit « Toit » et « Faîtage ». Maison rectangulaire : Longueur / Profondeur = les cotes tapées au ①. Gouttière 0,19 m par défaut. ③ Menuiseries : page en 50 / 50, le tableau à GAUCHE et le plan AVANT travaux à DROITE (chacun défile seul), sur le fond de la page Objet avec les traits d’aide blancs (RDC, Étage 1…) — seules les menuiseries s’y glissent. ④ Objets : même 50 / 50, seuls les objets et les volumes accolés (véranda, carport…) s’y glissent, avec leurs poignées de couleur. ⑤ Isolation & finitions : même 50 / 50 avec le plan APRÈS travaux. ZOOM sur ces plans : molette = zoom autour de la souris, clic droit (ou molette enfoncée) glissé = se déplacer, bouton ⟲ en haut à droite = plan entier. Sur ces plans : survol d’une menuiserie = sa ligne du tableau ; clic = va à sa ligne ; GLISSER une menuiserie = gauche / droite (Maj + glisser = haut / bas, change l’allège), avant ET après, au pas de 1 cm. GUIDES D’ALIGNEMENT pendant le glisser : un trait orange s’allume et la menuiserie se cale quand elle est alignée (à 7 px près) sur le bord ou le milieu d’une autre menuiserie, l’axe du faîtage ou le milieu de la façade (Maj : haut / bas d’une autre, lignes RDC / étage) ; Alt pendant le glisser = pas de calage'],
      ['🔁 Après travaux (④ Création de plans)', 'Par défaut chaque menuiserie GARDE son volet après travaux. Tableau « Après travaux » : « Volet après » = Aucun (retiré), Battant, Roulant ou Roulant solaire (dessiné comme un roulant) — case bleue = changé. « ＋ Pompe à chaleur (groupe extérieur) » = un groupe dessiné sur la rangée APRÈS de la façade. Bloc (bibliothèque) = le dessin pris dans ta bibliothèque d’OBJETS (★ = tes blocs perso ; un bloc nommé PAC / pompe / clim est proposé d’office), étiré aux dimensions EXACTES ; « — dessin standard » sinon. Pose : au sol (plots), sur pieds / support, ou fixée au mur (console) — la hauteur du bas est proposée selon la pose et reste modifiable. Position depuis le bord gauche (vide = centré), hauteur du bas depuis le sol, largeur, hauteur, profondeur (3D). Le bloc est OPAQUE : il cache le mur, l’ITE et les menuiseries derrière lui (bien net sur le plan) et il apparaît aussi en Vue 3D après travaux. Les rectangles VIOLETS (zone PAC) du repérage travaux sont repris automatiquement à l’import (📥, position et taille d’après la photo) ; ✕ = retirer'],
      ['📐 Surfaces à traiter (⑤ Création de plans)', 'Tableau calculé sur les plans APRÈS, pour chaque face et chaque volume en ITE ou enduit D3 : surface brute du mur au-dessus du rail de départ (pignons triangulaires, soubassement et sous-sol apparent compris, moins ce que cache un volume plus en avant), menuiseries déduites, surface NETTE, et retours de tableaux en mètres linéaires (2 jambages + linteau de chaque baie). Totaux ITE et D3 en bas. Se met à jour à chaque changement.'],
      ['📥 Repérage travaux (Création de plans)', 'Reprend le repérage travaux du dossier QLYGO : largeur de chaque façade (cote maison), hauteurs, débord, menuiseries M1, M2… (taille, nature, position et allège lues sur la photo), ITE (cases de la fiche, zones dessinées, rail de départ, épaisseur). Automatique à la 1re ouverture d’un dossier ; le résumé « à vérifier » = pastille 📥 en haut de la page (survol pour le lire). Re-clic = 2 clics (remplace largeurs, menuiseries et ITE ; garde les extensions). Avec des volumes (plan masse), la cote de largeur de la photo est recalée sur la bonne partie de la façade (ex. 15,20 m de maison sur 18,50 m avec le garage) et un volume hors de la zone ITE dessinée devient « non isolé » ; une zone D3 (verte) passe le volume qui la porte en enduit simple D3. UNITÉS : chaque valeur est lue en cm, m ou mm selon ce qui est plausible (« 2,30 », « 230 », « 2300 mm », « 2m30 » = 2,30 m ; une largeur de menuiserie 10× ou 100× différente de son contour sur la photo est corrigée) — chaque correction est listée « à vérifier »'],
      ['🏗 MODE CRÉATION DE PLANS (bandeau en haut)', 'Actif tant qu’on est dans l’« 🏗 Objet plans ». Bouton « ✏ Dessin classique » du bandeau = revenir à ton Objet classique (et fermer la page). Actif tant que la page Création de plans est ouverte (ici ou en fenêtre séparée). Souris près d’une menuiserie générée = cadre orange sur TOUT le bloc ; glisser = gauche / droite ; Maj + glisser = haut / bas ; clic = sélection du bloc. Elle bouge en même temps dans la rangée AVANT et APRÈS. « Quitter » = retour au dessin classique (traits retouchables un par un)'],
      ['🧱 Volumes — plan masse (Création de plans)', 'La maison telle qu’elle est sur le plan masse : la Maison (longueur le long de la face avant × profondeur, faîtage parallèle ou perpendiculaire) + ce qui y est collé (garage, véranda, aile…) : « Collé au côté gauche / droit » (+ de combien il dépasse DEVANT la face avant), « devant » / « derrière » (+ distance depuis le bord gauche de la maison) ou position libre X / Y ; largeur, profondeur, hauteurs, toit, « isolé (ITE) », « toit de la maison prolongé au-dessus » (le toit continue au-dessus du garage jusqu’à son faîtage, son pignon reste devant). Les 4 vues sont dessinées à partir d’eux (un volume devant cache ce qui est derrière). Croquis vu de dessus pour vérifier'],
      ['📐 Lire le plan masse · PLANMASSE', 'Bouton dans Volumes (ou commande PLANMASSE) : la page se range ; l’emprise AVANT travaux déjà mesurée (EMP) est pré-choisie, sinon clique la ou les zones de la maison (garage compris ; → élargir, ← resserrer, clic sur une zone prise = la retirer), Entrée. Puis la FACE AVANT : proposée en bleu d’après les cotes du repérage (Entrée = OK) ou clique son bord. Le contour est redressé (murs un peu biais, points en trop du cadastre) et découpé en volumes ; parmi les découpages possibles d’un L (maison + garage, ou grande boîte + bande) on garde celui qui colle aux cotes du repérage. Échap = revenir / annuler. Vérifie ensuite les hauteurs'],
      ['📏 Contrôle des cotes du repérage (Volumes)', 'Chaque cote de largeur du repérage doit correspondre à une partie de sa façade : ✓ = OK (ex. 15,20 m = la maison, façade totale 18,50 m avec le garage) ; ⚠ = écart non expliqué → il manque un volume (garage, véranda, aile…). À l’import, si les cotes ne collent pas à une seule boîte (ex. face avant 5 m, arrière 10 m), le volume manquant est lu sur l’emprise AVANT travaux du plan masse, ou à défaut DÉDUIT des 4 cotes (à vérifier)'],
      ['📏 Ligne des menuiseries (Création de plans)', 'Grand trait BLANC (calque « AIDE - LIGNE DES MENUISERIES », non imprimé) à la hauteur des linteaux, mesurée depuis le niveau 0 — par défaut la hauteur de la porte d’entrée. Toutes les fenêtres viennent se poser DESSOUS (même haut) ; portes et portes-fenêtres montent jusqu’à elle. Taper une allège (fenêtre) ou une hauteur (porte), ou Maj + glisser, la libère (⤒ dans le tableau = la reposer sur la ligne). Cotes des menuiseries arrondies au dixième (1,35 → 1,40 ; 1,34 → 1,30), comme les blocs de la bibliothèque. Champ en tête du tableau des menuiseries ; 0 = pas de ligne'],
      ['🧊 Vue 3D · VUE3D (ou 3D)', 'Bouton en haut de la Création de plans : la maison en 3D dans une fenêtre à côté (volumes, toits, ITE, menuiseries — chacune = la même que sur le plan, avec son repère M1, M2…). Suit en direct chaque changement. Clic-glisser = tourner · clic droit ou Maj+glisser = déplacer · molette = zoom · double-clic = recentrer · boutons : Avant / Après travaux (le TOIT NE BOUGE PAS, ni les menuiseries, ni le soubassement : SEULE l’épaisseur d’ITE / de D3 s’ajoute, là où il y a un trait bleu / vert sur le plan, à partir du rail de départ — un soubassement non isolé se retrouve en retrait sous l’ITE ; si le débord du toit ne couvre plus l’isolant (moins de 5 cm), une COUVERTINE est posée sur l’ITE à hauteur de la gouttière), vues de face, repères, couleurs du plan (bleu ITE, vert D3). Pastilles de couleur : TEINTE DE L’ENDUIT = celle de la page Renseignements du dossier ; clic = le nuancier QLYGO (STO, Parex, PRB…) pour ESSAYER d’autres teintes sur la maquette (« essai : … », ↺ = revenir à celle des plans, 📌 = la garder dans les plans ; si le dossier n’a pas de teinte, le choix va directement dans les plans) ; TOITURE (par défaut la couleur du toit actuel lue sur la photo aérienne IGN, sinon tuile rouge ; choix libre ou teintes proposées : tuile rouge, brune, ardoise, anthracite… ; ↺ = revenir à la photo aérienne) ; MENUISERIES après travaux (si la case Menuiseries est cochée sur la page Renseignements, leur coloris y est repris : RAL 7016, « gris anthracite », réf. … ; sinon blanc ; modifiable). Ces choix sont enregistrés dans le plan. Bouton « Cotes » : largeur, profondeur, égout, faîtage (comme le 2D, ITE comprise après travaux) et sur chaque face l’épaisseur d’ITE + le DÉBORD RESTANT sous le toit (orange = moins de 5 cm ; ⚠ si l’ITE dépasse le toit) ; on ne voit que les cotes des faces tournées vers soi. Clic sur une menuiserie = entourée sur le plan.'],
      ['✋ Glisser en 3D = déplacer sur les plans (Vue 3D)', 'Clic sur une menuiserie ou un objet (balcon, escalier, pierre…) = il passe en orange (la menuiserie est aussi entourée sur le plan). Une fois sélectionné, curseur « main » : GLISSER = le déplacer sur SA façade, au cm (↔ le long du mur, ↕ en hauteur : allège d’une menuiserie, hauteur d’un balcon) ; la menuiserie avance devant le mur pendant le glisser. Ctrl = un seul sens (le plus grand des deux). Au lâcher, QlygoCAD applique le même déplacement que sur le plan de façade : plans AVANT et APRÈS, DP2 / DP3, 3D redessinés ; Ctrl+Z dans QlygoCAD = annuler. Glisser ailleurs = tourner la caméra comme avant.'],
      ['⛰ Terrain réel · maquette de la parcelle (Vue 3D)', 'Par défaut, la Vue 3D montre une MAQUETTE DE LA PARCELLE, comme une maquette d’architecte : un bloc de terrain découpé autour de la parcelle du ① Plan masse (+ 6 m), avec son socle en terre, au RELIEF RÉEL (IGN LiDAR HD à 50 cm, sinon RGE ALTI). Sol net (herbe dessinée, pas de photo floue) : parcelle en vert, terrain voisin en beige, voirie du plan masse en gris avec le nom de la rue. COURBES DE NIVEAU (altitudes NGF) tous les 10 cm à 2 m selon le dénivelé, 1 courbe épaisse toutes les 5. CLÔTURES sur les limites de la parcelle (grillage par défaut), coupées là où un mur est sur la limite — à changer avec « 🧱 Clôtures ▾ ». Avec « Cotes » : DISTANCES AUX LIMITES SÉPARATIVES reprises du ① Plan masse (avant travaux depuis le mur, après travaux depuis l’ITE / l’enduit), « en limite » pour un mur posé sur la limite, ALTITUDES NGF du terrain naturel aux coins de la parcelle et « ±0,00 = … NGF » (niveau 0 = sol devant le milieu de la face avant). 3/4 avant, 3/4 arrière et Dessus cadrent toute la parcelle ; les vues de face cadrent la maison. En haut : altitude, dénivelé de la maquette, pas des courbes, source du relief. « ⛰ Terrain réel » = revenir au sol plat. Il faut le cadastre (CADASTRE), le ① Plan masse fait sur la maison du cadastre, et Internet.'],
      ['✨ Qualité (Vue 3D)', 'Bouton « ✨ » de la barre 3D, clic = changer de niveau : Éco (léger, pour les ordinateurs modestes : pas de reflets ni de relief des matières) → Normale (lumière « photo », ciel en dégradé, reflets du ciel dans les vitres et le métal, relief de l’enduit taloché, des tuiles, des briques et des pierres) → Haute (ombres plus fines, textures plus nettes vues de biais). Le choix est retenu d’une ouverture à l’autre. Si la vue rame pendant qu’on la tourne, elle baisse d’un cran toute seule (message en bas) — un clic sur ✨ la remet.'],
      ['🧱 Clôtures ▾ (Vue 3D)', 'Menu à côté de « 🏘 Alentours » : aspect des limites séparatives sur la maquette — Grillage (transparent avec poteaux), Mur / palissade plein, Bande de couleur au sol (30 cm, côté intérieur de la parcelle) ou Aucune ; COULEUR au choix (↺ = vert par défaut) et HAUTEUR (0,80 à 2,00 m). Enregistré dans le plan. Clic ailleurs ou Échap = fermer le menu.'],
      ['Cotes ▾ (Vue 3D)', '« Cotes » affiche / masque toutes les cotes ; la petite flèche ▾ juste à droite ouvre le CHOIX PAR TYPE (cases à cocher) : dimensions de la maison (largeur, profondeur) · hauteurs à l’égout · hauteurs au faîtage · débords de toit et épaisseur d’ITE · distances aux limites séparatives · étiquettes « en limite » · altitudes NGF du terrain · noms des faces (FACE AVANT…). Raccourcis : Tout · Rien · Maison seule · Parcelle seule. Le bouton montre combien de types sont affichés (ex. 6/8 ▾). Retenu sur ce poste. Clic ailleurs ou Échap = fermer.'],
      ['🏘 Alentours (Vue 3D)', 'Bouton à côté de « ⛰ Terrain réel » : remplace la maquette par 200 m de terrain sous la photo aérienne IGN, avec les bâtiments voisins à leur vraie hauteur (BD TOPO, toits en photo aérienne) et les arbres relevés au laser (LiDAR) ; les voisins qui cachent la maison deviennent transparents. Clôtures et cotes aux limites restent affichées. Re-clic = retour à la maquette de la parcelle. (Google 3D et Street View sont mis de côté depuis la v1.1.162.)'],
      ['Toit 1 pan (monopente)', 'Création de plans › Maison : en « 1 pan », les hauteurs deviennent « Égout avant » et « Égout arrière » (ou pignon gauche / droit selon le sens de la pente), INDÉPENDANTES : la pente descend toute seule vers le côté le plus bas (ex. avant 4,14 / arrière 3,65 → bas à l’arrière) — sur les 4 vues et en 3D. Les égouts de chaque face lus dans le repérage travaux sont repris au passage en 1 pan.'],
      ['＋ Extension collée à GAUCHE / à DROITE (Création de plans)', 'Sur n’importe quelle face : crée un VOLUME (garage en appentis par défaut) collé du côté choisi, vu de cette face. Il apparaît sur TOUTES les vues : de face sur le pignon où il est collé, en miroir derrière, en 3D et sur le plan masse. Une ancienne extension dessinée sur une seule face : bouton « → en faire un volume ».'],
      ['Placer ⇤ · ⇔ · ⇥ (carte d’un volume)', 'Côté face avant / centré / côté face arrière (volume collé sur un pignon) ou côté pignon G / centré / côté pignon D (volume devant ou derrière). Le placement suit la maison si elle change de taille ; taper une distance à la main le libère pour ajuster au mètre près.'],
      ['Débord de toit d’un volume', 'Chaque volume a SON débord (indépendant de celui de la maison). Un appentis (toit 1 pan) collé descend en s’éloignant de la maison.'],
      ['🗺 Plan masse du cadastre (Volumes)', 'Bouton dans Volumes : reprend automatiquement le bâtiment JAUNE du cadastre (parcelle du projet) et cherche, avec les cotes du repérage, quel mur est la face avant, l’arrière et les pignons. Le croquis montre alors le VRAI contour (jaune) avec la longueur de chaque mur. Lire le plan masse présélectionne aussi ce bâtiment.'],
      ['Petit décroché du plan masse (≤ 1,20 m)', 'Une bande étroite collée à un mur (cage d’escalier, renfoncement…) n’est plus prise pour une moitié de maison : la MAISON reste le grand volume et la bande devient « Décroché de la maison » (Toit = « Toit de la maison ») : MÊME hauteur d’égout et même débord, le pan du toit est avancé jusqu’à son mur et relié au faîtage ; la croupe (4 pans) ou le pignon (2 pans) s’élargit là où il affleure la maison, sinon un petit pan le referme. Ce choix « Toit de la maison » existe aussi pour tout volume accolé côté gouttière (② Volumes).'],
      ['Clic sur un mur du croquis (Volumes)', 'Si l’orientation trouvée n’est pas la bonne : clique le mur qui est la FACE AVANT (bleu = face avant actuelle) → les volumes et toutes les vues sont recalculés.'],
      ['2 hauteurs d’égout sur une façade (repérage)', 'Si le repérage porte 2 cotes verticales différentes (ex. 2,50 m à gauche, 3,50 m à droite), la façade est coupée en 2 parties : « Partie à 3,50 m d’égout » est créée dans Volumes, la limite est prise sur le décroché de la zone ITE (sinon au milieu).'],
      ['┆ Trait séparateur (glisser)', 'Trait blanc pointillé (non imprimé) entre deux parties au même nu (maison / partie à autre hauteur, garage…). Le curseur devient ⟷ : GLISSER à gauche / droite = la partie d’un côté rétrécit, l’autre s’élargit ; au relâché toutes les vues sont redessinées.'],
      ['＋ Ajouter un étage (ligne des menuiseries)', 'Ajoute un 2e trait blanc = ligne du dessous + 2,80 m (modifiable, ✕ = retirer). Le tableau gagne une colonne « Niveau » (RDC / Étage 1…) : chaque fenêtre se cale sous la ligne de SON niveau ; une porte-fenêtre d’étage part du plancher de l’étage (ligne − hauteur de porte). Une porte de garage reste au RDC'],
      ['🧱 Objets (④ Objets)', 'Étape à part, après les menuiseries : à gauche les boutons et le croquis vu de dessus, à droite le plan de façade (molette = zoom, clic droit glissé = se déplacer, ⟲ = plan entier). ＋ Balcon / ＋ Palier : clique ensuite sur le MUR du croquis (vu de dessus, face avant en bas) où l’accrocher. ＋ Escalier : 1er clic = le BAS (point d’entrée, au sol), 2e clic = le HAUT (la sortie, contre le mur ou sur le palier) ; le sens, la longueur et la hauteur (celle du palier visé) en sont déduits, marches de 17,5 cm environ. ＋ Pierre (modénature) : zone libre, soubassement en pierre ou chaîne d’angle gauche / droite, sur la façade affichée. ＋ Barrière : voir « 🚧 Barrière ». Chaque objet a sa fiche : façade, position depuis le bord gauche, largeur, avancée (profondeur), hauteur du dessus depuis le sol, épaisseur, garde-corps (ajouré) ; 📍 Replacer = recliquer sur le croquis ; ✕ = retirer. Un objet est COMMUN à toutes les vues : un balcon de 90 cm sur la face avant ressort de 90 cm sur les deux pignons, est caché derrière la maison sur la face arrière, et apparaît en 3D.'],
      ['🧱 Déplacer un objet (balcon, palier, escalier)', 'Sur le croquis vu de dessus de l’étape ④ Objets : GLISSE l’objet pour le déplacer le long du mur ; amené sur un autre mur, il change de façade. Escalier : glisse son point VERT (bas, départ au sol) ou ROUGE (haut, arrivée) — l’escalier se recalcule tout seul (sens, longueur, écart du mur) ; posé sur un palier / balcon, il monte à sa hauteur. Sur les élévations (plan ou aperçu de la page) un objet se survole et se glisse comme une menuiserie : gauche / droite = le long du mur (vu de côté : écart du mur pour un escalier), Maj = monter / descendre ; Suppr le retire. Plans, plan masse et 3D suivent.'],
      ['🪜 Poser / étirer sur le PLAN DE FAÇADE (④ Objets)', 'Après ＋ Balcon, ＋ Palier ou ＋ Escalier, clique directement sur le plan de façade à droite (cadre pointillé orange). Balcon / palier : 1 clic à la hauteur de son DESSUS (il se cale sous la porte la plus proche). Escalier : 1er clic = le HAUT (point ROUGE, ex. au bord du balcon, à sa hauteur : il s’y accroche), 2e clic = le BAS (point VERT, au sol, là où il démarre) — l’escalier longe le mur. Barrière : clic sur le trait où elle se pose (voir « 🚧 Barrière »). Ensuite, sur le plan de façade : clic sur l’objet = le SÉLECTIONNER (rien ne bouge) ; ses points apparaissent alors, avec le MÊME code couleur pour tous les objets : ROUGE = le point le plus HAUT (haut de l’escalier, dessus du palier, haut de la barrière, pointe du chien assis…), VERT = le point le plus BAS (départ de l’escalier, dessous de la dalle, bas d’une pierre…), ORANGE = bords GAUCHE / DROIT (largeur, longueur), BLEU = point intermédiaire (dessus d’une dalle sous son garde-corps, façade du chien assis). Les cases de la carte restent là pour la précision.'],
      ['👆 Sélectionner puis déplacer (④ Objets)', 'Un objet ne bouge qu’une fois SÉLECTIONNÉ : clic dessus sur le plan de façade, ou clic sur sa carte à gauche (cadre orange plein). Puis glisse-le dans tous les sens (gauche / droite ET haut / bas), ou tire ses points de couleur. Clic dans le vide du plan = plus rien de sélectionné. Objets RELIÉS = un BLOC (cadres orange pointillés) : escalier « Arrive sur » un palier / balcon, barrière posée sur un palier / balcon (carte « 🔗 Posée sur ») — glisser l’un d’eux déplace TOUT le bloc, aussi loin qu’on veut ; ses points n’agissent que sur lui (ex. étirer seulement la barrière du palier). Barrière sur toute la largeur du palier : elle suit aussi son élargissement.'],
      ['⌨ Objet sélectionné au clavier (④ Objets)', 'Une fois un objet sélectionné (clic sur le plan ou sur sa carte) : flèches ← → ↑ ↓ = le pousser de 5 cm (Maj + flèche = 50 cm ; un objet relié emmène son bloc) · Suppr (ou ⌫) = le retirer (Ctrl+Z pour le remettre) · Échap = ne plus rien sélectionner.'],
      ['🎨 Code couleur des objets (④ Objets)', 'Chaque sorte d’objet a SA couleur, la même partout : pastille du bouton ＋, bande à gauche de sa carte, cadre sur le plan de façade et croquis vu de dessus. Balcon orange, palier brun, escalier orange foncé, pierre / bandeau sable, barrière / clôture gris, velux bleu ciel, panneaux solaires bleu, cheminée brique, chien assis ocre, pignon en façade saumon, descente EP gris-bleu, objet bibliothèque violet. Les points restent : ROUGE = haut, VERT = bas, ORANGE = côtés.'],
      ['⤓ Glisser un bouton ＋ sur le plan (③ Menuiseries, ④ Objets)', 'Les boutons ＋ Fenêtre, ＋ Porte-fenêtre, ＋ Porte d’entrée, ＋ Porte de garage (③) et ＋ Balcon, ＋ Palier, ＋ Velux, ＋ Cheminée, ＋ Descente… (④) se GLISSENT comme des tampons : maintiens le clic sur le bouton, amène-le sur le plan de façade de droite (l’étiquette devient pleine quand tu es dessus) et lâche là où il va. Une menuiserie se pose centrée sur le point lâché ; un escalier pose son 1er point, clique ensuite le 2e. Un simple clic sur le bouton marche toujours comme avant.'],
      ['🖱 Double-clic et clic droit sur le plan (③ Menuiseries, ④ Objets)', 'Double-clic sur une menuiserie = sa ligne du tableau (case Largeur prête à taper) ; sur un objet = sa carte dépliée. Clic droit SANS glisser sur une menuiserie ou un objet = petit menu : ✏ Ouvrir, ⧉ Dupliquer, ↔ Répartir ce niveau (menuiseries), 🗑 Retirer. Échap ou clic ailleurs = fermer. Clic droit GLISSÉ = se déplacer dans le plan (comme avant).'],
      ['📏 Cotes en direct (③ Menuiseries, ④ Objets)', 'Pendant qu’on glisse une menuiserie ou un objet sur le plan de façade, deux cotes roses montrent la distance au bord GAUCHE et au bord DROIT de la façade (au tableau de la baie, volets non compris).'],
      ['↔ Répartir (③ Menuiseries)', 'Bouton « ↔ Répartir » sous les boutons ＋ : les menuiseries du même niveau que celle sélectionnée (sinon celles du RDC) sont posées à écarts ÉGAUX sur toute la largeur de la façade, bords compris, dans leur ordre actuel. Ctrl+Z pour revenir.'],
      ['🌈 Couleurs (Création de plans)', 'Chaque ÉTAPE a sa couleur (① gris-bleu, ② violet, ③ bleu, ④ orange, ⑤ vert) : bouton d’étape, onglet de façade actif et titres des cartes. Chaque FAMILLE aussi : menuiseries (fenêtre bleue, porte-fenêtre turquoise, porte d’entrée brune, garage grise) sur leur bouton ＋, leur ligne du tableau et leur cadre sur le plan ; objets comme avant. Pastille sur chaque onglet de façade : verte = fait (menuiseries posées / objets / isolation choisie selon l’étape), orange = encore à faire, grise = rien.'],
      ['🏠 Forme du toit en images (② Maison & toiture)', 'Dans Toiture, la liste « Toit » est remplacée par 4 images : 2 pans, 4 pans, 1 pan, Toit plat. Un clic = cette forme (celle en cours est entourée en orange).'],
      ['🧩 Parties de la façade (② Maison & toiture)', 'Une barre de couleur = la façade affichée. « ▥ 2 parties » / « ▥ 3 parties égales » la coupe ; ✂ coupe une partie en deux, ✕ la fond avec sa voisine, « ↺ Une seule partie » revient au départ. Clic sur une partie (ou ses boutons 🏠 Façade / 🔺 Pignon) = BLEU façade ↔ ORANGE pignon : le mur de cette partie monte en triangle sous son propre petit toit (même pente que la maison), sur les plans, le plan masse et en 3D. Glisse le trait blanc entre deux parties (au 5 cm) ou tape la largeur ; la dernière partie prend le reste. Matière du pignon (enduit, pierre, brique, bardage…) : si elle diffère de la façade, toute la partie, jusqu’au sol, prend cette matière. Possible seulement sur une façade côté pente. Le pignon créé apparaît en ④ (son point ROUGE règle son sommet) ; ✕ sur sa carte = la partie redevient façade.'],
      ['🔺 Hauteur et angle d’un pignon de partie (② Maison & toiture)', 'Dans la carte d’une partie en 🔺 Pignon : « Sommet (m) » = hauteur exacte de la pointe depuis le niveau 0, « Angle (°) » = pente des 2 côtés du petit toit (le sommet se recalcule). Sur le plan de façade de ② (bouton 🏠 Façade (DP4)), le point ROUGE au sommet se glisse haut / bas. La hauteur choisie est gardée quand tu changes la largeur de la partie. Elle peut dépasser le faîtage de la maison de 3 m au plus.'],
      ['🏡 Maisons types (② Maison & toiture)', 'À la 1re ouverture de ②, un bandeau propose 27 maisons types en image, rangées par familles (puces en haut) : ⭐ Suggérées (celles qu’on trouve dans le département du chantier, d’après le code postal de la fiche), Formes simples (plain-pied, R+1, 4 pans, longère, toit plat, monopente), Régionales (longère bretonne, néo-bretonne, normande et alsacienne à colombages, mas provençal, bastide, basque, chalet savoyard), Ville et bourgeoises (échoppe bordelaise, maison de maître, meulière, maison de ville du Nord, toit à la Mansart), Pavillons (années 30, sur sous-sol, Phénix, de constructeur), Contemporaines (cubique toit plat, toit papillon, ossature bois), ou Toutes. Un clic pose une maison COMPLÈTE : hauteurs et toiture, matériau des murs des 4 façades (vue Avant travaux), couleur de toiture par défaut (si ni la photo aérienne ni ton choix ne la donnent) et ses éléments (cheminées, chiens assis, génoise, corniche, chaînes d’angle, colombages, bandeau, rez en pierre, perron, balcon). Sont toujours gardés : les cotes du plan masse, les menuiseries, les objets ajoutés à la main, et les éléments ou matériaux du style que tu as retouchés. « Plus tard » ferme le bandeau ; Ctrl+Z annule.'],
      ['ℹ Détails du plan (② Maison & toiture)', 'Sous le plan de droite, « ▸ Détails du plan » est replié par défaut : il contient l’explication du plan et le contrôle des cotes du repérage. Le chiffre ⚠ dit combien de cotes sont à vérifier. Un clic l’ouvre, il reste ouvert tant que tu ne le refermes pas.'],
      ['🧱 Fenêtres du soubassement en 3D (Vue 3D)', 'Une baie posée dans un soubassement NON isolé (ITE au niveau du RDC) n’a ni retours d’isolant autour, ni appui repris devant l’isolant. Si l’ITE descend jusqu’au sol, elle les a. Une baie à cheval n’a de retours que sur la partie isolée.'],
      ['🎯 Plan DP4 précis comme la zone de dessin (③ Menuiseries, ④ Objets, ② Façade)', 'Molette = zoom : dès qu’on zoome, la partie visible du plan est REDESSINÉE en vrai, les traits restent fins et nets (plus de flou) ; ⟲ = plan entier. Tous les traits du plan DP4 sont accrochables (F3 : extrémité □, milieu △, intersection ✕, perpendiculaire ⊥, proche ⧗ avec « Proche »). POINT DE BASE : une menuiserie ou un objet se déplace depuis le point de SON dessin qu’on attrape (bout ou milieu d’un de ses traits, coin, milieu d’un bord — carré orange pendant le glisser), et c’est ce point qui vient se poser pile sur le trait visé (ex. coin du palier sur le bas de la porte). Les petits carrés sur l’objet sélectionné = ses points d’accroche. Ce qu’on déplace ne s’accroche jamais sur lui-même. Menuiserie : gauche / droite (Maj = aussi haut / bas). Alt = sans accroche.'],
      ['👻 Spectre (④ Objets)', 'Pendant un glisser sur le plan de façade, un SPECTRE (le dessin de l’objet, en transparence) montre exactement où il atterrira si tu lâches : tout l’objet (et son bloc) quand tu le glisses, le bord tiré quand tu tires un point. Une étiquette donne le déplacement (↔ / ↕ en m) et la cote du point se met à jour en direct.'],
      ['🚧 Barrière, clôture, portail (④ Objets)', 'Plus de bouton ＋ pour eux dans les plans 2D : ce détail est réservé à la 3D. Une barrière déjà posée dans un ancien projet reste listée : sa carte permet de la régler ou de la retirer (🗑). Les garde-corps des balcons et paliers restent (case Garde-corps de leur carte).'],
      ['🔗 Escalier « Arrive sur » (④ Objets)', 'Dans la carte de l’escalier, « Arrive sur » choisit EXACTEMENT à quoi son haut (point rouge) s’accroche : un palier / balcon de la liste, « auto » (le plus proche) ou « rien » (seuil, sol). Accroché, il prend sa hauteur, se colle pile sur son bord et le SUIT quand on déplace le palier / balcon ; le limon d’un escalier à marches seules est raccordé à l’épaisseur de la dalle (dessus et dessous alignés).'],
      ['🧲 Aimantation précise (④ Objets)', 'Sur le plan de façade, en posant un objet, en le glissant ou en tirant un de ses points : mêmes ACCROCHES que dans la zone de dessin (F3) — extrémité □, milieu △, intersection ✕, perpendiculaire ⊥ (depuis le point de départ), et proche ⧗ si « Proche » est activé ; un repère vert affiche le type. Boutons 🧲 Accroches / Proche en haut du plan pour les couper / remettre. Sans accroche sous la souris : aimant aux bouts des traits, aux traits verticaux et horizontaux proches et aux seuils de porte (repères orange). Objet glissé : c’est son coin le plus proche de la souris qui s’accroche. Alt enfoncé = pas d’aimant. Pour poser une barrière : quand plusieurs traits sont proches, Tab passe au trait suivant (i/n affiché) avant de cliquer.'],
      ['🏠 Toiture : velux, cheminée, chien assis, pignon en façade (④ Objets)', 'Ligne « Toiture » : ＋ Velux, ＋ Cheminée, ＋ Chien assis (lucarne), ＋ Pignon en façade. Clique ensuite sur le TOIT dans le plan de façade (côté pente) là où il se trouve, ou sur un mur du croquis. Toutes les cotes se règlent dans sa carte (position, largeur, recul du mur ou distance depuis la gouttière le long de la pente, dépassement de la cheminée, hauteur de façade et pente de la lucarne, sommet du pignon, matériau). Sur le plan : glisser = gauche / droite et monter / descendre dans la pente (vu de côté : avancer / reculer) ; pignon en façade : glisser vers le haut = sommet plus haut. Vu des autres façades, ce qui dépasse du toit (souche de cheminée, lucarne de profil, pignon) est dessiné et le reste est caché derrière la toiture. Aussi en 3D.'],
      ['🔺 Façade divisée (pignon en façade)', '« ＋ Pignon en façade » : une partie de la façade monte en pignon avec son petit toit qui rejoint la toiture (ex. 10 m : façade, 3 m de pignon, façade). Largeur et sommet dans la carte. Matériau au choix (enduit, pierre, brique, bardage…) ; « matériau jusqu’en bas » l’applique aussi à la partie de mur sous le pignon (bords tracés, menuiseries épargnées). Après travaux avec ITE, le pignon passe en enduit.'],
      ['↶ Ctrl+Z / Ctrl+Y dans Création de plans', 'Panneau (ou fenêtre séparée) de Création de plans ouvert : Ctrl+Z annule la dernière modification des PLANS (cote, menuiserie, objet, ITE, toit…, ou un objet glissé sur le plan), Ctrl+Y ou Ctrl+Maj+Z la rétablit — jusqu’à 80 pas. Boutons ↶ ↷ en haut du panneau. Pendant la frappe dans un champ, Ctrl+Z annule d’abord ce que tu tapes (comme d’habitude). Panneau fermé : Ctrl+Z annule le dessin comme avant.'],
      ['🖥 Création de plans = tout l’écran', 'Le mode Création de plans prend la place de la zone de dessin (l’un OU l’autre, jamais les deux) et s’ouvre sur ① Plan masse. « ✏ Voir dans le dessin » (ou Quitter) revient au dessin.'],
      ['🏘 Changer de style (② Maison & toiture)', 'En haut de la carte Maison : la maison type choisie (clic = la reposer telle quelle) et « 🔄 Changer de style… », qui rouvre le bandeau des 27 maisons types. Les éléments posés par l’ancien style et jamais retouchés sont remplacés par ceux du nouveau ; tout le reste est gardé. Tout reste modifiable ensuite.'],
      ['🛖 Chien assis : 3 poignées vue de côté (④ Objets)', 'Sur un PIGNON (vue de côté), le chien assis a 3 poignées : BLEUE (haut de sa façade) = glisser vers le haut / le bas pour sa hauteur, en avant / arrière pour son recul ; VERTE (pied) = glisser le long de la pente ; ROUGE (faîtage) = sa hauteur (la pente de son toit suit, sur toutes les façades). Puis ajuster au chiffre dans la carte. Gouttières sous ses 2 bas de pente.'],
      ['🛖 Chien assis : pointe vue de face (④ Objets)', 'Sur la façade côté pente, le chien assis sélectionné a un point ROUGE à sa POINTE (en haut) : glisse-le vers le haut / le bas = la pente de son toit. Il s’aimante sur la HAUTEUR DU FAÎTAGE de la maison (jamais au-dessus) pour aligner les deux sommets. Point BLEU = haut de sa façade, points ORANGE = largeur.'],
      ['🎨 Matériaux de façade : meulière, granit, préfabriqué', 'Carte « 🎨 Façade existante » (dernière étape) : la liste Matériau propose aussi Meulière (pierres irrégulières à gros joints), Granit (gros moellons gris) et Panneaux préfabriqués (joints tous les 1,20 m × 2,50 m, maisons Phénix). Hachure sur les plans AVANT, texture en 3D ; boutons rapides « meulière » et « granit ».'],
      ['🏠 Rez-de-chaussée d’un autre matériau (Façade existante)', '« Rez-de-chaussée en » : le rez (du haut du soubassement au plancher de l’étage, ou jusqu’à l’égout en plain-pied) prend un autre matériau que le reste de la façade — ex. rez en pierre, étage en bardage (chalet). Un trait sépare les deux matériaux sur le plan ; en 3D le mur est coupé au plancher. « comme la façade » = un seul matériau.'],
      ['🖼 Encadrements des baies (Façade existante)', '« Encadrements des baies » : un cadre autour de chaque fenêtre et porte de la façade (jambages + linteau) — Pierre (harpée : une pierre longue, une courte, linteau en 3 claveaux), Brique (harpée, linteau en briques debout) ou Enduit lisse (plate-bande). Couronne autour d’un œil-de-bœuf. Dessiné sur le plan AVANT et en 3D, caché après ITE / enduit ; les volets ouverts se posent à côté du cadre.'],
      ['🪟 Volets persiennés (③ Menuiseries)', 'Colonne Volet : « Persienné » = volets battants à lames horizontales (cadre, traverse au milieu, lames tous les 4,5 cm) sur le plan et en 3D. Aussi dans la colonne « volet après travaux ». Les maisons types du Sud, de ville et de maître proposent les persiennes pour les nouvelles fenêtres.'],
      ['⭕ Œil-de-bœuf (③ Menuiseries)', 'Bouton ＋ Œil-de-bœuf (ou Type = Œil-de-bœuf) : baie RONDE, Largeur = diamètre (60 cm par défaut), allège = hauteur de son bas depuis le RDC. Dessin : dormant rond et petits bois en croix ; trou rond dans le mur en 3D. Se glisse sur le plan comme une fenêtre.'],
      ['🔆 Marquise / ⛺ Auvent (④ Objets › Avancées)', 'Bouton ＋ : posée tout de suite sur la façade affichée, centrée au-dessus de la porte d’entrée (si sa position est tapée), sinon au milieu. Carte : position, largeur, avancée, « Bord avant à » (depuis le sol) ; auvent : un pan (appentis) ou deux pans avec petit pignon bois, pente. Dessinée sur les élévations ET en 3D ; après ITE elle avance avec l’isolant.'],
      ['🔷 Bow-window (④ Objets › Avancées)', 'Avancée vitrée à pans coupés (ou carrée) : allège maçonnée, vitrages, linteau et petit toit de tuiles en croupe contre le mur. Carte : avancée, bas (0 = au sol ; plus haut = bow-window d’étage avec dessous), hauteur, allège, pente, matériau. Après ITE ses murs passent en enduit.'],
      ['🧊 Porte-à-faux (④ Objets › Avancées)', 'Encorbellement : l’étage avance au-dessus du rez-de-chaussée sur toute la largeur de la façade (réglable). Sa façade est percée des menuiseries de la façade (elles restent visibles) ; case « corbeaux dessous » = consoles en pierre (en bois si bardage).'],
      ['🔻 Fenêtre triangulaire / 〽 Lambrequins (④ Objets › Avancées)', 'Fenêtre triangulaire : dans un PIGNON, sa pente suit celle du toit (ou la pente tapée) ; « Base à » depuis le sol. Lambrequins : planche de bois découpée (dents ou festons) sous le bord du toit — sous l’égout au bout du débord, ou sous les rampants sur un pignon ; hauteur et largeur du motif réglables.'],
      ['👆 Tablette / écran tactile', 'Dans les plans (zone de dessin, plans de façade de la Création de plans, plan masse) : 1 doigt qui glisse = clic gauche maintenu (déplacer une menuiserie, un objet, une poignée, ou glisser un bouton ＋ sur le plan) ; toucher bref = clic ; deux touchers rapides = double-clic ; APPUI LONG = clic droit ; 2 doigts = déplacer la vue ; pincer / écarter = zoom. Sur le plan de façade, glisser le FOND (pas sur une menuiserie / un objet) fait défiler la page ; sur le plan masse, il déplace la vue. Bouton ＋ (objet, menuiserie) : un toucher l’ajoute sur la façade affichée, à placer ensuite au doigt. En 3D : 1 doigt = tourner (ou glisser l’objet touché), 2 doigts = déplacer, pincer = zoom, double toucher = vue 3/4. Les listes et panneaux défilent normalement.'],
      ['📱 Mode tablette (QlygoCAD en ligne)', 'Sur une tablette (iPad…), QlygoCAD en ligne (qlygo.fr/qlygocad, ou le bouton « Ouvrir dans QlygoCAD » de la fiche dossier) s’ouvre directement sur la Création de plans, en PLEIN ÉCRAN (Android : dès le premier toucher, bouton ⛶ pour basculer ; iPad : Safari quitte le plein écran à chaque saisie, donc ouvrir QLYGO depuis son icône sur l’écran d’accueil, le ⛶ l’explique), sans bandeau QlygoCAD : UNE seule barre en haut = les étapes ① à ⑤ (en chiffres, l’étape ouverte en clair) et 🚦 Validation, ↶ ↷, 🧊 Vue 3D, 💾 Enregistrer et ⋯ (menu : 📥 Repérage travaux, ⇄ Miroir de façade, 🚪 Quitter = retour à la fiche du dossier QLYGO, en proposant d’enregistrer). Le choix de la façade (Avant, Arrière, Pignon G, Pignon D) est en tête de la colonne de gauche. Pas de dessin classique, ni ruban ni ligne de commande. ① Plan masse = des ONGLETS à gauche (Cotes · Épaisseurs · Voirie · Position · Validation : une seule étape affichée, « Valider cette étape » passe à l’onglet suivant, ✓ = faite ; l’explication se déplie en la touchant), le plan masse à droite : PINCER à 2 doigts = zoom (le plan suit les doigts), glisser = déplacer la vue ; bouton ⛶ Plein écran (en haut du plan) = le plan sur TOUT l’écran, ✕ Réduire pour revenir ; toucher un trait du plan (même en plein écran) ouvre sa cote dans le pavé, prête à taper. ② Maison & toiture = mêmes ONGLETS (Style · Dimensions · Sous-sol · Toiture · Annexes · Parties · Extensions · Fin, puis ③ ; toucher un autre onglet que Style = choisir le style plus tard), le plan (vue de dessus ou façade DP4) à droite ; les onglets par façade (Parties, Extensions) affichent la façade. ③ Menuiseries = onglets Menuiseries · Niveaux (lignes RDC, étages, soubassement) · Terminé ; l’onglet Menuiseries = une LISTE COURTE (une ligne par menuiserie : M2 · Fenêtre · 1,2 × 1,25 · RDC) et UNE fiche ouverte : toucher une ligne ouvre sa fiche ; les cotes sont sur une rangée, le type, le niveau, les vantaux et le volet se choisissent en touchant un bouton ; une menuiserie ajoutée ouvre sa fiche ; toucher une menuiserie sur le plan ouvre aussi sa fiche (la glisser la déplace toujours) ; « Façade suivante » passe à l’onglet suivant, puis à ④. ④ Objets = un ONGLET par catégorie à ajouter (Façade · Avancées · Toiture · Eaux pluv. · Terrain), les objets posés restent listés dessous. ⑤ Isolation & finitions = une section par ONGLET (Teinte · Après travaux · Surfaces · Matériau · ITE · Enduit D3), l’onglet choisi reste quand on change de façade. PLEIN ÉCRAN PARTOUT : chaque façade (③ Menuiseries, ④ Objets, ⑤ Isolation & finitions, vue façade de ②) a son bouton ⛶ Plein écran (en bas à droite du plan) = la façade sur TOUT l’écran, ✕ Réduire pour revenir ; pincer à 2 doigts = zoom fluide (le plan suit les doigts), ⟲ = revenir au plan entier ; en plein écran, toucher une menuiserie / un objet le sélectionne et le glisser le déplace (sa fiche se voit en réduisant). Le choix reste d’une étape à l’autre. Sur ordinateur, rien ne change.'],
      ['🔢 Cotes au pavé numérique (tablette)', 'Sur tablette, toucher une cote ouvre le PAVÉ QlygoCAD en bas à DROITE, sous le plan (le clavier de l’iPad ne s’ouvre plus et le formulaire n’est jamais caché) : 0-9, virgule, ⌫ = effacer le dernier chiffre, C = tout effacer, − = valeur négative, ▶ / ◀ = valide et passe au champ suivant / précédent, OK ✓ = valide et ferme ; toucher ailleurs valide aussi. Le 1er chiffre tapé remplace la valeur affichée (surlignée). La virgule s’affiche, les calculs lisent un point.'],
      ['⌨ Barre de touches (tablette)', 'Sur un appareil tactile, une barre flottante remplace le clavier : Échap, ↩ Entrée, ⌫ Suppr, ↶ Annuler, ↷ Rétablir, et ⇧ Maj / Alt / Ctrl qui restent enfoncées jusqu’au toucher suivant (Alt = glisser sans accroche). ⠿ = la déplacer, ▾ = la replier. Dans le dessin, ⌨ ouvre le clavier de l’écran sur la ligne de commande (taper une commande, une longueur…) et ☰ affiche les commandes courantes (Ligne, Déplacer, Décaler, Cote…) à lancer d’un toucher. Sur tablette, le ruban garde des boutons à taille du doigt et défile en le glissant ; dans le navigateur, la Vue 3D s’ouvre par-dessus le dessin (✕ Fermer la 3D pour revenir).'],
      ['↔ Glisser une avancée (plan de façade)', 'Clic sur l’avancée = sélection ; glisser = déplacer (gauche / droite, haut / bas ; les lambrequins restent sous le toit) ; points ORANGE gauche / droit = largeur.'],
      ['🧱 Couverture (② Maison & toiture)', 'Dans Toiture, la liste « Couverture » choisit le matériau du toit : tuiles mécaniques, romanes, canal, plates, ardoise, zinc (joints debout) ou bac acier. Les plans de façade prennent la hachure qui va avec (tuiles, canal, petits rangs, lignes verticales…) et la Vue 3D sa texture et sa couleur (sauf si une couleur de toit est choisie à la main). Chaque maison type pose sa couverture (ardoise pour une longère, canal pour un mas…).'],
      ['🧱 Pignons maçonnés (② Maison & toiture)', 'Toit 2 pans : le bouton « Pignons maçonnés » fait monter les murs pignons AU-DESSUS du toit, avec un chaperon le long des rampants et des « pas de moineau » (épaulements) en bas — comme sur les longères bretonnes. Il met le débord de toit des pignons à 0. Re-cliquer l’enlève.'],
      ['🔥 Souche sur le pignon (④ Objets, cheminée)', 'Dans la carte d’une cheminée : « ⬅ Souche sur le pignon » / « Souche sur le pignon ➡ » la place contre le mur pignon de gauche / de droite, à cheval sur le faîtage (cheminée bretonne).'],
      ['📐 Toit en L', 'Une aile 2 pans collée sur le côté gouttière de la maison, faîtage perpendiculaire et assez haute : son toit se prolonge DANS celui de la maison jusqu’au faîtage. Les noues se dessinent toutes seules (plans de façade et 3D), sans toit qui dépasse.'],
      ['🛖 Formes de lucarne (④ Objets)', 'Dans la carte d’un chien assis, « Forme » : Chien assis (en retrait sur le toit) · À fronton (façade maçonnée en pierre dont le triangle dépasse du petit toit) · Passante (sa façade est dans le plan du mur et descend SOUS l’égout : le toit et la gouttière sont coupés devant elle ; « Descend sous l’égout » règle de combien) · Gerbière (passante avec une porte de grenier en bois). Chaque forme reprend ses tailles courantes.'],
      ['🧱 Objets de toit devant les tuiles', 'Chien assis, cheminée, velux, panneaux solaires… cachent les hachures de tuiles derrière eux (comme les traits d’ITE).'],
      ['🪜 Escalier accroché aux traits (④ Objets)', 'En posant un escalier (ou balcon, palier) sur le plan de façade, le point s’accroche aux bouts des traits de la maison, aux traits horizontaux (sol, niveau du RDC…) et aux seuils de porte : repères bleus + carré. Ex. 1er point sur la ligne du RDC, 2e au sol. Alt enfoncé = pose libre.'],
      ['🪟 Appui / seuil (③ Menuiseries)', 'Colonne « Appui » de chaque menuiserie : Aucun, Béton, Pierre. Fenêtre = appui débordant sous la fenêtre ; porte / porte-fenêtre = seuil. Dessiné sur les plans et en 3D. (Volets : colonne Volet — battant, roulant, et après travaux roulant solaire.)'],
      ['⚙ Réglages de l’appui (③ Menuiseries)', 'Appui choisi (Béton / Pierre) : bouton ⚙ à côté = une ligne sous la menuiserie avec Épaisseur, Débord de chaque côté, Saillie devant le mur (vide = valeur par défaut) et « Après ITE » : repris devant l’isolant (nouvel appui, par défaut), englobé par l’ITE (il disparaît sur le plan après et en 3D) ou conservé tel quel. Re-clic sur ⚙ = replier.'],
      ['Ctrl+C / Ctrl+V dans Création de plans', 'Clic sur une ligne du tableau des menuiseries (③) ou sur une carte d’objet (④) = la sélectionner (cadre orange), Ctrl+C = la copier, Ctrl+V = coller une copie avec les MÊMES caractéristiques : sur la même façade elle se pose juste à droite, sinon sur la façade affichée (change d’onglet puis Ctrl+V pour la mettre sur une autre façade). Dans un champ de saisie, Ctrl+C / Ctrl+V restent le copier-coller du texte. Ctrl+Z annule le collage.'],
      ['▸ Cartes d’objets repliables (④ Objets)', 'Chaque objet est une carte repliée (nom + façade · largeur · hauteur) : ▸ / ▾ = déplier / replier ses cotes. Un objet qui vient d’être posé s’ouvre tout seul. Les boutons d’ajout sont rangés par familles (Façade, Barrières & clôtures, Toiture, Eaux pluviales) ; le croquis vu de dessus est sous le plan de façade.'],
      ['🗺 / 🏠 Vue de dessus ou Façade (② Maison & toiture)', 'Boutons en haut du panneau de droite : « Vue de dessus » = les volumes de la maison (comme le plan masse), « Façade (DP4) » = le plan de la façade de l’onglet affiché, pour régler sous-sol, soubassement ou toit en voyant le résultat (molette = zoom).'],
      ['↔ Débord par façade (② Maison & toiture)', 'Sous « Débord de toit » (2 pans / monopente) : un débord différent par façade (ex. 0,80 m devant et derrière, 0 sur les pignons). Vide = le débord commun. Plans DP4, coupe DP3, 3D, cotes de débord restant, couvertine et descentes EP suivent.'],
      ['Poignées des objets (④ Objets, plan de façade)', 'Balcon / palier : point ORANGE = hauteur du dessus, BLEUS = bords gauche / droit (largeur), VERT = hauteur du garde-corps, VIOLET = dessous de la dalle (épaisseur). Pierre / objet de bibliothèque : bords gauche / droit + haut. Escalier : rouge (haut) / vert (bas). Barrière : bouts + hauteur. Alt = sans aimantation.'],
      ['Objet sélectionné = poignées seules (④ Objets)', 'SURVOL d’un objet = contour orange pointillé + son nom. Une fois CLIQUÉ (sélectionné) : plus de cadre ni d’étiquette, seulement ses POIGNÉES et ses POINTS D’ACCROCHE (petits carrés, zone de prise large) : glisser un point d’accroche = déplacer l’objet en le tenant par CE point, qui s’aimante sur les points du plan (angles, milieux, perpendiculaire…). Alt = sans aimantation.'],
      ['⛰ Pente du terrain (④ Objets, groupe Terrain)', 'Carte « ⛰ Pente du terrain » de la façade affichée : hauteur de soubassement VISIBLE au bout gauche et au bout droit (m), puis « la pente va de … à … » (m depuis le bord gauche vu de dehors) : plat avant et après. Le sol du plan de façade suit (poignées 4 m / 7 m glissables) et la 3D montre le talus le long de la façade. « ↺ Plat » = terrain plat sur cette façade.'],
      ['📐 Emprise au sol automatique (Création de plans)', 'Plus rien à mesurer : l’emprise AVANT travaux = contour de la maison du ① plan masse validé (zones découpées comprises : garage…) ; APRÈS travaux = ce contour élargi, trait par trait, de l’épaisseur de SA finition (ITE, enduit D3, rien = 0, retours contre un garage compris) + les volumes « en projet » (extension, carport… ; terrasse, perron et pergola non comptés). Sans plan masse validé : les volumes de ② et la finition de chaque façade. Recalculée à chaque changement, affichée dans ① et ⑤ (Avant / Après / Emprise créée) et reportée dans l’encadré « Emprise au sol » des pages et dans les champs Avant / Créée / Après. La mesure à la main (EMP) reste possible mais est remplacée au prochain changement dans Création de plans.'],
      ['🧱 Éléments de façade (④ Objets, groupe Façade)', 'Un clic pose l’élément sur TOUTE la façade affichée : « 〰 Génoise » (rangs de tuiles canal sous l’égout ; carte : Rangs 1 à 4, le haut reste sous l’égout), « ▬ Corniche » (moulure sous l’égout), « ▥ Chaînes d’angle » (pierres en harpe aux deux coins, du sol à l’égout), « ▦ Colombages » (pans de bois à l’étage s’il y en a un, sinon sur tout le mur ; carte : Bois = écharpes / croix de Saint-André / poteaux seuls, Entraxe poteaux ; les bois s’arrêtent autour des menuiseries). Ce sont des cartes « Pierre » : Position, Largeur, Bas à, Hauteur et poignées comme une pierre ; le Motif se change dans la carte. Plans de façade et 3D (devant l’ITE après travaux).'],
      ['🏠 Formes de toit (② Maison, colonne Toiture)', 'Clic sur une IMAGE : 2 pans, « Décalé » (2 pans dissymétrique : faîtage décalé, case « Faîtage à » en % depuis la face avant — ou le pignon gauche si le faîtage va vers l’arrière ; vide = 50 % centré), 4 pans, « ½ croupe » (demi-croupe : pignons écrêtés par une petite croupe, case « Hauteur de croupe »), Mansarde (brisis raide + terrasson : cases « Hauteur du brisis » et « Recul du brisis », débord en coyau), Papillon (deux pans qui descendent vers une noue : case « Noue à » en % ; les murs côté gouttière montent jusqu’au « faîtage » = point haut, la noue est à « l’égout »), 1 pan, toit plat. Cases vides = automatique. Façades DP4, coupe DP3, plan masse (traits indicatifs), surfaces d’ITE et 3D suivent.'],
      ['Haut de l’ITE d’un pignon (⑤ Isolation & finitions)', 'Maison 2 pans, onglet d’un PIGNON : « Haut de l’ITE ». SANS débord de toit sur ce pignon (débord plus petit que l’ITE + 5 cm), l’ITE monte jusqu’au FAÎTAGE − 20 cm (point le plus haut du toit moins 20 cm) : trait bleu horizontal sous le faîtage sur le pignon, trait d’angle qui monte jusque-là (avec son trait du haut) sur les façades voisines, ITE écrêtée en 3D, surfaces recalculées. Avec un débord, l’ITE s’arrête sous le toit. Taper une hauteur (m) = réglage à la main (règlement contraire) ; vider = automatique.'],
      ['⬆⬇ Ordre d’affichage des objets (④ Objets)', 'Dans la carte d’un objet, « Affichage » : auto (le plus en avant passe devant), premier plan (devant tous les autres objets), arrière-plan (derrière les autres objets, toujours devant son mur) — comme l’ordre des calques d’AutoCAD, ex. un escalier devant un balcon.'],
      ['📏 Cotes partielles du plan masse (①)', 'Pas besoin de taper toutes les vraies longueurs : celles que tu connais recalent le cadastre, les autres (marquées « auto ») gardent la longueur du cadastre. Le plan masse se valide quand même ; la Validation signale seulement les cotes non mesurées.'],
      ['🅢 Sous-sol apparent en 3D', 'Devant la façade où le sous-sol est apparent, le terrain est creusé en RAMPE : palier plat de 2 m devant la porte de garage, puis pente (≈ 15 %) qui remonte jusqu’au terrain. Les menuiseries posées dans le soubassement (Niveau « Soubassement ») sont percées dans le bandeau et visibles en 3D.'],
      ['☀ Panneaux solaires (④ Objets, ligne Toiture)', '＋ Panneaux solaires puis clic sur le pan de toit (côté pente). Champ de panneaux 1,13 × 1,72 m posés à plat sur la pente : largeur, longueur (le long de la pente), distance depuis la gouttière ; la carte affiche le nombre de panneaux et la puissance approx. (kWc). Glisser sur le plan = déplacer.'],
      ['▭ Bandeau (④ Objets)', '＋ Bandeau : bande horizontale en saillie (20 cm) sur toute la façade affichée, au plancher de l’étage (ou sous l’égout en plain-pied). Hauteur, position et largeur réglables (c’est une « Pierre » de motif Bandeau). Visible en 3D.'],
      ['✂ DP3 – coupe automatique', 'La coupe du corps principal est dessinée et mise à jour toute seule : sol, fondations, murs coupés hachurés, dalle du niveau 0, planchers d’étage, plancher des combles, toiture (débords compris), ITE / enduit D3 en APRÈS, cotes niveau 0 → égout et → faîtage, largeur. Dans le tableau « DPC03 » de l’Objet : colonne Façade avant / arrière = coupe longitudinale, colonne Pignon = coupe transversale, rangée du haut = avant, du bas = après. Sans tableau DPC03 : 2 cadres à part (avant / après) au-dessus du plan masse.'],
      ['🌧 Gouttières et descentes EP (④ Objets)', 'Ligne « Eaux pluviales » : case Gouttières (sous chaque bord de toit côté pente, en 3D ; la bande de gouttière reste sur les plans) et matériau (zinc, PVC blanc, alu anthracite, cuivre). ＋ Descente EP puis clic sur le plan de façade (ou sur un mur du croquis) : tuyau du sol jusqu’à la gouttière, avec colliers, dauphin et naissance ; vu de côté, col de cygne jusqu’au bord du débord. « ＋ Descentes aux 2 bouts » en pose une à chaque extrémité de la façade affichée. Glisser la descente sur le plan = la déplacer ; « Haut à » vide = égout de la maison.'],
      ['🎨 Façade existante (⑤ Isolation & finitions)', 'Pour chaque façade : matériau AVANT travaux (enduit, pierre, brique, bardage bois, béton) + couleur, ou un préréglage (pierre rouge, blonde, grise, brique rouge, bardage, enduit sable). Hachuré sur la rangée AVANT (menuiseries épargnées) et sur l’APRÈS si la façade n’est ni isolée ni enduite ; texturé dans la Vue 3D : on voit ce que devient une façade en pierre après travaux.'],
      ['🛡 Garde-corps : hauteur et type', 'Balcon, palier ET escalier : case « garde-corps », hauteur (m) et Type : barreaudé (traits verticaux), main courante simple, plein, vitré. Escalier : case « plein (maçonné) » — décochée = marches seules sur 2 limons, dessous LIBRE (2D et 3D).'],
      ['🔗 Relier les garde-corps escalier + palier / balcon', 'Quand le HAUT d’un escalier arrive sur un palier ou un balcon, une bannière propose « relier leurs garde-corps ? ». Oui : rampe sur l’escalier, garde-corps sur le palier / balcon à la MÊME hauteur et du même type, OUVERT seulement au droit de l’escalier. La question apparaît dès que le haut de l’escalier arrive (à 60 cm près, même hauteur) sur un palier / balcon dont le garde-corps n’est pas relié. Non : la question ne revient plus pour cet escalier.'],
      ['➕ Ajouter à la maison (② Maison & toiture)', 'Sous la carte Maison : boutons 🚗 Garage, 🪟 Véranda, 🧱 Extension, 🅿 Carport, 🌿 Pergola, ▭ Terrasse, ▤ Perron, 🏚 Abri de jardin. Chacun se colle sur un côté libre de la maison avec des dimensions par défaut (modifiables dans sa carte). Il apparaît sur le plan masse (② et DP2), sur les 4 élévations et en 3D : véranda VITRÉE (montants alu, toit verre), carport / pergola OUVERTS sur poteaux, terrasse / perron en dalle. Case « projet » = volume créé par les travaux : dessiné seulement en APRÈS (plans et 3D). Véranda, carport, pergola, terrasse, perron, abri sont INDÉPENDANTS : collés à la maison mais ils ne décalent pas les positions des menuiseries et ne changent pas la cote de la façade. Pour les placer : GLISSE-les sur le plan masse du ② (ils se collent contre le mur le plus proche), ou glisse-les sur le plan de façade du ④ Objets (le long de la façade). Ils restent TOUJOURS collés à la maison (au moins 1 m de contact, ils peuvent dépasser l’angle) : lâchés plus loin, ils reviennent contre le mur le plus proche — seul l’abri de jardin peut être libre dans la parcelle. Ils apparaissent aussi sur le plan masse du ①.'],
      ['⛰ Pente du terrain réglable (soubassement par façade)', 'Dans « ⛰ Soubassement par façade », lignes « Pente du terrain » : de … à … (m depuis le bord gauche vu de dehors) = le terrain est plat avant, en pente entre les deux, plat après (ex. la pente démarre après la véranda). Vide = pente sur toute la façade. Ou GLISSE les ◆ orange sur l’aperçu de la façade (③ / ⑤). Murs, ITE, rail et objets suivent ; la 3D garde une pente régulière entre les coins.'],
      ['⛰ Soubassement par façade (② Maison)', 'Sous « Soubassement », ouvre « ⛰ Soubassement par façade » : une hauteur par façade (vide = le soubassement général). Ex. pignon gauche 1 m, pignon droit 0 : la maison reste DROITE (même niveau 0 partout), c’est le TERRAIN qui descend. Les façades avant et arrière reçoivent un terrain en pente entre les deux (trait de sol incliné, mur jusqu’au sol, rail d’ITE qui suit la pente), les pignons restent à plat. Les objets (palier, escalier…) se posent sur le sol à leur pied. En 3D : talus en pente autour de la maison.'],
      ['⛰ Bouts du soubassement = façades voisines (② Maison)', 'Le soubassement d’un pignon part, à chaque bout, de la hauteur de la façade qui le touche à ce coin (ex. pignon droit : 2,20 du côté face avant, 0 du côté face arrière) : la pente suit les extrémités de chaque façade. Une façade réglée en pente (« Pente du terrain ») ne fixe pas les coins de ses voisines.'],
      ['🪟 Menuiseries au niveau Soubassement (③ Menuiseries)', 'Dès qu’un soubassement existe (général OU sur une seule façade), la colonne « Niveau » propose « Soubassement » : la menuiserie se pose sous le trait du soubassement.'],
      ['🏠 Décroché aligné sur un pignon (plans)', 'Un volume qui prolonge un mur sans retrait (ex. avancée de 1 m derrière, au nu du pignon gauche) : sur ce pignon le mur est dessiné d’un seul tenant, sans trait vertical de séparation. Sur le pignon opposé, où l’on voit 2 toits, le trait reste.'],
      ['Niveau de chaque menuiserie (③ Menuiseries)', 'Colonne « Niveau » : Sous-sol, Soubassement, RDC, Étage 1, 2… pour TOUTES les menuiseries, portes de garage comprises (une porte de garage en Soubassement part du sol ; à un étage, du plancher de cet étage).'],
      ['Niveau « Soubassement » (③ Menuiseries)', 'Quand la maison a un soubassement (② Maison) : le tableau des menuiseries propose le niveau « Soubassement » (en plus de RDC / Étage / Sous-sol) et un champ « 📏 Soubassement : trait SOUS le niveau 0 à … m » (0,20 m par défaut). Un trait blanc « Soubassement » (non imprimé) est tracé à cette hauteur sur les plans : les fenêtres de ce niveau (soupiraux, vide sanitaire…) se posent dessous, leur allège est comptée depuis le sol.'],
      ['Écarts égaux (glisser une menuiserie)', 'En glissant une menuiserie sur le plan (③ / ④), sur la même rangée : elle se cale à la MÊME distance d’une voisine qu’un écart déjà présent entre deux menuiseries (ex. une au milieu, une à droite → la 3e se pose à gauche au même écart). Deux barres orange « = 1,20 m » montrent les écarts égaux. Alt = pas de calage.'],
      ['🅢 Sous-sol (niveau -1)', 'Création de plans › ② Maison : « Ajouter un sous-sol », sa profondeur sous le niveau 0 (le sol / la route) et les faces où il est APPARENT (terrain au niveau du sous-sol : accès garage…). Le sous-sol est SOUS le niveau 0 (sous la route) : sur ces faces il est dessiné sous le trait de sol ; ailleurs il est enterré (invisible). Le soubassement, lui, reste au-dessus du niveau 0 (il surélève la maison) : on peut avoir les deux. En ③, colonne Niveau = « Sous-sol » : la menuiserie (porte de garage, fenêtre, porte…) part du sol du sous-sol ; une porte de garage ajoutée sur une face apparente y va directement. En rouge = face où il est enterré (non dessinée). En 3D : murs du sous-sol + terrain creusé devant les faces apparentes. PARTIE VISIBLE : sous chaque face cochée, « depuis le bord gauche » / « depuis le bord droit » + distance (m), ou « centrée, décalée de » + décalage du milieu (m, + = vers la droite, 0 = au milieu) — maison vue de face — et « largeur … m » = seule cette partie est apparente (ex. descente de garage de 3 m) ; vide = toute la façade (⚠ tant que ce n’est pas précisé). Les menuiseries du sous-sol sans position s’y répartissent ; en 3D seule cette partie est creusée.'],
      ['🏚 Bâtiment du voisin (② Maison)', 'Création de plans › ② Maison › Extension : « ＋ Bâtiment voisin devant cette façade » (ex. garage du voisin collé au pignon droit). Nom, position (depuis le bord gauche de la maison, vue de face), largeur, hauteur à gauche / à droite (toit en pente) et profondeur. Il est dessiné en GRIS hachuré DEVANT la façade (avant et après travaux, calque « FAÇADE - bâtiment voisin ») avec son nom : il cache la partie du mur derrière lui, l’ITE n’est posée (et comptée dans les surfaces) que sur la partie visible. Sur les vues d’à côté il apparaît de profil, et en Vue 3D comme un bloc gris.'],
      ['Ctrl+C / Ctrl+V sur une menuiserie (mode création de plans)', 'Clic sur une menuiserie du plan, Ctrl+C, Ctrl+V : elle suit la souris, clic sur une façade (avant ou après, n’importe quelle vue) = une NOUVELLE ligne (M5, M6…) dans le tableau des menuiseries, même type, taille, vantaux et volets, posée à cet endroit. La HAUTEUR est bloquée (même hauteur que l’original) : seul le côté gauche / droite suit la souris. Échap = annuler'],
      ['Suppr (ou Ctrl+X) sur une menuiserie (mode création de plans)', 'Supprime la menuiserie du plan ET sa ligne dans le tableau des menuiseries (rangée avant et après)'],
      ['Survol d’une ligne du tableau des menuiseries', 'La menuiserie est entourée en orange sur le plan (rangée avant ET après) ; à l’inverse, la souris sur une menuiserie du plan surligne sa ligne dans le tableau'],
      ['Page Création de plans — code couleur', '① Plan masse : le cadastre réel + tableau des traits (jaune). ② Maison & toiture : 🏠 Maison (violet : dimensions · hauteurs · toiture) à gauche et 📐 Volumes de la maison (jaune, vu de dessus, cotes de chaque côté, chaîne des décrochements + total, mises à jour pendant la frappe ; seulement les faces avec ITE / enduit, toutes si aucune) à droite ; 🧱 Volumes accolés (jaune, s’il y en a, avec leur nature : garage, véranda, perron…) ; ➕ Extensions (gris). ③ 🪟 Menuiseries (orange, avec la vignette de chaque menuiserie). ④ 🟦 Isolation ITE (bleu) ; 🟩 Enduit simple D3 (vert)'],
      ['Vantaux (tableau des menuiseries)', 'Fenêtre / porte-fenêtre : auto (le plus proche en taille) ou 1, 2, 3, 4 vantaux — la bibliothèque prend la menuiserie de ce nombre de vantaux la plus proche en taille. Porte de garage : à ajouter soi-même (« ＋ Porte de garage »), posée sur le garage à sa position'],
      ['Soubassement (Création de plans)', 'Hauteur AJOUTÉE SOUS la maison (sous-sol, garage…) : égout et faîtage restent mesurés depuis le niveau 0 ; allège négative = menuiserie dans le soubassement (ex. porte de garage à −2 m)'],
      ['Extension accolée / aile en L', 'Accolée : sur le côté, derrière le débord de la maison (partie cachée supprimée) ; toit en tuiles hachuré, 2 pans pignon visible, appentis ou plat. Aile en L : devant la vue (on voit son pignon ou sa façade), elle cache la maison derrière elle'],
      ['ITE (rangée APRÈS)', 'Jamais sur le toit : un trait à la hauteur du rail de départ le long de chaque volume isolé — il S’ARRÊTE au bord de chaque menuiserie qu’il croise (porte, baie…) et reprend de l’autre côté, même pendant qu’on la glisse ; à un angle extérieur, trait vertical décalé de l’épaisseur de la finition de la face VOISINE (ITE → épaisseur d’ITE en bleu, enduit D3 → 1 cm en vert, rien → pas de trait) ; contre un volume de finition différente (garage), trait vertical à la jonction ; il s’arrête sous la rive / la gouttière'],
      ['Bas de l’ITE (⑤ Isolation & finitions)', 'Par façade, « Bas de l’ITE » : AU NIVEAU DU RDC par défaut (l’isolant démarre en haut du soubassement, rail de départ au-dessus ; le soubassement n’est pas isolé et le décroché se voit) ou JUSQU’AU SOL (soubassement isolé, rail de départ près du sol). Quand l’ITE s’arrête au RDC : « Soubassement » = laissé tel quel ou ENDUIT SIMPLE D3 (trait vert, ligne « … — soubassement » dans les surfaces). Plans, surfaces et 3D suivent.'],
      ['Enduit simple D3 (rangée APRÈS)', 'Calque X - D3 (vert), 1 cm par défaut (« Épaisseur enduit simple D3 » dans 🟦 Isolation et enduits). Dans cette section, « Finition de chaque volume » : ITE / Enduit simple D3 / Aucune, par vue et par volume (ex. pignon gauche du garage en D3). Même mécanique que l’ITE : trait du bas à la hauteur du rail de départ (coupé aux menuiseries) et traits d’angle ; seule l’épaisseur change. Là où un trait vert et un trait bleu tombent au même endroit (côté d’un garage en saillie), le vert l’emporte. Les zones D3 du repérage travaux choisissent l’enduit simple toutes seules'],
      ['Cote de largeur (Création de plans)', 'Posée automatiquement sous le sol et mise à jour en direct : largeur TOTALE de la façade, volumes compris (AVANT) et jusqu’aux traits bleus d’ITE (APRÈS). Pas de cote en hauteur'],
      ['HACHURES · HACH', 'Survol + clic dans une zone fermée ; ★ Favori pour mémoriser ; 🗂 Gérer pour ranger / supprimer les favoris'] ] },
    { t: '📏 Cotes', rows: [
      ['COTE · DIM', 'Survol d’un trait = cote automatique, puis éloigner pour l’écartement'],
      ['COTE + Maj', 'Cote point à point'],
      ['COTE + Alt', 'Cote intelligente : prolongée jusqu’au trait suivant'],
      ['Alt + clic gauche sur une cote posée', 'L’agrandit jusqu’au trait suivant'],
      ['Alt + clic droit sur une cote posée', 'La rétrécit jusqu’au trait le plus proche'],
      ['Sur une page : glisser une cote', 'La placer à la main dans CETTE zone (point bleu)'],
      ['Sur une page : Maj + glisser', 'La cote ET sa jumelle avant/après bougent ensemble (point vert)'],
      ['Sur une page : double-clic sur une cote', 'Retour au placement automatique'] ] },
    { t: '🛠 Modifier', rows: [
      ['DEPLACER · M', 'Déplacer (point de base → destination ou distance)'], ['COPIER · CO', 'Copier (répété, Échap pour finir)'],
      ['ROTATION · RO', 'Pivoter (angle à la souris ou en degrés)'], ['MIROIR · MI', 'Copie miroir'],
      ['ECHELLE · SC', 'Mise à l’échelle par une longueur connue'],
      ['DECALER · O', 'Décaler (distance en m puis côté)'],
      ['AJUSTER · TR', 'Couper au trait voisin ; glisser = effacer plusieurs (lasso)'],
      ['AJUSTER + Maj', 'Prolonger jusqu’au trait voisin'],
      ['AJUSTER + Alt / Alt+Maj', 'Ajuster / prolonger intelligent (toute la traversée)'],
      ['RACCORD · RAC', 'Raccord (rayon dans le ruban, 0 = coin net)'], ['ETIRER · ET', 'Étirer par cadre de capture'],
      ['DECOMPOSER · X', 'Décomposer'], ['JOINDRE', 'Joindre des traits'], ['FERMER / OUVRIR', 'Fermer / ouvrir un contour'],
      ['RESEAU · AR / RESEAUPOLAIRE', 'Réseau rectangulaire / polaire'],
      ['COPIERPROP', 'Copier les propriétés d’un objet sur d’autres'],
      ['ALIGNER', 'Orienter un texte le long d’un trait'], ['EFFACER · EF', 'Effacer'] ] },
    { t: '📐 Mesures et emprise', rows: [
      ['MESURER · MES', 'Distance entre 2 points'], ['AIRE', 'Aire et périmètre d’un contour'],
      ['EMP · EMPRISE', 'Fenêtre Avant / Après travaux, puis clic dans la ou les zones (comme une hachure)'],
      ['EMP : clic', 'Ajoute une zone (une par bâtiment) ; re-clic = la retirer'],
      ['EMP : → / ←', 'Élargir (bandes d’ITE, contour suivant) / resserrer'],
      ['EMP : Entrée', 'Valide le total (va dans l’encadré de la DP02)'] ] },
    { t: '🪟 Menuiseries et objets', rows: [
      ['Bibliothèque', 'Clic sur une menuiserie = copiée, puis Ctrl+V et clic pour la poser'],
      ['Bibliothèque : Largeur puis Tab', 'Passe à la Hauteur'],
      ['Menuiserie posée sélectionnée + Tab', 'Vierge → volet battant → volet roulant, sur place'],
      ['… + Maj+Tab', 'Version précédente'],
      ['Objets : 🗂 Gérer', 'Ranger par glisser-déposer, supprimer'] ] },
    { t: '🗂 Calques', rows: [
      ['Menu Calque', 'Groupes en tête : survol = leurs calques ; œil / imprimante / cadenas sur tout un groupe'],
      ['Panneau Calques', '📁 Nouveau groupe de calques · ⚙ Gérer les calques'],
      ['Gérer les calques', 'Glisser ⠿ pour ranger (sur un calque = avant lui, sur un groupe = dedans), ▲▼, ✎ renommer, 🗑 supprimer (Ctrl+Z)'],
      ['CALQUES · CA', 'Ouvrir / fermer le panneau'] ] },
    { t: '📄 Pages, PDF, AutoCAD', rows: [
      ['PAGE', 'Nouvelle mise en page (DP02, DP04…)'], ['OBJET', 'Revenir à l’espace Objet'],
      ['Page : glisser dans une zone', 'Cadrer le plan'], ['Page : 📐 Emprise', 'Afficher / masquer / replacer l’encadré ; glisser l’encadré pour le déplacer'],
      ['Publier PDF', 'Choisir les pages et leur ordre, un ou plusieurs PDF'],
      ['Importer PDF', 'Plan PDF vectorisé, arrivé ×100 (puis ECHELLE pour la taille réelle)'],
      ['Fichiers > Ouvrir un plan AutoCAD (DXF)', 'Choix des calques (inutiles décochés d’office), posé à droite du dessin'],
      ['VOIRIE', 'Le nom de la rue suit le curseur ; près d’un trait il s’aligne dessus, clic = poser'],
      ['RUE', 'Saisir / changer la rue (remplace les textes « VOIRIE »)'],
      ['CADASTRE · CAD', 'Cadastre IGN à l’échelle réelle (70 m autour), posé dans la « ZONE CADASTRE » à GAUCHE de la mise en place — automatique à l’ouverture d’un NOUVEAU dossier. Parcelle de la fiche + sa maison : groupe « CADASTRE PROJET » ; le reste : « CADASTRE ALENTOURS » (masquable d’un clic). Relancer = remplace le cadastre de la zone'],
      ['CADASTREPARCELLE · CADPARCELLE', 'Uniquement la/les parcelle(s) de la fiche et leurs bâtiments'],
      ['IMPRIMER · PDF', 'Imprimer la vue / la page'] ] },
    { t: '⚙️ Aides au dessin', rows: [
      ['ACCROBJ · RESOL · GRILLE · ORTHO · POLAIRE', 'Interrupteurs (aussi dans la barre du bas)'],
      ['ZE · ZF · ZP', 'Zoom étendu · zoom fenêtre · zoom précédent'],
      ['OPTIONS · CLIENT · PROPRIETES', 'Panneaux Options, Client, Propriétés'],
      ['PLEINECRAN · FS', 'Plein écran'] ] }
  ];
  function openHelp() {
    let ov = $('helpDlg'); if (ov) { ov.remove(); return; }
    ov = document.createElement('div'); ov.id = 'helpDlg';
    ov.innerHTML = '<div class="hp-box"><div class="hp-top"><b>❓ Aide — commandes et raccourcis</b><input id="hp-q" placeholder="Rechercher (ex. cote, Tab, Alt, emprise…)"><button id="hp-x" title="Fermer (Échap)">✕</button></div><div class="hp-body" id="hp-body"></div></div>';
    document.body.appendChild(ov);
    const body = ov.querySelector('#hp-body'), q = ov.querySelector('#hp-q');
    const draw = () => {
      const f = (q.value || '').trim().toLowerCase(); body.innerHTML = '';
      HELP_SECTIONS.forEach(sec => {
        const rows = sec.rows.filter(r => !f || (r[0] + ' ' + r[1] + ' ' + sec.t).toLowerCase().indexOf(f) >= 0); if (!rows.length) return;
        const d = document.createElement('div'); d.className = 'hp-sec';
        d.innerHTML = '<div class="hp-st">' + sec.t + '</div>' + rows.map(r => '<div class="hp-r"><span class="hp-k">' + escHtml(r[0]) + '</span><span class="hp-d">' + escHtml(r[1]) + '</span></div>').join('');
        body.appendChild(d);
      });
      if (!body.children.length) body.innerHTML = '<div class="hp-none">Rien trouvé pour « ' + escHtml(q.value) + ' ».</div>';
    };
    q.addEventListener('input', draw); q.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') ov.remove(); });
    ov.addEventListener('mousedown', e => { if (e.target === ov) ov.remove(); });
    ov.querySelector('#hp-x').onclick = () => ov.remove();
    draw(); setTimeout(() => q.focus(), 30);
  }
  window.addEventListener('keydown', e => { if (e.key === 'F1') { e.preventDefault(); openHelp(); } }, true);
  { const b = $('helpBtn'); if (b) b.addEventListener('click', openHelp); }
  const PROMPT = {
    pgmasse: 'PLAN MASSE — 1) clique la ou les zones de la maison (garage compris), Entrée · 2) clique le bord de la FACE AVANT.',
    emprise: 'EMPRISE AU SOL — choisis « Avant travaux » ou « Après travaux » dans la fenêtre, puis clique la zone comme pour une hachure (→ élargir, ← resserrer, Entrée valider).',
    select: 'SÉLECTION — cliquez un objet, ou tracez un cadre (→ bleu : englobe · ← vert : capture). Suppr pour effacer.',
    line: 'LIGNE — premier point (ou longueur en m) :', polyline: 'POLYLIGNE — premier point :',
    rect: 'RECTANGLE — premier coin :', dim: 'COTE — survolez un trait (cote auto) · maintenez Maj pour coter point à point :',
    offset: 'DÉCALER — tapez la distance en m, puis survolez un trait :', pan: 'PANORAMIQUE — glissez pour déplacer la vue.',
    hatch: 'HACHURES — survolez une zone fermée et cliquez pour la remplir (motif + couleur dans le ruban).',
    circle: 'CERCLE — cliquez le centre, puis le rayon (ou tapez le rayon en m).',
    trim: 'AJUSTER — cliquez la partie du trait à couper, ou MAINTENEZ le clic gauche et GLISSEZ sur les traits à effacer (lasso). Maj = PROLONGER jusqu’au trait voisin.',
    text: 'TEXTE — cliquez un point, OU glissez un rectangle = ZONE (le texte s’aligne dedans : Aligner H/V dans le ruban). Tapez, Entrée valide.',
    scale: 'ÉCHELLE — sélectionnez d’abord les objets, puis lancez la commande.',
    arc: 'ARC — 1er point (départ) :',
    polygon: 'POLYGONE — centre (nombre de côtés réglable dans le ruban) :',
    fillet: 'RACCORD — cliquez le 1er trait (rayon réglable dans le ruban ; 0 = coin net) :',
    stretch: 'ÉTIRER — tracez un cadre de capture (droite→gauche) autour des extrémités à déplacer :',
    matchprop: 'COPIERPROP — cliquez l’objet SOURCE, puis les objets à aligner.',
    align: 'ALIGNER — cliquez un TEXTE, puis le TRAIT sur lequel l’orienter.',
    dist: 'MESURER — 1er point :',
    area: 'AIRE — 1er point du contour :',
    zoomwin: 'ZOOM FENÊTRE — tracez un cadre sur la zone à agrandir.'
  };
  // Entrée / clic droit / double-clic « vide » : valide l'action en cours, sinon répète la dernière commande (réflexe AutoCAD).
  function acceptOrRepeat() {
    if (tool === 'polyline' && draft.length >= 2) finishPoly();
    else if (tool === 'line' && draft.length) { draft = []; ghost = null; hideDyn(); echo('LIGNE — premier point (ou longueur en m) :'); paint(); }
    else if (tool === 'area' && draft.length >= 3) finishArea();
    else if (tool === 'matchprop' && matchSrc) { matchSrc = null; echo('COPIERPROP terminé.'); }
    else if (tool === 'align' && alignText) { alignText = null; selected = []; echo('ALIGNER — cliquez un TEXTE.'); }
    else if (tool === 'fillet' && filletFirst) { filletFirst = null; echo('RACCORD — 1er trait :'); }
    else runCommand('');
  }
  function runCommand(rawInput) {
    let tok = (rawInput || '').trim().toUpperCase();
    if (!tok) tok = lastCmd;            // Entrée à vide = répète la dernière commande
    if (!tok) return;
    const c = CMD[tok];
    echo('<span class="echo">Commande : ' + tok + '</span>');
    lastCmd = tok;
    if (typeof c === 'string') setTool(c);
    else if (typeof c === 'function') c();
    else if (SOON.indexOf(tok) >= 0) echo('« ' + tok + ' » — commande à venir dans une prochaine version.');
    else echo('Commande inconnue « ' + tok + ' ».');
  }

  // ---------- Saisie dynamique : autocomplétion des commandes (façon AutoCAD) ----------
  const titleCase = s => (s || '').charAt(0).toUpperCase() + (s || '').slice(1).toLowerCase();
  // Noms français lisibles (avec accents) pour l'affichage, sinon dérivés des raccourcis.
  const CMD_LABEL = {
    line: 'Ligne', polyline: 'Polyligne', rect: 'Rectangle', dim: 'Cote', hatch: 'Hachures',
    offset: 'Décaler', move: 'Déplacer', copy: 'Copier', rotate: 'Pivoter', mirror: 'Miroir',
    circle: 'Cercle', arc: 'Arc', polygon: 'Polygone', scale: 'Échelle', text: 'Texte',
    trim: 'Ajuster / Prolonger', fillet: 'Raccord', stretch: 'Étirer', matchprop: 'Copier propriétés', align: 'Aligner le texte',
    dist: 'Mesurer', area: 'Aire', pan: 'Panoramique', select: 'Sélection', zoomwin: 'Zoom fenêtre'
  };
  // Catalogue : une entrée par OUTIL/commande, avec raccourcis + libellé + indice.
  const CMD_CAT = (function () {
    const groups = new Map();
    for (const k in CMD) { const v = CMD[k]; if (!groups.has(v)) groups.set(v, []); groups.get(v).push(k); }
    const out = [];
    groups.forEach((keys, v) => {
      const byLen = keys.slice().sort((a, b) => a.length - b.length);
      const longKey = byLen[byLen.length - 1];                 // toujours une vraie clé de CMD
      let label, hint = '';
      if (typeof v === 'string' && CMD_LABEL[v]) {
        label = CMD_LABEL[v];
        if (PROMPT[v]) hint = (PROMPT[v].split('—')[1] || '').split(/[.·(]/)[0].replace(/[:\s]+$/, '').trim();
      } else {
        const kl = { PLEINECRAN: 'Plein écran', ANNULER: 'Annuler', REFAIRE: 'Rétablir', EFFACER: 'Effacer', EFFACERTOUT: 'Tout effacer', DECOMPOSER: 'Décomposer', JOINDRE: 'Joindre', FERMER: 'Fermer le contour', OUVRIR: 'Ouvrir le contour', RESEAU: 'Réseau', RESEAUPOLAIRE: 'Réseau polaire', CALQUES: 'Calques', OPTIONS: 'Options', PROPRIETES: 'Propriétés', GRILLE: 'Grille', ORTHO: 'Ortho', POLAIRE: 'Polaire', ACCROBJ: 'Accrochage', RESOL: 'Résolution', CLIENT: 'Client', PAGE: 'Nouvelle page', ETENDU: 'Zoom étendu', ZOOMPRECEDENT: 'Zoom précédent' };
        let lbl; for (const k of keys) if (kl[k]) { lbl = kl[k]; break; }
        label = lbl || titleCase(byLen.filter(k => k.length >= 3)[0] || longKey);
      }
      out.push({ label, keys, run: longKey, shorts: byLen.slice(0, 3), hint });
    });
    return out;
  })();
  const cmdAc = $('cmd-ac');
  let acList = [], acIdx = -1;
  function acMatch(q) {
    q = (q || '').trim().toUpperCase(); if (!q) return [];
    const scored = [];
    for (const c of CMD_CAT) {
      let best = Infinity;
      for (const k of c.keys) {
        if (k === q) best = Math.min(best, 0);
        else if (k.startsWith(q)) best = Math.min(best, 1 + (k.length - q.length) * 0.01);
        else if (k.indexOf(q) >= 0) best = Math.min(best, 4 + k.indexOf(q) * 0.1);
      }
      if (c.label.startsWith(q)) best = Math.min(best, 1 + (c.label.length - q.length) * 0.01);
      if (best < Infinity) scored.push({ c, best });
    }
    scored.sort((a, b) => a.best - b.best || a.c.label.localeCompare(b.c.label));
    return scored.slice(0, 8).map(s => s.c);
  }
  function acRender() {
    if (!cmdAc) return;
    if (!acList.length) { cmdAc.classList.remove('open'); cmdAc.innerHTML = ''; return; }
    cmdAc.innerHTML = acList.map((c, i) =>
      '<div class="ac-row' + (i === acIdx ? ' sel' : '') + '" data-i="' + i + '">' +
      '<span class="ac-key">' + escHtml(c.shorts[0]) + '</span>' +
      '<span class="ac-lbl">' + escHtml(c.label) + '</span>' +
      '<span class="ac-hint">' + escHtml(c.hint || '') + '</span></div>').join('');
    cmdAc.classList.add('open');
    cmdAc.querySelectorAll('.ac-row').forEach(r => { r.onmousedown = ev => { ev.preventDefault(); acIdx = +r.dataset.i; acAccept(); }; });
  }
  function acUpdate() { acList = acMatch(cmd.value); acIdx = acList.length ? 0 : -1; acRender(); }
  function acHide() { acList = []; acIdx = -1; if (cmdAc) { cmdAc.classList.remove('open'); cmdAc.innerHTML = ''; } }
  function acMove(d) { if (!acList.length) return; acIdx = (acIdx + d + acList.length) % acList.length; acRender(); }
  function acAccept() { const c = acList[acIdx]; if (!c) return false; cmd.value = ''; acHide(); runCommand(c.run); cv.focus(); return true; }
  function setTool(t) {
    if (typeof hideHoverLen === 'function') hideHoverLen();
    if (activePage !== 'model') setActivePage('model'); // prendre un outil ramène à l'espace Objet
    // Hachures : masque/rétablit le quadrillage + les calques de zones (voir enterHatchHide).
    if (tool === 'hatch' && t !== 'hatch') exitHatchHide();
    if (tool === 'emprise' && t !== 'emprise') { closeEmpPanel(); empHover = null; }
    if (t === 'emprise' && tool !== 'emprise') { empPicks = []; empHover = null; empMode = null; setTimeout(renderEmpPanel, 0); }
    if (tool === 'pgmasse' && t !== 'pgmasse') pmEnd(false);
    if (t === 'hatch' && tool !== 'hatch') enterHatchHide();
    offsetTarget = null; op = null; circleCenter = null; opGhost = circlePreview = null;
    filletFirst = null; matchSrc = null; alignText = null; stretchOp = null; arrayPolar = null;
    // Noun-verb (réflexe AutoCAD) : DÉCALER avec un seul trait présélectionné le cible directement.
    if (t === 'offset' && selected.length === 1 && (selected[0].type === 'line' || selected[0].type === 'polyline' || selected[0].type === 'circle')) {
      offsetTarget = selected[0];   // trait présélectionné (ligne, polyligne entière ou cercle)
    }
    // Transformations : exigent une présélection (sélectionne D'ABORD, puis la commande).
    if (['move', 'copy', 'rotate', 'mirror', 'scale'].indexOf(t) >= 0) {
      if (!selected.length) { echo('⚠ Sélectionnez d’abord un ou plusieurs objets, puis relancez ' + t.toUpperCase() + '.'); t = 'select'; }
      else op = { cmd: t, step: 0 };
    }
    // ÉTIRER façon AutoCAD : si des objets sont présélectionnés, on étire DIRECTEMENT leurs sommets
    // (sélectionne les traits à étirer → Étirer → clique le point de base → la destination).
    let stretchFromSel = false;
    if (t === 'stretch' && selected.length) {
      // VRAI étirement : si la sélection vient d'un CADRE, seuls les sommets DANS ce cadre bougent
      // (la partie hors cadre reste fixe). Sinon (clic), tous les sommets bougent (= déplacement).
      const bx = lastSelBox, inBox = p => bx && p.x >= bx.x0 && p.x <= bx.x1 && p.y >= bx.y0 && p.y <= bx.y1;
      stretchOp = { ptsSet: new Set(), ents: selected.slice(), base: null };
      selected.forEach(e => { if (e.points) e.points.forEach(p => { if (!bx || inBox(p)) stretchOp.ptsSet.add(p); }); });
      stretchFromSel = true;
    }
    tool = t; draft = []; dimPts = []; dimHover = dimPreview = ghost = pendingOffset = gripDrag = hotGrip = hatchHover = hatchGaps = trimPreview = snapInfo = guide = dimSeg = hoverEnt = null; hideDyn();
    // On vide la sélection seulement pour les outils de dessin (pas sélection/transfo/décaler/étirer présélectionné).
    const clearSel = ['emprise', 'line', 'polyline', 'rect', 'dim', 'hatch', 'pan', 'circle', 'trim', 'text', 'arc', 'polygon', 'dist', 'area', 'fillet', 'zoomwin'];
    if (!stretchFromSel && t === 'stretch') clearSel.push('stretch');
    if (clearSel.indexOf(t) >= 0) { selected = []; syncCurrentLayer(); }
    if (t !== 'text') hideTextInput();
    document.querySelectorAll('.tool').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
    if (op) echo(OPPROMPT[op.cmd][0]);
    else if (stretchFromSel) echo('ÉTIRER — cliquez le POINT DE BASE (origine de l’étirement), puis la destination (ou tapez la distance).');
    else if (PROMPT[t]) echo(PROMPT[t]);
    if (offsetTarget) echo('→ objet présélectionné ciblé : tapez la distance (m) puis cliquez le côté.');
    paint();
  }
  function echo(html) {
    const d = document.createElement('div'); d.innerHTML = html; cmdhist.appendChild(d);
    while (cmdhist.children.length > 60) cmdhist.removeChild(cmdhist.firstChild);
    cmdhist.scrollTop = cmdhist.scrollHeight;
  }
  cmd.addEventListener('input', acUpdate);
  cmd.addEventListener('blur', () => setTimeout(acHide, 120));
  cmd.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'ArrowDown') { e.preventDefault(); acMove(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); acMove(-1); }
    else if (e.key === 'Tab' && acList.length) { e.preventDefault(); const c = acList[acIdx]; if (c) { cmd.value = c.label; acUpdate(); } }
    else if (e.key === 'Enter') {
      // Une suggestion en surbrillance ET la saisie n'est pas déjà une commande exacte -> on lance la suggestion.
      const tok = cmd.value.trim().toUpperCase();
      if (acList.length && acIdx >= 0 && !CMD[tok]) { acAccept(); }
      else { const v = cmd.value; cmd.value = ''; acHide(); runCommand(v); cv.focus(); }
    }
    else if (e.key === 'Escape') { if (acList.length) { acHide(); } else { cmd.value = ''; cv.focus(); } }
  });
  // ---------- Console : masquer / afficher + redimensionner (la ligne de saisie reste) ----------
  (function initConsole() {
    const line = document.querySelector('.cmdline'), hist = $('cmdhist'), grip = $('cmd-resize'), tog = $('cmd-toggle');
    if (!line || !hist) return;
    try { const h = parseInt(localStorage.getItem('qlygocad.consoleH') || '', 10); if (h >= 20 && h <= 600) hist.style.height = h + 'px'; } catch (e) { }
    if (localStorage.getItem('qlygocad.consoleHidden') === '1') { line.classList.add('collapsed'); if (tog) tog.textContent = '▸'; }
    if (tog) tog.addEventListener('click', () => {
      const hidden = line.classList.toggle('collapsed'); tog.textContent = hidden ? '▸' : '▾';
      try { localStorage.setItem('qlygocad.consoleHidden', hidden ? '1' : '0'); } catch (e) { }
      resize();
    });
    if (grip) grip.addEventListener('pointerdown', ev => {
      ev.preventDefault(); const sy = ev.clientY, h0 = hist.getBoundingClientRect().height;
      const mv = e => { const h = Math.max(24, Math.min(window.innerHeight * 0.6, h0 + (sy - e.clientY))); hist.style.height = h + 'px'; };
      const up = () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); try { localStorage.setItem('qlygocad.consoleH', String(Math.round(hist.getBoundingClientRect().height))); } catch (e) { } resize(); };
      document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
    });
  })();

  // ---------- Clavier global ----------
  // Les bascules de repères (F3/F7/F8/F9/F10) fonctionnent TOUJOURS — même en
  // pleine commande ou pendant une saisie. Phase capture = priorité absolue.
  window.addEventListener('keydown', e => { if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); } }, true);
  window.addEventListener('keydown', e => {
    const map = { F3: 'osnap', F7: 'grid', F8: 'ortho', F9: 'snap', F10: 'polar' };
    const id = map[e.key]; if (!id) return;
    e.preventDefault(); e.stopPropagation();
    toggle(id, id === 'ortho' || id === 'polar');
    // Prise en compte IMMÉDIATE pendant une édition en cours (sans bouger la souris).
    if (lastScreen) { const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y);
      if (gripDrag) { dragGrip(raw); paintOverlay(); }
      else if (tool === 'stretch' && stretchOp && stretchOp.base) { stretchMove(); }
      else if (op && op.step >= 1) { opMove(); } }
  }, true);

  // Maj : bascule Ajuster <-> Prolonger (rafraîchit l'indice à l'écran)
  window.addEventListener('keydown', e => { if (e.key === 'Shift' && !shiftDown) { shiftDown = true; if (tool === 'trim') hoverTrim(null); else if (tool === 'dim') hoverDim(); } if ((e.key === 'Alt' || e.altKey) && !altDown) { altDown = true; if (tool === 'trim') hoverTrim(null); else if (tool === 'dim') hoverDim(); } }, true);
  window.addEventListener('keyup', e => { if (e.key === 'Shift') { shiftDown = false; if (tool === 'trim') hoverTrim(null); else if (tool === 'dim') hoverDim(); } if (e.key === 'Alt') { altDown = false; if (tool === 'trim') hoverTrim(null); else if (tool === 'dim') hoverDim(); } }, true);

  window.addEventListener('keydown', e => {
    // Quand le focus est dans un champ de saisie (zone de texte #txtin, cote, etc.),
    // on laisse le navigateur gérer les touches : copier/coller/sélection NATIFS du
    // champ, pas les raccourcis du plan. -> le collage de texte « d'ailleurs » marche.
    const ae = document.activeElement;
    if (ae === cmd || editing || (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable))) return;
    const k = e.key;
    if (e.ctrlKey || e.metaKey) {
      const kl = k.toLowerCase();
      if (kl === 'a') { e.preventDefault(); selected = scene.entities.filter(x => layPickable(x.layer) && !x.lnk); if (tool !== 'select') setTool('select'); echo(selected.length + ' objet(s) sélectionné(s).'); refreshProps(); syncCurrentLayer(); paint(); return; }
      if (kl === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (kl === 'y') { e.preventDefault(); redo(); return; }
      if (kl === 'c') { e.preventDefault(); copySel(false); return; }
      if (kl === 'x') { e.preventDefault(); copySel(true); return; }
      if (kl === 'v') { e.preventDefault(); paste(); return; }
      if (kl === 's') { e.preventDefault(); if (e.shiftKey) saveToDisk(false); else saveCurrent(true); return; }
      if (kl === 'o') { e.preventDefault(); openFromDisk(); return; }
      return; // autres combinaisons Ctrl : ne pas les transformer en commande
    }
    if (k === 'Delete') {
      if (pgDeleteMenus(selected)) { e.preventDefault(); return; }
      const mv = movableSel(), lockedN = selected.length - mv.length;
      if (mv.length) { pushHistory(); mv.forEach(en => { const i = scene.entities.indexOf(en); if (i >= 0) scene.entities.splice(i, 1); }); echo(mv.length + ' objet(s) supprimé(s)' + (lockedN ? ' (' + lockedN + ' verrouillé(s) conservé(s))' : '') + '.'); selected = []; refreshProps(); syncCurrentLayer(); paint(); }
      else if (lockedN) echo('Trait(s) verrouillé(s) : déverrouille le calque pour pouvoir supprimer.');
      e.preventDefault(); return;
    }
    if (empKey(e)) { e.preventDefault(); return; }   // emprise au sol : ← → Entrée Échap
    if (pmKey(e)) { e.preventDefault(); return; }    // lecture du plan masse : ← → Entrée Échap
    if (k === 'Tab' && selected.some(x => x.menu && x.menu.sig)) { e.preventDefault(); menuCycle(e.shiftKey ? -1 : 1); return; }   // menuiserie : changer de volet
    if (k === 'Escape' && pasteOp) { cancelPaste(); return; }
    if (k === 'Escape' && gripDrag) {
      // Aucune mutation n'a eu lieu (aperçu seulement) : on jette juste le fantôme.
      if (history.length) history.pop();
      gripDrag = null; hotGrip = null; opGhost = null; dimPreview = null; dimHover = null; echo('Édition annulée.'); paint(); return;
    }
    // Ligne : Échap termine la chaîne mais RESTE sur l'outil Ligne (prêt pour une nouvelle).
    if (k === 'Escape' && tool === 'line' && draft.length) { draft = []; ghost = null; hideDyn(); echo('LIGNE — premier point (ou longueur en m) :'); paint(); return; }
    // Polyligne : Échap termine (valide) le tracé en UN bloc et reste sur l'outil.
    if (k === 'Escape' && tool === 'polyline' && draft.length) { if (draft.length >= 2) finishPoly(); else { draft = []; ghost = null; hideDyn(); } echo('POLYLIGNE — premier point :'); paint(); return; }
    if (k === 'Escape') { closeCtxMenu(); draft = []; ghost = null; selected = []; trimPreview = null; trimDrag = null; textStart = textZone = textZoneGhost = null; dimSeg = null; dimPts = []; boxPending = null; selecting = false; selRect = null; hideTextInput(); hideDyn(); syncCurrentLayer(); echo('*Annulé*'); if (tool !== 'select') setTool('select'); else paint(); return; }
    if (k === 'Enter' || k === ' ') { e.preventDefault(); acceptOrRepeat(); return; }
    if ((/^[0-9]$/.test(k) || k === '.' || k === ',') && (gripDrag || activePoint() || tool === 'offset' || (op && (op.step === 1 || (op.cmd === 'scale' && op.step === 2))) || (tool === 'circle' && circleCenter) || (tool === 'stretch' && stretchOp && stretchOp.base))) { startEdit(k); e.preventDefault(); return; }
    if (/^[a-zA-Z]$/.test(k) && !e.ctrlKey && !e.metaKey && !e.altKey) { cmd.focus(); cmd.value += k.toUpperCase(); acUpdate(); e.preventDefault(); } // taper = ligne de commande (+ suggestions dynamiques)
  });

  // Les sélecteurs Couleur / Épaisseur / Trait de la barre s'appliquent AUSSI au(x)
  // trait(s) SÉLECTIONNÉ(s) -> on voit le rendu tout de suite (pointillé = pointillé…).
  // Sans sélection, ils ne font que régler les prochains tracés (comportement d'avant).
  // Type de trait réglé sur une SÉLECTION : ce n'est qu'une retouche -> dès que la sélection est vidée
  // (Échap, clic dans le vide…), la barre revient à « continu » pour les prochains tracés.
  function resetLinetypeAfterSel() {
    if (!ltOnSel || selected.length) return;
    ltOnSel = false; const lt = $('linetype'); if (lt && lt.value !== 'solid') lt.value = 'solid';
  }
  function applyToolbarProp(key, raw) {
    const mv = selected.filter(e => layMovable(e.layer) && e.type !== 'dim' && e.type !== 'text' && (key !== 'dash' || e.type !== 'hatch'));
    if (!mv.length) {
      // SANS sélection : changer l'ÉPAISSEUR règle l'épaisseur du CALQUE courant -> chaque
      // calque garde la sienne (les traits BYLAYER suivent). Terrain à 0,70, Maison reste fin.
      if (key === 'penMm') { const l = layerById(currentLayer); if (l) { pushHistory(); l.penMm = parseFloat(raw); markSceneDirty(); refreshLayers(); renderLayersPanel(); paint(); echo('Épaisseur du calque « ' + l.name + ' » : ' + String(raw).replace('.', ',') + ' mm.'); } }
      return;
    }
    if (key === 'dash') ltOnSel = true;   // type de trait choisi POUR la sélection : revient en continu après Échap
    pushHistory(mv);
    mv.forEach(e => {
      if (key === 'dash') { if (raw === 'solid') delete e.dash; else e.dash = raw; }
      else if (key === 'penMm') e.penMm = parseFloat(raw);
      else if (key === 'color') e.color = raw;
      e._bb = null;
    });
    markSceneDirty(); refreshProps(); paint();
    echo((key === 'dash' ? 'Type de trait' : key === 'penMm' ? 'Épaisseur' : 'Couleur') + ' appliqué' + (mv.length > 1 ? 's à ' + mv.length + ' objets' : ' au trait') + '.');
  }
  [['pen', 'penMm'], ['linetype', 'dash'], ['color', 'color']].forEach(([id, key]) => {
    const el = $(id); if (el) el.addEventListener('change', () => applyToolbarProp(key, el.value));
  });

  // ---------- Zoom ----------
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    if (activePage !== 'model') {
      const page = pages.find(p => p.id === activePage);
      if (page && page.template) {
        const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
        const L = pageLayout(page);
        // Molette DANS une zone de plan (si non verrouillée) : zoom du PLAN de la zone
        // (change l'échelle du viewport), le point sous le curseur reste fixe.
        if (!(page.layoutData && page.layoutData.vpLocked)) {
          const tpl = QCAD.layouts[page.template], wins = tpl.planWindows || [], vps = ensureViewports(page, tpl);
          const T = (xmm, ymm) => ({ x: L.Sx0 + xmm * L.ppmPaper, y: L.Sy0 + ymm * L.ppmPaper });
          for (let i = 0; i < wins.length; i++) {
            const w = wins[i], a = T(w.x, w.y), b = T(w.x + w.w, w.y + w.h);
            if (sx >= a.x && sx <= b.x && sy >= a.y && sy <= b.y) {
              selVp = i;
              if (mepRectFor(page.template, page.scaleDenom, page.facade || '', i)) { echo('🔗 Zone ' + (i + 1) + ' pilotée par un rectangle (calque « Zones liées ») — ajuste le rectangle en Objet.'); paintPage(); return; }
              const vp = vps[i];
              const vw1 = vpView(page, L.Sx0, L.Sy0, L.ppmPaper, view.canvasH, w, vp);
              const W = R.screenToWorld(vw1, sx, sy);                       // point monde sous le curseur
              const sd0 = vp.sd || page.scaleDenom || 500;
              vp.sd = Math.max(5, Math.min(20000, sd0 * (e.deltaY < 0 ? 1 / 1.15 : 1.15)));  // molette avant = zoom in (sd ↓)
              const vw2 = vpView(page, L.Sx0, L.Sy0, L.ppmPaper, view.canvasH, w, vp);
              const Wn = R.screenToWorld(vw2, sx, sy);
              vp.cx += (W.x - Wn.x); vp.cy += (W.y - Wn.y);                 // garde le point sous le curseur
              syncViewports(page, i);   // zones liées : même échelle/centre partout
              echo('🔍 Zoom dans la zone ' + (i + 1) + ' — échelle ≈ 1:' + Math.round(vp.sd) + ((page.layoutData && page.layoutData.vpSync) ? ' (zones liées)' : ''));
              paintPage(); return;
            }
          }
        }
        // Sinon : molette = zoom de la FEUILLE autour du curseur.
        const paperX = (sx - L.Sx0) / L.ppmPaper, paperY = (sy - L.Sy0) / L.ppmPaper;   // mm papier sous le curseur
        const fit = L.ppmPaper / (page._z || 1);
        let z = (page._z || 1) * (e.deltaY < 0 ? 1.15 : 1 / 1.15); z = Math.max(0.4, Math.min(16, z)); page._z = z;
        const ppm2 = fit * z, pm = paperMm(page);
        const baseSx0 = (view.canvasW - pm.w * ppm2) / 2, baseSy0 = (view.canvasH - pm.h * ppm2) / 2;
        page._ox = (sx - paperX * ppm2) - baseSx0; page._oy = (sy - paperY * ppm2) - baseSy0;   // garde le point sous le curseur
        requestPaint();
      }
      return;
    }
    const r = cv.getBoundingClientRect();
    const b = R.screenToWorld(view, e.clientX - r.left, e.clientY - r.top);
    view.pxPerMm = Math.max(0.00002, Math.min(80, view.pxPerMm * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
    const a = R.screenToWorld(view, e.clientX - r.left, e.clientY - r.top);
    view.panXmm += b.x - a.x; view.panYmm += b.y - a.y; requestPaint();
  }, { passive: false });

  // ---------- Boutons ----------
  document.querySelectorAll('[data-cmd]').forEach(b => {
    if (b.classList.contains('soon')) return;
    b.addEventListener('click', () => { runCommand(b.dataset.cmd); cv.focus(); });
  });
  function toggle(id, exclusive) {
    const el = $(id), now = !el.classList.contains('active');
    el.classList.toggle('active', now);
    if (exclusive && now) $(id === 'ortho' ? 'polar' : 'ortho').classList.remove('active');
    paint();
  }
  ['osnap', 'osnapnear', 'grid', 'snap', 'ortho', 'polar'].forEach(id => { const el = $(id); if (el) el.addEventListener('click', () => toggle(id, false)); });
  { const el = $('lwt'); if (el) el.addEventListener('click', () => { el.classList.toggle('active'); R.lwtOn = el.classList.contains('active'); paint(); }); }
  { const el = $('menuBtn'); if (el) el.addEventListener('click', () => toggleMenuiseries()); }
  $('scale').addEventListener('change', () => { $('scaleLbl').textContent = '1:' + scaleDenom(); });
  (function initLayerDropdown() {
    const dd = $('ldd'); if (!dd) return;
    const cur = $('ldd-cur'), list = $('ldd-list');
    // Sortir la liste du ruban : le ruban est mis à l'échelle (transform), ce qui
    // « piège » une liste position:fixed à l'intérieur et la rogne. En la rattachant
    // au <body>, elle s'affiche bien par-dessus tout, à la bonne position.
    if (list && list.parentElement !== document.body) document.body.appendChild(list);
    cur.addEventListener('click', ev => {
      ev.stopPropagation();
      const open = !dd.classList.contains('open');
      dd.classList.toggle('open', open);
      if (list) list.style.display = open ? 'block' : 'none';
      if (open) {
        renderLayerSelect();
        const r = cur.getBoundingClientRect();
        list.style.minWidth = Math.max(r.width, 240) + 'px';
        list.style.top = (r.bottom + 3) + 'px';
        // On place d'abord, puis on mesure la largeur réelle pour recaler dans le
        // viewport (la largeur peut dépasser le minimum selon les noms de calques).
        list.style.left = r.left + 'px';
        const w = list.getBoundingClientRect().width;
        list.style.left = Math.max(4, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
      }
    });
    document.addEventListener('click', e => { if (dd.classList.contains('open') && !list.contains(e.target) && e.target !== cur && !cur.contains(e.target)) { closeLayerSub(); dd.classList.remove('open'); list.style.display = 'none'; } });
  })();
  { const ds = $('dimsize'); if (ds) ds.addEventListener('change', () => { currentDimSize = parseFloat(ds.value); }); }
  // Contrôles texte du ruban : règlent le PROCHAIN texte ET modifient en direct le texte SÉLECTIONNÉ (façon Canva).
  function selectedTexts() { return selected.filter(e => e.type === 'text' && layMovable(e.layer)); }
  function applyTextCtrl(key, value) {
    const ts = selectedTexts();
    if (ts.length) { pushHistory(ts); ts.forEach(e => { e[key] = value; e._bb = null; }); markSceneDirty(); refreshProps(); paint(); }
  }
  function syncTextControls() {
    const t = selected.find(e => e.type === 'text'); if (!t) return;
    const sz = $('txtsize'); if (sz) { const v = String(t.hMm || 800); if ([...sz.options].some(o => o.value === v)) sz.value = v; currentTextH = t.hMm || 800; }
    const fo = $('txtfont'); if (fo && t.font) { if ([...fo.options].some(o => o.value === t.font)) fo.value = t.font; }
    const al = $('txtalign'); if (al) al.value = t.align || 'left';
    const va = $('txtvalign'); if (va) va.value = t.valign || 'top';
    const co = $('txtcolor'); if (co) { const c = t.color || (layerById(t.layer) && layerById(t.layer).color) || '#e8ebf2'; if (/^#[0-9a-fA-F]{6}$/.test(c)) { co.value = c; updateSwatch('txtcolor'); } }
  }
  { const ts = $('txtsize'); if (ts) ts.addEventListener('change', () => { currentTextH = parseFloat(ts.value); applyTextCtrl('hMm', currentTextH); cv.focus(); }); }
  { const tf = $('txtfont'); if (tf) tf.addEventListener('change', () => { applyTextCtrl('font', tf.value); cv.focus(); }); }
  { const ta = $('txtalign'); if (ta) ta.addEventListener('change', () => { applyTextCtrl('align', ta.value); cv.focus(); }); }
  { const tv = $('txtvalign'); if (tv) tv.addEventListener('change', () => { applyTextCtrl('valign', tv.value); cv.focus(); }); }
  { const tc = $('txtcolor'); if (tc) tc.addEventListener('change', () => { applyTextCtrl('color', tc.value); cv.focus(); }); }
  { const ps = $('polysides'); if (ps) ps.addEventListener('change', () => { polySides = parseInt(ps.value, 10) || 4; if (tool !== 'polygon') setTool('polygon'); cv.focus(); }); }
  { const fr = $('filletr'); if (fr) fr.addEventListener('change', () => { filletRadius = parseFloat(fr.value) || 0; if (tool !== 'fillet') setTool('fillet'); cv.focus(); }); }
  { const ob = $('optionsBtn'); if (ob) ob.addEventListener('click', toggleOptions); }
  { const cb = $('clientBtn'); if (cb) cb.addEventListener('click', toggleClient); }
  $('exportBtn').addEventListener('click', () => { if (activePage !== 'model' && pages.some(p => p.template && QCAD.layouts[p.template])) publishPdf(); else if (activePage !== 'model') printPage(); else plot(); });
  // Barre d'outils de page (présentations)
  { const el = $('pgScale'); if (el) el.addEventListener('change', () => { const p = pages.find(x => x.id === activePage); if (p) { p.scaleDenom = parseInt(el.value, 10); centerPage(); } }); }
  { const el = $('pgPaper'); if (el) el.addEventListener('change', () => { const p = pages.find(x => x.id === activePage); if (p) { p.paper = el.value; centerPage(); } }); }
  { const el = $('pgOrient'); if (el) el.addEventListener('change', () => { const p = pages.find(x => x.id === activePage); if (p) { p.orientation = el.value; centerPage(); } }); }
  { const el = $('pgFit'); if (el) el.addEventListener('click', fitPageScale); }
  { const el = $('pgCenter'); if (el) el.addEventListener('click', centerPage); }
  { const el = $('pgPrint'); if (el) el.addEventListener('click', printPage); }
  { const el = $('pgFields'); if (el) el.addEventListener('click', editLayoutFields); }
  { const el = $('pgVpLock'); if (el) el.addEventListener('click', () => { const p = pages.find(x => x.id === activePage); if (!p || !p.template) return; p.layoutData = p.layoutData || {}; p.layoutData.vpLocked = !p.layoutData.vpLocked; syncPageBar(); echo(p.layoutData.vpLocked ? '🔒 Cases verrouillées — tes plans se placeront automatiquement sans bouger les cases.' : '🔓 Cases libres — glisse dans une zone pour la recentrer.'); }); }
  { const el = $('pgScaleSet'); if (el) el.addEventListener('click', () => { const p = pages.find(x => x.id === activePage); if (p && p.template) openScaleStyleDialog(pageScale(p)); }); }
  // Boîte « Réglages 1:N » : taille des cotes et épaisseurs pour TOUTES les zones à cette échelle.
  function openScaleStyleDialog(sc) {
    const key = String(sc), cur = scaleStyles[key] || {};
    const opt = (vals, v, fmt) => vals.map(x => '<option value="' + x + '"' + (String(x) === String(v) ? ' selected' : '') + '>' + fmt(x) + '</option>').join('');
    const mm = x => x === '' ? 'Automatique (taille du dessin)' : String(x).replace('.', ',') + ' mm';
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(8,11,18,.74);display:flex;align-items:center;justify-content:center;font-family:Inter,system-ui,sans-serif';
    const lab = 'display:block;margin:12px 0 4px;font-size:13px;color:#cdd3e0', sel = 'width:100%;padding:8px;background:#1e2535;border:1px solid #2a3348;border-radius:6px;color:#e9ebf3;font:inherit';
    ov.innerHTML = '<div style="background:#161b27;border:1px solid #2a3348;border-radius:12px;width:94%;max-width:440px;padding:22px 24px;color:#e9ebf3">' +
      '<div style="font:700 18px Inter,sans-serif">⚙ Réglages des zones 1:' + sc + '</div>' +
      '<div style="color:#8892b0;font-size:12.5px;margin-top:4px;line-height:1.45">S’applique à <b>toutes les zones à l’échelle 1:' + sc + '</b>, sur toutes les pages, à l’écran et dans le PDF. Le dessin lui-même n’est pas modifié.</div>' +
      '<label style="' + lab + '">Hauteur du texte des cotes (sur le papier)</label><select id="ss-dim" style="' + sel + '">' + opt(['', 1.2, 1.5, 1.8, 2, 2.5, 3, 3.5, 4, 5], cur.dimMm || '', mm) + '</select>' +
      '<label style="' + lab + '">Épaisseur des traits de cote</label><select id="ss-dpen" style="' + sel + '">' + opt(['', 0.01, 0.03, 0.05, 0.09, 0.1, 0.13, 0.18, 0.25], cur.dimPen != null ? cur.dimPen : '', x => x === '' ? 'Automatique (celle de la cote)' : String(x).replace('.', ',') + ' mm') + '</select>' +
      '<label style="' + lab + ';display:flex;gap:8px;align-items:flex-start;cursor:pointer"><input type="checkbox" id="ss-auto"' + (cur.autoDim === false ? '' : ' checked') + ' style="accent-color:#eda020;margin-top:2px"> <span>Écarter automatiquement les cotes illisibles<br><span style="color:#8892b0;font-size:12px">Une cote qui touche un trait, un texte ou une autre cote est repoussée (page + PDF). Le dessin n’est pas modifié.</span></span></label>' +
      '<label style="' + lab + '">Épaisseur des traits du dessin</label><select id="ss-penk" style="' + sel + '">' + opt([1, 0.75, 0.5, 0.35, 0.25, 0.1], cur.penK || 1, x => x === 1 ? 'Celle des calques (× 1)' : '× ' + String(x).replace('.', ',') + ' (plus fin)') + '</select>' +
      '<div style="display:flex;gap:8px;margin-top:20px"><button id="ss-ok" style="flex:1;padding:10px;border:none;border-radius:8px;background:#eda020;color:#111;font:700 14px Inter,sans-serif;cursor:pointer">Appliquer</button>' +
      '<button id="ss-ana" title="Analyse les cotes de la page et propose la meilleure taille" style="padding:10px 12px;border:1px solid #2a3348;border-radius:8px;background:transparent;color:#cdd3e0;cursor:pointer;font:600 13px Inter,sans-serif">🔎 Analyser</button>' +
      '<button id="ss-reset" style="padding:10px 12px;border:1px solid #2a3348;border-radius:8px;background:transparent;color:#cdd3e0;cursor:pointer;font:600 13px Inter,sans-serif">Par défaut</button>' +
      '<button id="ss-no" style="padding:10px 12px;border:1px solid #2a3348;border-radius:8px;background:transparent;color:#cdd3e0;cursor:pointer;font:600 13px Inter,sans-serif">Annuler</button></div></div>';
    document.body.appendChild(ov);
    const close = () => { if (ov.parentNode) ov.parentNode.removeChild(ov); };
    const done = msg => { dirtySinceSave = true; if (typeof updateActiveTabStar === 'function') updateActiveTabStar(); close(); syncPageBar(); paintPage(); echo(msg); };
    ov.addEventListener('click', e => { if (e.target === ov) close(); });
    ov.querySelector('#ss-no').onclick = close;
    ov.querySelector('#ss-ana').onclick = () => { close(); suggestPageDims(pages.find(p => p.id === activePage), true); };
    ov.querySelector('#ss-reset').onclick = () => { delete scaleStyles[key]; done('⚙ Zones 1:' + sc + ' : réglages par défaut.'); };
    ov.querySelector('#ss-ok').onclick = () => {
      const d = ov.querySelector('#ss-dim').value, dp = ov.querySelector('#ss-dpen').value, k = parseFloat(ov.querySelector('#ss-penk').value) || 1;
      const st = {}; if (d) st.dimMm = parseFloat(d); if (dp !== '') st.dimPen = parseFloat(dp); if (k !== 1) st.penK = k; if (!ov.querySelector('#ss-auto').checked) st.autoDim = false;
      if (Object.keys(st).length) scaleStyles[key] = st; else delete scaleStyles[key];
      done('⚙ Zones 1:' + sc + ' : ' + (st.dimMm ? 'cotes ' + String(st.dimMm).replace('.', ',') + ' mm' : 'cotes auto') + (st.dimPen != null ? ', traits de cote ' + String(st.dimPen).replace('.', ',') + ' mm' : '') + (st.penK ? ', dessin × ' + String(st.penK).replace('.', ',') : '') + '.');
    };
  }
  { const el = $('pgVpSync'); if (el) el.addEventListener('click', () => { const p = pages.find(x => x.id === activePage); if (!p || !p.template) return; p.layoutData = p.layoutData || {}; p.layoutData.vpSync = !p.layoutData.vpSync; if (p.layoutData.vpSync) { ensureViewports(p, QCAD.layouts[p.template]); syncViewports(p, selVp >= 0 ? selVp : 0); } syncPageBar(); paintPage(); echo(p.layoutData.vpSync ? '🔗 Zones liées — avant/après montrent le même cadrage (pas de décalage).' : '✂️ Zones indépendantes — chaque case se cadre séparément.'); }); }
  { const el = $('pgVpRect'); if (el) el.addEventListener('click', () => {
    const p = pages.find(x => x.id === activePage); if (!p || !p.template) return;
    const i = selVp; if (i < 0) { echo('Clique d’abord une zone de plan (elle se cadre en jaune), puis « Cadrer par un rectangle ».'); return; }
    const tpl = QCAD.layouts[p.template], w = (tpl.planWindows || [])[i]; if (!w) return;
    const layer = ensureMepLayer();
    let rect = mepRectFor(p.template, p.scaleDenom, p.facade || '', i), created = false;
    if (!rect) {
      const rv = resolvedVp(p, i, w);                                 // cadrage actuel de la case
      const rw = w.w * rv.sd, rh = w.h * rv.sd;                       // taille monde = taille case (papier) × échelle
      const x0 = rv.cx - rw / 2, x1 = rv.cx + rw / 2, y0 = rv.cy - rh / 2, y1 = rv.cy + rh / 2;
      rect = { type: 'polyline', points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], closed: true, layer, color: null, penMm: null, mepTarget: { template: p.template, scale: p.scaleDenom, facade: p.facade || '', win: i } };
      pushHistory(); scene.entities.push(rect); markSceneDirty(); created = true;
    }
    // Passe en Objet, sélectionne et cadre le rectangle pour l’ajuster tout de suite.
    setActivePage('model'); selected = [rect]; baseLayer = currentLayer = layer; syncCurrentLayer();
    const bb = R._bbox(rect); doZoomWindow({ x: bb[0], y: bb[1] }, { x: bb[2], y: bb[3] });
    refreshProps();
    echo((created ? '🔲 Rectangle de cadrage créé' : '🔗 Rectangle de cadrage existant') + ' (calque « Zones liées », ' + slotLabel(p.template, p.scaleDenom, p.facade || '', i) + ') — ajuste-le : la case suivra à la bonne taille/échelle.');
  }); }
  { const el = $('pgLayoutScale'); if (el) el.addEventListener('change', () => { const p = pages.find(x => x.id === activePage); if (p && p.template) { const sc = parseInt(el.value, 10) || 500; p.scaleDenom = sc; p.layoutData = p.layoutData || {}; p.layoutData.scaleDenom = sc; if (/^DP\d* 1-\d+$/.test(p.name)) { p.name = p.name.replace(/1-\d+$/, '1-' + sc); renderPageTabs(); } paintPage(); echo('Échelle de la mise en page : 1:' + sc + ' (échelle graphique mise à jour).'); } }); }
  { const el = $('pgRename'); if (el) el.addEventListener('click', renamePage); }
  { const el = $('pgDelete'); if (el) el.addEventListener('click', deletePage); }
  // Menu déroulant visuel des motifs de hachures (vignette + nom)
  (function () {
    const dd = $('hdd'); if (!dd) return;
    const cur = $('hdd-cur'), list = dd.querySelector('.hdd-list'), names = { solid: 'Pleine', lines: 'Lignes', cross: 'Croisées', tiles: 'Tuiles' };
    cur.addEventListener('click', ev => {
      ev.stopPropagation();
      const open = !dd.classList.contains('open');
      dd.classList.toggle('open', open);
      if (open) { const r = cur.getBoundingClientRect(); list.style.left = r.left + 'px'; list.style.top = (r.bottom + 3) + 'px'; list.style.width = Math.max(r.width, 170) + 'px'; }
    });
    document.addEventListener('click', () => dd.classList.remove('open'));
    dd.querySelectorAll('.hdd-opt').forEach(opt => opt.addEventListener('click', ev => {
      ev.stopPropagation(); hatchPattern = opt.dataset.pat;
      dd.querySelectorAll('.hdd-opt').forEach(o => o.classList.toggle('sel', o === opt));
      cur.querySelector('.sw').className = 'sw sw-' + hatchPattern;
      cur.querySelector('.nm').textContent = names[hatchPattern] || hatchPattern;
      dd.classList.remove('open'); setTool('hatch'); cv.focus();
    }));
  })();
  { const el = $('hspace'); if (el) el.addEventListener('change', () => { hatchSpacing = parseFloat(el.value); if (tool === 'hatch') hoverHatch(); renderHatchGrid(); }); }
  { const el = $('hcolor'); if (el) el.addEventListener('change', () => { if (tool !== 'hatch') setTool('hatch'); renderHatchGrid(); cv.focus(); }); }

  // ---------- Fenêtre HACHURES (façon bibliothèque : une case = un motif, aperçu live) ----------
  const HATCH_PATTERNS = [{ pat: 'solid', name: 'Pleine (aplat)' }, { pat: 'lines', name: 'Lignes 45°' }, { pat: 'vert', name: 'Lignes verticales' }, { pat: 'horiz', name: 'Lignes horizontales' }, { pat: 'cross', name: 'Croisées' }, { pat: 'briques', name: 'Briques' }, { pat: 'pierre', name: 'Pierre (moellons)' }, { pat: 'tuiles', name: 'Tuiles (toiture)' }, { pat: 'canal', name: 'Tuiles canal (toiture)' }, { pat: 'meuliere', name: 'Meulière' }, { pat: 'grille', name: 'Panneaux (préfabriqué)' }];
  function hpLines(ctx, w, h, sp, angDeg) {
    const a = angDeg * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a), nx = -dy, ny = dx;
    const cx = w / 2, cy = h / 2, diag = Math.hypot(w, h), n = Math.ceil(diag / sp) + 2;
    ctx.beginPath();
    for (let i = -n; i <= n; i++) { const ox = cx + nx * i * sp, oy = cy + ny * i * sp; ctx.moveTo(ox - dx * diag, oy - dy * diag); ctx.lineTo(ox + dx * diag, oy + dy * diag); }
    ctx.stroke();
  }
  function hpTiles(ctx, w, h, sp) {
    const hh = sp, ww = sp * 1.6; ctx.beginPath(); let row = 0;
    for (let y = 0; y <= h + hh; y += hh) { ctx.moveTo(0, y); ctx.lineTo(w, y); const off = (row % 2) * (ww / 2); for (let x = off; x <= w; x += ww) { ctx.moveTo(x, y); ctx.lineTo(x, y + hh); } row++; }
    ctx.stroke();
  }
  function hpRoof(ctx, w, h, sp) {
    const r = Math.max(3, sp * 0.55); ctx.beginPath(); let row = 0;
    for (let y = 0; y <= h + r; y += r) { const off = (row % 2) ? r : 0; for (let x = -r + off; x <= w + r; x += 2 * r) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI, false); } row++; }
    ctx.stroke();
  }
  function drawHatchPreview(cvEl, pat, spMm, color, wM, hM) {
    const cssW = cvEl.clientWidth || 160, cssH = cvEl.clientHeight || 120, dpr = Math.min(2, window.devicePixelRatio || 1);
    cvEl.width = Math.round(cssW * dpr); cvEl.height = Math.round(cssH * dpr);
    const ctx = cvEl.getContext('2d'), W = cvEl.width, H = cvEl.height;
    ctx.clearRect(0, 0, W, H); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#cbd3e0'; ctx.lineWidth = dpr; ctx.strokeRect(dpr, dpr, W - 2 * dpr, H - 2 * dpr);
    const wMm = Math.max(200, (wM || 3) * 1000), hMm = Math.max(200, (hM || 2.4) * 1000);
    const pxmm = Math.min(W / wMm, H / hMm), sp = Math.max(3 * dpr, spMm * pxmm);
    ctx.save(); ctx.beginPath(); ctx.rect(2 * dpr, 2 * dpr, W - 4 * dpr, H - 4 * dpr); ctx.clip();
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = Math.max(1, dpr);
    if (pat === 'solid') { ctx.globalAlpha = 0.85; ctx.fillRect(0, 0, W, H); }
    else if (pat === 'briques' || pat === 'tiles') hpTiles(ctx, W, H, sp);
    else if (pat === 'pierre' && QCAD.hatchStone) { const polys = QCAD.hatchStone(0, 0, W, H, sp); ctx.beginPath(); for (const poly of polys) { poly.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.closePath(); } ctx.stroke(); }
    else if (pat === 'meuliere' && QCAD.hatchMeuliere) { const polys = QCAD.hatchMeuliere(0, 0, W, H, sp); ctx.beginPath(); for (const poly of polys) { poly.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.closePath(); } ctx.stroke(); }
    else if (pat === 'grille') { hpLines(ctx, W, H, sp, 90); hpLines(ctx, W, H, sp * 2.1, 0); }
    else if (pat === 'tuiles') hpRoof(ctx, W, H, sp);
    else if (pat === 'canal') { const r = sp / 2; ctx.beginPath(); for (let x = 0; x <= W; x += sp) { ctx.moveTo(x, 0); ctx.lineTo(x, H); } let row = 0; for (let y = 0; y <= H + 2.2 * sp; y += 2.2 * sp) { for (let x = (row % 2) * sp - 2 * sp; x <= W; x += 2 * sp) { ctx.moveTo(x + 2 * r, y); ctx.arc(x + r, y, r, 0, Math.PI, false); } row++; } ctx.stroke(); }
    else if (pat === 'vert') hpLines(ctx, W, H, sp, 90);
    else if (pat === 'horiz') hpLines(ctx, W, H, sp, 0);
    else { hpLines(ctx, W, H, sp, 45); if (pat === 'cross') hpLines(ctx, W, H, sp, 135); }
    ctx.restore();
  }
  function hatchDims() { return { w: parseFloat($('ht-w') && $('ht-w').value) || 3, h: parseFloat($('ht-h') && $('ht-h').value) || 2.4 }; }
  let hatchView = 'patterns';   // 'patterns' = bibliothèque de motifs · 'favs' = mes favoris
  function hatchSpLabel(mm) { return (mm >= 1000) ? (mm / 1000).toString().replace('.', ',') + ' m' : Math.round(mm / 10) + ' cm'; }
  function setHatchView(v) {
    hatchView = v;
    const tp = $('ht-tab-pat'), tf = $('ht-tab-fav'); if (tp) tp.classList.toggle('on', v === 'patterns'); if (tf) tf.classList.toggle('on', v === 'favs');
    if (tf) tf.textContent = '★ Favoris' + (hatchFavs.length ? ' (' + hatchFavs.length + ')' : '');
    const fv = $('ht-favs'); if (fv) fv.style.display = (v === 'favs') ? 'none' : '';   // la vue dédiée remplace la barre rapide
    renderHatchGrid();
  }
  function renderHatchGrid() {
    const grid = $('ht-grid'); if (!grid || !$('hatchPanel') || !$('hatchPanel').classList.contains('open')) return;
    const spMm = parseFloat($('hspace') && $('hspace').value) || 300, color = ($('hcolor') && $('hcolor').value) || '#8892b0', dims = hatchDims();
    grid.innerHTML = '';
    renderHatchBar();
    if (hatchView === 'favs' && hatchManage) {   // --- mode GESTION : glisser pour ranger, cliquer pour sélectionner, Supprimer ---
      hatchFavs.forEach((f, idx) => {
        const card = document.createElement('div'); card.className = 'lb-card' + (hatchSel.has(f) ? ' obj-sel' : ''); card.dataset.hidx = idx; card.style.cursor = 'grab';
        const chk = document.createElement('div'); chk.className = 'obj-chk'; chk.textContent = hatchSel.has(f) ? '✓' : '';
        const cv2 = document.createElement('canvas'); const dim = document.createElement('div'); dim.className = 'lb-dim';
        dim.innerHTML = '<b>' + patLabel(f.pat) + '</b><br><span style="color:var(--muted)">' + hatchSpLabel(f.spacingMm || 300) + ' · ' + (f.color || '') + '</span>';
        card.appendChild(chk); card.appendChild(cv2); card.appendChild(dim); grid.appendChild(card);
        drawHatchPreview(cv2, f.pat, f.spacingMm || 300, f.color || '#8892b0', dims.w, dims.h);
        attachHatchDrag(card, f);
      });
      return;
    }
    if (hatchView === 'favs') {   // --- page dédiée aux FAVORIS (motif + couleur + échelle) ---
      if (!hatchFavs.length) { const e = document.createElement('div'); e.className = 'lb-empty'; e.textContent = 'Aucun favori pour l’instant. Règle un motif + une couleur + une échelle, puis clique « ★ Favori » pour l’ajouter ici.'; grid.appendChild(e); return; }
      hatchFavs.forEach((f, idx) => {
        const card = document.createElement('div'); card.className = 'lb-card'; card.style.position = 'relative';
        const del = document.createElement('button'); del.className = 'lb-del'; del.textContent = '✕'; del.title = 'Retirer ce favori';
        const cv2 = document.createElement('canvas'); const dim = document.createElement('div'); dim.className = 'lb-dim';
        dim.innerHTML = '<b>' + patLabel(f.pat) + '</b><br><span style="color:var(--muted)">' + hatchSpLabel(f.spacingMm || 300) + ' · ' + (f.color || '') + '</span>';
        card.appendChild(del); card.appendChild(cv2); card.appendChild(dim); grid.appendChild(card);
        drawHatchPreview(cv2, f.pat, f.spacingMm || 300, f.color || '#8892b0', dims.w, dims.h);
        card.onclick = ev => { if (ev.target === del) return; applyHatchFav(f); };
        del.onclick = ev => { ev.stopPropagation(); hatchFavs.splice(idx, 1); saveHatchFavs(); renderHatchFavs(); setHatchView('favs'); };
      });
      return;
    }
    HATCH_PATTERNS.forEach(p => {
      const card = document.createElement('div'); card.className = 'lb-card' + (p.pat === hatchPattern ? ' sel' : '');
      const cv2 = document.createElement('canvas'); const dim = document.createElement('div'); dim.className = 'lb-dim'; dim.textContent = p.name;
      card.appendChild(cv2); card.appendChild(dim); grid.appendChild(card);
      drawHatchPreview(cv2, p.pat, spMm, color, dims.w, dims.h);
      card.onclick = () => { hatchPattern = p.pat; hatchSpacing = spMm; setTool('hatch'); grid.querySelectorAll('.lb-card').forEach(c => c.classList.toggle('sel', c === card)); const hint = $('ht-hint'); if (hint) hint.textContent = '« ' + p.name + ' » — clique une zone fermée pour la remplir'; echo('▦ Motif « ' + p.name + ' » sélectionné — survole une zone fermée et clique pour la remplir.'); cv.focus(); };
    });
  }
  // --- Gestion des favoris de hachures (comme les objets) : ranger par glisser-déposer, supprimer ---
  let hatchManage = false; const hatchSel = new Set();
  function renderHatchBar() {
    const bar = $('ht-bar'), b = $('ht-manage'); if (b) b.classList.toggle('on', hatchManage);
    if (!bar) return; bar.classList.toggle('on', hatchManage && hatchView === 'favs');
    if (!(hatchManage && hatchView === 'favs')) { bar.innerHTML = ''; return; }
    const n = hatchSel.size;
    bar.innerHTML = '<span>Gestion — glisse un favori pour le ranger · clique pour (dé)sélectionner, puis Supprimer.</span><span style="flex:1"></span>' +
      '<button class="ob-del" id="hb-del"' + (n ? '' : ' disabled') + '>🗑 Supprimer' + (n ? ' (' + n + ')' : '') + '</button><button id="hb-done">✓ Terminer</button>';
    $('hb-del').onclick = () => { const k = hatchSel.size; hatchFavs = hatchFavs.filter(f => !hatchSel.has(f)); hatchSel.clear(); saveHatchFavs(); renderHatchFavs(); setHatchView('favs'); echo('🗑 ' + k + ' favori(s) de hachure supprimé(s).'); };
    $('hb-done').onclick = () => { hatchManage = false; hatchSel.clear(); setHatchView('favs'); };
  }
  // Glisser-déposer « façon iPhone » (même geste que les objets) ; clic simple = (dé)sélectionner.
  function attachHatchDrag(card, fav) {
    card.addEventListener('pointerdown', ev => {
      if (ev.button !== 0) return;
      const grid = $('ht-grid'), sx = ev.clientX, sy = ev.clientY; let dragging = false, ph = null, ox = 0, oy = 0;
      const start = () => {
        const r = card.getBoundingClientRect(); ox = sx - r.left; oy = sy - r.top;
        ph = document.createElement('div'); ph.className = 'lb-card obj-ph'; ph.style.height = r.height + 'px';
        grid.insertBefore(ph, card); grid.appendChild(card); card.classList.add('obj-float');
        Object.assign(card.style, { position: 'fixed', margin: '0', width: r.width + 'px', height: r.height + 'px', left: r.left + 'px', top: r.top + 'px', pointerEvents: 'none', zIndex: '9999' });
      };
      const move = e => {
        if (!dragging) { if (Math.hypot(e.clientX - sx, e.clientY - sy) < 6) return; dragging = true; start(); }
        card.style.left = (e.clientX - ox) + 'px'; card.style.top = (e.clientY - oy) + 'px';
        const el = document.elementFromPoint(e.clientX, e.clientY), over = el && el.closest ? el.closest('.lb-card[data-hidx], .obj-ph') : null;
        if (over && over !== ph && over.parentElement === grid) { const r = over.getBoundingClientRect(); const after = e.clientY > r.bottom - 4 || (e.clientY > r.top + r.height * 0.3 && e.clientX > r.left + r.width / 2); grid.insertBefore(ph, after ? over.nextSibling : over); }
      };
      const up = () => {
        document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
        if (dragging) {
          grid.insertBefore(card, ph); ph.remove();
          const old = hatchFavs.slice(); hatchFavs = Array.from(grid.querySelectorAll('.lb-card[data-hidx]')).map(c => old[+c.dataset.hidx]).filter(Boolean);
          saveHatchFavs(); renderHatchFavs(); renderHatchGrid();
        } else { if (hatchSel.has(fav)) hatchSel.delete(fav); else hatchSel.add(fav); renderHatchGrid(); }
      };
      document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
    });
  }
  { const b = $('ht-manage'); if (b) b.addEventListener('click', () => { hatchManage = !hatchManage; hatchSel.clear(); setHatchView('favs'); if (hatchManage) echo('🗂 Gestion des favoris de hachures : glisse pour ranger, clique pour sélectionner puis 🗑 Supprimer.'); }); }
  // --- Favoris de hachures (motif + couleur + échelle), mémorisés dans le navigateur ---
  let hatchFavs = [];
  try { hatchFavs = JSON.parse(localStorage.getItem('qlygocad.hatchFavs') || '[]') || []; } catch (e) { hatchFavs = []; }
  function saveHatchFavs() { try { localStorage.setItem('qlygocad.hatchFavs', JSON.stringify(hatchFavs)); } catch (e) { } if (typeof scheduleLibSync === 'function') scheduleLibSync(); }
  function patLabel(pat) { return (HATCH_PATTERNS.find(p => p.pat === pat) || {}).name || pat; }
  function renderHatchFavs() {
    const box = $('ht-favs'); if (!box) return; box.innerHTML = '';
    if (!hatchFavs.length) { const e = document.createElement('span'); e.className = 'ht-empty'; e.textContent = '★ Favoris : règle un motif + couleur puis clique « ★ Favori » pour l’enregistrer.'; box.appendChild(e); return; }
    hatchFavs.forEach((f, idx) => {
      const chip = document.createElement('div'); chip.className = 'ht-fav'; chip.title = 'Appliquer ce favori';
      const cvF = document.createElement('canvas'); const nm = document.createElement('span'); nm.textContent = patLabel(f.pat);
      const x = document.createElement('span'); x.className = 'x'; x.textContent = '✕'; x.title = 'Retirer ce favori';
      chip.appendChild(cvF); chip.appendChild(nm); chip.appendChild(x); box.appendChild(chip);
      drawHatchPreview(cvF, f.pat, f.spacingMm || 300, f.color || '#8892b0', 3, 2.4);
      chip.onclick = ev => { if (ev.target === x) return; applyHatchFav(f); };
      x.onclick = ev => { ev.stopPropagation(); hatchFavs.splice(idx, 1); saveHatchFavs(); renderHatchFavs(); };
    });
  }
  function applyHatchFav(f) {
    hatchPattern = f.pat; hatchSpacing = f.spacingMm || hatchSpacing;
    if ($('hcolor')) $('hcolor').value = f.color || $('hcolor').value;
    if ($('hspace')) { const opt = [...$('hspace').options].find(o => +o.value === +f.spacingMm); if (opt) $('hspace').value = String(f.spacingMm); }
    setTool('hatch'); renderHatchGrid();
    const hint = $('ht-hint'); if (hint) hint.textContent = 'Favori « ' + patLabel(f.pat) + ' » — clique une zone fermée pour la remplir';
    echo('★ Favori appliqué : ' + patLabel(f.pat) + ' — survole une zone fermée et clique pour la remplir.');
    cv.focus();
  }
  { const b = $('ht-fav-add'); if (b) b.addEventListener('click', () => {
    const color = ($('hcolor') && $('hcolor').value) || '#8892b0', spacingMm = parseFloat($('hspace') && $('hspace').value) || hatchSpacing;
    if (hatchFavs.some(f => f.pat === hatchPattern && (f.color || '').toLowerCase() === color.toLowerCase() && +f.spacingMm === +spacingMm)) { echo('Ce favori existe déjà.'); return; }
    hatchFavs.unshift({ pat: hatchPattern, color, spacingMm }); if (hatchFavs.length > 48) hatchFavs.length = 48;
    saveHatchFavs(); renderHatchFavs(); setHatchView(hatchView); echo('★ Favori enregistré : ' + patLabel(hatchPattern) + ' (' + hatchFavs.length + ' au total).');
  }); }
  function openHatchPanel() { const pan = $('hatchPanel'); if (!pan) return; pan.classList.add('open'); if ($('hspace')) hatchSpacing = parseFloat($('hspace').value) || hatchSpacing; renderHatchFavs(); setHatchView(hatchView); requestAnimationFrame(() => { renderHatchFavs(); setHatchView(hatchView); }); clampPanelToViewport(pan); }
  function closeHatchPanel() { const pan = $('hatchPanel'); if (pan) pan.classList.remove('open'); }
  { const b = $('hatchOpen'); if (b) b.addEventListener('click', () => { const pan = $('hatchPanel'); if (pan && pan.classList.contains('open')) closeHatchPanel(); else openHatchPanel(); }); }
  { const b = $('ht-close'); if (b) b.addEventListener('click', closeHatchPanel); }
  { const b = $('ht-tab-pat'); if (b) b.addEventListener('click', () => setHatchView('patterns')); }
  { const b = $('ht-tab-fav'); if (b) b.addEventListener('click', () => setHatchView('favs')); }
  { ['ht-w', 'ht-h'].forEach(id => { const el = $(id); if (el) el.addEventListener('input', renderHatchGrid); }); }
  { const head = $('ht-head'), panel = $('hatchPanel');
    if (head && panel) head.addEventListener('mousedown', e => {
      if (e.target.closest('select,button,input')) return;
      const sx = e.clientX, sy = e.clientY, ox = panel.offsetLeft, oy = panel.offsetTop;
      const mv = ev => { panel.style.left = Math.max(0, ox + ev.clientX - sx) + 'px'; panel.style.top = Math.max(0, oy + ev.clientY - sy) + 'px'; };
      const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); };
      document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up); e.preventDefault();
    });
  }

  // ---------- Annuler / Rétablir (Ctrl+Z / Ctrl+Y) ----------
  // Clone des entités en PRÉSERVANT les références de points partagées (une cote
  // posée sur un trait partage ses sommets -> on garde l'associativité intacte).
  function refClone(entities) {
    const pmap = new Map();
    const mapPt = p => { let q = pmap.get(p); if (!q) { q = { x: p.x, y: p.y }; pmap.set(p, q); } return q; };
    return entities.map(e => { const c = Object.assign({}, e); c.points = e.points.map(mapPt); if (e.center) c.center = mapPt(e.center); return c; });
  }
  // Historique LÉGER (deltas) : on mémorise la LISTE des entités (références, ~1 Mo)
  // pour défaire ajouts/suppressions, et on ne CLONE que les entités réellement
  // modifiées sur place (poignées, déplacement, propriétés). Indispensable avec
  // 100k+ entités : sinon cloner tout le plan à chaque action fait exploser la mémoire.
  function snapEnt(e) {
    const d = {}; for (const k in e) { if (k === 'points' || k === 'center' || k === '_bb') continue; d[k] = e[k]; }
    return { ent: e, data: d, pts: e.points ? e.points.map(p => ({ x: p.x, y: p.y })) : null, center: e.center ? { x: e.center.x, y: e.center.y } : null };
  }
  function restoreEnt(m) {
    const e = m.ent;
    for (const k in e) { if (k === 'points' || k === 'center' || k === '_bb') continue; if (!(k in m.data)) delete e[k]; }
    for (const k in m.data) e[k] = m.data[k];
    if (m.pts && e.points) for (let i = 0; i < m.pts.length && i < e.points.length; i++) { e.points[i].x = m.pts[i].x; e.points[i].y = m.pts[i].y; }
    if (m.center && e.center) { e.center.x = m.center.x; e.center.y = m.center.y; }
    e._bb = null;
  }
  function captureState(mutEnts) { return { list: scene.entities.slice(), muts: (mutEnts || []).map(snapEnt), layers: scene.layers.slice() }; }
  function applyState(h) {
    scene.entities = h.list.slice(); h.muts.forEach(restoreEnt);
    // Calques : on REMET ceux qui existaient (calque supprimé -> revient) sans jamais en retirer.
    if (h.layers) { const have = new Set(h.layers), before = scene.layers.length; scene.layers = h.layers.concat(scene.layers.filter(l => !have.has(l))); if (scene.layers.length !== before && typeof refreshLayers === 'function') refreshLayers(); }
    markSceneDirty();
  }
  function pushHistory(mutEnts) { history.push(captureState(mutEnts)); if (history.length > 60) history.shift(); redoStack.length = 0; markSceneDirty(); dirtySinceSave = true; if (typeof updateActiveTabStar === 'function') updateActiveTabStar(); }
  let dirtySinceSave = false;   // modifs utilisateur non enregistrées (vrai dès la 1re édition)
  function markClean() { dirtySinceSave = false; if (typeof updateActiveTabStar === 'function') updateActiveTabStar(); }
  function isDirty() { return hasContent() && dirtySinceSave; }
  function resetTransient() { selected = []; draft = []; gripDrag = hotGrip = null; op = null; opGhost = null; ghost = null; trimPreview = null; trimDrag = null; textStart = textZone = textZoneGhost = null; snapInfo = null; guide = null; dimHover = dimPreview = null; boxPending = null; pasteOp = null; selecting = false; selRect = null; hideDyn(); syncCurrentLayer(); }
  function undo() {
    if (!history.length) { echo('Rien à annuler.'); return; }
    const mutEnts = history[history.length - 1].muts.map(m => m.ent);
    redoStack.push(captureState(mutEnts));
    applyState(history.pop()); resetTransient();
    echo('↶ Annulé.'); refreshProps(); paint();
  }
  function redo() {
    if (!redoStack.length) { echo('Rien à rétablir.'); return; }
    const mutEnts = redoStack[redoStack.length - 1].muts.map(m => m.ent);
    history.push(captureState(mutEnts));
    applyState(redoStack.pop()); resetTransient();
    echo('↷ Rétabli.'); refreshProps(); paint();
  }
  function clearAll() { pushHistory(); scene.entities.length = 0; selected = []; draft = []; syncCurrentLayer(); echo('Dessin effacé.'); paint(); }
  function eraseSel() {
    if (!selected.length) { echo('Rien de sélectionné — sélectionnez d’abord des objets.'); return; }
    if (pgDeleteMenus(selected)) return;
    pushHistory();
    selected.forEach(en => { const i = scene.entities.indexOf(en); if (i >= 0) scene.entities.splice(i, 1); });
    echo(selected.length + ' objet(s) supprimé(s).'); selected = []; refreshProps(); syncCurrentLayer(); paint();
  }

  // ---------- Presse-papiers (Ctrl+C / Ctrl+X / Ctrl+V) ----------
  let clipboard = null;
  // Capture les définitions des calques utilisés par `ents` (nom/couleur/épaisseur).
  // Indispensable pour le collage INTER-PAGES : la page cible n'a pas les mêmes id de
  // calques -> sans ça l'objet collé portait un calque « fantôme » et disparaissait au
  // rendu (visible seulement tant que sélectionné). À la pose, on recrée/réutilise par nom.
  function clipLayers(ents) {
    const map = {};
    ents.forEach(e => { if (e.layer && !map[e.layer]) { const l = scene.layers.find(x => x.id === e.layer); if (l) map[e.layer] = { name: l.name, color: l.color, penMm: l.penMm }; } });
    return map;
  }
  function copySel(cut) {
    if (!selected.length) { echo('Rien à ' + (cut ? 'couper' : 'copier') + ' — sélectionnez d’abord.'); return; }
    if (pgCopyMenu()) { if (cut) pgDeleteMenus(selected); return; }   // mode Création de plans : on copie la LIGNE de la menuiserie (Ctrl+X : et on la retire)
    const ents = refClone(selected);
    let minx = Infinity, miny = Infinity;
    ents.forEach(e => e.points.forEach(p => { if (p.x < minx) minx = p.x; if (p.y < miny) miny = p.y; }));
    clipboard = { ents, base: { x: minx, y: miny }, layers: clipLayers(selected) };
    if (cut) { pushHistory(); selected.forEach(en => { const i = scene.entities.indexOf(en); if (i >= 0) scene.entities.splice(i, 1); }); selected = []; echo('✂️ ' + ents.length + ' objet(s) coupé(s).'); refreshProps(); paint(); }
    else echo('⧉ ' + ents.length + ' objet(s) copié(s) — Ctrl+V pour coller.');
  }
  // Coller = MODE PLACEMENT : l'objet suit le curseur (accroché par clipboard.base),
  // on CLIQUE pour le poser où on veut (Échap = annuler). Pour une menuiserie, base =
  // centre-haut -> c'est ce point qui est collé au curseur.
  function paste() {
    if (!clipboard || !clipboard.ents.length) { echo('Presse-papiers vide.'); return; }
    pasteOp = { ents: refClone(clipboard.ents), base: { x: clipboard.base.x, y: clipboard.base.y }, layers: clipboard.layers || {}, pgMenu: clipboard.pgMenu && pgModeOn() ? clipboard.pgMenu : null };
    pasteOp.ents.forEach(e => delete e._lib);
    selected = []; if (tool !== 'select') setTool('select');
    if (pasteOp.pgMenu) { pgHover = null; echo('📋 Déplace puis CLIQUE sur une façade (rangée avant ou après) pour poser ' + (pasteOp.pgMenu.row.ref || 'la menuiserie') + ' — même hauteur que l’original, seul le côté bouge ; une nouvelle ligne se crée dans Création de plans (Échap = annuler).'); cursor = pgPastePt(R.screenToWorld(view, lastScreen.x, lastScreen.y)); updatePasteGhost(); paintOverlay(); return; }
    echo('📋 Déplace puis CLIQUE pour poser la menuiserie (Échap = annuler).');
    cursor = compute(lastScreen.x, lastScreen.y); updatePasteGhost(); paintOverlay();
  }
  // VOIRIE : près d'un trait, le texte se cale PARALLÈLE au trait, du côté du curseur, à ~0,3 × sa hauteur.
  function voirieAlign() {
    const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y), t = pasteOp.ents[0], h = t.hMm || 800;
    const seg = SN.pickSegment(noGridScene(nearScene(raw)), raw, 30 / view.pxPerMm);
    if (!seg) return null;
    const dx = seg.b.x - seg.a.x, dy = seg.b.y - seg.a.y, L = Math.hypot(dx, dy); if (L < 1e-6) return null;
    const ux = dx / L, uy = dy / L; let ang = Math.atan2(dy, dx) * 180 / Math.PI;
    if (ang > 90) ang -= 180; else if (ang <= -90) ang += 180;   // texte toujours lisible (jamais à l'envers)
    let tt = ((raw.x - seg.a.x) * ux + (raw.y - seg.a.y) * uy); tt = Math.max(0, Math.min(L, tt));
    const fx = seg.a.x + ux * tt, fy = seg.a.y + uy * tt, nx = -uy, ny = ux;
    const side = ((raw.x - fx) * nx + (raw.y - fy) * ny) >= 0 ? 1 : -1, off = h * 0.6 + h * 0.3;
    return { x: fx + nx * side * off, y: fy + ny * side * off, ang };
  }
  function updatePasteGhost() {
    if (!pasteOp) { opGhost = null; return; }
    if (pasteOp.voirie) {
      const t = pasteOp.ents[0], h = t.hMm || 800, w = Math.max(1, String(t.text || '').length) * h * 0.62, al = voirieAlign();
      pasteOp.align = al;
      const c = al || cursor, a = (al ? al.ang : 0) * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
      const P = (u, v) => ({ x: c.x + u * cs - v * sn, y: c.y + u * sn + v * cs });
      opGhost = [{ points: [P(-w / 2, -h / 2), P(w / 2, -h / 2), P(w / 2, h / 2), P(-w / 2, h / 2)], closed: true }];
      hotGrip = { x: c.x, y: c.y }; return;
    }
    const dx = cursor.x - pasteOp.base.x, dy = cursor.y - pasteOp.base.y;
    opGhost = pasteOp.ents.map(e => {
      if (e.type === 'text') {   // texte : cadre fantôme à sa taille (centré sur le curseur)
        const h = e.hMm || 800, w = Math.max(1, String(e.text || '').length) * h * 0.62, p = e.points[0], cx = p.x + dx, cy = p.y + dy;
        const x0 = e.align === 'center' ? cx - w / 2 : e.align === 'right' ? cx - w : cx, y0 = e.valign === 'middle' ? cy - h / 2 : e.valign === 'top' ? cy - h : cy;
        return { points: [{ x: x0, y: y0 }, { x: x0 + w, y: y0 }, { x: x0 + w, y: y0 + h }, { x: x0, y: y0 + h }], closed: true };
      }
      return { points: e.points.map(p => ({ x: p.x + dx, y: p.y + dy })), closed: e.closed };
    });
    hotGrip = { x: cursor.x, y: cursor.y };   // marque le point d'accroche (centre-haut)
  }
  function commitPaste(pt) {
    if (pasteOp.pgMenu) { pgPasteMenu(pt); return; }
    if (pasteOp.voirie) {   // texte de la rue : posé aligné sur le trait visé (ou horizontal au clic)
      pushHistory();
      const t = refClone(pasteOp.ents)[0], al = pasteOp.align;
      t.points = [{ x: al ? al.x : pt.x, y: al ? al.y : pt.y }]; t.angleDeg = al ? al.ang : 0; t._bb = null;
      scene.entities.push(t); selected = [t]; pasteOp = null; opGhost = null; hotGrip = null; markSceneDirty();
      echo('🛣 « ' + t.text + ' » posé' + (al ? ', aligné sur le trait.' : '.')); refreshProps(); paint(); return;
    }
    pushHistory();
    const dx = pt.x - pasteOp.base.x, dy = pt.y - pasteOp.base.y;
    const fresh = refClone(pasteOp.ents);
    fresh.forEach(e => { delete e.pg; delete e.pgRail; delete e.pgHm; delete e.pgSep; if (e.menu && e.menu.pgm) { e.menu = Object.assign({}, e.menu); delete e.menu.pgm; } });   // copie d'un plan généré = traits ordinaires
    const gmap = {};   // menuiseries : un groupe NEUF par pose (deux poses = deux menuiseries indépendantes)
    fresh.forEach(e => { if (e.menu) { const g = gmap[e.menu.gid] || (gmap[e.menu.gid] = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)); e.menu = Object.assign({}, e.menu, { gid: g }); } });
    const lmap = pasteOp.layers || {};
    let newLay = false;
    fresh.forEach(e => {
      delete e._lib;
      // Collage INTER-PAGES : si le calque de l'objet n'existe pas sur la page courante,
      // on le recrée/réutilise par NOM (depuis la déf. capturée à la copie) sinon on le
      // met sur le calque de travail. Évite l'objet « fantôme » qui disparaissait à Échap.
      if (!e.layer || !scene.layers.some(l => l.id === e.layer)) {
        const def = lmap[e.layer];
        const before = scene.layers.length;
        e.layer = def ? ensureLayer(def.name, def.color) : currentLayer;
        if (scene.layers.length > before) newLay = true;
      }
      e.points.forEach(p => { p.x += dx; p.y += dy; }); if (e.center) { e.center.x += dx; e.center.y += dy; } e._bb = null; scene.entities.push(e);
    });
    selected = fresh; pasteOp = null; opGhost = null; hotGrip = null; markSceneDirty();
    if (newLay) { renderLayerSelect(); refreshLayers(); }   // nouveau(x) calque(s) -> mettre à jour les panneaux
    echo('📋 ' + fresh.length + ' objet(s) posé(s).'); refreshProps(); paint();
  }
  function cancelPaste() { if (pasteOp) { pasteOp = null; opGhost = null; hotGrip = null; echo('Collage annulé.'); paint(); } }
  function fit() {
    const b = G.bounds(scene);
    if (!b.w && !b.h) { view.pxPerMm = 0.05; view.panXmm = -3000; view.panYmm = -3000; return paint(); }
    const pad = Math.max(b.w, b.h) * 0.15 + 800;
    view.pxPerMm = Math.min(view.canvasW / (b.w + 2 * pad), view.canvasH / (b.h + 2 * pad));
    view.panXmm = b.minX - pad; view.panYmm = b.minY - pad; paint();
  }
  // Enregistre un PDF en LAISSANT CHOISIR l'emplacement (dialogue natif, comme pour un
  // .qcad). Repli : téléchargement classique si le dialogue n'est pas disponible.
  async function savePdfBytes(bytes, suggestedName) {
    const blob = new Blob([bytes], { type: 'application/pdf' });
    if (window.showSaveFilePicker) {
      try {
        const h = await window.showSaveFilePicker({ suggestedName, types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }] });
        const w = await h.createWritable(); await w.write(blob); await w.close();
        echo('💾 PDF enregistré : « ' + (h.name || suggestedName) + ' ».'); return true;
      } catch (e) { if (e && e.name === 'AbortError') { echo('Export PDF annulé.'); return false; } /* sinon : repli téléchargement */ }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = suggestedName; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    echo('PDF téléchargé : « ' + suggestedName + ' ».'); return true;
  }
  async function plot() {
    const vs = printableScene();
    if (!vs.entities.length) { echo('Rien à imprimer (dessin vide ou calques masqués / non imprimés).'); return; }
    const doc = QCAD.exportPdf(vs, { scaleDenom: scaleDenom(), paper: $('paper').value, orientation: $('orient').value, title: 'QlygoCAD' });
    await savePdfBytes(doc.toBytes(), 'qlygocad_1-' + scaleDenom() + '.pdf');
  }

  // ---------- Gestionnaire de calques ----------
  // Ordre des calques : alphabétique par défaut ; ORDRE PERSONNALISÉ dès qu'on range à la main
  // (« Gérer les calques ») -> scene.layerOrder = [ids], enregistré avec le plan.
  const alphaLayer = (a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
  function sortedLayers() {
    const ord = Array.isArray(scene.layerOrder) ? scene.layerOrder : null;
    if (!ord) return scene.layers.slice().sort(alphaLayer);
    const pos = new Map(ord.map((id, i) => [id, i]));
    return scene.layers.slice().sort((a, b) => ((pos.has(a.id) ? pos.get(a.id) : 1e9) - (pos.has(b.id) ? pos.get(b.id) : 1e9)) || alphaLayer(a, b));
  }
  // Menu déroulant Calque : chaque ligne porte l'ŒIL (afficher/masquer), le GEL et le
  // VERROU — plus besoin d'ouvrir le gestionnaire à côté. Tri alphabétique.
  // Icônes de calque (SVG monochrome -> prennent la couleur CSS, contrairement aux emojis).
  // Cadenas : FERMÉ = rouge (verrouillé, bien visible), OUVERT = jaune.
  function lockSvg(on) {
    return '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="5" y="11" width="14" height="9" rx="2" fill="currentColor" stroke="none"/>' +
      (on ? '<path d="M8 11V7a4 4 0 0 1 8 0v4"/>' : '<path d="M8 11V7a4 4 0 0 1 7.5-2.2"/>') + '</svg>';
  }
  // Imprimante : ACTIF = le calque sort au PDF ; INACTIF (barré, grisé) = calque guide, non imprimé.
  function printSvg(on) {
    return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M6 9V3h12v6"/><rect x="4" y="9" width="16" height="7" rx="1.5"/><rect x="7" y="14" width="10" height="6"/>' +
      (on ? '' : '<line x1="3" y1="21" x2="21" y2="3"/>') + '</svg>';
  }
  const lockStyle = on => 'style="color:' + (on ? '#e5484d' : '#e0a93b') + '"';
  const printStyle = on => 'style="color:' + (on ? '#5b9bf3' : '#6b7280') + '"';

  // ---------- GROUPES DE CALQUES (rangement uniquement : rien ne change pour les calques eux-mêmes) ----------
  // scene.layerGroups = [{ id, name }] ; un calque rangé porte layer.group = id du groupe.
  // Enregistré dans le plan (.qcad, dossier, plan de base) -> les nouveaux dossiers héritent du rangement.
  function layerGroups() { if (!Array.isArray(scene.layerGroups)) scene.layerGroups = []; return scene.layerGroups; }
  function sortedGroups() { return Array.isArray(scene.layerOrder) ? layerGroups().slice() : layerGroups().slice().sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' })); }
  function groupOf(l) { return (l.group && layerGroups().some(g => g.id === l.group)) ? l.group : null; }
  function groupLayers(gid) { return sortedLayers().filter(l => groupOf(l) === gid); }
  // État d'un interrupteur sur tout le groupe : 'on' (tous), 'off' (aucun), 'mix' (une partie).
  function groupState(gid, k) {
    const ls = groupLayers(gid); if (!ls.length) return 'off';
    const n = ls.filter(l => k === 'noPrint' ? !l.noPrint : !!l[k]).length;
    return n === ls.length ? 'on' : n === 0 ? 'off' : 'mix';
  }
  function groupsChanged() { dirtySinceSave = true; if (typeof updateActiveTabStar === 'function') updateActiveTabStar(); }
  // Œil / imprimante / cadenas d'un GROUPE : s'applique à tous ses calques d'un coup.
  function toggleGroup(gid, k) {
    const ls = groupLayers(gid), st = groupState(gid, k), g = layerGroups().find(x => x.id === gid); if (!ls.length) return;
    if (k === 'visible') { const v = st === 'off'; ls.forEach(l => l.visible = v); echo('Groupe « ' + g.name + ' » : ' + ls.length + ' calque(s) ' + (v ? 'affichés.' : 'masqués.')); }
    else if (k === 'noPrint') { const pr = st === 'off'; ls.forEach(l => l.noPrint = !pr); echo('Groupe « ' + g.name + ' » : ' + (pr ? 'imprimé au PDF.' : 'NON imprimé (guides).')); }
    else if (k === 'locked') { const lk = st !== 'on'; ls.forEach(l => l.locked = lk); echo('Groupe « ' + g.name + ' » : ' + (lk ? '🔒 verrouillé.' : 'déverrouillé.')); }
    selected = selected.filter(e2 => layPickable(e2.layer));
    groupsChanged(); refreshLayers(); refreshProps(); syncCurrentLayer(); paint();
  }
  // Boutons œil / imprimante / cadenas (calque ou groupe). st : true/false ou 'on'/'off'/'mix'.
  function layerToggleBtns(cls, vis, pr, lk) {
    const on = v => v === true || v === 'on', mix = v => v === 'mix' ? ';opacity:.5' : '';
    return '<button class="' + cls + '" data-k="visible" style="' + mix(vis).slice(1) + '" title="Afficher / Masquer' + (vis === 'mix' ? ' (une partie masquée)' : '') + '">' + (on(vis) || vis === 'mix' ? '👁️' : '🙈') + '</button>' +
      '<button class="' + cls + ' ' + (cls === 'ldd-t' ? 'ldd-ic' : 'lp-ic') + '" data-k="noPrint" style="color:' + (on(pr) || pr === 'mix' ? '#5b9bf3' : '#6b7280') + mix(pr) + '" title="' + (on(pr) ? 'Imprimé au PDF (clic pour en faire un guide)' : pr === 'mix' ? 'Une partie seulement est imprimée' : 'NON imprimé (clic pour imprimer)') + '">' + printSvg(on(pr) || pr === 'mix') + '</button>' +
      '<button class="' + cls + ' ' + (cls === 'ldd-t' ? 'ldd-ic' : 'lp-ic') + '" data-k="locked" style="color:' + (on(lk) ? '#e5484d' : '#e0a93b') + mix(lk) + '" title="' + (on(lk) ? 'Verrouillé (clic pour déverrouiller)' : lk === 'mix' ? 'Une partie est verrouillée' : 'Déverrouillé (clic pour verrouiller)') + '">' + lockSvg(on(lk)) + '</button>';
  }
  function layerDropRow(l) {
    const row = document.createElement('div'); row.className = 'ldd-row' + (l.id === currentLayer ? ' cur' : '');
    row.innerHTML = '<span class="sw" style="background:' + l.color + '"></span><span class="nm">' + escHtml(l.name) + '</span>' + layerToggleBtns('ldd-t', !!l.visible, !l.noPrint, !!l.locked);
    // Cliquer N'IMPORTE OÙ sur la ligne (sauf les boutons) choisit le calque ET ferme le menu.
    row.onclick = ev => { ev.stopPropagation(); pickLayer(l.id); }; row.style.cursor = 'pointer';
    row.querySelectorAll('.ldd-t').forEach(btn => btn.onclick = ev => {
      ev.stopPropagation();
      l[btn.dataset.k] = !l[btn.dataset.k];
      selected = selected.filter(e2 => layPickable(e2.layer));
      echo('Calque « ' + l.name + ' » : ' + (l.visible ? 'visible ' : 'masqué ') + (l.locked ? '🔒 verrouillé ' : '') + (l.noPrint ? '— non imprimé (guide)' : ''));
      refreshLayers(); refreshProps(); syncCurrentLayer(); paint();
    });
    return row;
  }
  let lddSubGid = null;   // groupe dont le sous-menu est ouvert
  function closeLayerSub() { lddSubGid = null; const s = document.querySelector('.ldd-sub'); if (s) s.remove(); }
  function openLayerSub(g, row) {
    const list = $('ldd-list'); if (!list) return;
    closeLayerSub(); lddSubGid = g.id;
    const sub = document.createElement('div'); sub.className = 'ldd-sub';
    const ls = groupLayers(g.id);
    if (!ls.length) { const em = document.createElement('div'); em.className = 'ldd-empty'; em.textContent = 'Groupe vide — « Modifier » pour y ranger des calques.'; sub.appendChild(em); }
    ls.forEach(l => sub.appendChild(layerDropRow(l)));
    const ed = document.createElement('div'); ed.className = 'ldd-row ldd-foot'; ed.innerHTML = '<span class="nm">✎ Modifier le groupe « ' + escHtml(g.name) + ' »…</span>';
    ed.onclick = ev => { ev.stopPropagation(); closeLayerDropdown(); openLayerGroupDialog(g.id); };
    sub.appendChild(ed);
    list.appendChild(sub);   // DANS la liste : un clic dedans ne ferme pas le menu
    const r = row.getBoundingClientRect(), w = sub.getBoundingClientRect().width, h = sub.getBoundingClientRect().height;
    let left = r.right + 2; if (left + w > window.innerWidth - 6) left = Math.max(4, list.getBoundingClientRect().left - w - 2);
    sub.style.left = left + 'px'; sub.style.top = Math.max(4, Math.min(r.top - 4, window.innerHeight - h - 8)) + 'px';
  }
  function renderLayerSelect() {
    ensureMepLayer();   // le calque « Zones liées » est toujours présent dans la liste
    updateLayerButton();
    const list = $('ldd-list'); if (!list) return;
    const reopen = lddSubGid; closeLayerSub();
    list.innerHTML = '';
    // 1) les GROUPES (survol = leurs calques à droite)
    sortedGroups().forEach(g => {
      const ls = groupLayers(g.id), hasCur = ls.some(l => l.id === currentLayer);
      const row = document.createElement('div'); row.className = 'ldd-row ldd-grp' + (hasCur ? ' cur' : ''); row.dataset.gid = g.id;
      row.innerHTML = '<span class="gi">📁</span><span class="nm"><b>' + escHtml(g.name) + '</b> <span class="cnt">' + ls.length + '</span></span>' +
        layerToggleBtns('ldd-t', groupState(g.id, 'visible'), groupState(g.id, 'noPrint'), groupState(g.id, 'locked')) + '<span class="ar">▸</span>';
      row.addEventListener('mouseenter', () => { if (lddSubGid !== g.id) openLayerSub(g, row); });
      row.onclick = ev => { ev.stopPropagation(); if (lddSubGid === g.id) closeLayerSub(); else openLayerSub(g, row); };
      row.querySelectorAll('.ldd-t').forEach(btn => btn.onclick = ev => { ev.stopPropagation(); toggleGroup(g.id, btn.dataset.k); });
      list.appendChild(row);
    });
    if (layerGroups().length) { const sep = document.createElement('div'); sep.className = 'ldd-sep'; list.appendChild(sep); }
    // 2) les calques SANS groupe
    sortedLayers().filter(l => !groupOf(l)).forEach(l => { const row = layerDropRow(l); row.addEventListener('mouseenter', closeLayerSub); list.appendChild(row); });
    if (reopen && list.style.display !== 'none') { const g = layerGroups().find(x => x.id === reopen), row = list.querySelector('.ldd-grp[data-gid="' + reopen + '"]'); if (g && row) openLayerSub(g, row); }
  }
  // ---------- GÉRER LES CALQUES : ordre (calques + groupes), groupe, nom, suppression ----------
  function ensureCustomOrder() {
    if (!Array.isArray(scene.layerOrder)) { const g = sortedGroups(); scene.layerGroups = g; }
    scene.layerOrder = sortedLayers().map(l => l.id);   // complet et à jour (nouveaux calques inclus)
  }
  function layerManagerProtected(l) { return l.id === MEP_LAYER_ID; }
  function openLayerManager() {
    ensureCustomOrder();
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:99998;background:rgba(8,11,18,.74);display:flex;align-items:center;justify-content:center;font-family:Inter,system-ui,sans-serif';
    const box = document.createElement('div'); box.className = 'lm-box';
    ov.appendChild(box); document.body.appendChild(ov);
    let pendingDel = null, dragData = null;
    const close = () => { if (ov.parentNode) ov.parentNode.removeChild(ov); document.removeEventListener('keydown', onKey, true); };
    const onKey = ev => { if (ev.key === 'Escape' && !ev.target.closest('input')) { ev.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    const changed = () => { groupsChanged(); refreshLayers(); paint(); draw(); };
    const counts = () => { const c = {}; scene.entities.forEach(e => { c[e.layer] = (c[e.layer] || 0) + 1; }); return c; };
    // déplace l'id juste avant `beforeId` (ou à la fin) dans l'ordre global
    const placeBefore = (id, beforeId) => { const o = scene.layerOrder.filter(x => x !== id); const i = beforeId ? o.indexOf(beforeId) : -1; if (i < 0) o.push(id); else o.splice(i, 0, id); scene.layerOrder = o; };
    function moveLayer(l, dir) {
      const sec = sortedLayers().filter(x => groupOf(x) === groupOf(l)), i = sec.indexOf(l), j = i + dir; if (j < 0 || j >= sec.length) return;
      const o = scene.layerOrder, a = o.indexOf(l.id), b = o.indexOf(sec[j].id); o[a] = sec[j].id; o[b] = l.id; changed();
    }
    function moveGroup(g, dir) { const G2 = layerGroups(), i = G2.indexOf(g), j = i + dir; if (j < 0 || j >= G2.length) return; G2[i] = G2[j]; G2[j] = g; changed(); }
    function deleteLayer(l, mode, target) {
      if (scene.layers.length <= 1) { echo('Impossible : il faut garder au moins un calque.'); return; }
      const ents = scene.entities.filter(e => e.layer === l.id);
      pushHistory(ents);   // Ctrl+Z remet le calque ET ses objets
      if (ents.length && mode === 'move') ents.forEach(e => { e.layer = target; e._bb = null; });
      if (ents.length && mode === 'delete') { const kill = new Set(ents); scene.entities = scene.entities.filter(e => !kill.has(e)); selected = selected.filter(e => !kill.has(e)); }
      scene.layers = scene.layers.filter(x => x !== l);
      if (currentLayer === l.id || baseLayer === l.id) { const nl = sortedLayers()[0]; currentLayer = baseLayer = nl.id; }
      markSceneDirty(); pendingDel = null;
      echo('🗑 Calque « ' + l.name + ' » supprimé' + (ents.length ? (mode === 'move' ? ' — ' + ents.length + ' objet(s) déplacé(s) sur « ' + layerById(target).name + ' »' : ' avec ses ' + ents.length + ' objet(s)') : '') + '. Ctrl+Z pour annuler.');
      syncCurrentLayer(); changed();
    }
    function row(l, cnt) {
      const r = document.createElement('div'); r.className = 'lm-row lm-lay' + (groupOf(l) ? ' lm-in' : ''); r.draggable = true; r.dataset.lid = l.id;
      const prot = layerManagerProtected(l), opts = '<option value="">— sans groupe —</option>' + layerGroups().map(g => '<option value="' + g.id + '"' + (groupOf(l) === g.id ? ' selected' : '') + '>📁 ' + escHtml(g.name) + '</option>').join('');
      r.innerHTML = '<span class="lm-h" title="Glisser pour déplacer">⠿</span><span class="sw" style="background:' + escHtml(l.color) + '"></span>' +
        '<span class="lm-nm" title="Double-clic pour renommer">' + escHtml(l.name) + '</span><span class="lm-n">' + (cnt[l.id] || 0) + ' obj.</span>' +
        '<select class="lm-g" title="Groupe">' + opts + '</select>' +
        '<button data-a="up" title="Monter">▲</button><button data-a="down" title="Descendre">▼</button>' +
        '<button data-a="ren" title="Renommer">✎</button>' +
        '<button data-a="del" class="lm-del" title="' + (prot ? 'Calque système (zones liées des pages) : non supprimable' : 'Supprimer le calque') + '"' + (prot ? ' disabled' : '') + '>🗑</button>';
      r.querySelector('.lm-g').onchange = ev => { const v = ev.target.value; if (v) l.group = v; else delete l.group; changed(); };
      r.querySelector('[data-a="up"]').onclick = () => moveLayer(l, -1);
      r.querySelector('[data-a="down"]').onclick = () => moveLayer(l, 1);
      const ren = () => { const n = (prompt('Nouveau nom du calque :', l.name) || '').trim(); if (n && n !== l.name) { l.name = n; changed(); } };
      r.querySelector('[data-a="ren"]').onclick = ren; r.querySelector('.lm-nm').ondblclick = ren;
      r.querySelector('[data-a="del"]').onclick = () => { if (prot) return; if (!(cnt[l.id] || 0)) { deleteLayer(l, 'empty'); return; } pendingDel = pendingDel === l.id ? null : l.id; draw(); };
      return r;
    }
    function delPanel(l, cnt) {
      const d = document.createElement('div'); d.className = 'lm-delbox';
      const others = sortedLayers().filter(x => x !== l && x.id !== MEP_LAYER_ID);
      d.innerHTML = '<div>« <b>' + escHtml(l.name) + '</b> » contient <b>' + cnt[l.id] + '</b> objet(s). Que faire de ces objets ?</div>' +
        '<div class="lm-delrow"><button data-a="mv">Les déplacer sur</button><select>' + others.map(x => '<option value="' + x.id + '">' + escHtml(x.name) + '</option>').join('') + '</select></div>' +
        '<div class="lm-delrow"><button data-a="rm" class="lm-danger">Les supprimer avec le calque</button><button data-a="no">Annuler</button></div>';
      d.querySelector('[data-a="mv"]').onclick = () => deleteLayer(l, 'move', d.querySelector('select').value);
      d.querySelector('[data-a="rm"]').onclick = () => deleteLayer(l, 'delete');
      d.querySelector('[data-a="no"]').onclick = () => { pendingDel = null; draw(); };
      return d;
    }
    function groupHead(g, n) {
      const h = document.createElement('div'); h.className = 'lm-row lm-grp'; h.draggable = true; h.dataset.gid = g.id;
      h.innerHTML = '<span class="lm-h" title="Glisser pour déplacer le groupe">⠿</span><span class="lm-nm">📁 <b>' + escHtml(g.name) + '</b></span><span class="lm-n">' + n + ' calque(s)</span>' +
        '<button data-a="up" title="Monter le groupe">▲</button><button data-a="down" title="Descendre le groupe">▼</button><button data-a="ed" title="Modifier le groupe (nom, calques)">✎</button><button data-a="del" class="lm-del" title="Supprimer le groupe (ses calques sont gardés, sans groupe)">🗑</button>';
      h.querySelector('[data-a="up"]').onclick = () => moveGroup(g, -1);
      h.querySelector('[data-a="down"]').onclick = () => moveGroup(g, 1);
      h.querySelector('[data-a="ed"]').onclick = () => { close(); openLayerGroupDialog(g.id); };
      h.querySelector('[data-a="del"]').onclick = () => {
        scene.layers.forEach(l => { if (l.group === g.id) delete l.group; }); scene.layerGroups = layerGroups().filter(x => x !== g);
        echo('📁 Groupe « ' + g.name + ' » supprimé — ses calques sont gardés (sans groupe).'); changed();
      };
      return h;
    }
    // Glisser-déposer : calque sur calque = se place AVANT lui (et prend son groupe) ;
    // calque sur un groupe = rangé dans ce groupe ; groupe sur groupe = se place avant lui.
    function wireDnD(list) {
      list.querySelectorAll('[draggable="true"]').forEach(el => {
        el.addEventListener('dragstart', ev => { dragData = el.dataset.lid ? { lid: el.dataset.lid } : { gid: el.dataset.gid }; ev.dataTransfer.effectAllowed = 'move'; try { ev.dataTransfer.setData('text/plain', 'x'); } catch (_) { } el.classList.add('lm-drag'); });
        el.addEventListener('dragend', () => { el.classList.remove('lm-drag'); dragData = null; list.querySelectorAll('.lm-over').forEach(x => x.classList.remove('lm-over')); });
      });
      list.querySelectorAll('.lm-row').forEach(el => {
        el.addEventListener('dragover', ev => { if (!dragData) return; if (dragData.gid && !el.dataset.gid) return; ev.preventDefault(); el.classList.add('lm-over'); });
        el.addEventListener('dragleave', () => el.classList.remove('lm-over'));
        el.addEventListener('drop', ev => {
          ev.preventDefault(); el.classList.remove('lm-over'); const d = dragData; dragData = null; if (!d) return;
          if (d.gid) { const G2 = layerGroups(), g = G2.find(x => x.id === d.gid), t = G2.find(x => x.id === el.dataset.gid); if (!g || !t || g === t) return; G2.splice(G2.indexOf(g), 1); G2.splice(G2.indexOf(t), 0, g); changed(); return; }
          const l = layerById(d.lid); if (!l) return;
          if (el.dataset.lid) { const t = layerById(el.dataset.lid); if (!t || t === l) return; if (groupOf(t)) l.group = groupOf(t); else delete l.group; placeBefore(l.id, t.id); }
          else if (el.dataset.gid) { l.group = el.dataset.gid; placeBefore(l.id, null); }
          else if (el.classList.contains('lm-free')) { delete l.group; placeBefore(l.id, null); }
          changed();
        });
      });
    }
    function draw() {
      ensureCustomOrder();
      const cnt = counts(), prevScroll = box.querySelector('.lm-list') ? box.querySelector('.lm-list').scrollTop : 0;
      box.innerHTML = '<div class="lm-top"><b>⚙ Gérer les calques</b><span style="flex:1"></span><button data-a="newg">📁 Nouveau groupe</button><button data-a="newl">＋ Nouveau calque</button><button data-a="x" title="Fermer">✕</button></div>' +
        '<div class="lm-hint">Glisse ⠿ pour ranger (sur un calque = avant lui, sur un groupe = dedans) ou utilise ▲ ▼. Cet ordre est celui du menu Calque et du panneau. Supprimer un calque qui contient des objets te demande quoi en faire — Ctrl+Z annule.</div>' +
        '<div class="lm-list"></div><div class="lm-bot"><button data-a="alpha">Remettre l’ordre alphabétique</button><span style="flex:1"></span><button data-a="ok" class="lm-ok">Terminé</button></div>';
      const list = box.querySelector('.lm-list');
      layerGroups().forEach(g => {
        const ls = groupLayers(g.id); list.appendChild(groupHead(g, ls.length));
        ls.forEach(l => { list.appendChild(row(l, cnt)); if (pendingDel === l.id) list.appendChild(delPanel(l, cnt)); });
      });
      const free = sortedLayers().filter(l => !groupOf(l));
      const fh = document.createElement('div'); fh.className = 'lm-row lm-grp lm-free'; fh.innerHTML = '<span class="lm-nm" style="color:var(--muted)">Sans groupe</span><span class="lm-n">' + free.length + ' calque(s)</span>'; list.appendChild(fh);
      free.forEach(l => { list.appendChild(row(l, cnt)); if (pendingDel === l.id) list.appendChild(delPanel(l, cnt)); });
      list.scrollTop = prevScroll;
      wireDnD(list);
      box.querySelector('[data-a="x"]').onclick = close; box.querySelector('[data-a="ok"]').onclick = close;
      box.querySelector('[data-a="newg"]').onclick = () => { close(); openLayerGroupDialog(null); };
      box.querySelector('[data-a="newl"]').onclick = () => { addLayer(); ensureCustomOrder(); changed(); };
      box.querySelector('[data-a="alpha"]').onclick = () => { scene.layerOrder = null; scene.layerGroups = sortedGroups(); ensureCustomOrder(); changed(); };
    }
    draw();
  }
  // Créer / modifier un groupe : nom + cases à cocher des calques à y ranger.
  function openLayerGroupDialog(gid) {
    const g = gid ? layerGroups().find(x => x.id === gid) : null;
    const nameOf = id => { const x = layerGroups().find(q => q.id === id); return x ? x.name : ''; };
    const inG = new Map(sortedLayers().map(l => [l.id, !!(g && groupOf(l) === g.id)]));
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(8,11,18,.74);display:flex;align-items:center;justify-content:center;font-family:Inter,system-ui,sans-serif';
    const box = document.createElement('div');
    box.style.cssText = 'background:#161b27;border:1px solid #2a3348;border-radius:12px;max-width:480px;width:94%;padding:20px 22px;color:#e9ebf3;max-height:86vh;display:flex;flex-direction:column';
    ov.appendChild(box); document.body.appendChild(ov);
    const close = () => { if (ov.parentNode) ov.parentNode.removeChild(ov); };
    box.innerHTML = '<div style="font:700 17px Inter,sans-serif">📁 ' + (g ? 'Modifier le groupe' : 'Nouveau groupe de calques') + '</div>' +
      '<div style="color:#8892b0;font-size:12.5px;margin:4px 0 12px">Simple rangement : les calques gardent leurs réglages. L’œil, l’imprimante et le cadenas du groupe agissent sur tous ses calques d’un coup.</div>' +
      '<input id="lgName" placeholder="Nom du groupe (ex. PDF, Dessin, Mise en page…)" value="' + escHtml(g ? g.name : '') + '" style="padding:8px 10px;border-radius:7px;border:1px solid #2a3348;background:#1e2535;color:#e9ebf3;font:14px Inter,sans-serif;margin-bottom:10px">' +
      '<div style="display:flex;gap:6px;margin-bottom:6px;align-items:center"><span style="font-size:12.5px;color:#cdd3e0">Calques du groupe :</span><span style="flex:1"></span><input id="lgFilter" placeholder="Filtrer…" style="padding:4px 8px;border-radius:6px;border:1px solid #2a3348;background:#1e2535;color:#e9ebf3;font:12px Inter,sans-serif;width:130px"></div>' +
      '<div id="lgList" style="overflow:auto;border:1px solid #222a3a;border-radius:8px;flex:1;min-height:120px"></div>' +
      '<div style="display:flex;gap:8px;margin-top:14px">' + (g ? '<button data-k="del" style="padding:10px 12px;border:1px solid #5a2a2a;border-radius:8px;cursor:pointer;color:#ff8a8a;background:transparent;font:600 12.5px Inter,sans-serif">Supprimer le groupe</button>' : '') +
      '<span style="flex:1"></span><button data-k="no" style="padding:10px 14px;border:1px solid #2a3348;border-radius:8px;cursor:pointer;color:#cdd3e0;background:transparent;font:600 13px Inter,sans-serif">Annuler</button>' +
      '<button data-k="ok" style="padding:10px 18px;border:none;border-radius:8px;cursor:pointer;color:#111;font:700 13.5px Inter,sans-serif;background:#eda020">Enregistrer</button></div>';
    const list = box.querySelector('#lgList'), flt = box.querySelector('#lgFilter');
    const draw = () => {
      const q = (flt.value || '').trim().toLowerCase(); list.innerHTML = '';
      sortedLayers().filter(l => !q || l.name.toLowerCase().indexOf(q) >= 0).forEach(l => {
        const other = groupOf(l) && (!g || groupOf(l) !== g.id) ? nameOf(groupOf(l)) : '';
        const row = document.createElement('label');
        row.style.cssText = 'display:flex;align-items:center;gap:9px;padding:6px 10px;border-bottom:1px solid #222a3a;font-size:13px;cursor:pointer';
        row.innerHTML = '<input type="checkbox"' + (inG.get(l.id) ? ' checked' : '') + ' style="width:15px;height:15px;accent-color:#eda020"><span style="width:12px;height:12px;border-radius:3px;background:' + escHtml(l.color) + ';border:1px solid #2a3348"></span><span style="flex:1">' + escHtml(l.name) + '</span>' + (other ? '<span style="color:#8892b0;font-size:11.5px">dans « ' + escHtml(other) + ' »</span>' : '');
        row.querySelector('input').onchange = ev => inG.set(l.id, ev.target.checked);
        list.appendChild(row);
      });
    };
    flt.oninput = draw; draw();
    const nm = box.querySelector('#lgName'); setTimeout(() => nm.focus(), 30);
    box.querySelector('[data-k="no"]').onclick = close;
    ov.addEventListener('keydown', ev => { if (ev.key === 'Escape') close(); if (ev.key === 'Enter' && ev.target === nm) box.querySelector('[data-k="ok"]').click(); });
    box.querySelector('[data-k="ok"]').onclick = () => {
      const name = (nm.value || '').trim(); if (!name) { nm.style.borderColor = '#e5484d'; nm.focus(); return; }
      let grp = g; if (!grp) { grp = { id: 'grp-' + Date.now().toString(36), name }; layerGroups().push(grp); } else grp.name = name;
      let n = 0; scene.layers.forEach(l => { if (inG.get(l.id)) { l.group = grp.id; n++; } else if (l.group === grp.id) delete l.group; });
      close(); groupsChanged(); refreshLayers(); echo('📁 Groupe « ' + name + ' » : ' + n + ' calque(s) rangé(s).');
    };
    const del = box.querySelector('[data-k="del"]');
    if (del) del.onclick = () => {
      scene.layers.forEach(l => { if (l.group === g.id) delete l.group; });
      scene.layerGroups = layerGroups().filter(x => x.id !== g.id);
      close(); groupsChanged(); refreshLayers(); echo('📁 Groupe « ' + g.name + ' » supprimé — ses calques sont conservés (sans groupe).');
    };
  }
  // Choix explicite d'un calque : s'il y a une sélection, on déplace les objets dessus ;
  // sinon il devient le calque de travail (baseLayer).
  function pickLayer(id) {
    if (!scene.layers.some(l => l.id === id)) return;
    if (selected.length) {
      const mv = movableSel();
      pushHistory(mv.length ? mv : selected);
      // BYLAYER : en changeant de calque, le trait adopte la COULEUR et l'ÉPAISSEUR
      // du nouveau calque (on efface sa couleur/épaisseur propres). On garde la teinte
      // d'une hachure (zone remplie) pour ne pas détruire un aplat de couleur.
      mv.forEach(e => { e.layer = id; if (e.type !== 'hatch') e.color = null; e.penMm = null; e._bb = null; });
      echo(mv.length + ' objet(s) sur « ' + layerById(id).name + ' » — couleur + épaisseur du calque adoptées.'); refreshProps();
    } else { baseLayer = id; }
    currentLayer = id; $('color').value = layerById(id).color; updateSwatch('color');
    { const pen = layerById(id).penMm, penEl = $('pen'); if (penEl && pen != null && [...penEl.options].some(o => +o.value === +pen)) penEl.value = String(pen); }   // l'épaisseur suit le calque
    // Choisir un calque ferme le menu déroulant. On ferme maintenant ET à la frame
    // suivante (le clic qui a servi à choisir peut, sinon, rouvrir le menu juste après).
    renderLayerSelect(); closeLayerDropdown(); requestAnimationFrame(closeLayerDropdown); paint();
  }
  function closeLayerDropdown() { closeLayerSub(); const dd = $('ldd'); if (dd) dd.classList.remove('open'); const list = $('ldd-list'); if (list) list.style.display = 'none'; }
  const lpCollapsed = new Set();   // groupes repliés dans le panneau (affichage seulement)
  function renderLayersPanel() {
    const box = $('layers'); if (!box || box.style.display === 'none' || box.style.display === '') return;
    // mémorise la position de défilement pour ne pas « sauter » au re-rendu
    const prev = box.querySelector('.lp-list'); const scrollY = prev ? prev.scrollTop : 0;
    box.innerHTML = '<div class="lp-head"><b>Calques</b><span style="flex:1"></span>' +
      '<button id="lp-add" title="Nouveau calque">＋</button><button id="lp-close" title="Fermer">✕</button></div>' +
      '<div class="lp-tools"><button id="lp-grp">📁 Nouveau groupe de calques</button><button id="lp-mgr">⚙ Gérer les calques</button></div>';
    const list = document.createElement('div'); list.className = 'lp-list'; box.appendChild(list);
    // Groupes d'abord (en-tête repliable + œil / imprimante / cadenas du groupe), puis les calques sans groupe.
    const lpRow = (l, indent) => {
      const row = document.createElement('div'); row.className = 'lp-row' + (l.id === currentLayer ? ' cur' : '') + (indent ? ' lp-in' : '');
      row.innerHTML =
        '<button class="lp-cur" title="Définir courant">' + (l.id === currentLayer ? '●' : '○') + '</button>' +
        '<input type="color" class="lp-sw" value="' + l.color + '" title="Couleur du calque">' +
        '<span class="lp-name">' + l.name + '</span>' +
        '<button class="lp-t" data-k="visible" title="Afficher / Masquer">' + (l.visible ? '👁️' : '🙈') + '</button>' +
        '<button class="lp-t lp-ic" data-k="noPrint" ' + printStyle(!l.noPrint) + ' title="' + (l.noPrint ? 'Calque guide : NON imprimé (clic pour imprimer)' : 'Calque imprimé au PDF (clic pour en faire un guide)') + '">' + printSvg(!l.noPrint) + '</button>' +
        '<button class="lp-t lp-ic" data-k="locked" ' + lockStyle(l.locked) + ' title="' + (l.locked ? 'Verrouillé (clic pour déverrouiller)' : 'Déverrouillé (clic pour verrouiller)') + '">' + lockSvg(l.locked) + '</button>' +
        '<select class="lp-pen" title="Épaisseur du calque">' + penChoices(l.penMm != null ? l.penMm : 0.25).map(v => '<option value="' + v + '"' + (Math.abs((l.penMm != null ? l.penMm : 0.25) - v) < 1e-6 ? ' selected' : '') + '>' + String(v).replace('.', ',') + '</option>').join('') + '</select>';
      row.querySelector('.lp-cur').onclick = () => { baseLayer = l.id; syncCurrentLayer(); refreshLayers(); paint(); };
      const pen = row.querySelector('.lp-pen'); if (pen) pen.onchange = ev => { l.penMm = parseFloat(ev.target.value); refreshLayers(); paint(); };
      row.querySelectorAll('.lp-t').forEach(btn => btn.onclick = () => {
        l[btn.dataset.k] = !l[btn.dataset.k];
        selected = selected.filter(e => layPickable(e.layer));   // désélectionne ce qui devient non modifiable
        echo('Calque « ' + l.name + ' » : ' + (l.visible ? '' : 'masqué ') + (l.locked ? '🔒 verrouillé ' : '') + (l.noPrint ? '— non imprimé (guide)' : '') || 'mis à jour');
        refreshLayers(); paint();
      });
      const sw = row.querySelector('.lp-sw');
      if (sw) {
        // Couleur en DIRECT : on repeint pendant qu'on glisse dans le sélecteur,
        // et on rafraîchit la liste à la validation (sans perdre le défilement).
        sw.oninput = ev => { l.color = ev.target.value; cacheDirty = true; paint(); };
        sw.onchange = ev => {
          l.color = ev.target.value; pushRecentColor(l.color);
          // Les traits de CE calque suivent la couleur du calque (BYLAYER). C'est ce
          // qui fait que les menuiseries « blanches » reprennent la couleur choisie.
          let n = 0; scene.entities.forEach(e => { if (e.layer === l.id && e.type !== 'hatch' && e.color != null) { e.color = null; n++; } });
          cacheDirty = true; refreshLayers(); paint();
          echo('Calque « ' + l.name + ' » : couleur ' + l.color + (n ? ' (' + n + ' trait(s) alignés)' : '') + '.');
        };
      }
      return row;
    };
    sortedGroups().forEach(g => {
      const ls = groupLayers(g.id), shut = lpCollapsed.has(g.id);
      const h = document.createElement('div'); h.className = 'lp-row lp-grp';
      h.innerHTML = '<button class="lp-fold" title="Replier / déplier">' + (shut ? '▸' : '▾') + '</button><span class="lp-name"><b>📁 ' + escHtml(g.name) + '</b> <span style="color:var(--muted);font-size:11px">' + ls.length + '</span></span>' +
        layerToggleBtns('lp-t', groupState(g.id, 'visible'), groupState(g.id, 'noPrint'), groupState(g.id, 'locked')) + '<button class="lp-edit" title="Modifier le groupe (nom, calques)">✎</button>';
      h.querySelector('.lp-fold').onclick = () => { if (shut) lpCollapsed.delete(g.id); else lpCollapsed.add(g.id); renderLayersPanel(); };
      h.querySelector('.lp-name').onclick = h.querySelector('.lp-fold').onclick; h.querySelector('.lp-name').style.cursor = 'pointer';
      h.querySelectorAll('.lp-t').forEach(btn => btn.onclick = () => toggleGroup(g.id, btn.dataset.k));
      h.querySelector('.lp-edit').onclick = () => openLayerGroupDialog(g.id);
      list.appendChild(h);
      if (!shut) ls.forEach(l => list.appendChild(lpRow(l, true)));
    });
    const free = sortedLayers().filter(l => !groupOf(l));
    if (layerGroups().length && free.length) { const h = document.createElement('div'); h.className = 'lp-row lp-grp lp-free'; h.innerHTML = '<span class="lp-name" style="color:var(--muted)">Sans groupe</span>'; list.appendChild(h); }
    free.forEach(l => list.appendChild(lpRow(l, false)));
    list.scrollTop = scrollY;
    const rz = document.createElement('div'); rz.className = 'lp-resize'; rz.title = 'Redimensionner'; box.appendChild(rz);
    rz.addEventListener('mousedown', e => {
      const sx = e.clientX, sy = e.clientY, ow = box.offsetWidth, oh = box.offsetHeight;
      const mv = ev => { box.style.width = Math.max(260, ow + ev.clientX - sx) + 'px'; box.style.height = Math.max(180, oh + ev.clientY - sy) + 'px'; };
      const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); };
      document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up); e.preventDefault(); e.stopPropagation();
    });
    $('lp-add').onclick = addLayer; $('lp-close').onclick = toggleLayersPanel; $('lp-grp').onclick = () => openLayerGroupDialog(null); $('lp-mgr').onclick = openLayerManager;
  }
  // Panneau Calques DÉPLAÇABLE (comme la bibliothèque / les hachures) : on glisse l'en-tête.
  (function initLayersDrag() {
    const box = $('layers'); if (!box) return;
    box.addEventListener('mousedown', e => {
      const head = e.target.closest('.lp-head'); if (!head || !box.contains(head)) return;
      if (e.target.closest('button,input,select')) return;
      const sx = e.clientX, sy = e.clientY, ox = box.offsetLeft, oy = box.offsetTop;
      box.style.right = 'auto'; box.style.left = ox + 'px'; box.style.top = oy + 'px';
      const mv = ev => { box.style.left = Math.max(0, ox + ev.clientX - sx) + 'px'; box.style.top = Math.max(0, oy + ev.clientY - sy) + 'px'; };
      const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); };
      document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up); e.preventDefault();
    });
  })();
  function refreshLayers() { renderLayerSelect(); renderLayersPanel(); }
  function toggleLayersPanel() { const box = $('layers'); if (!box) return; const opening = box.style.display !== 'flex'; box.style.display = opening ? 'flex' : 'none'; refreshLayers(); if (opening) clampPanelToViewport(box); }
  function addLayer() {
    const id = 'calque-' + Date.now();
    scene.layers.push({ id, name: 'Calque ' + scene.layers.length, color: '#9fb0d0', penMm: 0.25, visible: true, locked: false, frozen: false });
    baseLayer = currentLayer = id; refreshLayers(); paint();
  }

  // ---------- Paramètres d'affichage (couleurs, réticule) ----------
  function loadSettings() { try { const s = JSON.parse(localStorage.getItem('qlygocad.settings') || 'null'); return Object.assign({}, SETTINGS_DEFAULTS, s || {}); } catch (e) { return Object.assign({}, SETTINGS_DEFAULTS); } }
  function saveSettings() { try { localStorage.setItem('qlygocad.settings', JSON.stringify(settings)); } catch (e) { } if (typeof scheduleLibSync === 'function') scheduleLibSync(); }
  function hx(h) { h = (h || '#000000').replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function toHex(r, g, b) { return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
  function mixHex(a, b, t) { const A = hx(a), B = hx(b); return toHex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t); }
  function theme() {
    return {
      bg: settings.bg, gridMajor: settings.grid, gridMinor: mixHex(settings.grid, settings.bg, 0.55),
      axisX: settings.axisX, axisY: settings.axisY,
      axisXLine: mixHex(settings.axisX, settings.bg, 0.62), axisYLine: mixHex(settings.axisY, settings.bg, 0.62)
    };
  }
  // ---------- Plein écran (navigateur ET appli bureau) ----------
  function isFullscreen() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function setFullscreen(on) {
    if (/iPad|iPhone|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) { const fs = $('op-fs'); if (fs) fs.checked = false; if (on) echo('📱 Sur iPad, Safari quitte le plein écran dès qu’on tape dans un champ : ouvre QLYGO depuis son icône sur l’écran d’accueil pour cacher la barre de Safari.'); return; }
    try {
      if (on) { const el = document.documentElement; (el.requestFullscreen || el.webkitRequestFullscreen || function () { }).call(el); }
      else if (isFullscreen()) { (document.exitFullscreen || document.webkitExitFullscreen || function () { }).call(document); }
    } catch (e) { echo('⚠ Plein écran indisponible ici.'); }
  }
  function toggleFullscreen() { setFullscreen(!isFullscreen()); }
  document.addEventListener('fullscreenchange', () => { const fs = $('op-fs'); if (fs) fs.checked = isFullscreen(); });
  function toggleOptions() { const box = $('options'); if (!box) return; box.style.display = box.style.display === 'block' ? 'none' : 'block'; if (box.style.display === 'block') renderOptions(); }
  function renderOptions() {
    const box = $('options'); if (!box) return;
    box.innerHTML = '<div class="lp-head"><b>⚙️ Paramètres d’affichage</b><span style="flex:1"></span>' +
      '<button id="op-reset" title="Réinitialiser (défaut QLYGO)">↺</button><button id="op-close" title="Fermer">✕</button></div>';
    const rows = [
      ['bg', 'Couleur de fond', 'color'], ['grid', 'Couleur de la grille', 'color'],
      ['axisX', 'Couleur de l’axe X', 'color'], ['axisY', 'Couleur de l’axe Y', 'color'],
      ['crosshairColor', 'Couleur du réticule (curseur)', 'color'], ['crosshairSize', 'Taille du réticule', 'size'],
      ['pickbox', 'Afficher le carré de sélection', 'bool']
    ];
    rows.forEach(([key, label, type]) => {
      const row = document.createElement('div'); row.className = 'op-row';
      let ctrl;
      if (type === 'color') ctrl = '<input type="color" data-k="' + key + '" value="' + settings[key] + '">';
      else if (type === 'size') ctrl = '<select data-k="' + key + '"><option value="small">Petit</option><option value="medium">Moyen</option><option value="large">Grand</option><option value="full">Plein écran</option></select>';
      else ctrl = '<input type="checkbox" data-k="' + key + '"' + (settings[key] ? ' checked' : '') + '>';
      row.innerHTML = '<span class="op-name">' + label + '</span>' + ctrl;
      box.appendChild(row);
    });
    // Plein écran : état live (pas un réglage enregistré — géré par le navigateur/appli).
    const fsRow = document.createElement('div'); fsRow.className = 'op-row';
    fsRow.innerHTML = '<span class="op-name">Plein écran (F11)</span><input type="checkbox" id="op-fs"' + (isFullscreen() ? ' checked' : '') + '>';
    box.appendChild(fsRow);
    const fsEl = $('op-fs'); if (fsEl) fsEl.onchange = () => setFullscreen(fsEl.checked);
    const sel = box.querySelector('select[data-k="crosshairSize"]'); if (sel) sel.value = settings.crosshairSize;
    box.querySelectorAll('[data-k]').forEach(el => {
      const k = el.dataset.k;
      const handler = () => { settings[k] = (el.type === 'checkbox') ? el.checked : el.value; saveSettings(); paint(); };
      el.addEventListener('input', handler); el.addEventListener('change', handler);
    });
    $('op-close').onclick = toggleOptions;
    $('op-reset').onclick = () => { settings = Object.assign({}, SETTINGS_DEFAULTS); saveSettings(); renderOptions(); paint(); };
  }

  // ---------- Informations client (centralisées, appliquées à TOUTES les pages) ----------
  // À terme ces infos viendront de Qlygo ; pour l'instant on les saisit ici une seule
  // fois. Le nom affiché dans le cartouche de chaque page vient de clientLabel().
  // Si tout est vide -> le cartouche affiche un nom vide.
  function loadClientInfo() {
    try { const s = JSON.parse(localStorage.getItem('qlygocad.clientInfo') || 'null'); if (s && typeof s === 'object') return { civ: s.civ || '', nom: s.nom || '', prenom: s.prenom || '' }; } catch (e) { }
    return { civ: 'Mme', nom: 'CAZEAUX', prenom: 'Nicole' };   // exemple de départ — modifiable / effaçable
  }
  let clientInfo = loadClientInfo();
  function saveClientInfo() { try { localStorage.setItem('qlygocad.clientInfo', JSON.stringify(clientInfo)); } catch (e) { } }
  // ---- Intégration QLYGO : plan CAO LIÉ À UN DOSSIER (ouvrir / enregistrer) -------------
  // Le plan de chaque dossier est stocké comme FICHIER attaché au dossier (API existante,
  // AUCUNE modif backend). Ouvrir un dossier charge SON plan ; Enregistrer le réécrit sur
  // CE dossier uniquement -> isolation par dossier, synchronisé entre tes PC.
  const DOSSIER_PLAN_FILE = 'plan-qlygocad.txt';   // JSON du plan dans un .txt (extension autorisée)
  let currentDossier = null, currentDossierPlanId = null;
  // Mode « développement » : le plan ouvert EST le plan de base (ouvert depuis l'Accueil →
  // Développement). Ctrl+S / Enregistrer proposent alors de le définir comme base.
  let editingBase = false;
  function setBaseMode(on) {
    editingBase = !!on;
    const bd = $('baseBadge'); if (bd) bd.style.display = editingBase ? '' : 'none';
    const sb = $('saveBtn'); if (sb) sb.textContent = editingBase ? '⭐ Enregistrer comme plan de base' : '💾 Enregistrer';
  }
  function saveAsBaseConfirm() {
    if (!confirm('Remplacer le PLAN DE BASE par ce plan ?\n\nIl servira de départ à tous les futurs dossiers. L’ancienne base reste disponible dans « Versions précédentes ».')) return false;
    setAsBase().then(ok => { if (ok) markClean(); }); return true;
  }

  // ── Persistance de session (CRUCIAL) ──────────────────────────────────────────
  // Le cookie jar HTTP natif (Rust/reqwest) est EN MÉMOIRE : il est vidé à chaque
  // redémarrage de l'app. Résultat sans ce mécanisme : le login « tient » tant que
  // l'app reste ouverte, mais après fermeture les appels repartent SANS cookie -> 401
  // -> QlygoCAD retombe sur la base (bug « ne marche qu'une fois »). On capture donc le
  // cookie de session à chaque réponse et on le stocke sur DISQUE (localStorage, partagé
  // entre launcher.html et poc.html car même origine Tauri), puis on le REJOUE sur chaque
  // requête. Le cookie Flask est permanent (30 j) -> la session survit aux redémarrages.
  // QlygoCAD SERVI PAR qlygo.fr (navigateur, tablette) : même origine que l'API -> URL relatives + cookies de la page
  function _qcadWeb() { return !window.__TAURI__ && /(^|\.)qlygo\.fr$/i.test(location.hostname || ''); }
  function _qcadReadCookie() {
    try { const o = JSON.parse(localStorage.getItem('qlygo.cookie') || 'null'); if (o && o.v && (Date.now() - (o.ts || 0) < 30 * 864e5)) return o.v; } catch (e) { }
    return '';
  }
  function _qcadStoreCookieFrom(headers) {
    try {
      if (!headers) return;
      const list = Array.isArray(headers) ? headers : Object.keys(headers).map(k => [k, headers[k]]);
      const got = [];
      for (const h of list) {
        if (String(h[0] || '').toLowerCase() !== 'set-cookie') continue;
        const vals = Array.isArray(h[1]) ? h[1] : [h[1]];
        for (const sc of vals) { const first = String(sc || '').split(';')[0].trim(); if (first.indexOf('=') > 0) got.push(first); }
      }
      if (!got.length) return;
      const cur = {}; _qcadReadCookie().split(';').forEach(p => { p = p.trim(); const i = p.indexOf('='); if (i > 0) cur[p.slice(0, i)] = p.slice(i + 1); });
      got.forEach(p => { const i = p.indexOf('='); cur[p.slice(0, i)] = p.slice(i + 1); });
      const merged = Object.keys(cur).map(k => k + '=' + cur[k]).join('; ');
      localStorage.setItem('qlygo.cookie', JSON.stringify({ v: merged, ts: Date.now() }));
    } catch (e) { }
  }
  function _qcadClearCookie() { try { localStorage.removeItem('qlygo.cookie'); } catch (e) { } }

  // Requête native vers qlygo.fr (contourne le CORS comme le login). Supporte GET/POST/DELETE
  // + corps binaire (upload multipart). Repli fetch navigateur hors Tauri.
  // ── Jeton anti-CSRF ───────────────────────────────────────────────────────────
  // QLYGO protege les ecritures par un « double cookie » : le serveur pose un
  // cookie « csrf_token » et attend qu'on le lui renvoie dans l'en-tete
  // X-CSRFToken sur POST/PUT/PATCH/DELETE. Cote serveur c'est encore en mode
  // OBSERVATION (rien n'est bloque), mais le jour du passage en blocage, toutes
  // les ecritures de QlygoCAD tomberaient d'un coup : enregistrement de plan,
  // suppression de fichier, envoi de bibliotheque, pending/ack.
  const _QCAD_METHODES_ECRITURE = ['POST', 'PUT', 'PATCH', 'DELETE'];
  function _qcadJetonCsrf() {
    const m = /(?:^|;\s*)csrf_token=([^;]+)/.exec(_qcadReadCookie() || '') || (_qcadWeb() ? /(?:^|;\s*)csrf_token=([^;]+)/.exec(document.cookie || '') : null);   // navigateur (qlygo.fr/qlygocad) : le cookie de la page
    return m ? decodeURIComponent(m[1]) : '';
  }
  // Tout premier appel de la vie de l'app : le bocal a cookies est vide, donc pas
  // de jeton. Un GET anodin suffit a le faire poser par le serveur.
  async function _qcadAssurerJeton() {
    if (_qcadJetonCsrf()) return;
    try { await qlygoNative('GET', '/api/me', { _sansJeton: true, keepSession: true }); } catch (e) { }
  }

  async function qlygoNative(method, path, opt) {
    opt = opt || {}; const url = (_qcadWeb() ? location.origin : 'https://qlygo.fr') + path;
    const ecrit = _QCAD_METHODES_ECRITURE.indexOf(String(method).toUpperCase()) >= 0;
    if (ecrit && !opt._sansJeton) await _qcadAssurerJeton();
    const T = window.__TAURI__;
    if (T && T.core && T.core.invoke) {
      const invoke = T.core.invoke;
      const headers = Object.keys(opt.headers || {}).map(k => [k, String(opt.headers[k])]);
      // Rejoue le cookie de session stocké -> ré-authentifie même après un redémarrage.
      const ck = _qcadReadCookie();
      if (ck && !headers.some(h => String(h[0]).toLowerCase() === 'cookie')) headers.push(['Cookie', ck]);
      if (ecrit && !headers.some(h => String(h[0]).toLowerCase() === 'x-csrftoken')) {
        const jeton = _qcadJetonCsrf();
        if (jeton) headers.push(['X-CSRFToken', jeton]);
      }
      let data = null;
      if (opt.bodyBytes) data = Array.from(opt.bodyBytes);
      else if (opt.bodyText != null) data = Array.from(new TextEncoder().encode(opt.bodyText));
      const rid = await invoke('plugin:http|fetch', { clientConfig: { method: method, url: url, headers: headers, data: data } });
      const res = await invoke('plugin:http|fetch_send', { rid: rid });
      _qcadStoreCookieFrom(res && res.headers);   // capture tout rafraîchissement de session
      let bytes = [], guard = 0;
      for (; ;) { if (++guard > 500000) break; const chunk = await invoke('plugin:http|fetch_read_body', { rid: res.rid }); const arr = new Uint8Array(chunk); if (!arr.length) break; for (let i = 0; i < arr.length - 1; i++) bytes.push(arr[i]); if (arr[arr.length - 1] === 1) break; }
      const text = new TextDecoder().decode(new Uint8Array(bytes));
      let json = null; try { json = JSON.parse(text); } catch (e) { }
      if ((res.status === 401 || res.status === 403) && !opt.keepSession) _qcadClearCookie();   // session morte -> on purge (le launcher redemandera le login) — sauf appels Drive du plan de base (keepSession)
      return { status: res.status, text: text, json: json };
    }
    const entetesRepli = Object.assign({}, opt.headers || {});
    if (ecrit && !Object.keys(entetesRepli).some(k => k.toLowerCase() === 'x-csrftoken')) {
      const jeton = _qcadJetonCsrf();
      if (jeton) entetesRepli['X-CSRFToken'] = jeton;
    }
    const r = await fetch(url, { method: method, credentials: 'include', headers: entetesRepli, body: opt.bodyBytes || opt.bodyText });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch (e) { }
    return { status: r.status, text: text, json: json };
  }
  // Construit un corps multipart/form-data (champs texte + 1 fichier). Renvoie {boundary, body:Uint8Array}.
  function buildMultipartForm(fields, file) {
    const boundary = '----qcadform' + Date.now().toString(16) + Math.random().toString(16).slice(2);
    const enc = new TextEncoder(), chunks = [];
    for (const k in fields) chunks.push(enc.encode('--' + boundary + '\r\nContent-Disposition: form-data; name="' + k + '"\r\n\r\n' + fields[k] + '\r\n'));
    chunks.push(enc.encode('--' + boundary + '\r\nContent-Disposition: form-data; name="' + file.field + '"; filename="' + file.filename + '"\r\nContent-Type: ' + (file.mime || 'text/plain') + '\r\n\r\n'));
    chunks.push(typeof file.content === 'string' ? enc.encode(file.content) : file.content);
    chunks.push(enc.encode('\r\n--' + boundary + '--\r\n'));
    let len = 0; for (const c of chunks) len += c.length;
    const out = new Uint8Array(len); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
    return { boundary: boundary, body: out };
  }
  function updateDossierBadge() {
    if (currentDossier) setDocName(dossierDocName(currentDossier));
  }
  // Nom automatique du plan d'un dossier : « NOM CLIENT - NUMERO » (sinon « Dossier NUMERO »).
  function dossierDocName(numero) {
    const c = clientLabel();
    return c ? (c + ' - ' + numero) : ('Dossier ' + numero);
  }
  function _ackDossierOpen(numero) {
    try { qlygoNative('POST', '/api/qlygocad/pending/ack', { headers: { 'Content-Type': 'application/json' }, bodyText: JSON.stringify({ numero: numero }) }); } catch (e) { }
  }
  // Écran « Ouverture du dossier… » (posé dans poc.html) : couvre l'éditeur pendant le
  // chargement d'un dossier -> on ne voit jamais « la base » avant le bon dossier.
  // msg=false le retire ; isError=true fige le spinner et propose de continuer.
  function _bootOverlay(msg, isError) {
    const el = document.getElementById('qc-dossier-boot'); if (!el) return;
    if (msg === false) { el.style.display = 'none'; return; }
    el.style.display = 'flex';
    const t = document.getElementById('qc-dossier-boot-txt'); if (t) t.textContent = msg;
    const sp = document.getElementById('qc-dossier-boot-spin'); if (sp) sp.style.display = isError ? 'none' : '';
    if (isError && !document.getElementById('qc-dossier-boot-btn')) {
      const b = document.createElement('button');
      b.id = 'qc-dossier-boot-btn'; b.textContent = 'Continuer sans le dossier';
      b.style.cssText = 'margin-top:6px;padding:10px 18px;background:#6366f1;border:none;color:#fff;cursor:pointer;font:600 13px system-ui';
      b.onclick = () => { el.style.display = 'none'; };
      el.appendChild(b);
    }
  }
  // Ouvre le dossier <numero> : charge SON plan (ou crée un plan vierge pré-rempli client).
  // ONGLETS : si le dossier est DÉJÀ ouvert -> on active simplement son onglet (on ne recharge
  // pas, on ne perd pas le travail en cours). Sinon -> nouvel onglet (sans fermer les autres).
  async function openDossierPlan(numero) {
    numero = (numero || '').trim(); if (!numero) return;
    const already = findTabByNumero(numero);
    if (already) { _bootOverlay(false); activateTab(already); _focusEditorWindow(); _ackDossierOpen(numero); return; }
    _bootOverlay('Ouverture du dossier ' + numero + '…');
    echo('⏳ Ouverture du dossier ' + numero + '…');
    try {
      const res = await qlygoNative('GET', '/api/dossiers/' + encodeURIComponent(numero) + '?leger=1');   // sans les photos du repérage (30 Mo -> quelques Ko)
      if (res.status === 401 || res.status === 403) { _bootOverlay('⚠ Accès refusé — connecte-toi à QLYGO dans le launcher, puis réessaie.', true); echo('⚠ Accès refusé — connecte-toi à QLYGO dans le launcher.'); return; }
      const data = res.json;
      if (!data || !data.prepa_data) { _bootOverlay('⚠ Dossier ' + numero + ' introuvable (ou pas de repérage).', true); echo('⚠ Dossier ' + numero + ' introuvable (ou pas de repérage).'); return; }
      // Fetch OK : on FIGE l'onglet courant (son état part dans son instantané) AVANT d'écraser
      // la scene vivante avec le nouveau dossier. Les autres dossiers ouverts restent intacts.
      _snapshotActiveTab();
      const plan = (data.fichiers || []).filter(f => (f.nom_original || '') === DOSSIER_PLAN_FILE).pop();   // la copie la PLUS RÉCENTE (liste chronologique)
      if (plan) {
        const dl = await qlygoNative('GET', '/api/dossiers/' + encodeURIComponent(numero) + '/fichiers/' + plan.id);
        // SÉCURITÉ : le dossier A un plan. S'il n'arrive pas entier (réseau, serveur), on ARRÊTE :
        // surtout pas de liaison avec le plan affiché ni avec la base, sinon un Ctrl+S écraserait
        // le vrai plan du dossier. Rien n'est relié, rien n'est écrit.
        let okPlan = false; try { const d = JSON.parse(dl.text); okPlan = dl.status === 200 && !!(d && d.ents); } catch (e) { }
        if (!okPlan) { _bootOverlay('⚠ Le plan du dossier ' + numero + ' n’a pas pu être lu (HTTP ' + dl.status + '). Rien n’a été modifié — réessaie.', true); echo('⚠ Plan du dossier ' + numero + ' illisible ou incomplet (HTTP ' + dl.status + ') : ouverture annulée, le dossier n’est pas touché.'); return; }
        currentDossierPlanId = plan.id;
        loadQcadText(dl.text, dossierDocName(numero));
        echo('✅ Plans du dossier ' + numero + ' ouverts (liés à ce dossier).');
      } else {
        // NOUVEAU dossier : COPIE FRAÎCHE de la base (gabarits DP). applyDoc reconstruit des
        // objets neufs -> la base n'est jamais partagée ni modifiée par le travail sur le dossier.
        await loadBasePlan();
        currentDossierPlanId = null;
        echo('🆕 Dossier ' + numero + ' : nouveau plan depuis la base (client pré-rempli). « Enregistrer » le liera à ce dossier.');
      }
      // LIAISON + ISOLATION : le plan appartient AU DOSSIER (fichier serveur). On coupe tout
      // lien avec le stockage navigateur (pas de currentDocId, pas de lastDoc) -> jamais de
      // contamination de la base ni d'un autre dossier.
      currentDossier = numero;
      currentDocId = null;
      try { localStorage.removeItem('qlygocad.lastDoc'); } catch (e) { }
      applyDossierInfo(data);               // client/emprise = source de vérité = le dossier en ligne
      setDocName(dossierDocName(numero));   // « NOM CLIENT - NUMERO » (plus « QLYGO_CAD (base) »)
      // Titre de la FENÊTRE (barre des tâches) : « QlygoCAD — NOM - N° », comme demandé.
      try { const _w = window.__TAURI__ && window.__TAURI__.window && window.__TAURI__.window.getCurrentWindow(); if (_w && _w.setTitle) _w.setTitle('QlygoCAD — ' + dossierDocName(numero)); } catch (e) { }
      markClean();
      _registerActiveAsTab(numero, dossierDocName(numero), currentDossierPlanId);   // NOUVEL ONGLET actif
      // ACK : prévient QLYGO que CE dossier est bien ouvert -> la jauge du bouton « Ouvrir dans
      // QlygoCAD » peut atteindre 100 %, quel que soit le chemin d'ouverture (relais, ?dossier…).
      _ackDossierOpen(numero);
      _bootOverlay(false);   // le dossier est prêt -> l'éditeur apparaît directement dessus
    } catch (e) { _bootOverlay('⚠ Ouverture impossible : ' + (e && e.message || e) + ' — connecté à QLYGO ?', true); echo('⚠ Ouverture impossible : ' + (e && e.message || e) + ' — connecté à QLYGO ?'); }
  }
  // ============ ONGLETS MULTI-DOSSIERS (façon AutoCAD) ============
  // Un onglet par dossier ouvert. L'onglet ACTIF a son état VIVANT dans scene/pages/clientInfo ;
  // les onglets inactifs gardent un instantané sérialisé (.doc). Étoile ★ = modifs non enregistrées.
  let openTabs = [];
  let activeTab = null;
  let _tabSeq = 1;
  function _refreshAfterDocLoad() {
    renderLayerSelect(); renderPageTabs(); hideHome(); activePage = 'model';
    setTool('select'); resize(); fitContent(); updateMenuBtn();
  }
  function _snapshotActiveTab() {
    if (!activeTab) return;
    activeTab.doc = serializeScene();
    activeTab.numero = currentDossier;
    activeTab.planId = currentDossierPlanId;
    activeTab.dirty = isDirty();
  }
  function _registerActiveAsTab(numero, label, planId) {
    const tab = { key: 'tab' + (_tabSeq++), numero: numero, label: label, planId: planId || null, dirty: false, doc: null };
    openTabs.push(tab); activeTab = tab; renderDossierTabs(); setBaseMode(false);   // un dossier ouvert n'est jamais le plan de base
    setTimeout(() => { if (activeTab === tab) noteRecentDossier(numero, label, true); }, 400);   // -> « Dossiers récents » de l'accueil
    return tab;
  }
  function findTabByNumero(numero) { return openTabs.find(t => t.numero === numero); }
  function activateTab(tab) {
    if (!tab) return;
    if (tab === activeTab) { renderDossierTabs(); return; }
    _snapshotActiveTab();              // fige l'onglet qu'on quitte
    activeTab = tab;
    if (tab.doc) applyDoc(tab.doc);    // restaure l'instantané dans la scene vivante
    currentDossier = tab.numero;
    currentDossierPlanId = tab.planId;
    dirtySinceSave = !!tab.dirty;      // restaure l'état « modifié »
    setDocName(tab.label);
    tab.doc = null;                    // actif -> vit dans la scene
    _refreshAfterDocLoad();
    renderDossierTabs();
    echo('📑 Dossier « ' + tab.label + ' » activé.');
  }
  function updateActiveTabStar() {
    if (!activeTab) return;
    const d = isDirty();
    if (activeTab.dirty === d) return;   // pas de changement -> pas de re-render (appelé souvent)
    activeTab.dirty = d;
    renderDossierTabs();
  }
  function renderDossierTabs() {
    const bar = document.getElementById('dtabs'); if (!bar) return;
    bar.innerHTML = '';
    for (const tab of openTabs) {
      const el = document.createElement('div');
      el.className = 'dtab' + (tab === activeTab ? ' active' : '');
      el.title = tab.label;
      const isD = (tab === activeTab) ? isDirty() : tab.dirty;
      const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = tab.label; el.appendChild(nm);
      if (isD) { const st = document.createElement('span'); st.className = 'star'; st.textContent = '★'; st.title = 'Modifications non enregistrées'; el.appendChild(st); }
      const x = document.createElement('button'); x.className = 'x'; x.textContent = '✕'; x.title = 'Fermer ce dossier';
      x.onclick = (ev) => { ev.stopPropagation(); closeDossierTab(tab); };
      el.appendChild(x);
      el.onclick = () => activateTab(tab);
      bar.appendChild(el);
    }
  }
  function closeDossierTab(tab) {
    if (!tab) return;
    const isActive = (tab === activeTab);
    const isD = isActive ? isDirty() : tab.dirty;
    const finish = () => {
      const i = openTabs.indexOf(tab); if (i < 0) return;
      openTabs.splice(i, 1);
      if (isActive) {
        activeTab = null;
        const next = openTabs[Math.min(i, openTabs.length - 1)];
        if (next) {
          activeTab = next;
          if (next.doc) applyDoc(next.doc);
          currentDossier = next.numero; currentDossierPlanId = next.planId; dirtySinceSave = !!next.dirty;
          setDocName(next.label); next.doc = null; _refreshAfterDocLoad();
          echo('📑 Dossier « ' + next.label + ' » activé.');
        } else {
          // plus aucun dossier ouvert -> on revient au plan de base.
          currentDossier = null; currentDossierPlanId = null;
          try { localStorage.removeItem('qlygocad.lastDoc'); } catch (e) { }
          loadBasePlan().catch(() => { });
        }
      }
      renderDossierTabs();
    };
    if (!isD) { finish(); return; }
    if (!isActive) activateTab(tab);   // on l'affiche pour que l'utilisateur voie ce qu'il ferme
    showCloseConfirm(async (action) => {
      if (action === 'cancel') return;
      if (action === 'save') { const ok = await saveAnyway(); if (ok === false) return; }
      finish();
    });
  }
  // Enregistre le plan courant DANS son dossier (remplace l'ancien fichier plan).
  async function saveDossierPlan() {
    if (!currentDossier) { echo('Ce plan n’est lié à aucun dossier. Fichier → « Importer un dossier QLYGO » d’abord.'); return false; }
    echo('⏳ Enregistrement dans le dossier ' + currentDossier + '…');
    try {
      const content = JSON.stringify(serializeScene());
      // SÉCURITÉ : on ENVOIE d'abord la nouvelle version ; l'ancienne n'est supprimée qu'APRÈS
      // confirmation du serveur. Avant : suppression PUIS envoi -> si l'envoi échouait (réseau,
      // plan lourd…), le dossier se retrouvait SANS plan (travail perdu).
      const mp = buildMultipartForm({ type: 'entrant', description: 'Plans QlygoCAD — ne pas supprimer' },
        { field: 'fichier', filename: DOSSIER_PLAN_FILE, content: content, mime: 'text/plain' });
      const res = await qlygoNative('POST', '/api/dossiers/' + encodeURIComponent(currentDossier) + '/fichiers',
        { headers: { 'Content-Type': 'multipart/form-data; boundary=' + mp.boundary }, bodyBytes: mp.body });
      if (res.json && res.json.succes) {
        currentDossierPlanId = res.json.id; if (activeTab) activeTab.planId = currentDossierPlanId; markClean();
        // Nouvelle version confirmée -> on retire TOUTES les anciennes copies du plan (y compris
        // d'éventuels doublons laissés par un ancien enregistrement interrompu).
        try {
          const lst = await qlygoNative('GET', '/api/dossiers/' + encodeURIComponent(currentDossier) + '?leger=1');
          const olds = ((lst.json && lst.json.fichiers) || []).filter(f => (f.nom_original || '') === DOSSIER_PLAN_FILE && f.id !== currentDossierPlanId);
          for (const f of olds) { try { await qlygoNative('DELETE', '/api/dossiers/' + encodeURIComponent(currentDossier) + '/fichiers/' + f.id); } catch (e) { } }
        } catch (e) { }
        noteRecentDossier(currentDossier, activeTab ? activeTab.label : currentDossier, true);   // date + miniature à jour
        // DOUBLE ENREGISTREMENT : si une copie locale .qcad a déjà été choisie, on la met à
        // jour silencieusement -> le plan est à la fois SUR LE SERVEUR (source de vérité,
        // rouvrable partout) ET sur le disque (sauvegarde perso récupérable hors ligne).
        let msg = '✅ Plans enregistrés dans le dossier ' + currentDossier + ' (serveur QLYGO).';
        if (diskHandle) { if (await backupToDiskSilent()) msg += ' Copie locale « ' + diskHandle.name + ' » mise à jour.'; }
        else msg += ' (Fichier → « Enregistrer sur le disque » pour garder aussi une copie .qcad en local.)';
        echo(msg); return true;
      }
      echo('⚠ Enregistrement refusé : ' + ((res.json && res.json.erreur) || ('HTTP ' + res.status))); return false;
    } catch (e) { echo('⚠ Enregistrement impossible : ' + (e && e.message || e)); return false; }
  }
  // Applique les infos CLIENT d'un dossier QLYGO au cartouche (nom + emprise au sol).
  // data = réponse /api/dossiers/<n> ; les champs client sont dans data.prepa_data.dossier.
  function applyDossierInfo(data) {
    const pd = (data && data.prepa_data) || {};
    const drp = pd.dossier || {};
    const societe = drp.client_type === 'societe';
    clientInfo = {
      civ: societe ? '' : (drp.intitule || ''),
      nom: societe ? (drp.raison_sociale || '') : (drp.nom || ''),
      prenom: societe ? '' : (drp.prenom || '')
    };
    saveClientInfo();
    // Emprise au sol -> cartouche DP (avant / créée / après = avant+créée si chiffré).
    const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : null; };
    const ea = drp.emprise_avant, ec = drp.emprise_creee, na = num(ea), nc = num(ec);
    const ap = (na != null && nc != null) ? (na + nc) : null;
    // Couleur de MARQUE de la société du dossier (#RRGGBB) -> teinte les bandeaux de
    // mise en page (bandColor, cf. engine/layouts.js). Reportée à chaque ouverture :
    // une société « rose » obtient des bandes roses automatiquement.
    const coulSoc = (typeof data.societe_couleur === 'string' && /^#?[0-9a-fA-F]{6}$/.test(data.societe_couleur.trim()))
      ? (data.societe_couleur.trim().charAt(0) === '#' ? data.societe_couleur.trim() : '#' + data.societe_couleur.trim())
      : null;
    for (const p of pages) {
      if (!p.template) continue;
      p.layoutData = p.layoutData || {};
      if (ea != null && ea !== '') p.layoutData.empAvant = String(ea);
      if (ec != null && ec !== '') p.layoutData.empCreee = String(ec);
      if (ap != null) p.layoutData.empApres = String(ap);
      if (coulSoc) p.layoutData.bandColor = coulSoc;
    }
    // [QlygoCAD] TEINTE de l'enduit de la page Renseignements (ite_teinte1 + fournisseur) -> Création de plans / Vue 3D
    pgDosTeinte = { code: String(drp.ite_teinte1 || drp.teinte1 || '').trim(), four: String(drp.ite_fournisseur || 'STO').trim().toUpperCase() };
    if (scene.plansGen) pgTeinteSync();
    // [QlygoCAD] nom de la voie du chantier -> texte « VOIRIE » du plan masse (sans le numéro)
    try { const rue = streetFromDossier(drp); if (rue) { scene.rue = rue; applyStreetName(true); } } catch (e) { }
    // [QlygoCAD] cadastre automatique (IGN) sur un NOUVEAU plan (créé depuis la base), une seule fois
    try { lastDossierDrp = drp; try { pgDepSync(); } catch (e) { } if (!currentDossierPlanId && !scene.cadastre) setTimeout(() => loadCadastre(drp, true), 300); } catch (e) { }
    markSceneDirty();
    if (activePage !== 'model') paintPage(); else paint();
    return clientLabel();
  }
  function importDossierDialog() {
    const numero = (prompt('Numéro de dossier QLYGO (ex. CL0109348) :', currentDossier || '') || '').trim();
    if (!numero) return;
    openDossierPlan(numero);
  }
  // ---------- NOM DE RUE sur le plan masse ----------
  // Le texte « VOIRIE » du plan est remplacé par le nom de la voie du chantier (« RUE DES FLEURS »),
  // SANS le numéro. Source : la fiche de renseignement du dossier QLYGO (ou saisie dans 👤 Client).
  // Le texte d'origine est gardé (e.voirieOrig) : vider la rue le remet.
  function cleanStreet(v) { return String(v || '').replace(/^\s*\d+\s*(bis|ter|quater|[a-d])?\b\s*,?\s*/i, '').replace(/\s+/g, ' ').trim(); }
  function streetFromDossier(drp) { if (!drp) return ''; const same = drp.chantier_identique === undefined ? !drp.chantier_voie : !!drp.chantier_identique; return cleanStreet(same ? drp.adresse_voie : (drp.chantier_voie || drp.adresse_voie)); }
  function applyStreetName(quiet) {
    const rue = cleanStreet(scene.rue); let n = 0;
    for (const e of scene.entities) {
      if (e.type !== 'text') continue;
      const isV = e.voirie || /^\s*voirie\s*$/i.test(e.text || '');
      if (!isV) continue;
      if (!e.voirie) { e.voirie = true; e.voirieOrig = e.text; }
      const orig = e.voirieOrig || 'VOIRIE', up = orig === orig.toUpperCase();
      const want = rue ? (up ? rue.toLocaleUpperCase('fr-FR') : rue) : orig;
      if (e.text !== want) { e.text = want; e._bb = null; n++; }
    }
    if (n) { markSceneDirty(); if (!quiet) echo('🛣 « ' + (rue || 'VOIRIE') + ' » écrit sur le plan masse (' + n + ' texte(s) « VOIRIE »).'); if (activePage !== 'model') paintPage(); else paint(); }
    return n;
  }
  // Petite fenêtre de saisie QlygoCAD (remplace la boîte native « tauri.localhost indique »).
  function qcPrompt(title, value, placeholder, cb) {
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(8,11,18,.6);display:flex;align-items:center;justify-content:center;font-family:Inter,system-ui,sans-serif';
    ov.innerHTML = '<div style="background:#161b27;border:1px solid #eda020;border-radius:12px;width:min(440px,92vw);padding:18px 20px;color:#e9ebf3;box-shadow:0 20px 60px rgba(0,0,0,.6)">' +
      '<div style="font:700 15px Inter,sans-serif;margin-bottom:10px">' + escHtml(title) + '</div>' +
      '<input type="text" style="width:100%;box-sizing:border-box;padding:9px 11px;border-radius:8px;border:1px solid #2a3348;background:#1e2535;color:#e9ebf3;font:14px Inter,sans-serif" placeholder="' + escAttr(placeholder || '') + '" value="' + escAttr(value || '') + '">' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px"><button data-a="no" style="padding:8px 14px;border:1px solid #2a3348;border-radius:8px;background:transparent;color:#cdd3e0;cursor:pointer;font:600 13px Inter,sans-serif">Annuler</button>' +
      '<button data-a="ok" style="padding:8px 18px;border:none;border-radius:8px;background:#eda020;color:#111;cursor:pointer;font:700 13px Inter,sans-serif">OK</button></div></div>';
    document.body.appendChild(ov);
    const inp = ov.querySelector('input'), close = () => { ov.remove(); cv.focus(); };
    const ok = () => { const v = inp.value; close(); cb(v); };
    ov.querySelector('[data-a="ok"]').onclick = ok; ov.querySelector('[data-a="no"]').onclick = close;
    inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') ok(); else if (ev.key === 'Escape') close(); });
    setTimeout(() => { inp.focus(); inp.select(); }, 20);
  }
  function askStreet(then) {
    qcPrompt('Nom de la rue pour le plan masse (sans numéro)', scene.rue || '', 'Rue des Fleurs', v => {
      scene.rue = cleanStreet(v); dirtySinceSave = true; if (scene.rue && then) then(scene.rue);
    });
  }
  // VOIRIE : le texte de la rue (en majuscules) suit le curseur -> un clic le pose (comme un collage).
  function placeStreetText() {
    const go = rue => {
      const tmp = { layers: scene.layers, entities: [] };
      const t = G.addText(tmp, 0, 0, rue.toLocaleUpperCase('fr-FR'), { hMm: currentTextH, color: null, layer: ensureLayer('TEXTE', '#09357a'), angleDeg: 0, font: textFont(), align: 'center', valign: 'middle' });
      t.voirie = true; t.voirieOrig = 'VOIRIE';
      pasteOp = { ents: [t], base: { x: 0, y: 0 }, layers: {}, voirie: true }; selected = []; if (tool !== 'select') setTool('select');
      echo('🛣 « ' + t.text + ' » : approche-le d’un TRAIT (la route) -> il s’aligne dessus, juste à côté ; clic = poser. Loin de tout trait : posé à l’horizontale. Échap = annuler.');
      cursor = compute(lastScreen.x, lastScreen.y); updatePasteGhost(); paintOverlay();
    };
    if (scene.rue) go(scene.rue); else askStreet(go);
  }
  function clientLabel() {
    return [clientInfo.civ, clientInfo.nom, clientInfo.prenom].map(s => (s || '').trim()).filter(Boolean).join(' ');
  }
  function toggleClient() { const box = $('client'); if (!box) return; const opn = box.style.display !== 'block'; box.style.display = opn ? 'block' : 'none'; if (opn) { const o = $('options'); if (o) o.style.display = 'none'; renderClient(); } }
  function renderClient() {
    const box = $('client'); if (!box) return;
    box.innerHTML = '<div class="lp-head"><b>👤 Informations client</b><span style="flex:1"></span>' +
      '<button id="cl-clear" title="Tout vider">↺</button><button id="cl-close" title="Fermer">✕</button></div>';
    const civ = document.createElement('div'); civ.className = 'op-row';
    civ.innerHTML = '<span class="op-name">Genre</span><select data-k="civ">' +
      ['', 'Mme', 'M.', 'Mme et M.'].map(v => '<option value="' + v + '"' + (clientInfo.civ === v ? ' selected' : '') + '>' + (v || '—') + '</option>').join('') + '</select>';
    box.appendChild(civ);
    const nom = document.createElement('div'); nom.className = 'op-row';
    nom.innerHTML = '<span class="op-name">Nom</span><input type="text" data-k="nom" value="' + escAttr(clientInfo.nom) + '" placeholder="CAZEAUX">';
    box.appendChild(nom);
    const prenom = document.createElement('div'); prenom.className = 'op-row';
    prenom.innerHTML = '<span class="op-name">Prénom</span><input type="text" data-k="prenom" value="' + escAttr(clientInfo.prenom) + '" placeholder="Nicole">';
    box.appendChild(prenom);
    const rue = document.createElement('div'); rue.className = 'op-row';
    rue.innerHTML = '<span class="op-name">Rue (plan masse)</span><input type="text" id="cl-rue" value="' + escAttr(scene.rue || '') + '" placeholder="Rue des Fleurs (sans numéro)">';
    box.appendChild(rue);
    const ri = rue.querySelector('input'); ri.addEventListener('change', () => { scene.rue = cleanStreet(ri.value); ri.value = scene.rue; dirtySinceSave = true; applyStreetName(); });
    const note = document.createElement('div'); note.className = 'cl-note';
    note.textContent = 'Aperçu cartouche : « ' + (clientLabel() || '(vide)') + ' ». Appliqué automatiquement à toutes les pages (DP2/DP3/DP4).';
    box.appendChild(note);
    box.querySelectorAll('[data-k]').forEach(el => {
      const k = el.dataset.k;
      const handler = () => { clientInfo[k] = el.value; saveClientInfo(); note.textContent = 'Aperçu cartouche : « ' + (clientLabel() || '(vide)') + ' ». Appliqué automatiquement à toutes les pages (DP2/DP3/DP4).'; if (activePage !== 'model') paintPage(); };
      el.addEventListener('input', handler); el.addEventListener('change', handler);
    });
    $('cl-close').onclick = toggleClient;
    $('cl-clear').onclick = () => { clientInfo = { civ: '', nom: '', prenom: '' }; saveClientInfo(); renderClient(); if (activePage !== 'model') paintPage(); };
  }
  function escAttr(s) { return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }

  // ---------- Propriétés par objet (couleur, épaisseur, type de trait, calque) ----------
  function toggleProps() { const b = $('props'); if (!b) return; b.style.display = b.style.display === 'block' ? 'none' : 'block'; renderProps(); }
  function refreshProps() { const b = $('props'); if (b && b.style.display === 'block') renderProps(); }
  function renderProps() {
    const b = $('props'); if (!b || b.style.display !== 'block') return;
    b.innerHTML = '<div class="lp-head"><b>📝 Propriétés</b><span style="flex:1"></span><button id="pr-close" title="Fermer">✕</button></div>';
    if (!selected.length) {
      const d = document.createElement('div'); d.className = 'op-row'; d.innerHTML = '<span class="op-name">Sélectionne un ou plusieurs objets pour les retravailler…</span>';
      b.appendChild(d); $('pr-close').onclick = toggleProps; return;
    }
    const e0 = selected[0];
    const info = document.createElement('div'); info.className = 'op-row'; info.innerHTML = '<span class="op-name" style="color:var(--primary)">' + selected.length + ' objet(s) sélectionné(s)</span>';
    b.appendChild(info);
    const isDim = e0.type === 'dim', isText = e0.type === 'text', isHatch = e0.type === 'hatch';
    const numKeys = { penMm: 1, textMm: 1, hMm: 1, angleDeg: 1, dec: 1 };
    const rows = [
      ['layer', 'Calque', '<select data-pk="layer">' + scene.layers.map(l => '<option value="' + l.id + '"' + (l.id === e0.layer ? ' selected' : '') + '>' + l.name + '</option>').join('') + '</select>'],
      ['color', 'Couleur' + (e0.color == null ? ' (du calque)' : ''), '<input type="color" data-pk="color" value="' + (e0.color || layerById(e0.layer).color || (isDim ? '#b9375e' : '#1b2b4b')) + '">'],
      ['noPrint', 'Impression', '<select data-pk="noPrint"><option value="0"' + (!e0.noPrint ? ' selected' : '') + '>🖨 Imprimé</option><option value="1"' + (e0.noPrint ? ' selected' : '') + '>🚫 Guide (non imprimé)</option></select>']
    ];
    if (!isDim && !isText && !isHatch) {
      const effPen = e0.penMm != null ? e0.penMm : (layerById(e0.layer).penMm != null ? layerById(e0.layer).penMm : 0.25);
      rows.push(['penMm', 'Épaisseur' + (e0.penMm == null ? ' (du calque)' : ''), '<select data-pk="penMm">' + penChoices(effPen).map(v => '<option value="' + v + '"' + (Math.abs(effPen - v) < 1e-6 ? ' selected' : '') + '>' + String(v).replace('.', ',') + ' mm</option>').join('') + '</select>']);
      rows.push(['dash', 'Type de trait', '<select data-pk="dash">' + [['solid', '——— continu'], ['dashed', '– – – tirets'], ['dotted', '· · · · pointillés'], ['dashdot', '–·–·– mixte']].map(a => '<option value="' + a[0] + '"' + (((e0.dash || 'solid') === a[0]) ? ' selected' : '') + '>' + a[1] + '</option>').join('') + '</select>']);
    }
    if (isDim) {
      rows.push(['arrow', 'Extrémités', '<select data-pk="arrow"><option value="arrow"' + (((e0.arrow || 'arrow') === 'arrow') ? ' selected' : '') + '>➤ flèches</option><option value="tick"' + (e0.arrow === 'tick' ? ' selected' : '') + '>╱ obliques</option></select>']);
      // Hauteur : Auto = s'adapte à la longueur mesurée ; sinon hauteur forcée (m réels).
      const dimHv = (e0.hMm == null) ? 'auto' : String(e0.hMm);
      const hOpts = [['auto', 'Auto (selon la taille)'], ['100', '0,10 m'], ['250', '0,25 m'], ['500', '0,50 m'], ['1000', '1,00 m']];
      rows.push(['dimH', 'Hauteur du texte', '<select data-pk="dimH">' + hOpts.map(o => '<option value="' + o[0] + '"' + (o[0] === dimHv ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>']);
      rows.push(['dec', 'Décimales', '<select data-pk="dec">' + [0, 1, 2, 3].map(v => '<option value="' + v + '"' + (((e0.dec != null ? e0.dec : 2) === v) ? ' selected' : '') + '>' + v + '</option>').join('') + '</select>']);
      // Position de la valeur : SUR la ligne (centrée, dans un trou) ou au-dessus.
      const tp = (e0.textPos === 'above') ? 'above' : 'inline';
      rows.push(['textPos', 'Valeur', '<select data-pk="textPos"><option value="inline"' + (tp === 'inline' ? ' selected' : '') + '>centrée sur la ligne</option><option value="above"' + (tp === 'above' ? ' selected' : '') + '>au-dessus</option></select>']);
      // Lignes d'attache : les deux / une seule / aucune (traits reliant la cote au trait mesuré).
      const extV = (e0.extA === false && e0.extB === false) ? 'none' : (e0.extA === false ? 'b' : (e0.extB === false ? 'a' : 'both'));
      rows.push(['extSides', 'Lignes d’attache', '<select data-pk="extSides">' + [['both', 'les deux'], ['a', 'gauche seule'], ['b', 'droite seule'], ['none', 'aucune']].map(o => '<option value="' + o[0] + '"' + (o[0] === extV ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>']);
      // Dépassement des lignes d'attache au-delà de la ligne de cote.
      const ebV = (e0.extBeyondMm == null) ? 'auto' : String(e0.extBeyondMm);
      rows.push(['extBeyond', 'Dépassement', '<select data-pk="extBeyond">' + [['auto', 'auto'], ['0', 'aucun'], ['100', '0,10 m'], ['200', '0,20 m'], ['500', '0,50 m']].map(o => '<option value="' + o[0] + '"' + (o[0] === ebV ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>']);
      // Valeur exacte : vide = mesure automatique ; sinon valeur forcée (en mètres).
      const vcur = (e0.valMm != null) ? String(e0.valMm / 1000).replace('.', ',') : '';
      rows.push(['valMm', 'Valeur exacte (m)', '<input type="text" data-pk="valMm" value="' + vcur + '" placeholder="auto : ' + fmtM(G.dimValue(e0)) + '" style="width:92px">']);
    }
    if (isText) {
      rows.push(['text', 'Contenu', '<input type="text" data-pk="text" value="' + escHtml(e0.text || '') + '" style="width:150px">']);
      rows.push(['hMm', 'Hauteur', '<select data-pk="hMm">' + [300, 500, 800, 1000, 2000].map(v => '<option value="' + v + '"' + (Math.abs((e0.hMm || 800) - v) < 1e-6 ? ' selected' : '') + '>' + (v / 1000).toFixed(2).replace('.', ',') + ' m</option>').join('') + '</select>']);
      const fonts = [['system-ui,Segoe UI,sans-serif', 'Standard'], ['Arial,Helvetica,sans-serif', 'Arial'], ["'Times New Roman',Georgia,serif", 'Times'], ["'Courier New',monospace", 'Courier'], ['Georgia,serif', 'Georgia'], ["'Trebuchet MS',sans-serif", 'Trebuchet']];
      rows.push(['font', 'Police', '<select data-pk="font">' + fonts.map(f => '<option value="' + escHtml(f[0]) + '"' + (((e0.font || fonts[0][0]) === f[0]) ? ' selected' : '') + '>' + f[1] + '</option>').join('') + '</select>']);
      rows.push(['align', 'Aligner H', '<select data-pk="align">' + [['left', '⬅ Gauche'], ['center', '⬌ Centré'], ['right', '➡ Droite']].map(a => '<option value="' + a[0] + '"' + (((e0.align || 'left') === a[0]) ? ' selected' : '') + '>' + a[1] + '</option>').join('') + '</select>']);
      rows.push(['valign', 'Aligner V', '<select data-pk="valign">' + [['top', '⬆ Haut'], ['middle', '⬍ Milieu'], ['bottom', '⬇ Bas']].map(a => '<option value="' + a[0] + '"' + (((e0.valign || 'top') === a[0]) ? ' selected' : '') + '>' + a[1] + '</option>').join('') + '</select>']);
      rows.push(['angleDeg', 'Angle (°)', '<input type="number" data-pk="angleDeg" value="' + (e0.angleDeg || 0) + '" step="5" style="width:72px">']);
    }
    rows.forEach(r => { const d = document.createElement('div'); d.className = 'op-row'; d.innerHTML = '<span class="op-name">' + r[1] + '</span>' + r[2]; b.appendChild(d); });
    // --- Zone liée (mise en page) : relier un rectangle Objet à une case DP ---
    const canLink = !!e0.mepTarget || e0.layer === MEP_LAYER_ID || (e0.closed && (e0.type === 'polyline' || e0.type === 'rect') && e0.points && e0.points.length === 4);
    if (selected.length === 1 && canLink) {
      const cur = e0.mepTarget ? [e0.mepTarget.template, e0.mepTarget.scale, e0.mepTarget.facade || '', e0.mepTarget.win].join('|') : '';
      const opts = mepSlotOptions();
      const html = '<select data-mep="1"><option value="">— non reliée —</option>' + opts.map(o => '<option value="' + o.key + '"' + (o.key === cur ? ' selected' : '') + '>' + o.label + '</option>').join('') + '</select>';
      const d = document.createElement('div'); d.className = 'op-row'; d.innerHTML = '<span class="op-name">🔗 Reliée à la case</span>' + html; b.appendChild(d);
      d.querySelector('[data-mep]').addEventListener('change', ev => {
        const v = ev.target.value; pushHistory([e0]);
        if (!v) { delete e0.mepTarget; echo('Rectangle détaché (plus relié à une case).'); }
        else { const [t, sc, fac, win] = v.split('|'); e0.mepTarget = { template: t, scale: +sc, facade: fac, win: +win }; e0.layer = ensureMepLayer(); e0.color = null; e0.penMm = null; echo('🔗 Rectangle relié à ' + slotLabel(t, +sc, fac, +win) + '.'); }
        e0._bb = null; markSceneDirty(); refreshLayers(); renderProps(); paint();
      });
    }
    b.querySelectorAll('[data-pk]').forEach(el => el.addEventListener('change', () => {
      const k = el.dataset.pk; let v = el.value; if (numKeys[k]) v = parseFloat(v);
      pushHistory(selected);
      selected.forEach(e => {
        if (k === 'dash') { if (v === 'solid') delete e.dash; else e.dash = v; }
        else if (k === 'arrow') { if (v === 'arrow') delete e.arrow; else e.arrow = v; }
        else if (k === 'layer') { e.layer = v; if (e.type !== 'hatch') e.color = null; e.penMm = null; }  // BYLAYER : couleur+épaisseur du calque
        else if (k === 'noPrint') { if (v === '1') e.noPrint = true; else delete e.noPrint; }
        else if (k === 'dimH') { if (el.value === 'auto') delete e.hMm; else e.hMm = parseFloat(el.value); }   // cote : hauteur auto ou forcée
        else if (k === 'valMm') { const s = String(el.value).trim().replace(',', '.'); if (s === '') delete e.valMm; else { const n = parseFloat(s); if (isFinite(n)) e.valMm = Math.round(n * 1000); } }   // cote : valeur exacte forcée
        else if (k === 'textPos') { if (el.value === 'above') e.textPos = 'above'; else delete e.textPos; }   // cote : valeur sur la ligne / au-dessus
        else if (k === 'extSides') { const vv = el.value; if (vv === 'both') { delete e.extA; delete e.extB; } else if (vv === 'a') { delete e.extA; e.extB = false; } else if (vv === 'b') { e.extA = false; delete e.extB; } else { e.extA = false; e.extB = false; } }   // cote : lignes d'attache par côté
        else if (k === 'extBeyond') { if (el.value === 'auto') delete e.extBeyondMm; else e.extBeyondMm = parseFloat(el.value); }   // cote : dépassement des lignes d'attache
        else e[k] = v;
        e._bb = null;
      });
      echo('Propriétés appliquées à ' + selected.length + ' objet(s).'); renderProps(); if (k === 'layer' || k === 'color') { refreshLayers(); syncCurrentLayer(); } paint();
    }));
    $('pr-close').onclick = toggleProps;
  }

  // ---------- utilitaires ----------
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function angleDeg(a, b) { return (Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI + 360) % 360; }
  function sideOf(pt, seg) { const dx = seg.b.x - seg.a.x, dy = seg.b.y - seg.a.y; return ((pt.x - seg.a.x) * -dy + (pt.y - seg.a.y) * dx) >= 0 ? 1 : -1; }
  function frType(t) { return { end: 'extrémité', mid: 'milieu', center: 'centre', quadrant: 'quadrant', inter: 'intersection', perp: 'perpendic.', near: 'proche de', grid: 'grille' }[t] || t; }

  // ---------- Pages / Présentations (Objet -> DP02, DP04…) ----------
  // Couleur FIDÈLE sur papier blanc : une couleur grisâtre ou très claire (le « crayon
  // de bois gommé ») devient un noir net ; une couleur bien saturée (rouge terrain,
  // bleu, vert…) est conservée telle quelle. -> traits bien visibles, couleurs justes.
  function mapColor(hex) {
    if (!hex) return '#111111';
    const c = hx(hex); const max = Math.max(c[0], c[1], c[2]), min = Math.min(c[0], c[1], c[2]);
    const lum = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
    const sat = max === 0 ? 0 : (max - min) / max;
    return (sat < 0.28 || lum > 0.85) ? '#111111' : hex;
  }
  // Aplat repris d'AutoCAD en couleur explicite (trueFill) : couleur conservée telle quelle.
  function fillCol(e, lc) { return (e.trueFill && e.color) ? e.color : mapColor(e.color || lc(e.layer)); }
  function paperMm(page) { const pp = U.PAPER[page.paper] || U.PAPER.A4; return page.orientation === 'landscape' ? { w: pp.h, h: pp.w } : { w: pp.w, h: pp.h }; }
  function pageLayout(page) {
    const paper = paperMm(page), margin = 10, pad = 46;
    // zoom (molette) + décalage (pan) de la FEUILLE à l'écran -> on peut zoomer pour
    // placer précisément les plans dans les cases, tout en gardant l'échelle 1:xxx.
    const fitPpm = Math.min((view.canvasW - 2 * pad) / paper.w, (view.canvasH - 2 * pad) / paper.h);
    const ppmPaper = fitPpm * (page._z || 1);
    const sheetW = paper.w * ppmPaper, sheetH = paper.h * ppmPaper;
    const Sx0 = (view.canvasW - sheetW) / 2 + (page._ox || 0), Sy0 = (view.canvasH - sheetH) / 2 + (page._oy || 0), Sy1 = Sy0 + sheetH;
    const ppm = ppmPaper / page.scaleDenom;
    const panX = page.offX - (Sx0 + margin * ppmPaper) / ppm;
    const panY = page.offY + (Sy1 - margin * ppmPaper - view.canvasH) / ppm;
    const pageView = { pxPerMm: ppm, panXmm: panX, panYmm: panY, canvasW: view.canvasW, canvasH: view.canvasH };
    return { paper, margin, ppmPaper, sheetW, sheetH, Sx0, Sy0, Sy1, ppm, pageView };
  }
  // ---------- Viewports (plan cadré dans les zones blanches d'une mise en page) ----------
  // Chaque zone blanche du cartouche devient une « fenêtre » qui montre une région de
  // l'espace Objet à l'échelle de la page. L'utilisateur la positionne en glissant dedans.
  // Centre « utile » du dessin = MÉDIANE des centres d'entités visibles. Robuste aux
  // points parasites très éloignés (la bbox du plan peut faire plusieurs km à cause
  // d'eux ; sa moitié tomberait dans le vide). La médiane vise le gros du dessin.
  function modelFocus() {
    const xs = [], ys = [];
    for (const e of scene.entities) { const l = layerById(e.layer); if (!l || !l.visible || l.frozen) continue; const b = R._bbox(e); if (b[0] < -1e16) continue; xs.push((b[0] + b[2]) / 2); ys.push((b[1] + b[3]) / 2); }
    if (!xs.length) return { cx: 0, cy: 0 };
    xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
    return { cx: xs[xs.length >> 1], cy: ys[ys.length >> 1] };
  }
  function ensureViewports(page, tpl) {
    const wins = (tpl && tpl.planWindows) || [];
    page.layoutData = page.layoutData || {};
    // Zones « liées » (accrochées) par défaut : avant/après montrent le MÊME cadrage.
    if (page.layoutData.vpSync === undefined) page.layoutData.vpSync = true;
    let vps = page.layoutData.viewports; if (!Array.isArray(vps)) vps = page.layoutData.viewports = [];
    if (vps.length !== wins.length || vps.some(v => !v || !isFinite(v.cx))) {
      const f = modelFocus();
      for (let i = 0; i < wins.length; i++) if (!vps[i] || !isFinite(vps[i].cx)) vps[i] = { cx: f.cx, cy: f.cy };
      vps.length = wins.length;
    }
    return vps;
  }
  // Zones liées : recopie le cadrage (centre + échelle) de la zone source sur toutes
  // les autres -> avant/après (et toute case) montrent exactement la même région.
  function syncViewports(page, srcI) {
    if (!(page.layoutData && page.layoutData.vpSync)) return;
    const vps = page.layoutData.viewports; if (!vps || !vps[srcI]) return;
    const s = vps[srcI];
    for (let j = 0; j < vps.length; j++) if (j !== srcI && vps[j]) { vps[j].cx = s.cx; vps[j].cy = s.cy; vps[j].sd = s.sd; }
  }
  // ---- Zones liées par RECTANGLE (mise en page pilotée depuis l'espace Objet) ----
  // Un rectangle dessiné sur le calque « Zones liées » est relié à une case précise
  // d'une page DP (template + échelle + façade + n° de case). La case affiche alors
  // EXACTEMENT la région du rectangle (centre + échelle ajustée à sa taille), quel
  // que soit le niveau de zoom choisi. Ces rectangles ne s'impriment pas.
  const MEP_LAYER_ID = 'mep-zones';
  function ensureMepLayer() {
    let l = scene.layers.find(x => x.id === MEP_LAYER_ID);
    if (!l) { l = { id: MEP_LAYER_ID, name: 'Zones liées', color: '#e0409a', penMm: 0.25, visible: true, locked: false, frozen: false, mep: true }; scene.layers.push(l); }
    // Migration : le calque n'est PLUS « non imprimé » globalement. Seuls les
    // rectangles de cadrage (mepTarget) sont des guides exclus des cases ; tout
    // AUTRE contenu de ce calque se projette normalement.
    if (l.noPrint) delete l.noPrint;
    return MEP_LAYER_ID;
  }
  function mepRectFor(template, scale, facade, win) {
    const fac = facade || '';
    for (const e of scene.entities) {
      const t = e.mepTarget; if (!t || e.layer !== MEP_LAYER_ID || !e.points || e.points.length < 3) continue;
      if (t.template === template && +t.scale === +scale && (t.facade || '') === fac && +t.win === +win) return e;
    }
    return null;
  }
  // Cadre résolu d'une case : depuis le rectangle lié s'il existe, sinon le vp stocké.
  function resolvedVp(page, i, w) {
    const vps = ensureViewports(page, QCAD.layouts[page.template]);
    const rect = mepRectFor(page.template, page.scaleDenom, page.facade || '', i);
    if (rect) {
      const bb = R._bbox(rect), rw = Math.max(1, bb[2] - bb[0]);
      // Ajustement à la LARGEUR de la case : toutes les cases d'une page ont la même
      // largeur, donc deux rectangles de même largeur donnent EXACTEMENT la même
      // échelle -> l'avant et l'après sont alignés (plus de décalage dû aux hauteurs
      // de cases différentes, ex. 104 vs 98 mm).
      const sd = rw / Math.max(1, w.w);
      return { cx: (bb[0] + bb[2]) / 2, cy: (bb[1] + bb[3]) / 2, sd, linked: true, rect };
    }
    const vp = vps[i] || { cx: 0, cy: 0 };
    return { cx: vp.cx, cy: vp.cy, sd: vp.sd || page.scaleDenom || 500, linked: false };
  }
  // Fenêtre « À quelle case relier cette zone ? » (ouverte après avoir tracé un
  // rectangle sur le calque « Zones liées »). Style appli, pas de prompt navigateur.
  function closeMepLinkDialog() { const d = $('mepDlg'); if (d) d.remove(); }
  function openMepLinkDialog(rect, justCreated) {
    closeMepLinkDialog();
    const ov = document.createElement('div'); ov.id = 'mepDlg';
    ov.style.cssText = 'position:fixed;inset:0;z-index:200;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center';
    const panel = document.createElement('div');
    panel.style.cssText = 'background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px 16px 12px;min-width:360px;max-width:460px;max-height:78vh;display:flex;flex-direction:column;box-shadow:0 18px 50px rgba(0,0,0,.5)';
    const curKey = rect.mepTarget ? [rect.mepTarget.template, rect.mepTarget.scale, rect.mepTarget.facade || '', rect.mepTarget.win].join('|') : '';
    let html = '<div style="font-weight:700;color:var(--primary);font-size:15px;margin-bottom:4px">🔗 Relier cette zone à une case</div>'
      + '<div style="color:var(--muted);font-size:12px;margin-bottom:10px">Choisis la case que ce rectangle va cadrer (centre + échelle déduits du rectangle). <span style="color:#22c55e">●</span> = case déjà implémentée.</div>'
      + '<div style="overflow:auto;flex:1;display:flex;flex-direction:column;gap:3px">';
    const opts = mepSlotOptions(); let lastTpl = '';
    opts.forEach(o => {
      const tpl = o.key.split('|')[0];
      if (tpl !== lastTpl) { lastTpl = tpl; html += '<div style="color:var(--muted);font-size:11px;font-weight:700;margin:8px 0 2px">' + ({ dp02: 'DP02 — Plan de masse', dp03: 'DP03 — Plan de coupe', dp04: 'DP04 — Plan de façade' }[tpl] || tpl) + '</div>'; }
      const on = o.key === curKey;
      const kp = o.key.split('|'); const taken = mepRectFor(kp[0], +kp[1], kp[2], +kp[3]);
      // Petit point VERT sur les cases déjà implémentées (un rectangle y est relié).
      const dot = (taken && taken !== rect) ? '<span style="color:#22c55e;font-size:13px;line-height:1">●</span>' : '<span style="color:transparent;font-size:13px;line-height:1">●</span>';
      html += '<button data-key="' + o.key + '" style="display:flex;align-items:center;gap:8px;text-align:left;background:' + (on ? 'var(--primary)' : 'var(--surface2)') + ';color:' + (on ? '#13131a' : 'var(--text)') + ';border:1px solid var(--border);border-radius:6px;padding:7px 10px;cursor:pointer;font:inherit">' + dot + '<span>' + escHtml(o.label) + '</span></button>';
    });
    html += '</div><div style="display:flex;gap:8px;margin-top:12px;justify-content:flex-end">'
      + '<button data-act="none" style="background:var(--surface2);color:var(--text);border:1px solid var(--border);border-radius:6px;padding:7px 12px;cursor:pointer;font:inherit">Ne pas relier</button>'
      + (justCreated ? '<button data-act="del" style="background:var(--surface2);color:var(--danger);border:1px solid var(--border);border-radius:6px;padding:7px 12px;cursor:pointer;font:inherit">🗑 Supprimer</button>' : '')
      + '</div>';
    panel.innerHTML = html; ov.appendChild(panel); document.body.appendChild(ov);
    const close = () => closeMepLinkDialog();
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); } });
    panel.querySelectorAll('button[data-key]').forEach(btn => btn.onclick = () => {
      const [t, sc, fac, win] = btn.dataset.key.split('|');
      pushHistory([rect]);
      // une seule zone par case : on détache tout autre rectangle visant la même case
      const dup = mepRectFor(t, +sc, fac, +win); if (dup && dup !== rect) delete dup.mepTarget;
      rect.mepTarget = { template: t, scale: +sc, facade: fac, win: +win };
      rect.layer = ensureMepLayer(); rect.color = null; rect.penMm = null; rect._bb = null;
      markSceneDirty(); refreshLayers(); refreshProps(); paint(); close();
      echo('🔗 Zone reliée à ' + slotLabel(t, +sc, fac, +win) + '. (La case cadrera ce rectangle.)');
    });
    const noneBtn = panel.querySelector('[data-act="none"]'); if (noneBtn) noneBtn.onclick = close;
    const delBtn = panel.querySelector('[data-act="del"]'); if (delBtn) delBtn.onclick = () => { pushHistory(); const i = scene.entities.indexOf(rect); if (i >= 0) scene.entities.splice(i, 1); selected = []; markSceneDirty(); refreshProps(); paint(); close(); echo('Rectangle supprimé.'); };
  }
  // Vue (repère monde->écran) d'un viewport : échelle de la page, centrée sur (cx,cy).
  function vpView(page, Sx0, Sy0, ppmPaper, canvasH, w, vp) {
    const sd = (vp && vp.sd) || page.scaleDenom || 500;
    const ppmView = ppmPaper / sd;
    const winCxS = Sx0 + (w.x + w.w / 2) * ppmPaper, winCyS = Sy0 + (w.y + w.h / 2) * ppmPaper;
    return { pxPerMm: ppmView, panXmm: vp.cx - winCxS / ppmView, panYmm: vp.cy + (winCyS - canvasH) / ppmView, canvasW: 0, canvasH };
  }
  // Dessine la géométrie Objet visible dans le rectangle écran `clip` (fond blanc).

  // ================= PLACEMENT AUTOMATIQUE DES COTES (pages + PDF) =================
  // Pour chaque cote d'une zone, à l'échelle de cette zone : si son TEXTE touche un trait / une
  // hachure / un texte / une autre cote, ou si sa LIGNE DE COTE longe un trait de trop près, on
  // l'éloigne de son trait par pas de 2 mm PAPIER (et on essaie de faire glisser le texte le long
  // de la ligne) jusqu'à trouver une position lisible. Le DESSIN n'est jamais modifié : seul le
  // rendu de la page / du PDF change. Calcul identique à l'écran et au PDF (rien ne dépend des px).
  const _autoDimCache = new Map();
  function autoPlaceDims(dims, others, sd, cacheKey, orig, fixed, zone) {
    fixed = fixed || [];
    const ck = cacheKey + '|' + (scene._v || 0) + '|' + scene.entities.length;
    const hit = _autoDimCache.get(ck); if (hit && hit.orig.length === orig.length && hit.orig.every((d, i) => d === orig[i])) return hit.out;
    const P = mm => mm * sd;                       // mm papier -> mm réels
    const STEP = P(2), KMAX = 12, CLEAR = P(0.8), PAD = P(0.5);
    // --- obstacles : segments en coordonnées monde, rangés dans une grille ---
    const segs = [], cell = Math.max(P(8), 1), grid = new Map();
    const gkey = (i, j) => i + ',' + j;
    const segDim = [];   // segments ajoutés par les COTES déjà placées (et non par le dessin)
    let addingDim = false;
    const addSeg = (a, b) => {
      const k = segs.length; segs.push([a.x, a.y, b.x, b.y]); segDim[k] = addingDim;
      const i0 = Math.floor(Math.min(a.x, b.x) / cell), i1 = Math.floor(Math.max(a.x, b.x) / cell), j0 = Math.floor(Math.min(a.y, b.y) / cell), j1 = Math.floor(Math.max(a.y, b.y) / cell);
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4000) return;   // segment démesuré : ignoré (fond, cadre)
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const g = gkey(i, j); let l = grid.get(g); if (!l) grid.set(g, l = []); l.push(k); }
    };
    const near = (x0, y0, x1, y1) => {
      const out = new Set(), i0 = Math.floor(x0 / cell), i1 = Math.floor(x1 / cell), j0 = Math.floor(y0 / cell), j1 = Math.floor(y1 / cell);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const l = grid.get(gkey(i, j)); if (l) for (const k of l) out.add(k); }
      return out;
    };
    const addBox = c => { for (let i = 0; i < 4; i++) addSeg(c[i], c[(i + 1) % 4]); };
    for (const e of others) {
      if (e.type === 'text') { const bb = R._bbox(e); addBox([{ x: bb[0], y: bb[1] }, { x: bb[2], y: bb[1] }, { x: bb[2], y: bb[3] }, { x: bb[0], y: bb[3] }]); continue; }
      const p = e.points || []; if (p.length < 2) continue;
      for (let i = 0; i < p.length - 1; i++) addSeg(p[i], p[i + 1]);
      if (e.closed || e.type === 'hatch' || e.type === 'circle') addSeg(p[p.length - 1], p[0]);
    }
    // --- géométrie d'une position candidate ---
    const fmtOf = e => (e.dec != null) ? (mm => (mm / 1000).toFixed(e.dec).replace('.', ',') + ' m') : null;
    function shape(e) {
      const g = G.dimGeometry(e, fmtOf(e)), h = R.dimHmm(e), u = g.along, n = g.normal;
      const hw = 0.62 * h * g.text.length / 2 + PAD, hh = h / 2 + PAD + h * 0.35;
      const c = g.txt, box = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([a, b]) => ({ x: c.x + u.x * a + n.x * b, y: c.y + u.y * a + n.y * b }));
      return { g, h, u, n, c, hw, hh, box };
    }
    // Segment qui entre dans la boîte du texte (repère local de la boîte, découpage de Liang-Barsky).
    function segInBox(sg, S) {
      const tx = (x, y) => [(x - S.c.x) * S.u.x + (y - S.c.y) * S.u.y, (x - S.c.x) * S.n.x + (y - S.c.y) * S.n.y];
      const [x0, y0] = tx(sg[0], sg[1]), [x1, y1] = tx(sg[2], sg[3]), dx = x1 - x0, dy = y1 - y0;
      let t0 = 0, t1 = 1;
      const clip = (p, q) => { if (Math.abs(p) < 1e-12) return q >= 0; const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; } return true; };
      return clip(-dx, x0 + S.hw) && clip(dx, S.hw - x0) && clip(-dy, y0 + S.hh) && clip(dy, S.hh - y0) && t0 <= t1;
    }
    const boxes = [];   // textes de cotes déjà placées (boîtes orientées)
    // Le segment [a,b] traverse-t-il un obstacle ? (on ignore ce qui touche son point de départ :
    // une ligne d'attache part forcément d'un trait.)
    function crossings(a, b) {
      let n = 0; const L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 1e-6) return 0;
      for (const k of near(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y))) {
        if (segDim[k]) continue;   // croiser la ligne d'une autre cote est normal (cotes empilées) ; son TEXTE reste interdit (boxes)
        const s = segs[k], ex = s[2] - s[0], ey = s[3] - s[1], dx = b.x - a.x, dy = b.y - a.y, den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((s[0] - a.x) * ey - (s[1] - a.y) * ex) / den, u = ((s[0] - a.x) * dy - (s[1] - a.y) * dx) / den;
        if (t * L > P(0.4) && t < 1 && u >= 0 && u <= 1) n++;
      }
      return n;
    }
    function score(S) {
      const g = S.g, r = { text: 0, along: 0, ext: 0 };
      const bx = S.box.map(q => q.x), by = S.box.map(q => q.y);
      for (const k of near(Math.min(...bx), Math.min(...by), Math.max(...bx), Math.max(...by))) if (segInBox(segs[k], S)) r.text++;
      // ligne de cote qui LONGE un trait (parallèle, trop près) : pénalité = longueur commune
      const L = Math.hypot(g.db.x - g.da.x, g.db.y - g.da.y) || 1, ux = (g.db.x - g.da.x) / L, uy = (g.db.y - g.da.y) / L;
      for (const k of near(Math.min(g.da.x, g.db.x) - CLEAR, Math.min(g.da.y, g.db.y) - CLEAR, Math.max(g.da.x, g.db.x) + CLEAR, Math.max(g.da.y, g.db.y) + CLEAR)) {
        const s = segs[k], sx = s[2] - s[0], sy = s[3] - s[1], sl = Math.hypot(sx, sy) || 1;
        if (Math.abs(ux * sy - uy * sx) / sl > 0.17) continue;   // pas parallèle (> ~10°)
        const d = Math.abs((s[0] - g.da.x) * -uy + (s[1] - g.da.y) * ux); if (d > CLEAR) continue;
        const p0 = (s[0] - g.da.x) * ux + (s[1] - g.da.y) * uy, p1 = (s[2] - g.da.x) * ux + (s[3] - g.da.y) * uy;
        const ov = Math.min(L, Math.max(p0, p1)) - Math.max(0, Math.min(p0, p1)); if (ov > P(1)) r.along += 1 + ov / P(10);
      }
      // ligne de cote / lignes d'attache qui traversent le TEXTE d'une cote déjà placée
      for (const B of boxes) {
        if (segInBox([g.da.x, g.da.y, g.db.x, g.db.y], B) || segInBox([g.extA[0].x, g.extA[0].y, g.extA[1].x, g.extA[1].y], B) || segInBox([g.extB[0].x, g.extB[0].y, g.extB[1].x, g.extB[1].y], B)) r.text++;
        const cx = S.c.x - B.c.x, cy = S.c.y - B.c.y;   // deux textes qui se chevauchent (centre dans l'autre boîte)
        if (Math.abs(cx * B.u.x + cy * B.u.y) < B.hw + S.hw && Math.abs(cx * B.n.x + cy * B.n.y) < B.hh + S.hh && Math.abs(cx * B.u.x + cy * B.u.y) < B.hw && Math.abs(cx * B.n.x + cy * B.n.y) < B.hh + S.hh) r.text++;
      }
      // lignes d'attache qui traversent le dessin (une cote repoussée trop loin devient illisible)
      r.ext = crossings(g.extA[0], g.extA[1]) + crossings(g.extB[0], g.extB[1]);
      // Le texte doit rester DANS la zone (sinon il est coupé par le cadre de la case).
      if (zone) { const m2 = P(1); if (S.box.some(q => q.x < zone[0] + m2 || q.x > zone[2] - m2 || q.y < zone[1] + m2 || q.y > zone[3] - m2)) r.text++; }
      r.total = r.text * 10 + r.along + r.ext * 3;
      return r;
    }
    // CÔTÉ EXTÉRIEUR d'une cote (Quentin, 26/11 : « toutes les cotes qui peuvent aller vers l'extérieur
    // restent vers l'extérieur ») : à côté du trait mesuré, le côté qui n'est PAS dans une forme fermée
    // (maison, annexe, hachure) — le moins imbriqué ; à défaut, le côté le moins chargé ; à défaut, le côté d'origine.
    const polys = others.filter(e => (e.type === 'hatch' || (e.closed && e.type !== 'text')) && e.points && e.points.length >= 3).map(e => e.points);
    const depth = q => polys.reduce((n, pg) => n + (SN.pointInPolygon(q, pg) ? 1 : 0), 0);   // nb de formes fermées qui entourent le point (terrain ⊃ maison…)
    const density = q => { const R0 = P(6); return near(q.x - R0, q.y - R0, q.x + R0, q.y + R0).size; };
    function outSign(e) {
      const a = e.points[0], b = e.points[1], d = G.dimDir(e), n = { x: -d.y, y: d.x };
      const proj = (b.x - a.x) * d.x + (b.y - a.y) * d.y, mid = { x: a.x + d.x * proj / 2, y: a.y + d.y * proj / 2 }, D = P(1.5);
      const pp = { x: mid.x + n.x * D, y: mid.y + n.y * D }, pm = { x: mid.x - n.x * D, y: mid.y - n.y * D };
      const ip = depth(pp), im = depth(pm);
      if (ip !== im) return ip < im ? 1 : -1;   // extérieur = côté le MOINS imbriqué (hors maison, même dans le terrain)
      const dp = density(pp), dm = density(pm); if (dp !== dm) return dp < dm ? 1 : -1;
      return (e.offMm || 800) >= 0 ? 1 : -1;
    }
    const IN = 4;   // pénalité « côté intérieur » : préféré à un texte qui chevauche, jamais à une place libre dehors
    const out = new Array(dims.length);
    // Ordre : cotes placées à la main d'abord, puis de la PLUS COURTE à la plus longue (convention d'archi :
    // cotes partielles près du mur, cote totale à l'extérieur -> les lignes d'attache ne traversent pas les textes).
    const mLen = e => { const a = e.points[0], b = e.points[1], d = G.dimDir(e); return Math.abs((b.x - a.x) * d.x + (b.y - a.y) * d.y); };
    const order = dims.map((_, i) => i).sort((i, j) => ((fixed[j] ? 1 : 0) - (fixed[i] ? 1 : 0)) || (mLen(dims[i]) - mLen(dims[j])));
    for (const i of order) {
      const e = dims[i];
      if (fixed[i]) { const S = shape(e); out[i] = { e, stuck: false, fixed: true }; boxes.push(S); addingDim = true; addBox(S.box); addSeg(S.g.da, S.g.db); addingDim = false; continue; }
      const off0 = e.offMm || 800, a0 = Math.abs(off0), sOut = outSign(e), origOut = (off0 >= 0 ? 1 : -1) === sOut, t0 = (e.textT != null ? e.textT : 0.5);
      const ts = [t0, 0.5, 0.3, 0.7, 0.2, 0.8].filter((t, k, a) => a.indexOf(t) === k);
      const S0 = shape(e), r0 = score(S0); let best = { cand: e, S: S0, r: r0, cost: r0.total + (origOut ? 0 : IN) };
      if (r0.total > 0 || !origOut) {
        search: for (let k = 0; k <= KMAX; k++) {
          for (const sd2 of [sOut, -sOut]) {   // extérieur d'abord, intérieur seulement si rien de libre dehors
            const off = sd2 * (a0 + k * STEP);
            for (const t of ts) {
              if (off === off0 && t === t0) continue;
              const cand = Object.assign({}, e, { offMm: off, textT: t }), S = shape(cand);
              // le texte doit tenir SUR la ligne, sans toucher une flèche (sinon il passe au-dessus)
              const Lg = Math.hypot(S.g.db.x - S.g.da.x, S.g.db.y - S.g.da.y), tip = 0.8 * S.h + P(0.3);
              if (t !== t0 && (t * Lg - S.hw < tip || (1 - t) * Lg - S.hw < tip)) continue;
              const r = score(S), cost = r.total + k * 0.05 + (sd2 === sOut ? 0 : IN) + (t === t0 ? 0 : 0.02);
              if (cost < best.cost) best = { cand, S, r, cost };
              if (r.total === 0 && sd2 === sOut) break search;
            }
          }
        }
      }
      out[i] = { e: best.cand, stuck: best.r.text > 0 };
      boxes.push(best.S); addingDim = true; addBox(best.S.box); addSeg(best.S.g.da, best.S.g.db); addingDim = false;   // la cote placée devient un obstacle pour les suivantes
    }
    _autoDimCache.set(ck, { orig: orig.slice(), out }); if (_autoDimCache.size > 60) _autoDimCache.delete(_autoDimCache.keys().next().value);
    return out;
  }
  // Cotes d'une zone + leur placement : à la main (page.layoutData.dimOv) > automatique > tel quel.
  // Partagé par le dessin (écran ET PDF), le déplacement à la main et l'analyse automatique.
  // Placement à la main : dimOv[qid] = pour TOUTES les zones de la page (Maj+glisser, point vert) ;
  // dimOv[qid@façade@zone] = pour CETTE zone seulement (glisser simple, point bleu) — prioritaire.
  function dimOvKey(page, qid, zi) { return qid + '@' + ((page && page.facade) || '') + '@' + (zi || 0); }
  function zoneDims(page, vw, clip, ppmPaper, nominal, printMode, stOverride, zi) {
    const sdEff = ppmPaper / vw.pxPerMm;
    const st = (stOverride !== undefined) ? stOverride : (scaleStyles[String(nominal || '')] || scaleStyles[String(Math.round(sdEff))] || null);
    const a = R.screenToWorld(vw, clip.x, clip.y + clip.h), b = R.screenToWorld(vw, clip.x + clip.w, clip.y);
    const mx0 = Math.min(a.x, b.x), my0 = Math.min(a.y, b.y), mx1 = Math.max(a.x, b.x), my1 = Math.max(a.y, b.y);
    const pad = Math.max(1, (mx1 - mx0) * 0.03), cand = queryIndex(mx0 - pad, my0 - pad, mx1 + pad, my1 + pad);
    const m = {}; for (const l of scene.layers) m[l.id] = l.visible && !l.frozen && (printMode ? !l.noPrint : true);
    const vis = e => { const bb = R._bbox(e); return !(bb[2] < mx0 || bb[0] > mx1 || bb[3] < my0 || bb[1] > my1); };
    const ok = e => m[e.layer] && !e._lib && !e.noPrint && !e.mepTarget && vis(e);
    const dims = cand.filter(e => e.type === 'dim' && ok(e));
    const dimFor = e => (st && (st.dimMm || st.dimPen != null)) ? Object.assign({}, e, st.dimMm ? { hMm: st.dimMm * sdEff } : {}, st.dimPen != null ? { penMm: st.dimPen } : {}) : e;
    const ov = (page && page.layoutData && page.layoutData.dimOv) || {};
    const ovOf = e => e.qid ? (ov[dimOvKey(page, e.qid, zi)] || ov[e.qid] || null) : null;
    const ovAll = dims.map(e => !!(e.qid && (ov[dimOvKey(page, e.qid, zi)] ? ov[dimOvKey(page, e.qid, zi)].all : ov[e.qid])));   // réglage partagé avec la cote jumelle (Maj)
    const fixed = dims.map(e => !!ovOf(e));
    const base = dims.map((e, i) => fixed[i] ? Object.assign({}, dimFor(e), { offMm: ovOf(e).offMm, textT: ovOf(e).textT }) : dimFor(e));
    let placed;
    if (dims.length && !(st && st.autoDim === false)) {
      const others = cand.filter(e => e.type !== 'dim' && e.type !== 'image' && ok(e));
      placed = autoPlaceDims(base, others, sdEff, [Math.round(mx0), Math.round(my0), Math.round(mx1), Math.round(my1), sdEff.toFixed(3), JSON.stringify(st || {}), JSON.stringify(dims.map((e, i) => fixed[i] ? ovOf(e) : 0))].join('|'), dims, fixed, [mx0, my0, mx1, my1]);
    } else placed = base.map((e, i) => ({ e, stuck: false, fixed: fixed[i] }));
    placed.forEach((r, i) => { if (r) r.all = ovAll[i]; });
    return { dims, placed, sdEff, st };
  }
  let _pageDimHits = [];   // cotes dessinées sur la page à l'écran (pour les attraper à la souris)
  function drawModelRegion(ctx, vw, clip, ppmPaper, printMode, nominal, page, zi) {
    ctx.save(); ctx.beginPath(); ctx.rect(clip.x, clip.y, clip.w, clip.h); ctx.clip();
    ctx.fillStyle = '#ffffff'; ctx.fillRect(clip.x, clip.y, clip.w, clip.h);
    // Épaisseur de trait FIDÈLE AU PAPIER : on cale l'échelle des plumes sur le
    // nombre de px/mm papier -> une plume 0,25 mm fait vraiment 0,25 mm (≈2 px à
    // l'impression), 0,5 mm est 2× plus épaisse, etc. (fini le rendu « crayon gommé »).
    const prevLwt = R.lwtScale, prevMin = R.penMin; if (ppmPaper) R.lwtScale = ppmPaper;
    // ÉPAISSEURS FIDÈLES AU PAPIER, à l'écran comme au PDF : une plume 0,1 mm = 0,1 mm sur la feuille.
    // PDF : plancher quasi nul. Écran (aperçu de la page) : plancher abaissé à 0,35 px -> un trait fin
    // s'affiche fin (anti-crénelé, plus pâle) au lieu d'être gonflé à 1 px.
    R.penMin = printMode ? 0.02 : 0.35;
    // Réglages de l'échelle de la PAGE (« 1:100 »), même quand la zone suit un rectangle rose dont
    // l'échelle réelle est ajustée (ex. 1:87,3). sdEff = échelle réelle de la zone -> la cote garde
    // EXACTEMENT la hauteur papier demandée.
    const sdEff = ppmPaper / vw.pxPerMm, st = scaleStyles[String(nominal || '')] || scaleStyles[String(Math.round(sdEff))] || null, penK = (st && st.penK) || 1;
    const a = R.screenToWorld(vw, clip.x, clip.y + clip.h), b = R.screenToWorld(vw, clip.x + clip.w, clip.y);
    const mx0 = Math.min(a.x, b.x), my0 = Math.min(a.y, b.y), mx1 = Math.max(a.x, b.x), my1 = Math.max(a.y, b.y);
    const pad = Math.max(1, (mx1 - mx0) * 0.03);
    const cand = queryIndex(mx0 - pad, my0 - pad, mx1 + pad, my1 + pad);
    // À l'écran : on affiche les calques guides (noPrint). À l'IMPRESSION (printMode) : on les retire.
    const m = {}; for (const l of scene.layers) m[l.id] = l.visible && !l.frozen && (printMode ? !l.noPrint : true);
    const lc = id => layerById(id).color, lp = id => { const l = layerById(id); return l.penMm != null ? l.penMm : 0.25; };
    const vis = e => { const bb = R._bbox(e); return !(bb[2] < mx0 || bb[0] > mx1 || bb[3] < my0 || bb[1] > my1); };
    for (const e of cand) if (e.type === 'image' && m[e.layer] && !e._lib && !e.noPrint && !e.mepTarget && vis(e)) R.drawImage(ctx, vw, e);
    // Hachures : le MOTIF (tuiles, briques…) prend l'épaisseur de la hachure, sinon 0,13 mm (× coefficient de l'échelle).
    for (const e of cand) if (e.type === 'hatch' && m[e.layer] && !e._lib && !e.noPrint && !e.mepTarget && vis(e)) R.drawHatch(ctx, vw, Object.assign({}, e, { patPenMm: (e.penMm != null ? e.penMm : 0.13) * penK }), fillCol(e, lc));
    const grp = new Map(), dims = [], txts = [], dashes = [];
    for (const e of cand) {
      const t = e.type; if (t === 'hatch' || t === 'image') continue; if (!m[e.layer] || e._lib || e.noPrint || e.mepTarget || !vis(e)) continue;
      if (t === 'dim') { dims.push(e); continue; } if (t === 'text') { txts.push(e); continue; }
      const ix = e._ix != null ? e._ix : 0;
      if (e.dash) { dashes.push({ dashEnt: e, maxIdx: ix }); continue; }   // pointillés : à leur rang (le plus récent au-dessus)
      const col = mapColor(e.color || lc(e.layer)), ww = R.penPx((e.penMm != null ? e.penMm : lp(e.layer)) * penK), key = col + '|' + ww;
      let g = grp.get(key); if (!g) { g = { col, w: ww, list: [], maxIdx: ix }; grp.set(key, g); } g.list.push(e); if (ix > g.maxIdx) g.maxIdx = ix;
    }
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash([]);
    for (const g of Array.from(grp.values()).concat(dashes).sort((x, y) => x.maxIdx - y.maxIdx)) {
      if (g.dashEnt) { const e = g.dashEnt; R.drawEntity(ctx, vw, penK !== 1 ? Object.assign({}, e, { penMm: (e.penMm != null ? e.penMm : lp(e.layer)) * penK }) : e, mapColor(e.color || lc(e.layer)), lp(e.layer)); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash([]); continue; }
      ctx.strokeStyle = g.col; ctx.lineWidth = g.w; ctx.beginPath(); for (const e of g.list) { const p = e.points; if (!p.length) continue; let s = R.worldToScreen(vw, p[0].x, p[0].y); ctx.moveTo(s.x, s.y); for (let i = 1; i < p.length; i++) { s = R.worldToScreen(vw, p[i].x, p[i].y); ctx.lineTo(s.x, s.y); } if (e.closed) ctx.closePath(); } ctx.stroke(); }
    // Cotes : taille réglée par échelle, placement à la main (cette page) ou automatique.
    const Z = zoneDims(page, vw, clip, ppmPaper, nominal, printMode, undefined, zi);
    Z.placed.forEach((r, i) => {
      R.drawDim(ctx, vw, r.e, false, mapColor(Z.dims[i].color || lc(Z.dims[i].layer)));
      if (printMode) return;
      _pageDimHits.push({ ent: Z.dims[i], e: r.e, vw, clip, page, zi });
      const g = G.dimGeometry(r.e), s0 = R.worldToScreen(vw, g.txt.x, g.txt.y);
      if (r.stuck) {   // aucune place lisible trouvée : repère orange (écran seulement)
        const rr = Math.max(8, R.dimHmm(r.e) * vw.pxPerMm * 2.2);
        ctx.save(); ctx.strokeStyle = '#f59f00'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.arc(s0.x, s0.y, rr, 0, 7); ctx.stroke(); ctx.restore();
      } else if (r.fixed) {   // placée à la main : point BLEU = cette zone seulement · point VERT = toutes les zones (Maj)
        ctx.save(); ctx.fillStyle = r.all ? '#2faa3a' : '#2d6cdf'; ctx.beginPath(); ctx.arc(s0.x, s0.y - Math.max(6, R.dimHmm(r.e) * vw.pxPerMm * 0.9), 2.5, 0, 7); ctx.fill(); ctx.restore();
      }
    });
    for (const e of txts) R.drawText(ctx, vw, e, mapColor(e.color || lc(e.layer)));
    R.lwtScale = prevLwt; R.penMin = prevMin;   // on rétablit l'échelle des plumes écran
    ctx.restore();
  }
  // Dessine une page-gabarit complète (cartouche + plans cadrés) dans un repère papier
  // donné. Utilisé À L'ÉCRAN (paintPage) ET à l'IMPRESSION -> rendu identique (WYSIWYG).
  function drawTemplatePage(ctx, page, Sx0, Sy0, ppmPaper, canvasH, highlightVp, printMode) {
    if (!printMode) _pageDimHits = [];
    const tpl = QCAD.layouts[page.template]; if (!tpl) return;
    const T = (xmm, ymm) => ({ x: Sx0 + xmm * ppmPaper, y: Sy0 + ymm * ppmPaper });
    // 1) cartouche (bandeaux, titres, échelles, logos…) ; zones de plan laissées blanches
    // Pour DP03/DP04 : on injecte l'orientation de la vue (Face avant, Pignon droit…)
    // dans le cartouche comme sous-titre (dpSub), sans toucher aux données enregistrées.
    // Nom client CENTRALISÉ : clientLabel() prime sur le client enregistré par page
    // (une seule saisie -> toutes les pages). Vide si aucune info saisie.
    let drawData = Object.assign({}, page.layoutData, { client: clientLabel() });
    if ((page.template === 'dp03' || page.template === 'dp04') && page.facade) {
      drawData.dpSub = dirLabel(page.facade);
    }
    if (printMode) drawData.hideZoneGuides = true;   // cases totalement blanches à l'impression
    drawData.emprise = false;   // ancien cartouche fixe (caché sous la zone de plan) -> remplacé par l'encadré déplaçable (drawEmpriseBox)
    QCAD.layouts[page.template].draw(ctx, T, ppmPaper, drawData, paintPage);
    // 2) plans cadrés dans chaque zone blanche
    const wins = tpl.planWindows || [], vps = ensureViewports(page, tpl);
    for (let i = 0; i < wins.length; i++) {
      const w = wins[i], vp = resolvedVp(page, i, w), a = T(w.x, w.y), c = T(w.x + w.w, w.y + w.h);
      const clip = { x: a.x, y: a.y, w: c.x - a.x, h: c.y - a.y };
      drawModelRegion(ctx, vpView(page, Sx0, Sy0, ppmPaper, canvasH, w, vp), clip, ppmPaper, printMode, pageScale(page), page, i);
      // Cadre de case : repère d'ÉDITION seulement. À l'impression (printMode) on ne le
      // trace PAS -> la case reste blanche/transparente dans le rendu final.
      if (!printMode) {
        ctx.strokeStyle = (highlightVp === i) ? '#ffcc00' : '#9aa6bf'; ctx.lineWidth = (highlightVp === i) ? 3 : 1; ctx.setLineDash([]);
        ctx.strokeRect(clip.x, clip.y, clip.w, clip.h);
      }
    }
    // 3) calques « par-dessus » de la mise en page (boussole du plan de masse…),
    // dessinés APRÈS les cases pour rester visibles sans « E » parasite.
    if (tpl.overlay) tpl.overlay(ctx, T, ppmPaper, drawData);
    // 4) Légende (ITE / enduit) sur la sortie après travaux, si activée.
    drawLegendBox(ctx, T, ppmPaper, page);
    // 5) Encadré EMPRISE AU SOL (DP02 par défaut ; affichable / déplaçable page par page).
    drawEmpriseBox(ctx, T, ppmPaper, page, printMode);
  }
  // ---------- EMPRISE AU SOL : commande EMP + encadré sur la DP02 ----------
  // Mesure : clic DANS la maison -> le CONTOUR EXTÉRIEUR du bâtiment (tous les traits reliés : garage
  // accolé, refends, pans de toit compris) = AVANT travaux ; le même bâtiment AVEC l'isolant (calques
  // « isolant / ITE ») = APRÈS travaux. Maj + clic ajoute un autre bâtiment (abri, garage séparé…).
  // Fonctionnement (demande Quentin) : EMP ouvre une petite fenêtre « Avant travaux / Après travaux ».
  // On choisit l'un, puis on sélectionne la zone EXACTEMENT comme une hachure (survol + clic) ;
  // → = élargir au contour suivant autour (ex. l'isolant), ← = revenir vers l'intérieur ;
  // Maj + clic = ajouter une zone (garage séparé…) ; Entrée = valider -> la valeur va dans l'encadré.
  const fmtM2 = v => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',') + ' m²';
  function empScene(pt) {   // = ce que voit la hachure + le BORD DES APLATS (maison remplie en jaune venue d'AutoCAD)
    const near = nearScene(pt, Math.max(view.canvasW, view.canvasH) / view.pxPerMm);
    const ents = [];
    near.entities.forEach(e => {
      if (e.noPrint || !layVisible(e.layer) || hiddenWhileHatching(e)) return;
      if (e.type === 'hatch') { if (e.points && e.points.length >= 3) ents.push({ type: 'polyline', points: e.points, closed: true, layer: e.layer }); return; }
      ents.push(e);
    });
    return { layers: near.layers, entities: ents };
  }
  // Contours fermés autour du point, du plus petit (= la zone de la hachure) au plus grand.
  function empCycles(pt) {
    // Petits jours soudés (≤ 2 cm) : en AutoCAD, le trait d'ITE s'arrête souvent à 1-3 mm du mur ou du terrain.
    const r = SN.findBlocks(empScene(pt), pt, 1, 60 / view.pxPerMm, 20); if (!r) return null;
    const list = [];
    (r.cycles || []).forEach(c => { if (c.A > 1e5 && !list.some(x => Math.abs(x.A - c.A) < 5000)) list.push(c); });   // > 0,1 m², doublons à 0,005 m² près
    if (r.face && !list.length) list.push({ polys: [r.face.poly], A: r.face.A });
    return list.length ? list.sort((a, b) => a.A - b.A) : null;
  }
  function hoverEmp() {
    if (!empMode) { empHover = null; return paintOverlay(); }
    const now = Date.now(); if (now - _empHoverT < 60) { paintOverlay(); return; } _empHoverT = now;
    const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y);
    const reg = SN.findRegionAuto(empScene(raw), raw, 1, 0, 60 / view.pxPerMm);   // même détection que la hachure
    empHover = (reg && reg.outer) ? { poly: reg.outer, A: G.polyArea(reg.outer) } : null;
    $('coords').textContent = empHover ? 'Zone : ' + fmtM2(empHover.A / 1e6) + ' — clic pour la prendre' : 'Survolez une zone fermée (comme pour une hachure)';
    paintOverlay();
  }
  const inPoly = (q, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if (((a.y > q.y) !== (b.y > q.y)) && (q.x < (b.x - a.x) * (q.y - a.y) / (b.y - a.y) + a.x)) c = !c; } return c; };
  // Chaque clic AJOUTE une zone (plusieurs bâtiments) ; clic sur une zone déjà prise = la retirer.
  function empClick(pt) {
    if (!empMode) { echo('EMPRISE — choisis d’abord « Avant travaux » ou « Après travaux » dans la fenêtre.'); return; }
    const hit = empPicks.findIndex(p => p.cands[p.i].polys.some(poly => inPoly(pt, poly)));
    if (hit >= 0) { empPicks.splice(hit, 1); echo('Zone retirée — ' + empPicks.length + ' zone(s) sélectionnée(s).'); renderEmpPanel(); paintOverlay(); return; }
    const c = empCycles(pt);
    if (!c) { echo('EMPRISE — aucune zone fermée ici (même règle que la hachure : contour réellement fermé).'); return; }
    empPicks.push({ cands: c, i: 0 });
    echo('Zone ' + empPicks.length + ' : ' + fmtM2(c[0].A / 1e6) + ' — → élargir (ITE…) · clic sur une autre zone pour l’ajouter · Entrée = valider le total.');
    renderEmpPanel(); paintOverlay();
  }
  function empPickSum() { return empPicks.reduce((t, p) => t + p.cands[p.i].A, 0) / 1e6; }
  function empStep(dir) {
    const p = empPicks[empPicks.length - 1]; if (!p) return;
    const j = p.i + dir;
    if (j < 0) { echo('◀ C’est déjà la zone la plus intérieure.'); return; }
    if (j >= p.cands.length) { echo('▶ Aucun contour fermé plus grand autour de cette zone.'); return; }
    p.i = j; echo((dir > 0 ? '▶ Élargi' : '◀ Resserré') + ' : ' + fmtM2(p.cands[j].A / 1e6) + (p.cands[j].bands ? ' (avec ' + p.cands[j].bands + ' bande(s) d’isolant collée(s) au mur)' : '') + '.'); renderEmpPanel(); paintOverlay();
  }
  function empValidate() {
    if (!empMode) return;
    if (!empPicks.length) { echo('Clique d’abord une zone (ou Échap pour annuler).'); return; }
    const v = Math.round(empPickSum() * 100) / 100, cp = poly => poly.map(q => ({ x: Math.round(q.x), y: Math.round(q.y) }));
    const em = Object.assign({ avant: null, apres: null }, scene.emprise || {});
    em[empMode] = v; em[empMode === 'avant' ? 'polysAvant' : 'polysApres'] = [].concat(...empPicks.map(p => p.cands[p.i].polys.map(cp))); em.at = Date.now();
    scene.emprise = em;
    // Reporte aussi dans les champs des pages (« Modifier les champs »).
    const f2 = x => (Math.round(x * 100) / 100).toFixed(2);
    pages.forEach(pg => { if (!pg.template) return; pg.layoutData = pg.layoutData || {};
      if (em.avant != null) pg.layoutData.empAvant = f2(em.avant); if (em.apres != null) pg.layoutData.empApres = f2(em.apres);
      if (em.avant != null && em.apres != null) pg.layoutData.empCreee = f2(em.apres - em.avant); });
    dirtySinceSave = true; if (typeof updateActiveTabStar === 'function') updateActiveTabStar();
    echo('📐 Emprise ' + (empMode === 'avant' ? 'AVANT' : 'APRÈS') + ' travaux enregistrée : ' + fmtM2(v) + (empMode === 'avant' ? ' — clique maintenant « Après travaux ».' : '.'));
    empMode = null; empPicks = []; empHover = null; renderEmpPanel(); paintOverlay();
  }
  function empStart(mode) { empMode = mode; empPicks = []; empHover = null; renderEmpPanel(); cv.focus(); echo('EMPRISE ' + (mode === 'avant' ? 'AVANT' : 'APRÈS') + ' travaux — clique la ou les zones (comme une hachure) · → élargir (bandes d’ITE…) · ← resserrer · clic sur une zone prise = la retirer · Entrée : valider · Échap : annuler.'); paintOverlay(); }
  function drawEmpOverlay() {
    if (tool !== 'emprise') return;
    const path = poly => { ctx.beginPath(); poly.forEach((q, i) => { const s2 = R.worldToScreen(view, q.x, q.y); i ? ctx.lineTo(s2.x, s2.y) : ctx.moveTo(s2.x, s2.y); }); ctx.closePath(); };
    const em = scene.emprise || {};
    ctx.save();
    // contours déjà validés (repères discrets)
    if (!empMode) { (em.polysAvant || []).forEach(p => { path(p); ctx.setLineDash([]); ctx.strokeStyle = 'rgba(237,160,32,.9)'; ctx.lineWidth = 2; ctx.stroke(); }); (em.polysApres || []).forEach(p => { path(p); ctx.setLineDash([7, 4]); ctx.strokeStyle = 'rgba(59,130,246,.95)'; ctx.lineWidth = 2; ctx.stroke(); }); }
    const col = empMode === 'apres' ? [59, 130, 246] : [237, 160, 32];
    if (empMode && empHover) { path(empHover.poly); ctx.fillStyle = 'rgba(' + col + ',.10)'; ctx.fill(); ctx.setLineDash([6, 4]); ctx.strokeStyle = 'rgb(' + col + ')'; ctx.lineWidth = 1.5; ctx.stroke(); }
    empPicks.forEach(p => p.cands[p.i].polys.forEach(poly => { path(poly); ctx.fillStyle = 'rgba(' + col + ',.28)'; ctx.fill(); ctx.setLineDash([]); ctx.strokeStyle = 'rgb(' + col + ')'; ctx.lineWidth = 2; ctx.stroke(); }));
    ctx.restore();
  }
  function closeEmpPanel() { const d = $('empPanel'); if (d) d.remove(); empPicks = []; empMode = null; }
  function renderEmpPanel() {
    let d = $('empPanel');
    if (!d) { d = document.createElement('div'); d.id = 'empPanel'; document.body.appendChild(d); }
    const em = scene.emprise || {}, v = x => x != null ? fmtM2(x) : '—';
    const row = (mode, label, dot) => {
      const act = empMode === mode, cur = act && empPicks.length ? fmtM2(empPickSum()) + ' <i>(non validé)</i>' : v(em[mode]);
      return '<button class="ep-mode' + (act ? ' on' : '') + '" data-m="' + mode + '"><span class="ep-dot" style="background:' + dot + '"></span><span class="ep-l">' + label + '</span><b>' + cur + '</b></button>';
    };
    d.innerHTML = '<div class="ep-h">📐 Emprise au sol</div>' + row('avant', 'Avant travaux', '#eda020') + row('apres', 'Après travaux', '#3b82f6') +
      '<div class="ep-r ep-c"><span class="ep-l">Emprise créée</span><b>' + (em.avant != null && em.apres != null ? fmtM2(em.apres - em.avant) : '—') + '</b></div>' +
      (empMode ? '<div class="ep-hint"><b>' + (empMode === 'avant' ? 'AVANT' : 'APRÈS') + ' :</b> clique la ou les zones (une par bâtiment), comme une hachure.' + (empPicks.length ? ' <b>' + empPicks.length + ' zone(s)</b>.' : '') + '<br>→ élargir (ex. bandes d’ITE) · ← resserrer (dernière zone) · clic sur une zone prise = la retirer<br><b>Entrée</b> = valider le total · Échap = annuler</div>' +
        (empPicks.length ? '<div class="ep-b"><button data-a="l">← Resserrer</button><button data-a="r">Élargir →</button></div><div class="ep-b"><button data-a="ok" class="ep-ok">✔ Valider (Entrée)</button></div>' : '')
        : '<div class="ep-hint">Clique « Avant travaux » ou « Après travaux », puis sélectionne la zone.</div><div class="ep-b"><button data-a="x">Fermer</button></div>');
    d.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { b.blur(); empStart(b.dataset.m); });
    const on = (k, f) => { const b = d.querySelector('[data-a="' + k + '"]'); if (b) b.onclick = () => { b.blur(); cv.focus(); f(); }; };
    on('l', () => empStep(-1)); on('r', () => empStep(1)); on('ok', empValidate); on('x', () => setTool('select'));
  }
  // Touches pendant la sélection (appelé depuis le gestionnaire clavier global).
  function empKey(e) {
    if (tool !== 'emprise' || !empMode) return false;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { empStep(1); return true; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { empStep(-1); return true; }
    if (e.key === 'Enter') { empValidate(); return true; }
    if (e.key === 'Escape') { empMode = null; empPicks = []; empHover = null; renderEmpPanel(); paintOverlay(); echo('Sélection de l’emprise annulée.'); return true; }
    return false;
  }
  // Valeurs affichées : la MESURE faite dans le plan (EMP) en priorité ; sinon celles du cartouche
  // (fiche du dossier QLYGO ou « Modifier les champs »), si ce ne sont pas les valeurs d'exemple du gabarit.
  function empValues(page) {
    if (scene.emprise && (scene.emprise.avant != null || scene.emprise.apres != null)) return scene.emprise;
    const d = page.layoutData || {}, df = (QCAD.layouts[page.template] || {}).defaults || {};
    const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : null; };
    if (d.empAvant == null || d.empAvant === '' || String(d.empAvant) === String(df.empAvant)) return null;
    const av = num(d.empAvant), cr = num(d.empCreee), ap = num(d.empApres);
    if (av == null) return null;
    return { avant: av, apres: ap != null ? ap : av + (cr || 0) };
  }
  function empShownOn(page) { const ld = page.layoutData || {}; return ld.empShow != null ? !!ld.empShow : page.template === 'dp02'; }
  function empDefaultPos(page) {
    const tpl = QCAD.layouts[page.template], w = tpl && tpl.planWindows && tpl.planWindows.length ? tpl.planWindows[tpl.planWindows.length - 1] : { x: 10, y: 10 };
    return { x: w.x + 2, y: w.y + 7 };   // zone APRES, juste sous la légende « ● ISOLANT ● ENDUIT SIMPLE »
  }
  // Même fonction pour l'écran et le PDF (printMode) -> l'encadré sort exactement comme affiché.
  function drawEmpriseBox(ctx, T, ppm, page, printMode) {
    if (!printMode && _empHit && _empHit.page === page.id) _empHit = null;
    const em = empValues(page); if (!em || !empShownOn(page)) return;
    const pos = (page.layoutData && page.layoutData.empPos) || empDefaultPos(page);
    const v = x => x != null ? fmtM2(x) : '—';
    const rows = [['EMPRISE AU SOL', 3.0, 700], ['Avant travaux : ' + v(em.avant), 2.5, 400], ['Après travaux : ' + v(em.apres), 2.5, 400], ['Créée : ' + (em.avant != null && em.apres != null ? fmtM2(em.apres - em.avant) : '—'), 2.5, 400]];
    const pad = 1.6, col = '#1f4e9e';
    ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    let w = 0, h = pad;
    rows.forEach(r => { ctx.font = r[2] + ' ' + (r[1] * ppm) + 'px system-ui,Segoe UI,sans-serif'; w = Math.max(w, ctx.measureText(r[0]).width / ppm); h += r[1] * 1.3; });
    w += 2 * pad; h += pad - 0.6;
    const a = T(pos.x, pos.y);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(a.x, a.y, w * ppm, h * ppm);
    ctx.strokeStyle = col; ctx.lineWidth = Math.max(0.5, 0.3 * ppm); ctx.setLineDash([]); ctx.strokeRect(a.x, a.y, w * ppm, h * ppm);
    let y = pad; ctx.fillStyle = col;
    rows.forEach(r => { ctx.font = r[2] + ' ' + (r[1] * ppm) + 'px system-ui,Segoe UI,sans-serif'; ctx.fillText(r[0], a.x + pad * ppm, a.y + y * ppm); y += r[1] * 1.3; });
    ctx.restore();
    if (!printMode) _empHit = { page: page.id, x: a.x, y: a.y, w: w * ppm, h: h * ppm, pos: { x: pos.x, y: pos.y }, ppm };
  }
  function openEmpPopover(btn) {
    const page = pages.find(p => p.id === activePage); if (!page) return;
    let d = $('empPop'); if (d) { d.remove(); return; }
    d = document.createElement('div'); d.id = 'empPop'; document.body.appendChild(d);
    const em = empValues(page), shown = empShownOn(page);
    d.innerHTML = '<div class="ep-h">📐 Emprise au sol</div>' +
      (em ? '<div class="ep-v">Avant : <b>' + (em.avant != null ? fmtM2(em.avant) : '—') + '</b><br>Après : <b>' + (em.apres != null ? fmtM2(em.apres) : '—') + '</b><br>Créée : <b>' + (em.avant != null && em.apres != null ? fmtM2(em.apres - em.avant) : '—') + '</b></div>' : '<div class="ep-v">Aucune emprise mesurée pour ce dossier.</div>') +
      '<label class="ep-chk"><input type="checkbox" data-a="show"' + (shown ? ' checked' : '') + (em ? '' : ' disabled') + '> Afficher l’encadré sur cette page</label>' +
      '<button data-a="mes">📏 ' + (em ? 'Remesurer' : 'Mesurer') + ' l’emprise (commande EMP)</button>' +
      '<button data-a="pos"' + (em ? '' : ' disabled') + '>↺ Remettre l’encadré à sa place</button>' +
      '<div class="ep-hint">Pour le déplacer : glisse l’encadré directement sur la feuille.</div>';
    const r = btn.getBoundingClientRect(); d.style.left = Math.max(6, Math.min(r.left, window.innerWidth - 290)) + 'px'; d.style.top = (r.bottom + 6) + 'px';
    const close = () => { d.remove(); document.removeEventListener('mousedown', out, true); };
    const out = ev => { if (!d.contains(ev.target) && ev.target !== btn) close(); };
    setTimeout(() => document.addEventListener('mousedown', out, true), 0);
    d.querySelector('[data-a="show"]').onchange = ev => { page.layoutData = page.layoutData || {}; page.layoutData.empShow = ev.target.checked; pageDirty(); syncPageBar(); paintPage(); };
    d.querySelector('[data-a="pos"]').onclick = () => { if (page.layoutData) delete page.layoutData.empPos; pageDirty(); paintPage(); close(); echo('📐 Encadré « Emprise au sol » remis à sa place (sous la légende de la zone APRES).'); };
    d.querySelector('[data-a="mes"]').onclick = () => { close(); setActivePage('model'); setTool('emprise'); };
  }
  // ---- Légende « après travaux » (couleur ITE + enduit simple…) ----------------
  function legendFindLayer(re) { return (scene.layers || []).find(l => re.test((l.name || '').toLowerCase())); }
  function legendCfg() {
    try { const c = JSON.parse(localStorage.getItem('qlygocad.legend') || 'null'); if (c && c.items) return c; } catch (e) { }
    // Défaut INTELLIGENT : on relie aux calques « isolant » et « enduit » s'ils existent
    // (la couleur suit alors le calque). Sinon, couleurs par défaut proches du screenshot.
    const iso = legendFindLayer(/isol|^ite\b|i\.t\.e|^z ?- ?iso/);
    const end = legendFindLayer(/enduit/);
    return {
      on: true, items: [
        iso ? { label: 'Isolant', layerId: iso.id } : { label: 'Isolant', color: '#2b6be0' },
        end ? { label: 'Enduit simple', layerId: end.id } : { label: 'Enduit simple', color: '#2faa3a' }
      ]
    };
  }
  function saveLegendCfg(c) { try { localStorage.setItem('qlygocad.legend', JSON.stringify(c)); } catch (e) { } if (typeof scheduleLibSync === 'function') scheduleLibSync(); }
  // Couleur d'une entrée : si elle référence un calque, on prend SA couleur actuelle
  // (donc si tu changes la couleur du calque, la légende suit). Sinon couleur fixe.
  function legendItemColor(it) {
    if (it && it.layerId) { const l = layerById(it.layerId); if (l && l.color) return l.color; }
    return (it && it.color) || '#888888';
  }
  function legendFavColors() {
    const set = [];
    ['color', 'txtcolor', 'hcolor'].forEach(id => { try { loadFavs(id).forEach(c => { if (c && set.indexOf(c) < 0) set.push(c); }); } catch (e) { } });
    (typeof recentColors !== 'undefined' ? recentColors : []).forEach(c => { if (c && set.indexOf(c) < 0) set.push(c); });
    return set.slice(0, 16);
  }
  // Légende HORIZONTALE en haut de la zone APRES (sous le bandeau), façon « ● ISOLANT  ● ENDUIT SIMPLE ».
  function drawLegendBox(ctx, T, ppm, page) {
    const cfg = legendCfg(); if (!cfg.on || !cfg.items || !cfg.items.length) return;
    const tpl = QCAD.layouts[page.template]; if (!tpl || !tpl.planWindows || !tpl.planWindows.length) return;
    const win = tpl.planWindows[tpl.planWindows.length - 1];   // dernière fenêtre = zone APRES
    const fontMm = 3.0, dotR = 1.5, gapDotLabel = 1.8, itemGap = 7;
    let x = win.x + 2;                 // marge gauche dans la zone APRES
    const yMm = win.y + 3.4;           // juste sous le bandeau APRES
    ctx.save(); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.font = '700 ' + (fontMm * ppm) + 'px system-ui,Segoe UI,sans-serif';
    for (const it of cfg.items) {
      const label = (it.label || '').toUpperCase(); if (!label) continue;
      const c = T(x, yMm);
      ctx.beginPath(); ctx.fillStyle = legendItemColor(it); ctx.arc(c.x + dotR * ppm, c.y, dotR * ppm, 0, 2 * Math.PI); ctx.fill();
      ctx.lineWidth = Math.max(0.4, 0.15 * ppm); ctx.strokeStyle = '#333333'; ctx.stroke();
      ctx.fillStyle = '#111111'; ctx.fillText(label, c.x + (dotR * 2 + gapDotLabel) * ppm, c.y);
      const tw = ctx.measureText(label).width / ppm;   // mm
      x += (dotR * 2 + gapDotLabel) + tw + itemGap;
    }
    ctx.restore();
  }
  // Dialogue : libellé + calque référent (couleur suivie) OU couleur fixe (favoris proposés).
  function openLegendDialog() {
    const cfg = legendCfg(), favs = legendFavColors();
    const ov = document.createElement('div'); ov.id = 'legendDlg';
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(8,11,18,.74);display:flex;align-items:center;justify-content:center;font-family:Inter,system-ui,sans-serif';
    const box = document.createElement('div');
    box.style.cssText = 'background:#161b27;border:1px solid #2a3348;max-width:520px;width:94%;padding:24px;color:#e9ebf3;max-height:84vh;overflow:auto';
    const layerOpts = sel => '<option value="">— couleur fixe —</option>' + (scene.layers || []).map(l => '<option value="L:' + l.id + '"' + (sel === l.id ? ' selected' : '') + '>Calque : ' + escHtml(l.name) + '</option>').join('');
    const favBtns = i => favs.map(c => '<button type="button" data-lfav="' + i + '" data-c="' + c + '" title="' + c + '" style="width:18px;height:18px;border:1px solid #2a3348;background:' + c + ';cursor:pointer;border-radius:3px;padding:0"></button>').join('');
    const rowHtml = (it, i) => '<div style="border:1px solid #222a3a;border-radius:7px;padding:11px;margin-bottom:10px">' +
      '<div style="display:flex;align-items:center;gap:9px;margin-bottom:9px">' +
      '<span data-lprev="' + i + '" style="display:inline-block;width:18px;height:18px;border-radius:50%;border:1px solid #2a3348;background:' + legendItemColor(it) + '"></span>' +
      '<input type="text" data-ll="' + i + '" value="' + escHtml(it.label || '') + '" placeholder="Libellé (ex. Isolant)" style="flex:1;padding:8px 10px;background:#1c2130;border:1px solid #2a3348;color:#e9ebf3;font:14px Inter,sans-serif">' +
      '<button data-ld="' + i + '" title="Retirer" style="background:none;border:1px solid #2a3348;color:#ff9b9b;cursor:pointer;padding:6px 9px">✕</button></div>' +
      '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
      '<select data-lsrc="' + i + '" style="padding:7px 9px;background:#1c2130;border:1px solid #2a3348;color:#e9ebf3;font:13px Inter,sans-serif">' + layerOpts(it.layerId || '') + '</select>' +
      '<input type="color" data-lcol="' + i + '" value="' + (it.color || '#cccccc') + '" style="width:36px;height:30px;border:1px solid #2a3348;background:none;padding:0;cursor:pointer"' + (it.layerId ? ' disabled' : '') + '>' +
      '<span style="color:#8892b0;font-size:11px">favoris :</span>' + favBtns(i) + '</div></div>';
    box.innerHTML = '<div style="font:600 17px Inter,sans-serif;margin-bottom:6px">Légende « après travaux »</div>' +
      '<div style="color:#8892b0;font-size:13px;margin-bottom:16px;line-height:1.5">Affichée en haut de la zone APRES. Choisis un <b style="color:#e9ebf3">calque référent</b> (la couleur suivra le calque, même si tu le modifies plus tard) ou une couleur fixe parmi tes favoris.</div>' +
      '<label style="display:flex;align-items:center;gap:9px;margin-bottom:16px;font-size:14px;cursor:pointer"><input type="checkbox" id="lg-on"' + (cfg.on ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:#818cf8"> Afficher la légende sur les pages DP</label>' +
      '<div id="lg-rows">' + cfg.items.map(rowHtml).join('') + '</div>' +
      '<button id="lg-add" style="background:none;border:1px dashed #2a3348;color:#818cf8;cursor:pointer;padding:8px 12px;font:600 13px Inter,sans-serif;margin-top:4px">+ Ajouter une ligne</button>' +
      '<div style="display:flex;gap:9px;margin-top:20px"><button id="lg-save" style="flex:1;padding:12px;border:none;cursor:pointer;color:#fff;font:700 14px Inter,sans-serif;background:linear-gradient(135deg,#6366f1,#818cf8)">Enregistrer</button>' +
      '<button id="lg-cancel" style="padding:12px 16px;border:1px solid #2a3348;cursor:pointer;color:#cdd3e0;background:transparent;font:600 13px Inter,sans-serif">Annuler</button></div>';
    ov.appendChild(box); document.body.appendChild(ov);
    const close = () => { if (ov.parentNode) ov.parentNode.removeChild(ov); };
    const draft = JSON.parse(JSON.stringify(cfg));
    function readRows() {
      box.querySelectorAll('[data-ll]').forEach(el => { const i = +el.dataset.ll; if (draft.items[i]) draft.items[i].label = el.value; });
      box.querySelectorAll('[data-lsrc]').forEach(el => {
        const i = +el.dataset.lsrc; if (!draft.items[i]) return; const v = el.value;
        if (v && v.indexOf('L:') === 0) { draft.items[i].layerId = v.slice(2); delete draft.items[i].color; }
        else { delete draft.items[i].layerId; const ci = box.querySelector('[data-lcol="' + i + '"]'); draft.items[i].color = ci ? ci.value : '#cccccc'; }
      });
      draft.on = box.querySelector('#lg-on').checked;
    }
    function updatePrev(i) { const it = draft.items[i], pv = box.querySelector('[data-lprev="' + i + '"]'); if (pv) pv.style.background = legendItemColor(it); }
    ov.addEventListener('click', e => { if (e.target === ov) close(); });
    box.querySelector('#lg-cancel').onclick = close;
    box.querySelector('#lg-add').onclick = () => { readRows(); draft.items.push({ label: '', color: '#cccccc' }); saveLegendCfg(draft); close(); openLegendDialog(); };
    box.querySelectorAll('[data-ld]').forEach(b => b.onclick = () => { readRows(); draft.items.splice(+b.dataset.ld, 1); if (!draft.items.length) draft.items.push({ label: '', color: '#cccccc' }); saveLegendCfg(draft); close(); openLegendDialog(); });
    box.querySelectorAll('[data-lsrc]').forEach(el => el.addEventListener('change', () => {
      const i = +el.dataset.lsrc, ci = box.querySelector('[data-lcol="' + i + '"]'), isLayer = el.value.indexOf('L:') === 0;
      if (ci) ci.disabled = isLayer;
      if (isLayer) draft.items[i].layerId = el.value.slice(2); else { delete draft.items[i].layerId; if (ci) draft.items[i].color = ci.value; }
      updatePrev(i);
    }));
    box.querySelectorAll('[data-lcol]').forEach(el => el.addEventListener('input', () => { const i = +el.dataset.lcol; delete draft.items[i].layerId; draft.items[i].color = el.value; updatePrev(i); }));
    box.querySelectorAll('[data-lfav]').forEach(b => b.onclick = () => {
      const i = +b.dataset.lfav, c = b.dataset.c, ci = box.querySelector('[data-lcol="' + i + '"]'), sel = box.querySelector('[data-lsrc="' + i + '"]');
      if (ci) { ci.value = c; ci.disabled = false; } if (sel) sel.value = '';
      delete draft.items[i].layerId; draft.items[i].color = c; updatePrev(i);
    });
    box.querySelector('#lg-save').onclick = () => { readRows(); saveLegendCfg(draft); close(); if (activePage !== 'model') paintPage(); echo('Légende enregistrée.'); };
  }
  window.qcadLegend = openLegendDialog;

  function paintPage() {
    const page = pages.find(p => p.id === activePage); if (!page) { activePage = 'model'; return paint(); }
    const L = pageLayout(page), W = view.canvasW, H = view.canvasH;
    R._adapt = c => c;   // les pages mappent déjà leurs couleurs pour le papier blanc
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0d1117'; ctx.fillRect(0, 0, W, H);                         // bureau
    ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillRect(L.Sx0 + 7, L.Sy0 + 7, L.sheetW, L.sheetH); // ombre
    ctx.fillStyle = '#ffffff'; ctx.fillRect(L.Sx0, L.Sy0, L.sheetW, L.sheetH);   // feuille
    // MISE EN PAGE (cartouche DP…) : dessine le gabarit en espace papier, zones de plan laissées blanches.
    if (page.template && QCAD.layouts && QCAD.layouts[page.template]) {
      ctx.save(); ctx.beginPath(); ctx.rect(L.Sx0, L.Sy0, L.sheetW, L.sheetH); ctx.clip();
      drawTemplatePage(ctx, page, L.Sx0, L.Sy0, L.ppmPaper, H, vpDrag ? vpDrag.i : selVp);
      ctx.restore();
      ctx.strokeStyle = '#9aa6bf'; ctx.lineWidth = 1; ctx.strokeRect(L.Sx0, L.Sy0, L.sheetW, L.sheetH);
      $('coords').textContent = 'Mise en page : ' + page.name + ' — glissez dans une zone blanche pour cadrer le plan';
      return;
    }
    const dx0 = L.Sx0 + L.margin * L.ppmPaper, dy0 = L.Sy0 + L.margin * L.ppmPaper;
    const dw = L.sheetW - 2 * L.margin * L.ppmPaper, dh = L.sheetH - 2 * L.margin * L.ppmPaper;
    ctx.save(); ctx.beginPath(); ctx.rect(dx0, dy0, dw, dh); ctx.clip();        // découpe à la zone utile
    // région MODÈLE visible sur la feuille (pour ne dessiner que ça : le plan cadré, pas toute la bibliothèque)
    const wA = R.screenToWorld(L.pageView, dx0, dy0 + dh), wB = R.screenToWorld(L.pageView, dx0 + dw, dy0);
    const mx0 = Math.min(wA.x, wB.x), my0 = Math.min(wA.y, wB.y), mx1 = Math.max(wA.x, wB.x), my1 = Math.max(wA.y, wB.y);
    const vis2 = e => { const b = R._bbox(e); return !(b[2] < mx0 || b[0] > mx1 || b[3] < my0 || b[1] > my1); };
    const lc = id => layerById(id).color;
    const lp = id => { const l = layerById(id); return l.penMm != null ? l.penMm : 0.25; };
    const vs = visibleScene();
    for (const e of vs.entities) if (e.type === 'image' && !e.noPrint && !e.mepTarget && vis2(e)) R.drawImage(ctx, L.pageView, e);
    for (const e of vs.entities) if (e.type === 'hatch' && !e.noPrint && !e.mepTarget && vis2(e)) R.drawHatch(ctx, L.pageView, e, fillCol(e, lc));
    const grp = new Map(), dims = [], txts = [], dashes = [];
    for (const e of vs.entities) {
      const t = e.type; if (t === 'hatch' || t === 'image') continue;
      if (e.noPrint || e.mepTarget || !vis2(e)) continue;
      if (t === 'dim') { dims.push(e); continue; } if (t === 'text') { txts.push(e); continue; }
      const ix = e._ix != null ? e._ix : 0;
      if (e.dash) { dashes.push({ dashEnt: e, maxIdx: ix }); continue; }
      const col = mapColor(e.color || lc(e.layer)), w = Math.max(0.6, (e.penMm != null ? e.penMm : lp(e.layer)) * 1.4), key = col + '|' + w;
      let g = grp.get(key); if (!g) { g = { col, w, list: [], maxIdx: ix }; grp.set(key, g); } g.list.push(e); if (ix > g.maxIdx) g.maxIdx = ix;
    }
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash([]);
    for (const g of Array.from(grp.values()).concat(dashes).sort((x, y) => x.maxIdx - y.maxIdx)) {
      if (g.dashEnt) { const e = g.dashEnt; R.drawEntity(ctx, L.pageView, e, mapColor(e.color || lc(e.layer)), lp(e.layer)); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash([]); continue; }
      ctx.strokeStyle = g.col; ctx.lineWidth = g.w; ctx.beginPath();
      for (const e of g.list) { const p = e.points; if (!p.length) continue; let s = R.worldToScreen(L.pageView, p[0].x, p[0].y); ctx.moveTo(s.x, s.y); for (let i = 1; i < p.length; i++) { s = R.worldToScreen(L.pageView, p[i].x, p[i].y); ctx.lineTo(s.x, s.y); } if (e.closed) ctx.closePath(); }
      ctx.stroke();
    }
    for (const e of dims) R.drawDim(ctx, L.pageView, e, false, mapColor(e.color || lc(e.layer)));
    for (const e of txts) R.drawText(ctx, L.pageView, e, mapColor(e.color || lc(e.layer)));
    ctx.restore();
    ctx.strokeStyle = '#9aa6bf'; ctx.lineWidth = 1; ctx.strokeRect(dx0, dy0, dw, dh); // cadre
    ctx.fillStyle = '#44506b'; ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    // Titre cohérent : « DP04 1-100 · Plan de façade · Façade avant ».
    const planN = PLAN_NAME[page.template];
    const dir = (page.template === 'dp03' || page.template === 'dp04') && page.facade ? '   ·   ' + facadeLabel(page.template, page.facade) : '';
    const planLbl = planN ? '   ·   ' + planN : '';
    ctx.fillText(page.name + planLbl + dir + '   ·   1:' + page.scaleDenom + '   ·   ' + page.paper + ' ' + (page.orientation === 'landscape' ? 'paysage' : 'portrait'), dx0 + 6, dy0 + dh - 6);
    ctx.textAlign = 'start';
    $('coords').textContent = 'Page : ' + page.name;
  }

  // ===== Cotes sur une PAGE : déplacement À LA MAIN (sans toucher au plan Objet) =====
  // La position choisie est propre à CETTE page (page.layoutData.dimOv[id] = { offMm, textT }) :
  // le dessin de l'espace Objet ne bouge pas. Double-clic sur la cote = retour au placement automatique.
  let dimDrag = null, _lastDimClick = { t: 0, ent: null };
  function pageDirty() { dirtySinceSave = true; if (typeof updateActiveTabStar === 'function') updateActiveTabStar(); }
  function hitPageDim(sx, sy) {
    for (let k = _pageDimHits.length - 1; k >= 0; k--) {
      const h = _pageDimHits[k], c = h.clip;
      if (sx < c.x || sx > c.x + c.w || sy < c.y || sy > c.y + c.h) continue;
      const g = G.dimGeometry(h.e), t = R.worldToScreen(h.vw, g.txt.x, g.txt.y);
      const rT = Math.max(9, R.dimHmm(h.e) * h.vw.pxPerMm * 1.6);
      if (Math.hypot(sx - t.x, sy - t.y) < rT) return h;
      const A = R.worldToScreen(h.vw, g.da.x, g.da.y), B = R.worldToScreen(h.vw, g.db.x, g.db.y);
      const dx = B.x - A.x, dy = B.y - A.y, L2 = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((sx - A.x) * dx + (sy - A.y) * dy) / L2));
      if (Math.hypot(sx - (A.x + u * dx), sy - (A.y + u * dy)) < 5) return h;
    }
    return null;
  }
  // Cote JUMELLE dans les autres zones de la page (avant <-> après) : même place dans la case (à quelques
  // centimètres près : l'isolant décale un peu), même direction, longueur proche. Les deux zones peuvent
  // montrer des DESSINS DIFFÉRENTS (maison existante / maison isolée) : on compare en position relative.
  function findDimPartners(h) {
    const info = hh => {
      const e = hh.ent, a = e.points[0], b = e.points[1], d = G.dimDir(e), proj = (b.x - a.x) * d.x + (b.y - a.y) * d.y;
      const m = R.worldToScreen(hh.vw, a.x + d.x * proj / 2, a.y + d.y * proj / 2), c = { x: hh.clip.x + hh.clip.w / 2, y: hh.clip.y + hh.clip.h / 2 };
      const ang = ((Math.atan2(d.y, d.x) * 180 / Math.PI) % 180 + 180) % 180;
      return { rx: m.x - c.x, ry: m.y - c.y, ang, len: Math.abs(proj) * hh.vw.pxPerMm, d };
    };
    const I = info(h), tol = Math.max(14, 0.05 * h.clip.w), best = {};
    _pageDimHits.forEach(hh => {
      if (hh === h || hh.zi === h.zi || hh.page !== h.page) return;
      const J = info(hh), da = Math.min(Math.abs(I.ang - J.ang), 180 - Math.abs(I.ang - J.ang));
      if (da > 6 || Math.abs(I.len - J.len) > 0.15 * I.len + 4) return;
      const dist = Math.hypot(I.rx - J.rx, I.ry - J.ry); if (dist > tol) return;
      if (!best[hh.zi] || dist < best[hh.zi].dist) best[hh.zi] = { hit: hh, dist, sign: (I.d.x * J.d.x + I.d.y * J.d.y) >= 0 ? 1 : -1 };
    });
    return Object.keys(best).map(k => best[k]);
  }
  function dragPageDim(sx, sy) {
    const D = dimDrag, h = D.hit, e = h.ent, raw = R.screenToWorld(h.vw, sx, sy);
    const a = e.points[0], b = e.points[1], d = G.dimDir(e), nx = -d.y, ny = d.x;
    const proj = ((b.x - a.x) * d.x + (b.y - a.y) * d.y) || 1, dxw = raw.x - D.raw0.x, dyw = raw.y - D.raw0.y;
    const off = D.off0 + dxw * nx + dyw * ny;   // s'éloigne / se rapproche du trait (ou passe de l'autre côté)
    let t = D.t0 + (dxw * d.x + dyw * d.y) / proj;   // glisse le long de la ligne
    t = Math.max(-1, Math.min(2, t)); if (Math.abs(t - 0.5) * Math.abs(proj) < R.dimHmm(h.e)) t = 0.5;   // aimant au centre
    if (!e.qid) e.qid = 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const ld = h.page.layoutData = h.page.layoutData || {}; ld.dimOv = ld.dimOv || {};
    if (D.all) {   // Maj : la cote ET sa jumelle des autres zones (avant / après), même écart au trait, même position
      const keys = [dimOvKey(h.page, e.qid, h.zi)].concat(D.partners.map(q => { if (!q.hit.ent.qid) q.hit.ent.qid = 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); return dimOvKey(h.page, q.hit.ent.qid, q.hit.zi); }));
      ld.dimOv[keys[0]] = { offMm: off, textT: t, all: true, pairs: keys };
      D.partners.forEach((q, j) => { ld.dimOv[keys[j + 1]] = { offMm: q.sign * off, textT: q.sign > 0 ? t : 1 - t, all: true, pairs: keys }; });
    } else ld.dimOv[dimOvKey(h.page, e.qid, h.zi)] = { offMm: off, textT: t };   // cette zone seulement
    D.moved = true; pageDirty(); paintPage();
  }
  // ===== ANALYSE AUTOMATIQUE des cotes d'une page (proposée à l'ouverture de la page) =====
  function analyzePageDims(page, stOverride) {
    const tpl = page && QCAD.layouts[page.template]; if (!tpl) return null;
    const pm = paperMm(page), wins = tpl.planWindows || []; ensureViewports(page, tpl);
    let n = 0, stuck = 0, small = 0;
    wins.forEach((w, i) => {
      const vp = resolvedVp(page, i, w), vw = vpView(page, 0, 0, 1, pm.h, w, vp), clip = { x: w.x, y: w.y, w: w.w, h: w.h };
      const Z = zoneDims(page, vw, clip, 1, pageScale(page), true, stOverride, i);
      n += Z.dims.length;
      Z.placed.forEach(r => { if (r.stuck) stuck++; if (R.dimHmm(r.e) / Z.sdEff < 1.8 - 1e-6) small++; });
    });
    return { n, stuck, small };
  }
  const _adviceSeen = new Set();
  function closeDimAdvice() { const d = $('dimAdvice'); if (d) d.remove(); }
  function suggestPageDims(page, force) {
    if (!page || !page.template || !QCAD.layouts[page.template]) return;
    const sc = pageScale(page), cur = scaleStyles[String(sc)] || {};
    const now = analyzePageDims(page);
    if (!now || !now.n) { if (force) echo('📏 Aucune cote dans les zones de cette page.'); return; }
    const sig = page.id + '|' + (page.facade || '') + '|' + sc + '|' + JSON.stringify(cur) + '|' + now.stuck + '|' + now.small;
    if (!now.stuck && !now.small) { if (force) echo('✅ Analyse des cotes : les ' + now.n + ' cotes de ' + page.name + ' passent toutes.'); return; }
    if (!force && (_adviceSeen.has(sig) || (page.layoutData && page.layoutData.dimAdviceOff === sig))) return;   // « Plus tard » : on ne redemande pas
    // Plus GRANDE taille de texte pour laquelle toutes les cotes trouvent une place lisible.
    let best = null;
    for (const z of [2.5, 2.2, 2, 1.8, 1.6, 1.5]) {   // 2,5 mm = hauteur standard d’une cote, plafond raisonnable sur A4
      const r = analyzePageDims(page, Object.assign({}, cur, { dimMm: z, autoDim: true }));
      if (!best || r.stuck < best.r.stuck) best = { z, r };
      if (r.stuck === 0) { best = { z, r }; break; }
    }
    closeDimAdvice();
    const same = cur.dimMm === best.z && cur.autoDim !== false, f = x => String(x).replace('.', ',');
    const pb = []; if (now.stuck) pb.push(now.stuck + ' cote(s) illisible(s) ou qui se chevauchent'); if (now.small) pb.push(now.small + ' cote(s) trop petite(s) à l’impression (moins de 1,8 mm)');
    const el = document.createElement('div'); el.id = 'dimAdvice';
    el.style.cssText = 'position:fixed;bottom:120px;left:50%;transform:translateX(-50%);z-index:9000;background:#161b27;border:1px solid #eda020;border-radius:10px;padding:14px 18px;max-width:600px;width:92%;color:#e9ebf3;font:13px Inter,system-ui,sans-serif;box-shadow:0 14px 40px rgba(0,0,0,.55)';
    const btn = 'padding:8px 12px;border-radius:7px;cursor:pointer;font:600 13px Inter,sans-serif;';
    el.innerHTML = '<div style="font-weight:700;font-size:14px;margin-bottom:6px">📏 Analyse automatique des cotes — ' + escHtml(page.name) + ' (1:' + sc + ')</div>' +
      '<div style="color:#cdd3e0;line-height:1.5">' + pb.join(' · ') + '.<br>' +
      (same ? 'Le réglage actuel est déjà le meilleur possible : ' : 'Proposition : texte des cotes <b>' + f(best.z) + ' mm</b> + placement automatique → ') +
      (best.r.stuck ? 'il resterait <b>' + best.r.stuck + '</b> cote(s) à placer à la main (cercle orange : glissez-la sur la page).' : '<b>toutes les cotes passent</b>.') + '</div>' +
      '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">' +
      (same ? '' : '<button data-k="ok" style="' + btn + 'border:none;background:#eda020;color:#111">Appliquer</button>') +
      '<button data-k="set" style="' + btn + 'border:1px solid #2a3348;background:transparent;color:#cdd3e0">⚙ Régler…</button>' +
      '<button data-k="no" style="' + btn + 'border:1px solid #2a3348;background:transparent;color:#cdd3e0">Plus tard</button></div>';
    document.body.appendChild(el);
    const ok = el.querySelector('[data-k="ok"]');
    if (ok) ok.onclick = () => {
      const st = Object.assign({}, cur, { dimMm: best.z }); delete st.autoDim; scaleStyles[String(sc)] = st;
      closeDimAdvice(); pageDirty(); syncPageBar(); paintPage();
      const r = analyzePageDims(page);
      echo(r.stuck ? '⚙ Cotes 1:' + sc + ' réglées à ' + f(best.z) + ' mm — ' + r.stuck + ' cote(s) à placer à la main (cercle orange).' : '✅ Cotes 1:' + sc + ' réglées à ' + f(best.z) + ' mm : toutes les cotes de ' + page.name + ' passent.');
    };
    el.querySelector('[data-k="set"]').onclick = () => { closeDimAdvice(); openScaleStyleDialog(sc); };
    el.querySelector('[data-k="no"]').onclick = () => { _adviceSeen.add(sig); page.layoutData = page.layoutData || {}; page.layoutData.dimAdviceOff = sig; closeDimAdvice(); };
  }
  function pageMouseDown(e) {
    const page = pages.find(p => p.id === activePage);
    // Double-clic molette = réinitialiser la vue de la feuille (zoom/pan).
    if (e.button === 1) { const now = Date.now(); if (now - lastMidDown < 250 && page) { lastMidDown = 0; page._z = 1; page._ox = 0; page._oy = 0; paintPage(); echo('Vue de la feuille réinitialisée.'); e.preventDefault(); return; } lastMidDown = now; }
    // MOLETTE enfoncée = se déplacer sur la feuille, toujours (même cases verrouillées / zones reliées).
    if (e.button === 1) { e.preventDefault(); pageDrag = { sx: e.clientX, sy: e.clientY }; cv.style.cursor = 'grabbing'; return; }
    // Clic sur l'encadré EMPRISE AU SOL : on le déplace sur la feuille.
    if (e.button === 0 && page && page.template && _empHit && _empHit.page === page.id) {
      const r0 = cv.getBoundingClientRect(), sx0 = e.clientX - r0.left, sy0 = e.clientY - r0.top, h = _empHit;
      if (sx0 >= h.x && sx0 <= h.x + h.w && sy0 >= h.y && sy0 <= h.y + h.h) { empDrag = { sx: e.clientX, sy: e.clientY, x0: h.pos.x, y0: h.pos.y, ppm: h.ppm, moved: false }; cv.style.cursor = 'move'; return; }
    }
    // Clic sur une COTE de la page : on la déplace à la main (double-clic = placement auto).
    if (e.button === 0 && page && page.template) {
      const r0 = cv.getBoundingClientRect(), sx0 = e.clientX - r0.left, sy0 = e.clientY - r0.top, h = hitPageDim(sx0, sy0);
      if (h) {
        const now = Date.now();
        if (_lastDimClick.ent === h.ent && now - _lastDimClick.t < 350) {
          _lastDimClick = { t: 0, ent: null };
          const ov = page.layoutData && page.layoutData.dimOv, q = h.ent.qid;
          if (ov && q) {
            const kz = dimOvKey(page, q, h.zi);
            if (ov[kz] && ov[kz].pairs) { ov[kz].pairs.slice().forEach(k => delete ov[k]); echo('↺ Cote ' + G.dimGeometry(h.e).text + ' et sa jumelle remises en placement automatique.'); }
            else if (e.shiftKey || (!ov[kz] && ov[q])) { delete ov[q]; Object.keys(ov).forEach(k => { if (k.indexOf(q + '@') === 0) delete ov[k]; }); findDimPartners(h).forEach(p2 => { const k2 = p2.hit.ent.qid && dimOvKey(page, p2.hit.ent.qid, p2.hit.zi); if (k2 && ov[k2]) delete ov[k2]; }); echo('↺ Cote ' + G.dimGeometry(h.e).text + ' remise en placement automatique dans toutes les zones.'); }
            else if (ov[kz]) { delete ov[kz]; echo('↺ Cote ' + G.dimGeometry(h.e).text + ' : cette zone revient au placement ' + (ov[q] ? 'commun (point vert)' : 'automatique') + '.'); }
            pageDirty(); paintPage();
          }
          return;
        }
        _lastDimClick = { t: now, ent: h.ent };
        dimDrag = { hit: h, raw0: R.screenToWorld(h.vw, sx0, sy0), off0: h.e.offMm || 800, t0: (h.e.textT != null ? h.e.textT : 0.5), moved: false, all: !!e.shiftKey, partners: e.shiftKey ? findDimPartners(h) : [] };
        if (e.shiftKey) echo(dimDrag.partners.length ? '🟢 Cote ' + G.dimGeometry(h.e).text + ' + sa jumelle de l’autre zone : elles bougent ensemble.' : 'ℹ Aucune cote jumelle trouvée dans l’autre zone : seule celle-ci bouge.');
        cv.style.cursor = 'move'; return;
      }
    }
    // Sur une mise en page : un clic DANS une zone blanche = cadrage du plan (glisser).
    // Sauf si les cases sont VERROUILLÉES (positions figées : les plans se placent tout seuls).
    if (page && page.template && QCAD.layouts[page.template] && !(page.layoutData && page.layoutData.vpLocked)) {
      const L = pageLayout(page), tpl = QCAD.layouts[page.template], wins = tpl.planWindows || [];
      const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
      const T = (xmm, ymm) => ({ x: L.Sx0 + xmm * L.ppmPaper, y: L.Sy0 + ymm * L.ppmPaper });
      const vps = ensureViewports(page, tpl);
      for (let i = 0; i < wins.length; i++) {
        const w = wins[i], a = T(w.x, w.y), b = T(w.x + w.w, w.y + w.h);
        if (sx >= a.x && sx <= b.x && sy >= a.y && sy <= b.y) {
          selVp = i;   // zone sélectionnée : contour jaune
          if (mepRectFor(page.template, page.scaleDenom, page.facade || '', i)) { cv.style.cursor = 'default'; echo('🔗 Zone ' + (i + 1) + ' pilotée par un rectangle (calque « Zones liées ») — ajuste le rectangle en Objet.'); paintPage(); return; }
          const sd = (vps[i].sd || page.scaleDenom);
          vpDrag = { i, sx: e.clientX, sy: e.clientY, cx: vps[i].cx, cy: vps[i].cy, ppmView: L.ppmPaper / sd };
          cv.style.cursor = 'move'; echo('🟡 Zone ' + (i + 1) + ' sélectionnée — glissez pour cadrer, molette pour zoomer dans la zone.'); paintPage(); return;
        }
      }
    }
    selVp = -1;   // clic hors zone : on désélectionne
    pageDrag = { sx: e.clientX, sy: e.clientY }; cv.style.cursor = 'grabbing';
  }
  function pageMouseMove(e) {
    if (empDrag) {
      const page = pages.find(p => p.id === activePage); if (!page) return;
      page.layoutData = page.layoutData || {};
      page.layoutData.empPos = { x: empDrag.x0 + (e.clientX - empDrag.sx) / empDrag.ppm, y: empDrag.y0 + (e.clientY - empDrag.sy) / empDrag.ppm };
      empDrag.moved = true; paintPage(); return;
    }
    if (!vpDrag && !pageDrag && !dimDrag && _empHit && _empHit.page === activePage) {
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, h = _empHit;
      if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) { cv.style.cursor = 'move'; $('coords').textContent = 'Emprise au sol — glisser pour déplacer l’encadré'; return; }
    }
    if (dimDrag) { const r = cv.getBoundingClientRect(); dragPageDim(e.clientX - r.left, e.clientY - r.top); return; }
    if (!vpDrag && !pageDrag) {   // survol d'une cote : curseur « déplacer » + aide
      const pg = pages.find(p => p.id === activePage);
      if (pg && pg.template) { const r = cv.getBoundingClientRect(), h = hitPageDim(e.clientX - r.left, e.clientY - r.top); cv.style.cursor = h ? 'move' : 'grab'; if (h) $('coords').textContent = 'Cote ' + G.dimGeometry(h.e).text + ' — glisser : cette zone · Maj + glisser : avant ET après · double-clic : placement automatique (le plan Objet ne bouge pas)'; }
    }
    if (vpDrag) {
      const page = pages.find(p => p.id === activePage); if (!page) return;
      const vps = page.layoutData.viewports; const dxs = e.clientX - vpDrag.sx, dys = e.clientY - vpDrag.sy;
      vps[vpDrag.i].cx = vpDrag.cx - dxs / vpDrag.ppmView; vps[vpDrag.i].cy = vpDrag.cy + dys / vpDrag.ppmView;
      syncViewports(page, vpDrag.i);   // zones liées : l'autre case suit le même cadrage
      paintPage(); return;
    }
    if (!pageDrag) return;
    const page = pages.find(p => p.id === activePage); if (!page) return;
    const dxs = e.clientX - pageDrag.sx, dys = e.clientY - pageDrag.sy; pageDrag.sx = e.clientX; pageDrag.sy = e.clientY;
    if (page.template) { page._ox = (page._ox || 0) + dxs; page._oy = (page._oy || 0) + dys; paintPage(); return; }   // déplace la FEUILLE
    const L = pageLayout(page);
    page.offX -= dxs / L.ppm; page.offY += dys / L.ppm; paintPage();
  }
  function setActivePage(id) {
    activePage = id; selVp = -1; renderPageTabs();
    const pb = $('pagebar');
    if (id === 'model') { cv.style.cursor = 'none'; if (pb) pb.style.display = 'none'; paint(); }
    else { cv.style.cursor = 'grab'; if (pb) { pb.style.display = 'flex'; syncPageBar(); } paintPage(); }
    closeDimAdvice();
    if (id !== 'model') setTimeout(() => { if (activePage === id) { try { suggestPageDims(pages.find(p => p.id === id)); } catch (err) { } } }, 300);
  }
  function renderPageTabs() {
    const bar = $('pagetabs'); if (!bar) return; bar.innerHTML = '';
    const objetActive = activePage === 'model';
    // Menu déroulant : aller DIRECTEMENT à une page sans faire défiler les onglets.
    const sel = document.createElement('select'); sel.className = 'ptab-select'; sel.title = 'Aller à une page / présentation';
    const opt = (val, label, on) => { const o = document.createElement('option'); o.value = val; o.textContent = label; if (on) o.selected = true; return o; };
    sel.appendChild(opt('model', '📐 Objet', objetActive && objSpace === 'classic'));
    sel.appendChild(opt('model:plans', '🏗 Objet plans', objetActive && objSpace === 'plans'));
    pages.forEach(p => sel.appendChild(opt(p.id, '📄 ' + p.name, activePage === p.id)));
    sel.onchange = () => { if (sel.value === 'model:plans') goSpace('plans'); else if (sel.value === 'model') goSpace('classic'); else setActivePage(sel.value); };
    bar.appendChild(sel);
    const mk = (label, on, fn) => { const b = document.createElement('button'); b.className = 'ptab' + (on ? ' active' : ''); b.textContent = label; b.onclick = fn; return b; };
    // Clic droit sur une page DP = l'exporter en PDF (tout, ou choisir les pages).
    const ctx = (el, p) => { if (p.template && QCAD.layouts[p.template]) { el.title = 'Clic droit : exporter en PDF'; el.addEventListener('contextmenu', ev => { ev.preventDefault(); ev.stopPropagation(); showPageExportMenu(p, ev.clientX, ev.clientY); }); } return el; };
    // 2 Objets : 📐 dessin classique · 🏗 création de plans (chacun ses traits, ses pages / PDF suivent l'Objet affiché)
    { const b1 = mk('📐 Objet', objetActive && objSpace === 'classic', () => goSpace('classic')); b1.title = 'Objet du DESSIN CLASSIQUE (tes traits) — les pages / PDF affichent cet Objet quand il est actif';
      const b2 = mk('🏗 Objet plans', objetActive && objSpace === 'plans', () => goSpace('plans')); b2.title = 'Objet de la CRÉATION DE PLANS (plans générés, posés dans ton tableau) — les pages / PDF affichent cet Objet quand il est actif';
      if (!objetActive) (objSpace === 'plans' ? b2 : b1).classList.add('ptab-space');
      bar.appendChild(b1); bar.appendChild(b2);
      const st = (scene.lnkOn || {})[objSpace], r = mk(st === false ? '🔁 Recopie : non' : '🔁 Recopie auto', false, () => lnkToggle());
      r.classList.add('ptab-lnk'); if (st !== false) r.classList.add('on');
      r.title = st === false ? 'Recopie automatique ÉTEINTE dans cet Objet — clic pour l’activer (les rangées AVANT / APRÈS du tableau se recopient dans les cases 1:100, 1:150, 1:200…)' : 'Recopie automatique : ce que tu dessines dans les rangées AVANT / APRÈS du tableau se recopie tout seul dans les cases du dessous (copies verrouillées) — clic pour l’éteindre dans cet Objet';
      bar.appendChild(r); }
    pages.forEach(p => {
      if (p.template === 'dp03' || p.template === 'dp04') bar.appendChild(ctx(mkFacadeTab(p), p));
      else bar.appendChild(ctx(mk(p.name, activePage === p.id, () => setActivePage(p.id)), p));
    });
    const add = document.createElement('button'); add.className = 'ptab add'; add.textContent = '＋'; add.title = 'Nouvelle mise en page (DP…) ou page vierge';
    add.onclick = (ev) => { ev.stopPropagation(); togglePageMenu(add); }; bar.appendChild(add);
  }
  // DP03 (plan de coupe) et DP04 (plan de façade) : plusieurs façades/pignons par échelle,
  // sélectionnées via un menu déroulant au survol de l'onglet (évite 1 onglet par façade).
  // Noms cohérents : DP02 = plan de masse · DP03 = plan de coupe · DP04 = plan de façade.
  const DIRS = ['avant', 'arriere', 'pignon-d', 'pignon-g'];
  const PLAN_NAME = { dp02: 'Plan de masse', dp03: 'Plan de coupe', dp04: 'Plan de façade' };
  // Libellé d'une vue : « Façade avant », « Coupe arrière », « Pignon droit »…
  function facadeLabel(template, k) {
    if (k === 'pignon-d') return 'Pignon droit';
    if (k === 'pignon-g') return 'Pignon gauche';
    const prefix = template === 'dp03' ? 'Coupe' : 'Façade';
    return prefix + ' ' + (k === 'arriere' ? 'arrière' : 'avant');
  }
  function facadeShort(p) { return facadeLabel(p.template, p.facade || 'avant'); }
  // Orientation de la vue, indépendante du type de plan : « Face avant / arrière »,
  // « Pignon gauche / droit » — pour le sous-titre du cartouche DP03/DP04.
  function dirLabel(k) {
    if (k === 'pignon-d') return 'Pignon droit';
    if (k === 'pignon-g') return 'Pignon gauche';
    return k === 'arriere' ? 'Façade arrière' : 'Façade avant';
  }
  // Libellé d'une « case » reliable : « DP04 · Façade avant · 1:100 · Zone 1 ».
  function slotLabel(template, scale, facade, win) {
    const dpN = { dp02: 'DP02', dp03: 'DP03', dp04: 'DP04' }[template] || template;
    return dpN + (facade ? ' · ' + dirLabel(facade) : '') + ' · 1:' + scale + ' · Zone ' + (win + 1);
  }
  // Toutes les cases reliables, à partir des pages DP existantes (× façades × 2 zones).
  function mepSlotOptions() {
    const scales = { dp02: new Set(), dp03: new Set(), dp04: new Set() };
    pages.forEach(p => { if (p.template && scales[p.template]) scales[p.template].add(p.scaleDenom); });
    const facFor = t => t === 'dp02' ? [''] : DIRS;
    const opts = [];
    ['dp02', 'dp03', 'dp04'].forEach(t => {
      [...scales[t]].sort((a, b) => b - a).forEach(sc => {
        facFor(t).forEach(fac => { [0, 1].forEach(win => { opts.push({ key: [t, sc, fac, win].join('|'), label: slotLabel(t, sc, fac, win) }); }); });
      });
    });
    return opts;
  }
  function mkFacadeTab(p) {
    if (!p.facade) p.facade = 'avant';
    const wrap = document.createElement('div'); wrap.className = 'ptab-wrap';
    const b = document.createElement('button'); b.className = 'ptab' + (activePage === p.id ? ' active' : '');
    b.innerHTML = escHtml(p.name) + ' · <b>' + escHtml(facadeShort(p)) + '</b> ▾';
    b.onclick = () => setActivePage(p.id);
    wrap.appendChild(b);
    const menu = document.createElement('div'); menu.className = 'ptab-fac';
    DIRS.forEach(k => {
      const lbl = facadeLabel(p.template, k);
      const it = document.createElement('div'); it.className = 'ptab-fac-it' + (p.facade === k ? ' on' : '');
      it.textContent = lbl;
      it.onclick = (e) => { e.stopPropagation(); p.facade = k; renderPageTabs(); setActivePage(p.id); echo('Vue « ' + p.name + ' · ' + lbl + ' ».'); };
      menu.appendChild(it);
    });
    wrap.appendChild(menu);
    // Position FIXE au survol : le menu s'affiche AU-DESSUS de l'onglet sans être coupé par la barre.
    let hideT = null;
    const show = () => { if (hideT) { clearTimeout(hideT); hideT = null; } menu.style.display = 'block'; const r = b.getBoundingClientRect(); const mh = menu.offsetHeight; menu.style.left = Math.max(6, r.left) + 'px'; menu.style.top = Math.max(6, r.top - mh - 4) + 'px'; };
    const hide = () => { hideT = setTimeout(() => { menu.style.display = 'none'; }, 120); };
    wrap.addEventListener('mouseenter', show); wrap.addEventListener('mouseleave', hide);
    menu.addEventListener('mouseenter', show); menu.addEventListener('mouseleave', hide);
    return wrap;
  }
  // Menu « nouvelle mise en page » ancré AU-DESSUS du bouton ＋ (la barre des pages est en bas)
  function openPageMenu(btn) {
    const m = $('ptmenu'); if (!m) return; m.classList.add('open');
    const r = btn.getBoundingClientRect(), mw = m.offsetWidth || 240, mh = m.offsetHeight || 180;
    m.style.left = Math.max(6, Math.min(r.left, window.innerWidth - mw - 6)) + 'px';
    m.style.top = Math.max(6, r.top - mh - 4) + 'px';   // au-dessus du bouton
  }
  function closePageMenu() { const m = $('ptmenu'); if (m) m.classList.remove('open'); }
  function togglePageMenu(btn) { const m = $('ptmenu'); if (m && m.classList.contains('open')) closePageMenu(); else openPageMenu(btn); }
  function createPage() {
    const name = (prompt('Nom de la page (ex. DP02, DP04) :', 'DP0' + (pages.length + 2)) || '').trim(); if (!name) return;
    const page = { id: 'page-' + Date.now(), name, paper: $('paper').value || 'A4', orientation: $('orient').value || 'landscape', scaleDenom: scaleDenom() || 100, offX: 0, offY: 0 };
    pages.push(page); activePage = page.id; fitPageScale(); setActivePage(page.id); echo('Page « ' + name + ' » créée — elle affiche ton dessin.');
  }
  // Crée une mise en page à partir d'un gabarit (cartouche DP…), à l'échelle demandée.
  // Les zones de plan sont laissées BLANCHES : l'utilisateur y insère ses plans.
  // Pages standard DP02/DP03/DP04 aux échelles demandées (créées à l'ouverture du plan de base).
  const DP_PAGES = [
    ['dp02', [1000, 500, 250, 200]],
    ['dp03', [200, 150, 100]],
    ['dp04', [150, 100]],
  ];
  function ensureDpPages() {
    pages = [];
    for (const [key, scales] of DP_PAGES) {
      const tpl = QCAD.layouts && QCAD.layouts[key]; if (!tpl) continue;
      const baseN = (tpl.name.split(' ')[0] || 'DP');
      for (const sc of scales) {
        pages.push({ id: 'page-' + key + '-' + sc, name: baseN + ' 1-' + sc, paper: tpl.paper || 'A4', orientation: tpl.orientation || 'portrait', scaleDenom: sc, offX: 0, offY: 0, template: key, layoutData: Object.assign({}, tpl.defaults, { scaleDenom: sc }) });
      }
    }
  }
  function createLayout(key, denom) {
    const tpl = QCAD.layouts && QCAD.layouts[key]; if (!tpl) { echo('Gabarit inconnu.'); return; }
    const sc = denom || (tpl.defaults && tpl.defaults.scaleDenom) || 500;
    const base = (tpl.name.split(' ')[0] || 'DP');
    const page = { id: 'page-' + Date.now() + '-' + sc, name: base + ' 1-' + sc, paper: tpl.paper || 'A4', orientation: tpl.orientation || 'portrait', scaleDenom: sc, offX: 0, offY: 0, template: key, layoutData: Object.assign({}, tpl.defaults, { scaleDenom: sc }) };
    pages.push(page); activePage = page.id; renderPageTabs(); setActivePage(page.id);
    echo('🗂️ Mise en page « ' + page.name + ' » (1:' + sc + ') créée — zone de plan laissée BLANCHE.');
  }
  // Édition des champs du cartouche — PANNEAU INTÉGRÉ (plus de pop-up navigateur).
  function closeFieldsPanel() { const p = $('fieldsPanel'); if (p) p.style.display = 'none'; }
  function editLayoutFields() {
    const page = pages.find(p => p.id === activePage); if (!page || !page.template) { echo('Ouvre d’abord une mise en page (bouton ＋ en bas).'); return; }
    const tpl = QCAD.layouts[page.template]; const d = page.layoutData || (page.layoutData = Object.assign({}, tpl.defaults));
    const vps = ensureViewports(page, tpl);
    const box = $('fieldsPanel'); if (!box) return;
    const esc = s => String(s == null ? '' : s).replace(/"/g, '&quot;');
    const txt = (lbl, k) => '<div class="fp-row"><label>' + lbl + '</label><input type="text" data-k="' + k + '" value="' + esc(d[k]) + '"></div>';
    let html = '<div class="fp-head"><b>Modifier les champs — ' + escHtml(page.name) + '</b><button id="fp-close" title="Fermer">✕</button></div><div class="fp-body">';
    html += '<div class="fp-sec">Informations</div>';
    // Le nom client est CENTRALISÉ (bouton « 👤 Client » en haut) et s'applique à
    // toutes les pages -> plus de champ par page ici.
    html += '<div class="fp-row" style="font-size:11px;color:var(--muted)">Client : « ' + escHtml(clientLabel() || '(vide)') + ' » — modifiable via le bouton 👤 Client (appliqué à toutes les pages).</div>';
    html += txt('Numéro DP', 'dpNum') + txt('Titre', 'dpTitle');
    html += '<div class="fp-sec">Emprise au sol</div>';
    html += txt('Avant travaux (m²)', 'empAvant') + txt('Après travaux (m²)', 'empApres') + txt('Surface créée (m²)', 'empCreee');
    html += '<div class="fp-sec">Pied de page</div>' + txt('Note', 'footer');
    html += '<div class="fp-sec">Charte (société)</div>';
    html += '<div class="fp-row"><label>Couleur des bandeaux</label><input type="color" data-k="bandColor" value="' + esc(d.bandColor || '#07367e') + '"></div>';
    html += '<div class="fp-sec">Cadrage des plans</div>';
    (tpl.planWindows || []).forEach((w, i) => { html += '<div class="fp-vp"><label style="flex:0 0 150px;font-size:12px;color:var(--muted)">Zone ' + (i + 1) + '</label><button data-vp-center="' + i + '">🎯 Centrer sur le dessin</button></div>'; });
    html += '<div style="font-size:11px;color:var(--muted);margin-top:4px">Astuce : glisse directement dans une zone blanche de la feuille pour positionner le plan.</div>';
    html += '</div>';
    box.innerHTML = html; box.style.display = 'flex';
    box.querySelector('#fp-close').onclick = closeFieldsPanel;
    box.querySelectorAll('input[data-k]').forEach(inp => {
      const apply = () => { d[inp.dataset.k] = inp.value; paintPage(); };
      inp.oninput = apply; inp.onchange = apply;
    });
    box.querySelectorAll('[data-vp-center]').forEach(btn => btn.onclick = () => {
      const i = +btn.dataset.vpCenter, f = modelFocus();
      vps[i].cx = f.cx; vps[i].cy = f.cy; paintPage(); echo('Zone ' + (i + 1) + ' centrée sur le dessin.');
    });
    echo('Modifie les champs du cartouche — tout se met à jour en direct.');
  }
  function centerPage() {
    const page = pages.find(p => p.id === activePage); if (!page) return;
    const b = G.bounds(visibleScene()); const pm = paperMm(page), usableW = pm.w - 20, usableH = pm.h - 20;
    const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
    page.offX = cx - usableW / 2 * page.scaleDenom; page.offY = cy - usableH / 2 * page.scaleDenom; paintPage();
  }
  function fitPageScale() {
    const page = pages.find(p => p.id === activePage); if (!page) return;
    const b = G.bounds(visibleScene());
    if (b.w || b.h) {
      const pm = paperMm(page), usableW = pm.w - 20, usableH = pm.h - 20;
      const need = Math.max(b.w / usableW, b.h / usableH) * 1.12;
      const nice = [20, 50, 100, 200, 500, 1000, 2000]; page.scaleDenom = nice.find(x => x >= need) || Math.ceil(need);
    }
    centerPage(); syncPageBar();
  }
  async function printPage() {
    const page = pages.find(p => p.id === activePage); if (!page) { plot(); return; }
    // Mise en page à gabarit (DP…) : on IMPRIME EXACTEMENT CE QUI EST À L'ÉCRAN
    // (cartouche + plans cadrés), en rasterisant la feuille haute résolution -> A4.
    if (page.template && QCAD.layouts[page.template]) { return printTemplatePage(page); }
    const vs = printableScene(); if (!vs.entities.length) { echo('Page vide.'); return; }
    const doc = QCAD.exportPdf(vs, { scaleDenom: page.scaleDenom, paper: page.paper, orientation: page.orientation, title: page.name, frameX: page.offX, frameY: page.offY });
    await savePdfBytes(doc.toBytes(), 'qlygocad_' + page.name + '.pdf');
  }
  // Rendu haute résolution de la feuille (identique à l'écran) puis fenêtre d'impression
  // au format A4 exact -> « Enregistrer au format PDF » sort le bon résultat.
  // Rend UNE page-gabarit (cartouche + fenêtres de plan) en VECTORIEL dans une page du
  // PdfDoc : traits et textes restent 100 % NETS à n'importe quel zoom (fini le JPEG
  // pixelisé). On rejoue exactement le dessin écran via l'adaptateur Canvas->PDF, dans un
  // repère papier en POINTS (U.mmToPt(1) pt/mm) -> WYSIWYG, mesurable à la règle.
  function renderTemplateVector(doc, page, first) {
    const pm = paperMm(page), wPt = U.mmToPt(pm.w), hPt = U.mmToPt(pm.h);
    const pg = first ? doc.page : doc.addPage(wPt, hPt);
    pg.w = wPt; pg.h = hPt;
    pg.ops.push('1 J 1 j');   // bouts/jointures arrondis (comme à l'écran : lineCap/Join round)
    const meas = document.createElement('canvas').getContext('2d');
    const vc = new QCAD.pdf.VectorCanvas(pg, meas, hPt);
    try { if (page.template && QCAD.layouts[page.template]) ensureViewports(page, QCAD.layouts[page.template]); } catch (e) { }
    const prevAdapt = R._adapt; R._adapt = c => c;      // couleurs fidèles (papier blanc)
    drawTemplatePage(vc, page, 0, 0, U.mmToPt(1), hPt, -1, true);   // printMode=true -> pas de cadre de case
    R._adapt = prevAdapt;
    return pg;
  }
  function templatePageBytes(page) {
    const pm = paperMm(page), doc = new QCAD.pdf.PdfDoc(U.mmToPt(pm.w), U.mmToPt(pm.h));
    renderTemplateVector(doc, page, true);
    return doc.toBytes();
  }
  async function printTemplatePage(page) {
    if (!dpGate([page.template])) return;
    // Fichier PDF VECTORIEL de la feuille, enregistré à l'emplacement CHOISI
    // (plus de fenêtre d'impression bloquée, et on choisit où il va).
    await savePdfBytes(templatePageBytes(page), 'qlygocad_' + page.name + '.pdf');
  }
  // Ordre « façade » : avant, arrière, pignon gauche, pignon droit, puis le reste.
  function facadeRank(name) {
    const n = (name || '').toLowerCase();
    if (/avant/.test(n)) return 0;
    if (/arri[eè]/.test(n)) return 1;
    if (/pignon/.test(n) && /(gauche|\bg\b)/.test(n)) return 2;
    if (/pignon/.test(n) && /(droit|\bd\b)/.test(n)) return 3;
    if (/pignon/.test(n)) return 2.5;
    return 5;
  }
  // ================= PUBLIER (comme « Publier » d'AutoCAD) =================
  // Liste de TOUTES les mises en page ; on coche, on réordonne (↑↓) ; sortie en UN seul PDF
  // (pages à la suite) ou UN PDF PAR PAGE ; destination : l'ordinateur et/ou le dossier QLYGO
  // (classé « DP réalisée »). La sélection et l'ordre sont retenus DANS le plan (pubSel/pubOrder),
  // comme la liste de feuilles d'AutoCAD.
  function dpInfo(name) {
    const n = String(name || ''), m = /\bDP\s*0?(\d{1,2})\b/i.exec(n);
    const num = m ? parseInt(m[1], 10) : 99;
    const code = m ? 'DP' + String(num).padStart(2, '0') : '';
    const desc = n.replace(/\bDP\s*0?\d{1,2}\b/i, '').replace(/\b1\s*[-\/:]\s*\d+\b/, '').replace(/\s{2,}/g, ' ').trim();
    return { num, code, desc };
  }
  // Nom de fichier SÛR partout (Windows, navigateur, envoi au serveur, mairie) : accents retirés
  // (« Façade » -> « Facade »), caractères spéciaux remplacés. Un accent pouvait faire tomber le nom
  // en « download » au téléchargement.
  function safeFileName(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, ' ').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s{2,}/g, ' ').trim(); }
  function pubClientPart() { return safeFileName(currentDossier ? dossierDocName(currentDossier) : (currentDocName && currentDocName !== 'Sans titre' ? currentDocName : 'Plan')); }
  // FEUILLE = une mise en page DP02, ou UNE VUE d'une DP03/DP04 (façade avant, arrière, pignons) :
  // comme une présentation AutoCAD. { p: page, fac: '' | 'avant' | 'arriere' | 'pignon-d' | 'pignon-g' }
  function pubSheetLabel(sh) { return sh.p.name + (sh.fac ? ' · ' + facadeLabel(sh.p.template, sh.fac) : ''); }
  function pubSheetFileName(sh) { return safeFileName(sh.p.name + (sh.fac ? ' ' + facadeLabel(sh.p.template, sh.fac) : '') + ' - ' + pubClientPart()) + '.pdf'; }
  function pubRenderSheet(doc, sh, first) {
    const prev = sh.p.facade; if (sh.fac) sh.p.facade = sh.fac;
    try { renderTemplateVector(doc, sh.p, first); } finally { sh.p.facade = prev; }
  }
  function pubBuildPdf(list) {
    const pm0 = paperMm(list[0].p), doc = new QCAD.pdf.PdfDoc(U.mmToPt(pm0.w), U.mmToPt(pm0.h));
    pubRenderSheet(doc, list[0], true);
    for (let i = 1; i < list.length; i++) pubRenderSheet(doc, list[i], false);
    return doc.toBytes();
  }
  // Dépôt d'un PDF dans le dossier QLYGO (type « sortant » = « DP réalisée »). Une fois le nouveau
  // confirmé, on retire les anciennes versions du MÊME nom déposées par QlygoCAD (jamais un autre fichier).
  async function pubDeposit(bytes, filename, label) {
    const mp = buildMultipartForm({ type: 'sortant', description: 'Plans QlygoCAD — ' + label }, { field: 'fichier', filename: filename, content: bytes, mime: 'application/pdf' });
    const res = await qlygoNative('POST', '/api/dossiers/' + encodeURIComponent(currentDossier) + '/fichiers', { headers: { 'Content-Type': 'multipart/form-data; boundary=' + mp.boundary }, bodyBytes: mp.body });
    if (!(res.json && res.json.succes)) throw new Error((res.json && res.json.erreur) || ('HTTP ' + res.status));
    try {
      const lst = await qlygoNative('GET', '/api/dossiers/' + encodeURIComponent(currentDossier) + '?leger=1');
      const olds = ((lst.json && lst.json.fichiers) || []).filter(f => f.id !== res.json.id && (f.nom_original || '') === filename && f.type === 'sortant' && /^Plans QlygoCAD/.test(f.description || ''));
      for (const f of olds) { try { await qlygoNative('DELETE', '/api/dossiers/' + encodeURIComponent(currentDossier) + '/fichiers/' + f.id); } catch (e) { } }
    } catch (e) { }
  }
  async function pubSaveLocal(files) {   // files = [{ name, bytes }]
    if (files.length === 1) return savePdfBytes(files[0].bytes, files[0].name);
    if (window.showDirectoryPicker) {
      try {
        const dir = await window.showDirectoryPicker({ mode: 'readwrite' });
        for (const f of files) { const h = await dir.getFileHandle(f.name, { create: true }); const w = await h.createWritable(); await w.write(new Blob([f.bytes], { type: 'application/pdf' })); await w.close(); }
        echo('💾 ' + files.length + ' PDF enregistrés dans le dossier « ' + dir.name + ' ».'); return true;
      } catch (e) { if (e && e.name === 'AbortError') { echo('Publication annulée.'); return false; } }
    }
    for (const f of files) await savePdfBytes(f.bytes, f.name);
    return true;
  }
  function exportFacadesPdf() { publishPdf(); }   // ancienne entrée du menu -> Publier
  // Feuilles d'une liste de pages DP (DP03/DP04 = 4 vues chacune), dans l'ordre naturel.
  function pubSheetsFor(tpl, withMem) {
    const sheets = [];
    tpl.forEach((p, i) => {
      const facs = (p.template === 'dp03' || p.template === 'dp04') ? DIRS.slice().sort((a, b) => facadeRank(facadeLabel(p.template, a)) - facadeRank(facadeLabel(p.template, b))) : [''];
      facs.forEach((fac, j) => sheets.push({ p, fac, i, j, d: dpInfo(p.name), mem: withMem ? ((p.pub && p.pub[fac]) || null) : null }));
    });
    return sheets;
  }
  // Nom du PDF unique : « DP04 - NOM - NUMERO.pdf » quand toutes les feuilles sont de la même
  // pièce (convention de dépôt QLYGO), sinon « Plans DP - NOM - NUMERO.pdf ».
  function pubOneName(picks) {
    const codes = Array.from(new Set(picks.map(sh => dpInfo(sh.p.name).code)));
    let head = (codes.length === 1 && codes[0]) ? codes[0] : 'Plans DP';
    // Même pièce à PLUSIEURS échelles dans le plan (ex. DP04 1:100 et 1:50) : on ajoute l'échelle
    // au nom, sinon le dépôt de l'une remplacerait l'autre (même nom de fichier).
    if (codes.length === 1 && codes[0]) {
      const sc = Array.from(new Set(picks.map(sh => pageScale(sh.p))));
      const other = pages.some(q => q.template && dpInfo(q.name).code === codes[0] && pageScale(q) !== sc[0]);
      if (sc.length === 1 && other) head += ' 1-' + sc[0];
    }
    return safeFileName(head + ' - ' + pubClientPart()) + '.pdf';
  }
  function pageScale(p) { return (p.layoutData && p.layoutData.scaleDenom) || p.scaleDenom || 0; }
  // Génère puis enregistre / dépose. mode 'one' = un PDF (pages à la suite) · 'each' = un PDF par feuille.
  // ⑤ CONTRÔLE « PRÊT DP » avant tout export DP2 / DP3 / DP4 des plans de la Création de plans : un point ⛔ bloque l'export
  // (comme le repérage travaux) ; plans pas encore validés (ou modifiés depuis) : on demande confirmation, avec ce qui reste à vérifier.
  function dpGate(tpls) {
    if (objSpace !== 'plans') return true;   // DESSIN CLASSIQUE : ses PDF ne dépendent JAMAIS de la Création de plans (rien à valider)
    const G0 = scene.plansGen; if (!G0 || !G0.vues || !(G0.pm || G0.rep) || !PUI.dpCheck) return true;   // plan dessiné à la main : pas de contrôle
    if (!tpls.some(t => t === 'dp02' || t === 'dp03' || t === 'dp04')) return true;
    const L = PUI.dpCheck(G0), bloc = L.filter(x => x.k === 'bloc'), go = () => { try { PUI.goStep('pret'); openPlansPanel(); } catch (e) { } };
    if (bloc.length) { echo('⛔ Export DP impossible : ' + bloc.length + ' point' + (bloc.length > 1 ? 's' : '') + ' bloquant' + (bloc.length > 1 ? 's' : '') + ' — ' + bloc.slice(0, 2).map(x => x.txt).join(' · ') + (bloc.length > 2 ? ' …' : '') + ' → Création de plans › ⑤ Prêt DP'); go(); return false; }
    const st = PUI.pretState(G0); if (st === 'final') return true;
    const msg = (st === 'modif' ? 'Les plans ont été modifiés depuis leur validation (🚦 Validation).' : 'Les plans ne sont pas encore validés (🚦 Validation).') + (L.length ? '\n\nÀ vérifier :\n• ' + L.map(x => x.txt).join('\n• ') : '') + '\n\nExporter quand même ?';
    if (window.confirm(msg)) return true; go(); return false;
  }
  async function pubRun(picks, mode, dest) {
    if (!dpGate(picks.map(sh => sh.p.template))) return;
    echo('⏳ Génération ' + (mode === 'one' ? 'd’un PDF de ' + picks.length + ' feuille' + (picks.length > 1 ? 's' : '') : 'de ' + picks.length + ' PDF') + '…');
    try {
      const files = mode === 'one'
        ? [{ name: pubOneName(picks), bytes: pubBuildPdf(picks), label: picks.map(pubSheetLabel).join(', ') }]
        : picks.map(sh => ({ name: pubSheetFileName(sh), bytes: pubBuildPdf([sh]), label: pubSheetLabel(sh) }));
      if (dest === 'local') { await pubSaveLocal(files); return; }
      let ok = 0;
      for (const f of files) { echo('📤 Dépôt de « ' + f.name + ' » dans le dossier ' + currentDossier + '…'); await pubDeposit(f.bytes, f.name, f.label); ok++; }
      echo('✅ ' + ok + ' PDF déposé' + (ok > 1 ? 's' : '') + ' dans le dossier ' + currentDossier + ' (rubrique « DP réalisée » de QLYGO).');
    } catch (e) { echo('⚠ Publication impossible : ' + (e && e.message || e)); }
  }
  // Pages de la MÊME pièce ET de la MÊME échelle que la page cliquée (Quentin, 24/11 : clic droit sur
  // DP04 1:100 -> uniquement les 4 façades 1:100, jamais les 1:50).
  function samePiecePages(p) {
    const code = dpInfo(p.name).code, sc = pageScale(p);
    return pages.filter(q => q.template && QCAD.layouts[q.template] && (q === p || (code && dpInfo(q.name).code === code && q.template === p.template && pageScale(q) === sc)));
  }
  // CLIC DROIT sur un onglet de page (barre du bas) : exporter cette pièce en PDF.
  function showPageExportMenu(p, sx, sy) {
    const m = $('ctxmenu'); if (!m) return; m.innerHTML = '';
    document.querySelectorAll('.ptab-fac').forEach(x => { x.style.display = 'none'; });   // ferme le menu des façades (survol)
    const grp = samePiecePages(p), sheets = pubSheetsFor(grp, false), code = (dpInfo(p.name).code || p.name) + (pageScale(p) ? ' 1:' + pageScale(p) : ''), n = sheets.length;
    const item = (label, fn) => { const b = document.createElement('button'); b.innerHTML = label; b.onclick = () => { closeCtxMenu(); fn(); }; m.appendChild(b); };
    const head = t => { const d = document.createElement('div'); d.className = 'pt-head'; d.textContent = t; m.appendChild(d); };
    head(code + ' — ' + n + ' page' + (n > 1 ? 's' : '') + ' à exporter');
    item('🖨 Tout exporter en PDF (' + n + ' page' + (n > 1 ? 's' : '') + ')', () => pubRun(sheets, 'one', 'local'));
    if (currentDossier) item('📤 Tout déposer dans le dossier ' + escHtml(currentDossier), () => pubRun(sheets, 'one', 'depot'));
    item('☑ Choisir les pages à exporter…', () => publishPdf({ only: grp, title: code }));
    const d = document.createElement('div'); d.className = 'sep'; m.appendChild(d);
    item('🖨 Publier plusieurs pièces (DP02, DP03, DP04…)…', () => publishPdf());
    m.classList.add('open');
    const mw = m.offsetWidth || 260, mh = m.offsetHeight || 160;
    m.style.left = Math.max(6, Math.min(sx, window.innerWidth - mw - 6)) + 'px';
    m.style.top = Math.max(6, Math.min(sy - mh, window.innerHeight - mh - 6)) + 'px';
  }
  function publishPdf(opts) {
    opts = opts || {};
    const only = opts.only || null;   // export d'UNE pièce (clic droit) : toutes cochées, rien n'est mémorisé
    const tpl = (only || pages).filter(p => p.template && QCAD.layouts[p.template]);
    if (!tpl.length) { echo('Aucune mise en page (DP) à publier. Crée des pages DP d’abord (bouton ＋ en bas).'); return; }
    const sheets = pubSheetsFor(tpl, !only);
    const anySaved = sheets.some(sh => sh.mem);
    sheets.sort((a, b) => {
      const oa = a.mem && a.mem.order, ob = b.mem && b.mem.order;
      if (oa != null && ob != null) return oa - ob;
      if (oa != null) return -1; if (ob != null) return 1;
      return a.d.num - b.d.num || a.i - b.i || a.j - b.j;
    });
    const sel = new Map(sheets.map(sh => [sh, only ? true : anySaved ? !!(sh.mem && sh.mem.sel) : (sh.p.id === activePage && (!sh.fac || sh.fac === (sh.p.facade || 'avant')))]));
    let order = sheets.slice(), mode = only ? 'one' : ((tpl.find(p => p.pubMode) || {}).pubMode || 'one');
    const ov = document.createElement('div'); ov.id = 'facExport';
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(8,11,18,.74);display:flex;align-items:center;justify-content:center;font-family:Inter,system-ui,sans-serif';
    const box = document.createElement('div');
    box.style.cssText = 'background:#161b27;border:1px solid #2a3348;border-radius:12px;max-width:560px;width:94%;padding:22px 24px;color:#e9ebf3;max-height:88vh;display:flex;flex-direction:column';
    ov.appendChild(box); document.body.appendChild(ov);
    const close = () => { if (ov.parentNode) ov.parentNode.removeChild(ov); };
    ov.addEventListener('click', e => { if (e.target === ov) close(); });
    const btnCss = 'padding:6px 10px;border:1px solid #2a3348;border-radius:6px;background:transparent;color:#cdd3e0;cursor:pointer;font:600 12px Inter,sans-serif';
    function paperLabel(sh) { const pm = paperMm(sh.p); return (sh.p.paper || '') + ' ' + (pm.w >= pm.h ? 'paysage' : 'portrait'); }
    function render() {
      const n = order.filter(p => sel.get(p)).length;
      box.innerHTML =
        '<div style="font:700 18px Inter,sans-serif">🖨 ' + (opts.title ? 'Exporter ' + escHtml(opts.title) + ' en PDF' : 'Publier en PDF') + '</div>' +
        '<div style="color:#8892b0;font-size:13px;margin:4px 0 12px">Coche les pages et règle leur ordre — comme « Publier » d’AutoCAD.' + (only ? '' : ' Le dossier retient ta sélection.') + '</div>' +
        '<div style="display:flex;gap:6px;margin-bottom:8px"><button data-k="all" style="' + btnCss + '">Tout cocher</button><button data-k="none" style="' + btnCss + '">Aucune</button><span style="flex:1"></span><span style="color:#8892b0;font-size:12px;align-self:center">' + n + ' feuille' + (n > 1 ? 's' : '') + ' sélectionnée' + (n > 1 ? 's' : '') + '</span></div>' +
        '<div id="pubList" style="overflow:auto;border:1px solid #222a3a;border-radius:8px;flex:1;min-height:120px"></div>' +
        '<div style="display:flex;gap:14px;margin:14px 0 4px;font-size:13px">' +
        '<label style="cursor:pointer"><input type="radio" name="pubmode" value="one"' + (mode === 'one' ? ' checked' : '') + ' style="accent-color:#eda020"> Un seul PDF (pages à la suite)</label>' +
        '<label style="cursor:pointer"><input type="radio" name="pubmode" value="each"' + (mode === 'each' ? ' checked' : '') + ' style="accent-color:#eda020"> Un PDF par page</label></div>' +
        '<div style="color:#8892b0;font-size:12px;margin-bottom:14px">Nom : <b style="color:#cdd3e0">' + escHtml(mode === 'one' ? pubOneName(order.filter(x => sel.get(x)).length ? order.filter(x => sel.get(x)) : order) : 'ex. « ' + pubSheetFileName(order.find(x => sel.get(x)) || order[0]) + ' » (un par feuille)') + '</b></div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button data-k="local" style="flex:1;min-width:170px;padding:11px;border:none;border-radius:8px;cursor:pointer;color:#111;font:700 14px Inter,sans-serif;background:#eda020">💾 Enregistrer sur l’ordinateur</button>' +
        (currentDossier ? '<button data-k="depot" style="flex:1;min-width:170px;padding:11px;border:none;border-radius:8px;cursor:pointer;color:#fff;font:700 14px Inter,sans-serif;background:linear-gradient(135deg,#6366f1,#818cf8)">📤 Déposer dans le dossier ' + escHtml(currentDossier) + '</button>' : '') +
        '<button data-k="cancel" style="padding:11px 14px;border:1px solid #2a3348;border-radius:8px;cursor:pointer;color:#cdd3e0;background:transparent;font:600 13px Inter,sans-serif">Annuler</button></div>';
      const list = box.querySelector('#pubList');
      order.forEach((p, i) => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 10px;border-bottom:1px solid #222a3a;font-size:14px' + (sel.get(p) ? '' : ';opacity:.55');
        row.innerHTML = '<input type="checkbox"' + (sel.get(p) ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:#eda020;cursor:pointer">' +
          '<b style="color:#eda020;min-width:22px">' + (i + 1) + '.</b><span style="flex:1">' + escHtml(pubSheetLabel(p)) + '</span>' +
          '<span style="color:#8892b0;font-size:12px">' + escHtml(paperLabel(p)) + '</span>' +
          '<button data-m="-1" title="Monter" style="' + btnCss + ';padding:3px 7px"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
          '<button data-m="1" title="Descendre" style="' + btnCss + ';padding:3px 7px"' + (i === order.length - 1 ? ' disabled' : '') + '>↓</button>';
        row.querySelector('input').onchange = e => { sel.set(p, e.target.checked); render(); };
        row.querySelectorAll('button[data-m]').forEach(b => b.onclick = () => { const j = i + parseInt(b.dataset.m, 10); if (j < 0 || j >= order.length) return; const t = order[i]; order[i] = order[j]; order[j] = t; render(); });
        list.appendChild(row);
      });
      box.querySelectorAll('input[name="pubmode"]').forEach(r => r.onchange = () => { mode = r.value; render(); });
      box.querySelector('[data-k="all"]').onclick = () => { order.forEach(p => sel.set(p, true)); render(); };
      box.querySelector('[data-k="none"]').onclick = () => { order.forEach(p => sel.set(p, false)); render(); };
      box.querySelector('[data-k="cancel"]').onclick = close;
      box.querySelector('[data-k="local"]').onclick = () => go('local');
      const dep = box.querySelector('[data-k="depot"]'); if (dep) dep.onclick = () => go('depot');
    }
    async function go(dest) {
      const picks = order.filter(p => sel.get(p));
      if (!picks.length) { echo('Aucune page cochée.'); return; }
      if (!only) order.forEach((sh, i) => { sh.p.pub = sh.p.pub || {}; sh.p.pub[sh.fac] = { sel: !!sel.get(sh), order: i }; sh.p.pubMode = mode; });   // retenu dans le plan (liste de feuilles)
      close();
      await pubRun(picks, mode, dest);
    }
    render();
  }
  function renamePage() { const page = pages.find(p => p.id === activePage); if (!page) return; const n = (prompt('Nouveau nom de la page :', page.name) || '').trim(); if (n) { page.name = n; renderPageTabs(); syncPageBar(); } }
  function deletePage() { const page = pages.find(p => p.id === activePage); if (!page) return; if (!confirm('Supprimer la page « ' + page.name + ' » ? (le dessin n’est pas touché)')) return; pages = pages.filter(p => p !== page); setActivePage('model'); echo('Page supprimée.'); }
  { const b = $('pgEmp'); if (b) b.addEventListener('click', () => openEmpPopover(b)); }
  function syncPageBar() {
    const page = pages.find(p => p.id === activePage); if (!page) return;
    // Matérialise les valeurs par défaut (dont vpSync) avant d'afficher les boutons.
    if (page.template && QCAD.layouts[page.template]) ensureViewports(page, QCAD.layouts[page.template]);
    if ($('pgPaper')) $('pgPaper').value = page.paper;
    if ($('pgOrient')) $('pgOrient').value = page.orientation;
    if ($('pgScale')) $('pgScale').value = String(page.scaleDenom);
    if ($('pgName')) $('pgName').textContent = page.name;
    if ($('pgFields')) $('pgFields').style.display = page.template ? '' : 'none';
    if ($('pgVpLock')) { const b = $('pgVpLock'); b.style.display = page.template ? '' : 'none'; const lk = !!(page.layoutData && page.layoutData.vpLocked); b.textContent = lk ? '🔒 Cases verrouillées' : '🔓 Cases libres'; b.classList.toggle('pg-print', lk); }
    if ($('pgEmp')) { const b = $('pgEmp'); b.style.display = page.template ? '' : 'none'; b.classList.toggle('pg-print', empShownOn(page) && !!empValues(page)); }
    if ($('pgScaleSet')) { const b = $('pgScaleSet'); b.style.display = page.template ? '' : 'none'; const sc = pageScale(page); b.textContent = '⚙ Réglages 1:' + sc; b.classList.toggle('pg-print', !!scaleStyles[String(sc)]); }
    if ($('pgVpSync')) { const b = $('pgVpSync'); const lockedNow = !!(page.layoutData && page.layoutData.vpLocked); b.style.display = (page.template && !lockedNow) ? '' : 'none'; const sy = !!(page.layoutData && page.layoutData.vpSync); b.textContent = sy ? '🔗 Zones liées' : '✂️ Zones indépendantes'; b.classList.toggle('pg-print', sy); }
    if ($('pgVpRect')) { const b = $('pgVpRect'); const lockedNow = !!(page.layoutData && page.layoutData.vpLocked); b.style.display = (page.template && !lockedNow) ? '' : 'none'; }
    // Sur une mise en page (cartouche), on masque les contrôles de « vue modèle » (échelle, papier…)
    if ($('pgModelCtrls')) $('pgModelCtrls').style.display = page.template ? 'none' : 'inline-flex';
    // ... et on affiche à la place le sélecteur d'échelle du cartouche (l'échelle graphique suit)
    if ($('pgLayoutScaleWrap')) $('pgLayoutScaleWrap').style.display = page.template ? '' : 'none';
    if (page.template && $('pgLayoutScale')) $('pgLayoutScale').value = String((page.layoutData && page.layoutData.scaleDenom) || page.scaleDenom || 500);
  }

  // ---------- Couleur : pastille + popover flottant (palette + favoris) ----------
  const FAV_DEF = ['#e8ebf2', '#eda020', '#b9375e', '#39d353', '#1b2b4b', '#c0392b', '#2d6cdf', '#000000'];
  let cpTarget = null;
  function favKey(id) { return 'qlygocad.favs.' + id; }
  function loadFavs(id) { try { const a = JSON.parse(localStorage.getItem(favKey(id)) || 'null'); return Array.isArray(a) ? a : FAV_DEF.slice(); } catch (e) { return FAV_DEF.slice(); } }
  function saveFavs(id, a) { try { localStorage.setItem(favKey(id), JSON.stringify(a)); } catch (e) { } if (typeof scheduleLibSync === 'function') scheduleLibSync(); }
  function updateSwatch(id) { const sw = $('sw-' + id), input = $(id); if (sw && input) sw.style.background = input.value; }
  // ---- Couleurs RÉCENTES (mémorisées dans le navigateur, communes à tous les sélecteurs) ----
  let recentColors = [];
  try { recentColors = JSON.parse(localStorage.getItem('qlygocad.recentColors') || '[]') || []; } catch (e) { recentColors = []; }
  function pushRecentColor(c) {
    if (!c || !/^#[0-9a-fA-F]{6}$/.test(c)) return;
    c = c.toLowerCase();
    recentColors = recentColors.filter(x => x !== c); recentColors.unshift(c);
    if (recentColors.length > 16) recentColors.length = 16;
    try { localStorage.setItem('qlygocad.recentColors', JSON.stringify(recentColors)); } catch (e) { }
  }
  function renderCpopRecent() {
    const box = $('cpop-recent'), lbl = $('cpop-recent-lbl'); if (!box) return;
    box.innerHTML = '';
    const list = recentColors.slice(0, 8);
    if (lbl) lbl.style.display = list.length ? '' : 'none';
    list.forEach(c => { const b = document.createElement('button'); b.className = 'fav'; b.style.background = c; b.title = c + ' — clic : appliquer'; b.onclick = () => { if (cpTarget) applyColor(cpTarget, c); closeColorPopover(); }; box.appendChild(b); });
  }
  function applyColor(id, c) { const input = $(id); input.value = c; updateSwatch(id); pushRecentColor(c); const p = $('cpop'); if (p && p.classList.contains('open')) { renderCpopRecent(); cpFill(c); } input.dispatchEvent(new Event('change')); }
  // --- Saisie couleur : HTML (hex) + RVB + pipette, tous synchronisés ---
  let cpopSync = false;
  function cpHexToRgb(h) { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function cpNorm(h) { h = (h || '').trim(); if (h && h[0] !== '#') h = '#' + h; if (/^#[0-9a-fA-F]{3}$/.test(h)) h = '#' + h.slice(1).split('').map(c => c + c).join(''); return /^#[0-9a-fA-F]{6}$/.test(h) ? h.toLowerCase() : null; }
  function cpRgbToHex(r, g, b) { const t = x => Math.max(0, Math.min(255, parseInt(x, 10) || 0)).toString(16).padStart(2, '0'); return '#' + t(r) + t(g) + t(b); }
  function cpFill(hex) {   // remplit native + hex + RVB SANS ré-appliquer (anti-boucle)
    const h = cpNorm(hex); if (!h) return; cpopSync = true;
    const [r, g, b] = cpHexToRgb(h);
    const set = (id, v) => { const el = $(id); if (el) el.value = v; };
    set('cpop-native', h); set('cpop-hex', h); set('cpop-r', r); set('cpop-g', g); set('cpop-b', b);
    cpopSync = false;
  }
  function cpSet(hex) { const h = cpNorm(hex); if (!h) return; cpFill(h); if (cpTarget) applyColor(cpTarget, h); }
  function renderCpopFavs() {
    const box = $('cpop-favs'); if (!box || !cpTarget) return; const arr = loadFavs(cpTarget);
    box.innerHTML = '';
    arr.forEach((c, i) => {
      const b = document.createElement('button'); b.className = 'fav'; b.style.background = c; b.title = c + ' — clic: appliquer · clic droit: retirer';
      b.onclick = () => { applyColor(cpTarget, c); closeColorPopover(); };
      b.oncontextmenu = ev => { ev.preventDefault(); const a = loadFavs(cpTarget); a.splice(i, 1); saveFavs(cpTarget, a); renderCpopFavs(); };
      box.appendChild(b);
    });
  }
  function openColorPopover(btn, id) {
    cpTarget = id; const pop = $('cpop'), input = $(id);
    cpFill(input.value); renderCpopRecent(); renderCpopFavs();
    const r = btn.getBoundingClientRect(); pop.style.left = Math.min(r.left, window.innerWidth - 232) + 'px'; pop.style.top = (r.bottom + 4) + 'px';
    pop.classList.add('open');
  }
  function closeColorPopover() { const p = $('cpop'); if (p) p.classList.remove('open'); }
  function initColorUI() {
    document.querySelectorAll('[data-cp]').forEach(btn => {
      const id = btn.dataset.cp; updateSwatch(id);
      btn.addEventListener('click', ev => { ev.stopPropagation(); const pop = $('cpop'); if (pop.classList.contains('open') && cpTarget === id) closeColorPopover(); else openColorPopover(btn, id); });
    });
    const native = $('cpop-native'); if (native) { const h = () => { if (!cpopSync && cpTarget) cpSet(native.value); }; native.addEventListener('input', h); native.addEventListener('change', h); }
    // HTML (hex) : on applique à la validation (Entrée / perte de focus) si valide
    const hexIn = $('cpop-hex'); if (hexIn) {
      const apply = () => { if (cpopSync) return; const h = cpNorm(hexIn.value); if (h) cpSet(h); else if (cpTarget) hexIn.value = $(cpTarget).value; };
      hexIn.addEventListener('change', apply);
      hexIn.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); apply(); } });
    }
    // RVB : on applique en direct
    ['cpop-r', 'cpop-g', 'cpop-b'].forEach(id => { const el = $(id); if (el) { const h = () => { if (cpopSync) return; cpSet(cpRgbToHex($('cpop-r').value, $('cpop-g').value, $('cpop-b').value)); }; el.addEventListener('input', h); el.addEventListener('keydown', ev => ev.stopPropagation()); } });
    // Pipette ÉCRAN (EyeDropper) : récupère un pixel n'importe où sur l'écran
    const eye = $('cpop-eye');
    if (eye) {
      if (!('EyeDropper' in window)) { eye.style.display = 'none'; }
      else eye.onclick = () => { try { new window.EyeDropper().open().then(res => { if (res && res.sRGBHex) cpSet(res.sRGBHex); }).catch(() => { }); } catch (e) { } };
    }
    const add = $('cpop-add'); if (add) add.onclick = () => { if (!cpTarget) return; const a = loadFavs(cpTarget), input = $(cpTarget); if (a.indexOf(input.value) < 0) { a.push(input.value); saveFavs(cpTarget, a); renderCpopFavs(); echo('⭐ Couleur ' + input.value + ' ajoutée aux favoris.'); } };
    document.addEventListener('click', e => { const pop = $('cpop'); if (pop && pop.classList.contains('open') && !pop.contains(e.target) && !(e.target.closest && e.target.closest('[data-cp]'))) closeColorPopover(); });
  }

  // ---------- Bibliothèque d'OBJETS (pompe à chaleur, barrières, escaliers, volets solaires…) ----------
  function objCirc(cx, cy, r, n) { n = n || 40; const p = []; for (let i = 0; i <= n; i++) { const a = i / n * 2 * Math.PI; p.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }); } return p; }
  const OBJ_LIB = [
    { key: 'pac', name: 'Pompe à chaleur', build: () => {
      const e = [];
      e.push({ pts: [{ x: -450, y: -175 }, { x: 450, y: -175 }, { x: 450, y: 175 }, { x: -450, y: 175 }], closed: true });   // caisson
      e.push({ pts: objCirc(-120, 0, 140), closed: true });                                                                   // ventilateur
      for (let i = 0; i < 3; i++) { const a = i / 3 * 2 * Math.PI; e.push({ pts: [{ x: -120, y: 0 }, { x: -120 + Math.cos(a) * 120, y: Math.sin(a) * 120 }] }); }  // pales
      for (let i = 0; i < 4; i++) { const x = 150 + i * 70; e.push({ pts: [{ x, y: -140 }, { x, y: 140 }] }); }                // ouïes
      return e;
    } },
    { key: 'barriere', name: 'Barrière', build: () => {
      const e = [], x0 = -1000, x1 = 1000, yt = 400, yb = -400;
      e.push({ pts: [{ x: x0, y: yt }, { x: x1, y: yt }] }); e.push({ pts: [{ x: x0, y: yb }, { x: x1, y: yb }] });
      for (let x = x0; x <= x1; x += 400) e.push({ pts: [{ x, y: yb - 100 }, { x, y: yt + 100 }] });
      return e;
    } },
    { key: 'escalier', name: 'Escalier', build: () => {
      const e = [], w = 500, L = 1000;
      e.push({ pts: [{ x: -w, y: -L }, { x: w, y: -L }, { x: w, y: L }, { x: -w, y: L }], closed: true });
      for (let y = -L + 200; y < L; y += 200) e.push({ pts: [{ x: -w, y }, { x: w, y }] });                   // marches
      e.push({ pts: [{ x: 0, y: -L + 100 }, { x: 0, y: L - 100 }] });                                          // flèche montée
      e.push({ pts: [{ x: -120, y: L - 300 }, { x: 0, y: L - 100 }, { x: 120, y: L - 300 }] });
      return e;
    } },
    { key: 'volet-solaire', name: 'Volet roulant solaire', build: () => {
      const e = [], w = 600, ht = 600;
      e.push({ pts: [{ x: -w, y: -ht }, { x: w, y: -ht }, { x: w, y: ht }, { x: -w, y: ht }], closed: true }); // tablier
      for (let y = -ht + 150; y < ht; y += 150) e.push({ pts: [{ x: -w, y }, { x: w, y }] });                  // lames
      e.push({ pts: [{ x: -450, y: ht + 40 }, { x: 450, y: ht + 40 }, { x: 450, y: ht + 280 }, { x: -450, y: ht + 280 }], closed: true }); // panneau solaire
      for (let x = -300; x < 450; x += 150) e.push({ pts: [{ x, y: ht + 40 }, { x, y: ht + 280 }] });
      e.push({ pts: [{ x: -450, y: ht + 160 }, { x: 450, y: ht + 160 }] });
      return e;
    } },
  ];
  function objBBox(ents) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; ents.forEach(e => (e.points || e.pts).forEach(p => { if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y; if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y; })); return { x0, y0, x1, y1 }; }
  // Objets PERSONNELS de l'utilisateur, enregistrés dans le navigateur (à partir d'une sélection).
  let customObjects = [];
  try { customObjects = JSON.parse(localStorage.getItem('qlygocad.customObjects') || '[]') || []; } catch (e) { customObjects = []; }
  function newObjId() { return 'o' + Date.now().toString(36) + Math.floor(Math.random() * 1e5).toString(36); }
  customObjects.forEach(c => { if (!c.id) c.id = newObjId(); });   // migration : id stable
  function saveCustomObjects() {
    // Suppressions mémorisées (« pierres tombales ») : un objet retiré ici ne revient pas depuis le Drive.
    try { const now = new Set(customObjects.map(c => c.id)); _objIdsKnown.forEach(id => { if (!now.has(id) && objDeleted.indexOf(id) < 0) objDeleted.push(id); }); _objIdsKnown = now; localStorage.setItem('qlygocad.objDeleted', JSON.stringify(objDeleted)); } catch (e) { }
    try { localStorage.setItem('qlygocad.customObjects', JSON.stringify(customObjects)); } catch (e) { echo('⚠ Mémoire du poste pleine : l’objet part quand même sur ton Drive QLYGO.'); }
    scheduleLibSync();
  }
  // Métadonnées de la bibliothèque : ordre d'affichage libre + intégrés masqués.
  let objHidden = [], objOrder = null;
  try { objHidden = JSON.parse(localStorage.getItem('qlygocad.objHidden') || '[]') || []; } catch (e) { objHidden = []; }
  try { objOrder = JSON.parse(localStorage.getItem('qlygocad.objOrder') || 'null'); } catch (e) { objOrder = null; }
  function saveObjMeta() { try { localStorage.setItem('qlygocad.objHidden', JSON.stringify(objHidden)); localStorage.setItem('qlygocad.objOrder', JSON.stringify(objOrder)); } catch (e) { } scheduleLibSync(); }
  // ===== BIBLIOTHÈQUE PERSONNELLE SUR LE DRIVE QLYGO (Quentin, 25/11 : « si je dois refaire mes objets
  // tout le temps, autant ne pas faire de bibliothèque ») =====
  // Objets personnels + ordre / masquage + légende + motifs favoris + réglages + couleurs favorites
  // -> Mon Drive/QlygoCAD/Bibliotheque/bibliotheque.json (+ une copie datée par jour dans « historique »).
  // Au démarrage : on fusionne le Drive et ce poste (objets réunis par identifiant, suppressions respectées).
  const LIB_DIR = 'QlygoCAD/Bibliotheque', LIB_FILE = 'bibliotheque.json';
  // ESPACE COMMUN À TOUS LES UTILISATEURS DE QLYGOCAD (serveur QLYGO, /api/qlygocad/commun/<base|bibliotheque>) :
  // plan de base + bibliothèque d'objets identiques pour tout le monde ; lecture pour tous, écriture admin,
  // copie datée à chaque écriture. Tant que la route n'est pas en ligne (404), on retombe sur le Drive perso.
  const QC_COMMUN = '/api/qlygocad/commun/';
  let _communOk = null;   // null = inconnu · true = en ligne · false = route absente
  async function communGet(nom) {
    try {
      const r = await qlygoNative('GET', QC_COMMUN + nom, { keepSession: true });
      if (r.status === 404) { _communOk = false; return null; }
      if (r.status !== 200) return null;
      _communOk = true; const d = JSON.parse(r.text); return (d && !d.vide) ? d : null;
    } catch (e) { return null; }
  }
  async function communPut(nom, text) {
    const mp = buildMultipartForm({}, { field: 'fichier', filename: nom + '.json', content: text, mime: 'application/json' });
    const r = await qlygoNative('POST', QC_COMMUN + nom, { headers: { 'Content-Type': 'multipart/form-data; boundary=' + mp.boundary }, bodyBytes: mp.body, keepSession: true });
    if (r.status === 404) { _communOk = false; throw new Error('espace commun pas encore en ligne sur le serveur'); }
    if (r.status === 403) throw new Error('réservé aux comptes internes QLYGO');
    if (!(r.json && r.json.ok)) throw new Error((r.json && r.json.error) || ('HTTP ' + r.status));
    _communOk = true; return true;
  }
  // Partie COMMUNE de la bibliothèque (objets, ordre, masquage, légende, motifs). Le reste (réglages
  // d'affichage, couleurs favorites) reste personnel (Drive).
  function libShared() { return { v: 1, savedAt: Date.now(), customObjects, objHidden, objOrder, objDeleted, legend: _lsJson('qlygocad.legend', null), hatchFavs }; }
  let objDeleted = []; try { objDeleted = JSON.parse(localStorage.getItem('qlygocad.objDeleted') || '[]') || []; } catch (e) { objDeleted = []; }
  let _objIdsKnown = new Set(customObjects.map(c => c.id)), _libT = null, _libReady = false, _libWarned = false;
  function _lsJson(k, d) { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } }
  function libSnapshot() {
    const favs = {}; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf('qlygocad.favs.') === 0) favs[k.slice(14)] = _lsJson(k, []); } } catch (e) { }
    return { v: 1, savedAt: Date.now(), customObjects, objHidden, objOrder, objDeleted, legend: _lsJson('qlygocad.legend', null), hatchFavs, settings: _lsJson('qlygocad.settings', null), favs, recentColors: _lsJson('qlygocad.recentColors', []) };
  }
  function scheduleLibSync() { if (!_libReady) return; clearTimeout(_libT); _libT = setTimeout(pushLibToDrive, 2500); }
  async function _libMkdirs() { for (const [pa, n] of [['', 'QlygoCAD'], ['QlygoCAD', 'Bibliotheque'], [LIB_DIR, 'historique']]) { try { await qlygoNative('POST', '/api/drive/folder', { headers: { 'Content-Type': 'application/json' }, bodyText: JSON.stringify({ path: pa, nom: n }), keepSession: true }); } catch (e) { } } }
  async function _libUpload(path, filename, text) {
    const mp = buildMultipartForm({ path }, { field: 'fichier', filename, content: text, mime: 'application/json' });
    const r = await qlygoNative('POST', '/api/drive/upload', { headers: { 'Content-Type': 'multipart/form-data; boundary=' + mp.boundary }, bodyBytes: mp.body, keepSession: true });
    if (!(r.json && r.json.ok)) throw new Error((r.json && r.json.error) || ('HTTP ' + r.status));
  }
  async function pushLibToDrive(manual) {
    const d = libSnapshot(), txt = JSON.stringify(d);
    try { localStorage.setItem('qlygocad.libSavedAt', String(d.savedAt)); } catch (e) { }
    let okC = false, errC = '';
    try { okC = await communPut('bibliotheque', JSON.stringify(Object.assign(libShared(), { savedAt: d.savedAt }))); } catch (e) { errC = String(e && e.message || e); }
    if (manual) echo(okC ? '🌐 Bibliothèque COMMUNE enregistrée : tous les utilisateurs de QlygoCAD ont maintenant ces ' + customObjects.length + ' objet(s).' : 'ℹ Bibliothèque commune non mise à jour (' + errC + ').');
    try {
      await _libMkdirs();
      const p2 = x => String(x).padStart(2, '0'), t = new Date(d.savedAt);
      await _libUpload(LIB_DIR + '/historique', 'bibliotheque ' + t.getFullYear() + '-' + p2(t.getMonth() + 1) + '-' + p2(t.getDate()) + '.json', txt);   // 1 copie par jour
      await _libUpload(LIB_DIR, LIB_FILE, txt);
      if (manual) echo('☁ Bibliothèque enregistrée sur ton Drive QLYGO (' + customObjects.length + ' objet(s)).');
      _libWarned = false; return true;
    } catch (e) {
      if (manual || !_libWarned) echo('⚠ Bibliothèque non envoyée sur le Drive QLYGO (' + (e && e.message || e) + ') — elle reste sur ce poste.');
      _libWarned = true; return false;
    }
  }
  // Fusionne une bibliothèque (Drive, fichier importé…) dans celle de ce poste. Renvoie le nb d'objets ajoutés.
  function mergeLib(d, preferIncoming) {
    if (!d || typeof d !== 'object') return 0;
    const dead = new Set(objDeleted.concat(Array.isArray(d.objDeleted) ? d.objDeleted : []));
    objDeleted = Array.from(dead);
    let added = 0; const have = new Map(customObjects.map(c => [c.id, c]));
    (Array.isArray(d.customObjects) ? d.customObjects : []).forEach(c => { if (!c || !c.ents) return; if (!c.id) c.id = newObjId(); if (dead.has(c.id)) return; if (!have.has(c.id)) { customObjects.push(c); have.set(c.id, c); added++; } });
    customObjects = customObjects.filter(c => !dead.has(c.id));
    _objIdsKnown = new Set(customObjects.map(c => c.id));
    if (preferIncoming) {
      if (Array.isArray(d.objHidden)) objHidden = d.objHidden;
      if (d.objOrder) objOrder = d.objOrder;
      if (Array.isArray(d.hatchFavs) && d.hatchFavs.length) hatchFavs = d.hatchFavs;
      try {
        if (d.legend) localStorage.setItem('qlygocad.legend', JSON.stringify(d.legend));
        if (d.settings) localStorage.setItem('qlygocad.settings', JSON.stringify(d.settings));
        if (Array.isArray(d.recentColors)) localStorage.setItem('qlygocad.recentColors', JSON.stringify(d.recentColors));
        if (d.favs) Object.keys(d.favs).forEach(k => localStorage.setItem('qlygocad.favs.' + k, JSON.stringify(d.favs[k])));
        localStorage.setItem('qlygocad.hatchFavs', JSON.stringify(hatchFavs));
      } catch (e) { }
    }
    try { localStorage.setItem('qlygocad.customObjects', JSON.stringify(customObjects)); localStorage.setItem('qlygocad.objDeleted', JSON.stringify(objDeleted)); localStorage.setItem('qlygocad.objHidden', JSON.stringify(objHidden)); localStorage.setItem('qlygocad.objOrder', JSON.stringify(objOrder)); } catch (e) { }
    return added;
  }
  async function pullLibFromDrive() {
    const localAt = +(localStorage.getItem('qlygocad.libSavedAt') || 0); let added = 0, drive = null, driveMissing = false;
    const commun = await communGet('bibliotheque');
    if (commun) added += mergeLib(commun, (commun.savedAt || 0) > localAt);
    try {
      const r = await qlygoNative('GET', '/api/drive/download?inline=1&path=' + encodeURIComponent(LIB_DIR + '/' + LIB_FILE), { keepSession: true });
      if (r.status === 200) drive = JSON.parse(r.text); else if (r.status === 404) driveMissing = true;
    } catch (e) { }
    if (drive) added += mergeLib(drive, !commun && (drive.savedAt || 0) > localAt);   // la commune prime sur le perso
    _libReady = true;
    if (added) echo('📚 Bibliothèque récupérée' + (commun ? ' (commune à tous les utilisateurs)' : ' (Drive QLYGO)') + ' : ' + added + ' objet(s) rétabli(s).');
    try { const p = $('objPanel'); if (p && p.classList.contains('open')) renderObjGrid(); } catch (e) { }
    // Ce poste a des objets absents de la référence (commune, sinon Drive) -> on la complète.
    const ref = commun || drive, refIds = new Set(((ref && ref.customObjects) || []).map(o => o && o.id));
    if (customObjects.length && (!ref || customObjects.some(o => !refIds.has(o.id)) || objDeleted.length !== ((ref && ref.objDeleted) || []).length)) {
      if (!ref && driveMissing) echo('☁ Première sauvegarde de ta bibliothèque (' + customObjects.length + ' objet(s))…');
      scheduleLibSync();
    }
  }
  // Export / import d'un FICHIER de bibliothèque (sauvegarde perso, ou récupération).
  async function exportLibFile() {
    const data = JSON.stringify(libSnapshot()), fname = 'qlygocad-bibliotheque.json';
    if (window.showSaveFilePicker) { try { const h = await window.showSaveFilePicker({ suggestedName: fname, types: [{ description: 'Bibliothèque QlygoCAD', accept: { 'application/json': ['.json'] } }] }); const w = await h.createWritable(); await w.write(data); await w.close(); echo('📤 « ' + h.name + ' » exporté (' + customObjects.length + ' objets).'); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = fname; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    echo('📤 « ' + fname + ' » exporté (' + customObjects.length + ' objets).');
  }
  function importLibFile() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = () => { const f = inp.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => {
      let d; try { d = JSON.parse(String(rd.result)); } catch (e) { echo('⚠ Fichier illisible.'); return; }
      if (Array.isArray(d)) d = { customObjects: d };   // ancien format : tableau d'objets
      const n = mergeLib(d, false); _libReady = true; scheduleLibSync(); try { renderObjGrid(); } catch (e) { }
      echo(n ? '📥 ' + n + ' objet(s) ajouté(s) à ta bibliothèque (et envoyés sur le Drive).' : 'ℹ Aucun nouvel objet dans ce fichier.');
    }; rd.readAsText(f); };
    inp.click();
  }
  // Tous les objets sous forme de jetons ('lib:<key>' ou 'cust:<id>'), dans l'ordre choisi.
  function objTokens() {
    const all = OBJ_LIB.map(o => 'lib:' + o.key).concat(customObjects.map(c => 'cust:' + c.id));
    const set = new Set(all); let ord = Array.isArray(objOrder) ? objOrder.filter(t => set.has(t)) : [];
    all.forEach(t => { if (ord.indexOf(t) < 0) ord.push(t); });   // nouveaux objets -> à la fin
    return ord;
  }
  function objVisibleTokens() { return objTokens().filter(t => !(t.startsWith('lib:') && objHidden.indexOf(t.slice(4)) >= 0)); }
  function objByToken(t) {
    if (t.startsWith('lib:')) { const o = OBJ_LIB.find(x => x.key === t.slice(4)); return o ? { tok: t, name: o.name, build: o.build } : null; }
    const c = customObjects.find(x => x.id === t.slice(5)); return c ? { tok: t, custom: true, name: c.name, ents: c.ents, id: c.id } : null;
  }
  // Segments dessinables (aperçu) d'un objet, qu'il soit intégré ou personnel.
  function objSegs(o) {
    if (o.custom) return (o.ents || []).filter(e => e.pts && e.pts.length).map(e => ({ points: e.pts, closed: e.closed }));
    return o.build().map(s => ({ points: s.pts, closed: s.closed }));
  }
  // Entités réelles à poser (sur le calque courant), en préservant les types pour les personnels.
  function objToEntities(o) {
    const layer = currentLayer;
    if (o.custom) return (o.ents || []).map(e => {
      const ent = { type: e.type || 'polyline', closed: !!e.closed, layer, color: null, penMm: null, points: (e.pts || []).map(p => ({ x: p.x, y: p.y })) };
      if (e.center) ent.center = { x: e.center.x, y: e.center.y }; if (e.r != null) ent.r = e.r;
      if (e.type === 'text') { ent.text = e.text; ent.hMm = e.hMm; ent.align = e.align; ent.valign = e.valign; ent.angleDeg = e.angleDeg; ent.font = e.font; if (e.zone) ent.zone = true; }
      return ent;
    });
    return o.build().map(s => ({ type: 'polyline', points: s.pts.map(p => ({ x: p.x, y: p.y })), closed: !!s.closed, layer, penMm: null, color: null }));
  }
  // Entités RÉELLES d'un objet, en coordonnées locales (pour l'aperçu) : on garde les
  // vrais TYPES (texte, cercle…) -> l'aperçu est fidèle (plus de « diagonale » parasite
  // issue d'un texte rendu comme une polyligne).
  function objEntitiesLocal(o) {
    if (o.custom) return (o.ents || []).map(e => {
      const ent = { type: e.type || 'polyline', closed: !!e.closed, color: '#1b2b4b', penMm: 0.25, points: (e.pts || []).map(p => ({ x: p.x, y: p.y })) };
      if (e.center) ent.center = { x: e.center.x, y: e.center.y }; if (e.r != null) ent.r = e.r;
      if (e.type === 'text') { ent.text = e.text; ent.hMm = e.hMm; ent.align = e.align; ent.valign = e.valign; ent.angleDeg = e.angleDeg; ent.font = e.font; if (e.zone) ent.zone = true; }
      return ent;
    });
    return o.build().map(s => ({ type: 'polyline', points: s.pts.map(p => ({ x: p.x, y: p.y })), closed: !!s.closed, color: '#1b2b4b', penMm: 0.25 }));
  }
  function drawObjPreview(cvEl, o) {
    const cssW = cvEl.clientWidth || 170, cssH = cvEl.clientHeight || 130, dpr = Math.min(2, window.devicePixelRatio || 1);
    cvEl.width = Math.round(cssW * dpr); cvEl.height = Math.round(cssH * dpr);
    const ctx = cvEl.getContext('2d'), W = cvEl.width, H = cvEl.height;
    ctx.clearRect(0, 0, W, H); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    const ents = objEntitiesLocal(o); if (!ents.length) return;
    // bbox FIDÈLE (R._bbox tient compte de l'étendue du texte, des cercles…)
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    ents.forEach(e => { const b = R._bbox(e); if (b[0] < x0) x0 = b[0]; if (b[1] < y0) y0 = b[1]; if (b[2] > x1) x1 = b[2]; if (b[3] > y1) y1 = b[3]; });
    const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0), pad = 0.14 * Math.max(W, H);
    const s = Math.min((W - 2 * pad) / bw, (H - 2 * pad) / bh), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const view = { pxPerMm: s, panXmm: cx - W / (2 * s), panYmm: cy - H / (2 * s), canvasW: W, canvasH: H };
    const prevAdapt = R._adapt, prevLwt = R.lwtScale; R._adapt = c => c; R.lwtScale = Math.max(2, 6 * dpr);
    ents.forEach(e => {
      if (e.type === 'text') R.drawText(ctx, view, e, '#1b2b4b');
      else if (e.type === 'hatch') R.drawHatch(ctx, view, e, '#8892b0');
      else R.drawEntity(ctx, view, e, '#1b2b4b', 0.25);
    });
    R._adapt = prevAdapt; R.lwtScale = prevLwt;
  }
  // --- Gestion (trier / supprimer) de la bibliothèque d'objets ---
  let objManage = false;
  const objSel = new Set();   // jetons des objets sélectionnés (lib: ou cust:)
  function updateObjManageBtn() { const b = $('obj-manage'); if (b) b.classList.toggle('on', objManage); }
  function renderObjBar() {
    const bar = $('obj-bar'); if (!bar) return;
    bar.classList.toggle('on', objManage);
    if (!objManage) { bar.innerHTML = ''; return; }
    const n = objSel.size, nHidden = objHidden.length;
    bar.innerHTML = '<span>Gestion — glisse un objet pour le déplacer · clique pour (dé)sélectionner, puis Supprimer.</span><span style="flex:1"></span>' +
      (nHidden ? '<button id="ob-restore">↺ Réafficher intégrés (' + nHidden + ')</button>' : '') +
      '<button class="ob-del" id="ob-del"' + (n ? '' : ' disabled') + '>🗑 Supprimer' + (n ? ' (' + n + ')' : '') + '</button><button id="ob-done">✓ Terminer</button>';
    $('ob-del').onclick = deleteSelectedObjects;
    if ($('ob-restore')) $('ob-restore').onclick = () => { objHidden = []; saveObjMeta(); renderObjGrid(); echo('↺ Objets intégrés réaffichés.'); };
    $('ob-done').onclick = () => { objManage = false; objSel.clear(); updateObjManageBtn(); renderObjGrid(); };
  }
  function deleteSelectedObjects() {
    if (!objSel.size) return; let n = 0;
    objSel.forEach(tok => {
      if (tok.startsWith('lib:')) { const k = tok.slice(4); if (objHidden.indexOf(k) < 0) objHidden.push(k); n++; }
      else { const id = tok.slice(5); const idx = customObjects.findIndex(c => c.id === id); if (idx >= 0) { customObjects.splice(idx, 1); n++; } }
    });
    objSel.clear(); saveCustomObjects(); saveObjMeta(); renderObjGrid(); echo('🗑 ' + n + ' objet(s) retiré(s) de la bibliothèque.');
  }
  // Réordonne depuis l'ordre actuel des cartes dans le DOM (après un glisser-déposer).
  function commitObjOrderFromDom() {
    const grid = $('obj-grid'); if (!grid) return;
    objOrder = Array.from(grid.querySelectorAll('.lb-card[data-tok]')).map(c => c.dataset.tok);
    saveObjMeta();
  }
  function renderObjGrid() {
    const grid = $('obj-grid'); if (!grid || !$('objPanel') || !$('objPanel').classList.contains('open')) return;
    renderObjBar();
    grid.innerHTML = '';
    if (!objManage) {   // Carte « + » (hors mode gestion) : enregistrer la sélection courante.
      const add = document.createElement('div'); add.className = 'lb-card obj-add'; add.title = 'Sélectionne les traits de ton objet sur le plan, puis clique ici pour l’ajouter';
      add.innerHTML = '<div class="obj-add-plus">+</div><div class="lb-dim">Nouvel objet</div>';
      add.onclick = saveSelectionAsObject; grid.appendChild(add);
    }
    objVisibleTokens().forEach(tok => {
      const o = objByToken(tok); if (!o) return;
      const card = document.createElement('div'); card.className = 'lb-card'; card.dataset.tok = tok;
      const cv2 = document.createElement('canvas'); const dim = document.createElement('div'); dim.className = 'lb-dim'; dim.textContent = o.name;
      card.appendChild(cv2); card.appendChild(dim);
      if (objManage) {
        if (objSel.has(tok)) { card.classList.add('obj-sel'); }
        const chk = document.createElement('div'); chk.className = 'obj-chk'; chk.textContent = objSel.has(tok) ? '✓' : ''; card.appendChild(chk);
        card.style.cursor = 'grab';
        attachObjDrag(card, tok);
      } else {
        if (o.custom) { const x = document.createElement('button'); x.className = 'lb-cbtn'; x.textContent = '🗑'; x.title = 'Retirer de la bibliothèque'; x.onclick = ev => { ev.stopPropagation(); const idx = customObjects.findIndex(c => c.id === o.id); if (idx >= 0) { customObjects.splice(idx, 1); saveCustomObjects(); renderObjGrid(); echo('Objet retiré.'); } }; card.appendChild(x); }
        card.onclick = () => placeObject(o);
      }
      grid.appendChild(card);
      drawObjPreview(cv2, o);
    });
  }
  // Glisser-déposer « façon iPhone » : la carte maintenue FLOTTE sous le curseur (pleine
  // opacité, aperçu visible) pendant que les autres se réorganisent EN DIRECT autour d'un
  // emplacement fantôme. Clic simple (sans glisser) = (dé)sélectionner.
  function attachObjDrag(card, tok) {
    card.addEventListener('pointerdown', ev => {
      if (ev.button !== 0) return;
      const grid = $('obj-grid'); const sx = ev.clientX, sy = ev.clientY;
      let dragging = false, ph = null, ox = 0, oy = 0;
      const start = () => {
        const r = card.getBoundingClientRect(); ox = sx - r.left; oy = sy - r.top;
        ph = document.createElement('div'); ph.className = 'lb-card obj-ph'; ph.style.height = r.height + 'px';
        grid.insertBefore(ph, card); grid.appendChild(card);   // la carte sort du flux, le fantôme prend sa place
        card.classList.add('obj-float');
        card.style.position = 'fixed'; card.style.margin = '0'; card.style.width = r.width + 'px'; card.style.height = r.height + 'px';
        card.style.left = r.left + 'px'; card.style.top = r.top + 'px'; card.style.pointerEvents = 'none'; card.style.zIndex = '9999';
      };
      const move = e => {
        if (!dragging) { if (Math.hypot(e.clientX - sx, e.clientY - sy) < 6) return; dragging = true; start(); }
        card.style.left = (e.clientX - ox) + 'px'; card.style.top = (e.clientY - oy) + 'px';
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const over = el && el.closest ? el.closest('.lb-card[data-tok], .obj-ph') : null;
        if (over && over !== ph && over.parentElement === grid) {
          const r = over.getBoundingClientRect();
          // ligne d'abord (Y), puis colonne (X) -> insertion naturelle dans la grille
          const after = e.clientY > r.bottom - 4 || (e.clientY > r.top + r.height * 0.3 && e.clientX > r.left + r.width / 2);
          grid.insertBefore(ph, after ? over.nextSibling : over);
        }
      };
      const up = () => {
        document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
        if (dragging) {
          grid.insertBefore(card, ph); ph.remove();
          card.classList.remove('obj-float');
          card.style.position = ''; card.style.margin = ''; card.style.width = ''; card.style.height = ''; card.style.left = ''; card.style.top = ''; card.style.pointerEvents = ''; card.style.zIndex = ''; card.style.cursor = 'grab';
          commitObjOrderFromDom();
        } else { if (objSel.has(tok)) objSel.delete(tok); else objSel.add(tok); renderObjGrid(); }   // clic simple = sélection
      };
      document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
    });
  }
  function placeObject(o) {
    const ents = objToEntities(o); if (!ents.length) { echo('Objet vide.'); return; }
    const bb = objBBox(ents);
    // #11 — Point d'accroche = le POINT LE PLUS BAS, centré en X (world Y vers le haut -> bas = y0).
    // Ainsi tout objet (PAC, escalier, barrière… et objets perso) se pose par sa BASE directement
    // sur le trait du sol, au lieu d'être pris par son centre (galère à aligner au sol).
    clipboard = { ents, base: { x: (bb.x0 + bb.x1) / 2, y: bb.y0 }, layers: clipLayers(ents) };
    paste();
    const hint = $('obj-hint'); if (hint) hint.textContent = '« ' + o.name + ' » — clique sur le plan pour le poser';
    echo('🧰 « ' + o.name + ' » — clique sur le plan pour le poser (Échap = annuler).');
  }
  function saveSelectionAsObject() {
    const sel = selected.filter(e => e.points && e.points.length);
    if (!sel.length) { echo('🧰 Sélectionne d’abord les traits de ton objet sur le plan, puis clique « + Nouvel objet ».'); const hint = $('obj-hint'); if (hint) hint.textContent = 'Sélectionne les traits sur le plan, puis re-clique « + »'; return; }
    const name = (prompt('Nom du nouvel objet :', 'Mon objet ' + (customObjects.length + 1)) || '').trim(); if (!name) return;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; sel.forEach(e => e.points.forEach(p => { if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y; if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y; }));
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const ents = sel.map(e => {
      const o = { type: e.type, closed: !!e.closed, pts: e.points.map(p => ({ x: p.x - cx, y: p.y - cy })) };
      if (e.center) o.center = { x: e.center.x - cx, y: e.center.y - cy }; if (e.r != null) o.r = e.r;
      if (e.type === 'text') { o.text = e.text; o.hMm = e.hMm; o.align = e.align; o.valign = e.valign; o.angleDeg = e.angleDeg; o.font = e.font; if (e.zone) o.zone = true; }
      return o;
    });
    customObjects.push({ id: newObjId(), name, ents }); saveCustomObjects(); renderObjGrid();
    echo('🧰 Objet « ' + name + ' » ajouté à ta bibliothèque d’objets (' + sel.length + ' trait(s)).');
  }
  // Replace une fenêtre flottante DANS l'écran (petits écrans : jamais hors-champ).
  function clampPanelToViewport(el) {
    if (!el) return;
    requestAnimationFrame(() => {
      const r = el.getBoundingClientRect(); if (!r.width) return;
      const maxL = Math.max(6, window.innerWidth - r.width - 6), maxT = Math.max(48, window.innerHeight - r.height - 6);
      let left = Math.min(Math.max(6, r.left), maxL), top = Math.min(Math.max(48, r.top), maxT);
      el.style.right = 'auto'; el.style.left = left + 'px'; el.style.top = top + 'px';
    });
  }
  function openObjPanel() { const p = $('objPanel'); if (!p) return; p.classList.add('open'); renderObjGrid(); requestAnimationFrame(renderObjGrid); clampPanelToViewport(p); }
  function closeObjPanel() { const p = $('objPanel'); if (p) p.classList.remove('open'); }
  { const b = $('objBtn'); if (b) b.addEventListener('click', () => { const p = $('objPanel'); if (p && p.classList.contains('open')) closeObjPanel(); else openObjPanel(); }); }
  { const b = $('obj-close'); if (b) b.addEventListener('click', closeObjPanel); }
  { const b = $('obj-manage'); if (b) b.addEventListener('click', () => { objManage = !objManage; objSel.clear(); updateObjManageBtn(); renderObjGrid(); if (objManage) echo('🗂 Gestion des objets — clique tes objets persos pour les sélectionner, puis Supprimer, ou ↑↓ pour réordonner.'); }); }
  { const head = $('obj-head'), panel = $('objPanel');
    if (head && panel) head.addEventListener('mousedown', e => { if (e.target.closest('button,input,select')) return; const sx = e.clientX, sy = e.clientY, ox = panel.offsetLeft, oy = panel.offsetTop; const mv = ev => { panel.style.left = Math.max(0, ox + ev.clientX - sx) + 'px'; panel.style.top = Math.max(0, oy + ev.clientY - sy) + 'px'; }; const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); }; document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up); e.preventDefault(); }); }

  // ---------- Accueil / Drive local (mes plans) ----------
  const DOCS_KEY = 'qlygocad.docs';
  let currentDocId = null, currentDocName = 'Sans titre';
  function escHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function loadDocs() { try { return JSON.parse(localStorage.getItem(DOCS_KEY) || '[]') || []; } catch (e) { return []; } }
  function saveDocs(a) { try { localStorage.setItem(DOCS_KEY, JSON.stringify(a)); } catch (e) { echo('⚠ Stockage plein : liste non enregistrée.'); } }
  function docKey(id) { return 'qlygocad.doc.' + id; }
  function readDoc(id) { try { return JSON.parse(localStorage.getItem(docKey(id)) || 'null'); } catch (e) { return null; } }
  function writeDoc(id, data) { try { localStorage.setItem(docKey(id), JSON.stringify(data)); return true; } catch (e) { echo('⚠ Stockage plein : plan non enregistré.'); return false; } }

  // ---------- Dossiers récents (accueil) ----------
  // Chaque dossier QLYGO ouvert/enregistré est noté (n°, nom, date, miniature) -> l'accueil les liste ;
  // un clic le rouvre DEPUIS SON DOSSIER (openDossierPlan : le plan reste enregistré dans le dossier).
  function loadRecentDossiers() { try { return JSON.parse(localStorage.getItem('qlygocad.recentDossiers') || '[]') || []; } catch (e) { return []; } }
  function noteRecentDossier(numero, label, withThumb) {
    if (!numero) return;
    const all = loadRecentDossiers(), prev = all.find(x => x.numero === numero);
    let thumb = (prev && prev.thumb) || '';
    if (withThumb) { try { thumb = makeThumb() || thumb; } catch (e) { } }
    const list = all.filter(x => x.numero !== numero);
    list.unshift({ numero: numero, label: label || (prev && prev.label) || numero, date: Date.now(), thumb: thumb });
    if (list.length > 24) list.length = 24;
    try { localStorage.setItem('qlygocad.recentDossiers', JSON.stringify(list)); }
    catch (e) { try { list.forEach((x, i) => { if (i > 5) x.thumb = ''; }); localStorage.setItem('qlygocad.recentDossiers', JSON.stringify(list)); } catch (e2) { } }
  }
  function forgetRecentDossier(numero) { try { localStorage.setItem('qlygocad.recentDossiers', JSON.stringify(loadRecentDossiers().filter(x => x.numero !== numero))); } catch (e) { } }
  // Sérialisation en PRÉSERVANT les références de points partagées (cotes associatives)
  // NB : les calques masqués TEMPORAIREMENT par l'outil Hachures (quadrillage, zones…) sont enregistrés
  // VISIBLES — sinon enregistrer pendant une hachure les faisait disparaître à la réouverture.
  // Épaisseurs proposées (calques, propriétés). Très fines pour l'impression (Quentin, 25/11) ;
  // une valeur existante hors liste (import AutoCAD…) reste affichée.
  const PEN_CHOICES = [0.01, 0.03, 0.05, 0.09, 0.1, 0.13, 0.15, 0.18, 0.25, 0.35, 0.5, 0.7, 1];
  function penChoices(cur) { const a = PEN_CHOICES.slice(); if (cur != null && !a.some(v => Math.abs(v - cur) < 1e-6)) { a.push(+cur); a.sort((x, y) => x - y); } return a; }
  // RÉGLAGES PAR ÉCHELLE des zones de mise en page (« 1:100 », « 1:50 »…) : s'appliquent à TOUTES les
  // zones à cette échelle, sur toutes les pages, à l'écran comme au PDF. Clés : '100', '50'…
  //   dimMm  = hauteur du texte des cotes SUR LE PAPIER (mm) -> la cote est redimensionnée d'office ;
  //   dimPen = épaisseur des traits de cote (mm) ; penK = coefficient sur les épaisseurs du dessin.
  var scaleStyles = {};
  function serializeScene() {
    const pool = [], idx = new Map();
    const pid = p => { let i = idx.get(p); if (i == null) { i = pool.length; pool.push({ x: p.x, y: p.y }); idx.set(p, i); } return i; };
    const ser = L => L.map(e => { const o = {}; for (const k in e) { if (k === 'points' || k === 'center') continue; o[k] = e[k]; } o.pts = e.points.map(pid); if (e.center) o.c = pid(e.center); return o; });
    // 2 espaces Objet : ents = DESSIN CLASSIQUE (toujours), entsP = OBJET PLANS (création de plans), quel que soit l'espace affiché
    const cls = objSpace === 'plans' ? spaceStash.ents : scene.entities, pls = objSpace === 'plans' ? scene.entities : (spaceStash ? spaceStash.ents : null);
    const ents = ser(cls), entsP = pls ? ser(pls) : null;
    return { v: 1, pts: pool, ents, entsP, lnkOn: scene.lnkOn ? Object.assign({}, scene.lnkOn) : null, layers: scene.layers.map(l => { const o = Object.assign({}, l); if (hatchHidden && hatchHidden.layers.indexOf(l.id) >= 0) o.visible = true; return o; }), layerGroups: layerGroups().map(g => ({ id: g.id, name: g.name })), layerOrder: Array.isArray(scene.layerOrder) ? scene.layerOrder.slice() : null, emprise: scene.emprise || null, rue: scene.rue || '', cadastre: scene.cadastre || null, plansGen: scene.plansGen ? JSON.parse(JSON.stringify(scene.plansGen, (k, v) => k === '_lib' ? undefined : v)) : null, pages: pages.map(p => Object.assign({}, p)), currentLayer, clientInfo: Object.assign({}, clientInfo), scaleStyles: JSON.parse(JSON.stringify(scaleStyles || {})) };
  }
  function applyDoc(d) {
    const pool = (d.pts || []).map(p => ({ x: p.x, y: p.y }));
    scene.layers = (d.layers && d.layers.length) ? d.layers.map(l => Object.assign({}, l)) : G.createScene().layers;
    scene.layerGroups = Array.isArray(d.layerGroups) ? d.layerGroups.filter(g => g && g.id && g.name).map(g => ({ id: g.id, name: g.name })) : [];
    scene.layerOrder = Array.isArray(d.layerOrder) ? d.layerOrder.slice() : null;
    scene.emprise = (d.emprise && typeof d.emprise === 'object') ? d.emprise : null;
    scene.rue = typeof d.rue === 'string' ? d.rue : '';
    scene.cadastre = (d.cadastre && typeof d.cadastre === 'object') ? d.cadastre : null;
    scene.plansGen = (d.plansGen && typeof d.plansGen === 'object') ? d.plansGen : null; pgTLReset();
    const deser = L => (L || []).map(o => { const e = {}; for (const k in o) { if (k === 'pts' || k === 'c') continue; e[k] = o[k]; } e.points = (o.pts || []).map(i => pool[i]).filter(Boolean); if (o.c != null) e.center = pool[o.c]; return e; });
    scene.entities = deser(d.ents); objSpace = 'classic'; lnkSig = null;
    spaceStash = Array.isArray(d.entsP) ? { ents: deser(d.entsP), history: [], redo: [] } : null;
    scene.lnkOn = (d.lnkOn && typeof d.lnkOn === 'object') ? Object.assign({}, d.lnkOn) : {};
    pages = (d.pages || []).map(p => Object.assign({}, p));
    scaleStyles = (d.scaleStyles && typeof d.scaleStyles === 'object') ? JSON.parse(JSON.stringify(d.scaleStyles)) : {};
    currentLayer = (d.currentLayer && scene.layers.some(l => l.id === d.currentLayer)) ? d.currentLayer : scene.layers[0].id; baseLayer = currentLayer;
    if (d.clientInfo && typeof d.clientInfo === 'object') { clientInfo = { civ: d.clientInfo.civ || '', nom: d.clientInfo.nom || '', prenom: d.clientInfo.prenom || '' }; saveClientInfo(); }
    history = []; redoStack = []; selected = []; draft = []; op = null; opGhost = null; trimPreview = null; gripDrag = hotGrip = null;
    if (spaceStash) { spaceStash.history = []; spaceStash.redo = []; }
    markClean(); try { lnkSync(); } catch (e) { }
    // le panneau Création de plans est ouvert (onglet changé / fichier ouvert pendant la création) : on reste dans l'Objet plans
    if (typeof pgModeOpen === 'function' && pgModeOpen()) spaceSwap('plans');
  }
  function hasContent() { return scene.entities.length > 0; }
  function autoName() { const d = new Date(), p = x => String(x).padStart(2, '0'); return 'Plan ' + p(d.getDate()) + '-' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + 'h' + p(d.getMinutes()); }
  function setDocName(n) { currentDocName = n; const f = document.querySelector('.titlebar .file'); if (f) f.textContent = n + '.qcad'; }
  // ---------- Fichiers .qcad SUR LE DISQUE (récupérables / modifiables à tout moment) ----------
  let diskHandle = null;   // poignée du fichier .qcad ouvert ou enregistré sur le disque
  async function saveToDisk(saveAs) {
    if (!hasContent() && !currentDocId) { echo('Rien à enregistrer (plan vide).'); return; }
    const data = JSON.stringify(serializeScene());
    const nameGuess = ((currentDocName && currentDocName !== 'Sans titre') ? currentDocName : autoName()) + '.qcad';
    if (window.showSaveFilePicker) {
      try {
        let handle = diskHandle;
        if (saveAs || !handle) handle = await window.showSaveFilePicker({ suggestedName: nameGuess, types: [{ description: 'Plan QlygoCAD', accept: { 'application/json': ['.qcad'] } }] });
        const w = await handle.createWritable(); await w.write(data); await w.close();
        diskHandle = handle; setDocName(handle.name.replace(/\.qcad$/i, ''));
        echo('🖴 Enregistré sur ton disque : « ' + handle.name + ' » — ré-ouvrable et modifiable à tout moment.');
      } catch (e) { if (e && e.name === 'AbortError') return; echo('⚠ Enregistrement disque impossible : ' + (e && e.message || e)); }
      return;
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = nameGuess; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    echo('🖴 « ' + nameGuess + ' » téléchargé — range-le dans tes dossiers (ton navigateur ne gère pas l’enregistrement direct sur le disque).');
  }
  // Réécrit SILENCIEUSEMENT la copie locale .qcad (poignée déjà choisie), sans dialogue.
  // Sert au double enregistrement depuis saveDossierPlan. Renvoie true si écrit.
  async function backupToDiskSilent() {
    if (!diskHandle) return false;
    try { const w = await diskHandle.createWritable(); await w.write(JSON.stringify(serializeScene())); await w.close(); return true; }
    catch (e) { return false; }
  }
  async function openFromDisk() {
    if (window.showOpenFilePicker) {
      try {
        const [handle] = await window.showOpenFilePicker({ types: [{ description: 'Plan (QlygoCAD, AutoCAD)', accept: { 'application/octet-stream': ['.qcad', '.dxf', '.dwg'] } }] });
        const file = await handle.getFile();
        if (/\.dwg$/i.test(file.name)) { openDWGFile(file); return; }       // anciens plans AutoCAD
        if (/\.dxf$/i.test(file.name)) { importDXFFile(file); return; }
        loadQcadText(await file.text(), file.name); diskHandle = handle;
      } catch (e) { if (e && e.name === 'AbortError') return; echo('⚠ Ouverture annulée ou fichier illisible.'); }
      return;
    }
    const inp = $('qcadFile'); if (inp) inp.click();
  }
  // Export DXF (AutoCAD) : le .qcad reste le format natif (tout préservé), le DXF sert
  // à OUVRIR le plan dans AutoCAD / autre CAO (cotes et hachures éclatées en géométrie).
  async function exportToDxf() {
    const vs = visibleScene();
    if (!vs.entities.length) { echo('Rien à exporter (plan vide).'); return; }
    const dxf = QCAD.dxf.write(vs);
    const nameGuess = ((currentDocName && currentDocName !== 'Sans titre') ? currentDocName : autoName()) + '.dxf';
    if (window.showSaveFilePicker) {
      try { const handle = await window.showSaveFilePicker({ suggestedName: nameGuess, types: [{ description: 'DXF AutoCAD', accept: { 'application/dxf': ['.dxf'] } }] }); const w = await handle.createWritable(); await w.write(dxf); await w.close(); echo('📐 Exporté en DXF : « ' + handle.name + ' » — ouvrable dans AutoCAD et tout logiciel de CAO.'); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([dxf], { type: 'application/dxf' })); a.download = nameGuess; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    echo('📐 DXF « ' + nameGuess + ' » téléchargé — ouvrable dans AutoCAD et tout logiciel de CAO.');
  }
  function loadQcadText(txt, name) {
    let d; try { d = JSON.parse(txt); } catch (e) { echo('⚠ Fichier .qcad illisible.'); return; }
    if (!d || !d.ents) { echo('⚠ Ce n’est pas un plan QlygoCAD valide.'); return; }
    setBaseMode(false); applyDoc(d); currentDocId = null; setDocName((name || 'Plan').replace(/\.qcad$/i, ''));
    renderLayerSelect(); renderPageTabs(); hideHome(); activePage = 'model'; setTool('select'); resize(); fit();
    echo('🖴 Plan « ' + (name || '') + ' » ouvert depuis ton disque — modifie-le puis Ctrl+Maj+S pour ré-enregistrer au même endroit.');
  }

  // Miniature : rendu de la scène ajustée sur une petite toile (fond papier blanc)
  function fitViewFor(b, W, H) {
    if (!(b.w || b.h)) return { pxPerMm: 0.05, panXmm: -W / 0.1, panYmm: -H / 0.1, canvasW: W, canvasH: H };
    const pad = Math.max(b.w, b.h) * 0.08 + 500, ppm = Math.min(W / (b.w + 2 * pad), H / (b.h + 2 * pad));
    return { pxPerMm: ppm, panXmm: b.minX - (W / ppm - b.w) / 2, panYmm: b.minY - (H / ppm - b.h) / 2, canvasW: W, canvasH: H };
  }
  function makeThumb() {
    const W = 260, H = 150, c = document.createElement('canvas'); c.width = W; c.height = H;
    const cx = c.getContext('2d'); cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, W, H);
    const vs = visibleScene(), v = fitViewFor(G.bounds(vs), W, H);
    for (const e of vs.entities) if (e.type === 'image') R.drawImage(cx, v, e);
    for (const e of vs.entities) if (e.type === 'hatch') R.drawHatch(cx, v, e, fillCol(e, id => layerById(id).color));
    for (const e of vs.entities) { if (e.type === 'hatch' || e.type === 'image') continue; if (e.type === 'dim') R.drawDim(cx, v, e, false, mapColor(e.color || layerById(e.layer).color)); else if (e.type === 'text') R.drawText(cx, v, e, mapColor(e.color || layerById(e.layer).color)); else R.drawEntity(cx, v, e, mapColor(e.color || layerById(e.layer).color), (layerById(e.layer).penMm != null ? layerById(e.layer).penMm : 0.25)); }
    try { return c.toDataURL('image/jpeg', 0.55); } catch (e) { return ''; }
  }
  function saveCurrent(ask) {
    // Plan lié à un dossier QLYGO -> on enregistre DANS le dossier (pas dans le navigateur).
    if (currentDossier) { if (editingBase) setBaseMode(false); saveDossierPlan(); return true; }
    if (editingBase) return ask ? saveAsBaseConfirm() : false;   // plan de base : jamais d'enregistrement « silencieux »
    if (!hasContent() && !currentDocId) { echo('Rien à enregistrer (plan vide).'); return false; }
    let name = currentDocName;
    if (ask) { const n = (prompt('Nom du plan :', name === 'Sans titre' ? autoName() : name) || '').trim(); if (!n) return false; name = n; }
    else if (name === 'Sans titre') name = autoName();
    if (!currentDocId) currentDocId = 'd' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
    if (!writeDoc(currentDocId, serializeScene())) return false;
    const docs = loadDocs(), meta = { id: currentDocId, name, date: Date.now(), thumb: makeThumb() };
    const i = docs.findIndex(x => x.id === currentDocId); if (i >= 0) docs[i] = meta; else docs.unshift(meta);
    saveDocs(docs); setDocName(name);
    // Ta version enregistrée devient CELLE qui prime au prochain démarrage (priorité
    // sur le plan de base généré par le code).
    try { localStorage.setItem('qlygocad.lastDoc', currentDocId); } catch (e) { }
    markClean();
    echo('💾 « ' + name + ' » enregistré — c’est cette version qui s’ouvrira au prochain lancement.'); return true;
  }
  function openDoc(id) {
    const data = readDoc(id); if (!data) { echo('Plan introuvable.'); return; }
    const meta = loadDocs().find(x => x.id === id);
    setBaseMode(false); applyDoc(data); currentDocId = id; setDocName(meta ? meta.name : 'Sans titre');
    renderLayerSelect(); renderPageTabs(); hideHome(); activePage = 'model'; setTool('select'); resize(); fit();
    echo('📂 Plan « ' + (meta ? meta.name : '') + ' » ouvert.');
  }
  function newPlan() {
    setBaseMode(false);
    const fresh = G.createScene(); scene.layers = fresh.layers; scene.entities = []; pages = []; scene.layerGroups = []; scene.layerOrder = null; scene.emprise = null; scene.rue = ''; scene.cadastre = null; scene.plansGen = null; pgTLReset();
    currentLayer = scene.layers[0].id; baseLayer = currentLayer; history = []; redoStack = []; selected = []; draft = []; op = null; currentDocId = null;
    setDocName('Sans titre'); renderLayerSelect(); renderPageTabs(); hideHome(); activePage = 'model'; setTool('select'); resize(); fit();
    markClean();
    echo('📄 Nouveau plan — bonne conception !');
  }
  function deleteDoc(id) { saveDocs(loadDocs().filter(x => x.id !== id)); try { localStorage.removeItem(docKey(id)); } catch (e) { } if (currentDocId === id) { currentDocId = null; setDocName('Sans titre'); } renderHomeGrid(); }
  function renameDoc(id) { const docs = loadDocs(), m = docs.find(x => x.id === id); if (!m) return; const n = (prompt('Renommer le plan :', m.name) || '').trim(); if (!n) return; m.name = n; saveDocs(docs); if (currentDocId === id) setDocName(n); renderHomeGrid(); }
  function showHome() {
    if (editingBase) { if (isDirty() && !confirm('Le plan de base a des modifications non définies comme base. Les abandonner ?')) return; setBaseMode(false); }
    else if (hasContent()) saveCurrent(false);
    renderHomeGrid(); $('home').classList.add('show');
    if (qtPlansOnly()) { const p = $('plansPanel'); if (p) p.classList.remove('open'); }   // tablette : rouvert (sur le plan choisi) en quittant l'accueil
  }
  function hideHome() { $('home').classList.remove('show');
    if (qtPlansOnly()) setTimeout(() => { const p = $('plansPanel'); if (!$('home').classList.contains('show') && !(p && p.classList.contains('open'))) openPlansPanel(); }, 350); }   // tablette : un plan ouvert = la Création de plans
  // Retour au launcher QLYGO : si des modifs ne sont pas enregistrées, on DEMANDE avant
  // de quitter (sinon perte du travail). Clic accidentel -> « Annuler ».
  function goBackToLauncher() { location.href = 'launcher.html'; }
  function qcadBack() { if (!isDirty()) { goBackToLauncher(); return; } showBackConfirm(); }
  function showBackConfirm() {
    if (document.getElementById('backConfirm')) return;
    const ov = document.createElement('div'); ov.id = 'backConfirm';
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(8,11,18,.74);display:flex;align-items:center;justify-content:center;font-family:Inter,system-ui,sans-serif';
    const box = document.createElement('div');
    box.style.cssText = 'background:#161b27;border:1px solid #2a3348;max-width:430px;width:90%;padding:26px 26px 22px;box-shadow:0 24px 60px rgba(0,0,0,.6);color:#e9ebf3';
    box.innerHTML = '<div style="font:600 17px Inter,sans-serif;margin-bottom:8px">Revenir à QLYGO ?</div>' +
      '<div style="color:#8892b0;font-size:13.5px;line-height:1.5;margin-bottom:22px">Ton plan contient des modifications <b style="color:#e9ebf3">non enregistrées</b>. Si tu quittes sans enregistrer, elles seront perdues.</div>' +
      '<div style="display:flex;flex-direction:column;gap:9px">' +
      '<button id="bc-save" style="padding:12px;border:none;cursor:pointer;color:#fff;font:700 14px Inter,sans-serif;background:linear-gradient(135deg,#2f7a12,#45a518)">💾 Enregistrer et quitter</button>' +
      '<button id="bc-quit" style="padding:12px;border:1px solid #5a2330;cursor:pointer;color:#ff9b9b;font:600 13px Inter,sans-serif;background:rgba(229,62,62,.08)">Quitter sans enregistrer</button>' +
      '<button id="bc-cancel" style="padding:12px;border:1px solid #2a3348;cursor:pointer;color:#cdd3e0;font:600 13px Inter,sans-serif;background:transparent">Annuler (rester sur le plan)</button>' +
      '</div>';
    ov.appendChild(box); document.body.appendChild(ov);
    function onKey(e) { if (e.key === 'Escape') close(); }
    function close() { if (ov.parentNode) ov.parentNode.removeChild(ov); document.removeEventListener('keydown', onKey); }
    document.getElementById('bc-save').onclick = () => { if (saveCurrent(false)) goBackToLauncher(); else close(); };
    document.getElementById('bc-quit').onclick = goBackToLauncher;
    document.getElementById('bc-cancel').onclick = close;
    ov.addEventListener('click', e => { if (e.target === ov) close(); });
    document.addEventListener('keydown', onKey);
  }
  window.qcadBack = qcadBack;
  function renderRecentDossiers() {
    const g = $('home-recent'), h = $('home-recent-h'); if (!g) return; g.innerHTML = '';
    const rec = loadRecentDossiers(); g.style.display = h.style.display = rec.length ? '' : 'none';
    const p = x => String(x).padStart(2, '0');
    rec.forEach(m => {
      const d = new Date(m.date), ds = p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
      const c = document.createElement('div'); c.className = 'doc-card';
      c.innerHTML = (m.thumb ? '<div class="doc-thumb" style="background-image:url(' + m.thumb + ')"></div>' : '<div class="doc-thumb" style="display:flex;align-items:center;justify-content:center;font-size:42px">📁</div>') +
        '<div class="doc-meta"><span class="nm">' + escHtml(m.label) + '</span><div class="doc-act"><button data-a="del" title="Retirer de la liste (le dossier n’est pas supprimé)">✕</button></div></div>' +
        '<div class="doc-meta" style="padding-top:0"><span class="dt">Dossier ' + escHtml(m.numero) + ' · ' + ds + '</span></div>';
      const open = () => { setBaseMode(false); hideHome(); openDossierPlan(m.numero); };
      c.querySelector('.doc-thumb').onclick = open; c.querySelector('.nm').onclick = open;
      c.querySelector('[data-a="del"]').onclick = ev => { ev.stopPropagation(); forgetRecentDossier(m.numero); renderRecentDossiers(); };
      g.appendChild(c);
    });
  }
  function renderHomeGrid() {
    renderRecentDossiers();
    const g = $('home-grid'); if (!g) return; g.innerHTML = '';
    const nw = document.createElement('div'); nw.className = 'doc-card newc'; nw.innerHTML = '<div class="plus">＋</div><div class="lbl">Nouveau plan</div>'; nw.onclick = newPlan; g.appendChild(nw);
    const docs = loadDocs();
    docs.forEach(m => {
      const d = new Date(m.date), p = x => String(x).padStart(2, '0');
      const ds = p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
      const c = document.createElement('div'); c.className = 'doc-card';
      c.innerHTML = '<div class="doc-thumb" style="background-image:url(' + (m.thumb || '') + ')"></div>' +
        '<div class="doc-meta"><span class="nm">' + escHtml(m.name) + '</span><div class="doc-act"><button data-a="ren" title="Renommer">✎</button><button data-a="del" title="Supprimer">🗑</button></div></div>' +
        '<div class="doc-meta" style="padding-top:0"><span class="dt">' + ds + '</span></div>';
      c.querySelector('.doc-thumb').onclick = () => openDoc(m.id);
      c.querySelector('.nm').onclick = () => openDoc(m.id);
      c.querySelector('[data-a="ren"]').onclick = ev => { ev.stopPropagation(); renameDoc(m.id); };
      c.querySelector('[data-a="del"]').onclick = ev => { ev.stopPropagation(); if (confirm('Supprimer « ' + m.name + ' » ? (définitif)')) deleteDoc(m.id); };
      g.appendChild(c);
    });
  }
  { const b = $('homeBtn'); if (b) b.addEventListener('click', showHome); }
  { const b = $('saveBtn'); if (b) b.addEventListener('click', () => saveCurrent(true)); }
  { const b = $('dev-editbase'); if (b) b.addEventListener('click', () => {
      if (!confirm('Ouvrir le PLAN DE BASE pour le modifier ?\n\nTes changements ne deviendront la base que lorsque tu cliqueras « ⭐ Enregistrer comme plan de base ».')) return;
      try { localStorage.removeItem('qlygocad.lastDoc'); } catch (e) { }
      currentDossier = null; currentDossierPlanId = null; currentDocId = null;
      loadBasePlan().then(() => { hideHome(); setDocName('Plan de base QLYGO_CAD'); setBaseMode(true); markClean(); }).catch(err => echo('⚠ ' + (err && err.message || err)));
    }); }
  { const b = $('dev-libexp'); if (b) b.addEventListener('click', exportLibFile); }
  { const b = $('dev-libimp'); if (b) b.addEventListener('click', importLibFile); }
  { const b = $('dev-libsync'); if (b) b.addEventListener('click', () => { _libReady = true; pushLibToDrive(true); }); }
  { const b = $('dev-fromdossier'); if (b) b.addEventListener('click', () => { const n = (prompt('Numéro du dossier dont le plan devient la base (ex. 17110) :', '') || '').trim(); if (n) loadBaseFromDossier(n); }); }
  { const b = $('dev-export'); if (b) b.addEventListener('click', () => { if (!editingBase) { echo('Ouvre d’abord le plan de base (« Modifier le plan de base »), puis exporte-le.'); return; } exportBaseFile(); }); }
  { const d = $('home-dev'); if (d) d.addEventListener('toggle', () => { if (d.open) renderBaseHistory(); }); }
  { const b = $('importPdfBtn'); if (b) b.addEventListener('click', () => $('pdfFile').click()); }
  { const b = $('publishBtn'); if (b) b.addEventListener('click', () => publishPdf()); }
  { const b = $('home-new'); if (b) b.addEventListener('click', newPlan); }

  // ---------- Plan de base (document chargé au démarrage) ----------
  function circleFrom(c, r) { const n = 48, p = []; for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI; p.push({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r }); } return p; }
  // Désérialise le format compact v2 (pool de points partagés + entités légères).
  function applyCompact(doc) {
    scene.layers = (doc.layers || []).map((L, i) => ({ id: 'l' + i, name: L.name || ('Calque ' + i), color: L.color || '#9fb0d0', penMm: (L.pen != null ? L.pen : 0.25), visible: L.v !== false, locked: !!L.lk, frozen: !!L.fz }));
    if (!scene.layers.length) scene.layers = G.createScene().layers; scene.layerGroups = []; scene.layerOrder = null; scene.emprise = null; scene.rue = ''; scene.cadastre = null; scene.plansGen = null; pgTLReset();
    const byName = {}; scene.layers.forEach(l => { byName[l.name] = l.id; });
    const P = doc.pool || [], pool = new Array(P.length / 2);
    for (let i = 0; i < pool.length; i++) pool[i] = { x: P[i * 2], y: P[i * 2 + 1] };
    const pt = i => pool[i];
    scene.entities = (doc.ents || []).map(o => {
      const layer = byName[o.l] || scene.layers[0].id, color = o.c || null;
      if (o.t === 'x') return { type: 'text', points: [pt(o.i)], text: o.s, hMm: o.h, angleDeg: o.a || 0, layer, color };
      if (o.t === 'o') { const c = pt(o.i); return { type: 'circle', center: c, r: o.r, points: circleFrom(c, o.r), closed: true, layer, color, penMm: 0.25 }; }
      if (o.t === 'h') return { type: 'hatch', points: o.p.map(pt), pattern: 'solid', color, spacingMm: 300, angleDeg: 45, layer };
      return { type: 'polyline', points: o.p.map(pt), layer, color, penMm: 0.25, closed: !!o.k };
    });
    // QlygoCAD = outil de PLANS : on ne garde PAS les onglets de présentation
    // hérités du fichier AutoCAD (DP5, DP7, DP8, DP11…). Seules nos mises en page
    // à gabarit (DP02/DP03/DP04, champ `template`) sont conservées. L'utilisateur
    // crée ses présentations depuis le bouton ＋ de la barre des pages.
    pages = (doc.pages || []).filter(p => p && p.template).map(p => ({ id: p.id || ('pg' + Math.random().toString(36).slice(2)), name: p.name || 'Page', paper: p.paper || 'A4', orientation: p.orientation || 'portrait', scaleDenom: p.scaleDenom || 100, offX: p.offX || 0, offY: p.offY || 0, template: p.template, layoutData: p.layoutData }));
    currentLayer = scene.layers[0].id; baseLayer = currentLayer; history = []; redoStack = []; selected = []; draft = []; op = null;
    markSceneDirty();
  }
  // Ajoute les entités d'un doc compact à la scène EXISTANTE (mappe les calques par nom).
  // `tag` marque les entités (ex. _lib pour le catalogue de la bibliothèque, retirable).
  function appendCompact(doc, tag) {
    const byName = {}; scene.layers.forEach(l => { byName[l.name] = l.id; });
    const P = doc.pool || [], pool = new Array(P.length / 2);
    for (let i = 0; i < pool.length; i++) pool[i] = { x: P[i * 2], y: P[i * 2 + 1] };
    const pt = i => pool[i];
    for (const o of (doc.ents || [])) {
      const layer = byName[o.l] || scene.layers[0].id, color = o.c || null;
      let e;
      if (o.t === 'x') e = { type: 'text', points: [pt(o.i)], text: o.s, hMm: o.h, angleDeg: o.a || 0, layer, color };
      else if (o.t === 'o') { const c = pt(o.i); e = { type: 'circle', center: c, r: o.r, points: circleFrom(c, o.r), closed: true, layer, color, penMm: 0.25 }; }
      else if (o.t === 'h') e = { type: 'hatch', points: o.p.map(pt), pattern: 'solid', color, spacingMm: 300, angleDeg: 45, layer };
      else e = { type: 'polyline', points: o.p.map(pt), layer, color, penMm: 0.25, closed: !!o.k };
      if (tag) e._lib = true;
      scene.entities.push(e);
    }
    markSceneDirty();
  }
  // ---------- MENUISERIE INTELLIGENTE : sélection + Tab = vierge → volet battant → volet roulant ----------
  async function ensureLibData() {
    if (libData) return true;
    try { const doc = await fetchGzJson('assets/qlygo-menuiseries-items.json.gz?v=55'); libData = libExtend(doc.items || []); libLoaded = true; return true; } catch (e) { echo('⚠ Bibliothèque indisponible.'); return false; }
  }
  const VOL_ORDER = ['vierge', 'battant', 'roulant'];
  // HAUTEURS au-delà de la bibliothèque : portes d'entrée jusqu'à 2,30 m, portes-fenêtres 2,40 m, fenêtres 2,00 m, garages 2,40 m.
  // On ajoute des modèles plus hauts, ÉTIRÉS en hauteur depuis le plus haut de chaque largeur / nombre de vantaux
  // (le coffre de volet roulant, au-dessus, garde sa taille) -> une porte d'entrée de 2,50 m se dessine en 2,50 m.
  function libExtend(items) {
    const MAXH = { porte: 2800, pf: 2800, fenetre: 2400, garage: 3000 }, top = {};
    items.forEach(it => { const k = it.type + '|' + it.v + '|' + it.w; if (MAXH[it.type] && (!top[k] || it.h > top[k].h)) top[k] = it; });
    const out = items.slice();
    Object.keys(top).forEach(k => { const it = top[k];
      for (let H = it.h + 100; H <= MAXH[it.type]; H += 100) {
        const s = H / it.h, f = y => y <= it.h + 1 ? y * s : y + H - it.h, mapG = g => g && g.map(o => Object.assign({}, o, { p: o.p.map((v, i) => i % 2 ? f(v) : v) }));
        const c = Object.assign({}, it, { h: H, by: f(it.by), vierge: mapG(it.vierge), battant: mapG(it.battant), roulant: mapG(it.roulant), etire: true });
        if (it.rby != null) c.rby = f(it.rby); out.push(c);
      } });
    return out;
  }
  function variantGeom(it, v) { return v === 'battant' ? (it.battant || it.vierge) : v === 'persienne' ? (persGeom(it) || it.vierge) : v === 'roulant' ? (it.roulant || it.vierge) : it.vierge; }
  // VOLETS PERSIENNÉS : le dessin du volet battant de la bibliothèque, dont chaque vantail (rectangle à côté de la fenêtre) est redessiné
  //   en persiennes : cadre de 5 cm, traverse au milieu, lames horizontales tous les 4,5 cm (planches et écharpe en Z retirées)
  function persGeom(it) { if (!it.battant) return null; if (it._pers) return it._pers;
    const bb = o => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < o.p.length; i += 2) { a = Math.min(a, o.p[i]); c = Math.max(c, o.p[i]); b = Math.min(b, o.p[i + 1]); d = Math.max(d, o.p[i + 1]); } return [a, b, c, d]; };
    let vx0 = 1e9, vx1 = -1e9; it.vierge.forEach(o => { const q = bb(o); vx0 = Math.min(vx0, q[0]); vx1 = Math.max(vx1, q[2]); });
    const out = (q => q[2] <= vx0 + 1 || q[0] >= vx1 - 1), leaves = it.battant.filter(o => o.k && o.p.length === 8 && out(bb(o)) && bb(o)[3] - bb(o)[1] > 200).map(bb), G = it.battant.filter(o => !out(bb(o)));
    const R = (a, b, c, d) => ({ p: [a, b, c, b, c, d, a, d], k: 1 }), L = (a, b, c, d) => ({ p: [a, b, c, d] });
    leaves.forEach(([a, b, c, d]) => { const e = 50, m = (b + d) / 2; G.push(R(a, b, c, d), R(a + e, b + e, c - e, d - e), L(a + e, m - 20, c - e, m - 20), L(a + e, m + 20, c - e, m + 20));
      for (let y = b + e + 45; y < d - e - 10; y += 45) if (Math.abs(y - m) > 30) G.push(L(a + e, y, c - e, y)); });
    return (it._pers = leaves.length ? G : null); }
  function variantBase(it, v) { return (v === 'roulant' && it.roulant && it.rbx != null) ? { x: it.rbx, y: it.rby } : { x: it.bx, y: it.by }; }
  // Transformation affine (moindres carrés) qui envoie les points du modèle sur les points posés :
  // garde la position, mais aussi une rotation / mise à l'échelle / symétrie faite après la pose.
  function fitAffine(src, dst) {
    let Sxx = 0, Sxy = 0, Syy = 0, Sx = 0, Sy = 0, n = src.length, bx = [0, 0, 0], by = [0, 0, 0];
    for (let i = 0; i < n; i++) { const p = src[i], q = dst[i]; Sxx += p.x * p.x; Sxy += p.x * p.y; Syy += p.y * p.y; Sx += p.x; Sy += p.y; bx[0] += p.x * q.x; bx[1] += p.y * q.x; bx[2] += q.x; by[0] += p.x * q.y; by[1] += p.y * q.y; by[2] += q.y; }
    const M = [[Sxx, Sxy, Sx], [Sxy, Syy, Sy], [Sx, Sy, n]];
    const det = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const D = det(M); if (Math.abs(D) < 1e-6) return null;
    const solve = b => [0, 1, 2].map(c => det(M.map((row, r) => row.map((v, j) => j === c ? b[r] : v))) / D);
    const a = solve(bx), d = solve(by);
    return p => ({ x: a[0] * p.x + a[1] * p.y + a[2], y: d[0] * p.x + d[1] * p.y + d[2] });
  }
  async function menuCycle(dir) {
    const sel = selected.find(e => e.menu && e.menu.sig); if (!sel) return false;
    if (!(await ensureLibData())) return true;
    const it = libData.find(x => libSig(x) === sel.menu.sig); if (!it) { echo('Modèle de menuiserie introuvable dans la bibliothèque.'); return true; }
    const avail = VOL_ORDER.filter(v => v === 'vierge' ? it.vierge : (it[v] && it[v].length));
    if (avail.length < 2) { echo('Cette menuiserie n’existe qu’en version ' + (VOLET_LABEL[avail[0]] || 'vierge').toLowerCase() + '.'); return true; }
    const cur = sel.menu.vol || 'vierge', next = avail[(avail.indexOf(cur) + dir + avail.length) % avail.length];
    const G0 = variantGeom(it, cur), b0 = variantBase(it, cur), G1 = variantGeom(it, next), b1 = variantBase(it, next);
    // Traits de CETTE menuiserie : même groupe ; pour chaque trait du modèle, le plus proche de la sélection
    const c0 = R._bbox(sel), cx = (c0[0] + c0[2]) / 2, cy = (c0[1] + c0[3]) / 2;
    const same = scene.entities.filter(e => e.menu && e.menu.gid === sel.menu.gid && (e.menu.vol || 'vierge') === cur);
    const group = [], src = [], dst = [];
    for (let k = 0; k < G0.length; k++) {
      let best = null, bd = Infinity;
      for (const e of same) if (e.menu.k === k) { const b = R._bbox(e), d = Math.hypot((b[0] + b[2]) / 2 - cx, (b[1] + b[3]) / 2 - cy); if (d < bd) { bd = d; best = e; } }
      if (!best) continue; group.push(best);
      const o = G0[k]; if (best.points.length * 2 === o.p.length) for (let i = 0; i < o.p.length; i += 2) { src.push({ x: o.p[i], y: o.p[i + 1] }); dst.push(best.points[i / 2]); }
    }
    const T = src.length >= 3 ? fitAffine(src, dst) : null;
    if (!T) { echo('Cette menuiserie a été trop modifiée pour changer son volet automatiquement.'); return true; }
    const lay = sel.layer, pen = sel.penMm != null ? sel.penMm : 0.25;
    const fresh = G1.map((o, k) => { const pts = []; for (let i = 0; i < o.p.length; i += 2) pts.push(T({ x: o.p[i] - b1.x + b0.x, y: o.p[i + 1] - b1.y + b0.y })); return { type: 'polyline', points: pts, layer: lay, color: o.c || null, penMm: pen, closed: !!o.k, menu: { gid: sel.menu.gid, sig: sel.menu.sig, vol: next, k } }; });
    pushHistory(group);
    const kill = new Set(group); scene.entities = scene.entities.filter(e => !kill.has(e)); fresh.forEach(e => scene.entities.push(e));
    selected = fresh; markSceneDirty(); refreshProps();
    echo('🪟 ' + (TYPE_LABEL[it.type] || 'Menuiserie') + ' ' + (it.w / 10) + '×' + (it.h / 10) + ' : ' + (VOLET_LABEL[next] || next) + ' (Tab = suivant · Maj+Tab = précédent · Ctrl+Z = annuler).');
    paint(); return true;
  }
  // ---------- Bibliothèque de menuiseries = TABLEUR flottant (vignettes + dimensions) ----------
  // Catalogue PRÉ-DÉCOUPÉ (asset items) : chaque menuiserie = 1 vignette avec ses
  // dimensions (L×H) et un bouton « Copier ». Filtre par catégorie + recherche par
  // dimensions. Rien n'est posé sur l'Objet tant qu'on ne colle pas (Ctrl+V).
  let libLoaded = false, libLoading = false, libPanelOpen = false, libData = null;
  // 3 axes de filtre : TYPE de menuiserie × VOLET (overlay) × VANTAUX, + recherche L/H.
  let libType = 'all', libVolet = 'vierge', libVant = 'all', libW = '', libH = '';
  const TYPE_ORDER = ['all', 'fenetre', 'pf', 'porte', 'garage'];
  const TYPE_LABEL = { all: 'Tous types', fenetre: 'Fenêtre', pf: 'Porte-fenêtre', porte: 'Porte d\'entrée', garage: 'Porte de garage' };
  const TYPE_VANT = { fenetre: 1, pf: 1 };   // types où le nb de vantaux est pertinent à afficher
  const VOLET_LABEL = { vierge: 'Vierge', battant: 'Volet battant', roulant: 'Volet roulant' };
  function entInView(e) { return !e._lib; }   // (plus de catalogue brut dans la scène)
  // --- Géométrie RÉELLE issue de la bibliothèque (copie L = +volet battant, copie R = +volet roulant).
  //     On ne redessine rien : on utilise les traits exacts du fichier source. {p, k?closed} ---
  function libGeom(it) {   // traits à afficher/coller selon le volet choisi (repli sur vierge si absent)
    if (libVolet === 'battant') return it.battant || it.vierge;
    if (libVolet === 'roulant') return it.roulant || it.vierge;
    return it.vierge;
  }
  function libBase(it) {   // point d'accroche au curseur = centre-haut du cadre
    if (libVolet === 'roulant' && it.roulant && it.rbx != null) return { x: it.rbx, y: it.rby };
    return { x: it.bx, y: it.by };
  }
  // La vignette est IDENTIQUE à ce qui sera collé.
  function libCompose(it) { return libGeom(it); }
  function libMatch(it) {
    if (libType !== 'all' && it.type !== libType) return false;
    if (libVant !== 'all' && it.v !== +libVant) return false;
    const w = parseFloat(libW), h = parseFloat(libH);   // cm
    if (!isNaN(w) && Math.abs(it.w / 10 - w) > 2.5) return false;
    if (!isNaN(h) && Math.abs(it.h / 10 - h) > 2.5) return false;
    return true;
  }
  function libFiltered() { return libData ? libData.filter(libMatch) : []; }
  function libDrawThumb(cv, it) {
    const ctx = cv.getContext('2d'), W = cv.width, H = cv.height, pad = 8;
    // Bibliothèque : fond BLANC + traits NOIRs (inverse de la scène) — demande utilisateur.
    ctx.clearRect(0, 0, W, H); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    const ents = libCompose(it);
    let a = 1e18, b = 1e18, c = -1e18, d = -1e18;   // bbox de la géométrie composée
    for (const o of ents) for (let i = 0; i < o.p.length; i += 2) { const x = o.p[i], y = o.p[i + 1]; if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; }
    const gw = (c - a) || 1, gh = (d - b) || 1;
    const sc = Math.min((W - 2 * pad) / gw, (H - 2 * pad) / gh);
    const ox = (W - gw * sc) / 2, oy = (H - gh * sc) / 2;
    ctx.lineWidth = 1; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const o of ents) {
      const p = o.p; if (p.length < 4) continue; ctx.beginPath();
      ctx.moveTo(ox + (p[0] - a) * sc, H - (oy + (p[1] - b) * sc));
      for (let i = 2; i < p.length; i += 2) ctx.lineTo(ox + (p[i] - a) * sc, H - (oy + (p[i + 1] - b) * sc));
      if (o.k) ctx.closePath();
      if (o.f) { ctx.fillStyle = o.f; ctx.fill(); }
      ctx.strokeStyle = o.c || '#111111'; ctx.stroke();
    }
  }
  // Chaque menuiserie posée garde son MODÈLE (e.menu) -> sélection + Tab = changer de volet sur place.
  const libSig = it => it.type + '|' + it.v + '|' + it.w + '|' + it.h;
  function libCopyItem(it) {
    const layId = ensureLayer('MENUISERIE-BIB', '#cfd6e4'), gid = 'm' + Date.now().toString(36);
    const ents = libCompose(it).map((o, k) => { const pts = []; for (let i = 0; i < o.p.length; i += 2) pts.push({ x: o.p[i], y: o.p[i + 1] }); return { type: 'polyline', points: pts, layer: layId, color: o.c || null, penMm: 0.25, closed: !!o.k, menu: { gid, sig: libSig(it), vol: libVolet, k } }; });
    clipboard = { ents, base: libBase(it), layers: clipLayers(ents) };   // accroche = centre-haut du cadre
    renderLayerSelect(); refreshLayers();
    const vl = libVolet === 'vierge' ? '' : ' + ' + VOLET_LABEL[libVolet].toLowerCase();
    echo('⧉ ' + (TYPE_LABEL[it.type] || 'Menuiserie') + ' ' + (it.w / 10) + '×' + (it.h / 10) + ' cm' + vl + ' copiée — Ctrl+V, place au curseur puis clique. Une fois posée : sélectionne-la + Tab pour changer de volet.');
  }
  function libRenderGrid() {
    const grid = $('lb-grid'); if (!grid) return; grid.innerHTML = '';
    if (!libData) { grid.innerHTML = '<div class="lb-empty">Chargement…</div>'; return; }
    const list = libFiltered(); const CAP = 300;
    const cnt = $('lb-count'); if (cnt) cnt.textContent = list.length + ' menuiserie' + (list.length > 1 ? 's' : '');
    if (!list.length) { grid.innerHTML = '<div class="lb-empty">Aucune menuiserie pour ce filtre. Change de type ou de dimensions.</div>'; return; }
    const frag = document.createDocumentFragment();
    list.slice(0, CAP).forEach(it => {
      const card = document.createElement('div'); card.className = 'lb-card'; card.title = 'Cliquer pour copier — puis Ctrl+V pour poser sur le plan';
      // Toute la case est cliquable : survol = orange, clic = copie directe (plus besoin de viser l'icône).
      card.onclick = () => libCopyItem(it);
      const cv = document.createElement('canvas'); cv.width = 264; cv.height = 220; card.appendChild(cv); libDrawThumb(cv, it);
      const dim = document.createElement('div'); dim.className = 'lb-dim'; dim.textContent = (it.w / 10) + ' × ' + (it.h / 10) + ' cm'; card.appendChild(dim);
      const sub = document.createElement('div'); sub.className = 'lb-sub';
      const vtxt = TYPE_VANT[it.type] ? ' · ' + it.v + (it.v > 1 ? ' vantaux' : ' vantail') : '';
      sub.textContent = (TYPE_LABEL[it.type] || it.type) + vtxt + (libVolet !== 'vierge' ? ' · ' + VOLET_LABEL[libVolet].toLowerCase() : ''); card.appendChild(sub);
      const btn = document.createElement('button'); btn.className = 'lb-cbtn'; btn.textContent = '⧉'; btn.title = 'Copier cette menuiserie'; btn.onclick = e => { e.stopPropagation(); libCopyItem(it); }; card.appendChild(btn);
      frag.appendChild(card);
    });
    grid.appendChild(frag);
    if (list.length > CAP) { const m = document.createElement('div'); m.className = 'lb-empty'; m.textContent = '… et ' + (list.length - CAP) + ' autres — affine avec la largeur / hauteur.'; grid.appendChild(m); }
  }
  function libSyncControls() { const c = $('lb-cat'); if (c) c.value = libType; const v = $('lb-volet'); if (v) v.value = libVolet; const n = $('lb-vant'); if (n) n.value = libVant; }
  function initLibPanel() {
    const cat = $('lb-cat'); if (cat) {
      cat.onchange = () => { libType = cat.value; libRenderGrid(); };
      // molette sur le sélecteur de type = changer de type sans ouvrir le menu
      cat.addEventListener('wheel', e => { e.preventDefault(); const i = TYPE_ORDER.indexOf(libType); const ni = Math.max(0, Math.min(TYPE_ORDER.length - 1, i + (e.deltaY > 0 ? 1 : -1))); libType = TYPE_ORDER[ni]; libSyncControls(); libRenderGrid(); }, { passive: false });
    }
    const vol = $('lb-volet'); if (vol) vol.onchange = () => { libVolet = vol.value; libRenderGrid(); };
    const vant = $('lb-vant'); if (vant) vant.onchange = () => { libVant = vant.value; libRenderGrid(); };
    const wIn = $('lb-w'); if (wIn) wIn.oninput = () => { libW = wIn.value; libRenderGrid(); };
    const hIn = $('lb-h'); if (hIn) hIn.oninput = () => { libH = hIn.value; libRenderGrid(); };
    const close = $('lb-close'); if (close) close.onclick = () => closeLibPanel();
    const head = $('lb-head'), panel = $('libPanel');
    if (head && panel) head.addEventListener('mousedown', e => {
      if (e.target.closest('select,button,input')) return;
      const sx = e.clientX, sy = e.clientY, ox = panel.offsetLeft, oy = panel.offsetTop;
      const mv = ev => { panel.style.left = Math.max(0, ox + ev.clientX - sx) + 'px'; panel.style.top = Math.max(0, oy + ev.clientY - sy) + 'px'; };
      const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); };
      document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up); e.preventDefault();
    });
    const rz = $('lb-resize');
    if (rz && panel) rz.addEventListener('mousedown', e => {
      const sx = e.clientX, sy = e.clientY, ow = panel.offsetWidth, oh = panel.offsetHeight;
      // largeur mini = 4 colonnes toujours visibles (demande utilisateur)
      const mv = ev => { panel.style.width = Math.max(680, ow + ev.clientX - sx) + 'px'; panel.style.height = Math.max(300, oh + ev.clientY - sy) + 'px'; };
      const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); };
      document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up); e.preventDefault(); e.stopPropagation();
    });
  }
  async function openLibPanel() {
    if (libLoading) return;
    if (!libData) {
      libLoading = true; updateMenuBtn();
      const panel0 = $('libPanel'); if (panel0) panel0.classList.add('open'); libPanelOpen = true;
      const g = $('lb-grid'); if (g) g.innerHTML = '<div class="lb-empty">⏳ Chargement de la bibliothèque…</div>';
      try { const doc = await fetchGzJson('assets/qlygo-menuiseries-items.json.gz?v=55'); libData = libExtend(doc.items || []); libLoaded = true; }
      catch (e) { echo('⚠ Bibliothèque indisponible (' + (e && e.message || e) + ').'); libLoading = false; updateMenuBtn(); return; }
      libLoading = false;
    }
    const panel = $('libPanel'); if (panel) { panel.classList.add('open'); clampPanelToViewport(panel); }
    libPanelOpen = true; updateMenuBtn(); libSyncControls(); libRenderGrid();
    // Curseur directement dans « Largeur » : ouvrir → taper largeur → Tab → hauteur, sans viser à la souris.
    const wIn = $('lb-w'); if (wIn) { try { wIn.focus(); wIn.select(); } catch (e) { } }
    echo('📚 Bibliothèque : tape la Largeur (Tab → Hauteur) · Type (molette) · Volet · Vantaux, clique la case puis Ctrl+V pour poser.');
  }
  function closeLibPanel() { const panel = $('libPanel'); if (panel) panel.classList.remove('open'); libPanelOpen = false; updateMenuBtn(); }
  function toggleMenuiseries() { if (libPanelOpen) closeLibPanel(); else openLibPanel(); }
  function updateMenuBtn() {
    const b = $('menuBtn'); if (!b) return;
    b.textContent = libLoading ? '⏳ Bibliothèque…' : '📚 Bibliothèque';
    b.classList.toggle('active', libPanelOpen);
  }
  async function fetchGzJson(url) {
    const resp = await fetch(url); if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const buf = await resp.arrayBuffer();
    try {
      if (typeof DecompressionStream !== 'undefined') {
        const stream = new Response(buf).body.pipeThrough(new DecompressionStream('gzip'));
        return JSON.parse(await new Response(stream).text());
      }
    } catch (e) { /* peut-être déjà décompressé par le serveur */ }
    return JSON.parse(new TextDecoder().decode(buf));
  }
  // Cadrage sur le CŒUR du dessin (ignore les quelques entités isolées loin, ex. près de l'origine)
  function fitContent() {
    const xs = [], ys = [];
    for (const e of scene.entities) { if (!layVisible(e.layer) || !entInView(e)) continue; const b = R._bbox(e); if (b[0] < -1e16) continue; xs.push((b[0] + b[2]) / 2); ys.push((b[1] + b[3]) / 2); }
    if (!xs.length) return fit();
    xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
    const q = (arr, p) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(arr.length * p)))];
    const minX = q(xs, 0.01), maxX = q(xs, 0.99), minY = q(ys, 0.01), maxY = q(ys, 0.99);
    const w = (maxX - minX) || 1000, h = (maxY - minY) || 1000, pad = Math.max(w, h) * 0.06 + 500;
    view.pxPerMm = Math.min(view.canvasW / (w + 2 * pad), view.canvasH / (h + 2 * pad));
    view.panXmm = minX - pad; view.panYmm = minY - pad; paint();
  }
  function _finishBase(doc) {
    // Compat : ancienne base = format compact (pool) ; base « Définie » = format complet (pts)
    if (doc.pool) applyCompact(doc); else applyDoc(doc);
    currentDocId = null; setDocName(doc.name || 'QLYGO_CAD (base)');
    ensureDpPages();   // DP02 (1:1000/500/250/200) · DP03 (1:200/150/100) · DP04 (1:150/100)
    libLoaded = false; libLoading = false; libPanelOpen = false; const lp = $('libPanel'); if (lp) lp.classList.remove('open');
    renderLayerSelect(); renderPageTabs(); hideHome(); activePage = 'model'; setTool('select'); resize(); fitContent(); updateMenuBtn();
    markClean();   // base fraîchement chargée = pas de modif en attente
  }
  // Base PUBLIÉE (partagée à tous) : fichier du dépôt, mis à jour via publier-base.bat
  // SANS nouvelle version de l'appli. L'appli va la chercher en ligne, avec repli
  // hors-ligne sur la base embarquée.
  const BASE_ONLINE = 'https://raw.githubusercontent.com/quentinfrancois-qlygo/QlygoCAD/main/assets/qlygo-base.json.gz';
  // ===== PLAN DE BASE : où il vit (Quentin, 25/11 : « il ne faut plus jamais repartir de zéro ») =====
  // 1) DRIVE QLYGO (Mon Drive/QlygoCAD/Plan de base/plan-de-base.qcad) = la référence, partagée entre
  //    tous tes postes, + une COPIE DATÉE à chaque enregistrement (dossier « historique »).
  // 2) Copie locale (IndexedDB, sans limite de 5 Mo, + localStorage si ça tient) = secours hors-ligne.
  // 3) Base publiée sur GitHub, puis base embarquée = derniers recours.
  // On prend TOUJOURS la plus récente entre le Drive et la copie locale (champ baseSavedAt).
  const BASE_DIR = 'QlygoCAD/Plan de base', BASE_FILE = 'plan-de-base.qcad', BASE_HIST = BASE_DIR + '/historique';
  function _idb() { return new Promise((ok, ko) => { try { const r = indexedDB.open('qlygocad', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); } catch (e) { ko(e); } }); }
  // Jamais bloquant : chaque accès referme sa connexion et abandonne au bout de 3 s.
  const _idbTimeout = (pr, dflt) => Promise.race([pr, new Promise(ok => setTimeout(() => ok(dflt), 3000))]);
  async function idbGet(k) { return _idbTimeout((async () => { try { const db = await _idb(); return await new Promise(ok => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => { ok(q.result || null); db.close(); }; q.onerror = () => { ok(null); db.close(); }; }); } catch (e) { return null; } })(), null); }
  async function idbSet(k, v) { return _idbTimeout((async () => { try { const db = await _idb(); return await new Promise(ok => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => { ok(true); db.close(); }; t.onerror = () => { ok(false); db.close(); }; }); } catch (e) { return false; } })(), false); }
  async function readLocalBase() {
    let txt = await idbGet('customBase');
    if (!txt) { try { txt = localStorage.getItem('qlygocad.customBase'); } catch (e) { } }
    if (!txt) return null; try { return JSON.parse(txt); } catch (e) { return null; }
  }
  async function readDriveBase() {
    try {
      const r = await Promise.race([qlygoNative('GET', '/api/drive/download?inline=1&path=' + encodeURIComponent(BASE_DIR + '/' + BASE_FILE), { keepSession: true }), new Promise((_, ko) => setTimeout(() => ko(new Error('timeout')), 20000))]);
      if (r.status !== 200 || !r.text) return null;
      const d = JSON.parse(r.text); return (d && d.ents) ? d : null;
    } catch (e) { return null; }
  }
  async function loadBasePlan() {
    echo('⏳ Chargement du plan de base QLYGO_CAD…');
    const [commun, drive, local] = await Promise.all([communGet('base'), readDriveBase(), readLocalBase()]);
    // La plus RÉCENTE gagne (à égalité : commune > Drive > poste).
    const cands = [[commun, 'base commune à tous les utilisateurs'], [drive, 'Drive QLYGO'], [local, 'copie locale de ce poste']].filter(c => c[0] && Array.isArray(c[0].ents));
    cands.sort((a, b) => (b[0].baseSavedAt || 0) - (a[0].baseSavedAt || 0));
    const pick = cands.length ? cands[0][0] : null, from = cands.length ? cands[0][1] : '';
    if (pick) {
      try {
        _finishBase(pick);
        const when = pick.baseSavedAt ? ' du ' + new Date(pick.baseSavedAt).toLocaleString('fr-FR') : '';
        echo('✅ Plan de base' + when + ' chargé (' + from + ').');
        if (pick === local && drive == null) echo('ℹ Drive QLYGO injoignable : base prise sur la copie locale de ce poste.');
        return;
      } catch (e) { echo('⚠ Plan de base illisible — chargement de la base publiée.'); }
    }
    // Base publiée en ligne (GitHub) ; sinon base embarquée (hors-ligne)
    const online = fetchGzJson(BASE_ONLINE + '?t=' + Date.now());
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4500));
    return Promise.race([online, timeout])
      .then(doc => { _finishBase(doc); echo('⚠ Aucune base enregistrée trouvée (Drive / ce poste) : base publiée d’origine chargée.'); })
      .catch(() => fetchGzJson('assets/qlygo-base.json.gz?v=40').then(doc => { _finishBase(doc); echo('⚠ Base d’origine chargée (version embarquée — hors-ligne).'); }));
  }
  async function _driveMkdir(path, nom) { try { await qlygoNative('POST', '/api/drive/folder', { headers: { 'Content-Type': 'application/json' }, bodyText: JSON.stringify({ path, nom }), keepSession: true }); } catch (e) { } }
  async function _driveUpload(path, filename, text) {
    const mp = buildMultipartForm({ path }, { field: 'fichier', filename, content: text, mime: 'application/json' });
    const r = await qlygoNative('POST', '/api/drive/upload', { headers: { 'Content-Type': 'multipart/form-data; boundary=' + mp.boundary }, bodyBytes: mp.body, keepSession: true });
    if (!(r.json && r.json.ok)) throw new Error((r.json && r.json.error) || ('HTTP ' + r.status));
  }
  // « ⭐ Enregistrer comme plan de base » : Drive QLYGO (référence + copie datée) + copie locale.
  async function setAsBase() {
    if (!hasContent()) { echo('Rien à définir comme base (le plan est vide).'); return false; }
    const doc = serializeScene(); doc.name = 'QLYGO_CAD (base)'; doc.baseSavedAt = Date.now();
    doc.clientInfo = { civ: '', nom: '', prenom: '' };   // la base ne porte aucun client
    const data = JSON.stringify(doc);
    const okIdb = await idbSet('customBase', data);
    try { localStorage.setItem('qlygocad.customBase', data); } catch (e) { try { localStorage.removeItem('qlygocad.customBase'); } catch (e2) { } }   // trop gros : l'IndexedDB suffit
    try { localStorage.removeItem('qlygocad.lastDoc'); } catch (e) { }
    echo('⏳ Envoi du plan de base (espace commun + ton Drive QLYGO)…');
    let okC = false;
    try { okC = await communPut('base', data); echo('🌐 Plan de base COMMUN mis à jour : tous les utilisateurs de QlygoCAD partiront de celui-ci (ancienne version gardée dans l’historique).'); }
    catch (e) { echo('ℹ Base commune non mise à jour (' + (e && e.message || e) + ') — base gardée sur ton Drive.'); }
    try {
      await _driveMkdir('', 'QlygoCAD'); await _driveMkdir('QlygoCAD', 'Plan de base'); await _driveMkdir(BASE_DIR, 'historique');
      const p2 = x => String(x).padStart(2, '0'), d = new Date(doc.baseSavedAt);
      await _driveUpload(BASE_HIST, 'plan-de-base ' + d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + 'h' + p2(d.getMinutes()) + '.qcad', data);
      await _driveUpload(BASE_DIR, BASE_FILE, data);
      echo('⭐ Plan de base enregistré sur ton Drive QLYGO (Mon Drive › QlygoCAD › Plan de base) + copie datée dans « historique ». Tous les futurs dossiers partiront de celui-ci.');
      return true;
    } catch (e) {
      echo('⚠ Plan de base NON envoyé sur le Drive (' + (e && e.message || e) + ').' + (okIdb ? ' Il est gardé sur ce poste ; réessaie quand QLYGO est joignable.' : ''));
      return okC || okIdb;
    }
  }
  // Reprendre la base depuis le plan d'un DOSSIER (ex. 17110) : ouvert en mode « plan de base »,
  // SANS lien avec le dossier (rien n'y est réécrit). On retire les dessins du client puis ⭐.
  async function loadBaseFromDossier(numero) {
    numero = String(numero || '').trim(); if (!numero) return;
    echo('⏳ Lecture du plan du dossier ' + numero + '…');
    try {
      const res = await qlygoNative('GET', '/api/dossiers/' + encodeURIComponent(numero) + '?leger=1');
      const plan = ((res.json && res.json.fichiers) || []).filter(f => (f.nom_original || '') === DOSSIER_PLAN_FILE).pop();
      if (!plan) { echo('⚠ Le dossier ' + numero + ' n’a pas de plan QlygoCAD enregistré.'); return; }
      const dl = await qlygoNative('GET', '/api/dossiers/' + encodeURIComponent(numero) + '/fichiers/' + plan.id);
      _openAsBase(dl.text, 'du dossier ' + numero);
    } catch (e) { echo('⚠ Impossible de lire le dossier ' + numero + ' : ' + (e && e.message || e)); }
  }
  function _openAsBase(text, from) {
    let d; try { d = JSON.parse(text); } catch (e) { echo('⚠ Plan illisible.'); return; }
    if (!d || !d.ents) { echo('⚠ Ce n’est pas un plan QlygoCAD valide.'); return; }
    currentDossier = null; currentDossierPlanId = null; currentDocId = null;
    applyDoc(d); clientInfo = { civ: '', nom: '', prenom: '' };
    renderLayerSelect(); renderPageTabs(); hideHome(); activePage = 'model'; setTool('select'); resize(); fit();
    setDocName('Plan de base QLYGO_CAD'); setBaseMode(true); dirtySinceSave = true;
    echo('📐 Plan ' + from + ' ouvert en MODE PLAN DE BASE (le dossier n’est pas modifié). Retire les dessins propres au client, puis « ⭐ Enregistrer comme plan de base ».');
  }
  // Versions précédentes de la base (Drive › QlygoCAD › Plan de base › historique).
  async function renderBaseHistory() {
    const box = $('dev-hist'); if (!box) return; box.innerHTML = '<span style="color:var(--muted)">⏳ Lecture des versions…</span>';
    try {
      // Versions de la base COMMUNE si l'espace commun est en ligne, sinon celles du Drive.
      const rc = await qlygoNative('GET', QC_COMMUN + 'base/historique', { keepSession: true });
      const fromC = rc.status === 200 && rc.json && Array.isArray(rc.json.items) && rc.json.items.length;
      const r = fromC ? rc : await qlygoNative('GET', '/api/drive/list?path=' + encodeURIComponent(BASE_HIST), { keepSession: true });
      const items = ((r.json && r.json.items) || []).filter(x => (fromC || x.type === 'file') && /\.(qcad|json)$/i.test(x.nom)).sort((a, b) => b.mtime - a.mtime);
      if (!items.length) { box.innerHTML = '<span style="color:var(--muted)">Aucune version enregistrée sur le Drive pour l’instant.</span>'; return; }
      box.innerHTML = '';
      items.slice(0, 15).forEach(it => {
        const b = document.createElement('button'); b.className = 'hbtn'; b.style.cssText = 'display:block;width:100%;text-align:left;margin:4px 0';
        b.textContent = '🕘 ' + it.nom.replace(/\.(qcad|json)$/i, '') + ' — ' + (it.taille_h || '') + (fromC ? ' · commune' : ' · Drive');
        b.onclick = async () => {
          if (!confirm('Ouvrir « ' + it.nom + ' » en mode plan de base ?\n\nElle ne redeviendra la base que si tu cliques « ⭐ Enregistrer comme plan de base ».')) return;
          echo('⏳ Lecture de « ' + it.nom + ' »…');
          const dl = fromC ? await qlygoNative('GET', QC_COMMUN + 'base/historique/' + encodeURIComponent(it.nom), { keepSession: true })
                           : await qlygoNative('GET', '/api/drive/download?inline=1&path=' + encodeURIComponent(BASE_HIST + '/' + it.nom), { keepSession: true });
          if (dl.status !== 200) { echo('⚠ Lecture impossible (HTTP ' + dl.status + ').'); return; }
          _openAsBase(dl.text, '« ' + it.nom + ' »');
        };
        box.appendChild(b);
      });
    } catch (e) { box.innerHTML = '<span style="color:#ff9b9b">⚠ Drive QLYGO injoignable (' + escHtml(String(e && e.message || e)) + ').</span>'; }
  }
  // Exporter la base en fichier (pour la publier à tous via publier-base.bat si besoin).
  async function exportBaseFile() {
    const doc = serializeScene(); doc.name = 'QLYGO_CAD (base)'; doc.baseSavedAt = Date.now(); doc.clientInfo = { civ: '', nom: '', prenom: '' };
    const data = JSON.stringify(doc), fname = 'qlygo-base.json';
    if (window.showSaveFilePicker) {
      try { const h = await window.showSaveFilePicker({ suggestedName: fname, types: [{ description: 'Base QlygoCAD', accept: { 'application/json': ['.json'] } }] }); const w = await h.createWritable(); await w.write(data); await w.close(); echo('📤 « ' + h.name + ' » exporté.'); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = fname; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    echo('📤 « ' + fname + ' » exporté.');
  }
  // Oublie la copie LOCALE de ce poste (la base du Drive et son historique restent intacts).
  async function resetBase() {
    await idbSet('customBase', null);
    try { localStorage.removeItem('qlygocad.customBase'); localStorage.removeItem('qlygocad.lastDoc'); } catch (e) { }
    loadBasePlan().catch(err => echo('⚠ ' + (err && err.message || err)));
  }

  // ---------- Menu Fichiers + imports (DXF cadastre, PDF fond de plan) ----------
  function openFileMenu() { const m = $('filemenu'), t = $('fileTab'); const r = t.getBoundingClientRect(); m.style.left = r.left + 'px'; m.style.top = (r.bottom + 2) + 'px'; m.classList.add('open'); }
  function closeFileMenu() { const m = $('filemenu'); if (m) m.classList.remove('open'); }
  function initFiles() {
    const tab = $('fileTab'); if (tab) tab.addEventListener('click', ev => { ev.stopPropagation(); const m = $('filemenu'); m.classList.contains('open') ? closeFileMenu() : openFileMenu(); });
    document.addEventListener('click', e => { const m = $('filemenu'); if (m && m.classList.contains('open') && !m.contains(e.target) && e.target !== $('fileTab')) closeFileMenu(); });
    document.querySelectorAll('#filemenu [data-fm]').forEach(b => b.addEventListener('click', () => {
      closeFileMenu(); const a = b.dataset.fm;
      if (a === 'save') saveCurrent(true);
      else if (a === 'savedisk') saveToDisk(true); else if (a === 'opendisk') openFromDisk();
      else if (a === 'exportdxf') exportToDxf();
      else if (a === 'open') $('dxfFile').click(); else if (a === 'pdf') $('pdfFile').click();
      else if (a === 'exportfacades') exportFacadesPdf();
      else if (a === 'legend') openLegendDialog();
    }));
    // Menu « nouvelle mise en page » (bouton ＋ de la barre des pages, en bas)
    document.querySelectorAll('#ptmenu [data-pt]').forEach(b => b.addEventListener('click', () => {
      closePageMenu(); const a = b.dataset.pt;
      if (a === 'layout-dp02-500') createLayout('dp02', 500);
      else if (a === 'layout-dp02-250') createLayout('dp02', 250);
      else if (a === 'layout-dp02-200') createLayout('dp02', 200);
      else if (a === 'layout-dp02-all') { createLayout('dp02', 500); createLayout('dp02', 250); createLayout('dp02', 200); }
      else if (a === 'layout-dp03') createLayout('dp03', 200);
      else if (a === 'layout-dp04') createLayout('dp04', 100);
      else if (a === 'blank') createPage();
    }));
    document.addEventListener('click', e => { const m = $('ptmenu'); if (m && m.classList.contains('open') && !m.contains(e.target) && !(e.target.classList && e.target.classList.contains('add'))) closePageMenu(); });
    const dx = $('dxfFile'); if (dx) dx.addEventListener('change', e => { const f = e.target.files[0]; if (f) { /\.dwg$/i.test(f.name) ? openDWGFile(f) : importDXFFile(f); } dx.value = ''; });
    const pf = $('pdfFile'); if (pf) pf.addEventListener('change', e => { const f = e.target.files[0]; if (f) importPDFFile(f); pf.value = ''; });
    const qf = $('qcadFile'); if (qf) qf.addEventListener('change', e => { const f = e.target.files[0]; if (f && /\.(dwg|dxf)$/i.test(f.name)) { /\.dwg$/i.test(f.name) ? openDWGFile(f) : importDXFFile(f); qf.value = ''; return; } if (f) { const rd = new FileReader(); rd.onload = () => loadQcadText(String(rd.result), f.name); rd.readAsText(f); } qf.value = ''; });
  }
  function ensureLayer(name, color) {
    const ex = scene.layers.find(x => x.name === name); if (ex) return ex.id;
    const id = 'dxf-' + String(name || '0').replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '-' + scene.layers.length;
    scene.layers.push({ id, name: name || 'Calque', color: color || '#9fb0d0', penMm: 0.25, visible: true, locked: false, frozen: false });
    return id;
  }
  // Cœur d'import : intègre un DXF (texte) dans la scène, calques préservés.
  // Import d'un plan AutoCAD (DXF) : 1) choix des calques à importer (les calques décochés sont
  // retenus pour les prochains imports : ancienne bibliothèque, quadrillage des cases…) ; 2) le plan
  // arrive À DROITE de ce qui est déjà dessiné (jamais par-dessus les cases du plan de base).
  function importDXFText(text, label) {
    let res;
    try { res = QCAD.dxf.parse(String(text)); } catch (err) { echo('⚠ Ouverture échouée : ' + err.message); return false; }
    if (!res.entities.length) { echo('⚠ ' + (label || 'Fichier') + ' : aucune entité reconnue.'); return false; }
    openDxfImportDialog(res, label);
    return true;
  }
  const DXF_DEFAULT_OFF = /^\s*(MENUISERIE-.*|QUADRILLAGE|CADRES|QLYGO-NORD|AIDES|OUTILS)\s*$/i;
  function openDxfImportDialog(res, label) {
    let excl = [], incl = []; try { excl = JSON.parse(localStorage.getItem('qlygocad.dxfExclude') || '[]') || []; incl = JSON.parse(localStorage.getItem('qlygocad.dxfInclude') || '[]') || []; } catch (e) { excl = []; incl = []; }
    const cnt = {}; res.entities.forEach(e => { cnt[e.layer] = (cnt[e.layer] || 0) + 1; });
    const colOf = {}, offOf = {}; res.layers.forEach(L => { colOf[L.name] = L.color; if (L.off || L.frozen) offOf[L.name] = L.frozen ? 'gelé' : 'éteint'; });
    const names = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || a.localeCompare(b));
    // Décochés D'OFFICE (choix de Quentin, sur tous les postes) : ancienne bibliothèque, quadrillage et
    // cadres des cases, flèche nord, aides, outils. Un calque recoché à la main reste coché ensuite.
    const keep = new Map(names.map(n => [n, excl.indexOf(n) < 0 && (incl.indexOf(n) >= 0 || !DXF_DEFAULT_OFF.test(n))]));
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(8,11,18,.74);display:flex;align-items:center;justify-content:center;font-family:Inter,system-ui,sans-serif';
    const box = document.createElement('div');
    box.style.cssText = 'background:#161b27;border:1px solid #2a3348;border-radius:12px;max-width:560px;width:94%;padding:22px 24px;color:#e9ebf3;max-height:88vh;display:flex;flex-direction:column';
    ov.appendChild(box); document.body.appendChild(ov);
    const close = () => { if (ov.parentNode) ov.parentNode.removeChild(ov); };
    const btn = 'padding:6px 10px;border:1px solid #2a3348;border-radius:6px;background:transparent;color:#cdd3e0;cursor:pointer;font:600 12px Inter,sans-serif';
    function render() {
      const nSel = names.reduce((s, n) => s + (keep.get(n) ? cnt[n] : 0), 0);
      box.innerHTML = '<div style="font:700 18px Inter,sans-serif">📂 Importer un plan AutoCAD</div>' +
        '<div style="color:#8892b0;font-size:13px;margin:4px 0 12px">' + escHtml(label || '') + ' — décoche les calques inutiles (ancienne bibliothèque, quadrillage des cases…). Ton choix est retenu pour les prochains imports. Le plan arrivera <b style="color:#cdd3e0">à droite</b> de ce qui est déjà dessiné.</div>' +
        '<div style="display:flex;gap:6px;margin-bottom:8px"><button data-k="all" style="' + btn + '">Tout cocher</button><button data-k="none" style="' + btn + '">Tout décocher</button><span style="flex:1"></span><span style="color:#8892b0;font-size:12px;align-self:center">' + nSel + ' élément(s) sur ' + res.entities.length + '</span></div>' +
        '<div id="dxfLays" style="overflow:auto;border:1px solid #222a3a;border-radius:8px;flex:1;min-height:120px"></div>' +
        '<div style="display:flex;gap:8px;margin-top:14px"><button data-k="go" style="flex:1;padding:11px;border:none;border-radius:8px;cursor:pointer;color:#111;font:700 14px Inter,sans-serif;background:#eda020">Importer ' + nSel + ' élément(s)</button>' +
        '<button data-k="no" style="padding:11px 14px;border:1px solid #2a3348;border-radius:8px;cursor:pointer;color:#cdd3e0;background:transparent;font:600 13px Inter,sans-serif">Annuler</button></div>';
      const list = box.querySelector('#dxfLays');
      names.forEach(n => {
        const row = document.createElement('label');
        row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:7px 10px;border-bottom:1px solid #222a3a;font-size:13.5px;cursor:pointer' + (keep.get(n) ? '' : ';opacity:.5');
        row.innerHTML = '<input type="checkbox"' + (keep.get(n) ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:#eda020">' +
          '<span style="width:12px;height:12px;border-radius:3px;background:' + escHtml(colOf[n] || '#9fb0d0') + ';border:1px solid #2a3348"></span>' +
          '<span style="flex:1">' + escHtml(n) + (offOf[n] ? ' <span style="color:#8892b0;font-size:11.5px">(' + offOf[n] + ' dans AutoCAD : importé éteint)</span>' : '') + '</span><span style="color:#8892b0;font-size:12px">' + cnt[n] + '</span>';
        row.querySelector('input').onchange = ev => { keep.set(n, ev.target.checked); render(); };
        list.appendChild(row);
      });
      box.querySelector('[data-k="all"]').onclick = () => { names.forEach(n => keep.set(n, true)); render(); };
      box.querySelector('[data-k="none"]').onclick = () => { names.forEach(n => keep.set(n, false)); render(); };
      box.querySelector('[data-k="no"]').onclick = close;
      box.querySelector('[data-k="go"]').onclick = () => {
        // mémorise les calques exclus (s'ajoute aux exclusions déjà connues, retire ceux recochés)
        const ex = new Set(excl), inc = new Set(incl);
        names.forEach(n => { if (keep.get(n)) { ex.delete(n); if (DXF_DEFAULT_OFF.test(n)) inc.add(n); } else { ex.add(n); inc.delete(n); } });
        try { localStorage.setItem('qlygocad.dxfExclude', JSON.stringify(Array.from(ex))); localStorage.setItem('qlygocad.dxfInclude', JSON.stringify(Array.from(inc))); } catch (e) { }
        close(); placeDxfImport(res, label, names.filter(n => keep.get(n)));
      };
    }
    render();
  }
  // ======================= CRÉATION DE PLANS (façades DP04, avant + après) =======================
  // Grande fenêtre « 🏗 Création de plans » (détachable sur un 2e écran). On décrit la MAISON une fois
  // (longueur, largeur, hauteurs, toit, débord, gouttière…) puis chaque vue (Face avant, Face arrière,
  // Pignon gauche, Pignon droit) : menuiseries (aperçu au survol), extensions / vérandas, ITE.
  // Tout se dessine EN DIRECT dans les cases DP04 (rectangles « Zones liées » de la base) :
  // AVANT dans la case avant, la même chose + traits bleus d'ITE dans la case APRÈS.
  // Traits générés : e.pg = 'vue:0|1' (régénérés à chaque changement ; le reste du dessin n'est pas touché).
  const PUI = window.QCAD_PLANS_UI || {};
  const PG_VIEWS = PUI.PG_VIEWS || [['avant', 'Face avant'], ['arriere', 'Face arrière'], ['pignon-g', 'Pignon gauche'], ['pignon-d', 'Pignon droit']];
  const FAC_TYPES = PUI.FAC_TYPES || {};
  const pgDefault = () => PUI.defaults();
  const pgData = () => scene.plansGen || (scene.plansGen = pgDefault());
  let pgTimer = null, pgWinOpen = false;
  // ---- ANNULER / RÉTABLIR des formulaires de plans (Ctrl+Z / Ctrl+Y) : une photo des données à chaque génération ----
  const pgTL = { s: [], i: -1, busy: false };
  const pgSnap = () => { try { return JSON.stringify(scene.plansGen || null, (k, v) => (k === 'surf' || k[0] === '_') ? undefined : v); } catch (e) { return null; } };
  function pgTLBtn() { const pan = $('plansPanel'); if (!pan) return; const u = pan.querySelector('[data-a="undo"]'), r = pan.querySelector('[data-a="redo"]'); if (u) u.disabled = !(pgTL.i > 0); if (r) r.disabled = !(pgTL.i < pgTL.s.length - 1); }
  function pgTLReset() { pgTL.s = []; pgTL.i = -1; pgTLBtn(); }
  function pgTLRec() {
    if (pgTL.busy || !scene.plansGen) return; const j = pgSnap(); if (!j || j === pgTL.s[pgTL.i]) return;
    pgTL.s.length = pgTL.i + 1; pgTL.s.push(j); if (pgTL.s.length > 80) pgTL.s.shift(); pgTL.i = pgTL.s.length - 1; pgTLBtn();
  }
  async function pgUndo(dir) {
    clearTimeout(pgTimer);
    const cur = pgSnap(); if (cur && cur !== pgTL.s[pgTL.i]) pgTLRec();   // modif pas encore générée : on la garde (Ctrl+Y la remet)
    const k = pgTL.i + (dir < 0 ? -1 : 1);
    if (k < 0 || k >= pgTL.s.length) { echo(dir < 0 ? '↶ Plans : rien à annuler.' : '↷ Plans : rien à rétablir.'); return false; }
    pgTL.i = k; pgTL.busy = true;
    try { scene.plansGen = JSON.parse(pgTL.s[k]); dirtySinceSave = true; await pgGenerate(false); } finally { pgTL.busy = false; }
    const pan = $('plansPanel'); if (pan && pan.classList.contains('open')) pgRender(); if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    echo(dir < 0 ? '↶ Plans : modification annulée (' + k + ' de plus possible' + (k > 1 ? 's' : '') + ').' : '↷ Plans : modification rétablie.');
    return true;
  }
  function facPickLib(type, w, h, vt) {   // vt = nombre de vantaux voulu (vide = le plus proche en taille)
    let best = null, bd = Infinity; vt = +vt || 0;
    for (const it of (libData || [])) { if (it.type !== type) continue; const d = Math.abs(it.w - w * 1000) + Math.abs(it.h - h * 1000) + (vt && it.v !== vt ? 1e7 : 0); if (d < bd) { bd = d; best = it; } }
    return best;
  }
  // ---- géométrie d'une vue (mm, origine = pied du mur principal à gauche, au sol) ----
  // Une vue = des « volumes » rangés de l'arrière vers l'avant (z) : 0 = extension accolée sur le côté
  // (derrière le débord du toit principal), 1 = maison, 2 = aile en L devant la vue. Les traits d'un
  // volume sont COUPÉS là où un volume plus en avant les cache (comme sur un vrai plan de façade).
  const PG_NEI = { avant: ['pignon-g', 'pignon-d'], arriere: ['pignon-d', 'pignon-g'], 'pignon-g': ['arriere', 'avant'], 'pignon-d': ['avant', 'arriere'] };   // voisins [gauche, droite]
  // Finition d'un volume sur une vue (rangée APRÈS) : 'ite' | 'd3' (enduit simple, calque vert) | '' (rien).
  // Choix explicite V.fin[m | a<n°>] (panneau Isolation, ou zone D3 du repérage), sinon ITE si la vue ET le volume sont isolés.
  function pgFin(V, b) {
    const o = V && V.fin && V.fin[b.main ? 'm' : 'a' + b.ai];
    if (o === 'ite' || o === 'd3') return o; if (o === 'non') return '';
    return V && V.ite && b.ite ? 'ite' : '';
  }
  const PG_OPP = { avant: 'arriere', arriere: 'avant', 'pignon-g': 'pignon-d', 'pignon-d': 'pignon-g' };   // vue opposée
  // Réglages EFFECTIFS d'une vue : une vue « miroir » reprend les extensions de sa vue OPPOSÉE (symétrisées) ; garde ses menuiseries et son ITE.
  function pgEff(vk) {
    const G0 = pgData(), V = G0.vues[vk] || { ite: false, menus: [], ext: [] };
    const src = PG_OPP[vk]; if (!V.mirror || !src || !G0.vues[src] || G0.vues[src].mirror) return V;
    const S0 = G0.vues[src], Wm = vk.indexOf('pignon') === 0 ? +G0.maison.P : +G0.maison.L;
    const ext = (S0.ext || []).map(x => { const y = Object.assign({}, x); if ((y.kind || 'cote') === 'cote') y.cote = x.cote === 'g' ? 'd' : 'g'; else y.x = Math.max(0, Wm - (+x.x || 0) - (+x.w || 0)); return y; });
    return Object.assign({}, V, { ext, mirror: true });   // l'ITE et les menuiseries restent PROPRES à chaque vue
  }
  // SOUS-SOL (niveau -1) : { h (mm, du sol du sous-sol au niveau 0), f: faces où il est apparent } ou null
  function pgSS(M) { const S = M && M.ss; if (!(S && S.on && +S.h > 0)) return null; const p = {};   // p[face] = { x, w, ref } (mm) : partie VISIBLE seulement ; x compté depuis le bord gauche (ref 'g'), le bord droit ('d') ou décalage depuis le centre ('c', + = vers la droite)
    Object.keys(S.p || {}).forEach(k => { const o = S.p[k] || {}, ref = o.ref === 'd' || o.ref === 'c' ? o.ref : 'g'; if (+o.w > 0) p[k] = { x: Math.round((ref === 'c' ? +o.x || 0 : Math.max(0, +o.x || 0)) * 1000), w: Math.round(+o.w * 1000), ref }; });
    return { h: Math.round(+S.h * 1000), f: S.f || {}, p }; }
  // partie visible du sous-sol sur la vue vk, dans le repère de la vue (mm) : [a, b] ; toute la façade du corps principal si rien n'est précisé
  function pgSSUv(o, W) { const w = Math.min(W, o.w), a0 = o.ref === 'd' ? W - o.x - w : o.ref === 'c' ? W / 2 + o.x - w / 2 : o.x, a = Math.max(0, Math.min(W, a0)), b = Math.max(0, Math.min(W, a0 + w)); return [a, b]; }
  function pgSSRange(SS, vk, m0, W) { const o = SS && SS.p && SS.p[vk]; if (!o) return [m0, m0 + W]; const [a, b] = pgSSUv(o, W); return b - a > 50 ? [m0 + a, m0 + b] : [m0, m0 + W]; }
  function pgView(vk, M, V, apres) {
    const k = v => Math.round((+v || 0) * 1000), pignon = vk.indexOf('pignon') === 0;
    const He = Math.max(500, k(M.He)), Hf = Math.max(He, k(M.Hf)), D0 = Math.max(0, k(M.D)), T = Math.max(0, k(M.T)), SSv = pgSS(M), HsLR = pgHsFace(M, vk), Hs = Math.max(HsLR[0], HsLR[1]);   // soubassement : AU-DESSUS du niveau 0 (sol / route) ; le sous-sol, lui, est SOUS le niveau 0
    let D = D0, DL = D0, DR = D0;   // débord du toit du volume en cours (chaque volume accolé peut avoir le sien) ; DL / DR = à gauche / à droite de la vue (débord par façade)
    const items = [], mk = z => { const it = { z, polys: [], lines: [], hatches: [] }; items.push(it); return it; };
    const RIVE_E = 380, RIVE_H = 420;   // pignons maçonnés : épaisseur du mur vu de côté, hauteur au-dessus du toit (mm)
    const L = (it, pts, lay, closed, occl) => { it.lines.push({ pts, lay, closed: !!closed, _occl: !!occl }); if (occl) it.polys.push(pts); };
    const Hh = (it, pts) => it.hatches.push({ pts, lay: 'toit' });
    // ---- volume « façade » (côté gouttière) ou « pignon » posé en [x0, x0+w] ----
    function facadeVol(it, x0, w, he, hf, tt, hatch, dep, el, er, bb) {   // el / er : toit PROLONGÉ à gauche / à droite (au-dessus d'un garage…) ; bb = le volume (réglages de forme du toit)
      el = el || 0; er = er || 0; const ra = x0 - el, rw = w + el + er;   // le toit couvre [ra, ra + rw] (+ débord)
      if (tt === 'papillon' && hf > he + 1) {   // papillon vu côté gouttière : c'est le bord HAUT du pan -> mur jusqu'en haut + rive
        L(it, [[x0, 0], [x0 + w, 0], [x0 + w, hf], [x0, hf]], 'murs', true, true);
        L(it, [[ra - DL, hf], [ra + rw + DR, hf], [ra + rw + DR, hf + T], [ra - DL, hf + T]], 'toit', true, true); return { hl: hf, hr: hf };
      }
      L(it, [[x0, 0], [x0 + w, 0], [x0 + w, he], [x0, he]], 'murs', true, true);
      if (tt === 'plat') { L(it, [[ra - 100, he], [ra + rw + 100, he], [ra + rw + 100, he + Math.max(T, 400)], [ra - 100, he + Math.max(T, 400)]], 'toit', true, true); return { hl: he, hr: he }; }
      const rmL = bb && bb.main && M.rive === 'mac' && tt === '2pans' ? [el ? ra - DL : x0 + RIVE_E, er ? ra + rw + DR : x0 + w - RIVE_E] : [ra - DL, ra + rw + DR];   // pignons maçonnés : la gouttière s'arrête aux murs
      const g = [[rmL[0], he], [rmL[1], he], [rmL[1], he + T], [rmL[0], he + T]]; L(it, g, 'toit', true, true);   // gouttière PLATE
      const y0 = he + T; if (hf <= y0) return { hl: he, hr: he };
      let roof;
      const ro = (bb && bb.ro) || {}, C = Math.max(500, dep || k(M.P));
      if (tt === 'mansarde') {   // brisis (raide) puis terrasson, séparés par la ligne de brisis
        const hb = Math.max(y0, PUI.roofProf('mansarde', C, he, hf, ro)[1][1]), bri = [[ra - DL, y0], [ra + rw + DR, y0], [ra + rw + DR, hb], [ra - DL, hb]], ter = [[ra - DL, hb], [ra + rw + DR, hb], [ra + rw + DR, hf], [ra - DL, hf]];
        L(it, bri, 'toit', true, true); if (hatch) Hh(it, bri); if (hf > hb + 1) { L(it, ter, 'toit', true, true); if (hatch) Hh(it, ter); }
        return { hl: he, hr: he };
      }
      if (tt === 'demicroupe') {   // pan entier jusqu'au haut des pignons écrêtés, puis rétréci par les petites croupes jusqu'au faîtage
        const hc = Math.max(y0, PUI.roofCut(he, hf, ro)), ins = Math.min(rw / 2, (hf - hc) / ((hf - he) / (C / 2) || 1));
        const roof = [[ra - DL, y0], [ra + rw + DR, y0], [ra + rw + DR, hc], [ra + rw - ins, hf], [ra + ins, hf], [ra - DL, hc]];
        L(it, roof, 'toit', true, true); if (hatch) Hh(it, roof); return { hl: he, hr: he };
      }
      if (tt === '4pans') { const Pd = Math.max(500, dep || k(M.P)), ins = Math.min(Pd / 2 + D, (rw + 2 * D) / 2); roof = (ins >= (rw + 2 * D) / 2 - 1) ? [[ra - D, y0], [ra + rw + D, y0], [ra + rw / 2, hf]] : [[ra - D, y0], [ra + rw + D, y0], [ra + rw + D - ins, hf], [ra - D + ins, hf]]; }
      else if (bb && bb.main && M.rive === 'mac' && tt === '2pans') {   // PIGNONS MAÇONNÉS vus de côté : le mur pignon dépasse du toit à chaque bout (couronnement de pierre)
        const a = el ? ra - DL : x0 + RIVE_E, c = er ? ra + rw + DR : x0 + w - RIVE_E; roof = [[a, y0], [c, y0], [c, hf], [a, hf]];
        if (!el) L(it, [[x0 - 50, he - 250], [x0 + RIVE_E, he - 250], [x0 + RIVE_E, hf + RIVE_H], [x0 - 50, hf + RIVE_H]], 'murs', true, true);
        if (!er) L(it, [[x0 + w - RIVE_E, he - 250], [x0 + w + 50, he - 250], [x0 + w + 50, hf + RIVE_H], [x0 + w - RIVE_E, hf + RIVE_H]], 'murs', true, true);
      }
      else roof = [[ra - DL, y0], [ra + rw + DR, y0], [ra + rw + DR, hf], [ra - DL, hf]];
      L(it, roof, 'toit', true, true); if (hatch) Hh(it, roof);   // hachure AU-DESSUS de la gouttière
      return { hl: he, hr: he };
    }
    function pignonVol(it, x0, w, he, hf, tt, lowLeft0, el, er, bb) {   // el / er : pignon ÉLARGI à gauche / à droite (décroché au même nu, maison 2 pans) ; bb = le volume
      if (tt === 'plat') return facadeVol(it, x0, w, he, hf, 'plat', false);
      const ro = (bb && bb.ro) || {};
      if ((tt === 'mansarde' || tt === 'papillon' || tt === 'demicroupe' || (tt === '2pans' && ro.fx > 0 && ro.fx !== 0.5)) && hf > he + 1) {   // pignon « par profil » : mur = coupe du toit, rives le long de chaque pan
        const rev = vk === 'pignon-g' || vk === 'arriere', pr = PUI.roofProf(tt, w, he, hf, ro).map(([c, z]) => [x0 + (rev ? w - c : c), z]).sort((a, b) => a[0] - b[0]);
        const hc = tt === 'demicroupe' ? PUI.roofCut(he, hf, ro) : null, clip = (P, Z) => { const o = []; P.forEach((q, i) => { const r = P[i - 1]; if (r && (r[1] - Z) * (q[1] - Z) < 0) o.push([r[0] + (q[0] - r[0]) * (Z - r[1]) / (q[1] - r[1]), Z]); if (q[1] <= Z + 0.5) o.push(q); }); return o; };
        const top = hc != null ? clip(pr, hc) : pr; L(it, [[x0, 0], [x0 + w, 0]].concat(top.slice().reverse()), 'murs', true, true);
        const n = top.length, ext = (a, b, d) => [a[0] - d, a[1] - (b[1] - a[1]) / (b[0] - a[0]) * d];
        for (let i = 0; i + 1 < n; i++) { let a = top[i], b = top[i + 1]; if (Math.abs(b[1] - a[1]) < 1) continue;   // palier (haut écrêté de la demi-croupe) : la petite croupe le couvre
          if (tt === 'mansarde') {   // brisis très raide : débord en COYAU (45° max), sans descendre devant les fenêtres
            const m = Math.min(1, Math.abs((b[1] - a[1]) / (b[0] - a[0]))), cy = (q, d, sg) => { if (d > 1) L(it, [[q[0] + sg * d, q[1] - m * d], q, [q[0], q[1] + T], [q[0] + sg * d, q[1] - m * d + T]], 'toit', true, true); };
            if (i === 0) cy(a, DL, -1); if (i + 1 === n - 1) cy(b, DR, 1);
          } else { if (i === 0) a = ext(a, b, DL); if (i + 1 === n - 1) b = ext(b, a, -DR); }
          L(it, [a, b, [b[0], b[1] + T], [a[0], a[1] + T]], 'toit', true, true); }
        if (hc != null && n >= 4 && hf > hc + T) { const xa = top[1][0], xb = top[n - 2][0], cr = [[xa, hc + T], [xb, hc + T], [(xa + xb) / 2, hf]];   // petite croupe : gouttière + triangle hachuré
          L(it, [[xa, hc], [xb, hc], [xb, hc + T], [xa, hc + T]], 'toit', true, true); L(it, cr, 'toit', true, true); Hh(it, cr); }
        return { hl: top[0][1], hr: top[n - 1][1] };
      }
      if (tt === '4pans') {   // croupe vue de face : triangle de toit hachuré au-dessus de la gouttière
        L(it, [[x0, 0], [x0 + w, 0], [x0 + w, he], [x0, he]], 'murs', true, true);
        L(it, [[x0 - D, he], [x0 + w + D, he], [x0 + w + D, he + T], [x0 - D, he + T]], 'toit', true, true);
        const roof = [[x0 - D, he + T], [x0 + w + D, he + T], [x0 + w / 2, hf]]; if (hf > he + T) { L(it, roof, 'toit', true, true); Hh(it, roof); }
        return { hl: he, hr: he };
      }
      if (tt === '1pan') {   // pignon monopente (pignon gauche : bas à droite, côté face avant)
        const lowLeft = lowLeft0 != null ? lowLeft0 : vk === 'pignon-d', t = (hf - he) / w, yl = lowLeft ? he : hf, yr = lowLeft ? hf : he, sg = lowLeft ? 1 : -1;
        L(it, [[x0, 0], [x0 + w, 0], [x0 + w, yr], [x0, yl]], 'murs', true, true);
        const ax = x0 - DL, ay = yl - sg * DL * t, bx = x0 + w + DR, by = yr + sg * DR * t;
        L(it, [[ax, ay], [bx, by], [bx, by + T], [ax, ay + T]], 'toit', true, true);
        return { hl: yl, hr: yr };
      }
      el = el || 0; er = er || 0; const tl = (hf - he) / (w / 2 + el), tr = (hf - he) / (w / 2 + er), xl = x0 - el, xr = x0 + w + er;   // 2 pans : mur en triangle + rives de profil
      L(it, [[xl, 0], [xr, 0], [xr, he], [x0 + w / 2, hf], [xl, he]], 'murs', true, true);   // pignon élargi par un décroché au même nu : UN seul mur, sans trait vertical à la jonction
      if (bb && bb.main && M.rive === 'mac' && tt === '2pans' && hf > he + 1) {   // PIGNON MAÇONNÉ : couronnement de pierre au-dessus des rampants + bloc (crossette) à chaque égout
        const kn = 550, a = xl + kn, c = xr - kn, za = he + (hf - he) * kn / (w / 2 + el), zc = he + (hf - he) * kn / (w / 2 + er), mx = x0 + w / 2;
        L(it, [[xl - 50, he - 250], [a, he - 250], [a, za], [mx, hf], [c, zc], [c, he - 250], [xr + 50, he - 250], [xr + 50, he + RIVE_H + 50], [mx, hf + RIVE_H], [xl - 50, he + RIVE_H + 50]], 'murs', true, true);
        return { hl: he, hr: he };
      }
      L(it, [[xl - DL, he - DL * tl], [x0 + w / 2, hf], [x0 + w / 2, hf + T], [xl - DL, he - DL * tl + T]], 'toit', true, true);
      L(it, [[xr + DR, he - DR * tr], [x0 + w / 2, hf], [x0 + w / 2, hf + T], [xr + DR, he - DR * tr + T]], 'toit', true, true);
      return { hl: he, hr: he };
    }
    // ---- maison = VOLUMES RECTANGULAIRES (le corps principal + les annexes : garage, aile en L…) ----
    // En plan : x le long de la façade avant (gauche -> droite vue de la rue), y en profondeur (0 = façade
    // avant du corps principal, négatif = plus en avant). Chaque vue = élévation de tous les volumes ;
    // un volume plus proche de celui qui regarde cache ce qui est derrière lui.
    const boxes = pgBoxes(M, k).filter(b => apres || !b.projet), X0 = Math.min(...boxes.map(b => b.x)), X1 = Math.max(...boxes.map(b => b.x + b.w)), Y0 = Math.min(...boxes.map(b => b.y)), Y1 = Math.max(...boxes.map(b => b.y + b.d));
    const pj = b => { const p = pj0(b); if (b.toit === '1pan' && b.low1 && (b.ridge === 'x' ? b.low1 === 'arriere' : b.low1 === 'pignon-d')) p.low = p.low === 'gut' ? 'high' : p.low === 'high' ? 'gut' : !p.low; return p; };   // appentis : bas du côté opposé
    const pj0 = b => vk === 'avant' ? { u0: b.x, w: b.w, dep: b.y - Y0, size: b.d, gut: b.ridge === 'x', low: b.ridge === 'x' ? 'gut' : true }
      : vk === 'arriere' ? { u0: X1 - b.x - b.w, w: b.w, dep: Y1 - b.y - b.d, size: b.d, gut: b.ridge === 'x', low: b.ridge === 'x' ? 'high' : false }
      : vk === 'pignon-g' ? { u0: Y1 - b.y - b.d, w: b.d, dep: b.x - X0, size: b.w, gut: b.ridge === 'y', low: b.ridge === 'y' ? 'gut' : false }
      : { u0: b.y - Y0, w: b.d, dep: X1 - b.x - b.w, size: b.w, gut: b.ridge === 'y', low: b.ridge === 'y' ? 'high' : true };
    const mp = pj(boxes[0]), sh = Math.min(...boxes.filter(b => !b.indep).map(b => pj(b).u0)), W = mp.w, m0 = mp.u0 - sh, faces = [];   // origine de la vue = bord GAUCHE de toute la façade ; m0 = bord gauche du corps principal
    // un volume AU MÊME NU que la maison passe derrière son toit (débord) : la maison gagne d'un cheveu
    const main = mk(1 + 1e-9); let hl = He, hr = He;
    // toit de la maison PROLONGÉ au-dessus des volumes accolés cochés « sous le toit de la maison » (vu côté gouttière)
    const ext = { l: 0, r: 0 }, mb = boxes[0];
    boxes.slice(1).forEach(b => { if (!b.sousToit) return; const len = b.ridge === mb.ridge ? 1 : 0.5;   // faîtage croisé : jusqu'au faîtage du garage
      if (mb.ridge === 'x') { if (Math.abs(b.x + b.w - mb.x) < 30) ext.g = Math.max(ext.g || 0, b.w * len); else if (Math.abs(b.x - mb.x - mb.w) < 30) ext.d = Math.max(ext.d || 0, b.w * len); }
      else { if (Math.abs(b.y + b.d - mb.y) < 30) ext.av = Math.max(ext.av || 0, b.d * len); else if (Math.abs(b.y - mb.y - mb.d) < 30) ext.ar = Math.max(ext.ar || 0, b.d * len); } });
    if (mb.ridge === 'x') { if (vk === 'avant') { ext.l = ext.g || 0; ext.r = ext.d || 0; } else if (vk === 'arriere') { ext.l = ext.d || 0; ext.r = ext.g || 0; } }
    else { if (vk === 'pignon-g') { ext.l = ext.ar || 0; ext.r = ext.av || 0; } else if (vk === 'pignon-d') { ext.l = ext.av || 0; ext.r = ext.ar || 0; } }
    // DÉCROCHÉ de la maison (toit « maison ») collé côté gouttière : murs à la même hauteur d'égout, même débord ; le pan
    // de la maison est AVANCÉ jusqu'au mur du décroché et relié au faîtage (croupe / pignon élargis au bout où il affleure)
    function stepVol(it, b, p, u0) {
      const sd = pgStepSide(mb, b), he = mb.he, hf = mb.hf, y0 = he + T, mu0 = mp.u0 - sh, mW = mp.w, four = mb.toit === '4pans';
      const merged = mb.toit === '2pans' && vk !== sd && vk !== PG_OPP[sd] && Math.abs(p.dep - mp.dep) < 30;   // vu de bout, au même nu que le pignon : le mur est dessiné avec celui de la maison (pignon élargi)
      if (!merged) L(it, [[u0, 0], [u0 + p.w, 0], [u0 + p.w, he], [u0, he]], 'murs', true, true);
      if (vk === PG_OPP[sd]) return { hl: he, hr: he };   // de l'autre côté : caché derrière la maison
      const roofP = poly => { L(it, poly, 'toit', true, true); Hh(it, poly); };
      if (vk === sd) {   // vu de face : pan avancé, de la gouttière du décroché jusqu'au faîtage
        const eL = u0 - D, eR = u0 + p.w + D, fl = Math.abs(u0 - mu0) < 30, fr = Math.abs(u0 + p.w - mu0 - mW) < 30;
        const ins = four ? Math.min(mW / 2, mp.size / 2) : -D, rA = mu0 + ins, rB = mu0 + mW - ins, cl = v => Math.max(rA, Math.min(rB, v));
        L(it, [[eL, he], [eR, he], [eR, y0], [eL, y0]], 'toit', true, true);
        if (hf > y0) roofP([[eL, y0], [eR, y0], [fr ? rB : cl(u0 + p.w), hf], [fl ? rA : cl(u0), hf]]);
        return { hl: he, hr: he };
      }
      // vue de bout (croupe / pignon) : le décroché dépasse à gauche ou à droite de la maison
      const left = u0 < mu0 - 1, out = left ? u0 : u0 + p.w, inn = left ? mu0 : mu0 + mW, ax = mu0 + mW / 2, sg = left ? -1 : 1, flush = Math.abs(p.dep - mp.dep) < 30;
      if (!four && flush) {   // pignon élargi : mur jusqu'au rampant prolongé + rive
        // pignon élargi : dessiné par la maison (pignonVol, gext)
      } else {
        L(it, [[out + sg * D, he], [inn + sg * D, he], [inn + sg * D, y0], [out + sg * D, y0]], 'toit', true, true);   // gouttière du décroché (dans le prolongement)
        if (hf > y0) roofP([[out + sg * D, y0], [inn + sg * D, y0], [ax, hf]]);   // croupe élargie / pan de fermeture
      }
      return { hl: he, hr: he };
    }
    const gext = { l: 0, r: 0 };   // pignon de la maison ÉLARGI par un décroché au même nu (2 pans)
    if (mb.toit === '2pans') boxes.slice(1).forEach(b => { if (b.toit !== 'maison') return; const sd = pgStepSide(mb, b); if (!sd || vk === sd || vk === PG_OPP[sd]) return; const p = pj(b); if (Math.abs(p.dep - mp.dep) >= 30) return; if (p.u0 < mp.u0 - 1) gext.l = Math.max(gext.l, p.w); else gext.r = Math.max(gext.r, p.w); });
    boxes.forEach((b, bi) => {
      const p = pj(b), u0 = p.u0 - sh, it = bi === 0 ? main : mk(1 + (mp.dep - p.dep) / 1e6), tt = b.toit;
      if (bi > 0 && b.ai != null && b.nature && b.nature !== 'maison') { it.ann = b.ai; it.albl = b.nom || b.nature; }   // annexe : un BLOC glissable sur le plan
      let h; D = b.D != null ? b.D : D0; DL = DR = D; if (bi === 0 && b.Ds) { const s2 = ({ avant: ['pignon-g', 'pignon-d'], arriere: ['pignon-d', 'pignon-g'], 'pignon-g': ['arriere', 'avant'], 'pignon-d': ['avant', 'arriere'] })[vk]; DL = b.Ds[s2[0]]; DR = b.Ds[s2[1]]; }
      if (bi > 0 && tt === 'maison' && pgStepSide(mb, b)) h = stepVol(it, b, p, u0);   // DÉCROCHÉ : même égout, pan relié au faîtage de la maison
      else if (p.gut && tt === '1pan' && p.low === 'high') {   // monopente vue du côté HAUT : mur jusqu'en haut + rive
        L(it, [[u0, 0], [u0 + p.w, 0], [u0 + p.w, b.hf], [u0, b.hf]], 'murs', true, true);
        L(it, [[u0 - D, b.hf], [u0 + p.w + D, b.hf], [u0 + p.w + D, b.hf + T], [u0 - D, b.hf + T]], 'toit', true, true); h = { hl: b.hf, hr: b.hf };
      } else if (p.gut) { const ae = bi > 0 && b.ext && p.dep >= mp.dep - 30 ? (({ avant: { 'pignon-g': 'l', 'pignon-d': 'r' }, arriere: { 'pignon-g': 'r', 'pignon-d': 'l' }, 'pignon-g': { arriere: 'l', avant: 'r' }, 'pignon-d': { avant: 'l', arriere: 'r' } })[vk] || {})[b.ext.s] : null;   // aile en L : toit prolongé jusqu'au faîtage de la maison (caché par son pignon, devant)
        if (ae === 'l') DL = 0; else if (ae === 'r') DR = 0;   // bout prolongé : pas de débord (il s'arrête au faîtage)
        h = facadeVol(it, u0, p.w, b.he, b.hf, tt === '1pan' ? '2pans' : tt, true, p.size, bi === 0 ? ext.l : ae === 'l' ? b.ext.len : 0, bi === 0 ? ext.r : ae === 'r' ? b.ext.len : 0, b); }
      else h = pignonVol(it, u0, p.w, b.he, b.hf, tt, typeof p.low === 'boolean' ? p.low : null, bi === 0 ? gext.l : 0, bi === 0 ? gext.r : 0, b);
      if (bi > 0 && b.nature) pgNatDraw(it, b, u0, p.w, L);   // véranda vitrée, carport / pergola ouverts, terrasse / perron = dalle
      if (bi === 0) { hl = h.hl; hr = h.hr; }
      faces.push({ b, u0, u1: u0 + p.w, dep: p.dep, it, dl: DL, dr: DR });
    }); D = D0; DL = DR = D0;
    // ---- extensions (propres à cette vue) ----
    let xmin = Math.min(...faces.map(f => f.u0 - f.dl)), xmax = Math.max(...faces.map(f => f.u1 + f.dr));
    (V.ext || []).forEach(x => {
      const w = Math.max(300, k(x.w)), he = Math.max(500, k(x.he)), hh = Math.max(he, k(x.hh));
      if ((x.kind || 'cote') === 'aile') {   // aile en L DEVANT la vue : on voit son pignon ou sa façade
        const it = mk(2), x0 = m0 + k(x.x);
        if (x.forme === 'facade') facadeVol(it, x0, w, he, hh, M.toit === 'plat' ? 'plat' : '2pans', true); else pignonVol(it, x0, w, he, hh, M.toit === '4pans' || M.toit === '1pan' ? '2pans' : M.toit);
        xmin = Math.min(xmin, x0 - D); xmax = Math.max(xmax, x0 + w + D); return;
      }
      const it = mk(0), right = x.cote !== 'g', xin = right ? m0 + W : m0, xout = right ? m0 + W + w : m0 - w, sg = right ? 1 : -1;   // accolée : DERRIÈRE le débord du toit
      if (x.toit === 'tuiles' || x.toit === 'pignon') {   // toit à 2 pans : vu côté gouttière (tuiles hachurées) ou côté pignon
        const x0 = Math.min(xin, xout);
        if (x.toit === 'tuiles') facadeVol(it, x0, w, he, hh, '2pans', true); else pignonVol(it, x0, w, he, hh, '2pans');
      } else if (x.toit === 'plat') {
        L(it, [[xin, 0], [xout, 0], [xout, he], [xin, he]], 'murs', true, true);
        L(it, [[xin, he], [xout + sg * 100, he], [xout + sg * 100, he + 350], [xin, he + 350]], 'toit', true, true);
      } else {
        const t = (hh - he) / w, ox = xout + sg * D, oy = he - D * t;
        L(it, [[xin, 0], [xout, 0], [xout, he], [xin, hh]], 'murs', true, true);
        L(it, [[xin, hh], [ox, oy], [ox, oy + T], [xin, hh + T]], 'toit', true, true);
      }
      if (x.type === 'veranda') {
        const n = Math.max(2, Math.round(w / 1000));
        for (let i = 1; i < n; i++) { const xx = xin + sg * w * i / n, top = x.toit === 'plat' ? he : hh + (he - hh) * (i / n); L(it, [[xx, 100], [xx, top - 60]], 'murs'); }
        L(it, [[Math.min(xin, xout), 100], [Math.max(xin, xout), 100]], 'murs');
      }
      xmin = Math.min(xmin, Math.min(xin, xout) - D); xmax = Math.max(xmax, Math.max(xin, xout) + D);
    });
    // ---- SOUBASSEMENT : hauteur AJOUTÉE SOUS la hauteur 0 (égout / faîtage restent mesurés depuis le niveau 0) :
    //      tout le dessin monte de Hs et un bandeau de mur (maison + extensions) descend jusqu'au sol. ----
    const Wf = Math.max(...boxes.map(b => pj(b).u0 + pj(b).w)) - sh, KN = pgHsKnee(M, vk, Wf), gnd = u => Hs - pgHsProf(HsLR, KN, u);   // terrain : monte du côté où le soubassement est plus bas (pente entre les 2 points KN)
    const gSeg = (a, b) => [a].concat(KN.filter(x => x > a + 1 && x < b - 1), [b]);   // abscisses a..b + les cassures de pente entre les deux
    if (Hs > 0) {
      const up = q => [q[0], q[1] + Hs];
      items.forEach(it => { it.lines.forEach(ln => { ln.pts = ln.pts.map(up); }); it.polys = it.polys.map(pl => pl.map(up)); it.hatches.forEach(h => { h.pts = h.pts.map(up); }); });
      // le contour fermé du mur garde ses points (polys partagés) : on recopie les polygones d'occultation depuis les traits
      items.forEach(it => { it.polys = it.lines.filter(ln => ln.closed && ln._occl).map(ln => ln.pts); });
      hl += Hs; hr += Hs;
      items.slice().forEach(it => { if (it.z === 1.5) return; const ws = it.lines.filter(ln => ln.lay === 'murs' && ln.closed); ws.forEach(ln => { const xs = ln.pts.filter(q => Math.abs(q[1] - Hs) < 1).map(q => q[0]); if (xs.length < 2) return; const a = Math.min(...xs), b = Math.max(...xs); L(it, gSeg(a, b).map(x => [x, gnd(x)]).concat([[b, Hs], [a, Hs]]), 'murs', true, true); }); });
    }
    // ---- SOUS-SOL APPARENT sur cette vue : murs de la maison SOUS le niveau 0 (sous la route), du sol du sous-sol jusqu'au sol ----
    if (SSv && SSv.f[vk]) faces.forEach(f => { if (!f.b.main) return; const [a, b] = pgSSRange(SSv, vk, f.u0, f.u1 - f.u0); L(f.it, [[a, -SSv.h], [b, -SSv.h], [b, 0], [a, 0]], 'murs', true, true); });
    // ---- FINITIONS (après) : ITE (calque X - ISOLANT, bleu, épaisseur du dossier) ou ENDUIT SIMPLE D3 (calque X - D3,
    //      vert, 1 cm par défaut) — choisies par vue ET par volume (pgFin). PAS sur le toit. ITE : trait au rail de départ
    //      le long de la façade (coupé aux menuiseries, voir pgGenerate). Aux angles extérieurs : trait vertical décalé de
    //      l'épaisseur de la finition de la face VOISINE qui tourne l'angle (ITE -> e, D3 -> 1 cm, rien -> pas de trait) ;
    //      contre un volume de finition différente (garage…), trait vertical à la jonction. ----
    const facesM = faces.filter(f => !f.b.indep);   // carport, véranda, terrasse… : collés mais INDÉPENDANTS (ni origine des positions, ni cote de la façade)
    let dimL = Math.min(...facesM.map(f => f.u0)), dimR = Math.max(...facesM.map(f => f.u1));
    if (apres) {
      const e = Math.max(0, k(M.ite)), e3 = Math.max(0, k(M.d3 == null ? 0.01 : M.d3)), rail = Math.max(0, k(M.rail)), [nl, nr] = PG_NEI[vk];
      // BAS DE L'ITE (par façade, G0.vues[v].iteBas) : par défaut au niveau du RDC (haut du soubassement, rail au-dessus si le sol est plus haut) ;
      //   'sol' = l'ITE descend sur le soubassement jusqu'au rail de départ près du sol. Soubassement non isolé : enduit D3 possible (sbFin).
      const IB = v => ((pgData().vues[v] || {}).iteBas === 'sol') ? 'sol' : 'rdc', SBD3 = Hs > 0 && IB(vk) === 'rdc' && (pgData().vues[vk] || {}).sbFin === 'd3';
      const FIN = (v, b) => pgFin(v === vk ? V : pgEff(v), b), TH = F => F === 'ite' ? e : F === 'd3' ? e3 : 0, BOT = (F, x, v) => { const y = gnd(x) + (F ? rail : 0); return F && IB(v || vk) === 'rdc' ? Math.max(y, Hs) : y; };   // terrain en pente (soubassement par façade) : le départ suit le sol   // ITE et D3 : même mécanique (départ au rail)
      const under = (it, x, dflt) => { let best = Infinity; it.lines.forEach(ln => { if (ln.lay !== 'toit') return; const P = ln.closed ? ln.pts.concat([ln.pts[0]]) : ln.pts; for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i]; if ((a[0] - x) * (b[0] - x) > 0 || Math.abs(b[0] - a[0]) < 1e-6) continue; const y = a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); if (y > rail + 1 && y < best) best = y; } }); return best < Infinity ? best : dflt; };
      // ITE d'un PIGNON vue de profil (à l'angle) : sans débord, elle monte jusqu'au faîtage − 20 cm (pgIteTop) au lieu de s'arrêter à l'égout ; trait du haut jusqu'au toit
      const gTop = (f, x, nv, nF, dflt, xr, it) => { const y = under(f.it, x, NaN), cap = nF === 'ite' && f.b.main ? pgIteTop(M, nv, k) : null;
        if (cap == null) return isNaN(y) ? dflt : y; if (!isNaN(y)) return Math.min(y, cap); L(it, [[x, cap], [xr, cap]], nF); return cap; };
      faces.forEach(f => { if (f.b.indep) return;
        const it = mk(f.it.z + 1e-7), F = FIN(vk, f.b);
        // que touche chaque bout de cette façade ? (volume voisin collé, à la même profondeur ou plus en avant)
        const end = (x, left) => { const c = faces.find(g => g !== f && !g.b.indep && Math.abs((left ? g.u1 : g.u0) - x) < 5 && g.dep <= f.dep + 5); if (!c) return { corner: true }; return { c, flush: Math.abs(c.dep - f.dep) < 5, cF: FIN(vk, c.b) }; };
        const eL = end(f.u0, true), eR = end(f.u1, false);
        const nFL = eL.corner ? FIN(nl, f.b) : '', nFR = eR.corner ? FIN(nr, f.b) : '';
        let xa = f.u0, xb = f.u1;
        if (nFL && TH(nFL) > 0) { xa = f.u0 - TH(nFL); L(it, [[xa, BOT(nFL, xa, nl)], [xa, gTop(f, xa, nl, nFL, hl, f.u0 - f.dl, it)]], nFL); dimL = Math.min(dimL, xa); }
        else if (F && !eL.corner && !(eL.flush && eL.cF === F)) { const cs = eL.flush ? '' : FIN(nr, eL.c.b); if (!eL.flush) xa = f.u0 + TH(cs); const y0 = cs ? Math.max(BOT(F, xa), under(eL.c.it, xa, BOT(F, xa))) : BOT(F, xa), y1 = under(f.it, xa, hl); if (y1 > y0 + 1) L(it, [[xa, y0], [xa, y1]], F); }   // le trait d'angle du volume en saillie (ex. enduit D3 du garage) prend le dessus
        if (nFR && TH(nFR) > 0) { xb = f.u1 + TH(nFR); L(it, [[xb, BOT(nFR, xb, nr)], [xb, gTop(f, xb, nr, nFR, hr, f.u1 + f.dr, it)]], nFR); dimR = Math.max(dimR, xb); }
        else if (F && !eR.corner && !(eR.flush && eR.cF === F)) { const cs = eR.flush ? '' : FIN(nl, eR.c.b); if (!eR.flush) xb = f.u1 - TH(cs); const y0 = cs ? Math.max(BOT(F, xb), under(eR.c.it, xb, BOT(F, xb))) : BOT(F, xb), y1 = under(f.it, xb, hr); if (y1 > y0 + 1) L(it, [[xb, y0], [xb, y1]], F); }
        if (F) { const xs0 = gSeg(xa, xb), xs = [xs0[0]]; for (let j = 1; j < xs0.length; j++) { const a = xs0[j - 1], b = xs0[j], ya = gnd(a) + rail - Hs, yb = gnd(b) + rail - Hs; if (IB(vk) === 'rdc' && ya * yb < 0) xs.push(a + (b - a) * ya / (ya - yb)); xs.push(b); }   // (cassure là où le rail rejoint le niveau du RDC)
          for (let j = 1; j < xs.length; j++) it.lines.push({ pts: [[xs[j - 1], BOT(F, xs[j - 1])], [xs[j], BOT(F, xs[j])]], lay: F, closed: false, rail: true }); }
        if (SBD3) { const a3 = eL.corner ? f.u0 - e3 : f.u0, b3 = eR.corner ? f.u1 + e3 : f.u1, xs = gSeg(a3, b3);   // ENDUIT D3 du soubassement (sous l'ITE qui démarre au RDC)
          for (let j = 1; j < xs.length; j++) if (gnd(xs[j - 1]) < Hs - 1 || gnd(xs[j]) < Hs - 1) it.lines.push({ pts: [[xs[j - 1], gnd(xs[j - 1])], [xs[j], gnd(xs[j])]], lay: 'd3', closed: false, rail: true });
          if (eL.corner && gnd(a3) < Hs - 1) L(it, [[a3, gnd(a3)], [a3, Hs]], 'd3'); if (eR.corner && gnd(b3) < Hs - 1) L(it, [[b3, gnd(b3)], [b3, Hs]], 'd3'); }   // (un morceau par pente)   // trait du bas (bleu ITE / vert D3), coupé aux menuiseries
      });
      { const cap = pgIteTop(M, vk, k), f = faces.find(g => g.b.main);   // PIGNON vu de face : l'ITE s'arrête à pgIteTop (trait horizontal entre les rampants)
        if (cap != null && f && FIN(vk, f.b) === 'ite' && cap < mb.hf - 1) { const mid = (f.u0 + f.u1) / 2, hw = (f.u1 - f.u0) / 2, r = (mb.hf - cap) / Math.max(1, mb.hf - mb.he), xl = mid - r * (hw + gext.l), xr = mid + r * (hw + gext.r);
          L(mk(f.it.z + 2e-7), [[xl, cap], [xr, cap]], 'ite'); } }
      xmin = Math.min(xmin, dimL); xmax = Math.max(xmax, dimR);
    }
    // ---- BÂTIMENT VOISIN collé devant une partie de cette façade (garage du voisin…) : volume GRIS dessiné tout devant ;
    //      il cache les murs, menuiseries et l'ITE derrière lui, et les surfaces d'ITE / D3 le retirent (pgSurfaces : polys devant) ----
    ((pgData().vues[vk] || {}).vois || []).forEach(o => { const w = k(o.w), h = k(o.h); if (!(w > 50 && h > 50)) return;
      const a = m0 + k(o.x), b = a + w, h2 = +o.h2 > 0 ? k(o.h2) : h, it = mk(1e4), pl = [[a, 0], [b, 0], [b, h2], [a, h]];
      L(it, pl, 'vois', true, true); it.hatches.push({ pts: pl.map(q => q.slice()), pat: 'lines', lay: 'vois', sp: 150 });
      it.txt = [{ p: [(a + b) / 2, Math.min(h, h2) / 2], s: (o.nom || 'bâtiment voisin').toUpperCase(), hMm: Math.max(120, Math.min(220, w / 12)) }];
      xmin = Math.min(xmin, a - 300); xmax = Math.max(xmax, b + 300); });
    //      … et vu de PROFIL depuis les vues d'à côté (ex. garage contre le pignon droit : à droite de la face avant), derrière tout le reste
    PG_NEI[vk].forEach((s, si) => ((pgData().vues[s] || {}).vois || []).forEach(o => { const h = Math.max(k(o.h), +o.h2 > 0 ? k(o.h2) : 0), d = k(+o.d > 0 ? o.d : 3); if (!(k(o.w) > 50 && h > 50)) return;
      const a = si ? m0 + W : m0 - d, b = a + d, it = mk(-1e4), pl = [[a, 0], [b, 0], [b, h], [a, h]];
      L(it, pl, 'vois', true, true); it.hatches.push({ pts: pl.map(q => q.slice()), pat: 'lines', lay: 'vois', sp: 150 });
      xmin = Math.min(xmin, a - 300); xmax = Math.max(xmax, b + 300); }));
    const tn = HsLR[0] !== HsLR[1] ? [[xmin - 1500, gnd(0)]].concat(gSeg(0, Wf).map(x => [x, gnd(x)]), [[xmax + 1500, gnd(Wf)]]) : null;   // terrain naturel EN PENTE (soubassements différents aux 2 bouts)
    const kn = HsLR[0] !== HsLR[1] ? { a: KN[0], b: KN[1], ya: gnd(KN[0]), yb: gnd(KN[1]), Wf } : null;   // cassures de pente (poignées de l'aperçu)
    const gp = gSeg(0, Wf).map(x => [x, gnd(x)]);   // profil du sol de la vue (pour poser un objet à la souris)
    return { items, main, W, m0, xmin, xmax, dimL, dimR, Hs, faces, tn, kn, gp };
  }
  // Volume « collé à » un côté de la maison : position recalculée (côté gauche : x = -largeur ; devant : y = -profondeur…)
  function pgAttach(a, M) {
    const r = v => Math.round(v * 100) / 100;
    if (a.attach === 'g') a.x = r(-(+a.w)); else if (a.attach === 'd') a.x = r(+M.L); else if (a.attach === 'av') a.y = r(-(+a.d)); else if (a.attach === 'ar') a.y = r(+M.P);
    // PLACEMENT mémorisé (suit la maison si ses dimensions changent) : côté avant / centré / côté arrière, ou gauche / centré / droite
    const al = a.align, f = al === 'debut' ? 0 : al === 'centre' ? 0.5 : al === 'fin' ? 1 : null;
    if (f != null && (a.attach === 'g' || a.attach === 'd')) a.y = r(((+M.P || 0) - (+a.d || 0)) * f);
    else if (f != null && (a.attach === 'av' || a.attach === 'ar')) a.x = r(((+M.L || 0) - (+a.w || 0)) * f);
    return a;
  }
  // Volumes de la maison (mm) : corps principal (Maison) + annexes (page « Volumes » ou lecture du plan masse).
  // côté de la maison où un volume est collé, s'il peut être un DÉCROCHÉ sous le toit de la maison (côté gouttière, maison à 2 ou 4 pans)
  function pgStepSide(mb, b) {
    if (!mb || (mb.toit !== '2pans' && mb.toit !== '4pans') || (mb.toit === '2pans' && mb.ro && mb.ro.fx !== 0.5)) return null; const t = 30, inY = b.y >= mb.y - t && b.y + b.d <= mb.y + mb.d + t, inX = b.x >= mb.x - t && b.x + b.w <= mb.x + mb.w + t;
    const sd = Math.abs(b.x + b.w - mb.x) < t && inY ? 'pignon-g' : Math.abs(b.x - mb.x - mb.w) < t && inY ? 'pignon-d' : Math.abs(b.y + b.d - mb.y) < t && inX ? 'avant' : Math.abs(b.y - mb.y - mb.d) < t && inX ? 'arriere' : null;
    if (!sd) return null; return (mb.ridge === 'y') === (sd.indexOf('pignon') === 0) ? sd : null;
  }
  // ③ OBJETS (balcon, palier, escalier, pierre, objet de la bibliothèque) -> pièces en mm, repère des volumes (PUI.objParts :
  // les MÊMES pièces pour les 4 élévations et la 3D, donc un balcon de 90 cm sur la face avant ressort de 90 cm sur les pignons)
  // ---- SOUBASSEMENT PAR FAÇADE (M.hsF : { avant, arriere, 'pignon-g', 'pignon-d' } en m, vide = soubassement général M.Hs).
  //      La maison reste DROITE (niveau 0 identique partout) : c'est le TERRAIN qui descend. Coin = moyenne des façades
  //      renseignées qui s'y croisent ; une façade non renseignée relie ses deux coins (terrain en pente). mm.
  function pgHsC(M) {
    const k = v => Math.max(0, Math.round((+v || 0) * 1000)), F = M.hsF || {}, g = k(M.Hs), v = f => (F[f] === '' || F[f] == null || isNaN(parseFloat(F[f]))) ? null : k(F[f]);
    // façade avec une PENTE DE TERRAIN réglée (M.hsK) : ses deux bouts prennent le soubassement des façades VOISINES (le terrain descend de l'une à l'autre)
    const sl = f => { const K = (M.hsK || {})[f]; return !!K && ['a', 'b'].some(c => K[c] !== '' && K[c] != null && !isNaN(parseFloat(K[c]))); };
    const c = (a, b) => { let l = [a, b].filter(f => v(f) != null && !sl(f)).map(v); if (!l.length) l = [v(a), v(b)].filter(x => x != null); return l.length ? Math.round(l.reduce((s, x) => s + x, 0) / l.length) : g; };
    const C = { FL: c('avant', 'pignon-g'), FR: c('avant', 'pignon-d'), BL: c('arriere', 'pignon-g'), BR: c('arriere', 'pignon-d') };
    // ⛰ PENTE réglée façade par façade (④ Objets · M.hsE[vk] = { l, r } en m : soubassement visible au bout gauche / droit vu de dehors) : fixe les COINS
    const E = M.hsE || {}, num = x => (x === '' || x == null || isNaN(parseFloat(x))) ? null : k(x), CK = { avant: ['FL', 'FR'], arriere: ['BR', 'BL'], 'pignon-g': ['BL', 'FL'], 'pignon-d': ['FR', 'BR'] };
    Object.keys(CK).forEach(f => { const e = E[f] || {}, l = num(e.l), r = num(e.r); if (l != null) C[CK[f][0]] = l; if (r != null) C[CK[f][1]] = r; });
    return C;
  }
  const pgHsFace = (M, vk) => { const C = pgHsC(M); return vk === 'avant' ? [C.FL, C.FR] : vk === 'arriere' ? [C.BR, C.BL] : vk === 'pignon-g' ? [C.BL, C.FL] : [C.FR, C.BR]; };   // [gauche, droite] vus de dehors
  // PENTE DU TERRAIN sur une façade (M.hsK[vk] = { a, b } en m depuis le bord GAUCHE vu de dehors) : plat jusqu'à a, pente de a à b,
  //   plat après b (ex. la pente démarre après la véranda). Par défaut a = 0, b = toute la façade. -> [a, b] en mm
  function pgHsKnee(M, vk, Wf) {
    const K = (M.hsK || {})[vk] || {}, n = v => v === '' || v == null || isNaN(parseFloat(v)) ? null : Math.round(parseFloat(v) * 1000);
    const a = Math.max(0, Math.min(Wf, n(K.a) == null ? 0 : n(K.a))), b = Math.max(a, Math.min(Wf, n(K.b) == null ? Wf : n(K.b))); return [a, b];
  }
  const pgHsProf = (LR, KN, u) => LR[0] + (LR[1] - LR[0]) * (KN[1] - KN[0] < 1 ? (u < KN[0] ? 0 : 1) : Math.max(0, Math.min(1, (u - KN[0]) / (KN[1] - KN[0]))));   // soubassement (mm) à l'abscisse u
  const pgHs3 = M => { const C = pgHsC(M); return Math.max(C.FL, C.FR, C.BL, C.BR); };
  function pgHsAt(M, x, y) {   // soubassement (mm) sous un point du plan (mm, repère des volumes) : interpolé entre les 4 coins
    const k = v => Math.round((+v || 0) * 1000), bx = pgBoxes(M, k), X0 = Math.min(...bx.map(b => b.x)), X1 = Math.max(...bx.map(b => b.x + b.w)), Y0 = Math.min(...bx.map(b => b.y)), Y1 = Math.max(...bx.map(b => b.y + b.d)), C = pgHsC(M);
    const tx = Math.max(0, Math.min(1, (x - X0) / Math.max(1, X1 - X0))), ty = Math.max(0, Math.min(1, (y - Y0) / Math.max(1, Y1 - Y0)));
    return Math.round((C.FL * (1 - tx) + C.FR * tx) * (1 - ty) + (C.BL * (1 - tx) + C.BR * tx) * ty);
  }
  function pgObjAll(M) {
    const G0 = pgData(), OB = G0.objets || []; if (!OB.length || !PUI.objParts) return [];
    const k = v => Math.round((+v || 0) * 1000), B = pgBoxes(M || G0.maison, k).map(b => ({ x: b.x / 1000, y: b.y / 1000, w: b.w / 1000, d: b.d / 1000, main: b.main, indep: b.indep }));
    const out = []; OB.forEach((o, oi) => { let P = []; try { P = PUI.objParts(o, B, OB, M || G0.maison); } catch (e) { P = []; }
      P.forEach(q => { const r = Object.assign({}, q, { oi, otype: o.type, of: o.face || 'avant', pid: o.pid ? 1 : 0 }); ['x', 'y', 'w', 'd', 'z0', 'z1', 'z', 'gh', 'lep', 'd2'].forEach(c => { if (q[c] != null) r[c] = k(q[c]); }); if (q.a) { r.a = q.a.map(k); r.b = q.b.map(k); } if (q.mem) r.mem = q.mem.map(m => m.map(k)); if (q.role === 'gt3') { r.hg = 0; out.push(r); return; }   // gouttière d'un objet de toiture : z depuis le niveau 0
        if (q.pts) { r.pts = q.pts.map(p => p.map(k)); if (q.fo) { r.fo = q.fo.map(k); r.ua = k(q.ua); r.ub = k(q.ub); } r.hg = 0; out.push(r); return; }   // toiture : z depuis le NIVEAU 0
        const MM = M || G0.maison, f = o.face || 'avant', BM = B.filter(b => !b.indep), Wf = k(f === 'avant' || f === 'arriere' ? Math.max(...BM.map(b => b.x + b.w)) - Math.min(...BM.map(b => b.x)) : Math.max(...BM.map(b => b.y + b.d)) - Math.min(...BM.map(b => b.y)));
        r.hg = o ? pgHsProf(pgHsFace(MM, f), pgHsKnee(MM, f, Wf), k((+o.u || 0) + (o.type === 'escalier' && o.dir && o.dir !== 'mur' ? (+o.run || 0) : o.type === 'descente' ? 0.08 : Math.max(0.3, +o.L || 1)) / 2)) : 0; if (q.zn1 != null) { r.z1 = k(q.zn1) + r.hg; r.deb = k(q.deb); r.drop = k(q.drop); } out.push(r); }); });   // soubassement sous l'objet : profil de SA façade (pente réglable)
    return out;
  }
  // ---- RENDU SELON LA NATURE d'un volume accolé (sur l'élévation, AVANT la levée du soubassement : y depuis le niveau 0) ----
  //   véranda : pas de tuiles, profils du toit vitré + baies vitrées toute hauteur (montants doubles) ;
  //   carport / pergola : PAS de murs, des poteaux (+ poutre de rive pour la pergola, sans couverture) ; terrasse / perron : une dalle
  function pgNatDraw(it, b, u0, w, L) {
    const nat = b.nature, vClip = (pl, x) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < pl.length; i++) { const a = pl[i], c = pl[(i + 1) % pl.length]; if ((a[0] - x) * (c[0] - x) > 0) continue; if (Math.abs(c[0] - a[0]) < 1e-6) { lo = Math.min(lo, a[1], c[1]); hi = Math.max(hi, a[1], c[1]); continue; } const y = a[1] + (c[1] - a[1]) * (x - a[0]) / (c[0] - a[0]); lo = Math.min(lo, y); hi = Math.max(hi, y); } return lo <= hi ? [lo, hi] : null; };
    const walls = it.lines.filter(ln => ln.lay === 'murs' && ln.closed), wp = walls.length ? walls[0].pts : null;
    if (nat === 'terrasse' || nat === 'perron') { it.lines = []; it.polys = []; it.hatches = []; L(it, [[u0, 0], [u0 + w, 0], [u0 + w, Math.max(1, b.he)], [u0, Math.max(1, b.he)]], 'murs', true, true); return; }
    if (!wp) return;
    const a = Math.min(...wp.map(q => q[0])), c = Math.max(...wp.map(q => q[0])), top = x => { const r = vClip(wp, Math.max(a + 1, Math.min(c - 1, x))); return r ? r[1] : b.he; };
    if (nat === 'veranda') {
      it.hatches = [];   // pas de tuiles : toit vitré / polycarbonate -> profils dans le sens de la pente
      it.lines.filter(ln => ln.lay === 'toit' && ln.closed).forEach(ln => { const ys = ln.pts.map(q => q[1]); if (Math.max(...ys) - Math.min(...ys) < 300) return; const xa = Math.min(...ln.pts.map(q => q[0])), xb = Math.max(...ln.pts.map(q => q[0])), n = Math.max(1, Math.round((xb - xa) / 700));
        for (let i = 1; i < n; i++) { const x = xa + (xb - xa) * i / n, r = vClip(ln.pts, x); if (r && r[1] - r[0] > 80) it.lines.push({ pts: [[x, r[0] + 20], [x, r[1] - 20]], lay: 'toit', closed: false }); } });
      const n = Math.max(1, Math.round((c - a) / 1100)), xs = []; for (let i = 0; i <= n; i++) xs.push(a + (c - a) * i / n);
      xs.forEach((x, i) => { const x0 = i === 0 ? x + 20 : i === n ? x - 80 : x - 30, x1 = x0 + 60; [x0, x1].forEach(xx => it.lines.push({ pts: [[xx, 120], [xx, top(xx) - 60]], lay: 'murs', closed: false })); });   // montants
      it.lines.push({ pts: [[a + 20, 120], [c - 20, 120]], lay: 'murs', closed: false });   // traverse basse
      const tp = []; for (let i = 0; i <= 12; i++) { const x = a + 20 + (c - a - 40) * i / 12; tp.push([x, top(x) - 60]); } it.lines.push({ pts: tp, lay: 'murs', closed: false });   // traverse haute
      return;
    }
    if (nat === 'carport' || nat === 'pergola') {   // ouvert : on retire le mur (et ce qu'il cache), on pose des poteaux
      it.lines = it.lines.filter(ln => ln !== walls[0]); it.polys = it.polys.filter(pl => pl !== wp);
      if (nat === 'pergola') { it.lines = it.lines.filter(ln => ln.lay !== 'toit'); it.polys = it.polys.filter(pl => it.lines.some(ln => ln.pts === pl)); it.hatches = []; }
      const n = Math.max(1, Math.ceil((c - a) / 3500)), ps = 140;
      for (let i = 0; i <= n; i++) { const x = Math.min(c - ps, Math.max(a, a + (c - a) * i / n - ps / 2)), t = Math.min(top(x), top(x + ps)); L(it, [[x, 0], [x + ps, 0], [x + ps, t], [x, t]], 'murs', true, true); }
      if (nat === 'pergola') { const t = Math.min(top(a), top(c)); L(it, [[a - 250, t - 220], [c + 250, t - 220], [c + 250, t], [a - 250, t]], 'murs', true, true); }   // poutre de rive
    }
  }
  // GARDE-CORPS / BARRIÈRE vus en élévation (u0..u1, z0..z1, mm) selon leur type ; face = vue de face (sinon vu de profil : un simple cadre)
  function pgRailDraw(it, Lp, rect, u0, u1, z0, z1, st, face) {
    const W = u1 - u0, Hh = z1 - z0, posts = sp => { const n = Math.max(1, Math.ceil(W / sp)); for (let i = 0; i <= n; i++) { const x = Math.min(u1 - 50, Math.max(u0, u0 + W * i / n - 25)); Lp(rect(x, x + 50, z0, z1), 'menu', true); } };
    if (st === 'plein') { const pl = rect(u0, u1, z0, z1); Lp(pl, 'menu', true); it.polys.push(pl); Lp([[u0, z1 - 50], [u1, z1 - 50]], 'menu'); return; }
    if (st === 'portail' || st === 'portillon') {   // PORTAIL (2 vantaux) / PORTILLON (1 vantail) entre deux piliers maçonnés
      const pw = Math.min(250, W / 5), g0 = u0 + pw, g1 = u1 - pw, pl1 = rect(u0, g0, z0, z1 + 150), pl2 = rect(g1, u1, z0, z1 + 150);
      [pl1, pl2].forEach(pl => { Lp(pl, 'menu', true); it.polys.push(pl); Lp(rect(pl[0][0] - 20, pl[1][0] + 20, z1 + 150, z1 + 200), 'menu', true); });
      const n = st === 'portail' ? 2 : 1, vw = (g1 - g0) / n;
      for (let k = 0; k < n; k++) { const a = g0 + k * vw + 10, b = g0 + (k + 1) * vw - 10; Lp(rect(a, b, z0 + 50, z1), 'menu', true); if (!face) continue;
        Lp([[a, z0 + 160], [b, z0 + 160]], 'menu'); Lp([[a, z1 - 110], [b, z1 - 110]], 'menu');
        const nb = Math.max(1, Math.round((b - a) / 120)); for (let i = 1; i < nb; i++) { const x = a + (b - a) * i / nb; Lp([[x, z0 + 160], [x, z1 - 110]], 'menu'); } }
      return; }
    Lp(rect(u0, u1, z0, z1), 'menu', true); if (!face || W < 150) return;
    if (st === 'barreaux') { const n = Math.max(1, Math.round(W / 110)); for (let i = 1; i < n; i++) { const x = u0 + W * i / n; Lp([[x, z0 + 60], [x, z1 - 50]], 'menu'); } Lp([[u0, z0 + 60], [u1, z0 + 60]], 'menu'); Lp([[u0, z1 - 50], [u1, z1 - 50]], 'menu'); }   // barreaux pris entre la lisse basse et la main courante
    else if (st === 'rampe') { Lp([[u0, z1 - 50], [u1, z1 - 50]], 'menu'); Lp([[u0, z0 + Hh * 0.45], [u1, z0 + Hh * 0.45]], 'menu'); posts(1200); }
    else if (st === 'verre') { Lp([[u0, z1 - 50], [u1, z1 - 50]], 'menu'); for (let x = u0 + 300; x < u1 - 300; x += 900) Lp([[x, z0 + Hh * 0.25], [x + Math.min(250, Hh * 0.3), z0 + Hh * 0.6]], 'menu'); }
    else if (st === 'lisses') { [0.2, 0.55, 0.9].forEach(t => Lp(rect(u0, u1, z0 + Hh * t - 25, z0 + Hh * t + 25), 'menu', true)); posts(2000); }
    else if (st === 'bois') { for (let y = z0 + 140; y < z1 - 20; y += 140) Lp([[u0, y], [u1, y]], 'menu'); posts(1800); }
    else if (st === 'grillage') { posts(2500); const sp = 150; for (let x = u0 - Hh; x < u1; x += sp) { const a = [Math.max(u0, x), z0 + Math.max(0, u0 - x)], b = [Math.min(u1, x + Hh), z0 + Math.min(Hh, u1 - x)]; if (b[0] > a[0]) Lp([a, b], 'menu');
        const c = [Math.max(u0, x), z1 - Math.max(0, u0 - x)], d = [Math.min(u1, x + Hh), z1 - Math.min(Hh, u1 - x)]; if (d[0] > c[0]) Lp([c, d], 'menu'); } }
  }
  // segment [a, b] MOINS des rectangles [x0, x1, y0, y1] -> morceaux restants (bois des colombages coupés aux menuiseries)
  function pgSegOut(a, b, R) { let iv = [[0, 1]]; const dx = b[0] - a[0], dy = b[1] - a[1];
    R.forEach(([x0, x1, y0, y1]) => { let t0 = 0, t1 = 1; const P = [-dx, dx, -dy, dy], Q = [a[0] - x0, x1 - a[0], a[1] - y0, y1 - a[1]];
      for (let i = 0; i < 4; i++) { if (Math.abs(P[i]) < 1e-9) { if (Q[i] < 0) { t0 = 1; t1 = 0; break; } continue; } const t = Q[i] / P[i]; if (P[i] < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t); }
      if (t1 <= t0) return; iv = [].concat(...iv.map(([p, q]) => { if (t1 <= p || t0 >= q) return [[p, q]]; const o = []; if (t0 > p) o.push([p, t0]); if (t1 < q) o.push([t1, q]); return o; })); });
    return iv.filter(([p, q]) => q - p > 1e-4).map(([p, q]) => [[a[0] + dx * p, a[1] + dy * p], [a[0] + dx * q, a[1] + dy * q]]); }
  function pgObjDraw(vk, M, items, apres, HsV, holesR, insul) {
    const n0 = items.length; try { pgObjDraw0(vk, M, items, apres, HsV, holesR, insul); } finally {
      // ORDRE D'AFFICHAGE choisi sur l'objet (comme les calques d'AutoCAD) : « premier plan » passe devant tous les autres objets,
      //   « arrière-plan » derrière les autres objets (mais toujours devant le mur où il est posé) ; vide = selon la profondeur
      const OB = pgData().objets || []; items.slice(n0).forEach(it => { const o = it.obj != null ? OB[it.obj] : null; if (!o || !o.ord) return;
        if (o.ord === 'avant') it.z += 0.05; else if (o.ord === 'arriere' && it.z > 1) it.z = 1 + 2e-9 + (it.z - 1) * 1e-3; }); }
  }
  function pgObjDraw0(vk, M, items, apres, HsV, holesR, insul) {
    const parts0 = pgObjAll(M); if (!parts0.length) return;
    const parts = parts0.map(q => { const dz = (HsV || 0) - (q.hg || 0); if (!dz) return q; const r = Object.assign({}, q); ['z0', 'z1'].forEach(c => { if (r[c] != null) r[c] += dz; }); if (r.a) { r.a = [r.a[0], r.a[1], r.a[2] + dz]; r.b = [r.b[0], r.b[1], r.b[2] + dz]; } if (r.mem) r.mem = r.mem.map(m => [m[0], m[1] + dz, m[2], m[3] + dz]); r.dz = dz; return r; });   // hauteurs depuis le sol AU PIED de l'objet
    const k = v => Math.round((+v || 0) * 1000), bx = pgBoxes(M, k), X0 = Math.min(...bx.map(b => b.x)), X1 = Math.max(...bx.map(b => b.x + b.w)), Y0 = Math.min(...bx.map(b => b.y)), Y1 = Math.max(...bx.map(b => b.y + b.d));
    const pr = b => vk === 'avant' ? { u0: b.x, w: b.w, dep: b.y - Y0 } : vk === 'arriere' ? { u0: X1 - b.x - b.w, w: b.w, dep: Y1 - b.y - b.d } : vk === 'pignon-g' ? { u0: Y1 - b.y - b.d, w: b.d, dep: b.x - X0 } : { u0: b.y - Y0, w: b.d, dep: X1 - b.x - b.w };
    const sh = Math.min(...bx.filter(b => !b.indep).map(b => pr(b).u0)), mdep = pr(bx[0]).dep, zOf = dep => 1 + (mdep - dep) / 1e6 + 3e-7;
    const pu = (x, y) => (vk === 'avant' ? x : vk === 'arriere' ? X1 - x : vk === 'pignon-g' ? Y1 - y : y - Y0) - sh, pd = (x, y) => vk === 'avant' ? y - Y0 : vk === 'arriere' ? Y1 - y : vk === 'pignon-g' ? x - X0 : X1 - x;
    const depAx = vk === 'avant' || vk === 'arriere' ? 'y' : 'x', opp = { avant: 'arriere', arriere: 'avant', 'pignon-g': 'pignon-d', 'pignon-d': 'pignon-g' };
    const uMin = Math.min(...bx.map(b => pr(b).u0)) - sh, uMax = Math.max(...bx.map(b => pr(b).u0 + pr(b).w)) - sh, HLR = pgHsFace(M, vk);
    const KNo = pgHsKnee(M, vk, uMax - uMin), gview = (a, b) => (HsV || 0) - pgHsProf(HLR, KNo, (a + b) / 2 - uMin);   // sol de la vue à cet endroit
    // OBJETS DE TOITURE (velux, cheminée, lucarne, pignon en façade) : faces 3D projetées, coupées sous la SILHOUETTE du toit
    //   vue depuis cette façade (ce qui est derrière le faîtage ou sous la pente vue de côté reste caché)
    const RF = PUI.roofFn ? PUI.roofFn(M) : null, rparts = parts.filter(q => q.role === 'p3' && !(q.otype === 'trifen' && q.face !== vk));   // fenêtre triangulaire : plaquée sur son pignon, vue seulement de face
    if (RF && rparts.length) {
      const inv = (u, d) => { const w = u + sh; return vk === 'avant' ? [w, Y0 + d] : vk === 'arriere' ? [X1 - w, Y1 - d] : vk === 'pignon-g' ? [X0 + d, Y1 - w] : [X1 - d, w + Y0]; };
      const zr = (x, y) => RF.z(x / 1000, y / 1000) * 1000, H0 = HsV || 0, tol = 4, BIG = 1e7;
      const area = pl => { let a = 0; for (let i = 0, j = pl.length - 1; i < pl.length; j = i++) a += (pl[j][0] - pl[i][0]) * (pl[j][1] + pl[i][1]); return Math.abs(a) / 2; };
      const segIn = (a, b, Q) => { let t0 = 0, t1 = 1; const cw = area(Q) && (() => { let s = 0; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) s += (Q[j][0] - Q[i][0]) * (Q[j][1] + Q[i][1]); return s > 0; })();
        for (let i = 0; i < Q.length; i++) { const p = Q[i], q = Q[(i + 1) % Q.length], n = cw ? [-(q[1] - p[1]), q[0] - p[0]] : [q[1] - p[1], -(q[0] - p[0])];
          const fa = n[0] * (a[0] - p[0]) + n[1] * (a[1] - p[1]), fb = n[0] * (b[0] - p[0]) + n[1] * (b[1] - p[1]);
          if (fa < 0 && fb < 0) return null; if (fa < 0) t0 = Math.max(t0, fa / (fa - fb)); else if (fb < 0) t1 = Math.min(t1, fa / (fa - fb)); }
        return t1 - t0 > 1e-6 ? [[a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0], [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1]] : null; };
      const LAY = { tuile: 'toit', verre: 'menu', cadre: 'menu', pv: 'menu' }, PAT = { tuile: pgCouv()[0], brique: 'briques', pierre: 'pierre', bardage: 'vert', ardoise: 'horiz', meuliere: 'meuliere', granit: 'pierre', prefa: 'grille' };
      [...new Set(rparts.map(q => q.oi))].forEach(oi => {
        const F = rparts.filter(q => q.oi === oi).map(q => ({ q, P: q.pts.map(p => [pu(p[0], p[1]), p[2] + H0 + (q.d2 && (q.face === vk || q.face === opp[vk]) ? q.d2 : 0)]), d: q.pts.reduce((s, p) => s + pd(p[0], p[1]), 0) / q.pts.length, dmin: Math.min(...q.pts.map(p => pd(p[0], p[1]))) }));
        const all = F.flatMap(f => f.P), ua = Math.min(...all.map(p => p[0])), ub = Math.max(...all.map(p => p[0])), zlo = Math.min(...all.map(p => p[1])); if (ub - ua < 1) return; const ua0 = ua, ub0 = ub;
        const dF = Math.min(...F.map(f => f.dmin)), N = Math.max(8, Math.min(60, Math.ceil((ub - ua) / 60))), S = [];
        for (let i = 0; i <= N; i++) { const u = ua + (ub - ua) * i / N; let m = -BIG; for (let d = 0; d < dF - 2; d += 40) { const z = zr(...inv(u, d)); if (z > m) m = z; } S.push([u, m > -BIG ? m + H0 : -BIG]); }
        const free = S.every(s => s[1] < zlo - tol), strips = []; if (!free) for (let i = 0; i < N; i++) strips.push([[S[i][0], S[i][1] - tol], [S[i + 1][0], S[i + 1][1] - tol], [S[i + 1][0], BIG], [S[i][0], BIG]]);
        const Sat = u => { const t = Math.max(0, Math.min(N, (u - ua) / Math.max(1e-6, ub - ua) * N)), i = Math.min(N - 1, Math.floor(t)); return S[i][1] + (S[i + 1][1] - S[i][1]) * (t - i); };
        const span = (P, u) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < P.length; i++) { const a = P[i], c = P[(i + 1) % P.length]; if ((a[0] - u) * (c[0] - u) > 0) continue; if (Math.abs(c[0] - a[0]) < 1e-6) { lo = Math.min(lo, a[1], c[1]); hi = Math.max(hi, a[1], c[1]); continue; } const z = a[1] + (c[1] - a[1]) * (u - a[0]) / (c[0] - a[0]); lo = Math.min(lo, z); hi = Math.max(hi, z); } return lo <= hi ? [lo, hi] : null; };
        // partie d'une face (convexe) AU-DESSUS de la silhouette : UN polygone par morceau continu + trait de pénétration là où le toit la coupe
        const cut = P => { if (free) return { pieces: [P], pen: [] };
          const xs = P.map(q => q[0]), a = Math.min(...xs), b = Math.max(...xs); if (b - a < 1) return { pieces: [], pen: [] };
          const us = new Set([a + 0.01, b - 0.01]); for (let u = a + 20; u < b; u += 20) us.add(u); S.forEach(q => { if (q[0] > a && q[0] < b) us.add(q[0]); }); xs.forEach(x => { if (x > a + 0.02 && x < b - 0.02) { us.add(x - 0.01); us.add(x + 0.01); } });
          const runs = []; let cur = null; [...us].sort((p2, q2) => p2 - q2).forEach(u => { const sp = span(P, u), sv = Sat(u) - tol; if (sp && sp[1] > Math.max(sp[0], sv) + 0.5) { if (!cur) runs.push(cur = []); cur.push([u, Math.max(sp[0], sv), sp[1], sv > sp[0]]); } else cur = null; });
          const pen = []; runs.forEach(r => { let ln = null; r.forEach(q => { if (q[3]) { if (!ln) pen.push(ln = []); ln.push([q[0], q[1]]); } else ln = null; }); });
          return { pieces: runs.filter(r => r.length >= 2).map(r => r.map(q => [q[0], q[2]]).concat(r.slice().reverse().map(q => [q[0], q[1]]))), pen: pen.filter(l => l.length >= 2) }; };
        F.sort((a, b) => b.d - a.d).forEach((f, n) => {
          const it = { z: 3 + (1e6 - f.d) / 1e9 + n * 1e-9, polys: [], lines: [], hatches: [], obj: oi, olbl: (PUI.OBJ_K || {})[f.q.otype] || 'Objet' }, mat = f.q.mat || 'enduit', lay = LAY[mat] || 'murs', flat = area(f.P) < 2000;
          const C = cut(f.P), pieces = C.pieces; if (!pieces.length) return;
          if (!flat && !f.q.bas && !f.q.holes) pieces.forEach(p => it.polys.push(p));   // porte-à-faux (holes) : pas de masque, ses menuiseries restent vues
          const wIns = f.q.wall && insul && f.q.face === vk;   // après travaux, façade isolée / enduite : le pignon est en enduit
          if (!flat && PAT[mat] && !f.q.win && !wIns) pieces.forEach(p => it.hatches.push({ pts: p.map(q => q.slice()), pat: PAT[mat], lay: mat === 'tuile' ? 'toit' : 'murs', sp: mat === 'tuile' ? pgCouv()[1] : mat === 'brique' ? 75 : 200, holes0: f.q.bas || f.q.holes ? (holesR || []).map(h => [[h.x0, h.y0], [h.x1, h.y0], [h.x1, h.y1], [h.x0, h.y1]]) : null }));
          if (f.q.bas && wIns) return;
          if (!flat) C.pen.forEach(pts => it.lines.push({ pts, lay: 'toit', closed: false, color: null }));
          f.P.forEach((a, i) => { const b = f.P[(i + 1) % f.P.length]; if ((f.q.wall && !f.q.bas && !f.q.win && !f.q.av && i === 0) || (f.q.bas && (i === 0 || i === 2))) return;   // pignon en façade : pas de trait en bas (le mur continue) ; partie basse : seulement ses 2 bords verticaux
            const segs = free ? [[a, b]] : strips.map(Q => segIn(a, b, Q)).filter(Boolean), run = [];
            segs.forEach(sg => { const l = run[run.length - 1]; if (l && Math.hypot(l[l.length - 1][0] - sg[0][0], l[l.length - 1][1] - sg[0][1]) < 1) l.push(sg[1]); else run.push([sg[0], sg[1]]); });
            run.forEach(pts => it.lines.push({ pts: pts.length > 2 ? [pts[0], pts[pts.length - 1]] : pts, lay, closed: false, color: null })); });
          if (f.q.win && !flat && free) { const xs = f.P.map(p => p[0]), ys = f.P.map(p => p[1]), mx = (Math.min(...xs) + Math.max(...xs)) / 2; it.lines.push({ pts: [[mx, Math.min(...ys)], [mx, Math.max(...ys)]], lay: 'menu', closed: false, color: null }); }
          if (f.q.otype === 'velux' && mat === 'verre' && !flat) { const xs = f.P.map(p => p[0]), ys = f.P.map(p => p[1]); it.lines.push({ pts: [[Math.min(...xs), (Math.min(...ys) + Math.max(...ys)) / 2], [Math.max(...xs), (Math.min(...ys) + Math.max(...ys)) / 2]], lay: 'menu', closed: false, color: null }); }
          items.push(it); });
        // gouttières (chien assis) : demi-ronde vue de bout (petit carré) ou de long (bande), seulement si devant la silhouette du toit
        const GT = parts.filter(q => q.role === 'gt3' && q.oi === oi); if (GT.length) { const it = { z: 3.5 + (1e6 - dF) / 1e9, polys: [], lines: [], hatches: [], obj: oi, olbl: (PUI.OBJ_K || {})[GT[0].otype] || 'Objet' };
          GT.forEach(q => { const ua = pu(q.a[0], q.a[1]), ub = pu(q.b[0], q.b[1]), za = q.a[2], zb2 = q.b[2], um = (ua + ub) / 2; if (!free && (za + zb2) / 2 + 60 < Sat(Math.max(ua0, Math.min(ub0, um)))) return;
            const pl = Math.abs(ub - ua) < 60 ? [[um - 60, za - 50], [um + 60, za - 50], [um + 60, za + 50], [um - 60, za + 50]] : [[ua, za - 50], [ub, zb2 - 50], [ub, zb2 + 50], [ua, za + 50]];
            it.lines.push({ pts: pl, lay: 'toit', closed: true, color: null }); it.polys.push(pl); });
          if (it.lines.length) items.push(it); }
      });
    }
    parts.forEach(q => {
      if (q.role === 'p3' || q.role === 'gt3') return;
      if (q.role === 'lib' && q.apres && !apres) return;
      if (q.face === opp[vk] && q.role !== 'gcs') { const p = pr(q); if (p.u0 - sh >= uMin - 1 && p.u0 - sh + p.w <= uMax + 1) return; }   // derrière la maison : caché (sinon un trait au ras du mur resterait visible)
      if (q.role === 'gcs' && q.face === opp[vk]) { const ua = pu(q.a[0], q.a[1]), ub = pu(q.b[0], q.b[1]); if (Math.min(ua, ub) >= uMin - 1 && Math.max(ua, ub) <= uMax + 1) return; }
      const it = { z: 0, polys: [], lines: [], hatches: [], obj: q.oi, olbl: (PUI.OBJ_K || {})[q.otype] || 'Objet' }, Lp = (pts, lay, closed) => it.lines.push({ pts, lay, closed: !!closed, color: null }), rect = (a, b, c, d) => [[a, c], [b, c], [b, d], [a, d]];
      if (q.role === 'gcs') { const ua = pu(q.a[0], q.a[1]), ub = pu(q.b[0], q.b[1]); it.z = zOf(Math.min(pd(q.a[0], q.a[1]), pd(q.b[0], q.b[1]))) + 1e-7;
        const gh = q.gh || 900, st = q.st || 'rampe', lo = t => [ua + (ub - ua) * t, q.a[2] - gh + 100 + (q.b[2] - q.a[2]) * t];   // ligne basse : 10 cm au-dessus du nez des marches
        Lp([[ua, q.a[2]], [ub, q.b[2]]], 'menu'); Lp([[ua, q.dz || 0], [ua, q.a[2]]], 'menu'); Lp([[ub, q.b[2] - gh], [ub, q.b[2]]], 'menu');
        if (st !== 'rampe' && Math.abs(ub - ua) > 150) { Lp([lo(0), lo(1)], 'menu');
          if (st === 'barreaux') { const n = Math.max(1, Math.round(Math.abs(ub - ua) / 110)); for (let i = 1; i < n; i++) { const t = i / n, p = lo(t); Lp([p, [p[0], q.a[2] + (q.b[2] - q.a[2]) * t]], 'menu'); } }
          else { const pl = [lo(0), lo(1), [ub, q.b[2]], [ua, q.a[2]]]; Lp(pl, 'menu', true); if (st === 'plein') it.polys.push(pl); else { const m = [(ua + ub) / 2, (q.a[2] + q.b[2]) / 2 - gh / 2]; Lp([[m[0] - 150, m[1] - 120], [m[0] + 50, m[1] + 160]], 'menu'); } } }
        items.push(it); return; }
      const p = pr(q), u0 = p.u0 - sh, u1 = u0 + p.w; it.z = zOf(p.dep) + (q.role === 'gc' ? 1e-7 : 0);
      if (u1 - u0 < 1) return;
      // ÉLÉMENTS DE FAÇADE vus de face : génoise (rangs de tuiles), corniche (moulures), colombages (bois coupés aux menuiseries)
      if (q.role === 'pierre' && (q.motif === 'colomb' || q.motif === 'genoise' || q.motif === 'corniche') && (q.face === vk || q.face === opp[vk])) {
        const mir = q.face !== vk, X = s => mir ? u1 - s : u0 + s;
        if (q.motif === 'colomb') { const HR = (holesR || []).map(h => [Math.min(h.x0, h.x1) - 20, Math.max(h.x0, h.x1) + 20, Math.min(h.y0, h.y1) - 20, Math.max(h.y0, h.y1) + 20]), w2 = 75;
          (q.mem || []).forEach(m => { const a = [X(m[0]), m[1]], b = [X(m[2]), m[3]], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < 1) return; const nx = -dy / L * w2, ny = dx / L * w2;
            [-1, 1].forEach(sg => pgSegOut([a[0] + sg * nx, a[1] + sg * ny], [b[0] + sg * nx, b[1] + sg * ny], HR).forEach(sm => Lp(sm, 'murs'))); });
          items.push(it); return; }
        const pl = rect(u0, u1, q.z0, q.z1); Lp(pl, 'murs', true); it.polys.push(pl);
        if (q.motif === 'corniche') [0.25, 0.5, 0.72].forEach(t => Lp([[u0, q.z0 + (q.z1 - q.z0) * t], [u1, q.z0 + (q.z1 - q.z0) * t]], 'murs'));
        else { const n = q.rangs || 2, hr = (q.z1 - q.z0) / n, rr = Math.max(25, Math.min(70, hr * 0.38));
          for (let j = 0; j < n; j++) { const zb = q.z1 - (j + 1) * hr; if (j) Lp([[u0, zb + hr], [u1, zb + hr]], 'murs');
            for (let c = u0 + rr + 15 + (j % 2) * (rr + 15); c + rr < u1 - 5; c += 2 * rr + 30) { const arc = []; for (let i = 0; i <= 8; i++) { const an = Math.PI * i / 8; arc.push([c + rr * Math.cos(an), zb + 15 + rr * Math.sin(an)]); } Lp(arc, 'murs'); } } }
        items.push(it); return; }
      if (q.role === 'dp') { pgDpDraw(it, Lp, rect, q, u0, u1, vk, opp, pu); items.push(it); return; }
      if (q.role === 'gc' || q.role === 'bar') { pgRailDraw(it, Lp, rect, u0, u1, q.z0, q.z1, q.role === 'bar' ? q.st || 'barreaux' : q.st || 'barreaux', q.face === vk || q.face === opp[vk]); items.push(it); return; }   // garde-corps / barrière (types)
      if (q.role === 'esc') {   // escalier MASSIF : profil en marches vu de côté, contremarches vues de face
        const h = q.z / q.n, ax = q.up[0], sideOn = ax !== depAx, z0 = q.dz || 0; let poly;
        if (sideOn) { const ub = q.up[1] === '+' ? (ax === 'x' ? pu(q.x, q.y + q.d / 2) : pu(q.x + q.w / 2, q.y)) : (ax === 'x' ? pu(q.x + q.w, q.y + q.d / 2) : pu(q.x + q.w / 2, q.y + q.d)), ut = q.up[1] === '+' ? (ax === 'x' ? pu(q.x + q.w, 0) : pu(0, q.y + q.d)) : (ax === 'x' ? pu(q.x, 0) : pu(0, q.y));
          const s = ut > ub ? 1 : -1, g = Math.abs(ut - ub) / q.n; poly = [[ub, z0]]; for (let i = 1; i <= q.n; i++) poly.push([ub + s * (i - 1) * g, z0 + i * h], [ub + s * i * g, z0 + i * h]); poly.push([ub + s * q.n * g, z0]);
          if (q.plein === false) {   // MARCHES SEULES sur limon : le dessous reste libre (on voit le mur derrière)
            for (let i = 1; i <= q.n; i++) { const a = ub + s * (i - 1) * g, b = ub + s * i * g, tr = [[Math.min(a, b), z0 + i * h - 45], [Math.max(a, b), z0 + i * h - 45], [Math.max(a, b), z0 + i * h], [Math.min(a, b), z0 + i * h]]; Lp(tr, 'murs', true); it.polys.push(tr); }
            const ue = ub + s * q.n * g, zt = z0 + q.n * h, lim = q.lep ? [[ub, z0], [ub, z0 + Math.min(h, 250)], [ue, zt], [ue, zt - q.lep]] : [[ub, z0], [ub, z0 + Math.min(h, 250)], [ue, zt - 45], [ue, zt - 45 - 260]];   // arrive sur une dalle : limon raccordé à SON épaisseur (dessus et dessous alignés)
            Lp(lim, 'murs', true); it.polys.push(lim); poly = null; } }
        else { poly = rect(u0, u1, z0, z0 + q.z); for (let i = 1; i < q.n; i++) Lp([[u0, z0 + i * h], [u1, z0 + i * h]], 'murs');
          if (q.plein === false) { Lp(poly, 'murs', true); [[u0, u0 + 60], [u1 - 60, u1]].forEach(([a, b]) => Lp(rect(a, b, z0, z0 + q.z), 'murs', true)); poly = null; } }   // vu de face : nez de marches + 2 limons, dessous libre
        if (poly) { Lp(poly, 'murs', true); it.polys.push(poly); } else poly = [[u0, z0], [u1, z0]]; if (Math.abs(z0 - gview(u0, u1)) > 20) { const xs = poly.map(t => t[0]); it.lines.push({ pts: [[Math.min(...xs) - 300, z0], [Math.max(...xs) + 300, z0]], lay: 'sol', closed: false, color: null }); } items.push(it); return; }
      const pl = rect(u0, u1, q.z0, q.z1); Lp(pl, q.role === 'lib' ? 'menu' : 'murs', true); it.polys.push(pl);
      if (q.role === 'massif' && Math.abs(q.z0 - gview(u0, u1)) > 20) it.lines.push({ pts: [[u0 - 300, q.z0], [u1 + 300, q.z0]], lay: 'sol', closed: false, color: null });   // sol au pied de l'objet (terrain en pente)
      const faceOn = q.face === vk || q.face === opp[vk];
      if (q.role === 'pierre' && faceOn && q.motif !== 'bandeau') {   // appareillage de pierres : assises de 25 cm, joints décalés (harpe pour une chaîne d'angle)
        const H = 250, ch = q.motif === 'chg' || q.motif === 'chd', left = (q.motif === 'chg') === (q.face === vk);
        for (let y = q.z0 + H, i = 1; y < q.z1 - 20; y += H, i++) Lp([[u0, y], [u1, y]], 'murs');
        for (let y = q.z0, i = 0; y < q.z1 - 20; y += H, i++) { const y2 = Math.min(q.z1, y + H);
          if (ch) { const xj = left ? u0 + (u1 - u0) * (i % 2 ? 0.6 : 1) : u1 - (u1 - u0) * (i % 2 ? 0.6 : 1); if (Math.abs(xj - u0) > 5 && Math.abs(xj - u1) > 5) Lp([[xj, y], [xj, y2]], 'murs'); }
          else for (let x = u0 + (i % 2 ? 200 : 400); x < u1 - 60; x += 400) Lp([[x, y], [x, y2]], 'murs'); } }
      if (q.role === 'lib' && faceOn && q.obj) { const ob = typeof objByToken === 'function' ? objByToken(q.obj) : null, sg = ob ? objSegs(ob).filter(z => z.points && z.points.length >= 2) : [];
        if (sg.length) { let a = 1e18, b = 1e18, c = -1e18, d = -1e18; sg.forEach(z => z.points.forEach(t => { a = Math.min(a, t.x); b = Math.min(b, t.y); c = Math.max(c, t.x); d = Math.max(d, t.y); }));
          const w = u1 - u0, hh = q.z1 - q.z0, sx = w / Math.max(1, c - a), sy = hh / Math.max(1, d - b), mir = q.face !== vk; sg.forEach(z => Lp(z.points.map(t => [mir ? u1 - (t.x - a) * sx : u0 + (t.x - a) * sx, q.z0 + (t.y - b) * sy]), 'menu', z.closed)); } }
      items.push(it);
    });
  }
  // DESCENTE EP sur une élévation (mm) : vue de face = tuyau + colliers tous les 2 m + dauphin (1 m) + naissance évasée sous la gouttière ;
  //   vue de côté = tuyau contre le mur puis COL DE CYGNE jusqu'au bord du débord (gouttière)
  function pgDpDraw(it, Lp, rect, q, u0, u1, vk, opp, pu) {
    const z0 = q.z0, zt = q.z1 - (q.drop || 0), face = q.face === vk || q.face === opp[vk], w = u1 - u0, poly = (pl) => { Lp(pl, 'menu', true); it.polys.push(pl); };
    if (face || !q.deb) {
      const zc = q.z1; poly(rect(u0, u1, z0, zc));   // vue de face : jusqu'au bas de la bande de gouttière Lp([[u0, z0 + 1000], [u1, z0 + 1000]], 'menu');   // dauphin (pied, 1 m)
      for (let z = z0 + 2000; z < zc - 400; z += 2000) poly(rect(u0 - 12, u1 + 12, z - 20, z + 20));   // colliers
      poly([[u0, zc - 140], [u1, zc - 140], [u1 + 30, zc], [u0 - 30, zc]]);   // naissance (cône sous la gouttière)
      return; }
    // vue de côté : le mur est à pu(mur) ; le tuyau à 2 cm devant ; le col de cygne part 45 cm sous la gouttière et rejoint le bord du débord
    const out = { 'y-': [0, -1], 'y+': [0, 1], 'x-': [-1, 0], 'x+': [1, 0] }[q.out] || [0, -1], c = [q.x + q.w / 2, q.y + q.d / 2], sg = Math.sign(pu(c[0] + out[0] * 100, c[1] + out[1] * 100) - pu(c[0], c[1])) || 1;
    const uc = (u0 + u1) / 2, ug = uc + sg * Math.max(0, q.deb - 60), zs = zt - 450, zg = zt - 150, r = w / 2;
    poly(rect(u0, u1, z0, zs)); Lp([[u0, z0 + 1000], [u1, z0 + 1000]], 'menu');
    for (let z = z0 + 2000; z < zs - 300; z += 2000) poly(rect(u0 - 12, u1 + 12, z - 20, z + 20));
    if (Math.abs(ug - uc) > 20) poly([[uc - r, zs], [uc + r, zs], [ug + r, zg], [ug - r, zg]]);
    poly(rect(ug - r, ug + r, zg, zt));
  }
  // DÉBORD DE TOIT PAR FAÇADE (M.Ds = { avant, arriere, 'pignon-g', 'pignon-d' } en m ; vide = le débord commun M.D) -> mm par côté,
  //   ou null si aucun n'est renseigné. 2 pans / monopente seulement (en 4 pans les arêtiers imposent le même débord tout autour).
  function pgDs(M, k) { const S = M.Ds || {}, t = M.toit || '2pans'; if (t !== '2pans' && t !== '1pan') return null;
    if (!['avant', 'arriere', 'pignon-g', 'pignon-d'].some(f => S[f] !== '' && S[f] != null && isFinite(+S[f]))) return null;
    const d0 = Math.max(0, k(M.D)), o = {}; ['avant', 'arriere', 'pignon-g', 'pignon-d'].forEach(f => { o[f] = S[f] !== '' && S[f] != null && isFinite(+S[f]) ? Math.max(0, k(+S[f])) : d0; }); return o; }
  // HAUT DE L'ITE D'UN PIGNON (mm, même repère que Hf) ou null = l'ITE file sous le toit comme avant. Maison 2 pans : pignon SANS
  //   débord (le toit ne couvre pas l'isolant : débord < épaisseur + 5 cm) -> faîtage − 20 cm ; réglage manuel G0.vues[vk].iteHaut (m) prioritaire.
  function pgIteTop(M, vk, k) {
    if ((M.toit || '2pans') !== '2pans' || (PUI.roofOpt && PUI.roofOpt(M).fx !== 0.5)) return null; const gab = M.faitage === 'y' ? ['avant', 'arriere'] : ['pignon-g', 'pignon-d']; if (gab.indexOf(vk) < 0) return null;
    const VO = ((pgData() || {}).vues || {})[vk] || {}, He = k(M.He), Hf = Math.max(He, k(M.Hf)); if (!(Hf > He + 200)) return null;
    if (+VO.iteHaut > 0) return Math.max(He, Math.min(Hf, k(+VO.iteHaut)));
    const Dz = pgDs(M, k), d = Dz ? Dz[vk] : Math.max(0, k(M.D == null ? 0.5 : M.D)), e = Math.max(0, k(M.ite));
    return d < e + 50 ? Hf - 200 : null;
  }
  // hachure de la couverture choisie en ② (tuile mécanique par défaut) : [motif, espacement mm]
  function pgCouv() { const c = (pgData().maison || {}).couv; return ((PUI.COUV_PAT || {})[c]) || ['tuiles', 250]; }
  function pgBoxes(M, k) {
    const G0 = pgData(), He = Math.max(500, k(M.He)), Hf = Math.max(He, k(M.Hf));
    const out = [{ x: 0, y: 0, w: Math.max(500, k(M.L)), d: Math.max(500, k(M.P)), he: He, hf: Hf, toit: M.toit || '2pans', ridge: M.faitage === 'y' ? 'y' : 'x', ite: true, main: true, ro: PUI.roofOpt ? PUI.roofOpt(M, k) : null, Ds: pgDs(M, k), low1: M.toit === '1pan' && PUI.low1 ? PUI.low1(M) : null }];   // monopente : côté BAS choisi (égouts avant / arrière différents)
    ((G0.vol && G0.vol.annexes) || []).forEach((a, ai) => { if (!(+a.w > 0 && +a.d > 0)) return; pgAttach(a, M);
      if (a.step && a.toit === '1pan' && !a.stepOk) { a.toit = 'maison'; a.nature = a.nature === 'extension' ? 'maison' : a.nature; a.nom = a.nom === 'Décroché' ? 'Décroché de la maison' : a.nom; }   // décroché v1.1.165 (appentis) -> toit de la maison
      if (a.step) a.stepOk = true;
      if (a.toit === 'maison') { a.he = M.He; a.hf = M.Hf; }   // décroché : même égout / faîtage que la maison
      const slab = a.nature === 'terrasse' || a.nature === 'perron', he = slab ? Math.max(0, k(a.he)) : Math.max(500, k(a.he || M.He)); out.push({ nature: a.nature || '', indep: !!(PUI.INDEP || {})[a.nature], projet: !!a.projet, sousToit: !!a.sousToit, x: k(a.x), y: k(a.y), w: k(a.w), d: k(a.d), he, hf: slab ? he : Math.max(he, k(a.hf || M.Hf)), toit: slab ? 'plat' : a.toit || '2pans', ridge: a.faitage === 'y' ? 'y' : 'x', ite: a.ite !== false, nom: a.nom, ai, D: a.D != null && a.D !== '' && isFinite(+a.D) ? Math.max(0, k(a.D)) : null, low1: a.toit === '1pan' ? ({ g: 'pignon-g', d: 'pignon-d', av: 'avant', ar: 'arriere' })[a.attach] || null : null });
      const b = out[out.length - 1]; if (b.low1) b.ridge = b.low1.indexOf('pignon') === 0 ? 'y' : 'x'; });   // appentis collé : la pente DESCEND en s'éloignant de la maison
    // TOIT EN L : aile en 2 pans collée côté gouttière de la maison, faîtage perpendiculaire -> son toit est PROLONGÉ dans celui de la maison
    // jusqu'à la ligne de faîtage (b.ext = { s : côté prolongé, len : mm }) ; la noue naît de l'intersection des deux toits (3D) / du pignon de la maison devant (2D)
    const mb = out[0], fxm = (mb.ro && mb.ro.fx > 0 && mb.ro.fx < 1) ? mb.ro.fx : 0.5;
    if (['2pans', '4pans', 'demicroupe', 'mansarde'].includes(mb.toit)) out.slice(1).forEach(b => {
      if (b.toit !== '2pans' || b.indep || b.ridge === mb.ridge || b.hf <= mb.he + 50 || /^(veranda|carport|pergola|terrasse|perron)$/.test(b.nature || '')) return;
      if (mb.ridge === 'x') { const cx = b.x + b.w / 2, ry = mb.y + fxm * mb.d; if (cx < mb.x || cx > mb.x + mb.w) return;
        if (Math.abs(b.y + b.d - mb.y) < 30) b.ext = { s: 'arriere', len: Math.round(ry - mb.y) }; else if (Math.abs(b.y - mb.y - mb.d) < 30) b.ext = { s: 'avant', len: Math.round(mb.y + mb.d - ry) }; }
      else { const cy = b.y + b.d / 2, rx = mb.x + fxm * mb.w; if (cy < mb.y || cy > mb.y + mb.d) return;
        if (Math.abs(b.x + b.w - mb.x) < 30) b.ext = { s: 'pignon-d', len: Math.round(rx - mb.x) }; else if (Math.abs(b.x - mb.x - mb.w) < 30) b.ext = { s: 'pignon-g', len: Math.round(mb.x + mb.w - rx) }; } });
    return out;
  }
  // ---- outils de « traits cachés » ----
  function pgInside(q, poly) {   // strictement dedans (un trait SUR le bord reste visible)
    let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if (((a[1] > q[1]) !== (b[1] > q[1])) && (q[0] < (b[0] - a[0]) * (q[1] - a[1]) / (b[1] - a[1]) + a[0])) c = !c; }
    if (!c) return false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[j], b = poly[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1; let t = ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2; t = Math.max(0, Math.min(1, t)); if (Math.hypot(q[0] - (a[0] + t * dx), q[1] - (a[1] + t * dy)) < 2) return false; }
    return true;
  }
  function pgClip(pts, closed, polys) {   // morceaux VISIBLES d'une polyligne (hors des polygones de devant)
    const P = closed ? pts.concat([pts[0]]) : pts, out = []; let cur = null;
    if (!polys.length) return [P];
    const push = (a, b) => { if (cur && Math.hypot(cur[cur.length - 1][0] - a[0], cur[cur.length - 1][1] - a[1]) < 0.5) cur.push(b); else { cur = [a, b]; out.push(cur); } };
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i], ts = [0, 1];
      polys.forEach(pl => { for (let m = 0, n = pl.length - 1; m < pl.length; n = m++) { const c = pl[n], d = pl[m], rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1], den = rx * sy - ry * sx; if (Math.abs(den) < 1e-9) continue; const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den; if (t > 1e-6 && t < 1 - 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) ts.push(t); } });
      ts.sort((x, y) => x - y);
      for (let j = 1; j < ts.length; j++) {
        const t0 = ts[j - 1], t1 = ts[j]; if (t1 - t0 < 1e-6) continue;
        const pa = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0], pb = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1], mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2];
        if (!polys.some(pl => pgInside(mid, pl))) push(pa, pb); else cur = null;
      }
    }
    // contour fermé : le dernier morceau rejoint le premier (même point) -> un seul trait
    if (closed && out.length > 1) { const f = out[0], l = out[out.length - 1], e = l[l.length - 1]; if (Math.hypot(e[0] - f[0][0], e[1] - f[0][1]) < 0.5) { out[0] = l.concat(f.slice(1)); out.pop(); } }
    return out.filter(q => q.length >= 2);
  }
  // TROUS d'une hachure SANS recouvrement : le remplissage est pair / impair, deux trous qui se chevauchent re-hachureraient
  //   la zone commune (tuiles visibles à travers un chien assis…). Chaque nouveau trou convexe est retaillé hors des précédents.
  function pgHoleUnion(list) {
    const ar = P => { let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += (P[j][0] - P[i][0]) * (P[j][1] + P[i][1]); return a / 2; };
    const convex = P => { let sg = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], c = P[(i + 2) % P.length], cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (Math.abs(cr) < 1e-6) continue; const s2 = Math.sign(cr); if (sg && s2 !== sg) return false; sg = s2; } return true; };
    const half = (P, a, b, keepLeft) => { const out = [], f = p => ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) * (keepLeft ? 1 : -1);
      for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], fp = f(p), fq = f(q); if (fp >= 0) out.push(p); if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } }
      return out; };
    // v1.1.175 : boîtes englobantes + sortie anticipée (deux cheminées faisaient exploser le nombre de morceaux -> page gelée)
    const bb = P => { let a = 1e18, b = 1e18, c = -1e18, d = -1e18; P.forEach(q => { if (q[0] < a) a = q[0]; if (q[0] > c) c = q[0]; if (q[1] < b) b = q[1]; if (q[1] > d) d = q[1]; }); return [a, b, c, d]; };
    const meet = (u, v) => u[0] < v[2] - 0.5 && v[0] < u[2] - 0.5 && u[1] < v[3] - 0.5 && v[1] < u[3] - 0.5;
    const diff = (A, B, bA, bB) => { if (!meet(bA, bB) || !convex(B)) return [A]; const ccw = ar(B) > 0, res = []; let rest = A;   // ar > 0 : sens trigo (y vers le haut)
      for (let i = 0; i < B.length && rest.length >= 3; i++) { const a = B[i], b = B[(i + 1) % B.length], inL = ccw;
        const o = half(rest, a, b, !inL); if (o.length >= 3 && Math.abs(ar(o)) > 1) res.push(o); rest = half(rest, a, b, inL); if (Math.abs(ar(rest)) < 1) break; }
      return res; };
    // points en double / alignés retirés (le profil du toit est échantillonné tous les 1-2 cm : des dizaines de sommets alignés par trou)
    const simp = P => { let Q = P.filter((q, i) => { const r = P[(i + P.length - 1) % P.length]; return Math.hypot(q[0] - r[0], q[1] - r[1]) > 0.5; }), ch = true;
      while (ch && Q.length > 3) { ch = false; for (let i = 0; i < Q.length && Q.length > 3; i++) { const a = Q[(i + Q.length - 1) % Q.length], b = Q[i], c = Q[(i + 1) % Q.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
        if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / L < 0.3) { Q.splice(i, 1); i--; ch = true; } } } return Q; };
    const H = [], HB = []; let budget = 4000;
    list.forEach(P0 => { const P = P0 && P0.length >= 3 ? simp(P0) : P0; if (!P || P.length < 3 || Math.abs(ar(P)) < 1) return; let parts = [P];
      H.forEach((h, k) => { if (!parts.length || budget <= 0) return; const np = []; parts.forEach(q => { const r = budget > 0 ? diff(q, h, bb(q), HB[k]) : [q]; budget -= r.length + 1; r.forEach(x => np.push(x)); }); parts = np; });
      parts.forEach(q => { H.push(q); HB.push(bb(q)); }); });
    return H;
  }
  function pgClipConvex(subject, clip) {   // Sutherland–Hodgman : partie de « subject » DANS « clip » (convexe)
    let A2 = 0; for (let i = 0, j = clip.length - 1; i < clip.length; j = i++) A2 += (clip[j][0] - clip[i][0]) * (clip[j][1] + clip[i][1]);
    const ccw = A2 > 0, side = (a, b, p) => { const v = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); return ccw ? v >= 0 : v <= 0; };
    let out = subject.slice();
    for (let i = 0; i < clip.length && out.length; i++) {
      const a = clip[i], b = clip[(i + 1) % clip.length], inp = out; out = [];
      for (let j = 0; j < inp.length; j++) {
        const p = inp[j], q = inp[(j + 1) % inp.length], pin = side(a, b, p), qin = side(a, b, q);
        const X = () => { const r = [q[0] - p[0], q[1] - p[1]], s2 = [b[0] - a[0], b[1] - a[1]], den = r[0] * s2[1] - r[1] * s2[0]; if (Math.abs(den) < 1e-9) return q; const t = ((a[0] - p[0]) * s2[1] - (a[1] - p[1]) * s2[0]) / den; return [p[0] + t * r[0], p[1] + t * r[1]]; };
        if (pin && qin) out.push(q); else if (pin && !qin) out.push(X()); else if (!pin && qin) { out.push(X()); out.push(q); }
      }
    }
    return out;
  }
  // Où poser les vues : le tableau « DPC04 - PLANS FACADES » de l'Objet (base QLYGO). Colonnes repérées par
  // leurs TITRES (« FACADE AVANT », « FACADE ARRIERE », « PIGNON GAUCHE », « PIGNON DROIT » : le plus proche du
  // titre DPC04), bornées par les traits verticaux du tableau ; 2 rangées (AVANT en haut, APRÈS en bas) ;
  // sol = trait horizontal le plus bas dans le milieu de la rangée (sinon le milieu). PAS dans les cases de page.
  const PG_LABEL = { avant: /FA[CÇ]ADE\s+AVANT/i, arriere: /FA[CÇ]ADE\s+ARRI[EÈ]RE/i, 'pignon-g': /PIGNON\s+GAUCHE/i, 'pignon-d': /PIGNON\s+DROIT/i };
  function pgBoard() {
    const title = scene.entities.find(e => e.type === 'text' && /DPC?\s*0?4/i.test(e.text || '') && /FA[CÇ]ADE/i.test(e.text || ''));
    if (!title) return null;
    const tp = title.points[0], segs = [];
    for (const e of scene.entities) { if (e.type !== 'polyline' || e.pg || e.mepTarget || e._lib || e.lnk) continue; const p = e.points; for (let i = 1; i < p.length; i++) segs.push([p[i - 1], p[i]]); if (e.closed && p.length > 2) segs.push([p[p.length - 1], p[0]]); }
    const H = segs.filter(s2 => Math.abs(s2[0].y - s2[1].y) < 2).map(s2 => ({ y: s2[0].y, x0: Math.min(s2[0].x, s2[1].x), x1: Math.max(s2[0].x, s2[1].x) }));
    const Vt = segs.filter(s2 => Math.abs(s2[0].x - s2[1].x) < 2).map(s2 => ({ x: s2[0].x, y0: Math.min(s2[0].y, s2[1].y), y1: Math.max(s2[0].y, s2[1].y) }));
    const out = {};
    for (const [vk] of PG_VIEWS) {
      let best = null, bd = Infinity;
      for (const e of scene.entities) { if (e.type !== 'text' || e.lnk || !PG_LABEL[vk].test(e.text || '')) continue; const q = e.points[0]; if (q.y > tp.y + 1 || q.y < tp.y - 80000 || q.x < tp.x - 3000) continue; const d = Math.hypot(q.x - tp.x, q.y - tp.y); if (d < bd) { bd = d; best = e; } }   // sous le titre DPC04 et à sa droite (pas le tableau voisin)
      if (!best) continue;
      const lb = R._bbox(best), ly = (lb[1] + lb[3]) / 2, lx = (lb[0] + lb[2]) / 2;
      // colonne : traits verticaux qui descendent sous le titre de colonne, le plus proche à gauche / à droite
      const vs = Vt.filter(v => v.y1 >= ly - 1 && v.y0 < ly - 20000);
      const left = vs.filter(v => v.x <= lx).sort((a, b) => b.x - a.x)[0], right = vs.filter(v => v.x >= lx).sort((a, b) => a.x - b.x)[0];
      if (!left || !right || right.x - left.x < 3000) continue;
      const cx = (left.x + right.x) / 2, yBot = Math.max(left.y0, right.y0);
      // traits horizontaux qui traversent la colonne, sous le titre
      const hs = H.filter(h => h.x0 <= left.x + 50 && h.x1 >= right.x - 50 && h.y < ly && h.y >= yBot - 1).map(h => h.y).sort((a, b) => b - a);   // traits qui traversent TOUTE la colonne
      if (hs.length < 2) continue;
      const top = hs[0];   // bas du bandeau de titres
      // séparation AVANT / APRÈS : le trait le plus proche du milieu de la colonne
      const mid = (top + yBot) / 2, sep = hs.filter(y => y < top - 1 && y > yBot + 1).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];
      const rows = sep ? [[sep, top], [yBot, sep]] : [[mid, top], [yBot, mid]];
      out[vk] = rows.map(([y0, y1]) => { const hgt = y1 - y0, inside = hs.filter(y => y > y0 + 0.2 * hgt && y < y1 - 0.2 * hgt); return { cx, gy: inside.length ? Math.min(...inside) : (y0 + y1) / 2, ground: inside.length > 0, w: right.x - left.x }; });
    }
    return Object.keys(out).length ? out : null;
  }
  // Ligne des menuiseries (M.hm, m depuis le niveau 0) : toutes les fenêtres viennent se poser DESSOUS (même hauteur de
  // linteau) ; une allège réglée à la main (tableau, Maj + glisser) libère la fenêtre (m.allLibre). Par défaut : la
  // hauteur de la porte d'entrée, sinon d'une porte-fenêtre, sinon le haut le plus courant des fenêtres, sinon 2,15 m.
  const pgR1 = v => Math.round(Math.round((+v || 0) * 1000) / 100) / 10;   // au dixième (1,35 -> 1,40 ; 1,34 -> 1,30)
  function pgHmDefault(G0) {
    const all = []; PG_VIEWS.forEach(([vk]) => ((G0.vues[vk] || {}).menus || []).forEach(m => { if (m && +m.h > 0) all.push(m); }));
    const mx = t => { const h = all.filter(m => m.type === t).map(m => +m.h); return h.length ? Math.max(...h) : null; };
    const tops = all.filter(m => m.type === 'fenetre').map(m => Math.round(((+m.all || 0) + +m.h) * 100) / 100).sort((a, b) => a - b);
    return pgR1(mx('porte') || mx('pf') || (tops.length ? tops[Math.floor(tops.length / 2)] : 2.2));
  }
  function pgHmEnsure(G0) {
    const M = G0.maison; if (M.hm != null && M.hm !== '') return +M.hm || 0;
    M.hm = pgHmDefault(G0);   // ancien fichier : les fenêtres dont le haut n'est pas sur la ligne gardent leur allège
    PG_VIEWS.forEach(([vk]) => ((G0.vues[vk] || {}).menus || []).forEach(m => { if (m && m.type === 'fenetre' && Math.abs((+m.all || 0) + (+m.h || 0) - M.hm) > 0.03) m.allLibre = true; }));
    return +M.hm || 0;
  }
  // lignes des menuiseries par NIVEAU : [RDC, étage 1, …] en m depuis le niveau 0 (étage n = ligne n-1 + hauteur ajoutée)
  function pgHmLines(M, hm) { const L = [hm]; (Array.isArray(M.etages) ? M.etages : []).forEach(d => L.push(Math.round((L[L.length - 1] + Math.max(0.5, +d || 0)) * 100) / 100)); return hm > 0 ? L : []; }
  function pgAideLayer() {
    const nm = 'AIDE - LIGNE DES MENUISERIES', had = scene.layers.some(l => l.name === nm), id = ensureLayer(nm, '#ffffff'), l = layerById(id);
    if (!had && l) l.noPrint = true; return id;
  }
  // SURFACES D'ITE / D3 (après travaux) : pour chaque face de chaque volume isolé, aire du mur au-dessus du rail de
  // départ, moins ce que cache un volume plus en avant, moins les menuiseries. Intégration en bandes verticales de 5 mm
  // sur le dessin même (pignons, soubassement, sous-sol apparent compris). Retours = jambages + linteau des baies (ml).
  function pgSurfaces(vk, V, M, items, faces, holes, Hs) {
    const k = v => Math.round((+v || 0) * 1000), rail = Math.max(0, k(M.rail)), STEP = 5, out = [], G0 = pgData(), VO = G0.vues[vk] || {}, rdc = VO.iteBas !== 'sol' && Hs > 0, sbD3 = rdc && VO.sbFin === 'd3'; const capT = pgIteTop(M, vk, k);   // pignon sans débord : pas d'ITE au-dessus du faîtage − 20 cm
    const spans = (pl, x) => { const ys = []; for (let i = 0, j = pl.length - 1; i < pl.length; j = i++) { const a = pl[j], b = pl[i]; if ((a[0] <= x) !== (b[0] <= x)) ys.push(a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])); } ys.sort((p, q) => p - q); const o = []; for (let i = 0; i + 1 < ys.length; i += 2) o.push([ys[i], ys[i + 1]]); return o; };
    const union = iv => { iv.sort((a, b) => a[0] - b[0]); const o = []; iv.forEach(q => { const l = o[o.length - 1]; if (l && q[0] <= l[1]) l[1] = Math.max(l[1], q[1]); else o.push(q.slice()); }); return o; };
    const minus = (iv, cut) => { let o = iv; cut.forEach(c => { const n = []; o.forEach(q => { if (c[1] <= q[0] || c[0] >= q[1]) { n.push(q); return; } if (c[0] > q[0]) n.push([q[0], c[0]]); if (c[1] < q[1]) n.push([c[1], q[1]]); }); o = n; }); return o; };
    const len = iv => iv.reduce((t, q) => t + Math.max(0, q[1] - q[0]), 0);
    const inter = (iv, a, b) => iv.map(q => [Math.max(q[0], a), Math.min(q[1], b)]).filter(q => q[1] > q[0]);
    if (sbD3) faces.forEach(f => { if (f.b.indep) return;   // enduit D3 du soubassement (ITE au niveau du RDC)
      const walls = f.it.lines.filter(ln => ln.lay === 'murs' && ln.closed && ln._occl).map(ln => ln.pts), front = items.filter(o => o.z > f.it.z).reduce((a, o) => a.concat(o.polys), []); let brut = 0, net = 0; const used = new Set();
      for (let x = f.u0 + STEP / 2; x < f.u1; x += STEP) { let iv = inter(union([].concat(...walls.map(pl => spans(pl, x)))), -1e9, Hs); iv = minus(iv, union([].concat(...front.map(pl => spans(pl, x))))); brut += len(iv) * STEP;
        const hs = holes.filter(h => x > h.x0 && x < h.x1 && h.y0 < Hs); hs.forEach(h => used.add(h)); net += len(minus(iv, hs.map(h => [h.y0, h.y1]))) * STEP; }
      if (brut > 1e5) { const nom = f.b.main ? 'Maison' : ((((G0.vol || {}).annexes || [])[f.b.ai] || {}).nom || 'Volume ' + (f.b.ai + 2)); out.push({ vol: nom.replace(/\s*\(.*$/, '') + ' — soubassement', fin: 'd3', brut: Math.round(brut / 1e4) / 100, ouv: Math.round((brut - net) / 1e4) / 100, net: Math.round(net / 1e4) / 100, ret: 0, nb: used.size }); } });
    faces.forEach(f => {
      const F = pgFin(V, f.b); if (F !== 'ite' && F !== 'd3') return;
      const walls = f.it.lines.filter(ln => ln.lay === 'murs' && ln.closed && ln._occl).map(ln => ln.pts);
      const front = items.filter(o => o.z > f.it.z).reduce((a, o) => a.concat(o.polys), []);
      let brut = 0, net = 0, ret = 0; const used = new Set();
      for (let x = f.u0 + STEP / 2; x < f.u1; x += STEP) {
        const U0 = union([].concat(...walls.map(pl => spans(pl, x)))), lo = U0.length ? Math.min(...U0.map(q => q[0])) : 0; let iv = minus(U0, [[-1e9, Math.max(rail, lo + rail, rdc ? Hs : 0)]]);   // ITE au niveau du RDC : rien sous le haut du soubassement   // terrain en pente : départ au rail au-dessus du sol LOCAL
        iv = minus(iv, union([].concat(...front.map(pl => spans(pl, x))))); if (capT != null && f.b.main && F === 'ite') iv = minus(iv, [[capT, 1e9]]); const g = len(iv); brut += g * STEP;
        const hs = holes.filter(h => x > h.x0 && x < h.x1); hs.forEach(h => used.add(h));
        net += len(minus(iv, hs.map(h => [h.y0, h.y1]))) * STEP;
      }
      used.forEach(h => { const y0 = Math.max(h.y0, rail, rdc ? Hs : 0); if (h.y1 > y0) ret += 2 * (h.y1 - y0) + (h.x1 - h.x0); });
      const nom = f.b.main ? 'Maison' : ((((G0.vol || {}).annexes || [])[f.b.ai] || {}).nom || 'Volume ' + (f.b.ai + 2));
      out.push({ vol: nom.replace(/\s*\(.*$/, ''), fin: F, brut: Math.round(brut / 1e4) / 100, ouv: Math.round((brut - net) / 1e4) / 100, net: Math.round(net / 1e4) / 100, ret: Math.round(ret / 10) / 100, nb: used.size });
    });
    return out;
  }
  // ---- EMPRISE AU SOL AUTOMATIQUE (Création de plans) ----
  // AVANT = contour de la maison du ① Plan masse validé (zones découpées comprises : garage…) ; APRÈS = ce contour élargi, trait par
  // trait, de l'épaisseur de SA finition (ITE ou enduit D3, rien = 0) + les volumes « en projet » (extension, carport…). Sans plan masse
  // validé : les volumes de ② (rectangles) et les finitions de chaque vue. Écrit dans scene.emprise (encadré « Emprise au sol » des
  // pages, champs empAvant / empApres / empCreee) et dans G0.emp (affiché dans Création de plans).
  function pgPolyArea(P) { let s = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) s += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return Math.abs(s / 2); }
  function pgOuter(P, d) {   // contour décalé vers l'extérieur de d[i] (mm) sur chaque trait ; marche entre 2 traits alignés d'épaisseurs différentes
    const n = P.length, N = PUI.pmNorms(P), out = [], off = (i, j) => [P[j][0] + N[i][0] * d[i], P[j][1] + N[i][1] * d[i]];
    for (let j = 0; j < n; j++) { const i = (j - 1 + n) % n, a = P[i], b = P[j], c = P[(j + 1) % n], u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]], den = u[0] * v[1] - u[1] * v[0];
      if (Math.abs(den) < 1e-6 * Math.hypot(...u) * Math.hypot(...v)) { out.push(off(i, j)); if (Math.abs(d[i] - d[j]) > 0.5) out.push(off(j, j)); continue; }
      const p = off(i, i), q = off(j, j), t = ((q[0] - p[0]) * v[1] - (q[1] - p[1]) * v[0]) / den; out.push([p[0] + u[0] * t, p[1] + u[1] * t]); }
    return out;
  }
  function pgEmpCalc(G0) {
    const M = G0.maison || {}, k = v => Math.round((+v || 0) * 1000), eI = Math.max(0, k(M.ite)), eD = Math.max(0, k(M.d3 == null ? 0.01 : M.d3)), th = f => f === 'ite' ? eI : f === 'd3' ? eD : 0;
    const NOEMP = { terrasse: 1, perron: 1, pergola: 1 };   // pas de toit : hors emprise
    const projet = (G0.vol && G0.vol.annexes || []).filter(a => a && a.projet && !a.zone && !NOEMP[a.nature] && +a.w > 0 && +a.d > 0), aP = projet.reduce((t, a) => t + (+a.w) * (+a.d), 0);
    const pm = G0.pm;
    if (pm && pm.ok && pm.poly && pm.poly.length >= 3) {
      const VV = PUI.pmVirt ? PUI.pmVirt(pm) : { P: pm.poly, fins: pm.edges.map(e => (e || {}).fin || 'non') }, P = VV.P, d = VV.fins.map(th), O = pgOuter(P, d);
      const av = pgPolyArea(P) / 1e6, ap = pgPolyArea(O) / 1e6 + aP, cp = Q => Q.map(q => ({ x: Math.round(q[0]), y: Math.round(q[1]) }));
      return { src: 'pm', avant: Math.round(av * 100) / 100, apres: Math.round(ap * 100) / 100, iso: Math.round((pgPolyArea(O) / 1e6 - av) * 100) / 100, proj: Math.round(aP * 100) / 100, polysAvant: [cp(P)], polysApres: [cp(O)] };
    }
    // sans plan masse validé : volumes de ② (corps principal + annexes existantes), finition de chaque vue sur le corps principal
    const boxes = pgBoxes(M, k).filter(b => !b.projet && !NOEMP[b.nature]); if (!boxes.length) return null;
    const av = boxes.reduce((t, b) => t + b.w * b.d, 0) / 1e6, mb = boxes[0], fin = vk => th(pgFin(pgEff(vk), mb));
    const wA = mb.w + fin('pignon-g') + fin('pignon-d'), dA = mb.d + fin('avant') + fin('arriere'), iso = (wA * dA - mb.w * mb.d) / 1e6;
    return { src: 'vol', avant: Math.round(av * 100) / 100, apres: Math.round((av + iso + aP) * 100) / 100, iso: Math.round(iso * 100) / 100, proj: Math.round(aP * 100) / 100 };
  }
  function pgEmpAuto(G0) {
    const r = pgEmpCalc(G0); if (!r) return null; r.iso = Math.round((r.apres - r.avant - r.proj) * 100) / 100; G0.emp = { avant: r.avant, apres: r.apres, iso: r.iso, proj: r.proj, src: r.src };
    const em0 = scene.emprise || {};
    if (em0.auto && em0.avant === r.avant && em0.apres === r.apres) return r;   // rien de neuf
    const em = { avant: r.avant, apres: r.apres, polysAvant: r.polysAvant || [], polysApres: r.polysApres || [], auto: true, at: Date.now() };
    scene.emprise = em; const f2 = x => (Math.round(x * 100) / 100).toFixed(2);
    pages.forEach(pg => { if (!pg.template) return; pg.layoutData = pg.layoutData || {}; pg.layoutData.empAvant = f2(em.avant); pg.layoutData.empApres = f2(em.apres); pg.layoutData.empCreee = f2(em.apres - em.avant); });
    dirtySinceSave = true; return r;
  }
  async function pgGenerate(withHistory) {
    pgSpace();
    await ensureLibData();
    const G0 = pgData(), M = G0.maison;
    try { pgEmpAuto(G0); } catch (e) { }   // EMPRISE AU SOL recalculée à chaque changement (avant / après travaux)
    const black = (name) => { const id = ensureLayer(name, '#000000'), l = layerById(id); if (l && /^#e8ebf2$/i.test(l.color)) l.color = '#000000'; return id; };   // traits NOIRS
    const lay = { sol: black('FAÇADE - sol'), murs: black('FAÇADE - murs'), toit: black('FAÇADE - toit'), ite: ensureLayer('X - ISOLANT', '#1b5cff'), d3: ensureLayer('X - D3', '#00ff3f'), vois: ensureLayer('FAÇADE - bâtiment voisin', '#8c929c') };
    lay.aide = pgAideLayer();   // ligne des menuiseries : trait d'aide BLANC, non imprimé
    const hm = pgR1(pgHmEnsure(G0)), HL = pgHmLines(M, hm);
    const dimLay = (scene.layers.find(l => /^(cotation|c[oô]tes?)$/i.test(l.name)) || {}).id || ensureLayer('Cotation', '#ff0000');
    const libLay = ensureLayer('MENUISERIE-BIB', '#cfd6e4');
    try { let g = layerGroups().find(x => x.name === 'FAÇADES'); if (!g) { g = { id: 'grp-fac', name: 'FAÇADES' }; layerGroups().push(g); } [lay.sol, lay.murs, lay.toit].forEach(id => { const l = layerById(id); if (l) l.group = g.id; }); } catch (e) { }
    if (withHistory) pushHistory();
    scene.entities = scene.entities.filter(e => !e.pg);
    let fb = null; const fallback = () => { if (fb) return fb; let a = 1e18, b = 1e18, c = -1e18; scene.entities.filter(e => !e._lib).forEach(e => { const q = R._bbox(e); if (q[0] < -1e16) return; a = Math.min(a, q[0]); b = Math.min(b, q[1]); c = Math.max(c, q[2]); }); fb = c > -1e17 ? { x: c + 20000, y: b } : { x: 0, y: 0 }; return fb; };
    const out = [], miss = [], board = pgBoard(); pgRails = []; pgOrigins = {}; pg3dMenus = []; pg3dObjs = [];
    if (PUI.partsSyncAll) PUI.partsSyncAll(G0);   // parties de façade en pignon -> pignons en façade pilotés
    if (PUI.stairsFollow) PUI.stairsFollow(G0.objets); if (PUI.barsFollow) PUI.barsFollow(G0.objets);   // escaliers (« Arrive sur ») et barrières posées dessus : suivent leur palier / balcon
    PG_VIEWS.forEach(([vk], vi) => {
      const V = pgEff(vk), VO = G0.vues[vk] || (G0.vues[vk] = { ite: false, menus: [], ext: [] });
      [0, 1].forEach(win => {
        const apres = win === 1, { items, main, W, m0, xmin, xmax, dimL, dimR, Hs, faces, tn, kn, gp } = pgView(vk, M, V, apres);
        // menuiseries de la bibliothèque, posées dans le volume le plus en AVANT à leur endroit (garage, maison…) :
        // donc cachées par un volume encore plus en avant. Position = depuis le bord GAUCHE de toute la façade.
        const ms = (VO.menus || []).filter(m => m && m.w > 0 && m.h > 0), auto = ms.filter(m => m.x === '' || m.x == null || isNaN(parseFloat(m.x)));
        const SSv = pgSS(M), ssR = SSv && SSv.f[vk] ? pgSSRange(SSv, vk, m0, W) : null, autoS = SSv ? auto.filter(m => +m.niv < 0) : [], autoM = auto.filter(m => autoS.indexOf(m) < 0); let aiS = 0;   // menuiseries du sous-sol : réparties dans SA partie visible
        let ai = 0; const holesR = [], appR = [];   // menuiseries posées (mm, repère de la vue) : retirées des surfaces d'ITE / D3
        const encW = E => E === 'brique' ? 220 : E === 'pierre' ? 180 : E ? 150 : 0;
        const finAt = cx => { const hf = faces.filter(f => cx >= f.u0 - 1 && cx <= f.u1 + 1).sort((a, b) => a.dep - b.dep)[0]; return hf ? pgFin(V, hf.b) : ''; };
        // ENCADREMENT d'une baie (VO.enc : pierre harpée, brique, enduit lisse) : jambages + linteau, caché après ITE / D3 ; la zone n'est pas hachurée
        const pgEncad = (host, x0, x1, yb, yt, cx, rnd) => { const E = VO.enc; if (!E || (apres && finAt(cx))) return;
          const J = encW(E), T = E === 'enduit' ? 160 : 220, Lw = (pts, closed) => host.lines.push({ pts, lay: 'murs', closed: !!closed, color: null });
          if (rnd) { const c = [(x0 + x1) / 2, (yb + yt) / 2], r0 = (x1 - x0) / 2, r1 = r0 + J * 0.8, n = 48, ring = r => { const P = []; for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI; P.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]); } return P; };
            Lw(ring(r1), true); if (E !== 'enduit') for (let i = 0; i < (E === 'brique' ? 16 : 8); i++) { const a = (i + 0.5) / (E === 'brique' ? 16 : 8) * 2 * Math.PI; Lw([[c[0] + r0 * Math.cos(a), c[1] + r0 * Math.sin(a)], [c[0] + r1 * Math.cos(a), c[1] + r1 * Math.sin(a)]]); }
            appR.push({ x0: c[0] - r1, x1: c[0] + r1, y0: c[1] - r1, y1: c[1] + r1, poly: ring(r1) }); return; }
          if (E === 'enduit') Lw([[x0 - J, yb], [x0 - J, yt + T], [x1 + J, yt + T], [x1 + J, yb]]);
          else { const ch = E === 'brique' ? 75 : 250, nC = Math.max(1, Math.round((yt - yb) / ch)), h = (yt - yb) / nC;   // assises des jambages, en harpe (une longue, une courte)
            for (let k = 0; k < nC; k++) { const w = k % 2 ? J * (E === 'brique' ? 0.5 : 0.62) : J, y0 = yb + k * h; Lw([[x0 - w, y0], [x0, y0], [x0, y0 + h], [x0 - w, y0 + h]], true); Lw([[x1, y0], [x1 + w, y0], [x1 + w, y0 + h], [x1, y0 + h]], true); }
            Lw([[x0 - J, yt], [x1 + J, yt], [x1 + J, yt + T], [x0 - J, yt + T]], true);   // linteau
            if (E === 'brique') for (let x = x0 - J + 70; x < x1 + J - 30; x += 70) Lw([[x, yt], [x, yt + T]]);   // briques posées debout (en « soldat »)
            else { const w = x1 - x0 + 2 * J; [0.36, 0.64].forEach(f => { const xa = x0 - J + w * f, d = (f - 0.5) * 80; Lw([[xa - d, yt], [xa + d, yt + T]]); }); } }   // 3 claveaux
          appR.push({ x0: x0 - J, x1: x1 + J, y0: yb, y1: yt + T }); };
        // ŒIL-DE-BŒUF : baie ronde (w = diamètre) : dormant, petits bois en croix, encadrement en couronne
        const pgOeil = m => { const D = Math.max(200, Math.round((+m.w || 0.6) * 1000)), SSm = +m.niv < 0 ? pgSS(M) : null, base = SSm ? -SSm.h : Hs;   // allège depuis le RDC (comme une fenêtre réglée à la main)
          const cx = autoS.indexOf(m) >= 0 && ssR ? ssR[0] + (ssR[1] - ssR[0]) * (++aiS) / (autoS.length + 1) : (autoM.indexOf(m) >= 0) ? m0 + W * (++ai) / (autoM.length + 1) : (parseFloat(m.x) * 1000 + D / 2);
          const host = (faces.filter(f => cx >= f.u0 - 1 && cx <= f.u1 + 1).sort((a, b) => a.dep - b.dep)[0] || {}).it || main, top = base + (+m.all || 0) * 1000 + D, cy = top - D / 2, gid = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          const pgm = { v: vk, i: (VO.menus || []).indexOf(m), left: cx - D / 2, all: +m.all || 0, hs: SSm ? 0 : Hs, lbl: m.ref || ('M' + ((VO.menus || []).indexOf(m) + 1)) };
          const ring = r => { const P = []; for (let i = 0; i < 48; i++) { const a = i / 48 * 2 * Math.PI; P.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return P; }, ri = D / 2 - Math.min(70, D * 0.12);
          [[ring(D / 2), true], [ring(ri), true], [[[cx - ri, cy], [cx + ri, cy]], false], [[[cx, cy - ri], [cx, cy + ri]], false]].forEach(([pts, cl], k2) => host.lines.push({ pts, lay: 'menu', closed: cl, color: null, menu: { gid: gid + win, sig: 'oeil', vol: 'vierge', k: k2, pgm } }));
          holesR.push({ x0: cx - D / 2, x1: cx + D / 2, y0: top - D, y1: top, ref: pgm.lbl, poly: ring(D / 2) });
          pgEncad(host, cx - D / 2, cx + D / 2, top - D, top, cx, true);
          m._lib = 'Ø ' + (D / 10) + ' cm';
          if (!apres) { const hf = faces.filter(f => cx >= f.u0 - 1 && cx <= f.u1 + 1).sort((a, b) => a.dep - b.dep)[0];
            pg3dMenus.push({ v: vk, i: pgm.i, lbl: pgm.lbl, type: 'oeil', ss: !!SSm, u: hf ? cx - hf.u0 : cx, z0: top - D - (Hs - pgHs3(M)), w: D, h: D, nv: 1, vol: 'vierge', volA: 'vierge', box: hf && !hf.b.main ? hf.b.ai : -1, appui: '', enc: VO.enc || '' }); } };
        ms.forEach(m => {
          // portes et portes-fenêtres montent jusqu'à la ligne des menuiseries (sauf hauteur réglée à la main)
          // niveau (RDC / étage n) : la ligne de ce niveau ; une porte(-fenêtre) d'étage part du plancher de l'étage (ligne - hauteur de porte)
          // SOUS-SOL : posée depuis le sol du sous-sol ; pas dessinée là où il est enterré
          const SSm = +m.niv < 0 ? pgSS(M) : null, SB = !SSm && m.niv === 'sb', sbLine = Hs - Math.round((M.sb == null ? 0.2 : Math.max(0, +M.sb || 0)) * 1000);   // SOUBASSEMENT : posée sous le trait à −sb du niveau 0, allège depuis le sol
          if (SSm && !SSm.f[vk]) { m._lib = 'enterrée — sous-sol non apparent sur cette face'; return; }
          const nv = SSm || SB ? 0 : Math.max(0, Math.min(HL.length - 1, +m.niv || 0)), ln = HL[nv] || hm, base = SSm ? -SSm.h : SB ? 0 : Hs;
          if (m.type === 'garage' && !SSm && !SB && !m.allLibre) m.all = nv > 0 ? Math.round((ln - (HL[0] || hm)) * 100) / 100 : 0;   // porte de garage : posée au sol de SON niveau (RDC, étage…)
          if (SSm) { if (m.type !== 'fenetre' && !m.allLibre) m.all = 0; }
          else if (SB) { if (m.type !== 'fenetre' && !m.allLibre) m.all = 0; }
          else if (hm > 0 && (m.type === 'pf' || m.type === 'porte') && !m.allLibre) { m.h = hm; m.all = Math.round((ln - hm) * 100) / 100; }
          if (m.type === 'oeil') { pgOeil(m); return; }
          const it = facPickLib(m.type, pgR1(m.w), pgR1(m.h), m.vt); if (!it) return;
          const w0 = apres ? PUI.volAfter(m) : m.vol, want = w0 === 'solaire' ? 'roulant' : w0, vol = ((want === 'battant' || want === 'persienne') && it.battant) || (want === 'roulant' && it.roulant) ? want : 'vierge';   // roulant solaire = dessin d'un volet roulant
          const cx = autoS.indexOf(m) >= 0 && ssR ? ssR[0] + (ssR[1] - ssR[0]) * (++aiS) / (autoS.length + 1) : (autoM.indexOf(m) >= 0) ? m0 + W * (++ai) / (autoM.length + 1) : (parseFloat(m.x) * 1000 + it.w / 2);
          const host = (faces.filter(f => cx >= f.u0 - 1 && cx <= f.u1 + 1).sort((a, b) => a.dep - b.dep)[0] || {}).it || main;
          // fenêtres ALIGNÉES sous la ligne des menuiseries (haut de la menuiserie = la ligne), sauf allège réglée à la main
          const align = !SSm && !SB && hm > 0 && m.type === 'fenetre' && !m.allLibre && ln * 1000 - it.h >= 0;
          if (align) m.all = Math.round((ln * 1000 - it.h) / 10) / 100;
          if (SB && m.type === 'fenetre' && !m.allLibre) m.all = Math.max(0, Math.round((sbLine - it.h) / 10) / 100);
          const top = align ? Hs + ln * 1000 : base + (+m.all || 0) * 1000 + it.h, Gm = variantGeom(it, vol), b0 = variantBase(it, vol), gid = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          const pgm = { v: vk, i: (VO.menus || []).indexOf(m), left: cx - it.w / 2, all: +m.all || 0, hs: SSm || SB ? 0 : Hs, lbl: m.ref || ('M' + ((VO.menus || []).indexOf(m) + 1)) };   // pour la glisser sur le plan
          const eJ = (vol === 'battant' || vol === 'persienne') && VO.enc && !(apres && finAt(cx)) ? encW(VO.enc) : 0, vxr = eJ ? (() => { let a = 1e9, c = -1e9; it.vierge.forEach(o => { for (let i = 0; i < o.p.length; i += 2) { a = Math.min(a, o.p[i]); c = Math.max(c, o.p[i]); } }); return [a, c]; })() : null;   // volets ouverts : écartés de la largeur de l'encadrement
          const dxOf = o => { if (!eJ) return 0; let a = 1e9, c = -1e9; for (let i = 0; i < o.p.length; i += 2) { a = Math.min(a, o.p[i]); c = Math.max(c, o.p[i]); } return c <= vxr[0] + 1 ? -eJ : a >= vxr[1] - 1 ? eJ : 0; };   // un trait entièrement à gauche / à droite de la fenêtre = un volet
          Gm.forEach((o, k2) => { const pts = [], dx = dxOf(o); for (let i = 0; i < o.p.length; i += 2) pts.push([o.p[i] + dx - b0.x + cx, o.p[i + 1] - b0.y + top]); host.lines.push({ pts, lay: 'menu', closed: !!o.k, color: o.c || null, menu: { gid: gid + win, sig: libSig(it), vol, k: k2, pgm } }); });
          holesR.push({ x0: cx - it.w / 2, x1: cx + it.w / 2, y0: top - it.h, y1: top, ref: pgm.lbl });
          pgEncad(host, cx - it.w / 2, cx + it.w / 2, top - it.h, top, cx);
          const apF = (() => { const hf = faces.filter(f => cx >= f.u0 - 1 && cx <= f.u1 + 1).sort((a, b) => a.dep - b.dep)[0]; return hf ? pgFin(V, hf.b) : ''; })();
          if (m.appui && !(apres && apF === 'ite' && m.apAp === 'englobe')) {   // APPUI (fenêtre : débordant, 5 cm) / SEUIL (porte : 3 cm) sous la menuiserie ; après ITE « englobé » = caché par l'isolant
            const fen = m.type === 'fenetre', nb = (v, d) => v === '' || v == null || !isFinite(+v) ? d : Math.max(0, Math.round(+v * 1000)), dx = nb(m.apDl, fen ? 40 : 20), hh = Math.max(10, nb(m.apEp, fen ? 50 : 30)), yb = top - it.h, ax0 = cx - it.w / 2 - dx, ax1 = cx + it.w / 2 + dx;
            host.lines.push({ pts: [[ax0, yb - hh], [ax1, yb - hh], [ax1, yb], [ax0, yb]], lay: 'menu', closed: true, color: m.appui === 'pierre' ? '#C8B48A' : null });
            appR.push({ x0: ax0, x1: ax1, y0: yb - hh, y1: yb });   // pas dans holesR : un appui ne se déduit pas des surfaces
          }
          m._lib = (it.w / 10) + '×' + (it.h / 10) + ' cm' + (it.v > 1 ? ' · ' + it.v + ' vantaux' : '');
          if (!apres) {   // VUE 3D : la même menuiserie, dans le mur du volume qui la porte (u depuis le bord gauche de CE mur, vu de dehors)
            const hf = faces.filter(f => cx >= f.u0 - 1 && cx <= f.u1 + 1).sort((a, b) => a.dep - b.dep)[0], wA = PUI.volAfter(m) === 'solaire' ? 'roulant' : PUI.volAfter(m);
            pg3dMenus.push({ v: vk, i: pgm.i, lbl: pgm.lbl, type: m.type, ss: !!SSm, u: hf ? cx - hf.u0 : cx, z0: top - it.h - (Hs - pgHs3(M)), w: it.w, h: it.h, nv: it.v || 1, vol, volA: ((wA === 'battant' || wA === 'persienne') && it.battant) || (wA === 'roulant' && it.roulant) ? wA : 'vierge', box: hf && !hf.b.main ? hf.b.ai : -1, appui: m.appui || '', apEp: m.apEp, apDl: m.apDl, apSa: m.apSa, apAp: m.apAp || '', enc: VO.enc || '' });
          }
        });
        if (apres) { G0.surf = G0.surf || {}; G0.surf[vk] = pgSurfaces(vk, V, M, items, faces, holesR, Hs); }
        // MATÉRIAU DE LA FAÇADE EXISTANTE (pierre, brique, bardage…) : hachuré sur les murs, sauf là où sont les menuiseries ;
        //   rangée APRÈS : seulement si la face n'est ni isolée ni enduite (sinon c'est l'enduit qu'on voit)
        { const PATS = { pierre: ['pierre', 300], meuliere: ['meuliere', 200], granit: ['pierre', 420], brique: ['briques', 75], bardage: ['vert', 150], beton: ['briques', 200], prefa: ['grille', 1200] }, PAT = PATS[(VO.mat || {}).t], PR = VO.matR && VO.matR.t ? PATS[VO.matR.t] || 'enduit' : null;
          // REZ-DE-CHAUSSÉE d'un autre matériau (VO.matR) : du haut du soubassement au plancher de l'étage (plain-pied : jusqu'à l'égout)
          const zR = Hs + Math.round(((M.etages || [])[0] > 0 ? +M.etages[0] : +M.He || 2.7) * 1000), HO = holesR.concat(appR).map(h => h.poly || [[h.x0, h.y0], [h.x1, h.y0], [h.x1, h.y1], [h.x0, h.y1]]);
          if (PAT || PR) faces.forEach(f => { if (f.b.indep) return; const F = pgFin(V, f.b); if (apres && (F === 'ite' || F === 'd3')) return;
            f.it.lines.filter(ln => ln.lay === 'murs' && ln.closed && ln._occl).forEach(ln => { let pl = ln.pts.map(q => q.slice()); if (Hs > 20) pl = pgClipConvex(pl, [[-1e8, Hs], [1e8, Hs], [1e8, 1e8], [-1e8, 1e8]]); if (pl.length < 3) return;
              const up = PR ? pgClipConvex(pl, [[-1e8, zR], [1e8, zR], [1e8, 1e8], [-1e8, 1e8]]) : pl, lo = PR ? pgClipConvex(pl, [[-1e8, -1e8], [1e8, -1e8], [1e8, zR], [-1e8, zR]]) : [];
              if (PAT && up.length >= 3) f.it.hatches.push({ pts: up, pat: PAT[0], lay: 'murs', sp: PAT[1], holes0: HO });
              if (PR && lo.length >= 3) { if (PR !== 'enduit') f.it.hatches.push({ pts: lo, pat: PR[0], lay: 'murs', sp: PR[1], holes0: HO });
                const xs = lo.filter(q => Math.abs(q[1] - zR) < 2).map(q => q[0]); if (xs.length >= 2 && up.length >= 3) f.it.lines.push({ pts: [[Math.min(...xs), zR], [Math.max(...xs), zR]], lay: 'murs', closed: false, color: null }); } }); }); }
        // ÉQUIPEMENTS APRÈS TRAVAUX (pompe à chaleur…) : posés sur la façade, rangée APRÈS seulement ; x depuis le bord gauche de la façade, hauteur depuis le sol
        if (apres) (VO.objs || []).forEach((o, oi) => { if (o.type !== 'pac') return; const w = Math.max(200, (+o.w || 0.9) * 1000), h = Math.max(200, (+o.h || 0.7) * 1000);
          const x0 = (o.x === '' || o.x == null || isNaN(parseFloat(o.x))) ? m0 + W / 2 - w / 2 : parseFloat(o.x) * 1000, y0 = Math.max(0, (+o.all || 0) * 1000), cxF = x0 + h * 0.48, cyF = y0 + h / 2, rF = h * 0.36;
          const pose = o.pose || (y0 > 600 ? 'mur' : y0 > 200 ? 'pieds' : 'sol');
          // bloc OPAQUE, tout devant la façade (il cache murs, menuiseries et ITE derrière lui) : il ressort net sur le plan
          const itP = { z: 5e3, polys: [[[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]]], lines: [], hatches: [] }; items.push(itP);
          const L2 = (pts, closed) => itP.lines.push({ pts, lay: 'menu', closed: !!closed, color: null });
          const ob = o.obj && typeof objByToken === 'function' ? objByToken(o.obj) : null, sg = ob ? objSegs(ob).filter(q => q.points && q.points.length >= 2) : [];
          if (sg.length) {   // bloc de la BIBLIOTHÈQUE D'OBJETS (tes blocs perso compris), étiré aux dimensions exactes
            let a = 1e18, b = 1e18, c = -1e18, d = -1e18; sg.forEach(q => q.points.forEach(p => { a = Math.min(a, p.x); b = Math.min(b, p.y); c = Math.max(c, p.x); d = Math.max(d, p.y); }));
            const sx = w / Math.max(1, c - a), sy = h / Math.max(1, d - b); sg.forEach(q => L2(q.points.map(p => [x0 + (p.x - a) * sx, y0 + (p.y - b) * sy]), q.closed));
            L2([[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]], true);
          } else {
            L2([[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]], true);
            const circ = []; for (let k = 0; k < 28; k++) { const a = k / 28 * Math.PI * 2; circ.push([cxF + rF * Math.cos(a), cyF + rF * Math.sin(a)]); } L2(circ, true);
            [0, 1, 2, 3].forEach(k => { const a = k * Math.PI / 2 + 0.4; L2([[cxF, cyF], [cxF + rF * 0.9 * Math.cos(a), cyF + rF * 0.9 * Math.sin(a)]]); });
            for (let gx = x0 + h * 0.95; gx < x0 + w - 80; gx += 70) L2([[gx, y0 + 90], [gx, y0 + h - 90]]);
          }
          const sup = [];   // supports : plots au sol / pieds / console murale (opaques aussi)
          if (pose === 'mur') { if (y0 >= 60) { sup.push([[x0 - 40, y0 - 50], [x0 + w + 40, y0 - 50], [x0 + w + 40, y0], [x0 - 40, y0]]); [x0 + 80, x0 + w - 80].forEach(px => sup.push([[px - 25, y0 - 50], [px + 25, y0 - 50], [px + 25, y0 - 260], [px - 25, y0 - 260]])); } }
          else if (y0 >= 20) [x0 + 100, x0 + w - 100].forEach(px => sup.push(pose === 'sol' ? [[px - 90, 0], [px + 90, 0], [px + 90, y0], [px - 90, y0]] : [[px - 60, y0], [px - 60, 0], [px + 60, 0], [px + 60, y0]]));
          sup.forEach(pl => { L2(pl, true); itP.polys.push(pl); });
          if (pg3dObjs) pg3dObjs.push({ v: vk, u: x0 - m0, z0: y0 - (Hs - pgHs3(M)), w, h, d: Math.max(150, (+o.d || 0.35) * 1000), pose });
        });
        // ③ OBJETS : balcon / palier / escalier / pierre / bloc de la bibliothèque, projetés sur CETTE vue (hauteurs depuis le sol)
        pgObjDraw(vk, M, items, apres, Hs, holesR, apres && (() => { const mf = faces.find(f => f.b.main); const F = mf ? pgFin(V, mf.b) : ''; return F === 'ite' || F === 'd3'; })());
        const an = board && board[vk] ? board[vk][win] : null;
        let ox, oy;
        if (an) { ox = an.cx - (xmin + xmax) / 2; oy = an.gy; }
        else { if (!miss.includes(vk)) miss.push(vk); const f = fallback(), span = (Math.max(+M.L, +M.P) + 12) * 1000; ox = f.x + vi * span; oy = f.y - win * (Math.max(+M.Hf, +M.He) + 6) * 1000; }
        const tag = vk + ':' + win, T2 = q => ({ x: q[0] + ox, y: q[1] + oy });
        pgOrigins[tag] = { v: vk, win, ox, oy, xmin, xmax, m0, W, Hs, kn, gp, top: Math.max(+M.Hf || 0, +M.He || 0) * 1000 + Hs };
        // traits, coupés là où un volume plus en avant les cache
        items.forEach(it => {
          const front = items.filter(o => o.z > it.z).reduce((a, o) => a.concat(o.polys), []);
          it.lines.forEach(ln => pgClip(ln.pts, ln.closed, front).forEach(piece => {
            if (ln.rail) { pgRails.push({ tag, a: T2(piece[0]), b: T2(piece[piece.length - 1]), layer: lay[ln.lay] || lay.ite }); return; }   // rail : coupé aux menuiseries plus bas
            // INTACT (rien de caché) : on garde le contour fermé d'origine ; sinon, morceaux ouverts
            const whole = ln.closed && piece.length === ln.pts.length + 1 && piece.every((q, i) => { const o = ln.pts[i % ln.pts.length]; return Math.hypot(q[0] - o[0], q[1] - o[1]) < 0.5; });
            const pts = whole ? piece.slice(0, -1) : piece;
            const e = { type: 'polyline', points: pts.map(T2), closed: whole, layer: ln.lay === 'menu' ? libLay : lay[ln.lay], color: ln.color || null, penMm: 0.01, pg: tag };   // TOUS les traits générés en 0,01 mm
            if (ln.menu) e.menu = ln.menu;
            else if (it.ann != null) e.menu = { gid: 'ann' + it.ann + ':' + tag, pgm: { ann: it.ann, i: 'a' + it.ann, v: vk, lbl: '🏠 ' + it.albl, all: 1e6, hs: 0, left: 0 } };   // annexe (véranda, carport…) : glissable
            else if (it.obj != null) e.menu = { gid: 'obj' + it.obj + ':' + tag, pgm: { obj: it.obj, i: 'o' + it.obj, v: vk, lbl: (it.olbl || 'Objet') + ' ' + (it.obj + 1), all: 1e6, hs: 0, left: 0 } };   // ③ objet : un BLOC glissable (comme une menuiserie)
            out.push(e);
          }));
          it.hatches.forEach(h => { const holes = pgHoleUnion((h.holes0 || []).map(fp => pgClipConvex(fp, h.pts)).concat(front.map(fp => pgClipConvex(fp, h.pts))).filter(q => q.length >= 3)).map(q => q.map(T2)); out.push({ type: 'hatch', points: h.pts.map(T2), holes, pattern: h.pat || pgCouv()[0], spacingMm: h.sp || pgCouv()[1], angleDeg: 45, layer: lay[h.lay] || lay.toit, color: null, pg: tag }); });
          (it.txt || []).forEach(t => out.push({ type: 'text', points: [T2(t.p)], text: t.s, hMm: t.hMm || 180, angleDeg: 0, align: 'center', valign: 'middle', layer: lay.vois, color: null, pg: tag }));
        });
        if (!an || !an.ground) out.push({ type: 'polyline', points: [{ x: xmin - 1500 + ox, y: oy }, { x: xmax + 1500 + ox, y: oy }], layer: lay.sol, penMm: 0.01, color: null, pg: tag });
        if (tn) out.push({ type: 'polyline', points: tn.map(T2), layer: lay.sol, penMm: 0.01, color: null, pg: tag, pgTn: 1 });   // terrain en pente (soubassement par façade)
        // TRAIT SÉPARATEUR (pointillé blanc, non imprimé) entre la maison et un volume collé AU MÊME NU sur cette vue
        // (ex. partie à 2,50 m / partie à 3,50 m d'égout) : le glisser = élargir l'un, rétrécir l'autre
        faces.forEach(f => faces.forEach(g => {
          if (f === g || Math.abs(f.u1 - g.u0) > 2 || Math.abs(f.dep - g.dep) > 50) return;
          const ab = f.b.main ? g.b : g.b.main ? f.b : null, a = ab && ab.ai != null ? ((G0.vol || {}).annexes || [])[ab.ai] : null; if (!a) return;
          if (!((vk === 'avant' || vk === 'arriere') ? (a.attach === 'g' || a.attach === 'd') : (a.attach === 'av' || a.attach === 'ar'))) return;
          const u = (f.u1 + g.u0) / 2, top = Hs + Math.max(f.b.he, g.b.he) + 900;
          out.push({ type: 'polyline', points: [{ x: ox + u, y: oy - 500 }, { x: ox + u, y: oy + top }], layer: lay.aide, penMm: 0.01, color: null, dash: 'dashed', pg: tag, pgSep: { v: vk, ai: ab.ai } });
        }));
        HL.forEach((h, n) => {   // LIGNES DES MENUISERIES : grand trait blanc à la hauteur des linteaux (RDC depuis le niveau 0, puis une par étage)
          const yh = oy + Hs + h * 1000;
          out.push({ type: 'polyline', points: [{ x: ox + xmin - 1000, y: yh }, { x: ox + xmax + 1000, y: yh }], layer: lay.aide, penMm: 0.01, color: null, pg: tag, pgHm: n + 1 });
        });
        if (Hs > 0 || (VO.menus || []).some(m => m && m.niv === 'sb')) {   // trait du SOUBASSEMENT (−sb sous le niveau 0)
          const yh = oy + Hs - Math.round((M.sb == null ? 0.2 : Math.max(0, +M.sb || 0)) * 1000);
          out.push({ type: 'polyline', points: [{ x: ox + xmin - 1000, y: yh }, { x: ox + xmax + 1000, y: yh }], layer: lay.aide, penMm: 0.01, color: null, pg: tag, pgHm: 'sb' });
        }
        // cote de LARGEUR de la maison, sous le trait de sol (recalculée à chaque changement) ; APRÈS = jusqu'aux traits bleus d'ITE
        out.push({ type: 'dim', points: [{ x: ox + dimL, y: oy }, { x: ox + dimR, y: oy }], offMm: -1200, layer: dimLay, color: null, pg: tag });
      });
    });
    out.forEach(e => scene.entities.push(e)); pgHover = null; pgRailBuild(); pg3dPush();
    if (G0.pm && G0.pm.ok && scene.entities.some(e => e.pm2)) try { pm2Place(G0); } catch (e) { }   // DP2 à jour (véranda, garage, balcon… ajoutés)
    try { dp3Place(G0); } catch (e) { console.warn('DP3', e); }   // DP3 : coupe à jour
    markSceneDirty(); renderLayerSelect(); refreshLayers(); paint();
    if (miss.length) echo('ℹ Création de plans : tableau « DPC04 - PLANS FACADES » (ou colonne ' + miss.map(v => PG_VIEWS.find(x => x[0] === v)[1]).join(', ') + ') introuvable dans l’Objet — vues posées à droite du dessin.');
    pgTLRec();
    pgNotify();
  }
  // ---- LIRE LE PLAN MASSE : la maison = des VOLUMES RECTANGULAIRES (corps principal + garage, aile en L…) ----
  // 1) on clique la ou les zones du bâtiment (comme l'emprise : → élargir, ← resserrer), Entrée ; 2) on clique le bord
  // de la FACE AVANT. Le contour est redressé sur cette face, découpé en rectangles : le plus grand = la maison,
  // les autres = des volumes accolés (position, largeur, profondeur). Les hauteurs restent à vérifier.
  var pm = null;   // (var : lu par paint au démarrage) { step: 'zones' | 'front', picks, hover, edge }
  function pmStart() {
    const pan = $('plansPanel'); pm = { step: 'zones', picks: [], hover: null, edge: null, sug: null, reopen: !!(pan && pan.classList.contains('open')), space: objSpace };
    if (pan) pan.classList.remove('open');
    if (objSpace === 'plans' && spaceStash) { const has = spaceStash.ents.some(e => e.cadZone || /^CADASTRE/i.test((layerById(e.layer) || {}).name || '')); if (has) spaceSwap('classic'); }   // on lit le plan masse là où est le cadastre (dessin classique)
    setActivePage('model'); setTool('pgmasse'); cv.focus();
    let ea = pmEmprisePolys(), cad = false;   // emprise AVANT travaux déjà mesurée (EMP), sinon le bâtiment jaune du cadastre : zones pré-choisies
    if (!ea.length) { const c = pmCadastrePolys(); if (c.length) { const G1 = pgData(); ea = [pmPickHouse(c, G1.rep && G1.rep.map)]; cad = true; } }
    if (ea.length) { pm.picks = ea.map(poly => ({ cands: [{ polys: [poly], A: Math.abs(G.polyArea(poly)) }], i: 0 })); pmFocus(); }
    echo('📐 PLAN MASSE — 1) ' + (ea.length ? (cad ? 'le bâtiment JAUNE du cadastre (parcelle du projet) est déjà choisi (orange)' : 'l’emprise AVANT travaux mesurée est déjà choisie (orange)') + ' : Entrée si c’est bien toute la maison (garage, véranda… compris), sinon clique pour ajouter / retirer une zone' : 'clique la ou les zones de la maison sur le plan masse (garage, véranda… compris)') + ' · → élargir · ← resserrer · Entrée = suite · Échap = annuler.');
  }
  // Bâtiment(s) JAUNE(S) du cadastre posé(s) sur la parcelle du projet (calque « CADASTRE PROJET - aplats ») :
  // le vrai plan masse, à l'échelle réelle (mm). Copies identiques ignorées ; < 15 m² ignoré (abri…). Le plus grand d'abord.
  // (seulement dans la ZONE CADASTRE : les copies posées dans les cases DP ne comptent pas). Un bâtiment qui
  // DÉBORDE de la parcelle (maisons en bande fusionnées par le cadastre…) est coupé à la parcelle.
  // Les contours plausibles pour une maison (≤ 45 m de côté, ≤ 1 200 m²) passent en premier.
  function pmCadZoneBox() { const f = scene.entities.find(e => e.cadZone); return f ? R._bbox(f) : null; }
  function pmHull(pts) {   // enveloppe convexe (sens trigo)
    const P = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y); if (P.length < 3) return P;
    const cr = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x), lo = [], up = [];
    P.forEach(p => { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); });
    for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function pmClipConvex(subj, clip) {   // Sutherland–Hodgman (clip convexe, sens trigo)
    let out = subj;
    for (let i = 0; i < clip.length && out.length; i++) {
      const A = clip[i], B = clip[(i + 1) % clip.length], inside = p => (B.x - A.x) * (p.y - A.y) - (B.y - A.y) * (p.x - A.x) >= 0;
      const cut = (p, q) => { const dx = q.x - p.x, dy = q.y - p.y, ex = B.x - A.x, ey = B.y - A.y, den = dx * ey - dy * ex; if (Math.abs(den) < 1e-9) return { x: q.x, y: q.y }; const t = ((A.x - p.x) * ey - (A.y - p.y) * ex) / den; return { x: p.x + t * dx, y: p.y + t * dy }; };
      const inp = out; out = [];
      inp.forEach((q, j) => { const p = inp[(j - 1 + inp.length) % inp.length], qi = inside(q), pi = inside(p); if (qi) { if (!pi) out.push(cut(p, q)); out.push(q); } else if (pi) out.push(cut(p, q)); });
    }
    return out;
  }
  function pmPlausible(pl) {
    if (!pl || pl.length < 3) return false; let mx = 0; pl.forEach((a, i) => { const b = pl[(i + 1) % pl.length]; mx = Math.max(mx, Math.hypot(b.x - a.x, b.y - a.y)); });
    return mx <= 45000 && Math.abs(G.polyArea(pl)) <= 1200e6;
  }
  const pmLid = re => scene.layers.filter(l => re.test(l.name)).map(l => l.id);
  const pmInZone = zb => e => { if (!zb) return true; const q = R._bbox(e); return q[0] >= zb[0] - 1 && q[2] <= zb[2] + 1 && q[1] >= zb[1] - 1 && q[3] <= zb[3] + 1; };
  function pmParcelHull(zb) {   // enveloppe de la (des) parcelle(s) du projet
    const pids = pmLid(/^CADASTRE PROJET - parcelle$/i), inZ = pmInZone(zb), ppts = [];
    scene.entities.forEach(e => { if (pids.indexOf(e.layer) >= 0 && e.points && e.points.length > 2 && inZ(e)) e.points.forEach(q => ppts.push({ x: q.x, y: q.y })); });
    return ppts.length > 2 ? pmHull(ppts) : null;
  }
  function pmCutToParcel(pl, hull) {   // bâtiment qui déborde nettement de la parcelle -> sa partie SUR la parcelle
    const A = Math.abs(G.polyArea(pl)); if (!hull || hull.length < 3) return pl;
    const c = pmClipConvex(pl, hull), A2 = c.length > 2 ? Math.abs(G.polyArea(c)) : 0;
    return A2 >= 15e6 && A2 < A * 0.9 ? c : pl;
  }
  function pmCadastrePolys(all) {
    const zb = all ? null : pmCadZoneBox(), inZ = pmInZone(zb);
    const ids = pmLid(/^CADASTRE PROJET - aplats$/i), seen = {}, out = [], hull = pmParcelHull(zb);
    scene.entities.forEach(e => { if (e.type !== 'hatch' || ids.indexOf(e.layer) < 0 || !e.points || e.points.length < 3 || !inZ(e)) return;
      let pl = e.points.map(q => ({ x: q.x, y: q.y })), A = Math.abs(G.polyArea(pl)); if (A < 15e6) return;
      pl = pmCutToParcel(pl, hull); A = Math.abs(G.polyArea(pl));
      let per = 0; pl.forEach((a, i) => { const b = pl[(i + 1) % pl.length]; per += Math.hypot(b.x - a.x, b.y - a.y); });
      const sig = Math.round(A / 2e5) + '|' + Math.round(per / 200); if (seen[sig]) return; seen[sig] = 1; out.push({ pl, A, ok: pmPlausible(pl) }); });
    if (!out.length && zb) return pmCadastrePolys(true);   // ancien dessin : cadastre hors zone
    return out.sort((a, b) => (b.ok - a.ok) || (b.A - a.A)).map(o => o.pl);
  }
  function pmPickHouse(cands, map) {   // plusieurs bâtiments sur la parcelle : celui qui colle le mieux aux cotes du repérage, sinon le plus grand
    const ok = cands.filter(pmPlausible); if (ok.length) cands = ok;
    if (cands.length < 2 || !map) return cands[0];
    let best = cands[0], be = Infinity; cands.forEach(pl => { const b = pmBest([pl], map); if (b && b.err / b.n < be) { be = b.err / b.n; best = pl; } }); return best;
  }
  function pmEmprisePolys() { const em = scene.emprise || {}; return (em.polysAvant || []).filter(pl => pl && pl.length >= 3).map(pl => pl.map(q => ({ x: q.x, y: q.y }))); }
  function pmFocus() {   // cadre la vue sur les zones choisies
    const P = [].concat(...pmPolys()); if (!P.length) return; const xs = P.map(q => q.x), ys = P.map(q => q.y), a = Math.min(...xs), c = Math.max(...xs), b = Math.min(...ys), d = Math.max(...ys);
    view.pxPerMm = Math.min(view.canvasW / Math.max(1000, c - a), view.canvasH / Math.max(1000, d - b)) * 0.6; view.panXmm = (a + c) / 2 - view.canvasW / 2 / view.pxPerMm; view.panYmm = (b + d) / 2 - view.canvasH / 2 / view.pxPerMm; paint();
  }
  function pmEnd(ok) {
    if (!pm) return; const re = pm.reopen, sp0 = pm.space; pm = null;
    if (sp0 === 'plans' && objSpace !== 'plans') spaceSwap('plans');
    if (tool === 'pgmasse') setTool('select');
    if (re) { const pan = $('plansPanel'); if (pan) { pan.classList.add('open'); pgRender(); pgModeSync(); } }
    if (!ok) echo('Lecture du plan masse annulée.'); paintOverlay();
  }
  const pmPolys = () => [].concat(...pm.picks.map(p => p.cands[p.i].polys));
  function pmEdgeAt(raw) {   // bord le plus proche parmi les contours choisis
    let best = null, bd = 25 / view.pxPerMm;
    pmPolys().forEach(poly => poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy; if (l2 < 1) return; const t = Math.max(0, Math.min(1, ((raw.x - a.x) * dx + (raw.y - a.y) * dy) / l2)), d = Math.hypot(raw.x - a.x - t * dx, raw.y - a.y - t * dy); if (d < bd) { bd = d; best = { a, b }; } }));
    return best;
  }
  function pmHover() {
    if (!pm) return;
    const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y);
    if (pm.step === 'zones') { const reg = SN.findRegionAuto(empScene(raw), raw, 1, 0, 60 / view.pxPerMm); pm.hover = reg && reg.outer ? reg.outer : null; }
    else pm.edge = pmEdgeAt(raw);
    paintOverlay();
  }
  function pmClick(pt) {
    if (!pm) return;
    if (pm.step === 'zones') {
      const hit = pm.picks.findIndex(p => p.cands[p.i].polys.some(poly => inPoly(pt, poly)));
      if (hit >= 0) { pm.picks.splice(hit, 1); echo('Zone retirée — ' + pm.picks.length + ' zone(s).'); paintOverlay(); return; }
      const c = empCycles(pt); if (!c) { echo('PLAN MASSE — aucune zone fermée ici (contour réellement fermé, comme une hachure).'); return; }
      pm.picks.push({ cands: c, i: 0 }); echo('Zone ' + pm.picks.length + ' : ' + fmtM2(c[0].A / 1e6) + ' — autre zone = clic · → élargir · ← resserrer · Entrée = choisir la face avant.'); paintOverlay(); return;
    }
    const ed = pmEdgeAt(pt); if (!ed) { echo('PLAN MASSE — clique SUR le bord de la face avant (trait orange).'); return; }
    pmAnalyse(ed);
  }
  function pmKey(e) {
    if (!pm || tool !== 'pgmasse') return false;
    const p = pm.picks[pm.picks.length - 1];
    if (pm.step === 'zones' && p && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { const j = p.i + (e.key === 'ArrowRight' ? 1 : -1); if (j >= 0 && j < p.cands.length) { p.i = j; echo('Zone : ' + fmtM2(p.cands[j].A / 1e6) + '.'); paintOverlay(); } return true; }
    if (e.key === 'Enter' && pm.step === 'zones') {
      if (!pm.picks.length) { echo('Clique d’abord la zone de la maison (Échap = annuler).'); return true; }
      pm.step = 'front'; const G0 = pgData(), b = G0.rep && G0.rep.map ? pmBest(pmPolys(), G0.rep.map) : null; pm.sug = b && b.ok ? b.ed : null;
      echo('📐 PLAN MASSE — 2) ' + (pm.sug ? 'face avant PROPOSÉE d’après les cotes du repérage (en bleu, écart ' + fmtM(b.err * 1000) + ' m) : Entrée = OK, ou clique un autre bord' : 'clique le bord de la FACE AVANT (côté rue / entrée)') + '.'); paintOverlay(); return true;
    }
    if (e.key === 'Enter' && pm.step === 'front' && pm.sug) { pmAnalyse(pm.sug); return true; }
    if (e.key === 'Escape') { if (pm.step === 'front') { pm.step = 'zones'; pm.edge = null; echo('Retour au choix des zones.'); paintOverlay(); } else pmEnd(false); return true; }
    return false;
  }
  function drawPmOverlay() {
    if (!pm || tool !== 'pgmasse') return;
    const path = poly => { ctx.beginPath(); poly.forEach((q, i) => { const s2 = R.worldToScreen(view, q.x, q.y); i ? ctx.lineTo(s2.x, s2.y) : ctx.moveTo(s2.x, s2.y); }); ctx.closePath(); };
    ctx.save();
    if (pm.step === 'zones' && pm.hover) { path(pm.hover); ctx.fillStyle = 'rgba(237,160,32,.10)'; ctx.fill(); ctx.setLineDash([6, 4]); ctx.strokeStyle = '#EDA020'; ctx.lineWidth = 1.5; ctx.stroke(); }
    pmPolys().forEach(poly => { path(poly); ctx.fillStyle = 'rgba(237,160,32,.25)'; ctx.fill(); ctx.setLineDash([]); ctx.strokeStyle = '#EDA020'; ctx.lineWidth = 2; ctx.stroke(); });
    const fe = pm.step === 'front' ? (pm.edge || (pm.sug && pmEdgeAlong(pm.sug))) : null;
    if (fe) { const a = R.worldToScreen(view, fe.a.x, fe.a.y), b = R.worldToScreen(view, fe.b.x, fe.b.y); ctx.strokeStyle = '#1b5cff'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.fillStyle = '#1b5cff'; ctx.font = '700 12px Inter, sans-serif'; ctx.fillText('FACE AVANT', (a.x + b.x) / 2 + 8, (a.y + b.y) / 2 - 8); }
    ctx.restore();
  }
  // Contours (mm, repère du dessin) + bord avant -> volumes rectangulaires en m (x le long de la face avant, y vers l'arrière)
  function pmRects(polys, ed, mode) {   // mode : 'area' (plus grand d'abord), 'x' (le plus large d'abord), 'y' (le plus profond d'abord)
    const tx = ed.b.x - ed.a.x, ty = ed.b.y - ed.a.y, tl = Math.hypot(tx, ty); let nx = -ty / tl, ny = tx / tl;
    let cx = 0, cy = 0, n = 0; polys.forEach(pl => pl.forEach(q => { cx += q.x; cy += q.y; n++; })); cx /= n; cy /= n;
    if ((cx - ed.a.x) * nx + (cy - ed.a.y) * ny > 0) { nx = -nx; ny = -ny; }   // n = normale vers l'EXTÉRIEUR (la rue)
    const ex = { x: -ny, y: nx }, ey = { x: -nx, y: -ny };                  // regardé depuis la rue : x vers la droite, y vers le fond
    const P = polys.map(pl => pmRectify(pl.map(q => ({ x: (q.x - ed.a.x) * ex.x + (q.y - ed.a.y) * ex.y, y: (q.x - ed.a.x) * ey.x + (q.y - ed.a.y) * ey.y }))));
    const clus = vals => { vals.sort((a, b) => a - b); const out = []; vals.forEach(v => { const c = out[out.length - 1]; if (c && v - c.max < 200) { c.s += v; c.n++; c.max = v; } else out.push({ s: v, n: 1, max: v }); }); return out.map(c => c.s / c.n); };
    const xs = clus([].concat(...P.map(pl => pl.map(q => q.x)))), ys = clus([].concat(...P.map(pl => pl.map(q => q.y))));
    const inside = (x, y) => P.some(pl => inPoly({ x, y }, pl));
    const nx2 = xs.length - 1, ny2 = ys.length - 1, cell = []; for (let i = 0; i < nx2; i++) { cell.push([]); for (let j = 0; j < ny2; j++) cell[i].push(inside((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)); }
    const rects = []; let guard = 0;
    while (guard++ < 30) {   // plus grand rectangle de cases pleines, puis on recommence avec le reste
      let best = null, bA = 0, bK = [0, 0];
      for (let i0 = 0; i0 < nx2; i0++) for (let j0 = 0; j0 < ny2; j0++) { if (!cell[i0][j0]) continue;
        for (let i1 = i0; i1 < nx2 && cell[i1][j0]; i1++) for (let j1 = j0; j1 < ny2; j1++) { let ok = true; for (let i = i0; i <= i1 && ok; i++) if (!cell[i][j1]) ok = false; if (!ok) break; const rw = xs[i1 + 1] - xs[i0], rd = ys[j1 + 1] - ys[j0], A = rw * rd, K = mode === 'x' ? [Math.round(rw / 50), A] : mode === 'y' ? [Math.round(rd / 50), A] : [A, 0]; if (A >= 2e6 && (K[0] > bK[0] || (K[0] === bK[0] && K[1] > bK[1]))) { bK = K; bA = A; best = [i0, j0, i1, j1]; } } }
      if (!best || bA < 2e6) break;   // < 2 m² : on ignore (marche, poteau…)
      if (Math.min(xs[best[2] + 1] - xs[best[0]], ys[best[3] + 1] - ys[best[1]]) < 600) { for (let i = best[0]; i <= best[2]; i++) for (let j = best[1]; j <= best[3]; j++) cell[i][j] = false; continue; }   // bande < 60 cm : mur un peu biais, ignorée
      for (let i = best[0]; i <= best[2]; i++) for (let j = best[1]; j <= best[3]; j++) cell[i][j] = false;
      rects.push({ x: xs[best[0]], y: ys[best[1]], w: xs[best[2] + 1] - xs[best[0]], d: ys[best[3] + 1] - ys[best[1]] });
    }
    if (!rects.length) return null;
    rects.sort((a, b) => b.w * b.d - a.w * a.d);   // la maison = le plus grand volume
    const m = rects[0], r2 = v => Math.round(v / 10) / 100;
    const out = rects.map((r, i) => ({ x: r2(r.x - m.x), y: r2(r.y - m.y), w: r2(r.w), d: r2(r.d), main: i === 0 }));
    // contour RÉEL (non redressé) dans le même repère (m, origine = angle avant-gauche de la maison) : pour le croquis
    out.polys = polys.map(pl => pl.map(q => [Math.round(((q.x - ed.a.x) * ex.x + (q.y - ed.a.y) * ex.y - m.x) / 10) / 100, Math.round(((q.x - ed.a.x) * ey.x + (q.y - ed.a.y) * ey.y - m.y) / 10) / 100]));
    out.frame = { o: [Math.round(ed.a.x + ex.x * m.x + ey.x * m.y), Math.round(ed.a.y + ex.y * m.x + ey.y * m.y)], ex: [ex.x, ex.y], ey: [ey.x, ey.y] };   // repère des volumes -> dessin (mm) : point = o + ex·x + ey·y
    return out;
  }
  // Plan masse « pas parfaitement d'équerre » : points en trop retirés (cadastre), murs presque droits (< 10°) redressés.
  function pmRectify(pl) {
    let q = pl.slice();
    for (let pass = 0; pass < 200 && q.length > 3; pass++) {
      let k = -1;
      for (let i = 0; i < q.length && k < 0; i++) { const a = q[(i - 1 + q.length) % q.length], b = q[i], c = q[(i + 1) % q.length], l1 = Math.hypot(b.x - a.x, b.y - a.y), l2 = Math.hypot(c.x - b.x, c.y - b.y);
        if (l1 < 30 || l2 < 30 || Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) / (l1 * l2) < 0.05) k = i; }
      if (k < 0) break; q.splice(k, 1);
    }
    const n = q.length, kind = q.map((p, i) => { const r = q[(i + 1) % n], a = Math.abs(Math.atan2(r.y - p.y, r.x - p.x)) * 180 / Math.PI; return a < 10 || a > 170 ? 'h' : Math.abs(a - 90) < 10 ? 'v' : null; });
    return q.map((p, i) => { let x = p.x, y = p.y; [(i - 1 + n) % n, i].forEach(e => { const a = q[e], b = q[(e + 1) % n]; if (kind[e] === 'h') y = (a.y + b.y) / 2; else if (kind[e] === 'v') x = (a.x + b.x) / 2; }); return { x, y }; });
  }
  // 4 orientations possibles (axes du plus long mur) ; bord « avant » fictif = côté le plus loin dans la direction n
  function pmCandidates(polys) {
    let best = 0, ang = 0; polys.forEach(pl => pl.forEach((a, i) => { const b = pl[(i + 1) % pl.length], l = Math.hypot(b.x - a.x, b.y - a.y); if (l > best) { best = l; ang = Math.atan2(b.y - a.y, b.x - a.x); } }));
    const pts = [].concat(...polys);
    return [0, 1, 2, 3].map(k => { const t = ang + k * Math.PI / 2, nx = Math.cos(t), ny = Math.sin(t); let a = pts[0], m = -Infinity; pts.forEach(q => { const v = q.x * nx + q.y * ny; if (v > m) { m = v; a = q; } }); return { a: { x: a.x, y: a.y }, b: { x: a.x - ny * 1000, y: a.y + nx * 1000 }, n: { x: nx, y: ny } }; });
  }
  // Découpages possibles d'une même emprise (une maison en L = maison + garage OU grande boîte + petite bande) :
  // on garde celui qui colle aux cotes du repérage ; sans repérage, le moins de volumes puis le moins de bandes étroites.
  function pmDecomps(polys, ed) {
    const out = [], seen = {};
    ['y', 'x', 'area'].forEach(md => { const R0 = pmRects(polys, ed, md); if (!R0) return; const key = JSON.stringify(R0.map(r => [r.x, r.y, r.w, r.d]).sort()); if (seen[key]) return; seen[key] = 1; out.push(R0); });
    return out;
  }
  function pmRepErr(R0, map) {
    const B = R0.map(r => ({ x: r.x, y: r.y, w: r.w, d: r.d })); let err = 0, n = 0;
    PG_VIEWS.forEach(([vk]) => { const w = map && map[vk] && map[vk].w; if (!w) return; const m = PUI.runMatch(PUI.facesOf(B, vk), w / 100, true); err += m ? Math.min(m.err, w / 100) : w / 100; n++; });
    return { err, n };
  }
  function pmPick(polys, ed, map) {
    const D = pmDecomps(polys, ed); if (!D.length) return null;
    // bande étroite (≤ 1,20 m) = DÉCROCHÉ du mur (cage d'escalier, renfoncement…) : pas pénalisée -> la maison reste le GRAND volume
    // (sinon une maison avec un petit décroché serait coupée en 2 moitiés et le toit en croupe ne couvrirait que l'une d'elles)
    const sliver = R0 => -Math.min(...R0.map((r, i) => { const m = Math.min(r.w, r.d); return i && m <= 1.2 ? Infinity : m; }));
    return D.map(R0 => Object.assign({ R0 }, pmRepErr(R0, map))).sort((a, b) => (a.err - b.err) || (a.R0.length - b.R0.length) || (sliver(a.R0) - sliver(b.R0)))[0];
  }
  // Orientation dont les volumes collent le mieux aux cotes de largeur du repérage (chaque cote = une partie de sa façade)
  function pmBest(polys, map) {
    const all = [];
    pmCandidates(polys).forEach(ed => {
      const pk = pmPick(polys, ed, map); if (pk && pk.n) all.push({ ed, err: pk.err, n: pk.n, R0: pk.R0 });
    });
    all.sort((a, b) => a.err - b.err); const best = all[0]; if (!best) return null;
    best.ok = best.err <= 0.4 * best.n; best.sure = best.ok && (!all[1] || all[1].err - best.err > 0.3); return best;
  }
  // le vrai bord du contour le long de la face avant proposée (pour l'afficher)
  function pmEdgeAlong(ed) {
    const n = ed.n, a0 = ed.a.x * n.x + ed.a.y * n.y; let best = null, bl = 0;
    pmPolys().forEach(pl => pl.forEach((a, i) => { const b = pl[(i + 1) % pl.length], da = a0 - (a.x * n.x + a.y * n.y), db = a0 - (b.x * n.x + b.y * n.y), l = Math.hypot(b.x - a.x, b.y - a.y); if (da < 400 && db < 400 && l > bl) { bl = l; best = { a, b }; } }));
    return best;
  }
  function pmAnalyse(ed) {
    const G0 = pgData(), pk = pmPick(pmPolys(), ed, G0.rep && G0.rep.map), R0 = pk && pk.R0; if (!R0) { echo('⚠ PLAN MASSE — impossible de découper ce contour en rectangles.'); return; }
    pushHistory(); const msg = pmApply(R0, 'plan masse', { polys: pmPolys(), manual: true });
    echo(msg); dirtySinceSave = true; pmEnd(true); pgGenerate(false).then(() => { pgRender(); if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() }); });
  }
  // Croquis du plan masse : clic sur un mur = c'est la FACE AVANT -> on refait les volumes avec cette orientation
  async function pmFront(pi, i) {
    const G0 = pgData(), W = G0.vol && G0.vol.polyW, pl = W && W[pi]; if (!pl || !pl[i]) return;
    const P = W.map(q => q.map(a => ({ x: a[0], y: a[1] }))), a = P[pi][i], b = P[pi][(i + 1) % P[pi].length];
    const pk = pmPick(P, { a, b }, G0.rep && G0.rep.map); if (!pk || !pk.R0) { echo('⚠ Impossible de découper le plan masse avec cette face avant.'); return; }
    pushHistory(); const msg = pmApply(pk.R0, G0.vol.src || 'plan masse', { polys: P, manual: true });
    dirtySinceSave = true; await pgGenerate(false); pgRender(); if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    echo('📐 Face avant choisie sur le croquis — ' + msg);
  }
  async function pmFromCadastre() {   // bouton « 🗺 Plan masse du cadastre »
    const G0 = pgData(), c = pmCadastrePolys(); if (!c.length) { echo('⚠ Pas de bâtiment jaune du cadastre sur la parcelle du projet — tape CADASTRE pour le charger, ou « 📐 Lire le plan masse ».'); return; }
    const map = G0.rep && G0.rep.map, pl = pmPickHouse(c, map), b = map ? pmBest([pl], map) : null;
    if (!b || !b.R0) { pmStart(); return; }   // pas de cotes : on choisit la face avant à la main
    pushHistory(); const msg = pmApply(b.R0, 'plan masse (cadastre)', { polys: [pl] });
    dirtySinceSave = true; await pgGenerate(false); pgRender(); if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    echo('🗺 ' + msg + (b.sure ? '' : ' — face avant PAS CERTAINE d’après les cotes : clique le bon mur sur le croquis'));
  }
  function pmApply(R0, src, info) {   // rectangles (m, le 1er = la maison) -> Maison + volumes accolés ; renvoie le résumé
    const G0 = pgData(), M = G0.maison, m = R0[0];
    M.L = m.w; M.P = m.d; M.faitage = m.w >= m.d ? 'x' : 'y';
    const old = (G0.vol && G0.vol.annexes) || [];
    G0.vol = { annexes: R0.slice(1).map((r, i) => { if (r.zone != null && G0.pm && (G0.pm.zones || [])[r.zone]) return pmZoneAnnex(G0, r);
      const small = r.w * r.d < 0.45 * m.w * m.d, o0 = old[i] || {}, o = /^Volume/.test(o0.nom || '') && !o0.nature ? {} : o0;
      const att = Math.abs(r.x + r.w) < 0.03 ? 'g' : Math.abs(r.x - m.w) < 0.03 ? 'd' : Math.abs(r.y + r.d) < 0.03 ? 'av' : Math.abs(r.y - m.d) < 0.03 ? 'ar' : 'libre', side = M.faitage === 'y' ? (att === 'av' || att === 'ar') : (att === 'g' || att === 'd');
      // petit DÉCROCHÉ (≤ 1,20 m) collé côté gouttière : le pan de la maison est PROLONGÉ dessus (appentis dans le même plan)
      const dep = att === 'g' || att === 'd' ? r.w : r.d;
      const step = !o.toit && att !== 'libre' && !side && dep <= 1.2 && M.toit !== 'plat' && M.toit !== '1pan';
      if (step) return { nom: o.nom || 'Décroché de la maison', nature: o.nature || 'maison', step: true, stepOk: true, attach: att, sousToit: false, x: r.x, y: r.y, w: r.w, d: r.d, he: M.He, hf: M.Hf, toit: 'maison', faitage: r.w >= r.d ? 'x' : 'y', ite: o.ite != null ? o.ite : true };
      return { nom: o.nom || 'Volume à préciser (garage, véranda, perron…)', nature: o.nature || '', attach: att, sousToit: o.sousToit != null ? o.sousToit : small && side, x: r.x, y: r.y, w: r.w, d: r.d, he: o.he || (small ? Math.min(+M.He || 2.5, 2.5) : M.He), hf: o.hf || (small ? Math.min(+M.Hf || 3.5, 3.6) : M.Hf), toit: o.toit || '2pans', faitage: r.w >= r.d ? 'x' : 'y', ite: o.ite != null ? o.ite : !small }; }), src, at: Date.now() };
    if (R0.frame) G0.vol.frame = R0.frame;
    if (info && R0.polys) { G0.vol.poly = R0.polys; G0.vol.polyW = info.polys.map(pl => pl.map(q => [Math.round(q.x), Math.round(q.y)])); if (info.manual) G0.vol.manual = true; }
    const X0 = Math.min(...R0.map(r => r.x)), X1 = Math.max(...R0.map(r => r.x + r.w)), Y0 = Math.min(...R0.map(r => r.y)), Y1 = Math.max(...R0.map(r => r.y + r.d));
    const fm = v => fmtM(v * 1000);
    const msg = ('📐 Plan masse lu : maison ' + fm(m.w) + ' × ' + fm(m.d) + ' m' + (R0.length > 1 ? ' + ' + (R0.length - 1) + ' volume(s) accolé(s) : ' + R0.slice(1).map((r, i) => fm(r.w) + ' × ' + fm(r.d) + ((G0.vol.annexes[i] || {}).step ? ' (décroché : même égout, toit de la maison relié au faîtage)' : '')).join(', ') : '') + ' · face avant totale ' + fm(X1 - X0) + ' m · pignons ' + fm(Y1 - Y0) + ' m — vérifie les hauteurs dans « Volumes ».');
    if (G0.rep && G0.rep.map) { pgRepMap(G0); pgSplitHeights(G0); }
    return msg;
  }
  // ======================= ÉTAPE 1 · PLAN MASSE (copie corrigée du cadastre -> façades + DP2) =======================
  // G0.pm : copie de la maison jaune du cadastre (mm, repère du dessin, nord en haut). Le cadastre de la zone n'est jamais
  // modifié. Le panneau règle les vraies longueurs / façades / finitions trait par trait ; « ✔ validé » refait les volumes,
  // les finitions de chaque façade, puis pose ce plan masse dans le tableau « DPC02 - MASSE » (cases avant + après).
  function pmSimplify(pl) {   // points en trop du cadastre : traits < 15 cm ou alignés (< 2°) retirés
    let q = pl.map(p => ({ x: p.x, y: p.y }));
    for (let pass = 0; pass < 300 && q.length > 3; pass++) {
      let k = -1;
      for (let i = 0; i < q.length && k < 0; i++) { const a = q[(i - 1 + q.length) % q.length], b = q[i], c = q[(i + 1) % q.length], l1 = Math.hypot(b.x - a.x, b.y - a.y), l2 = Math.hypot(c.x - b.x, c.y - b.y);
        if (l1 < 150 || l2 < 150 || Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) / (l1 * l2) < 0.035) k = i; }
      if (k < 0) break; q.splice(k, 1);
    }
    return q;
  }
  function pmCtxFrom(house) {   // parcelles, parcelle du projet et autres bâtiments autour de la maison (mm), pour le dessin du panneau
    let cx = 0, cy = 0; house.forEach(q => { cx += q.x; cy += q.y; }); cx /= house.length; cy /= house.length;
    const A0 = Math.abs(G.polyArea(house)), R = 90000, ctx = { par: [], mine: [], bat: [] }, seen = {}, hold = [];
    scene.entities.forEach(e => {
      if (e.type === 'hatch' || !e.points || e.points.length < 3 || e.pm2) return; const l = layerById(e.layer); if (!l) return;
      const k = l.name === 'CADASTRE PROJET - parcelle' ? 'mine' : l.name === 'CADASTRE - parcelles' ? 'par' : (l.name === 'CADASTRE - bâtiments' || l.name === 'CADASTRE PROJET - bâtiments') ? 'bat' : null; if (!k) return;
      let ex = 0, ey = 0; e.points.forEach(q => { ex += q.x; ey += q.y; }); ex /= e.points.length; ey /= e.points.length;
      const holds = (k === 'mine' || k === 'par') && inPoly({ x: cx, y: cy }, e.points);   // la parcelle qui porte la maison : gardée même grande / centre loin
      if (!holds && (Math.abs(ex - cx) > R || Math.abs(ey - cy) > R)) return;
      if (holds && k === 'par') hold.push(e.points);
      if (k === 'bat' && Math.hypot(ex - cx, ey - cy) < 1500 && Math.abs(Math.abs(G.polyArea(e.points)) / A0 - 1) < 0.08) return;   // la maison elle-même
      const sig = k + Math.round(ex / 50) + '|' + Math.round(ey / 50); if (seen[sig]) return; seen[sig] = 1;
      ctx[k].push(e.points.map(q => [Math.round(q.x), Math.round(q.y)]));
    });
    // pas de « parcelle du projet » dans le cadastre chargé : celle qui porte la maison en tient lieu (limites séparatives)
    if (!ctx.mine.length && hold.length) ctx.mine.push(hold.sort((a, b) => Math.abs(G.polyArea(a)) - Math.abs(G.polyArea(b)))[0].map(q => [Math.round(q.x), Math.round(q.y)]));
    return ctx;
  }
  // plan masse déjà fait : parcelles / voisins relus sur le cadastre du dessin (un plan masse plus ancien n'avait pas toute la parcelle)
  function pmRefreshCtx(...a) { return pmOnCad(() => pmRefreshCtx0(...a)); }
  function pmRefreshCtx0() {
    const pm = pgData().pm; if (!pm || !pm.base || pm.base.length < 3) return false;
    const c = pmCtxFrom(pm.base.map(q => ({ x: q[0], y: q[1] }))); if (!c.mine.length && !c.par.length && !c.bat.length) return false;
    const same = JSON.stringify(c) === JSON.stringify(pm.ctx); if (same) return false;
    pm.ctx = c; pm.batRaw = c.bat.map(b => b.map(q => q.slice())); return true;
  }
  // Le CADASTRE (zone cadastre, parcelles, bâtiments) vit dans le DESSIN CLASSIQUE (📐 Objet) : la Création de plans va l'y lire
  // même quand elle travaille dans son « 🏗 Objet plans » (sinon : l'Objet affiché, ex. cadastre chargé pendant la création).
  function pmOnCad(fn) {
    if (objSpace !== 'plans' || !spaceStash) return fn();
    const cur = scene.entities; let r;
    scene.entities = spaceStash.ents; try { r = fn(); } finally { scene.entities = cur; }
    return r || fn();
  }
  function pmInit(force, house) { return pmOnCad(() => pmInit0(force, house)); }
  function pmInit0(force, house) {
    const G0 = pgData(); if (G0.pm && !force) return false;
    let pl; if (house) pl = pmSimplify(house); else { const c = pmCadastrePolys(); if (!c.length) return false; pl = pmSimplify(pmPickHouse(c, G0.rep && G0.rep.map)); }
    if (pl.length < 3) return false;
    const poly = pl.map(q => [Math.round(q.x), Math.round(q.y)]);
    const pm = { v: 1, base: poly.map(p => p.slice()), poly, edges: poly.map(() => ({ fac: '', facAuto: true, fin: 'non', finAuto: true, ep: 0, cote: null })), ctx: pmCtxFrom(pl), ok: false, at: Date.now() };
    pm.raw = poly.map((q, i) => Math.round(PUI.pmLen(poly, i)));
    pm.batRaw = pm.ctx.bat.map(b => b.map(q => q.slice()));   // bâtiments autour, NON mis à l'échelle : clic sur l'un d'eux = c'est la maison   // longueurs BRUTES du cadastre (mm), pour la colonne « Cadastre »
    // façades : c'est l'utilisateur qui les donne trait par trait (T1 = face avant, T2 = arrière, T3 = pignon gauche, T4 = pignon droit)
    G0.pm = pm; dirtySinceSave = true; return true;
  }
  // clic sur un autre bâtiment du plan = c'est LUI la maison (le plan masse repart de zéro sur ce contour)
  function pmHouse(i) {
    const G0 = pgData(), r = G0.pm && G0.pm.batRaw && G0.pm.batRaw[i]; if (!r || r.length < 3) return;
    let pl = r.map(q => ({ x: q[0], y: q[1] })); if (!pmPlausible(pl)) pl = pmOnCad(() => { const zb = pmCadZoneBox(), h = pmParcelHull(zb) || pmParcelHull(null); return h ? pmCutToParcel(pl, h) : null; }) || pl;
    pushHistory(); delete G0.pm; if (!pmInit(true, pl)) return;
    pgRender(); if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    echo('🏠 Plan masse : ce bâtiment devient la maison (' + G0.pm.poly.length + ' traits) — mets-le à l’échelle avec la cote du trait le plus long.');
  }
  // recharge le cadastre IGN (remplace celui de la zone cadastre) puis repart de ce nouveau cadastre
  function pmReload() { const pr = cadastreCmd(false); if (pr && pr.then) pr.then(ok => { if (ok) pmReset(); }); }
  async function pmReset() { pushHistory(); delete pgData().pm; pmInit(true); pgRender(); if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() }); echo('↺ Plan masse : reparti du cadastre d’origine.'); }
  // finitions de chaque façade, VOLUME par volume (le trait tombe sur le bord de quel volume ?) + épaisseurs
  function pmFinToViews(G0) {
    const pm = G0.pm, M = G0.maison, A = (G0.vol && G0.vol.annexes) || [], lp = G0.vol && G0.vol.poly && G0.vol.poly[0]; if (!pm || !lp || lp.length !== pm.poly.length) return;
    const boxes = [{ key: 'm', x: 0, y: 0, w: +M.L, d: +M.P }].concat(A.map((a, i) => ({ key: 'a' + i, x: +a.x, y: +a.y, w: +a.w, d: +a.d })));
    const dist = (p, b) => { const dx = Math.max(b.x - p[0], 0, p[0] - b.x - b.w), dy = Math.max(b.y - p[1], 0, p[1] - b.y - b.d); return dx || dy ? Math.hypot(dx, dy) : Math.min(p[0] - b.x, b.x + b.w - p[0], p[1] - b.y, b.y + b.d - p[1]); };
    PG_VIEWS.forEach(([vk]) => {
      const V = G0.vues[vk], es = pm.edges.map((e, i) => [e, i]).filter(([e]) => e.fac === vk); if (!V || !es.length) return;
      const per = {}; es.forEach(([e, i]) => { const a = lp[i], b = lp[(i + 1) % lp.length], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; let best = null, bd = 0.6; boxes.forEach(bx => { const d = dist(m, bx); if (d < bd) { bd = d; best = bx; } }); if (best) (per[best.key] = per[best.key] || []).push(e.fin); });
      V.fin = V.fin || {}; Object.keys(per).forEach(k => { const L = per[k]; V.fin[k] = L.includes('ite') ? 'ite' : L.includes('d3') ? 'd3' : 'non'; });
      V.finRep = (V.finRep || []).filter(k => !per[k]); V.ite = es.some(([e]) => e.fin === 'ite');
    });
  }
  // ✂ ZONES DÉCOUPÉES (garage accolé…) : le volume qui porte le trait est coupé en 2 à la coupe (repère des volumes, m) ; la zone
  //   devient un volume à part (même hauteurs, même toit que la maison, SA finition). La maison repart de l'origine (le repère suit).
  function pmZonesCarve(R0, pm) {
    const Z = pm.zones || [], done = []; if (!Z.length || !R0.frame || !PUI.pmZoneGeo) return done;
    const fr = R0.frame = Object.assign({}, R0.frame), r2 = v => Math.round(v * 100) / 100;
    const loc = q => { const dx = q[0] - fr.o[0], dy = q[1] - fr.o[1]; return [(dx * fr.ex[0] + dy * fr.ex[1]) / 1000, (dx * fr.ey[0] + dy * fr.ey[1]) / 1000]; };
    Z.forEach((z, k) => { const g = PUI.pmZoneGeo(pm, z); if (!g) return;
      const c = loc(g.c), ul = [g.u[0] * fr.ex[0] + g.u[1] * fr.ex[1], g.u[0] * fr.ey[0] + g.u[1] * fr.ey[1]], ax = Math.abs(ul[0]) >= Math.abs(ul[1]) ? 0 : 1, oth = 1 - ax;
      const sgn = (z.from === 'b' ? -1 : 1) * Math.sign(ul[ax]), cut = c[ax];   // sgn > 0 : la zone est du côté des coordonnées < cut
      const ri = R0.findIndex(r => { const lo = ax ? r.y : r.x, hi = lo + (ax ? r.d : r.w), olo = ax ? r.x : r.y, ohi = olo + (ax ? r.w : r.d); return r.zone == null && cut > lo + 0.2 && cut < hi - 0.2 && (Math.abs(c[oth] - olo) < 0.2 || Math.abs(c[oth] - ohi) < 0.2); });
      if (ri < 0) return; const r = R0[ri], A = Object.assign({}, r), B = Object.assign({}, r);
      if (ax) { A.d = cut - r.y; B.y = cut; B.d = r.y + r.d - cut; } else { A.w = cut - r.x; B.x = cut; B.w = r.x + r.w - cut; }
      const zr = sgn > 0 ? A : B, kp = sgn > 0 ? B : A; delete zr.main; zr.zone = k; R0[ri] = kp; R0.push(zr); done.push(k); });
    const m = R0[0], ox = m.x, oy = m.y;   // la maison repart de l'origine : volumes, contour et repère suivent
    if (Math.abs(ox) > 1e-6 || Math.abs(oy) > 1e-6) { R0.forEach(r => { r.x -= ox; r.y -= oy; }); if (R0.polys) R0.polys = R0.polys.map(pl => pl.map(q => [r2(q[0] - ox), r2(q[1] - oy)]));
      fr.o = [Math.round(fr.o[0] + (fr.ex[0] * ox + fr.ey[0] * oy) * 1000), Math.round(fr.o[1] + (fr.ex[1] * ox + fr.ey[1] * oy) * 1000)]; }
    R0.forEach(r => { r.x = r2(r.x); r.y = r2(r.y); r.w = r2(r.w); r.d = r2(r.d); });
    return done;
  }
  function pmZoneAnnex(G0, r) {
    const M = G0.maison, z = G0.pm.zones[r.zone], m = R => Math.abs(R) < 0.03, att = m(r.x + r.w) ? 'g' : m(r.x - M.L) ? 'd' : m(r.y + r.d) ? 'av' : m(r.y - M.P) ? 'ar' : 'libre';
    return { nom: PUI.zoneName ? PUI.zoneName(z) : 'Zone', nature: z.nature === 'autre' ? 'autre' : z.nature, note: z.note || '', zone: true, split: true, attach: att, x: r.x, y: r.y, w: r.w, d: r.d,
      he: +M.He, hf: +M.Hf, toit: M.toit || '2pans', faitage: M.faitage || 'x', D: M.D, ite: z.fin === 'ite', fin: z.fin || 'non', sousToit: false };
  }
  async function pmValidate() {
    const G0 = pgData(), pm = G0.pm; if (!pm) return false;
    const P = pm.poly.map(p => ({ x: p[0], y: p[1] })), n = P.length, L = i => Math.hypot(P[(i + 1) % n].x - P[i].x, P[(i + 1) % n].y - P[i].y);
    const av = pm.edges.map((e, i) => i).filter(i => pm.edges[i].fac === 'avant').sort((a, b) => L(b) - L(a))[0];
    if (av == null) { echo('⚠ Plan masse : indique au moins un trait « Face avant ».'); return false; }
    const pk = pmPick([P], { a: P[av], b: P[(av + 1) % n] }, G0.rep && G0.rep.map); if (!pk || !pk.R0) { echo('⚠ Plan masse : impossible de découper ce contour en volumes avec cette face avant.'); return false; }
    pushHistory();
    const zDone = pmZonesCarve(pk.R0, pm), zMiss = (pm.zones || []).length - zDone.length;
    const msg = pmApply(pk.R0, 'plan masse (cadastre corrigé)', { polys: [P], manual: true });
    if (n === 4 && !(G0.vol.annexes || []).length) {   // maison rectangulaire : Longueur / Profondeur = les cotes tapées au ① (sinon la longueur du trait)
      const vl = i => Math.round((pm.edges[i].cote > 0 ? pm.edges[i].cote : L(i) / 1000) * 100) / 100, pg = (av + 1) % 4;
      G0.maison.L = vl(av); G0.maison.P = vl(pg);
      if (!(pm.edges[pg].cote > 0) && pm.edges[(av + 3) % 4].cote > 0) G0.maison.P = vl((av + 3) % 4);
    }
    pmFinToViews(G0);
    (G0.vol.annexes || []).forEach((a, j) => { if (!a.zone) return; PG_VIEWS.forEach(([vk]) => { const V = G0.vues[vk]; if (V) { V.fin = V.fin || {}; V.fin['a' + j] = a.fin || 'non'; } }); });   // zone = SA finition sur toutes ses faces
    if (zMiss > 0) echo('⚠ ' + zMiss + ' zone(s) découpée(s) n’ont pas pu être posées sur un volume (coupe trop près d’un angle ?) — vérifie leur cote.');
    pm.ok = true; pm.dirty = false; pm.okAt = Date.now();
    dirtySinceSave = true; await pgGenerate(false);
    const nb = pm2Place(G0);
    pgRender(); if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    const own = nb && pm2Own;
    echo('✔ Plan masse validé — ' + msg + (own ? ' · pas de tableau « DPC02 - MASSE » dans l’Objet : plan masse AVANT + APRÈS posé dans 2 cadres à part (' + (pgBoard() ? 'au-dessus du tableau DPC04' : 'à droite du dessin') + ') — 🎯 « Voir le plan masse ».' : nb ? ' · posé dans le tableau « DPC02 - MASSE » (' + nb + ' cases : avant + après).' : ''));
    return true;
  }
  // ---- DP2 : le plan masse corrigé posé dans chaque CADRE du tableau « DPC02 - MASSE » (rangée du haut = avant, du bas = après)
  function pm2Frames() {
    const tt = scene.entities.find(e => e.type === 'text' && !e.pm2 && /^\s*DPC02\b/i.test(e.text || '') && e.points && e.points[0]); if (!tt) return [];
    const t0 = tt.points[0], nx = scene.entities.filter(e => e.type === 'text' && /^\s*DPC0[3-9]\b/i.test(e.text || '') && e.points && e.points[0] && e.points[0].x > t0.x + 1000 && Math.abs(e.points[0].y - t0.y) < 8000).map(e => e.points[0].x).sort((a, b) => a - b)[0] || t0.x + 210000;
    const cad = scene.layers.filter(l => /^CADRES$/i.test(l.name)).map(l => l.id), fr = [];
    scene.entities.forEach(e => { if (cad.indexOf(e.layer) < 0 || !e.points || e.points.length < 4 || (e.type !== 'polyline' && e.type !== 'rect')) return;
      const xs = e.points.map(q => q.x), ys = e.points.map(q => q.y), b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      if (b[2] - b[0] < 5000 || b[3] - b[1] < 5000 || b[0] < t0.x - 60000 || b[2] > nx - 300 || b[3] > t0.y || b[1] < t0.y - 900000) return;
      if (fr.some(f => Math.abs(f[0] - b[0]) < 50 && Math.abs(f[1] - b[1]) < 50 && Math.abs(f[2] - b[2]) < 50)) return; fr.push(b); });
    // par largeur de cadre (une échelle) : le plus haut = AVANT, le suivant = APRÈS
    const grp = {}; fr.forEach(b => { const k = Math.round((b[2] - b[0]) / 500); (grp[k] = grp[k] || []).push(b); });
    const out = []; Object.values(grp).forEach(L => L.sort((a, b) => b[3] - a[3]).forEach((b, i) => out.push({ b, apres: i % 2 === 1 }))); return out;
  }
  function pmClipSegs(pts, closed, r) {   // morceaux de polyligne dans le rectangle r = [x0,y0,x1,y1]
    const out = []; let cur = null; const n = pts.length, m = closed ? n : n - 1;
    for (let i = 0; i < m; i++) { const a = pts[i], b = pts[(i + 1) % n]; let t0 = 0, t1 = 1; const dx = b.x - a.x, dy = b.y - a.y, p = [-dx, dx, -dy, dy], q = [a.x - r[0], r[2] - a.x, a.y - r[1], r[3] - a.y]; let ok = true;
      for (let k = 0; k < 4 && ok; k++) { if (p[k] === 0) { if (q[k] < 0) ok = false; } else { const t = q[k] / p[k]; if (p[k] < 0) { if (t > t1) ok = false; else if (t > t0) t0 = t; } else { if (t < t0) ok = false; else if (t < t1) t1 = t; } } }
      if (!ok) { cur = null; continue; } const A = { x: a.x + dx * t0, y: a.y + dy * t0 }, B = { x: a.x + dx * t1, y: a.y + dy * t1 };
      if (cur && t0 === 0) cur.push(B); else { cur = [A, B]; out.push(cur); } if (t1 < 1) cur = null; }
    return out;
  }
  function pmClipPoly(pts, r) {   // polygone (hachure) coupé au rectangle
    let P = pts; const edges = [[q => q.x >= r[0], (a, b) => ({ x: r[0], y: a.y + (b.y - a.y) * (r[0] - a.x) / (b.x - a.x) })], [q => q.x <= r[2], (a, b) => ({ x: r[2], y: a.y + (b.y - a.y) * (r[2] - a.x) / (b.x - a.x) })], [q => q.y >= r[1], (a, b) => ({ x: a.x + (b.x - a.x) * (r[1] - a.y) / (b.y - a.y), y: r[1] })], [q => q.y <= r[3], (a, b) => ({ x: a.x + (b.x - a.x) * (r[3] - a.y) / (b.y - a.y), y: r[3] })]];
    edges.forEach(([ins, cut]) => { const O = []; P.forEach((b, i) => { const a = P[(i - 1 + P.length) % P.length]; if (ins(b)) { if (!ins(a)) O.push(cut(a, b)); O.push(b); } else if (ins(a)) O.push(cut(a, b)); }); P = O; });
    return P.length >= 3 ? P : null;
  }
  // ITE / D3 autour de la maison (après travaux) : contour décalé de l'épaisseur de CHAQUE trait (0 = rien), retours aux bouts
  function pmFinLines(P, edges, M) {
    const n = P.length, N = PUI.pmNorms(P.map(p => [p.x, p.y])), d = i => edges[i].fin === 'ite' ? (+M.ite || 0) * 1000 : edges[i].fin === 'd3' ? (+M.d3 || 0) * 1000 : 0, out = [];
    const off = (i, k) => ({ x: P[i].x + N[i][0] * k, y: P[i].y + N[i][1] * k }), U = i => { const b = P[(i + 1) % n]; return { x: b.x - P[i].x, y: b.y - P[i].y }; };
    const meet = (i, j) => {   // sommet entre le trait i et le trait suivant j : croisement de leurs lignes décalées
      const p = off(i, d(i)), u = U(i), q = { x: P[j].x + N[j][0] * d(j), y: P[j].y + N[j][1] * d(j) }, v = U(j), den = u.x * v.y - u.y * v.x;
      if (Math.abs(den) < 1e-6 * Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) return { x: P[j].x + N[i][0] * d(i), y: P[j].y + N[i][1] * d(i) };
      const t = ((q.x - p.x) * v.y - (q.y - p.y) * v.x) / den; return { x: p.x + u.x * t, y: p.y + u.y * t }; };
    const V = P.map((p, j) => meet((j - 1 + n) % n, j));
    for (let i = 0; i < n; i++) { if (!(d(i) > 0)) continue; const j = (i + 1) % n, a = V[i], b = V[j];
      out.push({ fin: edges[i].fin, pts: [a, b] });
      if (!(d((i - 1 + n) % n) > 0)) out.push({ fin: edges[i].fin, pts: [{ x: P[i].x, y: P[i].y }, a] });   // retour sur le mur voisin sans finition
      if (!(d(j) > 0)) out.push({ fin: edges[i].fin, pts: [b, { x: P[j].x, y: P[j].y }] }); }
    return out;
  }
  // pas de tableau DPC02 dans l'Objet : 2 cadres posés à nous (AVANT à gauche, APRÈS à droite), au-dessus du tableau DPC04
  // s'il existe, sinon à droite du dessin, à l'échelle réelle, centrés sur la parcelle (ils sont refaits à chaque validation)
  function pm2OwnFrames(pm) {
    const C = pm.ctx || {}, pts = pm.poly.concat(...(C.mine || [])), xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    const w = Math.max(30000, Math.max(...xs) - Math.min(...xs) + 16000), h = Math.max(24000, Math.max(...ys) - Math.min(...ys) + 16000), c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    let x0, yTop; const bd = pgBoard(), t4 = bd && scene.entities.find(e => e.type === 'text' && /DPC?\s*0?4/i.test(e.text || '') && /FA[CÇ]ADE/i.test(e.text || ''));
    if (t4) { x0 = t4.points[0].x; yTop = R._bbox(t4)[3] + 25000 + h; }   // AU-DESSUS du titre du tableau DPC04 (rien n'y est dessiné), côte à côte
    else { let a = -1e18, b = 1e18; scene.entities.filter(e => !e._lib && !e.pm2 && !e.dp3).forEach(e => { const q = R._bbox(e); if (q[0] < -1e16) return; a = Math.max(a, q[2]); b = Math.min(b, q[1]); }); x0 = a > -1e17 ? a + 30000 : 0; yTop = b < 1e17 ? b + h : 0; }
    return [0, 1].map(k => ({ b: [x0 + k * (w + 10000), yTop - h, x0 + k * (w + 10000) + w, yTop], apres: k === 1, own: true, c }));
  }
  // ---- DP3 : COUPE du corps principal générée automatiquement (perpendiculaire au faîtage : on voit le profil du toit)
  //   sol, fondations, murs coupés (hachurés), dalle du niveau 0, planchers d'étage, plancher des combles, toiture avec ses débords,
  //   APRÈS : ITE (bleu) / D3 (vert) sur les murs coupés ; cotes niveau 0 → égout / faîtage. Posée dans les cadres du tableau
  //   « DPC03 » de l'Objet (rangée du haut = avant, du bas = après), sinon dans 2 cadres à part au-dessus du tableau DPC04.
  const k1 = v => Math.round((+v || 0) * 1000);
  function dpFrames(n) {
    const re = new RegExp('^\\s*DPC0' + n + '\\b', 'i'), tt = scene.entities.find(e => e.type === 'text' && !e.pm2 && !e.dp3 && re.test(e.text || '') && e.points && e.points[0]); if (!tt) return [];
    const t0 = tt.points[0], nre = new RegExp('^\\s*DPC0[' + (n + 1) + '-9]\\b', 'i'), nx = scene.entities.filter(e => e.type === 'text' && nre.test(e.text || '') && e.points && e.points[0] && e.points[0].x > t0.x + 1000 && Math.abs(e.points[0].y - t0.y) < 8000).map(e => e.points[0].x).sort((a, b) => a - b)[0] || t0.x + 210000;
    const cad = scene.layers.filter(l => /^CADRES$/i.test(l.name)).map(l => l.id), fr = [];
    scene.entities.forEach(e => { if (cad.indexOf(e.layer) < 0 || !e.points || e.points.length < 4 || (e.type !== 'polyline' && e.type !== 'rect')) return;
      const xs = e.points.map(q => q.x), ys = e.points.map(q => q.y), b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      if (b[2] - b[0] < 5000 || b[3] - b[1] < 5000 || b[0] < t0.x - 60000 || b[2] > nx - 300 || b[3] > t0.y || b[1] < t0.y - 900000) return;
      if (fr.some(f => Math.abs(f[0] - b[0]) < 50 && Math.abs(f[1] - b[1]) < 50 && Math.abs(f[2] - b[2]) < 50)) return; fr.push(b); });
    const grp = {}; fr.forEach(b => { const k = Math.round((b[2] - b[0]) / 500); (grp[k] = grp[k] || []).push(b); });
    const out = []; Object.values(grp).forEach(L => L.sort((a, b) => b[3] - a[3]).forEach((b, i) => out.push({ b, apres: i % 2 === 1 }))); return out;
  }
  // vk = côté d'où l'on regarde la coupe (colonne du tableau) : façade avant / arrière = coupe LONGITUDINALE (le long de la façade),
  //   pignon = coupe TRANSVERSALE ; orientée comme l'élévation de ce côté (gauche / droite identiques)
  function dp3Dir(G0) { const RF = PUI.roofFn ? PUI.roofFn(G0.maison || {}) : null; return RF && (RF.pan('avant') || (!RF.pan('pignon-g') && (G0.maison || {}).faitage !== 'y')) ? 'pignon-d' : 'avant'; }
  function dp3Geom(G0, vk) {   // profil de la coupe (mm) : t = abscisse le long de la coupe (0 = nu extérieur du mur de gauche), z depuis le NIVEAU 0
    const M = G0.maison || {}, k = v => Math.round((+v || 0) * 1000), RF = PUI.roofFn ? PUI.roofFn(M) : null; if (!RF) return null;
    const alongY = vk === 'pignon-g' || vk === 'pignon-d', W = k(alongY ? RF.P : RF.L), mid = (alongY ? RF.L : RF.P) / 2, Wm = W / 1000;
    const at = t => { const u = t / 1000; return vk === 'avant' ? [u, mid] : vk === 'arriere' ? [Wm - u, mid] : vk === 'pignon-g' ? [mid, Wm - u] : [mid, u]; };
    const zr = t => RF.z(...at(Math.max(0, Math.min(W, t)))) * 1000, flat = RF.t === 'plat' || RF.Hf <= RF.He + 0.01;
    const sd0 = { avant: ['pignon-g', 'pignon-d'], arriere: ['pignon-d', 'pignon-g'], 'pignon-g': ['arriere', 'avant'], 'pignon-d': ['avant', 'arriere'] }[vk], Dz = flat ? null : pgDs(M, k), D0 = flat ? 0 : Math.max(0, k(M.D == null ? 0.5 : M.D));
    const DL = Dz ? Dz[sd0[0]] : D0, DR = Dz ? Dz[sd0[1]] : D0, D = Math.max(DL, DR), z0 = zr(0), zW = zr(W), s0 = (zr(20) - zr(10)) / 10, sW = (zr(W - 10) - zr(W - 20)) / 10;   // débord PAR FAÇADE (M.Ds) : gauche / droite de la coupe
    const N = Math.max(8, Math.min(80, Math.round(W / 250))), top = []; top.push([-DL, z0 - s0 * DL]); for (let i = 0; i <= N; i++) { const t = W * i / N; top.push([t, zr(t)]); } top.push([W + DR, zW + sW * DR]);
    const pts = top.filter((q, i) => i === 0 || i === top.length - 1 || Math.abs(q[1] - (top[i - 1][1] + top[i + 1][1]) / 2) > 0.5);   // seulement les cassures
    const sides = { avant: ['pignon-g', 'pignon-d'], arriere: ['pignon-d', 'pignon-g'], 'pignon-g': ['arriere', 'avant'], 'pignon-d': ['avant', 'arriere'] }[vk], et = Array.isArray(M.etages) ? M.etages.map(v => k(v)).filter(v => v > 0) : [], He = k(RF.He);
    const lv = []; let z = He; for (let i = et.length - 1; i >= 0; i--) { z -= et[i]; if (z > 1800) lv.unshift(z); }   // planchers des étages
    const zm = Math.max(...top.slice(1, -1).map(q => q[1])), um = top.slice(1, -1).filter(q => q[1] > zm - 1).map(q => q[0]);
    return { W, D, DL, DR, top: pts, zmax: zm, umax: (Math.min(...um) + Math.max(...um)) / 2, zw: [z0, zW], He, Hf: k(RF.Hf), Hs: Math.max(0, k(M.Hs)), lv, flat, sides, ite: k(M.ite) > 0 ? k(M.ite) : 140, d3: Math.max(10, k(M.d3 == null ? 0.01 : M.d3)) };
  }
  function dp3Place(G0) {
    pgSpace();
    scene.entities = scene.entities.filter(e => !e.dp3); selected = selected.filter(e => !e.dp3);
    const dir0 = dp3Dir(G0), g0 = dp3Geom(G0, dir0); if (!g0 || !(g0.W > 500)) return 0;
    const M = G0.maison || {}, main = pgBoxes(M, v => Math.round((+v || 0) * 1000)).find(b => b.main), finOf = vk => main ? pgFin(pgEff(vk), main) : '';
    const wTot = Math.max(g0.W, k1(M.L), k1(M.P)) + 2 * g0.D + 9000, hTot = g0.Hs + Math.max(g0.Hf, g0.He) + 5500;
    let F = dpFrames(3), own = false;
    if (F.length) {   // colonne de chaque cadre : le titre (FAÇADE AVANT, PIGNON GAUCHE…) au-dessus, dans la largeur du cadre
      const T = scene.entities.filter(e => e.type === 'text' && !e.dp3 && e.points && e.points[0]);
      F.forEach(f => { let best = null, bd = Infinity; PG_VIEWS.forEach(([vk]) => T.forEach(e => { if (!PG_LABEL[vk].test(e.text || '')) return; const q = e.points[0]; if (q.y < f.b[3] || q.x < f.b[0] - 8000 || q.x > f.b[2] + 8000) return; const d = q.y - f.b[3]; if (d < bd) { bd = d; best = vk; } })); f.vk = best || dir0; }); }
    if (!F.length) { own = true;   // pas de tableau DPC03 : 2 cadres à nous, au-dessus du DP2 / du tableau DPC04, sinon à droite du dessin
      const bd = pgBoard(), t4 = bd && scene.entities.find(e => e.type === 'text' && /DPC?\s*0?4/i.test(e.text || '') && /FA[CÇ]ADE/i.test(e.text || ''));
      let x0, y0;
      if (t4) { const pmY = scene.entities.filter(e => e.pm2).map(e => R._bbox(e)[3]).filter(isFinite); x0 = t4.points[0].x; y0 = Math.max(R._bbox(t4)[3], pmY.length ? Math.max(...pmY) : -1e18) + 25000; }
      else { let a = -1e18, b = 1e18; scene.entities.filter(e => !e._lib && !e.pm2 && !e.dp3).forEach(e => { const q = R._bbox(e); if (q[0] < -1e16) return; a = Math.max(a, q[2]); b = Math.min(b, q[1]); }); x0 = a > -1e17 ? a + 30000 : 0; y0 = b < 1e17 ? b - hTot - 30000 : 0; }
      F = [0, 1].map(i => ({ b: [x0 + i * (wTot + 10000), y0, x0 + i * (wTot + 10000) + wTot, y0 + hTot], apres: i === 1, vk: dir0 })); }
    const black = name => { const id = ensureLayer(name, '#000000'), l = layerById(id); if (l && /^#e8ebf2$/i.test(l.color)) l.color = '#000000'; return id; };
    const L = { cut: black('DP03 - coupe'), sol: black('DP03 - sol'), toit: black('DP03 - toit'), ite: ensureLayer('X - ISOLANT', '#1b5cff'), d3: ensureLayer('X - D3', '#00ff3f'), fr: ensureLayer('DP03 - cadres', '#8892b0') };
    const dimLay = (scene.layers.find(l => /^(cotation|c[oô]tes?)$/i.test(l.name)) || {}).id || ensureLayer('Cotation', '#ff0000');
    const ew = 200, fd = 500;   // épaisseur des murs, profondeur des fondations
    const HZ = []; if (!own) scene.entities.forEach(e => { if (e.type !== 'polyline' || e.dp3 || e.pg || e.pm2 || e._lib || !e.points) return; const p = e.points; for (let i = 1; i < p.length; i++) if (Math.abs(p[i].y - p[i - 1].y) < 2) HZ.push({ y: p[i].y, x0: Math.min(p[i].x, p[i - 1].x), x1: Math.max(p[i].x, p[i - 1].x) }); });
    const GG = {}; F.forEach(({ b, apres, vk }) => {
      const g = GG[vk] = GG[vk] || dp3Geom(G0, vk); if (!g || !(g.W > 500)) return;
      const hb = b[3] - b[1], gl = HZ.filter(h => h.x0 <= b[0] + 50 && h.x1 >= b[2] - 50 && h.y > b[1] + 0.15 * hb && h.y < b[3] - 0.15 * hb).map(h => h.y);   // trait de sol du cadre (comme DPC04)
      const tag = apres ? 'apres' : 'avant', ox = (b[0] + b[2]) / 2 - g.W / 2, oy = gl.length ? Math.min(...gl) : (b[1] + b[3]) / 2 - (g.Hs + Math.max(g.Hf, g.He)) / 2 - 600, Z = z => oy + g.Hs + z, P = (t, z) => ({ x: ox + t, y: Z(z) });
      const add = e => scene.entities.push(Object.assign({ color: null, dp3: tag }, e)), ep = g.flat ? 250 : 200;   // ep : épaisseur de la toiture
      const poly = (pts, layer, closed, pen) => add({ type: 'polyline', points: pts, closed: !!closed, layer, penMm: pen || 0.25 });
      const hatch = (pts, pat, sp) => add({ type: 'hatch', points: pts, pattern: pat, spacingMm: sp || 120, angleDeg: 45, layer: L.cut });
      const rect = (t0, t1, za, zb) => [P(t0, za), P(t1, za), P(t1, zb), P(t0, zb)];
      // sol (+ terre hachurée sous le sol)
      const gx0 = -g.DL - 2500, gx1 = g.W + g.DR + 2500, gy = -g.Hs;
      poly([P(gx0, gy), P(gx1, gy)], L.sol, false, 0.35);
      [[gx0, -ew], [g.W + ew, gx1]].forEach(([a, c]) => hatch(rect(a, c, gy - 300, gy), 'lines', 150));
      // murs coupés (avec fondations) jusqu'au haut du mur de chaque côté
      [[0, ew, g.zw[0]], [g.W - ew, g.W, g.zw[1]]].forEach(([a, c, zt]) => { const pl = rect(a, c, gy - fd, g.flat ? zt + 300 : zt - ep); /* toit plat : acrotère */ poly(pl, L.cut, true, 0.35); hatch(pl, 'lines', 100); });
      // dalle du niveau 0 + planchers d'étage + plancher des combles
      const slab = (za, zb) => { const pl = rect(ew, g.W - ew, za, zb); poly(pl, L.cut, true, 0.35); hatch(pl, 'cross', 150); };
      slab(-200, 0); g.lv.forEach(z => slab(z - 200, z)); if (!g.flat) slab(g.He - ep - 180, g.He - ep);   // plancher des combles (haut des murs gouttereaux)
      if (g.Hs > 250) hatch(rect(ew, g.W - ew, gy, -200), 'lines', 250);   // vide sanitaire / remblai sous la dalle
      // toiture : dessous = profil des murs / chevrons, dessus = + 200 (ou dalle de toit plat)
      const tp = g.top.map(q => P(q[0], q[1])), bt = g.top.slice().reverse().map(q => P(q[0], q[1] - ep));   // dessus = profil (égout / faîtage comme sur les façades), épaisseur vers le bas
      if (g.flat) { const pl = rect(ew, g.W - ew, g.He - ep, g.He); poly(pl, L.toit, true, 0.35); hatch(pl, 'cross', 150); }
      else { const pl = tp.concat(bt); poly(pl, L.toit, true, 0.35); add({ type: 'hatch', points: pl, pattern: 'tuiles', spacingMm: 120, angleDeg: 0, layer: L.toit }); }
      // APRÈS : isolant / enduit sur les murs coupés
      if (apres) g.sides.forEach((vk, i) => { const F2 = finOf(vk); if (F2 !== 'ite' && F2 !== 'd3') return; const e = F2 === 'ite' ? g.ite : g.d3, zb = ((pgData().vues[vk] || {}).iteBas === 'sol') ? -g.Hs : 0, zt = g.zw[i];
        const pl = i === 0 ? rect(-e, 0, zb, zt) : rect(g.W, g.W + e, zb, zt); poly(pl, F2 === 'ite' ? L.ite : L.d3, true, 0.35); });
      // cotes : niveau 0 → égout et → faîtage (à gauche), largeur (dessous)
      const xl = -g.DL - 1200, zE = g.He, eav = g.flat || Math.min(Math.abs(g.zw[0] - zE), Math.abs(g.zw[1] - zE)) < 60, zF = g.zmax, rid = !g.flat && Math.abs(zF - g.Hf) < 60;   // égout coté seulement s'il est coupé (pas en coupe longitudinale)
      if (eav) add({ type: 'dim', points: [P(-g.DL, 0), P(-g.DL, zE)], offMm: -1200, layer: dimLay });
      if (rid) add({ type: 'dim', points: [P(-g.DL, 0), P(-g.DL, zF)], offMm: -2600, layer: dimLay });
      const eL = apres && (finOf(g.sides[0]) === 'ite' || finOf(g.sides[0]) === 'd3') ? (finOf(g.sides[0]) === 'ite' ? g.ite : g.d3) : 0, eR = apres && (finOf(g.sides[1]) === 'ite' || finOf(g.sides[1]) === 'd3') ? (finOf(g.sides[1]) === 'ite' ? g.ite : g.d3) : 0;
      add({ type: 'dim', points: [P(-eL, gy), P(g.W + eR, gy)], offMm: -1500, layer: dimLay });
      const th = 220; add({ type: 'text', points: [P(xl - 1900, 0)], text: '±0,00', hMm: th, angleDeg: 0, align: 'right', valign: 'middle', layer: L.cut });
      poly([P(-g.DL - 400, 0), P(-ew, 0)], L.cut, false, 0.18);
      const fm = v => (Math.round(v / 10) / 100).toFixed(2).replace('.', ',');
      if (eav) add({ type: 'text', points: [P(g.W + g.DR + 400, zE)], text: 'égout +' + fm(zE), hMm: th, angleDeg: 0, align: 'left', valign: 'middle', layer: L.cut });
      if (rid) add({ type: 'text', points: [P(g.umax, zF + 450)], text: 'faîtage +' + fm(zF), hMm: th, angleDeg: 0, align: 'center', valign: 'middle', layer: L.cut });
      if (own) { poly([{ x: b[0], y: b[1] }, { x: b[2], y: b[1] }, { x: b[2], y: b[3] }, { x: b[0], y: b[3] }], L.fr, true);
        add({ type: 'text', points: [{ x: b[0], y: b[3] + 700 }], text: 'DPC03 - PLAN EN COUPE — ' + (apres ? 'APRÈS TRAVAUX' : 'AVANT TRAVAUX'), hMm: 450, angleDeg: 0, layer: L.fr }); }
    });
    return F.length;
  }
  let pm2Own = false;
  function pm2Place(G0) {
    pgSpace();
    const pm = G0.pm; if (!pm) return 0; let F = pm2Frames();
    scene.entities = scene.entities.filter(e => !e.pm2); selected = selected.filter(e => !e.pm2);
    pm2Own = !F.length; if (!F.length) F = pm2OwnFrames(pm);
    if (!F.length) { markSceneDirty(); return 0; }
    const H = pm.poly.map(p => ({ x: p[0], y: p[1] })), xs = H.map(q => q.x), ys = H.map(q => q.y), hc = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    const C = pm.ctx || {}, P2 = pl => pl.map(q => ({ x: q[0], y: q[1] }));
    const L = { par: ensureLayer('DP02 - parcelles', '#4a4f5c'), mine: ensureLayer('DP02 - parcelle du projet', '#e5484d'), bat: ensureLayer('DP02 - bâtiments', '#3a3a3a'), fill: ensureLayer('DP02 - aplats', '#ffcc33'), mai: ensureLayer('DP02 - maison', '#111111'), ite: ensureLayer('X - ISOLANT', '#1b5cff'), d3: ensureLayer('X - D3', '#00ff3f') };
    const VV = PUI.pmVirt ? PUI.pmVirt(pm) : null, fins = VV && VV.Z.length ? pmFinLines(VV.P.map(p => ({ x: p[0], y: p[1] })), VV.fins.map(f => ({ fin: f })), G0.maison) : pmFinLines(H, pm.edges, G0.maison), Lim = ensureLayer('DP02 - distances limites', '#e5484d'), Vo = ensureLayer('DP02 - voirie', '#8892b0');
    // distances aux limites séparatives affichées sur le ① : AVANT depuis le mur, APRÈS depuis la face de l'ITE / de l'enduit
    const epOf = i => { const f = PUI.pmEdgeFin ? PUI.pmEdgeFin(pm, i) : (pm.edges[i] || {}).fin, M = G0.maison || {}; return f === 'ite' ? (+M.ite || 0) * 1000 : f === 'd3' ? (+M.d3 || 0) * 1000 : 0; };
    const limA = PUI.pmLimits(pm).filter(r => r.on), limB = PUI.pmLimits(pm, epOf).filter(r => limA.some(a => a.i === r.i));
    F.forEach(({ b, apres, own, c }) => {
      const cc = c || hc, dx = (b[0] + b[2]) / 2 - cc.x, dy = (b[1] + b[3]) / 2 - cc.y, mv = pl => pl.map(q => ({ x: q.x + dx, y: q.y + dy })), r = [b[0] + 10, b[1] + 10, b[2] - 10, b[3] - 10];
      const seg = (pl, closed, layer, pen, dash) => pmClipSegs(mv(pl), closed, r).forEach(s2 => scene.entities.push(Object.assign({ type: 'polyline', points: s2, closed: false, layer, color: null, penMm: pen, pm2: apres ? 'apres' : 'avant' }, dash ? { dash } : {})));
      const fill = (pl, color, layer) => { const c = pmClipPoly(mv(pl), r); if (c) scene.entities.push({ type: 'hatch', points: c, pattern: 'solid', color, opacity: 0.5, trueFill: true, spacingMm: 300, angleDeg: 45, layer, pm2: apres ? 'apres' : 'avant' }); };
      (C.par || []).forEach(pl => seg(P2(pl), true, L.par, 0.18));
      (C.bat || []).forEach(pl => { fill(P2(pl), '#ffe599', L.fill); seg(P2(pl), true, L.bat, 0.18); });
      (C.mine || []).forEach(pl => seg(P2(pl), true, L.mine, 0.35));
      fill(H, '#ffcc33', L.fill); seg(H, true, L.mai, 0.35);
      if (VV) VV.Z.forEach(o => { if (o.g.cut) seg(o.g.cut.map(q => ({ x: q[0], y: q[1] })), false, L.mai, 0.25, 'dashed');   // ✂ zone découpée (garage…) : séparation en pointillés + son nom
        const zc = o.g.poly.reduce((t, q) => ({ x: t.x + q[0] / o.g.poly.length, y: t.y + q[1] / o.g.poly.length }), { x: 0, y: 0 }), m = { x: zc.x + dx, y: zc.y + dy }, th2 = Math.max(250, Math.min(1500, (b[2] - b[0]) / 70));
        if (m.x > r[0] && m.x < r[2] && m.y > r[1] && m.y < r[3]) scene.entities.push({ type: 'text', points: [m], text: PUI.zoneName(o.z), hMm: th2 * 0.8, angleDeg: 0, align: 'center', valign: 'middle', layer: L.mai, color: null, pm2: apres ? 'apres' : 'avant' }); });
      // volumes AJOUTÉS hors du cadastre (véranda, carport… ; « projet » = après seulement) + objets ③ (balcon en pointillés, escalier et ses marches…)
      if (PUI.pmExtras) { const Lo = ensureLayer('DP02 - objets', '#555b66'); PUI.pmExtras(G0, G0.vol && G0.vol.frame, apres).forEach(e => { const pl = P2(e.pl);
        if (e.kind === 'vol') { if (!e.dash) fill(pl, '#ffcc33', L.fill); seg(pl, true, L.mai, 0.35, e.dash ? 'dashed' : null); } else seg(pl, true, Lo, 0.25, e.dash ? 'dashed' : null);
        (e.lines || []).forEach(l => seg(P2(l), false, Lo, 0.18)); }); }
      if (apres) fins.forEach(f => seg(f.pts, false, f.fin === 'd3' ? L.d3 : L.ite, 0.35));
      const th = Math.max(250, Math.min(1500, (b[2] - b[0]) / 70));
      PUI.pmRoads(pm).forEach(rd => { rd.lines.forEach((Ln, k) => seg(P2(Ln), false, Vo, 0.25, k === 1 ? 'dashed' : null));
        const m = { x: rd.lab.x + dx, y: rd.lab.y + dy }; if (rd.nom && m.x > r[0] && m.x < r[2] && m.y > r[1] && m.y < r[3]) scene.entities.push({ type: 'text', points: [m], text: rd.nom, hMm: Math.min(th, 700), angleDeg: rd.lab.ang, align: 'center', valign: 'middle', layer: Vo, color: null, pm2: apres ? 'apres' : 'avant' }); });
      if (own) { const Fr = ensureLayer('DP02 - cadres', '#8892b0'); scene.entities.push({ type: 'polyline', points: [{ x: b[0], y: b[1] }, { x: b[2], y: b[1] }, { x: b[2], y: b[3] }, { x: b[0], y: b[3] }], closed: true, layer: Fr, color: null, penMm: 0.25, pm2: apres ? 'apres' : 'avant' });
        scene.entities.push({ type: 'text', points: [{ x: b[0], y: b[3] + th * 1.8 }], text: 'DPC02 - PLAN DE MASSE — ' + (apres ? 'APRÈS TRAVAUX' : 'AVANT TRAVAUX'), hMm: th * 1.6, angleDeg: 0, layer: Fr, color: null, pm2: apres ? 'apres' : 'avant' }); }
      (apres ? limB : limA).forEach(lm => { const p = { x: lm.p[0], y: lm.p[1] }, q = { x: lm.q[0], y: lm.q[1] }, l = Math.hypot(q.x - p.x, q.y - p.y);   // seg() décale lui-même (mv)
        if (lm.edge) { const N = PUI.pmNorms(pm.poly)[lm.i], m = { x: p.x + dx + N[0] * th * 1.6, y: p.y + dy + N[1] * th * 1.6 }; if (m.x > r[0] && m.x < r[2] && m.y > r[1] && m.y < r[3]) scene.entities.push({ type: 'text', points: [m], text: 'en limite', hMm: th, angleDeg: 0, align: 'center', valign: 'middle', layer: Lim, color: null, pm2: apres ? 'apres' : 'avant' }); return; }
        if (l < 50) return;
        const ux = (q.x - p.x) / l, uy = (q.y - p.y) / l, k = th * 0.6, tg = 'pm2', v = apres ? 'apres' : 'avant';
        seg([p, q], false, Lim, 0.25, 'dashed');
        [p, q].forEach(c => seg([{ x: c.x - uy * k, y: c.y + ux * k }, { x: c.x + uy * k, y: c.y - ux * k }], false, Lim, 0.25));
        p.x += dx; p.y += dy; q.x += dx; q.y += dy;
        const m = { x: (p.x + q.x) / 2 + uy * th * 0.7, y: (p.y + q.y) / 2 - ux * th * 0.7 }; let ang = Math.atan2(uy, ux) * 180 / Math.PI; if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
        if (m.x > r[0] && m.x < r[2] && m.y > r[1] && m.y < r[3]) scene.entities.push({ type: 'text', points: [{ x: m.x, y: m.y }], text: String((Math.round(lm.d / 10) / 100).toFixed(2)).replace('.', ',') + ' m', hMm: th, angleDeg: ang, align: 'center', valign: 'middle', layer: Lim, color: null, [tg]: v }); });
    });
    markSceneDirty(); refreshLayers(); paint(); return F.length;
  }
  // ---- TRAIT D'ITE au rail de départ : il S'ARRÊTE au bord de chaque menuiserie qu'il croise (porte, baie…) et
  //      reprend de l'autre côté. Recalculé aussi pendant qu'on glisse une menuiserie (il reste collé à ses bords). ----
  var pgRails = [];
  function pgRailBuild(tags) {
    scene.entities = scene.entities.filter(e => !(e.pgRail && (!tags || tags.includes(e.pg))));
    const boxes = {};   // boîtes des menuiseries par rangée
    scene.entities.forEach(e => { if (!e.pg || !e.menu || (e.menu.pgm && (e.menu.pgm.obj != null || e.menu.pgm.ann != null)) || (tags && !tags.includes(e.pg))) return; const q = R._bbox(e), m = (boxes[e.pg] || (boxes[e.pg] = {})), g = m[e.menu.gid]; if (!g) m[e.menu.gid] = q.slice(); else { g[0] = Math.min(g[0], q[0]); g[1] = Math.min(g[1], q[1]); g[2] = Math.max(g[2], q[2]); g[3] = Math.max(g[3], q[3]); } });
    pgRails.forEach(r => {
      if (tags && !tags.includes(r.tag)) return;
      const x0 = Math.min(r.a.x, r.b.x), x1 = Math.max(r.a.x, r.b.x), yAt = x => Math.abs(r.b.x - r.a.x) < 1e-6 ? r.a.y : r.a.y + (r.b.y - r.a.y) * (x - r.a.x) / (r.b.x - r.a.x);   // rail EN PENTE si le terrain l'est (soubassement par façade)
      const cuts = Object.values(boxes[r.tag] || {}).filter(q => { const y = yAt(Math.max(x0, Math.min(x1, (q[0] + q[2]) / 2))); return q[1] < y - 0.5 && q[3] > y + 0.5 && q[2] > x0 && q[0] < x1; }).map(q => [q[0], q[2]]).sort((a, b) => a[0] - b[0]);
      let x = x0; const segs = [];
      cuts.forEach(c => { if (c[0] > x + 1) segs.push([x, c[0]]); x = Math.max(x, c[1]); }); if (x1 > x + 1) segs.push([x, x1]);
      segs.forEach(sg => scene.entities.push({ type: 'polyline', points: [{ x: sg[0], y: yAt(sg[0]) }, { x: sg[1], y: yAt(sg[1]) }], closed: false, layer: r.layer, color: null, penMm: 0.01, pg: r.tag, pgRail: 1 }));
    });
    markSceneDirty();
  }
  // ---- MODE CRÉATION DE PLANS (page ouverte ici ou en fenêtre séparée) ----
  // Bandeau « 🏗 MODE CRÉATION DE PLANS » à côté de QlygoCAD. Dans ce mode, chaque menuiserie générée est
  // UN SEUL BLOC : la souris s'en approche -> cadre orange ; glisser = gauche / droite ; Maj + glisser = haut / bas ;
  // la même menuiserie bouge EN DIRECT dans la rangée AVANT et la rangée APRÈS. Hors de ce mode : traits classiques.
  var pgMDrag = null, pgHover = null, pgOrigins = {}, pgRowHot = null;   // var : lus par les gestionnaires souris déclarés plus haut
  function pgExclFit() { const tb = document.querySelector('.titlebar'); document.documentElement.style.setProperty('--pg-top', (tb ? Math.round(tb.getBoundingClientRect().bottom) : 46) + 'px'); }
  window.addEventListener('resize', () => { const pan = $('plansPanel'); if (pan && pan.classList.contains('open')) pgExclFit(); });
  function pgModeOn() { return objSpace === 'plans'; }
  function pgModeOpen() { const pan = $('plansPanel'); return !!((pan && pan.classList.contains('open')) || pgWinOpen); }   // MODE CRÉATION DE PLANS = on travaille dans l'« 🏗 Objet plans »
  function pgModeSync() {
    let b = $('planBadge');
    if (!b) { const tb = document.querySelector('.titlebar'), ref = $('baseBadge'); if (!tb) return; b = document.createElement('span'); b.id = 'planBadge'; b.className = 'plan-badge'; b.innerHTML = '🏗 MODE CRÉATION DE PLANS <button data-b="page" title="Rouvrir la page Création de plans">📋 Page</button><button data-b="quit" title="Revenir au dessin classique (son propre Objet, ses propres PDF)">✏ Dessin classique</button>'; tb.insertBefore(b, ref ? ref.nextSibling : null); b.querySelector('[data-b="quit"]').onclick = pgModeQuit; b.querySelector('[data-b="page"]').onclick = () => openPlansPanel(); }
    { const pan = $('plansPanel'), pb = b.querySelector('[data-b="page"]'); if (pb) pb.style.display = pan && pan.classList.contains('open') ? 'none' : ''; }
    const on = pgModeOn(); b.style.display = on ? '' : 'none'; if (!on && pgHover) { pgHover = null; cv.style.cursor = 'none'; paintOverlay(); }
  }
  function pgModeQuit() { if (qtPlansOnly()) return; const pan = $('plansPanel'); if (pan) pan.classList.remove('open'); if (pgWinOpen) { pgSend({ t: 'close' }); pgWinOpen = false; } spaceSwap('classic'); pgModeSync(); echo('✏ Retour au DESSIN CLASSIQUE : son propre Objet (📐 Objet) et ses propres PDF — rien à valider dans la Création de plans.'); }
  // ======================= 2 ESPACES OBJET (Quentin, 11/12) =======================
  // 📐 Objet = DESSIN CLASSIQUE (tes traits, tes PDF) · 🏗 Objet plans = CRÉATION DE PLANS (les plans générés, ses PDF).
  // Les deux sont dans le même fichier mais ne se mélangent jamais : scene.entities = l'espace ACTIF, l'autre attend
  // dans spaceStash (avec son propre Ctrl+Z). L'Objet plans naît comme une COPIE DE TON TABLEAU (cadres, titres, zones
  // liées, rose des vents) sans tes dessins ; les plans générés s'y posent dans les bonnes cases (DP2, DP3, DP4).
  var objSpace = 'classic', spaceStash = null;
  function pgSpace() { if (objSpace !== 'plans') spaceSwap('plans'); }
  function spaceSwap(to) {
    if (to === objSpace) return false;
    if (to === 'plans' && !spaceStash) spaceStash = { ents: spaceInitPlans(), history: [], redo: [] };
    if (!spaceStash) spaceStash = { ents: [], history: [], redo: [] };
    const cur = { ents: scene.entities, history, redo: redoStack };
    scene.entities = spaceStash.ents; history = spaceStash.history; redoStack = spaceStash.redo; spaceStash = cur; objSpace = to;
    selected = []; resetTransient(); markSceneDirty(); pgMenuCache = null; lnkLastV = -1; lnkSig = null;
    if (typeof renderPageTabs === 'function') renderPageTabs(); pgModeSync();
    try { lnkSync(); } catch (e) { }   // point de départ de la recopie de cet Objet (rien n'est recopié tant que le haut ne change pas)
    if (activePage === 'model') paint(); else paintPage();
    return true;
  }
  // 1re entrée en création de plans : copie du TABLEAU du dessin classique (sans le contenu des cases) ; ce que la création de
  // plans avait déjà posé dans le dessin classique (plans générés, DP2, DP3) DÉMÉNAGE dans l'Objet plans.
  function spaceInitPlans() {
    const C = scene.entities, gen = e => e.pg || e.pm2 || e.dp3, moved = C.filter(gen), BD = boardCells(C);
    let keep = [];
    if (BD) { const bb = BD.bbox, inBB = b => b[0] >= bb[0] && b[2] <= bb[2] && b[1] >= bb[1] && b[3] <= bb[3];
      keep = C.filter(e => !gen(e) && !e.lnk && !e._lib && inBB(R._bbox(e)) && !(BD.cellOf(e) && !lnkDecor(e))); }
    if (moved.length) { scene.entities = C.filter(e => !gen(e)); history = []; redoStack = []; echo('🏗 ' + moved.length + ' trait(s) des plans générés quittent le dessin classique : ils vivent désormais dans l’« 🏗 Objet plans ».'); }
    const out = refClone(keep).map(e => { delete e._bb; return e; }).concat(moved);
    echo(BD ? '🏗 Objet plans créé : copie de ton tableau (' + BD.blocks.map(b => b.name).join(', ') + ') — les plans générés s’y posent dans les bonnes cases.' : '🏗 Objet plans créé (pas de tableau DPC02 / DPC04 trouvé dans le dessin classique : les plans se posent dans leurs propres cadres).');
    return out;
  }
  // ---- TABLEAU DES PLANS : blocs titrés « DPC02 / DPC03 / DPC04 », colonnes (titres FAÇADE AVANT…), rangées ----
  //   rangées = intervalles entre les traits qui traversent TOUT le bloc ; un trait de sol au milieu d'une rangée (demi-pas)
  //   ne la coupe pas. Rangées de haut en bas : 0 = AVANT, 1 = APRÈS (les rangées où l'on dessine), puis les bandes
  //   d'échelle (2-3, 4-5, …) : rangée 2k + s = copie de la rangée s.
  const LNK_DECOR = /CADRE|QUADRILL|NORD|ZONES?\s*LI|AIDE|OUTILS|ENTETE|CARTOUCHE|^page$/i;
  function lnkDecor(e) { if (e.mepTarget || e.layer === 'mep-zones') return true; const l = scene.layers.find(x => x.id === e.layer); return !!(l && LNK_DECOR.test(l.name || '')); }
  function boardCells(ents) {
    ents = ents || scene.entities;
    const T = ents.filter(e => e.type === 'text' && !e.pg && !e.pm2 && !e.dp3 && !e.lnk && e.points && e.points[0] && /^\s*DPC?\s*0?([234])\b/i.test(e.text || ''));
    if (!T.length) return null;
    const H = [], Vt = [];
    for (const e of ents) { if (e.type !== 'polyline' || e.pg || e.pm2 || e.dp3 || e.lnk || e.mepTarget || e._lib || !e.points) continue; const p = e.points.concat(e.closed && e.points.length > 2 ? [e.points[0]] : []);
      for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i]; if (Math.abs(a.y - b.y) < 2 && Math.abs(a.x - b.x) > 1000) H.push({ y: (a.y + b.y) / 2, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x) }); else if (Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) > 1000) Vt.push({ x: (a.x + b.x) / 2, y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) }); } }
    const spans = (x0, x1, yMax) => { const by = {}; H.forEach(h => { if (h.y >= yMax) return; const k = Math.round(h.y / 3); (by[k] = by[k] || []).push(h); });   // traits (même en morceaux) qui couvrent tout [x0, x1]
      return Object.values(by).filter(L => { L.sort((a, b) => a.x0 - b.x0); let c = x0 + 60; for (const h of L) { if (h.x0 > c) break; c = Math.max(c, h.x1); } return c >= x1 - 60; }).map(L => L[0].y).sort((a, b) => b - a); };
    const blocks = [];
    T.forEach(t => { const tb = R._bbox(t), cx = (tb[0] + tb[2]) / 2, ty = tb[1];
      const vs = Vt.filter(v => v.y1 >= ty - 4000 && v.y0 < ty - 20000), lf = vs.filter(v => v.x <= cx).sort((a, b) => b.x - a.x)[0], rt = vs.filter(v => v.x >= cx).sort((a, b) => a.x - b.x)[0];
      if (!lf || !rt || rt.x - lf.x < 10000) return;
      const hs = spans(lf.x, rt.x, ty); if (hs.length < 3) return;
      const gaps = hs.slice(1).map((y, i) => hs[i] - y), g = gaps.slice().sort((a, b) => b - a).find(v => gaps.filter(w => Math.abs(w - v) < v * 0.04).length >= 2) || Math.max(...gaps);
      const rows = []; let bot = hs[hs.length - 1], acc = 0;
      for (let i = hs.length - 2; i >= 0; i--) { acc = hs[i] - bot; if (acc >= 0.85 * g) { rows.unshift([bot, hs[i]]); bot = hs[i]; } }
      if (rows.length < 2) return;
      // colonnes : titres sous le titre du bloc et au-dessus de la 1re rangée (FAÇADE AVANT…), bornés par les traits qui montent jusqu'à eux
      const top = rows[0][1], cols = [];
      ents.forEach(e => { if (e === t || e.type !== 'text' || e.lnk || e.pg || !e.points || !e.points[0]) return; const b = R._bbox(e), lx = (b[0] + b[2]) / 2, ly = (b[1] + b[3]) / 2;
        if (lx < lf.x || lx > rt.x || ly < top || ly > ty) return;
        const v2 = Vt.filter(v => v.x >= lf.x - 2 && v.x <= rt.x + 2 && v.y1 >= ly - 1 && v.y0 <= rows[1][0] + 60), a = v2.filter(v => v.x <= lx).sort((p, q) => q.x - p.x)[0], c = v2.filter(v => v.x >= lx).sort((p, q) => p.x - q.x)[0];
        if (a && c && c.x - a.x > 3000 && !cols.some(k => Math.abs(k[0] - a.x) < 50)) cols.push([a.x, c.x]); });
      if (!cols.length) cols.push([lf.x, rt.x]); cols.sort((p, q) => p[0] - q[0]);
      blocks.push({ name: (t.text || '').trim().split(/\s+/)[0], x0: lf.x, x1: rt.x, ty: tb[3], rows, cols }); });
    if (!blocks.length) return null;
    const bbox = [Math.min(...blocks.map(b => b.x0)) - 80000, Math.min(...blocks.map(b => b.rows[b.rows.length - 1][0])) - 2000, Math.max(...blocks.map(b => b.x1)) + 2000, Math.max(...blocks.map(b => b.ty)) + 20000];
    const tol = 30, cellOf = e => { const b = R._bbox(e); for (const B of blocks) { if (b[0] < B.x0 - tol || b[2] > B.x1 + tol) continue;
        for (let c = 0; c < B.cols.length; c++) { const C = B.cols[c]; if (b[0] < C[0] - tol || b[2] > C[1] + tol) continue;
          for (let r = 0; r < B.rows.length; r++) { const Rw = B.rows[r]; if (b[1] >= Rw[0] - tol && b[3] <= Rw[1] + tol) return { B, c, r }; } } } return null; };
    return { blocks, bbox, cellOf };
  }
  // ---- RECOPIE AUTOMATIQUE : rangées AVANT / APRÈS -> les cases du dessous (1:100, 1:150, 1:200…), dans les DEUX Objets ----
  //   copies VERROUILLÉES (e.lnk : ni déplaçables ni modifiables) refaites à chaque changement des rangées du haut ;
  //   les plans posés case par case par la création de plans (DP2 / DP3) ne sont ni recopiés ni retirés.
  var lnkLastV = -1, lnkBusy = false, lnkSig = null;
  const lnkSt = () => (scene.lnkOn || (scene.lnkOn = {}));
  function lnkSync(force) {
    if (lnkBusy) return; const on = lnkSt()[objSpace]; if (on === false) return;
    const BD = boardCells(); if (!BD || !BD.blocks.some(B => B.rows.length > 2)) { lnkLastV = scene._v; return; }
    const own = e => !e.lnk && !e.pm2 && !e.dp3 && !e._lib && !lnkDecor(e), src = [], low = [];
    for (const e of scene.entities) { if (!own(e)) continue; const c = BD.cellOf(e); if (!c) continue; (c.r < 2 ? src : low).push([e, c]); }
    // empreinte des rangées du haut (+ du tableau) : on ne recopie QUE si elles ont changé
    const sig = BD.blocks.map(B => B.name + B.rows.map(r => r.map(Math.round).join(',')).join('|') + '/' + B.cols.map(c => c.map(Math.round).join(',')).join('|')).join('#') + '§' + src.map(([e, c]) => c.B.name + c.c + '.' + c.r + JSON.stringify(e, (k, v) => (k === 'points' || k === 'center' || k === '_bb' || k === 'pgHm') ? undefined : v) + e.points.map(p => Math.round(p.x) + ',' + Math.round(p.y)).join(';') + (e.center ? '@' + Math.round(e.center.x) + ',' + Math.round(e.center.y) : '')).join('~');
    const nl = scene.entities.reduce((n, e) => n + (e.lnk ? 1 : 0), 0);
    if (!force && lnkSig === null) { lnkSig = sig; if (on !== true || nl) { lnkLastV = scene._v; return; } }   // ouverture du fichier / changement d'Objet : point de départ, rien à demander
    if (!force && sig === lnkSig && (on !== true || nl || !src.length)) { lnkLastV = scene._v; return; }
    lnkSig = sig;
    if (on === undefined) {   // 1re fois dans cet Objet : les cases du dessous seront REMPLACÉES par la copie (confirmation si elles ont déjà quelque chose)
      if (low.length && !force && !window.confirm('🔁 Recopie automatique (' + (objSpace === 'plans' ? 'Objet plans' : 'dessin classique') + ')\n\nCe que tu dessines dans les rangées AVANT / APRÈS du tableau sera recopié tout seul dans les cases du dessous (1:100, 1:150, 1:200…).\n\nLes cases du dessous contiennent déjà ' + low.length + ' élément(s) : ils seront REMPLACÉS par la copie.\n\nOK = activer · Annuler = garder comme avant (bouton « 🔁 Recopie » en bas pour l’activer plus tard)')) { lnkSt()[objSpace] = false; renderPageTabs(); echo('🔁 Recopie automatique laissée éteinte dans cet Objet.'); return; }
      lnkSt()[objSpace] = true; if (low.length) { const del = new Set(low.map(q => q[0])); pushHistory(); scene.entities = scene.entities.filter(e => !del.has(e)); }
      renderPageTabs(); echo('🔁 Recopie automatique ACTIVE : dessine dans les rangées AVANT / APRÈS, les cases du dessous suivent (copies verrouillées) — ajuste ensuite les rectangles « Zones liées ».');
    }
    lnkBusy = true;
    try {
      const out = [];
      BD.blocks.forEach(B => { for (let r = 2; r < B.rows.length; r++) { const s0 = r % 2, dy = B.rows[r][0] - B.rows[s0][0];
        B.cols.forEach((C, c) => { const L = src.filter(q => q[1].B === B && q[1].c === c && q[1].r === s0).map(q => q[0]); if (!L.length) return;
          const K = refClone(L); translateEnts(K, 0, dy); K.forEach(k => { ['pg', 'menu', 'pgHm', 'mepTarget', '_bb', 'pm2', 'dp3'].forEach(f => delete k[f]); k.lnk = 1; }); out.push(...K); }); } });
      const keep = scene.entities.filter(e => !e.lnk); scene.entities = keep.concat(out); selected = selected.filter(e => !e.lnk);
      markSceneDirty(); lnkLastV = scene._v;
      if (activePage === 'model') paint(); else paintPage();
    } finally { lnkBusy = false; }
  }
  // déclenchée après chaque changement (pas pendant un glisser / une saisie en cours)
  setInterval(() => { try { if (lnkBusy || scene._v === lnkLastV || gripDrag || op || pasteOp || selecting || boxPending || (typeof pgMDrag !== 'undefined' && pgMDrag)) return; lnkSync(); } catch (e) { lnkLastV = scene._v; } }, 700);
  function lnkToggle() { const st = lnkSt(); if (st[objSpace] === true) { st[objSpace] = false; scene.entities = scene.entities.filter(e => !e.lnk); markSceneDirty(); lnkLastV = scene._v; echo('🔁 Recopie automatique ÉTEINTE dans cet Objet (les copies sont retirées).'); if (activePage === 'model') paint(); else paintPage(); }
    else { delete st[objSpace]; lnkLastV = -1; lnkSync(); }
    renderPageTabs(); }
  function goSpace(to) {
    if (to === 'classic' && objSpace === 'plans' && pgModeOpen()) pgModeQuit(); else spaceSwap(to);
    if (activePage !== 'model') setActivePage('model'); else renderPageTabs();
  }
  function pgPanelHide() { if (qtPlansOnly()) return; const pan = $('plansPanel'); if (pan) pan.classList.remove('open'); pgModeSync(); echo('🏗 Objet plans : les plans générés, posés dans TON tableau — « 📋 Page » (bandeau du haut) pour revenir à la page de création, « Quitter » pour le dessin classique.'); }
  let pgMenuCache = null, pgMenuCacheV = -1;
  function pgMenuGroups() {   // menuiseries générées, regroupées par bloc (gid)
    if (pgMenuCache && pgMenuCacheV === scene._v) return pgMenuCache;
    const g = {}; scene.entities.forEach(e => { if (e.pg && e.menu && e.menu.pgm) (g[e.menu.gid] || (g[e.menu.gid] = { gid: e.menu.gid, pgm: e.menu.pgm, ents: [] })).ents.push(e); });
    pgMenuCache = Object.values(g); pgMenuCacheV = scene._v; return pgMenuCache;
  }
  const pgGroupBox = gr => { let a = 1e18, b = 1e18, c = -1e18, d = -1e18; gr.ents.forEach(e => { const q = R._bbox(e); a = Math.min(a, q[0]); b = Math.min(b, q[1]); c = Math.max(c, q[2]); d = Math.max(d, q[3]); }); return [a, b, c, d]; };
  function pgMenuAt(raw) {   // bloc de menuiserie sous / près du curseur (15 px autour)
    if (!pgModeOn()) return null;
    const t = 15 / view.pxPerMm; let best = null, ba = Infinity;
    pgMenuGroups().forEach(gr => { const q = pgGroupBox(gr); if (raw.x < q[0] - t || raw.x > q[2] + t || raw.y < q[1] - t || raw.y > q[3] + t) return; const ar = (q[2] - q[0]) * (q[3] - q[1]); if (ar < ba) { ba = ar; best = gr; } });
    return best;
  }
  function pgHoverMove() {   // survol en mode création de plans : cadre orange sur tout le bloc
    if (!pgModeOn() || tool !== 'select' || selecting || boxPending || gripDrag || pasteOp) { if (pgHover) { pgHover = null; cv.style.cursor = 'none'; pgMarkRow(null); } return false; }
    const sp = pgSepAt(R.screenToWorld(view, lastScreen.x, lastScreen.y));
    if (sp) { if (pgHover) { pgHover = null; pgMarkRow(null); } pgSepHover = sp; cv.style.cursor = 'ew-resize'; hoverEnt = null; paintOverlay(); return true; }
    if (pgSepHover) { pgSepHover = null; cv.style.cursor = 'none'; paintOverlay(); }
    const g = pgMenuAt(R.screenToWorld(view, lastScreen.x, lastScreen.y));
    if (g !== pgHover) { pgHover = g; cv.style.cursor = g ? 'move' : 'none'; pgMarkRow(g ? g.pgm : null); }
    if (g) { hoverEnt = null; paintOverlay(); return true; }
    return false;
  }
  function drawPgHover() {
    if (pgRowHot && pgModeOn()) pgMenuGroups().forEach(gr => { if (gr.pgm.v !== pgRowHot.v || gr.pgm.i !== pgRowHot.i) return;
      const q = pgGroupBox(gr), p0 = R.worldToScreen(view, q[0], q[3]), p1 = R.worldToScreen(view, q[2], q[1]);
      ctx.save(); ctx.strokeStyle = '#EDA020'; ctx.lineWidth = 3; ctx.strokeRect(p0.x - 6, p0.y - 6, p1.x - p0.x + 12, p1.y - p0.y + 12);
      ctx.fillStyle = '#EDA020'; ctx.font = '700 12px Inter, sans-serif'; ctx.fillText(gr.pgm.lbl || '', p0.x - 6, p0.y - 11); ctx.restore(); });
    const g = pgMDrag ? pgMDrag.gr : pgHover; if (!g || !pgModeOn()) return;
    const q = pgGroupBox(g), p0 = R.worldToScreen(view, q[0], q[3]), p1 = R.worldToScreen(view, q[2], q[1]);
    ctx.save(); ctx.strokeStyle = '#EDA020'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.strokeRect(p0.x - 4, p0.y - 4, p1.x - p0.x + 8, p1.y - p0.y + 8); ctx.setLineDash([]);
    ctx.fillStyle = '#EDA020'; ctx.font = '600 11px Inter, sans-serif'; ctx.fillText((g.pgm.lbl || '') + ' · glisser ↔ · Maj ↕', p0.x - 4, p0.y - 9); ctx.restore();
  }
  // ---- copier-coller d'une menuiserie du plan : Ctrl+C sur la menuiserie sélectionnée (clic), Ctrl+V, clic sur une
  //      façade -> nouvelle LIGNE dans Création de plans (même type, taille, vantaux, volets), posée à cet endroit. ----
  function pgCopyMenu() {
    if (!pgModeOn() || !selected.length || !selected.every(e => e.pg && e.menu && e.menu.pgm)) return false;
    const pgm = selected[0].menu.pgm, V = (pgData().vues || {})[pgm.v], m = V && V.menus[pgm.i]; if (!m) return false;
    const ents = refClone(selected); let a = Infinity, b = Infinity, c = -Infinity;
    ents.forEach(e => e.points.forEach(p => { a = Math.min(a, p.x); c = Math.max(c, p.x); b = Math.min(b, p.y); }));
    const o0 = pgOrigins[selected[0].pg];
    clipboard = { ents, base: { x: (a + c) / 2, y: b }, layers: clipLayers(selected), pgMenu: { row: JSON.parse(JSON.stringify(m)), dy0: o0 ? b - o0.oy : null } };
    echo('⧉ ' + (m.ref || 'Menuiserie') + ' copiée — Ctrl+V puis clic sur une façade : une nouvelle ligne se crée dans Création de plans.');
    return true;
  }
  function pgNearOrigin(pt) {   // façade (rangée avant ou après) la plus proche d'un point -> { o, d }
    let best = null, bd = Infinity;
    Object.keys(pgOrigins).forEach(t => { const o = pgOrigins[t], x0 = o.ox + o.xmin, x1 = o.ox + o.xmax, y0 = o.oy, y1 = o.oy + o.top + 1500;
      const dx = pt.x < x0 ? x0 - pt.x : pt.x > x1 ? pt.x - x1 : 0, dy = pt.y < y0 ? y0 - pt.y : pt.y > y1 ? pt.y - y1 : 0, d = Math.hypot(dx, dy); if (d < bd) { bd = d; best = o; } });
    return { o: best, d: bd };
  }
  // collage d'une menuiserie : la HAUTEUR est bloquée (même hauteur que l'original, sur la façade survolée), seul le côté gauche / droite suit la souris
  function pgPastePt(raw) {
    const pm = pasteOp && pasteOp.pgMenu; if (!pm || pm.dy0 == null) return raw;
    const { o } = pgNearOrigin(raw); return o ? { x: raw.x, y: o.oy + pm.dy0 } : raw;
  }
  // suppression (Suppr / Ctrl+X) de menuiseries générées : leur LIGNE disparaît aussi de Création de plans
  function pgDeleteMenus(ents) {
    if (!pgModeOn()) return false;
    const rows = new Map(), objs = new Set(), anns = new Set(); ents.forEach(e => { const q = e.pg && e.menu && e.menu.pgm; if (q && q.obj != null) objs.add(q.obj); else if (q && q.ann != null) anns.add(q.ann); else if (q) rows.set(q.v + '|' + q.i, q); });
    if (!rows.size && !objs.size && !anns.size) return false;
    const G0 = pgData(), refs = [];
    [...anns].sort((a, b) => b - a).forEach(ai => { const A = (G0.vol || {}).annexes || [], a = A[ai]; if (a) { refs.push(a.nom || a.nature || 'Volume'); A.splice(ai, 1); G0.vol.manual = true; } });
    [...objs].sort((a, b) => b - a).forEach(oi => { const o = (G0.objets || [])[oi]; if (o) { refs.push(((PUI.OBJ_K || {})[o.type] || 'Objet') + ' ' + (oi + 1)); G0.objets.splice(oi, 1); } });
    [...rows.values()].sort((a, b) => b.i - a.i).forEach(q => { const V = G0.vues[q.v]; if (V && V.menus[q.i]) { refs.push(V.menus[q.i].ref || ('M' + (q.i + 1))); V.menus.splice(q.i, 1); } });
    const rest = ents.filter(e => !e.pg); if (rest.length) { pushHistory(); rest.forEach(en => { const i = scene.entities.indexOf(en); if (i >= 0) scene.entities.splice(i, 1); }); }
    selected = []; pgHover = null; pgMarkRow(null); dirtySinceSave = true;
    Promise.resolve(pgGenerate(true)).then(() => { const pan = $('plansPanel'); if (pan && pan.classList.contains('open')) pgRender(); if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() }); refreshProps(); paint(); });
    echo('🗑 ' + refs.reverse().join(', ') + ' supprimée(s) — ligne(s) retirée(s) de Création de plans.');
    return true;
  }
  async function pgPasteMenu(pt) {
    const op = pasteOp; pasteOp = null; opGhost = null; hotGrip = null;
    const nb = pgNearOrigin(pt), best = nb.o, bd = nb.d;
    if (!best || bd > 3000) { echo('📋 Pose la menuiserie SUR une façade (rangée avant ou après) — collage annulé.'); paint(); return; }
    const G0 = pgData(), V = G0.vues[best.v] || (G0.vues[best.v] = { ite: true, menus: [], ext: [] }), row = JSON.parse(JSON.stringify(op.pgMenu.row));
    delete row._lib; V.menus = V.menus || [];
    const it = facPickLib(row.type, pgR1(row.w), pgR1(row.h), row.vt), iw = it ? it.w : +row.w * 1000;
    // les menuiseries « auto » de cette vue sont figées où elles sont (sinon elles se répartiraient à nouveau)
    pgMenuGroups().forEach(gr => { const q = gr.pgm; if (q.v === best.v && V.menus[q.i] && (V.menus[q.i].x === '' || V.menus[q.i].x == null)) V.menus[q.i].x = Math.round(q.left / 10) / 100; });
    row.x = Math.max(0, Math.round((pt.x - best.ox - iw / 2) / 10) / 100);
    if (row.type === 'fenetre' && row.allLibre) row.all = Math.max(-best.Hs / 1000, Math.round((pt.y - best.oy - best.Hs) / 10) / 100);   // allège libre : là où on la pose
    const used = new Set(V.menus.map(m => m.ref)); let n = V.menus.length + 1; while (used.has('M' + n)) n++; row.ref = 'M' + n;
    V.menus.push(row);
    dirtySinceSave = true; await pgGenerate(true);
    const pan = $('plansPanel'); if (pan && pan.classList.contains('open')) pgRender();
    if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    echo('📋 ' + row.ref + ' ajoutée sur ' + PG_VNAME[best.v] + ' à ' + fmtM(row.x * 1000) + ' m du bord gauche — nouvelle ligne dans Création de plans (Ctrl+V = encore une).');
  }
  // ---- survol d'une ligne du tableau des menuiseries -> la menuiserie est entourée sur le plan (et l'inverse) ----
  function pgRowHL(v, i) { pgRowHot = v == null ? null : { v, i: +i }; paintOverlay(); }
  function pgMarkRow(pgm) {
    const pan = $('plansPanel'); if (pan && pan.classList.contains('open') && PUI.hot) PUI.hot(pan, pgm ? pgm.v : null, pgm ? pgm.i : null);
    if (pgWinOpen) pgSend({ t: 'hot', v: pgm ? pgm.v : null, i: pgm ? pgm.i : null });
  }
  // ---- TRAIT SÉPARATEUR entre 2 volumes au même nu : glisser = déplacer la limite (l'un s'élargit, l'autre rétrécit) ----
  var pgSDrag = null, pgSepHover = null;
  function pgSepAt(raw) {
    if (!pgModeOn()) return null; const t = 7 / view.pxPerMm;
    return scene.entities.find(e => e.pgSep && Math.abs(raw.x - e.points[0].x) < t && raw.y >= Math.min(e.points[0].y, e.points[1].y) - t && raw.y <= Math.max(e.points[0].y, e.points[1].y) + t) || null;
  }
  // déplace la limite de du (m, dans le sens de la vue) ; dry = on calcule seulement les nouvelles largeurs
  function pgSepApply(v, ai, du, dry) {
    const G0 = pgData(), M = G0.maison, A = (G0.vol || {}).annexes || [], a = A[ai]; if (!a) return null;
    const r2 = x => Math.round(x * 100) / 100, alongX = a.attach === 'g' || a.attach === 'd';
    const dx = v === 'avant' ? du : v === 'arriere' ? -du : 0, dy = v === 'pignon-d' ? du : v === 'pignon-g' ? -du : 0;
    let Lm, Wa;
    if (a.attach === 'd') { Lm = +M.L + dx; Wa = +a.w - dx; } else if (a.attach === 'g') { Lm = +M.L - dx; Wa = +a.w + dx; }
    else if (a.attach === 'ar') { Lm = +M.P + dy; Wa = +a.d - dy; } else if (a.attach === 'av') { Lm = +M.P - dy; Wa = +a.d + dy; } else return null;
    if (Lm < 0.3 || Wa < 0.3) return null;
    const res = { main: r2(Lm), ann: r2(Wa), nom: a.nom || 'volume', dim: alongX ? 'largeur' : 'profondeur' }; if (dry) return res;
    const sh = (k, d) => { A.forEach(o => { if (o !== a && (o.attach === 'av' || o.attach === 'ar' || o.attach === 'libre' || (k === 'y' && (o.attach === 'g' || o.attach === 'd')))) o[k] = r2(+o[k] - d); }); const pl = G0.vol.poly; if (pl) G0.vol.poly = pl.map(q => q.map(p => k === 'x' ? [r2(p[0] - d), p[1]] : [p[0], r2(p[1] - d)])); };
    if (a.attach === 'd') { M.L = res.main; a.w = res.ann; a.x = res.main; }
    else if (a.attach === 'g') { M.L = res.main; a.w = res.ann; a.x = -res.ann; sh('x', dx); }
    else if (a.attach === 'ar') { M.P = res.main; a.d = res.ann; a.y = res.main; }
    else { M.P = res.main; a.d = res.ann; a.y = -res.ann; sh('y', dy); }
    G0.vol.manual = true; return res;
  }
  function pgSepStart(sx, sy) {
    const e0 = pgSepAt(R.screenToWorld(view, sx, sy)); if (!e0) return false;
    const ents = scene.entities.filter(e => e.pgSep && e.pgSep.v === e0.pgSep.v && e.pgSep.ai === e0.pgSep.ai);
    pgSDrag = { s: e0.pgSep, ents, orig: ents.map(e => e.points.map(p => ({ x: p.x, y: p.y }))), start: R.screenToWorld(view, sx, sy), sx, sy, du: 0, moved: false };
    return true;
  }
  function pgSepMove() {
    const d = pgSDrag; if (!d.moved && Math.hypot(lastScreen.x - d.sx, lastScreen.y - d.sy) < 4) return; d.moved = true;
    const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y), du = Math.round((raw.x - d.start.x) / 10) * 10, r = pgSepApply(d.s.v, d.s.ai, du / 1000, true); if (!r) return;
    d.du = du; d.ents.forEach((e, i) => { e.points = d.orig[i].map(p => ({ x: p.x + du, y: p.y })); e._bb = null; });
    echo('┆ Trait séparateur : maison ' + r.dim + ' ' + fmtM(r.main * 1000) + ' m · ' + r.nom + ' ' + fmtM(r.ann * 1000) + ' m — relâche pour redessiner'); paint();
  }
  async function pgSepEnd() {
    const d = pgSDrag; pgSDrag = null; if (!d) return; d.ents.forEach((e, i) => { e.points = d.orig[i]; e._bb = null; });
    if (!d.moved || !d.du) { echo('┆ Trait séparateur : glisse-le à gauche / droite pour déplacer la limite entre les 2 parties.'); paint(); return; }
    const r = pgSepApply(d.s.v, d.s.ai, d.du / 1000, false); if (!r) { paint(); return; }
    dirtySinceSave = true; await pgGenerate(true);
    const pan = $('plansPanel'); if (pan && pan.classList.contains('open')) pgRender();
    if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    echo('┆ Limite déplacée : maison ' + r.dim + ' ' + fmtM(r.main * 1000) + ' m · ' + r.nom + ' ' + fmtM(r.ann * 1000) + ' m (toutes les vues sont redessinées).');
  }
  function pgMenuStart(sx, sy) {
    const g = pgMenuAt(R.screenToWorld(view, sx, sy)); if (!g) return false;
    // la MÊME menuiserie dans la rangée AVANT et la rangée APRÈS bouge ensemble
    const ents = scene.entities.filter(e => e.pg && e.menu && e.menu.pgm && e.menu.pgm.v === g.pgm.v && e.menu.pgm.i === g.pgm.i);
    pgMDrag = { gr: g, ents, orig: ents.map(e => e.points.map(p => ({ x: p.x, y: p.y }))), start: R.screenToWorld(view, sx, sy), sx, sy, dx: 0, dy: 0, moved: false };
    return true;
  }
  function pgMenuMove(shift) {
    const d = pgMDrag; if (!d.moved && Math.hypot(lastScreen.x - d.sx, lastScreen.y - d.sy) < 4) return;
    d.moved = true;
    const raw = R.screenToWorld(view, lastScreen.x, lastScreen.y), pgm = d.gr.pgm;
    d.dx = Math.round((raw.x - d.start.x) / 10) * 10; d.dy = shift ? Math.round((raw.y - d.start.y) / 10) * 10 : 0;
    const lo = -(pgm.hs || 0); if (pgm.all * 1000 + d.dy < lo) d.dy = Math.round(lo - pgm.all * 1000);
    d.ents.forEach((e, i) => { e.points = d.orig[i].map(p => ({ x: p.x + d.dx, y: p.y + d.dy })); e._bb = null; });
    pgRailBuild([pgm.v + ':0', pgm.v + ':1']);   // le trait d'ITE suit les bords de la menuiserie
    if (pgm.ann != null) { echo(pgm.lbl + ' : déplacé de ' + fmtM(d.dx) + ' m le long de la façade (toutes les vues, le plan masse et la 3D suivent au lâcher)'); paint(); return; }
    if (pgm.obj != null) { echo('🧱 ' + pgm.lbl + ' : déplacé de ' + fmtM(d.dx) + ' m' + (shift ? ' · ' + (d.dy >= 0 ? '+' : '') + fmtM(d.dy) + ' m en hauteur' : ' — Maj = monter / descendre') + ' (toutes les vues suivent au lâcher)'); paint(); return; }
    echo('🪟 ' + (pgm.lbl || 'Menuiserie') + ' : ' + fmtM(pgm.left + d.dx) + ' m du bord gauche du mur' + (shift ? ' · allège ' + fmtM(pgm.all * 1000 + d.dy) + ' m' : ' — Maj = monter / descendre') + ' (avant + après)');
    paint();
  }
  async function pgMenuEnd() {
    const d = pgMDrag; pgMDrag = null; if (!d) return;
    if (!d.moved) {   // clic sec : la menuiserie entière (un bloc) est sélectionnée
      d.gr.ents.forEach(e => { if (selected.indexOf(e) < 0) selected.push(e); }); boxPending = null; selecting = false; selRect = null;
      echo('🪟 ' + (d.gr.pgm.lbl || 'Menuiserie') + ' sélectionnée (un bloc) — glisser = gauche / droite · Maj + glisser = haut / bas · Tab = volet.'); refreshProps(); paint(); return;
    }
    d.ents.forEach((e, i) => { e.points = d.orig[i]; e._bb = null; });
    if (d.gr.pgm.obj != null) { await pgObjShift(d.gr.pgm.v, d.gr.pgm.obj, d.dx, d.dy); return; }
    if (d.gr.pgm.ann != null) { await pgAnnShift(d.gr.pgm.v, d.gr.pgm.ann, d.dx); return; }
    const pgm = d.gr.pgm, V = (pgData().vues || {})[pgm.v], m = V && V.menus[pgm.i]; if (!m) { paint(); return; }
    // les menuiseries « auto » de cette vue sont figées où elles sont (sinon elles se répartiraient à nouveau)
    pgMenuGroups().forEach(gr => { const q = gr.pgm; if (q.v === pgm.v && V.menus[q.i] && (V.menus[q.i].x === '' || V.menus[q.i].x == null)) V.menus[q.i].x = Math.round(q.left / 10) / 100; });
    m.x = Math.round((pgm.left + d.dx) / 10) / 100;
    if (d.dy) { m.all = Math.round((pgm.all * 1000 + d.dy) / 10) / 100; m.allLibre = true; }
    dirtySinceSave = true; await pgGenerate(true);
    const pan = $('plansPanel'); if (pan && pan.classList.contains('open')) pgRender();
    if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    echo('🪟 ' + (pgm.lbl || 'Menuiserie') + ' déplacée : ' + fmtM(m.x * 1000) + ' m du bord gauche' + (d.dy ? ' · allège ' + fmtM(m.all * 1000) + ' m' : '') + ' — avant ET après (la page « Création de plans » est mise à jour).');
  }
  // IMAGE d'une façade pour la page Création de plans (③ = rangée AVANT travaux, ④ = rangée APRÈS) : papier blanc, traits du
  // plan, + le cadre de chaque menuiserie (en px de l'image) pour la survoler / la glisser depuis la page.
  // DESSIN d'un plan de façade sur un canevas (fond de la page objet, vraies couleurs des calques, traits d'aide blancs RDC / étage…)
  //   k = grossissement par rapport à l'aperçu de base (les étiquettes RDC / Étage grossissent avec le plan, les traits restent fins)
  function pgShotPaint(ents, v, W, H, lx, k) {
    const th = (sceneOpts().theme || {}), c = document.createElement('canvas'); c.width = W; c.height = H; const cx = c.getContext('2d'); cx.fillStyle = th.bg || '#1b1f28'; cx.fillRect(0, 0, W, H);
    const lc = id => (layerById(id) || {}).color || '#e8ebf2', lp = id => { const l = layerById(id); return l && l.penMm != null ? l.penMm : 0.25; };
    ents.forEach(e => { if (e.type === 'hatch') R.drawHatch(cx, v, e, e.color || lc(e.layer)); });
    ents.forEach(e => { if (e.type === 'hatch' || e.type === 'image') return; const col = e.color || lc(e.layer); if (e.type === 'dim') R.drawDim(cx, v, e, false, col); else if (e.type === 'text') R.drawText(cx, v, e, col); else R.drawEntity(cx, v, e, col, lp(e.layer)); });
    ents.filter(e => e.pgHm && e.points && e.points[0]).forEach(e => { const p0 = R.worldToScreen(v, Math.max(e.points[0].x, lx), e.points[0].y);
      cx.save(); cx.fillStyle = 'rgba(255,255,255,.85)'; cx.font = '700 ' + Math.round(22 * k) + 'px Inter,system-ui,sans-serif'; cx.fillText(e.pgHm === 'sb' ? 'Soubassement' : e.pgHm === 1 ? 'RDC' : 'Étage ' + (e.pgHm - 1), p0.x + 4 * k, p0.y - 6 * k); cx.restore(); });
    return c;
  }
  // ZOOM NET : la partie VISIBLE de l'aperçu (fractions fx0..fx1, fy0..fy1) redessinée en vrai à pw × ph pixels — comme la zone de dessin,
  //   les traits restent nets et fins quel que soit le zoom
  function pgViewShotHi(vk, row, fx0, fy0, fx1, fy1, pw, ph) {
    const sg = pgShotGeo[vk + ':' + row]; if (!sg || !sg.ents || !(fx1 > fx0) || !(fy1 > fy0)) return null;
    { const k = Math.min(1, 4096 / pw, 4096 / ph); pw = Math.max(16, Math.round(pw * k)); ph = Math.max(16, Math.round(ph * k)); }   // même rapport largeur / hauteur que la zone demandée
    const w0 = R.screenToWorld(sg.v, fx0 * sg.W, fy0 * sg.H), ppm = pw / ((fx1 - fx0) * sg.W / sg.v.pxPerMm);
    const v = { pxPerMm: ppm, panXmm: w0.x, panYmm: w0.y - ph / ppm, canvasW: pw, canvasH: ph };
    const q = R.worldToScreen(v, w0.x, w0.y); v.panYmm += (q.y) / ppm;   // le coin haut-gauche de la tuile = (fx0, fy0)
    let url = ''; try { url = pgShotPaint(sg.ents, v, pw, ph, sg.lx, ppm / sg.v.pxPerMm).toDataURL('image/png'); } catch (e) { }
    return url ? { url, fx0, fy0, fx1, fy1 } : null;
  }
  // POINTS D'ACCROCHE PROPRES à un objet / une menuiserie (clé : n° de menuiserie, 'o3', 'a1') : bouts et milieux de ses traits
  //   -> on le déplace depuis le point qu'on attrape (point de base, comme DEPLACER dans la zone de dessin)
  function pgShotPts(vk, row, key) {
    const tag = vk + ':' + row, sg = pgShotGeo[tag]; if (!sg) return []; const out = [], seen = new Set(), K = String(key);
    const add = (x, y, t) => { const q = R.worldToScreen(sg.v, x, y), k = Math.round(q.x * 4) + ',' + Math.round(q.y * 4); if (seen.has(k)) return; seen.add(k); out.push({ fx: q.x / sg.W, fy: q.y / sg.H, t }); };
    scene.entities.forEach(e => { if (e.pg !== tag || !e.menu || !e.menu.pgm || String(e.menu.pgm.i) !== K || !e.points || e.type === 'hatch' || e.type === 'text' || e.type === 'dim' || e.type === 'image') return;
      const P = e.closed && e.points.length > 2 ? e.points.concat([e.points[0]]) : e.points; P.forEach(p => add(p.x, p.y, 'end')); for (let i = 1; i < P.length; i++) add((P[i - 1].x + P[i].x) / 2, (P[i - 1].y + P[i].y) / 2, 'mid'); });
    return out.length > 1500 ? out.filter(p => p.t === 'end').slice(0, 1500) : out;
  }
  function pgViewShot(vk, row) {
    const tag = vk + ':' + row, vis = e => { const l = layerById(e.layer); return !l || l.visible !== false; };
    const ents = scene.entities.filter(e => e.pg === tag && !e.pgSep && (e.pgHm || (!e.noPrint && (() => { const l = layerById(e.layer); return !l || !l.noPrint; })())) && vis(e));
    const body = ents.filter(e => !e.pgHm); if (!body.length) return null;
    let x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18; body.forEach(e => { const q = R._bbox(e); if (q[0] < -1e16) return; x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[2]); y1 = Math.max(y1, q[3]); });
    y0 -= 1800;   // cote de largeur sous le sol (sa ligne et son texte sont décalés)
    const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0), pad = 900, W = 1400, ppm = W / (bw + 2 * pad), H = Math.round(Math.min(1100, Math.max(300, (bh + 2 * pad) * ppm)));
    const v = { pxPerMm: ppm, panXmm: x0 - pad, panYmm: (y0 + y1) / 2 - H / 2 / ppm, canvasW: W, canvasH: H };
    const c = pgShotPaint(ents, v, W, H, x0 - pad * 0.9, 1), cx = c.getContext('2d'), hy = [];
    ents.filter(e => e.pgHm && e.points && e.points[0]).forEach(e => { const p0 = R.worldToScreen(v, Math.max(e.points[0].x, x0 - pad * 0.9), e.points[0].y); hy.push(p0.y / H); });
    // axes verticaux de référence : faîtage (point le plus haut du toit — milieu du faîtage s'il est horizontal) + milieu de la façade
    let top = -1e18; const tp = []; body.forEach(e => { if (e.menu || !e.points || e.type === 'text' || e.type === 'dim') return; e.points.forEach(q => { if (q.y > top + 20) { top = q.y; tp.length = 0; } if (Math.abs(q.y - top) <= 20) tp.push(q.x); }); });
    const axes = []; if (tp.length) axes.push(R.worldToScreen(v, (Math.min(...tp) + Math.max(...tp)) / 2, 0).x / W);
    const og = pgOrigins[tag]; if (og) axes.push(R.worldToScreen(v, og.ox + (og.xmin + og.xmax) / 2, 0).x / W);
    const boxes = pgMenuGroups().filter(g => g.ents[0] && g.ents[0].pg === tag).map(g => { const b = pgGroupBox(g), p0 = R.worldToScreen(v, b[0], b[3]), p1 = R.worldToScreen(v, b[2], b[1]); return { i: g.pgm.i, lbl: g.pgm.lbl || '', x: p0.x / W, y: p0.y / H, w: (p1.x - p0.x) / W, h: (p1.y - p0.y) / H }; });
    let url = ''; try { url = c.toDataURL('image/png'); } catch (e) { }
    // TRAITS HORIZONTAUX du plan (≥ 25 cm) : une barrière se pose SUR l'un d'eux (dalle, dessus de muret, sol…). Fusionnés quand ils se
    //   prolongent à la même hauteur. Fractions de l'image pour l'aperçu + (u, z) en m pour caler les bouts.
    const hz = [], og0 = pgOrigins[tag];
    if (og0) { const raw = []; body.forEach(e => { if (e.type !== 'polyline' || !e.points || e.points.length < 2) return; const P = e.closed ? e.points.concat([e.points[0]]) : e.points;
        let cur = null; for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i]; if (Math.abs(a.y - b.y) > 1) { cur = null; continue; } const q = [Math.min(a.x, b.x), Math.max(a.x, b.x), (a.y + b.y) / 2];
          if (cur && Math.abs(cur[2] - q[2]) < 2 && (Math.abs(q[0] - cur[1]) < 3 || Math.abs(q[1] - cur[0]) < 3)) { cur[0] = Math.min(cur[0], q[0]); cur[1] = Math.max(cur[1], q[1]); } else { cur = q; raw.push(cur); } } });   // bouts d'un même trait (sol en morceaux) = un seul
      // le SOL se prolonge jusqu'aux bords de l'image (clôture au-delà de la maison)
      const gp = og0.gp || [[0, 0], [Math.max(1, x1 - x0), 0]], xl = R.screenToWorld(v, 0, 0).x - og0.ox, xr = R.screenToWorld(v, W, 0).x - og0.ox, g0 = gp[0], g1 = gp[gp.length - 1];
      (gp.every(q => Math.abs(q[1] - g0[1]) < 1) ? [[xl, xr, g0[1]]] : [[xl, g0[0], g0[1]], [g1[0], xr, g1[1]]].concat(gp.slice(1).map((q, i) => [gp[i][0], q[0], q[1]]).filter((q, i) => Math.abs(gp[i][1] - q[2]) < 1)))
        .forEach(q => { if (q[1] - q[0] > 250) raw.push([og0.ox + q[0], og0.ox + q[1], og0.oy + q[2]]); });
      // un trait plus court POSÉ sur un plus long (dessus de palier sur la ligne du soubassement) reste à part ; doublons retirés
      raw.sort((p, q) => p[2] - q[2] || p[0] - q[0]); const mg = []; raw.forEach(q => { if (q[1] - q[0] < 250 || mg.some(m => Math.abs(m[2] - q[2]) < 2 && Math.abs(m[0] - q[0]) < 3 && Math.abs(m[1] - q[1]) < 3)) return; mg.push(q.slice()); });
      mg.forEach(q => { const p0 = R.worldToScreen(v, q[0], q[2]), p1 = R.worldToScreen(v, q[1], q[2]), um = (q[0] + q[1]) / 2 - og0.ox; hz.push({ x0: p0.x / W, x1: p1.x / W, y: p0.y / H, u0: (q[0] - og0.ox) / 1000, u1: (q[1] - og0.ox) / 1000, z: Math.max(0, (q[2] - og0.oy - pgGndAt(og0, um)) / 1000), L: (q[1] - q[0]) / 1000 }); }); }
    pgShotGeo[tag] = { v, W, H, hz, ents, lx: x0 - pad * 0.9 };
    const oh = pgObjHandles(vk, tag, v, W, H);   // poignées des objets de CETTE façade (escalier rouge / vert, hauteur, bouts de barrière)
    const kn = og && og.kn ? ['a', 'b'].map(c => { const p0 = R.worldToScreen(v, og.ox + og.kn[c], og.oy + og.kn['y' + c]); return { k: c, x: p0.x / W, y: p0.y / H, m: og.kn[c] / 1000 }; }) : [];   // cassures de pente du terrain
    const fe = og && isFinite(og.m0) && isFinite(og.W) ? [R.worldToScreen(v, og.ox + og.m0, 0).x / W, R.worldToScreen(v, og.ox + og.m0 + og.W, 0).x / W] : null;   // bords de la façade (fractions) : cotes en direct pendant un glisser
    return { url, W, H, boxes, axes, hy, kn, oh, hz, fe, mmPx: 1 / ppm, row };
  }
  // ---- ③ OBJETS POSÉS / ÉTIRÉS SUR LE PLAN DE FAÇADE (aperçu de la page) : fractions de l'image <-> façade (u depuis le bord gauche, z depuis le sol, m) ----
  const pgShotGeo = {};
  const pgGndAt = (og, u) => { const g = og && og.gp; if (!g || !g.length) return 0; if (u <= g[0][0]) return g[0][1]; for (let i = 1; i < g.length; i++) if (u <= g[i][0]) { const a = g[i - 1], b = g[i], t = (u - a[0]) / Math.max(1, b[0] - a[0]); return a[1] + (b[1] - a[1]) * t; } return g[g.length - 1][1]; };
  function pgShotPick(tag, fx, fy) {   // -> { u, z } en m (z depuis le sol à cet endroit)
    const sg = pgShotGeo[tag], og = pgOrigins[tag]; if (!sg || !og) return null; const w = R.screenToWorld(sg.v, fx * sg.W, fy * sg.H), u = w.x - og.ox;
    return { u: u / 1000, z: (w.y - og.oy - pgGndAt(og, u)) / 1000 };
  }
  function pgShotAt(tag, u, z) { const sg = pgShotGeo[tag], og = pgOrigins[tag]; if (!sg || !og) return null; const um = u * 1000, p = R.worldToScreen(sg.v, og.ox + um, og.oy + pgGndAt(og, um) + z * 1000); return { x: p.x / sg.W, y: p.y / sg.H }; }
  const pgStairEnds = o => { const run = +o.run > 0 ? +o.run : Math.round(Math.max(1, Math.round((+o.z || 0) / 0.175)) * 0.28 * 100) / 100, u = +o.u || 0; return o.dir === 'droite' ? { b: u, t: u + run, run } : o.dir === 'gauche' ? { b: u + run, t: u, run } : null; };
  // position (m) le long de la vue vk d'un point du plan (m) — même repère que les élévations (bord gauche de la maison = 0)
  function pgViewU(vk, B, x, y) {
    const X0 = Math.min(...B.map(b => b.x)), X1 = Math.max(...B.map(b => b.x + b.w)), Y0 = Math.min(...B.map(b => b.y)), Y1 = Math.max(...B.map(b => b.y + b.d));
    const pr = b => vk === 'avant' ? b.x : vk === 'arriere' ? X1 - b.x - b.w : vk === 'pignon-g' ? Y1 - b.y - b.d : b.y - Y0, sh = Math.min(...B.filter(b => !b.indep).map(pr));
    return (vk === 'avant' ? x : vk === 'arriere' ? X1 - x : vk === 'pignon-g' ? Y1 - y : y - Y0) - sh;
  }
  // CHIEN ASSIS vu de CÔTÉ : points utiles (m ; z depuis le niveau 0) — avant haut (faîtage de la lucarne), pied avant (sur le toit), arrière du faîtage (sur le toit)
  function pgLucSide(o, M, vk) {
    const B = pgRoofB(M), R = PUI.roofFn(M), F = PUI.roofFrame(B, o.face || 'avant'), L = Math.max(0.2, +o.L || 1.3), uc = (+o.u || 0) + L / 2, s0 = Math.max(0, +o.s || 0);
    const zb = R.z(...F.pt(uc, s0)); if (!isFinite(zb)) return null; const zt = zb + Math.max(0.4, +o.hd || 1.2), zk = zt + (L / 2) * Math.tan(Math.max(10, Math.min(70, +o.pente || 45)) * Math.PI / 180);
    let sk = s0, zp = -Infinity; for (let s = s0; s < s0 + 30; s += 0.02) { const z = R.z(...F.pt(uc, s)); if (!isFinite(z) || z < zp - 1e-6) break; sk = s; zp = z; if (z >= zk) break; }   // s'arrête au faîtage de la maison
    const U = s2 => { const q = F.pt(uc, s2); return pgViewU(vk, B, q[0], q[1]); }, su = Math.sign(U(s0 + 1) - U(s0)) || 1, pn = R.pan(o.face || 'avant');
    return { f: [U(s0), zk], b: [U(s0), zb], k: [U(sk), zk], zb, zt, zk, su, tan: pn ? pn.tan : 0, L, Hf: R.Hf };
  }
  // ACCROCHAGE sur l'aperçu d'une façade (Création de plans) : MÊMES réglages que la zone de dessin (F3 accrochage objet,
  //   « proche » si activé) — extrémité, intersection, milieu, perpendiculaire (depuis fromF), proche. fx, fy : fractions de l'image.
  function pgShotSnap(vk, row, fx, fy, tolPx, fromF, ex) {
    if (!isOn('osnap')) return null; const tag = vk + ':' + row, sg = pgShotGeo[tag]; if (!sg) return null;
    if (!sg.segs) { const S = []; scene.entities.forEach(e => { if (e.pg !== tag || e.pgHm || !e.points || e.type === 'hatch' || e.type === 'text' || e.type === 'dim' || e.type === 'image') return; const P = e.points, k = e.menu && e.menu.pgm ? String(e.menu.pgm.i) : ''; for (let i = 1; i < P.length; i++) S.push([P[i - 1], P[i], k]); if (e.closed && P.length > 2) S.push([P[P.length - 1], P[0], k]); }); sg.segs = S; }
    const EX = ex && ex.length ? new Set(ex.map(String)) : null;   // ce qu'on déplace ne s'accroche pas sur lui-même
    const raw = R.screenToWorld(sg.v, fx * sg.W, fy * sg.H), tol = Math.max(1, tolPx) / sg.v.pxPerMm, from = fromF ? R.screenToWorld(sg.v, fromF[0] * sg.W, fromF[1] * sg.H) : null;
    const segs = sg.segs.filter(([a, b, k]) => !(EX && k && EX.has(k)) && Math.min(a.x, b.x) - tol <= raw.x && Math.max(a.x, b.x) + tol >= raw.x && Math.min(a.y, b.y) - tol <= raw.y && Math.max(a.y, b.y) + tol >= raw.y);   // seuls les traits sous le curseur
    const hit = SN.query({ entities: segs.map(([a, b]) => ({ type: 'polyline', points: [a, b] })) }, raw, tol, { from, grid: false, types: { end: true, mid: true, center: false, quadrant: false, inter: segs.length < 400, perp: !!from, near: isOn('osnapnear'), grid: false } });
    if (!hit) return null; const q = R.worldToScreen(sg.v, hit.x, hit.y); return { fx: q.x / sg.W, fy: q.y / sg.H, type: hit.type, lbl: frType(hit.type) };
  }
  function pgRoofB(M) { return pgBoxes(M, v => Math.round((+v || 0) * 1000)).map(b => ({ x: b.x / 1000, y: b.y / 1000, w: b.w / 1000, d: b.d / 1000, main: b.main, indep: b.indep })); }
  // POIGNÉES : même code couleur pour TOUS les objets — ROUGE = point le plus haut, VERT = point le plus bas,
  //   ORANGE = bords gauche / droit, BLEU = point intermédiaire (dessus d'une dalle sous son garde-corps, façade d'un chien assis…)
  const HC = { top: '#ff5a5a', bot: '#3ecf8e', side: '#EDA020', mid: '#4aa3ff' };
  function pgObjHandles(vk, tag, v, W, H) {
    const OB = pgData().objets || [], out = [], f2 = x => String(Math.round(x * 100) / 100).replace('.', ',');
    OB.forEach((o, oi) => { const P = (u, z) => pgShotAt(tag, u, z), add = (h, u, z, col, lbl, tip) => { const q = P(u, z); if (q) out.push({ oi, h, x: q.x, y: q.y, col, lbl, tip }); };
      const L = Math.max(0.3, +o.L || 1), u = +o.u || 0;
      if ((o.face || 'avant') !== vk) {   // vue de CÔTÉ : chien assis -> 3 points (avant haut, pied, arrière du faîtage)
        if (o.type !== 'lucarne' || PG_OPP[o.face || 'avant'] === vk) return; const og = pgOrigins[tag], S = og && pgLucSide(o, pgData().maison, vk); if (!S) return;
        const A = (h, p, col, lbl, tip) => add(h, p[0], p[1] + (og.Hs - pgGndAt(og, p[0] * 1000)) / 1000, col, lbl, tip);
        A('lf', S.f, HC.mid, f2(+o.hd || 1.2) + ' m', 'AVANT du chien assis : glisse haut / bas = hauteur de sa façade, avant / arrière = avancée sur le toit');
        A('lb', S.b, HC.bot, '', 'PIED du chien assis (sur le toit) : glisse le long de la pente pour le déplacer');
        A('lk', S.k, HC.top, f2(S.zk) + ' m', 'ARRIÈRE du faîtage (sur le toit) : glisse haut / bas = hauteur du toit du chien assis');
        return; }
      if (o.type === 'escalier') { const E = pgStairEnds(o), z = +o.z || 0;
        if (E) { add('t', E.t, z, HC.top, f2(z) + ' m', 'HAUT de l’escalier : glisse (gauche / droite = où il arrive, haut / bas = hauteur)'); add('b', E.b, 0, HC.bot, '', 'BAS de l’escalier (au sol) : glisse à gauche / droite = où il démarre'); }
        else add('t', u + L / 2, z, HC.top, f2(z) + ' m', 'HAUT de l’escalier : glisse haut / bas = hauteur à monter'); }
      else if (o.type === 'balcon' || o.type === 'palier') { const z = +o.z || 0, ep = Math.max(0.05, +o.ep || 0.18), nm = o.type === 'balcon' ? 'balcon' : 'palier';
        add('z', u + L / 2, z, o.gc ? HC.mid : HC.top, f2(z) + ' m', 'DESSUS du ' + nm + ' (depuis le sol) : glisse haut / bas — se cale sous une porte');
        add('l', u, z - ep / 2, HC.side, '', 'bord GAUCHE du ' + nm + ' : glisse pour élargir / rétrécir');
        add('r', u + L, z - ep / 2, HC.side, f2(L) + ' m', 'bord DROIT du ' + nm + ' : glisse pour élargir / rétrécir');
        if (o.gc) add('g', u + L / 4, z + Math.max(0.3, +o.gch || 1), HC.top, f2(Math.max(0.3, +o.gch || 1)) + ' m', 'HAUT du garde-corps : glisse haut / bas = sa hauteur');
        add('e', u + 3 * L / 4, z - ep, HC.bot, f2(ep) + ' m', 'DESSOUS de la dalle : glisse haut / bas = épaisseur'); }
      else if (o.type === 'pierre' || o.type === 'lib') { const z0 = +o.z0 || 0, h = Math.max(0.1, +o.h || 0.6);
        add('l', u, z0 + h / 2, HC.side, '', 'bord GAUCHE : glisse pour élargir / rétrécir'); add('r', u + L, z0 + h / 2, HC.side, f2(L) + ' m', 'bord DROIT : glisse pour élargir / rétrécir');
        add('h', u + L / 2, z0 + h, HC.top, f2(h) + ' m', 'HAUT : glisse haut / bas = hauteur'); add('b', u + L / 2, z0, HC.bot, f2(z0) + ' m', 'BAS : glisse haut / bas (le haut ne bouge pas)'); }
      else if (PUI.FAC_O && PUI.FAC_O[o.type]) { const M = pgData().maison, z = o.type === 'lambreq' ? Math.max(0, +M.Hs || 0) + (+M.He || 2.7) - 0.3 : (+o.z0 || 0) + 0.15;   // AVANCÉE : bouts gauche / droit (largeur)
        add('l', u, z, HC.side, '', 'bord GAUCHE : glisse pour élargir / rétrécir'); add('r', u + L, z, HC.side, f2(L) + ' m', 'bord DROIT : glisse pour élargir / rétrécir'); }
      else if (o.type === 'barriere') { const z0 = +o.z0 || 0, h = Math.max(0.2, +o.h || 1); add('l', u, z0 + h / 2, HC.side, '', 'bout GAUCHE : glisse pour allonger / raccourcir'); add('r', u + L, z0 + h / 2, HC.side, f2(L) + ' m', 'bout DROIT : glisse pour allonger / raccourcir'); add('h', u + L / 2, z0 + h, HC.top, f2(h) + ' m', 'HAUTEUR de la barrière : glisse haut / bas'); }
      else if (PUI.ROOF_O && PUI.ROOF_O[o.type]) {   // TOITURE : bouts (largeur) + point haut (cheminée, lucarne, pignon) — hauteurs depuis le niveau 0
        const M = pgData().maison, R = PUI.roofFn(M), F = PUI.roofFrame(pgRoofB(M), vk), pn = R.pan(vk), og = pgOrigins[tag]; if (!og) return;
        const A = (h, uu, zN, col, lbl, tip) => add(h, uu, zN + (og.Hs - pgGndAt(og, uu * 1000)) / 1000, col, lbl, tip), zr = (uu, ss) => R.z(...F.pt(uu, ss)), uc = u + L / 2, s0 = +o.s || 0;
        let zm = R.He + 0.3; if ((o.type === 'velux' || o.type === 'solaire') && pn) zm = zr(uc, (s0 + (+o.h || 0.98) / 2) * pn.cos); else if (o.type === 'cheminee' || o.type === 'lucarne') { const z = zr(uc, s0); if (isFinite(z)) zm = z + 0.3; }
        if (!o.pid) { A('l', u, zm, HC.side, '', 'bord GAUCHE : glisse pour élargir / rétrécir'); A('r', u + L, zm, HC.side, f2(L) + ' m', 'bord DROIT : glisse pour élargir / rétrécir'); }   // pignon d'une PARTIE de façade : sa largeur se règle dans ② « Parties de la façade »
        if (o.type === 'cheminee') { const A2 = Math.max(0.2, +o.A || 0.5), C = [[u, s0], [u + L, s0], [u + L, s0 + A2], [u, s0 + A2]].map(q => zr(...q)).filter(isFinite), zt = (C.length ? Math.max(...C) : R.He) + Math.max(0.1, +o.dep || 0.6); A('h', uc, zt, HC.top, f2(+o.dep || 0.6) + ' m', 'HAUT de la cheminée : glisse haut / bas (dépassement du toit)'); }
        if (o.type === 'lucarne') { const z = zr(uc, s0); if (isFinite(z)) { const zt = z + Math.max(0.4, +o.hd || 1.2), zk = zt + (L / 2) * Math.tan(Math.max(10, Math.min(70, +o.pente || 45)) * Math.PI / 180);
          A('h', uc - L / 4, zt, HC.mid, f2(+o.hd || 1.2) + ' m', 'HAUT de la façade du chien assis : glisse haut / bas');
          A('k', uc, zk, HC.top, f2(zk) + ' m', 'POINTE du chien assis : glisse haut / bas = pente de son toit — s’aimante sur la hauteur du faîtage de la maison'); } }
        if (o.type === 'fronton') A('h', uc, +o.hf2 || R.Hf, HC.top, f2(+o.hf2 || R.Hf) + ' m', 'SOMMET du pignon (depuis le niveau 0) : glisse haut / bas'); }
    });
    return out;
  }
  // bas des menuiseries de la vue (m depuis le sol) : un balcon / palier s'y cale
  function pgDoorSills(tag) { const og = pgOrigins[tag]; if (!og) return []; return pgMenuGroups().filter(g => g.ents[0] && g.ents[0].pg === tag && g.pgm.obj == null && g.pgm.ann == null).map(g => { const b = pgGroupBox(g), u0 = b[0] - og.ox, u1 = b[2] - og.ox; return { u0: u0 / 1000, u1: u1 / 1000, z: (b[1] - og.oy - pgGndAt(og, (u0 + u1) / 2)) / 1000, lbl: g.pgm.lbl }; }); }
  function pgSill(tag, u0, u1, z, tol) { let best = null; pgDoorSills(tag).forEach(d => { if (d.u1 < u0 - 0.3 || d.u0 > u1 + 0.3 || d.z < 0.4) return; const e = Math.abs(d.z - z); if (e < tol && (!best || e < best.e)) best = { e, z: d.z, lbl: d.lbl }; }); return best; }
  // op = { t: 'place', type, pts: [[fx, fy]…] } (balcon / palier : 1 clic ; escalier : HAUT puis BAS ; barrière : 2 bouts)
  //    | { t: 'handle', oi, h, dfx, dfy } (poignée glissée, fractions de l'image)
  async function pgObjOp(vk, row, op) {
    const tag = vk + ':' + row, G0 = pgData(), M = G0.maison, OB = (G0.objets = G0.objets || []), r2 = v => Math.round(v * 100) / 100, r05 = v => Math.round(v * 20) / 20; if (!op || !pgShotGeo[tag]) return;
    let msg = '';
    const landOf = (o, ut, zt) => OB.find(q => q !== o && (q.type === 'balcon' || q.type === 'palier') && (q.face || 'avant') === vk && ut > (+q.u || 0) - 0.6 && ut < (+q.u || 0) + Math.max(0.3, +q.L || 1) + 0.6 && Math.abs((+q.z || 0) - zt) < 0.5);
    const stairSet = (o, ut, zt, ub) => { const l = landOf(o, ut, zt); if (l) { const a = +l.u || 0, b = a + Math.max(0.3, +l.L || 1); zt = +l.z || zt; if (ut < a) ut = a; else if (ut > b) ut = b; }   // arrive sur un balcon / palier : à sa hauteur, contre son bord
      o.z = r2(Math.max(0.1, zt)); const run = Math.max(0.5, r05(Math.abs(ut - ub))); o.dir = ut >= ub ? 'droite' : 'gauche'; o.run = run; o.u = r05(Math.max(0, o.dir === 'droite' ? ut - run : ut)); if (o.off == null) o.off = 0; return l; };
    pushHistory();
    if (op.t === 'place') { const P = (op.pts || []).map(q => pgShotPick(tag, q[0], q[1])).filter(Boolean); if (!P.length) return;
      if (op.type === 'balcon' || op.type === 'palier') { const o = PUI.objNew(op.type, M, vk, 0), L = Math.max(0.3, +o.L || 1); o.u = r05(Math.max(0, P[0].u - L / 2)); let z = Math.max(op.type === 'palier' ? 0.1 : 0.3, P[0].z); const sl = pgSill(tag, o.u, o.u + L, z, 0.6); if (sl) z = sl.z; o.z = r2(z); OB.push(o); msg = (PUI.OBJ_K || {})[op.type] + ' posé, dessus à ' + fmtM(o.z * 1000) + ' m du sol' + (sl ? ' (calé sous ' + sl.lbl + ')' : ''); }
      else if (PUI.ROOF_O && PUI.ROOF_O[op.type]) {   // TOITURE : posé là où on clique sur le toit de cette façade (u = milieu ; s déduit de la hauteur cliquée)
        const og = pgOrigins[tag], zN = P[0].z + ((og ? pgGndAt(og, P[0].u * 1000) - og.Hs : 0) / 1000), B = pgRoofB(M);
        const o = PUI.roofDefaults(PUI.objNew(op.type, M, vk, 0), M, B), pn = PUI.roofFn(M).pan(vk), L = Math.max(0.2, +o.L || 1);
        if (!pn && op.type !== 'cheminee') { echo('⚠ Pas de pan de toit vu depuis cette façade (toit ' + (M.toit || '2pans') + ') : pose-le sur une façade côté pente.'); return; }
        o.u = r05(P[0].u - L / 2); const sh = pn ? Math.max(0, (zN - (+M.He || 0)) / pn.tan) : null;
        if (pn && (op.type === 'velux' || op.type === 'solaire')) o.s = r2(Math.max(0, sh / pn.cos - (+o.h || 0.98) / 2));
        if (pn && (op.type === 'cheminee' || op.type === 'lucarne')) o.s = r2(Math.max(0, sh - (op.type === 'cheminee' ? (+o.A || 0.5) / 2 : 0)));
        PUI.roofDefaults && (o.u = r05(Math.max(PUI.roofFrame(B, vk).u0, Math.min(o.u, PUI.roofFrame(B, vk).u0 + PUI.roofFrame(B, vk).W - L))));
        OB.push(o); msg = (PUI.OBJ_K || {})[op.type] + ' posé à ' + fmtM(o.u * 1000) + ' m du bord gauche' + (o.s != null ? ' · ' + fmtM(o.s * 1000) + ' m ' + (op.type === 'velux' || op.type === 'solaire' ? 'depuis la gouttière (le long de la pente)' : 'du mur') : '') + ' — règle ses cotes dans sa carte ou glisse-le sur le plan.'; }
      else if (PUI.FAC_O && PUI.FAC_O[op.type]) {   // AVANCÉE déposée sur le plan (glisser son bouton ＋) : centrée là où on lâche, son bas à cette hauteur
        const o = PUI.objNew(op.type, M, vk, 0), L = Math.max(0.3, +o.L || 1);
        if (op.type !== 'lambreq') { o.u = r05(Math.max(0, P[0].u - L / 2)); o.z0 = r2(Math.max(0, P[0].z)); }
        OB.push(o); msg = (PUI.OBJ_K || {})[op.type] + ' posé' + (op.type === 'lambreq' ? ' sous le bord du toit' : ' à ' + fmtM(o.u * 1000) + ' m du bord gauche, bas à ' + fmtM(o.z0 * 1000) + ' m du sol') + ' — règle ses cotes dans sa carte'; }
      else if (op.type === 'descente') { const o = PUI.objNew('descente', M, vk, 0); o.u = r2(Math.max(0, P[0].u - 0.04)); OB.push(o); msg = '🌧 Descente EP posée à ' + fmtM(o.u * 1000) + ' m du bord gauche (du sol à la gouttière) — glisse-la sur le plan pour l’ajuster'; }
      else if (op.type === 'escalier' && P.length >= 2) { const o = PUI.objNew('escalier', M, vk, 0); o.off = 0; o.L = 1; const l = stairSet(o, P[0].u, P[0].z, P[1].u); if (l) { o.land = OB.indexOf(l); PUI.stairOnto && PUI.stairOnto(o, l); } OB.push(o); msg = '🪜 Escalier posé : ' + fmtM(o.z * 1000) + ' m à monter sur ' + fmtM(o.run * 1000) + ' m' + (l ? ' — arrive sur le ' + l.type : ''); }
      else if (op.type === 'barriere' && op.line) {   // posée SUR le trait choisi : tout le trait s'il est court (terrasse, muret…), sinon 2 m autour du clic
        const o = PUI.objNew('barriere', M, vk, 0), A = pgShotPick(tag, op.line.x0, op.line.y), B2 = pgShotPick(tag, op.line.x1, op.line.y); if (!A || !B2) return;
        const s0 = Math.min(A.u, B2.u), s1 = Math.max(A.u, B2.u), Ls = s1 - s0, c = P[0].u;
        if (op.st) { o.st = op.st; if (op.st === 'portail' || op.st === 'portillon' || op.st === 'grillage') o.h = op.st === 'grillage' ? 1.5 : 1.6; }   // CLÔTURE / PORTAIL : même pose qu'une barrière
        const L0 = op.st === 'portail' ? 3.5 : op.st === 'portillon' ? 1.5 : 2;
        if (Ls <= (op.st === 'portail' || op.st === 'portillon' ? L0 : 8)) { o.u = r2(s0); o.L = Math.max(0.3, r2(Ls)); } else { o.L = L0; o.u = r2(Math.min(s1 - L0, Math.max(s0, c - L0 / 2))); }
        const z = pgShotPick(tag, (op.line.x0 + op.line.x1) / 2, op.line.y); o.z0 = z && z.z > 0.02 ? r2(z.z) : 0; o.off = op.st && o.z0 < 0.05 ? 2 : 0;   // clôture / portail posé au sol : 2 m devant la façade (réglable)
        const dk = OB.find(q => (q.type === 'balcon' || q.type === 'palier') && (q.face || 'avant') === vk && Math.abs((+q.z || 0) - o.z0) < 0.05 && o.u < (+q.u || 0) + Math.max(0.3, +q.L || 1) && o.u + o.L > (+q.u || 0));
        if (dk) { o.off = r2(Math.max(0, Math.max(0.3, +dk.A || 1) - 0.05)); o.on = OB.indexOf(dk); o.onU = +dk.u || 0; o.onZ = +dk.z || 0; o.onL = Math.max(0.3, +dk.L || 1); }   // trait = dessus d'un palier / balcon : barrière sur son bord AVANT, RELIÉE à lui (le suit)
        OB.push(o); msg = '🚧 Barrière posée sur le trait ' + (o.z0 ? 'à ' + fmtM(o.z0 * 1000) + ' m du sol' : 'du sol') + ' : ' + fmtM(o.L * 1000) + ' m — étire ses bouts bleus (même au-delà de la maison), règle sa hauteur au point orange'; }
      else return; }
    else if (op.t === 'handle') { const o = OB[op.oi]; if (!o) return; const sg = pgShotGeo[tag], dx = op.dfx * sg.W / sg.v.pxPerMm / 1000, dy = -op.dfy * sg.H / sg.v.pxPerMm / 1000;
      if (o.type === 'escalier') { const E = pgStairEnds(o);
        if (!E) o.z = r2(Math.max(0.1, (+o.z || 0) + dy));
        else { let ut = E.t, ub = E.b, zt = +o.z || 0; if (op.h === 't') { ut += dx; zt += dy; } else ub += dx; const l = stairSet(o, ut, zt, ub); if (op.h === 't') o.land = l ? OB.indexOf(l) : ''; if (l && o.land !== '' && PUI.stairOnto) PUI.stairOnto(o, l); msg = '🪜 Escalier : ' + fmtM(o.z * 1000) + ' m à monter sur ' + fmtM(o.run * 1000) + ' m' + (l ? ' — arrive sur le ' + l.type : ''); } }
      else if ((o.type === 'balcon' || o.type === 'palier' || o.type === 'pierre' || o.type === 'lib' || (PUI.FAC_O && PUI.FAC_O[o.type])) && (op.h === 'l' || op.h === 'r')) { const u = +o.u || 0, L = Math.max(0.3, +o.L || 1);
        if (op.h === 'l') { const nu = Math.min(u + L - 0.3, r05(u + dx)); o.L = r2(L - (nu - u)); o.u = r2(nu); } else o.L = Math.max(0.3, r05(L + dx));
        msg = (PUI.OBJ_K || {})[o.type] + ' : ' + fmtM(o.L * 1000) + ' m de large'; }
      else if ((o.type === 'balcon' || o.type === 'palier') && op.h === 'g') { o.gch = Math.max(0.3, r05((+o.gch || 1) + dy)); msg = 'Garde-corps : ' + fmtM(o.gch * 1000) + ' m de haut'; }
      else if ((o.type === 'balcon' || o.type === 'palier') && op.h === 'e') { o.ep = Math.max(0.05, Math.min(0.6, r2((+o.ep || 0.18) - dy))); msg = (PUI.OBJ_K || {})[o.type] + ' : dalle de ' + fmtM(o.ep * 1000) + ' m'; }
      else if ((o.type === 'pierre' || o.type === 'lib') && op.h === 'b') { const z0 = +o.z0 || 0, top = z0 + Math.max(0.1, +o.h || 0.6), nz = Math.max(0, Math.min(top - 0.1, r05(z0 + dy))); o.z0 = nz; o.h = r2(top - nz); msg = (PUI.OBJ_K || {})[o.type] + ' : bas à ' + fmtM(o.z0 * 1000) + ' m, ' + fmtM(o.h * 1000) + ' m de haut'; }
      else if (o.type === 'lucarne' && op.h === 'k') { const R = PUI.roofFn(M), F = PUI.roofFrame(pgRoofB(M), o.face || 'avant'), L = Math.max(0.2, +o.L || 1.3), uc = (+o.u || 0) + L / 2, zb = R.z(...F.pt(uc, Math.max(0, +o.s || 0)));
        if (isFinite(zb)) { const zt = zb + Math.max(0.4, +o.hd || 1.2), zk0 = zt + (L / 2) * Math.tan(Math.max(10, Math.min(70, +o.pente || 45)) * Math.PI / 180); let zk = Math.min(R.Hf, zk0 + dy); if (Math.abs(zk - R.Hf) < 0.03) zk = R.Hf;
          o.pente = Math.round(Math.max(10, Math.min(70, Math.atan(Math.max(0.01, zk - zt) / (L / 2)) * 180 / Math.PI)) * 10) / 10; msg = '🛖 Chien assis : pointe à ' + fmtM((zt + (L / 2) * Math.tan(o.pente * Math.PI / 180)) * 1000) + ' m (pente ' + o.pente + '°)' + (zk === R.Hf ? ' — à la hauteur du faîtage' : ''); } }
      else if ((o.type === 'pierre' || o.type === 'lib') && op.h === 'h') { o.h = Math.max(0.1, r05((+o.h || 0.6) + dy)); msg = (PUI.OBJ_K || {})[o.type] + ' : ' + fmtM(o.h * 1000) + ' m de haut'; }
      else if (o.type === 'balcon' || o.type === 'palier') { let z = Math.max(0.1, (+o.z || 0) + dy); const L = Math.max(0.3, +o.L || 1), sl = pgSill(tag, +o.u || 0, (+o.u || 0) + L, z, 0.12); if (sl) z = sl.z; o.z = r2(z); msg = (PUI.OBJ_K || {})[o.type] + ' : dessus à ' + fmtM(o.z * 1000) + ' m du sol' + (sl ? ' (calé sous ' + sl.lbl + ')' : ''); }
      else if (o.type === 'barriere') { const u = +o.u || 0, L = Math.max(0.3, +o.L || 1);
        // bouts : libres (même au-delà de la maison), calés sur le bout d'un trait à la même hauteur (à 15 cm près)
        const z0 = +o.z0 || 0, ends = ((pgShotGeo[tag] || {}).hz || []).filter(q => Math.abs(q.z - z0) < 0.05).flatMap(q => [q.u0, q.u1]), snp = x => { let b = null; ends.forEach(e => { if (Math.abs(e - x) < 0.15 && (b == null || Math.abs(e - x) < Math.abs(b - x))) b = e; }); return b == null ? r05(x) : r2(b); };
        if (op.h === 'l') { const nu = Math.min(u + L - 0.3, snp(u + dx)); o.L = r2(L - (nu - u)); o.u = r2(nu); } else if (op.h === 'r') o.L = Math.max(0.3, r2(snp(u + L + dx) - u)); else o.h = Math.max(0.2, r05((+o.h || 1) + dy));
        msg = '🚧 Barrière : ' + fmtM(o.L * 1000) + ' m × ' + fmtM((+o.h || 1) * 1000) + ' m'; }
      else if (o.type === 'lucarne' && /^l[fbk]$/.test(op.h)) { const S = pgLucSide(o, M, vk); if (!S) return;   // vue de CÔTÉ
        if (op.h === 'lk') { const zk = Math.max(S.zt + 0.1, Math.min(S.Hf - 0.05, S.zk + dy));   /* jamais au-dessus du faîtage de la maison */ o.pente = Math.round(Math.max(10, Math.min(70, Math.atan((zk - S.zt) / (S.L / 2)) * 180 / Math.PI))); msg = '🛖 Chien assis : faîtage à ' + fmtM(zk * 1000) + ' m (pente ' + o.pente + '°)'; }
        else if (op.h === 'lf') { { const cur = +o.hd || 1.2, lim = S.Hf - 0.05 - (S.zk - S.zt) - S.zb; o.hd = r2(Math.max(0.4, dy > 0 ? Math.max(cur, Math.min(lim, cur + dy)) : cur + dy)); } o.s = r2(Math.max(0, (+o.s || 0) + dx * S.su)); msg = '🛖 Chien assis : façade ' + fmtM(o.hd * 1000) + ' m · ' + fmtM(o.s * 1000) + ' m du mur'; }
        else { const t = S.tan, ds = (dx * S.su + dy * t) / (1 + t * t); o.s = r2(Math.max(0, (+o.s || 0) + ds)); msg = '🛖 Chien assis : ' + fmtM(o.s * 1000) + ' m du mur'; } }
      else if (PUI.ROOF_O && PUI.ROOF_O[o.type]) { const u = +o.u || 0, L = Math.max(0.2, +o.L || 1);
        if (op.h === 'l') { const nu = Math.min(u + L - 0.3, r2(u + dx)); o.L = r2(L - (nu - u)); o.u = nu; } else if (op.h === 'r') o.L = Math.max(0.3, r2(L + dx));
        else if (o.type === 'cheminee') o.dep = Math.max(0.1, r2((+o.dep || 0.6) + dy)); else if (o.type === 'lucarne') o.hd = Math.max(0.4, r2((+o.hd || 1.2) + dy));
        else if (o.type === 'fronton') { o.hf2 = r2(Math.max((+M.He || 0) + 0.3, Math.min((+M.Hf || 99) + (o.pid ? 3 : 0), (+o.hf2 || +M.Hf || 0) + dy))); o.hfm = 1; }
        msg = (PUI.OBJ_K || {})[o.type] + ' : ' + fmtM(o.L * 1000) + ' m de large' + (o.type === 'cheminee' ? ' · dépasse de ' + fmtM(o.dep * 1000) + ' m' : o.type === 'lucarne' ? ' · façade ' + fmtM(o.hd * 1000) + ' m' : o.type === 'fronton' ? ' · sommet à ' + fmtM(o.hf2 * 1000) + ' m' : ''); } }
    dirtySinceSave = true; await pgGenerate(false);
    const pan = $('plansPanel'); if (pan && pan.classList.contains('open')) pgRender();
    if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    if (msg) echo(msg + ' — plans, plan masse et 3D suivent.');
  }
  // cassure de pente du terrain glissée sur l'aperçu (dx en mm) : M.hsK[vk].a / .b
  async function pgKneeShift(vk, c, dx) {
    const G0 = pgData(), M = G0.maison, og = pgOrigins[vk + ':0'] || pgOrigins[vk + ':1']; if (!og || !og.kn) return;
    pushHistory(); M.hsK = M.hsK || {}; const K = M.hsK[vk] = Object.assign({}, M.hsK[vk]), r = v => Math.round(v * 100) / 100, Wm = og.kn.Wf / 1000;
    const nv = Math.max(0, Math.min(Wm, (og.kn[c] + dx) / 1000)); K[c] = r(nv);
    if (c === 'a' && K.b != null && K.b !== '' && +K.b < nv) K.b = r(nv); if (c === 'b' && K.a != null && K.a !== '' && +K.a > nv) K.a = r(nv);
    if (K.a === 0 || Math.abs(+K.a) < 0.005) delete K.a; if (K.b != null && Math.abs(+K.b - Wm) < 0.005) delete K.b; if (!Object.keys(K).length) delete M.hsK[vk];
    dirtySinceSave = true; await pgGenerate(false);
    const pan = $('plansPanel'); if (pan && pan.classList.contains('open')) pgRender();
    if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    echo('⛰ Pente du terrain (' + vk + ') : ' + (c === 'a' ? 'départ' : 'fin') + ' à ' + fmtM(nv * 1000) + ' m du bord gauche.');
  }
  // déplacement d'une menuiserie depuis l'image de la page (dx, dy en mm) : même règle que le glisser sur le plan
  // ③ OBJET glissé sur une élévation (plan ou aperçu de la page) : dx / dy en mm dans le repère de CETTE vue.
  //   vue de face (sa façade ou l'opposée) -> position le long du mur ; vue de côté -> écart du mur (escalier) ; dy -> hauteur
  async function pgObjShift(vk, oi, dx, dy) {
    const G0 = pgData(); if (PUI.blockRoot) oi = PUI.blockRoot(G0.objets || [], oi);   // objet RELIÉ (escalier, barrière sur un palier) : c'est tout le bloc qui bouge
    const o = (G0.objets || [])[oi]; if (!o) return;
    if (o.pid) { echo('🔺 Ce pignon suit une PARTIE de la façade : change sa place et sa largeur dans ② Maison & toiture › 🧩 Parties de la façade (son point ROUGE règle son sommet).'); return; }
    const AX = { avant: [1, 0], arriere: [-1, 0], 'pignon-g': [0, -1], 'pignon-d': [0, 1] }, NO = { avant: [0, -1], arriere: [0, 1], 'pignon-g': [-1, 0], 'pignon-d': [1, 0] };
    const f = o.face || 'avant', d = [AX[vk][0] * dx / 1000, AX[vk][1] * dx / 1000], du = d[0] * AX[f][0] + d[1] * AX[f][1], dn = d[0] * NO[f][0] + d[1] * NO[f][1], r2 = v => Math.round(v * 100) / 100;
    pushHistory();
    if (Math.abs(du) > 1e-4) o.u = r2(o.type === 'barriere' || o.type === 'lambreq' ? (+o.u || 0) + du : Math.max(0, (+o.u || 0) + du));   // une barrière peut sortir de la maison
    if (Math.abs(dn) > 1e-4 && o.type === 'barriere') o.off = r2(Math.max(0, (+o.off || 0) + dn));
    if (Math.abs(dn) > 1e-4 && o.type === 'escalier') o.off = r2(Math.max(0, (+o.off || 0) + dn));
    const RO = PUI.ROOF_O && PUI.ROOF_O[o.type], pn = RO ? PUI.roofFn(G0.maison).pan(f) : null;
    if (RO && Math.abs(dn) > 1e-4 && o.type !== 'fronton') o.s = r2(Math.max(0, (+o.s || 0) - dn / ((o.type === 'velux' || o.type === 'solaire') && pn ? pn.cos : 1)));   // vu de côté : glisser = avancer / reculer dans la pente
    if (RO && dy && vk === f) { const z = dy / 1000; if (o.type === 'fronton') o.hf2 = r2(Math.max((+G0.maison.He || 0) + 0.3, Math.min(+G0.maison.Hf || 99, (+o.hf2 || 0) + z))); else if (pn) o.s = r2(Math.max(0, (+o.s || 0) + z / pn.tan / (o.type === 'velux' || o.type === 'solaire' ? pn.cos : 1))); else if (o.type === 'cheminee') o.dep = r2(Math.max(0.1, (+o.dep || 0.6) + z)); dy = 0; }
    else if (RO) dy = 0;
    if (o.type === 'descente' || o.type === 'lambreq') dy = 0;   // du sol à la gouttière / sous le bord du toit : seule la position compte
    if (dy) { const z = dy / 1000; if (o.type === 'balcon' || o.type === 'palier' || o.type === 'escalier') o.z = r2(Math.max(0.1, (+o.z || 0) + z)); else o.z0 = r2(Math.max(0, (+o.z0 || 0) + z)); }
    dirtySinceSave = true; await pgGenerate(false);
    const pan = $('plansPanel'); if (pan && pan.classList.contains('open')) pgRender();
    if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    echo('🧱 ' + ((PUI.OBJ_K || {})[o.type] || 'Objet') + ' ' + (oi + 1) + ' replacé : ' + fmtM((+o.u || 0) * 1000) + ' m du bord gauche' + (o.type === 'escalier' ? ' · ' + fmtM((+o.off || 0) * 1000) + ' m du mur' : '') + (o.s != null && PUI.ROOF_O && PUI.ROOF_O[o.type] ? ' · ' + fmtM((+o.s || 0) * 1000) + ' m ' + (o.type === 'velux' ? 'depuis la gouttière' : 'du mur') : '') + (o.type === 'fronton' ? ' · sommet à ' + fmtM((+o.hf2 || 0) * 1000) + ' m' : '') + ' — plans, plan masse et 3D suivent.');
  }
  // ANNEXE (véranda, carport, garage…) glissée sur une élévation : se déplace le long de cette façade (dx en mm)
  async function pgAnnShift(vk, ai, dx) {
    const G0 = pgData(), a = ((G0.vol || {}).annexes || [])[ai]; if (!a || !dx) return;
    const AX = { avant: [1, 0], arriere: [-1, 0], 'pignon-g': [0, -1], 'pignon-d': [0, 1] }[vk], r2 = v => Math.round(v * 100) / 100;
    pushHistory(); const x0 = a.x, y0 = a.y, at0 = a.attach;
    a.x = r2((+a.x || 0) + AX[0] * dx / 1000); a.y = r2((+a.y || 0) + AX[1] * dx / 1000); a.align = ''; G0.vol.manual = true;
    if (PUI.annGlue && !(a.nature === 'abri' && a.attach === 'libre')) PUI.annGlue(a, G0.maison);   // reste COLLÉ à la maison (glisse le long de son mur, peut passer sur le mur d'à côté)
    const stuck = a.x === x0 && a.y === y0 && a.attach === at0;
    dirtySinceSave = true; await pgGenerate(false);
    const pan = $('plansPanel'); if (pan && pan.classList.contains('open')) pgRender();
    if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    echo(stuck ? '🏠 ' + (a.nom || a.nature || 'Volume') + ' reste collé à la maison : sur cette vue il ne peut pas aller plus loin (glisse-le sur la vue de son mur, ou sur le croquis ②).' : '🏠 ' + (a.nom || a.nature || 'Volume') + ' déplacé — toujours collé à la maison ; plan masse, élévations et 3D suivent.');
  }
  // ↔ RÉPARTIR : les menuiseries choisies (même niveau) à écarts ÉGAUX sur toute la largeur de la façade (bords compris), dans leur ordre actuel
  async function pgMenuSpread(vk, idxs) {
    const V = (pgData().vues || {})[vk], og = Object.values(pgOrigins).find(o => o.v === vk && !o.win); if (!V || !og || !isFinite(og.W)) return;
    const G = pgMenuGroups().filter(g => g.pgm.v === vk && typeof g.pgm.i === 'number' && g.ents[0] && /:0$/.test(g.ents[0].pg));
    const L = idxs.map(i => ({ i, m: V.menus[i], g: G.find(g => g.pgm.i === i) })).filter(q => q.m && q.g).sort((a, b) => a.g.pgm.left - b.g.pgm.left);
    if (L.length < 2) { echo('↔ Répartir : il faut au moins 2 menuiseries sur ce niveau.'); return; }
    const tot = L.reduce((a, q) => a + (+q.m.w || 0) * 1000, 0), gap = (og.W - tot) / (L.length + 1);
    if (gap < 50) { echo('↔ Répartir : pas assez de place sur la façade pour ces ' + L.length + ' menuiseries.'); return; }
    pushHistory(); let u = og.m0 + gap;
    pgMenuGroups().forEach(g2 => { const q = g2.pgm; if (q.v === vk && V.menus[q.i] && (V.menus[q.i].x === '' || V.menus[q.i].x == null)) V.menus[q.i].x = Math.round(q.left / 10) / 100; });
    L.forEach(q => { q.m.x = Math.round(u / 10) / 100; u += (+q.m.w || 0) * 1000 + gap; });
    dirtySinceSave = true; await pgGenerate(false);
    const pan = $('plansPanel'); if (pan && pan.classList.contains('open')) pgRender();
    if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    echo('↔ ' + L.length + ' menuiseries réparties : ' + fmtM(gap) + ' m entre chacune et jusqu’aux bords — avant ET après.');
  }
  async function pgMenuShift(vk, i, dx, dy) {
    if (typeof i === 'string' && i[0] === 'o') return pgObjShift(vk, +i.slice(1), dx, dy);
    if (typeof i === 'string' && i[0] === 'a') return pgAnnShift(vk, +i.slice(1), dx);
    const V = (pgData().vues || {})[vk], m = V && V.menus[i]; if (!m) return;
    const gr = pgMenuGroups().find(g => g.pgm.v === vk && g.pgm.i === i && g.ents[0] && /:0$/.test(g.ents[0].pg)) || pgMenuGroups().find(g => g.pgm.v === vk && g.pgm.i === i); if (!gr) return;
    pushHistory();
    pgMenuGroups().forEach(g2 => { const q = g2.pgm; if (q.v === vk && V.menus[q.i] && (V.menus[q.i].x === '' || V.menus[q.i].x == null)) V.menus[q.i].x = Math.round(q.left / 10) / 100; });
    const pgm = gr.pgm; m.x = Math.max(0, Math.round((pgm.left + dx) / 10) / 100);
    if (dy) { const lo = -(pgm.hs || 0); m.all = Math.round(Math.max(lo, pgm.all * 1000 + dy) / 10) / 100; m.allLibre = true; }
    dirtySinceSave = true; await pgGenerate(false);
    const pan = $('plansPanel'); if (pan && pan.classList.contains('open')) pgRender();
    if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    echo('🪟 ' + (pgm.lbl || 'Menuiserie') + ' déplacée depuis la page : ' + fmtM(m.x * 1000) + ' m du bord gauche' + (dy ? ' · allège ' + fmtM(m.all * 1000) + ' m' : '') + ' — avant ET après.');
  }
  function pgSchedule() { clearTimeout(pgTimer); pgTimer = setTimeout(() => pgGenerate(false), 200); }
  function pmFocus() { if (!scene.entities.some(e => e.pm2)) { echo('ℹ Plan masse pas encore posé dans l’Objet : valide-le au ①.'); return; } pgFocus(e => e.pm2); }
  function pgFocus(flt) {
    const ents = scene.entities.filter(flt || (e => e.pg)); if (!ents.length) return;
    let a = 1e18, b = 1e18, c = -1e18, d = -1e18; ents.forEach(e => { const q = R._bbox(e); a = Math.min(a, q[0]); b = Math.min(b, q[1]); c = Math.max(c, q[2]); d = Math.max(d, q[3]); });
    const pan = $('plansPanel'), cr = cv.getBoundingClientRect(), pr = (pan && pan.classList.contains('open')) ? pan.getBoundingClientRect() : null;
    const visW = pr && pr.left > cr.left + 200 ? Math.min(view.canvasW, pr.left - cr.left - 10) : view.canvasW;
    const w = c - a, h = d - b; view.pxPerMm = Math.min(visW / (w * 1.1), view.canvasH / (h * 1.15)); view.panXmm = (a + c) / 2 - visW / 2 / view.pxPerMm; view.panYmm = (b + d) / 2 - view.canvasH / 2 / view.pxPerMm; setActivePage('model'); paint();
  }
  // ---- panneau de l'éditeur + VRAIE fenêtre séparée (même application, canal interne) ----
  const pgNotes = () => { const o = {}; Object.keys(pgData().vues || {}).forEach(k => { o[k] = (pgData().vues[k].menus || []).map(m => m._lib || ''); }); return o; };
  function pgPreviewUrl(m) {
    const it = facPickLib(m.type, pgR1(m.w), pgR1(m.h), m.vt); if (!it) return null;
    const c1 = document.createElement('canvas'); c1.width = 220; c1.height = 190;
    const prev = libVolet; libVolet = m.vol || 'vierge'; try { libDrawThumb(c1, it); } finally { libVolet = prev; }
    return { url: c1.toDataURL('image/png'), label: (FAC_TYPES[m.type] || '') + ' ' + (it.w / 10) + '×' + (it.h / 10) + ' cm' + (it.v > 1 ? ' · ' + it.v + ' vantaux' : it.v === 1 && (m.type === 'fenetre' || m.type === 'pf') ? ' · 1 vantail' : '') + (m.vol && m.vol !== 'vierge' ? ' · volet ' + m.vol : '') };
  }
  let pgChan = null; try { pgChan = new BroadcastChannel('qlygocad-plans'); } catch (e) { }
  function pgSend(m) { m.from = 'main'; m.mid = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); try { pgChan && pgChan.postMessage(m); } catch (e) { } try { localStorage.setItem('qlygocad.plansMsg', JSON.stringify(m)); } catch (e) { } }
  // NUANCIER : les teintes viennent du serveur QLYGO (lecture seule : /api/teintes et /api/teintes-societe), pour l'éditeur et les fenêtres séparées
  function pgApi(path) {
    path = String(path || ''); if (!/^\/api\/teintes(-societe)?(\?|$)/.test(path)) return Promise.resolve(null);
    if (typeof window.QCAD_TEINTES_STUB === 'function') return Promise.resolve(window.QCAD_TEINTES_STUB(path));   // tests
    return qlygoNative('GET', path, { keepSession: true }).then(r => r && r.status === 200 ? r.json : null, () => null);
  }
  let pgDosTeinte = null;   // { code, four } : teinte de la page Renseignements du dossier ouvert
  async function pgTeinteSync() {
    const G0 = scene.plansGen, D = pgDosTeinte; if (!G0 || !D) return; const M = G0.maison || (G0.maison = {});
    if (!D.code) { if (G0.dosTeinte) { delete G0.dosTeinte; pgTeinteDone(); } return; }
    let T = G0.dosTeinte && G0.dosTeinte.code === D.code && G0.dosTeinte.hex ? G0.dosTeinte : null;
    if (!T) { const r = window.QCAD_TEINTES ? await window.QCAD_TEINTES.resolve(pgApi, D.code, D.four) : null; T = { code: D.code, four: (r && r.four) || D.four, hex: (r && r.hex) || pgColText(D.code) || null }; }
    const before = JSON.stringify([G0.dosTeinte, M.teinte, M.teinteNom]); G0.dosTeinte = T;
    if (M.teinteSrc !== 'plan' && T.hex) { M.teinte = T.hex; M.teinteNom = T.code; M.teinteFour = T.four || ''; M.teinteSrc = 'dossier'; }
    if (before !== JSON.stringify([G0.dosTeinte, M.teinte, M.teinteNom])) pgTeinteDone();
  }
  function pgTeinteDone() { const pan = $('plansPanel'); if (pan && pan.classList.contains('open')) pgRender(); if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() }); if (pg3dOpen) pg3dPush(); }
  const pgSeen = {};
  function pgOnMsg(m) {
    if (!m || m.from !== 'win') return; if (m.id) { if (pgSeen[m.id]) return; pgSeen[m.id] = 1; }
    if (m.t === 'hello') { pgWinOpen = true; spaceSwap('plans'); pgModeSync(); ensureLibData().then(() => pgSend({ t: 'state', data: pgData(), notes: pgNotes() })); }
    else if (m.t === 'update' && m.data && m.data.maison) { scene.plansGen = m.data; dirtySinceSave = true; pgSchedule(); }
    else if (m.t === 'focus') pgFocus();
    else if (m.t === 'import') pgImportReperage(false);
    else if (m.t === 'masse') pmStart();
    else if (m.t === 'masseFront') pmFront(m.pi, m.i);
    else if (m.t === 'masseCad') pmFromCadastre();
    else if (m.t === 'pmValidate') { if (m.data && m.data.maison) scene.plansGen = m.data; pmValidate(); }
    else if (m.t === 'pmReset') pmReset();
    else if (m.t === 'pmHouse') pmHouse(m.i);
    else if (m.t === 'pmReload') pmReload();
    else if (m.t === 'pmFocus') pmFocus();
    else if (m.t === 'shot') { const r = pgViewShot(m.v, m.row); pgSend({ t: 'shotImg', rid: m.rid, shot: r }); }
    else if (m.t === 'moveMenu') pgMenuShift(m.v, m.i, m.dx, m.dy);
    else if (m.t === 'spread') pgMenuSpread(m.v, m.idxs);
    else if (m.t === 'moveKnee') pgKneeShift(m.v, m.c, m.dx);
    else if (m.t === 'objOp') pgObjOp(m.v, m.row, m.op);
    else if (m.t === 'undo') pgUndo(m.dir < 0 ? -1 : 1);
    else if (m.t === 'cadastre') cadastreCmd(false);
    else if (m.t === 'open3d') pg3dOpenWin();
    else if (m.t === 'hl') pgRowHL(m.v, m.i);
    else if (m.t === 'preview') ensureLibData().then(() => { const r = pgPreviewUrl(m.m || {}); pgSend({ t: 'previewImg', rid: m.rid, url: r && r.url, label: r && r.label }); });
    else if (m.t === 'api') pgApi(m.path).then(j => pgSend({ t: 'apiR', rid: m.rid, json: j }));
    else if (m.t === 'teinteDossier') { const M = pgData().maison; delete M.teinteSrc; pgTeinteSync().then(pgTeinteDone); }
    else if (m.t === 'bye') { pgWinOpen = false; pgModeSync(); }
  }
  if (pgChan) pgChan.onmessage = e => pgOnMsg(e.data);
  window.addEventListener('storage', e => { if (e.key === 'qlygocad.plansMsg' && e.newValue) { try { pgOnMsg(JSON.parse(e.newValue)); } catch (_) { } } });
  function pgNotify() { const pan = $('plansPanel'); if (pan && pan.classList.contains('open') && PUI.refreshNotes) PUI.refreshNotes(pan, pgLocalBridge); if (pgWinOpen) pgSend({ t: 'notes', notes: pgNotes() }); }
  const pgLocalBridge = {
    data: () => pgData(),
    change: () => { dirtySinceSave = true; pgSchedule(); },
    focus: () => { pgPanelHide(); requestAnimationFrame(() => pgFocus()); },   // on reste dans l'Objet plans (mode création), centré sur les plans   // mode exclusif : on repasse au dessin, centré sur les plans
    notes: tab => pgNotes()[tab] || [],
    preview: m => pgPreviewUrl(m),
    objList: () => objVisibleTokens().map(t => { const o = objByToken(t); return o ? [t, (o.custom ? '★ ' : '') + o.name] : null; }).filter(Boolean),
    detach: () => pgDetach(),
    open3d: () => pg3dOpenWin(),
    importRep: () => pgImportReperage(false),
    masse: () => pmStart(),
    masseFront: (pi, i) => pmFront(pi, i),
    masseCad: () => pmFromCadastre(),
    pmValidate: () => pmValidate(),
    snap: (vk, row, fx, fy, tolPx, fromF, ex) => pgShotSnap(vk, row, fx, fy, tolPx, fromF, ex),
    shotHi: (vk, row, fx0, fy0, fx1, fy1, pw, ph) => pgViewShotHi(vk, row, fx0, fy0, fx1, fy1, pw, ph),
    shotPts: (vk, row, key) => pgShotPts(vk, row, key),
    osnapState: () => ({ on: isOn('osnap'), near: isOn('osnapnear') }),
    osnapToggle: id => { if (id === 'osnap' || id === 'osnapnear') toggle(id, false); },
    pmReset: () => pmReset(),
    pmHouse: i => pmHouse(i),
    pmReload: () => pmReload(),
    pmFocus: () => pmFocus(),
    shot: (v, row) => pgViewShot(v, row),
    moveMenu: (v, i, dx, dy) => pgMenuShift(v, i, dx, dy),
    spread: (v, idxs) => pgMenuSpread(v, idxs),
    moveKnee: (v, c, dx) => pgKneeShift(v, c, dx),
    objOp: (v, row, op) => pgObjOp(v, row, op),
    cadastre: () => cadastreCmd(false),
    hasCad: () => pmCadastrePolys().length > 0,
    hl: (v, i) => pgRowHL(v, i),
    api: p => pgApi(p),
    teinteDossier: () => { const M = pgData().maison; delete M.teinteSrc; pgTeinteSync().then(pgTeinteDone); },
    undo: dir => pgUndo(dir),
    canUndo: () => [pgTL.i > 0, pgTL.i < pgTL.s.length - 1],
    close: () => { if (qtPlansOnly()) return; const pan = $('plansPanel'); if (pan) pan.classList.remove('open'); pgModeSync(); },
    tablet: () => qtPlansOnly(), save: () => qtSave(), full: () => qtFull(true), quit: () => qtQuit()
  };
  // DÉPARTEMENT du chantier (code postal de la fiche) : sert à proposer d'abord les maisons types de la région dans ②
  function pgDepOf(drp) { if (!drp) return ''; const same = drp.chantier_identique === undefined ? !drp.chantier_voie : !!drp.chantier_identique, cp = String((same ? drp.adresse_cp : (drp.chantier_cp || drp.adresse_cp)) || '').trim(); if (!/^\d{5}$/.test(cp)) return ''; return cp.startsWith('97') ? cp.slice(0, 3) : cp.startsWith('20') ? '20' : cp.slice(0, 2); }
  function pgDepSync() { try { const d = pgDepOf(lastDossierDrp); if (d) pgData().dep = d; } catch (e) { } }
  function pgRender() { const pan = $('plansPanel'); pgDepSync(); if (pan && PUI.render) PUI.render(pan, pgLocalBridge); }
  // TABLETTE (navigateur tactile, qlygo.fr/qlygocad) : MODE SIMPLIFIÉ = la Création de plans SEULE, plein écran, jamais le dessin
  // classique (ruban, ligne de commande…). Ouvrir un dossier / un plan ouvre directement ① Plan masse. ?classique=1 pour l'éviter.
  try { const H = document.documentElement; if (H.classList.contains('qt-touch') && H.classList.contains('qt-web') && !/[?&]classique=1/.test(location.search)) H.classList.add('qt-plans'); } catch (e) { }
  function qtPlansOnly() { return document.documentElement.classList.contains('qt-plans'); }
  // tablette : messages visibles (la console est cachée) · enregistrer · plein écran · quitter vers le dossier QLYGO
  function qtToast(msg, ms) { let t = $('qtToast'); if (!t) { t = document.createElement('div'); t.id = 'qtToast'; t.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:99999;max-width:min(92vw,640px);padding:11px 16px;border-radius:10px;background:rgba(22,27,39,.97);border:1px solid #2a3348;color:#e8ebf2;font:600 14px Inter,system-ui,sans-serif;box-shadow:0 8px 26px rgba(0,0,0,.5);transition:opacity .25s;pointer-events:none'; document.body.appendChild(t); }
    t.textContent = msg; t.style.opacity = '1'; clearTimeout(t._h); t._h = setTimeout(() => { t.style.opacity = '0'; }, ms || 3200); }
  async function qtSave() { qtToast('⏳ Enregistrement…', 20000); let ok; try { ok = await saveAnyway(); } catch (e) { ok = false; }
    qtToast(ok === false ? '⚠ Enregistrement impossible — vérifie la connexion, puis réessaie.' : currentDossier ? '✅ Plan enregistré dans le dossier ' + currentDossier : '✅ Plan enregistré', ok === false ? 6000 : 3200); return ok !== false; }
  // iPad / iPhone : WebKit QUITTE le plein écran (API Fullscreen) dès qu'un champ prend le focus (clavier) ou au moindre glissé — on ne l'utilise
  //   donc PAS sur iOS. Le seul vrai plein écran y est le mode application : QLYGO ouvert depuis son icône sur l'écran d'accueil (standalone).
  function qtIOS() { const n = navigator; return /iPad|iPhone|iPod/.test(n.userAgent || '') || (n.platform === 'MacIntel' && n.maxTouchPoints > 1); }
  function qtStandalone() { try { return !!(window.__qlygoIPad || /QlygoIPad\//.test(navigator.userAgent) || navigator.standalone || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches); } catch (e) { return false; } }
  if (qtIOS()) document.documentElement.classList.add('qt-ios'); if (qtStandalone()) document.documentElement.classList.add('qt-standalone');
  function qtFullIOS() { qtToast(qtStandalone() ? '✅ Déjà en plein écran (appli QLYGO ou écran d’accueil)' : '📱 Sur iPad, Safari ne garde pas le plein écran pendant la saisie. Pour cacher la barre de Safari : ouvre QLYGO depuis son icône sur l’écran d’accueil (bouton Partager ⬆ → « Sur l’écran d’accueil »).', 7000); }
  function qtFull(toggle) { if (qtIOS()) { if (toggle) qtFullIOS(); return; } const d = document, el = d.documentElement, on = d.fullscreenElement || d.webkitFullscreenElement;
    try { if (on && toggle) (d.exitFullscreen || d.webkitExitFullscreen).call(d); else if (!on) { const r = el.requestFullscreen || el.webkitRequestFullscreen; if (r) { const pr = r.call(el); if (pr && pr.catch) pr.catch(() => { }); } else if (toggle) qtToast('Plein écran non disponible dans ce navigateur : Partager → « Sur l’écran d’accueil » pour l’ouvrir comme une application.', 6000); } } catch (e) { } }
  async function qtQuit() { if (isDirty()) { if (confirm('Enregistrer le plan avant de quitter ?')) { if (!(await qtSave())) return; } else if (!confirm('Quitter SANS enregistrer ? Les modifications seront perdues.')) return; }
    markClean(); location.href = currentDossier ? '/dossier?numero=' + encodeURIComponent(currentDossier) : '/app'; }
  // plein écran INTÉGRAL dès le premier toucher (le navigateur exige un geste de l'utilisateur)
  if (qtPlansOnly() && !qtIOS()) document.addEventListener('touchend', function fs1() { document.removeEventListener('touchend', fs1, true); qtFull(false); }, true);
  async function openPlansPanel() {
    await ensureLibData();
    let pan = $('plansPanel'); if (!pan) { pan = document.createElement('div'); pan.id = 'plansPanel'; document.body.appendChild(pan); }
    // MODE EXCLUSIF : la page de création PREND LA PLACE de la zone de dessin (recouvre ruban, dessin et barre d'état) ; on démarre sur ① Plan masse
    spaceSwap('plans');   // la création de plans travaille dans SON Objet (copie de ton tableau), jamais dans le dessin classique
    pan.classList.add('open', 'pg-x'); pgExclFit(); if (PUI.goStep) PUI.goStep('masse'); setActivePage('model'); pgRender(); pgModeSync(); pgTeinteSync();
    // 1re ouverture sur un dossier QLYGO : on reprend AUTOMATIQUEMENT le repérage travaux (cotes, menuiseries, ITE)
    const G1 = pgData(), hadPlans = scene.entities.some(e => e.pg);
    let imported = false;
    if (currentDossier && !G1.rep && !Object.keys(G1.vues || {}).some(k2 => ((G1.vues[k2] || {}).menus || []).length)) imported = await pgImportReperage(true);
    if (!imported && !scene.entities.some(e => e.pg)) { await pgGenerate(true); echo('🏗 Création de plans : les 4 vues (avant + après) sont dessinées dans le tableau « DPC04 - PLANS FACADES » — modifie les réponses, tout suit en direct.'); }
    // ① plan masse : copie de la maison du cadastre (si chargé) — un dossier déjà dessiné garde l'accès direct aux façades
    if (pmInit(false)) { if (hadPlans) pgData().pm.free = true; pgRender(); }
    else if (pmRefreshCtx()) pgRender();
    { const pm0 = pgData().pm; if (pm0 && scene.rue && pm0.rueDef !== scene.rue) { pm0.rueDef = scene.rue; pgRender(); } }   // nom de rue du dossier (voirie du plan masse)
    // panneau déplaçable par son en-tête
    const head = pan.querySelector('.pg-head'); if (head && !pan.classList.contains('pg-x')) head.onmousedown = ev => { if (ev.target.closest('button')) return; const sx = ev.clientX, sy = ev.clientY, r = pan.getBoundingClientRect(); const mv = e2 => { pan.style.left = Math.max(0, r.left + e2.clientX - sx) + 'px'; pan.style.top = Math.max(0, r.top + e2.clientY - sy) + 'px'; pan.style.right = 'auto'; }; const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); }; document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up); ev.preventDefault(); };
    pgFocus();
  }
  // ======================= REPÉRAGE TRAVAUX (QLYGO) -> CRÉATION DE PLANS =======================
  // QlygoCAD s'ouvre depuis le repérage travaux du dossier : on lit, façade par façade, les cotes (« Cote maison »),
  // les menuiseries (M1, M2… : nature, largeur, hauteur, allège, et leur contour sur la photo -> position), les zones
  // d'ITE (+ rail de départ) et les débords de toit, et on PRÉ-REMPLIT la page. Tout reste modifiable ensuite.
  const PG_REP_FAC = { avant: 'avant', arriere: 'arriere', pignon_gauche: 'pignon-g', pignon_droit: 'pignon-d' };
  // libellé de couleur (page Renseignements) -> #rrggbb : « #383e42 », « RAL 7016 », « gris anthracite », « blanc »… (sinon null)
  const PG_RAL = { 9016: '#f1f0ea', 9010: '#f1ece1', 9001: '#e9e0d2', 9003: '#f4f4f0', 1013: '#e3d9c6', 1015: '#e6d2b5', 7016: '#383e42', 7015: '#4f5358', 7012: '#575d5e', 7021: '#2f3234', 7022: '#4b4d46', 7024: '#474a50', 7035: '#c5c7c4', 7039: '#6b665e', 7040: '#9da3a6', 7030: '#8b8c7a', 7032: '#b9b9a8', 7037: '#7a7b7a', 7001: '#8f999f', 7004: '#9b9b9b', 7006: '#766a5e', 9005: '#0e0e10', 9004: '#2b2b2c', 9011: '#1c1c1e', 9006: '#a1a1a0', 9007: '#878581', 8019: '#3d3635', 8014: '#4a3526', 8017: '#45322e', 8011: '#5a3826', 8003: '#7e4b26', 6005: '#114232', 6009: '#27352a', 6021: '#89ac76', 5003: '#1d334a', 5010: '#13447c', 5014: '#637d96', 5024: '#5d9bc5', 3004: '#6b1c23', 3005: '#59191f', 1019: '#a08f7d' };
  const PG_COLN = [[/anthracite/, '#383e42'], [/gris\s*(fonc|ardoise)/, '#4f5358'], [/gris\s*(clair|lumi)/, '#c5c7c4'], [/noir/, '#1c1c1e'], [/ch[eê]ne\s*dor/, '#9c6a2f'], [/acajou/, '#6b2f1d'], [/noyer/, '#5a3a22'], [/ch[eê]ne|bois/, '#a87a4d'], [/alu/, '#a1a1a0'], [/marron|brun|chocolat/, '#4a3526'], [/bordeaux/, '#6b1c23'], [/vert/, '#114232'], [/bleu/, '#1d334a'], [/sable|beige/, '#d9c7a3'], [/cr[eè]me|ivoire/, '#e9e0d2'], [/gris/, '#7a7b7a'], [/blanc/, '#f4f4f0']];
  function pgColText(t) {
    const s = String(t || '').trim().toLowerCase(); if (!s) return null;
    const h = s.replace(/^#/, ''); if (/^[0-9a-f]{6}$/.test(h)) return '#' + h;
    const r = s.match(/\b(?:ral\s*)?(\d{4})\b/); if (r && PG_RAL[r[1]]) return PG_RAL[r[1]];
    for (const [re, hx] of PG_COLN) if (re.test(s)) return hx; return null;
  }
  // couleur des menuiseries après travaux (vue 3D) : choisie / importée, sinon le coloris du dossier ouvert si ses menuiseries sont changées
  function pgMenuCol(M) {
    if (M.menuCol) return { menuCol: M.menuCol, menuColNom: M.menuColNom || '' };
    const d = lastDossierDrp, h = d && d.t_menuiseries ? pgColText(d.menuis_coloris) : null; return h ? { menuCol: h, menuColNom: String(d.menuis_coloris || '').trim() } : { menuCol: '', menuColNom: '' };
  }
  function pgFromReperage(pd) {
    const fmt = v => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
    // Valeur en CENTIMÈTRES, quelle que soit l'unité tapée dans le repérage (cm, m, mm, « 2,30 m », « 2m30 »…) :
    // unité écrite d'abord, sinon un nombre à virgule < 30 = des mètres, sinon l'échelle qui tombe dans la plage plausible.
    const RG = { cote: [20, 5000], larg: [200, 5000], h: [150, 2500], deb: [5, 200], mw: [30, 600], mh: [30, 400], all: [20, 300], rail: [2, 100] }, fixes = [];
    const cm = (v, kind, what) => {
      const s0 = String(v == null ? '' : v).trim(), s = s0.toLowerCase(), n = parseFloat(s.replace(',', '.')); if (!isFinite(n) || n <= 0) return null;
      const r = RG[kind] || [0, 1e9], ok = c => c >= r[0] && c <= r[1], mm2 = s.match(/^(\d+)\s*m\s*(\d{1,2})$/);
      let c = n, why = '';
      if (mm2) c = +mm2[1] * 100 + +mm2[2] * (mm2[2].length === 1 ? 10 : 1);
      else if (/mm\b/.test(s)) c = n / 10; else if (/cm\b/.test(s)) c = n; else if (/\d\s*m\b|m[eè]tre/.test(s)) c = n * 100;
      else if (/[.,]\d/.test(s) && n < 30 && ok(n * 100)) { c = n * 100; why = 'mètres'; }
      else if (!ok(n) && ok(n * 100)) { c = n * 100; why = 'mètres'; }
      else if (!ok(n) && ok(n / 10)) { c = n / 10; why = 'millimètres'; }
      if (why && what) fixes.push(what + ' « ' + s0 + ' » lu en ' + why + ' → ' + fmt(c / 100) + ' m');
      return Math.round(c * 10) / 10;
    };
    const natType = n => { n = String(n || '').toLowerCase(); if (/toit/.test(n)) return null; if (/garage/.test(n)) return 'garage'; if (/entr/.test(n)) return 'porte'; if (/porte.?fen|baie/.test(n)) return 'pf'; return 'fenetre'; };
    const dos = pd.dossier || {}, F = pd.facades || {}, notes = [], out = { maison: {}, vues: {} };
    const allMenus = {}; Object.keys(F).forEach(fid => ((F[fid] || {}).menuiseries || []).forEach(m => { if (m && m.label) allMenus[fid + '|' + m.label] = m; }));
    const isoFlag = { avant: dos.ite_facade_avant, arriere: dos.ite_facade_arriere, pignon_gauche: dos.ite_pignon_gauche, pignon_droit: dos.ite_pignon_droit };
    const per = {};   // mesures par vue (cm)
    let rail = null, Dmax = null;
    Object.keys(PG_REP_FAC).forEach(fid => {
      const f = F[fid]; if (!f) return;
      const vk = PG_REP_FAC[fid], pign = vk.indexOf('pignon') === 0, ar = +f.photo_ratio > 0 ? +f.photo_ratio : 4 / 3, A = f.annotations || [], st = f.structure || {}, tt = f.toiture || {};
      const arrows = A.filter(a => a && a.type === 'bleu' && cm(a.cote, 'cote') && a.x1_pct != null && a.x2_pct != null).map(a => ({ c: cm(a.cote, 'cote', vk + ' : cote ' + (a.label || '')), x1: +a.x1_pct, y1: +a.y1_pct, x2: +a.x2_pct, y2: +a.y2_pct, lbl: a.label || '' }));
      arrows.forEach(a => { a.horiz = Math.abs(a.x2 - a.x1) * ar >= Math.abs(a.y2 - a.y1); });
      const Hs = arrows.filter(a => a.horiz).sort((a, b) => b.c - a.c), Vs = arrows.filter(a => !a.horiz).sort((a, b) => a.c - b.c);
      const ref = Hs[0] ? { xa: Math.min(Hs[0].x1, Hs[0].x2), xb: Math.max(Hs[0].x1, Hs[0].x2), y: (Hs[0].y1 + Hs[0].y2) / 2, c: Hs[0].c, lbl: Hs[0].lbl } : null;
      const wCm = (pign ? cm(st.largeur_pignon, 'larg', vk + ' : largeur') || cm(st.largeur_facade, 'larg') : cm(st.largeur_facade, 'larg', vk + ' : largeur')) || (ref && ref.c) || null;
      const P = per[vk] = { w: wCm, src: cm(pign ? st.largeur_pignon || st.largeur_facade : st.largeur_facade) ? 'fiche structure' : ref ? 'cote ' + ref.lbl : '', he: cm(st.hauteur_egout, 'h', vk + ' : hauteur à l’égout'), hf: cm(st.hauteur_faitage, 'h', vk + ' : hauteur au faîtage'), vmin: Vs[0] ? Vs[0].c : null, vmax: Vs.length ? Vs[Vs.length - 1].c : null, menus: [], ite: false, isoA: null, isoB: null };
      [tt.debord_gauche, tt.debord_droit, tt.debord_pignon].forEach(v => { const c = cm(v, 'deb', vk + ' : débord'); if (c && (Dmax == null || c > Dmax)) Dmax = c; });
      // échelle verticale de la photo : la cote verticale la plus proche (bas de la flèche = sol)
      const vref = x => { let best = null, bd = Infinity; Vs.forEach(a => { const d = Math.abs((a.x1 + a.x2) / 2 - x); if (d < bd) { bd = d; best = a; } }); return best ? { g: Math.max(best.y1, best.y2), k: best.c / Math.max(0.01, Math.abs(best.y2 - best.y1)) } : null; };
      // ---- menuiseries ----
      let nPhoto = 0;
      (f.menuiseries || []).forEach(m0 => {
        let m = m0; if (m.identique_a && (!cm(m.largeur, 'mw') || !cm(m.hauteur, 'mh'))) { const r = allMenus[fid + '|' + m.identique_a] || Object.keys(allMenus).map(k2 => allMenus[k2]).find(q => q.label === m.identique_a); if (r) m = Object.assign({}, r, { label: m0.label, allege: m0.allege || r.allege }); }
        let w = cm(m.largeur, 'mw', vk + ' : ' + m0.label + ' largeur'), h = cm(m.hauteur, 'mh', vk + ' : ' + m0.label + ' hauteur'); const type = natType(m.nature || m.type_menuiserie);
        if (!type) { notes.push(vk + ' : ' + m0.label + ' (fenêtre de toit) non posée sur la façade'); return; }
        if (!w || !h) { notes.push(vk + ' : ' + m0.label + ' sans largeur / hauteur — ignorée'); return; }
        const row = Object.assign(PUI.row ? PUI.row(type) : { type, vol: 'vierge', volA: 'vierge' }, { w: pgR1(w / 100), h: pgR1(h / 100), ref: m0.label, x: '' });   // cotes des menuiseries arrondies au dixième (1,35 -> 1,40)
        const ann = A.find(a => a && a.type === 'orange' && a.label === m0.label && Array.isArray(a.points_pct) && a.points_pct.length >= 3);
        let allCm = cm(m.allege, 'all') != null ? cm(m.allege, 'all', vk + ' : ' + m0.label + ' allège') : (String(m.allege).trim() === '0' ? 0 : null);
        if (ann) {
          const xs = ann.points_pct.map(q => +q[0]), ys = ann.points_pct.map(q => +q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
          if (ref && ref.xb - ref.xa > 1) {   // largeur tapée ≠ largeur sur la photo d'un facteur 10 / 100 : erreur d'unité -> on suit la photo
            const meas = (x1 - x0) / (ref.xb - ref.xa) * ref.c, cand = [w, w * 100, w / 10, w * 10, w / 100].filter(c => c >= 30 && c <= 600), lr = c => Math.abs(Math.log(c / meas));
            if (meas > 20 && (w / meas > 4 || meas / w > 4) && cand.length) { const b2 = cand.sort((a2, b3) => lr(a2) - lr(b3))[0]; if (lr(b2) < Math.log(2)) { const f = b2 / w; fixes.push(vk + ' : ' + m0.label + ' largeur ' + fmt(w / 100) + ' m ≠ photo (~' + fmt(meas / 100) + ' m) : unité corrigée → ' + fmt(b2 / 100) + ' m'); w = b2; if (h * f >= 30 && h * f <= 400 && !(h >= 30 && h <= 400 && f !== 1 && Math.abs(Math.log(h / w)) < Math.log(4))) h = h * f; row.w = pgR1(w / 100); row.h = pgR1(h / 100); } }
          }
          if (ref && ref.xb - ref.xa > 1) { const cx = ((x0 + x1) / 2 - ref.xa) / (ref.xb - ref.xa) * ref.c; row.x = Math.max(0, Math.round(cx - w / 2)) / 100; nPhoto++; }
          if (allCm == null) {
            const v = vref((x0 + x1) / 2);
            if (v) allCm = (v.g - y1) * v.k;
            else if (ref && y1 - y0 > 0.5) allCm = (ref.y - y1) * (h / (y1 - y0));
          }
        }
        if (allCm == null || !isFinite(allCm)) allCm = type === 'fenetre' ? Math.max(0, 215 - h) : 0;
        if (type !== 'fenetre' && allCm < 35) allCm = 0;   // portes : au sol
        row.all = Math.max(0, pgR1(allCm / 100));
        P.menus.push(row);
      });
      // ---- PAC : rectangle VIOLET du repérage (unité extérieure) -> équipement APRÈS travaux, à sa place et à sa taille sur la photo ----
      P.objs = [];
      A.filter(a => a && a.type === 'violet' && a.shape === 'rect' && a.x_pct != null && +a.w_pct > 0 && +a.h_pct > 0).forEach(a => {
        const x0 = +a.x_pct, x1 = x0 + +a.w_pct, y0 = +a.y_pct, y1 = y0 + +a.h_pct, o = { type: 'pac', x: '', obj: '', pose: 'sol', w: 0.9, h: 0.7, all: 0.1, rep: true };
        const kx = ref && ref.xb - ref.xa > 1 ? ref.c / (ref.xb - ref.xa) : null, v = vref((x0 + x1) / 2), ky = v ? v.k : kx ? kx / ar : null;   // cm par % de photo (x : cote de largeur ; y : cote verticale la plus proche)
        if (kx) { const w = (x1 - x0) * kx; if (w >= 40 && w <= 250) o.w = Math.round(w) / 100; o.x = Math.max(0, Math.round((x0 - ref.xa) * kx)) / 100; }
        if (ky) { const h = (y1 - y0) * ky; if (h >= 30 && h <= 200) o.h = Math.round(h) / 100; const g = v ? v.g : ref ? ref.y : null; if (g != null) { const al = (g - y1) * ky; if (al > -20 && al < 400) o.all = Math.max(0, Math.round(al) / 100); } }
        o.pose = o.all > 0.6 ? 'mur' : o.all > 0.2 ? 'pieds' : 'sol'; if (o.pose === 'sol') o.all = Math.max(0.1, o.all);
        P.objs.push(o); });
      if (P.objs.length) notes.push(vk + ' : ' + P.objs.length + ' pompe(s) à chaleur reprise(s) du repérage (rectangle violet) — vérifie position et taille en ④');
      if ((f.menuiseries || []).length) notes.push(vk + ' : ' + P.menus.length + ' menuiserie(s)' + (nPhoto ? ', ' + nPhoto + ' placée(s) d’après la photo (à vérifier)' : '') + (P.menus.length > nPhoto ? ', ' + (P.menus.length - nPhoto) + ' répartie(s) automatiquement (' + (ref ? 'pas de contour sur la photo' : 'pas de cote de largeur sur la photo') + ')' : ''));
      // ---- ITE (zones dessinées sur la photo + cases de la fiche) ----
      const iso = A.filter(a => a && (a.type === 'ite_pse' || a.type === 'ite_ldr') && Array.isArray(a.points_pct) && a.points_pct.length >= 3);
      P.ite = !!(isoFlag[fid] || iso.length);
      iso.forEach(a => { const c = cm(a.rail_depart, 'rail', vk + ' : rail de départ'); if (c != null && rail == null) rail = c; });
      if (iso.length && ref && P.w && ref.xb - ref.xa > 1) {
        // zone isolée sur la photo (cm depuis le début de la cote de largeur) : sert à savoir quel VOLUME n'est pas isolé (garage…)
        const xs = iso.flatMap(a => a.points_pct.map(q => +q[0]));
        P.isoA = Math.round((Math.min(...xs) - ref.xa) / (ref.xb - ref.xa) * ref.c); P.isoB = Math.round((Math.max(...xs) - ref.xa) / (ref.xb - ref.xa) * ref.c);
      }
      // ---- zones D3 (enduit simple, calque vert) : quel volume les porte sur cette vue (voir pgRepMap) ----
      const d3 = A.filter(a => a && a.type === 'd3' && Array.isArray(a.points_pct) && a.points_pct.length >= 3);
      if (d3.length) {
        P.d3n = d3.length;
        if (ref && ref.xb - ref.xa > 1) P.d3 = d3.map(a => { const xs = a.points_pct.map(q => +q[0]); return [Math.round((Math.min(...xs) - ref.xa) / (ref.xb - ref.xa) * ref.c), Math.round((Math.max(...xs) - ref.xa) / (ref.xb - ref.xa) * ref.c)]; });
      }
      // ---- DEUX HAUTEURS D'ÉGOUT sur la même façade (ex. 2,50 m à gauche, 3,50 m à droite) : cotes verticales écartées
      //      et différentes -> la façade est en 2 parties ; le trait séparateur = la marche du haut de la zone ITE / D3
      //      dessinée sur la photo (sinon le milieu entre les 2 cotes) — à régler ensuite en glissant le trait sur le plan.
      if (!pign && Vs.length >= 2 && ref && ref.xb - ref.xa > 1) {
        const toU = x => Math.max(0, Math.min(ref.c, Math.round((x - ref.xa) / (ref.xb - ref.xa) * ref.c)));
        const hz = Vs.map(a => ({ c: a.c, u: toU((a.x1 + a.x2) / 2), lbl: a.lbl })).sort((a, b) => a.u - b.u);
        const lo = hz.reduce((a, b) => b.c < a.c ? b : a), hi = hz.reduce((a, b) => b.c > a.c ? b : a);
        if (hi.c - lo.c >= 40 && Math.abs(hi.u - lo.u) >= ref.c * 0.25) {
          const mid = (lo.u + hi.u) / 2; let sp = null, sd = Infinity;
          iso.concat(d3).forEach(z => { const pts = z.points_pct.map(q => [+q[0], +q[1]]), xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), xa = Math.min(...xs), xb = Math.max(...xs), ym = (Math.min(...ys) + Math.max(...ys)) / 2;
            pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length], dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]) / ar;
              if (dx < 2.5 && dy > 4 && Math.min(a[1], b[1]) < ym && a[0] > xa + 4 && a[0] < xb - 4) { const u = toU((a[0] + b[0]) / 2), d = Math.abs(u - mid); if (d < sd) { sd = d; sp = u; } } }); });
          P.hz = hz.map(h => ({ c: h.c, u: h.u })); P.sp = { u: sp != null ? sp : Math.round(mid), src: sp != null ? 'photo' : 'milieu' };
          notes.push(vk + ' : DEUX hauteurs d’égout (' + hz.map(h => (h.lbl ? h.lbl + ' ' : '') + fmt(h.c / 100) + ' m').join(', ') + ') — façade en 2 parties, séparées ' + (sp != null ? 'à la marche de la zone dessinée sur la photo' : 'au milieu (à régler)') + ' : glisse le trait séparateur sur le plan pour l’ajuster');
        }
      }
    });
    // ---- maison (commun) + largeurs propres aux vues irrégulières ----
    const pick = (...ks) => { for (const k2 of ks) if (per[k2] && per[k2].w) return per[k2].w; return null; };
    const L = pick('avant', 'arriere'), Pw = pick('pignon-g', 'pignon-d');
    if (L) out.maison.L = L / 100; if (Pw) out.maison.P = Pw / 100;
    const differ = (a, b) => per[a] && per[b] && per[a].w && per[b].w && Math.abs(per[a].w - per[b].w) > 5;
    if (differ('avant', 'arriere') || differ('pignon-g', 'pignon-d')) notes.push('Largeurs différentes ' + (differ('avant', 'arriere') ? 'face avant / arrière' : 'pignon gauche / droit') + ' : la maison a un volume accolé (garage, aile en L…) — clique « 📐 Lire le plan masse » pour la dessiner en entier');
    const heC = ['avant', 'arriere'].map(k2 => per[k2] && (per[k2].he || per[k2].vmin)).filter(Boolean).concat(['pignon-g', 'pignon-d'].map(k2 => per[k2] && per[k2].he).filter(Boolean));
    if (heC.length) out.maison.He = Math.min(...heC) / 100;
    const hfC = Object.keys(per).map(k2 => per[k2].hf).filter(Boolean).concat(['pignon-g', 'pignon-d'].map(k2 => per[k2] && per[k2].vmax).filter(v => v && heC.length && v > Math.min(...heC) + 40));
    if (hfC.length) out.maison.Hf = Math.max(...hfC) / 100;
    else if (out.maison.He) { const P0 = (Pw || 800) / 100; out.maison.Hf = Math.round((out.maison.He + 0.2 + 0.3 * P0 / 2) * 100) / 100; notes.push('Hauteur au faîtage estimée (pente ~30 %) : ' + fmt(out.maison.Hf) + ' m — à corriger si besoin'); }
    {   // égout de CHAQUE côté (monopente : avant et arrière différents -> côté bas de la pente)
      const eg = {}; PG_VIEWS.forEach(([k2]) => { if (per[k2] && per[k2].he) eg[k2] = per[k2].he / 100; }); if (Object.keys(eg).length) out.maison.egouts = eg;
      if (eg.avant && eg.arriere && Math.abs(eg.avant - eg.arriere) >= 0.05) notes.push('Égouts différents : face avant ' + fmt(eg.avant) + ' m, face arrière ' + fmt(eg.arriere) + ' m — si c’est un MONOPENTE, choisis Toit « 1 pan » : la pente descend toute seule vers le côté le plus bas (' + (eg.avant < eg.arriere ? 'face avant' : 'face arrière') + ')');
    }
    if (Dmax != null) out.maison.D = Dmax / 100;
    if (rail != null) out.maison.rail = rail / 100;
    {   // TEINTE de l'enduit choisie dans le dossier (page Renseignements : ite_teinte1 / ite_teinte1_hex) -> vue 3D
      const R = pd.resolu || {}, t1 = String(dos.ite_teinte1 || dos.teinte1 || '').trim(), hx = String(R.teinte1_hex || dos.ite_teinte1_hex || dos.teinte1_hex || '').trim() || pgColText(t1) || '';
      if (/^#?[0-9a-f]{6}$/i.test(hx)) out.maison.teinte = (hx[0] === '#' ? '' : '#') + hx.toLowerCase();
      if (t1) out.maison.teinteNom = t1;
      // MENUISERIES changées (case « Menuiseries » cochée) : leur coloris -> menuiseries après travaux en 3D
      const mc = String(dos.menuis_coloris || '').trim(), mh = dos.t_menuiseries ? (R.menuis_hex || pgColText(mc)) : null;
      if (mh) { out.maison.menuCol = mh.toLowerCase(); out.maison.menuColNom = mc; } else if (dos.t_menuiseries && mc) notes.push('Coloris des menuiseries « ' + mc + ' » : couleur inconnue — choisis-la dans la 🧊 Vue 3D (bouton « menuiseries »)');
    }
    {   // épaisseur d'ITE en mm (« 140 mm », « 14 cm », « 0,14 », « 14 »…)
      const s0 = String(dos.ite_epaisseur == null ? '' : dos.ite_epaisseur).trim(), s = s0.toLowerCase(), n = parseFloat(s.replace(',', '.'));
      if (isFinite(n) && n > 0) { const ep = /mm/.test(s) ? n : /cm/.test(s) ? n * 10 : /\dm\b|\d\s+m\b/.test(s) || n < 1 ? n * 1000 : n <= 40 ? n * 10 : n; if (ep >= 20 && ep <= 400) { out.maison.ite = Math.round(ep) / 1000; if (!/mm/.test(s) && Math.round(ep) !== Math.round(n)) fixes.push('Épaisseur d’ITE « ' + s0 + ' » → ' + Math.round(ep) + ' mm'); } }
    }
    {   // ligne des menuiseries = hauteur de la porte d'entrée (sinon d'une porte-fenêtre)
      const allM = Object.keys(per).reduce((a2, k2) => a2.concat(per[k2].menus), []), mxT = t => { const hh = allM.filter(m => m.type === t).map(m => +m.h); return hh.length ? Math.max(...hh) : null; };
      const hm0 = pgR1(mxT('porte') || mxT('pf')); if (hm0) { out.maison.hm = hm0; notes.push('Ligne des menuiseries : ' + fmt(hm0) + ' m (hauteur de la ' + (mxT('porte') ? 'porte d’entrée' : 'porte-fenêtre') + ') — toutes les fenêtres sont posées dessous'); }
    }
    if (fixes.length) notes.push(...fixes.map(t => t + ' (unité corrigée — à vérifier)'));
    const map = {};
    Object.keys(per).forEach(vk => {
      const P = per[vk];
      out.vues[vk] = { menus: P.menus, ite: P.ite }; if (P.objs && P.objs.length) out.vues[vk].objs = P.objs;
      map[vk] = { w: P.w, isoA: P.isoA, isoB: P.isoB, off: 0, d3: P.d3 || null, d3n: P.d3n || 0, hz: P.hz || null, sp: P.sp || null };
      if (P.w) notes.unshift(vk + ' : largeur ' + fmt(P.w / 100) + ' m (' + P.src + ')');
    });
    const ord = ['avant', 'arriere', 'pignon-g', 'pignon-d'], rk = t => { const i = ord.indexOf(t.split(' : ')[0]); return i < 0 ? 9 : i; };
    return { patch: out, map, notes: notes.map((t, i) => [t, i]).sort((a, b) => rk(a[0]) - rk(b[0]) || a[1] - b[1]).map(x => x[0]), nb: Object.keys(per).length };
  }
  async function pgFetchReperage(numero) {
    const url = '/api/dossiers/' + encodeURIComponent(numero);
    let res = await qlygoNative('GET', url + '?reperage=1'), pd = res && res.json && res.json.prepa_data;
    if (typeof pd === 'string') { try { pd = JSON.parse(pd); } catch (e) { pd = null; } }
    if (pd && pd.facades) return pd;
    // serveur QLYGO pas encore à jour : dossier complet (photos comprises), une seule fois
    echo('⏳ Lecture du repérage travaux complet (photos comprises, quelques secondes)…');
    res = await qlygoNative('GET', url); pd = res && res.json && res.json.prepa_data;
    if (typeof pd === 'string') { try { pd = JSON.parse(pd); } catch (e) { pd = null; } }
    if (!pd || !pd.facades) return null;
    const out = { dossier: pd.dossier || {}, facades: {} };
    for (const fid of Object.keys(pd.facades)) {
      const f = pd.facades[fid] || {}, f2 = Object.assign({}, f); delete f2.photo;
      const u = f.photo && f.photo.url;
      if (u) f2.photo_ratio = await new Promise(ok => { const im = new Image(); im.onload = () => ok(im.naturalHeight ? im.naturalWidth / im.naturalHeight : null); im.onerror = () => ok(null); im.src = u; });
      out.facades[fid] = f2;
    }
    return out;
  }
  async function pgImportReperage(auto) {
    if (!currentDossier) { if (!auto) echo('⚠ Repérage travaux : aucun dossier QLYGO ouvert (ouvre QlygoCAD depuis le dossier).'); return false; }
    let pd = null; try { pd = await pgFetchReperage(currentDossier); } catch (e) { echo('⚠ Repérage travaux illisible : ' + (e && e.message || e)); return false; }
    if (!pd) { echo('⚠ Dossier ' + currentDossier + ' : pas de repérage travaux à reprendre.'); return false; }
    const r = pgFromReperage(pd); if (!r.nb) { echo('ℹ Dossier ' + currentDossier + ' : repérage travaux vide (aucune façade renseignée).'); return false; }
    const G0 = pgData(), vol = !!(G0.vol && G0.vol.manual);   // volumes réglés à la main (plan masse lu / face avant cliquée) : gardés
    if (vol) { delete r.patch.maison.L; delete r.patch.maison.P; r.notes.unshift('Longueur / profondeur gardées du plan masse (volumes)'); }   // le plan masse fait foi
    Object.assign(G0.maison, r.patch.maison); if (PUI.apply1pan) PUI.apply1pan(G0.maison);   // monopente : égout de chaque côté repris
    Object.keys(r.patch.vues).forEach(vk => { const V = G0.vues[vk] || (G0.vues[vk] = { ite: true, menus: [], ext: [] }); delete V.W; delete V.iteA; delete V.iteB; Object.assign(V, r.patch.vues[vk]); });
    G0.rep = { numero: currentDossier, at: new Date().toISOString(), notes: r.notes, map: r.map };
    if (r.patch.maison.hm == null) G0.maison.hm = pgHmDefault(G0);   // pas de porte : le haut le plus courant des fenêtres
    if (!vol) { if (G0.vol && !G0.vol.manual) G0.vol = { annexes: [] }; pgAutoVolumes(G0); }
    pgRepMap(G0); pgSplitHeights(G0);
    dirtySinceSave = true; await pgGenerate(true);
    const pan = $('plansPanel'); if (pan && pan.classList.contains('open')) pgRender();
    if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    echo('📥 Repérage travaux du dossier ' + currentDossier + ' repris : ' + G0.rep.notes.length + ' information(s) — détail en haut de la page Création de plans.');
    return true;
  }
  // Les cotes du repérage ne collent pas à une seule boîte (ex. face avant 15,20 m, arrière 18,50 m) : il manque un volume
  // (garage, véranda…). 1) l'emprise AVANT travaux mesurée sur le plan masse, orientée d'après les cotes ; 2) sinon on le
  // DÉDUIT des 4 cotes (largeur = écart avant / arrière, côté = le pignon le plus large, avancé de l'écart des pignons).
  function pgAutoVolumes(G0) {
    const mp = G0.rep.map, notes = G0.rep.notes, fm = v => fmtM(v * 1000), M = G0.maison;
    let ea = pmEmprisePolys(), srcN = 'plan masse (emprise avant travaux)';
    if (!ea.length) { const cad = pmCadastrePolys(); if (cad.length) { ea = [pmPickHouse(cad, mp)]; srcN = 'plan masse (cadastre)'; } }
    const b = ea.length ? pmBest(ea, mp) : null;
    if (b && b.ok && !b.sure && srcN !== 'plan masse (cadastre)') notes.push('Emprise du plan masse : l’orientation de la face avant n’est pas certaine d’après les cotes — clique « 📐 Lire le plan masse » (2 Entrée) pour la confirmer');
    if (b && b.R0 && (b.sure || srcN === 'plan masse (cadastre)')) {   // le CADASTRE fait foi pour la forme : on prend la meilleure orientation, même incertaine
      const R0 = b.R0; pmApply(R0, srcN, { polys: ea });
      notes.push('Volumes lus sur le ' + (srcN === 'plan masse (cadastre)' ? 'bâtiment JAUNE du cadastre (parcelle du projet)' : 'l’emprise AVANT travaux du plan masse') + ' : maison ' + fm(M.L) + ' × ' + fm(M.P) + ' m' + (R0.length > 1 ? ' + ' + (R0.length - 1) + ' volume(s) accolé(s)' : '') + ' — face avant choisie d’après les cotes du repérage' + (b.sure ? '' : ' (PAS CERTAINE : écart ' + fm(b.err) + ' m sur ' + b.n + ' cote(s) — clique le bon mur sur le croquis du plan masse pour choisir la face avant)'));
      return true;
    }
    const w = k => mp[k] && mp[k].w ? mp[k].w / 100 : null, Wa = w('avant'), Wr = w('arriere'), Pg = w('pignon-g'), Pd = w('pignon-d');
    if (!Wa || !Wr || !Pg || !Pd) return false;
    const dW = Math.abs(Wa - Wr), dP = Math.abs(Pg - Pd); if (dW < 0.1 || dP < 0.1) return false;
    const L = Math.round(Math.min(Wa, Wr) * 100) / 100, P = Math.round(Math.min(Pg, Pd) * 100) / 100, left = Pg > Pd, front = Wa < Wr, small = dW * (P + dP) < 0.45 * L * P;
    M.L = L; M.P = P;
    const r2 = v => Math.round(v * 100) / 100;
    G0.vol = { annexes: [{ nom: 'Volume à préciser (garage, véranda, perron…)', nature: '', attach: left ? 'g' : 'd', sousToit: true, x: r2(left ? -dW : L), y: r2(front ? -dP : 0), w: r2(dW), d: r2(P + dP), he: small ? Math.min(+M.He || 2.5, 2.5) : M.He, hf: small ? Math.min(+M.Hf || 3.6, 3.6) : M.Hf, toit: '2pans', faitage: dW >= P + dP ? 'x' : 'y', ite: true }], src: 'cotes du repérage', at: Date.now() };
    notes.push('Cotes différentes (face avant ' + fm(Wa) + ' / arrière ' + fm(Wr) + ' m, pignons ' + fm(Pg) + ' / ' + fm(Pd) + ' m) : volume accolé DÉDUIT de ' + fm(dW) + ' m à ' + (left ? 'gauche' : 'droite') + ', ' + (front ? 'avancé' : 'en retrait') + ' de ' + fm(dP) + ' m — profondeur et hauteurs supposées : vérifie avec « 📐 Lire le plan masse »');
    return true;
  }
  // DEUX HAUTEURS D'ÉGOUT sur la face avant (ou arrière) : chaque cote verticale donne la hauteur du volume qu'elle
  // touche ; si elles tombent sur le MÊME volume, il est coupé en 2 au trait séparateur (glissable sur le plan).
  function pgSplitHeights(G0) {
    const mp = G0.rep && G0.rep.map; if (!mp) return; const M = G0.maison, fm = v => fmtM(v * 1000), add = [];
    const A = (G0.vol || (G0.vol = { annexes: [] })).annexes || (G0.vol.annexes = []);
    ['avant', 'arriere'].forEach(vk => {
      const P = mp[vk]; if (!P || !P.sp || !P.hz || A.some(a => a.split)) return;
      const fs = pgView(vk, M, pgEff(vk), false).faces, off = (P.off || 0) * 1000, at = u => fs.filter(f => u >= f.u0 - 1 && u <= f.u1 + 1).sort((a, b) => a.dep - b.dep)[0];
      const hits = P.hz.map(h => ({ c: h.c / 100, u: off + h.u * 10, f: at(off + h.u * 10) })).filter(x => x.f); if (hits.length < 2) return;
      const setHe = (b, he) => { const d = (+M.Hf || 0) - (+M.He || 0); if (b.main) { M.He = he; if (!(+M.Hf > he + 0.3)) M.Hf = Math.round((he + Math.max(1, d)) * 100) / 100; } else { const a = A[b.ai]; if (!a) return; const d2 = (+a.hf || 0) - (+a.he || 0); a.he = he; if (!(+a.hf > he + 0.3)) a.hf = Math.round((he + Math.max(1, d2, d)) * 100) / 100; } };
      if (new Set(hits.map(x => x.f)).size > 1) {   // déjà 2 volumes : chacun prend sa hauteur
        hits.forEach(x => setHe(x.f.b, x.c)); add.push(PG_VNAME[vk] + ' : hauteurs d’égout ' + hits.map(x => fm(x.c) + ' m (' + (x.f.b.main ? 'maison' : (A[x.f.b.ai] || {}).nom || 'volume') + ')').join(' · ')); return;
      }
      const f = hits[0].f; if (!f.b.main) return;   // (on ne coupe que le corps principal)
      const spU = off + P.sp.u * 10, Lm = (+M.L || 0) * 1000, xs = Math.round(Math.max(500, Math.min(Lm - 500, vk === 'avant' ? spU - f.u0 : f.u1 - spU)) / 10) / 100;
      const left = hits.filter(x => (vk === 'avant' ? x.u < spU : x.u > spU)), right = hits.filter(x => (vk === 'avant' ? x.u >= spU : x.u <= spU)); if (!left.length || !right.length) return;
      const hL = left[0].c, hR = right[0].c, d = Math.max(1, (+M.Hf || 0) - (+M.He || 0)), L0 = +M.L || 0;
      A.forEach(a => { if (a.attach === 'd') a.attach = 'libre'; });   // les volumes collés à droite restent où ils sont
      M.L = xs; M.He = hL; if (!(+M.Hf > hL + 0.3)) M.Hf = Math.round((hL + d) * 100) / 100;
      A.push({ nom: 'Partie à ' + fm(hR) + ' m d’égout', nature: '', split: true, attach: 'd', x: xs, y: 0, w: Math.round((L0 - xs) * 100) / 100, d: +M.P || 0, he: hR, hf: Math.round((hR + d) * 100) / 100, toit: M.toit || '2pans', faitage: M.faitage || 'x', ite: true, sousToit: false });
      add.push(PG_VNAME[vk] + ' : maison coupée en 2 au trait séparateur (' + fm(xs) + ' m du bord gauche de la maison) — ' + fm(hL) + ' m d’égout à gauche, ' + fm(hR) + ' m à droite · glisse le trait séparateur (pointillé blanc) sur le plan pour le régler');
    });
    if (add.length) G0.rep.notes = (G0.rep.notes || []).filter(t => !/hauteurs d’égout .* · |maison coupée en 2/.test(t)).concat(add);
  }
  // Recale le repérage sur les VOLUMES : la cote de largeur de la photo (ex. C1 = 15,20 m) = la face (ou suite de faces)
  // de même largeur dans la vue -> les menuiseries sont décalées d'autant ; un volume hors de la zone ITE dessinée
  // sur la photo (garage…) devient « non isolé ». Rejoué après « Lire le plan masse ».
  const PG_VNAME = { avant: 'Face avant', arriere: 'Face arrière', 'pignon-g': 'Pignon gauche', 'pignon-d': 'Pignon droit' };
  function pgRepMap(G0) {
    const rp = G0.rep && G0.rep.map; if (!rp) return;
    const M = G0.maison, A = (G0.vol && G0.vol.annexes) || [], add = [], fm = v => fmtM(v);
    Object.keys(rp).forEach(vk => {
      const P = rp[vk], V = G0.vues[vk]; if (!V || !P.w) return;
      const fs = PUI.visible(pgView(vk, M, pgEff(vk), false).faces, 20), want = P.w * 10;
      let best = null, bd = Infinity;
      for (let i = 0; i < fs.length; i++) { let u1 = fs[i].u1; for (let j = i; j < fs.length; j++) { if (j > i) { if (fs[j].u0 > u1 + 30) break; u1 = Math.max(u1, fs[j].u1); } const d = Math.abs(u1 - fs[i].u0 - want); if (d < bd) { bd = d; best = { u0: fs[i].u0, u1 }; } } }
      const mainF = fs.find(f => f.b.main), ok = best && bd <= Math.max(300, want * 0.08), off = ok ? best.u0 : (mainF ? mainF.u0 : 0), delta = off / 1000 - (P.off || 0);
      if (Math.abs(delta) > 0.004) (V.menus || []).forEach(m => { if (m.x !== '' && m.x != null && !isNaN(parseFloat(m.x))) m.x = Math.round((parseFloat(m.x) + delta) * 100) / 100; });
      P.off = off / 1000;
      if (fs.length > 1) add.push(PG_VNAME[vk] + ' : la cote de largeur du repérage (' + fm(want) + ' m) ' + (ok ? 'correspond à la partie de ' + fm(best.u0) + ' à ' + fm(best.u1) + ' m de la façade (' + fm(fs[fs.length - 1].u1 - fs[0].u0) + ' m en tout)' : 'ne correspond à aucun volume — menuiseries posées sur la maison'));
      if (ok && P.isoA != null && P.isoB != null) {   // zone isolée sur la photo -> volumes accolés isolés ou non
        const za = off + P.isoA * 10, zb = off + P.isoB * 10;
        fs.forEach(f => { if (f.b.main) return; const a = A[f.b.ai], cov = Math.max(0, Math.min(zb, f.u1) - Math.max(za, f.u0)) / Math.max(1, f.u1 - f.u0);
          if (!a || cov > 0.3 && cov < 0.7) return; const iso = cov >= 0.7; if (a.ite !== iso) { a.ite = iso; add.push((a.nom || 'Volume') + ' : ' + (iso ? 'isolé' : 'NON isolé') + ' (zone ITE dessinée sur la photo ' + PG_VNAME[vk] + ')'); } });
      }
      if (V.fin) (V.finRep || []).forEach(k2 => { if (V.fin[k2] === 'd3') delete V.fin[k2]; });   // rejoué (plan masse, nouvel import) : on refait l'attribution
      V.finRep = [];
      if (P.d3n) {   // zones D3 -> enduit simple sur le volume qui porte chaque zone (le plus en avant s'il couvre la zone)
        const fin = V.fin || (V.fin = {}), hit = new Set(), key = f => f.b.main ? 'm' : 'a' + f.b.ai;
        if (ok && P.d3) P.d3.forEach(([za0, zb0]) => {
          const za = off + za0 * 10, zb = off + zb0 * 10, ov = f => Math.max(0, Math.min(zb, f.u1) - Math.max(za, f.u0));
          const c = fs.filter(f => ov(f) > 0); if (!c.length) return;
          const full = c.filter(f => ov(f) >= 0.5 * Math.max(1, zb - za)).sort((p2, q2) => p2.dep - q2.dep);
          hit.add(full.length ? full[0] : c.sort((p2, q2) => ov(q2) - ov(p2))[0]);
        });
        else if (fs.length === 1) hit.add(fs[0]);
        V.finRep = [...hit].map(key);
        hit.forEach(f => { fin[key(f)] = 'd3'; add.push(PG_VNAME[vk] + ' : ' + (f.b.main ? 'maison' : ((A[f.b.ai] || {}).nom || 'volume')) + ' en enduit simple D3 (zone D3 du repérage) — trait vert'); });
        if (!hit.size) add.push(PG_VNAME[vk] + ' : ' + P.d3n + ' zone(s) D3 sur la photo, volume non trouvé — choisis « Enduit simple (D3) » dans 🟦 Isolation');
      }
    });
    const nm = t => t.replace(/^(avant|arriere|pignon-g|pignon-d) :/, (a, k2) => PG_VNAME[k2] + ' :');
    G0.rep.notes = (G0.rep.notes || []).map(nm).filter(t => !/^.+ : la cote de largeur du repérage|en enduit simple D3 \(zone D3|zone\(s\) D3 sur la photo/.test(t) && !(A.length && /^Largeurs différentes/.test(t))).concat(add);
  }
  // ======================= VUE 3D (fenêtre séparée, engine/vue3d.html) =======================
  // La maison en 3D calculée sur la MÊME maquette que les façades : volumes (pgBoxes), toits, finitions
  // (ITE / D3 par vue et par volume) et menuiseries (positions relevées pendant pgGenerate). Envoyée à
  // chaque régénération ; un clic sur une menuiserie en 3D l'entoure sur le plan.
  var pg3dMenus = [], pg3dObjs = [], pg3dOpen = false, pg3dChan = null;
  try { pg3dChan = new BroadcastChannel('qlygocad-3d'); } catch (e) { }
  const pg3dSeen = {};
  function pg3dSend(m) { m.from = 'main'; m.mid = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); try { pg3dChan && pg3dChan.postMessage(m); } catch (e) { } try { localStorage.setItem('qlygocad.3dMain', JSON.stringify(m)); } catch (e) { } }
  function pg3dScene() {
    const G0 = pgData(), M = G0.maison, k = v => Math.round((+v || 0) * 1000), B = pgBoxes(M, k).map(b => Object.assign({}, b)), fin = {};
    PG_VIEWS.forEach(([vk]) => { const V = pgEff(vk); fin[vk] = B.map(b => pgFin(V, b)); });
    return { boxes: B, fin, menus: pg3dMenus, objs: pg3dObjs, objets: pgObjAll(M), gout: M.gout !== false, gtMat: M.gtMat || 'zinc', matFac: (() => { const o = {}; ['avant', 'arriere', 'pignon-g', 'pignon-d'].forEach(v => { const m = ((pgData().vues || {})[v] || {}).mat; if (m && (m.t && m.t !== 'enduit' || m.col)) o[v] = { t: m.t || 'enduit', col: m.col || '' }; }); return o; })(), matFacR: (() => { const o = {}, z = pgHs3(M) + Math.round(((M.etages || [])[0] > 0 ? +M.etages[0] : +M.He || 2.7) * 1000); ['avant', 'arriere', 'pignon-g', 'pignon-d'].forEach(v => { const m = ((pgData().vues || {})[v] || {}).matR; if (m && m.t) o[v] = { t: m.t, col: m.col || '', z }; }); return o; })(), Hs: pgHs3(M), hsC: pgHsC(M), hsP: (() => { const k = v => Math.round((+v || 0) * 1000), BM = pgBoxes(M, k).filter(b => !b.indep), W = { x: Math.max(...BM.map(b => b.x + b.w)) - Math.min(...BM.map(b => b.x)), y: Math.max(...BM.map(b => b.y + b.d)) - Math.min(...BM.map(b => b.y)) }, o = {};   // profil du terrain le long de chaque façade (pente de a à b)
      PG_VIEWS.forEach(([vk]) => { const Wf = vk === 'avant' || vk === 'arriere' ? W.x : W.y; o[vk] = { lr: pgHsFace(M, vk), kn: pgHsKnee(M, vk, Wf), W: Wf }; }); return o; })(), D: Math.max(0, k(M.D)), ite: k(M.ite) > 0 ? k(M.ite) : 140, d3: k(M.d3 == null ? 0.01 : M.d3), rail: Math.max(0, k(M.rail)), iteCap: (() => { const o = {}; ['avant', 'arriere', 'pignon-g', 'pignon-d'].forEach(v => { const c = pgIteTop(M, v, k); if (c != null) o[v] = Math.max(0, Math.max(k(M.He), k(M.Hf)) - c); }); return o; })(),   // pignon : haut de l'ITE = faîtage − cet écart (mm)
      iteBas: (() => { const o = {}; ['avant', 'arriere', 'pignon-g', 'pignon-d'].forEach(v => { const VO = pgData().vues[v] || {}; o[v] = { b: VO.iteBas === 'sol' ? 'sol' : 'rdc', sb: VO.iteBas !== 'sol' && VO.sbFin === 'd3' ? 'd3' : '' }; }); return o; })(), T: Math.max(0, k(M.T)), teinte: M.teinte || '', teinteNom: M.teinteNom || '', teinteSrc: M.teinteSrc || '', dosTeinte: pgData().dosTeinte || null, toitCol: M.toitCol || '', toitColNom: M.toitColNom || '', toitTpl: M.toitTpl || '', rive: M.toit === '2pans' && M.rive === 'mac' ? 'mac' : '', couv: M.toit === 'plat' ? '' : (M.couv || ''), ...pgMenuCol(M), ss: (() => { const S = pgSS(M); return S ? { z: -S.h, f: S.f, p: S.p } : null; })(), vois: (() => { const o = {}; ['avant', 'arriere', 'pignon-g', 'pignon-d'].forEach(v => { const L = ((pgData().vues[v] || {}).vois || []).filter(x => +x.w > 0 && +x.h > 0).map(x => ({ x: k(x.x), w: k(x.w), h: k(x.h), h2: +x.h2 > 0 ? k(x.h2) : k(x.h), d: +x.d > 0 ? k(x.d) : 3000, nom: x.nom || '' })); if (L.length) o[v] = L; }); return o; })(), geo: pg3dGeo(), parc: pg3dParc(), clot: pgData().maison.clot || null, geoWhy: pg3dGeo() ? '' : !scene.cadastre ? 'cad' : !(pgData().vol && pgData().vol.frame) ? 'pm' : !scene.cadastre.l93 ? 'l93' : 'zone', nom: (typeof clientLabel === 'function' ? clientLabel() : '') || '' };
  }
  // ---- MAQUETTE DE LA PARCELLE (Vue 3D) : parcelle du projet, distances aux limites séparatives et voirie du ① Plan masse,
  // ramenées dans le repère des volumes (m : x le long de la face avant, y vers l'arrière). Repère orthonormé : x = (p - o)·ex, y = (p - o)·ey.
  function pg3dParc() {
    const G0 = pgData(), pm = G0.pm, fr = G0.vol && G0.vol.frame; if (!pm || !fr || !pm.poly || !PUI.pmLimits) return null;
    const L = q => { const dx = q[0] - fr.o[0], dy = q[1] - fr.o[1]; return [Math.round(dx * fr.ex[0] + dy * fr.ex[1]) / 1000, Math.round(dx * fr.ey[0] + dy * fr.ey[1]) / 1000]; };
    const mine = ((pm.ctx || {}).mine || []).filter(pl => pl.length > 2).map(pl => pl.map(L));
    const epOf = i => { const f = PUI.pmEdgeFin ? PUI.pmEdgeFin(pm, i) : (pm.edges[i] || {}).fin, M = G0.maison || {}; return f === 'ite' ? (+M.ite || 0) * 1000 : f === 'd3' ? (+M.d3 || 0) * 1000 : 0; };
    const cv = r => ({ i: r.i, p: L(r.p), q: L(r.q), d: Math.round(r.d), edge: !!r.edge });
    const A = PUI.pmLimits(pm).filter(r => r.on), Bp = PUI.pmLimits(pm, epOf).filter(r => A.some(a => a.i === r.i));
    const roads = (PUI.pmRoads ? PUI.pmRoads(pm) : []).map(rd => ({ segs: rd.segs.map(sg => ({ a: L(sg.a), b: L(sg.b) })), nom: rd.nom || '' }));
    return { mine, lim: { avant: A.map(cv), apres: Bp.map(cv) }, roads };
  }
  // ---- Vue 3D sur le VRAI terrain : repère des volumes -> Lambert 93 (m). Le dessin du cadastre est en L93 décalé
  // (X = ox + (x - dx) / 1000) ; le repère de la maison (G0.vol.frame) vient du plan masse posé sur ce cadastre.
  let pgL93Busy = false;
  function pg3dGeo() {
    const fr = pgData().vol && pgData().vol.frame, c = scene.cadastre, t = c && c.l93; if (!fr || !t) return null;
    const z = scene.entities.find(e => e.cadZone);   // le plan masse doit être DANS la zone cadastre (sinon le repère ne vaut rien)
    if (z) { const b = R._bbox(z); if (fr.o[0] < b[0] - 1 || fr.o[0] > b[2] + 1 || fr.o[1] < b[1] - 1 || fr.o[1] > b[3] + 1) return null; }
    return { x0: t.ox + (fr.o[0] - t.dx) / 1000, y0: t.oy + (fr.o[1] - t.dy) / 1000, ex: fr.ex, ey: fr.ey };
  }
  async function pgL93Ensure() {   // fichiers d'avant v1.1.153 : calage retrouvé avec la parcelle du projet (centre L93 ↔ centre dessiné)
    const c = scene.cadastre; if (!c || c.l93 || pgL93Busy || !(c.idus || []).length) return;
    const lay = scene.layers.find(l => l.name === 'CADASTRE PROJET - parcelle'); if (!lay) return;
    let a = 1e18, b = 1e18, cc = -1e18, d = -1e18; scene.entities.forEach(e => { if (e.layer !== lay.id || !e.points) return; e.points.forEach(q => { if (q.x < a) a = q.x; if (q.x > cc) cc = q.x; if (q.y < b) b = q.y; if (q.y > d) d = q.y; }); });
    if (a > cc) return; pgL93Busy = true;
    try {
      const f = encodeURIComponent('idu IN (' + c.idus.map(i => "'" + String(i).replace(/[^0-9A-Z]/gi, '') + "'").join(',') + ')');
      const r = await cadJson('https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle&OUTPUTFORMAT=application/json&SRSNAME=EPSG:2154&CQL_FILTER=' + f);
      let x0 = 1e12, y0 = 1e12, x1 = -1e12, y1 = -1e12; (r.features || []).forEach(g => cadRings(g.geometry).forEach(rg => rg.forEach(q => { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; })));
      if (x0 < x1) { c.l93 = { ox: (x0 + x1) / 2, oy: (y0 + y1) / 2, dx: (a + cc) / 2, dy: (b + d) / 2 }; dirtySinceSave = true; pg3dPush(); }
    } catch (e) { } finally { pgL93Busy = false; }
  }
  function pg3dPush() { if (pg3dOpen) { try { pg3dSend({ t: 'state', data: pg3dScene() }); } catch (e) { } } }
  function pg3dOnMsg(m) {
    if (!m || m.from !== 'v3d') return; if (m.mid) { if (pg3dSeen[m.mid]) return; pg3dSeen[m.mid] = 1; }
    if (m.t === 'hello') { pg3dOpen = true; pgL93Ensure(); const send = () => pg3dSend({ t: 'state', data: pg3dScene() }); if (pg3dMenus.length || !pgData().vues) send(); else pgGenerate(false).then(send, send); }
    else if (m.t === 'hl') { pgRowHL(m.v, m.i); if (m.v != null) echo('🧊 Vue 3D : ' + (m.lbl || 'menuiserie') + ' (' + (PG_VNAME[m.v] || m.v) + ') entourée sur le plan.'); }
    else if (m.t === 'teinte' && /^#[0-9a-f]{6}$/i.test(m.hex || '')) { const Mt = pgData().maison; Mt.teinte = m.hex.toLowerCase(); Mt.teinteNom = String(m.code || '').slice(0, 60); Mt.teinteFour = String(m.four || '').slice(0, 20); Mt.teinteSrc = 'plan'; dirtySinceSave = true; const pan = $('plansPanel'); if (pan && pan.classList.contains('open')) pgRender(); if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() }); }
    else if (m.t === 'coul' && (m.k === 'toit' || m.k === 'menu') && (m.hex === '' || /^#[0-9a-f]{6}$/i.test(m.hex || ''))) {   // toiture / menuiseries choisies dans la vue 3D
      const Mm = pgData().maison, K = m.k === 'toit' ? 'toitCol' : 'menuCol'; if (m.hex) { Mm[K] = m.hex.toLowerCase(); Mm[K + 'Nom'] = ''; } else { delete Mm[K]; delete Mm[K + 'Nom']; }
      dirtySinceSave = true; pg3dPush(); if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    }
    else if (m.t === 'clot' && m.clot && typeof m.clot === 'object') {   // clôtures des limites séparatives choisies dans la vue 3D (style, couleur, hauteur)
      const c = m.clot, o = {}; if (['grillage', 'plein', 'bande', 'aucune'].includes(c.style)) o.style = c.style; if (/^#[0-9a-f]{6}$/i.test(c.col || '')) o.col = c.col.toLowerCase(); if (+c.h > 0 && +c.h <= 3) o.h = +c.h;
      pgData().maison.clot = o; dirtySinceSave = true; if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() });
    }
    else if (m.t === 'mv' && PG_VNAME[m.v] && isFinite(+m.dx) && isFinite(+m.dy)) {   // MENUISERIE / OBJET glissé dans la Vue 3D : même déplacement que sur le plan (Ctrl+Z possible)
      const cl = v => Math.max(-30000, Math.min(30000, Math.round(+v))), i = typeof m.i === 'string' && /^o\d+$/.test(m.i) ? m.i : Number.isInteger(m.i) && m.i >= 0 ? m.i : null; if (i == null) return;
      pgSpace(); pgMenuShift(m.v, i, cl(m.dx), cl(m.dy)).then(() => echo('🧊 Vue 3D → plans : ' + (m.lbl || (typeof i === 'string' ? 'objet' : 'menuiserie')) + ' (' + PG_VNAME[m.v] + ') déplacé(e) de ' + fmtM(Math.abs(cl(m.dx))) + ' m ' + (cl(m.dx) >= 0 ? '→' : '←') + (cl(m.dy) ? ' et ' + fmtM(Math.abs(cl(m.dy))) + ' m ' + (cl(m.dy) > 0 ? '↑' : '↓') : '') + ' — plans AVANT et APRÈS mis à jour (Ctrl+Z = annuler).'), e => echo('⚠ Vue 3D : déplacement impossible (' + e.message + ').'));
    }
    else if (m.t === 'api') pgApi(m.path).then(j => pg3dSend({ t: 'apiR', rid: m.rid, json: j }));
    else if (m.t === 'bye') pg3dOpen = false;
    else if (m.t === 'g3d') pg3dGoogleKey(m.kind);
  }
  // Vue 3D Google : la clé vient du serveur QLYGO (POST /api/qlygocad/google3d), qui compte chaque ouverture et
  // refuse au-delà du plafond commun du jour (30) -> jamais au-delà des 1 000 ouvertures gratuites par mois chez Google.
  async function pg3dGoogleKey(kind) {   // kind 'sv' = un panorama Street View (compteur à part sur le serveur QLYGO)
    let r; const sv = kind === 'sv';
    try {
      const res = await qlygoNative('POST', '/api/qlygocad/google3d', { headers: { 'Content-Type': 'application/json' }, bodyText: sv ? '{"kind":"sv"}' : '{}', keepSession: true });
      r = res.status === 401 || res.status === 403 ? { ok: false, raison: 'login' } : res.status === 404 || res.status === 405 ? { ok: false, raison: 'serveur' } : (res.json || { ok: false, raison: 'reseau' });
    } catch (e) { r = { ok: false, raison: 'reseau' }; }
    pg3dSend({ t: 'g3dKey', kind: sv ? 'sv' : '3d', ok: !!r.ok, cle: r.cle || '', raison: r.raison || '', n: r.n, plafond: r.plafond });
    if (r.cle) setTimeout(() => { try { localStorage.setItem('qlygocad.3dMain', JSON.stringify({ from: 'main', t: 'noop', mid: 'n' + Date.now() })); } catch (e) { } }, 3000);   // la clé ne reste pas stockée
    if (r.ok && !sv) echo('🛰 Vue 3D Google : ouverture ' + (r.n || '?') + '/' + (r.plafond || '?') + ' aujourd’hui (plafond commun, sous les 1 000 gratuites par mois).');
  }
  if (pg3dChan) pg3dChan.onmessage = e => pg3dOnMsg(e.data);
  window.addEventListener('storage', e => { if (e.key === 'qlygocad.3dWin' && e.newValue) { try { pg3dOnMsg(JSON.parse(e.newValue)); } catch (_) { } } });
  async function pg3dOpenWin() {
    const url = 'engine/vue3d.html';
    if (!scene.plansGen) { echo('🧊 Vue 3D : ouvre d’abord la Création de plans (bouton 🏗) — la 3D est construite sur la même maison.'); return; }
    try {
      const T = window.__TAURI__, WW = T && (T.webviewWindow && T.webviewWindow.WebviewWindow || T.window && T.window.WebviewWindow);
      if (WW) {
        const ex = WW.getByLabel ? await WW.getByLabel('qlygocad-3d') : null;
        if (ex) { try { await ex.setFocus(); } catch (e) { } }
        else { const w = new WW('qlygocad-3d', { url, title: 'QlygoCAD — Vue 3D', width: 1200, height: 820, resizable: true, focus: true }); w.once && w.once('tauri://error', ev => echo('⚠ Vue 3D : ' + ((ev && ev.payload) || 'fenêtre refusée'))); }
      } else if (document.documentElement.classList.contains('qt-touch')) { pg3dOverlay(url); echo('🧊 Vue 3D ouverte par-dessus le dessin : 1 doigt = tourner, 2 doigts = déplacer, pincer = zoom. ✕ en haut pour revenir.'); return; }
      else { const w = window.open(url, 'qlygocad3d', 'width=1200,height=820'); if (!w) { echo('⚠ Vue 3D : fenêtre bloquée par le navigateur.'); return; } }
      echo('🧊 Vue 3D ouverte dans une fenêtre à côté : clic-glisser = tourner, clic droit (ou Maj) = déplacer, molette = zoom. Elle suit en direct tout ce que tu changes.');
    } catch (e) { echo('⚠ Vue 3D impossible (' + (e && e.message || e) + ').'); }
  }
  // TABLETTE (navigateur, pas de 2e fenêtre pratique) : la Vue 3D s'ouvre PAR-DESSUS l'éditeur, dans un cadre ; même canal en direct que la fenêtre séparée
  function pg3dOverlay(url) {
    let ov = $('pg3dOv'); const bar = document.querySelector('body > .qt-bar');
    if (!ov) { ov = document.createElement('div'); ov.id = 'pg3dOv'; ov.style.cssText = 'position:fixed;inset:0;z-index:9500;background:#0d1117;display:flex;flex-direction:column';
      ov.innerHTML = '<div style="display:flex;align-items:center;gap:10px;padding:6px 10px;background:#161b27;border-bottom:1px solid #2a3348;color:#e8ebf2;font:600 14px Inter,system-ui,sans-serif"><span style="flex:1">🧊 Vue 3D</span><button id="pg3dOvX" style="min-width:110px;height:38px;border-radius:8px;border:1px solid #2a3348;background:#1e2535;color:#e8ebf2;font:600 14px Inter,system-ui,sans-serif">✕ Fermer la 3D</button></div><iframe src="' + url + '" style="flex:1;border:0;width:100%" allow="fullscreen"></iframe>';
      document.body.appendChild(ov);
      $('pg3dOvX').onclick = () => { try { pg3dSend({ t: 'close' }); } catch (e) { } ov.remove(); if (bar) bar.style.display = ''; }; }
    if (bar) bar.style.display = 'none';   // la 3D a sa propre barre de touches
  }
  // Fenêtres LIÉES à QlygoCAD (Création de plans détachée, Vue 3D) : fermées quand QlygoCAD se ferme
  async function pgCloseChildren() {
    try { pgSend({ t: 'close' }); } catch (e) { } try { pg3dSend({ t: 'close' }); } catch (e) { }
    try {
      const T = window.__TAURI__, WW = T && (T.webviewWindow && T.webviewWindow.WebviewWindow || T.window && T.window.WebviewWindow);
      if (WW && WW.getByLabel) for (const lb of ['qlygocad-plans', 'qlygocad-3d']) { try { const w = await WW.getByLabel(lb); if (w) { try { await w.destroy(); } catch (e) { await w.close(); } } } catch (e) { } }
    } catch (e) { }
  }
  window.addEventListener('pagehide', () => { pgCloseChildren(); });
  // Fenêtre séparée : une VRAIE fenêtre de l'application (Tauri) — sinon (navigateur) une fenêtre classique.
  async function pgDetach() {
    const url = 'engine/plans-window.html';
    try {
      const T = window.__TAURI__, WW = T && (T.webviewWindow && T.webviewWindow.WebviewWindow || T.window && T.window.WebviewWindow);
      if (WW) {
        const ex = WW.getByLabel ? await WW.getByLabel('qlygocad-plans') : null;
        if (ex) { try { await ex.setFocus(); } catch (e) { } }
        else {
          const w = new WW('qlygocad-plans', { url, title: 'QlygoCAD — Création de plans', width: 1080, height: 980, resizable: true, focus: true });
          w.once && w.once('tauri://error', ev => echo('⚠ Fenêtre séparée : ' + ((ev && ev.payload) || 'refusée') + ' — le panneau reste dans QlygoCAD.'));
        }
      } else {
        const w = window.open(url, 'qlygocadPlans', 'width=1080,height=980');
        if (!w) { echo('⚠ Fenêtre séparée bloquée — le panneau reste dans QlygoCAD.'); return; }
      }
      const pan = $('plansPanel'); if (pan) pan.classList.remove('open'); pgModeSync();
      echo('↗ Création de plans ouverte dans une fenêtre séparée : glisse-la sur ton 2e écran ; tout ce que tu y changes se dessine ici en direct.');
    } catch (e) { echo('⚠ Fenêtre séparée impossible (' + (e && e.message || e) + ') — le panneau reste dans QlygoCAD.'); }
  }
  // ======================= CADASTRE AUTOMATIQUE (données publiques IGN) =======================
  // Adresse du chantier -> commune (Base Adresse Nationale) ; parcelles de la fiche -> contour exact
  // (API Carto IGN) ; autour : parcelles, bâtiments et numéros (WFS Parcellaire Express IGN) en
  // Lambert 93, donc EN MÈTRES RÉELS -> posés à l'échelle, à droite du dessin, comme un import.
  let lastDossierDrp = null;
  const CAD_PAD_M = 70;   // marge autour des parcelles du projet (m)
  async function cadJson(url) { const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status + ' (' + url.split('/')[2] + ')'); return r.json(); }
  function cadAddress(drp) {
    const same = drp.chantier_identique === undefined ? !drp.chantier_voie : !!drp.chantier_identique, g = k => (same ? drp['adresse_' + k] : (drp['chantier_' + k] || drp['adresse_' + k])) || '';
    return [g('num'), g('voie'), g('cp'), g('commune')].map(x => String(x).trim()).filter(Boolean).join(' ');
  }
  async function cadGeocode(q) {
    for (const base of ['https://api-adresse.data.gouv.fr/search/', 'https://data.geopf.fr/geocodage/search']) {
      try { const d = await cadJson(base + '?q=' + encodeURIComponent(q) + '&limit=1'); const f = d.features && d.features[0]; if (f) return { insee: f.properties.citycode, ll: f.geometry.coordinates, label: f.properties.label, l93: (f.properties.x != null) ? [f.properties.x, f.properties.y] : null }; } catch (e) { } 
    }
    return null;
  }
  function cadRings(geom) {   // GeoJSON (Multi)Polygon -> anneaux [[x,y]…] (dernier point doublon retiré)
    const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    const out = []; polys.forEach(pl => pl.forEach(r => { const q = r.slice(); if (q.length > 1 && q[0][0] === q[q.length - 1][0] && q[0][1] === q[q.length - 1][1]) q.pop(); if (q.length >= 3) out.push(q); }));
    return out;
  }
  // Par défaut : tout autour (70 m) ; la parcelle du PROJET et ses bâtiments sur des calques À PART (groupe
  // « CADASTRE PROJET ») -> on peut masquer les alentours et garder la maison visée. seule = parcelle seule.
  async function loadCadastre(drp, auto, seule) {
    const tout = !seule;
    drp = drp || {};
    const parcels = (drp.parcelles || []).filter(p => p && p.section && p.numero);
    const q = cadAddress(drp);
    if (!q && !parcels.length) { if (!auto) echo('⚠ CADASTRE — ni adresse ni parcelle dans la fiche du dossier.'); return false; }
    echo('🗺 Cadastre : recherche de « ' + (q || 'parcelle ' + parcels.map(p => p.section + ' ' + p.numero).join(', ')) + ' »…');
    try {
      const geo = q ? await cadGeocode(q) : null;
      const insee = geo && geo.insee;
      if (!insee) { echo('⚠ Cadastre : commune introuvable pour cette adresse (vérifie la fiche de renseignement).'); return false; }
      // 1) parcelles du projet (contour exact, WGS84) -> emprise de recherche
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const idus = [];
      const grow = (lon, lat) => { if (lon < x0) x0 = lon; if (lon > x1) x1 = lon; if (lat < y0) y0 = lat; if (lat > y1) y1 = lat; };
      for (const p of parcels) {
        const num = String(p.numero).replace(/\D/g, '').padStart(4, '0'), sec = String(p.section).trim().toUpperCase().padStart(2, '0');
        const pre = String(p.prefixe || '').replace(/\D/g, '');
        let url = 'https://apicarto.ign.fr/api/cadastre/parcelle?code_insee=' + insee + '&section=' + encodeURIComponent(sec) + '&numero=' + num;
        if (pre && +pre) url += '&com_abs=' + pre.padStart(3, '0');
        try { const d = await cadJson(url); (d.features || []).forEach(f => { idus.push(f.properties.idu); cadRings(f.geometry).forEach(r => r.forEach(c => grow(c[0], c[1]))); }); } catch (e) { }
      }
      if (!idus.length) { if (!geo.ll) { echo('⚠ Cadastre : parcelle introuvable.'); return false; } grow(geo.ll[0], geo.ll[1]); echo('ℹ Parcelle de la fiche introuvable : cadastre centré sur l’adresse.'); }
      const pad = tout ? CAD_PAD_M : (idus.length ? 5 : 40);   // parcelle seule : petite marge (bâtiments à cheval)
      const lat = (y0 + y1) / 2, pLat = pad / 111320, pLon = pad / (111320 * Math.cos(lat * Math.PI / 180));
      const bbox = [y0 - pLat, x0 - pLon, y1 + pLat, x1 + pLon].map(v => v.toFixed(7)).join(',') + ',urn:ogc:def:crs:EPSG::4326';
      const wfs = t => cadJson('https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=CADASTRALPARCELS.PARCELLAIRE_EXPRESS:' + t + '&OUTPUTFORMAT=application/json&SRSNAME=EPSG:2154&COUNT=3000&BBOX=' + bbox);
      const [par, bat, loc] = await Promise.all([wfs('parcelle'), wfs('batiment'), wfs('localisant').catch(() => ({ features: [] }))]);
      // Pas de parcelle dans la fiche : on prend celle qui contient le point de l'adresse.
      // (le point BAN tombe souvent sur la voie : sinon on prend la parcelle la PLUS PROCHE, à moins de 30 m)
      if (!idus.length && geo.l93) {
        const pt = { x: geo.l93[0], y: geo.l93[1] };
        const dEdge = r => { let m = Infinity; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[j], b = r[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1; let t = ((pt.x - a[0]) * dx + (pt.y - a[1]) * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; m = Math.min(m, Math.hypot(pt.x - (a[0] + t * dx), pt.y - (a[1] + t * dy))); } return m; };
        let best = null, bd = 30;
        (par.features || []).forEach(f2 => cadRings(f2.geometry).forEach(r => { const d = inPoly(pt, r.map(c => ({ x: c[0], y: c[1] }))) ? 0 : dEdge(r); if (d < bd) { bd = d; best = f2; } }));
        if (best) { idus.push(best.properties.idu); if (bd > 0) echo('ℹ Aucune parcelle dans la fiche : parcelle la plus proche de l’adresse prise (' + best.properties.section + ' ' + best.properties.numero + ', à ' + bd.toFixed(1) + ' m) — vérifie-la.'); }
      }
      // 2) origine = centre des parcelles du projet (Lambert 93, m) -> dessin en mm
      const mine = (par.features || []).filter(f => idus.indexOf(f.properties.idu) >= 0);
      // Bâtiments du PROJET = ceux dont le centre est dans la parcelle du projet.
      const rings = []; mine.forEach(f => cadRings(f.geometry).forEach(r => rings.push(r.map(c => ({ x: c[0], y: c[1] })))));
      const onProject = f => rings.length && cadRings(f.geometry).some(r => { let cx = 0, cy = 0; r.forEach(c => { cx += c[0]; cy += c[1]; }); const ctr = { x: cx / r.length, y: cy / r.length }; return rings.some(rg => inPoly(ctr, rg)); });
      if (!tout) {   // PARCELLE SEULE (commande CADASTREPARCELLE)
        if (!mine.length) { echo('⚠ Cadastre : parcelle du projet introuvable — tape CADASTRE pour charger les alentours.'); return false; }
        par.features = mine; bat.features = (bat.features || []).filter(onProject);
        loc.features = (loc.features || []).filter(f => idus.indexOf(f.properties.idu) >= 0);
      }
      let ox = 0, oy = 0; { let a = 1e12, b = 1e12, c = -1e12, d = -1e12; (mine.length ? mine : par.features || []).forEach(f => cadRings(f.geometry).forEach(r => r.forEach(q2 => { if (q2[0] < a) a = q2[0]; if (q2[0] > c) c = q2[0]; if (q2[1] < b) b = q2[1]; if (q2[1] > d) d = q2[1]; }))); ox = (a + c) / 2; oy = (b + d) / 2; }
      const P = c => ({ x: (c[0] - ox) * 1000, y: (c[1] - oy) * 1000 });
      const L = { par: 'CADASTRE - parcelles', bat: 'CADASTRE - bâtiments', fill: 'CADASTRE - aplats', num: 'CADASTRE - numéros',
        mine: 'CADASTRE PROJET - parcelle', pbat: 'CADASTRE PROJET - bâtiments', pfill: 'CADASTRE PROJET - aplats', pnum: 'CADASTRE PROJET - numéro' };
      const ents = [];
      (par.features || []).forEach(f => { const own = idus.indexOf(f.properties.idu) >= 0; cadRings(f.geometry).forEach(r => ents.push({ type: 'polyline', points: r.map(P), closed: true, layer: own ? L.mine : L.par, penMm: own ? 0.35 : 0.18, color: null })); });
      (bat.features || []).forEach(f => {
        const dur = !/l[ée]ger/i.test(f.properties.type || ''), own = onProject(f);
        cadRings(f.geometry).forEach(r => {
          const pts = r.map(P);
          ents.push({ type: 'hatch', points: pts, pattern: 'solid', color: dur ? '#ffcc33' : '#ffe599', opacity: 0.5, trueFill: true, spacingMm: 300, angleDeg: 45, layer: own ? L.pfill : L.fill });
          ents.push({ type: 'polyline', points: pts.map(q2 => ({ x: q2.x, y: q2.y })), closed: true, layer: own ? L.pbat : L.bat, penMm: own ? 0.25 : 0.18, color: null });
        });
      });
      (loc.features || []).forEach(f => {
        const c = f.geometry.type === 'MultiPoint' ? f.geometry.coordinates[0] : f.geometry.coordinates; if (!c) return;
        const n = String(f.properties.numero || '').replace(/^0+/, ''); if (!n) return;
        const tmp = { layers: scene.layers, entities: [] };
        const t = G.addText(tmp, 0, 0, n, { hMm: 1000, color: null, layer: idus.indexOf(f.properties.idu) >= 0 ? L.pnum : L.num, align: 'center', valign: 'middle' }); t.points = [P(c)]; ents.push(t);
      });
      if (!ents.length) { echo('⚠ Cadastre : aucune donnée reçue pour cette zone.'); return false; }
      const lays = [{ name: L.par, color: '#4a4f5c' }, { name: L.bat, color: '#3a3a3a' }, { name: L.fill, color: '#ffcc33' }, { name: L.num, color: '#4a4f5c' },
        { name: L.mine, color: '#e5484d' }, { name: L.pbat, color: '#111111' }, { name: L.pfill, color: '#ffcc33' }, { name: L.pnum, color: '#e5484d' }];
      const used = lays.filter(l => ents.some(e => e.layer === l.name));   // pas de calque vide
      const sh = placeInCadZone(ents, used, geo.label || q);
      // Rangement : un groupe de calques « CADASTRE »
      // Deux groupes : « CADASTRE PROJET » (la parcelle visée + sa maison) et « CADASTRE ALENTOURS » (à masquer d'un clic).
      try {
        const grp = (id, name) => { let g = layerGroups().find(x => x.id === id || x.name === name); if (!g) { g = { id, name }; layerGroups().push(g); } return g; };
        const gp = grp('grp-cad-projet', 'CADASTRE PROJET'), ga = grp('grp-cad', 'CADASTRE ALENTOURS'); ga.name = 'CADASTRE ALENTOURS';
        scene.layers.forEach(l => { if (/^CADASTRE PROJET - /.test(l.name)) l.group = gp.id; else if (/^CADASTRE - /.test(l.name)) l.group = ga.id; });   // (zone de travail incluse)
        refreshLayers();
      } catch (e) { }
      scene.cadastre = { at: Date.now(), insee, idus, adresse: geo.label || q, l93: { ox, oy, dx: sh.dx, dy: sh.dy } };   // dessin (mm) -> Lambert 93 (m) : X = ox + (x - dx) / 1000
      try { pg3dPush(); } catch (e) { }
      try { if (scene.plansGen && !scene.plansGen.pm && pmInit(false)) { const pan = $('plansPanel'); if (pan && pan.classList.contains('open')) pgRender(); if (pgWinOpen) pgSend({ t: 'state', data: pgData(), notes: pgNotes() }); } } catch (e) { }
      const nProj = (bat.features || []).filter(onProject).length;
      echo(tout ? '🗺 Cadastre chargé à l’échelle réelle : ' + (par.features || []).length + ' parcelles, ' + (bat.features || []).length + ' bâtiments.' + (idus.length ? ' Projet ' + idus.map(i => i.slice(-6)).join(', ') + ' (' + nProj + ' bâtiment(s)) sur les calques « CADASTRE PROJET » ; le reste dans le groupe « CADASTRE ALENTOURS » (masquable d’un clic sur son œil).' : ' Parcelle du projet non trouvée : tout est dans « CADASTRE ALENTOURS ».')
        : '🗺 Parcelle(s) ' + idus.map(i => i.slice(-6)).join(', ') + ' seule(s), avec ' + nProj + ' bâtiment(s) posé(s) dessus.');
      return true;
    } catch (e) { echo('⚠ Cadastre indisponible (' + (e && e.message || e) + ') — réessaie plus tard avec la commande CADASTRE.'); return false; }
  }
  // ZONE DE TRAVAIL CADASTRE : un cadre fixe À GAUCHE de toute la mise en place (cases DP…). Le cadastre y
  // atterrit toujours ; un rechargement remplace l'ancien cadastre DE LA ZONE (les copies déjà faites dans
  // les cases DP ne sont pas touchées). Le cadre est un repère non imprimé.
  const CADZ_LAYER = 'CADASTRE - zone de travail';
  function placeInCadZone(ents, used, label) {
    const bbOf = list => { let a = 1e18, b = 1e18, c = -1e18, d = -1e18; list.forEach(e => { const q = R._bbox(e); if (q[0] < -1e16) return; if (q[0] < a) a = q[0]; if (q[1] < b) b = q[1]; if (q[2] > c) c = q[2]; if (q[3] > d) d = q[3]; }); return a < 1e17 ? [a, b, c, d] : null; };
    const isCadLayer = e => { const l = layerById(e.layer); return !!(l && /^CADASTRE/.test(l.name)); };
    pushHistory();
    // 1) ancienne zone : on garde sa position (coin haut-gauche) et on retire l'ancien cadastre qui est DEDANS
    const oldFrame = scene.entities.find(e => e.cadZone);
    let anchor = null;
    if (oldFrame) {
      const fb = R._bbox(oldFrame); anchor = { x: fb[0], y: fb[3] };
      const inZone = e => { const q = R._bbox(e); return q[0] >= fb[0] - 1 && q[2] <= fb[2] + 1 && q[1] >= fb[1] - 1 && q[3] <= fb[3] + 1; };
      const kill = new Set(scene.entities.filter(e => e.cadZone || e.cadZoneTitle || (isCadLayer(e) && inZone(e))));
      scene.entities = scene.entities.filter(e => !kill.has(e)); selected = selected.filter(e => !kill.has(e));
    }
    // 2) nouvelle zone : à gauche de tout le dessin (hors cadastre), alignée sur son haut
    const content = bbOf(ents), M = 10000, TITLE = 6000;
    const W = (content[2] - content[0]) + 2 * M, H = (content[3] - content[1]) + 2 * M + TITLE;
    if (!anchor) {
      const exist = bbOf(scene.entities.filter(e => !e._lib && !isCadLayer(e)));
      anchor = exist ? { x: exist[0] - 30000 - W, y: exist[3] } : { x: -W / 2, y: H / 2 };
    }
    const fx0 = anchor.x, fy1 = anchor.y, fx1 = fx0 + W, fy0 = fy1 - H;
    // 3) cadastre centré dans la zone (sous le titre)
    const dx = (fx0 + fx1) / 2 - (content[0] + content[2]) / 2, dy = (fy0 + (fy1 - TITLE)) / 2 - (content[1] + content[3]) / 2;
    const seen = new Set(), mv = p => { if (!p || seen.has(p)) return; seen.add(p); p.x += dx; p.y += dy; };
    ents.forEach(e => { (e.points || []).forEach(mv); (e.holes || []).forEach(h => h.forEach(mv)); e._bb = null; });
    const map = {}; used.concat([{ name: CADZ_LAYER, color: '#eda020' }]).forEach(L => { map[L.name] = ensureLayer(L.name, L.color); });
    const zl = layerById(map[CADZ_LAYER]); if (zl) zl.noPrint = true;   // repère : jamais imprimé
    ents.forEach(e => { e.layer = map[e.layer]; if (e.penMm == null) e.penMm = 0.25; scene.entities.push(e); });
    scene.entities.push({ type: 'polyline', points: [{ x: fx0, y: fy0 }, { x: fx1, y: fy0 }, { x: fx1, y: fy1 }, { x: fx0, y: fy1 }], closed: true, layer: map[CADZ_LAYER], penMm: 0.5, color: null, dash: 'dashed', cadZone: true });
    const tmp = { layers: scene.layers, entities: [] };
    const t = G.addText(tmp, fx0 + 2000, fy1 - 1500, 'ZONE CADASTRE — ' + String(label || '').toUpperCase(), { hMm: 3000, color: null, layer: map[CADZ_LAYER], align: 'left', valign: 'top' });
    t.cadZoneTitle = true; scene.entities.push(t);
    markSceneDirty(); renderLayerSelect(); refreshLayers(); setActivePage('model');
    view.pxPerMm = Math.min(view.canvasW / (W * 1.1), view.canvasH / (H * 1.1)); view.panXmm = (fx0 + fx1) / 2 - view.canvasW / 2 / view.pxPerMm; view.panYmm = (fy0 + fy1) / 2 - view.canvasH / 2 / view.pxPerMm; paint();
    return { dx, dy };   // décalage appliqué (mm) : sert à retrouver les coordonnées Lambert 93 (Vue 3D sur le vrai terrain)
  }
  function cadastreCmd(tout) {
    if (lastDossierDrp) return loadCadastre(lastDossierDrp, false, tout);
    qcPrompt('Adresse du chantier (et parcelles facultatives après « ; », ex. « 8 rue des Fleurs 33120 Arcachon ; AM 536, AM 537 »)', '', '8 rue des Fleurs 33120 Arcachon ; AM 536', v => {
      const parts = String(v || '').split(';'), adr = (parts[0] || '').trim();
      const parcelles = (parts[1] || '').split(',').map(x => x.trim().match(/^([0-9]{3}\s+)?([A-Za-z0-9]{1,2})\s*0*([0-9]{1,4})$/)).filter(Boolean).map(m => ({ prefixe: (m[1] || '').trim(), section: m[2], numero: m[3] }));
      loadCadastre({ adresse_voie: adr, chantier_identique: true, parcelles }, false, tout);
    });
  }
  function placeDxfImport(res, label, layers) {
    setTimeout(() => { if (scene.rue) applyStreetName(true); }, 0);
    const want = new Set(layers), ents = res.entities.filter(e => want.has(e.layer));
    if (!ents.length) { echo('Rien à importer (tous les calques sont décochés).'); return; }
    const bb = list => { let a = 1e18, b = 1e18, c = -1e18, d = -1e18; list.forEach(e => { const q = R._bbox(e); if (q[0] < -1e16) return; if (q[0] < a) a = q[0]; if (q[1] < b) b = q[1]; if (q[2] > c) c = q[2]; if (q[3] > d) d = q[3]; }); return a > c ? null : [a, b, c, d]; };
    // Place libre À DROITE du dessin existant, alignée sur son bas.
    const exist = bb(scene.entities.filter(e => !e._lib)), imp = bb(ents);
    let dx = 0, dy = 0;
    if (exist && imp) {
      const gap = Math.max(10000, 0.15 * Math.max(exist[2] - exist[0], imp[2] - imp[0]));
      dx = exist[2] + gap - imp[0]; dy = exist[1] - imp[1];
    }
    const seen = new Set(), mv = p => { if (!p || seen.has(p)) return; seen.add(p); p.x += dx; p.y += dy; };
    ents.forEach(e => { (e.points || []).forEach(mv); mv(e.center); (e.holes || []).forEach(h => h.forEach(mv)); e._bb = null; });
    pushHistory();
    // Calques éteints / gelés dans AutoCAD : importés ÉTEINTS (rien n'est perdu, on peut les rallumer).
    // Un calque qui existe déjà dans le plan garde son état.
    const map = {}; res.layers.forEach(L => { if (!want.has(L.name)) return; const existed = scene.layers.some(l => l.name === L.name); map[L.name] = ensureLayer(L.name, L.color); if (!existed && (L.off || L.frozen)) { const ly = layerById(map[L.name]); if (ly) ly.visible = false; } });
    ents.forEach(e => { e.layer = map[e.layer] || ensureLayer(e.layer, '#9fb0d0'); e.penMm = e.penMm != null ? e.penMm : 0.25; scene.entities.push(e); });
    markSceneDirty(); renderLayerSelect(); refreshLayers();
    echo('📐 ' + (label || 'Plan') + ' importé : ' + ents.length + ' élément(s) sur ' + layers.length + ' calque(s), à l’échelle réelle' + (dx ? ', placé À DROITE du plan existant (copie-colle ensuite les plans dans tes cases)' : '') + '. Ctrl+Z pour annuler l’import.');
    setActivePage('model'); fit();
  }
  function importDXFFile(file) {
    const rd = new FileReader();
    // UTF-8 (DXF AutoCAD 2007+) ; sinon Windows-1252 (anciens DXF) -> accents toujours justes.
    rd.onload = () => { const u8 = new Uint8Array(rd.result); let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch (_) { t = new TextDecoder('windows-1252').decode(u8); } importDXFText(t, file.name); };
    rd.onerror = () => echo('⚠ Lecture du DXF impossible.');
    rd.readAsArrayBuffer(file);
  }
  // Ouverture DWG : DWG est un format binaire propriétaire. Si un convertisseur
  // DWG→DXF est branché (window.QCAD_DWG_TO_DXF, p. ex. WASM libredwg), on
  // l'utilise ; sinon on guide vers la conversion (une seule fois, gratuite).
  function openDWGFile(file) {
    if (typeof window.QCAD_DWG_TO_DXF === 'function') {
      echo('📂 Conversion de « ' + file.name +' » (DWG)…');
      const rd = new FileReader();
      rd.onload = () => { Promise.resolve(window.QCAD_DWG_TO_DXF(rd.result)).then(dxf => { if (!importDXFText(dxf, file.name)) echo('⚠ DWG non converti.'); }).catch(err => echo('⚠ Conversion DWG échouée : ' + (err && err.message || err))); };
      rd.onerror = () => echo('⚠ Lecture du DWG impossible.');
      rd.readAsArrayBuffer(file);
      return;
    }
    echo('⚠ « ' + file.name + ' » est un DWG (format binaire propriétaire Autodesk).');
    echo('→ Convertis-le en <b>DXF</b> puis réouvre-le ici — tout est conservé (lignes, calques, échelle). ' +
         'Gratuit et hors-ligne : <b>ODA File Converter</b> (convertit tout un dossier DWG→DXF d’un coup), ' +
         'ou dans AutoCAD : commande <b>DXFOUT</b> / Enregistrer sous → DXF.');
  }
  let pdfjsLoading = null;
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfjsLoading) return pdfjsLoading;
    pdfjsLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
      s.onload = () => { try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'; } catch (e) { } resolve(window.pdfjsLib); };
      s.onerror = () => reject(new Error('pdf.js introuvable (connexion Internet requise pour ce chargement)'));
      document.head.appendChild(s);
    });
    return pdfjsLoading;
  }
  // --- Extraction VECTORIELLE d'un PDF (traits réels, mesurables) ---------------
  // Beaucoup de PDF d'architecture (tracés AutoCAD) contiennent les lignes en
  // vecteurs. On lit la liste d'opérateurs pdf.js, on suit la matrice courante
  // (CTM) et on convertit chemins -> polylignes QlygoCAD. Un PDF scanné (sans
  // vecteurs) retombe sur l'import image.
  function pdfRgb(a) {
    const to = v => Math.max(0, Math.min(255, Math.round(v > 1 ? v : v * 255)));
    let r = 0, g = 0, b = 0;
    if (a && a.length >= 3) { r = to(a[0]); g = to(a[1]); b = to(a[2]); }
    if (r < 32 && g < 32 && b < 32) return '#000000';   // quasi-noir -> noir pur (inversé en blanc sur fond sombre)
    return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
  }
  function pdfGray(a) { const g = a && a.length ? Math.max(0, Math.min(255, Math.round((a[0] > 1 ? a[0] : a[0] * 255)))) : 0; return (g < 32) ? '#000000' : '#' + [g, g, g].map(v => v.toString(16).padStart(2, '0')).join(''); }
  function extractPdfVectors(opList, OPS) {
    const MM = 0.352777;                 // 1 pt PDF = 0,3527 mm
    const out = [];
    let ctm = [1, 0, 0, 1, 0, 0]; const stack = [];
    let strokeCol = '#000000', fillCol = '#000000';
    let sub = [], cur = null, lastX = 0, lastY = 0;
    const apply = (x, y) => ({ x: (ctm[0] * x + ctm[2] * y + ctm[4]) * MM, y: (ctm[1] * x + ctm[3] * y + ctm[5]) * MM });
    const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
    const newSub = (x, y) => { cur = { pts: [apply(x, y)], closed: false }; sub.push(cur); lastX = x; lastY = y; };
    const lineTo = (x, y) => { if (!cur) newSub(x, y); else { cur.pts.push(apply(x, y)); lastX = x; lastY = y; } };
    const bez = (x0, y0, c1x, c1y, c2x, c2y, x, y) => { const N = 8; for (let i = 1; i <= N; i++) { const t = i / N, mt = 1 - t; cur.pts.push(apply(mt * mt * mt * x0 + 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * x, mt * mt * mt * y0 + 3 * mt * mt * t * c1y + 3 * mt * t * t * c2y + t * t * t * y)); } lastX = x; lastY = y; };
    const flush = kind => { for (const s of sub) { if (s.pts.length < 2) continue; out.push({ points: s.pts, color: (kind === 'fill' ? fillCol : strokeCol), closed: s.closed || kind === 'fill', fill: kind === 'fill' }); if (out.length > 120000) break; } sub = []; cur = null; };
    const fn = opList.fnArray, ar = opList.argsArray;
    for (let i = 0; i < fn.length; i++) {
      const op = fn[i], a = ar[i];
      if (op === OPS.save) stack.push(ctm.slice());
      else if (op === OPS.restore) { if (stack.length) ctm = stack.pop(); }
      else if (op === OPS.transform) ctm = mul(ctm, a);
      else if (op === OPS.setStrokeRGBColor) strokeCol = pdfRgb(a);
      else if (op === OPS.setFillRGBColor) fillCol = pdfRgb(a);
      else if (op === OPS.setStrokeGray) strokeCol = pdfGray(a);
      else if (op === OPS.setFillGray) fillCol = pdfGray(a);
      else if (op === OPS.constructPath) {
        const ops2 = a[0], c = a[1]; let k = 0;
        for (let j = 0; j < ops2.length; j++) {
          const s = ops2[j];
          if (s === OPS.moveTo) newSub(c[k++], c[k++]);
          else if (s === OPS.lineTo) lineTo(c[k++], c[k++]);
          else if (s === OPS.curveTo) { const c1x = c[k++], c1y = c[k++], c2x = c[k++], c2y = c[k++], x = c[k++], y = c[k++]; if (cur) bez(lastX, lastY, c1x, c1y, c2x, c2y, x, y); else { lastX = x; lastY = y; } }
          else if (s === OPS.curveTo2) { const c2x = c[k++], c2y = c[k++], x = c[k++], y = c[k++]; if (cur) bez(lastX, lastY, lastX, lastY, c2x, c2y, x, y); else { lastX = x; lastY = y; } }
          else if (s === OPS.curveTo3) { const c1x = c[k++], c1y = c[k++], x = c[k++], y = c[k++]; if (cur) bez(lastX, lastY, c1x, c1y, x, y, x, y); else { lastX = x; lastY = y; } }
          else if (s === OPS.rectangle) { const x = c[k++], y = c[k++], w = c[k++], h = c[k++]; sub.push({ pts: [apply(x, y), apply(x + w, y), apply(x + w, y + h), apply(x, y + h)], closed: true }); cur = null; lastX = x; lastY = y; }
          else if (s === OPS.closePath) { if (cur) cur.closed = true; }
        }
      }
      else if (op === OPS.stroke || op === OPS.closeStroke) flush('stroke');
      else if (op === OPS.fill || op === OPS.eoFill || op === OPS.fillStroke || op === OPS.eoFillStroke || op === OPS.closeFillStroke) flush('fill');
      else if (op === OPS.endPath) { sub = []; cur = null; }
      if (out.length > 120000) break;
    }
    return out;
  }
  // Un aplat gris/blanc clair = fond de page (à ignorer) ; une couleur saturée
  // (jaune maison, bleu parcelle…) = vraie zone à remplir.
  function isBackgroundFill(hex) {
    const c = hx(hex), mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
    const lum = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255, sat = mx ? (mx - mn) / mx : 0;
    return lum > 0.80 && sat < 0.12;
  }
  // Un PDF arrive à sa taille PAPIER (1 mm de feuille = 1 mm) : un plan masse ne mesurait que quelques
  // centimètres -> mise à l'échelle imprécise (0,01 m…). On l'agrandit ×100 à l'arrivée (1 mm papier = 10 cm) :
  // même logique, juste plus grand -> l'outil ÉCHELLE travaille sur des longueurs confortables.
  const PDF_IMPORT_K = 100;
  function placePdfVectors(vecs) {
    pushHistory();
    { let a = 1e18, b = 1e18; for (const v of vecs) for (const p of v.points) { if (p.x < a) a = p.x; if (p.y < b) b = p.y; }
      if (isFinite(a)) vecs = vecs.map(v => Object.assign({}, v, { points: v.points.map(p => ({ x: (p.x - a) * PDF_IMPORT_K, y: (p.y - b) * PDF_IMPORT_K })) })); }
    // bornes calculées sur les traits NON-fond (évite qu'un grand aplat de fond fausse le cadrage)
    let minx = 1e18, miny = 1e18, maxx = -1e18, maxy = -1e18, useful = 0;
    for (const v of vecs) { if (v.fill && isBackgroundFill(v.color)) continue; useful++; for (const p of v.points) { if (p.x < minx) minx = p.x; if (p.y < miny) miny = p.y; if (p.x > maxx) maxx = p.x; if (p.y > maxy) maxy = p.y; } }
    if (!isFinite(minx)) { for (const v of vecs) for (const p of v.points) { if (p.x < minx) minx = p.x; if (p.y < miny) miny = p.y; if (p.x > maxx) maxx = p.x; if (p.y > maxy) maxy = p.y; } }
    const wMm = (maxx - minx) || 1, hMm = (maxy - miny) || 1;
    const vcx = view.panXmm + view.canvasW / view.pxPerMm / 2, vcy = view.panYmm + view.canvasH / view.pxPerMm / 2;
    const ox = vcx - (minx + maxx) / 2, oy = vcy - (miny + maxy) / 2;      // recentrer dans la vue
    const layFill = ensureLayer('PDF - zones', '#d9b24a'), layLine = ensureLayer('PDF - traits', '#9fb0d0');
    let nFill = 0, nLine = 0;
    for (const v of vecs) {
      const pts = v.points.map(p => ({ x: p.x + ox, y: p.y + oy }));
      if (v.fill) {
        if (isBackgroundFill(v.color) || pts.length < 3) continue;          // on saute le fond de page
        // Zone PLEINE (ex. maison jaune) -> hachure pleine sélectionnable d'un bloc.
        scene.entities.push({ type: 'hatch', points: pts, pattern: 'solid', color: v.color, spacingMm: 300, angleDeg: 45, layer: layFill }); nFill++;
      } else { scene.entities.push({ type: 'polyline', points: pts, layer: layLine, color: v.color, penMm: 0.25, closed: !!v.closed }); nLine++; }
    }
    renderLayerSelect(); refreshLayers(); setActivePage('model');
    const pad = Math.max(wMm, hMm) * 0.08;
    view.pxPerMm = Math.min(view.canvasW / (wMm + 2 * pad), view.canvasH / (hMm + 2 * pad));
    view.panXmm = minx + ox - pad; view.panYmm = miny + oy - pad; paint();
    echo('✅ PDF vectorisé : <b>' + nLine + ' traits</b> + <b>' + nFill + ' zones pleines</b> (maison, parcelle…) — sélectionnables d’un bloc et mesurables.');
    echo('⚠ Plan agrandi ×100 par rapport au papier (1 mm de feuille = 10 cm) : utilise l’outil <b>ÉCHELLE</b> (2 points dont tu connais la longueur réelle) pour le passer en taille réelle.');
  }
  function rasterizePdfPage(page, vp1) {
    const vp = page.getViewport({ scale: 2 });
    const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
    return page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise.then(() => {
      const src = c.toDataURL('image/png'), wMm = vp1.width * 0.352777 * PDF_IMPORT_K, hMm = vp1.height * 0.352777 * PDF_IMPORT_K;
      pushHistory();
      const id = ensureLayer('PDF - fond de plan', '#9fb0d0');
      const vcx = view.panXmm + view.canvasW / view.pxPerMm / 2, vcy = view.panYmm + view.canvasH / view.pxPerMm / 2;
      const x0 = vcx - wMm / 2, y0 = vcy - hMm / 2;
      scene.entities.unshift({ type: 'image', points: [{ x: x0, y: y0 }, { x: x0 + wMm, y: y0 + hMm }], src, layer: id, opacity: 0.92 });
      renderLayerSelect(); refreshLayers(); setActivePage('model');
      const pad = Math.max(wMm, hMm) * 0.1;
      view.pxPerMm = Math.min(view.canvasW / (wMm + 2 * pad), view.canvasH / (hMm + 2 * pad));
      view.panXmm = x0 - pad; view.panYmm = y0 - pad; paint();
      echo('📑 PDF importé en image (' + (wMm / 1000).toFixed(2) + ' × ' + (hMm / 1000).toFixed(2) + ' m) — déplaçable par les poignées.');
    });
  }
  function importPDFFile(file) {
    echo('📑 Lecture du PDF (extraction des traits vectoriels)…');
    const rd = new FileReader();
    rd.onload = () => {
      const buf = rd.result;
      loadPdfJs().then(pdfjsLib => pdfjsLib.getDocument({ data: buf }).promise.then(pdf => pdf.getPage(1).then(page =>
        page.getOperatorList().then(opList => {
          let vecs = [];
          try { vecs = extractPdfVectors(opList, pdfjsLib.OPS); } catch (e) { vecs = []; }
          const vp1 = page.getViewport({ scale: 1 });
          if (vecs.length >= 4) { placePdfVectors(vecs); return; }
          echo('ℹ️ Pas de traits vectoriels exploitables (PDF probablement scanné) — import en image.');
          return rasterizePdfPage(page, vp1);
        })
      ))).catch(err => echo('⚠ Import PDF échoué : ' + (err && err.message ? err.message : err)));
    };
    rd.onerror = () => echo('⚠ Lecture du PDF impossible.');
    rd.readAsArrayBuffer(file);
  }

  // Hook de debug (tests + diagnostic) : lecture seule des états internes.
  try { window.QCAD_DEBUG = { zoomWin: (a, b) => { doZoomWindow(a, b); paint(); }, boardCells, lnkSync, lnkToggle, spaceSwap, goSpace, pgModeQuit, serializeScene, applyDoc, get objSpace() { return objSpace; }, get scene() { return scene; }, dpGate, openPlansPanel, pgGenerate, pgFromReperage, pgImportReperage, pmStart, pmInit, pmValidate, pmCadastrePolys, pmHouse, pgViewShot, pgMenuShift, pgKneeShift, pgObjOp, pgObjShift, pgShotSnap, pgViewShotHi, pgShotPts, pgShotPick, pgShotAt, pm2Frames, pm2Place, pmRects, pmBest, pmPick, pmDecomps, pmApply, pg3dScene, pgObjAll, pmCandidates, pmRectify, pgRepMap, get pm() { return pm; }, get pgRowHot() { return pgRowHot; }, get pgOrigins() { return pgOrigins; }, get selected() { return selected; }, set currentDossierForTest(v) { currentDossier = v; }, pgBoard, get plansGen() { return scene.plansGen; }, templatePageBytes, empCycles, get empMode() { return empMode; }, analyzePageDims, suggestPageDims, hitPageDim, get pageDimHits() { return _pageDimHits; }, scene, view, get tool() { return tool; }, get selected() { return selected; }, get draft() { return draft; }, get op() { return op; }, get opGhost() { return opGhost; }, get snapInfo() { return snapInfo; }, get currentLayer() { return currentLayer; }, get baseLayer() { return baseLayer; }, get filletFirst() { return filletFirst; }, get matchSrc() { return matchSrc; }, get stretchOp() { return stretchOp; }, get viewStack() { return viewStack; }, nearScene, cullScene, queryIndex, markSceneDirty, tolMm, layVisible, layPickable, layMovable, toggleMenuiseries, openLibPanel, closeLibPanel, libCopyItem, get libPanelOpen() { return libPanelOpen; }, get libData() { return libData; }, get libItemsCount() { return libFiltered().length; }, get clipboard() { return clipboard; }, libCompose, hitGrip, pickTextAt, get gripDrag() { return gripDrag; }, layerById, extractPdfVectors, placePdfVectors, isBackgroundFill, explodeSel, joinSel, closeSel, applyFillet, applyMatch, pickAnyAt, arrayRect, createLayout, editLayoutFields, ensureLayer, get pages() { return pages; }, get activePage() { return activePage; }, get selVp() { return selVp; }, setActivePage, paintPage, pageLayout, ensureViewports, ensureMepLayer, mepRectFor, resolvedVp, MEP_LAYER_ID, openMepLinkDialog, pickLayer, toggleProps, openHatchPanel, closeHatchPanel, get hatchPattern() { return hatchPattern; }, openObjPanel, closeObjPanel, get pasteOp() { return pasteOp; }, saveCurrent, openDoc, setTool, runCommand, drawTemplatePage, clientLabel, get clientInfo() { return clientInfo; }, pickDimAt, editDimValue, hitGrip, get dimPts() { return dimPts; }, get dimSeg() { return dimSeg; }, mapColor, serializeScene, loadQcadText, commitObjOrderFromDom, visibleScene, printableScene, renderLayerSelect, renderLayersPanel, setAsBase, resetBase, loadBasePlan, applyDossierInfo, buildMultipartForm, openDossierPlan, saveDossierPlan, get currentDossier() { return currentDossier; } }; } catch (e) { }

  // ---------- Démarrage ----------
  cv.tabIndex = 0;
  echo('Bienvenue dans QlygoCAD. Unités : <b>mètres</b>. Choisis un plan ou crée-en un nouveau.');
  R.onImageLoad = paint;   // repeindre quand une image de fond (PDF) a fini de charger
  // --- Sections du ruban déplaçables (poignée = le titre de la section) ---
  function panelOrderList() { return Array.from(document.querySelectorAll('#rpanels .panel')); }
  function savePanelOrder() { try { localStorage.setItem('qlygocad.panelOrder', JSON.stringify(panelOrderList().map(p => p.dataset.panel))); } catch (e) { } fitRibbon(); }
  function restorePanelOrder() {
    try { const ord = JSON.parse(localStorage.getItem('qlygocad.panelOrder') || 'null'); if (!Array.isArray(ord)) return;
      const bar = document.getElementById('rpanels'); const map = {}; bar.querySelectorAll('.panel').forEach(p => { map[p.dataset.panel] = p; });
      ord.forEach(k => { if (map[k]) bar.appendChild(map[k]); }); } catch (e) { }
  }
  function initPanelDrag() {
    const bar = document.getElementById('rpanels'); if (!bar) return;
    // Réorganisation À LA SOURIS (le glisser-déposer HTML5 ne fonctionne pas dans la webview) :
    // on saisit le TITRE d'un panneau, on le déplace, et les panneaux se réordonnent EN DIRECT
    // (comme les apps d'un écran d'accueil iPhone). Relâcher = ordre enregistré.
    let drag = null;
    const panels = () => Array.from(bar.querySelectorAll('.panel'));
    bar.querySelectorAll('.panel').forEach(p => {
      const title = p.querySelector('.panel-title'); if (!title) return;
      title.style.cursor = 'grab';
      title.addEventListener('mousedown', e => {
        if (e.button !== 0) return;
        e.preventDefault();
        drag = p; p.classList.add('dragging');
        title.style.cursor = 'grabbing'; document.body.style.userSelect = 'none';
      });
    });
    document.addEventListener('mousemove', e => {
      if (!drag) return;
      const ps = panels();
      for (const q of ps) {
        if (q === drag) continue;
        const r = q.getBoundingClientRect();
        if (e.clientX >= r.left && e.clientX <= r.right) {
          const mid = r.left + r.width / 2;
          if (e.clientX < mid) { if (q.previousElementSibling !== drag) bar.insertBefore(drag, q); }
          else { if (q.nextElementSibling !== drag) bar.insertBefore(drag, q.nextElementSibling); }
          break;
        }
      }
    });
    document.addEventListener('mouseup', () => {
      if (!drag) return;
      drag.classList.remove('dragging');
      const t = drag.querySelector('.panel-title'); if (t) t.style.cursor = 'grab';
      document.body.style.userSelect = '';
      drag = null; savePanelOrder();
    });
    restorePanelOrder();
  }
  initColorUI();
  initFiles();
  setTimeout(() => { pullLibFromDrive(); }, 1200);   // bibliothèque perso : Drive QLYGO <-> ce poste
  initPanelDrag();
  initLibPanel();
  renderLayerSelect();
  renderPageTabs();
  setTool('select'); fitRibbon();
  requestAnimationFrame(fitRibbon);   // re-mesure une fois les polices/icônes chargées
  // Démarrage : si l'utilisateur a DÉJÀ enregistré une version, c'est la SIENNE qui
  // prime (sa mise en page / son espace Objet) ; sinon on charge le plan de base.
  // Lien profond reçu pendant que l'éditeur est DÉJÀ ouvert -> ouvre le dossier sans recharger.
  // Via le CŒUR Tauri (event), pas le wrapper deepLink (souvent non exposé).
  function _openFromDeepUrl(u) { try { const m = /qlygocad:\/\/dossier\/([^\/?#]+)/i.exec(String(u || '')); if (m) openDossierPlan(decodeURIComponent(m[1])); } catch (e) { } }
  // Demande à QLYGO le dossier EN ATTENTE (posé par le clic 💎) et l'ouvre. One-shot côté
  // serveur. Renvoie true si un dossier a été ouvert.
  function _focusEditorWindow() {
    try { const w = window.__TAURI__ && window.__TAURI__.window && window.__TAURI__.window.getCurrentWindow(); if (w && w.setFocus) w.setFocus(); } catch (e) { }
  }
  let _pendingBusy = false;
  // allowRetry : réessai réseau léger (démarrage à froid seulement).
  // guardDirty : si le plan courant a des modifs NON enregistrées, demander avant de basculer.
  async function consumeServerPending(allowRetry, guardDirty) {
    if (_pendingBusy) return false; _pendingBusy = true;
    try {
      // IMPORTANT (anti-surcharge serveur) : on NE réessaie JAMAIS sur une réponse HTTP,
      // même une erreur (502/500/401). Réessayer pendant un hoquet du serveur ne ferait que
      // l'achever (2 workers gunicorn). Un seul réessai léger, et UNIQUEMENT sur une vraie
      // erreur réseau (exception) au tout premier lancement (session/réseau pas encore prêts).
      const maxAttempts = allowRetry ? 3 : 1;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          const res = await qlygoNative('GET', '/api/qlygocad/pending');
          if (res && res.status >= 200 && res.status < 300) {
            const n = res.json && res.json.numero;
            // Le pending est À USAGE UNIQUE côté serveur (consommé par ce GET) : il n'apparaît
            // que lorsque l'utilisateur vient de cliquer « Ouvrir dans QlygoCAD ». On ouvre donc
            // le dossier demandé, MÊME si c'est le dossier courant (réouverture après fermeture /
            // enregistrement -> on recharge la version serveur). Pas de boucle : une fois
            // consommé, les sondages suivants renvoient null.
            if (n) {
              if (guardDirty && n !== currentDossier && typeof isDirty === 'function' && isDirty()) { showSwitchConfirm(n); }
              else { openDossierPlan(n); _focusEditorWindow(); }
              return true;
            }
          }
          return false;   // réponse reçue (quelle qu'elle soit) -> on s'arrête, pas de rafale
        } catch (e) {
          if (attempt < maxAttempts - 1) await new Promise(r => setTimeout(r, 600));
        }
      }
    } finally { _pendingBusy = false; }
    return false;
  }
  // Dialogue « un autre dossier a été demandé pendant que tu as des modifs non enregistrées ».
  function showSwitchConfirm(numero) {
    if (document.getElementById('switchConfirm')) return;
    _focusEditorWindow();
    const ov = document.createElement('div'); ov.id = 'switchConfirm';
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(8,11,18,.74);display:flex;align-items:center;justify-content:center;font-family:Inter,system-ui,sans-serif';
    const box = document.createElement('div');
    box.style.cssText = 'background:#161b27;border:1px solid #2a3348;max-width:440px;width:90%;padding:26px 26px 22px;box-shadow:0 24px 60px rgba(0,0,0,.6);color:#e9ebf3';
    box.innerHTML = '<div style="font:600 17px Inter,sans-serif;margin-bottom:8px">Ouvrir le dossier ' + numero + ' ?</div>' +
      '<div style="color:#8892b0;font-size:13.5px;line-height:1.5;margin-bottom:22px">Le plan actuel a des modifications <b style="color:#e9ebf3">non enregistrées</b>. Que veux-tu faire ?</div>' +
      '<div style="display:flex;flex-direction:column;gap:9px">' +
      '<button id="sw-save" style="padding:12px;border:none;cursor:pointer;color:#fff;font:700 14px Inter,sans-serif;background:linear-gradient(135deg,#2f7a12,#45a518)">💾 Enregistrer puis ouvrir ' + numero + '</button>' +
      '<button id="sw-open" style="padding:12px;border:1px solid #5a4a23;cursor:pointer;color:#ffd98a;font:600 13px Inter,sans-serif;background:rgba(237,160,32,.10)">Ouvrir sans enregistrer</button>' +
      '<button id="sw-cancel" style="padding:12px;border:1px solid #2a3348;cursor:pointer;color:#cdd3e0;font:600 13px Inter,sans-serif;background:transparent">Annuler (rester sur le plan actuel)</button>' +
      '</div>';
    ov.appendChild(box); document.body.appendChild(ov);
    const close = () => { if (ov.parentNode) ov.parentNode.removeChild(ov); };
    document.getElementById('sw-save').onclick = async () => { close(); const ok = await saveAnyway(); if (ok !== false) { openDossierPlan(numero); _focusEditorWindow(); } };
    document.getElementById('sw-open').onclick = () => { close(); openDossierPlan(numero); _focusEditorWindow(); };
    document.getElementById('sw-cancel').onclick = () => { close(); };
  }
  // VEILLE ÉDITEUR (corrige « ne s'ouvre qu'une fois ») : une fois l'éditeur affiché, la
  // surveillance de l'accueil n'existe plus. On fait donc que l'ÉDITEUR interroge lui-même le
  // serveur quand il N'A PAS le focus (= tu es ailleurs, p.ex. dans la fenêtre QLYGO en train de
  // cliquer « Ouvrir dans QlygoCAD »). Quand l'éditeur a le focus, tu dessines -> on ne sollicite
  // pas le serveur. Toutes les 3 s, jamais de rafale.
  function startEditorPendingWatch() {
    if (!(window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke)) return;
    // Sondage EN CONTINU (toutes les 3 s), SANS dépendre du focus : dans un multi-fenêtre
    // Tauri, l'événement blur de l'éditeur ne se déclenche pas toujours quand la fenêtre QLYGO
    // prend le focus — s'y fier faisait rater la 2e ouverture. On sonde donc tout le temps ; le
    // serveur est durci (requête triviale) et on ne bascule QUE sur un dossier DIFFÉRENT du
    // courant (garde anti-perte si modifs non enregistrées). Un dialogue ouvert met en pause.
    const tick = async () => {
      if (!document.getElementById('switchConfirm') && !document.getElementById('closeConfirm')) {
        try { await consumeServerPending(false, true); } catch (e) { }
      }
      setTimeout(tick, 3000);
    };
    setTimeout(tick, 3000);
  }
  try {
    const _ev = window.__TAURI__ && window.__TAURI__.event;
    if (_ev && _ev.listen) {
      // À CHAUD (app déjà ouverte, nouveau clic 💎) : single-instance (Rust) émet cet event.
      // Signal précis -> une seule requête, pas de réessai. Garde anti-perte si modifs en cours.
      _ev.listen('qlygocad-activated', () => { consumeServerPending(false, true); });
      // Le LAUNCHER transmet directement le n° quand cette fenêtre existe déjà (2e « Ouvrir
      // dans QlygoCAD ») : ouverture directe, sans dépendre du relais serveur.
      _ev.listen('qlygocad-open-dossier', e => { const n = e && e.payload && e.payload.numero; if (n) openDossierPlan(String(n)); });
      // Repli : event du plugin deep-link s'il arrive à passer l'URL.
      _ev.listen('deep-link://new-url', e => { const p = e && e.payload; _openFromDeepUrl(p && p[0]); });
    }
  } catch (e) { }
  // Filet de sécurité au focus de la fenêtre, mais FORTEMENT temporisé (anti-rafale) : au plus
  // une requête toutes les 8 s, jamais de réessai. Évite tout martèlement du serveur quand on
  // fait des allers-retours entre la fenêtre QLYGO intégrée et l'éditeur.
  let _lastFocusPoll = 0;
  window.addEventListener('focus', () => {
    const now = Date.now();
    if (now - _lastFocusPoll < 8000) return;
    _lastFocusPoll = now;
    consumeServerPending(false, true);
  });
  // Enregistre le plan courant là où il doit aller (dossier lié, sinon navigateur).
  async function saveAnyway() { if (currentDossier) return await saveDossierPlan(); return saveCurrent(false); }
  // Dialogue de fermeture : « Enregistrer et fermer » / « Fermer sans enregistrer » / « Annuler ».
  function showCloseConfirm(onChoice) {
    if (document.getElementById('closeConfirm')) return;
    const ov = document.createElement('div'); ov.id = 'closeConfirm';
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(8,11,18,.74);display:flex;align-items:center;justify-content:center;font-family:Inter,system-ui,sans-serif';
    const box = document.createElement('div');
    box.style.cssText = 'background:#161b27;border:1px solid #2a3348;max-width:430px;width:90%;padding:26px 26px 22px;box-shadow:0 24px 60px rgba(0,0,0,.6);color:#e9ebf3';
    box.innerHTML = '<div style="font:600 17px Inter,sans-serif;margin-bottom:8px">Modifications non enregistrées</div>' +
      '<div style="color:#8892b0;font-size:13.5px;line-height:1.5;margin-bottom:22px">Le plan actuel contient des modifications <b style="color:#e9ebf3">non enregistrées</b>. Si tu continues sans enregistrer, elles seront perdues.</div>' +
      '<div style="display:flex;flex-direction:column;gap:9px">' +
      '<button id="cc-save" style="padding:12px;border:none;cursor:pointer;color:#fff;font:700 14px Inter,sans-serif;background:linear-gradient(135deg,#2f7a12,#45a518)">💾 Enregistrer puis continuer</button>' +
      '<button id="cc-quit" style="padding:12px;border:1px solid #5a2330;cursor:pointer;color:#ff9b9b;font:600 13px Inter,sans-serif;background:rgba(229,62,62,.08)">Continuer sans enregistrer</button>' +
      '<button id="cc-cancel" style="padding:12px;border:1px solid #2a3348;cursor:pointer;color:#cdd3e0;font:600 13px Inter,sans-serif;background:transparent">Annuler (rester sur le plan)</button>' +
      '</div>';
    ov.appendChild(box); document.body.appendChild(ov);
    const close = () => { if (ov.parentNode) ov.parentNode.removeChild(ov); };
    document.getElementById('cc-save').onclick = () => { close(); onChoice('save'); };
    document.getElementById('cc-quit').onclick = () => { close(); onChoice('quit'); };
    document.getElementById('cc-cancel').onclick = () => { close(); onChoice('cancel'); };
  }
  // Garde de fermeture (croix de la fenêtre) : la croix FERME LE DOSSIER et revient à l'ACCUEIL
  // QlygoCAD — elle ne détruit PLUS la fenêtre. Crucial : ainsi une fenêtre (l'accueil) reste
  // vivante et continue de surveiller le serveur -> rouvrir le MÊME dossier (ou un autre) après
  // fermeture marche à tous les coups. (Avant : la fenêtre détruite laissait l'app sans aucun
  // surveillant quand la fenêtre « QLYGO en ligne » la maintenait en vie -> réouverture morte.)
  // Jamais de perte : si modifications non enregistrées, on demande avant.
  try {
    const _WIN = window.__TAURI__;
    if (_WIN && _WIN.window && _WIN.window.getCurrentWindow) {
      const win = _WIN.window.getCurrentWindow();
      // La croix ferme LA FENÊTRE de l'éditeur (pas l'application !) : le launcher
      // reste vivant dans le tray et réapparaît (maj_launcher côté Rust). L'ancien
      // plugin:process|exit datait du mono-fenêtre et, bloqué par le garde anti-sortie
      // du launcher, laissait la croix SANS EFFET (prouvé au banc de test du 12/11).
      const quitApp = async () => {
        await pgCloseChildren();   // Création de plans (fenêtre séparée) et Vue 3D : liées à QlygoCAD, elles se ferment avec lui
        try { await win.destroy(); return; } catch (e) { }
        try { await win.close(); } catch (_) { }
      };
      win.onCloseRequested(async (event) => {
        // La croix de la FENÊTRE ferme QlygoCAD (l'application). Pour fermer UN dossier sans
        // quitter, utiliser la croix ✕ de son onglet. Garde anti-perte : si un onglet a des
        // modifications non enregistrées, on demande avant de quitter.
        event.preventDefault();
        const anyDirty = isDirty() || openTabs.some(t => t !== activeTab && t.dirty);
        if (!anyDirty) { quitApp(); return; }
        showCloseConfirm(async (action) => {
          if (action === 'cancel') return;
          if (action === 'save') { const ok = await saveAnyway(); if (ok === false) return; }
          quitApp();
        });
      });
    }
  } catch (e) { }
  (function bootPlan() {
    // Veille éditeur : l'éditeur surveille lui-même le serveur (quand il n'a pas le focus) pour
    // capter les clics « Ouvrir dans QlygoCAD » suivants -> s'ouvre à TOUS les coups, pas qu'une
    // fois. Démarrée quel que soit le chemin de boot ci-dessous.
    startEditorPendingWatch();
    // Lien profond « qlygocad://dossier/<n> » : on ouvre DIRECTEMENT le plan de ce dossier.
    // Le n° arrive soit par ?dossier=<n>, soit par le relais localStorage (pendingDossier)
    // posé par le launcher -> robuste même si le paramètre d'URL est perdu.
    let dossierParam = null;
    try { dossierParam = new URLSearchParams(location.search).get('dossier'); } catch (e) { }
    if (!dossierParam) {
      try { const raw = localStorage.getItem('qlygocad.pendingDossier'); if (raw) { const parts = raw.split('|'); const ts = parseInt(parts[1] || '0', 10); if (Date.now() - ts < 60000) dossierParam = parts[0]; } } catch (e) { }
    }
    try { localStorage.removeItem('qlygocad.pendingDossier'); } catch (e) { }
    if (dossierParam) { openDossierPlan(dossierParam); return; }
    // RELAIS SERVEUR (robuste, indépendant du protocole) : on demande à QLYGO le dossier
    // que l'utilisateur vient d'ouvrir via 💎. Le protocole ne sert qu'à LANCER l'app ;
    // le n° de dossier, lui, vient du serveur -> fiable partout (navigateur + app, froid + chaud).
    consumeServerPending(true).then(opened => {
      if (opened) return;
      // Ouverture DIRECTE de QlygoCAD (sans dossier précis, via la tuile du launcher) :
      // on atterrit sur l'ACCUEIL « Mes plans » (créer un plan, rouvrir un plan enregistré,
      // tester…), PAS sur une zone de dessin. (Demande Quentin, 12/11/2026.)
      // Le scénario « Ouvrir dans QlygoCAD » d'un dossier précis n'est PAS concerné :
      // dossierParam est traité plus haut et ouvre directement le dossier.
      try { showHome(); }
      catch (e) { loadBasePlan().catch(() => {}); }   // repli si l'accueil ne peut pas s'afficher
    });
  })();
})();
