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
  const FAC_TYPES = { fenetre: 'Fenêtre', pf: 'Porte-fenêtre', porte: 'Porte d’entrée', garage: 'Porte de garage', oeil: 'Œil-de-bœuf' };
  const MENU_COL = { fenetre: '#4aa3ff', pf: '#2fc7c0', porte: '#d08a4e', garage: '#a7b0c2', oeil: '#8f7bff' };   // une couleur par sorte de menuiserie (cadre sur le plan, pastille, ligne du tableau)
  const STEP_COL = { masse: '#8fa3c7', maison: '#9b7bea', menu: '#3fb6d9', obj: '#EDA020', fin: '#3ecf8e', pret: '#e5e7eb' };   // une couleur par étape
  const FAC_MDEF = { fenetre: { w: 1.0, h: 1.15, all: 0.9 }, pf: { w: 0.9, h: 2.15, all: 0 }, porte: { w: 0.9, h: 2.15, all: 0 }, garage: { w: 2.4, h: 2.0, all: 0 }, oeil: { w: 0.6, h: 0.6, all: 1.5 } };   // œil-de-bœuf : rond, w = diamètre
  const EXT_KINDS = [['cote:extension', 'Extension accolée (côté)'], ['cote:garage', 'Garage accolé (côté)'], ['cote:veranda', 'Véranda accolée (côté)'], ['aile:pignon', 'Aile en L devant — pignon visible'], ['aile:facade', 'Aile en L devant — façade visible']];
  // COUVERTURE du toit : hachure des plans [motif, espacement mm] + rendu 3D (texture, couleur par défaut) — commune à la maison et à ses annexes
  const COUVS = [['meca', 'Tuile mécanique'], ['romane', 'Tuile romane'], ['canal', 'Tuile canal'], ['plate', 'Tuile plate'], ['ardoise', 'Ardoise'], ['zinc', 'Zinc (joint debout)'], ['bac', 'Bac acier']];
  const COUV_PAT = { meca: ['tuiles', 250], romane: ['tuiles', 320], canal: ['canal', 220], plate: ['briques', 130], ardoise: ['briques', 110], zinc: ['vert', 500], bac: ['vert', 250] };
  const EXT_ROOFS = [['tuiles', 'Toit en tuiles (hachuré)'], ['pignon', '2 pans — pignon visible'], ['1pan', 'Appentis (pente)'], ['plat', 'Plat']];
  const NEI = { avant: ['pignon-g', 'pignon-d'], arriere: ['pignon-d', 'pignon-g'], 'pignon-g': ['arriere', 'avant'], 'pignon-d': ['avant', 'arriere'] };   // voisins [gauche, droite]
  const VOL = [['vierge', 'Aucun'], ['battant', 'Battant'], ['persienne', 'Persienné'], ['roulant', 'Roulant']];
  const APPUI = [['', 'Aucun'], ['beton', 'Béton'], ['pierre', 'Pierre']];   // appui de fenêtre / seuil de porte
  const VOLA = [['vierge', 'Aucun (retiré)'], ['battant', 'Battant'], ['persienne', 'Persienné'], ['roulant', 'Roulant'], ['solaire', 'Roulant solaire']];
  // volet APRÈS travaux : le même qu'avant, sauf choix fait à la main au ④ (m.volAm) — un ancien « Aucun » par défaut ne retire plus les volets
  // menuiserie CHANGÉE par les travaux ? m.mod = 1 (remplacée) | 0 (gardée) ; sans réglage : remplacée seulement si un coloris neuf est prévu
  const modDe = (m, M) => m && m.mod != null && m.mod !== '' ? +m.mod === 1 : !!(M && M.menuCol);
  const volAfter = m => m.volAm ? (m.volA || m.vol || 'vierge') : (m.volA && m.volA !== 'vierge' ? m.volA : (m.vol || 'vierge'));
  const PAC_DEF = { w: 0.9, h: 0.7, all: 0.1 };
  const VT = [['', 'auto'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']];   // nombre de vantaux (fenêtre, porte-fenêtre)
  const FINS = [['ite', 'ITE (bleu)'], ['d3', 'Enduit simple D3 (vert)'], ['non', 'Aucune']];
  // les finitions sont rangées par n° de volume (fin.a0, fin.a1…) : quand la liste des volumes change, chacun garde LA SIENNE. m[nouveau n°] = ancien n° (null = volume neuf)
  function finRang(G0, m) { Object.values(G0.vues || {}).forEach(V => { const F = V && V.fin; if (F) { const N = {}; Object.keys(F).forEach(k => { if (!/^a\d+$/.test(k)) N[k] = F[k]; }); m.forEach((o, j) => { if (o != null && F['a' + o] !== undefined) N['a' + j] = F['a' + o]; }); V.fin = N; }
      if (V && V.finRep) V.finRep = V.finRep.map(k => { const x = /^a(\d+)$/.exec(k); if (!x) return k; const j = m.indexOf(+x[1]); return j < 0 ? null : 'a' + j; }).filter(Boolean); }); }
  function finOf(V, b) {   // même règle que pgFin (app-poc.js) : choix explicite, sinon ITE si la vue ET le volume sont isolés
    const o = V && V.fin && V.fin[b.key]; if (o === 'ite' || o === 'd3') return o; if (o === 'non') return '';
    return V && V.ite && b.ite ? 'ite' : '';
  }
  const NATS = [['', 'À préciser…'], ['garage', 'Garage'], ['veranda', 'Véranda'], ['extension', 'Extension'], ['carport', 'Carport (abri voiture ouvert)'], ['pergola', 'Pergola'], ['terrasse', 'Terrasse'], ['perron', 'Perron'], ['abri', 'Abri de jardin / cellier'], ['aile', 'Aile'], ['appentis', 'Appentis'], ['maison', 'Partie de la maison (décroché)'], ['autre', 'Autre']];
  // ➕ ajouts proposés dans ② (bouton -> volume pré-réglé, collé du côté indiqué ; tout se règle ensuite dans sa fiche)
  const NADD = [['garage', '🚗 Garage'], ['veranda', '🪟 Véranda'], ['extension', '🧱 Extension'], ['carport', '🅿 Carport'], ['pergola', '🌿 Pergola'], ['terrasse', '▭ Terrasse'], ['perron', '▤ Perron'], ['abri', '🏚 Abri de jardin']];
  function natDefaults(nat, M, A) {
    const L = +M.L || 10, P = +M.P || 8, used = at => (A || []).some(a => a.attach === at), free = (...l) => l.find(x => !used(x)) || l[0], side = free('g', 'd'), r = v => Math.round(v * 100) / 100;
    const D = { garage: { attach: side, w: 3, d: Math.min(6, P), he: 2.5, hf: 3.5, toit: '2pans', faitage: 'y', ite: false },
      veranda: { attach: free('av', 'ar', 'd', 'g'), w: r(Math.min(4, L)), d: 3, he: 2.4, hf: 3, toit: '1pan', D: 0.1, ite: false, align: 'centre' },
      extension: { attach: side, w: 3, d: r(P), he: 2.6, hf: 3.6, toit: '1pan', ite: true },
      carport: { attach: side, w: 3, d: 5, he: 2.3, hf: 2.6, toit: '1pan', D: 0.15, ite: false },
      pergola: { attach: free('ar', 'av', 'd', 'g'), w: r(Math.min(4, L)), d: 3, he: 2.5, hf: 2.5, toit: 'plat', ite: false, align: 'centre' },
      terrasse: { attach: free('ar', 'av', 'd', 'g'), w: r(Math.min(6, L)), d: 3, he: 0, hf: 0, toit: 'plat', ite: false, align: 'centre' },
      perron: { attach: 'av', w: 2, d: 1.5, he: 0, hf: 0, toit: 'plat', ite: false, align: 'centre' },
      abri: { attach: 'libre', x: r(L + 3), y: r(P + 3), w: 2.5, d: 2, he: 2.1, hf: 2.5, toit: '2pans', ite: false } }[nat] || { attach: side, w: 3, d: 4, he: 2.5, hf: 3.5, toit: '2pans', ite: false };
    if (D.attach === 'g' || D.attach === 'd') { D.y = 0; D.x = D.attach === 'g' ? -D.w : L; } else if (D.attach === 'av' || D.attach === 'ar') { D.x = r((L - D.w) / 2); D.y = D.attach === 'av' ? -D.d : P; }
    if ((D.attach === 'g' || D.attach === 'd') && D.d > P) D.d = r(P);
    return Object.assign({ nature: nat, nom: (NATS.find(n => n[0] === nat) || [, 'Volume'])[1].replace(/ \(.*\)$/, ''), sousToit: false, ajout: true }, D);
  }   // nature d'un volume accolé
  const natName = a => a.nom || (NATS.find(n => n[0] === a.nature && n[0]) || [, 'Volume'])[1];
  const ROOFS = [['2pans', '2 pans'], ['4pans', '4 pans (croupe)'], ['1pan', '1 pan (monopente)'], ['plat', 'Toit plat (acrotère)'], ['demicroupe', 'Demi-croupe (pignons écrêtés)'], ['mansarde', 'Mansarde (brisis + terrasson)'], ['papillon', 'Papillon (noue au milieu)']];
  // sélecteur en IMAGES de la maison : « dissymétrique » = 2 pans au faîtage décalé (M.fx en %)
  const ROOFS_P = [ROOFS[0], ['dissym', '2 pans dissymétrique (faîtage décalé)'], ROOFS[1], ROOFS[4], ROOFS[5], ROOFS[6], ROOFS[2], ROOFS[3]];
  const ROOFS_A = ROOFS.concat([['maison', 'Toit de la maison (décroché, même égout)']]);   // volume accolé : peut être une simple partie de la maison
  const RIDGE = [['x', 'parallèle à la face avant'], ['y', 'vers l’arrière (pignon sur la face avant)']];
  const RIDGE1 = [['x', 'entre face avant et face arrière'], ['y', 'entre pignon gauche et pignon droit']];
  // monopente du corps principal : côtés qui portent les deux égouts, et côté BAS (M.bas1 ; défaut face avant / pignon gauche)
  const sides1 = M => M.faitage === 'y' ? ['pignon-g', 'pignon-d'] : ['avant', 'arriere'];
  const low1 = M => { const S = sides1(M); return S.includes(M.bas1) ? M.bas1 : S[0]; };
  // FORMES DE TOIT « PAR PROFIL » : coupe en travers des gouttières (c = 0 côté face avant — ou côté pignon gauche si le faîtage va
  // vers l'arrière — jusqu'à c = C) -> [[c, z]…]. 2 pans (faîtage décalé : fx), demi-croupe (2 pans + pignons écrêtés),
  // mansarde (brisis raide jusqu'à he + mh, reculé de mr, puis terrasson), papillon (deux pans qui descendent vers une noue en fx)
  // 2 PANS, DEUX GOUTTIÈRES : M.he2 = égout du 2e côté (arrière, ou pignon droit si le faîtage va vers l'arrière) quand le TOIT y descend plus bas ou s'arrête plus haut ; vide = le même
  const gutF = M => (M.toit || '2pans') === '2pans' ? (M.faitage === 'y' ? ['pignon-g', 'pignon-d'] : ['avant', 'arriere']) : ['avant', 'arriere'];   // les deux côtés dont on donne la gouttière
  const egout2 = M => (M.toit || '2pans') === '2pans' && +M.he2 > 0 && +M.he2 < +M.Hf && Math.abs(+M.he2 - +M.He) > 0.004;
  const heOf = (M, f) => egout2(M) && f === gutF(M)[1] ? +M.he2 : +M.He || 2.7;   // égout d'une façade, depuis le niveau 0
  // HAUTEURS MESURÉES DU SOL, un côté puis l'autre (tablette) : exactement les nombres tapés sur les photos des façades.
  //   Si les deux gouttières diffèrent : soit le TERRAIN n'est pas au même niveau (soubassement plus haut d'un côté), soit le TOIT descend plus bas (M.he2). M.egM = 'sol' | 'toit'.
  const ITE_ENDUIT = 0.015;   // sur tablette : l'épaisseur posée = l'isolant choisi dans la fiche + 1,5 cm de colle et d'enduit
  const cm1 = v => String(Math.round((+v || 0) * 1000) / 10).replace('.', ',');
  const iteDit = M => +M.iteIso > 0 ? (Math.abs(+M.ite - M.iteIso - ITE_ENDUIT) < 0.0006 ? cm1(M.iteIso) + ' cm d’isolant + 1,5 cm de colle et d’enduit' : 'Dans la fiche : ' + cm1(M.iteIso) + ' cm d’isolant, soit ' + cm1(M.iteIso + ITE_ENDUIT) + ' cm avec l’enduit') : '';
  const solF = (M, f) => { const v = (M.hsF || {})[f]; return v === '' || v == null || !isFinite(+v) ? Math.max(0, +M.Hs || 0) : Math.max(0, +v); };
  const egToit = M => (M.toit || '2pans') === '2pans';   // seul un toit à deux pans peut avoir deux gouttières à des hauteurs différentes
  const gutGet = M => { const [a, b] = gutF(M), r = v => Math.round(v * 100) / 100, sa = solF(M, a); return { a: r(heOf(M, a) + sa), b: r(heOf(M, b) + solF(M, b)), hf: r((+M.Hf || 0) + sa) }; };
  function gutSet(M, v) {
    const [a, b] = gutF(M), r = x => Math.round(x * 100) / 100, hs = Math.max(0, +M.Hs || 0), base = Math.min(solF(M, a), solF(M, b)), F = Object.assign({}, M.hsF || {}), d = r(v.b - v.a); delete F[a]; delete F[b]; delete M.he2;
    if (Math.abs(base - hs) > 0.004) F[a] = F[b] = base;
    if (Math.abs(d) < 0.005) M.He = r(v.a - base);
    else if (M.egM === 'toit' && egToit(M)) { M.He = r(v.a - base); M.he2 = r(v.b - base); }
    else { M.He = r(Math.min(v.a, v.b) - base); F[d > 0 ? b : a] = r(base + Math.abs(d)); }
    if (Object.keys(F).some(k => F[k] !== '' && F[k] != null)) M.hsF = F; else delete M.hsF;
    M.Hf = r(v.hf - solF(M, a));
  }
  // le soubassement d'une façade vient de changer : les allèges lues sur la photo (comptées depuis le SOL) gardent leur place, et la forme lue sur les photos sait ce qui a été retiré
  function solSuit(G0) {
    const F = G0.forme, M = G0.maison; if (!F || !F.av) return; const H = Object.assign({}, F.hsf || {}), S = M.hsF || {}; let mod = false;
    ['avant', 'arriere', 'pignon-g', 'pignon-d'].forEach(f => { const n = S[f] === '' || S[f] == null ? 0 : Math.max(0, +S[f] || 0), o = +H[f] || 0, d = n - o; if (Math.abs(d) < 0.004) return; mod = true; (((G0.vues || {})[f] || {}).menus || []).forEach(m => { if (m.allPh) m.all = Math.max(0, Math.round((+m.all - d) * 100) / 100); }); if (n) H[f] = n; else delete H[f]; });
    if (mod || Object.keys(S).length) F.hsf = H;
  }
  // changer le TYPE d'une menuiserie garde sa largeur et sa hauteur (tablette) ; seules des cotes jamais touchées prennent celles du nouveau type
  function mTient(m, M) {   // porte / porte-fenêtre dont la hauteur tapée n'est pas celle de la ligne des menuiseries : elle garde SA hauteur, posée au sol de son niveau
    const hm = +M.hm || 0, n = +m.niv || 0; if (!hm || m.allLibre || (m.type !== 'pf' && m.type !== 'porte') || m.niv === 'sb' || n < 0 || !(+m.h > 0) || Math.abs(+m.h - hm) < 0.005) return;
    if (!m.allMes) m.all = n > 0 ? Math.max(0, Math.round((M.etages || []).slice(0, n).reduce((t, d) => t + Math.max(0.5, +d || 0), 0) * 100) / 100) : 0; m.allLibre = true; }
  function mType(m, de, D0, D1, ped, M) {
    const neuf = !m.ref && m.w === D0.w && m.h === D0.h && !m.cote; if (neuf) { m.w = D1.w; m.h = D1.h; m.all = D1.all; return; }
    if (ped(m.type) && !m.allMes && !m.allLibre && +m.h >= 1.6 && !(+m.niv > 0)) m.all = 0; else if (!ped(m.type) && ped(de) && !(+m.all > 0) && +m.h < 1.8 && !m.allMes) m.all = D1.all;
    if (m.type === 'oeil') m.h = m.w; if (ped(m.type) && +m.h >= 1.6) mTient(m, M); else if (ped(m.type) && ped(de) === false) m.allLibre = true;
  }
  const roofOpt = (M, k) => { k = k || (v => +v || 0); M = M || {}; return { fx: +M.fx > 0 ? Math.max(15, Math.min(85, +M.fx)) / 100 : 0.5, mh: +M.mh > 0 ? k(M.mh) : 0, mr: +M.mr > 0 ? k(M.mr) : 0, dc: +M.dc > 0 ? k(M.dc) : 0, dh: egout2(M) ? k(M.he2) - k(M.He) : 0 }; };   // dh : gouttière du 2e côté plus haute (+) ou plus basse (−) que celle du 1er
  function roofProf(t, C, he, hf, o) { o = o || {}; const H = hf - he, fx = o.fx > 0 ? Math.max(0.15, Math.min(0.85, o.fx)) : 0.5;
    if (t === '2pans' || t === 'demicroupe') return [[0, he], [(t === 'demicroupe' ? 0.5 : fx) * C, hf], [C, he + (t === '2pans' && o.dh || 0)]];
    if (t === 'papillon') return [[0, hf], [fx * C, he], [C, hf]];
    if (t === 'mansarde') { const hb = he + (o.mh > 0 ? Math.min(o.mh, 0.95 * H) : 0.6 * H), r = o.mr > 0 ? Math.min(o.mr, 0.45 * C) : 0.12 * C; return [[0, he], [r, hb], [C / 2, hf], [C - r, hb], [C, he]]; }
    return null; }
  const roofPick = M => M.toit === '2pans' && roofOpt(M).fx !== 0.5 ? 'dissym' : M.toit || '2pans';   // image allumée dans le sélecteur
  const roofCut = (he, hf, o) => { const H = hf - he; return hf - (o && o.dc > 0 ? Math.max(0.1 * H, Math.min(0.9 * H, o.dc)) : H / 3); };   // demi-croupe : hauteur où le pignon est écrêté
  const profZ = (pr, c) => { for (let i = 1; i < pr.length; i++) if (c <= pr[i][0] || i === pr.length - 1) { const a = pr[i - 1], b = pr[i], t = b[0] > a[0] ? (c - a[0]) / (b[0] - a[0]) : 0; return a[1] + (b[1] - a[1]) * t; } return pr[0][1]; };   // hors [0, C] : prolongé (débords)
  // passage en monopente : reprend les égouts de chaque côté lus dans le repérage (M.egouts) s'ils sont différents
  function apply1pan(M) {
    if (!M || M.toit !== '1pan') return false; const E = M.egouts || {}, [a, b] = sides1(M), ea = +E[a], eb = +E[b];
    if (!(ea > 0 && eb > 0) || Math.abs(ea - eb) < 0.05) return false;
    M.He = Math.min(ea, eb); M.Hf = Math.max(ea, eb); M.bas1 = ea < eb ? a : b; return true;
  }
  // ---- ÉTAPE 1 · PLAN MASSE : copie de la maison du cadastre (G0.pm, mm, repère du dessin, nord en haut) ----
  // pm = { base, poly : [[x,y]] (base = cadastre d'origine, poly = copie corrigée), edges : [{ fac, facAuto, fin, finAuto, ep (m), cote (m) }],
  //        ctx : { par, mine, bat } (parcelles, parcelle du projet, autres bâtiments), front, sure, ok }
  const PM_FAC = [['', '— à préciser'], ['avant', 'Face avant'], ['arriere', 'Face arrière'], ['pignon-g', 'Pignon gauche'], ['pignon-d', 'Pignon droit']];
  const PM_FIN = [['ite', 'ITE'], ['d3', 'Enduit D3'], ['non', 'Rien']];
  const PM_ABR = { avant: 'AV', arriere: 'AR', 'pignon-g': 'PG', 'pignon-d': 'PD' };
  const pmLen = (P, i) => { const a = P[i], b = P[(i + 1) % P.length]; return Math.hypot(b[0] - a[0], b[1] - a[1]); };
  function pmNorms(P) {   // normale EXTÉRIEURE de chaque trait (repère du dessin, y vers le haut)
    let ar = 0; P.forEach((a, i) => { const b = P[(i + 1) % P.length]; ar += a[0] * b[1] - b[0] * a[1]; }); const s = ar > 0 ? 1 : -1;
    return P.map((a, i) => { const b = P[(i + 1) % P.length], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [s * dy / l, -s * dx / l]; });
  }
  // façades déduites du trait « face avant » : chaque trait prend le côté vers lequel il regarde (les traits réglés à la main ne bougent pas)
  function pmAutoFac(pm, front) {
    if (!(front >= 0) || !pm.edges[front]) return; const N = pmNorms(pm.poly), f = N[front], r = -Math.PI / 2 - Math.atan2(f[1], f[0]), c = Math.cos(r), s = Math.sin(r);
    pm.front = front;
    pm.edges.forEach((e, i) => { if (!e.facAuto || i === front) return; const x = N[i][0] * c - N[i][1] * s, y = N[i][0] * s + N[i][1] * c; e.fac = Math.abs(x) > Math.abs(y) ? (x > 0 ? 'pignon-d' : 'pignon-g') : (y > 0 ? 'arriere' : 'avant'); });
  }
  // finition + épaisseur d'un trait d'après sa façade (repérage / fiche prépa : ITE ou enduit D3 de la façade)
  function pmFinFor(G0, fac) {
    const V = fac && G0.vues && G0.vues[fac], M = G0.maison || {}; if (!V) return { fin: 'non', ep: 0 };
    const o = V.fin && V.fin.m, f = o === 'ite' || o === 'd3' || o === 'non' ? o : V.ite ? 'ite' : 'non';
    return { fin: f, ep: f === 'ite' ? +M.ite || 0 : f === 'd3' ? +M.d3 || 0 : 0 };
  }
  function pmAutoFin(G0, pm) { pm.edges.forEach(e => { if (!e.finAuto) return; const r = pmFinFor(G0, e.fac); e.fin = r.fin; e.ep = r.ep; }); }
  // tout le plan (maison, contour d'origine, parcelles, voisins) à l'échelle k autour du milieu de la maison ; le déplacement déjà fait (pm.adj) suit
  function pmScale(pm, k) {
    const P = pm.poly; let cx = 0, cy = 0; P.forEach(p => { cx += p[0]; cy += p[1]; }); cx /= P.length; cy /= P.length;
    const sc = p => { p[0] = Math.round((cx + (p[0] - cx) * k) * 10) / 10; p[1] = Math.round((cy + (p[1] - cy) * k) * 10) / 10; };
    P.forEach(sc); (pm.base || []).forEach(sc); if (pm.avant) { pm.avant.poly.forEach(sc); (pm.avant.base || []).forEach(sc); } const C = pm.ctx || {}; ['par', 'mine', 'bat'].forEach(key => (C[key] || []).forEach(pl => pl.forEach(sc)));
    if (pm.adj) { const co = Math.cos(pm.adj.a), si = Math.sin(pm.adj.a), t = pm.adj.t; pm.adj = { a: pm.adj.a, t: [t[0] * k + (1 - k) * (cx - co * cx + si * cy), t[1] * k + (1 - k) * (cy - si * cx - co * cy)] }; }
    pm.k = Math.round((pm.k || 1) * k * 10000) / 10000;
  }
  // vraie longueur d'un trait (m) : la 1re cote met TOUT le plan à l'échelle ; les suivantes n'allongent que dans le sens
  // du trait (tout ce qui est d'un côté de son milieu glisse de la moitié de l'écart : angles droits gardés)
  function pmSetCote(pm, i, v) {
    const P = pm.poly, a = P[i], b = P[(i + 1) % P.length], L = pmLen(P, i), want = v * 1000; if (!(v > 0) || L < 1) return false;
    if (pm.ref === i || !pm.edges.some((e, j) => j !== i && e.cote > 0 && !e.cotePos)) {   // ÉCHELLE : tout le plan (maison, contour d'origine, parcelles, voisins)
      pmScale(pm, want / L); pm.ref = i;
    } else {   // un trait : on allonge dans son sens (angles droits gardés, la maison n'est pas déformée)
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, h = (want - L) / 2;
      P.forEach(p => { const s = (p[0] - mx) * ux + (p[1] - my) * uy, g = s > 1 ? 1 : s < -1 ? -1 : 0; p[0] = Math.round((p[0] + ux * h * g) * 10) / 10; p[1] = Math.round((p[1] + uy * h * g) * 10) / 10; });
    }
    pm.edges[i].cote = v; return true;
  }
  // POSITION DE LA MAISON SUR LA PARCELLE : le cadastre n'est pas juste au cm près (5 cm entre un mur et la limite alors que tout est
  // collé). Déplacement / rotation de TOUTE la maison (forme gardée), la parcelle ne bouge pas. pm.adj = { a (rad), t: [x, y] mm } =
  // déplacement cumulé depuis le cadastre (p' = R(a)·p + t), pour revenir en arrière. Le repère des volumes (Vue 3D) suit.
  function pmCentroid(P) { let x = 0, y = 0; P.forEach(q => { x += q[0]; y += q[1]; }); return [x / P.length, y / P.length]; }
  function pmMove(pm, G0, ang, dx, dy, piv) {
    const c = piv || pmCentroid(pm.poly), co = Math.cos(ang), si = Math.sin(ang), R = (x, y) => [co * x - si * y, si * x + co * y];
    const tx = c[0] - (co * c[0] - si * c[1]) + dx, ty = c[1] - (si * c[0] + co * c[1]) + dy, T = q => { const r = R(q[0], q[1]); return [r[0] + tx, r[1] + ty]; };
    const rnd = v => Math.round(v * 10) / 10;
    pm.poly.forEach(q => { const r = T(q); q[0] = rnd(r[0]); q[1] = rnd(r[1]); });
    const V = G0 && G0.vol; if (V && V.frame) { const o = T(V.frame.o); V.frame.o = [Math.round(o[0]), Math.round(o[1])]; V.frame.ex = R(V.frame.ex[0], V.frame.ex[1]); V.frame.ey = R(V.frame.ey[0], V.frame.ey[1]); }
    if (V && V.polyW) V.polyW.forEach(pl => pl.forEach(q => { const r = T(q); q[0] = Math.round(r[0]); q[1] = Math.round(r[1]); }));
    const A = pm.adj || { a: 0, t: [0, 0] }, t2 = R(A.t[0], A.t[1]); pm.adj = { a: A.a + ang, t: [t2[0] + tx, t2[1] + ty] };
    if (Math.abs(pm.adj.a) < 1e-9 && Math.hypot(pm.adj.t[0], pm.adj.t[1]) < 0.5) delete pm.adj;
  }
  function pmMoveReset(pm, G0) { const A = pm.adj; if (!A) return false; const co = Math.cos(-A.a), si = Math.sin(-A.a), it = [-(co * A.t[0] - si * A.t[1]), -(si * A.t[0] + co * A.t[1])];
    pmMove(pm, G0, -A.a, it[0], it[1], [0, 0]); delete pm.adj; return true; }
  // 🧲 COLLER AUX LIMITES : chaque mur presque parallèle (± 6°) à une limite de la parcelle et à moins de 30 cm d'elle est posé DESSUS ;
  // la maison entière est déplacée / tournée d'un seul bloc (moindres carrés sur les bouts des murs concernés).
  function pmSnapPairs(pm, maxD) {
    const P = pm.poly, M = ((pm.ctx || {}).mine || []).filter(pl => pl.length > 2), out = []; maxD = maxD || 300;
    P.forEach((a, i) => { const b = P[(i + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 800) return; const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      let best = null; M.forEach(pl => pl.forEach((c, j) => { const d = pl[(j + 1) % pl.length], l2 = Math.hypot(d[0] - c[0], d[1] - c[1]); if (l2 < 300) return; const v = [(d[0] - c[0]) / l2, (d[1] - c[1]) / l2];
        if (Math.abs(u[0] * v[1] - u[1] * v[0]) > Math.sin(6 * Math.PI / 180)) return; const n = [-v[1], v[0]], dist = Math.abs((m[0] - c[0]) * n[0] + (m[1] - c[1]) * n[1]);
        const s0 = (a[0] - c[0]) * v[0] + (a[1] - c[1]) * v[1], s1 = (b[0] - c[0]) * v[0] + (b[1] - c[1]) * v[1]; if (Math.max(s0, s1) < 0 || Math.min(s0, s1) > l2) return;   // en face de ce bout de limite
        if (dist <= maxD && (!best || dist < best.dist)) best = { i, c, n, dist }; }));
      if (best) out.push(best); });
    return out;
  }
  function pmSnap(pm, G0) {
    const S = pmSnapPairs(pm); if (!S.length) return null; const c0 = pmCentroid(pm.poly);
    let a = 0, tx = 0, ty = 0;
    for (let it = 0; it < 6; it++) {   // Gauss-Newton sur (angle, tx, ty) autour du centre de la maison ; léger rappel pour ne pas glisser le long du mur
      const A = [[1e-3 * 1e6, 0, 0], [0, 1e-3, 0], [0, 0, 1e-3]], g = [-1e3 * a, -1e-3 * tx, -1e-3 * ty], co = Math.cos(a), si = Math.sin(a);
      S.forEach(s => { const P = pm.poly, ends = [P[s.i], P[(s.i + 1) % P.length]]; ends.forEach(p => {
        const x = p[0] - c0[0], y = p[1] - c0[1], px = co * x - si * y + c0[0] + tx, py = si * x + co * y + c0[1] + ty, r = (px - s.c[0]) * s.n[0] + (py - s.c[1]) * s.n[1];
        const J = [(-si * x - co * y) * s.n[0] + (co * x - si * y) * s.n[1], s.n[0], s.n[1]];
        for (let k = 0; k < 3; k++) { g[k] -= J[k] * r; for (let l = 0; l < 3; l++) A[k][l] += J[k] * J[l]; } }); });
      const det = M3 => M3[0][0] * (M3[1][1] * M3[2][2] - M3[1][2] * M3[2][1]) - M3[0][1] * (M3[1][0] * M3[2][2] - M3[1][2] * M3[2][0]) + M3[0][2] * (M3[1][0] * M3[2][1] - M3[1][1] * M3[2][0]), D = det(A); if (Math.abs(D) < 1e-18) break;
      const sol = [0, 1, 2].map(k => det(A.map((row, r) => row.map((v, l) => l === k ? g[r] : v))) / D); a += sol[0]; tx += sol[1]; ty += sol[2];
      if (Math.abs(sol[0]) < 1e-9 && Math.hypot(sol[1], sol[2]) < 0.01) break;
    }
    if (Math.abs(a) > 6 * Math.PI / 180 || Math.hypot(tx, ty) > 600) return null;   // garde-fou : ce n'est plus un petit recalage
    pmMove(pm, G0, a, tx, ty, c0);
    return { n: S.length, walls: S.map(s => s.i), gap: Math.max(...S.map(s => s.dist)), a, d: Math.hypot(tx, ty) };
  }
  // numéros des traits : T1 = face avant, T2 = face arrière, T3 = pignon gauche, T4 = pignon droit (le plus long de chaque façade),
  // puis les autres traits des façades (décrochés) T5, T6…, puis ceux sans façade
  const PM_RANK = { avant: 0, arriere: 1, 'pignon-g': 2, 'pignon-d': 3 };
  function pmOrder(pm) {
    const E = pm.edges, idx = E.map((e, i) => i), prim = {}; idx.forEach(i => { const f = E[i].fac; if (f && (prim[f] == null || pmLen(pm.poly, i) > pmLen(pm.poly, prim[f]))) prim[f] = i; });
    const key = i => { const f = E[i].fac; return f ? (prim[f] === i ? [0, PM_RANK[f], 0] : [1, PM_RANK[f], i]) : [2, 0, i]; };
    return idx.sort((a, b) => { const A = key(a), B = key(b); return A[0] - B[0] || A[1] - B[1] || A[2] - B[2]; });
  }
  function pmLabels(pm) { const o = pmOrder(pm), L = []; o.forEach((i, n) => { L[i] = 'T' + (n + 1); }); return L; }
  // DISTANCES AUX LIMITES SÉPARATIVES : pour chaque trait de la maison, distance perpendiculaire (vers l'extérieur) jusqu'au bord
  // de la parcelle du projet (ctx.mine) — la plus courte le long du mur. Par défaut une seule par façade (la plus courte) ;
  // pm.lim[i] = 1 / 0 = affichée / masquée à la main (clic sur le plan ①). off(i) = épaisseur ajoutée devant le mur (mm, après travaux).
  const pmInP = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if (((a[1] > y) !== (b[1] > y)) && (x < (b[0] - a[0]) * (y - a[1]) / ((b[1] - a[1]) || 1e-9) + a[0])) c = !c; } return c; };
  // ZONES DÉCOUPÉES du plan masse (garage, véranda… DANS le contour du cadastre) : pm.zones = [{ e, d, from: 'a' | 'b', nature, note, fin }]
  //   coupe PERPENDICULAIRE au trait e, à d m de son début (a) ou de sa fin (b) ; la zone = la partie du contour de ce côté-là.
  //   Elle garde le même toit que la maison mais a SA finition : l'ITE de la maison s'arrête à la coupe (« un peu avant le garage »).
  const ZONE_NAT = [['garage', 'Garage'], ['veranda', 'Véranda'], ['extension', 'Extension'], ['abri', 'Cellier / abri'], ['appentis', 'Appentis'], ['carport', 'Carport'], ['autre', 'Autre (note)']];
  const ZONE_NOISO = ['garage', 'veranda', 'abri', 'appentis', 'carport'];
  const zoneName = z => z.nature === 'autre' ? (String(z.note || '').trim() || 'Zone') : ((ZONE_NAT.find(n => n[0] === z.nature) || [, 'Zone'])[1] + (String(z.note || '').trim() ? ' (' + String(z.note).trim() + ')' : ''));
  function pmZoneGeo(pm, z) {
    const P = pm && pm.poly, n = P ? P.length : 0, i = +z.e; if (!(n >= 3 && i >= 0 && i < n)) return null;
    const A = P[i], B = P[(i + 1) % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 400) return null;
    const ux = (B[0] - A[0]) / L, uy = (B[1] - A[1]) / L, dd = Math.max(100, Math.min(L - 100, (+z.d || 0) * 1000)), t = z.from === 'b' ? L - dd : dd;
    const c = [A[0] + ux * t, A[1] + uy * t], sg = z.from === 'b' ? -1 : 1, s = q => sg * ((q[0] - c[0]) * ux + (q[1] - c[1]) * uy);   // s ≤ 0 = côté de la zone
    const out = []; for (let k = 0; k < n; k++) { const p = P[k], q = P[(k + 1) % n], sp = s(p), sq = s(q); if (sp <= 0) out.push(p.slice()); if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) { const r = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * r, p[1] + (q[1] - p[1]) * r]); } }
    if (out.length < 3) return null;
    const on = out.filter(q => Math.abs(s(q)) < 2), pr = q => (q[0] - c[0]) * -uy + (q[1] - c[1]) * ux; on.sort((a, b) => pr(a) - pr(b));
    return { poly: out, cut: on.length >= 2 ? [on[0], on[on.length - 1]] : null, c, u: [ux, uy], s, L, d: dd / 1000 };
  }
  // contour + traits VIRTUELS (coupés aux zones) avec leur finition : ITE / D3 du plan masse (① et DP2)
  function pmVirt(pm) {
    const P = pm.poly, n = P.length, Z = (pm.zones || []).map((z, k) => ({ z, k, g: pmZoneGeo(pm, z) })).filter(o => o.g), pts = [], fins = [], src = [], zk = [];
    for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], ts = [0];
      Z.forEach(o => { const sa = o.g.s(a), sb = o.g.s(b); if ((sa < -1 && sb > 1) || (sa > 1 && sb < -1)) ts.push(sa / (sa - sb)); });
      ts.sort((x, y) => x - y); ts.forEach((t, k) => { const t1 = k + 1 < ts.length ? ts[k + 1] : 1, m = [a[0] + dx * (t + t1) / 2, a[1] + dy * (t + t1) / 2], zo = Z.find(o => o.g.s(m) < 0);
        pts.push([a[0] + dx * t, a[1] + dy * t]); fins.push(zo ? (zo.z.fin || 'non') : ((pm.edges[i] || {}).fin || 'non')); src.push(i); zk.push(zo ? zo.k : -1); }); }
    return { P: pts, fins, src, zk, Z };
  }
  // finition RÉELLE d'un trait entièrement dans une zone (ex. pignon du garage) — sinon la sienne
  function pmEdgeFin(pm, i) { const P = pm.poly, a = P[i], b = P[(i + 1) % P.length], e = pm.edges[i] || {};
    for (const z of (pm.zones || [])) { const g = pmZoneGeo(pm, z); if (g && g.s(a) <= 1 && g.s(b) <= 1) return z.fin || 'non'; } return e.fin || 'non'; }
  // MODIFIER LE CONTOUR : trait ajouté (décroché), maison coupée en deux (moitié mitoyenne non divisée au cadastre), trait retiré.
  //   V = nouveaux sommets [{ p: [x, y], src, set }] : le trait qui PART de p vient du trait src (-1 = trait neuf), set = ses réglages.
  //   Tout ce qui est rangé par n° de trait (cotes, zones, distances, face avant) suit la nouvelle numérotation ; le contour modifié
  //   devient la référence des angles (pm.base). pm.edit : le contour n'est plus celui du cadastre.
  const pmFacOf = (pm, j) => { const f0 = pm.edges.findIndex((e, k) => k !== j && e.fac === 'avant'); if (f0 < 0) return ''; const N = pmNorms(pm.poly), f = N[f0], r = -Math.PI / 2 - Math.atan2(f[1], f[0]), c = Math.cos(r), s = Math.sin(r), x = N[j][0] * c - N[j][1] * s, y = N[j][0] * s + N[j][1] * c;
    return Math.abs(x) > Math.abs(y) ? (x > 0 ? 'pignon-d' : 'pignon-g') : (y > 0 ? 'arriere' : 'avant'); };
  function pmRebuild(pm, V) {
    for (let g = 0; g < 50 && V.length > 3; g++) { const j = V.findIndex((v, k) => { const w = V[(k + 1) % V.length]; return Math.hypot(w.p[0] - v.p[0], w.p[1] - v.p[1]) < 30; }); if (j < 0) break; V.splice(j, 1); }   // morceaux de moins de 3 cm : oubliés
    if (V.length < 3) return false;
    { const re = v => Object.assign({}, v.src >= 0 ? pm.edges[v.src] : { fin: 'non' }, v.set || {}), al = (a, b, c) => { const x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = c[0] - b[0], y2 = c[1] - b[1]; return x1 * x2 + y1 * y2 > 0 && Math.abs(x1 * y2 - y1 * x2) / (Math.hypot(x1, y1) * Math.hypot(x2, y2) || 1) < 0.02; };   // deux morceaux du même mur, dans le même alignement : un seul trait
      for (let j = 0; j < V.length && V.length > 3; j++) { const n = V.length, a = V[(j - 1 + n) % n], v = V[j], c = V[(j + 1) % n], ea = re(a), ev = re(v); if (!al(a.p, v.p, c.p) || !!ea.mit !== !!ev.mit || (ea.fac || '') !== (ev.fac || '') || ea.fin !== ev.fin) continue; if (a.src < 0 && v.src >= 0) a.src = v.src; if (a.set) { delete a.set.cote; delete a.set.cotePos; } V.splice(j, 1); j = -1; } }
    const E0 = pm.edges, P0 = pm.poly, R0 = pm.raw, k = pm.k || 1, nb = {}, L = V.map((v, j) => { const w = V[(j + 1) % V.length]; return Math.hypot(w.p[0] - v.p[0], w.p[1] - v.p[1]); }); V.forEach(v => { if (v.src >= 0) nb[v.src] = (nb[v.src] || 0) + 1; });
    const same = V.map((v, j) => v.src >= 0 && nb[v.src] === 1 && Math.abs(L[j] - pmLen(P0, v.src)) < 15), at = (o, last) => { const I = V.map((v, j) => j).filter(j => V[j].src === o); return I.length ? (last ? I[I.length - 1] : I[0]) : -1; };
    pm.edges = V.map((v, j) => { const e = v.src >= 0 ? Object.assign({}, E0[v.src]) : { fac: '', facAuto: true, fin: 'non', finAuto: true, ep: 0, cote: null }; if (!same[j]) { e.cote = null; e.coteAuto = false; } return Object.assign(e, v.set || {}); });
    pm.raw = V.map((v, j) => same[j] && R0 ? R0[v.src] : Math.round(L[j] / k)); pm.poly = V.map(v => [Math.round(v.p[0] * 10) / 10, Math.round(v.p[1] * 10) / 10]); pm.base = pm.poly.map(q => q.slice());
    pm.zones = (pm.zones || []).map(z => Object.assign({}, z, { e: at(+z.e, z.from === 'b') })).filter(z => z.e >= 0); if (!pm.zones.length) delete pm.zones;
    if (pm.lim) { const l2 = {}; Object.keys(pm.lim).forEach(o => { const j = at(+o); if (j >= 0) l2[j] = pm.lim[o]; }); pm.lim = l2; }
    if (pm.q && pm.q.e) { const v2 = {}; V.forEach((v, j) => { if (same[j] && pm.q.e[v.src]) v2[j] = 1; }); pm.q.e = v2; }   // plan masse guidé : les traits changés redeviennent des questions
    if (pm.ref != null) { const j = at(pm.ref); pm.ref = j >= 0 && same[j] ? j : -1; } if (pm.front != null) { const j = at(pm.front); if (j >= 0) pm.front = j; else delete pm.front; }
    pm.edges.forEach((e, j) => { if (V[j].src < 0 && !e.fac) e.fac = pmFacOf(pm, j); }); pm.edit = true; return true;
  }
  // coupe perpendiculaire au trait i, à d m de son bout 'a' ou 'b' : les deux moitiés (sommets + trait d'origine), 'a' = côté du début du trait
  function pmCutGeo(pm, t) {
    const P = pm.poly, n = P.length, i = +t.e; if (!(n >= 3 && i >= 0 && i < n)) return null; const A = P[i], B = P[(i + 1) % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 1000) return null;
    const ux = (B[0] - A[0]) / L, uy = (B[1] - A[1]) / L, dd = Math.max(300, Math.min(L - 300, (+t.d || 0) * 1000)), at = t.from === 'b' ? L - dd : dd, c = [A[0] + ux * at, A[1] + uy * at];
    const s = P.map(q => { const v = (q[0] - c[0]) * ux + (q[1] - c[1]) * uy; return Math.abs(v) < 1 ? 1 : v; }), X = [], Q = [];
    P.forEach((p, k) => { Q.push({ p, src: k, s: s[k] }); const j = (k + 1) % n; if (s[k] * s[j] < 0) { const r = s[k] / (s[k] - s[j]), x = { p: k === i ? c.slice() : [p[0] + (P[j][0] - p[0]) * r, p[1] + (P[j][1] - p[1]) * r], src: k, s: 0, x: 1, main: k === i }; x.r = (x.p[0] - c[0]) * -uy + (x.p[1] - c[1]) * ux; X.push(x); Q.push(x); } });
    if (X.length < 2 || X.length % 2) return null; const S = X.slice().sort((a, b) => a.r - b.r); S.forEach((x, k) => { x.pair = S[k ^ 1]; });
    const m = Q.length, loop = (x0, sg) => { const out = []; let x = x0; for (let g = 0; g < 2 * m; g++) {   // de l'entrée x, on suit le contour du bon côté jusqu'à la sortie, puis la coupe jusqu'à l'entrée suivante
          let k = Q.indexOf(x); out.push({ p: x.p, src: x.src }); for (k = (k + 1) % m; !Q[k].x; k = (k + 1) % m) out.push({ p: Q[k].p, src: Q[k].src }); out.push({ p: Q[k].p, src: -1, cut: 1 }); x = Q[k].pair; if (x === x0) return out; } return null; };
    const side = sg => { const E = X.filter(x => Q[(Q.indexOf(x) + 1) % m].s * sg > 0), seen = new Set(), LS = []; E.forEach(x => { if (seen.has(x)) return; const l = loop(x, sg); if (!l) return; l.forEach(v => E.forEach(y => { if (y.p === v.p) seen.add(y); })); LS.push(l); }); return LS; };
    const has = l => l.some(v => v.p === X.find(x => x.main).p), a = side(-1), b = side(1), ka = a.find(has), kb = b.find(has); if (!ka || !kb) return null;
    return { a: ka, b: kb, c, u: [ux, uy], L, d: dd / 1000, cut: [X.find(x => x.main).p, X.find(x => x.main).pair.p], reste: a.concat(b) };
  }
  function pmCutDo(pm, t) {   // garde la moitié t.keep ; l'autre devient un voisin ; le mur entre les deux = mitoyen (rien)
    const g = pmCutGeo(pm, t); if (!g) return false; const V = g[t.keep === 'b' ? 'b' : 'a'], i = +t.e, own = (t.keep === 'b') === (t.from === 'b'), autres = g.reste.filter(l => l !== V).map(l => l.map(v => v.p.map(Math.round)));
    const avant = JSON.parse(JSON.stringify({ poly: pm.poly, base: pm.base, raw: pm.raw, edges: pm.edges, zones: pm.zones, lim: pm.lim, ref: pm.ref, front: pm.front, edit: pm.edit }));
    if (!pmRebuild(pm, V.map(v => Object.assign({ p: v.p.slice(), src: v.src }, v.cut ? { set: { mit: true, fin: 'non', finAuto: false } } : v.src === i && own && (t.tape || {}).mine ? { set: { cote: Math.round(g.d * 100) / 100, cotePos: 1 } } : {})))) return false;
    pm.avant = pm.avant || avant; pm.ctx = pm.ctx || {}; pm.ctx.bat = (pm.ctx.bat || []).concat(autres); pm.autre = (pm.autre || 0) + autres.length; return true;
  }
  function pmCutUndo(pm) { const a = pm.avant; if (!a) return false; if (pm.autre) pm.ctx.bat.splice(-pm.autre, pm.autre); ['poly', 'base', 'raw', 'edges', 'zones', 'lim', 'ref', 'front', 'edit'].forEach(k => { if (a[k] === undefined) delete pm[k]; else pm[k] = a[k]; }); delete pm.avant; delete pm.autre; delete pm.adj; return true; }
  // le doigt (point c du plan, mm) règle la modification : la coupe ou le décroché glisse le long du trait, le rond orange donne la profondeur
  function pmEdTo(pm, t, c, k, c0, t0) {
    const P = pm.poly, i = +t.e, A = P[i], B = P[(i + 1) % P.length], L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, u = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], N = pmNorms(P)[i], r = v => Math.round(v * 20) / 20, s = q => ((q[0] - A[0]) * u[0] + (q[1] - A[1]) * u[1]) / 1000, l = L / 1000, b = t.from === 'b', T = t.tape = Object.assign({}, t.tape); delete T.mine; delete T[k === 'bp' ? 'p' : 'x'];
    if (t.k === 'cut') { const v = s(c); t.d = r(Math.max(0.3, Math.min(l - 0.3, b ? l - v : v))); return; }
    if (k === 'bp') { const h = ((c[0] - A[0]) * N[0] + (c[1] - A[1]) * N[1]) / 1000; t.out = h >= 0; t.p = Math.max(0.1, r(Math.abs(h))); return; }
    const w = Math.min(l, +t.w || 1), v = c0 ? (+t0.x || 0) + (b ? -1 : 1) * (s(c) - s(c0)) : (b ? l - s(c) : s(c)) - w / 2; let x = r(Math.max(0, Math.min(l - w, v))); if (x < 0.2) x = 0; if (l - w - x < 0.2) x = Math.round((l - w) * 100) / 100; t.x = x;
  }
  // décroché sur le trait t.e : à x m du bout, largeur w, profondeur p, en avant (out) ou en retrait. Posé contre un angle droit, l'angle se déplace.
  function pmBumpV(pm, t) {
    const P = pm.poly, n = P.length, i = +t.e; if (!(n >= 3 && i >= 0 && i < n)) return null; const A = P[i], B = P[(i + 1) % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 600) return null;
    const w = Math.max(300, Math.min(L, (+t.w || 1) * 1000)), x0 = Math.max(0, Math.min(L - w, (+t.x || 0) * 1000)), x = t.from === 'b' ? L - x0 - w : x0, h = Math.max(100, (+t.p || 1) * 1000) * (t.out === false ? -1 : 1), u = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], N = pmNorms(P)[i];
    const at = (s, d) => [A[0] + u[0] * s + N[0] * d, A[1] + u[1] * s + N[1] * d], a0 = x < 50, a1 = x + w > L - 50, sq = v => Math.abs(Math.abs(pmTurn(P, v)) - Math.PI / 2) < 0.14, c = (v, k) => (t.tape || {})[k] ? { cote: Math.round(v / 10) / 100, cotePos: 1 } : {}, V = [], j1 = (i + 1) % n, fin = { fin: pm.edges[i].fin, finAuto: pm.edges[i].finAuto, ep: pm.edges[i].ep }, cw = c(w, 'w'), cp = Object.assign(c(Math.abs(h), 'p'), fin);
    const q1 = at(a0 ? 0 : x, h), q2 = at(a1 ? L : x + w, h), mvB = a1 && sq(j1);
    P.forEach((p, k) => {
      if (k !== i) { V.push({ p: k === j1 && mvB ? q2 : p, src: k }); return; }
      if (a0 && sq(i)) V.push({ p: q1, src: i, set: cw }); else { if (a0) V.push({ p, src: -1, set: cp }); else V.push({ p, src: i, set: t.from === 'b' ? {} : c(x, 'x') }, { p: at(x, 0), src: -1, set: cp }); V.push({ p: q1, src: i, set: cw }); }
      if (!mvB) { V.push({ p: q2, src: -1, set: cp }); if (!a1) V.push({ p: at(x + w, 0), src: i }); } });
    return { V, pl: [at(a0 ? 0 : x, 0), q1, q2, at(a1 ? L : x + w, 0)], x: x / 1000, w: w / 1000, L: L / 1000, x0: x0 / 1000 };
  }
  // retire le trait j : les deux murs voisins se rejoignent (décroché supprimé quand ils sont parallèles)
  function pmDropV(pm, j) {
    const P = pm.poly, n = P.length, I = k => (j + k + 2 * n) % n; if (n < 5) return null; const a = P[I(-1)], b = P[j], c = P[I(1)], d = P[I(2)], u = [b[0] - a[0], b[1] - a[1]], v = [d[0] - c[0], d[1] - c[1]], lu = Math.hypot(...u) || 1, lv = Math.hypot(...v) || 1, den = u[0] * v[1] - u[1] * v[0];
    if (Math.abs(den) / (lu * lv) > 0.17) { const t = ((c[0] - a[0]) * v[1] - (c[1] - a[1]) * v[0]) / den, X = [a[0] + u[0] * t, a[1] + u[1] * t]; if (Math.min(Math.hypot(X[0] - b[0], X[1] - b[1]), Math.hypot(X[0] - c[0], X[1] - c[1])) > 6000 || t < 0.05) return null;
      return P.map((p, k) => ({ p: k === I(1) ? X : p, src: k })).filter(q => q.src !== j); }
    if (n < 6) return null; const pr = (q, o, w, l) => { const t = ((q[0] - o[0]) * w[0] + (q[1] - o[1]) * w[1]) / (l * l); return [o[0] + w[0] * t, o[1] + w[1] * t]; };
    if (lu >= lv) { const q = pr(d, a, u, lu); return P.map((p, k) => ({ p: k === I(2) ? q : p, src: k })).filter(z => z.src !== j && z.src !== I(1)); }
    const q = pr(a, c, v, lv); return P.map((p, k) => k === I(-1) ? { p: q, src: I(1) } : { p, src: k }).filter((z, k) => k !== j && k !== I(1));
  }
  function pmLimits(pm, off) {
    const P = pm.poly, M = ((pm.ctx || {}).mine || []).filter(pl => pl.length > 2); if (!M.length || !P || P.length < 3) return [];
    const N = pmNorms(P), out = [];
    P.forEach((a, i) => {
      const b = P[(i + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1000) return; const n = N[i], o = off ? off(i) || 0 : 0, wx = (b[0] - a[0]) / L, wy = (b[1] - a[1]) / L;
      let best = null, bestAny = null;
      for (let k = 0; k <= 10; k++) {
        const t = 0.04 + 0.92 * k / 10, x = a[0] + (b[0] - a[0]) * t + n[0] * o, y = a[1] + (b[1] - a[1]) * t + n[1] * o;
        if (!M.some(pl => pmInP(x, y, pl))) continue; let hs = Infinity, ha = Infinity;
        M.forEach(pl => pl.forEach((c, j) => { const d = pl[(j + 1) % pl.length], ex = d[0] - c[0], ey = d[1] - c[1], den = n[0] * ey - n[1] * ex; if (Math.abs(den) < 1e-9) return;
          const s2 = ((c[0] - x) * ey - (c[1] - y) * ex) / den, u = ((c[0] - x) * n[1] - (c[1] - y) * n[0]) / den; if (s2 < 1 || u < -1e-6 || u > 1 + 1e-6) return;
          const qx = x + n[0] * (s2 + 300), qy = y + n[1] * (s2 + 300); if (M.some(pl2 => pl2 !== pl && pmInP(qx, qy, pl2))) return;   // bord commun à 2 parcelles du projet : pas une limite
          if (s2 < ha) ha = s2;
          if (Math.abs(wx * ex + wy * ey) / (Math.hypot(ex, ey) || 1) >= 0.64 && s2 < hs) hs = s2; }));   // limite EN FACE du mur (à ±50°), pas un bord latéral pris en coin
        if (hs < 150000 && (!best || hs < best.d)) best = { i, p: [x, y], q: [x + n[0] * hs, y + n[1] * hs], d: hs };
        if (ha < 150000 && (!bestAny || ha < bestAny.d)) bestAny = { i, p: [x, y], q: [x + n[0] * ha, y + n[1] * ha], d: ha };
      }
      best = best || bestAny;
      if (!best) {   // mur posé SUR la limite (ou qui la dépasse un peu) : « en limite séparative »
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; let dm = Infinity;
        M.forEach(pl => pl.forEach((c, j) => { const d = pl[(j + 1) % pl.length], ex = d[0] - c[0], ey = d[1] - c[1], l2 = ex * ex + ey * ey || 1, u = Math.max(0, Math.min(1, ((mx - c[0]) * ex + (my - c[1]) * ey) / l2));
          dm = Math.min(dm, Math.hypot(mx - c[0] - ex * u, my - c[1] - ey * u)); }));
        if (dm < 600) best = { i, p: [mx, my], q: [mx, my], d: 0, edge: true };
      }
      if (best && !best.edge && best.d < 20) best = { i, p: best.p, q: best.p, d: 0, edge: true };   // à moins de 2 cm = collé (« en limite »)
      if (best) out.push(best);
    });
    const grp = {}; out.forEach(r => { if (r.edge) return; const f = (pm.edges[r.i] || {}).fac || ('#' + r.i); if (!grp[f] || r.d < grp[f].d) grp[f] = r; });
    out.forEach(r => { const u = pm.lim && pm.lim[r.i]; r.on = u === 1 ? true : u === 0 ? false : r.edge || Object.values(grp).includes(r); });
    return out;
  }
  // VOIRIE : traits de la limite de parcelle choisis comme bord de rue (pm.voirie = [{ a, b, nom }], mm) -> 3 traits décalés de 1, 2, 3 m
  // vers l'EXTÉRIEUR de la parcelle (le 2e en pointillés) + le nom de la rue entre le 2e et le 3e. Traits qui se suivent = une seule rue (angles raccordés).
  function pmRoads(pm) {
    const S = (pm.voirie || []).filter(v => v && v.a && v.b), M = ((pm.ctx || {}).mine || []).filter(pl => pl.length > 2); if (!S.length) return [];
    const key = q => Math.round(q[0] / 60) + '|' + Math.round(q[1] / 60), used = new Set(), out = [];
    const nrm = sg => { const dx = sg.b[0] - sg.a[0], dy = sg.b[1] - sg.a[1], l = Math.hypot(dx, dy) || 1; let n = [dy / l, -dx / l]; const mx = (sg.a[0] + sg.b[0]) / 2, my = (sg.a[1] + sg.b[1]) / 2;
      if (M.some(pl => pmInP(mx + n[0] * 400, my + n[1] * 400, pl))) n = [-n[0], -n[1]]; return n; };
    const starts = S.filter(sg => !S.some(o => o !== sg && key(o.b) === key(sg.a)));
    (starts.length ? starts : [S[0]]).concat(S).forEach(st => { if (used.has(st)) return; const ch = [st]; used.add(st);
      for (let g = 0; g < 200; g++) { const nx = S.find(o => !used.has(o) && key(o.a) === key(ch[ch.length - 1].b)); if (!nx) break; ch.push(nx); used.add(nx); }
      const Q = [ch[0].a].concat(ch.map(c => c.b)), N = ch.map(nrm), U = ch.map(c => { const dx = c.b[0] - c.a[0], dy = c.b[1] - c.a[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; });
      const off = d => Q.map((q, i) => {
        if (i === 0) return [q[0] + N[0][0] * d - U[0][0] * 2000, q[1] + N[0][1] * d - U[0][1] * 2000];
        if (i === Q.length - 1) { const k = ch.length - 1; return [q[0] + N[k][0] * d + U[k][0] * 2000, q[1] + N[k][1] * d + U[k][1] * 2000]; }
        const a = [q[0] + N[i - 1][0] * d, q[1] + N[i - 1][1] * d], u = U[i - 1], b = [q[0] + N[i][0] * d, q[1] + N[i][1] * d], v = U[i], den = u[0] * v[1] - u[1] * v[0];
        if (Math.abs(den) < 1e-6) return b; const t = ((b[0] - a[0]) * v[1] - (b[1] - a[1]) * v[0]) / den; return [a[0] + u[0] * t, a[1] + u[1] * t]; });
      let li = 0; ch.forEach((c, i) => { if (Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]) > Math.hypot(ch[li].b[0] - ch[li].a[0], ch[li].b[1] - ch[li].a[1])) li = i; });
      const c = ch[li], n = N[li], u = U[li]; let ang = Math.atan2(u[1], u[0]) * 180 / Math.PI; if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
      out.push({ segs: ch, lines: [off(1000), off(2000), off(3000)], nom: ch.map(x => x.nom).find(Boolean) || pm.rueDef || '', lab: { x: (c.a[0] + c.b[0]) / 2 + n[0] * 2500, y: (c.a[1] + c.b[1]) / 2 + n[1] * 2500, ang } });
    });
    return out;
  }

  // FAÇADE OPPOSÉE : si la façade du trait i n'a qu'UN trait, et la façade opposée aussi, et qu'ils sont parallèles (±4°), ils
  // ont la même longueur (maison rectangle) -> « jumeau ». Façade opposée en 2 traits (décroché) : pas de jumeau, pas de copie.
  function pmTwin(pm, i) {
    const E = pm.edges, f = E[i] && E[i].fac, o = f && OPP[f]; if (!o) return -1;
    const mine = [], opp = []; E.forEach((e, j) => { if (e.fac === f) mine.push(j); else if (e.fac === o) opp.push(j); });
    if (mine.length !== 1 || opp.length !== 1) return -1; const j = opp[0], P = pm.poly, u = k => { const a = P[k], b = P[(k + 1) % P.length], l = pmLen(P, k) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    const A = u(i), B = u(j); return Math.abs(A[0] * B[1] - A[1] * B[0]) < 0.07 ? j : -1;
  }
  // donne au trait j la longueur v en ne bougeant QUE ses 2 bouts (dans son sens) : les autres cotes ne bougent pas
  function pmFit(pm, j, v) {
    const P = pm.poly, a = P[j], b = P[(j + 1) % P.length], L = pmLen(P, j); if (!(v > 0) || L < 1) return;
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, h = (v * 1000 - L) / 2, r = x => Math.round(x * 10) / 10;
    a[0] = r(a[0] - ux * h); a[1] = r(a[1] - uy * h); b[0] = r(b[0] + ux * h); b[1] = r(b[1] + uy * h);
  }
  // VRAIES LONGUEURS = LA RÉFÉRENCE : toutes les cotes tapées sont tenues EN MÊME TEMPS. La forme est recalculée (moindres carrés,
  // Levenberg-Marquardt) : chaque cote tapée exacte (poids fort), angles du cadastre gardés — un angle à ±8° de l'équerre devient
  // un vrai angle droit, un alignement à ±8° devient droit —, traits non cotés gardant leur longueur DU CADASTRE (jamais celle
  // laissée par une cote fausse, corrigée depuis), plan qui ne glisse pas.
  // Si des cotes sont impossibles ensemble, les angles cèdent un peu et l'écart restant est signalé (pmBad).
  function pmTurn(P, v) { const n = P.length, a = P[(v - 1 + n) % n], b = P[v], c = P[(v + 1) % n], ux = b[0] - a[0], uy = b[1] - a[1], wx = c[0] - b[0], wy = c[1] - b[1]; return Math.atan2(ux * wy - uy * wx, ux * wx + uy * wy); }
  function pmSolve(pm) {
    const P = pm.poly, n = P.length, E = pm.edges; if (n < 3 || !E.some(e => e.cote > 0)) return;
    const B = pm.base && pm.base.length === n ? pm.base : P, R90 = Math.PI / 2, tol = 8 * Math.PI / 180;
    const tgt = P.map((q, v) => { const t = pmTurn(B, v); for (const c of [0, R90, -R90, Math.PI, -Math.PI]) if (Math.abs(t - c) < tol) return c; return t; });
    const X0 = P.map(q => [q[0] / 1000, q[1] / 1000]), L0 = P.map((q, i) => pmLen(B, i) / 1000), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
    const res = x => { const Q = []; for (let v = 0; v < n; v++) Q.push([x[2 * v], x[2 * v + 1]]); const r = [];
      for (let i = 0; i < n; i++) { const a = Q[i], b = Q[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]); r.push(E[i].cote > 0 ? (L - E[i].cote) * 100 : (L - L0[i]) * 0.5); }
      for (let v = 0; v < n; v++) r.push(wrap(pmTurn(Q, v) - tgt[v]) * 20);
      for (let v = 0; v < n; v++) r.push((Q[v][0] - X0[v][0]) * 0.03, (Q[v][1] - X0[v][1]) * 0.03);
      return r; };
    let x = []; X0.forEach(q => x.push(q[0], q[1])); const m = x.length, cost = r => r.reduce((a, v) => a + v * v, 0);
    let r = res(x), f = cost(r), lam = 1e-3;
    for (let it = 0; it < 80; it++) {
      const J = []; for (let j = 0; j < m; j++) { const x2 = x.slice(); x2[j] += 1e-6; const r2 = res(x2); J.push(r2.map((v, i) => (v - r[i]) / 1e-6)); }
      const A = []; for (let a = 0; a < m; a++) { A.push(new Array(m + 1).fill(0)); for (let b = 0; b <= a; b++) { let t = 0; const Ja = J[a], Jb = J[b]; for (let i = 0; i < r.length; i++) t += Ja[i] * Jb[i]; A[a][b] = t; } let g = 0; for (let i = 0; i < r.length; i++) g -= J[a][i] * r[i]; A[a][m] = g; }
      for (let a = 0; a < m; a++) for (let b = a + 1; b < m; b++) A[a][b] = A[b][a];
      let ok = false;
      for (let t = 0; t < 10 && !ok; t++) {
        const M = A.map((row, a) => row.map((v, b) => b === a ? v * (1 + lam) + 1e-12 : v));
        for (let c = 0; c < m; c++) { let pv = c; for (let r2 = c + 1; r2 < m; r2++) if (Math.abs(M[r2][c]) > Math.abs(M[pv][c])) pv = r2; [M[c], M[pv]] = [M[pv], M[c]]; const d = M[c][c]; if (Math.abs(d) < 1e-18) continue;
          for (let r2 = 0; r2 < m; r2++) if (r2 !== c && M[r2][c]) { const q2 = M[r2][c] / d; for (let k2 = c; k2 <= m; k2++) M[r2][k2] -= q2 * M[c][k2]; } }
        const x2 = x.map((v, a) => v + (Math.abs(M[a][a]) > 1e-18 ? M[a][m] / M[a][a] : 0)), r2 = res(x2), f2 = cost(r2);
        if (isFinite(f2) && f2 < f) { const gain = f - f2; x = x2; r = r2; f = f2; lam = Math.max(1e-9, lam / 4); ok = true; if (gain < 1e-14) it = 1e9; } else lam *= 6;
      }
      if (!ok) break;
    }
    P.forEach((q, v) => { q[0] = Math.round(x[2 * v] * 10000) / 10; q[1] = Math.round(x[2 * v + 1] * 10000) / 10; });
  }
  // cote tapée sur le trait i. 1re cote (ou trait 📏) : tout le plan est mis à l'échelle. Le jumeau (façade opposée parallèle, un seul
  // trait de chaque côté) prend la même cote s'il n'en a pas (cote « reprise »). Puis la forme est recalculée pour tenir TOUTES les cotes.
  function pmSetCoteTw(pm, i, v) {
    if (!(v > 0)) return false; const j = pmTwin(pm, i), t = j >= 0 && pm.edges[j], scale = pm.ref === i || !pm.edges.some((e, k) => k !== i && e.cote > 0 && !e.coteAuto && !e.cotePos);
    if (scale) { if (!pmSetCote(pm, i, v)) return false; } else pm.edges[i].cote = v;
    pm.edges[i].coteAuto = false; delete pm.edges[i].cotePos; if (t && (!(t.cote > 0) || t.coteAuto)) { t.cote = v; t.coteAuto = true; }
    pmSolve(pm); return true;
  }
  // cote effacée : le trait revient à la longueur du cadastre. S'il donnait l'échelle du plan, une autre cote tapée la donne à sa place ;
  // plus aucune cote : le plan redevient le cadastre brut (à l'endroit où la maison a été placée).
  function pmClearCote(pm, i) {
    const E = pm.edges, e = E[i]; e.cote = null; e.coteAuto = false; delete e.cotePos; const j = pmTwin(pm, i); if (j >= 0 && E[j].coteAuto) { E[j].cote = null; E[j].coteAuto = false; }
    const B = pm.base; if (!B || B.length !== pm.poly.length) return; const raw = k => pm.raw ? pm.raw[k] : pmLen(B, k) / (pm.k || 1);
    if (pm.ref === i) { const o = E.map((x, k) => k).filter(k => E[k].cote > 0 && !E[k].coteAuto && !E[k].cotePos && raw(k) > 0).sort((a, b) => raw(b) - raw(a))[0], k = o == null ? 1 : E[o].cote * 1000 / raw(o); if (Math.abs(k / (pm.k || 1) - 1) > 1e-6) pmScale(pm, k / (pm.k || 1)); if (o == null) { delete pm.ref; delete pm.k; } else pm.ref = o; }
    if (E.some(x => x.cote > 0)) { pmSolve(pm); return; }
    const A = pm.adj || { a: 0, t: [0, 0] }, co = Math.cos(A.a), si = Math.sin(A.a); pm.poly.forEach((q, v) => { q[0] = Math.round((co * B[v][0] - si * B[v][1] + A.t[0]) * 10) / 10; q[1] = Math.round((si * B[v][0] + co * B[v][1] + A.t[1]) * 10) / 10; });
  }
  // ALERTE ⚠ : façades opposées (avant / arrière, pignon gauche / droit) dont les longueurs totales (traits parallèles à la façade,
  // cotes tapées) diffèrent d'un PEU (0,5 à 30 cm) : ça ressemble à une erreur de mesure (10 m devant, 10,05 m derrière).
  // Un grand écart avec des façades en plusieurs traits (décroché, aile plus étroite) est normal : pas d'alerte ; avec UN trait de
  // chaque côté (maison simple), tout écart de plus de 0,5 cm est signalé.
  function pmIncoh(pm) {
    const E = pm.edges, P = pm.poly, out = [], u = k => { const a = P[k], b = P[(k + 1) % P.length], l = pmLen(P, k) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    [['avant', 'arriere'], ['pignon-g', 'pignon-d']].forEach(([fa, fb]) => {
      const A = [], B = []; E.forEach((e, k) => { if (e.fac === fa) A.push(k); else if (e.fac === fb) B.push(k); }); if (!A.length || !B.length) return;
      const prim = A.reduce((x, y) => pmLen(P, y) > pmLen(P, x) ? y : x), d = u(prim), par = k => { const w = u(k); return Math.abs(d[0] * w[1] - d[1] * w[0]) < 0.17; };
      const SA = A.filter(par), SB = B.filter(par); if (!SA.length || !SB.length || !SA.every(k => E[k].cote > 0) || !SB.every(k => E[k].cote > 0)) return;
      if (SA.every(k => E[k].coteAuto) || SB.every(k => E[k].coteAuto)) return;   // une façade n'a que la cote reprise de l'autre
      const sa = SA.reduce((t, k) => t + E[k].cote, 0), sb = SB.reduce((t, k) => t + E[k].cote, 0), df = Math.abs(sa - sb);
      if (df > 0.005 && (df <= 0.30 || (SA.length === 1 && SB.length === 1))) out.push({ fa, fb, A: SA, B: SB, sa, sb });
    });
    return out;
  }
  // VOLUME QUI PORTE CHAQUE TRAIT du plan masse : 'm' = la maison, 'a0', 'a1'… = un volume accolé, null = aucun
  function pmEdgeKeys(G0) {
    const pm = G0 && G0.pm, M = (G0 && G0.maison) || {}, A = (G0 && G0.vol && G0.vol.annexes) || [], lp = G0 && G0.vol && G0.vol.poly && G0.vol.poly[0]; if (!pm || !lp || lp.length !== pm.poly.length) return null;
    const boxes = [{ key: 'm', x: 0, y: 0, w: +M.L, d: +M.P }].concat(A.map((a, i) => ({ key: 'a' + i, x: +a.x, y: +a.y, w: +a.w, d: +a.d })));
    const dist = (p, b) => { const dx = Math.max(b.x - p[0], 0, p[0] - b.x - b.w), dy = Math.max(b.y - p[1], 0, p[1] - b.y - b.d); return dx || dy ? Math.hypot(dx, dy) : Math.min(p[0] - b.x, b.x + b.w - p[0], p[1] - b.y, b.y + b.d - p[1]); };
    return pm.edges.map((e, i) => { const a = lp[i], b = lp[(i + 1) % lp.length], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; let best = null, bd = 0.6; boxes.forEach(bx => { const d = dist(m, bx); if (d < bd) { bd = d; best = bx.key; } }); return best; });
  }
  // LONGUEUR / PROFONDEUR de la maison entière : quand la photo l'a coupée en plusieurs hauteurs, ses parties comptent (L : côte à côte, P : l'une derrière l'autre)
  const formeDans = (a, k) => !!(a.forme || a.split && !a.zone) && ((a.attach === 'av' || a.attach === 'ar') === (k === 'P'));
  // morceau du contour (pas ajouté à la main, pas une zone ✂) qui prolonge exactement la maison : retiré, c'est la maison qui prend sa place
  const memeCorps = (G0, a, k) => { const M = G0.maison, c = k === 'L' ? 'y' : 'x', d = k === 'L' ? 'd' : 'w', q = (p, r) => Math.abs(p - r) < 0.05; return !a.ajout && !a.zone && ((a.attach === 'av' || a.attach === 'ar') === (k === 'P')) && a.attach !== 'libre' && q(+a[c], 0) && q(+a[d], +M[k === 'L' ? 'P' : 'L']); };
  function maisonDim(G0, k) { const M = G0.maison, d = k === 'L' ? 'w' : 'd'; return Math.round(((+M[k] || 0) + ((G0.vol && G0.vol.annexes) || []).reduce((t, a) => t + (formeDans(a, k) ? +a[d] || 0 : 0), 0)) * 100) / 100; }
  // UNE SEULE VÉRITÉ : la Longueur / Profondeur tapée en ② est la cote du trait de ①. Rend true si le plan masse l'a prise (il est à revalider), false si aucun trait ne lui correspond.
  function pmDim(G0, k, v) {
    const pm = G0.pm, lp = G0.vol && G0.vol.poly && G0.vol.poly[0], old = maisonDim(G0, k), r2 = x => Math.round(x * 100) / 100; if (!pm || !pm.ok || !lp || lp.length !== pm.poly.length || !(v > 0.5) || Math.abs(v - old) < 0.005) return false;
    const c = k === 'L' ? 0 : 1, A = (G0.vol.annexes || []).filter(a => formeDans(a, k)), a0 = Math.min(0, ...A.map(a => c ? +a.y : +a.x)), a1 = a0 + old, F = k === 'L' ? ['avant', 'arriere'] : ['pignon-g', 'pignon-d'], C = [];
    pm.edges.forEach((e, i) => { const A2 = lp[i], B2 = lp[(i + 1) % lp.length], p = A2[c], q = B2[c]; if (Math.abs(A2[1 - c] - B2[1 - c]) > 0.2 * Math.abs(p - q)) return; const cov = Math.min(a1, Math.max(p, q)) - Math.max(a0, Math.min(p, q)); if (cov > old * 0.93 && Math.abs(Math.abs(p - q) - old) < Math.max(0.4, old * 0.07)) C.push(i); });
    const rg = i => { const f = F.indexOf(pm.edges[i].fac); return (pm.edges[i].cote > 0 && !pm.edges[i].coteAuto ? 0 : 3) + (f < 0 ? 2 : f); }; if (!C.length) return false; C.sort((i, j) => rg(i) - rg(j));
    const N = C.map(i => { const e = pm.edges[i], l = e.cote > 0 ? e.cote : pmLen(pm.poly, i) / 1000; return r2(l + v - old); }); if (N.some(x => !(x > 0.5))) return false;
    C.forEach((i, j) => { const e = pm.edges[i]; if (j && !(e.cote > 0)) { e.cote = N[j]; e.coteAuto = true; } else { e.cote = N[j]; if (!j) e.coteAuto = false; } delete e.cotePos; });
    pmSolve(pm); pm.dirty = true; return true;
  }
  // PARTIE DE LA MAISON élargie ou retirée (v = 0) : la partie voisine prend la différence, la maison garde la longueur du plan masse
  function partieTaille(G0, a, k, v) {
    const M = G0.maison, c = k === 'L' ? 'x' : 'y', d = k === 'L' ? 'w' : 'd', r2 = x => Math.round(x * 100) / 100, old = +a[d], dl = old - v, V = (G0.vol.annexes || []), touche = (p, q) => Math.abs(p - q) < 0.03; if (!(v >= 0) || Math.abs(dl) < 0.005) return false;
    const a0 = +a[c], a1 = a0 + old, md = +M[k], gm = touche(md, a0), dm = touche(0, a1);   // la maison est avant (gauche) ou après (droite) la partie
    if (gm || dm) { if (md + dl < 0.5) return false; M[k] = r2(md + dl); if (dm) V.forEach(b => { b[c] = r2(+b[c] + dl); }); else a[c] = r2(a0 + dl); a[d] = r2(v); return true; }
    const n = V.find(b => b !== a && formeDans(b, k) && (touche(+b[c] + +b[d], a0) || touche(+b[c], a1))); if (!n || +n[d] + dl < 0.5) return false;
    if (touche(+n[c] + +n[d], a0)) a[c] = r2(a0 + dl); else n[c] = r2(+n[c] - dl); n[d] = r2(+n[d] + dl); a[d] = r2(v); return true;
  }
  const pmBad = (pm, i) => pm.edges[i].cote > 0 && Math.abs(pmLen(pm.poly, i) - pm.edges[i].cote * 1000) > 15;   // cote tapée que la forme n'arrive pas à tenir (cotes impossibles ensemble)
  // ---- ⑤ CONTRÔLE « PRÊT DP » : tout ce qui manque avant d'exporter DP2 / DP3 / DP4. k = 'bloc' (export impossible) ou 'warn' (à vérifier),
  // step / vk = où aller le régler. Bloquant comme le repérage travaux : tant qu'il reste un ⛔, pas d'export DP.
  const DP_COUV = 0.05;   // débord restant (m) sous lequel l'isolant n'est plus protégé par le toit (couvertine), comme la Vue 3D
  const maisonLarg = (G0, vk) => { const X = objExt(boxesOf(G0.maison, ((G0.vol && G0.vol.annexes) || []).filter(a => !a.ajout))); return vk === 'avant' || vk === 'arriere' ? X.X1 - X.X0 : X.Y1 - X.Y0; };   // largeur d'une façade, sans les volumes ajoutés à la main
  function finOfView(V) { const o = V && V.fin && V.fin.m; return o === 'ite' || o === 'd3' || o === 'non' ? o : V && V.ite ? 'ite' : 'non'; }
  function dpCheck(G0) {
    const out = [], add = (k, step, txt, vk, act) => out.push({ k, step, txt, vk: vk || '', act: act || '' }), M = (G0 && G0.maison) || {}, pm = G0 && G0.pm, VS = ['avant', 'arriere', 'pignon-g', 'pignon-d'];
    const nm = vk => (PG_VIEWS.find(x => x[0] === vk) || [vk, vk])[1], f2 = v => (Math.round(v * 100) / 100).toFixed(2).replace('.', ','), cm = v => Math.round(v * 100) + ' cm';
    if (!G0 || !G0.vues) { add('bloc', 'maison', 'Plans pas encore créés'); return out; }
    // ① plan masse (DP2)
    if (!pm) add('bloc', 'masse', 'Plan masse pas fait : il faut le cadastre (commande CADASTRE) puis la maison sur la parcelle (DP2)');
    else if (!pm.ok) add('bloc', 'masse', 'Plan masse pas validé (bouton ✔ en bas du tableau des traits)');
    else {
      const L = pmLabels(pm), E = pm.edges;
      const noFac = VS.filter(f => !E.some(e => e.fac === f)); if (noFac.length) add('bloc', 'masse', 'Façade' + (noFac.length > 1 ? 's' : '') + ' pas attribuée' + (noFac.length > 1 ? 's' : '') + ' à un trait du plan masse : ' + noFac.map(nm).join(', '));
      const byT = (a, b) => (+String(L[a]).slice(1) || 0) - (+String(L[b]).slice(1) || 0), miss = E.map((e, i) => i).filter(i => pmLen(pm.poly, i) >= 500 && !(E[i].cote > 0)).sort(byT); if (miss.length) add('warn', 'masse', 'Cote non mesurée sur le plan masse : ' + miss.map(i => L[i] + ' (' + f2(pmLen(pm.poly, i) / 1000) + ' m)').join(', ') + ' — longueur reprise du cadastre recalé sur tes cotes ; à taper si tu la connais');   // cotes PARTIELLES : on valide quand même
      const bad = E.map((e, i) => i).filter(i => pmBad(pm, i)).sort(byT); if (bad.length) add('bloc', 'masse', 'Cotes impossibles ensemble : ' + bad.map(i => L[i]).join(', ') + ' — la forme ne peut pas tenir toutes ces longueurs');
      pmIncoh(pm).forEach(o => add('warn', 'masse', nm(o.fa) + ' ' + f2(o.sa) + ' m / ' + nm(o.fb) + ' ' + f2(o.sb) + ' m : façades opposées différentes, à vérifier'));
      if (!((pm.ctx || {}).mine || []).length) add('bloc', 'masse', 'Pas de parcelle du projet sur le plan masse (limites séparatives) : recharger le cadastre');
      if (!(pm.voirie || []).length) add('warn', 'masse', 'Voirie pas indiquée sur le plan masse (bord de rue + nom)');
    }
    // ② maison & toiture (DP3 / DP4)
    if (!(+M.L > 0) || !(+M.P > 0)) add('bloc', 'maison', 'Longueur / profondeur de la maison manquante');
    if (!(+M.He > 0)) add('bloc', 'maison', 'Hauteur à l’égout manquante');
    if (M.toit !== 'plat' && M.toit !== '1pan' && !(+M.Hf > +M.He)) add('bloc', 'maison', 'Hauteur au faîtage manquante (ou pas plus haute que l’égout)');
    if (M.toit === '1pan' && !(+M.Hf > 0)) add('bloc', 'maison', 'Monopente : 2e hauteur d’égout manquante');
    // MÊMES COTES PARTOUT : plan masse, photos et plans de façade
    { const K = pm && pm.ok && !pm.dirty && G0.vol && G0.vol.conflit; if (K) ['L', 'P'].forEach(k => { if (K[k]) add('warn', 'maison', (k === 'L' ? 'Longueur' : 'Profondeur') + ' de la maison : ' + f2(K[k][0]) + ' m sur le plan masse, ' + f2(K[k][1]) + ' m dans les façades', '', 'pmsuit'); }); }
    { const R = G0.rep && G0.rep.map; if (R) VS.forEach(vk => { const s = R[vk] && R[vk].som, w = s && maisonLarg(G0, vk); if (s && Math.abs(s - w) > 0.03) add('warn', 'maison', nm(vk) + ' : les largeurs mesurées sur la photo font ' + f2(s) + ' m en tout, le mur fait ' + f2(w) + ' m sur le plan masse', vk); }); }
    (G0.escW || []).forEach(e => { const o = (G0.objets || []).find(q => q.esc === e.vk + '|' + e.ref && q.mp); if (o && Math.abs((+o.z || 0) - e.h) > 0.03) add('warn', 'maison', nm(e.vk) + ', escalier devant ' + e.ref + ' : ' + f2(e.h) + ' m à monter mesurés dans la fiche, ' + f2(+o.z || 0) + ' m sur le plan (soubassement à vérifier)', e.vk); });
    { const F = G0.forme, h = F && F.av && F.mes && F.hh ? String(F.hh).split('|').map(Number) : null; if (h && h.length === 2) [['He', 'Égout', h[0]], ['Hf', 'Faîtage', h[1]]].forEach(([k, n, v]) => { if (v > 0 && Math.abs(+M[k] - v) > 0.03) add('warn', 'maison', n + ' : ' + f2(v) + ' m d’après les hauteurs mesurées sur la photo, ' + f2(+M[k]) + ' m dans les plans'); }); }
    if (!G0.rep && +M.He === 2.7 && +M.Hf === 6) add('warn', 'maison', 'Égout 2,70 m et faîtage 6,00 m = valeurs par défaut : à vérifier');
    // ③ menuiseries & ④ isolation, par façade
    let iteAny = false, finAny = false;
    VS.forEach(vk => {
      const V = G0.vues[vk] || {}, ms = V.menus || [], n = nm(vk);
      const noDim = ms.map((m, i) => (m.ref || 'M' + (i + 1))).filter((r, i) => !(+ms[i].w > 0) || !(+ms[i].h > 0)); if (noDim.length) add('bloc', 'menu', n + ' : largeur ou hauteur manquante — ' + noDim.join(', '), vk);
      if (!ms.length) add('warn', 'menu', n + ' : aucune menuiserie (façade aveugle ?)', vk);
      (V.objs || []).forEach((o, i) => { if (o.type !== 'pac') return; if (o.x === '' || o.x == null || !isFinite(+o.x)) add('bloc', 'fin', n + ' : pompe à chaleur pas posée (taper sa position depuis le bord gauche)', vk); else if (!(+o.w > 0) || !(+o.h > 0)) add('bloc', 'fin', n + ' : taille de la pompe à chaleur manquante', vk); });
      const f = finOfView(V); if (f === 'ite') iteAny = true; if (f !== 'non') finAny = true;
    });
    if (iteAny && !(+M.ite > 0)) add('bloc', 'fin', 'Épaisseur d’ITE manquante');
    if (finAny && !M.teinte) add('bloc', 'fin', G0.dosTeinte && G0.dosTeinte.code ? 'Teinte de l’enduit « ' + G0.dosTeinte.code + ' » (page Renseignements) introuvable dans le nuancier : la choisir' : 'Teinte de l’enduit : aucune dans la page Renseignements du dossier — la renseigner dans le dossier, ou la choisir ici', '', 'teinte');
    if (iteAny && +M.ite > 0 && M.toit !== 'plat') { const D = Math.min(...PG_VIEWS.map(([f]) => dOf(M, f))), r = D - +M.ite;
      if (r < DP_COUV) add('warn', 'fin', 'ITE ' + cm(+M.ite) + ' pour un débord de toit de ' + cm(D) + (r < 0 ? ' : l’isolant DÉPASSE le toit de ' + cm(-r) : ' : il ne reste que ' + cm(r)) + ' → couvertine à prévoir (possible, à vérifier)'); }
    return out;
  }
  // POINTS BONS (colonne verte du contrôle) : ce qui est déjà en règle, étape par étape
  function dpOk(G0) {
    const out = [], ok = (step, txt) => out.push({ step, txt }), M = (G0 && G0.maison) || {}, pm = G0 && G0.pm, VS = ['avant', 'arriere', 'pignon-g', 'pignon-d'], CK = dpCheck(G0), has = (step, re) => CK.some(x => x.step === step && re.test(x.txt));
    const nm = vk => (PG_VIEWS.find(x => x[0] === vk) || [vk, vk])[1], f2 = v => (Math.round(v * 100) / 100).toFixed(2).replace('.', ','), cm = v => Math.round(v * 100) + ' cm';
    if (!G0 || !G0.vues) return out;
    if (pm && pm.ok) { ok('masse', 'Plan masse validé');
      if (!has('masse', /attribu/)) ok('masse', 'Les 4 façades sont placées sur le plan masse');
      if (!has('masse', /Cote non mesurée|impossibles/)) ok('masse', 'Toutes les cotes du plan masse sont tapées');
      if (((pm.ctx || {}).mine || []).length) ok('masse', 'Parcelle du projet et limites séparatives');
      if ((pm.voirie || []).length) ok('masse', 'Voirie indiquée (' + (pm.voirie.map(v => v.nom).filter(Boolean)[0] || 'bord de rue') + ')');
      if (pm.adj) ok('masse', 'Maison recalée sur les limites (📍 Position de la maison)'); }
    if (+M.L > 0 && +M.P > 0) ok('maison', 'Maison ' + f2(+M.L) + ' × ' + f2(+M.P) + ' m');
    if (+M.He > 0) ok('maison', 'Égout ' + f2(+M.He) + ' m');
    if (M.toit !== 'plat' && M.toit !== '1pan' && +M.Hf > +M.He) ok('maison', 'Faîtage ' + f2(+M.Hf) + ' m');
    VS.forEach(vk => { const ms = ((G0.vues[vk] || {}).menus) || []; if (ms.length && !has('menu', new RegExp('^' + nm(vk) + ' : largeur'))) ok('menu', nm(vk) + ' : ' + ms.length + ' menuiserie' + (ms.length > 1 ? 's' : '') + ' cotée' + (ms.length > 1 ? 's' : '')); });
    let pac = 0; VS.forEach(vk => (((G0.vues[vk] || {}).objs) || []).forEach(o => { if (o.type === 'pac' && o.x !== '' && o.x != null && isFinite(+o.x) && +o.w > 0) pac++; }));
    if (+M.ite > 0 && VS.some(vk => finOfView(G0.vues[vk] || {}) === 'ite')) ok('fin', 'ITE ' + cm(+M.ite));
    if (M.teinte) ok('fin', 'Teinte de l’enduit : ' + (M.teinteNom || M.teinte) + (M.teinteSrc === 'plan' ? ' (choisie dans les plans)' : ' (page Renseignements du dossier)'));
    if (pac) ok('fin', pac + ' pompe' + (pac > 1 ? 's' : '') + ' à chaleur posée' + (pac > 1 ? 's' : ''));
    return out;
  }
  // empreinte des données des plans : une modification APRÈS la validation demande de revalider
  function pretSig(G0) { const pm = G0.pm || {}, t = JSON.stringify([G0.maison, G0.vues, G0.vol && G0.vol.annexes, pm.poly, pm.edges, pm.voirie]); let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  // 'bloc' = points bloquants · 'final' = plans finalisés (validés, pas modifiés depuis) · 'modif' = modifiés après validation · 'todo' = à valider
  function pretState(G0) { if (dpCheck(G0).some(x => x.k === 'bloc')) return 'bloc'; return !G0.pret ? 'todo' : G0.pret.sig && G0.pret.sig !== pretSig(G0) ? 'modif' : 'final'; }
  // ---- géométrie commune (m) : volumes vus de chaque façade + correspondance avec une cote du repérage ----
  // ======================= OBJETS DE LA MAISON (③) : balcon, palier, escalier, modénature en pierre, objet de bibliothèque =======================
  // G0.objets = [{ type, face, u (depuis le bord GAUCHE de la façade, m), L (le long du mur), A (avancée), z (dessus, depuis le SOL), … }]
  // -> rectangle en plan (repère des volumes, m) : le même pour les 4 façades, le DP2 et la 3D (tout reste cohérent).
  const OBJ_K = { balcon: '🟫 Balcon', palier: '⬛ Palier', escalier: '🪜 Escalier', pierre: '🧱 Pierre (modénature)', lib: '📦 Objet bibliothèque', barriere: '🚧 Barrière', velux: '🪟 Velux', solaire: '☀ Panneaux solaires', cheminee: '🧱 Cheminée', lucarne: '🛖 Chien assis', fronton: '🔺 Pignon en façade', descente: '🌧 Descente EP', marquise: '🔆 Marquise', auvent: '⛺ Auvent', bow: '🔷 Bow-window', porteaf: '🧊 Porte-à-faux', trifen: '🔻 Fenêtre triangulaire', lambreq: '〽 Lambrequins', renf: '🚪 Renfoncement' };
  const GC_T = [['barreaux', 'Barreaudé (traits verticaux)'], ['rampe', 'Main courante simple'], ['plein', 'Plein (maçonné / panneau)'], ['verre', 'Vitré']];
  const BAR_T = [['barreaux', 'Barreaudée'], ['grillage', 'Grillage'], ['bois', 'Lames bois'], ['lisses', 'Lisses (3 barres)'], ['plein', 'Pleine (mur / panneau)'], ['portail', 'Portail 2 vantaux (piliers)'], ['portillon', 'Portillon (piliers)']];
  const OBJ_DIR = [['mur', 'on monte VERS le mur'], ['gauche', 'le long du mur, on monte vers la GAUCHE'], ['droite', 'le long du mur, on monte vers la DROITE']];
  const PIERRE_P = [['zone', 'Zone libre'], ['soub', 'Soubassement en pierre (toute la façade)'], ['chg', 'Chaîne d’angle gauche'], ['chd', 'Chaîne d’angle droite'], ['bandeau', 'Bandeau (toute la façade)'], ['genoise', 'Génoise (rangs de tuiles sous l’égout)'], ['corniche', 'Corniche moulurée (sous l’égout)'], ['colomb', 'Colombages (pans de bois)']];
  const COL_M = [['diag', 'Écharpes (diagonales alternées)'], ['croix', 'Croix de Saint-André'], ['droit', 'Poteaux seuls']];
  const PIERRE_N = { bandeau: '▭ Bandeau', genoise: '〰 Génoise', corniche: '▬ Corniche', colomb: '▦ Colombages', chg: '▥ Chaîne d’angle', chd: '▥ Chaîne d’angle' };
  // ÉLÉMENTS DE FAÇADE posés d'un clic sur toute la façade affichée (m) : génoise / corniche sous l'égout, colombages à l'étage (ou sur tout le mur)
  function facadeElt(M, motif, Wf, f) { const Hs = Math.max(0, +M.Hs || 0), He = heOf(M, f), et = Array.isArray(M.etages) ? M.etages.reduce((a, b) => a + (+b || 0), 0) : 0, r = v => Math.round(v * 100) / 100, W = r(Wf);
    if (motif === 'genoise') return { motif, rangs: 2, u: 0, L: W, h: 0.24, z0: r(Hs + He - 0.24) };
    if (motif === 'corniche') return { motif, u: 0, L: W, h: 0.3, z0: r(Hs + He - 0.3) };
    if (motif === 'colomb') return et > 0 && He - et > 1.8 ? { motif, col: 'diag', pas: 0.8, u: 0, L: W, z0: r(Hs + He - et), h: r(et) } : { motif, col: 'diag', pas: 0.8, u: 0, L: W, z0: r(Hs), h: r(He) };
    return { motif }; }
  // PANS DE BOIS : pièces [s0, z0, s1, z1] (m ; s le long de l'objet depuis son bord gauche vu de dehors) — sablières, poteaux, écharpes / croix
  function colombMembers(o) { const L = Math.max(0.3, +o.L || 1), z0 = Math.max(0, +o.z0 || 0), h = Math.max(0.5, +o.h || 2.5), z1 = z0 + h, pas = Math.max(0.3, +o.pas || 0.8), n = Math.max(1, Math.round(L / pas)), st = L / n, col = o.col || 'diag', m = [], e = o.lb > 0 ? Math.max(0.05, +o.lb) / 2 : 0.08;
    if (o.sens === 'v') { const l = objLen(o) / 2; return [[l, z0, l, z0 + Math.max(0.2, +o.h || 2.5)]]; } if (o.sens === 'h') { const z = z0 + Math.max(0.05, +o.h || 0.15) / 2; return [[0, z, L, z]]; }   // une seule pièce de bois, debout ou couchée
    const zs = [z0 + e, z1 - e]; if (h > 3.2) zs.splice(1, 0, z0 + h / 2); zs.forEach(z => m.push([0, z, L, z]));   // sablières (+ entretoise au milieu si le pan est haut)
    for (let i = 0; i <= n; i++) { const x = Math.min(L - e, Math.max(e, i * st)); m.push([x, z0, x, z1]); }   // poteaux
    if (col !== 'droit') for (let j = 0; j + 1 < zs.length; j++) for (let i = 0; i < n; i++) { const a = i * st, b = (i + 1) * st, lo = zs[j], hi = zs[j + 1];
      if (col === 'croix') { m.push([a, lo, b, hi]); m.push([a, hi, b, lo]); } else if ((i + j) % 2 === 0 && (i === 0 || i === n - 1 || i % 3 === 0)) m.push(i < n / 2 ? [a, lo, b, hi] : [a, hi, b, lo]); }
    return m.map(q => q.map(v => Math.round(v * 1000) / 1000)); }
  const INDEP = { carport: 1, pergola: 1, terrasse: 1, perron: 1, abri: 1, veranda: 1 };
  // MURS DE LA MAISON qui portent un volume ajouté : le corps principal, et les parties découpées d'après les hauteurs de la photo
  //   (un garage posé « côté pignon gauche » se colle au mur le plus en avant qu'il a en face, pas au milieu de la maison)
  function annHotes(a, M, A) { const B = [{ x: 0, y: 0, w: +M.L || 0, d: +M.P || 0 }];
    if (a.ajout) (A || []).forEach(b => { if (b !== a && !b.ajout && (b.forme || b.split) && b.attach !== 'libre' && +b.w > 0 && +b.d > 0) B.push({ x: +b.x || 0, y: +b.y || 0, w: +b.w, d: +b.d }); }); return B; }
  const annExt = B => ({ x0: Math.min(...B.map(b => b.x)), x1: Math.max(...B.map(b => b.x + b.w)), y0: Math.min(...B.map(b => b.y)), y1: Math.max(...B.map(b => b.y + b.d)) });
  function annMur(B, at, lo, hi) {   // mur le plus en avant du côté « at », en face de l'étendue lo..hi
    const lg = at === 'g' || at === 'd', V = B.map(b => ({ a: lg ? b.y : b.x, b: lg ? b.y + b.d : b.x + b.w, p: at === 'g' ? b.x : at === 'd' ? b.x + b.w : at === 'av' ? b.y : b.y + b.d })), F = V.filter(v => Math.min(hi, v.b) - Math.max(lo, v.a) > 0.05), L = (F.length ? F : V).map(v => v.p);
    return at === 'g' || at === 'av' ? Math.min(...L) : Math.max(...L); }
  // place d'un volume d'après son côté (attach) et son calage (align) : suit la maison si ses dimensions changent
  function annPose(a, M, A) {
    const r = v => Math.round(v * 1000) / 1000, at = a.attach, lg = at === 'g' || at === 'd'; if (!lg && at !== 'av' && at !== 'ar') return a;
    const B = annHotes(a, M, A), X = annExt(B), w = +a.w || 0, d = +a.d || 0, f = a.align === 'debut' ? 0 : a.align === 'centre' ? 0.5 : a.align === 'fin' ? 1 : null;
    if (f != null && lg) a.y = r(X.y0 + (X.y1 - X.y0 - d) * f); else if (f != null) a.x = r(X.x0 + (X.x1 - X.x0 - w) * f);
    const p = annMur(B, at, lg ? +a.y || 0 : +a.x || 0, (lg ? +a.y || 0 : +a.x || 0) + (lg ? d : w));
    if (lg) a.x = r(at === 'g' ? p - w : p); else a.y = r(at === 'av' ? p - d : p); return a; }
  // ACCROCHE le long du mur : un bord du volume à moins de « tol » d'un angle de la maison ou d'un autre volume tombe PILE dessus (ou au milieu de la façade)
  function annAimant(a, M, A, tol) {
    const at = a.attach, lg = at === 'g' || at === 'd'; if (!lg && at !== 'av' && at !== 'ar') return a;
    const B = annHotes(a, M, A), X = annExt(B), k = lg ? 'y' : 'x', n = lg ? 'd' : 'w', w = +a[n] || 0, v = +a[k] || 0, T = [];
    B.concat((A || []).filter(b => b !== a && +b.w > 0 && +b.d > 0).map(b => ({ x: +b.x || 0, y: +b.y || 0, w: +b.w, d: +b.d }))).forEach(b => T.push(b[k], b[k] + b[n]));
    let best = null; const vu = (d, p) => { if (Math.abs(d) <= tol && (!best || Math.abs(d) + p < best.q)) best = { d, q: Math.abs(d) + p }; };
    T.forEach(t => { vu(t - v, 0); vu(t - v - w, 0); }); vu((lg ? X.y0 + X.y1 : X.x0 + X.x1) / 2 - v - w / 2, tol * 0.4);
    if (best) a[k] = Math.round((v + best.d) * 1000) / 1000; return a; }
  // annexe TOUJOURS collée à la maison (véranda, carport, garage…) : on la recale contre le mur le plus proche de là où on l'a lâchée,
  // en gardant au moins 1 m de contact avec ce mur (elle peut dépasser l'angle, jamais partir dans la parcelle). L'abri de jardin reste libre.
  function annGlue(a, M, A, tol) {
    const r = v => Math.round(v * 1000) / 1000, w = +a.w || 0, d = +a.d || 0, x = +a.x || 0, y = +a.y || 0;
    if (a.nature === 'abri' && a.attach === 'libre') return a;
    const B = annHotes(a, M, A), X = annExt(B), L = X.x1 - X.x0, P = X.y1 - X.y0, cl = (v, lo, hi) => Math.min(Math.max(v, Math.min(lo, hi)), Math.max(lo, hi)), ox = Math.min(1, w, L), oy = Math.min(1, d, P);
    const cx = cl(x, X.x0 + ox - w, X.x1 - ox), cy = cl(y, X.y0 + oy - d, X.y1 - oy);
    const C = [['av', cx, annMur(B, 'av', cx, cx + w) - d], ['ar', cx, annMur(B, 'ar', cx, cx + w)], ['g', annMur(B, 'g', cy, cy + d) - w, cy], ['d', annMur(B, 'd', cy, cy + d), cy]]
      .map(c => c.concat(Math.hypot(c[1] - x, c[2] - y))).sort((p, q) => p[3] - q[3]);
    a.attach = C[0][0]; a.x = r(C[0][1]); a.y = r(C[0][2]); a.align = ''; if (tol) { annAimant(a, M, A, tol); annPose(a, M, A); } return a;
  }   // annexes collées mais INDÉPENDANTES : ne comptent ni dans l'origine des positions ni dans la cote de la façade
  function objExt(B0) { const B = B0.filter(b => !b.indep).length ? B0.filter(b => !b.indep) : B0; return { X0: Math.min(...B.map(b => b.x)), X1: Math.max(...B.map(b => b.x + b.w)), Y0: Math.min(...B.map(b => b.y)), Y1: Math.max(...B.map(b => b.y + b.d)) }; }
  function objWall(B, face, c) {   // mur extérieur de la façade à la coordonnée c (x pour avant / arrière, y pour les pignons)
    const E = outlineEdges(B)[face] || []; if (!E.length) return 0; let best = E[0], bd = Infinity;
    E.forEach(e => { const d = c < e.a0 ? e.a0 - c : c > e.a1 ? c - e.a1 : 0; if (d < bd - 1e-9 || (d < bd + 1e-9 && (face === 'avant' || face === 'pignon-g' ? e.at < best.at : e.at > best.at))) { bd = d; best = e; } });
    return best.at;
  }
  // façade + étendue le long (u, depuis le bord gauche vu de dehors) + étendue en avancée (o, depuis le mur) -> rectangle en plan
  function objPlan(B, face, a0, a1, o0, o1) {
    const X = objExt(B), r = v => Math.round(v * 1000) / 1000;
    if (face === 'avant') { const x0 = X.X0 + a0, x1 = X.X0 + a1, wl = objWall(B, face, (x0 + x1) / 2); return { x: r(x0), y: r(wl - o1), w: r(x1 - x0), d: r(o1 - o0) }; }
    if (face === 'arriere') { const x0 = X.X1 - a1, x1 = X.X1 - a0, wl = objWall(B, face, (x0 + x1) / 2); return { x: r(x0), y: r(wl + o0), w: r(x1 - x0), d: r(o1 - o0) }; }
    if (face === 'pignon-g') { const y0 = X.Y1 - a1, y1 = X.Y1 - a0, wl = objWall(B, face, (y0 + y1) / 2); return { x: r(wl - o1), y: r(y0), w: r(o1 - o0), d: r(y1 - y0) }; }
    const y0 = X.Y0 + a0, y1 = X.Y0 + a1, wl = objWall(B, face, (y0 + y1) / 2); return { x: r(wl + o0), y: r(y0), w: r(o1 - o0), d: r(y1 - y0) };
  }
  const renfA = o => Math.max(0.05, Math.min(5, +o.A || 0.8));   // profondeur d'un renfoncement (m)
  const DP_W = 0.08, objLen = o => o.type === 'descente' ? DP_W : o.motif === 'colomb' && o.sens === 'v' ? Math.max(0.05, +o.L || 0.15) : Math.max(0.3, +o.L || 1);
  const objRun = o => { const n = Math.max(1, Math.round((+o.z || 0) / 0.175)); return +o.run > 0 ? +o.run : Math.round(n * 0.28 * 100) / 100; };
  function objRect(o, B) {   // -> { x, y, w, d (m, plan), up ('x+'…) pour un escalier }
    const u = +o.u || 0, f = o.face || 'avant';
    if (ROOF_O[o.type]) return roofRect(o, B);
    if (FAC_O[o.type]) return facRect(o, B);
    if (o.type === 'escalier') {
      const run = objRun(o), lg = objLen(o), off = Math.max(0, +o.off || 0), mur = (o.dir || 'mur') === 'mur';
      const R = mur ? objPlan(B, f, u, u + lg, off, off + run) : objPlan(B, f, u, u + run, off, off + lg);
      const UP = { mur: { avant: 'y+', arriere: 'y-', 'pignon-g': 'x+', 'pignon-d': 'x-' }, droite: { avant: 'x+', arriere: 'x-', 'pignon-g': 'y-', 'pignon-d': 'y+' }, gauche: { avant: 'x-', arriere: 'x+', 'pignon-g': 'y+', 'pignon-d': 'y-' } };
      R.up = UP[o.dir || 'mur'][f]; return R;
    }
    if (o.type === 'pierre') return objPlan(B, f, u, u + objLen(o), 0, o.motif === 'bandeau' ? 0.06 : o.motif === 'genoise' ? 0.08 * Math.max(1, Math.min(4, +o.rangs || 2)) + 0.02 : o.motif === 'corniche' ? 0.2 : o.motif === 'colomb' ? 0.04 : 0.03);
    if (o.type === 'descente') return objPlan(B, f, u, u + DP_W, 0.02, 0.02 + DP_W);   // tuyau Ø 80, à 2 cm du mur
    if (o.type === 'barriere') { const off = Math.max(0, +o.off || 0); return objPlan(B, f, u, u + objLen(o), off, off + 0.05); }
    if (o.type === 'renf') return objPlan(B, f, u, u + objLen(o), -renfA(o), 0);   // RENFONCEMENT : dans la maison, derrière le mur
    return objPlan(B, f, u, u + objLen(o), 0, Math.max(0.05, +o.A || 0.9));
  }
  // BAS et HAUT d'un escalier, en plan (m) : milieu du départ (au sol) et de l'arrivée
  function objStairEnds(o, B) {
    const R = objRect(o, B), cx = R.x + R.w / 2, cy = R.y + R.d / 2;
    return R.up === 'y+' ? { bot: [cx, R.y], top: [cx, R.y + R.d] } : R.up === 'y-' ? { bot: [cx, R.y + R.d], top: [cx, R.y] } : R.up === 'x+' ? { bot: [R.x, cy], top: [R.x + R.w, cy] } : { bot: [R.x + R.w, cy], top: [R.x, cy] };
  }
  // palier / balcon sur lequel arrive le HAUT d'un escalier (à 15 cm près)
  function objLanding(o, all, B) {
    if (!o || o.type !== 'escalier' || o.land === 'non') return null;
    if (o.land !== '' && o.land != null && isFinite(+o.land)) { const q = (all || [])[+o.land]; return q && q !== o && (q.type === 'palier' || q.type === 'balcon') ? q : null; }   // « Arrive sur » choisi à la main
    const t = objStairEnds(o, B).top;
    return (all || []).find(q => q !== o && (q.type === 'palier' || q.type === 'balcon') && Math.abs((+q.z || 0) - (+o.z || 0)) < 0.5 && (() => { const r = objRect(q, B); return t[0] > r.x - 0.6 && t[0] < r.x + r.w + 0.6 && t[1] > r.y - 0.6 && t[1] < r.y + r.d + 0.6; })()) || null;
  }
  // ESCALIER ACCROCHÉ à un palier / balcon (« Arrive sur ») : même façade, même hauteur, le HAUT pile sur le bord de la dalle
  //   le long du mur (droite / gauche) : arrive sur le bord gauche / droit, largeur ≤ avancée de la dalle ; vers le mur : arrive sur le bord AVANT
  function stairOnto(o, q) {
    if (!o || !q) return o; const r = v => Math.round(v * 100) / 100, qu = +q.u || 0, qL = Math.max(0.3, +q.L || 1), qA = Math.max(0.3, +q.A || 0.9), dir = o.dir || 'mur';
    o.face = q.face || 'avant'; o.z = r(+q.z || 0.6); const run = objRun(o);
    if (dir === 'droite') { o.u = r(qu - run); o.off = 0; if (objLen(o) > qA) o.L = r(qA); }
    else if (dir === 'gauche') { o.u = r(qu + qL); o.off = 0; if (objLen(o) > qA) o.L = r(qA); }
    else { o.off = r(qA); const lg = objLen(o); if (lg > qL) o.L = r(qL); o.u = r(Math.min(Math.max(+o.u || 0, qu), qu + qL - objLen(o))); }
    return o;
  }
  // BARRIÈRE DANS LE VIDE : au-dessus du sol et ni palier ni balcon à sa hauteur sous elle -> proposer une terrasse / un balcon
  function floatBar(OB) { for (let i = 0; i < (OB || []).length; i++) { const o = OB[i]; if (o.type !== 'barriere' || o.floatOk || !((+o.z0 || 0) > 0.2)) continue; const u = +o.u || 0, L = objLen(o), f = o.face || 'avant';
      if (!OB.some(q => (q.type === 'balcon' || q.type === 'palier') && (q.face || 'avant') === f && Math.abs((+q.z || 0) - (+o.z0 || 0)) < 0.06 && u < (+q.u || 0) + objLen(q) - 0.05 && u + L > (+q.u || 0) + 0.05)) return { o, i }; } return null; }
  // BARRIÈRE POSÉE SUR un palier / balcon (o.on = n° de l'objet) : suit ses déplacements (position, hauteur, façade) ; si elle couvre
  //   toute sa largeur, elle suit aussi ses changements de largeur. Ses bouts et sa hauteur restent réglables seuls.
  //   o.on vide / absent : accrochée automatiquement à un palier / balcon à la même hauteur sous elle ; 'non' = jamais.
  function barsFollow(OB) { const r = v => Math.round(v * 100) / 100; (OB || []).forEach(o => { if (o.type !== 'barriere' || o.on === 'non') return;
      if (o.on == null || o.on === '' || !isFinite(+o.on)) { if (!((+o.z0 || 0) > 0.2)) return; const u = +o.u || 0, L = objLen(o), f = o.face || 'avant';
        const k = OB.findIndex(q => (q.type === 'balcon' || q.type === 'palier') && (q.face || 'avant') === f && Math.abs((+q.z || 0) - (+o.z0 || 0)) < 0.06 && u < (+q.u || 0) + objLen(q) - 0.05 && u + L > (+q.u || 0) + 0.05);
        if (k < 0) return; o.on = k; o.onU = +OB[k].u || 0; o.onZ = +OB[k].z || 0; o.onL = objLen(OB[k]); }
      const q = OB[+o.on]; if (!q || q === o || (q.type !== 'palier' && q.type !== 'balcon')) { o.on = ''; delete o.onU; delete o.onZ; delete o.onL; return; }
      const qu = +q.u || 0, qL = objLen(q), full = o.onU != null && o.onL != null && Math.abs((+o.u || 0) - o.onU) < 0.02 && Math.abs(objLen(o) - o.onL) < 0.02;
      if (full) { o.u = r(qu); o.L = r(qL); } else if (o.onU != null && Math.abs(qu - o.onU) > 1e-4) o.u = r((+o.u || 0) + qu - o.onU);
      o.z0 = r(+q.z || 0); o.face = q.face || 'avant'; o.onU = qu; o.onZ = +q.z || 0; o.onL = qL; }); }
  // BLOC d'objets reliés : escalier « Arrive sur » un palier / balcon, barrière posée sur un palier / balcon -> la tête du bloc est le palier / balcon
  function blockRoot(OB, i) { const o = (OB || [])[i]; if (!o) return i; const k = o.type === 'escalier' ? o.land : o.type === 'barriere' ? o.on : null;
    if (k === '' || k == null || k === 'non' || !isFinite(+k)) return i; const q = OB[+k]; return q && q !== o && (q.type === 'palier' || q.type === 'balcon') ? +k : i; }
  function blockOf(OB, i) { const r0 = blockRoot(OB, i), out = []; (OB || []).forEach((o, k) => { if (k === r0 || blockRoot(OB, k) === r0) out.push(k); }); return out; }
  // retirer l'objet n° i : les liens (escalier « Arrive sur », barrière « Posée sur ») suivent la nouvelle numérotation
  function objSplice(OB, i) { OB.splice(i, 1); OB.forEach(q => ['land', 'on'].forEach(f => { if (q[f] === '' || q[f] == null || q[f] === 'non' || !isFinite(+q[f])) return; if (+q[f] === i) q[f] = f === 'on' ? 'non' : ''; else if (+q[f] > i) q[f] = +q[f] - 1; }));
    const nx = [...objOpen].filter(k => k !== i).map(k => k > i ? k - 1 : k); objOpen.clear(); nx.forEach(k => objOpen.add(k)); if (pgSel && pgSel.k === 'obj') pgSel = pgSel.i === i ? null : pgSel.i > i ? { k: 'obj', i: pgSel.i - 1 } : pgSel; }
  // CONTOUR DE LA PHOTO -> FORME DE LA FAÇADE. pts : contour du mur sur la photo (%, du bas gauche au bas droit), W : largeur réelle (m), ar : largeur / hauteur de la
  //   photo, ky : m par % de hauteur (cotes de menuiseries validées) si connu. Rend la suite de morceaux vus de gauche à droite :
  //   { t:'fac', a, b, h } mur à hauteur constante · { t:'pig', a, b, hl, hr, pk, xk } pignon qui monte en pointe · { t:'pente', a, b, hl, hr } demi-pente · { t:'croupe', … } silhouette d'un toit 4 pans
  //   mes : hauteurs MESURÉES sur place [{ i: [points du contour], v: mètres }] — ces points prennent leur vraie hauteur, les autres l'échelle de la mesure la plus proche.
  function murForme(pts, W, ar, ky, mes) {
    const vm = {}; (mes || []).forEach(m => { if (+m.v > 0) (m.i || []).forEach(i => { vm[i] = +m.v; }); }); const EX = new Set(Object.values(vm).map(v => Math.round(v * 100)));
    let P = (pts || []).map((q, i) => [+q[0], +q[1], vm[i]]).filter(q => isFinite(q[0]) && isFinite(q[1])); if (P.length < 4 || !(W > 1)) return null; if (P[0][0] > P[P.length - 1][0]) P = P.reverse();
    const A = P[0], B = P[P.length - 1], dx = B[0] - A[0]; if (dx < 5) return null; const kx = W / dx, rp = ar > 0 ? ar : 4 / 3, k = ky > 0 ? ky : kx / rp, fx = rp * k / kx,   // fx : largeur « photo » (pentes et petits morceaux jugés dans la vraie proportion de l'image, même si la largeur du mur est fausse)
      sol = x => A[1] + (B[1] - A[1]) * (x - A[0]) / dx, r = v => EX.has(Math.round(v * 100)) ? Math.round(v * 100) / 100 : Math.round(v * 20) / 20;
    const KM = P.slice(1, -1).filter(q => q[2] && sol(q[0]) - q[1] > 3).map(q => [q[0], q[2] / (sol(q[0]) - q[1])]), kv = x => KM.length ? KM.reduce((a, b) => Math.abs(b[0] - x) < Math.abs(a[0] - x) ? b : a)[1] : k;
    let Q = P.slice(1, -1).map(q => [Math.max(0, Math.min(W, (q[0] - A[0]) * kx)), q[2] || Math.max(0, (sol(q[0]) - q[1]) * kv(q[0])), q[2] ? 1 : 0]); Q = Q.filter((q, i) => !i || Math.hypot(q[0] - Q[i - 1][0], q[1] - Q[i - 1][1]) > 0.2); if (Q.length < 2) return null;
    if (Q[0][0] * fx < 0.8) Q[0][0] = 0; else Q.unshift([0, Q[0][1], Q[0][2]]); if ((W - Q[Q.length - 1][0]) * fx < 0.8) Q[Q.length - 1][0] = W; else Q.push([W, Q[Q.length - 1][1], Q[Q.length - 1][2]]);
    const E = []; for (let i = 0; i + 1 < Q.length; i++) { const a = Q[i], b = Q[i + 1], ex = (b[0] - a[0]) * fx, ey = b[1] - a[1]; if (ex <= 0.05 && Math.abs(ey) < 0.2) continue; const an = Math.atan2(Math.abs(ey), Math.max(0, ex)) * 180 / Math.PI; E.push({ a, b, t: an > 68 || ex <= 0.05 ? 'V' : an < 8 || Math.abs(ey) < 0.3 ? 'H' : ey > 0 ? 'U' : 'D' }); }
    let S = [];
    for (let i = 0; i < E.length; i++) { const e = E[i], n = E[i + 1], n2 = E[i + 2];
      if (e.t === 'V') continue;
      if (e.t === 'H') { S.push({ t: 'fac', a: e.a[0], b: e.b[0], h: (e.a[1] + e.b[1]) / 2, me: e.a[2] && e.b[2] ? 1 : undefined }); continue; }
      if (e.t === 'U') { let j = i, f = e; while (E[j + 1] && E[j + 1].t === 'U') f = E[++j]; const top = E[j + 1], plat = top && top.t === 'H' && (top.b[0] - top.a[0]) * fx < 0.8 ? 1 : 0, d0 = E[j + 1 + plat];   // montée, petite pointe plate éventuelle, puis descente = pignon
        if (d0 && d0.t === 'D') { let q = j + 1 + plat; while (E[q + 1] && E[q + 1].t === 'D') q++; S.push({ t: 'pig', a: e.a[0], b: E[q].b[0], hl: e.a[1], hr: E[q].b[1], pk: f.b[1], me: e.a[2] && E[q].b[2] ? 1 : undefined, mp: f.b[2] ? 1 : undefined, xk: plat ? (top.a[0] + top.b[0]) / 2 : f.b[0] }); i = q; continue; }
        S.push({ t: 'pente', a: e.a[0], b: f.b[0], hl: e.a[1], hr: f.b[1], me: e.a[2] && f.b[2] ? 1 : undefined }); i = j; continue; }
      let j = i; while (E[j + 1] && E[j + 1].t === 'D') j++; S.push({ t: 'pente', a: e.a[0], b: E[j].b[0], hl: e.a[1], hr: E[j].b[1], me: e.a[2] && E[j].b[2] ? 1 : undefined }); i = j; }
    if (S.length === 3 && S[0].t === 'pente' && S[1].t === 'fac' && S[2].t === 'pente' && S[0].hr > S[0].hl && S[2].hl > S[2].hr && Math.abs(S[0].hl - S[2].hr) < 0.8) S = [{ t: 'croupe', a: 0, b: W, h: (S[0].hl + S[2].hr) / 2, pk: S[1].h, mp: S[1].me, me: Math.abs(S[0].hl - S[2].hr) < 0.011 && EX.has(Math.round(S[0].hl * 100)) ? 1 : undefined }];
    for (let i = 0; i + 1 < S.length; i++) { const a = S[i], b = S[i + 1]; if (a.t === 'fac' && b.t === 'fac' && Math.abs(a.h - b.h) < (a.me && b.me ? 0.05 : 0.35)) { const la = a.b - a.a, lb = b.b - b.a; a.h = a.me && !b.me ? a.h : b.me && !a.me ? b.h : (a.h * la + b.h * lb) / Math.max(0.01, la + lb); a.me = a.me || b.me; a.b = b.b; S.splice(i + 1, 1); i--; } }
    for (let i = 0; i < S.length && S.length > 1; i++) if ((S[i].b - S[i].a) * fx < 0.7) { const g = S[i - 1], d = S[i + 1]; if (g && (!d || g.b - g.a >= d.b - d.a)) g.b = S[i].b; else d.a = S[i].a; S.splice(i, 1); i--; }
    if (!S.length) return null; S[0].a = 0; S[S.length - 1].b = W; S.forEach((q, i) => { if (i) q.a = S[i - 1].b; });
    return S.map(q => { const o = { t: q.t }; ['a', 'b', 'h', 'hl', 'hr', 'pk', 'xk'].forEach(c => { if (q[c] != null) o[c] = c === 'a' || c === 'b' || c === 'xk' ? Math.round(q[c] * 100) / 100 : r(q[c]); }); if (q.me) o.me = 1; if (q.mp) o.mp = 1; return o; });
  }
  // ZONES de la façade (fiche, mode avancé) -> mêmes morceaux que murForme, avec les LARGEURS mesurées et les petits pignons ({ t:'luc', a, b, hl, hr, pk, xk } : le mur dépasse de la gouttière).
  //   Z : [{ t: 'fac' | 'pig' | 'luc' | 'pente', x0, x1 (% de la photo), i: [1er, dernier point du contour], k (part de la largeur, photo redressée), v (largeur mesurée, m) }]
  //   Rend { S (morceaux), X: [[x0, x1, a, b]] } : X sert à placer les menuiseries dans LEUR zone.
  function zonesForme(Z, mur, W, ar, ky, mes) {
    const P = (mur || []).map(q => [+q[0], +q[1]]), n = P.length; if (n < 4 || !(W > 1) || !Array.isArray(Z)) return null;
    const A = P[0], B = P[n - 1], dx = B[0] - A[0]; if (Math.abs(dx) < 5) return null; const sol = x => A[1] + (B[1] - A[1]) * (x - A[0]) / dx, hp = i => Math.max(0, sol(P[i][0]) - P[i][1]), kx = W / Math.abs(dx), k0 = ky > 0 ? ky : kx / (ar > 0 ? ar : 4 / 3);
    const vm = {}; (mes || []).forEach(m => { if (+m.v > 0) (m.i || []).forEach(i => { if (P[i]) vm[i] = +m.v; }); });
    const KM = Object.keys(vm).filter(i => hp(+i) > 3).map(i => [P[i][0], vm[i] / hp(+i)]), kv = x => KM.length ? KM.reduce((a, b) => Math.abs(b[0] - x) < Math.abs(a[0] - x) ? b : a)[1] : k0, r2 = v => Math.round(v * 100) / 100, h = i => vm[i] ? r2(vm[i]) : Math.round(hp(i) * kv(P[i][0]) * 20) / 20;
    const R = Z.filter(z => z && +z.x1 > +z.x0 && Array.isArray(z.i) && P[z.i[0]] && P[z.i[1]]).sort((a, b) => a.x0 - b.x0); if (!R.length) return null;
    const lib = R.filter(z => !(+z.v > 0)), sv = R.reduce((t, z) => t + (+z.v > 0 ? +z.v : 0), 0), sk = lib.reduce((t, z) => t + (+z.k || 0.01), 0), reste = Math.max(W - sv, 0.3 * lib.length), w = R.map(z => +z.v > 0 ? +z.v : reste * (+z.k || 0.01) / sk), f = W / w.reduce((t, v) => t + v, 0);
    let a = 0; const S = [], X = [];
    R.forEach((z, j) => { const b = j === R.length - 1 ? W : a + w[j] * f, [i, l] = z.i, o = { t: z.t === 'pig' || z.t === 'luc' || z.t === 'pente' ? z.t : 'fac', a: r2(a), b: r2(b) }, un = vm[i] || vm[l], hl = vm[i] || !un ? h(i) : r2(un), hr = vm[l] || !un ? h(l) : r2(un); X.push([+z.x0, +z.x1, o.a, o.b]);
      if (o.t === 'pig' || o.t === 'luc') { let c = -1; for (let q = Math.min(i, l) + 1; q < Math.max(i, l); q++) if (c < 0 || h(q) > h(c)) c = q; if (c < 0 || h(c) < Math.max(hl, hr) + 0.1) { o.t = 'fac'; o.h = r2((hl + hr) / 2); if (un) o.me = 1; }
        else { const t = (P[c][0] - z.x0) / (z.x1 - z.x0); const an = !vm[c] && +z.ang >= 5 && +z.ang <= 75; Object.assign(o, { hl, hr, pk: an ? r2((hl + hr) / 2 + (b - a) / 2 * Math.tan(+z.ang * Math.PI / 180)) : h(c), xk: r2(a + (b - a) * Math.max(0.05, Math.min(0.95, t))) }); if (un) o.me = 1; if (vm[c] || an) o.mp = 1; if (o.t === 'luc' && z.toit) o.toit = 1; } }
      else if (o.t === 'pente' && Math.abs((vm[i] ? hl : h(i)) - (vm[l] ? hr : h(l))) >= 0.1) { Object.assign(o, { hl: h(i), hr: h(l) }); if (vm[i] && vm[l]) o.me = 1; }
      else { o.t = 'fac'; o.h = r2(vm[i] && vm[l] || !un ? (h(i) + h(l)) / 2 : un); if (un) o.me = 1; }
      S.push(o); a = b; });
    return { S, X, som: R.length > 1 && !lib.length ? r2(sv) : 0 };
  }
  // hauteur d'égout d'un morceau (le bas de sa pente) et son sommet
  const secHe = q => q.t === 'fac' || q.t === 'croupe' ? q.h : q.t === 'pente' ? Math.min(q.hl, q.hr) : q.hl === q.hr ? q.hl : Math.abs(q.hl - q.hr) < 0.5 ? Math.round((q.hl + q.hr) * 10) / 20 : Math.min(q.hl, q.hr), secHf = q => q.t === 'fac' ? null : q.t === 'pente' ? Math.max(q.hl, q.hr) : q.pk;
  // PARTIES DE FAÇADE : vues[vk].parts = [{ w, t: 'fac' | 'pig', mat, pid }] de gauche à droite (la dernière prend le reste de la largeur).
  //   Une partie « pignon » = un PIGNON EN FAÇADE (objet fronton) piloté par la partie : même place, même largeur, même pente que le toit.
  function partsOf(V, W) { const P = (V && V.parts) || []; if (P.length < 2) return [{ w: W, t: P[0] && P[0].t === 'pig' ? 'pig' : 'fac', mat: P[0] && P[0].mat, pid: P[0] && P[0].pid }]; let s = 0;
    return P.map((p, i) => { const w = i === P.length - 1 ? Math.max(0.3, W - s) : Math.max(0.3, Math.min(W - s - 0.3 * (P.length - 1 - i), +p.w || 1)); s += w; return { w: Math.round(w * 100) / 100, t: p.t === 'pig' ? 'pig' : 'fac', mat: p.mat, pid: p.pid }; }); }
  function partsSync(G0, vk) { const M = G0.maison, B = boxesOf(M, (G0.vol || {}).annexes), R = roofFn(M), pn = R.pan(vk), F = roofFrame(B, vk), V = G0.vues[vk] || {}, OB = G0.objets || (G0.objets = []), r = v => Math.round(v * 100) / 100;
    const P = partsOf(V, F.W), mf = (V.mat || {}).t || 'enduit', want = new Map(); let u = F.u0;
    if (V.parts && V.parts.length) P.forEach((p, i) => { if (p.t === 'pig' && pn) { const src = V.parts[i] || V.parts[0]; if (!src.pid) src.pid = 'pp' + Date.now().toString(36) + i; want.set(src.pid, { u, L: p.w, mat: p.mat || mf }); } u += p.w; });
    for (let i = OB.length - 1; i >= 0; i--) { const o = OB[i]; if (o.type !== 'fronton' || !o.pid || (o.face || 'avant') !== vk) continue; const w = want.get(o.pid); if (!w) { objSplice(OB, i); continue; }
      if (Math.abs((+o.L || 0) - w.L) > 0.005 && !o.hfm) o.hf2 = r(Math.min(R.Hf, R.heF(vk) + w.L / 2 * pn.tan)); o.u = r(w.u); o.L = r(w.L); o.mat = w.mat; o.bas = w.mat !== mf; want.delete(o.pid); }
    want.forEach((w, pid) => OB.push({ type: 'fronton', face: vk, pid, u: r(w.u), L: r(w.L), hf2: r(Math.min(R.Hf, R.heF(vk) + w.L / 2 * pn.tan)), mat: w.mat, bas: w.mat !== mf })); }
  function partsSyncAll(G0) { if (G0 && G0.maison && G0.vues) PG_VIEWS.forEach(([vk]) => { if (G0.vues[vk]) partsSync(G0, vk); }); }
  // ---- OBJET POSÉ DEVANT UNE MENUISERIE : o.mp = { i, ref (la menuiserie), dg, dd (ce qui dépasse à gauche / à droite, m), dh (écart en hauteur : marquise, renfoncement) }
  //   b = la baie { u0, u1, s (seuil), t (haut), depuis le niveau 0 } ; hg(u) = soubassement à cet endroit (hg.Hs : le général). Partagé par la pose, la carte et le dessin.
  const MP_D = { balcon: [0.5, 0.5], palier: [0.25, 0.25], escalier: [0, 0], marquise: [0.3, 0.3, 0.3], auvent: [0.4, 0.4, 0.25], renf: [0.3, 0.3, 0.2], barriere: [0, 0] };
  const mpR = v => Math.round(v * 1000) / 1000, mpSide = o => o.type === 'escalier' && (o.dir || 'mur') !== 'mur', mpC = o => (+o.u || 0) + (mpSide(o) ? objRun(o) : objLen(o)) / 2;
  function mpApply(o, b, hg) {
    const q = o.mp, w = b.u1 - b.u0, Hs = hg.Hs || 0; if (!q) return o; if (+q.dg > b.u0) q.dg = mpR(b.u0);
    if (mpSide(o)) { for (let k = 0; k < 2; k++) { o.z = mpR(Math.max(0.1, b.s + hg(mpC(o)))); o.u = mpR(o.dir === 'droite' ? b.u0 - objRun(o) : b.u1); } return o; }   // le long du mur : arrive au bord de la porte
    const dg = +q.dg || 0, dd = +q.dd || 0; o.u = mpR(Math.max(0, b.u0 - dg)); o.L = mpR(Math.max(0.3, b.u1 + dd - o.u)); const h = hg(mpC(o));
    if (o.type === 'balcon' || o.type === 'palier' || o.type === 'escalier') o.z = mpR(Math.max(o.type === 'escalier' ? 0.1 : 0.04, b.s + h));
    else if (o.type === 'barriere') o.z0 = mpR(Math.max(0, b.s + h));
    else if (o.type === 'renf') { o.z0 = mpR(Math.max(0, b.s + h)); o.h = mpR(Math.max(0.3, b.t - b.s + (+q.dh || 0))); }
    else o.z0 = mpR(Math.max(0, b.t + Hs + (+q.dh || 0)));   // marquise, auvent : au-dessus de la porte
    return o; }
  // relit un objet bougé / étiré à la main : ses débords changent ; il se détache s'il n'est plus au seuil, ou plus du tout devant la menuiserie
  function mpRead(o, b, hg) {
    const q = o.mp; if (!q) return o; const u = +o.u || 0, L = objLen(o), Hs = hg.Hs || 0, h = hg(mpC(o)), off = (a, z) => Math.abs((+a || 0) - z) > 0.021;
    if (mpSide(o)) { if (off(o.dir === 'droite' ? u + objRun(o) : u, o.dir === 'droite' ? b.u0 : b.u1) || off(o.z, Math.max(0.1, b.s + h))) delete o.mp; return o; }
    if (u > b.u1 - 0.05 || u + L < b.u0 + 0.05) { delete o.mp; return o; }
    if (o.type === 'balcon' || o.type === 'palier' || o.type === 'escalier') { if (off(o.z, Math.max(o.type === 'escalier' ? 0.1 : 0.04, b.s + h))) { delete o.mp; return o; } }
    else if (o.type === 'barriere') { if (off(o.z0, Math.max(0, b.s + h))) { delete o.mp; return o; } }
    else if (o.type === 'renf') { if (off(o.z0, Math.max(0, b.s + h))) { delete o.mp; return o; } q.dh = mpR((+o.h || 0) - (b.t - b.s)); }
    else q.dh = mpR((+o.z0 || 0) - b.t - Hs);
    q.dg = mpR(b.u0 - u); q.dd = mpR(u + L - b.u1); return o; }
  // attache un objet à une menuiserie : il garde sa largeur s'il est déjà devant, sinon débords habituels de ce type d'objet
  function mpLier(o, b, hg) {
    const D = MP_D[o.type]; if (!D || !b) return o; const u = +o.u || 0, L = objLen(o), w = b.u1 - b.u0, dev = !mpSide(o) && u < b.u0 + 0.05 && u + L > b.u1 - 0.05, sp = o.type === 'escalier' && !dev ? Math.max(0, (0.9 - w) / 2) : 0;
    o.mp = { i: b.i, ref: b.ref, dg: mpR(dev ? Math.max(0, b.u0 - u) : D[0] + sp), dd: mpR(dev ? Math.max(0, u + L - b.u1) : D[1] + sp) }; if (D[2]) o.mp.dh = D[2]; if (o.type === 'escalier') o.land = 'non'; if (o.type === 'barriere') { o.on = 'non'; o.floatOk = 1; }
    return mpApply(o, b, hg); }
  // nouvel objet posé en touchant une menuiserie b (ou, pour un escalier, un palier / balcon l déjà posé). Wf : largeur de la façade
  function mpNew(type, M, vk, b, hg, OB, l, Wf) {
    if (!MP_D[type]) return null; const o = objNew(type, M, vk, 0), Hs = hg.Hs || 0;
    if (type === 'escalier') { if (!l && b) l = (OB || []).find(q => (q.type === 'palier' || q.type === 'balcon') && (q.face || 'avant') === vk && (+q.u || 0) < (b.u0 + b.u1) / 2 && (+q.u || 0) + objLen(q) > (b.u0 + b.u1) / 2 && Math.abs((+q.z || 0) - (b.s + hg((b.u0 + b.u1) / 2))) < 0.3);   // un palier est déjà devant la porte : l'escalier arrive dessus
      const z = l ? +l.z || 0 : b.s + hg((b.u0 + b.u1) / 2), a = l ? +l.u || 0 : b.u0, c = l ? a + objLen(l) : b.u1; o.gc = z > 0.6; o.off = 0;
      if (z > 1.4) o.dir = a >= (Wf || 0) - c ? 'droite' : 'gauche';   // haut : le long du mur, du côté où il y a le plus de place
      if (l) { o.land = OB.indexOf(l); o.u = mpR(Math.max(0, (a + c) / 2 - objLen(o) / 2)); return stairOnto(o, l); } }
    if (!b) return null; if (type === 'palier') o.gc = b.s + hg((b.u0 + b.u1) / 2) > 0.6; if (type === 'barriere') o.off = 0;
    o.u = -99; return mpLier(o, b, hg); }
  function stairsFollow(OB) { (OB || []).forEach(o => { if (o.type !== 'escalier' || o.land === '' || o.land == null || o.land === 'non' || !isFinite(+o.land)) return; const q = OB[+o.land]; if (q && q !== o && (q.type === 'palier' || q.type === 'balcon')) stairOnto(o, q); }); }
  // TABLETTE : un escalier et un balcon / palier de la même façade, pas encore reliés -> on propose d'en faire un seul objet (la paire la plus proche)
  function lierPaire(OB) { let best = null; (OB || []).forEach(s => { if (s.type !== 'escalier') return; const l = s.land !== '' && s.land != null && isFinite(+s.land) ? OB[+s.land] : null; if (l && l !== s) return;
      OB.forEach(q => { if (!/^(balcon|palier)$/.test(q.type) || (q.face || 'avant') !== (s.face || 'avant') || s.lkNo && q.lkNo) return; const d = Math.abs(mpC(s) - (+q.u || 0) - objLen(q) / 2); if (!best || d < best.d) best = { s, q, d }; }); }); return best; }
  // les relie : l'escalier prend la hauteur du balcon, se pose contre lui (du côté où il était déjà ; en face si c'est bas) et leurs garde-corps se suivent
  function lierEsc(s, q, OB) { const z = +q.z || 0, side = (s.dir || 'mur') !== 'mur'; delete s.mp; delete s.lkNo; delete q.lkNo; s.land = OB.indexOf(q); if (Math.abs(z - (+s.z || 0)) > 0.05) delete s.run; if (side || z > 1.4) s.dir = mpC(s) <= (+q.u || 0) + objLen(q) / 2 ? 'droite' : 'gauche';
    s.z = z; if (s.gc || q.gc || z > 0.6) { s.gc = q.gc = true; if (q.gch == null || q.gch === '') q.gch = 1; s.gch = q.gch; s.gcT = q.gcT || 'barreaux'; } s.gcAsked = true; return stairOnto(s, q); }
  // escalier qui arrive sur un palier / balcon dont les garde-corps ne sont pas encore reliés (même hauteur) -> question
  function gcPending(OB, B) { for (const s of OB) { if (s.type !== 'escalier' || s.gcAsked) continue; const l = objLanding(s, OB, B); if (!l) continue;
    const hs = s.gch == null || s.gch === '' ? 0.9 : +s.gch, hl = l.gch == null || l.gch === '' ? 1 : +l.gch; if (!(s.gc && l.gc && Math.abs(hs - hl) < 0.01)) return { s, l }; } return null; }
  // PIÈCES d'un objet, en plan (m) + hauteurs depuis le SOL : partagées par les 4 élévations ET la 3D (cohérence).
  //   box  : { x, y, w, d, z0, z1, role }  role = dalle | massif | gc (garde-corps, ajouré) | pierre | lib
  //   rail : { a:[x,y,z], b:[x,y,z], role:'gcs' }  main courante inclinée d'escalier
  //   esc  : { x, y, w, d, up, n, z, role:'esc' }   escalier massif (n marches jusqu'à z)
  function objParts(o, B, all, M) {
    if (ROOF_O[o.type]) return roofParts(o, B, M, all);
    if (FAC_O[o.type]) return facParts(o, B, M);
    const R = objRect(o, B), P = [], f = o.face || 'avant', r3 = v => Math.round(v * 1000) / 1000;
    const out = { avant: 'y-', arriere: 'y+', 'pignon-g': 'x-', 'pignon-d': 'x+' }[f];
    if (o.type === 'balcon' || o.type === 'palier') {
      const z = Math.max(0.05, +o.z || 0), ep = Math.max(0.05, +o.ep || 0.18), plein = o.type === 'palier' && o.plein !== false;
      P.push(Object.assign({ z0: plein ? 0 : Math.max(0, z - ep), z1: z, role: plein ? 'massif' : 'dalle' }, R));
      if (o.gc) { const t = 0.04, h = Math.max(0.3, o.gch == null ? 1 : +o.gch), z0 = z, z1 = z + h;
        // côtés libres (pas le mur ; pas le côté où arrive un escalier)
        const esc = (all || []).filter(q => q !== o && q.type === 'escalier' && objLanding(q, all, B) === o).map(q => objRect(q, B));   // seulement les escaliers qui ARRIVENT ici
        const touch = (sx, sy, sw, sd) => esc.some(e => e.x < sx + sw + 0.12 && e.x + e.w > sx - 0.12 && e.y < sy + sd + 0.12 && e.y + e.d > sy - 0.12);
        const sides = { 'y-': [R.x, R.y, R.w, t], 'y+': [R.x, R.y + R.d - t, R.w, t], 'x-': [R.x, R.y, t, R.d], 'x+': [R.x + R.w - t, R.y, t, R.d] }, wall = { 'y-': 'y+', 'y+': 'y-', 'x-': 'x+', 'x+': 'x-' }[out];
        // côté touché par un escalier : garde-corps OUVERT seulement sur la largeur de l'escalier (le reste du côté garde son garde-corps)
        Object.keys(sides).forEach(k => { if (k === wall) return; const [x, y, w, d] = sides[k], hz = k[0] === 'y'; let iv = [[hz ? x : y, hz ? x + w : y + d]];
          esc.forEach(e => { if (!(e.x < x + w + 0.12 && e.x + e.w > x - 0.12 && e.y < y + d + 0.12 && e.y + e.d > y - 0.12)) return; const a = hz ? e.x : e.y, b = hz ? e.x + e.w : e.y + e.d;
            iv = [].concat(...iv.map(([p, q]) => b <= p || a >= q ? [[p, q]] : [[p, a], [b, q]].filter(sg => sg[1] - sg[0] > 0.05))); });
          iv.forEach(([p, q]) => P.push(hz ? { x: r3(p), y, w: r3(q - p), d, z0, z1, role: 'gc', st: o.gcT || 'barreaux' } : { x, y: r3(p), w, d: r3(q - p), z0, z1, role: 'gc', st: o.gcT || 'barreaux' })); });
      }
    } else if (o.type === 'escalier') {
      const z = Math.max(0.1, +o.z || 0), n = Math.max(1, Math.round(z / 0.175));
      const ld = objLanding(o, all, B), lep = ld && !(ld.type === 'palier' && ld.plein !== false) ? Math.max(0.05, +ld.ep || 0.18) : null;
      P.push(Object.assign({ role: 'esc', n, z, z0: 0, z1: z, plein: o.plein !== false, lep }, R));   // lep : épaisseur de la dalle où il arrive (limon raccordé)   // plein = maçonné ; sinon marches + limons (dessous libre)
      if (o.gc) { const ax = R.up[0] === 'x', neg = R.up[1] === '-', h = o.gch == null || o.gch === '' ? 0.9 : Math.max(0.3, +o.gch), i = 0.03;
        [i, (ax ? R.d : R.w) - i].forEach(l => { const a = ax ? [neg ? R.x + R.w : R.x, R.y + l] : [R.x + l, neg ? R.y + R.d : R.y], b = ax ? [neg ? R.x : R.x + R.w, R.y + l] : [R.x + l, neg ? R.y : R.y + R.d];
          P.push({ a: [r3(a[0]), r3(a[1]), h], b: [r3(b[0]), r3(b[1]), r3(z + h)], role: 'gcs', st: o.gcT || 'rampe', gh: h }); });
      }
    } else if (o.type === 'pierre') P.push(Object.assign({ z0: Math.max(0, +o.z0 || 0), z1: Math.max(0, +o.z0 || 0) + Math.max(0.05, +o.h || 0.6), role: 'pierre', motif: o.motif || 'zone' }, o.motif === 'genoise' ? { rangs: Math.max(1, Math.min(4, Math.round(+o.rangs || 2))) } : {}, o.motif === 'colomb' ? { mem: colombMembers(o) } : {}, o.motif === 'colomb' && (o.lb > 0 || o.sens) ? { lb: o.sens === 'v' ? objLen(o) : o.sens === 'h' ? Math.max(0.05, +o.h || 0.15) : Math.max(0.05, +o.lb) } : {}, o.sens === 'h' && /^ch[gd]$/.test(o.motif) ? { sens: 'h' } : {}, +o.tnt > 0 ? { tnt: +o.tnt } : {}, o.mat ? { mat: o.mat } : {}, o.harpe ? { harpe: 1 } : {}, o.neuf ? { neuf: 1 } : o.apr === 'cache' ? { cache: 1 } : {}, R));
    else if (o.type === 'barriere') P.push(Object.assign({ z0: Math.max(0, +o.z0 || 0), z1: Math.max(0, +o.z0 || 0) + Math.max(0.2, +o.h || 1), role: 'bar', st: o.st || 'barreaux' }, R));
    else if (o.type === 'renf') P.push(Object.assign({ z0: Math.max(0, +o.z0 || 0), z1: Math.max(0, +o.z0 || 0) + Math.max(0.3, +o.h || 2.3), role: 'renf', ite: !!o.ite }, R));   // creux dans le mur (pas de volume)
    else if (o.type === 'descente') { const g = dpTop(o, M); P.push(Object.assign({ z0: 0, z1: 0, zn1: g.zt, role: 'dp', deb: g.deb, drop: g.drop }, R)); }   // zn1 : haut depuis le NIVEAU 0 (gouttière)
    else P.push(Object.assign({ z0: Math.max(0, +o.z0 || 0), z1: Math.max(0, +o.z0 || 0) + Math.max(0.05, +o.h || 0.8), role: 'lib', obj: o.obj || '', apres: !!o.apres }, R));
    P.forEach(q => { q.face = f; q.out = out; q.type = o.type; });
    return P;
  }
  // DESCENTE D'EAUX PLUVIALES : du sol jusqu'à la gouttière (bas de la bande de gouttière = égout He, depuis le niveau 0) ;
  //   col de cygne jusqu'au bord du débord de toit (deb) quand la façade porte un pan (gouttière) ; drop = ce que descend la pente sur le débord
  // débord de toit d'UNE façade : M.Ds[face] s'il est renseigné (2 pans / monopente), sinon le débord commun M.D
  function dOf(M, face) { const v = (M.Ds || {})[face], t = M.toit || '2pans'; return (t === '2pans' || t === '1pan') && v !== '' && v != null && isFinite(+v) ? Math.max(0, +v) : Math.max(0, +M.D || 0); }
  function dpTop(o, M) { M = M || {}; let pn = null; try { pn = roofFn(M).pan(o.face || 'avant'); } catch (e) { pn = null; }
    const auto = Math.max(1, heOf(M, o.face || 'avant')), zt = o.zt === '' || o.zt == null || !isFinite(+o.zt) || +o.zt <= 0 ? auto : +o.zt, D = dOf(M, o.face || 'avant');
    return { zt, deb: pn && D > 0.05 ? D : 0, drop: pn && D > 0.05 ? pn.tan * D : 0, auto }; }
  // ---- OBJETS DE TOITURE (sur le corps principal) : velux, cheminée, lucarne (chien assis), pignon en façade (façade divisée) ----
  //   positions : u le long de la façade (comme les autres objets), s = recul depuis le mur vers l'intérieur (velux : le long de la pente)
  const LUC_F = [['chien', 'Chien assis'], ['trapeze', 'Trapèze (toit presque plat)'], ['fronton', 'À fronton (maçonnée)'], ['passante', 'Passante (coupe l’égout)'], ['gerbiere', 'Gerbière (porte de grenier)'], ['mur', 'Petit pignon (le mur monte)'], ['rampe', 'Mur qui monte (toit presque plat)'], ['bas', 'Toit qui descend plus bas']];
  const lucNu = o => o.forme === 'mur' || o.forme === 'rampe' || o.forme === 'bas', lucHd = o => Math.max(lucNu(o) ? 0.05 : 0.4, +o.hd || 1.2), lucPt = o => Math.max(o.forme === 'mur' ? 3 : 10, Math.min(70, +o.pente || 45)), lucMur = o => o.type === 'lucarne' && (o.forme === 'passante' || o.forme === 'gerbiere' || lucNu(o));   // lucMur : sa façade est dans le plan du mur
  const LUC_D = { chien: { L: 1.3, hd: 1.2, s: 0.4 }, trapeze: { L: 3.6, Lh: 2.7, hd: 1.35, s: 0.8, pente: 5, nf: 2, fc: 'col', fl: 1, fh: 1, mat: 'ardoise' }, fronton: { L: 1.3, hd: 1.3, s: 0.3 }, passante: { L: 1.2, hd: 1.3, hb: 0.6 }, gerbiere: { L: 1.4, hd: 2, hb: 1 }, mur: { L: 2.4, hd: 0.6, pente: 40, s: 0 }, rampe: { L: 2.4, hd: 0.8, s: 0 }, bas: { L: 2, hd: 0.6, s: 0 } };
  // CHIEN ASSIS TRAPÈZE : plus étroit en haut (Lh) qu'en bas (L), toit presque plat. Lh = L : un simple rectangle.
  const lucLh = o => { const L = Math.max(0.2, +o.L || 1.3); return Math.max(0.3, Math.min(L, +o.Lh || L * 0.75)); };
  // MENUISERIES d'un chien assis : combien (nf), leur taille (fl, fh), collées ou espacées (fc), volets (fv). `null` = une seule, à la taille du chien assis (comme avant)
  function lucFens(o) {
    if (o.nf == null || o.nf === '' || lucNu(o) || o.forme === 'gerbiere') return null; const n = Math.max(0, Math.min(6, Math.round(+o.nf) || 0)); if (!n) return [];
    const L = Math.max(0.2, +o.L || 1.3), hd = lucHd(o), Lt = o.forme === 'trapeze' ? lucLh(o) : L, col = (o.fc || (o.forme === 'trapeze' ? 'col' : 'esp')) === 'col', bord = o.forme === 'trapeze' ? 0.2 : 0.1;
    const h = Math.max(0.2, Math.min(hd - 0.2, +o.fh || hd - 0.3)), y = Math.max(0.08, Math.min(0.12, (hd - h) / 2)), dispo = L - (L - Lt) * (y + h) / hd - 2 * bord, g0 = 0.06, w = Math.max(0.2, Math.min((dispo - g0 * (n - 1)) / n, +o.fl || 0.8)), g = col ? g0 : Math.max(g0, (dispo - n * w) / (n + 1)), T = n * w + g * (n - 1);
    return Array.from({ length: n }, (_, i) => ({ u: -T / 2 + i * (w + g), w, y, h, cote: g / 2, bout: (dispo - T) / 2 }));
  }
  const ROOF_O = { velux: 1, cheminee: 1, lucarne: 1, fronton: 1, solaire: 1 };
  // CODE COULEUR : une couleur par sorte d'objet, la MÊME partout (carte, bouton ＋, cadre sur le plan de façade, croquis vu de dessus)
  //   façade = tons chauds (balcon, palier, escalier) · toiture = rouges / terre cuite · fenêtres de toit = bleu ciel · clôtures = gris · décor = sable / violet
  // CONTOUR D'UNE MENUISERIE (modénature) — deux réglages séparés :
  //   m.enc  = ce qui EXISTE déjà (④ Objets, plan AVANT) ; m.encP = ce que les travaux ajoutent ou refont (⑤ Finitions, plan APRÈS) ;
  //   { t : enduit | pierre | brique, l : largeur (m), s : côtés parmi 'gdhb' (gauche, droite, haut, bas), c : teinte 1 | 2 (encP) } ; objet vide = volontairement sans contour.
  //   Sans m.enc : l'encadrement de toute la façade (VO.enc). Anciens plans : m.enc.av / ap / tA / b (un seul réglage) — encAv et encAp les relisent.
  //   Après travaux, l'isolant ou l'enduit (fin) cache ce qui existait ; encP se voit toujours. Rend { t, l, lh (linteau) en mm, s, c, n : ajouté par les travaux, o : bas ouvert } ou null.
  const ENC_L = { brique: 220, pierre: 180, enduit: 150 };
  const encS = e => e.s != null ? String(e.s) : e.b === false ? 'gdh' : 'gdhb';
  const encAv = m => { const e = m && m.enc; return e && e.t && (e.av === undefined || e.av) ? e : null; };
  const encAp = m => { const p = m && m.encP, e = m && m.enc; return p ? (p.t ? p : null) : e && e.t && e.ap ? Object.assign({ t: e.tA || e.t, l: e.l, s: encS(e), c: e.c }) : null; };
  const encBas = m => !m || m.type === 'fenetre' || m.type === 'oeil' || m.type === 'pf' && +m.all > 0.15;   // le bas se choisit sous une fenêtre (ou une porte-fenêtre d'étage), jamais sous une porte
  function encDe(VO, m, ap, fin) { const mk = (e, n) => { const l = Math.max(30, Math.min(600, Math.round((+e.l || 0.15) * 1000))), s = m.type === 'oeil' ? 'gdhb' : [...'gdhb'].filter(c => encS(e).includes(c) && (c !== 'b' || (e.s != null ? encBas(m) : m.type === 'fenetre'))).join(''); return s ? { t: e.t, l, lh: l, s, c: n && +e.c === 2 ? 2 : 1, n } : null; };
    const P = ap ? encAp(m) : null; if (P) return mk(P, 1); if (ap && fin) return null; if (m && m.enc) { const A = encAv(m); return A ? mk(A, 0) : null; }
    const t = VO && VO.enc; return t ? { t, l: ENC_L[t] || 150, lh: t === 'enduit' ? 160 : 220, s: 'gdh', c: 1, n: 0, o: 1 } : null; }
  // APRÈS TRAVAUX, une modénature qui touche le bord du mur va jusqu'à l'angle FINI (isolant de la façade voisine) : une chaîne d'angle se décale, le reste s'allonge ;
  //   elle avance aussi de l'épaisseur de sa propre façade. L'isolant ne part qu'à la hauteur zb (rail, ou haut du soubassement non isolé) : en dessous, ce qui existait reste sur le mur, ce qui est neuf s'arrête.
  //   q, b (corps principal), ep(façade), zb en mm -> liste de morceaux. Même règle en 3D (bordFini, vue3d.html)
  function bordFini(q, b, ep, zb) { const e = ep(q.face); if (!(e > 0) || q.motif === 'colomb' || q.z1 <= zb + 50) return [q]; const av = q.face === 'avant' || q.face === 'arriere', [p, l, o, B, L] = av ? ['x', 'w', 'y', b.x, b.w] : ['y', 'd', 'x', b.y, b.d], e0 = ep(av ? 'pignon-g' : 'avant'), e1 = ep(av ? 'pignon-d' : 'arriere'), r = Object.assign({}, q), a = q[p] <= B + 30, c = q[p] + q[l] >= B + L - 30;
    if (/^ch[gd]$/.test(q.motif) && q.sens !== 'h') { if (a) r[p] -= e0; else if (c) r[p] += e1; } else { if (a) { r[p] -= e0; r[l] += e0; } if (c) r[l] += e1; }
    r[o] += q.face === 'avant' || q.face === 'pignon-g' ? -e : e; if (q.z0 >= zb) return [r]; r.z0 = zb; return q.neuf || zb - q.z0 < 50 ? [r] : [Object.assign({}, q, { z1: zb }), r]; }
  // MODÉNATURE visible ? neuf = ajoutée par les travaux (plan après seulement) ; cache = existante, cachée après travaux
  const modVu = (q, ap) => ap ? !q.cache : !q.neuf;
  // écrit le contour existant (ap = false) ou d'après travaux (ap = true) d'une menuiserie ; e = null : retiré. Un ancien réglage unique est séparé en deux au passage.
  function encPut(m, ap, e, VO) { const A = encAv(m), P = encAp(m), vieux = m.enc && m.enc.t && m.enc.ap, cp = x => ({ t: x.t, l: +x.l || 0.15, s: encS(x) }), a = ap ? A : e, q = ap ? e : P;
    if (!ap || vieux) { if (a) m.enc = Object.assign(cp(a), { av: 1, ap: 0 }); else if (VO && VO.enc) m.enc = {}; else delete m.enc; }
    if (q) m.encP = Object.assign(cp(q), { c: +q.c === 2 ? 2 : 1 }); else if (ap) delete m.encP; }
  const FAC_ELT = { genoise: 1, corniche: 1, chaines: 1, colomb: 1 };   // boutons ＋ de ④ qui posent un motif de pierre sur toute la façade
  const OBJ_COL = { balcon: '#EDA020', palier: '#b08850', escalier: '#e07b39', pierre: '#d8c9a8', lib: '#b07cff', barriere: '#9aa3b5', velux: '#5ec8ff', solaire: '#3a6fd8', cheminee: '#c0533a', lucarne: '#e0b25a', fronton: '#ff8a5c', descente: '#7d8fa3', marquise: '#7fd6c2', auvent: '#d98b5f', bow: '#5fa8ff', porteaf: '#c9a0ff', trifen: '#4fd1e0', lambreq: '#b8875a', renf: '#e58ab5' };
  const MATS = [['enduit', 'Enduit'], ['pierre', 'Pierre'], ['meuliere', 'Meulière'], ['granit', 'Granit'], ['brique', 'Brique'], ['bardage', 'Bardage bois'], ['beton', 'Béton / parpaing'], ['prefa', 'Panneaux préfabriqués'], ['ardoise', 'Ardoise / zinc']];
  const MAT_COLS = { enduit: [['#e9dcc0', 'Sable'], ['#f1ede2', 'Blanc cassé'], ['#c9c5bc', 'Gris clair'], ['#d9b98c', 'Ocre'], ['#e3c3ae', 'Rosé']], pierre: [['#d9c9a3', 'Blonde'], ['#8d8a84', 'Grise'], ['#a0523d', 'Rouge']], meuliere: [['#b88d58', 'Meulière']], granit: [['#8f8c86', 'Gris'], ['#b3a294', 'Rosé']],
    brique: [['#b2593d', 'Rouge'], ['#8c4632', 'Brune'], ['#cfa57a', 'Jaune']], bardage: [['#9a7550', 'Bois naturel'], ['#6b4a33', 'Bois foncé'], ['#9b9a95', 'Gris vieilli']], beton: [['#a9a7a1', 'Gris']], prefa: [['#cfc8ba', 'Beige'], ['#b9b7b2', 'Gris']] };   // tablette : couleurs courantes à toucher, par matériau
  const ENCS = [['', 'Aucun'], ['pierre', 'Pierre (harpées)'], ['brique', 'Brique'], ['enduit', 'Enduit lisse (plate-bande)']];   // ENCADREMENTS des baies d'une façade
  // couverture du corps principal : z(x, y) en m depuis le niveau 0 (-Infinity hors de la maison) ; pan(face) = pente vue de cette façade (null : pas de pan)
  function roofFn(M) {
    const L = Math.max(0.5, +M.L || 0), P = Math.max(0.5, +M.P || 0), He = +M.He || 0, Hf = Math.max(He, +M.Hf || He), t = M.toit || '2pans', rx = M.faitage !== 'y', lo = t === '1pan' ? low1(M) : null, k4 = (Hf - He) / (Math.min(L, P) / 2);
    const RO = roofOpt(M), PR = t === '2pans' ? null : roofProf(t, rx ? P : L, He, Hf, RO), hc = t === 'demicroupe' ? roofCut(He, Hf, RO) : 0, sD = (Hf - He) / ((rx ? P : L) / 2);
    const z = (x, y) => { if (x < -1e-6 || y < -1e-6 || x > L + 1e-6 || y > P + 1e-6) return -Infinity;
      if (t === 'plat') return He;
      if (t === '2pans' && (RO.fx !== 0.5 || RO.dh)) { const C = rx ? P : L, c = rx ? y : x, f = RO.fx * C, h2 = He + RO.dh; return c <= f ? He + (Hf - He) * c / f : h2 + (Hf - h2) * (C - c) / (C - f); }
      if (PR) { const c = rx ? y : x, a = rx ? x : y, A = rx ? L : P; let zz = profZ(PR, c); if (t === 'demicroupe') zz = Math.min(zz, hc + sD * Math.min(a, A - a)); return zz; }
      if (t === '4pans') return Math.min(Hf, He + k4 * Math.min(x, L - x, y, P - y));
      if (t === '1pan') return He + (Hf - He) * (lo === 'avant' ? y / P : lo === 'arriere' ? (P - y) / P : lo === 'pignon-g' ? x / L : (L - x) / L);
      return He + (Hf - He) * (rx ? Math.min(y, P - y) / (P / 2) : Math.min(x, L - x) / (L / 2)); };
    const heF = f => RO.dh && f === (rx ? 'arriere' : 'pignon-d') ? He + RO.dh : He;
    const pan = f => { const av = f === 'avant' || f === 'arriere'; let run = 0;
      if (t === '2pans' || t === 'demicroupe' || t === 'mansarde') run = rx === av ? (av ? P : L) * (t === '2pans' ? (f === (av ? 'avant' : 'pignon-g') ? RO.fx : 1 - RO.fx) : 0.5) : 0; else if (t === '4pans') run = Math.min(L, P) / 2; else if (t === '1pan') run = f === lo ? (av ? P : L) : 0;
      const dz = Hf - heF(f); return run > 0 && dz > 0.05 ? { run, rise: dz, tan: dz / run, cos: run / Math.hypot(run, dz) } : null; };
    return { z, pan, L, P, He, Hf, t, heF };
  }
  // repère d'une façade : point (u, s) -> plan (x, y) ; u depuis le bord gauche vu de dehors, s vers l'intérieur
  function roofFrame(B, f) {
    const X = objExt(B), m = B.find(b => b.main) || B[0], L = m.w, P = m.d;
    const F = f === 'arriere' ? { o: [X.X1, P], a: [-1, 0], n: [0, -1], u0: X.X1 - L, W: L } : f === 'pignon-g' ? { o: [0, X.Y1], a: [0, -1], n: [1, 0], u0: X.Y1 - P, W: P } : f === 'pignon-d' ? { o: [L, X.Y0], a: [0, 1], n: [-1, 0], u0: -X.Y0, W: P } : { o: [X.X0, 0], a: [1, 0], n: [0, 1], u0: -X.X0, W: L };
    F.pt = (u, s) => [F.o[0] + F.a[0] * u + F.n[0] * s, F.o[1] + F.a[1] * u + F.n[1] * s]; return F;   // u0..u0+W : étendue du corps principal sur cette façade
  }
  // recul s (vers l'intérieur) où la couverture atteint la hauteur zt, en partant de s0 (sinon : là où elle est la plus haute)
  function roofReach(R, F, u, zt, s0) { let best = s0, bz = -Infinity; const lim = Math.max(R.L, R.P) + 0.01;
    for (let s = s0; s <= lim; s += 0.01) { const z = R.z(...F.pt(u, s)); if (!isFinite(z)) break; if (z >= zt) return s; if (z > bz) { bz = z; best = s; } } return best; }
  // BANDEAU : au plancher de l'étage (ou sous l'égout en plain-pied), 20 cm de haut, toute la largeur de la façade
  function bandeauAt(M, Wf, f) { const Hs = Math.max(0, +M.Hs || 0), He = heOf(M, f), et = Array.isArray(M.etages) ? M.etages.reduce((a, b) => a + (+b || 0), 0) : 0, z = et > 0 && He - et > 1.8 ? Hs + He - et - 0.1 : Hs + He - 0.4;
    return { u: 0, L: Math.round(Wf * 100) / 100, z0: Math.round(z * 100) / 100, h: 0.2 }; }
  function roofDefaults(o, M, B) {
    const R = roofFn(M), F = roofFrame(B, o.face || 'avant'), pn = R.pan(o.face || 'avant'), r = v => Math.round(v * 100) / 100, run = pn ? pn.run : 1;
    if (o.type === 'velux') Object.assign(o, { L: 0.78, h: 0.98, s: r(Math.max(0.3, Math.min(1.2, (run / (pn ? pn.cos : 1)) * 0.35))) });
    if (o.type === 'solaire') { const sl = run / (pn ? pn.cos : 1), ny = Math.max(1, Math.min(3, Math.floor((sl - 0.6) / 1.74))); Object.assign(o, { L: 3.42, h: r(ny * 1.74), s: r(Math.max(0.3, (sl - ny * 1.74) / 2)) }); }   // 3 × n panneaux 1,13 × 1,72 (portrait)
    if (o.type === 'cheminee') Object.assign(o, { L: 0.6, A: 0.5, s: r(Math.max(0.2, run - 0.6)), dep: 0.6, mat: 'brique' });
    if (o.type === 'lucarne') Object.assign(o, { L: 1.3, s: 0.4, hd: 1.2, pente: 45, mat: 'enduit', forme: 'chien' });
    if (o.type === 'fronton') { const L = 3; Object.assign(o, { L, hf2: r(pn ? Math.min(R.Hf, R.heF(o.face || 'avant') + L / 2 * pn.tan) : R.He + 1.2), mat: 'enduit', bas: false }); }
    o.u = r(Math.max(F.u0, Math.min(+o.u || 0, F.u0 + F.W - (+o.L || 1))));
    return o;
  }
  // SOUCHE DE CHEMINÉE SUR LE PIGNON (Bretagne…) : contre le mur pignon à gauche ('g') ou à droite ('d') de la face, à cheval sur le faîtage
  function chemPig(o, M, B, sd) { const R = roofFn(M), F = roofFrame(B, o.face || 'avant'), pn = R.pan(o.face || 'avant'), r = v => Math.round(v * 100) / 100;
    o.L = 0.5; o.A = 0.7; o.u = r(sd === 'd' ? F.u0 + F.W - o.L : F.u0); if (pn) o.s = r(Math.max(0, pn.run - o.A / 2)); o.dep = Math.max(+o.dep || 0, 0.6); return o; }
  // FACES 3D d'un objet de toiture : [{ role:'p3', pts:[[x,y,z]…] (m ; z depuis le NIVEAU 0), mat }] — partagées par les élévations ET la 3D
  function roofParts(o, B, M, OB) {
    if (!M) return []; const R = roofFn(M), f = o.face || 'avant', F = roofFrame(B, f), pn = R.pan(f), r3 = v => Math.round(v * 1000) / 1000;
    const L = Math.max(0.2, +o.L || 0.8), u0 = +o.u || 0, u1 = u0 + L, uc = (u0 + u1) / 2, out = [];
    const P3 = (u, s, z) => { const p = F.pt(u, s); return [r3(p[0]), r3(p[1]), r3(z)]; }, zr = (u, s) => R.z(...F.pt(u, s)), face = (pts, mat, x) => out.push(Object.assign({ role: 'p3', pts, mat }, x || {}));
    const boxF = (a0, a1, s0, s1, z0, z1, mat) => { const c = [[a0, s0], [a1, s0], [a1, s1], [a0, s1]];
      face(c.map(([u, s]) => P3(u, s, z1)), mat); face(c.map(([u, s]) => P3(u, s, z0)), mat);
      for (let i = 0; i < 4; i++) { const p = c[i], q = c[(i + 1) % 4]; face([P3(p[0], p[1], z0), P3(q[0], q[1], z0), P3(q[0], q[1], z1), P3(p[0], p[1], z1)], mat); } };
    if (o.type === 'velux') { if (!pn) return [];
      const s0 = Math.max(0, +o.s || 0) * pn.cos, s1 = (Math.max(0, +o.s || 0) + Math.max(0.3, +o.h || 0.98)) * pn.cos, e = 0.06, up = 0.04;
      const q = (a, b, c, d, dz, mat) => face([[a, c], [b, c], [b, d], [a, d]].map(([u, s]) => P3(u, s, zr(u, s) + dz)), mat);
      q(u0, u1, s0, s1, up, 'cadre'); q(u0 + e, u1 - e, s0 + e * pn.cos, s1 - e * pn.cos, up + 0.01, 'verre');
    } else if (o.type === 'solaire') { if (!pn) return [];   // PANNEAUX SOLAIRES : posés à plat sur la pente, une face par panneau (le quadrillage se voit)
      const S0 = Math.max(0, +o.s || 0), H = Math.max(0.5, +o.h || 1.74), nx = Math.max(1, Math.round(L / 1.14)), ny = Math.max(1, Math.round(H / 1.74)), pw = L / nx, ph = H / ny, g = 0.015;
      const q = (a, b, c, d, dz, mat) => face([[a, c], [b, c], [b, d], [a, d]].map(([u, s]) => P3(u, s, zr(u, s) + dz)), mat);
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) q(u0 + i * pw + g, u0 + (i + 1) * pw - g, (S0 + j * ph + g) * pn.cos, (S0 + (j + 1) * ph - g) * pn.cos, 0.08, 'pv');
    } else if (o.type === 'cheminee') {
      const A = Math.max(0.2, +o.A || 0.5), s0 = Math.max(0, +o.s || 0), s1 = s0 + A, C = [[u0, s0], [u1, s0], [u1, s1], [u0, s1]].map(([u, s]) => zr(u, s)).filter(isFinite);
      const zlo = C.length ? Math.min(...C) : R.He, zhi = C.length ? Math.max(...C) : R.He, zt = zhi + Math.max(0.1, +o.dep || 0.6);
      boxF(u0, u1, s0, s1, zlo - 0.05, zt, o.mat || 'brique'); boxF(u0 - 0.05, u1 + 0.05, s0 - 0.05, s1 + 0.05, zt, zt + 0.08, 'beton');
    } else if (o.type === 'lucarne') {   // forme : 'chien' (chien assis, en retrait), 'fronton' (façade maçonnée à fronton), 'passante' (dans le plan du mur, coupe l'égout), 'gerbiere' (passante à porte de grenier)
      if (o.forme === 'bas') { if (!pn) return [];   // TOIT QUI DESCEND PLUS BAS : la même pente continue devant le mur, sa gouttière est plus basse que celle d'à côté
        const hd = lucHd(o), D = dOf(M, f), e = Math.max(D + 0.08, Math.min(1.3, hd / Math.max(0.1, pn.tan))), z1 = R.heF(f) - Math.max(hd, 0.05), z0 = R.heF(f) + 0.02;
        face([P3(u0, 0, z1), P3(u1, 0, z1), P3(u1, 0, z0), P3(u0, 0, z0)], 'tuile', { inv: 1, notch: 1, mur: 1, nd: 0 });
        face([P3(u0, -e, z1), P3(u1, -e, z1), P3(u1, 0, z0), P3(u0, 0, z0)], 'tuile', { pan: 1, petit: 1, sans: 2 });
        if (M.gout !== false) out.push({ role: 'gt3', a: P3(u0, -e - 0.05, z1 - 0.06), b: P3(u1, -e - 0.05, z1 - 0.06), petit: 1 });
        out.forEach(q => { q.face = f; q.type = o.type; q.n0 = 1; }); return out; }
      if (o.forme === 'rampe') { if (!pn) return [];   // MUR QUI MONTE sous un toit presque plat (surélévation, lucarne rampante) : il remonte jusqu'à la toiture, ou jusqu'au faîtage
        const zw = R.heF(f), zt = zw + lucHd(o), tp = Math.max(0, Math.min(0.14, pn.tan - lucHd(o) / pn.run)), d = 0.2, df = Math.max(d, Math.min(0.4, dOf(M, f))); let sk = pn.run; for (let s = 0; s <= pn.run; s += 0.01) { const z = zr(uc, s); if (z >= zt + tp * s) { sk = s; break; } }
        const zk = zt + tp * sk, zb = zr(uc, sk);
        face([P3(u0, -0.03, zw - 0.12), P3(u1, -0.03, zw - 0.12), P3(u1, -0.03, zt), P3(u0, -0.03, zt)], o.mat || 'enduit', { front: 1, wall: 1, notch: 1, nd: r3(sk), mur: 1, plat: 1 });
        [u0, u1].forEach(u => face(zk > zb + 0.02 ? [P3(u, 0, zw), P3(u, 0, zt), P3(u, sk, zk), P3(u, sk, zb)] : [P3(u, 0, zw), P3(u, 0, zt), P3(u, sk, zk)], o.mat || 'enduit'));
        if (zk > zb + 0.02) face([P3(u0, sk, zb), P3(u1, sk, zb), P3(u1, sk, zk), P3(u0, sk, zk)], o.mat || 'enduit');   // plus haut que le faîtage : fermé derrière
        face([P3(u0 - d, -0.03 - df, zt - tp * df), P3(u1 + d, -0.03 - df, zt - tp * df), P3(u1 + d, sk, zk), P3(u0 - d, sk, zk)], 'tuile', { pan: 1, petit: 1 });
        if (M.gout !== false) out.push({ role: 'gt3', a: P3(u0 - d, -0.08 - df, zt - tp * df - 0.06), b: P3(u1 + d, -0.08 - df, zt - tp * df - 0.06), petit: 1 });
        out.forEach(q => { q.face = f; q.type = o.type; q.n0 = 1; }); return out; }
      const fens = (sf, zb, x) => { const LF = lucFens(o); if (!LF) return false; LF.forEach((f, k) => {   // menuiseries réglées : cadre, vitrages, volets
          const q = (a, b, c, d, s, mat) => face([P3(uc + a, sf - s, zb + c), P3(uc + b, sf - s, zb + c), P3(uc + b, sf - s, zb + d), P3(uc + a, sf - s, zb + d)], mat, x), e = Math.min(0.06, f.w / 8), a = f.u, b = f.u + f.w, m = (a + b) / 2, c = f.y, d = f.y + f.h, deux = f.w > 0.75;
          q(a, b, c, d, 0.02, 'dormant'); if (o.fv === 'bat' && Math.min(k ? f.cote : f.bout, k < LF.length - 1 ? f.cote : f.bout) < f.w / 2) { q(a + 0.01, m - 0.005, c + 0.01, d - 0.01, 0.05, 'vvolet'); q(m + 0.005, b - 0.01, c + 0.01, d - 0.01, 0.05, 'vvolet'); return; }   // pas la place de les ouvrir : volets fermés
          if (deux) { q(a + e, m - e / 2, c + e, d - e, 0.03, 'verre'); q(m + e / 2, b - e, c + e, d - e, 0.03, 'verre'); } else q(a + e, b - e, c + e, d - e, 0.03, 'verre');
          if (o.fv === 'bat') { q(a - f.w / 2, a - 0.01, c, d, 0.04, 'vvolet'); q(b + 0.01, b + f.w / 2, c, d, 0.04, 'vvolet'); } if (o.fv === 'vr') q(a - 0.03, b + 0.03, d - Math.min(0.18, f.h * 0.2), d + 0.02, 0.06, 'vroul'); }); return true; };
      if (o.forme === 'trapeze') { if (!pn) return [];   // TRAPÈZE : joues penchées qui rejoignent la pente, toit presque plat jusqu'à la couverture (ou jusqu'au faîtage), planches de rive
        const s0 = Math.max(0, +o.s || 0), zb = zr(uc, s0); if (!isFinite(zb) || s0 >= pn.run - 0.2) return []; const zt = zb + lucHd(o), i = (L - lucLh(o)) / 2, tp = Math.tan(Math.max(0, Math.min(Math.atan(pn.tan) * 180 / Math.PI - 3, o.pente === '' || o.pente == null ? 5 : +o.pente)) * Math.PI / 180);
        let sk = pn.run; for (let s = s0; s <= pn.run; s += 0.01) if (zr(uc, s) >= zt + tp * (s - s0)) { sk = s; break; }
        const zk = zt + tp * (sk - s0), zh = zr(uc, sk), a = u0 + i, b = u1 - i, d = 0.14, dv = 0.12, sF = s0 - dv, jm = i > 0.05 ? 'tuile' : o.mat || 'enduit', r = 0.15, rb = r * Math.hypot(i, zt - zb) / (zt - zb), h2 = 0.16;
        face([P3(u0, s0, zb), P3(u1, s0, zb), P3(b, s0, zt), P3(a, s0, zt)], o.mat || 'enduit', { front: 1 });
        [[u0, a, 1], [u1, b, -1]].forEach(([u, v, g]) => { face(zk > zh + 0.02 ? [P3(u, s0, zb), P3(v, s0, zt), P3(v, sk, zk), P3(v, sk, zh)] : [P3(u, s0, zb), P3(v, s0, zt), P3(v, sk, zk)], jm);
          face([P3(u - g * 0.02, s0 - 0.05, zb), P3(u - g * 0.02 + g * rb, s0 - 0.05, zb), P3(v - g * 0.02 + g * rb, s0 - 0.05, zt), P3(v - g * 0.02, s0 - 0.05, zt)], 'planche'); });
        if (zk > zh + 0.02) face([P3(a, sk, zh), P3(b, sk, zh), P3(b, sk, zk), P3(a, sk, zk)], o.mat || 'enduit');
        const zF = zt - tp * dv; face([P3(a - d, sF, zF), P3(b + d, sF, zF), P3(b + d, sk, zk), P3(a - d, sk, zk)], 'tuile', { pan: 1, petit: 1 });
        face([P3(a - d, sF - 0.01, zF - h2), P3(b + d, sF - 0.01, zF - h2), P3(b + d, sF - 0.01, zF), P3(a - d, sF - 0.01, zF)], 'planche');
        fens(s0, zb, {}); out.forEach(q => { q.face = f; q.type = o.type; q.n0 = 1; }); return out; }
      const fm = o.forme || 'chien', mur = fm === 'mur', pas = lucMur(o), fro = fm === 'fronton', s0 = pas ? 0 : Math.max(0, +o.s || 0), zw = zr(uc, s0); if (!isFinite(zw)) return [];
      const zb = mur ? zw - 0.12 : pas ? zw - Math.max(0, +o.hb || (fm === 'gerbiere' ? 1 : 0.6)) : zw, sf = pas ? -0.03 : s0;   // passante : la façade part SOUS l'égout (hb), posée sur le nu du mur ; petit pignon (mur) : c'est le MUR de la maison qui dépasse de l'égout (hd compté depuis l'égout)
      const zt = (mur ? zw : zb) + lucHd(o), zk = zt + (L / 2) * Math.tan(lucPt(o) * Math.PI / 180);
      const sl = roofReach(R, F, u0, zt, s0), sr = roofReach(R, F, u1, zt, s0), sk = roofReach(R, F, uc, zk, s0), d = mur ? 0.2 : 0.15, df = fro ? 0 : mur ? Math.max(d, Math.min(0.4, dOf(M, f))) : d, mf = o.mat || 'enduit', colle = (e, k) => mur && (OB || []).some(q => q !== o && q.type === 'lucarne' && (q.forme === 'mur' || q.forme === 'rampe') && (q.face || 'avant') === f && Math.abs((+q.u || 0) + (k ? 0 : Math.max(0.2, +q.L || 1.3)) - e) < 0.3), dl = colle(u0, 0) ? 0 : d, dr = colle(u1, 1) ? 0 : d;   // d : débord du petit toit (fronton : aucun devant)
      if (fro) { const e = 0.06; face([P3(u0 - e, sf - 0.01, zb), P3(u1 + e, sf - 0.01, zb), P3(u1 + e, sf - 0.01, zt + 0.08), P3(uc, sf - 0.01, zk + 0.2), P3(u0 - e, sf - 0.01, zt + 0.08)], mf, { front: 1 });   // fronton qui dépasse du petit toit
        face([P3(u0 - e, s0 + 0.2, zt + 0.08), P3(uc, s0 + 0.2, zk + 0.2), P3(uc, s0 + 0.2, zk), P3(u0 - e, s0 + 0.2, zt)], mf); face([P3(u1 + e, s0 + 0.2, zt + 0.08), P3(uc, s0 + 0.2, zk + 0.2), P3(uc, s0 + 0.2, zk), P3(u1 + e, s0 + 0.2, zt)], mf); }
      else face([P3(u0, sf, zb), P3(u1, sf, zb), P3(u1, sf, zt), P3(uc, sf, zk), P3(u0, sf, zt)], mf, pas ? Object.assign({ front: 1, wall: 1, notch: 1, nd: r3(Math.max(sl, sr)) }, mur ? { mur: 1 } : {}) : { front: 1 });
      const hz = zr(uc, sk), aile = mur && zk > hz + 0.03, joue = (u, sx) => { const z = zr(u, sx); face(mur && zt > z + 0.03 ? [P3(u, s0, zb), P3(u, s0, zt), P3(u, sx, zt), P3(u, sx, z)] : [P3(u, s0, zb), P3(u, s0, zt), P3(u, sx, zt)], mf); }; joue(u0, sl); joue(u1, sr);
      if (aile) { const e = Math.min(L / 2, (zk - hz) / Math.max(0.05, (zk - zt) / (L / 2)));   // petit pignon plus haut que le faîtage : son toit s'arrête derrière, fermé par un pignon
        face(zt > hz + 0.03 ? [P3(u0, sk, hz), P3(u1, sk, hz), P3(u1, sk, zt), P3(uc, sk, zk), P3(u0, sk, zt)] : [P3(uc - e, sk, hz), P3(uc + e, sk, hz), P3(uc, sk, zk)], mf); }
      if (pas && !mur) { face([P3(u0, sf, zb), P3(u0, s0, zb), P3(u0, s0, zt), P3(u0, sf, zt)], mf, { wall: 1, ret: 1 }); face([P3(u1, sf, zb), P3(u1, s0, zb), P3(u1, s0, zt), P3(u1, sf, zt)], mf, { wall: 1, ret: 1 }); }   // retours (après ITE : s'allongent jusqu'au nu de l'isolant)
      const tk = (zk - zt) / (L / 2), dk = d * tk, sF = sf - df;   // deux petits pignons collés : ni débord ni gouttière entre les deux (noue)
      const pt = mur ? { pan: 1, petit: 1 } : { pan: 1 }; face([P3(u0 - dl, sF, zt - dl * tk), P3(uc, sF, zk), P3(uc, sk, zk), P3(u0, sl, zt)], 'tuile', pt);
      face([P3(u1 + dr, sF, zt - dr * tk), P3(uc, sF, zk), P3(uc, sk, zk), P3(u1, sr, zt)], 'tuile', pt);
      if (fm === 'gerbiere') { const w0 = u0 + Math.min(0.15, L * 0.12), w1 = u1 - Math.min(0.15, L * 0.12), y0 = zb + 0.05, y1 = zt - 0.1;   // porte de grenier (2 vantaux bois)
        if (w1 - w0 > 0.2 && y1 - y0 > 0.2) { const wm = (w0 + w1) / 2; face([P3(w0, sf - 0.02, y0), P3(wm - 0.01, sf - 0.02, y0), P3(wm - 0.01, sf - 0.02, y1), P3(w0, sf - 0.02, y1)], 'bardage', { win: 1, wall: 1 }); face([P3(wm + 0.01, sf - 0.02, y0), P3(w1, sf - 0.02, y0), P3(w1, sf - 0.02, y1), P3(wm + 0.01, sf - 0.02, y1)], 'bardage', { win: 1, wall: 1 }); } }
      else if (!mur && !fens(sf, zb, pas ? { win: 1, wall: 1 } : {})) { let w0 = u0 + Math.min(0.18, L * 0.15), w1 = u1 - Math.min(0.18, L * 0.15), y0 = zb + 0.12, y1 = zt - 0.12; const fe = o.fen; if (fe && fe[1] > 0.2 && fe[2] > 0.2) { const l = Math.min(fe[1], L - 0.1), g = Math.max(u0 + 0.05, Math.min(u1 - 0.05 - l, u0 + fe[0])); w0 = g; w1 = g + l; y0 = zb + 0.08; y1 = Math.min(zk - 0.15 - Math.max(0, Math.max(Math.abs(w0 - uc), Math.abs(w1 - uc)) * (zk - zt) / (L / 2) - 0.02), y0 + fe[2]); }
        if (w1 - w0 > 0.2 && y1 - y0 > 0.2) face([P3(w0, sf - 0.02, y0), P3(w1, sf - 0.02, y0), P3(w1, sf - 0.02, y1), P3(w0, sf - 0.02, y1)], 'verre', pas ? { win: 1, wall: 1 } : { win: 1 }); }
      if (M.gout !== false) { const gz = zt - dk - 0.06, sb = sF, se = Math.max(sb + 0.1, Math.min(sl, sr) - 0.04);   // GOUTTIÈRES du petit toit : sous les 2 bas de pente, de l'avant jusqu'au toit
        [dl ? u0 - d - 0.04 : null, dr ? u1 + d + 0.04 : null].filter(x => x != null).forEach(ug => out.push(Object.assign({ role: 'gt3', a: P3(ug, sb, gz), b: P3(ug, se, gz) }, mur ? { petit: 1 } : {}))); }
    } else if (o.type === 'fronton') { if (!pn) return [];
      const zw = R.heF(f), zk = Math.max(zw + 0.2, Math.min(R.Hf, +o.hf2 || R.Hf)), sk = roofReach(R, F, uc, zk, 0), d = 0.2, dk = d * (zk - zw) / (L / 2);
      face([P3(u0, -0.02, zw - 0.15), P3(u1, -0.02, zw - 0.15), P3(u1, -0.02, zw), P3(uc, -0.02, zk), P3(u0, -0.02, zw)], o.mat || 'enduit', { front: 1, wall: 1 });
      face([P3(u0 - d, -0.02 - d, zw - dk), P3(uc, -0.02 - d, zk + 0.02), P3(uc, sk, zk + 0.02), P3(u0, 0, zw)], 'tuile', { pan: 1 });
      face([P3(u1 + d, -0.02 - d, zw - dk), P3(uc, -0.02 - d, zk + 0.02), P3(uc, sk, zk + 0.02), P3(u1, 0, zw)], 'tuile', { pan: 1 });
      if (o.bas) face([P3(u0, -0.015, 0), P3(u1, -0.015, 0), P3(u1, -0.015, zw - 0.15), P3(u0, -0.015, zw - 0.15)], o.mat || 'enduit', { front: 1, wall: 1, bas: 1, ua: r3(u0 - F.u0), ub: r3(u1 - F.u0), fo: F.pt(F.u0, -0.015).map(r3), fa: F.a });   // la partie basse du pignon, jusqu'au niveau 0 (matériau différent)
    }
    out.forEach(q => { q.face = f; q.type = o.type; q.n0 = 1; }); return out;
  }
  // emprise en plan d'un objet de toiture (croquis / plan masse)
  function roofRect(o, B) { const F = roofFrame(B, o.face || 'avant'), u0 = +o.u || 0, L = Math.max(0.2, +o.L || 0.8), s0 = o.type === 'fronton' || lucMur(o) ? 0 : Math.max(0, +o.s || 0), d = o.type === 'velux' || o.type === 'solaire' ? Math.max(0.3, +o.h || 0.98) * (o.type === 'solaire' ? 1 : 1) : o.type === 'cheminee' ? Math.max(0.2, +o.A || 0.5) : o.type === 'lucarne' ? 1.5 : 2;
    const a = F.pt(u0, s0), b = F.pt(u0 + L, s0 + d), r = v => Math.round(v * 1000) / 1000; return { x: r(Math.min(a[0], b[0])), y: r(Math.min(a[1], b[1])), w: r(Math.abs(b[0] - a[0])), d: r(Math.abs(b[1] - a[1])) }; }
  // ---- AVANCÉES DE FAÇADE : marquise, auvent, bow-window, porte-à-faux (encorbellement), fenêtre de pignon triangulaire, lambrequins ----
  //   faces 3D (role 'p3', z depuis le NIVEAU 0) dans le repère de la façade (roofFrame : s < 0 = dehors), comme les objets de toiture ;
  //   hauteurs saisies depuis le SOL (z0) ; av = avancée (le bas de ses murs se dessine) ; fix = suit l'ITE en gardant son matériau ;
  //   wall = mur de l'avancée (enduit après ITE) ; holes = face percée des menuiseries de la façade (porte-à-faux)
  const FAC_O = { marquise: 1, auvent: 1, bow: 1, porteaf: 1, trifen: 1, lambreq: 1 };
  const AUV_F = [['appentis', 'Un pan (appentis)'], ['2pans', 'Deux pans (petit pignon)']], BOW_F = [['pans', 'À pans coupés (3 faces)'], ['carre', 'Carré (rectangle)']], LAMB_F = [['dents', 'Dents (pointes)'], ['festons', 'Festons (arrondis)']];
  // recul s du mur réel de la façade à la position u (une annexe peut avancer devant le corps principal)
  function facS(B, F, f, u) { const p = F.pt(u, 0), hz = f === 'avant' || f === 'arriere', wl = objWall(B, f, hz ? p[0] : p[1]); return hz ? (wl - p[1]) * F.n[1] : (wl - p[0]) * F.n[0]; }
  // pente du toit vue sur un PIGNON (celle des pans voisins) : tangente
  function gableTan(R, f) { const pn = R.pan(f) || R.pan(f === 'avant' || f === 'arriere' ? 'pignon-g' : 'avant') || R.pan(f === 'avant' || f === 'arriere' ? 'pignon-d' : 'arriere'); return pn ? pn.tan : 1; }
  // dessous du bord de toit vu de la façade, le long de u (égout : horizontal ; pignon : suit les rampants, prolongés sur le débord)
  function rimZ(R, F, f, M) { const pn = R.pan(f), D = dOf(M, f), a = F.u0 + 0.001, b = F.u0 + F.W - 0.001;
    if (pn) return () => R.heF(f) - D * pn.tan - 0.03;
    const z = u => R.z(...F.pt(Math.max(a, Math.min(b, u)), 0.001)), ka = (z(a + 0.05) - z(a)) / 0.05, kb = (z(b) - z(b - 0.05)) / 0.05;
    return u => (u < a ? z(a) - (a - u) * ka : u > b ? z(b) + (u - b) * kb : z(u)) - 0.03; }
  function facDefaults(o, M, B) {
    const Hs = Math.max(0, +M.Hs || 0), He = heOf(M, o.face || 'avant'), r = v => Math.round(v * 100) / 100, et = Array.isArray(M.etages) && M.etages.length;
    if (o.type === 'marquise') Object.assign(o, { L: 1.6, A: 0.9, z0: r(Hs + 2.45) });
    if (o.type === 'auvent') Object.assign(o, { L: 1.8, A: 0.8, z0: r(Hs + 2.4), forme: 'appentis', pente: 35 });
    if (o.type === 'bow') Object.assign(o, { L: 2.4, A: 0.6, z0: 0, all: r(Hs + 0.9), h: r(Hs + 2.5), forme: 'pans', mat: 'enduit', pente: 30 });
    if (o.type === 'porteaf') { const z = et ? Hs + Math.max(2.5, +M.hm || 2.5) + 0.2 : Hs + 2.6; Object.assign(o, { L: 3, A: 0.4, z0: r(z), h: r(Math.max(0.6, Hs + He - z)), mat: 'enduit', cons: true }); }
    if (o.type === 'trifen') { const R = roofFn(M), t = gableTan(R, o.face || 'avant'), L = 1.4; Object.assign(o, { L, z0: r(Math.max(Hs + He + 0.2, Hs + R.Hf - 0.6 - L / 2 * t)), pente: '' }); }
    if (o.type === 'lambreq') { const F = roofFrame(B, o.face || 'avant'), D = dOf(M, o.face || 'avant'); Object.assign(o, { u: r(F.u0 - D), L: r(F.W + 2 * D), h: 0.25, pas: 0.15, forme: 'dents', mat: 'bois' }); }
    return o;
  }
  // nouvelle avancée sur la façade vk : centrée sur la porte d'entrée (marquise, auvent) ou sur la façade
  function facNew(t, M, G0, vk) { const B = boxesOf(M, (G0.vol || {}).annexes), F = roofFrame(B, vk), o = objNew(t, M, vk, 0), r = v => Math.round(v * 100) / 100, L = Math.max(0.3, +o.L || 1);
    if (t === 'lambreq') return o; if (t === 'porteaf') { o.u = r(F.u0); o.L = r(F.W); return o; }
    const ms = ((G0.vues || {})[vk] || {}).menus || [], dr = (t === 'marquise' || t === 'auvent') && ms.find(m => m.type === 'porte' && m.x !== '' && m.x != null && isFinite(parseFloat(m.x)));
    const c = dr ? parseFloat(dr.x) + (+dr.w || 0.9) / 2 : F.u0 + F.W / 2; o.u = r(Math.max(0, c - L / 2));
    if (dr && +dr.h > 0) o.z0 = r(Math.max(0, +M.Hs || 0) + (+dr.all || 0) + (+dr.h) + (t === 'marquise' ? 0.3 : 0.25));
    return o; }
  function facParts(o, B, M) {
    if (!M) return []; const f = o.face || 'avant', F = roofFrame(B, f), R = roofFn(M), r3 = v => Math.round(v * 1000) / 1000, Hs = Math.max(0, +M.Hs || 0);
    const L = Math.max(0.3, +o.L || 1), u0 = +o.u || 0, u1 = u0 + L, uc = (u0 + u1) / 2, out = [], roofO = o.type === 'trifen' || o.type === 'lambreq', sw = roofO ? 0 : facS(B, F, f, uc);
    const z0 = Math.max(0, +o.z0 || 0) - Hs, A = Math.max(0.1, +o.A || 0.6);
    const P3 = (u, s, z) => { const p = F.pt(u, s + sw); return [r3(p[0]), r3(p[1]), r3(z)]; }, face = (pts, mat, x) => out.push(Object.assign({ role: 'p3', pts, mat, av: 1 }, x || {}));
    // prisme : profil (s, z) extrudé de ua à ub (consoles, corbeaux)
    const prism = (S, ua, ub, mat, x) => { face(S.map(([s, z]) => P3(ua, s, z)), mat, x); face(S.map(([s, z]) => P3(ub, s, z)), mat, x);
      S.forEach((p, i) => { const q = S[(i + 1) % S.length]; face([P3(ua, p[0], p[1]), P3(ub, p[0], p[1]), P3(ub, q[0], q[1]), P3(ua, q[0], q[1])], mat, x); }); };
    // boîte : rectangle (u, s) × hauteur
    const box = (a0, a1, s0, s1, za, zb, mat, x) => { const c = [[a0, s0], [a1, s0], [a1, s1], [a0, s1]];
      face(c.map(([u, s]) => P3(u, s, zb)), mat, x); face(c.map(([u, s]) => P3(u, s, za)), mat, x);
      for (let i = 0; i < 4; i++) { const p = c[i], q = c[(i + 1) % 4]; face([P3(p[0], p[1], za), P3(q[0], q[1], za), P3(q[0], q[1], zb), P3(p[0], p[1], zb)], mat, x); } };
    const consoles = (n, depth, zTop, drop, mat, x) => { const zf = typeof zTop === 'function' ? zTop : () => zTop; for (let i = 0; i < n; i++) { const uu = n < 2 ? uc : u0 + 0.08 + (L - 0.16) * i / (n - 1); prism([[-0.01, zf(-0.01)], [-0.01, zf(-0.01) - drop], [-depth, zf(-depth)]], uu - 0.03, uu + 0.03, mat, x); } };   // zTop : hauteur (ou fonction de s) du dessus
    if (o.type === 'marquise') {   // MARQUISE : verrière légère inclinée vers l'avant, cadre métallique, consoles en console (2 ou 3)
      const zf = z0, zw = zf + A * Math.tan(12 * Math.PI / 180), fx = { fix: 1 };
      face([P3(u0, -0.03, zw), P3(u1, -0.03, zw), P3(u1, -A, zf), P3(u0, -A, zf)], 'verre', fx);
      box(u0, u1, -A - 0.03, -A, zf - 0.06, zf + 0.02, 'cadre', fx); box(u0, u1, -0.03, -0.01, zw - 0.02, zw + 0.06, 'cadre', fx);
      [u0, u1 - 0.03].forEach(ua => prism([[-0.03, zw + 0.02], [-A, zf + 0.02], [-A, zf - 0.06], [-0.03, zw - 0.06]], ua, ua + 0.03, 'cadre', fx));
      consoles(L > 2.2 ? 3 : 2, A * 0.8, s => zf + (zw - zf) * (A + s) / (A - 0.03) - 0.06, Math.min(0.7, A * 0.7), 'cadre', fx);
    } else if (o.type === 'auvent') {   // AUVENT : petit toit de tuiles sur consoles bois (appentis contre le mur, ou 2 pans avec petit pignon)
      const t = Math.tan(Math.max(10, Math.min(60, +o.pente || 35)) * Math.PI / 180), d = 0.1, fx = { fix: 1 };
      if ((o.forme || 'appentis') === '2pans') { const zk = z0 + (L / 2 + d) * t, zt = z0;
        face([P3(u0 - d, -0.01, zt), P3(uc, -0.01, zk), P3(uc, -A - d, zk), P3(u0 - d, -A - d, zt)], 'tuile', fx);
        face([P3(u1 + d, -0.01, zt), P3(uc, -0.01, zk), P3(uc, -A - d, zk), P3(u1 + d, -A - d, zt)], 'tuile', fx);
        face([P3(u0, -A, zt + d * t), P3(u1, -A, zt + d * t), P3(uc, -A, zk - 0.04)], 'bois', fx);   // petit pignon bois
        box(u0, u1, -A, -A + 0.08, zt + d * t - 0.12, zt + d * t, 'bois', fx);   // entrait
        consoles(2, A * 0.85, zt + d * t, 0.6, 'bois', fx); }
      else { const zw = z0 + (A + d) * t;
        face([P3(u0 - d, -0.01, zw), P3(u1 + d, -0.01, zw), P3(u1 + d, -A - d, z0), P3(u0 - d, -A - d, z0)], 'tuile', fx);
        box(u0 - d, u1 + d, -A - d, -A - d + 0.03, z0 - 0.15, z0, 'bois', fx);   // planche de rive
        consoles(L > 2.4 ? 3 : 2, A * 0.85, s => z0 + (A + d + s) * t - 0.03, (A + d) * t + 0.3, 'bois', fx); }   // consoles : dépassent sous le bord avant
    } else if (o.type === 'bow') {   // BOW-WINDOW : avancée vitrée à pans coupés (ou carrée), allège maçonnée, petit toit en croupe
      const k = (o.forme || 'pans') === 'carre' ? 0 : 1, Ab = Math.min(A, L / 2.2), zb = z0, zt = zb + Math.max(1, +o.h || 2.5), za = Math.min(zt - 0.5, zb + Math.max(0, +o.all || 0.9)), mat = o.mat || 'enduit', W = { wall: 1 }, fx = { fix: 1 };
      const C = [[u0, 0], [u0 + Ab * k, -Ab], [u1 - Ab * k, -Ab], [u1, 0]];   // plan : arrière gauche, avant gauche, avant droit, arrière droit
      for (let i = 0; i < 3; i++) { const p = C[i], q = C[i + 1], dx = q[0] - p[0], ds = q[1] - p[1], ln = Math.hypot(dx, ds), nx = ds / ln * 0.012, ns = -dx / ln * 0.012;   // normale vers dehors
        const Q = (pp, z, e) => P3(pp[0] + (e ? nx : 0), pp[1] + (e ? ns : 0), z), lerp = (t2) => [p[0] + dx * t2, p[1] + ds * t2];
        face([Q(p, zb), Q(q, zb), Q(q, za), Q(p, za)], mat, W);   // allège
        face([Q(p, zt - 0.18), Q(q, zt - 0.18), Q(q, zt), Q(p, zt)], mat, W);   // linteau
        face([Q(p, za), Q(q, za), Q(q, zt - 0.18), Q(p, zt - 0.18)], 'cadre', fx);   // menuiserie
        const e = Math.min(0.07, ln * 0.2), a = lerp(e / ln), b = lerp(1 - e / ln);
        if (ln > 0.25) face([Q(a, za + 0.07, 1), Q(b, za + 0.07, 1), Q(b, zt - 0.25, 1), Q(a, zt - 0.25, 1)], 'verre', { win: 1, fix: 1 }); }
      if (zb > 0.15) face(C.map(([u, s]) => P3(u, s, zb)), mat, W);   // dessous (bow-window d'étage)
      const tr = Math.tan(Math.max(10, Math.min(60, +o.pente || 30)) * Math.PI / 180), d = 0.12;   // TOIT en croupe contre le mur
      const sideV = (p, q) => { const dx = q[0] - p[0], ds = q[1] - p[1], ln = Math.hypot(dx, ds); return { v: [dx / ln, ds / ln], n: [ds / ln, -dx / ln] }; };
      const sL = sideV(C[0], C[1]), sR = sideV(C[2], C[3]), off = (p, n) => [p[0] + n[0] * d, p[1] + n[1] * d];
      const lineAt = (p, v, sT) => [p[0] + v[0] * (sT - p[1]) / v[1], sT];   // point de la droite (p, v) à la profondeur sT
      const pL = off(C[0], sL.n), pR = off(C[3], sR.n), FL = lineAt(pL, sL.v, -Ab - d), FR = lineAt(pR, sR.v, -Ab - d), BL = lineAt(pL, sL.v, 0), BR = lineAt(pR, sR.v, 0);
      const zh = zt + (Ab + d) * tr, hL = Math.min((BL[0] + BR[0]) / 2, BL[0] + (Ab + d) / Math.abs(sL.v[1])), hR = Math.max((BL[0] + BR[0]) / 2, BR[0] - (Ab + d) / Math.abs(sR.v[1]));
      face([P3(FL[0], FL[1], zt), P3(FR[0], FR[1], zt), P3(hR, 0, zh), P3(hL, 0, zh)], 'tuile', fx);
      face([P3(BL[0], 0, zt), P3(FL[0], FL[1], zt), P3(hL, 0, zh)], 'tuile', fx); face([P3(FR[0], FR[1], zt), P3(BR[0], 0, zt), P3(hR, 0, zh)], 'tuile', fx);
    } else if (o.type === 'porteaf') {   // PORTE-À-FAUX (encorbellement) : volume d'étage en saillie, façade percée des menuiseries, corbeaux dessous
      const zb = z0, zt = zb + Math.max(0.5, +o.h || 2.5), mat = o.mat || 'enduit', W = { wall: 1 };
      face([P3(u0, -A, zb), P3(u1, -A, zb), P3(u1, -A, zt), P3(u0, -A, zt)], mat, { wall: 1, holes: 1, ua: r3(u0 - F.u0), ub: r3(u1 - F.u0), fo: F.pt(F.u0, -A + sw).map(r3), fa: F.a });
      face([P3(u0, 0, zb), P3(u0, -A, zb), P3(u0, -A, zt), P3(u0, 0, zt)], mat, W); face([P3(u1, -A, zb), P3(u1, 0, zb), P3(u1, 0, zt), P3(u1, -A, zt)], mat, W);
      face([P3(u0, 0, zb), P3(u1, 0, zb), P3(u1, -A, zb), P3(u0, -A, zb)], mat, W);   // dessous
      face([P3(u0, 0, zt), P3(u1, 0, zt), P3(u1, -A, zt), P3(u0, -A, zt)], 'cadre', { fix: 1 });   // dessus (zinc)
      if (o.cons !== false) consoles(Math.max(2, Math.round(L / 1.2) + 1), A, zb, Math.min(0.6, A * 1.2), mat === 'bardage' ? 'bois' : 'pierre', { fix: 1 });
    } else if (o.type === 'trifen') {   // FENÊTRE TRIANGULAIRE dans le pignon : suit la pente du toit (ou la pente choisie)
      const t = +o.pente > 0 ? Math.tan(Math.max(10, Math.min(70, +o.pente)) * Math.PI / 180) : gableTan(R, f), zk = z0 + L / 2 * t, T = [[u0, z0], [u1, z0], [uc, zk]];
      face(T.map(([u, z]) => P3(u, -0.03, z)), 'cadre', { win: 1, wall: 1 });
      const a = L, b = Math.hypot(L / 2, zk - z0), rIn = (L * (zk - z0) / 2) / ((a + 2 * b) / 2), e = Math.min(0.07, rIn * 0.5), ci = [uc, z0 + rIn], kf = (rIn - e) / rIn;
      if (rIn > 0.05) face(T.map(([u, z]) => P3(ci[0] + (u - ci[0]) * kf, -0.04, ci[1] + (z - ci[1]) * kf)), 'verre', { win: 1, wall: 1 });
    } else if (o.type === 'lambreq') {   // LAMBREQUINS : planche découpée (dents / festons) sous le bord du toit — égout ou rampants du pignon
      const zt = rimZ(R, F, f, M), D = dOf(M, f), pn = R.pan(f), s = -(D + 0.02), h = Math.max(0.08, +o.h || 0.25), h1 = h * 0.45, n = Math.max(1, Math.round(L / Math.max(0.06, +o.pas || 0.15))), w = L / n, mat = o.mat || 'bois';
      for (let i = 0; i < n; i++) { const a = u0 + i * w, b = a + w, m = (a + b) / 2, za = zt(a), zb = zt(b), zm = zt(m);
        const pts = (o.forme || 'dents') === 'festons' ? [[a, za], [b, zb]].concat([...Array(7)].map((_, j) => { const an = j / 6 * Math.PI; return [m + Math.cos(an) * w / 2, zm - h1 - Math.sin(an) * (h - h1)]; })) : [[a, za], [b, zb], [b, zb - h1], [m, zm - h], [a, za - h1]];
        face(pts.map(([u, z]) => P3(u, s, z)), mat, { lam: 1, d2: pn ? r3(D * pn.tan) : 0 }); }   // d2 : les élévations dessinent l'égout à He (sans la descente du débord) -> remonter d'autant
    }
    out.forEach(q => { q.face = f; q.type = o.type; q.n0 = 1; }); return out;
  }
  function facRect(o, B) { const f = o.face || 'avant', F = roofFrame(B, f), u0 = +o.u || 0, L = Math.max(0.3, +o.L || 1), sw = o.type === 'trifen' || o.type === 'lambreq' ? 0 : facS(B, F, f, u0 + L / 2), A = o.type === 'trifen' ? 0.05 : o.type === 'lambreq' ? 0.03 : Math.max(0.1, +o.A || 0.6);
    const s1 = o.type === 'lambreq' ? -0.3 : sw, a = F.pt(u0, s1 - A), b = F.pt(u0 + L, s1), r = v => Math.round(v * 1000) / 1000; return { x: r(Math.min(a[0], b[0])), y: r(Math.min(a[1], b[1])), w: r(Math.abs(b[0] - a[0])), d: r(Math.abs(b[1] - a[1])) }; }
  // défauts d'un nouvel objet (hauteurs depuis le SOL : soubassement compris)
  function objNew(type, M, face, u) {
    const Hs = Math.max(0, +M.Hs || 0), et = Array.isArray(M.etages) && M.etages.length, zB = et ? Math.round((Hs + Math.max(2.5, +M.hm || 2.5) + 0.2) * 100) / 100 : Hs > 0.3 ? Hs : 2.7;
    const o = { type, face: face || 'avant', u: Math.max(0, Math.round((+u || 0) * 100) / 100) };
    if (type === 'balcon') Object.assign(o, { L: 2.5, A: 0.9, z: zB, ep: 0.18, gc: true, gch: 1 });
    if (type === 'palier') Object.assign(o, { L: 1.4, A: 1.2, z: Hs > 0.15 ? Hs : 0.6, ep: 0.18, plein: true, gc: Hs > 0.6, gch: 1 });
    if (type === 'escalier') Object.assign(o, { L: 1, z: Hs > 0.15 ? Hs : 0.6, dir: 'mur', off: 0, gc: Hs > 0.6 });
    if (type === 'pierre') Object.assign(o, { motif: 'zone', L: 1, z0: 0, h: 0.6 });
    if (type === 'lib') Object.assign(o, { obj: '', L: 0.8, A: 0.4, z0: 0, h: 0.8, apres: false });
    if (type === 'barriere') Object.assign(o, { st: 'barreaux', L: 2, z0: 0, h: 1, off: 0.8 });
    if (type === 'descente') Object.assign(o, { zt: '' });
    if (type === 'renf') Object.assign(o, { L: 1.5, A: 0.8, z0: Hs, h: 2.35, ite: false });   // l'isolant n'entre dans le creux que si c'est coché
    if (ROOF_O[type]) roofDefaults(o, M, boxesOf(M, []));
    if (FAC_O[type]) facDefaults(o, M, boxesOf(M, []));
    if (type === 'escalier') o.plein = true;
    return o;
  }
  function boxesOf(M, A) { return [{ x: 0, y: 0, w: +M.L || 0, d: +M.P || 0, main: true, nom: 'Maison' }].concat((A || []).filter(a => +a.w > 0 && +a.d > 0).map((a, i) => ({ x: +a.x || 0, y: +a.y || 0, w: +a.w, d: +a.d, nom: a.nom || ('Volume ' + (i + 2)), indep: !!INDEP[a.nature] }))); }
  function facesOf(B, vk) {   // faces vues depuis la façade vk : u de gauche à droite (0 = bord gauche de toute la façade), dep = recul
    const X0 = Math.min(...B.map(b => b.x)), X1 = Math.max(...B.map(b => b.x + b.w)), Y0 = Math.min(...B.map(b => b.y)), Y1 = Math.max(...B.map(b => b.y + b.d));
    const F = B.map(b => vk === 'avant' ? { u0: b.x, w: b.w, dep: b.y - Y0, b } : vk === 'arriere' ? { u0: X1 - b.x - b.w, w: b.w, dep: Y1 - b.y - b.d, b } : vk === 'pignon-g' ? { u0: Y1 - b.y - b.d, w: b.d, dep: b.x - X0, b } : { u0: b.y - Y0, w: b.d, dep: X1 - b.x - b.w, b });
    const sh = Math.min(...F.filter(f => !f.b.indep).map(f => f.u0)); F.forEach(f => { f.u0 -= sh; f.u1 = f.u0 + f.w; });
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
  // Le VRAI plan masse (cadastre, nord en haut) : parcelles, parcelle du projet (rouge), voisins (gris), maison corrigée
  // (jaune) avec ses traits colorés par finition (ITE bleu, D3 vert, rien gris) ; clic sur un trait = le régler.
  const PM_COL = { ite: '#2F80ED', d3: '#22c55e', non: '#aeb4c2' };
  let pmZoom = false;   // false = toute la parcelle du projet, true = zoom sur la maison
  let pmFull = false;   // tablette : le plan masse (ou la vue de dessus de ②) en PLEIN ÉCRAN
  let pmEd = null;      // trait en cours de modification sur le plan : { k:'cut', e, d, from, keep } (couper la maison) | { k:'bump', e, x, w, p, out, from } (décroché)
  // SORTIE DU PLEIN ÉCRAN : un bouton posé directement sur la page (jamais redessiné, au-dessus de tout) : on peut TOUJOURS revenir
  function fullSync(host, off) {
    const doc = host.ownerDocument, H = doc.documentElement; if (off) pmFull = false;
    const on = pmFull && H.classList.contains('qt-plans') && !!host.querySelector('.pm-fullw,.pg-fullw'), was = H.classList.contains('qt-plein'); let b = doc.getElementById('qtPleinX');
    if (on && !b) { b = doc.createElement('button'); b.id = 'qtPleinX'; b.type = 'button'; b.textContent = '✕ Quitter le plein écran'; doc.body.appendChild(b);
      let fini = 0, pose = 0; const go = e => { e.preventDefault(); e.stopPropagation(); fini = Date.now(); if (pmFull && doc.__qtPlein) doc.__qtPlein(); };   // au LÂCHER du doigt : le bouton disparaît, la fin de l'appui ne doit rien toucher dessous (🧊 Vue 3D est juste derrière)
      b.addEventListener('touchstart', e => e.stopPropagation(), { passive: true }); b.addEventListener('touchend', go, { passive: false }); b.addEventListener('touchcancel', go, { passive: false }); b.addEventListener('click', go);
      doc.addEventListener('touchstart', () => { pose = Date.now(); }, { capture: true, passive: true });
      ['mousedown', 'mouseup', 'click'].forEach(t => doc.addEventListener(t, e => { if (Date.now() - fini < 600 && pose <= fini && e.target !== b) { e.preventDefault(); e.stopImmediatePropagation(); } }, true));
      doc.addEventListener('keydown', e => { if (e.key === 'Escape' && pmFull && doc.__qtPlein && H.classList.contains('qt-plein')) { e.preventDefault(); e.stopPropagation(); doc.__qtPlein(); } }, true); }
    H.classList.toggle('qt-plein', on); if (on !== was) { const w = doc.defaultView; try { w.scrollTo(0, 0); if (w.parent !== w) w.parent.postMessage({ qc: 1, t: 'plein', on }, w.location.origin); } catch (e) { } }
  }
  let pmPV = null;   // donne les prises de vue DP7 / DP8 (fiche, mode avancé)
  let pmVB = null, pmVMode = false;   // pmVMode : on clique les traits de limite qui bordent la rue
  const pmSameSeg = (v, a, b) => { const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]); return (d(v.a, a) < 80 && d(v.b, b) < 80) || (d(v.a, b) < 80 && d(v.b, a) < 80); };      // zoom molette / glisser : { cx, cy, w } en mm (centre + largeur vue) ; null = cadrage du bouton
  // éléments AJOUTÉS au plan masse (mm, repère du dessin) : volumes accolés hors du contour du cadastre (véranda, carport…)
  // et objets ③ (balcon en pointillés, palier, escalier avec ses marches, terrasse…). apres : false = existant seulement.
  function pmExtras(G0, fr, apres) {
    if (!fr || !G0 || !G0.maison) return []; const M = G0.maison, A = (G0.vol && G0.vol.annexes) || [], pm = G0.pm, out = [];
    const w = (x, y) => [fr.o[0] + (fr.ex[0] * x + fr.ey[0] * y) * 1000, fr.o[1] + (fr.ex[1] * x + fr.ey[1] * y) * 1000], rc = r => [w(r.x, r.y), w(r.x + r.w, r.y), w(r.x + r.w, r.y + r.d), w(r.x, r.y + r.d)];
    const inside = (p, pl) => { let c = false; for (let i = 0, j = pl.length - 1; i < pl.length; j = i++) { const a = pl[i], b = pl[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
    A.forEach(a => { if (!(+a.w > 0 && +a.d > 0) || (a.projet && apres === false)) return; const c = w(+a.x + a.w / 2, +a.y + a.d / 2); if (pm && pm.poly && inside(c, pm.poly)) return;
      out.push({ kind: 'vol', ai: A.indexOf(a), pl: rc({ x: +a.x || 0, y: +a.y || 0, w: +a.w, d: +a.d }), nom: natName(a), dash: a.nature === 'carport' || a.nature === 'pergola', nature: a.nature || '' }); });
    const B = boxesOf(M, A); (G0.objets || []).forEach(o => { if (o.type === 'pierre' || o.type === 'renf' || (o.type === 'lib' && o.apres && apres === false)) return; const r = objRect(o, B), e = { kind: 'obj', pl: rc(r), nom: OBJ_K[o.type], dash: o.type === 'balcon', lines: [] };
      if (o.type === 'escalier' && r.up) { const n = Math.max(1, Math.round((+o.z || 0) / 0.175)), ax = r.up[0] === 'x'; for (let k = 1; k < n; k++) { const t = k / n; e.lines.push(ax ? [w(r.x + r.w * t, r.y), w(r.x + r.w * t, r.y + r.d)] : [w(r.x, r.y + r.d * t), w(r.x + r.w, r.y + r.d * t)]); } }
      out.push(e); });
    // POMPES À CHALEUR (après travaux), contre le mur fini, à leurs vraies dimensions : là où elles sont sur la façade
    if (apres !== false) PG_VIEWS.forEach(([vk]) => ((G0.vues && G0.vues[vk] || {}).objs || []).forEach(o => { if (o.type !== 'pac' || o.x === '' || o.x == null || !isFinite(+o.x)) return;
      const F = finOfView(G0.vues[vk]), e = F === 'ite' ? +M.ite || 0 : F === 'd3' ? +M.d3 || 0 : 0, R = objPlan(B, vk, +o.x, +o.x + (+o.w || PAC_DEF.w), e, e + (+o.d || 0.35)), pl = rc(R), n = { avant: [0, -1], arriere: [0, 1], 'pignon-g': [-1, 0], 'pignon-d': [1, 0] }[vk], c = w(R.x + R.w / 2 + n[0] * R.w / 2, R.y + R.d / 2 + n[1] * R.d / 2);
      out.push({ kind: 'pac', pl, nom: 'Pompe à chaleur', lines: [[pl[0], pl[2]], [pl[1], pl[3]]], lab: c, nx: fr.ex[0] * n[0] + fr.ey[0] * n[1], ny: fr.ex[1] * n[0] + fr.ey[1] * n[1] }); }));
    return out;
  }
  function pmSvg(pm, sel, ro, roof) {
    const P = pm.poly, C = pm.ctx || {}, mine = (C.mine || []).filter(p => p.length > 2), LIM = pmLimits(pm);
    const bx = pmZoom || !mine.length ? P : P.concat(...mine), mg = pmZoom || !mine.length ? 5000 : 3000;   // toute la parcelle (défaut) ou zoom sur la maison
    let X0 = Math.min(...bx.map(q => q[0])) - mg, X1 = Math.max(...bx.map(q => q[0])) + mg, Y0 = Math.min(...bx.map(q => q[1])) - mg, Y1 = Math.max(...bx.map(q => q[1])) + mg;
    if (pmVB) { const hh = pmVB.w * 540 / 760; X0 = pmVB.cx - pmVB.w / 2; X1 = pmVB.cx + pmVB.w / 2; Y0 = pmVB.cy - hh / 2; Y1 = pmVB.cy + hh / 2; }
    const W = 760, H = 540, sc = Math.min(W / (X1 - X0), H / (Y1 - Y0)), ox = (W - (X1 - X0) * sc) / 2, oy = (H - (Y1 - Y0) * sc) / 2;
    const X = x => +(ox + (x - X0) * sc).toFixed(1), Y = y => +(oy + (Y1 - y) * sc).toFixed(1), pts = pl => pl.map(q => X(q[0]) + ',' + Y(q[1])).join(' ');
    const vis = pl => pl.some(q => q[0] > X0 - 20000 && q[0] < X1 + 20000 && q[1] > Y0 - 20000 && q[1] < Y1 + 20000);
    const f = v => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
    let s = '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#10141d"/>';
    (C.par || []).filter(vis).forEach(pl => { s += '<polygon points="' + pts(pl) + '" fill="none" stroke="#4a5263" stroke-width=".8"/>'; });
    (C.bat || []).forEach((pl, i) => { if (!vis(pl)) return; const fixe = ro || !pm.batRaw || !pm.batRaw[i]; s += '<polygon' + (fixe ? '' : ' class="pm-bat" data-pb="' + i + '"') + ' points="' + pts(pl) + '" fill="#363d4d" stroke="#5d6679" stroke-width=".8">' + (fixe ? '' : '<title>Ce n’est pas la bonne maison ? Clic ici (2 fois) = c’est CE bâtiment la maison</title>') + '</polygon>'; });
    mine.filter(vis).forEach(pl => { s += '<polygon points="' + pts(pl) + '" fill="rgba(229,72,77,.07)" stroke="#e5484d" stroke-width="2.6" stroke-linejoin="round"><title>Parcelle du projet — limites séparatives</title></polygon>'; });
    const moved = pm.base && pm.base.some((q, i) => P[i] && Math.hypot(q[0] - P[i][0], q[1] - P[i][1]) > 20);
    if (moved) s += '<polygon points="' + pts(pm.base) + '" fill="none" stroke="#ffcc33" stroke-width="1" stroke-dasharray="4 3" opacity=".55"><title>contour d’origine du cadastre</title></polygon>';
    s += '<polygon points="' + pts(P) + '" fill="rgba(255,204,51,.42)" stroke="none"/>';
    const ZG = (pm.zones || []).map((z, k) => ({ z, k, g: pmZoneGeo(pm, z) })).filter(o => o.g);
    ZG.forEach(o => { s += '<polygon points="' + pts(o.g.poly) + '" fill="rgba(120,128,148,.55)" stroke="none"><title>' + esc(zoneName(o.z)) + '</title></polygon>'; });   // zone découpée : grisée
    const N = pmNorms(P), TL = pmLabels(pm); let lab = '', ed = '';
    P.forEach((a, i) => {
      const b = P[(i + 1) % P.length], e = pm.edges[i] || {}, x1 = X(a[0]), y1 = Y(a[1]), x2 = X(b[0]), y2 = Y(b[1]), col = PM_COL[e.fin] || PM_COL.non, on = i === sel;
      s += '<line class="pm-el' + (on ? ' on' : '') + '" data-i="' + i + '" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + (on ? '#EDA020' : col) + '" stroke-width="' + (on ? 5 : 3.2) + '" stroke-linecap="round"/>';
      if (!ro) s += '<line class="pm-e" data-pe="' + i + '" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"><title>' + TL[i] + ' — clic : sa vraie longueur, sa façade, sa finition</title></line>';
      const L = pmLen(P, i) / 1000; if (Math.hypot(x2 - x1, y2 - y1) < 16 && !on) return;
      const mx = (x1 + x2) / 2 + N[i][0] * 20, my = (y1 + y2) / 2 - N[i][1] * 20, bad = pmBad(pm, i);
      lab += '<g class="pm-lab"' + (ro ? '' : ' data-pe="' + i + '"') + '><text x="' + mx + '" y="' + (my - 1) + '" text-anchor="middle" font-size="11.5" font-weight="700" fill="' + (on ? '#EDA020' : bad ? '#ff8a8a' : e.cote > 0 ? '#ffffff' : '#ffd866') + '">' + TL[i] + ' · ' + f(L) + (e.cote > 0 && !bad ? ' ✓' : '') + (pm.ref === i ? ' 📏' : '') + '</text>' +
        (e.fac ? '<text x="' + mx + '" y="' + (my + 11) + '" text-anchor="middle" font-size="9.5" font-weight="700" fill="' + col + '">' + (e.mit ? 'mitoyen · ' : '') + PM_ABR[e.fac] + (() => { const fe = pmEdgeFin(pm, i); return fe !== 'non' ? ' · ' + (fe === 'ite' ? 'ITE' : 'D3') : (fe !== e.fin ? ' · rien' : ''); })() + '</text>' : '<text x="' + mx + '" y="' + (my + 11) + '" text-anchor="middle" font-size="9.5" fill="' + (e.mit ? '#aeb4c2">mitoyen' : '#ff8a8a">façade ?') + '</text>') + '</g>';
    });
    // ZONES : les morceaux de traits dans la zone prennent SA finition (l'ITE de la maison s'arrête à la coupe) + coupe en pointillés + nom + cote
    if (ZG.length) { const V = pmVirt(pm); V.P.forEach((a, k) => { const b = V.P[(k + 1) % V.P.length], i = V.src[k]; if (V.fins[k] === ((pm.edges[i] || {}).fin || 'non')) return;
        s += '<line x1="' + X(a[0]) + '" y1="' + Y(a[1]) + '" x2="' + X(b[0]) + '" y2="' + Y(b[1]) + '" stroke="' + (PM_COL[V.fins[k]] || PM_COL.non) + '" stroke-width="3.6" pointer-events="none"/>'; });
      ZG.forEach(o => { const g = o.g, cx = g.poly.reduce((t, q) => t + q[0], 0) / g.poly.length, cy = g.poly.reduce((t, q) => t + q[1], 0) / g.poly.length;
        if (g.cut) s += '<line x1="' + X(g.cut[0][0]) + '" y1="' + Y(g.cut[0][1]) + '" x2="' + X(g.cut[1][0]) + '" y2="' + Y(g.cut[1][1]) + '" stroke="#ffffff" stroke-width="1.6" stroke-dasharray="6 4" pointer-events="none"/>';
        lab += '<g class="pm-zl"' + (ro ? '' : ' data-zk="' + o.k + '"') + '><text x="' + X(cx) + '" y="' + (Y(cy) + 4) + '" text-anchor="middle" font-size="11" font-weight="700" fill="#ffffff" stroke="#10141d" stroke-width="3" paint-order="stroke">✂ ' + esc(zoneName(o.z)) + '</text></g>';
        const e0 = P[+o.z.e], end = o.z.from === 'b' ? P[(+o.z.e + 1) % P.length] : e0, nn = N[+o.z.e] || [0, 0], mx = (end[0] + g.c[0]) / 2, my = (end[1] + g.c[1]) / 2;
        lab += '<text x="' + (X(mx) - nn[0] * 30) + '" y="' + (Y(my) + nn[1] * 30 + 4) + '" text-anchor="middle" font-size="10.5" font-weight="700" fill="#ffd866" stroke="#10141d" stroke-width="3" paint-order="stroke">' + f(g.d) + ' m</text>'; }); }
    // MODIFICATION EN COURS (tablette) : ligne de coupe ou décroché à glisser au doigt, avec ses longueurs
    if (!ro && pmEd) { const tx = (q, t, c) => '<text x="' + X(q[0]) + '" y="' + (Y(q[1]) + 5) + '" text-anchor="middle" font-size="13" font-weight="800" fill="' + (c || '#ffffff') + '" stroke="#10141d" stroke-width="3.5" paint-order="stroke" pointer-events="none">' + t + '</text>', dot = (q, k, t) => '<g data-ed="' + k + '" class="pm-edh"><circle cx="' + X(q[0]) + '" cy="' + Y(q[1]) + '" r="24" fill="transparent"/><circle cx="' + X(q[0]) + '" cy="' + Y(q[1]) + '" r="13" fill="#EDA020" stroke="#10141d" stroke-width="2"/><text x="' + X(q[0]) + '" y="' + (Y(q[1]) + 5) + '" text-anchor="middle" font-size="14" font-weight="800" fill="#111">' + t + '</text></g>';
      const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], A = P[pmEd.e], B = P[(pmEd.e + 1) % P.length], off = d => q => [q[0] + N[pmEd.e][0] * d / sc, q[1] + N[pmEd.e][1] * d / sc];
      if (pmEd.k === 'cut') { const g = pmCutGeo(pm, pmEd); if (g) { const moi = pmEd.keep === 'b' ? 'b' : 'a', o34 = off(34);
          g.reste.concat([g.a, g.b]).filter(l => l !== g[moi]).forEach(l => { ed += '<polygon points="' + pts(l.map(v => v.p)) + '" fill="rgba(13,17,23,.72)" stroke="none" pointer-events="none"/>'; });
          ed += '<g data-ed="cut" class="pm-edh"><line x1="' + X(g.cut[0][0]) + '" y1="' + Y(g.cut[0][1]) + '" x2="' + X(g.cut[1][0]) + '" y2="' + Y(g.cut[1][1]) + '" stroke="transparent" stroke-width="44"/><line x1="' + X(g.cut[0][0]) + '" y1="' + Y(g.cut[0][1]) + '" x2="' + X(g.cut[1][0]) + '" y2="' + Y(g.cut[1][1]) + '" stroke="#ffffff" stroke-width="3" stroke-dasharray="8 5"/></g>' + dot(mid(g.cut[0], g.cut[1]), 'cut', '⇆') +
            tx(o34(mid(moi === 'a' ? A : B, g.c)), f((moi === 'a') === (pmEd.from !== 'b') ? g.d : g.L / 1000 - g.d) + ' m', '#ffd866') + tx(o34(mid(moi === 'a' ? B : A, g.c)), 'voisin', '#cfd6e4'); } }
      else { const g = pmBumpV(pm, pmEd); if (g) { const q = g.pl, m1 = mid(q[1], q[2]), m0 = mid(q[0], q[3]), sg = pmEd.out === false ? -1 : 1;
          ed += '<polygon data-ed="bx" class="pm-edh" points="' + pts(q) + '" fill="' + (sg > 0 ? 'rgba(255,204,51,.55)' : 'rgba(13,17,23,.72)') + '" stroke="#ffffff" stroke-width="2" stroke-dasharray="6 4"/>' + dot(m1, 'bp', '⇅') + tx(off(sg * 26)(m1), f(g.w) + ' m', '#ffd866') + tx(mid(q[0], q[1]).map((v, z) => v + (q[0][z] - q[3][z]) / Math.max(1, Math.hypot(q[0][0] - q[3][0], q[0][1] - q[3][1])) * 26 / sc), f(Math.abs(+pmEd.p || 1)) + ' m', '#ffd866') + (g.x > 0.05 && g.x + g.w < g.L - 0.05 ? tx(off(-sg * 18)(mid(A, q[0])), f(g.x) + ' m', '#cfd6e4') : ''); } } }
    // VOIRIE : 3 traits décalés de 1 m (le 2e en pointillés) + nom de la rue ; en mode « choisir la voirie », chaque trait de limite est cliquable
    pmRoads(pm).forEach(rd => { rd.lines.forEach((L, k) => { s += '<polyline points="' + pts(L) + '" fill="none" stroke="#cfd6e4" stroke-width="' + (k === 1 ? 1 : 1.3) + '"' + (k === 1 ? ' stroke-dasharray="8 5"' : '') + '/>'; });
      if (rd.nom) s += '<text transform="rotate(' + (-rd.lab.ang).toFixed(1) + ' ' + X(rd.lab.x) + ' ' + Y(rd.lab.y) + ')" x="' + X(rd.lab.x) + '" y="' + (Y(rd.lab.y) + 4) + '" text-anchor="middle" font-size="11" font-weight="700" fill="#e8ebf2" stroke="#10141d" stroke-width="3" paint-order="stroke">' + esc(rd.nom) + '</text>'; });
    if (!ro && pmVMode) mine.forEach((pl, pi) => pl.forEach((a, j) => { const b = pl[(j + 1) % pl.length], on = (pm.voirie || []).some(v => pmSameSeg(v, a, b));
      s += '<line class="pm-vo' + (on ? ' on' : '') + '" data-vo="' + pi + '|' + j + '" x1="' + X(a[0]) + '" y1="' + Y(a[1]) + '" x2="' + X(b[0]) + '" y2="' + Y(b[1]) + '"><title>' + (on ? 'Clic = ce n’est PAS la voirie' : 'Clic = ce trait est en bord de RUE (voirie)') + '</title></line>'; }));
    // PRISES DE VUE (mode avancé de la fiche) : d'où chaque photo DP7 / DP8 a été prise, et son angle
    { (pmPV && pmPV() || []).forEach(q => { const x = X(q.x), y = Y(q.y), an = Math.atan2(-q.vy, q.vx), at = (d, k) => (x + Math.cos(an + k) * d).toFixed(1) + ' ' + (y + Math.sin(an + k) * d).toFixed(1);
      s += '<g class="pm-pv" pointer-events="none"><path d="M' + x + ' ' + y + 'L' + at(46, -0.45) + 'A46 46 0 0 1 ' + at(46, 0.45) + 'z" fill="#3b82f6" fill-opacity=".28" stroke="#7fb0ff" stroke-width="1"/><circle cx="' + x + '" cy="' + y + '" r="6" fill="#3b82f6" stroke="#fff" stroke-width="1.6"/><text x="' + (x - Math.cos(an) * 12) + '" y="' + (y - Math.sin(an) * 18 + 4) + '" text-anchor="middle" font-size="11" font-weight="700" fill="#cfe2ff" stroke="#10141d" stroke-width="3" paint-order="stroke">' + esc(q.lab) + '</text></g>'; }); }
    // distances aux limites séparatives (rouge pointillé) ; sur le ① : clic = afficher / masquer
    let lim = '';
    LIM.forEach(r => { if (!r.on && ro) return; const x1 = X(r.p[0]), y1 = Y(r.p[1]), x2 = X(r.q[0]), y2 = Y(r.q[1]), l = Math.hypot(x2 - x1, y2 - y1);
      if (r.edge) { const nx = N[r.i][0], ny = -N[r.i][1], tx = x1 - nx * 13, ty = y1 - ny * 13, A = P[r.i], B = P[(r.i + 1) % P.length]; let an = Math.atan2(Y(B[1]) - Y(A[1]), X(B[0]) - X(A[0])) * 180 / Math.PI; if (an > 90) an -= 180; if (an < -90) an += 180;   // DANS la maison, le long du mur (le T… reste dehors)
        lim += '<g class="pm-lim' + (r.on ? '' : ' off') + '"' + (ro ? '' : ' data-pl="' + r.i + '"') + '><text transform="rotate(' + an.toFixed(1) + ' ' + tx + ' ' + ty + ')" x="' + tx + '" y="' + (ty + 3.5) + '" text-anchor="middle" font-size="9.5" font-weight="700" fill="#ff8a8a" stroke="#10141d" stroke-width="2.6" paint-order="stroke" opacity="' + (r.on ? 1 : 0.4) + '">en limite</text><title>' + TL[r.i] + ' est posé sur la limite séparative' + (ro ? '' : r.on ? ' — clic = masquer' : ' — clic = afficher') + '</title></g>'; return; }
      if (l < 2) return;
      const ux = (x2 - x1) / l, uy = (y2 - y1) / l, tk = (x, y) => '<line x1="' + (x - uy * 5) + '" y1="' + (y + ux * 5) + '" x2="' + (x + uy * 5) + '" y2="' + (y - ux * 5) + '" stroke="#ff6b6b" stroke-width="1.4"/>';
      const tt = '<title>' + TL[r.i] + ' → limite séparative : ' + f(r.d / 1000) + ' m' + (ro ? '' : r.on ? ' — clic = la masquer' : ' — clic = l’afficher') + '</title>';
      if (!r.on) { lim += '<g class="pm-lim off" data-pl="' + r.i + '"><line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="#ff6b6b" stroke-width="1" stroke-dasharray="2 4" opacity=".45"/><line class="pm-limh" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"/>' + tt + '</g>'; return; }
      const mx = (x1 + x2) / 2 - uy * 9, my = (y1 + y2) / 2 + ux * 9, ang = Math.atan2(uy, ux) * 180 / Math.PI, a2 = ang > 90 || ang < -90 ? ang + 180 : ang;
      lim += '<g class="pm-lim"' + (ro ? '' : ' data-pl="' + r.i + '"') + '><line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="#ff6b6b" stroke-width="1.4" stroke-dasharray="5 3"/>' + tk(x1, y1) + tk(x2, y2) +
        (ro ? '' : '<line class="pm-limh" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"/>') +
        '<text transform="rotate(' + a2.toFixed(1) + ' ' + mx + ' ' + my + ')" x="' + mx + '" y="' + (my + 4) + '" text-anchor="middle" font-size="11" font-weight="700" fill="#ff8a8a" stroke="#10141d" stroke-width="3" paint-order="stroke">' + f(r.d / 1000) + ' m</text>' + tt + '</g>'; });
    // trait INDICATIF du toit (②) : faîtage du corps principal selon « Toit » et « Faîtage » (2 pans, 4 pans : faîtage + arêtiers ; 1 pan : flèche de la pente)
    let rf = '';
    if (roof && roof.fr && roof.M && roof.M.toit !== 'plat') { const M = roof.M, F = roof.fr, L = +M.L || 0, Pd = +M.P || 0;
      const w = (x, y) => [F.o[0] + (F.ex[0] * x + F.ey[0] * y) * 1000, F.o[1] + (F.ex[1] * x + F.ey[1] * y) * 1000], ln = (a, b, sw) => { const p1 = w(a[0], a[1]), p2 = w(b[0], b[1]); return '<line x1="' + X(p1[0]) + '" y1="' + Y(p1[1]) + '" x2="' + X(p2[0]) + '" y2="' + Y(p2[1]) + '" stroke="#ffffff" stroke-width="' + (sw || 1.4) + '" stroke-dasharray="7 4" opacity=".9"/>'; };
      const along = M.faitage !== 'y', h = Math.min(L, Pd) / 2;
      if (M.toit === '1pan') { const lo = low1(M), C = { avant: [L / 2, 0], arriere: [L / 2, Pd], 'pignon-g': [0, Pd / 2], 'pignon-d': [L, Pd / 2] }, hi = { avant: 'arriere', arriere: 'avant', 'pignon-g': 'pignon-d', 'pignon-d': 'pignon-g' }[lo];
        const a = C[hi], b = C[lo], p1 = w(a[0] + (b[0] - a[0]) * 0.15, a[1] + (b[1] - a[1]) * 0.15), p2 = w(a[0] + (b[0] - a[0]) * 0.85, a[1] + (b[1] - a[1]) * 0.85), x1 = X(p1[0]), y1 = Y(p1[1]), x2 = X(p2[0]), y2 = Y(p2[1]), an = Math.atan2(y2 - y1, x2 - x1);
        rf = '<g class="pm-roof"><line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="#ffffff" stroke-width="1.6" stroke-dasharray="7 4"/><path d="M' + x2 + ',' + y2 + ' L' + (x2 - 11 * Math.cos(an - 0.45)) + ',' + (y2 - 11 * Math.sin(an - 0.45)) + ' L' + (x2 - 11 * Math.cos(an + 0.45)) + ',' + (y2 - 11 * Math.sin(an + 0.45)) + ' Z" fill="#ffffff"/><title>Toit 1 pan : la pente descend dans le sens de la flèche</title></g>';
      } else if (M.toit === 'mansarde' || M.toit === 'papillon' || M.toit === 'demicroupe' || (M.toit === '2pans' && roofOpt(M).fx !== 0.5)) {   // nouvelles formes : faîtage / noue / brisis / arêtiers
        const C = along ? Pd : L, A = along ? L : Pd, He0 = +M.He || 0, Hf0 = Math.max(He0, +M.Hf || He0), RO = roofOpt(M), pt = (a, c) => along ? [a, c] : [c, a], la = (a0, c0, a1, c1, sw) => ln(pt(a0, c0), pt(a1, c1), sw);
        let s2 = '', tl = '';
        if (M.toit === 'mansarde') { const r = roofProf('mansarde', C, He0, Hf0, RO)[1][0]; s2 = la(0, C / 2, A, C / 2, 2.4) + la(0, r, A, r, 1) + la(0, C - r, A, C - r, 1); tl = 'Mansarde : faîtage + lignes de brisis (changement de pente)'; }
        else if (M.toit === 'papillon') { const c = RO.fx * C; s2 = la(0, c, A, c, 2.4); tl = 'Toit papillon : noue (point bas) entre les deux pans'; }
        else if (M.toit === 'demicroupe') { const s = (Hf0 - He0) / (C / 2) || 1, hc = roofCut(He0, Hf0, RO), c1 = (hc - He0) / s, ins = Math.min(A / 2, (Hf0 - hc) / s); s2 = la(ins, C / 2, A - ins, C / 2, 2.4) + la(0, c1, ins, C / 2) + la(0, C - c1, ins, C / 2) + la(A, c1, A - ins, C / 2) + la(A, C - c1, A - ins, C / 2); tl = 'Demi-croupe : faîtage + arêtiers des petites croupes en haut des pignons'; }
        else { const c = RO.fx * C; s2 = la(0, c, A, c, 2.4); tl = 'Faîtage décalé (2 pans dissymétrique) : ' + Math.round(RO.fx * 100) + ' % depuis ' + (along ? 'la face avant' : 'le pignon gauche'); }
        rf = '<g class="pm-roof">' + s2 + '<title>' + tl + ' (trait indicatif)</title></g>';
      } else { const R = M.toit === '4pans' ? (along ? [[h, Pd / 2], [L - h, Pd / 2]] : [[L / 2, h], [L / 2, Pd - h]]) : (along ? [[0, Pd / 2], [L, Pd / 2]] : [[L / 2, 0], [L / 2, Pd]]);
        rf = '<g class="pm-roof">' + ln(R[0], R[1], 2.4) + (M.toit === '4pans' ? (along ? ln([0, 0], R[0]) + ln([0, Pd], R[0]) + ln([L, 0], R[1]) + ln([L, Pd], R[1]) : ln([0, 0], R[0]) + ln([L, 0], R[0]) + ln([0, Pd], R[1]) + ln([L, Pd], R[1])) : '') +
          '<title>Faîtage (trait indicatif) : ' + (along ? 'parallèle à la face avant' : 'vers l’arrière — pignon sur la face avant') + '</title></g>'; } }
    // volumes AJOUTÉS (véranda, carport… hors du contour du cadastre) + objets (balcon, escalier…) : comme sur le DP2
    if (roof && roof.G0 && roof.fr) pmExtras(roof.G0, roof.fr).forEach(e => { const col = e.kind === 'vol' ? '#ffcc33' : e.kind === 'pac' ? '#fc8181' : '#cfd6e4';
      const drg = roof.drag && e.kind === 'vol';   // ② : la véranda / le carport se GLISSE (aimanté contre les murs de la maison)
      s += '<polygon' + (drg ? ' class="pm-ann" data-ai="' + e.ai + '"' : '') + ' points="' + pts(e.pl) + '" fill="' + (e.kind === 'vol' ? 'rgba(255,204,51,.28)' : 'none') + '" stroke="' + col + '" stroke-width="' + (e.kind === 'vol' ? 1.6 : 1.1) + '"' + (e.dash ? ' stroke-dasharray="5 3"' : '') + '><title>' + esc(e.nom) + (drg ? ' — glisse-le pour le déplacer (il se colle contre le mur le plus proche)' : '') + '</title></polygon>';
      (e.lines || []).forEach(l => { s += '<polyline points="' + pts(l) + '" fill="none" stroke="' + col + '" stroke-width=".8"/>'; }); });
    // nord + échelle graphique (5 m)
    const z = 5000 * sc;
    s += rf + (pmEd && !ro ? '' : lim) + lab + ed + '<g transform="translate(' + (W - 34) + ',40)"><circle r="17" fill="none" stroke="#8892B0"/><path d="M0,-15 L6,6 L0,2 L-6,6 Z" fill="#EDA020"/><text y="-21" text-anchor="middle" font-size="11" font-weight="700" fill="#F0F0F0">N</text></g>' +
      '<g transform="translate(16,' + (H - 16) + ')"><rect width="' + z + '" height="5" fill="#F0F0F0"/><rect width="' + z / 2 + '" height="5" fill="#10141d" stroke="#F0F0F0" stroke-width=".8"/><text x="0" y="-5" font-size="10" fill="#8892B0">0</text><text x="' + z + '" y="-5" text-anchor="middle" font-size="10" fill="#8892B0">5 m</text></g>';
    const vw = { cx: X0 + (W / 2 - ox) / sc, cy: Y1 - (H / 2 - oy) / sc, w: W / sc };   // vue affichée (pour la molette / le glisser)
    return '<div class="pm-svgw"><svg class="pm-svg' + (!ro && pmVMode ? ' pm-vmode' : '') + '" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" data-vw="' + [vw.cx, vw.cy, vw.w].map(v => Math.round(v)).join(',') + '">' + s + '</svg>' +
      '<div class="pm-zooms">' + (mine.length ? '<button data-a="pmZoom" data-z="0" class="pm-zoom' + (!pmZoom && !pmVB ? ' on' : '') + '" title="Cadrer sur toute la parcelle du projet (limites séparatives en rouge)">🗺 Toute la parcelle</button>' : '') +
      '<button data-a="pmZoom" data-z="1" class="pm-zoom' + ((pmZoom || !mine.length) && !pmVB ? ' on' : '') + '" title="Cadrer sur la maison">🔍 Zoom maison</button>' + (!ro && typeof document !== 'undefined' && document.documentElement.classList.contains('qt-plans') ? '<button data-a="pmFull" class="pm-zoom pm-fullb' + (pmFull ? ' on' : '') + '" title="Le plan sur tout l’écran (re-toucher pour revenir au formulaire)">' + (pmFull ? '✕ Réduire' : '⛶ Plein écran') + '</button><span class="pm-zhint">2 doigts : pincer = zoom · glisser = déplacer</span>' : '<span class="pm-zhint">molette = zoom · glisser le fond = déplacer</span>') + '</div></div>';
  }
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const row = (type, x, vd) => Object.assign({ type, x: x == null ? '' : x, vol: (type === 'fenetre' || type === 'pf') && vd ? vd : 'vierge', volA: '' }, FAC_MDEF[type]);   // volets par défaut du style de maison (persiennes en Provence…)
  // MAISONS TYPES : hauteurs + toiture en un clic (longueur / profondeur gardées : elles viennent du plan masse)
  const MTYPES = [
    ['🏠 Plain-pied', { toit: '2pans', He: 2.7, Hf: 5.5, D: 0.4, Hs: 0.2, etages: [] }, 'rez-de-chaussée seul, toit 2 pans (égout 2,70 m, faîtage 5,50 m)'],
    ['🏠 Plain-pied 4 pans', { toit: '4pans', He: 2.7, Hf: 5, D: 0.4, Hs: 0.2, etages: [] }, 'rez-de-chaussée seul, toit 4 pans (croupes)'],
    ['🏡 R+1', { toit: '2pans', He: 5.6, Hf: 8.4, D: 0.4, Hs: 0.2, etages: [2.7] }, 'rez-de-chaussée + 1 étage, toit 2 pans (égout 5,60 m)'],
    ['🏡 R+1 4 pans', { toit: '4pans', He: 5.6, Hf: 8, D: 0.4, Hs: 0.2, etages: [2.7] }, 'rez-de-chaussée + 1 étage, toit 4 pans'],
    ['🏚 Longère', { toit: '2pans', faitage: 'x', He: 2.6, Hf: 6.5, D: 0.3, Hs: 0.1, etages: [] }, 'maison longue et basse, toit 2 pans à forte pente (combles)'],
    ['🏢 Toit plat', { toit: 'plat', He: 3, Hf: 3, D: 0, Hs: 0.1, etages: [] }, 'maison contemporaine à toit plat (acrotère)'],
    ['📐 Monopente', { toit: '1pan', He: 3, Hf: 4.5, D: 0.4, Hs: 0.1, etages: [] }, 'toit 1 pan'],
    // ---- MAISONS TYPES COMPLÈTES (4e case = fiche : famille, départements où on les trouve, matériau des murs [type, couleur], couleur de toiture par défaut, éléments posés)
    // éléments : ['chem', 'g'|'d'|'m', matériau] cheminée près du pignon gauche / droit / au milieu · ['luc', n] chiens assis · ['chaines'] · ['genoise', rangs] · ['corniche'] · ['colomb', 'diag'|'croix'|'droit'] · ['bandeau'] · ['rez'] rez-de-chaussée en pierre · ['perron'] · ['balcon']
    // (ne jamais réordonner : M.mtype garde l'indice)
    ['🌊 Longère bretonne', { couv: 'ardoise', toit: '2pans', He: 2.6, Hf: 7, D: 0.1, Hs: 0.1, etages: [] }, 'Bretagne, Normandie, Pays de la Loire : maison basse et longue en granit, ardoise à forte pente, cheminées sur les pignons', { fam: 'reg', rive: 1, dep: ['22', '29', '35', '56', '44', '53', '50', '14', '61', '49', '85'], mat: ['granit', '#8f8c86'], roof: '#4a5058', o: [['chem', 'pg', 'pierre'], ['chem', 'pd', 'pierre']], enc: 'pierre', vol: 'battant' }],
    ['⚓ Néo-bretonne', { couv: 'ardoise', toit: '2pans', He: 3.2, Hf: 8.4, D: 0.15, Hs: 0.3, etages: [] }, 'années 1970-90 : enduit blanc, ardoise à 45°, chiens assis, pierres d’angle, cheminées sur les pignons', { fam: 'reg', rive: 1, dep: ['22', '29', '35', '56', '44'], mat: ['enduit', '#f3f1eb'], roof: '#4a5058', o: [['chaines'], ['chem', 'pg', 'pierre'], ['chem', 'pd', 'pierre'], ['luc', 2]], vol: 'battant' }],
    ['🍎 Normande à colombages', { couv: 'plate', toit: 'demicroupe', He: 5.4, Hf: 9.6, D: 0.4, Hs: 0.3, etages: [2.6] }, 'Normandie : pans de bois apparents, toit très pentu en demi-croupe, tuile plate brune', { fam: 'reg', dep: ['14', '27', '50', '61', '76'], mat: ['enduit', '#efe6d2'], roof: '#7d4a33', o: [['colomb', 'droit'], ['chem', 'm', 'brique']], vol: 'battant' }],
    ['🥨 Alsacienne', { couv: 'plate', toit: 'demicroupe', He: 5.4, Hf: 11, D: 0.5, Hs: 0.4, etages: [2.6] }, 'Alsace, Moselle : colombages, toit très pentu (50 à 60°) en demi-croupe, enduit coloré', { fam: 'reg', dep: ['67', '68', '57'], mat: ['enduit', '#e9c98c'], roof: '#9a3b2a', o: [['colomb', 'croix'], ['chem', 'm', 'enduit'], ['porteaf']], vol: 'battant' }],
    ['☀ Mas provençal', { couv: 'canal', toit: '2pans', He: 5.4, Hf: 7.2, D: 0.25, Hs: 0, etages: [2.7] }, 'Provence, Languedoc : pierre, tuile canal à faible pente, génoise sous l’égout', { fam: 'reg', dep: ['13', '83', '84', '04', '05', '06', '30', '34', '26', '07', '11', '66'], mat: ['pierre', '#d6c6a2'], roof: '#c8754a', o: [['genoise', 2], ['chem', 'm', 'pierre']], enc: 'enduit', vol: 'persienne' }],
    ['🏛 Bastide', { couv: 'canal', toit: '4pans', He: 6, Hf: 8.2, D: 0.3, Hs: 0.2, etages: [3] }, 'Provence : volume cubique et symétrique, toit 4 pans à faible pente, génoise à 3 rangs', { fam: 'reg', dep: ['13', '83', '84', '04', '06', '30', '34', '26'], mat: ['enduit', '#e8c99b'], roof: '#c8754a', o: [['genoise', 3], ['chaines']], enc: 'enduit', vol: 'persienne' }],
    ['🌶 Basque', { couv: 'canal', toit: '2pans', fx: 35, He: 6, Hf: 9.5, D: 0.9, Hs: 0.2, etages: [2.7] }, 'Pays basque, Landes : façade blanche à colombages, toit 2 pans dissymétrique, grand avant-toit', { fam: 'reg', dep: ['64', '40'], mat: ['enduit', '#f6f4ef'], roof: '#b9553a', o: [['colomb', 'droit']], vol: 'battant' }],
    ['🏔 Chalet savoyard', { couv: 'bac', toit: '2pans', He: 5.6, Hf: 8.4, D: 1.2, Hs: 0.3, etages: [2.7] }, 'Alpes : rez en pierre, étage en bois, toit peu pentu à très grand débord, balcon', { fam: 'reg', dep: ['73', '74', '38', '05', '01', '04', '06'], mat: ['bardage', '#8a6440'], roof: '#5d5f63', o: [['balcon'], ['lambreq']], matR: ['pierre', '#a39a88'], vol: 'battant' }],
    ['🍷 Échoppe bordelaise', { couv: 'canal', toit: '2pans', He: 4.2, Hf: 5.4, D: 0, Hs: 0.3, etages: [] }, 'Bordeaux : plain-pied en pierre calcaire, façade haute avec corniche qui cache le toit', { fam: 'ville', dep: ['33'], mat: ['pierre', '#e2d6b8'], roof: '#c8754a', o: [['corniche']], enc: 'pierre', vol: 'persienne' }],
    ['🎩 Maison de maître', { couv: 'ardoise', toit: '4pans', He: 6.4, Hf: 10, D: 0.4, Hs: 0.6, etages: [3.2] }, 'R+1 symétrique, ardoise, chiens assis, corniche, pierres d’angle, perron', { fam: 'ville', dep: [], mat: ['enduit', '#efe9dc'], roof: '#4a5058', o: [['chaines'], ['corniche'], ['luc', 2], ['chem', 'g', 'brique'], ['chem', 'd', 'brique'], ['perron']], enc: 'pierre', vol: 'persienne' }],
    ['🪨 Meulière', { couv: 'meca', toit: '2pans', He: 5.8, Hf: 9.4, D: 0.6, Hs: 0.5, etages: [2.8] }, 'Île-de-France 1880-1930 : pierre meulière apparente, chaînes d’angle, bandeau, tuile mécanique', { fam: 'ville', dep: ['75', '77', '78', '91', '92', '93', '94', '95', '60'], mat: ['meuliere', '#b88d58'], roof: '#a8533a', o: [['chaines'], ['bandeau'], ['chem', 'm', 'brique'], ['marquise']], enc: 'brique', vol: 'persienne' }],
    ['🧱 Maison de ville du Nord', { couv: 'meca', toit: '2pans', He: 5.8, Hf: 9.2, D: 0.2, Hs: 0.2, etages: [2.8] }, 'Nord, Picardie : brique, R+1, façade étroite souvent mitoyenne, bandeau', { fam: 'ville', dep: ['59', '62', '80', '02', '60', '08'], mat: ['brique', '#9e4a33'], roof: '#5d5f63', o: [['bandeau'], ['chem', 'g', 'brique'], ['bow', 'etage']], enc: 'pierre' }],
    ['👒 Toit à la Mansart', { couv: 'ardoise', toit: 'mansarde', He: 6, Hf: 10.2, D: 0.3, Hs: 0.4, etages: [3] }, 'toit brisé : partie basse presque verticale avec chiens assis, partie haute peu pentue', { fam: 'ville', dep: [], mat: ['enduit', '#ece4d3'], roof: '#4a5058', o: [['corniche'], ['luc', 2]], enc: 'pierre', vol: 'persienne' }],
    ['🏘 Pavillon années 30', { couv: 'meca', toit: '2pans', He: 5.6, Hf: 8.8, D: 0.4, Hs: 0.9, etages: [2.7] }, 'petit pavillon haut sur soubassement, perron, bandeau, tuile mécanique', { fam: 'pav', dep: [], mat: ['enduit', '#e4d9c3'], roof: '#a8533a', o: [['bandeau'], ['perron'], ['chem', 'm', 'brique']], enc: 'enduit', vol: 'persienne' }],
    ['🚗 Pavillon sur sous-sol', { couv: 'meca', toit: '2pans', He: 3.9, Hf: 6.8, D: 0.4, Hs: 1.2, etages: [] }, 'années 1960-70 : rez-de-chaussée surélevé (garage dessous), perron, tuile mécanique', { fam: 'pav', dep: [], mat: ['enduit', '#efe6d6'], roof: '#a8533a', o: [['perron']] }],
    ['🔩 Maison Phénix', { couv: 'meca', toit: '2pans', He: 2.8, Hf: 4.6, D: 0.3, Hs: 0.2, etages: [] }, 'années 1970-80 : panneaux préfabriqués à joints réguliers, toit 2 pans à faible pente', { fam: 'pav', dep: [], mat: ['prefa', '#d3cec4'], roof: '#8a4a35' }],
    ['🏡 Pavillon de constructeur', { couv: 'romane', toit: '2pans', He: 2.7, Hf: 5.6, D: 0.3, Hs: 0.2, etages: [] }, 'années 1990-2020 : plain-pied enduit gratté, tuiles, souvent un garage accolé ou un décroché', { fam: 'pav', dep: [], mat: ['enduit', '#efe5cf'], roof: '#a8533a' }],
    ['⬛ Cubique toit plat', { toit: 'plat', He: 6.2, Hf: 6.2, D: 0, Hs: 0.1, etages: [3] }, 'contemporaine : volume cubique R+1, acrotère, enduit blanc', { fam: 'cont', dep: [], mat: ['enduit', '#f4f4f2'], roof: '#6c6f73' }],
    ['🦋 Toit papillon', { couv: 'bac', toit: 'papillon', He: 3.4, Hf: 4.8, D: 0.3, Hs: 0.1, etages: [] }, 'contemporaine : deux pans inversés qui se rejoignent au milieu', { fam: 'cont', dep: [], mat: ['enduit', '#f1f1ee'], roof: '#5d6068' }],
    ['🌲 Ossature bois', { couv: 'bac', toit: '2pans', He: 3, Hf: 7, D: 0.1, Hs: 0.2, etages: [] }, 'style scandinave : bardage bois, toit 2 pans sans débord, grand pignon', { fam: 'cont', dep: [], mat: ['bardage', '#6f675d'], roof: '#2e3034' }]];
  const MT_FAM = [['sug', '⭐ Suggérées'], ['base', '📐 Formes simples'], ['reg', '🗺 Régionales'], ['ville', '🏛 Ville et bourgeoises'], ['pav', '🏘 Pavillons'], ['cont', '🏢 Contemporaines'], ['all', 'Toutes']];
  const mtFamOf = t => (t[3] || {}).fam || 'base';
  let MT_FAM_CUR = null;   // famille affichée sur l'accueil de ② (null = suggérées si le département en a, sinon toutes)
  // VIGNETTE d'une maison type : la face avant dessinée (corps, toit 2 pans / 4 pans / plat / monopente, étages, porte et fenêtres)
  let CTL_OPEN = false; // menu « Détails du plan / contrôle des cotes » de ② : fermé par défaut, reste ouvert si on l'ouvre
  // POSE D'UNE MAISON TYPE : hauteurs + toiture, puis (fiche complète) matériau des murs des 4 vues, couleur de toiture par défaut et éléments (cheminées, génoise…).
  // On ne touche ni aux cotes du plan masse, ni aux menuiseries, ni aux objets ajoutés à la main ; les éléments posés par un style précédent sont retirés
  // seulement s'ils n'ont pas été retouchés (signature o.tpl), idem pour le matériau d'une vue (VO.matTpl).
  const tplSig = o => JSON.stringify(['type', 'face', 'motif', 'u', 'L', 'h', 'z0', 's', 'mat', 'col', 'rangs', 'A', 'z'].map(k => o[k] == null ? null : typeof o[k] === 'number' ? Math.round(o[k] * 100) : o[k]));
  function mtApply(G0, i) {
    const t = MTYPES[i], X = t[3] || {}, M = G0.maison, r = v => Math.round(v * 100) / 100; if (!t) return;
    ['fx', 'dc', 'mh', 'mr', 'couv'].forEach(k => { delete M[k]; });
    Object.keys(t[1]).forEach(k => { M[k] = Array.isArray(t[1][k]) ? t[1][k].slice() : t[1][k]; }); if (M.toit === '1pan') apply1pan(M);
    M.mtype = i; G0.mtypeSeen = 1; if (X.roof) M.toitTpl = X.roof; else delete M.toitTpl;
    const dsT = JSON.stringify({ 'pignon-g': 0, 'pignon-d': 0 }); if (M.rive === 'mac' && M.riveTpl) { delete M.rive; if (JSON.stringify(M.Ds || {}) === dsT) delete M.Ds; } delete M.riveTpl;
    if (X.rive) { M.rive = 'mac'; M.riveTpl = 1; M.Ds = Object.assign({}, M.Ds || {}, { 'pignon-g': 0, 'pignon-d': 0 }); }
    PG_VIEWS.forEach(([vk]) => { const VO = (G0.vues || {})[vk]; if (!VO) return; if (VO.mat && JSON.stringify(VO.mat) !== VO.matTpl) return;   // matériau choisi à la main : gardé
      if (X.mat) { VO.mat = { t: X.mat[0], col: X.mat[1] || '' }; VO.matTpl = JSON.stringify(VO.mat); } else { delete VO.mat; delete VO.matTpl; } });
    PG_VIEWS.forEach(([vk]) => { const VO = (G0.vues || {})[vk]; if (!VO) return;   // rez-de-chaussée et encadrements du style (gardés s'ils ont été changés à la main)
      if (!(VO.matR && JSON.stringify(VO.matR) !== VO.matRTpl)) { if (X.matR) { VO.matR = { t: X.matR[0], col: X.matR[1] || '' }; VO.matRTpl = JSON.stringify(VO.matR); } else { delete VO.matR; delete VO.matRTpl; } }
      if (!(VO.enc && VO.enc !== VO.encTpl)) { if (X.enc) { VO.enc = X.enc; VO.encTpl = X.enc; } else { delete VO.enc; delete VO.encTpl; } } });
    if (X.vol) M.volDef = X.vol; else delete M.volDef;   // volets proposés pour les nouvelles fenêtres
    const L = (G0.objets = G0.objets || []); for (let k = L.length - 1; k >= 0; k--) if (L[k].tpl && L[k].tpl === tplSig(L[k])) L.splice(k, 1);
    const B = boxesOf(M, (G0.vol || {}).annexes), Wf = vk => Math.max(...facesOf(B, vk).map(x => x.u1)), gut = M.toit === 'plat' ? [] : M.toit === '4pans' ? PG_VIEWS.map(v => v[0]) : M.faitage === 'y' ? ['pignon-g', 'pignon-d'] : ['avant', 'arriere'];
    const Hs = Math.max(0, +M.Hs || 0), He = +M.He || 2.7, et = (M.etages || []).reduce((a, b) => a + (+b || 0), 0), rez = et > 0 ? He - et : He, pan = gut[0] || 'avant', add = [];
    (X.o || []).forEach(e => { const k = e[0];
      if (k === 'chem') { const W = Wf(pan), u = e[1] === 'g' ? 0.5 : e[1] === 'd' ? W - 1.1 : W / 2 - 0.3, o = Object.assign(objNew('cheminee', M, pan, u), { mat: e[2] || 'brique' }); if (e[1] === 'pg' || e[1] === 'pd') chemPig(o, M, B, e[1] === 'pg' ? 'g' : 'd'); add.push(o); }
      else if (k === 'luc') { const W = Wf(pan); for (let j = 0; j < e[1]; j++) add.push(objNew('lucarne', M, pan, r(W * (j + 1) / (e[1] + 1) - 0.65))); }
      else if (k === 'chaines') { const W = Wf('avant'), Ht = r(Hs + He); [['chg', 0], ['chd', r(W - 0.4)]].forEach(([mo, u]) => add.push(Object.assign(objNew('pierre', M, 'avant', 0), { motif: mo, u, L: 0.4, z0: 0, h: Ht }))); }
      else if (k === 'genoise' || k === 'corniche') gut.filter(v => v === 'avant' || v === 'arriere' || M.toit === '4pans').forEach(v => { const o = Object.assign(objNew('pierre', M, v, 0), facadeElt(M, k, Wf(v))); if (k === 'genoise' && e[1]) { o.rangs = e[1]; o.h = r(0.12 * e[1]); o.z0 = r(Hs + He - o.h); } add.push(o); });
      else if (k === 'colomb') ['avant', 'arriere'].forEach(v => add.push(Object.assign(objNew('pierre', M, v, 0), facadeElt(M, 'colomb', Wf(v)), { col: e[1] || 'diag' })));
      else if (k === 'bandeau') add.push(Object.assign(objNew('pierre', M, 'avant', 0), { motif: 'bandeau' }, bandeauAt(M, Wf('avant'))));
      else if (k === 'rez') PG_VIEWS.forEach(([v]) => add.push(Object.assign(objNew('pierre', M, v, 0), { motif: 'soub', u: 0, L: r(Wf(v)), z0: 0, h: r(Hs + rez) })));
      else if (k === 'perron') { const W = Wf('avant'), u = r(Math.max(0, W / 2 - 0.7)); add.push(Object.assign(objNew('palier', M, 'avant', u), { L: 1.4, A: 1.2, z: r(Math.max(0.3, Hs)) })); add.push(Object.assign(objNew('escalier', M, 'avant', r(u + 0.2)), { L: 1, z: r(Math.max(0.3, Hs)) })); }
      else if (k === 'lambreq') PG_VIEWS.map(v => v[0]).filter(v => gut.indexOf(v) < 0).forEach(v => add.push(objNew('lambreq', M, v, 0)));   // lambrequins sous les rampants des pignons
      else if (k === 'marquise') { const W = Wf('avant'); add.push(Object.assign(objNew('marquise', M, 'avant', 0), { u: r(Math.max(0, W / 2 - 0.8)) })); }
      else if (k === 'porteaf' && et > 0) add.push(Object.assign(objNew('porteaf', M, 'avant', 0), { u: 0, L: r(Wf('avant')) }));   // encorbellement de l'étage sur toute la façade
      else if (k === 'bow') { const W = Wf('avant'), up = e[1] === 'etage' && et > 0; add.push(Object.assign(objNew('bow', M, 'avant', 0), { u: r(Math.max(0, W - 3.2)), L: 2.2, A: 0.6 }, up ? { z0: r(Hs + rez + 0.1), all: 0.9, h: r(Math.min(2.3, et - 0.5)), mat: X.mat ? X.mat[0] : 'enduit' } : {})); }
      else if (k === 'balcon' && et > 0) { const W = Wf('avant'); add.push(Object.assign(objNew('balcon', M, 'avant', r(Math.max(0, W / 2 - 2))), { L: r(Math.min(4, W - 0.4)) })); }
    });
    add.forEach(o => { o.tpl = tplSig(o); L.push(o); });
  }
  // ACCUEIL de ② : familles (puces) + cartes ; « Suggérées » = maisons types du département du dossier (G0.dep, posé par l'application)
  function mtPicker(G0) { const M = G0.maison;
    const dep = String(G0.dep || ''), sug = MTYPES.map((t, i) => i).filter(i => ((MTYPES[i][3] || {}).dep || []).includes(dep));
    let fam = MT_FAM_CUR || (sug.length ? 'sug' : 'all'); if (fam === 'sug' && !sug.length) fam = 'all';
    const ids = fam === 'sug' ? sug : MTYPES.map((t, i) => i).filter(i => fam === 'all' || mtFamOf(MTYPES[i]) === fam);
    const n = f => f === 'sug' ? sug.length : f === 'all' ? MTYPES.length : MTYPES.filter(t => mtFamOf(t) === f).length;
    return '<div class="pg-mtfam">' + MT_FAM.filter(([f]) => f !== 'sug' || sug.length).map(([f, lb]) => '<button data-mtfam="' + f + '" class="' + (f === fam ? 'on' : '') + '"' + (f === 'sug' ? ' title="Maisons types courantes dans le département du dossier (' + esc(dep) + ')"' : '') + '>' + lb + (f === 'sug' ? ' · ' + esc(dep) : '') + '<small>' + n(f) + '</small></button>').join('') + '</div>' +
      '<div class="pg-mtgrid">' + ids.map(i => { const t = MTYPES[i]; return '<button data-mtype="' + i + '" class="pg-mtc big' + (M.mtype === i ? ' on' : '') + '" title="' + esc(t[2]) + '">' + mtypeSvg(t[1], t[3]) + '<b>' + t[0] + '</b><small>' + esc(t[2]) + '</small>' + (sug.includes(i) && fam !== 'sug' ? '<span class="pg-mtdep">⭐ courante dans le ' + esc(dep) + '</span>' : '') + '</button>'; }).join('') + '</div>';
  }
  function mtypeSvg(P, X) {
    X = X || {};
    const W = 132, H = 86, g = 78, L = P.toit === '2pans' && P.Hf - P.He > 3 && !(P.etages || []).length ? 104 : 84, x0 = (W - L) / 2, s = 6.2, he = g - P.He * s, hf = g - P.Hf * s, D = 5, et = (P.etages || []).length;
    const roof = P.toit === 'plat' ? '<rect x="' + (x0 - 2) + '" y="' + (he - 4) + '" width="' + (L + 4) + '" height="5" class="r"/>'
      : P.toit === '1pan' ? '<path d="M' + (x0 - D) + ' ' + (he + 2) + 'L' + (x0 + L + D) + ' ' + (hf + 1) + 'L' + (x0 + L + D) + ' ' + (hf + 5) + 'L' + (x0 - D) + ' ' + (he + 6) + 'Z" class="r"/>'
      : P.toit === 'mansarde' ? (() => { const hb = he - (he - hf) * 0.6; return '<path d="M' + (x0 - D) + ' ' + he + 'L' + (x0 + L * 0.1) + ' ' + hb + 'L' + (x0 + L / 2) + ' ' + hf + 'L' + (x0 + L * 0.9) + ' ' + hb + 'L' + (x0 + L + D) + ' ' + he + 'Z" class="r"/><path d="M' + (x0 + L * 0.1) + ' ' + hb + 'L' + (x0 + L * 0.9) + ' ' + hb + '" class="k"/>'; })()
      : P.toit === 'demicroupe' ? (() => { const hc = he - (he - hf) * 0.62; return '<path d="M' + (x0 - D) + ' ' + he + 'L' + (x0 + L * 0.3) + ' ' + hc + 'L' + (x0 + L / 2) + ' ' + hf + 'L' + (x0 + L * 0.7) + ' ' + hc + 'L' + (x0 + L + D) + ' ' + he + 'Z" class="r"/><path d="M' + (x0 + L * 0.3) + ' ' + hc + 'L' + (x0 + L * 0.7) + ' ' + hc + '" class="k"/>'; })()
      : P.toit === 'dissym' ? '<path d="M' + (x0 - D) + ' ' + he + 'L' + (x0 + L * 0.3) + ' ' + hf + 'L' + (x0 + L + D) + ' ' + he + 'Z" class="r"/>'
      : P.toit === 'papillon' ? '<path d="M' + x0 + ' ' + he + 'L' + x0 + ' ' + hf + 'L' + (x0 + L / 2) + ' ' + he + 'L' + (x0 + L) + ' ' + hf + 'L' + (x0 + L) + ' ' + he + 'Z" class="m"/><path d="M' + (x0 - D) + ' ' + (hf - 2) + 'L' + (x0 + L / 2) + ' ' + he + 'L' + (x0 + L + D) + ' ' + (hf - 2) + 'L' + (x0 + L + D) + ' ' + (hf - 6) + 'L' + (x0 + L / 2) + ' ' + (he - 4) + 'L' + (x0 - D) + ' ' + (hf - 6) + 'Z" class="r"/>'
      : P.toit === '4pans' ? '<path d="M' + (x0 - D) + ' ' + he + 'L' + (x0 + L * 0.28) + ' ' + hf + 'L' + (x0 + L * 0.72) + ' ' + hf + 'L' + (x0 + L + D) + ' ' + he + 'Z" class="r"/>'
      : '<path d="M' + (x0 - D) + ' ' + he + 'L' + (x0 + L + D) + ' ' + he + 'L' + (x0 + L + D) + ' ' + hf + 'L' + (x0 - D) + ' ' + hf + 'Z" class="r"/>';
    const lv = [g - 0.9 * s]; for (let i = 0; i < et; i++) lv.push(g - (0.9 + 2.7 * (i + 1)) * s);
    let win = ''; lv.forEach((y, n) => { [0.18, 0.62, 0.82].forEach((f, j) => { if (n === 0 && j === 1) return; win += '<rect x="' + (x0 + L * f - 4) + '" y="' + (y - 9) + '" width="9" height="8" class="w"/>'; }); });
    const door = '<rect x="' + (x0 + L * 0.44) + '" y="' + (g - 14) + '" width="8" height="14" class="d"/>';
    // fiche complète : couleurs des murs / du toit, matière, cheminées, chiens assis, modénatures
    const O = X.o || [], has = k => O.find(e => e[0] === k), wc = X.mat ? X.mat[1] : '', rc = X.roof || '', mt = X.mat ? X.mat[0] : '';
    const roofC = rc ? roof.replace(/class="r"/g, 'class="r" style="fill:' + rc + '"') : roof;
    let chem = ''; O.filter(e => e[0] === 'chem').forEach(e => { const x = e[1] === 'g' || e[1] === 'pg' ? x0 + (e[1] === 'pg' ? 0 : 3) : e[1] === 'd' || e[1] === 'pd' ? x0 + L - (e[1] === 'pd' ? 6 : 9) : x0 + L / 2 - 3; chem += '<rect x="' + x + '" y="' + (hf - 8) + '" width="6" height="' + (P.toit === 'plat' ? 8 : 12) + '" class="c"/>'; });
    let luc = ''; const lc = has('luc'); if (lc && P.toit !== 'plat') for (let k = 0; k < lc[1]; k++) { const cx = x0 + L * (k + 1) / (lc[1] + 1), y = he - (he - hf) * 0.45; luc += '<path d="M' + (cx - 5) + ' ' + (y + 6) + 'L' + (cx - 5) + ' ' + y + 'L' + cx + ' ' + (y - 5) + 'L' + (cx + 5) + ' ' + y + 'L' + (cx + 5) + ' ' + (y + 6) + 'Z" class="m"' + (wc ? ' style="fill:' + wc + '"' : '') + '/><rect x="' + (cx - 2.5) + '" y="' + (y + 1) + '" width="5" height="4" class="w"/>'; }
    let dec = '';
    if (mt === 'bardage') for (let x = x0 + 4; x < x0 + L; x += 4) dec += '<line x1="' + x + '" y1="' + (he + 1) + '" x2="' + x + '" y2="' + g + '" class="k2"/>';
    if (mt === 'pierre' || mt === 'brique' || mt === 'beton') for (let y = g - (mt === 'beton' ? 9 : 4); y > he + 1; y -= (mt === 'beton' ? 9 : 4)) dec += '<line x1="' + x0 + '" y1="' + y + '" x2="' + (x0 + L) + '" y2="' + y + '" class="k2"/>';
    if (has('rez')) { const yr = g - 3.1 * s; dec += '<rect x="' + x0 + '" y="' + yr + '" width="' + L + '" height="' + (g - yr) + '" class="p"/>'; }
    const cb = has('colomb'); if (cb) { const yt = et ? g - (0.9 + 2.7 * et) * s - 6 : he, y0 = et ? g - 2.9 * s : g - 2; dec += '<path d="M' + x0 + ' ' + (yt + 1) + 'H' + (x0 + L) + 'M' + x0 + ' ' + y0 + 'H' + (x0 + L); for (let i = 0; i <= 6; i++) { const x = x0 + 1 + (L - 2) * i / 6; dec += 'M' + x + ' ' + (yt + 1) + 'V' + y0; if (i < 6 && cb[1] !== 'droit') { const x2 = x0 + 1 + (L - 2) * (i + 1) / 6; dec += 'M' + x + ' ' + y0 + 'L' + x2 + ' ' + (yt + 1); if (cb[1] === 'croix') dec += 'M' + x + ' ' + (yt + 1) + 'L' + x2 + ' ' + y0; } } dec += '" class="cb"/>'; }
    if (has('chaines')) [x0, x0 + L - 4].forEach(x => { for (let y = g - 4; y > he + 2; y -= 8) dec += '<rect x="' + x + '" y="' + (y - 3) + '" width="4" height="3.5" class="p"/>'; });
    if (has('bandeau')) dec += '<rect x="' + x0 + '" y="' + (et ? g - 2.9 * s - 1 : he + 6) + '" width="' + L + '" height="2" class="p"/>';
    if (has('genoise') || has('corniche')) dec += '<rect x="' + (x0 - 1) + '" y="' + he + '" width="' + (L + 2) + '" height="3" class="' + (has('genoise') ? 'gn' : 'p') + '"/>';
    if (has('perron')) dec += '<rect x="' + (x0 + L * 0.44 - 4) + '" y="' + (g - 5) + '" width="16" height="5" class="p"/>';
    if (has('balcon') && et) dec += '<rect x="' + (x0 + L * 0.3) + '" y="' + (g - 3.1 * s - 3) + '" width="' + (L * 0.4) + '" height="4" class="c2"/>';
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="pg-mtsvg"><line x1="4" y1="' + g + '" x2="' + (W - 4) + '" y2="' + g + '" class="g"/>' + chem + roofC + luc + '<rect x="' + x0 + '" y="' + he + '" width="' + L + '" height="' + (g - he) + '" class="m"' + (wc ? ' style="fill:' + wc + '"' : '') + '/>' + dec + win + door + '</svg>';
  }
  function defaults() {
    const v = () => ({ ite: true, menus: [], ext: [] });
    return { maison: { L: 10, P: 8, He: 2.7, Hf: 6, D: 0.4, T: 0.19, Hs: 0, toit: '2pans', ite: 0.14, d3: 0.01, rail: 0.2 }, vues: { avant: v(), arriere: v(), 'pignon-g': v(), 'pignon-d': v() } };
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
  // image de la façade (③ avant / ④ après) + cadres des menuiseries : survol = ligne du tableau, glisser = la déplacer
  let shotTok = 0, hzTabH = null; const shotCache = {}, shotZ = {};
  function paintShot(host, bridge, el, r) {
    const [vk] = el.dataset.shot.split('|');
    const V3 = bridge.voir3d && bridge.voir3d();   // fiche QLYGO : « Voir en 3D » depuis le plan, et retour au même endroit
    const ST = curStep, TABg = el.ownerDocument.documentElement.classList.contains('qt-plans'), FIN = TABg && ST === 'fin', SO = ST === 'obj' || FIN, MPM = TABg && ST === 'obj' && objMode && (MP_D[objMode] || objMode === 'tour') && !objPP.length;   // MPM : pose au doigt -> on touche une MENUISERIE (escalier : ou un palier / un balcon)
    const cible = b => typeof b.i === 'number' ? (((bridge.data() || {}).baies || {})[vk] || []).some(q => q.i === b.i) : objMode === 'escalier' && /^o/.test(b.i) && /^(palier|balcon)$/.test(((bridge.data().objets || [])[+b.i.slice(1)] || {}).type) && ((bridge.data().objets || [])[+b.i.slice(1)].face || 'avant') === vk;
    const BX = r.boxes.filter(b => MPM ? cible(b) : ST === 'menu' ? typeof b.i === 'number' : ST === 'obj' ? typeof b.i === 'string' : FIN ? typeof b.i === 'number' || b.i[0] === 'o' && (((bridge.data() || {}).objets || [])[+b.i.slice(1)] || {}).neuf : true);   // ⑤ tablette : menuiseries (à toucher) et ce que les travaux ajoutent · ③ menuiseries seules · ④ objets + volumes accolés seuls
    // ④ SÉLECTION : un objet ne bouge qu'une fois SÉLECTIONNÉ (clic dessus sur le plan, ou sur sa carte à gauche) ; ses poignées n'apparaissent qu'alors.
    //   objets RELIÉS (escalier « Arrive sur », barrière posée sur un palier / balcon) = un BLOC : glisser l'un déplace tout le bloc.
    const MNa = ((((bridge.data && bridge.data()) || {}).vues || {})[vk] || {}).menus || [];
    const OBa = ((bridge.data && bridge.data()) || {}).objets || [], selOi = SO && pgSel && pgSel.k === 'obj' && OBa[pgSel.i] && !!OBa[pgSel.i].neuf === FIN ? pgSel.i : -1, BLK = selOi >= 0 ? blockOf(OBa, selOi) : [];
    const oN = i => typeof i === 'string' && i[0] === 'o' ? +i.slice(1) : -1, bcls = i => { const n = oN(i); return n < 0 ? '' : n === selOi ? ' sel' : BLK.includes(n) ? ' blk' : ''; };
    const onm = k => (OBJ_K[(OBa[k] || {}).type] || 'Objet') + ' ' + (k + 1), OSs = SO && bridge.osnapState ? bridge.osnapState() : null, OS = OSs && typeof OSs.then !== 'function' ? OSs : null;
    const so = selOi >= 0 ? OBa[selOi] : null, GE = !!(TABg && so && objGeste === 'etir' && ETIR(so)), HZO = !!(TABg && so && (so.type === 'descente' || so.type === 'lambreq' || so.mp && !/^(marquise|auvent)$/.test(so.type)));   // GE : on étire ; HZO : posé devant une menuiserie (sa hauteur vient d'elle), il ne glisse que de gauche à droite
    const selHint = !SO || FIN && selOi < 0 || !BX.some(b => oN(b.i) >= 0) && !objMode ? '' : '<div class="pg-selhint">' + (objMode ? '' : selOi < 0 ? '<span>👆 Clique un objet pour le sélectionner : ses poignées apparaissent — <b style="color:#ff5a5a">●</b> haut · <b style="color:#3ecf8e">●</b> bas · <b style="color:#EDA020">●</b> côtés</span>'
      : '<span>✔ <b>' + esc(onm(selOi)) + '</b>' + (BLK.length > 1 ? ' · 🔗 bloc : ' + esc(BLK.filter(k => k !== selOi).map(onm).join(' + ')) + ' — le glisser déplace tout le bloc' : ' — glisse-le, ou tire ses poignées') + ' · clic dans le vide = désélectionner</span>') +
      (OS && !(TABg && selOi >= 0) ? '<button data-os="osnap" class="' + (OS.on ? 'on' : '') + '" title="Accroche aux traits du plan (extrémité, milieu, intersection, perpendiculaire) — comme F3 dans la zone de dessin">🧲 Accroches</button><button data-os="osnapnear" class="' + (OS.near ? 'on' : '') + '" title="Accroche aussi au point le PLUS PROCHE sur un trait">Proche</button>' : '') +
      (selOi >= 0 && !objMode && TABg && ETIR(OBa[selOi]) ? gesteSw() : '') + (selOi >= 0 && !objMode && TABg && !GE ? '<div class="pg-nud" title="Pousser l’objet de 1 cm">' + [['-10|0', '←', 'gauche'], ['10|0', '→', 'droite'], ['0|10', '↑', 'haut'], ['0|-10', '↓', 'bas']].slice(0, HZO ? 2 : 4).map(b => '<button type="button" data-nud="' + b[0] + '" aria-label="1 cm vers le ' + b[2] + '">' + b[1] + '</button>').join('') + '<i>1 cm</i></div>' : '') + '</div>';
    // AU DOIGT : en « Étirer », une seule flèche par bord utile, à l'EXTÉRIEUR de l'objet (le doigt ne le cache pas) ; en « Déplacer », une prise ✥
    const bo0 = so && r.boxes.find(b => b.i === 'o' + selOi), tabH = h => { const cote = !bo0 || /^l[fbk]$/.test(h.h) || h.h === 't' ? '' : h.h === 'l' ? 'l' : h.h === 'r' ? 'r' : h.h === 'b' && so.type === 'escalier' ? (Math.abs(h.x - bo0.x) < Math.abs(h.x - bo0.x - bo0.w) ? 'l' : 'r') : h.h === 'b' ? 'b' : 't', v = cote === 't' || cote === 'b' || /^l[fk]$/.test(h.h);
      const x = cote && v ? bo0.x + bo0.w / 2 : h.x, y = cote && !v ? bo0.y + bo0.h / 2 : h.y, fc = x => String(Math.round(x * 100) / 100).replace('.', ',') + ' m', lbl = so.mp && (h.h === 'l' || h.h === 'r') && !(so.type === 'escalier' && (so.dir || 'mur') !== 'mur') ? fc(h.h === 'l' ? +so.mp.dg || 0 : +so.mp.dd || 0) : h.h === 'b' && so.type !== 'escalier' ? '' : h.lbl;
      return '<div class="pg-ohd pg-tabh x-' + (cote || 'c') + '" data-oi="' + h.oi + '" data-h="' + h.h + '" data-fy="' + h.y + '" style="left:' + (x * 100).toFixed(3) + '%;top:' + (y * 100).toFixed(3) + '%"><i>' + FLECHE(v) + '</i>' + (lbl ? '<span>' + esc(lbl) + '</span>' : '') + '</div>'; };
    el.innerHTML = '<div class="pg-shw" style="aspect-ratio:' + r.W + ' / ' + r.H + ';--ar:' + (r.W / r.H).toFixed(4) + '"><img src="' + r.url + '" alt="" draggable="false">' + BX.map(b => '<div class="pg-shb' + bcls(b.i) + (MPM ? ' pg-cible' + (objMode === 'tour' && typeof b.i === 'number' && encAv(MNa[b.i]) ? ' on' : '') : FIN && typeof b.i === 'number' ? ' pg-mfin' + (finSel === b.i ? ' choix' : '') + (modDe(MNa[b.i], (bridge.data() || {}).maison) ? ' mrep' : ' mgar') : '') + '" data-mi="' + b.i + '" style="' + (oN(b.i) >= 0 && OBJ_COL[(OBa[oN(b.i)] || {}).type] ? '--oc:' + OBJ_COL[OBa[oN(b.i)].type] + ';' : typeof b.i === 'number' && MENU_COL[(MNa[b.i] || {}).type] ? '--oc:' + MENU_COL[MNa[b.i].type] + ';' : '') + 'left:' + (b.x * 100).toFixed(3) + '%;top:' + (b.y * 100).toFixed(3) + '%;width:' + (b.w * 100).toFixed(3) + '%;height:' + (b.h * 100).toFixed(3) + '%"><span>' + esc(b.lbl) + '</span>' + (TABg && b.i === 'o' + selOi && !objMode && !GE ? '<b class="pg-grip' + (b.y < 0.22 ? b.y + b.h > 0.72 ? ' mil' : ' bas' : '') + '" title="Déplacer">✥</b>' : '') + '</div>').join('') +
      (r.kn || []).map(c => '<div class="pg-knee" data-k="' + c.k + '" style="left:' + (c.x * 100).toFixed(3) + '%;top:' + (c.y * 100).toFixed(3) + '%" title="' + (c.k === 'a' ? 'DÉPART' : 'FIN') + ' de la pente du terrain (' + String(Math.round(c.m * 100) / 100).replace('.', ',') + ' m du bord gauche) — glisse à gauche / droite"><i></i><span>' + String(Math.round(c.m * 100) / 100).replace('.', ',') + ' m</span></div>').join('') +
      (SO && TABg ? (GE ? (r.oh || []).filter(h => h.oi === selOi && ETIR(so).split(' ').includes(h.h)).map(tabH).join('') : '') : '') + (SO ? (TABg ? [] : (r.oh || []).filter(h => h.oi === selOi)) : ST === 'maison' ? (r.oh || []).filter(h => h.h === 'h' && (OBa[h.oi] || {}).pid) : []).map(h => '<div class="pg-ohd" data-oi="' + h.oi + '" data-h="' + h.h + '" style="left:' + (h.x * 100).toFixed(3) + '%;top:' + (h.y * 100).toFixed(3) + '%;--c:' + h.col + '" title="' + esc(h.tip || '') + '"><i></i>' + (h.lbl ? '<span>' + esc(h.lbl) + '</span>' : '') + '</div>').join('') +
      objPP.map((q, k) => '<div class="pg-ohd pg-opp" style="left:' + (q[0] * 100).toFixed(3) + '%;top:' + (q[1] * 100).toFixed(3) + '%;--c:' + (objMode === 'escalier' ? (k ? '#3ecf8e' : '#ff5a5a') : '#4aa3ff') + '"><i></i></div>').join('') + (objMode === 'barriere' ? '<div class="pg-hzl" style="display:none"><span></span></div>' : '') + '</div>' +
      '<button class="pg-zbt" style="display:none" title="Revenir au plan entier">⟲</button>' + selHint +
      (el.ownerDocument.documentElement.classList.contains('qt-plans') ? '<button type="button" class="pg-fsb' + (pmFull ? ' on' : '') + '" title="Le plan sur tout l’écran" aria-label="' + (pmFull ? 'Réduire' : 'Plein écran') + '">' + (pmFull ? '✕ Réduire' : '⛶') + '</button>' + (V3 ? '<button type="button" class="pg-3db" title="La maison en 3D ; tu reviens ici ensuite">🧊 Voir en 3D</button>' : '') : '');
    el.classList.toggle('pg-fullw', !!(pmFull && el.ownerDocument.documentElement.classList.contains('qt-plans')));   // tablette : la façade en PLEIN ÉCRAN (même bouton que le plan masse)
    { const fs = el.querySelector('.pg-fsb'); if (fs) fs.addEventListener('click', e => { e.stopPropagation(); pmFull = !pmFull; el.classList.toggle('pg-fullw', pmFull); fs.classList.toggle('on', pmFull); fs.textContent = pmFull ? '✕ Réduire' : '⛶'; fs.setAttribute('aria-label', pmFull ? 'Réduire' : 'Plein écran'); fullSync(el.ownerDocument.documentElement); }); fullSync(el.ownerDocument.documentElement); }
    { const b3 = el.querySelector('.pg-3db'); if (b3) b3.addEventListener('click', e => { e.stopPropagation(); V3(); }); }
    const wrap = el.firstChild, row = i => host.querySelector('.pg-mc[data-i="' + i + '"]');
    if (GE) { const place = () => { const C = el.getBoundingClientRect(), w = wrap.getBoundingClientRect(); if (!w.width) return; const L = [...el.querySelectorAll('.pg-tabh')], P = h => [w.left + parseFloat(h.style.left) / 100 * w.width, w.top + parseFloat(h.style.top) / 100 * w.height], at = c => L.find(h => h.classList.contains(c));
        L.forEach(h => { const [x, y] = P(h), K = h.classList; K.remove('in', 'dec'); K.toggle('in', K.contains('x-l') && x - C.left < 58 || K.contains('x-r') && C.right - x < 58 || K.contains('x-t') && y - C.top < 58 || K.contains('x-b') && C.bottom - y < 58); });
        const l = at('x-l'), q = at('x-r'); if (l && q && (l.classList.contains('in') || q.classList.contains('in')) && P(q)[0] - P(l)[0] < (l.classList.contains('in') && q.classList.contains('in') ? 112 : 50)) l.classList.add('dec'); };   // au ras du cadre : la flèche passe à l'intérieur ; objet trop étroit : elle descend d'un cran
      place(); const RO = el.ownerDocument.defaultView && el.ownerDocument.defaultView.ResizeObserver; if (RO) new RO(place).observe(wrap); }
    el.querySelectorAll('[data-ges]').forEach(b => b.addEventListener('click', ev => { ev.stopPropagation(); objGeste = objGeste === 'move' ? 'etir' : 'move'; paintShot(host, bridge, el, r); }));
    if (selOi >= 0 && bridge.shotPts && !TABg) { const P = bridge.shotPts(vk, +(el.dataset.shot.split('|')[1] || 0), 'o' + selOi); if (Array.isArray(P)) P.filter(q => q.t === 'end').slice(0, 160).forEach(q => { const d = el.ownerDocument.createElement('div'); d.className = 'pg-opt'; d.style.left = (q.fx * 100).toFixed(3) + '%'; d.style.top = (q.fy * 100).toFixed(3) + '%'; d.title = 'Point d’accroche : attrape l’objet par CE point (il s’accroche sur les traits du plan)';
      d.addEventListener('mousedown', ev => { if (ev.button !== 0) return; const bx = el.querySelector('.pg-shb[data-mi="o' + selOi + '"]'); if (!bx) return; ev.preventDefault(); ev.stopPropagation();   // = glisser l'objet depuis ce point exact (point de base)
        bx.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: ev.clientX, clientY: ev.clientY, button: 0, shiftKey: ev.shiftKey, altKey: ev.altKey, ctrlKey: ev.ctrlKey })); });
      wrap.appendChild(d); }); }   // ses points d'accroche (où l'attraper)
    el.querySelectorAll('[data-os]').forEach(b => b.addEventListener('click', ev => { ev.stopPropagation(); bridge.osnapToggle && bridge.osnapToggle(b.dataset.os); paintShot(host, bridge, el, r); }));
    el.querySelectorAll('[data-nud]').forEach(b => b.addEventListener('click', ev => { ev.stopPropagation(); const [x, y] = b.dataset.nud.split('|').map(Number); bridge.moveMenu && bridge.moveMenu(vk, 'o' + selOi, x, y, { libre: true }); }));
    const selObj = n => { pgSel = n < 0 ? null : { k: 'obj', i: n }; host.querySelectorAll('.pg-sel').forEach(e => e.classList.remove('pg-sel'));
      const c = n < 0 ? null : host.querySelector('.pg-ocard[data-oi="' + n + '"]'); if (c) { c.classList.add('pg-sel'); c.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } paintShot(host, bridge, el, r); };
    // clic dans le VIDE du plan (④) = plus rien de sélectionné
    wrap.addEventListener('mousedown', ev => { if (ev.button !== 0 || objMode || !SO || selOi < 0 || (ev.target !== wrap && ev.target.tagName !== 'IMG')) return; selObj(-1); });
    // SPECTRE : le morceau du plan sous l'objet, affiché là où il atterrira (même découpe quel que soit l'étirement)
    const ghostBg = (d, b) => { d.style.backgroundImage = 'url("' + r.url + '")'; d.style.backgroundSize = (100 / b.w).toFixed(4) + '% ' + (100 / b.h).toFixed(4) + '%';
      d.style.backgroundPosition = (b.w < 0.9999 ? b.x / (1 - b.w) * 100 : 0).toFixed(4) + '% ' + (b.h < 0.9999 ? b.y / (1 - b.h) * 100 : 0).toFixed(4) + '%'; d.style.backgroundRepeat = 'no-repeat'; };
    // ACCROCHES PRÉCISES (mêmes que la zone de dessin : F3, « proche ») : résultat immédiat seulement (fenêtre détachée : pas d'accroche fine)
    const osq = (fx, fy, from, ex) => { if (!bridge.snap) return null; const tol = 10 * r.W / wrap.getBoundingClientRect().width, q = bridge.snap(vk, row0, fx, fy, tol, from || null, ex || null); return q && typeof q.then !== 'function' && isFinite(q.fx) ? q : null; };
    const OSG = { end: '□', mid: '△', inter: '✕', perp: '⊥', near: '⧗', center: '○', quadrant: '◇', grid: '＋' };
    let osm = null; const osShow = q => { if (!q) { if (osm) { osm.remove(); osm = null; } return; } if (!osm) { osm = el.ownerDocument.createElement('div'); osm.className = 'pg-osm'; wrap.appendChild(osm); }
      osm.style.left = (q.fx * 100).toFixed(3) + '%'; osm.style.top = (q.fy * 100).toFixed(3) + '%'; osm.innerHTML = '<i>' + (OSG[q.type] || '＋') + '</i><span>' + esc(q.lbl || q.type) + '</span>'; };
    // ZOOM de l'aperçu : molette = zoom autour de la souris, clic droit (ou molette enfoncée) glissé = se déplacer, ⟲ = plan entier.
    // Gardé d'un rafraîchissement à l'autre (par vue / rangée). Les poignées gardent leur taille (--iz).
    const Z = shotZ[el.dataset.shot] || (shotZ[el.dataset.shot] = { z: 1, tx: 0, ty: 0 }), zbt = el.querySelector('.pg-zbt');
    const zf = () => { const w = wrap.offsetWidth; return w ? wrap.getBoundingClientRect().width / w : 1; };
    const zClamp = () => { const W0 = wrap.offsetWidth, H0 = wrap.offsetHeight; if (Z.z <= 1.001) { Z.z = 1; Z.tx = Z.ty = 0; return; } Z.tx = Math.min(0, Math.max(W0 - W0 * Z.z, Z.tx)); Z.ty = Math.min(0, Math.max(H0 - H0 * Z.z, Z.ty)); };
    // ZOOM NET : dès qu'on zoome, la partie visible est redessinée en vrai (traits fins et nets, comme dans la zone de dessin)
    let hiT = 0; const hiTile = () => { clearTimeout(hiT); if (Z.z <= 1.05 || !bridge.shotHi) { const o = wrap.querySelector('.pg-hi'); if (o) o.remove(); return; }
      hiT = setTimeout(() => { if (!wrap.isConnected) return; const er = el.getBoundingClientRect(), wr = wrap.getBoundingClientRect(), row = +(el.dataset.shot.split('|')[1] || 0);
        const fx0 = Math.max(0, (er.left - wr.left) / wr.width), fy0 = Math.max(0, (er.top - wr.top) / wr.height), fx1 = Math.min(1, (er.right - wr.left) / wr.width), fy1 = Math.min(1, (er.bottom - wr.top) / wr.height); if (fx1 <= fx0 || fy1 <= fy0) return;
        const dpr = (el.ownerDocument.defaultView || window).devicePixelRatio || 1, tok = Z.hiTok = (Z.hiTok || 0) + 1, url0 = r.url;
        Promise.resolve(bridge.shotHi(vk, row, fx0, fy0, fx1, fy1, (fx1 - fx0) * wr.width * dpr, (fy1 - fy0) * wr.height * dpr)).then(t => { if (tok !== Z.hiTok || !t || !t.url || !wrap.isConnected) return; Z.hi = Object.assign({ url0 }, t); hiPut(); }); }, 140); };
    const hiPut = () => { const t = Z.hi; if (!t || t.url0 !== r.url || Z.z <= 1.05) return; let im = wrap.querySelector('.pg-hi'); if (!im) { im = el.ownerDocument.createElement('img'); im.className = 'pg-hi'; im.alt = ''; im.draggable = false; wrap.insertBefore(im, wrap.firstChild.nextSibling); }
      im.src = t.url; im.style.left = (t.fx0 * 100).toFixed(4) + '%'; im.style.top = (t.fy0 * 100).toFixed(4) + '%'; im.style.width = ((t.fx1 - t.fx0) * 100).toFixed(4) + '%'; im.style.height = ((t.fy1 - t.fy0) * 100).toFixed(4) + '%'; };
    const zApply = () => { zClamp(); hiTile(); wrap.style.transformOrigin = '0 0'; wrap.style.transform = Z.z > 1.001 ? 'translate(' + Z.tx + 'px,' + Z.ty + 'px) scale(' + Z.z + ')' : ''; wrap.style.setProperty('--iz', (1 / Z.z).toFixed(4));
      if (zbt) { zbt.style.display = Z.z > 1.001 ? '' : 'none'; zbt.textContent = '🔍 ×' + Z.z.toFixed(1).replace('.', ',') + ' · ⟲'; } };
    el.onwheel = ev => { ev.preventDefault(); const wr = wrap.getBoundingClientRect(), mx = ev.clientX - (wr.left - Z.tx), my = ev.clientY - (wr.top - Z.ty), z0 = Z.z, z1 = Math.max(1, Math.min(12, z0 * (ev.qtScale || (ev.deltaY < 0 ? 1.25 : 0.8))));
      Z.tx = mx - (mx - Z.tx) / z0 * z1; Z.ty = my - (my - Z.ty) / z0 * z1; Z.z = z1; zApply(); };
    let ctxP = null;   // clic droit en cours : { b: cadre visé, moved, up, want }
    const ctxGo = () => { if (!ctxP || ctxP.moved || !ctxP.b || (ST !== 'menu' && ST !== 'obj')) return; const mi = ctxP.b.dataset.mi; ctxMenu(/^[oa]/.test(mi) ? mi : +mi, ctxP.x, ctxP.y); ctxP = null; };
    el.oncontextmenu = ev => { ev.preventDefault(); if (!ctxP) return; ctxP.want = true; if (ctxP.up) ctxGo(); };
    el.onmousedown = ev => { if (ev.button !== 1 && ev.button !== 2) return; ev.preventDefault(); const sx = ev.clientX - Z.tx, sy = ev.clientY - Z.ty, doc = el.ownerDocument, x0 = ev.clientX, y0 = ev.clientY;
      ctxP = ev.button === 2 ? { b: ev.target.closest && ev.target.closest('.pg-shb'), moved: false, up: false, want: false, x: ev.clientX, y: ev.clientY } : null; const cp = ctxP;
      const mv = e2 => { if (cp && Math.hypot(e2.clientX - x0, e2.clientY - y0) > 4) cp.moved = true; Z.tx = e2.clientX - sx; Z.ty = e2.clientY - sy; zApply(); }, up = () => { doc.removeEventListener('mousemove', mv); doc.removeEventListener('mouseup', up); if (cp) { cp.up = true; if (cp.want) ctxGo(); } };
      doc.addEventListener('mousemove', mv); doc.addEventListener('mouseup', up); };
    if (zbt) zbt.onclick = ev => { ev.stopPropagation(); Z.z = 1; zApply(); };
    hiPut(); zApply();
    // GUIDES D'ALIGNEMENT (façon Canva) pendant le glisser : bords / milieu des autres menuiseries, axe du faîtage, milieu de la façade,
    // lignes des menuiseries (Maj = haut / bas). À moins de 7 px, la menuiserie se cale et un trait orange s'allume ; Alt = pas de calage.
    const tabS = el.ownerDocument.documentElement.classList.contains('qt-plans'), TOLS = tabS ? Math.max(7, Math.min(13, 260 * wrap.getBoundingClientRect().width / (r.W * r.mmPx))) : 8;   // au doigt, on vise moins juste qu'à la souris : jusqu'à 26 cm autour (zoomer = plus fin)
    const guide = (cls, pos) => { const g = el.ownerDocument.createElement('div'); g.className = 'pg-guide ' + cls; g.style[cls === 'v' ? 'left' : 'top'] = (pos * 100).toFixed(3) + '%'; wrap.appendChild(g); };
    // ③ POSE d'un objet par clics sur le plan de façade (escalier : HAUT puis BAS ; barrière : 2 bouts ; balcon / palier : 1 clic)
    const row0 = +(el.dataset.shot.split('|')[1] || 0);
    // BARRIÈRE : on choisit d'abord un VRAI TRAIT horizontal du plan (dalle de terrasse, dessus de balcon, sol, muret…) — survol = trait
    //   surligné en bleu (zoomer à la molette si les traits sont serrés) ; clic = barrière posée SUR ce trait, puis on l'étire (même hors maison)
    //   plusieurs traits sous la souris (serrés ou superposés) : TAB = passer au suivant (le libellé dit « 1/3 »)
    let hzOn = null, hzC = [], hzI = 0; const hzl = wrap.querySelector('.pg-hzl');
    const hzShow = () => { hzOn = hzC.length ? hzC[hzI % hzC.length] : null; if (!hzl) return; if (!hzOn) { hzl.style.display = 'none'; return; }
      hzl.style.display = ''; hzl.style.left = (hzOn.x0 * 100).toFixed(3) + '%'; hzl.style.width = ((hzOn.x1 - hzOn.x0) * 100).toFixed(3) + '%'; hzl.style.top = (hzOn.y * 100).toFixed(3) + '%';
      hzl.firstChild.textContent = (hzOn.z > 0.02 ? 'à ' + String(Math.round(hzOn.z * 100) / 100).replace('.', ',') + ' m du sol' : 'au sol') + ' · ' + String(Math.round(hzOn.L * 100) / 100).replace('.', ',') + ' m' + (hzC.length > 1 ? ' · Tab = trait suivant (' + (hzI % hzC.length + 1) + '/' + hzC.length + ')' : ''); };
    if (objMode === 'barriere') { wrap.addEventListener('mousemove', ev => { const b = wrap.getBoundingClientRect(), fx = (ev.clientX - b.left) / b.width, fy = (ev.clientY - b.top) / b.height;
        const C = (r.hz || []).filter(L => fx >= L.x0 - 0.003 && fx <= L.x1 + 0.003).map(L => ({ L, d: Math.abs(fy - L.y) * b.height })).filter(c => c.d < 12).sort((p, q) => p.d - q.d || (p.L.x1 - p.L.x0) - (q.L.x1 - q.L.x0)).map(c => c.L);
        if (C.length !== hzC.length || C.some((L, i) => L !== hzC[i])) { hzC = C; hzI = 0; } hzShow(); });
      const doc = el.ownerDocument; if (hzTabH) doc.removeEventListener('keydown', hzTabH);
      hzTabH = ev => { if (ev.key !== 'Tab' || objMode !== 'barriere' || !wrap.isConnected || hzC.length < 2) return; ev.preventDefault(); hzI++; hzShow(); }; doc.addEventListener('keydown', hzTabH); }
    // POSE ACCROCHÉE AUX TRAITS (escalier, balcon, palier, descente, objets de toit) : coin d'un trait, verticale, horizontale (sol, RDC, dalle,
    //   bas d'une porte…) à moins de 10 px ; guides orange + croix ; Alt = libre
    const snapPl = (fx, fy, alt) => { if (alt) return { fx, fy }; const wr = wrap.getBoundingClientRect(), W = wr.width, H = wr.height, HZ = r.hz || [], PT = HZ.flatMap(L => [[L.x0, L.y], [L.x1, L.y]]);
      const YS = HZ.filter(L => fx >= L.x0 - 0.02 && fx <= L.x1 + 0.02).map(L => L.y).concat((r.boxes || []).filter(b => typeof b.i === 'number').map(b => b.y + b.h)); let bx = null, by = null, bd = 11;
      PT.forEach(p => { const d = Math.hypot((p[0] - fx) * W, (p[1] - fy) * H); if (d < bd) { bd = d; bx = p[0]; by = p[1]; } });
      if (bx == null) { let d1 = 9; PT.forEach(p => { const d = Math.abs((p[0] - fx) * W); if (d < d1) { d1 = d; bx = p[0]; } }); let d2 = 9; YS.forEach(y => { const d = Math.abs((y - fy) * H); if (d < d2) { d2 = d; by = y; } }); }
      return { fx: bx != null ? bx : fx, fy: by != null ? by : fy, gx: bx, gy: by }; };
    const plSnap = (fx, fy, alt) => { const O = alt ? null : osq(fx, fy, objPP.length ? objPP[objPP.length - 1] : null); return O ? { fx: O.fx, fy: O.fy, os: O } : snapPl(fx, fy, alt); };   // accroche fine d'abord, sinon traits / niveaux
    if (objMode && objMode !== 'barriere') { let mk = null; wrap.addEventListener('mousemove', ev => { const b = wrap.getBoundingClientRect(), S = plSnap((ev.clientX - b.left) / b.width, (ev.clientY - b.top) / b.height, ev.altKey); osShow(S.os);
        wrap.querySelectorAll('.pg-guide').forEach(g => g.remove()); if (S.gx != null) guide('v', S.gx); if (S.gy != null) guide('h', S.gy);
        if (!mk) { mk = el.ownerDocument.createElement('div'); mk.className = 'pg-snapmk'; wrap.appendChild(mk); } mk.style.left = (S.fx * 100).toFixed(3) + '%'; mk.style.top = (S.fy * 100).toFixed(3) + '%'; mk.classList.toggle('on', S.gx != null || S.gy != null || !!S.os); });
      wrap.addEventListener('mouseleave', () => { wrap.querySelectorAll('.pg-guide').forEach(g => g.remove()); osShow(null); if (mk) { mk.remove(); mk = null; } }); }
    if (objMode) { wrap.classList.add('pg-oplace'); wrap.addEventListener('click', ev => { if (!objMode) return;
      if (MPM) { const wr = wrap.getBoundingClientRect(), x = (ev.clientX - wr.left) / wr.width, y = (ev.clientY - wr.top) / wr.height, mx = 14 / wr.width, my = 14 / wr.height, d = q => Math.max(0, q.x - x, x - q.x - q.w) / mx + Math.max(0, q.y - y, y - q.y - q.h) / my, C = BX.filter(q => x > q.x - mx && x < q.x + q.w + mx && y > q.y - my && y < q.y + q.h + my).sort((p, q) => (typeof p.i === 'number' ? 0 : 1) - (typeof q.i === 'number' ? 0 : 1) || d(p) - d(q) || p.w * p.h - q.w * q.h)[0];
        if (objMode === 'tour') { if (C && typeof C.i === 'number' && MNa[C.i]) { tourPose(MNa, C.i, ((bridge.data() || {}).vues || {})[vk]); render(host, bridge); bridge.change(); } return; }
        if (C) { const op = { t: 'place', type: objMode, pts: [[x, y]] }; if (typeof C.i === 'number') op.mi = C.i; else op.on = +C.i.slice(1); objMode = null; objPP = []; objP1 = null; objKeep = null; objGeste = 'move'; bridge.objOp && bridge.objOp(vk, row0, op); return; } }
      const b = wrap.getBoundingClientRect(), S0 = objMode === 'barriere' ? null : plSnap((ev.clientX - b.left) / b.width, (ev.clientY - b.top) / b.height, ev.altKey), fx = S0 ? S0.fx : (ev.clientX - b.left) / b.width, fy = S0 ? S0.fy : (ev.clientY - b.top) / b.height;
      if (objMode === 'barriere') { if (!hzOn) { const m = el.ownerDocument.createElement('div'); m.className = 'pg-hzmiss'; m.textContent = 'Clique SUR un trait horizontal (il s’allume en bleu au survol) — zoome à la molette si besoin'; el.appendChild(m); setTimeout(() => m.remove(), 2200); return; }
        const op = { t: 'place', type: 'barriere', line: { x0: hzOn.x0, x1: hzOn.x1, y: hzOn.y }, pts: [[fx, hzOn.y]], st: barSt || undefined }; barSt = ''; objMode = null; objPP = []; objP1 = null; bridge.objOp && bridge.objOp(vk, row0, op); return; }
      objPP.push([fx, fy]); const need = objMode === 'escalier' ? 2 : 1;
      if (objPP.length < need) { render(host, bridge); return; }
      const op = { t: 'place', type: objMode, pts: objPP.slice() }; objMode = null; objPP = []; objP1 = null; objGeste = 'move'; bridge.objOp && bridge.objOp(vk, row0, op); }); }
    // POIGNÉES des objets : escalier ROUGE (haut) / VERT (bas), dessus d'un balcon, bouts et hauteur d'une barrière
    el.querySelectorAll('.pg-ohd:not(.pg-opp)').forEach(hd => hd.addEventListener('mousedown', ev => { if (objMode || ev.button !== 0) return; ev.preventDefault(); ev.stopPropagation(); const sx = ev.clientX, sy = ev.clientY, doc = el.ownerDocument, h = hd.dataset.h, oi = +hd.dataset.oi; let dx = 0, dy = 0, snx = false, sny = false;
      const ty = (OBa[oi] || {}).type, vOnly = h === 'z' || h === 'h' || h === 'lk' || h === 'g' || h === 'e' || h === 'k' || (h === 'b' && (ty === 'pierre' || ty === 'lib' || ty === 'renf'));
      const hx = !vOnly, hy = vOnly || h === 't' || h === 'lf' || h === 'lb';
      // AIMANTATION PRÉCISE (Alt = libre) : accroches de la zone de dessin (extrémité, milieu, intersection, perpendiculaire depuis le point de départ,
      //   proche) ; sinon bouts des traits horizontaux (bord d'une dalle, d'un muret…), hauteurs des traits, bas des portes
      const wr0 = wrap.getBoundingClientRect(), hr = hd.getBoundingClientRect(), fx0 = (hr.left + hr.width / 2 - wr0.left) / wr0.width, fy0 = hd.dataset.fy ? +hd.dataset.fy : (hr.top + hr.height / 2 - wr0.top) / wr0.height;
      const HZ = r.hz || [], PT = HZ.flatMap(L => [[L.x0, L.y], [L.x1, L.y]]), EXO = ['o' + oi], XS = PT.map(p => p[0]).concat((r.lv || []).filter(q => !EXO.includes(q.k)).map(q => q.x)), YS = HZ.map(L => L.y).concat(r.boxes.filter(b => typeof b.i === 'number').map(b => b.y + b.h), (r.lh || []).filter(q => !EXO.includes(q.k)).map(q => q.y));
      // SPECTRE de l'objet : le bord tiré bouge (gauche / droite / haut / bas), ou tout l'objet (dessus d'un palier, pied d'un chien assis)
      const bo = r.boxes.find(b => b.i === 'o' + oi), mvAll = h === 'z' || h === 'lb', ex = !bo || !hx ? '' : Math.abs(fx0 - bo.x) <= Math.abs(fx0 - bo.x - bo.w) ? 'l' : 'r', ey = !bo || !hy ? '' : Math.abs(fy0 - bo.y) <= Math.abs(fy0 - bo.y - bo.h) ? 't' : 'b';
      let gh = null; if (bo) { gh = doc.createElement('div'); gh.className = 'pg-ghost'; ghostBg(gh, bo); gh.innerHTML = '<span></span>'; }
      const sp = hd.querySelector('span'), lbl0 = sp ? sp.textContent : '', n0 = (/^(-?\d+(?:,\d+)?) m$/.exec(lbl0) || [])[1], v0 = n0 != null ? +n0.replace(',', '.') : null, mPx = r.W * r.mmPx / 1000;   // m par largeur d'image
      const fmt = v => (Math.round(v * 100) / 100).toFixed(2).replace('.', ','), sg = v => (v >= 0 ? '+' : '−') + fmt(Math.abs(v));
      const mv = e2 => { dx = hx ? e2.clientX - sx : 0; dy = hy ? e2.clientY - sy : 0; wrap.querySelectorAll('.pg-guide').forEach(g => g.remove()); let O = null;
        const wr = wrap.getBoundingClientRect(), W = wr.width, H = wr.height;
        snx = sny = false;
        if (!e2.altKey) { const fx = fx0 + dx / W, fy = fy0 + dy / H; let bx = null, by = null;
          const lignes = () => {
            if (hx && hy) { let bd = 11; PT.forEach(p => { const d = Math.hypot((p[0] - fx) * W, (p[1] - fy) * H); if (d < bd) { bd = d; bx = p[0]; by = p[1]; } }); }   // coin d'une dalle : les deux d'un coup
            if (hx && bx == null) { let bd = TOLS; XS.forEach(x => { const d = Math.abs((x - fx) * W); if (d < bd) { bd = d; bx = x; } }); }
            if (hy && by == null) { let bd = TOLS; YS.forEach(y => { const d = Math.abs((y - fy) * H); if (d < bd) { bd = d; by = y; } }); } };
          if (tabS) lignes();   // au doigt : d'abord les grands traits (angles, seuils, dalles), puis les points
          if (bx == null && by == null) O = osq(hx ? fx : fx0, hy ? fy : fy0, [fx0, fy0], ['o' + oi]);
          if (O) { if (hx) { dx = (O.fx - fx0) * W; snx = true; } if (hy) { dy = (O.fy - fy0) * H; sny = true; } }
          else { if (!tabS) lignes(); if (bx != null) { dx = (bx - fx0) * W; snx = true; guide('v', bx); } if (by != null) { dy = (by - fy0) * H; sny = true; guide('h', by); } } }
        if (tabS && hx && !hy && !snx && (h === 'l' || h === 'r')) { const oq = OBa[oi], w0 = h === 'l' ? oq.mp ? +oq.mp.dg || 0 : objLen(oq) : oq.mp ? +oq.mp.dd || 0 : objLen(oq), d = dx / W * mPx, w1 = Math.round((w0 + (h === 'l' ? -d : d)) * 20) / 20; dx = (w1 - w0) * (h === 'l' ? -1 : 1) / mPx * W; snx = true; }   // au doigt, hors accroche : de 5 en 5 cm
        osShow(O); const z = zf(); hd.style.transform = 'translate(' + dx / z + 'px,' + dy / z + 'px)'; hd.classList.add('drag');
        const dX = dx / W, dY = dy / H, dmx = dX * mPx, dmy = -dY * (H / W) * mPx;   // déplacement en m (dmy : vers le HAUT)
        if (sp && v0 != null) sp.textContent = fmt(v0 + (h === 'e' ? -dmy : h === 'r' ? dmx : h === 'l' && tabS ? -dmx : hy ? dmy : 0)) + ' m';
        if (gh) { if (!gh.isConnected) wrap.appendChild(gh); let x0 = bo.x, x1 = bo.x + bo.w, y0 = bo.y, y1 = bo.y + bo.h;
          if (mvAll) { x0 += dX; x1 += dX; y0 += dY; y1 += dY; } else { if (ex === 'l') x0 = Math.min(x1 - 0.002, x0 + dX); if (ex === 'r') x1 = Math.max(x0 + 0.002, x1 + dX); if (ey === 't') y0 = Math.min(y1 - 0.002, y0 + dY); if (ey === 'b') y1 = Math.max(y0 + 0.002, y1 + dY); }
          gh.style.left = (x0 * 100).toFixed(3) + '%'; gh.style.top = (y0 * 100).toFixed(3) + '%'; gh.style.width = ((x1 - x0) * 100).toFixed(3) + '%'; gh.style.height = ((y1 - y0) * 100).toFixed(3) + '%';
          gh.firstChild.textContent = [hx && Math.abs(dmx) > 0.004 ? '↔ ' + sg(dmx) + ' m' : '', hy && Math.abs(dmy) > 0.004 ? '↕ ' + sg(dmy) + ' m' : ''].filter(Boolean).join('  ') || '·'; const oq = OBa[oi]; if (tabS && oq.mp && (h === 'l' || h === 'r')) gh.firstChild.textContent = 'dépasse de ' + fmt((h === 'l' ? (+oq.mp.dg || 0) - dmx : (+oq.mp.dd || 0) + dmx)) + ' m à ' + (h === 'l' ? 'gauche' : 'droite'); } };
      const up = () => { doc.removeEventListener('mousemove', mv); doc.removeEventListener('mouseup', up); hd.classList.remove('drag'); wrap.querySelectorAll('.pg-guide').forEach(g => g.remove()); osShow(null); if (gh) gh.remove();
        if (Math.hypot(dx, dy) < 2) { hd.style.transform = ''; if (sp) sp.textContent = lbl0; return; }
        bridge.objOp && bridge.objOp(vk, row0, { t: 'handle', oi, h, dfx: dx / wrap.getBoundingClientRect().width, dfy: dy / wrap.getBoundingClientRect().height, sn: { x: snx, y: sny } }); };
      doc.addEventListener('mousemove', mv); doc.addEventListener('mouseup', up); }));
    // cassures de PENTE du terrain (soubassement par façade) : glisser = la pente démarre / s'arrête ailleurs
    el.querySelectorAll('.pg-knee').forEach(kb => kb.addEventListener('mousedown', ev => { if (ev.button !== 0) return; ev.preventDefault(); const sx = ev.clientX, k = r.W / wrap.getBoundingClientRect().width, doc = el.ownerDocument; let dx = 0;
      const mv = e2 => { dx = e2.clientX - sx; kb.style.transform = 'translateX(' + dx + 'px)'; kb.classList.add('drag'); const sp = kb.querySelector('span'), c = (r.kn || []).find(q => q.k === kb.dataset.k); if (sp && c) sp.textContent = String(Math.round((c.m + dx * k * r.mmPx / 1000) * 100) / 100).replace('.', ',') + ' m'; };
      const up = () => { doc.removeEventListener('mousemove', mv); doc.removeEventListener('mouseup', up); kb.classList.remove('drag'); if (Math.abs(dx) < 3) { kb.style.transform = ''; return; } bridge.moveKnee && bridge.moveKnee(vk, kb.dataset.k, Math.round(dx * k * r.mmPx / 10) * 10); };
      doc.addEventListener('mousemove', mv); doc.addEventListener('mouseup', up); }));
    el.querySelectorAll('.pg-shb').forEach(bx => { const i = /^[oa]/.test(bx.dataset.mi) ? bx.dataset.mi : +bx.dataset.mi, me = r.boxes.find(b => b.i === i);
      bx.addEventListener('mouseenter', () => { const r2 = row(i); if (r2) r2.classList.add('pg-hot'); bx.classList.add('on'); bridge.hl && bridge.hl(vk, i); });
      bx.addEventListener('mouseleave', () => { const r2 = row(i); if (r2) r2.classList.remove('pg-hot'); bx.classList.remove('on'); bridge.hl && bridge.hl(null); });
      if (FIN && typeof i === 'number') { bx.addEventListener('click', ev => { ev.stopPropagation(); finSel = finSel === i && tbFinTab === 'men' ? null : i; tbFinTab = 'men'; render(host, bridge); }); return; }   // ⑤ : toucher une menuiserie = la choisir (elle ne bouge pas)
      bx.addEventListener('mousedown', ev => { if (objMode || ev.button !== 0) return; ev.preventDefault();
        const n = oN(i); if (n >= 0 && n !== selOi) { selObj(n); return; }   // ④ 1er clic = SÉLECTIONNER (rien ne bouge) ; l'objet sélectionné se glisse
        if (n >= 0 && GE) return;   // tablette, « Étirer » : seules les flèches agissent
        const sx = ev.clientX, sy = ev.clientY, k = r.W / wrap.getBoundingClientRect().width, doc = el.ownerDocument; let dx = 0, dy = 0, fx = null, fy = null, snx = false, sny = false, libre = false;
        const isObj = n >= 0, isAnn = typeof i === 'string' && i[0] === 'a', MB = isObj ? BLK.filter(q => q !== n).map(q => [el.querySelector('.pg-shb[data-mi="o' + q + '"]'), r.boxes.find(b => b.i === 'o' + q)]).filter(q => q[0] && q[1]) : [];   // autres objets du BLOC : bougent avec
        const wr0 = wrap.getBoundingClientRect(), gfx = (sx - wr0.left) / wr0.width, gfy = (sy - wr0.top) / wr0.height;
        // POINT DE BASE (comme DEPLACER dans la zone de dessin) : le point de SON dessin le plus proche de là où on l'attrape (bout ou milieu d'un trait,
        //   coin, milieu d'un bord) — c'est lui qui vient s'accrocher sur les traits du plan
        const own = bridge.shotPts ? bridge.shotPts(vk, row0, i) : null, OWN = Array.isArray(own) ? own.map(q => [q.fx, q.fy]) : [];
        const ref = !me ? null : OWN.concat([[me.x, me.y], [me.x + me.w / 2, me.y], [me.x + me.w, me.y], [me.x, me.y + me.h / 2], [me.x + me.w, me.y + me.h / 2], [me.x, me.y + me.h], [me.x + me.w / 2, me.y + me.h], [me.x + me.w, me.y + me.h]])
          .sort((p, q) => Math.hypot((p[0] - gfx) * wr0.width, (p[1] - gfy) * wr0.height) - Math.hypot((q[0] - gfx) * wr0.width, (q[1] - gfy) * wr0.height))[0];
        const EXK = isObj ? BLK.map(q => 'o' + q) : [i];   // ce qu'on déplace (et son bloc) ne s'accroche pas sur lui-même
        let bpt = null; const bShow = (x, y) => { if (!bpt) { bpt = doc.createElement('div'); bpt.className = 'pg-basept'; wrap.appendChild(bpt); } bpt.style.left = (x * 100).toFixed(3) + '%'; bpt.style.top = (y * 100).toFixed(3) + '%'; };
        const sp = bx.querySelector('span'), lbl0 = sp ? sp.textContent : '', mPx = r.W * r.mmPx / 1000, f2 = v => (v >= 0 ? '+' : '−') + (Math.round(Math.abs(v) * 100) / 100).toFixed(2).replace('.', ',');
        const others = r.boxes.filter(b => b.i !== i && !(isObj && BLK.includes(oN(b.i)))), XK = EXK.map(String), LVo = (r.lv || []).filter(q => !XK.includes(q.k)), LHo = (r.lh || []).filter(q => !XK.includes(q.k)), MYV = (r.lv || []).filter(q => q.k === String(i)).map(q => q.x), MYH = (r.lh || []).filter(q => q.k === String(i)).map(q => q.y),
          // cibles : [position, milieu ?, pénalité en px] — un angle de la maison passe avant le bord d'une fenêtre, un bord se cale sur un bord et un milieu sur un milieu
          GX = others.filter(b => !/^a/.test(b.i)).reduce((a, b) => a.concat([[b.x, 0, 3], [b.x + b.w / 2, 1, 3], [b.x + b.w, 0, 3]]), []).concat((r.axes || []).map(x => [x, 1, 1]), LVo.map(q => [q.x, 0, q.k === '' || q.k[0] === 'a' ? 0 : 2])), GY = others.reduce((a, b) => a.concat([[b.y, 0, 2], [b.y + b.h, 0, 1]]), []).concat((r.hy || []).map(y => [y, 0, 1]), LHo.map(q => [q.y, 0, 0]));
        const mv0 = MYV.length ? Math.min(...MYV) : null, mv1 = MYV.length ? Math.max(...MYV) : null, mesX = !me ? [] : isAnn && mv0 != null ? [[mv0, 0], [(mv0 + mv1) / 2, 1], [mv1, 0]] : [[me.x, 0], [me.x + me.w / 2, 1], [me.x + me.w, 0]].concat(MYV.map(x => [x, 0])), dalle = isObj && /^(balcon|palier)$/.test((OBa[n] || {}).type) && (r.oh || []).find(h => h.oi === n && h.h === 'z'), mesY = !me ? [] : dalle ? [[dalle.y, 0]] : [[me.y, 0], [me.y + me.h, 0]].concat(MYH.map(y => [y, 0]));   // balcon, palier : c'est le DESSUS de la dalle qui se cale (sur le seuil)   // un volume s'aligne par ses MURS (pas par le débord de son toit)
        const snap = (d, mine, G, size) => { const tol = tabS ? TOLS : isAnn ? 9 : 7; let best = null; mine.forEach(([m0, c0]) => G.forEach(([g, c1, pen]) => { if (isAnn && c0 !== c1) return; const dd = (g - m0) * size - d, q = Math.abs(dd) + pen + (c0 !== c1 ? 4 : 0); if (Math.abs(dd) < tol && (!best || q < best.q)) best = { dd, g, q }; })); return best; };
        // ÉCARTS ÉGAUX : sur la même rangée, propose de poser la menuiserie à la MÊME distance d'une voisine qu'un écart déjà présent
        // (ex. une au milieu, une à droite -> la 3e à gauche au même écart). Deux barres orange « = 1,20 m » montrent les écarts égaux.
        const rowB = me ? others.filter(b => Math.abs((b.y + b.h / 2) - (me.y + me.h / 2)) < Math.max(b.h, me.h) / 2).sort((a, b) => a.x - b.x) : [];
        const gaps = []; rowB.forEach((a, k) => { const b = rowB[k + 1]; if (b && b.x - (a.x + a.w) > 0.004) gaps.push({ g: b.x - (a.x + a.w), x0: a.x + a.w }); });
        const eqSnap = (d, Wp) => { let best = null; gaps.forEach(G => rowB.forEach(O => [O.x + O.w + G.g, O.x - G.g - me.w].forEach((c, side) => { const dd = (c - me.x) * Wp - d;
          if (Math.abs(dd) < 9 && (!best || Math.abs(dd) < Math.abs(best.dd))) best = { dd, G, x0: side ? c + me.w : O.x + O.w }; }))); return best; };
        const gapBar = (x0, g, y) => { const d = el.ownerDocument.createElement('div'); d.className = 'pg-guide pg-gap'; d.style.left = (x0 * 100).toFixed(3) + '%'; d.style.width = (g * 100).toFixed(3) + '%'; d.style.top = (y * 100).toFixed(3) + '%';
          d.innerHTML = '<span>= ' + (Math.round(g * r.W * r.mmPx / 10) / 100).toFixed(2).replace('.', ',') + ' m</span>'; wrap.appendChild(d); };
        const cote = (x0, x1, y) => { if (x1 - x0 < 0.004) return; const d = el.ownerDocument.createElement('div'); d.className = 'pg-guide pg-cote'; d.style.left = (x0 * 100).toFixed(3) + '%'; d.style.width = ((x1 - x0) * 100).toFixed(3) + '%'; d.style.top = (y * 100).toFixed(3) + '%';
          d.innerHTML = '<span>' + (Math.round((x1 - x0) * r.W * r.mmPx / 10) / 100).toFixed(2).replace('.', ',') + ' m</span>'; wrap.appendChild(d); };
        const FC = forceur(sx, sy), sansV = isObj && /^(descente|lambreq)$/.test(so.type) || isAnn, aide = tabS && !sansV ? doc.createElement('div') : null; if (aide) { aide.className = 'pg-force'; aide.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 8l4-5 4 5M8 16l4 5 4-5M12 4v16"/></svg><span></span>'; wrap.appendChild(aide); }
        const mv = e2 => { const X0 = Math.abs(e2.clientX - sx), Y0 = Math.abs(e2.clientY - sy), force = tabS && !sansV && FC(e2.clientX, e2.clientY), ax = !tabS ? '' : !force ? 'h' : X0 < Math.max(18, Y0 * 0.3) ? 'v' : '';   // au doigt : guidé sur sa ligne ; un geste franc vers le haut ou le bas la quitte
          if (aide) { const pres = !force && Y0 > 8; aide.classList.toggle('on', force || pres); aide.classList.toggle('ok', !!force); aide.lastChild.textContent = force ? 'Hauteur libre' : 'Continue pour changer sa hauteur'; }
          const vfree = tabS ? force : isObj || e2.shiftKey; dx = ax === 'v' ? 0 : e2.clientX - sx; dy = vfree ? e2.clientY - sy : 0; fx = fy = null; wrap.querySelectorAll('.pg-guide').forEach(g => g.remove());
          snx = sny = false; libre = !!e2.altKey;
          const Wp = wrap.getBoundingClientRect().width, Hp = wrap.getBoundingClientRect().height, traits = () => {   // GRANDS TRAITS : angles des murs, bords des menuiseries, seuils, dalles, autres objets
            const bxs = ax === 'v' ? null : snap(dx, mesX, GX, Wp), eqs = isAnn || ax === 'v' ? null : eqSnap(dx, Wp);
            if (eqs && (!bxs || Math.abs(eqs.dd) <= Math.abs(bxs.dd) + 2)) { dx += eqs.dd; snx = true; const yb = me.y + me.h + 0.025; gapBar(eqs.G.x0, eqs.G.g, yb); gapBar(eqs.x0, eqs.G.g, yb); }
            else if (bxs) { dx += bxs.dd; fx = bxs.g; snx = true; guide('v', bxs.g); }
            if (vfree) { const bys = snap(dy, mesY, GY, Hp); if (bys) { dy += bys.dd; fy = bys.g; sny = true; guide('h', bys.g); } }
            return snx || sny; };
          const dT = me && !libre && (tabS || isAnn || dalle) && traits();   // au doigt, et pour un garage, une véranda, un balcon ou un palier : les grands traits d'abord ; à la souris, un objet s'accroche d'abord par son point de base
          if (tabS && isObj && HZO && so.mp && !snx) { const mg = so.mp.dg != null ? +so.mp.dg : 0, d = dx / Wp * mPx, g1 = Math.round((mg - d) * 20) / 20; dx = (mg - g1) / mPx * Wp; snx = true; }   // posé devant une menuiserie : de 5 en 5 cm
          const O = ref && !libre && !dT && !isAnn && !(HZO && isObj && so.mp) ? osq(ref[0] + dx / Wp, ref[1] + dy / Hp, ref, EXK) : null; osShow(O);
          if (O) { if (ax !== 'v') { dx = (O.fx - ref[0]) * Wp; snx = true; } if (vfree) { dy = (O.fy - ref[1]) * Hp; sny = true; } }
          else if (me && !libre && !dT && !tabS && !isAnn) traits();
          const tf = 'translate(' + dx / zf() + 'px,' + dy / zf() + 'px)'; bx.style.transform = tf; bx.classList.add('drag');
          if (me && r.fe) { const wr = wrap.getBoundingClientRect(), ow = isAnn && mv0 != null ? mv1 - mv0 : typeof i === 'number' && MNa[i] && +MNa[i].w > 0 ? +MNa[i].w * 1000 / (r.W * r.mmPx) : me.w,   // menuiserie : cotes au TABLEAU (volets non compris)
              L0 = (isAnn && mv0 != null ? mv0 : me.x + (me.w - ow) / 2) + dx / wr.width, y0 = Math.max(0.012, me.y + dy / wr.height - 0.028); cote(r.fe[0], L0, y0); cote(L0 + ow, r.fe[1], y0); }
          if (ref) { const wr = wrap.getBoundingClientRect(); if (!(tabS && isObj && HZO)) bShow(ref[0] + dx / wr.width, ref[1] + dy / wr.height); }
          if (isObj) { if (!bx.classList.contains('pg-ghb')) { bx.classList.add('pg-ghb'); wrap.classList.add('pg-bdrag'); if (me) ghostBg(bx, me); MB.forEach(([e3, b3]) => { e3.classList.add('pg-ghb'); ghostBg(e3, b3); }); }   // SPECTRE : l'objet (et son bloc) là où il atterrira
            MB.forEach(([e3]) => { e3.style.transform = tf; }); const W = wrap.getBoundingClientRect().width, H = wrap.getBoundingClientRect().height, dmx = dx / W * mPx, dmy = -dy / H * r.H * r.mmPx / 1000;
            if (sp) sp.textContent = lbl0 + (MB.length ? ' + bloc' : '') + ' · ↔ ' + f2(dmx) + ' m' + (Math.abs(dmy) > 0.004 ? ' · ↕ ' + f2(dmy) + ' m' : ''); } };
        const up = () => { doc.removeEventListener('mousemove', mv); doc.removeEventListener('mouseup', up); bx.classList.remove('drag'); wrap.querySelectorAll('.pg-guide').forEach(g => g.remove()); osShow(null); if (bpt) bpt.remove(); if (aide) aide.remove();
          if (Math.abs(dx) < 3 && Math.abs(dy) < 3) { bx.style.transform = ''; wrap.classList.remove('pg-bdrag'); [bx].concat(MB.map(q => q[0])).forEach(e3 => { e3.classList.remove('pg-ghb'); e3.style.transform = ''; e3.style.backgroundImage = ''; }); if (sp) sp.textContent = lbl0; const r2 = row(i); if (r2) { r2.classList.add('pg-hot'); r2.scrollIntoView({ block: 'center', behavior: 'smooth' }); const inp = r2.querySelector('[data-m="w"]'); if (inp) inp.focus(); } return; }
          const mm = v => Math.round(v * k * r.mmPx * 10) / 10; bridge.moveMenu && bridge.moveMenu(vk, i, mm(dx), -mm(dy), { x: snx, y: sny, libre }); };
        doc.addEventListener('mousemove', mv); doc.addEventListener('mouseup', up); });
      bx.addEventListener('dblclick', ev => { ev.preventDefault(); ev.stopPropagation(); openIt(i); }); });
    // ouvrir = sa carte dépliée (objet) / sa ligne du tableau (menuiserie)
    function openIt(i) { const n = oN(i); if (n >= 0) { objOpen.add(n); pgSel = { k: 'obj', i: n }; render(host, bridge); const c = host.querySelector('.pg-ocard[data-oi="' + n + '"]'); if (c) { c.classList.add('pg-sel'); c.scrollIntoView({ block: 'center', behavior: 'smooth' }); } return; }
      if (typeof i !== 'number') return; pgSel = { k: 'menu', vk, i }; const r2 = row(i); if (r2) { r2.classList.add('pg-hot'); r2.scrollIntoView({ block: 'center', behavior: 'smooth' }); const inp = r2.querySelector('[data-m="w"]'); if (inp) inp.focus(); } }
    const ctxMenu = (i, x, y) => { const doc = el.ownerDocument; doc.querySelectorAll('.pg-ctx').forEach(e => e.remove()); const n = oN(i), isO = n >= 0; if (!isO && typeof i !== 'number') return;
      const nm = isO ? onm(n) : (((MNa[i] || {}).ref) || 'M' + (i + 1)) + ' · ' + (FAC_TYPES[(MNa[i] || {}).type] || 'Menuiserie'), m = doc.createElement('div'); m.className = 'pg-ctx';
      m.style.left = x + 'px'; m.style.top = y + 'px'; m.innerHTML = '<b>' + esc(nm) + '</b><button data-c="open">✏ Ouvrir ' + (isO ? 'sa carte' : 'sa ligne') + '</button><button data-c="dup">⧉ Dupliquer</button>' + (!isO ? '<button data-c="spread">↔ Répartir ce niveau</button>' : '') + '<button data-c="del" class="d">🗑 Retirer</button>';
      host.appendChild(m); const cl = () => { m.remove(); doc.removeEventListener('mousedown', out, true); doc.removeEventListener('keydown', esq, true); }, out = e => { if (!m.contains(e.target)) cl(); }, esq = e => { if (e.key === 'Escape') cl(); };
      setTimeout(() => { doc.addEventListener('mousedown', out, true); doc.addEventListener('keydown', esq, true); }, 0);
      m.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { const c = b.dataset.c; cl();
        if (c === 'open') openIt(i);
        else if (c === 'dup') { pgSel = isO ? { k: 'obj', i: n } : { k: 'menu', vk, i }; const KE = (doc.defaultView || window).KeyboardEvent; ['c', 'v'].forEach(k => doc.dispatchEvent(new KE('keydown', { key: k, ctrlKey: true, bubbles: true, cancelable: true }))); }
        else if (c === 'spread') { const nv = q => q && q.niv != null && q.niv !== '' ? String(q.niv) : '0', lv = nv(MNa[i]); bridge.spread && bridge.spread(vk, MNa.map((q, k) => nv(q) === lv ? k : -1).filter(k => k >= 0)); }
        else if (c === 'del') { const b2 = isO ? host.querySelector('.pg-ocard[data-oi="' + n + '"] [data-a="objDel"]') : (row(i) || { querySelector: () => null }).querySelector('[data-a="delm"]'); if (b2) b2.click(); } }); };
  }
  // DOIGT : dit si on « force » vers le haut ou le bas. Un geste franc suffit (la dérive naturelle d'un long geste horizontal ne compte pas) ; revenu tout près de la ligne, il s'y raccroche.
  function forceur(x0, y0, seuil) { const S = seuil || 26; let ax = x0, ay = y0, on = false; return (x, y) => { if (on) { if (Math.abs(y - y0) < 9) { on = false; ax = x; ay = y; } return on; } const m = Math.abs(x - ax) - 12; if (m > 0) { ax += x > ax ? m : -m; ay += (y - ay) * Math.min(1, m / 30); } if (Math.abs(y - ay) > S) on = true; return on; }; }
  function shotRepaint(host, bridge) { const el = host && host.querySelector('.pg-shot'); if (el && shotCache[el.dataset.shot]) paintShot(host, bridge, el, shotCache[el.dataset.shot]); }
  function refreshShot(host, bridge) {
    const el = host && host.querySelector('.pg-shot'); if (!el || !bridge.shot) return; const key = el.dataset.shot, [vk, row] = key.split('|'), tok = ++shotTok;
    if (shotCache[key] && !el.querySelector('.pg-shw')) paintShot(host, bridge, el, shotCache[key]);
    Promise.resolve(bridge.shot(vk, +row)).then(r => {
      if (tok !== shotTok || !el.isConnected) return;
      if (!r || !r.url) { if (!el.querySelector('.pg-shw')) el.innerHTML = '<div class="pg-wait">Plan pas encore dessiné.</div>'; return; }
      if (el.querySelector('.pg-shb.drag, .pg-knee.drag, .pg-ohd.drag')) return; shotCache[key] = r; paintShot(host, bridge, el, r);
    });
  }
  // tableau des surfaces d'ITE / D3 (rempli après chaque génération des plans : G0.surf)
  function surfHtml(G0) {
    const S = G0.surf || {}, f2 = v => (Math.round((+v || 0) * 100) / 100).toFixed(2).replace('.', ','), FN = { ite: 'ITE', d3: 'Enduit D3' }, tot = {};
    const rows = []; PG_VIEWS.forEach(([vk, nm]) => (S[vk] || []).forEach(r => { rows.push('<tr><td>' + esc(nm) + '</td><td>' + esc(r.vol) + '</td><td><span class="pg-sf ' + r.fin + '">' + FN[r.fin] + '</span></td><td>' + f2(r.brut) + '</td><td>' + (r.ouv > 0 ? '− ' + f2(r.ouv) + ' <small>(' + r.nb + ')</small>' : '—') + '</td><td><b>' + f2(r.net) + '</b></td><td>' + f2(r.ret) + '</td></tr>');
      const t = tot[r.fin] || (tot[r.fin] = { brut: 0, ouv: 0, net: 0, ret: 0 }); ['brut', 'ouv', 'net', 'ret'].forEach(k => { t[k] += +r[k] || 0; }); }));
    if (!rows.length) return '<div class="pg-note">Aucune face avec ITE ou enduit D3 pour l’instant : choisis la finition des faces ci-dessous.</div>';
    return '<table class="pg-tab pg-surf"><thead><tr><th>Face</th><th>Volume</th><th>Finition</th><th title="surface du mur à traiter, au-dessus du rail de départ">Brute (m²)</th><th title="menuiseries déduites (nombre)">Menuiseries (m²)</th><th>Nette (m²)</th><th title="retours de tableaux : 2 jambages + linteau de chaque baie (mètres linéaires)">Retours (ml)</th></tr></thead><tbody>' + rows.join('') + '</tbody><tfoot>' +
      Object.keys(tot).map(k => '<tr><td colspan="3"><b>Total ' + FN[k] + '</b></td><td>' + f2(tot[k].brut) + '</td><td>' + (tot[k].ouv > 0 ? '− ' + f2(tot[k].ouv) : '—') + '</td><td><b class="pg-sf-tot">' + f2(tot[k].net) + ' m²</b></td><td>' + f2(tot[k].ret) + ' ml</td></tr>').join('') + '</tfoot></table>';
  }
  function refreshNotes(host, bridge) {
    if (!host || !bridge.data()) return;
    refreshShot(host, bridge);
    const G0 = bridge.data();
    host.querySelectorAll('[data-surf]').forEach(el => { el.innerHTML = surfHtml(G0); });
    host.querySelectorAll('[data-mlib]').forEach(el => { const [vk, i] = el.dataset.mlib.split('|'), t = (bridge.notes(vk) || [])[+i], m = ((G0.vues[vk] || {}).menus || [])[+i];
      el.innerHTML = '<span class="pg-thw"></span><span class="pg-tht">' + esc(t ? t : '') + '</span>';
      if (!m || !bridge.preview) return; const key = [m.type, m.w, m.h, m.vt || '', m.vol || ''].join('|'), wrap = el.querySelector('.pg-thw');
      const put = u => { if (u && wrap.isConnected) wrap.innerHTML = '<img class="pg-th" src="' + u + '" alt="">'; };
      if (thumbCache[key]) return put(thumbCache[key]);
      Promise.resolve(bridge.preview(m)).then(r => { if (r && r.url) { thumbCache[key] = r.url; put(r.url); } });
    });
  }
  const objOpen = new Set(); let objLastN = -1;   // cartes d'objets dépliées (④) : les autres sont repliées en une ligne
  // ④ TABLETTE : un seul geste à la fois, le même pour tous les objets. 'move' = on déplace (✥), 'etir' = on étire (une flèche par bord, rien d'autre)
  let objGeste = 'move', objExact = false;
  // tailles courantes de chaque forme de chien assis ; ses menuiseries repartent de zéro en quittant le trapèze
  function lucForme(o) { const D = LUC_D[o.forme] || {}; if (o.forme !== 'trapeze') { if (o.Lh != null) ['nf', 'fc', 'fl', 'fh', 'Lh'].forEach(c => delete o[c]), o.pente = 45; if (o.mat === 'ardoise') o.mat = 'enduit'; } Object.keys(D).forEach(c => { o[c] = D[c]; }); if (o.forme === 'fronton' && (o.mat || 'enduit') === 'enduit') o.mat = 'pierre'; }
  // les formes, dessinées (tablette)
  const LUC_I = [['chien', 'Chien assis', 'M4 28 40 28M10 28V15L22 5 34 15V28M17 26V17H27V26Z'], ['trapeze', 'Trapèze', 'M2 28H42M5 28 12 8H32L39 28M14 24V13H22V24ZM22 24V13H30V24Z'], ['fronton', 'À fronton', 'M4 28H40M9 28V13H6L22 3 38 13H35V28M17 26V16H27V26Z'], ['passante', 'Passante', 'M2 20H10M34 20H42M10 30V14L22 5 34 14V30M17 26V16H27V26Z'], ['gerbiere', 'Gerbière', 'M2 18H10M34 18H42M10 30V13L22 4 34 13V30M15 30V15H29V30M22 15V30'], ['mur', 'Petit pignon', 'M2 20H10V15L22 5 34 15V20H42M10 15V30M34 15V30'], ['rampe', 'Mur qui monte', 'M2 20H10V9H34V20H42M8 9H36'], ['bas', 'Toit plus bas', 'M2 12H12V23H32V12H42M12 12V4M32 12V4']];
  // menuiseries d'un chien assis : combien, collées ou espacées, volets, taille
  const lucFenUI = (o, i, fld) => { const F = lucFens(o), n = F ? F.length : 1, bt = (k, v, l, on) => '<button type="button" data-lset="' + i + '|' + k + '|' + v + '"' + (on ? ' class="on"' : '') + '>' + l + '</button>', gr = (t, h) => '<div class="pg-span pg-cale pg-lucn"><span>' + t + '</span>' + h + '</div>', c = o.fc || (o.forme === 'trapeze' ? 'col' : 'esp'), v = o.fv || '';
    return gr('Menuiseries', [0, 1, 2, 3, 4].map(k => bt('nf', k, k || 'Aucune', n === k)).join('')) + (n > 1 ? gr('Entre elles', bt('fc', 'col', 'Collées', c === 'col') + bt('fc', 'esp', 'Espacées', c === 'esp')) : '') +
      (n ? gr('Volets', bt('fv', '', 'Sans', !v) + bt('fv', 'bat', 'Battants', v === 'bat') + bt('fv', 'vr', 'Roulants', v === 'vr')) : '') + (F && n ? fld(i, 'fl', 'Largeur d’une (m)', Math.round(F[0].w * 100) / 100, 'largeur de chaque menuiserie') + fld(i, 'fh', 'Hauteur (m)', Math.round(F[0].h * 100) / 100, 'hauteur des menuiseries') : ''); };
  const ETIR = o => { const t = o.type, m = o.motif, ld = o.land !== '' && o.land != null && isFinite(+o.land);
    if (t === 'escalier') return (o.dir || 'mur') === 'mur' ? 'l r' : o.mp || ld ? 'b' : 't b';
    if (t === 'pierre') return /^(genoise|corniche|bandeau|soub)$/.test(m) ? 'l r' : /^ch[gd]$/.test(m) ? (o.sens === 'h' ? 'l r' : 'h b') : m === 'colomb' && o.sens ? (o.sens === 'h' ? 'l r' : 'h b') : 'l r h b';
    if (t === 'lib') return 'l r h b'; if (t === 'renf' || t === 'cheminee') return 'l r h'; if (t === 'fronton') return o.pid ? 'h' : 'l r h';
    if (t === 'lucarne') return o.forme === 'bas' || o.forme === 'rampe' ? 'l r h' : o.forme === 'trapeze' ? 'l r h w' : 'l r k lf lk'; return t === 'descente' ? '' : 'l r'; };
  const dessusEt = o => /^(balcon|palier|escalier|renf|marquise|auvent|bow|porteaf)$/.test(o.type);   // s'étire aussi sur la vue de dessus
  const gesteSw = () => '<button type="button" class="pg-ges" data-ges="1" aria-label="Changer : déplacer ou étirer"><span' + (objGeste === 'move' ? ' class="on"' : '') + '>✥ Déplacer</span><span' + (objGeste === 'etir' ? ' class="on"' : '') + '>⤢ Étirer</span></button>';
  const FLECHE = v => '<svg viewBox="0 0 24 24" width="28" height="28"' + (v ? ' style="transform:rotate(90deg)"' : '') + '><path d="M8 6 2 12l6 6M16 6l6 6-6 6M3 12h18" fill="none" stroke="#10141d" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  let objVue = 'facade', poseFull = false, objVu = -1;   // ④ sur TABLETTE : un seul grand plan à la fois (façade ou vue de dessus) ; pose guidée en plein écran ; objet tout juste posé (sa carte est amenée à l'écran)
  let maisonVue = 'dessus';   // ② : panneau de droite = volumes vus de dessus, ou le plan de la façade affichée (DP4)
  let pgSel = null, pgClip = null;
  const apOpen = new Set();   // ③ : réglages d'appui dépliés (clé « vue|n° »)   // Ctrl+C / Ctrl+V : ligne (menuiserie) ou carte (objet) choisie au clic ; contenu copié (garde d'une façade à l'autre)
  let barSt = '';   // style imposé à la prochaine barrière posée (clôture → grillage, portail…)
  // ▣ TOURS DE MENUISERIE : ceux qu'on ajoute reprennent les réglages du dernier (largeur, matière…) ; tourSel : celui qu'on règle (null = tous ceux de la façade)
  const TOUR0 = { t: 'enduit', l: 0.15, s: 'gdhb' }; let tourDer = null, tourSel = null, tourOuv = false, finSel = null;   // finSel : menuiserie choisie en ⑤ (null = toutes)
  function tourPose(MM, i, VO) { const m = MM[i]; if (encAv(m)) { encPut(m, false, null, VO); return; } encPut(m, false, MM.map(encAv).find(Boolean) || tourDer || TOUR0, VO); tourOuv = true; tourSel = null; }
  let objMode = null, objP1 = null, objKeep = null, objFreeze = null, objGcAsk = null, objPP = [];   // objPP : clics de pose sur le PLAN DE FAÇADE (fractions de l'image)   // objFreeze : cadrage du croquis figé pendant un glisser ; objGcAsk : { s: escalier, l: palier/balcon } -> question « relier les garde-corps ? »   // ③ Création d'objets : clic sur le croquis (balcon / palier : le mur ; escalier : bas puis haut)
  let curView = 'avant'; try { const v = localStorage.getItem('qlygocad.plansView'); if (v && OPP[v]) curView = v; } catch (e) { }
  // étapes : 1 Plan masse (commun) → 2 Maison & toiture → 3 Menuiseries → 4 Isolation & finitions (2 à 4 : par façade)
  const STEPS = [['masse', '① Plan masse'], ['maison', '② Maison & toiture'], ['menu', '③ Menuiseries'], ['obj', '④ Objets'], ['fin', '⑤ Isolation & finitions'], ['pret', '🚦 Validation']];
  let curStep = 'masse', pmSel = -1, pmNext = false, stepPicked = false; try { const v = localStorage.getItem('qlygocad.plansStep'); if (v && STEPS.some(x => x[0] === v)) curStep = v; } catch (e) { }
  const vName = vk => (PG_VIEWS.find(x => x[0] === vk) || [vk, vk])[1];
  // SOUS-SOL (niveau -1) : M.ss = { on, h (m sous le niveau 0), f: { avant: true… } = faces où il est APPARENT (terrain au niveau du sous-sol) }
  const ssOf = M => (M && M.ss && M.ss.on && +M.ss.h > 0) ? M.ss : null;
  // ⑤ PRÊT DP : la liste de contrôle, rangée par étape ; clic sur une ligne = aller la régler
  function pretSec(G0, CK, nBloc) {
    const esc2 = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const PS = pretState(G0), fin = PS === 'final', when = G0.pret ? new Date(G0.pret.at) : null, OK = dpOk(G0), BL = CK.filter(x => x.k === 'bloc'), WN = CK.filter(x => x.k !== 'bloc');
    const SN = k => ((STEPS.find(x => x[0] === k) || [k, k])[1]).replace(/^[①②③④⑤]\s*/, ''), SNUM = k => ((STEPS.find(x => x[0] === k) || [''])[1] || '').charAt(0);
    const li = (x, cls) => '<li class="' + cls + '" data-go="' + x.step + '|' + (x.vk || '') + '" title="Aller le régler"><span class="pg-vst">' + SNUM(x.step) + '</span>' + esc2(x.txt) + (x.act === 'teinte' ? ' <button data-a="tntPick" class="pg-vbt" title="Ouvrir le nuancier (STO, Parex, PRB…)">🎨 Choisir la teinte</button>' : x.act === 'pmsuit' ? ' <button data-a="pmSuit" class="pg-vbt" title="Refaire la maison aux cotes du plan masse">📐 Reprendre le plan masse</button>' : '') + '<span class="pg-pret-go">→</span></li>';
    let h = '<section class="pg-s pg-pret"><h3>🚦 Validation des plans <small>avant d’exporter DP2 (plan masse), DP3 (coupe) et DP4 (façades) · à gauche ce qui est bon, à droite ce qui bloque · clic sur une ligne = y aller</small></h3>';
    h += '<div class="pg-pret-sum ' + (nBloc ? 'bloc' : 'ok') + '">' + (nBloc ? '⛔ <b>' + nBloc + ' point' + (nBloc > 1 ? 's' : '') + ' à régler</b> avant de pouvoir valider — l’export DP2 / DP3 / DP4 est bloqué'
      : fin ? '✅ <b>Plans validés</b>' + (when && !isNaN(when) ? ' le ' + when.toLocaleDateString('fr-FR') + ' à ' + when.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '') + ' — prêts pour la DP'
      : PS === 'modif' ? '✎ <b>Plans modifiés depuis la validation</b> — tout est au vert, revalide-les'
      : '✅ <b>Tout est au vert</b> — tu peux valider les plans') + '</div>';
    h += '<div class="pg-v2"><div class="pg-vg"><h4>✅ Points bons <b>' + OK.length + '</b></h4>' + (OK.length ? '<ul>' + OK.map(x => li(x, 'ok')).join('') + '</ul>' : '<div class="pg-mut">Rien encore.</div>') + '</div>' +
      '<div class="pg-vr' + (BL.length ? '' : ' vide') + '"><h4>⛔ Points bloquants <b>' + BL.length + '</b></h4>' + (BL.length ? '<ul>' + BL.map(x => li(x, 'bloc')).join('') + '</ul>' : '<div class="pg-vnone">Aucun point bloquant 👍</div>') +
      (WN.length ? '<h5>⚠ À vérifier (n’empêche pas la validation)</h5><ul>' + WN.map(x => li(x, 'warn')).join('') + '</ul>' : '') + '</div></div>';
    h += '<div class="pg-pret-act">' + (fin ? '<button data-a="pretNo" class="pg-add" title="Les plans ne sont plus marqués validés (ils le redeviennent en revalidant)">↺ Rouvrir les plans</button>'
      : '<button data-a="pretOk" class="pg-add pg-pret-btn"' + (nBloc ? ' disabled title="Il reste des points rouges à régler"' : ' title="Marque les plans comme VALIDÉS : export DP autorisé (et, plus tard, affichage dans l’aperçu du dossier QLYGO)"') + '>✔ Valider les plans pour la DP</button>') + '</div></section>';
    return h;
  }
  // EMPRISE AU SOL calculée toute seule (G0.emp, voir pgEmpAuto dans app-poc.js) : avant / après travaux / créée
  function empBox(G0) {
    const e = G0 && G0.emp, f = v => (Math.round((+v || 0) * 100) / 100).toFixed(2).replace('.', ',') + ' m²';
    if (!e) return '<div class="pg-ctl pg-emp"><b>📐 Emprise au sol</b> <span class="pg-mut">calculée toute seule dès que la maison est connue (plan masse validé ou volumes de ②)</span></div>';
    return '<div class="pg-ctl pg-emp" title="Recalculée à chaque changement : contour de la maison, épaisseurs d’ITE et d’enduit D3 trait par trait, zones découpées, volumes en projet. Reportée dans l’encadré « Emprise au sol » des pages et dans les champs Avant / Créée / Après."><b>📐 Emprise au sol <small>automatique</small></b>' +
      '<div class="pg-empg"><span>Avant travaux<b>' + f(e.avant) + '</b></span><span>Après travaux<b>' + f(e.apres) + '</b></span><span class="c">Emprise créée<b>' + f(e.apres - e.avant) + '</b></span></div>' +
      '<span class="pg-mut">' + (e.src === 'pm' ? 'contour du ① plan masse' : 'volumes de ② (plan masse pas encore validé)') + ' · ITE / enduit : + ' + f(e.iso) + (e.proj > 0 ? ' · volumes en projet : + ' + f(e.proj) : '') + '</span></div>';
  }
  // TABLETTE : la colonne de réglages garde sa hauteur quand on touche un bouton (elle ne remonte plus en haut), tant qu'on reste dans la même étape et le même onglet
  function render(host, bridge) {
    const T = host && bridge && bridge.tablet && bridge.tablet() && (curStep === 'obj' || curStep === 'fin'), cle = T ? curStep + '|' + (curStep === 'fin' ? tbFinTab : tbObjTab) : '', s0 = T && host.__cle === cle && objVu < 0 ? host.querySelector('.pg-sl') : null, top = s0 ? s0.scrollTop : 0;
    const T23 = host && bridge && bridge.tablet && bridge.tablet() && (curStep === 'maison' || curStep === 'menu'), t23 = T23 ? (host.querySelector('.pg-scroll') || {}).scrollTop || 0 : 0;
    render0(host, bridge); if (host) host.__cle = T ? curStep + '|' + (curStep === 'fin' ? tbFinTab : tbObjTab) : ''; if (top && host.__cle === cle) { const s1 = host.querySelector('.pg-sl'); if (s1) s1.scrollTop = top; }
    // ② et ③ : pareil (retour de la 3D, plan redessiné…), tant que l'étape, l'onglet et la menuiserie choisie ne changent pas
    if (host) { const ou = () => { const t = host.querySelector('.tb-tnav .on'), r = host.querySelector('tr.tb-msel'); return curStep + '|' + (t ? t.dataset.tt : '') + '|' + (r ? r.dataset.i : ''); }, sc = T23 ? host.querySelector('.pg-scroll') : null, k = sc ? ou() : ''; if (sc && t23 && !sc.scrollTop && host.__cle23 === k) sc.scrollTop = t23; host.__cle23 = k; }
  }
  function render0(host, bridge) { if (bridge) pmPV = bridge.prises || null;
    if (!host) return; hidePreview();
    const G0 = bridge.data(); if (!G0) { host.innerHTML = '<div class="pg-wait">Connexion à l’éditeur QlygoCAD…</div>'; return; }
    const M = G0.maison; if (M.rail == null) M.rail = 0.2; if (!M.faitage) M.faitage = 'x'; if (M.d3 == null) M.d3 = 0.01;
    if (M.T == null || (+M.T === 0.2 && !M.Tm)) M.T = 0.19;   // gouttière : 0,19 par défaut (ancien défaut 0,20 repris), modifiable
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
    // soubassement PAR FAÇADE (terrain en pente : la maison reste droite, c'est le sol qui descend) ; vide = le soubassement général
    // TABLETTE : une gouttière par côté, mesurée du sol (les mêmes nombres que sur les photos). Elles diffèrent : une question, le terrain ou le toit.
    const gutRow = () => { const g = gutGet(M), S = gutF(M), CO = { avant: 'avant', arriere: 'arrière', 'pignon-g': 'pignon gauche', 'pignon-d': 'pignon droit' }, OU = { avant: 'devant', arriere: 'derrière', 'pignon-g': 'côté pignon gauche', 'pignon-d': 'côté pignon droit' }, pl = M.toit === 'plat', d = Math.round((g.b - g.a) * 100), bas = d < 0 ? S[1] : S[0], toit = M.egM === 'toit' && egToit(M);
      const c = (k, l, v, t) => '<label class="pg-f" title="' + esc(t) + '"><span>' + l + '</span><div><input type="number" step="0.05" min="0" data-gut="' + k + '" value="' + v + '"><em>m</em></div></label>', nom = pl ? 'Haut du mur ' : 'Gouttière ', T = 'du sol jusqu’à la gouttière, de ce côté de la maison : la même hauteur que sur la photo';
      return '<div class="pg-gutd">Mesurées depuis le sol, comme sur les photos</div>' + c('a', nom + CO[S[0]], g.a, T) + c('b', nom + CO[S[1]], g.b, T) + (pl ? '' : c('hf', 'Faîtage', g.hf, 'du sol jusqu’en haut du toit')) +
        (d && egToit(M) ? '<div class="pg-gutq"><b>' + Math.abs(d) + ' cm de moins ' + OU[bas] + '. Pourquoi ?</b><button data-eg="sol" class="' + (toit ? '' : 'on') + '">⛰ Le sol est plus haut ' + OU[bas] + '</button><button data-eg="toit" class="' + (toit ? 'on' : '') + '">🏠 Le toit descend plus bas ' + OU[bas] + '</button></div>' : ''); };
    const hsfRow = () => { const F = M.hsF || {}, on = Object.keys(F).some(k => F[k] !== '' && F[k] != null);
      return '<details class="pg-hsf"' + (on ? ' open' : '') + '><summary title="si le terrain est en pente : un soubassement différent sur chaque façade (ex. 1 m côté pignon gauche, 0 côté pignon droit) ; la maison reste DROITE, le terrain est dessiné en pente sur les façades entre les deux">⛰ Soubassement par façade' + (on ? ' ✓' : '') + '</summary><div class="pg-hsfg">' +
        PG_VIEWS.map(([k, nm]) => '<label>' + nm + '<input type="number" step="0.05" min="0" data-hsf="' + k + '" value="' + (F[k] === '' || F[k] == null ? '' : F[k]) + '" placeholder="' + (+M.Hs || 0) + '"></label>').join('') +
        '</div><div class="pg-hsfk"><b>Pente du terrain</b> <small class="pg-mut">(de … à …, en m depuis le bord gauche vu de dehors ; vide = toute la façade — ex. la pente démarre après la véranda. Aussi : glisse les ◆ orange sur l’aperçu de la façade)</small>' +
        PG_VIEWS.map(([k, nm]) => { const K = (M.hsK || {})[k] || {}; return '<label>' + nm + '<span><input type="number" step="0.05" min="0" data-hsk="' + k + '|a" value="' + (K.a == null ? '' : K.a) + '" placeholder="0"> à <input type="number" step="0.05" min="0" data-hsk="' + k + '|b" value="' + (K.b == null ? '' : K.b) + '" placeholder="fin"></span></label>'; }).join('') +
        '</div><small class="pg-mut">vide = soubassement général. Une façade vide entre deux façades différentes reçoit un terrain EN PENTE.</small></details>'; };
    // débord de toit PAR FAÇADE (ex. grand débord devant / derrière, aucun sur les pignons) ; vide = le débord commun
    const dsRow = () => { const S = M.Ds || {}, ok = M.toit === '2pans' || M.toit === '1pan', on = ok && Object.keys(S).some(k => S[k] !== '' && S[k] != null);
      if (!ok) return '';
      return '<details class="pg-hsf pg-dsf"' + (on ? ' open' : '') + '><summary title="un débord différent sur chaque façade (ex. 50 cm devant et derrière, 0 sur les pignons) : plans DP4, coupe DP3 et 3D suivent">↔ Débord par façade' + (on ? ' ✓' : '') + '</summary><div class="pg-hsfg">' +
        PG_VIEWS.map(([k, nm]) => '<label>' + nm + '<input type="number" step="0.05" min="0" data-dsf="' + k + '" value="' + (S[k] === '' || S[k] == null ? '' : S[k]) + '" placeholder="' + (+M.D || 0) + '"></label>').join('') +
        '</div><small class="pg-mut">vide = le débord commun (' + (+M.D || 0) + ' m). Côté pignon : la rive ; côté gouttière : l’égout descend avec la pente.</small></details>'; };
    // réglages de la FORME du toit (vide = automatique) : faîtage décalé, noue du papillon, croupe de la demi-croupe, brisis de la mansarde
    const rpF = (k, lbl, hint, ph, unit) => '<label class="pg-f" title="' + esc(hint) + '"><span>' + lbl + ' <i>ⓘ</i></span><div><input type="number" step="' + (unit === '%' ? 1 : 0.05) + '" min="0" data-rp="' + k + '" value="' + (+M[k] > 0 ? M[k] : '') + '" placeholder="' + ph + '"><em>' + unit + '</em></div></label>';
    const roofPar = () => { const H = Math.max(0, (+M.Hf || 0) - (+M.He || 0)), C = M.faitage === 'y' ? +M.L || 0 : +M.P || 0, f2 = v => (Math.round(v * 100) / 100).toFixed(2).replace('.', ','), from = M.faitage === 'y' ? 'du pignon gauche' : 'de la face avant';
      if (M.toit === '2pans') return rpF('fx', 'Faîtage à', 'position du faîtage en travers de la maison, depuis ' + from + ' : 50 % = centré (vide) ; 30 % = pan court et raide de ce côté, long pan de l’autre (toit dissymétrique)', '50', '%');
      if (M.toit === 'papillon') return rpF('fx', 'Noue à', 'position de la noue (point bas, entre les deux pans) depuis ' + from + ' : 50 % = au milieu (vide). Les murs côté gouttière montent jusqu’au « faîtage » (point haut), la noue est à « l’égout ».', '50', '%');
      if (M.toit === 'demicroupe') return rpF('dc', 'Hauteur de croupe', 'hauteur de la petite croupe en haut de chaque pignon, sous le faîtage ; vide = automatique (1/3 de la hauteur du toit)', 'auto ' + f2(H / 3), 'm');
      if (M.toit === 'mansarde') return rpF('mh', 'Hauteur du brisis', 'brisis = partie basse, très raide, du toit à la Mansart (souvent avec lucarnes) : hauteur depuis l’égout ; vide = automatique (60 % de la hauteur du toit)', 'auto ' + f2(0.6 * H), 'm') + rpF('mr', 'Recul du brisis', 'distance horizontale entre le mur et le haut du brisis, où commence le terrasson (partie haute, peu pentue) ; vide = automatique', 'auto ' + f2(0.12 * C), 'm');
      return ''; };
    const numCm = (k, lbl) => '<label class="pg-f"><span>' + lbl + '</span><div><input type="text" inputmode="decimal" data-mcm="' + k + '" value="' + cm1(M[k]) + '"><em>cm</em></div></label>';
    const num = (k, lbl, hint) => '<label class="pg-f"' + (hint ? ' title="' + esc(hint) + '"' : '') + '><span>' + lbl + (hint ? ' <i>ⓘ</i>' : '') + '</span><div><input type="number" step="0.05" min="0" data-mk="' + k + '" value="' + (k === 'L' || k === 'P' ? maisonDim(G0, k) : M[k]) + '"><em>m</em></div></label>';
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
      const at = a.attach || 'libre', side = at === 'g' || at === 'd', XM = annExt(annHotes(a, M, A)), fld = (k, lbl, v, tip) => '<label' + (tip ? ' title="' + esc(tip) + '"' : '') + '>' + lbl + '<input type="number" step="0.05" data-n="' + k + '" value="' + r2(v) + '"></label>';
      return '<div class="pg-card pg-vcard" data-ni="' + i + '"><div class="pg-cr"><select data-n="nature" class="pg-nat' + (a.nature ? '' : ' pg-todo') + '" title="ce que c’est : garage, véranda, perron…">' + opt(NATS, a.nature || '') + '</select><input data-n="nom" value="' + esc(a.nom || '') + '" placeholder="Nom (facultatif)"><label class="pg-ck" title="décoché = volume NON isolé (garage…) : trait bleu vertical à la jonction"><input type="checkbox" data-n="ite"' + (a.ite !== false ? ' checked' : '') + '> isolé (ITE)</label><label class="pg-ck" title="coché = volume du PROJET : dessiné seulement APRÈS travaux (plans, plan masse, 3D) ; décoché = existant"><input type="checkbox" data-n="projet"' + (a.projet ? ' checked' : '') + '> projet</label><button data-a="deln" title="Retirer">✕</button></div>' +
        '<div class="pg-cg"><label class="pg-span">Collé<select data-n="attach" title="' + (a.nature === 'abri' ? 'un abri de jardin peut être posé librement dans la parcelle' : 'toujours collé à la maison (glisse-le sur le croquis ci-dessus ou sur l’élévation ③)') + '">' + opt(a.nature === 'abri' || at === 'libre' ? ATT : ATT.slice(0, 4), at) + '</select></label>' +
        fld('w', 'Largeur (m)', a.w, side ? 'largeur le long de la face avant' : '') + fld('d', side || at === 'libre' ? 'Profondeur (m)' : 'Avancée (m)', a.d, side ? 'profondeur vers l’arrière' : 'avancée / profondeur du volume') +
        (side ? fld('av', 'Dépasse devant (m)', XM.y0 - (+a.y || 0), 'de combien il dépasse DEVANT la face avant : 0 = au même nu ; 1 = 1 m plus en avant ; négatif = en retrait') :
          at === 'av' || at === 'ar' ? fld('x', TAB ? 'Depuis pignon G (m)' : 'Depuis bord G (m)', (+a.x || 0) - XM.x0, 'distance entre le pignon gauche de la maison (vu de la rue) et le volume') :
          fld('x', 'X (m)', a.x, 'depuis l’angle avant-gauche de la maison, vers la droite (négatif = à gauche)') + fld('y', 'Y (m)', a.y, 'depuis la face avant de la maison, vers l’arrière (négatif = plus en avant)')) +
        (side || at === 'av' || at === 'ar' ? '<div class="pg-algn"><span>Placer</span><div class="pg-algb">' + (side ? [['debut', '⇤ côté face avant'], ['centre', '⇔ centré'], ['fin', 'côté face arrière ⇥']] : [['debut', '⇤ côté pignon G'], ['centre', '⇔ centré'], ['fin', 'côté pignon D ⇥']]).map(o => '<button data-al="' + o[0] + '"' + (a.align === o[0] ? ' class="on"' : '') + ' title="' + (a.align === o[0] ? 'placement gardé si la maison change de taille — taper une distance à la main le libère' : 'place le volume puis ajuste en mètres si besoin') + '">' + o[1] + '</button>').join('') + '</div></div>' : '') +
        (a.toit === 'maison' ? '<label class="pg-span">Toit<select data-n="toit">' + opt(ROOFS_A, 'maison') + '</select></label><div class="pg-span pg-mut pg-stepm">🏠 Même hauteur d’égout et même débord que la maison ; le pan du toit est avancé jusqu’à ce mur et relié au faîtage (croupe / pignon élargis là où il affleure). ' + (M.toit === '2pans' || M.toit === '4pans' ? '' : '⚠ Possible seulement si la maison a un toit à 2 ou 4 pans.') + '</div></div></div>' :
        fld('he', 'H. égout (m)', a.he) + fld('hf', (a.toit === '1pan' ? 'H. haute (m)' : 'H. faîtage (m)'), a.hf, a.toit === '1pan' ? 'hauteur du haut de la pente, contre la maison' : '') + fld('D', 'Débord (m)', a.D != null && a.D !== '' ? a.D : M.D, 'débord du toit de CE volume (indépendant de la maison)') +
        '<label>Toit<select data-n="toit">' + opt(ROOFS_A, a.toit || '2pans') + '</select></label>' + (a.toit === '1pan' && at !== 'libre' ? '<label>Pente<span class="pg-mut pg-pente">vers l’extérieur</span></label>' : '<label>Faîtage<select data-n="faitage">' + opt(RIDGE, a.faitage || 'x') + '</select></label>') +
        '<label class="pg-ck pg-span" title="le toit de la maison continue au-dessus du volume (jusqu’à son faîtage) ; son pignon reste devant"><input type="checkbox" data-n="sousToit"' + (a.sousToit ? ' checked' : '') + '> toit de la maison prolongé au-dessus</label></div></div>');
    };
    const ssCol = () => { const S = M.ss || {}, on = !!S.on, f = S.f || {};
      return '<div class="pg-col pg-ss"><h4>Sous-sol <small>niveau -1</small></h4><label class="pg-ck" title="un niveau SOUS le rez-de-chaussée (garage enterré, cave…) : ses menuiseries (porte de garage…) se règlent en ③ avec Niveau = Sous-sol"><input type="checkbox" data-ss="on"' + (on ? ' checked' : '') + '> 🅢 Ajouter un sous-sol</label>' +
        (on ? '<label class="pg-f" title="profondeur du sol du sous-sol SOUS le niveau 0 (le sol / la route). Le soubassement reste au-dessus du niveau 0."><span>Profondeur sous le niveau 0 <i>ⓘ</i></span><div><input type="number" step="0.05" min="0" data-ss="h" value="' + (S.h == null ? '' : S.h) + '"><em>m</em></div></label>' +
          '<div class="pg-ssf" title="APPARENT = on le voit de ce côté (descente de garage…) : il est dessiné SOUS le trait de sol sur cette façade. Sinon il est enterré (invisible sur la façade).">Apparent sur :' + PG_VIEWS.map(([k, n]) => { const pp = (S.p || {})[k] || {}, nb = v => v == null || v === '' ? '' : v;
            return '<label class="pg-ck"><input type="checkbox" data-ssf="' + k + '"' + (f[k] ? ' checked' : '') + '> ' + n + '</label>' + (f[k] ? '<div class="pg-ssp' + (+pp.w > 0 ? '' : ' todo') + '"><span>' + (+pp.w > 0 ? 'partie visible' : '⚠ où est-il visible ?') + '</span><select data-ssp="' + k + '|ref" title="d’où se mesure la position de la partie visible (maison vue de face)">' + opt([['g', 'depuis le bord gauche'], ['d', 'depuis le bord droit'], ['c', 'centrée, décalée de']], pp.ref === 'd' || pp.ref === 'c' ? pp.ref : 'g') + '</select><label title="' + (pp.ref === 'c' ? 'décalage du milieu de la partie visible par rapport au milieu de la façade (+ = vers la droite, - = vers la gauche, 0 = centrée)' : 'distance depuis le bord ' + (pp.ref === 'd' ? 'DROIT' : 'GAUCHE') + ' de la maison (vue de face) jusqu’à la partie visible du sous-sol') + '"><input type="number" step="0.05"' + (pp.ref === 'c' ? '' : ' min="0"') + ' data-ssp="' + k + '|x" value="' + nb(pp.x) + '" placeholder="0"> m</label><label title="largeur de la partie visible (descente de garage, accès…) — vide = toute la façade">largeur <input type="number" step="0.05" min="0" data-ssp="' + k + '|w" value="' + nb(pp.w) + '" placeholder="toute"> m</label></div>' : ''); }).join('') + '</div>' : '') + '</div>'; };
    const menuRow = (m, i) => '<tr class="pg-mc" data-i="' + i + '" style="--oc:' + (MENU_COL[m.type] || '#888') + '"><td class="pg-ref">' + esc(m.ref || ('M' + (i + 1))) + '</td><td><select data-m="type">' + opt(Object.keys(FAC_TYPES).map(t => [t, FAC_TYPES[t]]), m.type) + '</select></td>' + (SHOWNIV ? '<td>' + ('<select data-m="niv" class="pg-niv' + (+m.niv > 0 ? ' up' : +m.niv < 0 && SSM ? ' ss' + ((SSM.f || {})[vk] ? '' : ' ko') : '') + '"' + (+m.niv < 0 && SSM && !(SSM.f || {})[vk] ? ' title="sous-sol ENTERRÉ sur cette face : la menuiserie n’est pas dessinée (coche « apparent » dans ② Maison)"' : '') + '>' + opt(NIVS, m.niv === 'sb' && SBON ? 'sb' : String(+m.niv < 0 && SSM ? -1 : Math.min(Math.max(0, +m.niv || 0), ET.length))) + '</select>') + '</td>' : '') +
      '<td><input type="number" step="0.05" data-m="w" value="' + m.w + '"></td><td>' + ((m.type === 'pf' || m.type === 'porte') && +M.hm > 0 ? (m.allLibre ? '<span class="pg-al"><input type="number" step="0.05" data-m="h" value="' + m.h + '" title="hauteur réglée à la main"><button data-a="realign" title="Monter jusqu’à la ligne des menuiseries">⤒</button></span>' : '<span class="pg-al on" title="monte jusqu’à la ligne des menuiseries (' + M.hm + ' m) — taper une hauteur la libère"><input type="number" step="0.05" data-m="h" value="' + m.h + '">📏</span>') : '<input type="number" step="0.05" data-m="h" value="' + m.h + '">') + '</td>' +
      '<td>' + (m.type === 'fenetre' || m.type === 'pf' ? '<select data-m="vt">' + opt(VT, m.vt == null ? '' : String(m.vt)) + '</select>' : '<span class="pg-mut">1</span>') + '</td><td>' + (m.type === 'fenetre' && +M.hm > 0 ? (m.allLibre ? '<span class="pg-al"><input type="number" step="0.05" data-m="all" value="' + m.all + '" title="allège réglée à la main"><button data-a="realign" title="Reposer sous la ligne des menuiseries">⤒</button></span>' : '<span class="pg-al on" title="alignée sous la ligne des menuiseries (' + M.hm + ' m) — taper une allège la libère"><input type="number" step="0.05" data-m="all" value="' + m.all + '">📏</span>') : '<input type="number" step="0.05" data-m="all" value="' + ((m.type === 'pf' || m.type === 'porte') && +M.hm > 0 && !m.allLibre ? Math.round(((HL[Math.min(+m.niv || 0, HL.length - 1)] || 0) - +M.hm) * 100) / 100 : m.all) + '">') + '</td>' +
      '<td><input type="number" step="0.05" data-m="x" value="' + (m.x === '' || m.x == null ? '' : m.x) + '" placeholder="auto"></td>' +
      '<td><select data-m="vol">' + opt(VOL, m.vol) + '</select></td>' +
      '<td><span class="pg-apc"><select data-m="appui">' + opt(APPUI, m.appui || '') + '</select>' + (m.appui ? '<button data-a="apx" class="pg-apb' + (apOpen.has(vk + '|' + i) ? ' on' : '') + '" title="Épaisseur, débord, saillie de l’appui et ce qu’il devient avec l’ITE">⚙</button>' : '') + '</span></td>' +
      '<td class="pg-lib" data-mlib="' + vk + '|' + i + '"></td><td><button data-a="delm" title="Retirer">✕</button></td></tr>' + (m.appui && apOpen.has(vk + '|' + i) ? apRow(m, i) : '');
    // réglages de l'APPUI (fenêtre) / du SEUIL (porte) : vide = valeur par défaut (gris)
    const apRow = (m, i) => { const fen = m.type === 'fenetre', nb = (k, lbl, d, tip) => '<label title="' + esc(tip) + '">' + lbl + '<input type="number" step="0.01" min="0" data-m="' + k + '" value="' + (m[k] === '' || m[k] == null ? '' : m[k]) + '" placeholder="' + d + '"><em>m</em></label>';
      return '<tr class="pg-mapd" data-i="' + i + '"><td colspan="20"><div class="pg-apd"><b>' + (fen ? '🪟 Appui' : '🚪 Seuil') + ' de ' + esc(m.ref || ('M' + (i + 1))) + '</b>' +
        nb('apEp', 'Épaisseur', fen ? 0.05 : 0.03, 'hauteur vue de face de l’appui') + nb('apDl', 'Débord de chaque côté', fen ? 0.04 : 0.02, 'ce qui dépasse à gauche ET à droite de la menuiserie') + nb('apSa', 'Saillie devant le mur', fen ? 0.05 : 0.03, 'avancée devant le nu du mur (avant travaux)') +
        (TAB ? '' : '<label title="ce que devient l’appui sur la façade après travaux, quand elle reçoit une ITE">Après ITE<select data-m="apAp">' + opt([['', 'repris devant l’isolant'], ['englobe', 'englobé par l’ITE (disparaît)'], ['conserve', 'conservé tel quel']], m.apAp || '') + '</select></label>') + '</div></td></tr>'; };
    const [nl, nr] = NEI[vk];
    const vols = [{ key: 'm', nom: 'Maison (corps principal)', ite: true }].concat(A.map((a, i) => ({ key: 'a' + i, nom: a.nom || ('Volume ' + (i + 2)), ite: a.ite !== false })));
    // faces CONCERNÉES par les travaux (ITE ou enduit sur au moins un volume) : seules elles sont cotées sur le plan masse ; aucune = toutes
    const SIDES = (() => { const o = {}; PG_VIEWS.forEach(([k]) => { o[k] = vols.some(b => !!finOf(G0.vues[k], b)); }); return PG_VIEWS.some(([k]) => o[k]) ? o : null; })();
    const ET = Array.isArray(M.etages) ? M.etages : (M.etages = []), HL = [+M.hm || 0]; ET.forEach(d => HL.push(Math.round((HL[HL.length - 1] + Math.max(0.5, +d || 0)) * 100) / 100));
    const fm2 = v => (Math.round((+v || 0) * 100) / 100).toFixed(2).replace('.', ',');
    const SBU = PG_VIEWS.some(([k]) => ((G0.vues[k] || {}).menus || []).some(m => m.niv === 'sb')), SBON = +M.Hs > 0 || SBU || Object.keys(M.hsF || {}).some(k => +(M.hsF || {})[k] > 0);   // soubassement général OU réglé sur une façade   // SOUBASSEMENT : ligne sous le niveau 0 (ex. −0,20 m)
    const SSM = ssOf(M), NIVS = (SSM ? [['-1', 'Sous-sol']] : []).concat(SBON ? [['sb', 'Soubassement']] : []).concat(HL.map((h, n) => [String(n), n ? 'Étage ' + n : 'RDC'])), SHOWNIV = (ET.length && +M.hm > 0) || !!SSM || SBON;
    const cmTxt = v => String(Math.round((+v || 0) * 1000) / 10).replace('.', ',') + ' cm';
    const finTxt = F => F === 'ite' ? 'ITE → trait bleu à ' + cmTxt(M.ite) : F === 'd3' ? 'enduit D3 → trait vert à ' + cmTxt(M.d3) : 'sans finition → pas de trait';
    // ① PLAN MASSE : le vrai cadastre + tableau des traits (vraie longueur, façade, finition, épaisseur)
    // FICHE DU TRAIT (tablette) : sous le plan, ou en bas à gauche en plein écran. Trait suivant / précédent, vraie longueur, façade, finition,
    //   et les modifications du contour : couper la maison en deux, ajouter un décroché, retirer un trait.
    const formeBox = G0 => { const F = G0.forme; if (!F || !F.txt) return ''; const on = !!F.av;
      return '<div class="pg-forme' + (on ? '' : ' off') + '"><div><b>📷 ' + (on ? 'Forme reprise du contour de la photo' : 'Le contour de la photo donne une autre forme') + '</b><span>' + esc(F.txt) + '</span><em>' + (on ? (F.mes ? 'Hauteurs mesurées reprises de la photo' + (F.mes > 1 ? ', sauf celles non mesurées : vérifie-les' : '') + '. Tout reste modifiable.' : 'Hauteurs lues sur la photo : vérifie-les, tout reste modifiable.') : 'Tes réglages sont gardés tant que tu ne touches pas ce bouton.') + '</em></div>' +
        (on ? '<button data-a="formeOff">Maison simple</button>' : '') + (!on || F.change ? '<button data-a="formeOn" class="pg-add">📷 Reprendre la photo</button>' : '') + '</div>'; };
    // plein soleil : le même plan, fond blanc et traits foncés (les couleurs qui ont un sens restent)
    const PM_JOUR = { '#10141d': '#ffffff', '#ffffff': '#0B0F17', '#fff': '#0B0F17', '#ffd866': '#7A4A00', '#cfd6e4': '#1F2937', '#e8ebf2': '#0B0F17', '#cfe2ff': '#1E3A8A', '#7fb0ff': '#1D4ED8', '#ff8a8a': '#B91C1C', '#ff6b6b': '#B91C1C', '#e5484d': '#B91C1C', '#363d4d': '#D5DAE4', '#4a5263': '#66718F', '#5d6679': '#66718F', '#aeb4c2': '#4B5563', '#ffcc33': '#B45309' };
    const pmDraw = () => { const h = pmSvg(G0.pm, pmSel, false, G0.pm.ok && G0.vol && G0.vol.frame ? { fr: G0.vol.frame, G0 } : null); return document.documentElement.classList.contains('qt-soleil') ? h.replace(/#[0-9a-fA-F]{3,6}\b/g, c => PM_JOUR[c.toLowerCase()] || c).replace(/rgba\(13,17,23,\.72\)/g, 'rgba(255,255,255,.85)') : h; };
    const pmCard = () => {
      if (!(bridge.tablet && bridge.tablet())) return ''; const pm = G0.pm, E = pm.edges, P = pm.poly, n = P.length, TL = pmLabels(pm), i = pmSel, f = v => (Math.round((+v || 0) * 100) / 100).toFixed(2).replace('.', ','), L = k => pmLen(P, k) / 1000;
      if (pmEd && !(pmEd.e >= 0 && pmEd.e < n)) pmEd = null;
      const inp = (k, v, l, t) => '<label class="pm-ci"><span>' + l + '</span><input type="text" inputmode="decimal" data-ce="' + k + '" value="' + f(v) + '" title="' + (t || l) + '"><em>m</em></label>', bout = (e, b) => TL[b === 'b' ? (e + 1) % n : (e - 1 + n) % n];
      if (pmEd && pmEd.k === 'cut') { const g = pmCutGeo(pm, pmEd), mine = g ? ((pmEd.keep === 'b') === (pmEd.from === 'b') ? g.d : g.L / 1000 - g.d) : 0;
        return '<div class="pm-card ed"><div class="pm-ch"><b>✂ Couper la maison sur ' + TL[pmEd.e] + '</b></div><p>Glisse la ligne blanche, ou tape la longueur de <b>ta partie</b>. La partie sombre devient celle du voisin, le mur entre les deux est mitoyen.</p>' +
          (g ? '<div class="pm-cl">' + inp('mine', mine, 'Ma partie sur ' + TL[pmEd.e]) + '<button data-a="ceSwap">⇄ Garder l’autre côté</button></div><div class="pm-cl"><button data-a="ceOk" class="ok">✓ Couper ici</button><button data-a="ceNo">Annuler</button></div>' : '<p class="ko">Impossible de couper ici : choisis un trait plus long.</p><div class="pm-cl"><button data-a="ceNo">Annuler</button></div>') + '</div>'; }
      if (pmEd) { const g = pmBumpV(pm, pmEd);
        return '<div class="pm-card ed"><div class="pm-ch"><b>➕ Décroché sur ' + TL[pmEd.e] + '</b><span class="pm-seg"><button data-a="ceOut" data-v="1" class="' + (pmEd.out !== false ? 'on' : '') + '">En avant</button><button data-a="ceOut" data-v="0" class="' + (pmEd.out === false ? 'on' : '') + '">En retrait</button></span></div><p>Glisse-le le long du mur. Le rond orange règle la profondeur.</p>' +
          (g ? '<div class="pm-cl">' + inp('x', g.x0, 'À partir de ' + bout(pmEd.e, pmEd.from)) + inp('w', g.w, 'Largeur') + inp('p', pmEd.p, 'Profondeur') + '</div>' : '') + '<div class="pm-cl"><button data-a="ceOk" class="ok">✓ Ajouter</button><button data-a="ceFrom">Compter depuis ' + bout(pmEd.e, pmEd.from === 'b' ? 'a' : 'b') + '</button><button data-a="ceNo">Annuler</button></div></div>'; }
      const back = pm.avant ? '<div class="pm-cl"><button data-a="cUndo">↺ Remettre la maison entière</button></div>' : '';
      if (!(i >= 0 && i < n)) return '<div class="pm-card vide">👆 Touche un trait de la maison : sa longueur, sa façade, et de quoi <b>ajouter un trait</b> ou <b>couper la maison en deux</b>.' + back + '</div>';
      const e = E[i], sug = e.fac ? '' : pmFacOf(pm, i), raw = (pm.raw ? pm.raw[i] : pmLen(pm.base, i)) / 1000, seg = (LST, cur, k, sg) => '<span class="pm-seg">' + LST.map(([v, t]) => '<button data-a="' + k + '" data-v="' + v + '" class="' + (cur === v ? 'on' : sg === v ? 'sug' : '') + '"' + (sg === v ? ' title="proposé d’après la face avant"' : '') + '>' + t + '</button>').join('') + '</span>';
      return '<div class="pm-card"><div class="pm-ch"><button data-a="cNav" data-v="-1" title="Trait précédent">◀</button><b>' + TL[i] + (e.mit ? ' <small>mur mitoyen</small>' : '') + '</b><button data-a="cNav" data-v="1" title="Trait suivant">▶</button>' +
        '<label class="pm-ci"><span>Vraie longueur</span><input type="text" inputmode="decimal" data-pc="' + i + '" value="' + f(e.cote > 0 ? e.cote : L(i)) + '" class="' + (e.cote > 0 ? 'fait' : '') + '"><em>m</em></label><span class="pm-cs">' + (pmBad(pm, i) ? '<b class="ko">⚠ impossible avec les autres cotes</b>' : e.cote > 0 ? '<b class="fait">✓ mesurée</b>' : 'pas mesurée') + '<br>cadastre : ' + f(raw) + ' m</span></div>' +
        '<div class="pm-cl">' + seg([['avant', 'Avant'], ['arriere', 'Arrière'], ['pignon-g', 'Pignon G'], ['pignon-d', 'Pignon D']], e.fac, 'cFac', sug) + seg([['ite', 'ITE'], ['d3', 'D3'], ['non', 'Rien']], e.fin, 'cFin') + '</div>' +
        '<div class="pm-cl act"><button data-a="cBump"' + (L(i) < 0.6 ? ' disabled' : '') + '>➕ Ajouter un décroché</button><button data-a="cCut"' + (L(i) < 1 ? ' disabled' : '') + '>✂ Couper la maison</button><button data-a="cDrop"' + (pmDropV(pm, i) ? '' : ' disabled') + '>🗑 Retirer ce trait</button></div>' + back + '</div>'; };
    const pmSec = () => {
      const pm = G0.pm, fm = v => (Math.round((+v || 0) * 100) / 100).toFixed(2).replace('.', ',');
      if (!pm) return '<section class="pg-s pg-c-masse"><h3>① Plan masse</h3><div class="pg-note">' + (bridge.aCadastre && bridge.aCadastre() ? 'Le cadastre est chargé, mais aucun bâtiment n’est dessiné sur la parcelle choisie : vérifie le numéro de parcelle dans la fiche, puis recharge le cadastre.' : 'Pas encore de cadastre dans ce dessin : il se charge tout seul à l’ouverture d’un dossier QLYGO (ou commande CADASTRE). Le bâtiment jaune de la parcelle du projet devient alors le plan masse à corriger ici.') + '</div><div class="pg-vbtn">' +
        (bridge.cadastre ? '<button data-a="cad" class="pg-add">🗺 Charger le cadastre du dossier</button>' : '') + (bridge.masse ? '<button data-a="masse" class="pg-add">📐 Lire le plan masse à la main (clic sur le dessin)</button>' : '') + '<button data-a="pmSkip" class="pg-add">Continuer sans plan masse →</button></div></section>';
      const E = pm.edges, P = pm.poly, by = {}, TL = pmLabels(pm), ORD = pmOrder(pm), INCP = pmIncoh(pm), INC = {}; INCP.forEach(g => { g.A.forEach(k => { INC[k] = g.B[0]; }); g.B.forEach(k => { INC[k] = g.A[0]; }); }); E.forEach((e, i) => { if (e.fac) (by[e.fac] = by[e.fac] || []).push(i); });
      const cm = v => String(Math.round((+v || 0) * 1000) / 10).replace('.', ','), finT = e => e.fin === 'ite' ? 'ITE' : e.fin === 'd3' ? 'enduit D3' : 'rien';
      const rows = ORD.map(i => { const e = E[i]; return '<tr class="pm-r' + (i === pmSel ? ' on' : '') + '" data-r="' + i + '"><td class="pg-ref" data-pe="' + i + '">' + TL[i] + (pm.ref === i ? ' <span title="trait qui a mis tout le plan à l’échelle">📏</span>' : '') + '</td><td class="pg-mut">' + fm((pm.raw ? pm.raw[i] : pmLen(pm.base, i)) / 1000) + '</td>' +
        '<td><input type="text" inputmode="decimal" data-pc="' + i + '" value="' + (e.cote > 0 ? fm(e.cote) : '') + '" placeholder="' + fm(pmLen(P, i) / 1000) + '" title="vraie longueur mesurée (m) — Entrée pour appliquer"></td>' +
        '<td>' + (INC[i] != null ? '<span class="pm-bad" title="Attention : façades opposées de longueurs presque égales mais pas tout à fait — erreur de mesure ?">⚠ ≠ ' + TL[INC[i]] + '</span>' : pmBad(pm, i) ? '<span class="pm-bad" title="les cotes tapées sont impossibles ensemble (la forme ne peut pas toutes les tenir) : vérifie-les">⚠ ' + fm(pmLen(P, i) / 1000) + '</span>' : e.cote > 0 ? '<span class="pm-okc"' + (e.coteAuto ? ' title="reprise automatiquement de la façade opposée (même longueur)">✓ =' + TL[pmTwin(pm, i)] : '>✓') + '</span>' : pmLen(P, i) >= 500 ? '<span class="pg-mut" title="pas mesurée : la longueur est reprise du cadastre (recalé sur les cotes que tu as tapées). Tu peux valider quand même.">auto</span>' : '') + '</td>' +
        '<td><select data-pf="' + i + '" class="' + (e.fac ? '' : 'pg-todo') + '">' + opt(PM_FAC, e.fac) + '</select></td><td><select data-pn="' + i + '" class="pm-fin-' + e.fin + '">' + opt(PM_FIN, e.fin) + '</select></td><td><button data-a="pmCut" data-i="' + i + '" class="pm-cut" title="✂ Découper ce trait : une ZONE à X m d’un bout (garage, véranda, extension…) avec sa propre finition — l’ITE de la maison s’arrête à la coupe">✂</button></td></tr>'; }).join('');
      const sum = PG_VIEWS.map(([k, n]) => { const L = (by[k] || []).sort((x, y) => ORD.indexOf(x) - ORD.indexOf(y)); if (!L.length) return '<div class="ko">⚠ ' + n + ' : aucun trait</div>';
        const VZ = (pm.zones || []).length ? pmVirt(pm) : null, zl = {};   // morceaux de ces traits dans une zone découpée (garage…)
        if (VZ) VZ.P.forEach((a, k) => { if (VZ.zk[k] < 0 || !L.includes(VZ.src[k])) return; const b = VZ.P[(k + 1) % VZ.P.length]; zl[VZ.zk[k]] = (zl[VZ.zk[k]] || 0) + Math.hypot(b[0] - a[0], b[1] - a[1]); });
        const zs = Object.keys(zl).filter(k => zl[k] > 50).map(k => fm(zl[k] / 1000) + ' m ' + zoneName(pm.zones[k]) + ' (' + finT({ fin: pm.zones[k].fin || 'non' }) + ')');
        const fins = [...new Set(L.map(i => finT({ fin: pmEdgeFin(pm, i) })))]; return '<div><b>' + n + '</b> : ' + L.map(i => TL[i]).join(' + ') + ' · ' + fm(L.reduce((t, i) => t + pmLen(P, i), 0) / 1000) + ' m de murs · ' + fins.join(' / ') + (zs.length ? ' · dont ' + zs.join(', ') : '') + '</div>'; }).join('');
      const rawMax = Math.max(...P.map((q, i) => pm.raw ? pm.raw[i] : pmLen(pm.base, i))) / 1000, weird = rawMax > 45 || P.length < 3;
      const nof = ORD.filter(i => !E[i].fac), nCot = E.filter(e => e.cote > 0).length, hasAv = E.some(e => e.fac === 'avant');
      return '<section class="pg-s pg-c-masse pm-sec"><h3>① Plan masse <small>le cadastre récupéré à l’ouverture du dossier · nord en haut · c’est CE plan (corrigé) qui part en DP2</small></h3>' +
        '<div class="pm-grid"><div class="pm-map">' + pmDraw() + pmCard() + '<div class="pm-leg"><span><i style="background:#ffcc33"></i>maison (copie corrigée)</span><span><i style="border:2px solid #e5484d"></i>parcelle du projet (limites séparatives)</span><span><i style="border-top:2px dashed #ff6b6b;height:0;margin-top:5px"></i>distance aux limites (clic = afficher / masquer)</span><span><i style="background:#363d4d"></i>voisins</span><span><i style="background:' + PM_COL.ite + '"></i>ITE</span><span><i style="background:' + PM_COL.d3 + '"></i>enduit D3</span><span><i style="background:' + PM_COL.non + '"></i>rien</span><span><i style="border:1px dashed #ffcc33"></i>contour d’origine</span></div></div>' +
        '<div class="pm-side">' + (weird ? '<div class="pg-note pm-warn">⚠ Le bâtiment repris du cadastre a l’air faux (un trait de ' + fm(rawMax) + ' m). <b>Clique la vraie maison</b> sur le plan (bâtiment gris, 2 clics) ou <b>recharge le cadastre</b> (bouton en bas).</div>' : '') + '<div class="pg-note pm-how"><b>1. Échelle</b> : clique le trait le plus long et tape sa vraie longueur → <b>tout le plan</b> (maison, parcelle, voisins) est remis à l’échelle, sans déformer la maison (📏). <b>2.</b> Tape ensuite la vraie longueur des autres traits : <b>chaque longueur tapée est respectée</b>, la forme se recalcule (angles droits gardés). <b>3.</b> Pour chaque trait, choisis sa <b>façade</b> (T1 = face avant, T2 = arrière, T3 = pignon gauche, T4 = pignon droit ; T5, T6… = décrochés) et sa <b>finition</b>. <i>Mauvais bâtiment ?</i> clique le bon (gris) sur le plan, 2 fois.</div>' +
        '<div class="pg-fields pm-eps"><label class="pg-f"><span>Épaisseur de l’ITE</span><div><input type="number" step="0.5" min="0" data-pme="ite" value="' + cm(M.ite) + '"><em>cm</em></div></label><label class="pg-f"><span>Épaisseur enduit D3</span><div><input type="number" step="0.5" min="0" data-pme="d3" value="' + cm(M.d3) + '"><em>cm</em></div></label>' + (TAB && iteDit(M) ? '<div class="pg-mut pg-itedit">' + iteDit(M) + '</div>' : '') + '</div>' +
        INCP.map(g => { const nm = f => (PM_FAC.find(x => x[0] === f) || ['', ''])[1].toLowerCase(), ls = K => K.map(k => TL[k]).join(' + ');
          return '<div class="pg-note pm-warn pm-inc">⚠ <b>Attention</b> : ' + nm(g.fa) + ' = <b>' + fm(g.sa) + ' m</b> (' + ls(g.A) + ') mais ' + nm(g.fb) + ' = <b>' + fm(g.sb) + ' m</b> (' + ls(g.B) + '), soit ' + String(Math.round(Math.abs(g.sa - g.sb) * 1000) / 10).replace('.', ',') + ' cm d’écart : ça ne semble pas logique pour deux façades opposées — vérifie tes cotes.</div>'; }).join('') +
        (E.some((e, k) => pmBad(pm, k)) ? '<div class="pg-note pm-warn">⚠ <b>Cotes impossibles ensemble</b> : la forme ne peut pas tenir toutes les vraies longueurs tapées (traits en rouge, longueur atteinte affichée). Vérifie-les.</div>' : '') +
        '<table class="pg-tab pm-tab"><thead><tr><th>Trait</th><th title="longueur lue sur le cadastre">Cadastre</th><th>Vraie longueur (m)</th><th></th><th>Façade</th><th>Finition</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>' +
        ((pm.zones || []).length ? '<div class="pg-ctl pm-zones"><b>✂ Zones découpées</b> <span class="pg-mut">une partie de la maison (garage accolé, véranda…) : coupe perpendiculaire au trait, même toit, SA finition — l’ITE de la maison s’arrête à la coupe</span>' +
          pm.zones.map((z, k) => { const n = P.length, e = +z.e, g = pmZoneGeo(pm, z);
            return '<div class="pm-zrow" data-zk="' + k + '"><span class="pm-zt">Sur <b>' + (TL[e] || '?') + '</b></span><input type="text" inputmode="decimal" data-zd="' + k + '" value="' + fm(g ? g.d : +z.d || 0) + '" title="largeur de la zone le long du trait (m)"><em>m depuis</em>' +
              '<select data-zf="' + k + '"><option value="a"' + (z.from !== 'b' ? ' selected' : '') + '>le bout côté ' + (TL[(e - 1 + n) % n] || '') + '</option><option value="b"' + (z.from === 'b' ? ' selected' : '') + '>le bout côté ' + (TL[(e + 1) % n] || '') + '</option></select>' +
              '<select data-zn="' + k + '" title="ce que c’est">' + opt(ZONE_NAT, z.nature || 'garage') + '</select><input type="text" data-zt="' + k + '" value="' + esc(z.note || '') + '" placeholder="' + (z.nature === 'autre' ? 'nom (ex. cellier, atelier…)' : 'note (facultatif)') + '">' +
              '<label class="pm-zfin">finition <select data-zi="' + k + '" class="pm-fin-' + (z.fin || 'non') + '">' + opt(PM_FIN, z.fin || 'non') + '</select></label><button data-a="zdel" data-k="' + k + '" title="Retirer cette zone (le trait redevient entier)">✕</button></div>'; }).join('') + '</div>' : '') +
        (hasAv && nof.length ? '<div class="pm-btns"><button data-a="pmProp" class="pg-add" title="Donne une façade aux traits qui n’en ont pas encore, d’après le sens de la face avant (les traits déjà réglés ne bougent pas)">↻ Proposer une façade pour ' + nof.map(i => TL[i]).join(', ') + ' d’après la face avant</button></div>' : '') +
        '<div class="pg-ctl pm-sum"><b>Par façade</b> (ITE ' + cm(M.ite) + ' cm · D3 ' + cm(M.d3) + ' cm)' + sum + (nof.length ? '<div class="ko">⚠ sans façade : ' + nof.map(i => TL[i]).join(', ') + '</div>' : '') + '</div>' + empBox(G0) +
        (() => { const SP = pmSnapPairs(pm), A = pm.adj, f1 = v => String(Math.round(v * 10) / 10).replace('.', ',');
          return '<div class="pg-ctl pm-pos"><b>📍 Position de la maison</b> <span class="pg-mut">le cadastre n’est pas juste au cm près : déplace ou tourne TOUTE la maison (la parcelle ne bouge pas) · Maj + clic = ×10</span>' +
          '<div class="pm-btns pm-mv"><button data-a="pmMv" data-mv="L" title="Vers l’ouest (gauche du plan) : 1 cm (Maj = 10 cm)">⬅</button><button data-a="pmMv" data-mv="U" title="Vers le nord (haut du plan) : 1 cm (Maj = 10 cm)">⬆</button><button data-a="pmMv" data-mv="D" title="Vers le sud (bas du plan) : 1 cm (Maj = 10 cm)">⬇</button><button data-a="pmMv" data-mv="R" title="Vers l’est (droite du plan) : 1 cm (Maj = 10 cm)">➡</button>' +
          '<button data-a="pmMv" data-mv="RL" title="Tourner à gauche de 0,1° (Maj = 1°)">⟲</button><button data-a="pmMv" data-mv="RR" title="Tourner à droite de 0,1° (Maj = 1°)">⟳</button>' +
          '<button data-a="pmSnap" class="pg-add"' + (SP.length ? ' title="Pose sur la limite les murs à moins de 30 cm d’une limite séparative, en déplaçant / tournant toute la maison d’un bloc"' : ' disabled title="Aucun mur presque parallèle à moins de 30 cm d’une limite"') + '>🧲 Coller aux limites' + (SP.length ? ' (' + SP.filter(x => x.dist > 2).length + ')' : '') + '</button>' +
          (A ? '<button data-a="pmMv0" class="pg-add" title="Remettre la maison à la position du cadastre">↺ Position du cadastre</button>' : '') + '</div>' +
          (pm.snapMsg ? '<div class="pg-ok">' + esc(pm.snapMsg) + '</div>' : '') + '<div class="pg-mut">' + (A ? 'Décalée de ' + f1((() => { const c = pmCentroid(pm.poly), co = Math.cos(-A.a), si = Math.sin(-A.a), x = c[0] - A.t[0], y = c[1] - A.t[1]; return Math.hypot(c[0] - (co * x - si * y), c[1] - (si * x + co * y)); })() / 10) + ' cm · tournée de ' + f1(A.a * 180 / Math.PI).replace(/^-?0$/, '0') + '° par rapport au cadastre. ' : 'Position du cadastre. ') +
          (SP.length ? 'Près d’une limite : ' + SP.map(x => TL[x.i] + ' ' + (x.dist < 2 ? 'collé ✓' : 'à ' + f1(x.dist / 10) + ' cm')).join(' · ') : '') + '</div></div>'; })() +
        (() => { const RD = pmRoads(pm); return '<div class="pg-ctl pm-voi"><b>🛣 Voirie</b> <span class="pg-mut">bord de rue : 3 traits à 1, 2 et 3 m de la limite (le 2e en pointillés) + le nom de la rue · aussi en DP2</span>' +
          RD.map((rd, k) => '<div class="pm-vrow"><span>Rue ' + (k + 1) + ' (' + rd.segs.length + ' trait' + (rd.segs.length > 1 ? 's' : '') + ')</span><input type="text" data-vn="' + k + '" value="' + esc(rd.nom) + '" placeholder="nom de la rue"><button data-a="vdel" data-k="' + k + '" title="Ce n’est plus la voirie">✕</button></div>').join('') +
          '<div class="pm-btns"><button data-a="pmVMode" class="pg-add' + (pmVMode ? ' on' : '') + '" title="Clique sur le plan les traits ROUGES de la parcelle qui bordent la rue (un ou plusieurs) ; re-clic = retirer">' + (pmVMode ? '✔ Terminé — choix de la voirie' : '🛣 Choisir la voirie (traits de limite sur rue)') + '</button></div></div>'; })() +
        '<div class="pm-btns"><button data-a="pmReset" class="pg-add" title="Reprend le cadastre d’origine (échelle, cotes, façades et finitions repartent de zéro)">↺ Repartir du cadastre</button>' +
        (bridge.pmReload ? '<button data-a="pmReload" class="pg-add" title="Télécharge à nouveau le cadastre IGN du dossier (remplace celui de la zone cadastre) et repart de zéro dessus">🗺 Recharger le cadastre</button>' : '') +
        (bridge.pmFocus && pm.ok ? '<button data-a="pmFocus" class="pg-add" title="Montre dans l’Objet le plan masse posé (AVANT + APRÈS) : cases du tableau DPC02, ou cadres à part s’il n’y a pas de tableau">🎯 Voir le plan masse</button>' : '') +
        '<button data-a="pmOk" class="pm-go' + (pm.ok && !pm.dirty ? ' done' : '') + '" title="Les façades, volumes, finitions (ITE / D3) et la DP2 (tableau DPC02 - MASSE, cases avant + après) sont faits à partir de ce plan masse">' + (pm.ok ? (pm.dirty ? '✔ Mettre à jour les façades + la DP2' : '✔ Plan masse validé — refaire façades + DP2') : '✔ Plan masse validé → les façades') + '</button></div>' +
        '<div class="pg-note">' + (pm.ref != null ? 'Plan mis à l’échelle sur ' + TL[pm.ref] + (pm.k ? ' (×' + String(pm.k).replace('.', ',') + ')' : '') + ' · ' : 'Pas encore mis à l’échelle (cadastre brut) · ') + nCot + ' cote' + (nCot > 1 ? 's' : '') + ' réelle' + (nCot > 1 ? 's' : '') + ' sur ' + E.length + ' traits. Le cadastre d’origine (zone cadastre) n’est pas modifié.</div></div></div></section>';
    };
    // ④ ce qui CHANGE après travaux sur cette façade : volets des menuiseries (gardés par défaut), équipements (pompe à chaleur…)
    const OBJ_CHOICES = (bridge.objList ? bridge.objList() : []) || [], PAC_POSES = [['sol', 'au sol (plots)'], ['pieds', 'sur pieds / support'], ['mur', 'fixée au mur (console)']];
    // TEINTE DE L'ENDUIT : celle de la page Renseignements du dossier (reprise toute seule), sinon choisie ici dans le nuancier QLYGO
    const tntSec = () => { const DT = G0.dosTeinte || null, src = M.teinteSrc;
      const why = !M.teinte ? (DT && DT.code ? 'Le dossier indique « ' + esc(DT.code) + ' » mais cette référence est introuvable dans le nuancier : choisis-la.' : 'Aucune teinte dans la page Renseignements du dossier : choisis-la ici (ou renseigne-la dans le dossier QLYGO, elle sera reprise).')
        : src === 'plan' ? 'Choisie dans les plans' + (DT && DT.code ? ' — le dossier indique « ' + esc(DT.code) + ' »' : '') : '✔ Reprise de la page Renseignements du dossier' + (M.teinteFour ? ' (' + esc(M.teinteFour) + ')' : '');
      return '<section class="pg-s pg-c-tnt"><h3>🎨 Teinte de l’enduit <small>après travaux · plans DP4, visuels et Vue 3D</small></h3><div class="pg-tnt"><i style="background:' + esc(M.teinte || 'transparent') + '"></i><div><b>' + esc(M.teinteNom || M.teinte || 'aucune') + '</b><span class="pg-mut">' + why + '</span></div>' +
        (bridge.api ? '<button data-a="tntPick" class="pg-add" title="Nuancier QLYGO (STO, Parex, PRB, récentes, teintes de la société, autre)">🎨 Nuancier</button>' : '') +
        (src === 'plan' && DT && DT.code && bridge.teinteDossier ? '<button data-a="tntDos" class="pg-add" title="Revenir à la teinte de la page Renseignements">↺ Celle du dossier</button>' : '') + '</div></section>'; };
    // ---- ③ CRÉATION D'OBJETS : croquis vu de dessus (clic = placer) + réglages ; un objet est commun à toutes les façades ----
    // 🧩 PARTIES DE LA FAÇADE (②) : une barre de couleur = la façade, coupée en parties ; clic = 🏠 façade ↔ 🔺 pignon
    const pFr = i => { const pp = (V.parts || [])[i]; return pp && pp.pid ? (G0.objets || []).find(o => o.type === 'fronton' && o.pid === pp.pid) : null; };
    const partsSec = () => { const F = roofFrame(boxesOf(M, A), vk), pn = roofFn(M).pan(vk), P = partsOf(V, F.W), f2 = v => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
      const nm = p => p.t === 'pig' ? '🔺 Pignon' : '🏠 Façade';
      return '<section class="pg-s pg-c-parts"><h3>🧩 Parties de la façade — ' + vName(vk) + ' <small>coupe la façade en parties : clic sur une partie = 🏠 façade ↔ 🔺 pignon (le toit monte en triangle au-dessus) · glisse un trait blanc = changer les largeurs · ✂ = couper en deux</small></h3>' +
        (pn ? '' : '<div class="pg-note">Ici le toit montre son pignon : une partie ne peut pas passer en 🔺 pignon sur cette façade (choisis une façade côté pente).</div>') +
        '<div class="pg-pbar">' + P.map((p, i) => '<div class="pg-part ' + p.t + '" data-pi="' + i + '" style="flex:' + p.w + ' 1 0" title="' + (pn ? 'Clic = passer en ' + (p.t === 'pig' ? '🏠 façade' : '🔺 pignon') : '') + '"><b>' + nm(p) + '</b><span>' + f2(p.w) + ' m</span></div>' + (i < P.length - 1 ? '<div class="pg-psep" data-pi="' + i + '" title="Glisse pour changer les largeurs"></div>' : '')).join('') + '</div>' +
        '<div class="pg-prow">' + P.map((p, i) => '<div class="pg-pcard ' + p.t + '" data-pi="' + i + '"><b class="pg-pnum">' + (i + 1) + '</b>' +
          (i < P.length - 1 ? '<label>Largeur (m)<input type="number" step="0.05" min="0.3" data-pw="' + i + '" value="' + p.w + '"></label>' : '<span class="pg-mut">' + f2(p.w) + ' m' + (P.length > 1 ? ' (le reste)' : '') + '</span>') +
          '<span class="pg-pseg"><button data-pt="fac" class="' + (p.t !== 'pig' ? 'on' : '') + '">🏠 Façade</button><button data-pt="pig" class="' + (p.t === 'pig' ? 'on' : '') + '"' + (pn ? '' : ' disabled') + '>🔺 Pignon</button></span>' +
          (p.t === 'pig' ? (() => { const fo = pFr(i); if (!fo) return ''; const hf = +fo.hf2 || 0, L2 = (+fo.L || p.w) / 2, ang = L2 > 0 ? Math.atan(Math.max(0, hf - heOf(M, vk)) / L2) * 180 / Math.PI : 0;
            return '<label title="Hauteur du SOMMET du pignon, depuis le niveau 0 (aussi : poignée rouge sur le plan de façade)">Sommet (m)<input type="number" step="0.05" data-phf="' + i + '" value="' + (Math.round(hf * 100) / 100) + '"></label><label title="Angle des 2 pentes du petit toit (le sommet suit)">Angle (°)<input type="number" step="1" min="5" max="70" data-pang="' + i + '" value="' + Math.round(ang) + '"></label>'; })() : '') +
          (p.t === 'pig' ? '<label>Matière<select data-pm="' + i + '">' + opt(MATS, p.mat || (V.mat || {}).t || 'enduit') + '</select></label>' : '') +
          '<span class="pg-pact"><button data-a="pcut" title="Couper cette partie en deux">✂</button>' + (P.length > 1 ? '<button data-a="pdel" title="La fondre avec sa voisine">✕</button>' : '') + '</span></div>').join('') + '</div>' +
        '<div class="pg-pbtns"><button data-a="pnb" data-pn="2" class="pg-add">▥ 2 parties</button><button data-a="pnb" data-pn="3" class="pg-add">▥ 3 parties égales</button><button data-a="pplus" class="pg-add" title="Coupe en deux la partie la plus large : autant de parties que tu veux">＋ Une partie</button>' + (P.length > 1 || P[0].t === 'pig' ? '<button data-a="pnb" data-pn="1" class="pg-add">↺ Une seule partie</button>' : '') + '</div></section>'; };
    const TAB = !!(bridge.tablet && bridge.tablet());
    // FAÇADE AVANT TRAVAUX : matériau et couleur des murs d'aujourd'hui. toujours dans ② (ce qui existe déjà n'a rien à faire dans les finitions) : PC = carte sous le plan, tablette = onglet « Matériaux »
    const matSec = () => { const VO = G0.vues[vk] || {}, m = VO.mat || {}, t = m.t || 'enduit', PRE = [['pierre', '#a0523d', 'pierre rouge'], ['pierre', '#d9c9a3', 'pierre blonde'], ['pierre', '#8d8a84', 'pierre grise'], ['meuliere', '#b88d58', 'meulière'], ['granit', '#8f8c86', 'granit'], ['brique', '#b2593d', 'brique rouge'], ['bardage', '#9a7550', 'bardage bois'], ['enduit', '#e9dcc0', 'enduit sable']], mR = VO.matR || {};
        return '<section class="pg-s pg-c-mat"><h3>🎨 Façade existante — ' + vName(vk) + ' <small>matériau AVANT travaux : hachuré sur la rangée AVANT (et sur l’APRÈS si la façade n’est ni isolée ni enduite), texturé en 3D — pour voir ce que deviennent pierre, brique ou bardage après travaux</small></h3>' +
          '<div class="pg-fields"><label class="pg-f"><span>Matériau</span><div><select data-vm="t">' + opt(MATS.filter(x => x[0] !== 'ardoise'), t) + '</select></div></label><label class="pg-f"><span>Couleur</span><div><input type="color" data-vm="col" value="' + (m.col || '#cfc6b4') + '"></div></label></div>' +
          '<div class="pg-addrow">' + PRE.map(([pt, pc, pn]) => '<button class="pg-add' + (t === pt && (m.col || '').toLowerCase() === pc ? ' on' : '') + '" data-a="matPre" data-mt="' + pt + '" data-mc="' + pc + '"><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:' + pc + ';margin-right:4px"></i>' + pn + '</button>').join('') + '</div>' +
          '<div class="pg-fields"><label class="pg-f" title="Matériau du REZ-DE-CHAUSSÉE seul (du sol au plancher de l’étage, ou jusqu’à l’égout en plain-pied) — ex. rez en pierre, étage en bois ou en enduit. « Comme la façade » = un seul matériau."><span>Rez-de-chaussée en <i>ⓘ</i></span><div><select data-vr="t">' + opt([['', 'comme la façade']].concat(MATS.filter(x => x[0] !== 'ardoise')), mR.t || '') + '</select></div></label>' + (mR.t ? '<label class="pg-f"><span>Couleur du rez</span><div><input type="color" data-vr="col" value="' + (mR.col || '#cfc6b4') + '"></div></label>' : '') +
          '<label class="pg-f" title="Cadre autour des fenêtres et des portes de cette façade (jambages + linteau), dessiné sur les plans AVANT et en 3D ; caché par l’isolant après ITE."><span>Encadrements des baies <i>ⓘ</i></span><div><select data-venc="1">' + opt(ENCS, VO.enc || '') + '</select></div></label></div></section>'; };
    const matTab = () => { const VO = G0.vues[vk] || {}, m = VO.mat || {}, t = m.t || 'enduit', mR = VO.matR || {}, LM = MATS.filter(x => x[0] !== 'ardoise'), c0 = (m.col || '').toLowerCase(), cs = k => MAT_COLS[k] || [];
      const pas = (k, d, cur) => '<div class="pg-mcols">' + cs(k).map(([c, n]) => '<button type="button" data-' + d + '="' + c + '" title="' + n + '"' + (cur === c ? ' class="on"' : '') + '><i style="background:' + c + '"></i>' + n + '</button>').join('') + '<label' + (cur && !cs(k).some(x => x[0] === cur) ? ' class="on"' : '') + '><input type="color" data-' + (d === 'vmc' ? 'vm' : 'vr') + '="col" value="' + (cur || (cs(k)[0] || ['#cfc6b4'])[0]) + '">Autre</label></div>';
      const meme = PG_VIEWS.every(([f]) => { const O = G0.vues[f] || {}; return JSON.stringify([(O.mat || {}).t || 'enduit', (O.mat || {}).col || '', O.matR || 0]) === JSON.stringify([t, m.col || '', VO.matR || 0]); });
      return '<section class="pg-s pg-c-mat"><h3>🎨 Murs avant travaux — ' + vName(vk) + '</h3><div class="pg-mut pg-obn">Ici : à quoi ressemble la façade <b>aujourd’hui</b>.</div>' +
        '<div class="pg-modt">Matériau</div><div class="pg-mats">' + LM.map(([k, n]) => '<button type="button" data-vmt="' + k + '"' + (t === k ? ' class="on"' : '') + '>' + n.replace(/ \/ parpaing| préfabriqués/, '') + '</button>').join('') + '</div>' +
        '<div class="pg-modt">Couleur</div>' + pas(t, 'vmc', c0) +
        '<div class="pg-modt">Rez-de-chaussée</div><div class="pg-cale pg-lkc"><button type="button" data-vrt=""' + (mR.t ? '' : ' class="on"') + '>Comme la façade</button><button type="button" data-vrt="' + (mR.t || (t === 'pierre' ? 'enduit' : 'pierre')) + '"' + (mR.t ? ' class="on"' : '') + '>Autre matériau</button></div>' +
        (mR.t ? '<div class="pg-mats">' + LM.map(([k, n]) => '<button type="button" data-vrt="' + k + '"' + (mR.t === k ? ' class="on"' : '') + '>' + n.replace(/ \/ parpaing| préfabriqués/, '') + '</button>').join('') + '</div>' + pas(mR.t, 'vrc', (mR.col || '').toLowerCase()) : '') +
        (VO.enc ? '<label class="pg-f"><span>Encadrement de toutes les menuiseries</span><div><select data-venc="1">' + opt(ENCS, VO.enc) + '</select></div></label>' : '') +   // vient d'une maison type ; une par une = ④ Objets
        (meme ? '<div class="pg-mut pg-obn">Les 4 façades sont pareilles.</div>' : '<button type="button" data-a="matTout" class="pg-add pg-mtout">Mettre pareil sur les 4 façades</button>') + '</section>'; };
    if (poseFull && (!objMode || curStep !== 'obj')) { poseFull = false; pmFull = false; }   // objet posé (ou pose annulée) : retour à l'écran normal
    const objSec = fin => { const OB = G0.objets || [], OBn = OB.map((o, i) => ({ o, i })).filter(q => fin ? q.o.neuf && (q.o.face || 'avant') === vk : !q.o.neuf), B = boxesOf(M, (G0.vol || {}).annexes), X = objExt(B), FN = { avant: 'Face avant', arriere: 'Face arrière', 'pignon-g': 'Pignon gauche', 'pignon-d': 'Pignon droit' };
      const R = OB.map(o => objRect(o, B)), xs = B.flatMap(b => [b.x, b.x + b.w]).concat(R.flatMap(r => [r.x, r.x + r.w])), ys = B.flatMap(b => [b.y, b.y + b.d]).concat(R.flatMap(r => [r.y, r.y + r.d]));
      let x0 = Math.min(...xs) - 0.8, x1 = Math.max(...xs) + 0.8, y0 = Math.min(...ys) - 0.8, y1 = Math.max(...ys) + 0.8; const SW = 440, pd = 22, SH = !TAB ? 250 : pmFull ? Math.round(Math.max(200, Math.min(620, SW * (host.ownerDocument.documentElement.clientHeight || 768) / (host.ownerDocument.documentElement.clientWidth || 1024)))) : Math.round(Math.max(210, Math.min(420, (y1 - y0) / (x1 - x0) * (SW - 2 * pd) + 2 * pd))); let sc = Math.min((SW - 2 * pd) / (x1 - x0), (SH - 2 * pd) / (y1 - y0));
      let ox = (SW - (x1 - x0) * sc) / 2, oy = (SH - (y1 - y0) * sc) / 2; if (objFreeze) [x0, y1, sc, ox, oy] = objFreeze.split(',').map(Number);   // pendant un glisser : même cadrage
      const PX = x => ox + (x - x0) * sc, PY = y => oy + (y1 - y) * sc, f1 = v => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
      const COL = OBJ_COL;
      let svg = B.map(b => '<rect x="' + PX(b.x) + '" y="' + PY(b.y + b.d) + '" width="' + b.w * sc + '" height="' + b.d * sc + '" fill="#232b3d" stroke="#8892B0" stroke-width="1.2"/>').join('');
      OB.forEach((o, i) => { if (o.neuf) return; const r = R[i], c = COL[o.type] || '#fff', X0p = PX(r.x), Y0p = PY(r.y + r.d), w = Math.max(2, r.w * sc), h = Math.max(2, r.d * sc);
        svg += '<g class="pg-oskit" data-oi="' + i + '"><rect x="' + X0p + '" y="' + Y0p + '" width="' + w + '" height="' + h + '" fill="' + c + '" fill-opacity=".35" stroke="' + c + '" stroke-width="1.6"/>';
        if (o.type === 'escalier' && r.up) { const n = Math.max(1, Math.round((+o.z || 0) / 0.175)), ax = r.up[0] === 'x'; for (let k = 1; k < n; k++) svg += ax ? '<line x1="' + (X0p + w * k / n) + '" y1="' + Y0p + '" x2="' + (X0p + w * k / n) + '" y2="' + (Y0p + h) + '" stroke="' + c + '" stroke-width=".7"/>' : '<line x1="' + X0p + '" y1="' + (Y0p + h * k / n) + '" x2="' + (X0p + w) + '" y2="' + (Y0p + h * k / n) + '" stroke="' + c + '" stroke-width=".7"/>';
          const cx = X0p + w / 2, cy = Y0p + h / 2, dx = r.up === 'x+' ? 1 : r.up === 'x-' ? -1 : 0, dy = r.up === 'y+' ? -1 : r.up === 'y-' ? 1 : 0, L2 = (ax ? w : h) * 0.38;
          svg += '<line x1="' + (cx - dx * L2) + '" y1="' + (cy - dy * L2) + '" x2="' + (cx + dx * L2) + '" y2="' + (cy + dy * L2) + '" stroke="#fff" stroke-width="1.6"/><circle cx="' + (cx + dx * L2) + '" cy="' + (cy + dy * L2) + '" r="3" fill="#fff"/>'; }
        svg += '<text x="' + (X0p + w / 2) + '" y="' + (Y0p + h / 2 + 4) + '" text-anchor="middle" font-size="10" font-weight="700" fill="#fff" stroke="#10141d" stroke-width="2.5" paint-order="stroke">' + (i + 1) + '</text><title>' + esc(OBJ_K[o.type] + ' — ' + FN[o.face] + (o.type === 'pierre' || o.type === 'lib' ? '' : ' · glisse pour le déplacer')) + '</title>';
        const eT = TAB && !objMode && objGeste === 'etir' && pgSel && pgSel.k === 'obj' && pgSel.i === i;   // tablette : points du croquis seulement en « Étirer », sur l'objet choisi
        if (o.type === 'escalier' && (!TAB || eT)) { const en = objStairEnds(o, B); [['b', en.bot, '#3ecf8e', 'BAS de l’escalier (départ au sol) — glisse-le'], ['t', en.top, '#ff6b6b', 'HAUT de l’escalier (arrivée) — glisse-le']].forEach(([k, pt, cl, tt]) => { svg += '<circle class="pg-oh" data-oh="' + k + '" data-oi="' + i + '" cx="' + PX(pt[0]) + '" cy="' + PY(pt[1]) + '" r="' + (TAB ? 7 : 5.5) + '" fill="' + cl + '" stroke="' + (TAB ? 'transparent" stroke-width="14' : '#fff" stroke-width="1.5') + '"><title>' + tt + '</title></circle>'; }); }
        else if (eT && dessusEt(o)) { const f = o.face || 'avant', hz = f === 'avant' || f === 'arriere', dn = f === 'avant' || f === 'pignon-g' ? -1 : 1, s = o.type === 'renf' ? -dn : dn, gd = f === 'avant' || f === 'pignon-d' ? 1 : -1, mx = r.x + r.w / 2, my = r.y + r.d / 2;   // largeur (les deux bouts) et profondeur (le bord qui avance)
          [['a', hz ? [mx, s < 0 ? r.y : r.y + r.d] : [s < 0 ? r.x : r.x + r.w, my]], ['l', hz ? [gd > 0 ? r.x : r.x + r.w, my] : [mx, gd > 0 ? r.y : r.y + r.d]], ['r', hz ? [gd > 0 ? r.x + r.w : r.x, my] : [mx, gd > 0 ? r.y + r.d : r.y]]].forEach(([k, pt]) => { svg += '<circle class="pg-oh" data-oh="' + k + '" data-oi="' + i + '" cx="' + PX(pt[0]) + '" cy="' + PY(pt[1]) + '" r="7" fill="#EDA020" stroke="transparent" stroke-width="14"/>'; }); }
        svg += '</g>'; });
      if (objP1) svg += '<circle cx="' + PX(objP1.x) + '" cy="' + PY(objP1.y) + '" r="5" fill="#4aa3ff" stroke="#fff"/>';
      svg += '<text x="' + SW / 2 + '" y="' + (SH - 5) + '" text-anchor="middle" font-size="10" fill="#8892B0">FACE AVANT</text><text x="' + SW / 2 + '" y="12" text-anchor="middle" font-size="10" fill="#8892B0">FACE ARRIÈRE</text>' +
        '<text x="9" y="' + SH / 2 + '" font-size="10" fill="#8892B0" transform="rotate(-90 9 ' + SH / 2 + ')" text-anchor="middle">PIGNON G</text><text x="' + (SW - 10) + '" y="' + SH / 2 + '" font-size="10" fill="#8892B0" transform="rotate(90 ' + (SW - 10) + ' ' + SH / 2 + ')" text-anchor="middle">PIGNON D</text>';
      const hint = objMode === 'tour' ? 'Touche chaque menuiserie à entourer.' : TAB && !objMode ? (OBn.length ? 'Touche un objet, puis choisis sous le plan : ✥ Déplacer ou ⤢ Étirer.' : 'Touche un objet : le plan s’ouvre en grand pour le poser.') : objMode === 'escalier' ? (objPP.length ? '🪜 Clique maintenant le BAS de l’escalier (point VERT) sur le plan de façade : au sol, là où il démarre.' : objP1 ? '🪜 Croquis : clique maintenant le HAUT de l’escalier.' : '🪜 Sur le PLAN DE FAÇADE à droite : clique le HAUT de l’escalier (point ROUGE, ex. au bord du balcon, à sa hauteur), puis le BAS (point VERT, au sol). — ou 2 clics sur le croquis (bas puis haut).')
        : objMode === 'barriere' ? '🚧 Sur le PLAN DE FAÇADE à droite : survole le TRAIT sur lequel la barrière se pose (dalle de terrasse, dessus d’un muret, sol…) — il s’allume en bleu — puis clique dessus. Zoome à la molette si les traits sont serrés. Ensuite étire ses bouts bleus (même au-delà de la maison) et règle sa hauteur au point orange.'
        : objMode === 'descente' ? '🌧 Clique sur le PLAN DE FAÇADE (ou sur un mur du croquis) là où descend le tuyau : il va du sol jusqu’à la gouttière.'
        : ROOF_O[objMode] ? (objMode === 'fronton' ? '🔺 Clique sur le PLAN DE FAÇADE au MILIEU de la partie qui monte en pignon (côté pente du toit).' : OBJ_K[objMode] + ' : clique sur le PLAN DE FAÇADE, sur le toit, là où il se trouve (sur une façade côté pente) — ou sur un mur du croquis.')
        : objMode ? (objMode === 'balcon' ? '🟫 Clique sur le PLAN DE FAÇADE à la hauteur du DESSUS du balcon (il se cale sous la porte la plus proche) — ou sur le mur du croquis.' : '⬛ Clique sur le PLAN DE FAÇADE à la hauteur du dessus du palier (calé sous la porte) — ou sur le mur du croquis.') : (OB.length ? 'Sur le PLAN DE FAÇADE : clique un objet (ou sa carte) pour le SÉLECTIONNER, puis glisse-le — un objet relié (escalier sur un palier, barrière posée dessus) emmène tout son bloc ; ses points : ROUGE = haut, VERT = bas, ORANGE = côtés. Le spectre montre où il atterrit ; 🧲 accroches comme dans la zone de dessin (Alt = libre). Sur le croquis : glisse un objet pour le déplacer (il change de façade si tu l’amènes sur un autre mur) ; escalier : glisse son point VERT (bas) ou ROUGE (haut). Plans, plan masse et 3D suivent.' : 'Choisis un objet puis clique sur le croquis (vu de dessus, face avant en bas).');
      const fld = (i, k, lbl, v, tip, ph) => '<label' + (tip ? ' title="' + esc(tip) + '"' : '') + '>' + lbl + '<input type="number" step="0.05" data-of="' + k + '" value="' + (v === '' || v == null ? '' : Math.round(+v * 100) / 100) + '"' + (ph ? ' placeholder="' + ph + '"' : '') + '></label>';
      const ck = (k, lbl, v, tip) => '<label class="pg-ck" title="' + esc(tip || '') + '"><input type="checkbox" data-of="' + k + '"' + (v ? ' checked' : '') + '> ' + lbl + '</label>';
      // CALER sur une porte : dessus PILE au seuil, ou largeur PILE égale à celle de la baie (3 portes les plus proches de l'objet)
      const calePo = (o, i) => { const f = o.face || 'avant', MM = ((G0.vues || {})[f] || {}).menus || [], c = (+o.u || 0) + objLen(o) / 2, P = MM.map((m, k) => ({ m, k })).filter(q => q.m && /^(porte|pf)$/.test(q.m.type) && +q.m.w > 0).sort((p, q) => { const e = t => t.m.x === '' || t.m.x == null ? 99 : Math.abs(+t.m.x + t.m.w / 2 - c); return e(p) - e(q); }).slice(0, 3);
        return !P.length ? '' : '<div class="pg-span pg-cale"><span>Caler sur</span>' + P.map(q => { const nm = esc(q.m.ref || 'M' + (q.k + 1)); return '<button type="button" data-cale="z|' + i + '|' + q.k + '" title="Le DESSUS arrive pile en bas de ' + nm + '">⬍ Seuil de ' + nm + '</button><button type="button" data-cale="L|' + i + '|' + q.k + '" title="Même position et même largeur que ' + nm + '">⬌ Largeur de ' + nm + '</button>'; }).join('') + '</div>'; };
      // TABLETTE : devant quelle menuiserie (ou sur quel palier) l'objet est posé, et de combien il la dépasse
      const mpHead = (o, i, cote, ld) => { if (!MP_D[o.type]) return ''; const t = o.type, m = o.mp, BA = (((G0.baies || {})[o.face || 'avant']) || []).filter(q => t === 'renf' || t === 'barriere' || /^(porte|pf|garage)$/.test(q.type) || m && m.i === q.i), nmB = q => esc(q.ref || 'M' + (q.i + 1)), PB = t === 'escalier' ? OB.map((q, k) => ({ q, k })).filter(x => (x.q.type === 'palier' || x.q.type === 'balcon') && (x.q.face || 'avant') === (o.face || 'avant')) : [];
        const bt = (v, on, l) => '<button type="button" data-mpl="' + i + '|' + v + '"' + (on ? ' class="on"' : '') + '>' + l + '</button>', lks = +o.land, pose = t === 'escalier' ? 'Arrive à' : t === 'renf' ? 'En retrait' : t === 'marquise' || t === 'auvent' ? 'Au-dessus de' : 'Posé devant';
        let h = '<div class="pg-span pg-cale pg-mpc"><span>' + pose + '</span>' + PB.map(x => bt('o' + x.k, !m && ld === x.q, (x.q.type === 'palier' ? 'Palier ' : 'Balcon ') + (x.k + 1))).join('') + BA.map(q => bt(q.i, m && m.i === q.i, nmB(q) + ' <small>' + esc({ pf: 'porte-fenêtre', porte: 'porte', garage: 'garage', fenetre: 'fenêtre', oeil: 'œil-de-bœuf' }[q.type] || '') + '</small>')).join('') + bt('x', !m && !ld, '✋ Libre') + '</div>';
        if (m && !cote) { const f = (k, l, tip) => '<label title="' + tip + '">' + l + '<input type="number" step="0.05" data-mpk="' + k + '" value="' + Math.round((+m[k] || 0) * 100) / 100 + '"></label>'; h += f('dg', 'Dépasse à gauche (m)', 'ce qui dépasse de la menuiserie, à gauche') + f('dd', 'Dépasse à droite (m)', 'ce qui dépasse de la menuiserie, à droite') + (t === 'renf' ? f('dh', 'Dépasse en haut (m)', 'du haut de la menuiserie au plafond du creux') : t === 'marquise' || t === 'auvent' ? f('dh', 'Au-dessus de (m)', 'du haut de la menuiserie au bord avant') : ''); 
          h += '<span class="pg-mut pg-span">largeur ' + f1(objLen(o)) + ' m' + (t === 'balcon' || t === 'palier' ? ' · dessus à ' + f1(+o.z || 0) + ' m du sol' : t === 'renf' ? ' · hauteur ' + f1(+o.h || 0) + ' m' : '') + '</span>'; }
        return h; };
      // TABLETTE : la matière d'une modénature (la même sur le plan et en 3D) ; ajoutée par les travaux et en enduit : sa teinte
      const modMat = (o, i) => { const m = o.motif || 'zone'; if (/^(genoise|colomb)$/.test(m)) return ''; const mt = m === 'corniche' ? 'enduit' : o.mat || (m === 'bandeau' ? 'enduit' : 'pierre');
        return (m === 'corniche' ? '' : '<div class="pg-span pg-cale pg-lkc"><span>Matière</span>' + [['pierre', 'Pierre'], ['brique', 'Brique'], ['enduit', 'Enduit']].map(([v, l]) => '<button type="button" data-omat="' + i + '|' + v + '"' + (mt === v ? ' class="on"' : '') + '>' + l + '</button>').join('') + '</div>') +
          (o.neuf && mt === 'enduit' ? '<div class="pg-span pg-cale"><span>Teinte</span>' + segT('data-tnt="obj' + i, +o.tnt === 2 ? 2 : 1) + '</div>' : ''); };
      // TABLETTE : pierre, génoise, corniche, bandeau, chaîne d'angle, colombages -> le sens et l'épaisseur ici, la place et la longueur sur le plan
      const pierreTab = (o, i) => { const m = o.motif || 'zone', ch = /^ch[gd]$/.test(m), co = m === 'colomb', sg = (l, v) => '<button type="button" data-sens="' + i + '|' + v + '"' + ((o.sens || (ch ? 'v' : '')) === v ? ' class="on"' : '') + '>' + l + '</button>', ep = ch ? (o.sens === 'h' ? o.h : objLen(o)) : co ? (o.sens === 'v' ? objLen(o) : o.sens === 'h' ? o.h : o.lb > 0 ? o.lb : 0.15) : /^(genoise|corniche|bandeau)$/.test(m) ? o.h : null;
        return (ch || co ? '<div class="pg-span pg-cale pg-sens">' + (co ? sg('▦ Panneau', '') : '') + sg('↕ Vertical', 'v') + sg('↔ Horizontal', 'h') + '</div>' : '') + (ep == null ? '' : '<label title="sur le plan, on règle seulement sa place et sa longueur">' + (co ? 'Épaisseur des bois (m)' : 'Épaisseur (m)') + '<input type="number" step="0.01" data-oep="' + i + '" value="' + Math.round((+ep || 0) * 100) / 100 + '"></label>'); };
      const card = (o, i) => { const n = Math.max(1, Math.round((+o.z || 0) / 0.175)), run = objRun(o);
        let ex = ''; const mp = TAB && o.mp, P = h => { if (TAB) { ex += h; return ''; } return h; }, cote = o.type === 'escalier' && (o.dir || 'mur') !== 'mur', ld = o.type === 'escalier' && o.land !== '' && o.land != null && isFinite(+o.land) && OB[+o.land];   // TABLETTE : ce qui se règle au doigt sur le plan est rangé dans « Position exacte » ; posé devant une menuiserie, c'est elle qui donne la place
        let g = (TAB ? mpHead(o, i, cote, ld) : '') + P('<label>Façade<select data-of="face">' + opt(PG_VIEWS.map(([k, nm]) => [k, nm]), o.face) + '</select></label>');
        if (TAB && (o.type === 'balcon' || o.type === 'palier')) { const E = OB.map((q, k) => k).filter(k => OB[k].type === 'escalier' && OB[k].land !== '' && OB[k].land != null && +OB[k].land === i); g += '<div class="pg-span pg-cale pg-lkc"><span>Escalier</span>' + (E.length ? E.map(k => '<button type="button" class="on" data-lkv="' + k + '">🔗 Escalier ' + (k + 1) + ' relié</button>').join('') : '<button type="button" data-lka="' + i + '">＋ En ajouter un, relié</button>') + '</div>'; }
        if (o.type === 'balcon' || o.type === 'palier') g += P(fld(i, 'u', 'Position (m)', o.u, 'depuis le bord GAUCHE de la façade (comme les menuiseries)') + fld(i, 'L', 'Largeur (m)', o.L, 'le long du mur')) + fld(i, 'A', 'Avancée (m)', o.A, 'profondeur : de combien il sort du mur (se voit sur les pignons)') + (mp ? P : x => x)(fld(i, 'z', 'Dessus à (m)', o.z, 'hauteur du DESSUS de la dalle, depuis le sol')) + fld(i, 'ep', 'Épaisseur (m)', o.ep) +
          (o.type === 'palier' ? ck('plein', 'maçonné jusqu’au sol', o.plein !== false, 'palier plein (massif) ; décoché = dalle sur le vide') : '') + ck('gc', 'garde-corps', o.gc, 'garde-corps sur les côtés libres') + (o.gc ? fld(i, 'gch', 'H. garde-corps (m)', o.gch == null ? 1 : o.gch) + '<label>Type<select data-of="gcT">' + opt(GC_T, o.gcT || 'barreaux') + '</select></label>' : '') + (TAB ? '' : calePo(o, i));
        else if (o.type === 'escalier') g += P(fld(i, 'u', 'Position (m)', o.u, 'depuis le bord GAUCHE de la façade')) + (TAB && ld ? '<div class="pg-span pg-cale pg-lkc"><span>Par où</span>' + [['droite', '⇥ La gauche'], ['mur', '⇧ En face'], ['gauche', '⇤ La droite']].map(([v, l]) => '<button type="button" data-lset="' + i + '|dir|' + v + '"' + ((o.dir || 'mur') === v ? ' class="on"' : '') + '>' + l + '</button>').join('') + '</div>' : '<label class="pg-span">Sens<select data-of="dir">' + opt(OBJ_DIR, o.dir || 'mur') + '</select></label>') + (mp && !cote ? P : x => x)(fld(i, 'L', 'Largeur (m)', o.L)) + (mp || TAB && ld ? P : x => x)(fld(i, 'z', 'Hauteur à monter (m)', o.z, 'du sol jusqu’au palier / seuil')) + fld(i, 'run', 'Longueur (m)', +o.run > 0 ? o.run : '', 'longueur au sol (vide = ' + f1(run) + ' m : marches de 28 cm)', f1(run)) + fld(i, 'off', 'Écart du mur (m)', o.off || 0, 'distance entre le mur et l’escalier') +
          (TAB ? '' : '<label class="pg-span" title="à quoi le HAUT de l’escalier est accroché : il prend sa hauteur, se place pile sur son bord et le suit quand on le déplace">Arrive sur<select data-of="land">' + opt([['', 'auto (palier / balcon le plus proche)'], ['non', 'rien (seuil, sol…)']].concat(OB.map((q, j) => q.type === 'balcon' || q.type === 'palier' ? [String(j), OBJ_K[q.type] + ' ' + (j + 1) + ' — ' + (FN[q.face] || q.face) + ' à ' + f1(+q.z || 0) + ' m'] : null).filter(Boolean)), o.land == null ? '' : String(o.land)) + '</select></label>') +
          ck('plein', 'plein (maçonné)', o.plein !== false, 'coché = escalier massif ; décoché = marches seules sur limons, dessous LIBRE') + ck('gc', 'garde-corps', o.gc, 'rampe / garde-corps des deux côtés') + (o.gc ? fld(i, 'gch', 'H. garde-corps (m)', o.gch == null || o.gch === '' ? 0.9 : o.gch) + '<label>Type<select data-of="gcT">' + opt(GC_T, o.gcT || 'rampe') + '</select></label>' : '') + '<span class="pg-mut pg-span">' + n + ' marches de ' + Math.round((+o.z || 0) / n * 1000) / 10 + ' cm · giron ' + Math.round(run / n * 1000) / 10 + ' cm' + (run / n < 0.24 || run / n > 0.34 ? ' ⚠ giron inhabituel' : '') + '</span>';
        else if (o.type === 'pierre') g += (TAB ? modMat(o, i) + pierreTab(o, i) : '') + P('<label class="pg-span">Motif<select data-of="motif">' + opt(PIERRE_P, o.motif || 'zone') + '</select></label>' + fld(i, 'u', 'Position (m)', o.u, 'depuis le bord GAUCHE de la façade') + fld(i, 'L', 'Largeur (m)', o.L) + fld(i, 'z0', 'Bas à (m)', o.z0 || 0, 'depuis le sol') + fld(i, 'h', 'Hauteur (m)', o.h)) +
          (o.motif === 'genoise' ? '<label title="nombre de rangs de tuiles (1 à 4) ; chaque rang avance de 8 cm">Rangs<select data-of="rangs">' + opt([['1', '1 rang'], ['2', '2 rangs'], ['3', '3 rangs'], ['4', '4 rangs']], String(o.rangs || 2)) + '</select></label>' : '') +
          (o.motif === 'colomb' && !TAB && (o.lb > 0 || o.sens) ? fld(i, 'lb', 'Épaisseur des bois (m)', o.sens === 'v' ? objLen(o) : o.sens === 'h' ? o.h : o.lb) : '') +
          (o.motif === 'colomb' && !o.sens ? '<label title="dessin des bois entre les poteaux">Bois<select data-of="col">' + opt(COL_M, o.col || 'diag') + '</select></label>' + fld(i, 'pas', 'Entraxe poteaux (m)', o.pas || 0.8, 'distance entre deux poteaux (arrondie pour tomber juste aux deux bouts)') : '');
        else if (ROOF_O[o.type]) { const pn = roofFn(M).pan(o.face || 'avant'), mt = '<label>Matériau<select data-of="mat">' + opt(MATS, o.mat || (o.type === 'cheminee' ? 'brique' : 'enduit')) + '</select></label>';
          g += P(fld(i, 'u', 'Position (m)', o.u, 'bord gauche, depuis le bord GAUCHE de la façade') + fld(i, 'L', 'Largeur (m)', o.L));
          if (o.type === 'velux') g += fld(i, 'h', 'Longueur (m)', o.h, 'dans le sens de la pente (78×98 = taille courante)') + fld(i, 's', 'Depuis la gouttière (m)', o.s, 'distance mesurée LE LONG DE LA PENTE depuis le bas du toit');
          else if (o.type === 'solaire') { const nx = Math.max(1, Math.round((+o.L || 1) / 1.14)), ny = Math.max(1, Math.round((+o.h || 1.74) / 1.74)); g += fld(i, 'h', 'Longueur (m)', o.h, 'dans le sens de la pente (1 rangée = 1,74 m)') + fld(i, 's', 'Depuis la gouttière (m)', o.s, 'distance mesurée LE LONG DE LA PENTE depuis le bas du toit') + '<span class="pg-mut pg-span">' + nx + ' × ' + ny + ' = ' + (nx * ny) + ' panneaux · ≈ ' + (Math.round(nx * ny * 0.4 * 10) / 10).toString().replace('.', ',') + ' kWc</span>'; }
          else if (o.type === 'cheminee') g += fld(i, 'A', 'Profondeur (m)', o.A) + fld(i, 's', 'Recul du mur (m)', o.s, 'distance (vue de dessus) entre le mur de cette façade et la cheminée') + fld(i, 'dep', 'Dépasse du toit (m)', o.dep, 'hauteur au-dessus du point le plus haut du toit à son pied (règle : 40 cm au-dessus du faîtage s’il est à moins de 8 m)') + mt + '<div class="pg-span"><button data-a="chemPig" data-sd="g" class="pg-add" title="Place la cheminée contre le mur pignon de GAUCHE, à cheval sur le faîtage (souche de pignon, comme en Bretagne)">⬅ Souche sur le pignon</button> <button data-a="chemPig" data-sd="d" class="pg-add" title="Place la cheminée contre le mur pignon de DROITE, à cheval sur le faîtage">Souche sur le pignon ➡</button></div>';
          else if (o.type === 'lucarne') { const fm = o.forme || 'chien', pas = lucMur(o), mur = lucNu(o), bas = fm === 'bas';
            g += TAB ? '<div class="pg-span pg-lucf" role="group" aria-label="Forme">' + LUC_I.map(([k, l, p]) => '<button type="button" data-lset="' + i + '|forme|' + k + '" class="' + (k === fm ? 'on' : '') + '" aria-pressed="' + (k === fm) + '"><svg viewBox="0 0 44 32" width="44" height="32" aria-hidden="true"><path d="' + p + '"/></svg><span>' + l + '</span></button>').join('') + '</div>' : '<label class="pg-span" title="chien assis : en retrait sur le toit · trapèze : plus étroit en haut, toit presque plat, une ou plusieurs menuiseries · à fronton : façade maçonnée dont le triangle dépasse du petit toit · passante : dans le plan du mur, elle coupe l’égout et la gouttière · gerbière : passante avec une porte de grenier · petit pignon : le mur de la façade monte au-dessus de l’égout sous son petit toit, ses fenêtres sont celles de ③ · mur qui monte : pareil, sous un toit presque plat · toit qui descend plus bas : les tuiles continuent plus bas et la gouttière avec">Forme<select data-of="forme">' + opt(LUC_F, fm) + '</select></label>'; g +=
              (mur ? '' : pas ? fld(i, 'hb', 'Descend sous l’égout (m)', o.hb == null || o.hb === '' ? (fm === 'gerbiere' ? 1 : 0.6) : o.hb, 'de combien sa façade commence SOUS le haut du mur (elle coupe l’égout)') : fld(i, 's', 'Recul du mur (m)', o.s, 'distance (vue de dessus) entre le mur et la façade de la lucarne')) + (fm === 'trapeze' ? fld(i, 'Lh', 'Largeur en haut (m)', lucLh(o), 'plus petite que la largeur du bas : joues penchées · égale : façade rectangulaire') : '') +
              fld(i, 'hd', bas ? 'Descend de (m)' : mur ? 'Dépasse de l’égout (m)' : 'H. façade lucarne (m)', o.hd, bas ? 'de combien la gouttière est plus basse que celle d’à côté' : mur ? 'de combien le mur monte au-dessus de l’égout, au bord du petit pignon' : pas ? 'hauteur de sa façade, depuis son bas' : 'hauteur de sa façade, au-dessus de la couverture') + (mur && fm !== 'mur' ? '' : fld(i, 'pente', 'Pente du toit (°)', o.pente)) + (bas ? '' : mt); if (!mur && fm !== 'gerbiere') g += lucFenUI(o, i, fld); }
          else g += fld(i, 'hf2', 'Faîtage à (m)', o.hf2, 'hauteur du sommet, depuis le niveau 0 (≤ faîtage de la maison)') + mt + ck('bas', 'matériau jusqu’en bas', o.bas, 'la partie de façade SOUS le pignon prend aussi ce matériau (façade divisée : enduit / pierre / bardage…)');
          if (!pn && o.type !== 'cheminee') g += '<span class="pg-mut pg-span">⚠ pas de pan de toit visible depuis ' + (FN[o.face] || o.face) + ' (toit ' + (M.toit || '2pans') + ') : choisis la façade côté pente</span>';
          else g += '<span class="pg-mut pg-span">sur le plan de façade : glisse-le (gauche / droite et vers le haut / le bas de la pente)</span>'; }
        else if (FAC_O[o.type]) { const sel = (k, lst, v, lbl, tip) => '<label class="pg-span"' + (tip ? ' title="' + esc(tip) + '"' : '') + '>' + lbl + '<select data-of="' + k + '">' + opt(lst, v) + '</select></label>', ty = o.type, pnF = roofFn(M).pan(o.face || 'avant');
          if (ty === 'auvent') g += sel('forme', AUV_F, o.forme || 'appentis', 'Forme', 'un pan contre le mur (appentis) ou deux pans avec un petit pignon bois devant');
          if (ty === 'bow') g += sel('forme', BOW_F, o.forme || 'pans', 'Forme', 'à pans coupés (3 faces vitrées) ou carré');
          if (ty === 'lambreq') g += sel('forme', LAMB_F, o.forme || 'dents', 'Découpe', 'dessin du bas de la planche');
          g += P(fld(i, 'u', 'Position (m)', o.u, 'bord gauche, depuis le bord GAUCHE de la façade') + fld(i, 'L', 'Largeur (m)', o.L, 'le long du mur'));
          if (ty !== 'trifen' && ty !== 'lambreq') g += fld(i, 'A', 'Avancée (m)', o.A, 'de combien elle sort du mur (se voit sur les pignons et en 3D)');
          if (ty !== 'lambreq') g += (mp ? P : x => x)(fld(i, 'z0', ty === 'marquise' || ty === 'auvent' ? 'Bord avant à (m)' : ty === 'trifen' ? 'Base à (m)' : 'Bas à (m)', o.z0, ty === 'marquise' || ty === 'auvent' ? 'hauteur du BAS du bord avant, depuis le sol (au-dessus de la porte)' : 'depuis le sol'));
          if (ty === 'bow' || ty === 'porteaf') g += fld(i, 'h', 'Hauteur (m)', o.h, ty === 'bow' ? 'du bas jusqu’au départ de son petit toit' : 'du dessous jusqu’au dessus du volume en saillie');
          if (ty === 'bow') g += fld(i, 'all', 'Allège (m)', o.all, 'hauteur du muret sous les vitrages, depuis le bas du bow-window');
          if (ty === 'auvent' || ty === 'bow') g += fld(i, 'pente', 'Pente du toit (°)', o.pente);
          if (ty === 'trifen') g += fld(i, 'pente', 'Pente (°)', o.pente, 'vide = celle du toit', 'toit');
          if (ty === 'lambreq') g += fld(i, 'h', 'Hauteur (m)', o.h, 'hauteur de la planche, pointes comprises') + fld(i, 'pas', 'Motif tous les (m)', o.pas, 'largeur d’une dent / d’un feston');
          if (ty === 'bow' || ty === 'porteaf') g += '<label>Matériau<select data-of="mat">' + opt(MATS, o.mat || 'enduit') + '</select></label>';
          if (ty === 'porteaf') g += ck('cons', 'corbeaux dessous', o.cons !== false, 'consoles (corbeaux) sous la saillie — pierre, ou bois si bardage');
          g += '<span class="pg-mut pg-span">' + (ty === 'lambreq' ? (pnF ? 'sous le bord du toit (égout, au bout du débord)' : 'sous les rampants du pignon') : ty === 'trifen' && pnF ? '⚠ cette façade porte un pan de toit : la fenêtre triangulaire va normalement dans un PIGNON' : ty === 'porteaf' ? 'les menuiseries de la façade restent visibles dans la saillie' : 'sur le plan de façade : sélectionne-la puis glisse-la (gauche / droite, haut / bas) ; ' + (TAB ? '« Étirer » règle sa largeur' : 'ses bouts ORANGE règlent la largeur')) + '</span>'; }
        else if (o.type === 'descente') { const t = dpTop(o, M); g += fld(i, 'u', 'Position (m)', o.u, 'bord gauche du tuyau, depuis le bord GAUCHE de la façade') + fld(i, 'zt', 'Haut à (m)', o.zt, 'hauteur de la gouttière depuis le niveau 0 — vide = égout de la maison (' + f1(t.auto) + ' m)', f1(t.auto) + ' auto') + '<span class="pg-mut pg-span">' + (t.deb ? 'col de cygne jusqu’au bord du toit (débord ' + f1(t.deb) + ' m) · ' : 'pas de pan de toit de ce côté : tuyau droit · ') + 'glisse-la à gauche / à droite sur le plan de façade</span>'; }
        else if (o.type === 'renf') g += P(fld(i, 'u', 'Position (m)', o.u, 'bord gauche du creux, depuis le bord GAUCHE de la façade') + fld(i, 'L', 'Largeur (m)', o.L)) + (mp ? P : x => x)(fld(i, 'h', 'Hauteur (m)', o.h) + fld(i, 'z0', 'Bas à (m)', o.z0 || 0, 'depuis le sol')) + fld(i, 'A', 'Profondeur (m)', o.A, 'de combien le mur du fond est en retrait') +
          ck('ite', 'isolé comme la façade', o.ite, 'coché : fond, côtés et plafond du renfoncement reçoivent aussi l’isolant et l’enduit ; décoché : ils restent comme avant travaux (et ne comptent pas dans les surfaces)') + '<span class="pg-mut pg-span">la menuiserie qui est dedans recule avec lui (3D)</span>';
        else if (o.type === 'barriere') g += '<label class="pg-span">Type<select data-of="st">' + opt(BAR_T, o.st || 'barreaux') + '</select></label>' +
          '<label class="pg-span" title="palier / balcon sur lequel la barrière est posée : elle le suit quand on le déplace (ses bouts et sa hauteur restent réglables seuls)">🔗 Posée sur<select data-of="on">' + opt([['', 'auto (palier / balcon à sa hauteur)'], ['non', 'rien (libre)']].concat(OB.map((q, j) => q.type === 'balcon' || q.type === 'palier' ? [String(j), OBJ_K[q.type] + ' ' + (j + 1) + ' — ' + (FN[q.face] || q.face) + ' à ' + f1(+q.z || 0) + ' m'] : null).filter(Boolean)), o.on == null ? '' : String(o.on)) + '</select></label>' + P(fld(i, 'u', 'Position (m)', o.u, 'bout gauche, depuis le bord GAUCHE de la façade') + fld(i, 'L', 'Longueur (m)', o.L)) + fld(i, 'h', 'Hauteur (m)', o.h) + fld(i, 'z0', 'Bas à (m)', o.z0 || 0, 'depuis le sol') + fld(i, 'off', 'Écart du mur (m)', o.off || 0, 'distance entre le mur et la barrière (vue de dessus / plan masse)') + '<span class="pg-mut pg-span">sur le plan de façade : glisse les bouts BLEUS (longueur), le point ORANGE (hauteur), la barrière elle-même (position)</span>';
        else g += '<label class="pg-span">Bloc<select data-of="obj">' + opt([['', '— choisir dans la bibliothèque d’objets']].concat(OBJ_CHOICES.filter(c => c[0] !== '')).concat(o.obj && !OBJ_CHOICES.some(c => c[0] === o.obj) ? [[o.obj, '(bloc choisi)']] : []), o.obj || '') + '</select></label>' + fld(i, 'u', 'Position (m)', o.u) + fld(i, 'L', 'Largeur (m)', o.L) + fld(i, 'A', 'Profondeur (m)', o.A) + fld(i, 'z0', 'Bas à (m)', o.z0 || 0, 'depuis le sol') + fld(i, 'h', 'Hauteur (m)', o.h) + ck('apres', 'après travaux seulement', o.apres, 'coché = dessiné seulement sur la rangée APRÈS');
        g += P('<label title="ordre d’affichage sur les plans de façade quand deux objets se chevauchent (comme les calques d’AutoCAD) : premier plan = devant tous les autres objets, arrière-plan = derrière eux ; auto = le plus en avant (profondeur) passe devant">Affichage<select data-of="ord">' + opt([['', 'auto (profondeur)'], ['avant', '⬆ premier plan'], ['arriere', '⬇ arrière-plan']], o.ord || '') + '</select></label>');
        if (!TAB && o.mp) g += '<span class="pg-mut pg-span">🔗 posé devant ' + esc(o.mp.ref || 'M' + (o.mp.i + 1)) + ' : il suit cette menuiserie</span>';
        if (ex) g += '<details class="pg-span pg-exact"' + (objExact ? ' open' : '') + '><summary>Position exacte' + (mp ? ' (le détache de la menuiserie si la hauteur change)' : '') + '</summary><div class="pg-cg">' + ex + '</div></details>';
        const op = objOpen.has(i), nm = o.type === 'pierre' && PIERRE_N[o.motif] ? PIERRE_N[o.motif] : o.type === 'barriere' && (o.st === 'portail' || o.st === 'portillon' || o.st === 'grillage') ? { portail: '⛩ Portail', portillon: '🚪 Portillon', grillage: '🏡 Clôture' }[o.st] : o.type === 'lucarne' && o.forme && o.forme !== 'chien' ? { fronton: '🛖 Lucarne à fronton', passante: '🛖 Lucarne passante', gerbiere: '🛖 Gerbière', mur: '🔺 Petit pignon', trapeze: '🛖 Chien assis trapèze' }[o.forme] || OBJ_K[o.type] : OBJ_K[o.type];
        const sum = (FN[o.face] || o.face || '') + (o.L != null ? ' · ' + f1(+o.L || 0) + ' m' : '') + (o.type === 'escalier' || o.type === 'balcon' || o.type === 'palier' ? ' · h ' + f1(+o.z || 0) + ' m' : '');
        return '<div class="pg-card pg-ocard' + (op ? '' : ' pg-fold') + '" data-oi="' + i + '" style="--oc:' + (COL[o.type] || '#fff') + '"><div class="pg-cr"><button data-a="objFold" class="pg-fbtn" title="' + (op ? 'Replier' : 'Déplier (toutes les cotes)') + '">' + (op ? '▾' : '▸') + '</button><b class="pg-onum" style="background:' + (COL[o.type] || '#fff') + '">' + (i + 1) + '</b><b>' + nm + '</b>' + (op ? '' : '<span class="pg-mut pg-osum">' + esc(sum) + '</span>') + '<span style="flex:1"></span>' + (op && !TAB && (o.type === 'escalier' || o.type === 'balcon' || o.type === 'palier') ? '<button data-a="objRe" title="Replacer en cliquant sur le croquis">📍 Replacer</button>' : '') + '<button data-a="objDel" title="Retirer">✕</button></div>' + (op ? '<div class="pg-cg">' + g + '</div>' : '') + '</div>'; };
      if (objLastN >= 0 && OB.length > objLastN) { if (TAB) { objOpen.clear(); objVu = OB.length - 1; pgSel = { k: 'obj', i: objVu }; objOpen.add(objVu); } else for (let k = objLastN; k < OB.length; k++) objOpen.add(k); } objLastN = OB.length;
        const B1 = (t, ti, st, lbl) => '<button data-a="objAdd" data-t="' + t + '"' + (st ? ' data-st="' + st + '"' : '') + ' class="pg-add pg-addc' + ((t === 'barriere' ? objMode === 'barriere' && barSt === (st || '') : objMode === t) ? ' on' : '') + '" style="--oc:' + (OBJ_COL[t === 'bandeau' || FAC_ELT[t] ? 'pierre' : t] || '#fff') + '" title="' + esc(ti || '') + '">＋ ' + (lbl || OBJ_K[t]) + '</button>';
        const MODN = () => [B1('pierre', 'zone en pierre sur la façade affichée'), B1('bandeau', 'bandeau horizontal en saillie sur toute la façade affichée (20 cm)', '', '▭ Bandeau'), B1('genoise', 'génoise : 2 rangs de tuiles en saillie sous l’égout, toute la façade affichée (maisons provençales, du Sud-Ouest…)', '', '〰 Génoise'), B1('corniche', 'corniche moulurée sous l’égout, toute la façade affichée', '', '▬ Corniche'), B1('chaines', 'chaînes d’angle en pierre (harpage) aux DEUX coins de la façade affichée', '', '▥ Chaînes d’angle'), B1('colomb', 'colombages (pans de bois) : à l’étage s’il y en a un, sinon sur tout le mur ; les bois s’arrêtent aux menuiseries', '', '▦ Colombages')];
      const unOuv = !objMode && (OBn.some(q => objOpen.has(q.i)) || !fin && tourOuv && V.menus.some(encAv));
      if (fin) return unOuv ? '<button data-a="objMore" class="pg-add pg-omore">＋ Ajouter une autre modénature</button><div class="pg-ocards">' + OBn.map(q => card(q.o, q.i)).join('') + '</div>' : '<div class="pg-modt">Ajouter sur le mur</div><div class="pg-ogrid">' + MODN().join('') + '</div>' + (OBn.length ? '<div class="pg-ocards">' + OBn.map(q => card(q.o, q.i)).join('') + '</div>' : '');
      const L = '<section class="pg-s pg-c-obj"><h3>🧱 Objets — ' + vName(vk) + ' <small>un objet posé ici apparaît sur TOUTES les façades concernées, sur le plan masse et en 3D · ▸ déplie ses cotes · clic sur une carte + Ctrl+C / Ctrl+V = le dupliquer</small></h3>' +
        (() => { if (TAB && unOuv) return '<button data-a="objMore" class="pg-add pg-omore">＋ Ajouter un autre objet</button>';   // tablette : une fiche d'objet ouverte = elle seule, sans avoir à faire défiler
          const grp = (h, bs) => '<div class="pg-ogh">' + h + '</div><div class="pg-ogrid">' + bs.join('') + '</div>';
          return '<div class="pg-obtns">' + (TAB ? '<div class="pg-dejala"><span>Ici : ce qui <b>existe déjà</b> sur la maison.</span><button type="button" data-a="versFin">Ajouté par les travaux ? Finitions ›</button></div>' : '') + grp('Façade', [B1('balcon', 'dalle en porte-à-faux, clic sur le plan à la hauteur de son dessus'), B1('palier', 'palier / terrasse maçonnée'), B1('escalier', 'clic HAUT puis BAS sur le plan de façade'), B1('renf', 'creux dans le mur (porte en retrait) : largeur, hauteur, profondeur — se voit en 3D')].concat(TAB ? [] : MODN()))+ (TAB ? '<div class="pg-ogh">Modénatures</div><div class="pg-modt">Contour de menuiserie</div><div class="pg-ogrid pg-og1"><button data-a="tour" class="pg-add pg-addc" style="--oc:' + OBJ_COL.pierre + '">▣ Toucher les menuiseries à entourer</button></div><div class="pg-modt">Sur le mur</div><div class="pg-ogrid">' + MODN().join('') + '</div>' : '') +
            // barrières / clôtures / portails : retirés des plans 2D (détail réservé à la 3D) — les anciens restent listés pour pouvoir les retirer
            grp('Avancées', [B1('marquise', 'marquise vitrée au-dessus de la porte d’entrée (verre + cadre métal sur consoles)'), B1('auvent', 'petit toit de tuiles sur consoles au-dessus d’une porte (un pan ou deux pans)'), B1('bow', 'bow-window : avancée vitrée à pans coupés avec allège et petit toit en croupe'), B1('porteaf', 'porte-à-faux / encorbellement : l’étage avance au-dessus du rez-de-chaussée (corbeaux dessous)'), B1('trifen', 'fenêtre triangulaire dans le pignon, qui suit la pente du toit'), B1('lambreq', 'lambrequins : planche de bois découpée sous le bord du toit (chalets, villas balnéaires)')]) +
            grp('Toiture', [B1('velux', 'fenêtre de toit posée dans la pente'), B1('solaire', 'panneaux photovoltaïques sur la pente (1,13 × 1,72 m chacun)'), B1('cheminee', 'souche de cheminée'), B1('lucarne', 'lucarne à deux pans (chien assis) avec sa fenêtre'), B1('fronton', 'partie de la façade qui monte en PIGNON avec son petit toit')]) +
            grp('Eaux pluviales', [B1('descente', 'descente EP : clique sur le plan de façade là où elle descend'), '<button data-a="dp2" class="pg-add" title="une descente à chaque bout de ' + esc(vName(vk)) + '">＋ Descentes aux 2 bouts</button>', '<label class="pg-add pg-gtck" title="gouttières sous les bords de toit"><input type="checkbox" data-gt="gout"' + (M.gout !== false ? ' checked' : '') + '> Gouttières</label>', '<select class="pg-add" data-gt="gtMat" title="matériau des gouttières et descentes">' + opt([['zinc', 'Zinc'], ['pvc', 'PVC blanc'], ['alu', 'Alu anthracite'], ['cuivre', 'Cuivre']], M.gtMat || 'zinc') + '</select>']) +
            (() => { const E = (M.hsE || {})[vk] || {}, K = (M.hsK || {})[vk] || {}, v = x => x === '' || x == null ? '' : x, on = ['l', 'r'].some(c => v(E[c]) !== '') || ['a', 'b'].some(c => v(K[c]) !== '');
              return '<div class="pg-ogh">Terrain</div><div class="pg-terr' + (on ? ' on' : '') + '" title="La maison reste DROITE : c’est le terrain qui descend. Le plan de façade (◆ orange à glisser), le plan masse et la 3D suivent.">⛰ <b>Pente du terrain</b> devant ' + esc(vName(vk)) +
                '<span>soubassement visible au bout gauche <input type="number" step="0.05" min="0" data-hse="' + vk + '|l" value="' + v(E.l) + '" placeholder="' + (+M.Hs || 0) + '"> m · au bout droit <input type="number" step="0.05" min="0" data-hse="' + vk + '|r" value="' + v(E.r) + '" placeholder="' + (+M.Hs || 0) + '"> m</span>' +
                '<span>la pente va de <input type="number" step="0.05" min="0" data-hsk="' + vk + '|a" value="' + v(K.a) + '" placeholder="0"> à <input type="number" step="0.05" min="0" data-hsk="' + vk + '|b" value="' + v(K.b) + '" placeholder="fin"> m <small class="pg-mut">depuis le bord gauche vu de dehors ; plat avant et après</small></span>' +
                (on ? '<button data-a="hseClr" class="pg-add" title="Terrain plat sur cette façade (soubassement général)">↺ Plat</button>' : '') + '</div>'; })() +
            (objMode ? '<div class="pg-ogrid"><button data-a="objEsc" class="pg-add">✕ Annuler la pose</button></div>' : '') + '</div>'; })() +
        '<div class="pg-note' + (objMode ? ' pg-ohint' : '') + '">' + hint + '</div>' + (() => { const lk = TAB && !objMode ? lierPaire(OB) : null;
          if (lk) { const n = lk.q.type === 'balcon' ? 'le balcon' : 'le palier'; return '<div class="pg-gcask pg-lkask"><div><b>🔗 Relier l’escalier et ' + n + ' ?</b><small>Ils deviennent un seul objet : l’escalier prend la hauteur du ' + n.slice(3) + ', se colle à lui et le suit partout.</small></div><button data-a="lkYes" class="pg-add pg-fait">Oui, relier</button><button data-a="lkNo" class="pg-add">Non</button></div>'; }
          const g = gcPending(OB, B), si = g ? OB.indexOf(g.s) : -1, li = g ? OB.indexOf(g.l) : -1; if (si < 0 || li < 0) return '';
          return '<div class="pg-gcask">🔗 L’escalier ' + (si + 1) + ' arrive sur le ' + (g.l.type === 'balcon' ? 'balcon' : 'palier') + ' ' + (li + 1) + ' : relier leurs garde-corps ? <small>(rampe de l’escalier + garde-corps du ' + g.l.type + ', ouvert seulement au droit de l’escalier)</small><span style="flex:1"></span><button data-a="gcYes" class="pg-add on">Oui, relier</button><button data-a="gcNo" class="pg-add">Non</button></div>'; })() + (() => { const fb = floatBar(OB); if (!fb) return ''; const o = fb.o, z = +o.z0 || 0, low = z <= 1.2;
          const bt = [['fbTer', '＋ Terrasse maçonnée dessous', 'palier plein, à la hauteur de la barrière, sur toute sa longueur'], ['fbBal', '＋ Balcon dessous', 'dalle en porte-à-faux à la hauteur de la barrière']];
          return '<div class="pg-gcask pg-float">🚧 La barrière ' + (fb.i + 1) + ' est à ' + f1(z) + ' m du sol, <b>dans le vide</b> : rien ne la porte. Ajouter dessous ?<span style="flex:1"></span>' + (low ? bt : bt.slice().reverse()).map((b, k) => '<button data-a="' + b[0] + '" data-oi="' + fb.i + '" class="pg-add' + (k ? '' : ' on') + '" title="' + b[2] + '">' + b[1] + '</button>').join('') +
            '<button data-a="fbSol" data-oi="' + fb.i + '" class="pg-add" title="la barrière descend au sol">⬇ Au sol</button><button data-a="fbOk" data-oi="' + fb.i + '" class="pg-add" title="ne plus demander pour cette barrière">Laisser</button></div>'; })() +
        tourCarte() + (OBn.length ? '<div class="pg-ocards">' + OBn.map(q => card(q.o, q.i)).join('') + '</div>' : TAB && V.menus.some(encAv) ? '' : '<div class="pg-mut">Aucun objet sur la maison pour l’instant.</div>') + '</section>';
      objSk = '<section class="pg-s pg-c-osk"><h3>🗺 ' + (TAB ? 'Vue de dessus' + objSw() : 'Croquis — vu de dessus') + ' <small>face avant en bas · glisse un objet pour le déplacer (il change de façade si tu l’amènes sur un autre mur) ; escalier : point VERT (bas) / ROUGE (haut)</small></h3><div class="pg-osk' + (TAB && pmFull ? ' pg-fullw' : '') + '"><svg class="pg-osvg' + (objMode ? ' pg-omode' : '') + '" viewBox="0 0 ' + SW + ' ' + SH + '" data-tf="' + [x0, y1, sc, ox, oy].join(',') + '">' + svg + '</svg>' + (TAB && !objMode && pgSel && pgSel.k === 'obj' && OB[pgSel.i] && dessusEt(OB[pgSel.i]) ? '<div class="pg-selhint">' + gesteSw() + '</div>' : '') + (TAB ? '<button type="button" class="pg-fsb" data-a="oskFull" title="Le plan sur tout l’écran" aria-label="Plein écran">⛶</button>' : '') + '</div></section>'; return L; };
    let objSk = '';
    const T2 = !!M.teinte2, sw2 = n => '<i class="pg-sw" style="background:' + esc((n === 2 ? M.teinte2 : M.teinte) || 'transparent') + '"></i>';
    const segT = (att, cur, tete) => '<div class="pg-seg3 pg-segt">' + (tete || []).map(([v, l]) => '<button type="button" ' + att + '|' + v + '"' + (String(cur) === String(v) ? ' class="on"' : '') + '>' + l + '</button>').join('') + [1, 2].map(n => '<button type="button" ' + att + '|' + n + '"' + (+cur === n ? ' class="on"' : '') + ' aria-label="Teinte ' + n + '">' + (n === 2 && !T2 ? '＋ 2' : sw2(n) + n) + '</button>').join('') + '</div>';
    const treated = f => { const VO = G0.vues[f] || {}, o = (VO.fin || {}).m; return o === 'ite' || o === 'd3' || o !== 'non' && !!VO.ite; };
    // ▣ TABLETTE : CONTOUR DE MENUISERIE, le même réglage en ④ (déjà là, plan avant) et en ⑤ (ajouté par les travaux, plan après) : les quatre côtés se touchent, puis largeur, matière, teinte
    const encBox = (S, ap) => { const of = m => ap ? encAp(m) : encAv(m), E = S.map(m => of(m)).filter(Boolean), e = E[0], K = ap ? 1 : 0, tous = f => S.length > 0 && S.every(m => { const q = of(m); return q && f(q, m); }), cote = (k, l) => { const no = k === 'b' && !S.some(encBas); return '<button type="button" class="c-' + k + (!no && S.some(m => of(m)) && S.every(m => { const q = of(m); return k === 'b' && !encBas(m) || q && encS(q).includes(k); }) ? ' on' : '') + '" data-es="' + K + '|' + k + '"' + (no ? ' disabled title="une porte n’a pas de contour en bas"' : '') + '>' + l + '</button>'; };
      return '<div class="pg-span pg-enc"><div class="pg-encd" role="group" aria-label="Côtés du contour">' + cote('h', 'Haut') + cote('g', 'Gauche') + '<span class="pg-encm" aria-hidden="true"></span>' + cote('d', 'Droite') + cote('b', 'Bas') + '</div><div class="pg-encr"><button type="button" data-es="' + K + '|*"' + (tous((q, m) => [...'gdh' + (encBas(m) ? 'b' : '')].every(c => encS(q).includes(c))) ? ' class="on"' : '') + '>▣ Tout autour</button>' +
        (e ? '<label>Largeur (cm)<input type="text" inputmode="decimal" data-el="' + K + '" value="' + cm1(e.l) + '"></label>' : '') + '</div></div>' + (!e ? '' :
        '<div class="pg-span pg-cale pg-lkc"><span>Matière</span>' + [['enduit', 'Enduit'], ['pierre', 'Pierre'], ['brique', 'Brique']].map(([v, l]) => '<button type="button" data-et="' + K + '|' + v + '"' + (tous(q => q.t === v) ? ' class="on"' : '') + '>' + l + '</button>').join('') + '</div>' +
        (ap && E.some(q => q.t === 'enduit') ? '<div class="pg-span pg-cale"><span>Teinte du contour</span>' + segT('data-tnt="tour', E.every(q => +q.c === 2) ? 2 : 1) + '</div>' : '') +
        '<button type="button" data-ex="' + K + '" class="pg-add pg-span">✕ Retirer ' + (E.length > 1 ? 'ces ' + E.length + ' contours' : 'ce contour') + '</button>'); };
    const nmM = (m, k) => esc(m.ref || 'M' + (k + 1));
    const tourCarte = () => { const L = V.menus.map((m, k) => ({ m, k })).filter(q => encAv(q.m)); if (!TAB || !L.length || objMode) return ''; if (!L.some(q => q.k === tourSel)) tourSel = null; const ouv = tourOuv && ![...objOpen].some(k => (G0.objets || [])[k] && !G0.objets[k].neuf);
      const S = tourSel == null ? L : L.filter(q => q.k === tourSel);
      return '<div class="pg-card pg-ocard pg-tour' + (ouv ? '' : ' pg-fold') + '" style="--oc:' + OBJ_COL.pierre + '"><div class="pg-cr"><button data-a="tourFold" class="pg-fbtn" title="' + (ouv ? 'Replier' : 'Déplier') + '">' + (ouv ? '▾' : '▸') + '</button><b>▣ Contours de menuiserie</b><span class="pg-mut pg-osum">' + L.length + '</span></div>' + (!ouv ? '' : '<div class="pg-cg">' +
        '<div class="pg-span pg-cale pg-tourl"><span>Lesquels</span>' + (L.length > 1 ? '<button type="button" data-tsel=""' + (tourSel == null ? ' class="on"' : '') + '>Tous</button>' : '') + L.map(q => '<button type="button" data-tsel="' + q.k + '"' + (tourSel === q.k || L.length < 2 ? ' class="on"' : '') + '>' + nmM(q.m, q.k) + '</button>').join('') + '<button data-a="tour" type="button" class="pg-tourp">＋ / − Choisir sur le plan</button></div>' + encBox(S.map(q => q.m), false) + '</div>') + '</div>'; };
    // 🎨 TABLETTE, finitions : teinte principale (1) ou secondaire (2) de la fiche, façade par façade, puis pour chaque élément enduit de la façade affichée
    const t2r = (l, h) => '<div class="pg-t2r"><span>' + l + '</span>' + h + '</div>', modNom = o => (PIERRE_N[o.motif] || (o.motif === 'soub' ? '▤ Soubassement en pierre' : '▨ Zone en pierre')).replace(/^\S+ /, '');
    const tntTab = () => { const VO = G0.vues[vk] || {}, t = VO.tnt || {}, FT = [1, 2].map(n => { const c = n === 2 ? M.teinte2 : M.teinte, nom = n === 2 ? M.teinte2Nom : M.teinteNom; return '<button type="button" class="pg-t2c" data-tntp="' + n + '"><i class="pg-sw" style="background:' + esc(c || 'transparent') + '"></i><span><b>' + n + ' · ' + (n === 2 ? 'Secondaire' : 'Principale') + '</b>' + esc(nom || c || (n === 2 ? 'aucune dans la fiche : toucher pour choisir' : 'aucune : toucher pour choisir')) + '</span></button>'; }).join('');
      const OBv = (G0.objets || []).map((o, i) => ({ o, i })).filter(q => q.o.type === 'pierre' && (q.o.face || 'avant') === vk && +q.o.tnt > 0 && q.o.apr !== 'cache'), E = V.menus.map(encAp).filter(e => e && e.t === 'enduit'), sbs = +M.Hs > 0 || +(((M.hsE || {})[vk] || {}).l) > 0 || +(((M.hsE || {})[vk] || {}).r) > 0, solI = VO.iteBas === 'sol',
        el = (treated(vk) && sbs ? t2r('Soubassement', segT('data-tnt="sb', solI || VO.sbFin === 'd3' ? (+t.sb === 2 ? 2 : 1) : 0, solI ? [] : [[0, 'Tel quel']])) : '') + (E.length ? t2r('Contours de menuiserie', segT('data-tnt="tours', E.every(e => +e.c === 2) ? 2 : 1)) : '') + OBv.map(q => t2r(modNom(q.o), segT('data-tnt="obj' + q.i, +q.o.tnt))).join('');
      return '<section class="pg-s pg-c-tnt pg-t2"><h3>🎨 Teintes de l’enduit</h3><div class="pg-t2h">' + FT + '</div><div class="pg-ogh">Les murs</div>' + PG_VIEWS.map(([f]) => t2r(vName(f), treated(f) ? segT('data-tnt="mur' + f, +((G0.vues[f] || {}).tnt || {}).m === 2 ? 2 : 1) : '<i class="pg-mut">pas d’enduit neuf</i>')).join('') +
        (el ? '<div class="pg-ogh">Sur ' + esc(vName(vk).toLowerCase()) + '</div>' + el : '') +
        '<div class="pg-note pg-t2n">🧊 En 3D : bouton « Changer les teintes », puis touche un mur, un contour ou une modénature.</div></section>'; };
    // ⑤ TABLETTE, MENUISERIES : on en touche une (sur le plan ou ici), ou « Toutes », puis on dit ce que les travaux lui font : remplacée ou gardée, son volet, son contour
    const finMen = () => { const MM = V.menus; if (finSel != null && !MM[finSel]) finSel = null; const S = finSel == null ? MM : [MM[finSel]], vr = S.map(m => volAfter(m)), v1 = vr.every(v => v === vr[0]) ? vr[0] : null, rp = S.map(m => modDe(m, M)), m1 = S[0];
      const b = (v, l) => '<button type="button" data-fmod="' + v + '"' + (rp.every(x => x === !!v) ? ' class="on"' : '') + '>' + l + '</button>', vieux = S.filter(m => encAv(m) && !encAp(m));
      return '<section class="pg-s pg-c-men"><h3>🪟 Menuiseries après travaux</h3>' + (!MM.length ? '<div class="pg-note">Pas de menuiserie sur cette façade.</div></section>' :
        '<div class="pg-cale pg-tourl"><span>Touche-la sur le plan, ou ici</span>' + (MM.length > 1 ? '<button type="button" data-fsel=""' + (finSel == null ? ' class="on"' : '') + '>Toutes</button>' : '') + MM.map((m, k) => '<button type="button" data-fsel="' + k + '"' + (finSel === k || MM.length < 2 ? ' class="on"' : '') + '>' + nmM(m, k) + '</button>').join('') + '</div>' +
        '<div class="pg-mut pg-finl"><i class="r"></i> remplacée <i class="g"></i> gardée</div><div class="pg-fing"><div class="pg-span pg-fint">' + (S.length > 1 ? 'Les ' + S.length + ' menuiseries' : nmM(m1, MM.indexOf(m1)) + ' · ' + esc(FAC_TYPES[m1.type] || m1.type) + ' ' + fm2(m1.w) + ' × ' + fm2(m1.h)) + '</div>' +
        '<div class="pg-span pg-cale pg-lkc"><span>Pendant les travaux</span>' + b(1, (M.menuCol ? '<i class="pg-sw" style="background:' + esc(M.menuCol) + '"></i> ' : '') + 'Remplacée' + (S.length > 1 ? 's' : '')) + b(0, 'Gardée' + (S.length > 1 ? 's' : '')) + '</div>' +
        '<div class="pg-span pg-modt">Contour neuf</div>' + (vieux.length ? '<div class="pg-span pg-cale pg-lkc"><span>' + (treated(vk) ? 'L’enduit neuf cache ' + (vieux.length > 1 ? 'les ' + vieux.length + ' contours actuels' : 'le contour actuel') : 'Le contour actuel reste') + '</span><button type="button" data-a="encRef">↻ ' + (vieux.length > 1 ? 'Refaire les mêmes' : 'Refaire le même') + '</button></div>' : '') + encBox(S, true) + '<label class="pg-f"><span>Volet après travaux</span><div><select data-fva>' + opt((v1 == null ? [['', '— différents']] : []).concat(VOLA), v1 || '') + '</select></div></label>' +
        (() => { const SA = treated(vk) ? S.filter(m => m.appui) : []; if (!SA.length) return ''; const a0 = SA.every(m => (m.apAp || '') === (SA[0].apAp || '')) ? SA[0].apAp || 'repris' : ''; return '<label class="pg-f"><span>Appui après travaux</span><div><select data-fap>' + opt((a0 ? [] : [['', '— différents']]).concat([['repris', 'repris devant l’isolant'], ['englobe', 'caché par l’isolant'], ['conserve', 'gardé tel quel']]), a0) + '</select></div></label>'; })() + '</div></section>'); };
    // ⑤ TABLETTE, MODÉNATURES : celles que les travaux ajoutent (elles se voient tout de suite sur le plan APRÈS), et ce que deviennent celles qui existent déjà
    const finMod = () => { const OBv = (G0.objets || []).map((o, i) => ({ o, i })).filter(q => q.o.type === 'pierre' && !q.o.neuf && (q.o.face || 'avant') === vk), h = objSec(true);
      return '<section class="pg-s pg-c-mod"><h3>▥ Modénatures après travaux</h3>' + h + (OBv.length ? '<div class="pg-modt">Déjà sur la façade</div>' + OBv.map(q => { const cs = [['x', 'Cachée'], [0, 'Gardée']], c = q.o.apr === 'cache' ? 'x' : +q.o.tnt || 0, n = modNom(q.o);
        return t2r(n, /^(genoise|colomb)$/.test(q.o.motif) ? '<div class="pg-seg3 pg-segt">' + cs.map(([v, l]) => '<button type="button" data-tnt="obj' + q.i + '|' + v + '"' + (String(c) === String(v) ? ' class="on"' : '') + '>' + l + '</button>').join('') + '</div>' : segT('data-tnt="obj' + q.i, c, cs)); }).join('') : '') + '</section>'; };
    // ④ TABLETTE : le plan de façade OU la vue de dessus, en grand (même bouton que ②), et la barre qui guide la pose
    const objSw = () => ' <span class="pg-vsw"><button data-ov="facade"' + (objVue === 'facade' ? ' class="on"' : '') + '>🏠 Façade</button><button data-ov="dessus"' + (objVue === 'dessus' ? ' class="on"' : '') + '>🗺 Vue de dessus</button></span>';
    const poseBar = () => { if (!TAB || !objMode) return ''; if (objMode === 'tour') { const n = V.menus.filter(encAv).length; return '<div class="pg-pose"><div class="pg-pose-t"><b>▣ Contour de menuiserie</b><span>' + (n ? n + ' entourée' + (n > 1 ? 's' : '') + ' : en toucher une autre pour l’ajouter, une verte pour la retirer' : 'Touche chaque menuiserie à entourer') + '</span></div><button data-a="tourTout" class="pg-add">' + (n < V.menus.length ? 'Toutes' : 'Aucune') + '</button><button data-a="tourFin" class="pg-add ' + (n ? 'pg-fait' : 'pg-pose-x') + '">' + (n ? '✓ C’est bon' : '✕ Annuler') + '</button></div>'; } const D = objVue === 'dessus', two = objMode === 'escalier', n = D ? (objP1 ? 2 : 1) : objPP.length + 1, stand = !!MP_D[objMode], neuf = /^(marquise|auvent|renf)$/.test(objMode);
      const t = two ? (D ? (n === 1 ? 'Touche le BAS de l’escalier, là où il part du sol' : 'Touche maintenant le HAUT, contre le mur ou le palier') : (n === 1 ? 'Touche la porte, le palier ou le balcon où il arrive : il descend tout seul jusqu’au sol' : 'Touche maintenant le BAS, là où il part du sol'))
        : D ? 'Touche le mur où il se trouve' : objMode === 'balcon' ? 'Touche la porte-fenêtre : le balcon se pose à son seuil' : objMode === 'palier' ? 'Touche la porte : le palier se pose à son seuil' : objMode === 'marquise' || objMode === 'auvent' ? 'Touche la porte : il se pose juste au-dessus' : objMode === 'renf' ? 'Touche la porte (ou l’endroit du mur) en retrait' : objMode === 'descente' ? 'Touche l’endroit où descend le tuyau' : objMode === 'fronton' ? 'Touche le milieu de la partie qui monte en pignon' : ROOF_O[objMode] ? 'Touche le toit, là où il se trouve' : 'Touche la façade, à la hauteur du dessus de la dalle';
      return '<div class="pg-pose"><div class="pg-pose-t"><b>' + OBJ_K[objMode] + (two ? ' <i>' + n + ' / 2</i>' : '') + '</b><span>' + t + '</span></div>' + (stand ? '<button data-a="poseAuto" class="pg-add">' + (poseDoor(objMode) ? '🚪 Devant la porte' : '↔ Au milieu') + '</button>' : '') +
        (neuf ? '' : '<button data-ov="' + (D ? 'facade' : 'dessus') + '" class="pg-add">' + (D ? '🏠 Façade' : '🗺 Vue de dessus') + '</button>') + '<button data-a="objEsc" class="pg-add pg-pose-x">✕ Annuler</button></div>'; };
    // la porte devant laquelle poser tout seul : la plus basse (escalier, palier), ou la plus haute de l'étage (balcon) — sa vraie place sur le plan affiché
    const poseDoor = t => { const R = shotCache[vk + '|0']; if (!R || !R.fe) return null; const L = R.boxes.filter(b => typeof b.i === 'number' && V.menus[b.i] && /^(porte|pf)$/.test(V.menus[b.i].type)).map(b => ({ b, m: V.menus[b.i], bas: b.y + b.h, c: ((b.x + b.w / 2) - R.fe[0]) * R.W * R.mmPx / 1000 })).sort((p, q) => q.bas - p.bas || (p.m.type === 'porte' ? -1 : 1));
      if (t === 'balcon') return L.filter(x => +x.m.niv > 0).pop() || null; return L.find(x => x.m.type === 'porte' && x.bas > L[0].bas - 0.03) || L[0] || null; };
    // Dans la fiche QLYGO, la pompe à chaleur vient de la photo de la façade prévue : ici on règle sa taille et sa pose, on n'en ajoute pas.
    const pacFiche = (O, PA) => { const N = O.filter(o => o.type === 'pac').length, c1 = v => cm1(v == null ? 0.35 : +v);
      return O.map((o, i) => o.type !== 'pac' ? '' : '<div class="pg-pacc" data-o="' + i + '"><div class="pg-pact"><b>❄ Pompe à chaleur</b>' + (o.rep ? '<button data-a="pacPhoto" class="pg-add">Déplacer sur la photo</button>' : '<button data-a="delo" class="pg-add" title="Retirer">✕ Retirer</button>') + '</div>' +
        '<div class="pg-pacr">' + [['w', 'Largeur'], ['h', 'Hauteur'], ['d', 'Profondeur']].map(([k, l]) => '<label class="pg-f"><span>' + l + ' (cm)</span><div><input type="text" inputmode="decimal" data-okc="' + k + '" value="' + c1(o[k]) + '"></div></label>').join('') + '</div>' +
        '<div class="pg-pacr"><span class="pg-seg3" role="group" aria-label="Pose">' + [['sol', 'Au sol'], ['pieds', 'Sur pieds'], ['mur', 'Au mur']].map(([k, l]) => '<button data-okp="' + k + '" class="' + ((o.pose || 'sol') === k ? 'on' : '') + '">' + l + '</button>').join('') + '</span><label class="pg-f"><span>Bas à (cm du sol)</span><div><input type="text" inputmode="decimal" data-okc="all" value="' + c1(o.all || 0) + '"></div></label></div></div>').join('') +
        (PA.n > N ? '<div class="pg-pacq"><b>❄ Pompe à chaleur à placer sur cette façade</b><button data-a="pacPhoto" class="pg-add">La placer sur la photo</button></div>' : ''); };
    const aprSec = () => { const O = V.objs || [], PA = bridge.pac ? bridge.pac(vk) : null, eq =
        (PA ? pacFiche(O, PA) : O.length ? '<table class="pg-tab pg-objs"><thead><tr><th>Équipement</th><th title="dessin pris dans ta bibliothèque d’OBJETS (tes blocs perso compris), étiré aux dimensions exactes">Bloc (bibliothèque)</th><th title="au sol (sur plots), sur pieds / support, ou fixée au mur (console)">Pose</th><th title="depuis le bord GAUCHE de la façade (vide = centré)">Position (m)</th><th title="hauteur du BAS de la PAC depuis le sol">Hauteur du bas (m)</th><th>Largeur (m)</th><th>Hauteur (m)</th><th title="profondeur (pour la 3D)">Prof. (m)</th><th></th></tr></thead><tbody>' + O.map((o, i) =>
          '<tr data-o="' + i + '"><td class="pg-ref">❄ Pompe à chaleur' + (o.rep ? ' <small class="pg-mut" title="reprise du rectangle de la pompe à chaleur du repérage travaux">📥</small>' : '') + '</td><td><select data-ok="obj">' + opt([['', '— dessin standard'], ...OBJ_CHOICES.filter(c => c[0] !== '')].concat(o.obj && !OBJ_CHOICES.some(c => c[0] === o.obj) ? [[o.obj, '(bloc choisi)']] : []), o.obj || '') + '</select></td><td><select data-ok="pose">' + opt(PAC_POSES, o.pose || ((+o.all || 0) > 0.6 ? 'mur' : (+o.all || 0) > 0.2 ? 'pieds' : 'sol')) + '</select></td>' +
          '<td><input type="number" step="0.05" data-ok="x" value="' + (o.x === '' || o.x == null ? '' : o.x) + '" placeholder="centré"></td><td><input type="number" step="0.05" data-ok="all" value="' + (o.all == null ? 0.1 : o.all) + '"></td><td><input type="number" step="0.05" data-ok="w" value="' + o.w + '"></td><td><input type="number" step="0.05" data-ok="h" value="' + o.h + '"></td><td><input type="number" step="0.05" data-ok="d" value="' + (o.d == null ? '' : o.d) + '" placeholder="0,35"></td><td><button data-a="delo" title="Retirer">✕</button></td></tr>').join('') + '</tbody></table>' : '') +
        (PA ? '' : '<div class="pg-addrow"><button data-a="addpac" class="pg-add" title="Groupe extérieur de pompe à chaleur, dessiné sur la façade APRÈS travaux">＋ Pompe à chaleur (groupe extérieur)</button></div>');
      if (TAB) return eq ? '<section class="pg-s pg-c-apr"><h3>❄ Pompe à chaleur — ' + vName(vk) + '</h3>' + eq + '</section>' : '';   // tablette : les menuiseries, leurs volets et leurs contours ont leur onglet
      return '<section class="pg-s pg-c-apr"><h3>🔁 Après travaux — ' + vName(vk) + ' <small>par défaut chaque menuiserie garde son volet ; change ici ce qui est modifié (volets roulants solaires, volets retirés…) · équipements posés sur la rangée APRÈS</small></h3>' +
        (V.menus.length ? '<table class="pg-tab"><thead><tr><th>Réf.</th><th>Menuiserie</th><th>Volet avant</th><th>Volet après</th></tr></thead><tbody>' + V.menus.map((m, i) => { const va = volAfter(m);
          return '<tr class="pg-mc" data-i="' + i + '"><td class="pg-ref">' + esc(m.ref || ('M' + (i + 1))) + '</td><td class="pg-mut">' + esc(FAC_TYPES[m.type] || m.type) + ' ' + fm2(m.w) + ' × ' + fm2(m.h) + '</td><td class="pg-mut">' + esc((VOL.find(o => o[0] === (m.vol || 'vierge')) || VOL[0])[1]) + '</td><td><select data-va="' + i + '" class="' + (va !== (m.vol || 'vierge') ? 'pg-chg' : '') + '">' + opt(VOLA, va) + '</select></td></tr>'; }).join('') + '</tbody></table>' : '<div class="pg-note">Pas de menuiserie sur cette façade.</div>') +
        eq + '</section>'; };
    const shotSec = row => '<section class="pg-s pg-c-shot"><h3>' + (row ? '🟦 Plan APRÈS travaux — ' : '🪟 Plan AVANT travaux — ') + vName(vk) + (TAB && curStep === 'obj' ? objSw() : '') + ' <small>' + (row ? 'ITE en bleu, enduit D3 en vert · ' : '') + (curStep === 'obj' ? 'le plan tel qu’il part en DP4 · molette = zoom, clic droit glissé = déplacer · ④ clic sur un objet = le sélectionner, puis le glisser (🔗 bloc relié : tout suit) · points de couleur = l’étirer (rouge haut, vert bas, orange côtés) · Alt = sans accroche' : 'le plan tel qu’il part en DP4 · glisser une menuiserie = gauche / droite · Maj + glisser = haut / bas · survol = sa ligne du tableau · molette = zoom') + '</small></h3><div class="pg-shot" data-shot="' + vk + '|' + row + '"><div class="pg-wait">Plan en cours…</div></div></section>';
    const pm = G0.pm, locked = !!(pm && !pm.ok && !pm.free);
    if (pm && pm.ok && pmNext) { curStep = 'maison'; pmNext = false; }
    if (locked && curStep !== 'masse' && curStep !== 'pret') curStep = 'masse';   // les façades s'ouvrent une fois le plan masse validé
    host.__gdR = () => render(host, bridge);
    if (gdOn(bridge, G0)) { gdRend(host, bridge, G0); return; }   // fiche QLYGO, mode avancé : une question à la fois
    if (!pm && curStep === 'masse' && !stepPicked) curStep = 'maison';   // pas de cadastre : directement la maison (le ① reste accessible)
    const st = curStep, repN = G0.rep ? (G0.rep.notes || []).length : 0, CK = dpCheck(G0), nBloc = CK.filter(x => x.k === 'bloc').length, nWarn = CK.length - nBloc;
    const lk = k => locked && k !== 'masse' && k !== 'pret';   // ⑤ toujours ouvert : il dit ce qui manque
    host.dataset.pgst = st; host.style.setProperty("--sc", STEP_COL[st] || "#EDA020");
    host.innerHTML =
      '<div class="pg-head"><b>🏗 Création de plans</b>' + (G0.rep ? '<span class="pg-repchip" title="' + esc(['Repris du repérage travaux du dossier ' + (G0.rep.numero || '')].concat(G0.rep.notes || []).join('\n')) + '">📥 ' + esc(G0.rep.numero || 'repérage') + (repN ? ' · ' + repN + ' remarque' + (repN > 1 ? 's' : '') : '') + '</span>' : '') + (bridge.undo ? (() => { const cu = bridge.canUndo ? bridge.canUndo() : [true, true]; return '<span class="pg-undo"><button data-a="undo" title="Annuler la dernière modification des plans (Ctrl+Z)"' + (cu[0] ? '' : ' disabled') + '>↶</button><button data-a="redo" title="Rétablir (Ctrl+Y ou Ctrl+Maj+Z)"' + (cu[1] ? '' : ' disabled') + '>↷</button></span>'; })() : '') +
      '<span style="flex:1"></span>' +
      (bridge.importRep ? '<button data-a="rep" title="Reprendre les cotes, menuiseries et l’ITE du repérage travaux du dossier QLYGO (remplace les largeurs, menuiseries et ITE ; garde les extensions)">📥 Repérage travaux</button>' : '') +
      (bridge.open3d ? '<button data-a="open3d" title="La maison en 3D, dans une fenêtre à côté (suit en direct)">🧊 Vue 3D</button>' : '') + (bridge.tablet && bridge.tablet() ? '<button data-a="tbSave" class="tb-save" title="Enregistrer le plan dans le dossier QLYGO">💾 Enregistrer</button><button data-a="tbFull" title="Plein écran (cache la barre du navigateur)">⛶</button><button data-a="tbQuit" class="tb-quit" title="Quitter QlygoCAD et revenir au dossier QLYGO">🚪 Quitter</button>' : '') + '<button data-a="see" title="' + (bridge.detach ? 'Quitter le mode création : retour au dessin classique, centré sur les plans générés' : 'Centrer la vue de l’éditeur sur les façades') + '">' + (bridge.detach ? '✏ Voir dans le dessin' : '🎯 Voir les plans') + '</button>' + (bridge.detach ? '<button data-a="detach" title="Ouvrir dans une fenêtre séparée (2e écran)">↗ Fenêtre séparée</button>' : '') + '<button data-a="x" title="Fermer">✕</button></div>' +
      '<div class="pg-steps">' + STEPS.filter(x => x[0] !== 'pret').map(([k, n]) => '<button data-step="' + k + '" style="--sc:' + STEP_COL[k] + '" class="' + (k === st ? 'on' : '') + (lk(k) ? ' lock' : '') + (k === 'pret' ? (nBloc ? ' pg-st-bloc' : ' pg-st-ok') : '') + '"' + (lk(k) ? ' title="Valide d’abord le plan masse (bouton ✔ en bas du tableau des traits)"' : k === 'pret' ? ' title="Contrôle avant export DP2 / DP3 / DP4 : ' + (nBloc ? nBloc + ' point(s) bloquant(s)' : 'rien de bloquant') + (nWarn ? ', ' + nWarn + ' à vérifier' : '') + '"' : '') + '>' + n + (lk(k) ? ' 🔒' : '') + (k === 'pret' ? (nBloc ? ' <b class="pg-nb">⛔ ' + nBloc + '</b>' : pretState(G0) === 'final' ? ' ✅' : nWarn ? ' <b class="pg-nw">⚠ ' + nWarn + '</b>' : ' ✓') : '') + '</button>').join('') +
        (() => { const PS = pretState(G0); return '<button data-step="pret" class="pg-valid ' + (nBloc ? 'bloc' : 'ok') + (st === 'pret' ? ' on' : '') + '" title="Validation des plans avant export DP2 / DP3 / DP4 : ' + (nBloc ? nBloc + ' point(s) bloquant(s)' : 'tout est au vert') + (nWarn ? ', ' + nWarn + ' à vérifier' : '') + '">🚦 Validation ' + (nBloc ? '<b>⛔ ' + nBloc + '</b>' : PS === 'final' ? '<b>✅ validés</b>' : PS === 'modif' ? '<b>✎ à revalider</b>' : '<b>✓ prêt</b>') + '</button>'; })() + '</div>' +
      (st === 'masse' || st === 'pret' ? '' : '<div class="pg-tabs">' + PG_VIEWS.map(([k, n]) => '<button data-tab="' + k + '" class="' + (k === vk ? 'on' : '') + '">' + (() => { const VV = G0.vues[k] || {}, nm = (VV.menus || []).length, no = (G0.objets || []).filter(o => (o.face || 'avant') === k).length, isol = finOfView(VV) !== 'non';
        const c = st === 'fin' ? (isol ? 'ok' : 'todo') : st === 'obj' ? (no ? 'ok' : 'none') : nm ? 'ok' : 'todo', t = st === 'fin' ? (isol ? 'isolation choisie' : 'pas encore d’isolation') : st === 'obj' ? no + ' objet(s)' : nm ? nm + ' menuiserie(s)' : 'aucune menuiserie';
        return '<i class="pg-tdot ' + c + '" title="' + t + '"></i>'; })() + n + (G0.vues[k].mirror && !G0.vues[OPP[k]].mirror ? ' <small>⇄</small>' : '') + '</button>').join('') +
      '<span style="flex:1"></span><button data-a="mir" class="pg-mirb' + (mir ? ' on' : '') + '" title="Cette vue reprend en MIROIR les extensions de ' + esc(vName(op)) + ' (menuiseries et ITE restent propres à chaque vue). Re-clic = annuler.">⇄ Miroir de ' + vName(op) + (mir ? ' ✓' : '') + '</button></div>') +
      '<div class="pg-scroll' + (st === 'menu' || st === 'obj' || st === 'fin' ? ' pg-noscr' : '') + '">' +
      (st === 'masse' ? pmSec() : st === 'pret' ? pretSec(G0, CK, nBloc) : st === 'maison' ? (G0.mtypeSeen ? (M.mtype != null && MTYPES[M.mtype] ? '<div class="pg-mtok">✅ Style « ' + MTYPES[M.mtype][0] + ' » prêt — ajuste-le ci-dessous avec les cotes du dossier (hauteurs, toiture, extensions)</div>' : '') :
        '<div class="pg-mtwel"><div class="pg-mtwh"><b>🏡 Choisis le style de la maison</b><span class="pg-mut">Un clic pose une maison type complète : hauteurs, toiture, matériau des murs, cheminées, chiens assis, génoise, colombages… Les cotes du plan masse et les menuiseries du repérage sont gardées ; tu ajustes ensuite avec les infos du dossier.</span><button data-a="mtLater" class="pg-mtlater">Plus tard</button></div>' + mtPicker(G0) + '</div>') + '<div class="pg-top">' +
      '<section class="pg-s pg-c-maison"><h3>🏠 Maison <small>corps principal · commun aux 4 vues</small></h3>' +
      formeBox(G0) + '<div class="pg-addrow pg-mtype"><span class="pg-mut">Maison type :</span>' + (M.mtype != null && MTYPES[M.mtype] ? '<button data-mtype="' + M.mtype + '" class="pg-mtc on" title="' + esc(MTYPES[M.mtype][2]) + ' — clic = la reposer telle quelle">' + mtypeSvg(MTYPES[M.mtype][1], MTYPES[M.mtype][3]) + '<b>' + MTYPES[M.mtype][0] + '</b></button>' : '<span class="pg-mut">aucune</span>') + '<button data-a="mtChange" class="pg-add" title="Rouvre le choix des 27 maisons types (par famille, avec celles de la région du dossier en premier)">🔄 Changer de style…</button><span class="pg-mut">— garde les cotes du plan masse, les menuiseries et tes propres objets ; Ctrl+Z pour revenir</span></div><div class="pg-cols">' +
      '<div class="pg-col"><h4>Dimensions</h4>' + num('L', 'Longueur (face avant)') + num('P', 'Profondeur (pignons)') + '</div>' +
      '<div class="pg-col"><h4>Hauteurs</h4>' + (M.toit === '1pan' ? hts1() : TAB ? gutRow() : num('He', 'À l’égout', 'du sol au dessous de la gouttière') + num('Hf', 'Au faîtage', 'du sol au sommet du toit')) + num('Hs', 'Soubassement', 'hauteur AJOUTÉE SOUS la maison (vide sanitaire, marches…) ; égout et faîtage restent mesurés depuis le niveau 0 ; 0 = aucun') + hsfRow() + '</div>' +
      ssCol() +
      '<div class="pg-col"><h4>Toiture</h4><div class="pg-roofp" title="Forme du toit : clic sur une image">' + ROOFS_P.map(([k, n]) => '<button data-toitp="' + k + '" class="' + (roofPick(M) === k ? 'on' : '') + '" title="' + esc(n) + '">' + mtypeSvg({ toit: k, He: k === 'papillon' ? 3.6 : 3, Hf: k === 'plat' ? 3 : k === 'papillon' ? 5.2 : 6, etages: [] }) + '<small>' + esc(({ dissym: 'Décalé', demicroupe: '½ croupe', plat: 'Plat' })[k] || n.replace(/ \(.*\)$/, '')) + '</small></button>').join('') + '</div>' +
      (M.toit === '1pan' ? '<label class="pg-f"><span>Sens de la pente</span><div><select data-mk="faitage">' + opt(RIDGE1, M.faitage) + '</select></div></label>' : '<label class="pg-f"><span>Faîtage</span><div><select data-mk="faitage">' + opt(RIDGE, M.faitage) + '</select></div></label>') + (M.toit === 'plat' ? '' : '<label class="pg-f" title="Matériau du toit : hachure des plans (écailles, tuiles canal, petites tuiles plates / ardoises, joints du zinc ou du bac acier) et aspect en 3D"><span>Couverture</span><div><select data-mk="couv">' + opt(COUVS, M.couv || 'meca') + '</select></div></label>') + (M.toit === '2pans' ? '<label class="pg-f" title="Murs pignons qui DÉPASSENT du toit, couronnés de pierre (rampants maçonnés, avec un bloc à chaque égout) — maisons bretonnes, normandes… Coche = débord de toit des pignons mis à 0."><span>Pignons maçonnés</span><div><button data-a="riveMac" class="pg-add' + (M.rive === 'mac' ? ' on' : '') + '">' + (M.rive === 'mac' ? '✔ dépassent du toit' : 'non') + '</button></div></label>' : '') + roofPar() + num('D', 'Débord de toit', 'le débord commun : gouttières ET rives des pignons ; « Débord par façade » pour en changer un côté') + dsRow() + num('T', 'Gouttière', 'bande plate sous le toit') + '</div>' +
      '</div>' +
      '<div class="pg-addann"><h4>➕ Ajouter à la maison <small>garage, véranda, carport… : il apparaît sur le plan masse, sur toutes les façades, en 3D, et ses menuiseries se posent en ③</small></h4><div class="pg-addg">' +
        NADD.map(([k, nm]) => '<button data-a="addnat" data-t="' + k + '" class="pg-add">＋ ' + nm + '</button>').join('') + '</div>' +
        (A.length ? '<div class="pg-cards pg-anncards">' + A.map(annCard).join('') + '</div>' : '<div class="pg-mut">Aucun volume accolé pour l’instant.</div>') + '</div>' +
      '</section>' +
      '<section class="pg-s pg-c-masse"><h3>' + (maisonVue === 'facade' ? '🏠 Plan de la façade — ' + vName(vk) + ' <span class="pg-vsw"><button data-mv="dessus">🗺 Vue de dessus</button><button data-mv="facade" class="on">🏠 Façade (DP4)</button></span> <small>le plan tel qu’il part en DP4 · change de façade avec les onglets au-dessus · molette = zoom</small></h3><div class="pg-shot" data-shot="' + vk + '|0"><div class="pg-wait">Plan en cours…</div></div></section>' :
      '📐 Volumes de la maison <span class="pg-vsw"><button data-mv="dessus" class="on">🗺 Vue de dessus</button><button data-mv="facade">🏠 Façade (DP4)</button></span> <small>lus sur le plan masse validé · vu de dessus, face avant en bas · les cotes suivent ce que tu tapes</small></h3>' +
      '<div class="pg-skw">' + (pm ? pmSvg(pm, -1, true, pm.ok ? { M, fr: G0.vol && G0.vol.frame, G0, drag: true } : null) : sketch(M, A, SIDES, G0.vol.poly)) + '</div><div class="pg-vbtn">' + (bridge.masse && !pm ? '<button data-a="masse" class="pg-add" title="Clique la maison sur le plan masse (garage compris), puis le bord de la face avant : les volumes sont mesurés automatiquement">📐 Lire le plan masse</button>' : '') + '<button data-a="addn" class="pg-add">＋ Volume accolé (garage, véranda…)</button></div>' +
      (() => { const KO = G0.rep && G0.rep.map ? checkRep(G0).filter(c => !c.ok).length : 0; return '<details class="pg-ctld"' + (CTL_OPEN ? ' open' : '') + '><summary>ℹ Détails du plan' + (G0.rep && G0.rep.map ? ' et contrôle des cotes du repérage ' + (KO ? '<b class="ko">⚠ ' + KO + '</b>' : '<b class="ok">✓</b>') : '') + '</summary>'; })() +
      (pm ? '<div class="pg-note">Le plan masse de l’étape ① (lecture seule : pour le modifier, retourne au ① puis revalide). Volumes lus dessus : Maison ' + fm2(M.L) + ' × ' + fm2(M.P) + ' m' + (A.length ? ' + ' + A.map(a => natName(a) + ' ' + fm2(a.w) + ' × ' + fm2(a.d)).join(', ') : '') + ' — règle leurs hauteurs ci-dessous.</div>' : '<div class="pg-note">' + (G0.vol.src ? 'Lu sur le ' + esc(G0.vol.src) + ' — vérifie les hauteurs. ' : '') + (G0.vol.poly ? 'Jaune = vrai contour du plan masse, pointillés = volumes dessinés · <b>clic sur un mur du croquis = c’est la FACE AVANT</b>. ' : '') + 'Bord bleu = isolé, orange = non isolé. ' + (SIDES && PG_VIEWS.some(([k]) => !SIDES[k]) ? 'Cotes : seulement les faces avec travaux (' + PG_VIEWS.filter(([k]) => SIDES[k]).map(x => x[1]).join(', ') + ').' : 'Cotes de tous les côtés.') + '</div>') +
      (G0.rep && G0.rep.map ? '<div class="pg-ctl"><b>📏 Contrôle des cotes du repérage</b>' + checkRep(G0).map(c => '<div class="' + (c.ok ? 'ok' : 'ko') + '">' + (c.ok ? '✓ ' : '⚠ ') + esc(c.t) + '</div>').join('') + '</div>' : '') + '</details>' +
      '</section>') +
      (TAB ? '' : matSec()) + '</div>' +

      partsSec() + (TAB ? matTab() : '') +
      '<section class="pg-s pg-c-ext"><h3>' + (TAB ? '🏚 Bâtiment du voisin — ' + vName(vk) : '➕ Extension (garage, véranda…) — ' + vName(vk) + ' <small>elle devient un VOLUME de la maison : elle apparaît sur TOUTES les vues (de face sur le pignon où elle est collée), en miroir derrière, en 3D et sur le plan masse</small>') + '</h3>' +
      (TAB ? '' : '<div class="pg-vbtn pg-extb"><button data-a="addx" data-s="g" class="pg-add">＋ Extension collée à GAUCHE (vue de cette face)</button><button data-a="addx" data-s="d" class="pg-add">＋ Extension collée à DROITE (vue de cette face)</button></div>') +
      // BÂTIMENT VOISIN collé devant une partie de cette façade (garage du voisin…) : propre à la vue, jamais en miroir
      '<div class="pg-nbs"><div class="pg-nbh">🏚 <b>Bâtiment du voisin</b> collé devant cette façade <small>(il en cache une partie : dessiné en gris devant, l’ITE n’est posée que sur la partie visible)</small></div>' +
        (G0.vues[vk].vois || []).map((o, i) => '<div class="pg-card pg-nb" data-nb="' + i + '"><div class="pg-cg">' +
          '<label>Nom<input type="text" data-nbf="nom" value="' + esc(o.nom || '') + '" placeholder="garage voisin"></label>' +
          '<label title="depuis le bord GAUCHE de la maison (vue de face) — négatif = il dépasse à gauche">Position (m)<input type="number" step="0.05" data-nbf="x" value="' + (o.x == null ? '' : o.x) + '"></label>' +
          '<label>Largeur (m)<input type="number" step="0.05" min="0" data-nbf="w" value="' + (o.w == null ? '' : o.w) + '"></label>' +
          '<label title="hauteur du bâtiment voisin à GAUCHE (depuis le sol)">H. gauche (m)<input type="number" step="0.05" min="0" data-nbf="h" value="' + (o.h == null ? '' : o.h) + '"></label>' +
          '<label title="hauteur à DROITE (toit en pente) — vide = même hauteur">H. droite (m)<input type="number" step="0.05" min="0" data-nbf="h2" value="' + (o.h2 == null ? '' : o.h2) + '" placeholder="="></label>' +
          '<label title="profondeur du bâtiment voisin (pour la 3D)">Profondeur (m)<input type="number" step="0.05" min="0" data-nbf="d" value="' + (o.d == null ? '' : o.d) + '" placeholder="3"></label>' +
          '<button data-a="delnb" title="Retirer">✕</button></div></div>').join('') +
        '<div class="pg-vbtn"><button data-a="addnb" class="pg-add">＋ Bâtiment voisin devant cette façade</button></div></div>' +
      (mir ? (G0.vues[op].ext.length ? '<div class="pg-note">⇄ Miroir de ' + vName(op) + ' : ' + G0.vues[op].ext.length + ' ancienne(s) extension(s) dessinée(s) seulement sur les faces — passe sur ' + vName(op) + ' pour les convertir en volume.</div>' : '')
        : (V.ext.length ? '<div class="pg-note pg-warn">Ancienne(s) extension(s) dessinée(s) SEULEMENT sur cette face : « → en faire un volume » pour qu’elle(s) apparaisse(nt) aussi sur les autres vues.</div><div class="pg-cards">' + V.ext.map(extCard).join('') + '</div>' : '')) + '</section>' : st === 'menu' ? '<div class="pg-split"><div class="pg-sl"><section class="pg-s pg-c-menu"><h3>🪟 Menuiseries — ' + vName(vk) + ' <small>survole une ligne pour voir la menuiserie de la bibliothèque · Position = depuis le bord GAUCHE de toute la façade (vide = réparti) · une porte de garage se pose sur le garage · sur le plan : glisser la menuiserie = gauche / droite, Maj = haut / bas</small></h3>' +
      '<div class="pg-fields pg-hm"><label class="pg-f" title="grand trait blanc (non imprimé) à cette hauteur depuis le niveau 0 : toutes les fenêtres du rez-de-chaussée viennent se poser dessous (même hauteur de linteau), portes et portes-fenêtres montent jusqu’à lui. Par défaut = hauteur de la porte d’entrée. Commun aux 4 vues."><span>📏 Ligne des menuiseries — RDC <i>ⓘ</i></span><div><input type="number" step="0.05" min="0" data-mk="hm" value="' + (M.hm == null ? '' : M.hm) + '"><em>m</em></div></label><span class="pg-mut">📏 = menuiserie sur la ligne de son niveau · ⤒ = l’y remettre · 0 = pas de ligne</span></div>' +
      (+M.hm > 0 ? '<div class="pg-ets">' + ET.map((d, i) => '<label class="pg-f pg-et" title="hauteur AJOUTÉE à la ligne du niveau du dessous (hauteur d’un étage, souvent 2,70 à 3 m)"><span>📏 Étage ' + (i + 1) + ' : ligne du dessous +</span><div><input type="number" step="0.05" min="0" data-et="' + i + '" value="' + d + '"><em>m</em></div><b class="pg-etl">→ ligne à ' + fm2(HL[i + 1]) + ' m</b><button data-a="delet" data-k="' + i + '" title="Retirer cet étage (ses menuiseries reviennent au niveau du dessous)">✕</button></label>').join('') +
        '<button data-a="addet" class="pg-add" title="Ajoute un 2e trait blanc (ligne du dessous + 2,80 m, modifiable) : chaque menuiserie se règle au RDC ou à l’étage">＋ Ajouter un étage</button></div>' : '') +
      (SBON ? '<div class="pg-fields pg-hm pg-sbl"><label class="pg-f" title="trait blanc du SOUBASSEMENT, à cette profondeur SOUS le niveau 0 (sol du rez-de-chaussée) : les menuiseries au niveau « Soubassement » (soupiraux, fenêtres de vide sanitaire…) viennent se poser dessous. Commun aux 4 vues."><span>📏 Soubassement : trait SOUS le niveau 0 à</span><div><input type="number" step="0.05" min="0" data-mk="sb" value="' + (M.sb == null ? 0.2 : M.sb) + '"><em>m</em></div></label><span class="pg-mut">' + (+M.Hs > 0 ? 'soubassement de ' + fm2(+M.Hs) + ' m (② Maison) · ' : '') + 'Niveau « Soubassement » dans le tableau = menuiserie posée sous ce trait</span></div>' : '') +
      '<table class="pg-tab"><thead><tr><th>Réf.</th><th>Type</th>' + (SHOWNIV ? '<th title="sur quelle ligne blanche se cale la menuiserie (Sous-sol : posée depuis le sol du sous-sol)">Niveau</th>' : '') + '<th>Largeur (m)</th><th>Hauteur (m)</th><th title="nombre de vantaux (auto = le plus proche en taille dans la bibliothèque)">Vantaux</th><th title="depuis le niveau 0 (négatif = dans le soubassement)">Allège (m)</th><th>Position (m)</th><th>Volet</th><th title="appui de fenêtre / seuil de porte, dessiné sous la menuiserie (2D et 3D)">Appui</th><th>Bibliothèque</th><th></th></tr></thead><tbody>' +
      V.menus.map(menuRow).join('') + '</tbody></table>' +
      '<div class="pg-addrow">' + Object.keys(FAC_TYPES).map(t => '<button data-a="addm" data-t="' + t + '" class="pg-add pg-addc" style="--oc:' + MENU_COL[t] + '" title="Clic = l’ajouter · ou GLISSE-LE sur le plan de droite, là où il va">＋ ' + FAC_TYPES[t] + '</button>').join('') +
        '<button data-a="spread" class="pg-add" title="Écarts ÉGAUX : les menuiseries du niveau de celle sélectionnée (sinon le RDC) sont réparties sur toute la largeur de la façade, dans leur ordre">↔ Répartir</button></div></section></div><div class="pg-sr">' + shotSec(0) + '</div></div>' :
      st === 'obj' ? (() => { const L = objSec(); return '<div class="pg-split pg-objsplit' + (TAB ? ' pg-obj1' : '') + '"><div class="pg-sl">' + L + '</div><div class="pg-sr">' + (TAB && objVue === 'dessus' ? objSk : shotSec(0) + (TAB ? '' : objSk)) + '</div>' + poseBar() + '</div>'; })() :
      '<div class="pg-split' + (TAB ? ' pg-obj1 pg-finsplit' : '') + '"><div class="pg-sl">' + (TAB ? tntTab() + finMen() + finMod() : tntSec()) + aprSec() + '<section class="pg-s pg-c-surf"><h3>📐 Surfaces à traiter <small>calculées sur les plans APRÈS : mur au-dessus du rail de départ, moins les menuiseries et ce que cache un volume en avant · se mettent à jour à chaque changement</small></h3><div data-surf></div></section>' + '' +
      '<section class="pg-s pg-c-ite"><h3>🟦 Isolation (ITE) — rangée APRÈS <small>calque X - ISOLANT · trait du bas au rail de départ (coupé aux menuiseries) · aux angles, trait décalé de l’épaisseur de la face VOISINE · rien sur le toit</small></h3>' +
      '<div class="pg-fields">' + (TAB ? numCm('ite', 'Épaisseur d’ITE (partout)') : num('ite', 'Épaisseur d’ITE (toutes les vues)')) + num('rail', 'Hauteur du rail de départ', 'du sol au rail (bas de l’isolant et de l’enduit)') + (TAB && iteDit(M) ? '<div class="pg-mut pg-itedit">' + iteDit(M) + '</div>' : '') + '</div>' +
      '<label class="pg-chk"><input type="checkbox" data-ite="1"' + (V.ite ? ' checked' : '') + '> ITE sur ' + vName(vk) + (mir ? ' <small>(propre à cette vue, même en miroir)</small>' : '') + '</label>' +
      (() => { const VO = G0.vues[vk] || {}, sol = VO.iteBas === 'sol', hs = +M.Hs > 0;
        return '<div class="pg-fields pg-iteb"><label class="pg-f" title="Par défaut l’ITE démarre au niveau du RDC (haut du soubassement) : le soubassement n’est pas isolé. « Jusqu’au sol » : l’ITE descend sur le soubassement jusqu’au rail de départ."><span>Bas de l’ITE — ' + vName(vk) + ' <i>ⓘ</i></span><div><select data-vb="iteBas">' + opt([['rdc', 'au niveau du RDC (soubassement non isolé)'], ['sol', 'jusqu’au sol (soubassement isolé)']], sol ? 'sol' : 'rdc') + '</select></div></label>' +
          (sol ? '' : '<label class="pg-f" title="finition du soubassement sous l’ITE : rien (laissé tel quel) ou enduit simple D3 (trait vert, compté dans les surfaces)"><span>Soubassement — ' + vName(vk) + '</span><div><select data-vb="sbFin">' + opt([['', 'laissé tel quel'], ['d3', 'enduit simple D3']], VO.sbFin === 'd3' ? 'd3' : '') + '</select></div></label>') +
          (hs ? '' : '<span class="pg-mut">pas de soubassement (② Maison) : l’ITE part du rail de départ</span>') + '</div>' +
          (() => { const gab = (M.toit || '2pans') === '2pans' && (M.faitage === 'y' ? ['avant', 'arriere'] : ['pignon-g', 'pignon-d']).indexOf(vk) >= 0; if (!gab) return '';   // HAUT DE L'ITE du pignon
            const ds = M.Ds && M.Ds[vk] !== '' && M.Ds[vk] != null && isFinite(+M.Ds[vk]) ? +M.Ds[vk] : (M.D == null ? 0.5 : +M.D || 0), auto = ds < (+M.ite || 0) + 0.05, hf = +M.Hf || 0;
            return '<div class="pg-fields pg-iteh"><label class="pg-f" title="Pignon sans débord de toit : l’ITE monte jusqu’au faîtage − 20 cm (point le plus haut du toit moins 20 cm). Avec un débord, elle s’arrête sous le toit. Saisir une hauteur pour la régler à la main (règlement contraire…) ; vider = automatique."><span>Haut de l’ITE — ' + vName(vk) + ' <i>ⓘ</i></span><div><input type="number" step="0.01" min="0" data-vih="1" value="' + (+VO.iteHaut > 0 ? VO.iteHaut : '') + '" placeholder="' + (auto ? 'auto ' + (hf - 0.2).toFixed(2).replace('.', ',') : 'sous le toit') + '"><em>m</em></div></label>' +
              '<span class="pg-mut">' + (+VO.iteHaut > 0 ? 'réglé à la main' : auto ? 'pas de débord : faîtage ' + hf.toFixed(2).replace('.', ',') + ' − 0,20 m' : 'débord de toit : l’ITE s’arrête sous le toit') + '</span></div>'; })(); })() +
      empBox(G0) +
      '<div class="pg-note">Angles de la maison — à gauche : ' + vName(nl) + ' (' + finTxt(finOf(G0.vues[nl], vols[0])) + ') · à droite : ' + vName(nr) + ' (' + finTxt(finOf(G0.vues[nr], vols[0])) + ')</div></section>' +
      '<section class="pg-s pg-c-d3"><h3>🟩 Enduit simple (D3) — rangée APRÈS <small>calque X - D3 · même mécanique que l’ITE (trait du bas au rail, traits d’angle), seule l’épaisseur change · là où un trait vert et un trait bleu se superposent, le vert l’emporte</small></h3>' +
      '<div class="pg-fields">' + (TAB ? numCm('d3', 'Épaisseur de l’enduit simple') : '<label class="pg-f" title="enduit simple (calque D3, vert) : 1 cm par défaut"><span>Épaisseur enduit simple D3 <i>ⓘ</i></span><div><input type="number" step="0.005" min="0" data-mk="d3" value="' + M.d3 + '"><em>m</em></div></label>') + '</div>' +
      '<div class="pg-fins"><b>Finition de chaque volume sur ' + vName(vk) + ' (ITE bleu / enduit vert)</b>' + vols.map(b => '<label class="pg-f"><span>' + esc(b.nom) + '</span><div><select data-fin="' + b.key + '">' + opt(FINS, finOf(V, b) || 'non') + '</select></div></label>').join('') + '</div>' +
      '<div class="pg-note">Les zones D3 du repérage travaux choisissent « Enduit simple » toutes seules.</div>' +
      '</section></div><div class="pg-sr">' + shotSec(1) + '</div></div>') + '</div>';
    const q = sel => host.querySelectorAll(sel), on = (sel, fn) => q(sel).forEach(el => el.onclick = () => { if (el.__noClick && Date.now() - el.__noClick < 400) return; fn(el); });   // (un bouton ＋ qu'on vient de GLISSER ne compte pas comme un clic)
    const chg = re => { if (re) { const sc = host.querySelector('.pg-scroll'), top = sc ? sc.scrollTop : 0; render(host, bridge); const sc2 = host.querySelector('.pg-scroll'); if (sc2) sc2.scrollTop = top; } bridge.change(); };
    on('[data-a="x"]', () => bridge.close());
    // 🧩 PARTIES DE LA FAÇADE : chaque changement -> pignons pilotés mis à jour, plan de la façade affiché à droite
    if (st === 'maison') { const PF = roofFrame(boxesOf(M, A), vk), pPn = !!roofFn(M).pan(vk), r2 = v => Math.round(v * 100) / 100;
      const pGet = () => partsOf(V, PF.W).map(p => Object.assign({}, p)), pSet = P => { V.parts = P.length < 2 && P[0].t !== 'pig' ? [] : P.map(p => ({ w: r2(p.w), t: p.t, mat: p.mat, pid: p.pid })); partsSync(G0, vk); maisonVue = 'facade'; chg(true); };
      const pi = el => +el.closest('[data-pi]').dataset.pi;
      q('.pg-part').forEach(el => el.onclick = () => { if (!pPn) return; const P = pGet(), i = pi(el); P[i].t = P[i].t === 'pig' ? 'fac' : 'pig'; pSet(P); });
      q('[data-phf],[data-pang]').forEach(el => el.addEventListener('change', () => { const i = +(el.dataset.phf != null ? el.dataset.phf : el.dataset.pang), fo = pFr(i); if (!fo) return; const He = heOf(M, vk), v = val(el);
        let hf = el.dataset.phf != null ? v : He + ((+fo.L || 0) / 2) * Math.tan(Math.max(5, Math.min(70, v || 0)) * Math.PI / 180); if (!isFinite(hf)) return;
        fo.hf2 = Math.round(Math.max(He + 0.3, Math.min((+M.Hf || He) + 3, hf)) * 100) / 100; fo.hfm = 1; chg(true); }));
      q('.pg-pcard [data-pt]').forEach(el => el.onclick = () => { const P = pGet(), i = pi(el); if (el.dataset.pt === 'pig' && !pPn) return; P[i].t = el.dataset.pt; pSet(P); });
      q('[data-pw]').forEach(el => el.onchange = () => { const P = pGet(), i = pi(el), w = Math.max(0.3, +el.value || 0.3); P[i + 1].w += P[i].w - w; P[i].w = w; if (P[i + 1].w < 0.3) { P[i].w -= 0.3 - P[i + 1].w; P[i + 1].w = 0.3; } pSet(P); });
      q('[data-pm]').forEach(el => el.onchange = () => { const P = pGet(); P[pi(el)].mat = el.value; pSet(P); });
      on('[data-a="pcut"]', el => { const P = pGet(), i = pi(el), w = P[i].w / 2; if (w < 0.3) return; P.splice(i, 1, Object.assign({}, P[i], { w }), { w, t: 'fac' }); pSet(P); });
      on('[data-a="pplus"]', () => { const P = pGet(), i = P.reduce((k, p, j) => +p.w > +P[k].w + 0.001 ? j : k, 0), w = P[i].w / 2; if (w < 0.3) return; P.splice(i, 1, Object.assign({}, P[i], { w }), { w, t: 'fac' }); pSet(P); });
      on('[data-a="pdel"]', el => { const P = pGet(), i = pi(el), j = i < P.length - 1 ? i + 1 : i - 1; P[j].w += P[i].w; P.splice(i, 1); pSet(P); });
      on('[data-a="pnb"]', el => { const n = +el.dataset.pn, w = PF.W / n; pSet(Array.from({ length: n }, () => ({ w, t: 'fac' }))); });
      // glisser un TRAIT BLANC entre deux parties : la largeur passe de l'une à l'autre (au 5 cm)
      q('.pg-psep').forEach(sp => sp.addEventListener('pointerdown', ev => { ev.preventDefault(); const bar = sp.parentElement, i = +sp.dataset.pi, P = pGet(), mPx = PF.W / bar.getBoundingClientRect().width, x0 = ev.clientX, a0 = P[i].w, b0 = P[i + 1].w, doc = host.ownerDocument;
        const pa = bar.querySelector('.pg-part[data-pi="' + i + '"]'), pb = bar.querySelector('.pg-part[data-pi="' + (i + 1) + '"]'); let d = 0; sp.classList.add('drag');
        const mv = e2 => { d = Math.round(Math.max(0.3 - a0, Math.min(b0 - 0.3, (e2.clientX - x0) * mPx)) * 20) / 20; pa.style.flex = (a0 + d) + ' 1 0'; pb.style.flex = (b0 - d) + ' 1 0';
          pa.querySelector('span').textContent = (a0 + d).toFixed(2).replace('.', ',') + ' m'; pb.querySelector('span').textContent = (b0 - d).toFixed(2).replace('.', ',') + ' m'; };
        const up = () => { doc.removeEventListener('pointermove', mv); doc.removeEventListener('pointerup', up); sp.classList.remove('drag'); if (!d) return; P[i].w = a0 + d; P[i + 1].w = b0 - d; pSet(P); };
        doc.addEventListener('pointermove', mv); doc.addEventListener('pointerup', up); })); }
    // Ctrl+Z / Ctrl+Y : annule les modifications des PLANS tant que le panneau est affiché (un champ en cours de frappe garde son annulation native)
    if (bridge.undo) {
      on('[data-a="undo"]', () => bridge.undo(-1)); on('[data-a="redo"]', () => bridge.undo(1));
      q('input,select').forEach(el => { el.dataset.cv = el.value; el.addEventListener('change', () => { el.dataset.cv = el.value; }); });
      const doc = host.ownerDocument || document; if (doc.__pgUndoH) doc.removeEventListener('keydown', doc.__pgUndoH, true);
      doc.__pgUndoH = ev => {
        if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return; const k = (ev.key || '').toLowerCase(); if (k !== 'z' && k !== 'y') return;
        if (!host.isConnected || !host.getClientRects().length) return;
        const t = ev.target; if (t && t.tagName === 'TEXTAREA') return;
        if (t && t.tagName === 'INPUT' && t.value !== (t.dataset.cv != null ? t.dataset.cv : t.defaultValue)) return;   // frappe en cours : annulation du navigateur
        if (t && t.isContentEditable) return;
        ev.preventDefault(); ev.stopPropagation(); bridge.undo(k === 'y' || ev.shiftKey ? 1 : -1);
      };
      doc.addEventListener('keydown', doc.__pgUndoH, true);
    }
    // Ctrl+C / Ctrl+V : copier la MENUISERIE (ligne du tableau ③, ou survolée / cliquée sur le plan) ou l'OBJET (carte ④) choisi ;
    //   coller = une nouvelle ligne / un nouvel objet identique sur la façade affichée (décalé à droite si c'est la même façade)
    q('tr.pg-mc[data-i]').forEach(tr => tr.addEventListener('pointerdown', () => { pgSel = { k: 'menu', vk, i: +tr.dataset.i }; q('.pg-sel').forEach(e => e.classList.remove('pg-sel')); tr.classList.add('pg-sel'); }));
    q('.pg-ocard[data-oi]').forEach(c => c.addEventListener('pointerdown', () => { const was = pgSel && pgSel.k === 'obj' ? pgSel.i : -1; pgSel = { k: 'obj', i: +c.dataset.oi }; if (was !== pgSel.i) shotRepaint(host, bridge); q('.pg-sel').forEach(e => e.classList.remove('pg-sel')); c.classList.add('pg-sel'); }));
    if (pgSel && pgSel.k === 'menu' && pgSel.vk === vk) { const tr = host.querySelector('tr.pg-mc[data-i="' + pgSel.i + '"]'); if (tr) tr.classList.add('pg-sel'); }
    if (pgSel && pgSel.k === 'obj') { const c = host.querySelector('.pg-ocard[data-oi="' + pgSel.i + '"]'); if (c) c.classList.add('pg-sel'); }
    { const doc = host.ownerDocument || document; if (doc.__pgClipH) doc.removeEventListener('keydown', doc.__pgClipH, true);
      const toast = t => { const d = doc.createElement('div'); d.className = 'pg-toast'; d.textContent = t; host.appendChild(d); setTimeout(() => d.remove(), 2600); };
      doc.__pgClipH = ev => {
        if (!(ev.ctrlKey || ev.metaKey) || ev.altKey || ev.shiftKey) return; const k = (ev.key || '').toLowerCase(); if (k !== 'c' && k !== 'v') return;
        if (!host.isConnected || !host.getClientRects().length) return;
        const t = ev.target; if (t && (t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
        if (t && t.tagName === 'INPUT' && (k === 'v' || (t.selectionStart != null && t.selectionStart !== t.selectionEnd))) return;   // texte sélectionné / collage dans un champ : natif
        const sel = doc.getSelection && doc.getSelection(); if (k === 'c' && sel && String(sel).trim()) return;
        if (k === 'c') { let c = null;
          if (pgSel && pgSel.k === 'menu') { const m = ((G0.vues[pgSel.vk] || {}).menus || [])[pgSel.i]; if (m) c = { k: 'menu', vk: pgSel.vk, d: JSON.parse(JSON.stringify(m)) }; }
          else if (pgSel && pgSel.k === 'obj') { const o = (G0.objets || [])[pgSel.i]; if (o) c = { k: 'obj', d: JSON.parse(JSON.stringify(o)) }; }
          if (!c) return; ev.preventDefault(); ev.stopPropagation(); pgClip = c;
          toast('⧉ ' + (c.k === 'menu' ? (c.d.ref || FAC_TYPES[c.d.type] || 'Menuiserie') + ' copiée' : (OBJ_K[c.d.type] || 'Objet') + ' copié') + ' — Ctrl+V pour coller (ici ou sur une autre façade)'); return; }
        if (!pgClip) return; ev.preventDefault(); ev.stopPropagation(); const r2 = v => Math.round(v * 100) / 100;
        if (pgClip.k === 'menu') { const m = JSON.parse(JSON.stringify(pgClip.d)); delete m.ref; delete m._lib; delete m.rep;
          if (pgClip.vk === vk && m.x !== '' && m.x != null && isFinite(parseFloat(m.x))) m.x = r2(parseFloat(m.x) + (+m.w || 1) + 0.5);
          V.menus.push(m); pgSel = { k: 'menu', vk, i: V.menus.length - 1 }; if (curStep !== 'menu' && curStep !== 'obj') curStep = 'menu';
          chg(true); toast('📋 ' + (FAC_TYPES[m.type] || 'Menuiserie') + ' collée : M' + V.menus.length + ' (' + vName(vk) + ')'); return; }
        const o = JSON.parse(JSON.stringify(pgClip.d)), same = (o.face || 'avant') === vk; o.face = vk; delete o.land; delete o.floatOk; delete o.on; delete o.onU; delete o.onZ; delete o.onL; delete o.pid;
        if (same) o.u = r2((+o.u || 0) + Math.max(0.3, +o.L || 1) + 0.3);
        G0.objets = G0.objets || []; G0.objets.push(o); pgSel = { k: 'obj', i: G0.objets.length - 1 }; objOpen.add(G0.objets.length - 1); curStep = 'obj';
        chg(true); toast('📋 ' + (OBJ_K[o.type] || 'Objet') + ' collé (' + vName(vk) + ')'); };
      doc.addEventListener('keydown', doc.__pgClipH, true);
      // ④ OBJET SÉLECTIONNÉ au clavier : flèches = le pousser de 5 cm (Maj = 50 cm, Alt = 1 cm) · Suppr = le retirer · Échap = ne plus rien sélectionner
      if (doc.__pgNudgeH) doc.removeEventListener('keydown', doc.__pgNudgeH, true);
      doc.__pgNudgeH = ev => {
        if (curStep !== 'obj' || objMode || !pgSel || pgSel.k !== 'obj' || ev.ctrlKey || ev.metaKey || !host.isConnected || !host.getClientRects().length) return;
        const t = ev.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
        const i = pgSel.i, o = (G0.objets || [])[i]; if (!o) return; const k = ev.key, st = ev.shiftKey ? 500 : ev.altKey ? 10 : 50;
        const D = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, st], ArrowDown: [0, -st] }[k];
        if (D) { ev.preventDefault(); ev.stopPropagation(); bridge.moveMenu && bridge.moveMenu(vk, 'o' + i, D[0], D[1], { libre: true }); return; }
        if (k === 'Delete' || k === 'Backspace') { const b = host.querySelector('.pg-ocard[data-oi="' + i + '"] [data-a="objDel"]'); if (!b) return; ev.preventDefault(); ev.stopPropagation(); b.click(); toast('🗑 ' + (OBJ_K[o.type] || 'Objet') + ' retiré — Ctrl+Z pour le remettre'); return; }
        if (k === 'Escape') { ev.preventDefault(); ev.stopPropagation(); pgSel = null; host.querySelectorAll('.pg-sel').forEach(e => e.classList.remove('pg-sel')); shotRepaint(host, bridge); } };
      doc.addEventListener('keydown', doc.__pgNudgeH, true); }
    on('[data-a="see"]', () => bridge.focus());
    // étapes
    const suivre = () => { const m = G0.pm; if (m && m.ok && m.dirty && m.edges.some(e => e.fac === 'avant')) (bridge.pmSync || bridge.pmValidate || (() => { }))(); };   // plan masse retouché après validation : façades, volumes, 3D et DP2 suivent sans rien demander
    on('[data-step]', el => { const k = el.dataset.step; if (locked && k !== 'masse' && k !== 'pret') { const n = host.querySelector('.pm-go'); if (n) { n.classList.add('pm-flash'); n.scrollIntoView({ block: 'center' }); setTimeout(() => n.classList.remove('pm-flash'), 1200); } return; }
      curStep = k; stepPicked = true; try { localStorage.setItem('qlygocad.plansStep', k); } catch (e) { } render(host, bridge); if (k !== 'masse') suivre(); });
    on('[data-a="pmSuit"]', el => { if (G0.pm) { G0.pm.dirty = true; suivre(); } });
    on('[data-go]', el => { const [k, v] = el.dataset.go.split('|'); curStep = k; stepPicked = true; if (v && OPP[v]) { curView = v; try { localStorage.setItem('qlygocad.plansView', v); } catch (e) { } } render(host, bridge); if (k !== 'masse') suivre(); const sc = host.querySelector('.pg-scroll'); if (sc) sc.scrollTop = 0; });
    on('[data-a="pretOk"]', () => { if (dpCheck(G0).some(x => x.k === 'bloc')) return; G0.pret = { at: new Date().toISOString(), warn: dpCheck(G0).length, sig: pretSig(G0) }; chg(true); });
    on('[data-a="pretNo"]', () => { delete G0.pret; chg(true); });
    q('[data-a="tntPick"]').forEach(el => el.addEventListener('click', ev => { ev.stopPropagation(); if (!root.QCAD_TEINTES || !bridge.api) return;
      root.QCAD_TEINTES.open({ value: M.teinteNom || '', four: M.teinteFour || (G0.dosTeinte && G0.dosTeinte.four) || 'STO', hex: M.teinte, api: bridge.api, titre: 'Teinte de l’enduit',
        onPick: t => { if (!t.hex) return; M.teinte = t.hex.toLowerCase(); M.teinteNom = t.code; M.teinteFour = t.four || ''; M.teinteSrc = 'plan'; chg(true); } }); }, true));
    on('[data-a="tntDos"]', () => { delete M.teinteSrc; bridge.teinteDossier && bridge.teinteDossier(); });
    on('[data-a="pmSkip"]', () => { curStep = 'maison'; render(host, bridge); });
    on('[data-a="cad"]', () => bridge.cadastre && bridge.cadastre());
    host.ownerDocument.__qtPlein = () => { pmFull = false; if (poseFull) { objMode = null; objP1 = null; objPP = []; } render(host, bridge); };   // bouton « Quitter le plein écran »
    if (pm) {
      const pmChg = () => { pm.dirty = true; chg(true); };
      host.querySelectorAll('[data-a="pmMv"]').forEach(el => el.addEventListener('click', ev => { const k = ev.shiftKey ? 10 : 1, m = el.dataset.mv, d = 10 * k, a = 0.1 * k * Math.PI / 180;
        delete pm.snapMsg; pmMove(pm, G0, m === 'RL' ? a : m === 'RR' ? -a : 0, m === 'L' ? -d : m === 'R' ? d : 0, m === 'U' ? d : m === 'D' ? -d : 0); pmChg(); }));
      on('[data-a="pmMv0"]', () => { delete pm.snapMsg; if (pmMoveReset(pm, G0)) pmChg(); });
      on('[data-a="pmSnap"]', () => { const r = pmSnap(pm, G0); pm.snapMsg = r ? '' : '🧲 rien à coller (aucun mur parallèle à moins de 30 cm d’une limite, ou correction > 60 cm / 6°)'; if (r) { pm.snapMsg = '🧲 ' + r.n + ' mur' + (r.n > 1 ? 's' : '') + ' posé' + (r.n > 1 ? 's' : '') + ' sur la limite (écart max corrigé ' + String(Math.round(r.gap) / 10).replace('.', ',') + ' cm)'; } pmChg(); });
      const tab = !!(bridge.tablet && bridge.tablet()), pick = i => { pmSel = i; pmEd = null; render(host, bridge); const inp = host.querySelector('[data-pc="' + i + '"]'); if (inp) { if (tab) return; inp.focus(); inp.select(); } };   // tablette : la fiche du trait s'affiche, le pavé de chiffres s'ouvre en touchant la longueur
      // FICHE DU TRAIT
      const dis = t => { const d = host.ownerDocument.createElement('div'); d.className = 'pg-toast'; d.textContent = t; host.appendChild(d); setTimeout(() => d.remove(), 2600); };
      on('[data-a="cNav"]', el => { const O = pmOrder(pm), k = O.indexOf(pmSel); pick(O[(k + +el.dataset.v + O.length) % O.length]); });
      on('[data-a="cFac"]', el => { const e = pm.edges[pmSel]; if (!e) return; e.fac = e.fac === el.dataset.v ? '' : el.dataset.v; e.facAuto = false; pmAutoFin(G0, pm); pmChg(); });
      on('[data-a="cFin"]', el => { const e = pm.edges[pmSel]; if (!e) return; e.fin = el.dataset.v; e.finAuto = false; pmChg(); });
      on('[data-a="cCut"]', () => { const L = pmLen(pm.poly, pmSel) / 1000; pmEd = { k: 'cut', e: pmSel, d: Math.round(L * 50) / 100, from: 'a', keep: 'a' }; render(host, bridge); });
      on('[data-a="cBump"]', () => { const L = pmLen(pm.poly, pmSel) / 1000, w = Math.round(Math.max(0.3, L / 3) * 10) / 10; pmEd = { k: 'bump', e: pmSel, x: Math.round((L - w) * 5) / 10, w, p: 1, from: 'a', out: true }; render(host, bridge); });
      on('[data-a="cDrop"]', () => { const V = pmDropV(pm, pmSel); if (!V) return; if (pmRebuild(pm, V)) { pmSel = -1; dis('🗑 Trait retiré, ↶ pour le remettre'); pmChg(); } });
      on('[data-a="cUndo"]', () => { if (pmCutUndo(pm)) { pmSel = -1; pmChg(); } });
      on('[data-a="ceNo"]', () => { pmEd = null; render(host, bridge); });
      on('[data-a="ceSwap"]', () => { const g = pmCutGeo(pm, pmEd); if (!g) return; pmEd.keep = pmEd.keep === 'b' ? 'a' : 'b'; pmEd.d = Math.round((g.L / 1000 - g.d) * 100) / 100; pmEd.from = pmEd.keep; delete pmEd.tape; render(host, bridge); });
      on('[data-a="ceOut"]', el => { pmEd.out = el.dataset.v === '1'; render(host, bridge); });
      on('[data-a="ceFrom"]', () => { const g = pmBumpV(pm, pmEd); if (!g) return; pmEd.x = Math.round((g.L - g.x0 - g.w) * 100) / 100; pmEd.from = pmEd.from === 'b' ? 'a' : 'b'; render(host, bridge); });
      on('[data-a="ceOk"]', () => { const t = pmEd; if (!t) return; let ok = false; if (t.k === 'cut') ok = pmCutDo(pm, t); else { const g = pmBumpV(pm, t); ok = !!g && pmRebuild(pm, g.V); } if (!ok) { dis('⚠ Impossible à cet endroit'); return; }
        pmEd = null; pmSel = t.k === 'cut' ? pm.edges.findIndex(e => !e.mit) : t.e < pm.edges.length ? t.e : -1; dis(t.k === 'cut' ? '✂ Maison coupée : le mur entre les deux est mitoyen' : '➕ Décroché ajouté'); pmChg(); });
      q('[data-ce]').forEach(el => { const go = () => { const v = val(el), k = el.dataset.ce; if (!pmEd || !(v >= 0)) return; if (k === 'mine') { pmEd.from = pmEd.keep; pmEd.d = v; } else pmEd[k] = v; (pmEd.tape = pmEd.tape || {})[k] = 1; render(host, bridge); };
        el.addEventListener('change', go); el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); el.blur(); } }); });
      q('.pm-sec [data-pe]').forEach(el => el.addEventListener('click', () => pick(+el.dataset.pe)));
      q('.pm-r').forEach(r => { const i = r.dataset.r, hl = v => q('.pm-el[data-i="' + i + '"]').forEach(l => l.classList.toggle('hl', v)); r.addEventListener('mouseenter', () => hl(true)); r.addEventListener('mouseleave', () => hl(false)); });
      q('[data-pc]').forEach(el => { const i = +el.dataset.pc, go = () => { const t = String(el.value).trim(); if (!t) { if (pm.edges[i].cote) { pmClearCote(pm, i); pmChg(); } return; } const v = val(el); if (!(v > 0)) return; if (pm.edges[i].cote === v && !pm.edges[i].coteAuto && !pmBad(pm, i)) return; pmSel = i; pmSetCoteTw(pm, i, v); pmChg(); };
        el.addEventListener('change', go); el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); el.blur(); } }); });
      q('[data-pf]').forEach(el => el.addEventListener('change', () => { const i = +el.dataset.pf, e = pm.edges[i]; e.fac = el.value; e.facAuto = false; pmAutoFin(G0, pm); pmSel = i; pmChg(); }));
      q('[data-pn]').forEach(el => el.addEventListener('change', () => { const e = pm.edges[+el.dataset.pn]; e.fin = el.value; e.finAuto = false; pmChg(); }));
      q('[data-pme]').forEach(el => el.addEventListener('change', () => { M[el.dataset.pme] = Math.max(0, (val(el) || 0) / 100); pmChg(); }));
      // ✂ ZONES DÉCOUPÉES : une zone par clic (3 m par défaut, au plus la moitié du trait), garage sans ITE
      on('[data-a="pmCut"]', el => { const i = +el.dataset.i, L = pmLen(pm.poly, i) / 1000; if (!(L > 0.8)) return; pm.zones = pm.zones || [];
        pm.zones.push({ e: i, d: Math.round(Math.min(3, L / 2) * 100) / 100, from: 'a', nature: 'garage', note: '', fin: 'non' }); pmSel = i; pmChg(); });
      const zk = el => (pm.zones || [])[+(el.dataset.zd || el.dataset.zf || el.dataset.zn || el.dataset.zt || el.dataset.zi || el.dataset.k)];
      q('[data-zd]').forEach(el => { const go = () => { const z = zk(el), v = val(el); if (!z || !(v > 0)) return; const L = pmLen(pm.poly, +z.e) / 1000; z.d = Math.round(Math.max(0.2, Math.min(L - 0.2, v)) * 100) / 100; pmChg(); };
        el.addEventListener('change', go); el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); el.blur(); } }); });
      q('[data-zf]').forEach(el => el.addEventListener('change', () => { const z = zk(el); if (z) { z.from = el.value; pmChg(); } }));
      q('[data-zn]').forEach(el => el.addEventListener('change', () => { const z = zk(el); if (!z) return; z.nature = el.value; z.fin = ZONE_NOISO.includes(z.nature) ? 'non' : ((pm.edges[+z.e] || {}).fin || 'non'); pmChg(); }));
      q('[data-zt]').forEach(el => el.addEventListener('change', () => { const z = zk(el); if (z) { z.note = el.value.trim(); pmChg(); } }));
      q('[data-zi]').forEach(el => el.addEventListener('change', () => { const z = zk(el); if (z) { z.fin = el.value; pmChg(); } }));
      on('[data-a="zdel"]', el => { const k = +el.dataset.k; if (pm.zones && pm.zones[k]) { pm.zones.splice(k, 1); pmChg(); } });
      on('[data-a="pmProp"]', () => { const av = pmOrder(pm).find(i => pm.edges[i].fac === 'avant'); if (av == null) return; pm.edges.forEach(e => { if (!e.fac) e.facAuto = true; else e.facAuto = false; }); pmAutoFac(pm, av); pmAutoFin(G0, pm); pmChg(); });
      on('[data-a="pmReset"]', el => { if (!el.dataset.armed) { el.dataset.armed = '1'; el.textContent = '⚠ Re-cliquer : cotes, façades et finitions repartent du cadastre'; setTimeout(() => { if (el.isConnected) { delete el.dataset.armed; el.textContent = '↺ Repartir du cadastre'; } }, 4000); return; } pmSel = -1; bridge.pmReset && bridge.pmReset(); });
      const arm = (el, txt, t0, go) => { if (!el.dataset.armed) { el.dataset.armed = '1'; el.textContent = txt; setTimeout(() => { if (el.isConnected) { delete el.dataset.armed; el.textContent = t0; } }, 4000); return; } go(); };
      on('[data-a="pmReload"]', el => arm(el, '⚠ Re-cliquer : recharge le cadastre, le plan masse repart de zéro', '🗺 Recharger le cadastre', () => { pmSel = -1; el.textContent = '🗺 Chargement…'; bridge.pmReload(); }));
      q('.pm-sec [data-pb]').forEach(el => el.addEventListener('click', () => {
        if (!el.classList.contains('arm')) { q('.pm-bat.arm').forEach(x => x.classList.remove('arm')); el.classList.add('arm'); setTimeout(() => el.isConnected && el.classList.remove('arm'), 4000); return; }
        pmSel = -1; bridge.pmHouse && bridge.pmHouse(+el.dataset.pb); }));
      q('.pm-sec [data-pl]').forEach(el => el.addEventListener('click', () => { const i = +el.dataset.pl, r = pmLimits(pm).find(x => x.i === i); if (!r) return;
        pm.lim = pm.lim || {}; pm.lim[i] = r.on ? 0 : 1; pmChg(); }));
      on('[data-a="pmFocus"]', () => bridge.pmFocus());
      on('[data-a="pmVMode"]', () => { pmVMode = !pmVMode; render(host, bridge); });
      q('.pm-sec [data-vo]').forEach(el => el.addEventListener('click', () => { const [pi, j] = el.dataset.vo.split('|').map(Number), pl = (pm.ctx.mine || [])[pi]; if (!pl) return; const a = pl[j], b = pl[(j + 1) % pl.length];
        pm.voirie = pm.voirie || []; const k = pm.voirie.findIndex(v => pmSameSeg(v, a, b)); if (k >= 0) pm.voirie.splice(k, 1); else pm.voirie.push({ a: a.slice(), b: b.slice(), nom: '' }); pmChg(); }));
      q('[data-vn]').forEach(el => el.addEventListener('change', () => { const rd = pmRoads(pm)[+el.dataset.vn]; if (!rd) return; rd.segs.forEach(sg => { sg.nom = el.value.trim(); }); pmChg(); }));
      on('[data-a="vdel"]', el => { const rd = pmRoads(pm)[+el.dataset.k]; if (!rd) return; pm.voirie = (pm.voirie || []).filter(v => !rd.segs.includes(v)); pmChg(); });
      // MOLETTE / PINCER = zoom autour de la souris ou des doigts ; GLISSER le fond (ou bouton du milieu) = déplacer la vue (① et ②).
      //   Pendant le geste, seul le cadrage du dessin change (fluide, même sur un vieil iPad) ; tout est redessiné net quand il s'arrête.
      let rq = 0; const redraw = () => { if (rq) return; rq = requestAnimationFrame(() => { rq = 0; const sc = host.querySelector('.pg-scroll'), top = sc ? sc.scrollTop : 0; render(host, bridge); const sc2 = host.querySelector('.pg-scroll'); if (sc2) sc2.scrollTop = top; }); };
      const vw0 = svg => { const a = (svg.dataset.vw || '').split(',').map(Number); return { cx: a[0], cy: a[1], w: a[2] }; }, cur = svg => pmVB || vw0(svg), live = svg => svg.isConnected ? svg : host.querySelector('.pm-svg') || svg;
      const dimS = svg => { const r = svg.getBoundingClientRect(), k = Math.min(r.width / 760, r.height / 540) || 1; return { k, x: r.left + (r.width - 760 * k) / 2, y: r.top + (r.height - 540 * k) / 2 }; };   // le dessin est centré dans son cadre (plein écran)
      const cadre = svg => { const d = vw0(svg), v = cur(svg), k = 760 / d.w, w = v.w * k, h = w * 540 / 760; svg.setAttribute('viewBox', [(v.cx - d.cx) * k + 380 - w / 2, 270 - (v.cy - d.cy) * k - h / 2, w, h].map(n => n.toFixed(2)).join(' ')); };
      const versM = (svg, x, y) => { const m = dimS(svg), v = cur(svg), k = 760 / v.w; return [v.cx + ((x - m.x) / m.k - 380) / k, v.cy - ((y - m.y) / m.k - 270) / k]; };   // écran -> mm
      const repeint = svg => { const t = svg.ownerDocument.createElement('div'); t.innerHTML = pmDraw(); const n = t.querySelector('.pm-svg'); if (n) { svg.innerHTML = n.innerHTML; svg.setAttribute('viewBox', n.getAttribute('viewBox')); svg.dataset.vw = n.dataset.vw; } };
      q('.pm-svg').forEach(svg => {
        svg.addEventListener('wheel', ev => { ev.preventDefault(); const c = versM(svg, ev.clientX, ev.clientY), v = cur(svg), f = ev.qtScale ? 1 / ev.qtScale : ev.deltaY > 0 ? 1.18 : 1 / 1.18, w2 = Math.max(4000, Math.min(600000, v.w * f)), z = w2 / v.w;
          pmVB = { cx: c[0] + (v.cx - c[0]) * z, cy: c[1] + (v.cy - c[1]) * z, w: w2 }; cadre(svg); clearTimeout(host.__pmZt); host.__pmZt = setTimeout(() => { if (!host.__pmPan) redraw(); }, 160); }, { passive: false });
        // TABLETTE : le trait le plus PROCHE du doigt est choisi (un trait court ou caché par une cote reste facile à toucher)
        if (tab && svg.closest('.pm-sec')) svg.addEventListener('click', ev => { if (pmVMode) return; const t = ev.target, m = dimS(svg), c = versM(svg, ev.clientX, ev.clientY), px = m.k * 760 / cur(svg).w, P = pm.poly;
          if (pmEd) { ev.stopPropagation(); if (t.closest('[data-ed]') || host.__pmGl) return; pmEdTo(pm, pmEd, c, 'tap'); render(host, bridge); return; }
          if (t.closest('.pm-lab')) return; let bi = -1, bd = 1e9; P.forEach((a, i) => { const b = P[(i + 1) % P.length], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, k = Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / l / l)), d = Math.hypot(c[0] - a[0] - dx * k, c[1] - a[1] - dy * k) * px - (l * px < 40 ? 5 : 0); if (d < bd) { bd = d; bi = i; } });
          if (bd > (t.closest('[data-pl],[data-pb]') ? 14 : 30)) return; ev.stopPropagation(); pick(bi); }, true);
        // modification en cours : la ligne de coupe / le décroché suit le doigt
        svg.addEventListener('mousedown', ev => { const h = ev.target.closest && ev.target.closest('[data-ed]'); if (!h || ev.button !== 0 || !pmEd) return; ev.preventDefault(); ev.stopPropagation(); const doc = svg.ownerDocument, k = h.dataset.ed, c0 = versM(svg, ev.clientX, ev.clientY), t0 = Object.assign({}, pmEd); let mvd = false;
          const mv = e2 => { const c = versM(live(svg), e2.clientX, e2.clientY); if (!mvd && Math.hypot(c[0] - c0[0], c[1] - c0[1]) < 60) return; mvd = true; pmEdTo(pm, pmEd, c, k, c0, t0); repeint(live(svg)); };
          const up = () => { doc.removeEventListener('mousemove', mv); doc.removeEventListener('mouseup', up); if (mvd) { host.__pmGl = 1; setTimeout(() => { host.__pmGl = 0; }, 60); render(host, bridge); } }; doc.addEventListener('mousemove', mv); doc.addEventListener('mouseup', up); }, true);
        // ② glisser une ANNEXE (véranda, carport…) : au lâcher, aimantée contre le mur de la maison le plus proche (< 80 cm)
        svg.querySelectorAll('.pm-ann').forEach(pg => pg.addEventListener('mousedown', ev => { if (ev.button !== 0) return; ev.preventDefault(); ev.stopPropagation();
          const a = ((G0.vol || {}).annexes || [])[+pg.dataset.ai], fr = G0.vol && G0.vol.frame; if (!a || !fr) return;
          const doc = svg.ownerDocument, m0 = dimS(svg), v0 = cur(svg), kv = 1 / m0.k, k = v0.w / 760 * kv, sx = ev.clientX, sy = ev.clientY; let dx = 0, dy = 0;
          const mv = e2 => { dx = e2.clientX - sx; dy = e2.clientY - sy; pg.setAttribute('transform', 'translate(' + dx * kv + ',' + dy * kv + ')'); };
          const up = () => { doc.removeEventListener('mousemove', mv); doc.removeEventListener('mouseup', up); if (Math.hypot(dx, dy) < 3) { pg.removeAttribute('transform'); return; }
            const mx = dx * k, my = -dy * k, rr = v => Math.round(v * 100) / 100, L = +M.L || 0, P = +M.P || 0, e = 0.8, tol = Math.min(0.4, Math.max(0.06, 10 * k / 1000));   // mm (plan) -> m (repère des volumes)
            a.x = rr((+a.x || 0) + (mx * fr.ex[0] + my * fr.ex[1]) / 1000); a.y = rr((+a.y || 0) + (mx * fr.ey[0] + my * fr.ey[1]) / 1000);
            if (a.nature === 'abri') { const ox = a.x < L && a.x + +a.w > 0, oy = a.y < P && a.y + +a.d > 0, cand = [];   // abri de jardin : seul volume qui peut rester LIBRE dans la parcelle
              if (ox) { cand.push(['av', Math.abs(a.y + +a.d)]); cand.push(['ar', Math.abs(a.y - P)]); } if (oy) { cand.push(['g', Math.abs(a.x + +a.w)]); cand.push(['d', Math.abs(a.x - L)]); }
              const best = cand.sort((p1, p2) => p1[1] - p2[1])[0]; a.attach = best && best[1] < e ? best[0] : 'libre'; a.align = ''; annAimant(a, M, A, tol); place(a); }
            else annGlue(a, M, A, tol);   // véranda, carport, garage… : toujours COLLÉ contre la façade / le pignon le plus proche, un bord pile sur un angle s'il en est tout près
            G0.vol.manual = true; chg(true); };
          doc.addEventListener('mousemove', mv); doc.addEventListener('mouseup', up); }));
        svg.addEventListener('mousedown', ev => { const t = ev.target; if (ev.button === 0 && t.closest && t.closest('.pm-e,.pm-lab,.pm-vo,.pm-ann,[data-ed]') && !(tab && !t.closest('[data-ed],.pm-ann') && !pmVMode)) return; if (ev.button !== 0 && ev.button !== 1) return;
          ev.preventDefault(); const doc = svg.ownerDocument; let sx = ev.clientX, sy = ev.clientY, moved = false; host.__pmPan = 1;
          const mv = e2 => { const dx = e2.clientX - sx, dy = e2.clientY - sy; if (!moved && Math.hypot(dx, dy) < 3) return; moved = true; const g = live(svg), v = cur(g), k = v.w / 760 / dimS(g).k; sx = e2.clientX; sy = e2.clientY;   // de proche en proche : le zoom fait en même temps par les 2 doigts est gardé
            pmVB = { cx: v.cx - dx * k, cy: v.cy + dy * k, w: v.w }; cadre(g); };
          const up = () => { host.__pmPan = 0; doc.removeEventListener('mousemove', mv); doc.removeEventListener('mouseup', up); if (moved || pmVB) redraw(); }; doc.addEventListener('mousemove', mv); doc.addEventListener('mouseup', up); });
      });
      on('[data-a="pmZoom"]', el => { pmZoom = el.dataset.z === '1'; pmVB = null; render(host, bridge); });
      on('[data-a="pmFull"]', () => { pmFull = !pmFull; render(host, bridge); });
      on('[data-a="pmOk"]', () => { if (!pm.edges.some(e => e.fac === 'avant')) { const n = host.querySelector('.pm-sum'); if (n) { n.classList.add('pm-flash'); setTimeout(() => n.classList.remove('pm-flash'), 1200); } return; } pmNext = true; bridge.pmValidate && bridge.pmValidate(); });
    }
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
    on('[data-a="addnat"]', el => { G0.vol.manual = true; const a = natDefaults(el.dataset.t, M, A); if (TAB) a.ite = false; A.push(a); if (a.attach !== 'libre') place(a); chg(true); });   // tablette : jamais isolé tant que « isolé (ITE) » n'est pas coché
    on('[data-a="addn"]', () => { G0.vol.manual = true; const L = +M.L || 10, right = A.some(a => a.attach === 'g'); A.push({ nom: 'Garage', ajout: true, attach: right ? 'd' : 'g', x: right ? L : -3, y: 0, w: 3, d: Math.min(6, +M.P || 6), he: 2.5, hf: 3.5, toit: '2pans', faitage: 'y', ite: false, sousToit: M.faitage !== 'y' }); chg(true); });
    // nouvelle extension = VOLUME collé du côté choisi (gauche / droite de la vue regardée)
    const S2A = { avant: { g: 'g', d: 'd' }, arriere: { g: 'd', d: 'g' }, 'pignon-g': { g: 'ar', d: 'av' }, 'pignon-d': { g: 'av', d: 'ar' } }, FRONT = { avant: 'av', arriere: 'ar', 'pignon-g': 'g', 'pignon-d': 'd' };
    const place = a => annPose(a, M, A);
    const newVol = (at, o) => { const side = at === 'g' || at === 'd'; A.push(place(Object.assign({ nom: 'Garage', nature: 'garage', ajout: true, attach: at, x: 0, y: 0, w: 3, d: side ? Math.min(6, +M.P || 6) : 3, he: 2.5, hf: 3.2, toit: '1pan', faitage: side ? 'y' : 'x', ite: false, sousToit: false, D: 0.3, align: 'debut' }, o || {}))); G0.vol.manual = true; };
    on('[data-a="addnb"]', () => { const VV = G0.vues[vk], L0 = vk.indexOf('pignon') === 0 ? +M.P || 8 : +M.L || 10; (VV.vois = VV.vois || []).push({ nom: '', x: Math.max(0, Math.round((L0 - 3) * 100) / 100), w: 3, h: 2.5, h2: null, d: 3 }); chg(true); });
    on('[data-a="delnb"]', el => { const i = +el.closest('[data-nb]').dataset.nb; (G0.vues[vk].vois || []).splice(i, 1); chg(true); });
    q('[data-nbf]').forEach(el => el.addEventListener('change', () => { const o = (G0.vues[vk].vois || [])[+el.closest('[data-nb]').dataset.nb]; if (!o) return; const f = el.dataset.nbf, t = String(el.value).trim(); if (f === 'nom') o.nom = t; else o[f] = t === '' ? null : val(el); chg(true); }));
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
    on('[data-a="deln"]', el => { G0.vol.manual = true; const n = +el.closest('[data-ni]').dataset.ni, a = A[n], part = a && G0.pm && G0.pm.ok && ['L', 'P'].find(k => formeDans(a, k) || memeCorps(G0, a, k)); if (part) partieTaille(G0, a, part, 0);
      A.splice(n, 1); finRang(G0, A.map((b, j) => j < n ? j : j + 1)); if (part && G0.forme && G0.forme.av && !A.some(b => b.forme)) { delete G0.forme.av; delete G0.forme.ap; G0.forme.off = 1; } chg(true); });   // plus aucune partie : la maison redevient simple, à la longueur du plan masse
    // « isolé (ITE) » dit la vérité partout : façades, plan masse, surfaces et 3D
    const isoler = (i, oui) => { const a = A[i], key = 'a' + i, K = pmEdgeKeys(G0), e0 = +M.ite || 0; if (!a) return; a.ite = oui; if (a.zone) a.fin = oui ? 'ite' : 'non';
      Object.values(G0.vues).forEach(W => { if (W && W.fin && (W.fin[key] === 'ite' || W.fin[key] === 'non' && oui)) { if (a.zone) W.fin[key] = a.fin; else delete W.fin[key]; } });
      if (K && G0.pm) { K.forEach((k2, j) => { const e = G0.pm.edges[j]; if (k2 !== key || (oui ? e.fin !== 'non' : e.fin !== 'ite')) return; e.fin = oui ? 'ite' : 'non'; e.finAuto = false; e.ep = oui ? e0 : 0; }); const z = a.zone && (G0.pm.zones || []).find(q2 => zoneName(q2) === a.nom); if (z) z.fin = a.fin; } };
    q('[data-n]').forEach(el => { const i = +el.closest('[data-ni]').dataset.ni, k = el.dataset.n; const upd = ev => { const a = A[i]; if ((k === 'w' || k === 'd') && a && G0.pm && G0.pm.ok && formeDans(a, k === 'w' ? 'L' : 'P')) { if (ev) return; const v = val(el); if (!(v > 0.3) || !partieTaille(G0, a, k === 'w' ? 'L' : 'P', v)) el.value = a[k]; return; } G0.vol.manual = true; if (k === 'x' || k === 'y' || k === 'av') delete a.align; if (k === 'ite') { isoler(i, el.checked); chg(true); return; } if (k === 'sousToit' || k === 'projet') { a[k] = el.checked; chg(true); return; }
        if (k === 'nature') { const was = a.nature, lbl = n => (NATS.find(x => x[0] === n) || [, ''])[1]; a.nature = el.value;
          if (!a.nom || /^Volume|^Garage \/ annexe|^Aile \d/.test(a.nom) || (was && a.nom === lbl(was))) a.nom = a.nature ? lbl(a.nature) : a.nom;
          if (a.nature === 'perron' || a.nature === 'terrasse') Object.assign(a, { he: 0, hf: 0, toit: 'plat', ite: false, sousToit: false });
          else if (a.nature === 'pergola') Object.assign(a, { toit: 'plat', ite: false, sousToit: false }); else if (['garage', 'veranda', 'abri', 'appentis', 'carport'].includes(a.nature)) a.ite = false;
          chg(true); return; }
        if (k === 'attach') { a.attach = el.value; if (a.attach === 'g' || a.attach === 'd') { a.y = 0; a.x = a.attach === 'g' ? -a.w : +M.L || 0; } else if (a.attach === 'av' || a.attach === 'ar') { a.x = 0; a.y = a.attach === 'av' ? -a.d : +M.P || 0; } chg(true); return; }
        const v = isNaN(val(el)) ? 0 : val(el);
        if (k === 'nom' || k === 'toit' || k === 'faitage') a[k] = el.value; else if (k === 'av') a.y = Math.round((annExt(annHotes(a, M, A)).y0 - v) * 1000) / 1000; else if (k === 'x' && (a.attach === 'av' || a.attach === 'ar')) a.x = Math.round((annExt(annHotes(a, M, A)).x0 + v) * 1000) / 1000; else a[k] = v;
        if (k === 'w' && a.attach === 'g' || k === 'd' && a.attach === 'av') annPose(a, M, A);
        if (k !== 'nom' && !G0.pm && host.querySelector('.pg-skw')) { host.querySelector('.pg-skw').innerHTML = sketch(M, A, SIDES, G0.vol.poly); bindSk(); }
        chg(k === 'toit' || k === 'faitage'); }; el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', upd); if (el.type !== 'checkbox') el.addEventListener('change', () => { upd(); chg(true); }); });
    on('[data-a="detach"]', () => bridge.detach && bridge.detach());
    on('[data-a="open3d"]', () => bridge.open3d && bridge.open3d());
    on('[data-a="tbSave"]', () => bridge.save && bridge.save()); on('[data-a="tbFull"]', () => bridge.full && bridge.full()); on('[data-a="tbQuit"]', () => bridge.quit && bridge.quit());
    on('[data-tab]', el => { curView = el.dataset.tab; try { localStorage.setItem('qlygocad.plansView', curView); } catch (e) { } render(host, bridge); });
    on('[data-a="mir"]', () => { V.mirror = !mir; if (V.mirror) G0.vues[op].mirror = false; chg(true); });
    on('[data-toitp]', el => { const k = el.dataset.toitp; if (k === 'dissym') { M.toit = '2pans'; if (!(+M.fx > 0) || +M.fx === 50) M.fx = 35; } else { if (k === '2pans') delete M.fx; M.toit = k; } if (M.toit === '1pan') apply1pan(M); chg(true); });
    q('[data-rp]').forEach(el => el.addEventListener('change', () => { const k = el.dataset.rp, v = parseFloat(String(el.value).replace(',', '.')); if (v > 0) M[k] = Math.round(v * 100) / 100; else delete M[k]; chg(true); }));   // réglages de la forme du toit (vide = automatique)   // forme du toit en IMAGES (remplace la liste)
    on('[data-a="spread"]', () => { const nv = q => q && q.niv != null && q.niv !== '' ? String(q.niv) : '0', lv = pgSel && pgSel.k === 'menu' && pgSel.vk === vk && V.menus[pgSel.i] ? nv(V.menus[pgSel.i]) : '0';
      if (bridge.spread) bridge.spread(vk, V.menus.map((q, k) => nv(q) === lv ? k : -1).filter(k => k >= 0)); });
    // TAMPONS : un bouton ＋ (menuiserie ③ / objet ④) se GLISSE sur le plan de façade et se pose là où on le lâche
    q('[data-a="addm"], [data-a="objAdd"]').forEach(btn => btn.addEventListener('mousedown', ev => { if (ev.button !== 0) return; const t = btn.dataset.t, isM = btn.dataset.a === 'addm';
      if (!isM && (t === 'pierre' || t === 'lib' || t === 'bandeau' || t === 'barriere' || t === 'lambreq' || FAC_ELT[t])) return;   // posés sans clic sur le plan
      const doc = host.ownerDocument, sx = ev.clientX, sy = ev.clientY; let chip = null;
      const mv = e2 => { if (!chip) { if (Math.hypot(e2.clientX - sx, e2.clientY - sy) < 6) return; chip = doc.createElement('div'); chip.className = 'pg-stamp'; chip.style.setProperty('--oc', isM ? MENU_COL[t] : OBJ_COL[t] || '#EDA020'); chip.textContent = btn.textContent.replace('＋', '').trim(); doc.body.appendChild(chip); }
        chip.style.left = e2.clientX + 'px'; chip.style.top = e2.clientY + 'px'; const w = doc.elementFromPoint(e2.clientX, e2.clientY), on = !!(w && w.closest && w.closest('.pg-shw')); chip.classList.toggle('ok', on); };
      const up = e2 => { doc.removeEventListener('mousemove', mv); doc.removeEventListener('mouseup', up, true); if (!chip) return; chip.remove(); btn.__noClick = Date.now();
        const w = doc.elementFromPoint(e2.clientX, e2.clientY), wr = w && w.closest && w.closest('.pg-shw'), sh = wr && wr.closest('.pg-shot'); if (!wr || !sh) return;
        const b = wr.getBoundingClientRect(), fx = (e2.clientX - b.left) / b.width, fy = (e2.clientY - b.top) / b.height, [sv, srow] = sh.dataset.shot.split('|'), R0 = shotCache[sh.dataset.shot];
        if (isM) { const m = row(t, null, M.volDef); if (R0 && R0.fe) m.x = Math.max(0, Math.round(((fx - R0.fe[0]) * R0.W * R0.mmPx / 1000 - (+m.w || 1) / 2) * 100) / 100);
          if (t === 'garage' && SSM && (SSM.f || {})[vk]) m.niv = -1; V.menus.push(m); pgSel = { k: 'menu', vk, i: V.menus.length - 1 }; chg(true); return; }
        if (t === 'escalier') { objMode = 'escalier'; objPP = [[fx, fy]]; render(host, bridge); return; }
        objMode = null; bridge.objOp && bridge.objOp(sv, +srow, { t: 'place', type: t, pts: [[fx, fy]] }); };
      doc.addEventListener('mousemove', mv); doc.addEventListener('mouseup', up, true); }));
    on('[data-a="addm"]', el => { const r = row(el.dataset.t || 'fenetre', null, M.volDef); if (r.type === 'garage' && SSM && (SSM.f || {})[vk]) r.niv = -1; V.menus.push(r); chg(true); });
    q('[data-va]').forEach(el => el.addEventListener('change', () => { const m = V.menus[+el.dataset.va]; if (!m) return; m.volA = el.value; m.volAm = true; chg(true); }));
    on('[data-a="addpac"]', () => { (V.objs = V.objs || []).push(Object.assign({ type: 'pac', x: '', pose: 'sol', obj: (OBJ_CHOICES.find(c => /pac|pompe|clim/i.test(c[1]) && c[0].indexOf('cust:') === 0) || [''])[0] }, PAC_DEF)); chg(true); });
    q('[data-hsk]').forEach(el => el.addEventListener('change', () => { const [f, c] = el.dataset.hsk.split('|'); M.hsK = M.hsK || {}; const K = M.hsK[f] = Object.assign({}, M.hsK[f]);
      if (el.value === '') delete K[c]; else K[c] = Math.max(0, +el.value || 0); if (!Object.keys(K).length) delete M.hsK[f]; chg(true); }));
    q('[data-mcm]').forEach(el => el.addEventListener('change', () => { const v = val(el), k = el.dataset.mcm; if (!(v >= 0) || v > 60) { el.value = cm1(M[k]); return; } M[k] = Math.round(v * 10) / 1000; chg(true); }));
    q('[data-dsf]').forEach(el => el.addEventListener('change', () => { M.Ds = M.Ds || {}; M.Ds[el.dataset.dsf] = el.value === '' ? '' : Math.max(0, +el.value || 0); if (PG_VIEWS.some(([k]) => M.Ds[k] !== '' && M.Ds[k] != null)) M.DsM = 1; else { delete M.Ds; delete M.DsM; } chg(true); }));
    q('[data-hse]').forEach(el => el.addEventListener('change', () => { const [f, c] = el.dataset.hse.split('|'); M.hsE = M.hsE || {}; const E = M.hsE[f] = Object.assign({}, M.hsE[f]);
      if (el.value === '') delete E[c]; else E[c] = Math.max(0, Math.round((+el.value || 0) * 100) / 100); if (!Object.keys(E).length) delete M.hsE[f]; chg(true); }));
    on('[data-a="hseClr"]', () => { const f = curView; if (M.hsE) delete M.hsE[f]; if (M.hsK) delete M.hsK[f]; chg(true); });
    q('[data-hsf]').forEach(el => el.addEventListener('change', () => { M.hsF = M.hsF || {}; M.hsF[el.dataset.hsf] = el.value === '' ? '' : Math.max(0, +el.value || 0); chg(true); }));
    // ---- ③ objets ----
    const OBJS = () => (G0.objets = G0.objets || []);
    on('[data-a="objAdd"]', el => { let t = el.dataset.t; objP1 = null; objPP = []; const st = el.dataset.st || '', n0 = OBJS().length, pret = () => { if (TAB) OBJS().slice(n0).forEach(o => { if (/^ch[gd]$/.test(o.motif)) o.harpe = 1; }); if (curStep === 'fin') OBJS().slice(n0).forEach(o => { o.neuf = 1; if (o.motif === 'bandeau' || o.motif === 'corniche') { if (o.motif === 'bandeau') o.mat = 'enduit'; o.tnt = M.teinte2 ? 2 : 1; } }); objMode = null; chg(true); };   // ⑤ Finitions : ajouté par les travaux, visible sur le plan APRÈS seulement
     
      if (t === 'barriere') { if (objMode === 'barriere' && barSt === st) { objMode = null; barSt = ''; render(host, bridge); return; } barSt = st; objMode = 'barriere'; render(host, bridge); return; }
      if (t === 'pierre' || t === 'lib') { OBJS().push(objNew(t, M, vk, 0)); pret(); return; }
      if (t === 'renf' && !TAB) { const b = ((G0.baies || {})[vk] || []).find(q => /^porte$/.test(q.type)) || ((G0.baies || {})[vk] || []).find(q => /^pf$/.test(q.type)); objMode = null; if (b && bridge.objOp) { bridge.objOp(vk, 0, { t: 'place', type: t, mi: b.i }); return; } OBJS().push(objNew(t, M, vk, 0.5)); chg(true); return; }   // renfoncement : autour de la porte de la façade affichée
      if (FAC_O[t] && !(TAB && MP_D[t] && ((G0.baies || {})[vk] || []).length)) { OBJS().push(facNew(t, M, G0, vk)); objMode = null; chg(true); return; }   // AVANCÉE : posée tout de suite sur la façade affichée (au-dessus de la porte pour marquise / auvent)
      if (FAC_ELT[t]) { const F = facesOf(boxesOf(M, (G0.vol || {}).annexes), vk), Wf = Math.max(...F.map(x => x.u1)), Ht = Math.round((Math.max(0, +M.Hs || 0) + heOf(M, vk)) * 100) / 100;
        if (t === 'chaines') [['chg', 0], ['chd', Math.round((Wf - 0.4) * 100) / 100]].forEach(([mo, u]) => OBJS().push(Object.assign(objNew('pierre', M, vk, 0), { motif: mo, u, L: 0.4, z0: 0, h: Ht })));
        else OBJS().push(Object.assign(objNew('pierre', M, vk, 0), facadeElt(M, t, Wf, vk)));
        pret(); return; }
      if (t === 'bandeau') { const F = facesOf(boxesOf(M, (G0.vol || {}).annexes), vk); OBJS().push(Object.assign(objNew('pierre', M, vk, 0), { motif: 'bandeau' }, bandeauAt(M, Math.max(...F.map(x => x.u1)), vk))); pret(); return; }
      objMode = objMode === t ? null : t; if (objMode && TAB && MP_D[t]) objVue = 'facade'; if (objMode && TAB && !pmFull) pmFull = poseFull = true; render(host, bridge); });   // tablette : le plan s'ouvre en grand pour la pose
    q('[data-gt]').forEach(el => el.onchange = () => { const k = el.dataset.gt; if (k === 'gout') M.gout = el.checked; else M[k] = el.value; chg(true); });
    on('[data-a="dp2"]', () => { const F = facesOf(boxesOf(M, (G0.vol || {}).annexes).filter(b => !b.indep), vk), a = Math.min(...F.map(x => x.u0)), b = Math.max(...F.map(x => x.u1)); if (!(b > a)) return;
      [a + 0.1, b - 0.1 - DP_W].forEach(u => { if (!OBJS().some(o => o.type === 'descente' && (o.face || 'avant') === vk && Math.abs((+o.u || 0) - u) < 0.3)) OBJS().push(Object.assign(objNew('descente', M, vk, 0), { u: Math.round(Math.max(0, u) * 100) / 100 })); }); chg(true); });
    q('[data-cale]').forEach(b => b.onclick = () => { const [k, oi, mi] = b.dataset.cale.split('|'), o = OBJS()[+oi]; if (o && bridge.objOp) bridge.objOp(o.face || 'avant', 0, { t: 'cale', k, oi: +oi, i: +mi }); });
    q('[data-mpl]').forEach(b => b.onclick = () => { const [oi, v] = b.dataset.mpl.split('|'), o = OBJS()[+oi]; if (o && bridge.objOp) bridge.objOp(o.face || 'avant', 0, v[0] === 'o' ? { t: 'lier', oi: +oi, i: null, on: +v.slice(1) } : { t: 'lier', oi: +oi, i: v === 'x' ? null : +v }); });
    q('[data-mpk]').forEach(el => el.addEventListener('change', () => { const o = OBJS()[+el.closest('[data-oi]').dataset.oi]; if (!o || !o.mp || el.value === '') return; o.mp[el.dataset.mpk] = Math.round((+el.value || 0) * 1000) / 1000; chg(true); }));
    // ÉPAISSEUR (génoise et corniche : le haut reste sous l'égout ; chaîne de droite : le bord de la maison ne bouge pas)
    q('[data-oep]').forEach(el => el.addEventListener('change', () => { const o = OBJS()[+el.dataset.oep], r = x => Math.round(x * 1000) / 1000, v = Math.max(0.03, +el.value || 0); if (!o || !(+el.value > 0)) return; const m = o.motif, h = +o.h || 0, z = +o.z0 || 0, L = objLen(o);
      if (m === 'colomb') { o.lb = v; if (o.sens === 'v') { o.u = r(Math.max(0, (+o.u || 0) + (L - v) / 2)); o.L = v; } else if (o.sens === 'h') { o.z0 = r(Math.max(0, z + (h - v) / 2)); o.h = v; } }
      else if (/^ch[gd]$/.test(m) && o.sens !== 'h') { const w = Math.max(0.3, v); if (m === 'chd') o.u = r(Math.max(0, (+o.u || 0) + L - w)); o.L = w; }
      else if (m === 'genoise' || m === 'corniche') { o.z0 = r(Math.max(0, z + h - v)); o.h = v; } else { o.z0 = r(Math.max(0, z + (h - v) / 2)); o.h = v; } chg(true); }));
    // SENS d'une chaîne d'angle ou d'un colombage : debout ou couché, même épaisseur
    q('[data-sens]').forEach(b => b.onclick = () => { const [oi, v] = b.dataset.sens.split('|'), o = OBJS()[+oi], r = x => Math.round(x * 1000) / 1000; if (!o || (o.sens || (o.motif === 'colomb' ? '' : 'v')) === v) return; const F = facesOf(boxesOf(M, (G0.vol || {}).annexes), o.face || 'avant'), Wf = Math.max(...F.map(x => x.u1)), Hs = Math.max(0, +M.Hs || 0), He = heOf(M, o.face || 'avant');
      if (o.motif === 'colomb') { const lb = o.sens === 'v' ? objLen(o) : o.sens === 'h' ? +o.h || 0.15 : o.lb > 0 ? +o.lb : 0.15, u = +o.u || 0, L = objLen(o), z = +o.z0 || 0, h = +o.h || 0; if (o.sens) { const D = facadeElt(M, 'colomb', Wf, o.face); if (v === '') Object.assign(o, { u: D.u, L: D.L, z0: D.z0, h: D.h }); else if (v === 'v') Object.assign(o, { u: r(u + (L - lb) / 2), L: lb, z0: D.z0, h: D.h }); else Object.assign(o, { u: 0, L: r(Wf), z0: r(z + (h - lb) / 2), h: lb }); } else if (v === 'v') Object.assign(o, { u: r(u + (L - lb) / 2), L: lb }); else Object.assign(o, { z0: r(z + (h - lb) / 2), h: lb }); o.lb = lb;
        if (v) { const BA = ((G0.baies || {})[o.face || 'avant'] || []), W2 = Wf - lb, pris = x => v === 'v' ? BA.some(q => q.u0 < x + lb + 0.05 && q.u1 > x - 0.05 && q.s + Hs < o.z0 + o.h && q.t + Hs > o.z0) : BA.some(q => q.s + Hs < x + lb + 0.05 && q.t + Hs > x - 0.05), x0 = v === 'v' ? +o.u : +o.z0, mx = v === 'v' ? W2 : Hs + He - lb;   // à côté des menuiseries (un bois est coupé là où il y en a une)
          for (let d = 0; d < 12; d += 0.05) { const c = [x0 + d, x0 - d].find(x => x >= 0 && x <= mx && !pris(x)); if (c != null) { if (v === 'v') o.u = r(c); else o.z0 = r(c); break; } } } }
      else { const e = o.sens === 'h' ? Math.max(0.3, +o.h || 0.4) : objLen(o); if (v === 'h') Object.assign(o, { u: 0, L: r(Wf), z0: bandeauAt(M, Wf, o.face).z0, h: e }); else Object.assign(o, { u: o.motif === 'chd' ? r(Wf - e) : 0, L: e, z0: 0, h: r(Hs + He) }); }
      if (v) o.sens = v; else delete o.sens; chg(true); });
    q('details.pg-exact').forEach(d => d.addEventListener('toggle', () => { objExact = d.open; }));
    if (TAB) q('.pg-osk [data-ges]').forEach(b => b.onclick = () => { objGeste = objGeste === 'move' ? 'etir' : 'move'; render(host, bridge); });
    on('[data-a="tour"]', () => { if (!V.menus.length) return; objMode = 'tour'; objPP = []; objP1 = null; objVue = 'facade'; objOpen.clear(); pgSel = null; if (!pmFull) pmFull = poseFull = true; render(host, bridge); });
    on('[data-a="tourFin"]', () => { objMode = null; tourOuv = true; render(host, bridge); });
    on('[data-a="tourTout"]', () => { const MM = V.menus, tous = MM.every(encAv); MM.forEach((m, i) => { if (tous || !encAv(m)) tourPose(MM, i, G0.vues[vk]); }); chg(true); });
    on('[data-a="tourFold"]', () => { tourOuv = !(tourOuv && ![...objOpen].some(k => (G0.objets || [])[k])); if (tourOuv) { objOpen.clear(); pgSel = null; } render(host, bridge); });
    on('[data-tsel]', el => { tourSel = el.dataset.tsel === '' ? null : +el.dataset.tsel; render(host, bridge); });
    on('[data-a="versFin"]', () => { curStep = 'fin'; tbFinTab = 'mod'; pgSel = null; objOpen.clear(); render(host, bridge); });
    // CONTOUR DE MENUISERIE : ap = 0 ce qui existe (④), 1 ce que les travaux ajoutent (⑤) ; porte sur la menuiserie choisie, ou sur toutes
    const encZ = ap => V.menus.filter((m, i) => ap ? finSel == null || finSel === i : encAv(m) && (tourSel == null || tourSel === i));
    const encSet = (ap, fn) => { encZ(ap).forEach(m => { const c = ap ? encAp(m) : encAv(m), e = fn(c && { t: c.t, l: +c.l || 0.15, s: encS(c), c: c.c }, m); if (e === undefined) return; encPut(m, !!ap, e, G0.vues[vk]); if (e) tourDer = { t: e.t, l: e.l, s: e.s }; }); chg(true); };
    const encNeuf = m => { const a = encAv(m); return { t: 'enduit', l: a ? +a.l || 0.15 : tourDer && tourDer.t === 'enduit' ? tourDer.l : 0.15, s: '', c: M.teinte2 ? 2 : 1 }; };
    on('[data-es]', el => { const [a, k] = el.dataset.es.split('|'), ap = +a, on1 = el.classList.contains('on'); encSet(ap, (e, m) => { const q = e || encNeuf(m), tout = 'gdh' + (encBas(m) ? 'b' : '');
      if (k === 'b' && !encBas(m)) return undefined; const s = k === '*' ? (on1 ? '' : tout) : on1 ? q.s.replace(k, '') : [...'gdhb'].filter(c => c === k || q.s.includes(c)).join('');
      if (!s && !ap) return undefined; return s ? Object.assign(q, { s }) : null; }); });   // ④ garde au moins un côté (« Retirer » l'enlève) ; ⑤ : plus aucun côté = plus de contour
    on('[data-et]', el => { const [a, t] = el.dataset.et.split('|'); encSet(+a, e => e ? Object.assign(e, { t, l: [0.15, 0.18, 0.22].some(x => Math.abs(e.l - x) < 0.001) ? ENC_L[t] / 1000 : e.l }) : undefined); });
    q('[data-el]').forEach(el => el.addEventListener('change', () => { const v = val(el); if (!(v >= 3 && v <= 60)) { render(host, bridge); return; } encSet(+el.dataset.el, e => e ? Object.assign(e, { l: Math.round(v * 10) / 1000 }) : undefined); }));
    on('[data-ex]', el => { encSet(+el.dataset.ex, () => null); });
    on('[data-a="encRef"]', () => encSet(1, (e, m) => { const a = encAv(m); return e || !a ? undefined : { t: a.t, l: +a.l || 0.15, s: encS(a), c: M.teinte2 ? 2 : 1 }; }));
    // ⑤ : menuiserie choisie (ou toutes), remplacée ou gardée, volet après travaux
    on('[data-fsel]', el => { finSel = el.dataset.fsel === '' ? null : +el.dataset.fsel; render(host, bridge); });
    const finZ = () => V.menus.filter((m, i) => finSel == null || finSel === i);
    on('[data-fmod]', el => { const n = +el.dataset.fmod; finZ().forEach(m => { m.mod = n; }); chg(true); bridge.menuMod && bridge.menuMod(vk); });
    q('[data-fap]').forEach(el => el.addEventListener('change', () => { if (!el.value) return; finZ().forEach(m => { if (!m.appui) return; if (el.value === 'repris') delete m.apAp; else m.apAp = el.value; }); chg(true); }));
    q('[data-fva]').forEach(el => el.addEventListener('change', () => { if (!el.value) return; finZ().forEach(m => { m.volA = el.value; m.volAm = true; }); chg(true); }));
    on('[data-omat]', el => { const [i, v] = el.dataset.omat.split('|'), o = OBJS()[+i]; if (!o) return; o.mat = v; if (o.neuf) { if (v === 'enduit') o.tnt = +o.tnt || (M.teinte2 ? 2 : 1); else delete o.tnt; } chg(true); });
    // teinte 1 / 2 : façade, soubassement, contours de menuiserie, modénatures. Pas encore de teinte 2 : le nuancier s'ouvre d'abord
    const nuancier = (n, fin) => { if (!root.QCAD_TEINTES || !bridge.api) return; const K = n === 2 ? 'teinte2' : 'teinte'; root.QCAD_TEINTES.open({ value: M[K + 'Nom'] || '', four: M[K + 'Four'] || M.teinteFour || 'STO', hex: M[K], api: bridge.api, titre: n === 2 ? 'Teinte secondaire' : 'Teinte de l’enduit',
      onPick: t => { if (!t.hex) return; M[K] = t.hex.toLowerCase(); M[K + 'Nom'] = t.code; M[K + 'Four'] = t.four || ''; M[K + 'Src'] = 'plan'; fin && fin(); chg(true); } }); };
    on('[data-tntp]', el => nuancier(+el.dataset.tntp));
    on('[data-tnt]', el => { const [k, v] = el.dataset.tnt.split('|'), n = +v, VO = G0.vues[k.slice(0, 3) === 'mur' ? k.slice(3) : vk]; if (!VO) return;
      const pose = (c, w) => { const T = Object.assign({}, c.tnt); if (n === 2) T[w] = 2; else delete T[w]; if (Object.keys(T).length) c.tnt = T; else delete c.tnt; };
      const go = () => { if (k.slice(0, 3) === 'mur') pose(VO, 'm'); else if (k === 'sb') { if (VO.iteBas !== 'sol') VO.sbFin = n ? 'd3' : ''; pose(VO, 'sb'); }
        else if (k === 'tour' || k === 'tours') V.menus.forEach((m, i) => { const e = encAp(m); if (e && e.t === 'enduit' && (k === 'tours' || finSel == null || i === finSel)) encPut(m, true, Object.assign({}, e, { c: n }), G0.vues[vk]); });
        else if (k.slice(0, 3) === 'obj') { const o = OBJS()[+k.slice(3)]; if (o) { if (v === 'x') { o.apr = 'cache'; delete o.tnt; } else { delete o.apr; if (n) o.tnt = n; else delete o.tnt; } } } };
      if (n === 2 && !M.teinte2) return nuancier(2, go); go(); chg(true); });
    on('[data-a="objEsc"]', () => { objMode = null; barSt = ''; objP1 = null; objPP = []; render(host, bridge); });
    on('[data-a="fbTer"],[data-a="fbBal"]', el => { const o = OBJS()[+el.dataset.oi]; if (!o) return; const ter = el.dataset.a === 'fbTer', A = Math.max(ter ? 1.2 : 0.9, Math.round(((+o.off || 0) + 0.05) * 100) / 100);
      OBJS().push(Object.assign(objNew(ter ? 'palier' : 'balcon', M, o.face, 0), { face: o.face || 'avant', u: +o.u || 0, L: objLen(o), A, z: +o.z0 || 0, gc: false })); o.off = Math.round((A - 0.05) * 100) / 100; chg(true); });
    on('[data-a="fbSol"]', el => { const o = OBJS()[+el.dataset.oi]; if (o) { o.z0 = 0; chg(true); } });
    on('[data-a="fbOk"]', el => { const o = OBJS()[+el.dataset.oi]; if (o) { o.floatOk = true; chg(true); } });
    q('[data-ov]').forEach(b => b.onclick = () => { objVue = b.dataset.ov; objP1 = null; objPP = []; render(host, bridge); });
    on('[data-a="objMore"]', () => { objOpen.clear(); tourOuv = false; pgSel = null; render(host, bridge); });
    on('[data-a="oskFull"]', () => { pmFull = true; render(host, bridge); });
    on('[data-a="poseAuto"]', () => { const t = objMode, d = poseDoor(t), o = objNew(t, M, vk, 0), L = objLen(o), F = facesOf(boxesOf(M, (G0.vol || {}).annexes), vk), Hs = Math.max(0, +M.Hs || 0), c = d ? d.c : Math.max(...F.map(x => x.u1)) / 2; if (!t) return;
      if (d && MP_D[t] && bridge.objOp && ((G0.baies || {})[vk] || []).some(q => q.i === d.b.i)) { objMode = null; objP1 = null; objPP = []; objGeste = 'move'; bridge.objOp(vk, 0, { t: 'place', type: t, mi: d.b.i }); return; }   // devant la porte : attaché à elle
      o.u = Math.max(0, r05(c - L / 2)); const z = d && !(+d.m.niv > 0) ? Math.round((Hs + (+d.m.all || 0)) * 100) / 100 : 0; objMode = null; objP1 = null; objPP = [];
      if (d && t === 'balcon' && bridge.objOp) { bridge.objOp(vk, 0, { t: 'place', type: t, pts: [[d.b.x + d.b.w / 2, d.b.y + d.b.h]] }); return; }
      if (z > 0.1 && t !== 'balcon') o.z = z;
      if (t === 'escalier') { const l = OBJS().find(p => (p.type === 'palier' || p.type === 'balcon') && (p.face || 'avant') === vk && c > (+p.u || 0) - 0.2 && c < (+p.u || 0) + objLen(p) + 0.2); if (l) { o.z = +l.z || o.z; o.off = Math.max(0.3, +l.A || 1); o.land = OBJS().indexOf(l); } }
      OBJS().push(o); chg(true); });
    q('[data-mv]').forEach(b => b.onclick = () => { maisonVue = b.dataset.mv; render(host, bridge); });
    on('[data-a="objFold"]', el => { const i = +el.closest('[data-oi]').dataset.oi; if (objOpen.has(i)) objOpen.delete(i); else { tourOuv = false; if (TAB) { objOpen.clear(); pgSel = { k: 'obj', i }; objVu = i; } objOpen.add(i); } render(host, bridge); });
    on('[data-a="objDel"]', el => { const i = +el.closest('[data-oi]').dataset.oi, o = OBJS()[i]; if (!o) return; objLastN = OBJS().length - 1;
      if (o.pid) { const V2 = G0.vues[o.face || 'avant'] || {}; (V2.parts || []).forEach(p => { if (p.pid === o.pid) p.t = 'fac'; }); }   // pignon d'une PARTIE de façade : la partie redevient « façade »
      objSplice(OBJS(), i); objGcAsk = null; chg(true); });
    on('[data-a="objRe"]', el => { const i = +el.closest('[data-oi]').dataset.oi, o = OBJS()[i]; if (!o) return; OBJS().splice(i, 1); objMode = o.type; objP1 = null; objKeep = o; render(host, bridge); });
    const oGeo = () => { const B = boxesOf(M, (G0.vol || {}).annexes); return { B, X: objExt(B), E: outlineEdges(B) }; }, r05 = v => Math.round(v * 20) / 20;
    const oPt = (sv, ev, tf) => { const [x0, y1, sc, ox, oy] = (tf || sv.dataset.tf).split(',').map(Number), bb = sv.getBoundingClientRect(), vb = sv.viewBox.baseVal, k = Math.min(bb.width / vb.width, bb.height / vb.height) || 1, px = (ev.clientX - bb.left - (bb.width - vb.width * k) / 2) / k, py = (ev.clientY - bb.top - (bb.height - vb.height * k) / 2) / k; return { x: x0 + (px - ox) / sc, y: y1 - (py - oy) / sc }; };
    // mur le plus proche d'un point (plan, m) -> façade, position le long (u) et écart (o)
    const oNear = (Q, g) => { const { X, E } = g; { let best = null; Object.keys(E).forEach(f => E[f].forEach(e => { const hz = f === 'avant' || f === 'arriere', c = Math.max(e.a0, Math.min(e.a1, hz ? Q.x : Q.y)), d = hz ? Math.hypot(Q.x - c, Q.y - e.at) : Math.hypot(Q.x - e.at, Q.y - c); if (!best || d < best.d) best = { f, c, d, at: e.at }; }));
        const f = best.f, at = best.at, uOf = R => f === 'avant' ? R.x - X.X0 : f === 'arriere' ? X.X1 - R.x : f === 'pignon-g' ? X.Y1 - R.y : R.y - X.Y0, oOf = R => f === 'avant' ? at - R.y : f === 'arriere' ? R.y - at : f === 'pignon-g' ? at - R.x : R.x - at;
        return { f, u: f === 'avant' || f === 'arriere' ? uOf({ x: best.c, y: 0 }) : uOf({ x: 0, y: best.c }), o: oOf(Q), uOf, oOf }; } };
    // escalier défini par son point BAS (Pb) et son point HAUT (Pt) : façade, sens, longueur, position, écart (même logique que les 2 clics)
    const oStair = (o, Pb, Pt, g) => { const top = oNear(Pt, g), f = top.f, u1 = top.uOf(Pb), u2 = top.uOf(Pt), o1 = top.oOf(Pb), o2 = Math.max(0, top.o); o.face = f;
      if (Math.abs(o1 - o2) >= Math.abs(u1 - u2)) { o.dir = 'mur'; o.run = Math.max(0.5, r05(Math.abs(o1 - o2))); o.off = o2 > 0.15 ? r05(o2) : 0; o.u = Math.max(0, r05(u2 - objLen(o) / 2)); }
      else { o.dir = u2 > u1 ? 'droite' : 'gauche'; o.run = Math.max(0.5, r05(Math.abs(u2 - u1))); o.u = Math.max(0, r05(Math.min(u1, u2))); o.off = Math.max(0, r05(o2 - objLen(o) / 2)); }   // le HAUT reste où on l'a posé (sur le palier)
      return o; };
    // un escalier dont le haut arrive sur un palier / balcon -> proposer de relier les garde-corps (une seule fois par escalier)
    const oGcCheck = () => { };   // la question « relier les garde-corps » est calculée sur l'état (gcPending)
    on('[data-a="lkYes"]', () => { const g = lierPaire(OBJS()); if (!g) return; lierEsc(g.s, g.q, OBJS()); const k = OBJS().indexOf(g.q); pgSel = { k: 'obj', i: k }; objOpen.clear(); objOpen.add(k); chg(true); });
    on('[data-a="lkNo"]', () => { const g = lierPaire(OBJS()); if (!g) return; g.s.lkNo = g.q.lkNo = 1; chg(true); });
    on('[data-lka]', el => { const i = +el.dataset.lka, o = OBJS()[i]; if (o && bridge.objOp) bridge.objOp(o.face || 'avant', 0, { t: 'place', type: 'escalier', on: i }); });
    on('[data-lkv]', el => { const k = +el.dataset.lkv; pgSel = { k: 'obj', i: k }; objOpen.clear(); objOpen.add(k); render(host, bridge); });
    on('[data-a="gcYes"]', () => { const g = gcPending(OBJS(), oGeo().B); if (!g) return; g.s.gc = true; g.l.gc = true; if (g.l.gch == null || g.l.gch === '') g.l.gch = 1; g.s.gch = g.l.gch; g.s.gcT = g.l.gcT || 'barreaux'; g.s.gcAsked = true; g.s.z = g.l.z; chg(true); });
    on('[data-a="gcNo"]', () => { const g = gcPending(OBJS(), oGeo().B); if (g) g.s.gcAsked = true; chg(true); });
    q('.pg-osvg').forEach(sv => sv.addEventListener('click', ev => { if (!objMode || objMode === 'barriere') return;
      const P = oPt(sv, ev), g = oGeo(), B = g.B, near = Q => oNear(Q, g);
      if (objMode === 'descente') { const w = near(P), o = Object.assign(objNew('descente', M, w.f, 0), { face: w.f }); o.u = Math.max(0, Math.round((w.u - DP_W / 2) * 100) / 100); OBJS().push(o); objMode = null; chg(true); return; }
      if (ROOF_O[objMode]) { const w = near(P), o = roofDefaults(Object.assign(objNew(objMode, M, w.f, 0), { face: w.f }), M, B); o.u = Math.round((w.u - objLen(o) / 2) * 20) / 20; roofDefaults(o, M, B); OBJS().push(o); objMode = null; chg(true); return; }
      if (objMode === 'balcon' || objMode === 'palier') { const w = near(P), o = Object.assign(objNew(objMode, M, w.f, 0), objKeep && objKeep.type === objMode ? objKeep : {}); o.face = w.f; o.u = Math.max(0, r05(w.u - objLen(o) / 2)); OBJS().push(o); objMode = null; objKeep = null; oGcCheck(); chg(true); return; }
      if (objMode === 'escalier') {
        if (!objP1) { objP1 = P; render(host, bridge); return; }
        const o = Object.assign(objNew('escalier', M, near(P).f, 0), objKeep && objKeep.type === 'escalier' ? objKeep : {});
        // hauteur : celle du palier / balcon où l'escalier arrive (s'il y en a un sous le point du haut)
        const land = OBJS().find(q => (q.type === 'palier' || q.type === 'balcon') && (() => { const r = objRect(q, B); return P.x > r.x - 0.3 && P.x < r.x + r.w + 0.3 && P.y > r.y - 0.3 && P.y < r.y + r.d + 0.3; })()); if (land && !objKeep) o.z = land.z;
        oStair(o, objP1, P, g);
        OBJS().push(o); objMode = null; objP1 = null; objKeep = null; oGcCheck(); chg(true); }
    }));
    // GLISSER un objet sur le croquis : balcon / palier / escalier entier (change de façade s'il passe sur un autre mur) ; escalier : poignée BAS (verte) ou HAUT (rouge)
    q('.pg-osvg').forEach(sv => { let dr = null;
      sv.addEventListener('pointerdown', ev => { if (objMode) return; const hd = ev.target.closest('[data-oh]'), gk = ev.target.closest('.pg-oskit'); if (!hd && !gk) return;
        const i = +(hd || gk).dataset.oi, o = OBJS()[i]; if (!o || o.type === 'pierre' || o.type === 'lib') return; ev.preventDefault(); try { sv.setPointerCapture(ev.pointerId); } catch (e) { }
        if (TAB && !hd && (objGeste === 'etir' || !pgSel || pgSel.k !== 'obj' || pgSel.i !== i)) { pgSel = { k: 'obj', i }; objOpen.clear(); objOpen.add(i); objVu = i; render(host, bridge); return; }   // tablette : toucher = choisir ; ensuite seulement il se glisse
        const g = oGeo(), R0 = objRect(o, g.B); dr = { i, h: hd ? hd.dataset.oh : null, tf: sv.dataset.tf, P0: oPt(sv, ev), o0: JSON.parse(JSON.stringify(o)), g, en: o.type === 'escalier' ? objStairEnds(o, g.B) : null, c0: [R0.x + R0.w / 2, R0.y + R0.d / 2], moved: false }; });
      sv.addEventListener('pointermove', ev => { if (!dr) return; const P = oPt(sv, ev, dr.tf), d = [P.x - dr.P0.x, P.y - dr.P0.y], sc = +dr.tf.split(',')[2];
        if (!dr.moved && Math.hypot(d[0], d[1]) * sc < 3) return; dr.moved = true; const o = OBJS()[dr.i]; if (!o) return; Object.keys(o).forEach(k => delete o[k]); Object.assign(o, JSON.parse(JSON.stringify(dr.o0)));
        if (o.type === 'escalier') { const b = dr.en.bot, t = dr.en.top, mb = dr.h !== 't', mt = dr.h !== 'b'; oStair(o, { x: b[0] + (mb ? d[0] : 0), y: b[1] + (mb ? d[1] : 0) }, { x: t[0] + (mt ? d[0] : 0), y: t[1] + (mt ? d[1] : 0) }, dr.g); }
        else if (dr.h) { const f = o.face || 'avant', AX = { avant: [1, 0], arriere: [-1, 0], 'pignon-g': [0, -1], 'pignon-d': [0, 1] }[f], NO = { avant: [0, -1], arriere: [0, 1], 'pignon-g': [-1, 0], 'pignon-d': [1, 0] }[f], du = d[0] * AX[0] + d[1] * AX[1], dn = d[0] * NO[0] + d[1] * NO[1], u = +o.u || 0, L = objLen(o);
          if (dr.h === 'a') o.A = Math.max(0.2, r05((+o.A || 1) + (o.type === 'renf' ? -dn : dn))); else if (dr.h === 'r') o.L = Math.max(0.3, r05(L + du)); else { const nu = Math.max(0, Math.min(u + L - 0.3, u - (r05(L - du) - L))); o.L = Math.round((L - (nu - u)) * 1000) / 1000; o.u = Math.round(nu * 1000) / 1000; } }
        else { const w = oNear({ x: dr.c0[0] + d[0], y: dr.c0[1] + d[1] }, dr.g); o.face = w.f; o.u = Math.max(0, r05(w.u - objLen(o) / 2)); }
        objFreeze = dr.tf; const t = document.createElement('div'); t.innerHTML = objSec(); objFreeze = null; const ns = t.querySelector('.pg-osvg'); if (ns) sv.innerHTML = ns.innerHTML;
        const FN = { avant: 'face avant', arriere: 'face arrière', 'pignon-g': 'pignon gauche', 'pignon-d': 'pignon droit' }, nt = sv.closest('.pg-c-obj') && sv.closest('.pg-c-obj').querySelector('.pg-note');
        if (nt) nt.textContent = OBJ_K[o.type] + ' ' + (dr.i + 1) + ' → ' + FN[o.face] + ' · ' + (Math.round((+o.u || 0) * 100) / 100).toFixed(2).replace('.', ',') + ' m du bord gauche' + (o.type === 'escalier' ? ' · ' + (o.dir === 'mur' ? 'monte vers le mur' : 'monte vers la ' + o.dir) + ', longueur ' + String(o.run).replace('.', ',') + ' m' : ''); });
      const end = () => { if (!dr) return; const D = dr; dr = null; if (!D.moved) return; const o = OBJS()[D.i];
        if (o && o.type === 'escalier' && D.h !== 'b') { const l = objLanding(o, OBJS(), D.g.B); if (l && D.h === 't') o.z = l.z; }   // haut posé sur un palier / balcon : l'escalier monte à sa hauteur
        if (o && o.mp) { if (o.face !== D.o0.face) delete o.mp; else o.mp.rl = 1; }   // posé devant une menuiserie : ses débords sont relus (changé de mur : il se détache)
        oGcCheck(); chg(true); };
      sv.addEventListener('pointerup', end); sv.addEventListener('pointercancel', end); });
    q('[data-of]').forEach(el => { const i = +el.closest('[data-oi]').dataset.oi, k = el.dataset.of; const upd = () => { const o = OBJS()[i]; if (!o) return;
      if (el.type === 'checkbox') o[k] = el.checked; else if (el.tagName === 'SELECT') o[k] = el.value; else o[k] = el.value === '' ? '' : +el.value;
      if (o.mp) { if (k === 'face') delete o.mp; else if (/^(u|L|z|z0|h)$/.test(k)) o.mp.rl = 1; }   // cote changée à la main : débords relus, ou détaché de la menuiserie
      if (k === 'lb' && o.lb > 0) { if (o.sens === 'v') o.L = o.lb; else if (o.sens === 'h') o.h = o.lb; }
      stairsFollow(OBJS()); barsFollow(OBJS());   // escaliers et barrières accrochés : suivent leur palier / balcon
      if (o.type === 'pierre' && k === 'motif') { delete o.sens; const F = facesOf(boxesOf(M, (G0.vol || {}).annexes), o.face), Wf = Math.max(...F.map(x => x.u1)), Hs = Math.max(0, +M.Hs || 0), Ht = Hs + heOf(M, o.face);
        if (o.motif === 'soub') Object.assign(o, { u: 0, L: Math.round(Wf * 100) / 100, z0: 0, h: Hs > 0.1 ? Hs : 0.6 }); else if (o.motif === 'chg') Object.assign(o, { u: 0, L: 0.4, z0: 0, h: Ht }); else if (o.motif === 'chd') Object.assign(o, { u: Math.round((Wf - 0.4) * 100) / 100, L: 0.4, z0: 0, h: Ht }); else if (o.motif === 'bandeau') Object.assign(o, bandeauAt(M, Wf, o.face)); else if (o.motif === 'genoise' || o.motif === 'corniche' || o.motif === 'colomb') Object.assign(o, facadeElt(M, o.motif, Wf)); }
      if (o.type === 'lucarne' && k === 'forme') lucForme(o);
      if (o.type === 'pierre' && k === 'rangs') { const n = Math.max(1, Math.min(4, +o.rangs || 2)), top = (+o.z0 || 0) + (+o.h || 0); o.rangs = n; o.h = Math.round(0.12 * n * 100) / 100; o.z0 = Math.round((top - o.h) * 100) / 100; }   // génoise : le haut reste sous l'égout
      chg(el.type === 'checkbox' || el.tagName === 'SELECT'); };
      el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'change', upd); });
    on('[data-lset]', el => { const [i, k, v] = el.dataset.lset.split('|'), o = OBJS()[+i]; if (!o) return; if (k === 'forme') { if (o.forme === v) return; o.forme = v; lucForme(o); } else if (o.type !== 'lucarne') o[k] = v; else { if (o.nf == null || o.nf === '') o.nf = 1; o[k] = k === 'nf' ? +v : v; } chg(true); });
    on('[data-a="pacPhoto"]', () => bridge.pacPhoto && bridge.pacPhoto(vk));
    q('[data-okc]').forEach(el => el.addEventListener('change', () => { const i = +el.closest('[data-o]').dataset.o, o = (V.objs || [])[i], v = val(el), k = el.dataset.okc; if (!o) return; if (k !== 'all' && !(v >= 10 && v <= 300)) { el.value = cm1(o[k] == null ? 0.35 : +o[k]); return; }
      o[k] = Math.round((v || 0) * 10) / 1000; if (k === 'all') o.poseM = 1; else if (bridge.pacTaille && o.rep) bridge.pacTaille(vk, (V.objs || []).filter(x => x.type === 'pac').indexOf(o), o); chg(true); }));
    on('[data-okp]', el => { const o = (V.objs || [])[+el.closest('[data-o]').dataset.o]; if (!o) return; o.pose = el.dataset.okp; o.poseM = 1; o.all = o.pose === 'sol' ? 0.1 : o.pose === 'pieds' ? 0.4 : Math.max(1.2, +o.all || 0); chg(true); });
    on('[data-a="delo"]', el => { const i = +el.closest('[data-o]').dataset.o; (V.objs || []).splice(i, 1); chg(true); });
    q('[data-ok]').forEach(el => { const o = (V.objs || [])[+el.closest('[data-o]').dataset.o], k = el.dataset.ok; const upd = () => { if (!o) return;
      if (k === 'obj') { o.obj = el.value; chg(true); return; }
      if (k === 'pose') { o.pose = el.value; o.all = el.value === 'sol' ? 0.1 : el.value === 'pieds' ? 0.4 : Math.max(1.2, +o.all || 0); chg(true); return; }   // hauteur du bas proposée selon la pose (modifiable)
      o[k] = (k === 'x' || k === 'd') && el.value === '' ? (k === 'x' ? '' : null) : (val(el) || 0); chg(false); }; el.addEventListener('change', upd); });
    on('[data-a="delm"]', el => { V.menus.splice(+el.closest('[data-i]').dataset.i, 1); chg(true); });
    on('[data-a="addet"]', () => { ET.push(2.8); const L1 = HL[HL.length - 1] + 2.8; PG_VIEWS.forEach(([k]) => G0.vues[k].menus.forEach(m => { if (m.type === 'fenetre' && m.allLibre && (+m.all || 0) + (+m.h || 0) > HL[HL.length - 1] + 1.2) { m.niv = ET.length; delete m.allLibre; } })); chg(true); });
    on('[data-a="delet"]', el => { const k = +el.dataset.k; ET.splice(k, 1); PG_VIEWS.forEach(([v]) => G0.vues[v].menus.forEach(m => { if (+m.niv > k) m.niv = +m.niv - 1; })); chg(true); });
    q('[data-et]').forEach(el => { const k = +el.dataset.et; el.addEventListener('input', () => { ET[k] = val(el) || 0; chg(false); }); el.addEventListener('change', () => { ET[k] = val(el) || 0; chg(true); }); });
    on('[data-a="realign"]', el => { const m = V.menus[+el.closest('[data-i]').dataset.i]; if (m) delete m.allLibre; chg(true); });
    on('[data-a="adde"]', () => { V.ext.push({ kind: 'cote', type: 'garage', cote: 'd', x: 0, w: 3, he: 2.5, hh: 3.2, toit: 'tuiles', forme: 'pignon' }); chg(true); });
    on('[data-a="dele"]', el => { V.ext.splice(+el.closest('[data-e]').dataset.e, 1); chg(true); });
    const val = el => parseFloat(String(el.value).replace(',', '.'));
    const skUpd = () => { const w = host.querySelector('.pg-skw'); if (w && !G0.pm) { w.innerHTML = sketch(M, A, SIDES, G0.vol.poly); bindSk(); } };
    q('[data-h1]').forEach(el => { const upd = re => { const v = {}; q('[data-h1]').forEach(e2 => { v[e2.dataset.h1] = val(e2) || 0; }); const [a, b] = Object.keys(v); if (!b) return;
      M.He = Math.min(v[a], v[b]); M.Hf = Math.max(v[a], v[b]); if (Math.abs(v[a] - v[b]) > 0.001) M.bas1 = v[a] < v[b] ? a : b; chg(re); };
      el.addEventListener('input', () => upd(false)); el.addEventListener('change', () => upd(true)); });
    // TABLETTE : gouttières et faîtage mesurés du sol. La même hauteur est corrigée sur la photo de la façade (fiche QLYGO), pour ne jamais avoir deux nombres.
    const gutPose = f => { const g0 = gutGet(M); f(); solSuit(G0); const g1 = gutGet(M), S = gutF(M); if (bridge.hauteur && egToit(M) || bridge.hauteur && M.toit !== '1pan') [['a', S[0]], ['b', S[1]], ['hf', '']].forEach(([k, vk]) => { if (Math.abs(g1[k] - g0[k]) > 0.004) bridge.hauteur(vk, g0[k], g1[k]); }); chg(true); if (egToit(M) && Math.abs(g1.a - g1.b) > 0.009 && Math.abs(g0.a - g0.b) < 0.01) setTimeout(() => { const z = host.querySelector('.pg-gutq'); if (z) z.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 700); };
    q('[data-gut]').forEach(el => el.addEventListener('change', () => { const k = el.dataset.gut, v = val(el), g = gutGet(M); if (!(v >= 1) || v > 30 || Math.abs(v - g[k]) < 0.004) { el.value = g[k]; return; }
      gutPose(() => { const g2 = Object.assign({}, g, { [k]: Math.round(v * 100) / 100 }), mn = Math.max(g2.a, g2.b) + (M.toit === 'plat' ? 0 : 0.3); if (M.toit === 'plat') g2.hf = Math.max(g2.a, g2.b); else if (g2.hf < mn) g2.hf = Math.round((k === 'hf' ? mn : mn + Math.max(0.7, g.hf - Math.max(g.a, g.b)) - 0.3) * 100) / 100; gutSet(M, g2); }); }));
    on('[data-eg]', el => { if ((M.egM || 'sol') === el.dataset.eg) return; const g = gutGet(M); M.egM = el.dataset.eg; gutSet(M, g); solSuit(G0); chg(true); });
    q('[data-ss]').forEach(el => { const upd = () => { const S = M.ss || (M.ss = { on: false, h: 2.5, f: { avant: true } }); if (el.dataset.ss === 'on') { S.on = el.checked; if (S.on && !(+S.h > 0)) S.h = 2.5; if (!S.f) S.f = { avant: true }; chg(true); return; } S.h = val(el) || 0; chg(false); }; el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', upd); if (el.type !== 'checkbox') el.addEventListener('change', () => chg(true)); });
    q('[data-ssf]').forEach(el => el.addEventListener('change', () => { const S = M.ss; if (!S) return; S.f = S.f || {}; S.f[el.dataset.ssf] = el.checked; chg(true); }));
    q('[data-ssp]').forEach(el => el.addEventListener('change', () => { const S = M.ss; if (!S) return; const [k, f] = el.dataset.ssp.split('|'), P = S.p = S.p || {}, o = P[k] = P[k] || {}, t = String(el.value).trim(); if (f === 'ref') o.ref = t; else o[f] = t === '' ? null : o.ref === 'c' && f === 'x' ? (val(el) || 0) : Math.max(0, val(el) || 0); chg(true); }));
    on('[data-mtype]', el => { const t = MTYPES[+el.dataset.mtype]; if (!t) return; mtApply(G0, +el.dataset.mtype); chg(true); const d = host.ownerDocument.createElement('div'); d.className = 'pg-toast'; d.textContent = '✅ Style « ' + t[0] + ' » prêt — les plans sont à jour'; host.appendChild(d); setTimeout(() => d.remove(), 2600); });
    q('.pg-ctld').forEach(el => el.addEventListener('toggle', () => { CTL_OPEN = el.open; }));
    on('[data-a="formeOn"]', () => bridge.forme && bridge.forme(true)); on('[data-a="formeOff"]', () => bridge.forme && bridge.forme(false));
    on('[data-a="mtLater"]', () => { G0.mtypeSeen = 1; chg(true); });
    on('[data-a="mtChange"]', () => { G0.mtypeSeen = 0; MT_FAM_CUR = null; chg(true); });
    on('[data-a="chemPig"]', el => { const o = OBJS()[+el.closest('[data-oi]').dataset.oi]; if (!o) return; chemPig(o, M, boxesOf(M, (G0.vol || {}).annexes), el.dataset.sd); chg(true); });
    on('[data-a="riveMac"]', el => { if (M.rive === 'mac') { delete M.rive; } else { M.rive = 'mac'; M.Ds = Object.assign({}, M.Ds || {}, { 'pignon-g': 0, 'pignon-d': 0 }); } chg(true); });
    on('[data-mtfam]', el => { MT_FAM_CUR = el.dataset.mtfam; render(host, bridge); });
    q('[data-mk]').forEach(el => { if ((el.dataset.mk === 'L' || el.dataset.mk === 'P') && G0.pm && G0.pm.ok) {   // la cote vient du plan masse : c'est lui qui change, et tout suit
        el.addEventListener('change', () => { const k = el.dataset.mk, v = val(el), v0 = maisonDim(G0, k); if (!(v > 0.5) || Math.abs(v - v0) < 0.005) { el.value = v0; return; }
          if (pmDim(G0, k, v)) { chg(true); suivre(); return; }
          if (v0 !== +M[k] || G0.vol.mes) { el.value = v0; const d = host.ownerDocument.createElement('div'); d.className = 'pg-toast'; d.textContent = 'Cette longueur se change à l’étape ① Plan masse'; host.appendChild(d); setTimeout(() => d.remove(), 2600); return; }
          M[k] = Math.round(v * 100) / 100; G0.vol.manual = true; chg(true); }); return; }
      if (TAB && el.dataset.mk === 'Hs' && M.toit !== '1pan') { el.addEventListener('change', () => {   // les hauteurs sont prises du sol : un soubassement plus haut ne grandit pas la maison
          const v = Math.max(0, val(el) || 0), d = Math.round((v - (+M.Hs || 0)) * 100) / 100, F = G0.forme, r = x => Math.round((+x - d) * 100) / 100, hh = M.He + '|' + M.Hf; if (!d) return; if (r(M.He) < 1.5) { el.value = +M.Hs || 0; return; }
          if (F && F.mes && F.hs != null && F.hh === hh) { M.Hs = v; chg(true); return; }   // forme lue sur les photos : pgHsMes s'en occupe
          M.Hs = v; M.He = r(M.He); M.Hf = r(M.Hf); if (M.he2) M.he2 = r(M.he2); if (M.hsF) Object.keys(M.hsF).forEach(f => { if (M.hsF[f] !== '' && M.hsF[f] != null) M.hsF[f] = Math.max(0, Math.round((+M.hsF[f] + d) * 100) / 100); }); solSuit(G0); chg(true); }); return; }
      const upd = () => { const k = el.dataset.mk; if (TAB && k === 'D' && M.Ds && !M.DsM && Math.abs((val(el) || 0) - (+M.D || 0)) > 0.004) { if (M.rive === 'mac') M.Ds = { 'pignon-g': 0, 'pignon-d': 0 }; else delete M.Ds; }   // une valeur = partout ; seules les façades réglées à la main une par une gardent la leur
        M[k] = k === 'toit' || k === 'faitage' || k === 'couv' ? el.value : (val(el) || 0); if (k === 'T') M.Tm = true; if ((k === 'toit' || k === 'faitage') && M.toit === '1pan') apply1pan(M); if (k === 'L' || k === 'P') { A.forEach(a => { if (a.attach === 'd') a.x = Math.round((+M.L || 0) * 100) / 100; else if (a.attach === 'ar') a.y = Math.round((+M.P || 0) * 100) / 100; }); skUpd(); } chg(k === 'toit' || k === 'faitage'); }; el.addEventListener('input', upd); el.addEventListener('change', () => { upd(); const k = el.dataset.mk; if (k === 'L' || k === 'P' || k === 'd3' || k === 'ite' || k === 'hm' || (TAB && k === 'D')) chg(true); }); });
    q('[data-ite]').forEach(el => el.addEventListener('change', () => { V.ite = el.checked; chg(true); }));
    const matVu = () => { if (curStep === 'maison') maisonVue = 'facade'; chg(true); };   // le plan à côté passe sur la façade (avant travaux) : on voit ce qu'on choisit
    q('[data-vm]').forEach(el => el.addEventListener('change', () => { const VO = G0.vues[vk]; if (!VO) return; VO.mat = Object.assign({}, VO.mat || {}, { [el.dataset.vm]: el.value }); if (el.dataset.vm === 't') delete VO.mat.col; matVu(); }));
    q('[data-vr]').forEach(el => el.addEventListener('change', () => { const VO = G0.vues[vk]; if (!VO) return; if (el.dataset.vr === 't' && !el.value) delete VO.matR; else { VO.matR = Object.assign({}, VO.matR || {}, { [el.dataset.vr]: el.value }); if (el.dataset.vr === 't') delete VO.matR.col; } delete VO.matRTpl; matVu(); }));
    q('[data-venc]').forEach(el => el.addEventListener('change', () => { const VO = G0.vues[vk]; if (!VO) return; if (el.value) VO.enc = el.value; else delete VO.enc; delete VO.encTpl; matVu(); }));
    on('[data-vmt]', el => { const VO = G0.vues[vk]; if (!VO || ((VO.mat || {}).t || 'enduit') === el.dataset.vmt) return; VO.mat = { t: el.dataset.vmt, col: ((MAT_COLS[el.dataset.vmt] || [])[0] || [])[0] }; matVu(); });
    on('[data-vmc]', el => { const VO = G0.vues[vk]; if (!VO) return; VO.mat = { t: (VO.mat || {}).t || 'enduit', col: el.dataset.vmc }; matVu(); });
    on('[data-vrt]', el => { const VO = G0.vues[vk], v = el.dataset.vrt; if (!VO || ((VO.matR || {}).t || '') === v) return; if (!v) delete VO.matR; else VO.matR = { t: v, col: ((MAT_COLS[v] || [])[0] || [])[0] }; delete VO.matRTpl; matVu(); });
    on('[data-vrc]', el => { const VO = G0.vues[vk]; if (!VO || !VO.matR) return; VO.matR = { t: VO.matR.t, col: el.dataset.vrc }; delete VO.matRTpl; matVu(); });
    on('[data-a="matTout"]', () => { const S = G0.vues[vk]; if (!S) return; const cp = o => JSON.parse(JSON.stringify(o)); PG_VIEWS.forEach(([f]) => { const VO = G0.vues[f]; if (!VO || f === vk) return; if (S.mat) VO.mat = cp(S.mat); else delete VO.mat; if (S.matR) VO.matR = cp(S.matR); else delete VO.matR; delete VO.matRTpl; }); matVu(); });
    on('[data-a="matPre"]', el => { const VO = G0.vues[vk]; if (!VO) return; VO.mat = { t: el.dataset.mt, col: el.dataset.mc }; matVu(); });
    q('[data-vih]').forEach(el => el.addEventListener('change', () => { const VO = G0.vues[vk]; if (!VO) return; const v = parseFloat(String(el.value).replace(',', '.')); if (v > 0) VO.iteHaut = Math.round(v * 100) / 100; else delete VO.iteHaut; chg(true); }));
    q('[data-vb]').forEach(el => el.addEventListener('change', () => { const VO = G0.vues[vk]; if (!VO) return; if (el.value) VO[el.dataset.vb] = el.value; else delete VO[el.dataset.vb]; chg(true); }));
    q('[data-fin]').forEach(el => el.addEventListener('change', () => { const key = el.dataset.fin; V.fin = V.fin || {}; V.fin[key] = el.value; { const m = /^a(\d+)$/.exec(key), a = m && A[+m[1]]; if (a && el.value === 'ite' && a.ite === false) { PG_VIEWS.forEach(([k2]) => { const W = G0.vues[k2]; if (W && k2 !== vk) { W.fin = W.fin || {}; if (!W.fin[key]) W.fin[key] = 'non'; } }); a.ite = true; } }   // isolé sur cette façade seulement
      V.finRep = (V.finRep || []).filter(k2 => k2 !== key); chg(true); }));
    q('[data-m]').forEach(el => { const i = +el.closest('[data-i]').dataset.i, k = el.dataset.m; const upd = () => { const m = V.menus[i]; if (k === 'type') { const de = m.type, D0 = FAC_MDEF[de] || {}, D1 = FAC_MDEF[el.value] || {}, ped = t => t !== 'fenetre' && t !== 'oeil'; m.type = el.value; if (TAB) mType(m, de, D0, D1, ped, M); else Object.assign(m, D1); if (m.type === 'oeil') { m.vol = 'vierge'; m.volA = ''; m.vt = ''; } chg(true); return; } else if (k === 'niv') { m.niv = el.value === 'sb' ? 'sb' : (+el.value || 0); if (m.niv === 'sb') { m.allLibre = false; if (m.type !== 'fenetre') m.all = 0; } else if (m.niv < 0) { m.allLibre = false; if (m.type === 'fenetre') m.all = Math.max(0, Math.round(((+SSM.h || 2.5) - 0.3 - (+m.h || 0)) * 100) / 100); } chg(true); return; } else if (k === 'vol' || k === 'volA' || k === 'appui' || k === 'apAp') { m[k] = el.value; if (k === 'appui') { chg(true); return; } } else if (/^ap(Ep|Dl|Sa)$/.test(k)) m[k] = el.value === '' ? '' : Math.max(0, val(el) || 0); else if (k === 'vt') m.vt = el.value === '' ? '' : +el.value; else if (k === 'x') m.x = el.value === '' ? '' : val(el); else { m[k] = val(el) || 0; if (((k === 'all' && m.type === 'fenetre') || (k === 'h' && (m.type === 'pf' || m.type === 'porte'))) && !m.allLibre && el.matches(':focus')) { m.allLibre = true; chg(false); return; } } chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    on('[data-a="apx"]', b => { const kk = vk + '|' + b.closest('[data-i]').dataset.i; if (apOpen.has(kk)) apOpen.delete(kk); else apOpen.add(kk); render(host, bridge); });
    q('[data-x]').forEach(el => { const i = +el.closest('[data-e]').dataset.e, k = el.dataset.x; const upd = () => { const x = V.ext[i]; if (k === 'kind') { const [kd, t] = el.value.split(':'); x.kind = kd; if (kd === 'aile') { x.forme = t; if (!(x.hh > x.he)) x.hh = x.he + 2; } else x.type = t; chg(true); return; } x[k] = (k === 'cote' || k === 'toit') ? el.value : (val(el) || 0); chg(false); }; el.addEventListener('input', upd); el.addEventListener('change', upd); });
    const shb = (i, v) => q('.pg-shb[data-mi="' + i + '"]').forEach(b => b.classList.toggle('on', v));
    q('.pg-mc').forEach(c => { c.addEventListener('mouseenter', ev => { showPreview(bridge, c, V.menus[+c.dataset.i], ev.clientX); bridge.hl && bridge.hl(vk, +c.dataset.i); shb(c.dataset.i, true); }); c.addEventListener('mouseleave', () => { hidePreview(); bridge.hl && bridge.hl(null); shb(c.dataset.i, false); }); });
    q('input,select').forEach(el => el.addEventListener('keydown', e => e.stopPropagation()));
    refreshNotes(host, bridge);
    if (bridge.tablet && bridge.tablet() && TB_DEFS[curStep]) tbWizard(host, bridge, G0, curStep);
    if (bridge.tablet && bridge.tablet()) { tbSecTabs(host); tbChrome(host); if (document.documentElement.classList.contains('qt-hote')) tbMots(host); const fw = host.querySelector('.pm-svgw'); if (fw && pmFull) fw.classList.add('pm-fullw'); fullSync(host); fitSel(host);
      if (objVu >= 0) { const c = host.querySelector('.pg-ocard[data-oi="' + objVu + '"]'); objVu = -1; if (c) { c.classList.add('pg-sel'); const sl = c.closest('.pg-sl'); if (sl) sl.scrollTop = 0; } } }
  }
  // TABLETTE : une liste dont le texte affiché ne tient pas dans sa case prend toute la largeur (classe .tb-lg) ; refait à chaque dessin et quand on tourne la tablette
  let fitCv = null;
  function fitSel(host) {
    // ⑤ équipements posés (pompe à chaleur…) : une carte par équipement, chaque case avec son libellé (le tableau du PC est trop large pour une colonne)
    host.querySelectorAll('table.pg-objs').forEach(tb => { const T = [...tb.querySelectorAll('thead th')].map(th => th.textContent.trim()); tb.querySelectorAll('tbody > tr').forEach(tr => [...tr.children].forEach((c, n) => { if (n && T[n]) c.dataset.l = T[n]; })); });
    const doc = host.ownerDocument, w = doc.defaultView; fitCv = fitCv || doc.createElement('canvas').getContext('2d');
    if (!host.__fitSel) { host.__fitSel = 1; let t = 0; w.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if (host.isConnected) fitSel(host); }, 120); }); host.addEventListener('change', e => { if (e.target.tagName === 'SELECT') setTimeout(() => { if (host.isConnected) fitSel(host); }, 0); }); host.addEventListener('click', e => { if (e.target.closest && e.target.closest('.tb-tnav,.pg-card,summary')) setTimeout(() => { if (host.isConnected) fitSel(host); }, 0); }); }
    const L = [...host.querySelectorAll('.pg-cg>label>select,.pg-f>div>select')].map(s => ({ s, b: s.closest('label') || s.parentElement.parentElement }));
    L.forEach(x => x.b.classList.remove('tb-lg'));
    L.map(x => { const r = x.s.clientWidth; if (!r) return 0; const c = w.getComputedStyle(x.s), o = x.s.selectedOptions[0]; fitCv.font = c.fontWeight + ' ' + c.fontSize + ' ' + c.fontFamily;
      return fitCv.measureText(o ? o.textContent.trim() : '').width + parseFloat(c.paddingLeft) + parseFloat(c.paddingRight) + 26 > r; }).forEach((k, i) => { if (k) L[i].b.classList.add('tb-lg'); }); }
  // ===== TABLETTE : ① Plan masse en FORMULAIRE PAR ÉTAPES — cartes repliables à gauche, le plan toujours visible à droite.
  //   « Valider » une étape la replie et la fait remonter en haut (titre + résumé) ; la toucher la rouvre. Toucher un trait du plan = ouvre ses cotes.
  const TBW = new WeakMap(); let tbLastSel = -1;   // état des cartes PAR plan (G0) et par étape
  const TB_DEFS = {
    masse: [['traits', '📏 Cotes, façades et finitions', ['.pm-how', '.pm-warn', '.pm-tab', '.pm-zones', '.pm-btns:has([data-a="pmProp"])']],
      ['eps', '🧱 Épaisseurs ITE / enduit', ['.pm-eps']], ['voi', '🛣 Voirie (rue)', ['.pm-voi']], ['pos', '📍 Position de la maison', ['.pm-pos']], ['ok', '✔ Récapitulatif et validation', null]],
    maison: [['style', '🏡 Style de la maison', ['.pg-mtwel', '.pg-mtok', '.pg-mtype']], ['dims', '📏 Dimensions et hauteurs', ['.pg-forme', '.tbm-dims', '.tbm-hts']], ['ss', '🏚 Sous-sol', ['.pg-ss']],
      ['toit', '🏠 Toiture', ['.tbm-toit']], ['ann', '➕ Garage, extension, véranda, carport…', ['.pg-addann']], ['parts', '🧩 Parties de la façade', ['.pg-c-parts']], ['mat', '🎨 Matériaux des murs, avant travaux', ['.pg-c-mat']],
      ['ext', '🏚 Bâtiment du voisin', ['.pg-c-ext']], ['ok', '✔ Fin de l’étape', null]],
    menu: [['lignes', '📏 Lignes des niveaux (RDC, étages, soubassement)', ['.pg-hm', '.pg-ets']], ['list', '🪟 Menuiseries de la façade', ['table.pg-tab', '.pg-addrow']], ['ok', '✔ Façade terminée', null]] };
  const TB_FAC = { parts: 1, mat: 1, ext: 1 };
  const TB_TABS = { masse: { traits: 'Cotes', eps: 'Épaisseurs', voi: 'Voirie', pos: 'Position', ok: 'Validation' },
    maison: { style: 'Style', dims: 'Dimensions', ss: 'Sous-sol', toit: 'Toiture', ann: 'Annexes', parts: 'Parties', mat: 'Matériaux', ext: 'Voisin', ok: 'Fin' },
    menu: { lignes: 'Niveaux', list: 'Menuiseries', ok: 'Terminé' } };   // étapes en ONGLETS sur tablette (une seule affichée)   // ces étapes se règlent façade par façade : le plan de droite passe sur la façade (DP4)
  function tbWizard(host, bridge, G0, step) {
    const DEF = TB_DEFS[step], pm = G0.pm, M = G0.maison || {}, f2 = v => String(Math.round((+v || 0) * 100) / 100).replace('.', ',');
    let side, items;
    if (step === 'masse') { side = host.querySelector('.pm-side'); if (!side || !pm) return; items = [...side.children]; }
    else if (step === 'menu') { side = host.querySelector('.pg-c-menu'); if (!side) return; items = [...side.children].filter(c => c.tagName !== 'H3');
      const tb = side.querySelector(':scope > table.pg-tab'); if (tb) { tb.classList.add('tbm-list'); const L = [...tb.querySelectorAll('thead th')].map(th => th.textContent.replace(/\s*\(m\)\s*$/, ' (m)').trim());
        tb.querySelectorAll('tbody > tr').forEach(tr => { const td = [...tr.children]; if (td.length === L.length) td.forEach((c, n) => { if (L[n] && n) c.dataset.l = L[n]; }); }); } }
    else { const sc = host.querySelector('.pg-scroll'), top = sc && sc.querySelector(':scope > .pg-top'), sm = top && top.querySelector('.pg-c-maison'), sv = top && top.querySelector('.pg-c-masse'); if (!sm || !sv) return;
      const cols = sm.querySelector('.pg-cols'), TAG = { Dimensions: 'tbm-dims', Hauteurs: 'tbm-hts', Toiture: 'tbm-toit' };
      if (cols) [...cols.children].forEach(c => { const h = c.querySelector(':scope > h4'), t = h && TAG[h.textContent.trim().split(/\s/)[0]]; if (t) c.classList.add(t); });
      items = [...sc.children].filter(c => c !== top).concat([...sm.children].filter(c => c.tagName !== 'H3' && c !== cols), cols ? [...cols.children] : []);
      const grid = document.createElement('div'); grid.className = 'tb-grid'; side = document.createElement('div'); side.className = 'tb-side'; grid.append(side, sv); sc.innerHTML = ''; sc.appendChild(grid); }
    let WW = TBW.get(G0); if (!WW) TBW.set(G0, WW = {}); const wk = step === 'menu' ? 'menu|' + curView : step, W = WW[wk] || (WW[wk] = { done: {}, open: undefined });
    if (step === 'menu' && !W.done.lignes && Object.keys(WW).some(k => k.indexOf('menu|') === 0 && (WW[k].done || {}).lignes)) W.done.lignes = true;   // les niveaux sont communs à la maison : validés une fois, les autres façades s'ouvrent sur leurs menuiseries
    const firstTodo = () => (DEF.find(([k]) => !W.done[k]) || DEF[DEF.length - 1])[0];
    const goOpen = k => { W.open = k; if (step === 'maison' && TB_FAC[k]) maisonVue = 'facade'; if (step === 'maison' && k && k !== 'style' && !G0.mtypeSeen) G0.mtypeSeen = 1; render(host, bridge); };   // un autre onglet que Style = « plus tard »
    let SUM; const mkSum = () => {
    if (step === 'masse') { const E = pm.edges || [];
      if (pm.ok && !pm.dirty) DEF.forEach(([k]) => { if (k !== 'ok') W.done[k] = true; });   // plan masse déjà validé : tout est replié en haut
      const nC = E.filter(e => e.cote > 0).length, nF = E.filter(e => e.fac).length, RD = (pm.voirie || []).length;
      SUM = { traits: nC + '/' + E.length + ' cotes · ' + nF + '/' + E.length + ' façades', eps: 'ITE ' + f2((+M.ite || 0) * 100) + ' cm · D3 ' + f2((+M.d3 || 0) * 100) + ' cm',
        voi: RD ? RD + ' trait(s) sur rue' : 'pas encore indiquée', pos: pm.adj ? 'ajustée' : 'celle du cadastre', ok: pm.ok ? (pm.dirty ? 'à mettre à jour' : 'validé ✓') : 'à valider' };
    } else if (step === 'menu') { const V = (G0.vues || {})[curView] || {}, ms = V.menus || [], ET = M.etages || [], nx = PG_VIEWS[PG_VIEWS.findIndex(x => x[0] === curView) + 1];
      SUM = { list: ms.length ? ms.length + ' menuiserie(s)' : 'aucune pour l’instant', lignes: (+M.hm > 0 ? 'RDC ' + f2(M.hm) + ' m' : 'pas de ligne') + (ET.length ? ' · ' + ET.length + ' étage(s)' : ''), ok: nx ? 'puis ' + nx[1] : 'puis ④ Objets' };
    } else { const mt = M.mtype != null && MTYPES[M.mtype] ? MTYPES[M.mtype][0] : '';
      const AN = (G0.vol && G0.vol.annexes) || [], nExt = PG_VIEWS.reduce((n, [k]) => n + (((G0.vues || {})[k] || {}).ext || []).length, 0), nVoi = PG_VIEWS.reduce((n, [k]) => n + (((G0.vues || {})[k] || {}).vois || []).length, 0), RP = ROOFS_P.find(x => x[0] === roofPick(M));
      SUM = { style: mt || (G0.mtypeSeen ? 'aucun' : 'à choisir'), dims: f2(M.L) + ' × ' + f2(M.P) + ' m · égout ' + f2(M.He) + (M.toit === 'plat' ? '' : ' · faîtage ' + f2(M.Hf)), ss: M.ss && M.ss.on ? 'oui' : 'non',
        toit: RP ? RP[1].replace(/ \(.*\)$/, '') : '', ann: AN.length ? AN.length + ' volume(s)' : 'aucun', parts: 'face affichée : ' + vName(curView), mat: (MATS.find(x => x[0] === ((((G0.vues || {})[curView] || {}).mat || {}).t || 'enduit')) || ['', ''])[1], ext: nExt ? nExt + ' ancienne(s) extension(s) à convertir' : nVoi ? nVoi + ' bâtiment(s)' : 'aucun', ok: 'puis ③ Menuiseries' }; } };
    if (step === 'masse') { if (pmSel >= 0 && pmSel !== tbLastSel) W.open = 'traits'; tbLastSel = pmSel; }
    else if (step === 'menu') { if (!host.__tbMenuTap) { host.__tbMenuTap = 1;   // TOUCHER une menuiserie sur le plan = ouvrir sa fiche (sans la bouger)
        host.addEventListener('click', e => { const bx = e.target.closest && e.target.closest('.pg-shb[data-mi]'); if (!bx || curStep !== 'menu' || !/^\d+$/.test(bx.dataset.mi)) return;
          const W2 = (TBW.get(G0) || {})['menu|' + curView]; if (!W2) return; W2.open = 'list'; W2.sel = +bx.dataset.mi; W2.scroll = true; render(host, bridge); }); } }
    else { const mt = M.mtype != null && MTYPES[M.mtype];
      if (!('mt' in W)) { W.mt = M.mtype; if (mt && G0.mtypeSeen) W.done.style = true; }
      else if (M.mtype !== W.mt) { W.mt = M.mtype; if (mt) { W.done.style = true; W.open = undefined; } }   // style choisi : étape suivante
      if (!G0.mtypeSeen) W.open = 'style'; }
    mkSum();
    const TT = TB_TABS[step]; if (W.open === undefined || (TT && !W.open)) W.open = firstTodo();
    const cards = DEF.map(([k, t, sels], n) => { const c = document.createElement('div'), h = document.createElement('button'), b = document.createElement('div');
      c.className = 'tb-card' + (W.done[k] ? ' done' : ' todo') + (W.open === k ? ' open' : ''); c.dataset.tb = k;
      h.className = 'tb-h'; h.type = 'button'; h.innerHTML = '<span class="tb-n">' + (W.done[k] ? '✓' : n + 1) + '</span><span class="tb-t">' + t + '</span><small>' + esc(SUM[k] || '') + '</small><span class="tb-chev">' + (W.open === k ? '▾' : '▸') + '</span>';
      h.addEventListener('click', () => goOpen(W.open === k ? null : k));
      b.className = 'tb-b'; c.append(h, b); return { k, sels, c, b }; });
    items.forEach(ch => { const cd = cards.find(x => x.sels && x.sels.some(sl => ch.matches(sl))) || cards[cards.length - 1]; cd.b.appendChild(ch); });
    cards.forEach(cd => { const v = document.createElement('button'); v.type = 'button'; v.className = 'tb-ok';
      if (cd.k !== 'ok') { v.textContent = 'Valider cette étape ✓'; v.addEventListener('click', () => { W.done[cd.k] = true; goOpen(firstTodo()); }); cd.b.appendChild(v); }
      else if (step === 'menu') { const nx = PG_VIEWS[PG_VIEWS.findIndex(x => x[0] === curView) + 1]; v.textContent = nx ? 'Façade suivante : ' + nx[1] + ' →' : 'Passer à ④ Objets →';
        v.addEventListener('click', () => { DEF.forEach(([k]) => { if (k !== 'ok') W.done[k] = true; }); W.open = null; const s2 = host.querySelector(nx ? '[data-tab="' + nx[0] + '"]' : '[data-step="obj"]'); if (s2) s2.click(); }); cd.b.appendChild(v); }
      else if (step === 'maison') { v.textContent = 'Passer à ③ Menuiseries →'; v.addEventListener('click', () => { DEF.forEach(([k]) => { if (k !== 'ok') W.done[k] = true; }); W.open = null; const s = host.querySelector('[data-step="menu"]'); if (s) s.click(); }); cd.b.appendChild(v); } });
    side.addEventListener('change', () => setTimeout(() => { if (!side.isConnected) return; mkSum(); cards.forEach(cd => { const sm = cd.c.querySelector(':scope > .tb-h small'); if (sm) sm.textContent = SUM[cd.k] || ''; }); }, 0));   // le résumé suit la saisie
    side.innerHTML = '';
    if (TT) { side.classList.add('tb-tabsmode'); const nav = document.createElement('nav'); nav.className = 'tb-tnav' + (DEF.length > 5 ? ' tb-many tb-n' + DEF.length : '');
      DEF.forEach(([k], n) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.tt = k; b.className = (W.open === k ? 'on' : '') + (W.done[k] ? ' done' : '');
        b.innerHTML = '<i>' + (W.done[k] ? '✓' : n + 1) + '</i>' + esc(TT[k] || k); b.addEventListener('click', () => goOpen(k)); nav.appendChild(b); });
      side.appendChild(nav); cards.forEach(x => side.appendChild(x.c));
      side.querySelectorAll('.pm-how').forEach(h => h.addEventListener('click', () => h.classList.toggle('open'))); }
    else cards.filter(x => W.done[x.k]).concat(cards.filter(x => !W.done[x.k])).forEach(x => side.appendChild(x.c));
    if (step === 'menu') tbMenuList(host, side, W);
    if (step === 'menu' && W.sel != null) { const tr = side.querySelector('tr.pg-mc[data-i="' + W.sel + '"]'); if (tr) { tr.classList.add('tb-msel'); if (W.scroll) { W.scroll = false; tr.scrollIntoView({ block: 'nearest' }); } } }
  }
  // ③ TABLETTE : liste COURTE (une ligne « M2 · Fenêtre · 1,20 × 1,25 · RDC » par menuiserie) + UNE fiche ouverte, celle choisie ;
  //   ses listes déroulantes courtes deviennent des boutons à toucher (Niveau, Volet, Appui…)
  function tbMenuList(host, side, W) {
    const rows = [...side.querySelectorAll('table.tbm-list tr.pg-mc[data-i]')]; if (!rows.length) return;
    const n = rows.length; if (W.nM != null && n > W.nM) W.sel = n - 1; W.nM = n;   // une menuiserie ajoutée : sa fiche s'ouvre
    if (W.sel == null || !rows.some(r => +r.dataset.i === W.sel)) W.sel = +rows[0].dataset.i;
    const txt = el => el.tagName === 'SELECT' ? (el.selectedOptions[0] ? el.selectedOptions[0].textContent.trim() : '') : String(el.value).replace('.', ',');
    const pick = tr => { W.sel = +tr.dataset.i; rows.forEach(r => r.classList.toggle('tb-msel', r === tr)); tr.scrollIntoView({ block: 'nearest' }); };
    rows.forEach(tr => { const cell = l => [...tr.children].find(td => (td.dataset.l || '').startsWith(l)), f = td => td && td.querySelector('select, input'),
        ty = f(cell('Type')), w = f(cell('Largeur')), h = f(cell('Hauteur')), nv = f(cell('Niveau')), ref = tr.querySelector('td.pg-ref');
      if (ref && !ref.querySelector('.tbm-sum')) { const sm = document.createElement('span'); sm.className = 'tbm-sum'; sm.textContent = [ty && txt(ty), w && h ? txt(w) + ' × ' + txt(h) : '', nv && txt(nv)].filter(Boolean).join(' · '); ref.appendChild(sm); }
      tr.addEventListener('click', e => { if (!tr.classList.contains('tb-msel') && !(e.target.closest && e.target.closest('button'))) pick(tr); });
      tr.querySelectorAll('td > select').forEach(sel => { const O = [...sel.options]; if (O.length < 2 || O.length > 6 || O.reduce((a, o) => a + o.textContent.trim().length, 0) > 60) return;
        const td = sel.parentElement, g = document.createElement('div'); g.className = 'tb-chips'; td.classList.add('tb-chtd');
        O.forEach(o => { const b = document.createElement('button'); b.type = 'button'; b.textContent = o.textContent.trim(); if (o.disabled) b.disabled = true; if (o.selected) b.classList.add('on');
          b.addEventListener('click', e => { e.stopPropagation(); if (sel.value === o.value) return; sel.value = o.value; g.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); sel.dispatchEvent(new Event('change', { bubbles: true })); }); g.appendChild(b); });
        sel.classList.add('tb-chsel'); sel.after(g); }); });
  }
  // ④ / ⑤ TABLETTE : des ONGLETS au lieu d'une longue colonne — ④ = catégories d'objets à ajouter (Façade, Avancées, Toiture…),
  //   la liste des objets posés reste dessous ; ⑤ = une section à la fois (Teinte, Menuiseries, Modénatures, Surfaces, ITE, D3) ; les matériaux d'AVANT travaux sont dans ②
  let tbObjTab = null, tbFinTab = null;
  const TB_FIN = { tnt: 'Teinte', men: 'Menuiseries', mod: 'Modénatures', apr: 'Pompe à chaleur', surf: 'Surfaces', ite: 'ITE', d3: 'Enduit D3' };
  function tbNav(items, cur, pick) {   // items = [[clé, libellé]]
    const nav = document.createElement('nav'); nav.className = 'tb-tnav tb-snav' + (items.length > 5 ? ' tb-many tb-n' + items.length : '');
    items.forEach(([k, t], n) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.tt = k; b.className = k === cur ? 'on' : ''; b.innerHTML = '<i>' + (n + 1) + '</i>' + esc(t);
      b.addEventListener('click', () => { nav.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); pick(k); }); nav.appendChild(b); });
    return nav; }
  function tbSecTabs(host) {
    if (curStep === 'obj') { const sec = host.querySelector('.pg-c-obj'), ob = sec && sec.querySelector(':scope > .pg-obtns'); if (!ob) return;
      const G = []; let g = null; [...ob.children].forEach(c => { if (c.classList.contains('pg-ogh')) G.push(g = { k: c.textContent.trim(), els: [c] }); else if (g) g.els.push(c); });
      if (G.length < 2) return; if (!G.some(x => x.k === tbObjTab)) tbObjTab = G[0].k;
      const show = k => G.forEach(x => x.els.forEach(e => e.classList.toggle('tb-hid', x.k !== k)));
      sec.classList.add('tb-objtabs'); ob.before(tbNav(G.map(x => [x.k, x.k.replace(/^Eaux pluviales$/, 'Eaux pluv.')]), tbObjTab, k => { tbObjTab = k; host.__cle = 'obj|' + k; show(k); })); show(tbObjTab); return; }
    if (curStep === 'fin') { const sl = host.querySelector('.pg-sl'); if (!sl) return;
      const S = [...sl.querySelectorAll(':scope > section.pg-s')].map(e => { const m = [...e.classList].map(c => /^pg-c-(\w+)$/.exec(c)).find(Boolean), h = e.querySelector(':scope > h3');
        return { k: m ? m[1] : '', e, t: (m && TB_FIN[m[1]]) || (h ? h.firstChild.textContent.replace(/^\W+/, '').split(/\s+[—-]\s+/)[0].trim() : '?') }; });
      if (S.length < 2) return; if (!S.some(x => x.k === tbFinTab)) tbFinTab = S[0].k;
      const sp = sl.closest('.pg-split'), show = k => { if (sp) sp.dataset.fin = k; S.forEach(x => x.e.classList.toggle('tb-hid', x.k !== k)); };
      sl.classList.add('tb-fintabs'); S[0].e.before(tbNav(S.map(x => [x.k, x.t]), tbFinTab, k => { tbFinTab = k; host.__cle = 'fin|' + k; show(k); sl.scrollTop = 0; })); show(tbFinTab); }
  }
  let tbVer = '';
  // TABLETTE : UNE seule barre en haut (étapes en chiffres + l'étape ouverte en clair, ↶ ↷, 3D, Enregistrer, menu ⋯ = repérage / miroir / quitter),
  //   le choix de la façade descend en tête de la colonne de gauche -> ~135 px de plus pour remplir
  // Dans la fiche, les étapes ont un nom et pas de numéro (① ② ③…), et la tablette n'a pas de clavier : les textes suivent.
  const TB_MOTS = [[/Passer à ③ Menuiseries/g, 'Passer aux menuiseries'], [/Passer à ④ Objets/g, 'Passer aux objets'], [/① Plan masse/g, 'Plan masse'], [/② Maison( & toiture)?/g, 'Maison'], [/③ Menuiseries/g, 'Menuiseries'], [/④ Objets/g, 'Objets'], [/⑤ Isolation & finitions/g, 'Finitions'],
    [/①/g, 'Plan masse'], [/②/g, 'Maison'], [/③/g, 'Menuiseries'], [/④/g, 'Objets'], [/⑤/g, 'Finitions'], [/Ctrl\+Z( \/ Ctrl\+Y)?/g, '« ↶ »']];
  function tbMots(host) { const W = document.createTreeWalker(host, 4); for (let n; (n = W.nextNode());) if (/[①②③④⑤]|Ctrl\+Z/.test(n.data)) { let t = n.data; TB_MOTS.forEach(([a, b]) => { t = t.replace(a, b); }); n.data = t; } }
  const TB_NOMS = { maison: 'Maison', menu: 'Menuiseries', obj: 'Objets', fin: 'Finitions' };
  function tbChrome(host) {
    const head = host.querySelector(':scope > .pg-head'), steps = host.querySelector(':scope > .pg-steps'), tabs = host.querySelector(':scope > .pg-tabs'); if (!head || !steps) return;
    head.classList.add('tb-bar'); steps.classList.add('tb-steps');
    steps.querySelectorAll('button[data-step]').forEach(b => { const n = b.firstChild; if (!n || n.nodeType !== 3) return;
      if (b.dataset.step === 'pret') { n.textContent = '🚦 '; b.title = b.title || 'Validation'; return; }
      const m = n.textContent.match(/^(\S+)\s+(.+)$/); if (!m) return; if (!b.title) b.title = n.textContent.trim();
      if (TB_NOMS[b.dataset.step] && document.documentElement.classList.contains('qt-hote')) { n.textContent = TB_NOMS[b.dataset.step]; return; }   // dans la fiche : le nom seul, les numéros sont ceux de la fiche
      n.textContent = m[1]; const sp = document.createElement('span'); sp.className = 'tb-sl'; sp.textContent = ' ' + m[2]; b.insertBefore(sp, n.nextSibling); });
    const t0 = head.querySelector(':scope > b'); (t0 || head.firstChild).after(steps);
    const gap = [...head.children].find(c => c.tagName === 'SPAN' && c.style.flex), und = head.querySelector(':scope > .pg-undo'); if (gap && und) gap.after(und);
    const more = document.createElement('button'), menu = document.createElement('div'); more.type = 'button'; more.className = 'tb-more'; more.textContent = '⋯'; more.title = 'Plus : repérage travaux, miroir, quitter'; menu.className = 'tb-menu';
    [head.querySelector('[data-a="rep"]'), tabs && tabs.querySelector('[data-a="mir"]'), head.querySelector('[data-a="tbFull"]'), head.querySelector('[data-a="tbQuit"]')].forEach(b => { if (b) menu.appendChild(b); });
    if (menu.children.length) { const v = document.createElement('div'); v.className = 'tb-ver'; v.textContent = tbVer; menu.appendChild(v); if (!tbVer) fetch('ver.txt?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.text() : '').then(t => { t = t.trim(); if (/^[\d.]{3,12}$/.test(t)) { tbVer = 'QlygoCAD ' + t; v.textContent = tbVer; } }).catch(() => { });   // version ouverte : pour savoir si la tablette a bien la dernière
      head.append(more, menu); more.addEventListener('click', e => { e.stopPropagation(); menu.classList.toggle('open'); });
      if (!host.__tbMenuOut) { host.__tbMenuOut = 1; document.addEventListener('click', e => { if (!(e.target.closest && e.target.closest('.tb-more'))) host.querySelectorAll('.tb-menu.open').forEach(m => m.classList.remove('open')); }, true); } }
    if (curStep === 'masse' && document.documentElement.classList.contains('qt-hote')) { const sd = host.querySelector('.pm-side'); if (sd) { const b = document.createElement('button'); b.type = 'button'; b.className = 'gd-retour'; b.textContent = '‹ Une question à la fois'; b.addEventListener('click', () => { GD.tout = false; pmFull = false; GD.cle = ''; host.querySelector('.pm-sec') && host.__gdR(); }); sd.prepend(b); } }
    if (tabs) { const hote = document.documentElement.classList.contains('qt-hote'), plan = hote && (host.querySelector('.pg-sr>.pg-s') || host.querySelector('.tb-grid>.pg-s')), side = plan || host.querySelector('.pg-sl') || host.querySelector('.tb-side'); tabs.classList.add('tb-fac'); if (plan) { tabs.classList.add('tb-facp'); plan.classList.add('tb-plan'); }   // dans la fiche : la façade se choisit AU-DESSUS DU PLAN (en bleu), les réglages restent dans leur colonne
      tabs.querySelectorAll('button[data-tab]').forEach(b => [...b.childNodes].forEach(n => { if (n.nodeType === 3) n.textContent = n.textContent.replace(/^Face (\w)/, (m, c) => c.toUpperCase()).replace(/^Pignon gauche/, 'Pignon G').replace(/^Pignon droit/, 'Pignon D'); }));
      [...tabs.children].forEach(c => { if (c.tagName === 'SPAN' && c.style.flex) c.remove(); });
      if (side) side.prepend(tabs); }
  }
  // ===== ① PLAN MASSE GUIDÉ (fiche QLYGO, mode avancé sur tablette) : le plan prend tout l'écran et UNE question est posée à la fois =====
  //   Une couleur = un sens : gris = à faire · orange = la question posée · vert = répondu · rouge = à corriger.
  //   « Tout voir » rend l'écran complet d'avant (tableau des traits, zones, voirie…). Les réponses données sont dans pm.q { r: rue, p: position, e: { trait: 1 } }.
  const GD = { pm: null, tout: false, q: null, val: null, al: null, plus: false, front: -1, mais: null, rue: null, vb: null, pas: 1, ch: '' };
  const gdOn = (bridge, G0) => curStep === 'masse' && !GD.tout && !!(G0 && G0.pm && G0.pm.poly && G0.pm.poly.length > 2) && !!(bridge.tablet && bridge.tablet()) && document.documentElement.classList.contains('qt-hote');
  const gdF = v => (Math.round((+v || 0) * 100) / 100).toFixed(2).replace('.', ','), gdFac = f => ({ avant: 'Façade avant', arriere: 'Façade arrière', 'pignon-g': 'Pignon gauche', 'pignon-d': 'Pignon droit' })[f] || '';
  const gdMine = pm => ((pm.ctx || {}).mine || []).filter(p => p.length > 2), gdCad = (pm, i) => (pm.raw ? pm.raw[i] : pmLen(pm.base || pm.poly, i)) * (pm.k || 1) / 1000;
  const gdPetit = (pm, i) => pmLen(pm.poly, i) < 500 && !(pm.edges[i].cote > 0);   // recoin de moins de 50 cm : le cadastre suffit, on n'en fait pas une question (on peut quand même le toucher)
  const gdListe = pm => [{ k: 'front' }].concat(gdMine(pm).length ? [{ k: 'rue' }] : [], pmOrder(pm).filter(i => !pm.edges[i].mit && !gdPetit(pm, i)).map(i => ({ k: 't', i })), [{ k: 'pos' }]);
  const gdFait = (pm, q) => { const r = pm.q || {}, vu = pm.ok && !r.ask;   // plan masse déjà validé : tout est répondu, sauf ce qui a été changé depuis
    if (q.k === 'front') return pm.edges.some(e => e.fac === 'avant'); if (vu) return true;
    if (q.k === 'rue') return !!r.r || !!(pm.voirie || []).length; if (q.k === 'pos') return !!r.p;
    const e = pm.edges[q.i]; return !!e && (!!(r.e || {})[q.i] || (e.cote > 0 && !e.coteAuto)); };
  const gdSuite = (pm, q) => { const L = gdListe(pm), n = q ? L.findIndex(x => x.k === q.k && x.i === q.i) : -1; return L.slice(n + 1).concat(L.slice(0, Math.max(0, n))).find(x => !gdFait(pm, x)) || null; };
  const gdNote = pm => { const r = pm.q || (pm.q = {}); if (!r.e) r.e = {}; return r; };
  const gdFige = pm => { if (!pm.ok || (pm.q && pm.q.ask)) return; const r = gdNote(pm); r.ask = r.r = r.p = 1; pm.edges.forEach((e, i) => { r.e[i] = 1; }); };   // plan validé dont le contour change : seuls les traits nouveaux redeviennent des questions
  const gdNum = t => { const v = parseFloat(String(t == null ? '' : t).replace(',', '.')); return isNaN(v) ? 0 : Math.round(v * 100) / 100; };
  // ce qui ne colle pas dans une longueur tapée : le cadastre, la forme qui ne se ferme plus, la façade d'en face
  function gdDoute(pm, i, v) {
    const TL = pmLabels(pm), e = pm.edges[i], ref = gdCad(pm, i), d = v - ref, txt = m => m < 1 ? Math.round(m * 100) + ' cm' : gdF(m) + ' m';
    if (!(e.cote > 0 && !e.coteAuto) && Math.abs(d) > Math.max(0.5, ref * 0.08)) return { v, t: 'Le cadastre donne ' + gdF(ref) + ' m', p: 'Tu as tapé ' + gdF(v) + ' m : ' + txt(Math.abs(d)) + ' de ' + (d > 0 ? 'plus' : 'moins') + '.' + (pm.edges.some((x, k) => k !== i && x.cote > 0 && !x.coteAuto) ? '' : ' Tout le plan prendra cette échelle.') };
    const t = JSON.parse(JSON.stringify({ poly: pm.poly, edges: pm.edges, ref: pm.ref, k: pm.k })), b0 = pm.edges.map((x, k) => pmBad(pm, k)); t.base = (pm.base && pm.base.length === pm.poly.length ? pm.base : pm.poly).map(q => q.slice()); t.ctx = {}; pmSetCoteTw(t, i, v);
    const bad = t.edges.map((x, k) => k).filter(k => pmBad(t, k) && !b0[k]); if (bad.length) return { v, t: 'La maison ne se ferme pas', p: 'Avec ' + gdF(v) + ' m sur ' + TL[i] + ', les autres longueurs tapées ne tiennent plus : ' + pmOrder(pm).filter(k => k !== i && t.edges[k].cote > 0 && !t.edges[k].coteAuto).map(k => TL[k] + ' ' + gdF(t.edges[k].cote)).join(' · ') + '.' };
    const g = pmIncoh(t).find(x => x.A.concat(x.B).includes(i)); if (g) { const moi = g.A.includes(i), o = moi ? g.B : g.A; return { v, t: txt(Math.abs(g.sa - g.sb)) + ' d’écart avec le mur d’en face', p: (moi ? g.A : g.B).map(k => TL[k]).join(' + ') + ' fait ' + gdF(moi ? g.sa : g.sb) + ' m, ' + o.map(k => TL[k]).join(' + ') + ' fait ' + gdF(moi ? g.sb : g.sa) + ' m.' }; }
    return null;
  }
  // bords du terrain qui touchent la rue, d'après le cadastre : devant la maison, et aucune autre parcelle derrière. Proposés, jamais enregistrés sans « Oui ».
  function gdRueProp(pm) {
    const f = pm.edges.map((e, i) => i).filter(i => pm.edges[i].fac === 'avant').sort((a, b) => pmLen(pm.poly, b) - pmLen(pm.poly, a))[0]; if (f == null) return []; const N = pmNorms(pm.poly)[f], M = gdMine(pm), out = [];
    M.forEach(pl => pl.forEach((a, j) => { const b = pl[(j + 1) % pl.length], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l < 1500) return; let n = [dy / l, -dx / l]; const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (pmInP(m[0] + n[0] * 300, m[1] + n[1] * 300, pl)) n = [-n[0], -n[1]];
      if (n[0] * N[0] + n[1] * N[1] < 0.75) return; const p = [m[0] + n[0] * 1200, m[1] + n[1] * 1200]; if (((pm.ctx || {}).par || []).concat(M).some(q => pmInP(p[0], p[1], q))) return; out.push({ a: a.slice(), b: b.slice(), nom: '' }); }));
    return out;
  }
  // ----- le dessin (1 unité = 1 pixel) : clair, traits épais. lib = place laissée libre par la carte de la question
  function gdSvg(pm, G0, W, H, lib, q) {
    const P = pm.poly, N = pmNorms(P), n = P.length, TL = pmLabels(pm), M = gdMine(pm), large = (q.k === 'rue' || q.k === 'pos') && M.length, SU = document.documentElement.classList.contains('qt-soleil'), ep = SU ? 1.35 : 1;
    const Cx = (lib.l + W - lib.r) / 2, Cy = (lib.t + H - lib.b) / 2, fw = Math.max(120, W - lib.l - lib.r), fh = Math.max(120, H - lib.t - lib.b), bx = L => [Math.min(...L.map(p => p[0])), Math.min(...L.map(p => p[1])), Math.max(...L.map(p => p[0])), Math.max(...L.map(p => p[1]))];
    let D = GD.vb; if (!D) { const b = bx(large ? P.concat(...M) : GD.mais != null ? P.concat(P.map(p => [p[0] - 24000, p[1] - 18000]), P.map(p => [p[0] + 24000, p[1] + 18000])) : P), mg = large ? 24 : fh < 330 ? 48 : 66, mx = large ? 24 : Math.min(104, fw * 0.16), w = b[2] - b[0] + (large ? 6400 : 0), h = b[3] - b[1] + (large ? 6400 : 0); D = { cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, s: Math.min((fw - 2 * mx) / w, (fh - 2 * mg) / h, 0.075) };
      if (q.k === 't' && !pmEd) { const l = pmLen(P, q.i); if (l * D.s < 46) { const a = P[q.i], c = P[(q.i + 1) % n]; D = { cx: (a[0] + c[0]) / 2, cy: (a[1] + c[1]) / 2, s: Math.min(0.16, 90 / l) }; } } }   // tout petit mur : on s'en approche
    const s = D.s, X = x => +(Cx + (x - D.cx) * s).toFixed(1), Y = y => +(Cy - (y - D.cy) * s).toFixed(1), pt = p => X(p[0]) + ',' + Y(p[1]), pts = L => L.map(pt).join(' '), R = Math.hypot(W, H) / s, vis = L => L.some(p => Math.abs(p[0] - D.cx) < R && Math.abs(p[1] - D.cy) < R);
    const halo = ' stroke="#F7F5EF" stroke-width="4" paint-order="stroke"', LAB = [], pris = []; let o = '<rect width="' + W + '" height="' + H + '" fill="#F7F5EF"/>', haut = '', lab = '';
    ((pm.ctx || {}).par || []).filter(vis).forEach(L => { o += '<polygon points="' + pts(L) + '" fill="none" stroke="#C4C8D2" stroke-width="1.2"/>'; });
    ((pm.ctx || {}).bat || []).forEach((L, k) => { if (!vis(L)) return; const on = GD.mais === k, ch = GD.mais != null; o += '<polygon points="' + pts(L) + '" fill="' + (on ? '#EDA020' : ch ? '#D5D9E3' : '#E6E7EB') + '" stroke="' + (on ? '#8A5300' : ch ? '#4A5672' : '#B3B8C6') + '" stroke-width="' + (ch ? 2.5 : 1.2) + '"/>'; });
    const rue = q.k === 'rue' ? GD.rue || [] : pm.voirie || [], RD = pmRoads(Object.assign({}, pm, { voirie: rue }));   // la rue : une bande derrière la limite, avec son nom
    RD.forEach(r => { const bord = [r.segs[0].a].concat(r.segs.map(g => g.b)); o += '<polygon points="' + pts(bord) + ' ' + pts(r.lines[2].slice().reverse()) + '" fill="#DEDACF"/><polyline points="' + pts(r.lines[2]) + '" fill="none" stroke="#A7A294" stroke-width="1.5"/>';
      if (r.nom) haut += '<text transform="rotate(' + (-r.lab.ang).toFixed(1) + ' ' + X(r.lab.x) + ' ' + Y(r.lab.y) + ')" x="' + X(r.lab.x) + '" y="' + (Y(r.lab.y) + 5) + '" text-anchor="middle" font-size="' + 14 * ep + '" font-weight="700" fill="#4B5563"' + halo + '>' + esc(r.nom) + '</text>'; });
    M.filter(vis).forEach(L => { o += '<polygon points="' + pts(L) + '" fill="rgba(255,255,255,.62)" stroke="#DC2626" stroke-width="' + (q.k === 'rue' ? 5 : 2.4) * ep + '" stroke-linejoin="round"/>'; });
    if (q.k === 'rue') rue.forEach(v => { o += '<line x1="' + X(v.a[0]) + '" y1="' + Y(v.a[1]) + '" x2="' + X(v.b[0]) + '" y2="' + Y(v.b[1]) + '" stroke="#EDA020" stroke-width="12" stroke-linecap="round"/>'; });
    if (pm.base && pm.adj && q.k === 'pos') o += '<polygon points="' + pts(pm.base) + '" fill="none" stroke="#8892A6" stroke-width="1.6" stroke-dasharray="6 5"/>';
    if (GD.mais == null) o += '<polygon class="gd-mais" points="' + pts(P) + '" fill="#FBE7A8"/>'; else o += '<polygon points="' + pts(P) + '" fill="#FBE7A8" stroke="#8A8F9E" stroke-width="2"/>';
    const ZG = (pm.zones || []).map(z => ({ z, g: pmZoneGeo(pm, z) })).filter(x => x.g); ZG.forEach(x => { const L = x.g.poly; o += '<polygon points="' + pts(L) + '" fill="#DDD3B4" stroke="none"/>'; if (x.g.cut) o += '<line x1="' + X(x.g.cut[0][0]) + '" y1="' + Y(x.g.cut[0][1]) + '" x2="' + X(x.g.cut[1][0]) + '" y2="' + Y(x.g.cut[1][1]) + '" stroke="#6B5B2A" stroke-width="2" stroke-dasharray="6 5"/>';
      haut += '<text x="' + X(L.reduce((t, p) => t + p[0], 0) / L.length) + '" y="' + (Y(L.reduce((t, p) => t + p[1], 0) / L.length) + 5) + '" text-anchor="middle" font-size="13" font-weight="700" fill="#4A3B10">' + esc(zoneName(x.z)) + '</text>'; });
    if (G0.vol && G0.vol.frame && pm.ok) pmExtras(G0, G0.vol.frame).forEach(e => { o += '<polygon points="' + pts(e.pl) + '" fill="' + (e.kind === 'vol' ? 'rgba(251,231,168,.6)' : 'none') + '" stroke="#8A7A45" stroke-width="1.5"' + (e.dash ? ' stroke-dasharray="6 4"' : '') + '/>'; });
    if (GD.mais != null) return { h: o, D: Object.assign({ Cx, Cy }, D), LAB };
    // façades : le nom de chaque côté, écrit dans la maison. Pendant la 1re question, elles suivent tout de suite le mur touché.
    let E = pm.edges; if (q.k === 'front' && GD.front >= 0) { const t = { poly: P, edges: E.map((e, i) => Object.assign({}, e, { facAuto: true, fac: i === GD.front ? 'avant' : e.fac })) }; pmAutoFac(t, GD.front); E = t.edges; } else if (q.k === 'front') E = E.map(e => ({}));
    ['avant', 'arriere', 'pignon-g', 'pignon-d'].forEach(f => { const I = E.map((e, i) => i).filter(i => E[i].fac === f && !E[i].mit); if (!I.length) return; const i = I.sort((a, b) => pmLen(P, b) - pmLen(P, a))[0], a = P[i], b = P[(i + 1) % n], l = pmLen(P, i) * s; if (l < 46) return; let an = -Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI; if (an > 90) an -= 180; if (an <= -90) an += 180;
      const x = (X(a[0]) + X(b[0])) / 2 - N[i][0] * 19, y = (Y(a[1]) + Y(b[1])) / 2 + N[i][1] * 19; haut += '<text transform="rotate(' + an.toFixed(1) + ' ' + x + ' ' + y + ')" x="' + x + '" y="' + (y + 5) + '" text-anchor="middle" font-size="' + 14 * ep + '" font-weight="700" fill="#7A5C12">' + (l < 90 ? { avant: 'Avant', arriere: 'Arr.', 'pignon-g': 'P. G', 'pignon-d': 'P. D' } : { avant: 'Avant', arriere: 'Arrière', 'pignon-g': 'Pignon G', 'pignon-d': 'Pignon D' })[f] + '</text>'; });
    const inc = {}; pmIncoh(pm).forEach(g => g.A.concat(g.B).forEach(k => { inc[k] = 1; }));
    const et = i => { const e = pm.edges[i]; return e.mit ? 'mit' : q.k === 'front' ? (i === GD.front ? 'cur' : 'todo') : q.k === 't' && q.i === i ? 'cur' : pmBad(pm, i) || inc[i] ? 'ko' : gdFait(pm, { k: 't', i }) ? (e.cote > 0 ? 'ok' : 'cad') : gdPetit(pm, i) ? 'mit' : 'todo'; }, ORD = P.map((p, i) => i).sort((a, b) => (et(a) === 'cur') - (et(b) === 'cur'));
    const COL = { mit: '#8A8F9E', todo: '#4A5672', cur: '#EDA020', ok: '#15803D', cad: '#15803D', ko: '#DC2626' };
    ORD.forEach(i => { const a = P[i], b = P[(i + 1) % n], t = et(i), xy = 'x1="' + X(a[0]) + '" y1="' + Y(a[1]) + '" x2="' + X(b[0]) + '" y2="' + Y(b[1]) + '"', w = { cur: 13, ok: 7, cad: 7, ko: 7, mit: 3, todo: q.k === 'front' ? 9 : 4.5 }[t] * ep;
      if (t === 'cur') o += '<line ' + xy + ' stroke="#fff" stroke-width="' + (w + 6) + '" stroke-linecap="round"/>'; o += '<line class="gd-m ' + t + '" data-i="' + i + '" ' + xy + ' stroke="' + COL[t] + '" stroke-width="' + w + '" stroke-linecap="round"' + (t === 'cad' ? ' stroke-dasharray="2 12"' : '') + '/>'; });
    // étiquettes : dehors, jamais l'une sur l'autre
    if (!large && q.k !== 'front' && !pmEd) ORD.slice().reverse().forEach(i => { const t = et(i); if (t === 'mit') return; const a = P[i], b = P[(i + 1) % n], e = pm.edges[i], cur = t === 'cur', tx = cur || t === 'todo' ? TL[i] : t === 'cad' ? TL[i] + ' ≈ ' + gdF(pmLen(P, i) / 1000) : TL[i] + ' · ' + gdF(e.cote > 0 ? e.cote : pmLen(P, i) / 1000) + (t === 'ok' ? ' ✓' : ' ⚠');
        const fs = (cur ? 18 : 15) * ep, w = cur ? 50 * ep : t === 'todo' ? 38 * ep : tx.length * fs * 0.56 + 20, h = cur ? 50 * ep : t === 'todo' ? 38 * ep : 31 * ep; let x = 0, y = 0, d = (cur ? 17 : 10) + Math.abs(N[i][0]) * w / 2 + Math.abs(N[i][1]) * h / 2;
        for (let g = 0; g < 7; g++, d += 26) { x = (X(a[0]) + X(b[0])) / 2 + N[i][0] * d; y = (Y(a[1]) + Y(b[1])) / 2 - N[i][1] * d; if (!pris.some(r => Math.abs(r.x - x) < (r.w + w) / 2 + 3 && Math.abs(r.y - y) < (r.h + h) / 2 + 3)) break; }
        pris.push({ x, y, w, h }); LAB.push({ i, x, y, w, h }); const rond = cur || t === 'todo';
        lab += '<g>' + (rond ? '<circle cx="' + x + '" cy="' + y + '" r="' + w / 2 + '" fill="' + (cur ? '#EDA020' : '#fff') + '" stroke="' + (cur ? '#fff' : '#8A8F9E') + '" stroke-width="' + (cur ? 4 : 2.5) + '"/>' : '<rect x="' + (x - w / 2) + '" y="' + (y - h / 2) + '" width="' + w + '" height="' + h + '" rx="8" fill="' + (t === 'cad' ? '#fff' : COL[t]) + '" stroke="' + (t === 'cad' ? COL[t] : '#fff') + '" stroke-width="2"/>') +
          '<text x="' + x + '" y="' + (y + fs * 0.36) + '" text-anchor="middle" font-size="' + fs + '" font-weight="800" fill="' + (cur ? '#111' : t === 'todo' ? '#3B4560' : t === 'cad' ? COL[t] : '#fff') + '">' + tx + '</text></g>'; });
    // distances aux limites : pendant qu'on place la maison, et sur le récapitulatif
    if (q.k === 'pos' || q.k === 'fin') pmLimits(pm).filter(r => r.on && !r.edge).forEach(r => { const x1 = X(r.p[0]), y1 = Y(r.p[1]), x2 = X(r.q[0]), y2 = Y(r.q[1]), l = Math.hypot(x2 - x1, y2 - y1); if (l < 14) return; const x = (x1 + x2) / 2, y = (y1 + y2) / 2; if (x < lib.l + 24 || x > W - lib.r - 24 || y < lib.t || y > H - lib.b) return; if (q.k === 'fin' && pris.some(z => Math.abs(z.x - x) < z.w / 2 + 30 && Math.abs(z.y - y) < z.h / 2 + 12)) return;
      haut += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="#475569" stroke-width="1.6" stroke-dasharray="5 4"/><text x="' + x + '" y="' + (y + 5) + '" text-anchor="middle" font-size="' + 13.5 * ep + '" font-weight="700" fill="#334155"' + halo + '>' + gdF(r.d / 1000) + ' m</text>'; });
    if (q.k === 'fin' && pmPV) (pmPV() || []).forEach(v => { const x = X(v.x), y = Y(v.y), an = Math.atan2(-v.vy, v.vx), at = k => (x + Math.cos(an + k) * 40).toFixed(1) + ' ' + (y + Math.sin(an + k) * 40).toFixed(1); haut += '<path d="M' + x + ' ' + y + 'L' + at(-0.45) + 'A40 40 0 0 1 ' + at(0.45) + 'z" fill="#2563EB" fill-opacity=".2" stroke="#2563EB"/><circle cx="' + x + '" cy="' + y + '" r="6" fill="#2563EB" stroke="#fff" stroke-width="2"/><text x="' + (x - Math.cos(an) * 16) + '" y="' + (y - Math.sin(an) * 20 + 5) + '" text-anchor="middle" font-size="12" font-weight="700" fill="#1E40AF"' + halo + '>' + esc(v.lab) + '</text>'; });
    if (pmEd) haut += gdEdSvg(pm, X, Y, pts, s, N);
    return { h: o + haut + lab, D: Object.assign({ Cx, Cy }, D), LAB };
  }
  // couper la maison / ajouter un décroché : la ligne ou la forme suit le doigt
  function gdEdSvg(pm, X, Y, pts, s, N) {
    const P = pm.poly, tx = (q, t) => '<text x="' + X(q[0]) + '" y="' + (Y(q[1]) + 6) + '" text-anchor="middle" font-size="17" font-weight="800" fill="#7A4A00" stroke="#fff" stroke-width="5" paint-order="stroke" pointer-events="none">' + t + '</text>', mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], A = P[pmEd.e], B = P[(pmEd.e + 1) % P.length], nn = N[pmEd.e], off = d => q => [q[0] + nn[0] * d / s, q[1] + nn[1] * d / s];
    const dot = (q, k, t) => '<g data-ed="' + k + '" class="pm-edh"><circle cx="' + X(q[0]) + '" cy="' + Y(q[1]) + '" r="30" fill="transparent"/><circle cx="' + X(q[0]) + '" cy="' + Y(q[1]) + '" r="18" fill="#EDA020" stroke="#fff" stroke-width="3"/><text x="' + X(q[0]) + '" y="' + (Y(q[1]) + 6) + '" text-anchor="middle" font-size="18" font-weight="800" fill="#111">' + t + '</text></g>';
    if (pmEd.k === 'cut') { const g = pmCutGeo(pm, pmEd); if (!g) return ''; const moi = pmEd.keep === 'b' ? 'b' : 'a', o = off(36), c = 'x1="' + X(g.cut[0][0]) + '" y1="' + Y(g.cut[0][1]) + '" x2="' + X(g.cut[1][0]) + '" y2="' + Y(g.cut[1][1]) + '"';
      return g.reste.concat([g.a, g.b]).filter(l => l !== g[moi]).map(l => '<polygon points="' + pts(l.map(v => v.p)) + '" fill="rgba(148,158,180,.72)" pointer-events="none"/>').join('') + '<g data-ed="cut" class="pm-edh"><line ' + c + ' stroke="transparent" stroke-width="48"/><line ' + c + ' stroke="#EDA020" stroke-width="7" stroke-dasharray="12 8"/></g>' + dot(mid(g.cut[0], g.cut[1]), 'cut', '⇆') + tx(o(mid(moi === 'a' ? A : B, g.c)), gdF((moi === 'a') === (pmEd.from !== 'b') ? g.d : g.L / 1000 - g.d) + ' m') + tx(o(mid(moi === 'a' ? B : A, g.c)), 'voisin'); }
    const g = pmBumpV(pm, pmEd); if (!g) return ''; const q = g.pl, sg = pmEd.out === false ? -1 : 1, m1 = mid(q[1], q[2]);
    return '<polygon data-ed="bx" class="pm-edh" points="' + pts(q) + '" fill="' + (sg > 0 ? 'rgba(237,160,32,.55)' : 'rgba(74,86,114,.55)') + '" stroke="#EDA020" stroke-width="5" stroke-dasharray="10 7"/>' + dot(m1, 'bp', '⇅') + tx(off(sg * 34)(m1), gdF(g.w) + ' m') + tx(mid(q[0], q[1]).map((v, z) => v + (q[0][z] - q[3][z]) / Math.max(1, Math.hypot(q[0][0] - q[3][0], q[0][1] - q[3][1])) * 36 / s), gdF(Math.abs(+pmEd.p || 1)) + ' m');
  }
  // ----- la carte : titre, une phrase, de quoi répondre, puis LE bouton, toujours au même endroit
  const gdBt = (a, t, c, x) => '<button type="button" data-g="' + a + '" class="' + (c || '') + '"' + (x || '') + '>' + t + '</button>', gdSeg = (a, L, cur) => '<div class="gd-seg">' + L.map(([v, t]) => gdBt(a, t, cur === v ? 'on' : '', ' data-v="' + v + '"')).join('') + '</div>';
  const gdPave = '<div class="gd-pave">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', '⌫'].map(k => '<button type="button" data-gk="' + k + '"' + (k === '⌫' ? ' aria-label="Effacer"' : '') + '>' + k + '</button>').join('') + '</div>';
  const gdVal = (t, u, pale) => '<div class="gd-val' + (pale ? ' pale' : '') + '"><b>' + t + '</b><i></i><span>' + u + '</span></div>';
  function gdCarte(pm, G0, q, fige) {
    const TL = pmLabels(pm), M = G0.maison, nx = gdSuite(pm, q), puis = nx ? nx.k === 't' ? 'puis ' + TL[nx.i] : nx.k === 'rue' ? 'puis la rue' : nx.k === 'pos' ? 'puis la position' : 'puis la façade avant' : 'puis on vérifie', C = (c, titre, p, corps, liens, go) => ({ c, h: '<div class="gd-c1"><h2>' + titre + '</h2>' + (p ? '<p>' + p + '</p>' : '') + (corps || '') + '</div><div class="gd-c2">' + (liens ? '<div class="gd-liens">' + liens + '</div>' : '') + (go || '') + '</div>' });
    const go = (t, off, cl) => '<button type="button" data-g="go" class="gd-go' + (cl ? ' ' + cl : '') + '"' + (off ? ' disabled' : '') + '>' + t + '</button>', deja = gdFait(pm, q);
    if (pmEd) { const cut = pmEd.k === 'cut', g = cut ? pmCutGeo(pm, pmEd) : pmBumpV(pm, pmEd), T = TL[pmEd.e]; if (!g) return C('ko', cut ? 'Impossible de couper ici' : 'Impossible d’ajouter un décroché ici', 'Choisis un mur plus long.', '', '', go('Revenir à ' + T));
      const F = cut ? [['mine', 'Ma partie', (pmEd.keep === 'b') === (pmEd.from === 'b') ? g.d : g.L / 1000 - g.d]] : [['w', 'Largeur', g.w], ['p', 'Profondeur', Math.abs(+pmEd.p || 1)], ['x', 'À partir de ' + TL[pmEd.from === 'b' ? (pmEd.e + 1) % pm.edges.length : (pmEd.e - 1 + pm.edges.length) % pm.edges.length], g.x0]]; if (!F.some(x => x[0] === GD.ch)) GD.ch = F[0][0];
      return C('', cut ? 'Couper la maison sur ' + T : 'Un décroché sur ' + T, cut ? 'Glisse la ligne orange. La partie grise devient celle du voisin.' : 'Glisse-le le long du mur, le rond règle la profondeur.', (cut ? '' : gdSeg('out', [['1', 'En avant'], ['0', 'En retrait']], pmEd.out === false ? '0' : '1')) +
        '<div class="gd-ch n' + F.length + '">' + F.map(([k, l, v]) => gdBt('ch', '<small>' + l + '</small><b>' + (GD.ch === k && GD.val != null ? GD.val || '0' : gdF(v)) + ' m</b>', GD.ch === k ? 'on' : '', ' data-v="' + k + '"')).join('') + '</div>' + gdPave, gdBt('non', 'Annuler') + (cut ? gdBt('swap', 'Garder l’autre côté') : gdBt('from', 'Compter de l’autre bout')), go(cut ? 'Couper ici' : 'Ajouter ce décroché')); }
    if (GD.mais != null) return C('', 'Touche la bonne maison', 'Les bâtiments gris sont ceux du cadastre.', '', gdBt('maisNon', 'Annuler'), go(GD.mais >= 0 ? 'C’est cette maison' : 'Touche un bâtiment', !(GD.mais >= 0)));
    if (q.k === 'front') { const on = GD.front >= 0, rm = Math.max(...pm.edges.map((e, i) => pm.raw ? pm.raw[i] : pmLen(pm.poly, i))) / 1000;
      return C('', 'Où est la façade avant ?', 'Touche le mur sur le plan. C’est souvent celui qui donne sur la rue.', (rm > 45 ? '<div class="gd-ko"><b>Ce bâtiment a l’air trop grand</b>Un mur fait ' + gdF(rm) + ' m. Vérifie que c’est la bonne maison.</div>' : '') + (on ? '<div class="gd-ok">Les autres façades se nomment toutes seules.</div>' : ''), gdBt('mais', 'Ce n’est pas la bonne maison'), go(on ? (deja && !GD.chg ? 'C’est bon, ' : 'C’est ce mur, ') + puis : 'Touche un mur', !on)); }
    if (q.k === 'rue') { const L = GD.rue || [], RD = pmRoads(Object.assign({}, pm, { voirie: L }));
      return C('', 'Où passe la rue ?', GD.prop ? 'D’après le cadastre, c’est ce bord-là. Touche le plan pour corriger.' : 'Touche le bord rouge du terrain qui longe la rue. Il peut y en avoir plusieurs.', RD.map((r, k) => '<label class="gd-ligne"><small>Nom de la rue' + (RD.length > 1 ? ' ' + (k + 1) : '') + '</small><input type="text" data-gn="' + k + '" value="' + esc(r.nom) + '" autocomplete="off" enterkeyhint="done"></label>').join(''), L.length ? gdBt('rueNon', 'Tout effacer') : '', go(L.length ? (GD.prop ? 'Oui, ' : 'C’est bon, ') + puis : 'Pas de rue ici, ' + puis, false, L.length ? '' : 'gris')); }
    if (q.k === 't') { const i = q.i, e = pm.edges[i], tw = pmTwin(pm, i), mes = e.cote > 0, T = TL[i];
      if (GD.plus) { const dr = pmDropV(pm, i); return C('', T + ' : autre chose', 'Ce mur est sur quelle façade ?', gdSeg('fac', [['avant', 'Avant'], ['arriere', 'Arrière'], ['pignon-g', 'Pignon G'], ['pignon-d', 'Pignon D']], e.fac) + '<div class="gd-liste">' + gdBt('bump', 'Ajouter un décroché', '', pmLen(pm.poly, i) < 600 ? ' disabled' : '') + gdBt('cut', 'Couper la maison en deux<small>l’autre moitié est au voisin</small>', '', pmLen(pm.poly, i) < 1000 ? ' disabled' : '') + gdBt('zone', 'Mettre un garage ou une véranda à part<small>avec sa propre finition</small>') + gdBt('drop', 'Retirer ce trait', '', dr ? '' : ' disabled') + (pm.avant ? gdBt('entier', 'Remettre la maison entière') : '') + '</div>', '', go('Revenir à la longueur')); }
      if (GD.al) return C('ko', 'Vérifie ' + T, '', '<div class="gd-ko"><b>' + GD.al.t + '</b>' + GD.al.p + '</div>', gdBt('garde', 'C’est bien ça, je garde ' + gdF(GD.al.v) + ' m'), go('Corriger ' + T));
      const tape = GD.val != null, v = tape ? gdNum(GD.val) : mes ? e.cote : 0, same = !tape && mes, bad = !tape && pmBad(pm, i);
      return C(bad ? 'ko' : '', 'Longueur de ' + T + ' ?', (gdFac(e.fac) || 'Façade à préciser') + '. ' + (bad ? '<b class="gd-r">Impossible avec les autres longueurs.</b>' : e.coteAuto && tw >= 0 && !tape ? '<b class="gd-v">Reprise de ' + TL[tw] + ', en face.</b>' : 'Au cadastre : ' + gdF(gdCad(pm, i)) + ' m'), gdVal(tape ? GD.val : mes ? gdF(e.cote) : '', 'm', same) + gdPave + '<div class="gd-rec"><small>Ce mur reçoit</small>' + gdSeg('fin', [['non', 'Rien'], ['ite', 'ITE'], ['d3', 'Enduit']], e.fin) + '</div>',
        gdBt('passe', 'Pas mesurée') + gdBt('plus', 'Autre chose'), go(v > 0 ? (same ? 'C’est bon, ' : 'Valider, ') + puis : 'Tape la longueur', !(v > 0))); }
    if (q.k === 'pos') { const SP = pmSnapPairs(pm).filter(x => x.dist > 2).length, A = pm.adj, dec = A ? (() => { const c = pmCentroid(pm.poly), co = Math.cos(-A.a), si = Math.sin(-A.a), x = c[0] - A.t[0], y = c[1] - A.t[1]; return Math.hypot(c[0] - (co * x - si * y), c[1] - (si * x + co * y)) / 10; })() : 0, b = (m, t, l) => gdBt('mv', t, 'gd-fl', ' data-v="' + m + '" aria-label="' + l + '"');
      return C('', 'La maison est-elle bien placée ?', 'Glisse-la au doigt, ou pousse-la avec les flèches.', '<div class="gd-croix">' + b('RL', '⟲', 'Tourner à gauche') + b('U', '▲', 'Vers le haut') + b('RR', '⟳', 'Tourner à droite') + b('L', '◀', 'Vers la gauche') + gdBt('pas', GD.pas + ' cm', 'gd-pas', ' aria-label="Pas des flèches"') + b('R', '▶', 'Vers la droite') + '<i></i>' + b('D', '▼', 'Vers le bas') + '<i></i></div><div class="' + (A ? 'gd-ok' : 'gd-gris') + '">' + (pm.snapMsg ? esc(pm.snapMsg.replace(/^🧲 /, '')) : A ? 'Déplacée de ' + String(Math.round(dec)) + ' cm' + (Math.abs(A.a) > 1e-3 ? ', tournée de ' + (Math.round(Math.abs(A.a) * 1800 / Math.PI) / 10 + '').replace('.', ',') + '°' : '') + ' depuis le cadastre.' : 'Elle est où le cadastre l’a mise.') + '</div>',
        (SP ? gdBt('colle', 'Coller à la limite') : '') + (A ? gdBt('origine', 'Remettre comme avant') : ''), go('Oui, ' + puis)); }
    if (q.k === 'ep') { const tape = GD.val != null, cm = q.v === 'd3' ? 100 * M.d3 : 100 * M.ite; return C('', q.v === 'd3' ? 'Épaisseur de l’enduit ?' : 'Épaisseur de l’ITE ?', (q.v !== 'd3' && iteDit(M) ? iteDit(M) + '. ' : '') + 'La même sur tous les murs concernés.', gdVal(tape ? GD.val : String(Math.round(cm * 10) / 10).replace('.', ','), 'cm', !tape) + gdPave, '', go(tape && !(gdNum(GD.val) > 0) ? 'Tape l’épaisseur' : 'Valider', tape && !(gdNum(GD.val) > 0))); }
    // récapitulatif : une ligne par réponse, la toucher la rouvre
    const L = gdListe(pm), rest = L.filter(x => !gdFait(pm, x)), inc = pmIncoh(pm), badT = pm.edges.map((e, i) => i).filter(i => pmBad(pm, i)), RD = pmRoads(pm), em = G0.emp, k2 = v => gdF(v) + ' m²', lig = (qk, i, et, t, s) => '<button type="button" data-g="voir" data-k="' + qk + '" data-i="' + (i == null ? '' : i) + '" class="' + et + '"><i>' + (et === 'ok' ? '✓' : et === 'ko' ? '!' : '') + '</i><b>' + t + '</b><span>' + s + '</span></button>';
    const finT = i => ({ ite: 'ITE', d3: 'enduit', non: 'rien' })[pmEdgeFin(pm, i)] || '', st = x => gdFait(pm, x) ? 'ok' : 'todo', incI = {}; inc.forEach(g => g.A.concat(g.B).forEach(i => { incI[i] = 1; }));
    const lignes = lig('front', null, st({ k: 'front' }), 'Façade avant', (() => { const i = pmOrder(pm).find(j => pm.edges[j].fac === 'avant'); return i == null ? 'à choisir' : TL[i]; })()) + (gdMine(pm).length ? lig('rue', null, st({ k: 'rue' }), 'Rue', RD.length ? RD.map(r => esc(r.nom || 'sans nom')).join(', ') : st({ k: 'rue' }) === 'ok' ? 'aucune' : 'à indiquer') : '') +
      L.filter(x => x.k === 't').map(x => { const e = pm.edges[x.i], ok = st(x); return lig('t', x.i, badT.includes(x.i) || incI[x.i] ? 'ko' : ok, TL[x.i], (ok === 'ok' ? (e.cote > 0 ? '' : '≈ ') + gdF(e.cote > 0 ? e.cote : pmLen(pm.poly, x.i) / 1000) + ' m' + (e.cote > 0 ? '' : Math.abs(pmLen(pm.poly, x.i) / 1000 - gdCad(pm, x.i)) < 0.02 ? ', cadastre' : ', calculé') : 'à mesurer') + ' · ' + finT(x.i)); }).join('') + lig('pos', null, st({ k: 'pos' }), 'Position', pm.adj ? 'ajustée' : 'celle du cadastre') +
      (pm.edges.some(e => e.fin === 'ite') ? lig('ep', 'ite', 'ok', 'ITE', String(Math.round(M.ite * 1000) / 10).replace('.', ',') + ' cm') : '') + (pm.edges.some(e => e.fin === 'd3') ? lig('ep', 'd3', 'ok', 'Enduit', String(Math.round(M.d3 * 1000) / 10).replace('.', ',') + ' cm') : '');
    const rev = rest.length ? -1 : gdRevoir(pm);   // deux murs qui ne collent pas : le bouton du bas y ramène, valider passe en second
    const ko = badT.length ? '<div class="gd-ko"><b>La maison ne se ferme pas</b>Vérifie ' + badT.map(i => TL[i]).join(', ') + '.</div>' : inc.map(g => '<div class="gd-ko"><b>' + Math.round(Math.abs(g.sa - g.sb) * 100) + ' cm d’écart entre deux murs face à face</b>' + g.A.map(i => TL[i]).join(' + ') + ' ' + gdF(g.sa) + ' m, ' + g.B.map(i => TL[i]).join(' + ') + ' ' + gdF(g.sb) + ' m.</div>').join('');
    return C(fige ? 'gris' : rest.length ? '' : ko ? 'ko' : 'ok', fige ? 'Plan masse figé' : rest.length ? 'Il reste ' + rest.length + ' question' + (rest.length > 1 ? 's' : '') : pm.ok && !pm.dirty ? 'Plan masse validé' : ko ? 'Une longueur à revoir' : 'Tout est bon ?', fige ? 'Il est en attente de validation : on peut le regarder.' : 'Touche une ligne pour la changer.', ko + '<div class="gd-recap">' + lignes + '</div>' + (rest.length ? '' : em && em.src === 'pm' && !pm.dirty ? '<div class="gd-emp"><small>Emprise au sol, avant et après travaux</small><b>' + k2(em.avant) + '</b><i>→</i><b>' + k2(em.apres) + '</b></div>' : '<div class="gd-emp"><small>Emprise au sol, avant travaux</small><b>' + k2(Math.abs(pm.poly.reduce((t, a, j) => { const b = pm.poly[(j + 1) % pm.poly.length]; return t + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2e6) + '</b></div>'), fige ? '' : gdBt('tout', 'Tous les réglages') + (rev >= 0 ? gdBt('quand', 'Valider quand même') : ''), fige ? '' : go(rest.length ? 'Reprendre : ' + (rest[0].k === 't' ? TL[rest[0].i] : rest[0].k === 'rue' ? 'la rue' : rest[0].k === 'pos' ? 'la position' : 'la façade avant') : pm.ok && !pm.dirty ? 'Continuer vers les façades' : rev >= 0 ? 'Revoir ' + TL[rev] : 'Valider le plan masse'));
  }
  // Le mur à revérifier en premier : de tous ceux qui ne collent pas entre eux, celui qui s'éloigne le plus du cadastre.
  function gdRevoir(pm) {
    if (pm.ok && !pm.dirty) return -1; const L = pm.edges.map((x, i) => i).filter(i => pmBad(pm, i)); if (!L.length) pmIncoh(pm).forEach(g => L.push(...g.A.concat(g.B)));
    const ec = i => { const c = pm.edges[i].cote; return c > 0 ? Math.abs(c - gdCad(pm, i)) : 0; }; return L.length ? L.reduce((a, i) => ec(i) > ec(a) + 0.001 ? i : a) : -1;
  }
  function gdRend(host, bridge, G0) {
    const pm = G0.pm, doc = host.ownerDocument, HC = doc.documentElement.classList, fige = HC.contains('qt-gele');
    if (GD.pm !== pm) { Object.assign(GD, { pm, q: null, val: null, al: null, plus: false, front: -1, chg: false, mais: null, rue: null, prop: false, vb: null, ch: '' }); pmEd = null; }
    if (GD.q && GD.q.k === 't' && !pm.edges[GD.q.i]) GD.q = null; if (pmEd && !pm.edges[pmEd.e]) pmEd = null;
    const L = gdListe(pm), q = fige ? { k: 'fin' } : GD.q || gdSuite(pm) || { k: 'fin' }, cle = q.k + (q.i == null ? '' : q.i);
    if (GD.cle !== cle) { GD.cle = cle; GD.val = GD.al = null; GD.plus = false; GD.chg = false; if (GD.zone !== (q.k === 'rue' || q.k === 'pos')) { GD.zone = q.k === 'rue' || q.k === 'pos'; GD.vb = null; }   // le cadrage ne bouge que quand on passe de la maison au terrain
      if (q.k === 't' && pmLen(pm.poly, q.i) < 1200) GD.vb = null; const av = pmOrder(pm).find(i => pm.edges[i].fac === 'avant'); GD.front = q.k === 'front' && av != null ? av : -1;
      if (q.k === 'rue') { const V = pm.voirie || []; GD.rue = V.length ? V.map(v => Object.assign({}, v)) : gdFait(pm, q) ? [] : gdRueProp(pm); GD.prop = !V.length && GD.rue.length > 0; } else { GD.rue = null; GD.prop = false; } }
    const W = host.clientWidth || 1000, H = host.clientHeight || 680, cote = W >= 860 && W > H * 0.95, gauche = HC.contains('qt-gauche'), n = L.findIndex(x => x.k === q.k && x.i === q.i);
    const k = gdCarte(pm, G0, q, fige), cu = bridge.canUndo ? bridge.canUndo() : [0, 0], pt = L.map((x, j) => '<i class="' + (j === n ? 'cur' : gdFait(pm, x) ? 'ok' : '') + '"></i>').join('');
    host.dataset.pgst = 'masse'; host.innerHTML = '<div class="gd ' + (cote ? 'cote' : W >= 640 ? 'bas' : 'bas etroit') + (gauche ? ' g' : '') + (pmFull ? ' pm-fullw' : '') + '" data-q="' + cle + '"><div class="gd-plan"></div>' +
      '<div class="gd-haut">' + gdBt('recap', '<b>' + (n >= 0 && !pmEd ? 'Question ' + (n + 1) + ' sur ' + L.length : 'Plan masse') + '</b><span>' + pt + '</span>', 'gd-pil', ' aria-label="Voir toutes les réponses"') + (fige ? '' : '<span class="gd-an">' + gdBt('ann', '↶', '', (cu[0] ? '' : ' disabled') + ' aria-label="Annuler"') + gdBt('ret', '↷', '', (cu[1] ? '' : ' disabled') + ' aria-label="Rétablir"') + '</span>') + '</div>' +
      '<div class="gd-vues">' + gdBt('vMaison', 'Maison') + (gdMine(pm).length ? gdBt('vTerrain', 'Terrain') : '') + gdBt('plein', '⛶', 'gd-pl', ' aria-label="Plein écran"') + '</div><aside class="gd-carte ' + k.c + '">' + k.h + '</aside></div>';
    const g = host.firstChild, carte = g.querySelector('.gd-carte'), plan = g.querySelector('.gd-plan'), cw = carte.offsetWidth, ch = carte.offsetHeight, lib = cote ? { l: gauche ? cw + 28 : 14, r: gauche ? 14 : cw + 28, t: 62, b: 58 } : { l: 10, r: 10, t: 58, b: ch + 18 };
    g.style.setProperty('--gc', (cote ? 0 : ch) + 'px'); const qd = pmEd || GD.plus ? { k: 't', i: pmEd ? pmEd.e : q.i } : q;
    const dess = () => { const r = gdSvg(pm, G0, W, H, lib, qd); GD.D = r.D; GD.LAB = r.LAB; return r.h; };
    plan.innerHTML = '<svg class="pm-svg gd-svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">' + dess() + '</svg>'; fullSync(host);
    gdLie(host, bridge, G0, { g, q, W, H, dess, fige, nx: gdSuite(pm, q) });
    if (!host.__gdRO && doc.defaultView.ResizeObserver) { let w0 = W, h0 = H; host.__gdRO = new doc.defaultView.ResizeObserver(() => { const G1 = bridge.data(); if (!host.clientWidth || (Math.abs(host.clientWidth - w0) < 2 && Math.abs(host.clientHeight - h0) < 2)) return; w0 = host.clientWidth; h0 = host.clientHeight; if (gdOn(bridge, G1) && !(doc.activeElement && doc.activeElement.matches('.gd input'))) render(host, bridge); }); host.__gdRO.observe(host); }
  }
  function gdLie(host, bridge, G0, X) {
    const pm = G0.pm, { g, q, W, H, dess, fige } = X, svg = g.querySelector('.gd-svg'), doc = host.ownerDocument, re = () => render(host, bridge), chg = () => { pm.dirty = true; re(); bridge.change(); }, vers = nq => { GD.q = nq; pmEd = null; GD.mais = null; re(); };
    const dis = t => { const d = doc.createElement('div'); d.className = 'pg-toast'; d.textContent = t; host.appendChild(d); setTimeout(() => d.remove(), 2600); }, i = q.i;
    const pose = v => { pmSetCoteTw(pm, i, v); gdNote(pm).e[i] = 1; GD.val = GD.al = GD.q = null; chg(); };
    const tente = v => { const e = pm.edges[i]; if (e.cote > 0 && Math.abs(e.cote - v) < 0.001 && !pmBad(pm, i)) { e.coteAuto = false; gdNote(pm).e[i] = 1; GD.val = GD.q = null; chg(); return true; } const d = gdDoute(pm, i, v); if (d) { GD.al = d; re(); return false; } pose(v); return true; };
    const edOk = () => { const t = pmEd; gdFige(pm); let ok = false; if (t.k === 'cut') ok = pmCutDo(pm, t); else { const b = pmBumpV(pm, t); ok = !!b && pmRebuild(pm, b.V); } if (!ok) { dis('Impossible à cet endroit'); return; } pmEd = null; GD.val = GD.vb = GD.q = null; GD.cle = ''; dis(t.k === 'cut' ? 'Maison coupée : le mur entre les deux est mitoyen' : 'Décroché ajouté'); chg(); };
    const edDef = k => { const l = pmLen(pm.poly, i) / 1000; GD.val = null; GD.plus = false; GD.vb = null; if (k === 'cut') { GD.ch = 'mine'; pmEd = { k, e: i, d: Math.round(l * 50) / 100, from: 'a', keep: 'a' }; } else { const w = Math.round(Math.max(0.3, l / 3) * 10) / 10; GD.ch = 'w'; pmEd = { k, e: i, x: Math.round((l - w) * 5) / 10, w, p: 1, from: 'a', out: true }; } re(); };
    const A = {
      go: () => {
        if (pmEd) { const b = pmEd.k === 'cut' ? pmCutGeo(pm, pmEd) : pmBumpV(pm, pmEd); if (!b) { pmEd = null; re(); } else edOk(); return; }
        if (GD.mais != null) { const k = GD.mais; if (k < 0) return; Object.assign(GD, { mais: null, q: null, cle: '' }); bridge.pmHouse && bridge.pmHouse(k); return; }
        if (GD.plus) { GD.plus = false; re(); return; } if (GD.al) { GD.val = ''; GD.al = null; re(); return; }
        if (q.k === 'front') { const f = GD.front; if (f < 0) return; GD.q = null; if (GD.chg || pm.edges[f].fac !== 'avant') { pm.edges.forEach(e => { e.facAuto = true; }); pm.edges[f].fac = 'avant'; pmAutoFac(pm, f); pm.edges[f].facAuto = false; pmAutoFin(G0, pm); chg(); } else re(); return; }
        if (q.k === 'rue') { pm.voirie = GD.rue || []; gdNote(pm).r = 1; GD.q = null; chg(); return; }
        if (q.k === 't') { const v = GD.val != null ? gdNum(GD.val) : pm.edges[i].cote; if (v > 0) tente(v); return; }
        if (q.k === 'pos') { gdNote(pm).p = 1; delete pm.snapMsg; GD.q = null; chg(); return; }
        if (q.k === 'ep') { const v = GD.val != null ? gdNum(GD.val) : 0; GD.q = null; if (v > 0) { G0.maison[q.v === 'd3' ? 'd3' : 'ite'] = v / 100; chg(); } else re(); return; }
        if (X.nx) { vers(X.nx); return; } const rv = gdRevoir(pm); if (rv >= 0) { vers({ k: 't', i: rv }); return; } A.quand(); }, quand: () => { pmNext = true; bridge.pmValidate && bridge.pmValidate(); },
      recap: () => vers({ k: 'fin' }), voir: b => { const k = b.dataset.k; vers(k === 'ep' ? { k, v: b.dataset.i } : k === 't' ? { k, i: +b.dataset.i } : { k }); }, tout: () => { GD.tout = true; re(); }, ann: () => bridge.undo && bridge.undo(-1), ret: () => bridge.undo && bridge.undo(1),
      vMaison: () => { GD.vb = gdCadre(pm.poly, X, 62); re(); }, vTerrain: () => { GD.vb = gdCadre(pm.poly.concat(...gdMine(pm)), X, 40); re(); }, plein: () => { pmFull = !pmFull; re(); },
      mais: () => { GD.mais = -1; GD.vb = null; re(); }, maisNon: () => { GD.mais = null; re(); }, rueNon: () => { GD.rue = []; GD.prop = false; re(); },
      fin: b => { const e = pm.edges[i]; if (e.fin === b.dataset.v) return; e.fin = b.dataset.v; e.finAuto = false; chg(); }, fac: b => { const e = pm.edges[i]; e.fac = b.dataset.v; e.facAuto = false; pmAutoFin(G0, pm); chg(); }, plus: () => { GD.plus = true; GD.val = null; re(); },
      passe: () => { if (pm.edges[i].cote > 0) pmClearCote(pm, i); gdNote(pm).e[i] = 1; GD.val = GD.q = null; chg(); }, garde: () => { if (GD.al) pose(GD.al.v); },
      bump: () => edDef('bump'), cut: () => edDef('cut'), drop: () => { const V = pmDropV(pm, i); if (!V) return; gdFige(pm); if (pmRebuild(pm, V)) { GD.q = null; GD.cle = ''; dis('Trait retiré, ↶ pour le remettre'); chg(); } }, entier: () => { if (pmCutUndo(pm)) { if (pm.q) pm.q.e = {}; GD.q = null; GD.cle = ''; chg(); } },
      zone: () => { const l = pmLen(pm.poly, i) / 1000; if (!(l > 0.8)) return; pm.zones = pm.zones || []; pm.zones.push({ e: i, d: Math.round(Math.min(3, l / 2) * 100) / 100, from: 'a', nature: 'garage', note: '', fin: 'non' }); pmSel = i; GD.tout = true; chg(); },
      ch: b => { GD.ch = b.dataset.v; GD.val = null; re(); }, non: () => { pmEd = null; GD.val = null; re(); }, out: b => { pmEd.out = b.dataset.v === '1'; GD.val = null; re(); }, swap: () => { const c = pmCutGeo(pm, pmEd); if (!c) return; pmEd.keep = pmEd.keep === 'b' ? 'a' : 'b'; pmEd.d = Math.round((c.L / 1000 - c.d) * 100) / 100; pmEd.from = pmEd.keep; delete pmEd.tape; GD.val = null; re(); },
      from: () => { const b = pmBumpV(pm, pmEd); if (!b) return; pmEd.x = Math.round((b.L - b.x0 - b.w) * 100) / 100; pmEd.from = pmEd.from === 'b' ? 'a' : 'b'; GD.val = null; re(); },
      mv: b => { const m = b.dataset.v, d = 10 * GD.pas, a = 0.1 * GD.pas * Math.PI / 180; delete pm.snapMsg; pmMove(pm, G0, m === 'RL' ? a : m === 'RR' ? -a : 0, m === 'L' ? -d : m === 'R' ? d : 0, m === 'U' ? d : m === 'D' ? -d : 0); chg(); }, pas: () => { GD.pas = { 1: 5, 5: 20 }[GD.pas] || 1; re(); }, origine: () => { delete pm.snapMsg; if (pmMoveReset(pm, G0)) chg(); },
      colle: () => { const r = pmSnap(pm, G0); pm.snapMsg = r ? r.n + ' mur' + (r.n > 1 ? 's' : '') + ' posé' + (r.n > 1 ? 's' : '') + ' sur la limite.' : 'Aucun mur assez près d’une limite.'; chg(); } };
    g.addEventListener('click', ev => { const b = ev.target.closest('[data-g]'); if (b && !b.disabled && A[b.dataset.g]) A[b.dataset.g](b); });
    g.querySelectorAll('[data-gn]').forEach(el => { el.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); el.blur(); } }); el.addEventListener('change', () => { const r = pmRoads(Object.assign({}, pm, { voirie: GD.rue || [] }))[+el.dataset.gn]; if (r) r.segs.forEach(z => { z.nom = el.value.trim(); }); re(); }); });
    // pavé : un chiffre dès que le doigt se pose. La carte n'est pas redessinée pendant la frappe.
    const maj = () => { const c = gdCarte(pm, G0, q, fige), t = doc.createElement('div'); t.innerHTML = c.h; ['.gd-val', '.gd-ch', '.gd-go'].forEach(s => { const a = g.querySelector(s), b = t.querySelector(s); if (a && b) a.replaceWith(b); }); };
    const touche = k => { let t = GD.val; if (t == null) t = k === '⌫' ? '' : k === ',' ? '0,' : k; else if (k === '⌫') t = t.slice(0, -1); else if (k === ',') t = t.includes(',') ? t : (t || '0') + ','; else t = t === '0' ? k : /,\d\d$/.test(t) || t.length > 6 ? t : t + k; GD.val = t;
      if (pmEd) { const v = gdNum(t); if (v > 0 || (GD.ch === 'x' && t !== '')) { if (GD.ch === 'mine') { pmEd.from = pmEd.keep; pmEd.d = v; } else pmEd[GD.ch] = v; (pmEd.tape = pmEd.tape || {})[GD.ch] = 1; svg.innerHTML = dess(); } } maj(); };
    host.__gdT = k => { if (!g.isConnected || !g.querySelector('.gd-pave')) return false; if (k === 'Enter') A.go(); else touche(k); return true; };
    const pv = g.querySelector('.gd-pave'); if (pv) { let der = 0; const f = e => { const b = e.target.closest('[data-gk]'); if (!b) return; e.preventDefault(); if (e.type === 'click' && Date.now() - der < 700) return; der = Date.now(); b.classList.add('bas'); setTimeout(() => b.classList.remove('bas'), 130); touche(b.dataset.gk); }; pv.addEventListener('pointerdown', f); pv.addEventListener('click', f); }
    if (!host.__gdK) { host.__gdK = 1; doc.addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey || (e.target.matches && e.target.matches('input,select,textarea')) || !host.__gdT) return; const k = /^\d$/.test(e.key) ? e.key : e.key === ',' || e.key === '.' ? ',' : e.key === 'Backspace' ? '⌫' : e.key === 'Enter' ? 'Enter' : ''; if (k && host.__gdT(k)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true); }
    // ----- le doigt sur le plan : toucher = répondre, glisser = déplacer la vue (ou la maison), pincer = zoomer
    const D = () => GD.vb || GD.D, mm = (x, y) => { const r = svg.getBoundingClientRect(), v = D(), c = GD.D; return [v.cx + (x - r.left - c.Cx) / v.s, v.cy - (y - r.top - c.Cy) / v.s]; };
    const cadre = () => { const d = GD.D, v = D(), z = d.s; svg.setAttribute('viewBox', [d.Cx + (v.cx - d.cx - d.Cx / v.s) * z, d.Cy + (d.cy - v.cy - d.Cy / v.s) * z, W * z / v.s, H * z / v.s].map(x => x.toFixed(2)).join(' ')); };
    const net = () => { svg.innerHTML = dess(); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); };
    const surMur = (x, y, tol) => { const r = svg.getBoundingClientRect(), px = x - r.left, py = y - r.top, l = (GD.LAB || []).find(z => Math.abs(px - z.x) < z.w / 2 + 6 && Math.abs(py - z.y) < z.h / 2 + 6); if (l) return l.i; const c = mm(x, y), s = D().s, P = pm.poly; let bi = -1, bd = 1e9; P.forEach((a, k) => { const d = gdDist(c, a, P[(k + 1) % P.length]) * s - (pmLen(P, k) * s < 40 ? 6 : 0); if (d < bd) { bd = d; bi = k; } }); return bd < tol ? bi : -1; };
    svg.addEventListener('wheel', ev => { ev.preventDefault(); const c = mm(ev.clientX, ev.clientY), v = D(), f = ev.qtScale || (ev.deltaY > 0 ? 1 / 1.18 : 1.18), s = Math.max(0.0008, Math.min(0.4, v.s * f)), z = v.s / s; GD.vb = { cx: c[0] + (v.cx - c[0]) * z, cy: c[1] + (v.cy - c[1]) * z, s }; cadre(); clearTimeout(host.__gdZ); host.__gdZ = setTimeout(() => { if (svg.isConnected && !host.__pmPan) net(); }, 160); }, { passive: false });
    svg.addEventListener('click', ev => { if (fige || host.__gdGl) return; const x = ev.clientX, y = ev.clientY, c = mm(x, y), s = D().s;
      if (pmEd) { if (!ev.target.closest('[data-ed]')) { pmEdTo(pm, pmEd, c, 'tap'); GD.val = null; re(); } return; }
      if (GD.mais != null) { const B = (pm.ctx || {}).bat || [], k = B.findIndex((L, n) => (!pm.batRaw || pm.batRaw[n]) && (pmInP(c[0], c[1], L) || L.some((a, j) => gdDist(c, a, L[(j + 1) % L.length]) * s < 14))); if (k >= 0) { GD.mais = k; re(); } return; }
      if (q.k === 'front') { const k = surMur(x, y, 46); if (k >= 0 && !pm.edges[k].mit) { GD.chg = pm.edges[k].fac !== 'avant' || GD.chg; GD.front = k; re(); } return; }
      if (q.k === 'rue') { let b = null, bd = 34; gdMine(pm).forEach(pl => pl.forEach((a, j) => { const e = pl[(j + 1) % pl.length], d = gdDist(c, a, e) * s; if (d < bd) { bd = d; b = [a, e]; } })); if (!b) return; const k = GD.rue.findIndex(v => pmSameSeg(v, b[0], b[1])); if (k >= 0) GD.rue.splice(k, 1); else GD.rue.push({ a: b[0].slice(), b: b[1].slice(), nom: '' }); GD.prop = false; re(); return; }
      if (q.k === 'pos') return; const k = surMur(x, y, 34); if (k < 0 || pm.edges[k].mit || (q.k === 't' && q.i === k)) return;
      if (q.k === 't' && GD.val != null && !GD.al && gdNum(GD.val) > 0) { const v = gdNum(GD.val), d = gdDoute(pm, i, v); if (d) { GD.al = d; re(); return; } pmSetCoteTw(pm, i, v); gdNote(pm).e[i] = 1; pm.dirty = true; GD.val = null; GD.q = { k: 't', i: k }; chg(); return; }   // une longueur tapée puis un autre mur touché : elle est gardée
      vers({ k: 't', i: k }); });
    svg.addEventListener('mousedown', ev => { if (ev.button !== 0 && ev.button !== 1) return; ev.preventDefault(); const h = !fige && ev.button === 0 && pmEd && ev.target.closest('[data-ed]'), dep = !fige && !h && ev.button === 0 && q.k === 'pos' && pmInP(...mm(ev.clientX, ev.clientY), pm.poly); let sx = ev.clientX, sy = ev.clientY, m = false; const c0 = mm(sx, sy), t0 = pmEd && Object.assign({}, pmEd); host.__pmPan = 1;
      const mv = e => { const dx = e.clientX - sx, dy = e.clientY - sy; if (!m && Math.hypot(dx, dy) < 4) return; m = true; if (h) { pmEdTo(pm, pmEd, mm(e.clientX, e.clientY), h.dataset.ed, c0, t0); GD.val = null; svg.innerHTML = dess(); return; } sx = e.clientX; sy = e.clientY; const v = D(); if (dep) { GD.vb = { cx: v.cx, cy: v.cy, s: v.s }; delete pm.snapMsg; pmMove(pm, G0, 0, dx / v.s, -dy / v.s); svg.innerHTML = dess(); return; } GD.vb = { cx: v.cx - dx / v.s, cy: v.cy + dy / v.s, s: v.s }; cadre(); };
      const up = () => { host.__pmPan = 0; doc.removeEventListener('mousemove', mv); doc.removeEventListener('mouseup', up); if (!m) return; host.__gdGl = 1; setTimeout(() => { host.__gdGl = 0; }, 60); if (dep) chg(); else if (h) re(); else if (svg.isConnected) net(); }; doc.addEventListener('mousemove', mv); doc.addEventListener('mouseup', up); });
  }
  const gdDist = (c, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy || 1, k = Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / l)); return Math.hypot(c[0] - a[0] - dx * k, c[1] - a[1] - dy * k); };
  const gdCadre = (L, X, mg) => { const d = GD.D, x0 = Math.min(...L.map(p => p[0])), x1 = Math.max(...L.map(p => p[0])), y0 = Math.min(...L.map(p => p[1])), y1 = Math.max(...L.map(p => p[1])), w = 2 * Math.min(d.Cx, X.W - d.Cx), h = 2 * Math.min(d.Cy, X.H - d.Cy); return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, s: Math.min((w - 2 * mg) / (x1 - x0), (h - 2 * mg) / (y1 - y0), 0.075) }; };
  function hot(host, v, i) {   // menuiserie survolée sur le plan -> sa ligne du tableau en surbrillance
    if (!host) return; host.querySelectorAll('.pg-mc.pg-hot').forEach(r => r.classList.remove('pg-hot')); host.querySelectorAll('.pg-shb.on').forEach(b => b.classList.remove('on'));
    if (v != null && v === curView) host.querySelectorAll('.pg-shb[data-mi="' + i + '"]').forEach(b => b.classList.add('on'));
    if (v == null || v !== curView) return; const r = host.querySelector('.pg-mc[data-i="' + i + '"]'); if (r) { r.classList.add('pg-hot'); if (r.scrollIntoViewIfNeeded) r.scrollIntoViewIfNeeded(false); }
  }
  root.QCAD_PLANS_UI = { forceur, lucLh, lucFens, mTient, ITE_ENDUIT, heOf, egout2, gutF, gutGet, gutSet, solF, solSuit, egToit, mpApply, mpRead, mpLier, mpNew, MP_D, lierPaire, lierEsc, encDe, encS, encAv, encAp, encBas, encPut, modVu, modDe, bordFini, PIERRE_N, stairOnto, renfA, annPose, annAimant, finRang, pmEdgeKeys, pmDim, maisonDim, zonesForme, objSplice, lucNu, lucHd, lucPt, lucMur, FAC_O, facParts, roofProf, roofOpt, roofCut, profZ, COUVS, COUV_PAT, annGlue, stairOnto, stairsFollow, barsFollow, blockRoot, blockOf, partsSync, partsSyncAll, partsOf, OBJ_COL, roofFn, roofFrame, roofDefaults, ROOF_O, MATS, pmMove, pmMoveReset, pmSnap, pmSnapPairs, dpCheck, dpOk, pretState, goStep: k => { if (k !== curStep) pmEd = null; curStep = k; stepPicked = true; }, unfull: () => { if (!pmFull) return; const d = document.documentElement; fullSync(d, true); }, guide: on => { GD.tout = !on; }, tabOpen: (G0, step, k) => { let WW = TBW.get(G0); if (!WW) TBW.set(G0, WW = {}); const W = WW[step] || (WW[step] = { done: {}, open: undefined }); W.open = k; if (step === 'maison') { W.done.style = true; maisonVue = 'facade'; } }, step: () => curStep, goView: v => { if (OPP[v]) curView = v; }, pretSig, objExt, hot, render, refreshShot, apply1pan, low1, pmNorms, pmAutoFac, pmAutoFin, pmSetCote, pmSetCoteTw, pmClearCote, pmTwin, pmIncoh, pmLen, pmLimits, pmRoads, pmZoneGeo, pmRebuild, pmCutGeo, pmCutDo, pmCutUndo, pmBumpV, pmDropV, pmFacOf, pmEdTo, murForme, secHe, secHf, pmVirt, pmEdgeFin, zoneName, ZONE_NAT, volAfter, refreshNotes, defaults, row, PG_VIEWS, FAC_TYPES, FAC_MDEF, OPP, NEI, boxesOf, facesOf, runMatch, checkRep, visible, objRect, objRun, objNew, objParts, OBJ_K, pmExtras, natDefaults, INDEP };
})(typeof window !== 'undefined' ? window : globalThis);
