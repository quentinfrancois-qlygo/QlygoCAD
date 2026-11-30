/* QlygoCAD — engine/snap.js
 * "Automatismes de précision" façon AutoCAD. Fonctions PURES (aucune dépendance
 * au Canvas ni à Electron).
 *   - query()      : accrochage aux objets (extrémité, milieu, intersection,
 *                    perpendiculaire) + grille, avec priorités.
 *   - constrain()  : contrainte d'angle (Ortho 90° / Polaire 45°).
 *   - alongDir()   : point à une DISTANCE donnée dans la direction courante
 *                    (saisie de la cote au clavier).
 * Toutes les coordonnées sont en MILLIMÈTRES RÉELS.
 */
(function (root) {
  const S = {};

  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  // Pied de la perpendiculaire de P sur le segment [A,B] (borné au segment)
  function perpFoot(P, A, B) {
    const dx = B.x - A.x, dy = B.y - A.y;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return null;
    let t = ((P.x - A.x) * dx + (P.y - A.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return { x: A.x + t * dx, y: A.y + t * dy };
  }

  // Intersection de deux segments [A,B] et [C,D] (null si pas de croisement)
  function segInter(A, B, C, D) {
    const r = { x: B.x - A.x, y: B.y - A.y };
    const s = { x: D.x - C.x, y: D.y - C.y };
    const denom = r.x * s.y - r.y * s.x;
    if (Math.abs(denom) < 1e-9) return null; // parallèles
    const t = ((C.x - A.x) * s.y - (C.y - A.y) * s.x) / denom;
    const u = ((C.x - A.x) * r.y - (C.y - A.y) * r.x) / denom;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return { x: A.x + t * r.x, y: A.y + t * r.y };
  }

  // Liste des segments [A,B] de la scène
  function segments(scene) {
    const out = [];
    for (const e of scene.entities) {
      if (e.type === 'image' || e.type === 'text') continue;
      const p = e.points;
      for (let i = 1; i < p.length; i++) out.push([p[i - 1], p[i]]);
      if (e.closed && p.length > 2) out.push([p[p.length - 1], p[0]]);
    }
    return out;
  }

  /* query(scene, pt, tolMm, opts) -> {x,y,type} ou null
   * opts: { from, grid, gridStepMm, types:{end,mid,inter,perp,grid} (tous true par défaut) }
   * Priorité : extrémité > intersection > milieu > perpendiculaire > grille.
   */
  S.query = function (scene, pt, tolMm, opts) {
    opts = opts || {};
    const want = opts.types || {};
    const on = k => want[k] !== false;
    const segs = segments(scene);
    const cands = [];

    if (on('end')) {
      for (const [a, b] of segs) {
        cands.push({ p: a, type: 'end', pr: 1 });
        cands.push({ p: b, type: 'end', pr: 1 });
      }
    }
    if (on('inter')) {
      for (let i = 0; i < segs.length; i++)
        for (let j = i + 1; j < segs.length; j++) {
          const x = segInter(segs[i][0], segs[i][1], segs[j][0], segs[j][1]);
          if (x) cands.push({ p: x, type: 'inter', pr: 2 });
        }
    }
    if (on('mid')) {
      for (const [a, b] of segs)
        cands.push({ p: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, type: 'mid', pr: 3 });
    }
    if (on('center')) {   // centre des cercles / arcs
      for (const e of scene.entities) if (e.center) cands.push({ p: { x: e.center.x, y: e.center.y }, type: 'center', pr: 2 });
    }
    if (on('quadrant')) { // quadrants (0/90/180/270°) des cercles — pr 1 : à égalité avec les extrémités,
      // le plus proche gagne, donc on s'accroche au quadrant EXACT plutôt qu'au sommet polygonal voisin.
      for (const e of scene.entities) if (e.center && e.r) { const c = e.center, r = e.r;
        cands.push({ p: { x: c.x + r, y: c.y }, type: 'quadrant', pr: 1 }); cands.push({ p: { x: c.x - r, y: c.y }, type: 'quadrant', pr: 1 });
        cands.push({ p: { x: c.x, y: c.y + r }, type: 'quadrant', pr: 1 }); cands.push({ p: { x: c.x, y: c.y - r }, type: 'quadrant', pr: 1 }); }
    }
    if (on('perp') && opts.from) {
      for (const [a, b] of segs) {
        const f = perpFoot(opts.from, a, b);
        if (f) cands.push({ p: f, type: 'perp', pr: 4 });
      }
    }
    // "Proche de" (nearest) : point le plus proche SUR un trait. Permet de démarrer
    // un trait n'importe où le long d'une ligne d'aide (priorité faible : extrémité/
    // milieu/intersection gagnent si on est dessus).
    if (on('near')) {
      for (const [a, b] of segs) {
        const f = perpFoot(pt, a, b);
        if (f) cands.push({ p: f, type: 'near', pr: 5 });
      }
    }
    if (on('grid') && opts.grid) {
      const step = opts.gridStepMm || 1000;
      cands.push({ p: { x: Math.round(pt.x / step) * step, y: Math.round(pt.y / step) * step },
        type: 'grid', pr: 6 });
    }

    // Sélection par PRIORITÉ (pr faible = prioritaire), puis par distance à égalité.
    // NB : `best` DOIT mémoriser `pr`, sinon les comparaisons se font contre undefined
    // et c'est le premier candidat dans la tolérance qui gagne (ancien bug).
    let best = null;
    for (const c of cands) {
      const d = dist(pt, c.p);
      if (d > tolMm) continue;
      if (!best || c.pr < best.pr || (c.pr === best.pr && d < best.d)) {
        best = { x: c.p.x, y: c.p.y, type: c.type, d, pr: c.pr };
      }
    }
    return best;
  };

  /* Sélection par clic : entité la plus proche du point (ou null). */
  S.pickEntity = function (scene, pt, tolMm) {
    // À distance ~égale (traits superposés), on prend le PLUS RÉCENT (plus grand _ix),
    // pas le plus ancien : la ligne qu'on vient de poser est sélectionnable en premier.
    let best = null; const band = tolMm * 0.25;
    for (const e of scene.entities) {
      // les cotes se sélectionnent via leur géométrie VISIBLE (ligne de cote décalée) :
      // voir pickDimAt côté appli -> on les exclut ici pour ne pas « voler » le clic au trait.
      if (e.type === 'image' || e.type === 'text' || e.type === 'dim') continue;
      const p = e.points, n = p.length; let dmin = Infinity;
      for (let i = 1; i < n; i++) { const f = perpFoot(pt, p[i - 1], p[i]); if (f) { const d = dist(pt, f); if (d < dmin) dmin = d; } }
      if (e.closed && n > 2) { const f = perpFoot(pt, p[n - 1], p[0]); if (f) { const d = dist(pt, f); if (d < dmin) dmin = d; } }
      if (dmin > tolMm) continue;
      const ord = e._ix || 0, pen = e.noPrint ? 2 : 0;
      // à proximité ~égale : un trait imprimable prime sur une ligne d'aide (non imprimée) ;
      // sinon le plus récemment tracé gagne — pointillé ou continu, même règle (le dernier est au-dessus).
      if (!best || dmin < best.d - band) best = { e, d: dmin, ord, pen };
      else if (dmin <= best.d + band && (pen < best.pen || (pen === best.pen && ord > best.ord))) best = { e, d: dmin, ord, pen };
    }
    return best ? best.e : null;
  };

  /* Sélection par fenêtre.
   * crossing=false (gauche->droite, BLEU) : entités ENTIÈREMENT dans le cadre.
   * crossing=true  (droite->gauche, VERT) : entités TOUCHÉES par le cadre.
   */
  S.boxSelect = function (scene, A, B, crossing) {
    const minx = Math.min(A.x, B.x), maxx = Math.max(A.x, B.x);
    const miny = Math.min(A.y, B.y), maxy = Math.max(A.y, B.y);
    const inside = p => p.x >= minx && p.x <= maxx && p.y >= miny && p.y <= maxy;
    const re = [
      [{ x: minx, y: miny }, { x: maxx, y: miny }], [{ x: maxx, y: miny }, { x: maxx, y: maxy }],
      [{ x: maxx, y: maxy }, { x: minx, y: maxy }], [{ x: minx, y: maxy }, { x: minx, y: miny }]
    ];
    const out = [];
    for (const e of scene.entities) {
      const p = e.points, n = p.length;
      const allIn = p.every(inside), anyIn = p.some(inside);
      if (!crossing) { if (allIn) out.push(e); continue; }
      let hit = anyIn;
      if (!hit) {
        const edges = [];
        for (let i = 1; i < n; i++) edges.push([p[i - 1], p[i]]);
        if (e.closed && n > 2) edges.push([p[n - 1], p[0]]);
        for (const [a, b] of edges) { for (const [c, d] of re) if (segInter(a, b, c, d)) { hit = true; break; } if (hit) break; }
      }
      if (hit) out.push(e);
    }
    return out;
  };

  /* Contrainte d'angle : force "to" sur un multiple de stepDeg autour de "from".
   * Ortho = 90, Polaire = 45. La LONGUEUR est conservée (projection).
   */
  S.constrain = function (from, to, stepDeg) {
    const dx = to.x - from.x, dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    if (len === 0) return { x: to.x, y: to.y };
    const step = (stepDeg || 90) * Math.PI / 180;
    const ang = Math.round(Math.atan2(dy, dx) / step) * step;
    return { x: from.x + Math.cos(ang) * len, y: from.y + Math.sin(ang) * len };
  };

  /* Point à distance "lenMm" depuis "from", dans la direction de "toward"
   * (saisie clavier de la cote : on vise avec la souris, on tape la longueur).
   */
  S.alongDir = function (from, toward, lenMm) {
    const dx = toward.x - from.x, dy = toward.y - from.y;
    const d = Math.hypot(dx, dy);
    if (d === 0) return { x: from.x + lenMm, y: from.y };
    return { x: from.x + dx / d * lenMm, y: from.y + dy / d * lenMm };
  };

  /* Point à longueur + ANGLE absolu (degrés, 0 = +X, sens trigo) depuis "from".
   * Saisie dynamique façon AutoCAD : "5000<90".
   */
  S.polar = function (from, lenMm, angleDeg) {
    const a = angleDeg * Math.PI / 180;
    return { x: from.x + Math.cos(a) * lenMm, y: from.y + Math.sin(a) * lenMm };
  };

  /* Décalage (offset) d'un segment [a,b] d'une distance signée, perpendiculairement.
   * distSigned > 0 -> côté gauche de a->b ; < 0 -> côté droit.
   */
  S.offset = function (a, b, distSigned) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 1;
    const nx = -dy / d, ny = dx / d;
    return {
      a: { x: a.x + nx * distSigned, y: a.y + ny * distSigned },
      b: { x: b.x + nx * distSigned, y: b.y + ny * distSigned }
    };
  };

  /* Trouve le segment le plus proche du point (pour l'outil Cote au survol).
   * Retourne { a, b, foot, dist } ou null.
   */
  S.pickSegment = function (scene, pt, tolMm) {
    let best = null; const band = tolMm * 0.4;
    for (const e of scene.entities) {
      if (e.type === 'dim' || e.type === 'image' || e.type === 'text') continue; // on ne cote pas une cote / image / texte
      const p = e.points, n = p.length;
      const edges = [];
      for (let i = 1; i < n; i++) edges.push([p[i - 1], p[i]]);
      if (e.closed && n > 2) edges.push([p[n - 1], p[0]]);
      // un trait réel (plein, imprimable) est préféré à une ligne d'aide (pointillée /
      // non imprimée) ; à proximité ~égale, le segment le PLUS COURT gagne -> on cote
      // le mur de 10 m et non la grande ligne d'aide qui le croise.
      const penalty = e.noPrint ? 2 : 0;   // pointillé = trait comme les autres (le plus récent au-dessus)
      for (const [a, b] of edges) {
        const f = perpFoot(pt, a, b);
        if (!f) continue;
        const d = dist(pt, f);
        if (d > tolMm) continue;
        const len = dist(a, b);
        if (!best) { best = { a, b, foot: f, dist: d, len, penalty }; continue; }
        if (d < best.dist - band) best = { a, b, foot: f, dist: d, len, penalty };
        else if (d <= best.dist + band && (penalty < best.penalty || (penalty === best.penalty && len < best.len))) best = { a, b, foot: f, dist: d, len, penalty };
      }
    }
    return best;
  };

  // Point dans un polygone (règle pair-impair)
  function pointInPolygon(pt, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
      if (((yi > pt.y) !== (yj > pt.y)) && (pt.x < (xj - xi) * (pt.y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  S.pointInPolygon = pointInPolygon;
  function polyArea(p) { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += (p[j].x + p[i].x) * (p[j].y - p[i].y); return Math.abs(s / 2); }

  /* La plus petite zone FERMÉE contenant le point (pour l'outil Hachures). */
  S.pickClosedRegion = function (scene, pt) {
    let best = null, bestArea = Infinity;
    for (const e of scene.entities) {
      if (e.type === 'hatch' || e.type === 'dim') continue;
      if (!e.closed || e.points.length < 3) continue;
      if (pointInPolygon(pt, e.points)) { const a = polyArea(e.points); if (a < bestArea) { bestArea = a; best = e; } }
    }
    return best;
  };

  // Segments [a,b] d'une entité (contour fermé inclus)
  S.entitySegments = function (e) {
    const p = e.points, n = p.length, out = [];
    for (let i = 1; i < n; i++) out.push([p[i - 1], p[i]]);
    if (e.closed && n > 2) out.push([p[n - 1], p[0]]);
    return out;
  };

  /* Paramètre t le long de AB (0..1) à l'intersection avec le SEGMENT CD,
   * si elle tombe dans les deux segments. null sinon. (Pour Ajuster.) */
  S.segParam = function (A, B, C, D) {
    const rx = B.x - A.x, ry = B.y - A.y, sx = D.x - C.x, sy = D.y - C.y;
    const den = rx * sy - ry * sx; if (Math.abs(den) < 1e-9) return null;
    const t = ((C.x - A.x) * sy - (C.y - A.y) * sx) / den;
    const u = ((C.x - A.x) * ry - (C.y - A.y) * rx) / den;
    if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
    return t;
  };

  /* Paramètre t le long de la DROITE AB (t quelconque) à l'intersection avec le
   * segment CD (u dans [0,1]). null sinon. (Pour Prolonger : t<0 ou t>1.) */
  S.rayParam = function (A, B, C, D) {
    const rx = B.x - A.x, ry = B.y - A.y, sx = D.x - C.x, sy = D.y - C.y;
    const den = rx * sy - ry * sx; if (Math.abs(den) < 1e-9) return null;
    const t = ((C.x - A.x) * sy - (C.y - A.y) * sx) / den;
    const u = ((C.x - A.x) * ry - (C.y - A.y) * rx) / den;
    if (u < -1e-9 || u > 1 + 1e-9) return null;
    return t;
  };

  /* Détection de la ZONE FERMÉE autour d'un point, même formée de plusieurs
   * traits séparés (ex. un triangle fait de 3 lignes). Renvoie le polygone
   * (liste de points) de la plus petite face bornée contenant le point, ou null.
   * Méthode : graphe planaire des extrémités + parcours de faces (demi-arêtes). */
  // Découpe chaque segment à ses intersections / jonctions en T avec les autres :
  // indispensable pour détecter une SOUS-zone (ex. une bande de façade délimitée par
  // un refend qui touche les murs au milieu, sans sommet partagé). O(n²), plafonné.
  // Index spatial (grille de hachage) des segments : on ne compare un trait qu'à ses VOISINS
  // (au lieu de tous les autres) -> la détection de zone reste rapide même sur une grande
  // zone dense, sans avoir à jeter des traits lointains.
  function segGrid(segs, pad) {
    let gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity;
    for (const s of segs) for (const p of s) { if (p.x < gx0) gx0 = p.x; if (p.y < gy0) gy0 = p.y; if (p.x > gx1) gx1 = p.x; if (p.y > gy1) gy1 = p.y; }
    const C = Math.max(Math.max(gx1 - gx0, gy1 - gy0) / Math.max(1, Math.sqrt(segs.length)), pad * 2, 1e-3);
    const map = new Map(), key = (i, j) => i * 73856093 ^ j * 19349663;
    segs.forEach((s, k) => {
      const i0 = Math.floor((Math.min(s[0].x, s[1].x) - pad) / C), i1 = Math.floor((Math.max(s[0].x, s[1].x) + pad) / C);
      const j0 = Math.floor((Math.min(s[0].y, s[1].y) - pad) / C), j1 = Math.floor((Math.max(s[0].y, s[1].y) + pad) / C);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const kk = key(i, j); let a = map.get(kk); if (!a) map.set(kk, a = []); a.push(k); }
    });
    const mark = new Int32Array(segs.length); let gen = 0;
    return function near(x0, y0, x1, y1) {   // indices des segments dont la boîte (élargie de pad) touche [x0,y0,x1,y1]
      gen++; const out = [];
      const i0 = Math.floor(x0 / C), i1 = Math.floor(x1 / C), j0 = Math.floor(y0 / C), j1 = Math.floor(y1 / C);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const a = map.get(key(i, j)); if (!a) continue; for (const k of a) if (mark[k] !== gen) { mark[k] = gen; out.push(k); } }
      return out;
    };
  }
  function splitSegs(segs, tol) {
    const out = [];
    const near = segGrid(segs, tol);
    for (let i = 0; i < segs.length; i++) {
      const a = segs[i][0], b = segs[i][1];
      const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
      if (len2 < 1e-9) continue;
      const cuts = [0, 1];
      for (const j of near(Math.min(a.x, b.x) - tol, Math.min(a.y, b.y) - tol, Math.max(a.x, b.x) + tol, Math.max(a.y, b.y) + tol)) {
        if (j === i) continue;
        const x = segInter(a, b, segs[j][0], segs[j][1]);
        if (x) { const t = ((x.x - a.x) * dx + (x.y - a.y) * dy) / len2; if (t > 1e-4 && t < 1 - 1e-4) cuts.push(t); }
        // Extrémité d'un AUTRE trait posée sur ce trait (traits SUPERPOSÉS sur la même ligne, ou
        // jonction en T exacte) : segInter ne voit pas les traits parallèles -> on coupe aussi là.
        for (const q of segs[j]) {
          const t = ((q.x - a.x) * dx + (q.y - a.y) * dy) / len2;
          if (t <= 1e-4 || t >= 1 - 1e-4) continue;
          const fx = a.x + t * dx, fy = a.y + t * dy;
          if (Math.hypot(q.x - fx, q.y - fy) <= tol) cuts.push(t);
        }
      }
      cuts.sort((p, q) => p - q);
      for (let k = 0; k < cuts.length - 1; k++) {
        const t0 = cuts[k], t1 = cuts[k + 1]; if (t1 - t0 < 1e-5) continue;
        const p0 = { x: a.x + t0 * dx, y: a.y + t0 * dy }, p1 = { x: a.x + t1 * dx, y: a.y + t1 * dy };
        if (Math.hypot(p1.x - p0.x, p1.y - p0.y) > tol) out.push([p0, p1]);
      }
    }
    return out;
  }
  // Bandes collées à un contour C (emprise « après travaux ») : l'ITE dessinée en AutoCAD n'est presque
  // jamais un contour fermé, mais un trait parallèle au mur (14-16 cm) + de petits retours jusqu'à la
  // maison. Les zones ÉTROITES qui touchent le bord de C (par un côté entier) sont ces bandes d'isolant ;
  // les petits carrés d'angle qui touchent deux bandes complètent les coins. Renvoie [C] ou [C, C+bandes].
  function withBands(C, faces, tol) {
    const base = { polys: [C.poly], A: C.A };
    if (!C.keys) return [base];
    const share = (k1, k2) => { for (const k of k1) if (k2.has(k)) return true; return false; };
    const dEdge = (v, poly) => { let m = Infinity; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[j], b = poly[i], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1; let t = ((v.x - a.x) * dx + (v.y - a.y) * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; const d = Math.hypot(v.x - (a.x + t * dx), v.y - (a.y + t * dy)); if (d < m) m = d; } return m; };
    const outside = f => f.poly.some(v => !pointInPolygon(v, C.poly) && dEdge(v, C.poly) > tol * 3);
    const perim = f => { let L = 0; for (let i = 0, j = f.poly.length - 1; i < f.poly.length; j = i++) L += Math.hypot(f.poly[i].x - f.poly[j].x, f.poly[i].y - f.poly[j].y); return L; };
    const bands = faces.filter(f => f.keys && f.A <= C.A * 0.3 && share(f.keys, C.keys) && outside(f) && f.A / Math.pow(perim(f), 2) < 0.015);
    if (!bands.length) return [base];
    const corners = faces.filter(f => f.keys && bands.indexOf(f) < 0 && f.A < 5e5 && outside(f) && bands.filter(b => share(b.keys, f.keys)).length >= 2);
    const add = bands.concat(corners);
    return [base, { polys: [C.poly].concat(add.map(f => f.poly)), A: C.A + add.reduce((t, f) => t + f.A, 0), bands: add.length }];
  }
  S.findRegion = function (scene, pt, tolMm, gapMm, maxSegs, opts) {
    const tol = tolMm || 1;
    // 1) segments de toutes les entités "piochables"
    const raw = [];
    for (const e of scene.entities) {
      if (e.type === 'hatch' || e.type === 'dim' || e.type === 'image' || e.type === 'text') continue;
      for (const [a, b] of S.entitySegments(e)) raw.push([a, b]);
    }
    if (!raw.length) return null;
    // Découpe aux intersections. Dans un plan dense, on ne découpait pas du tout
    // (perf) -> les zones formées par des traits qui SE CROISENT (cas courant) ne se
    // fermaient jamais, surtout les zones étroites. On découpe désormais TOUJOURS, mais
    // sur les segments les PLUS PROCHES du curseur (la zone à hachurer est locale), ce
    // qui garde le survol fluide même sur un gros plan.
    const CAP = maxSegs != null ? maxSegs : 1000;   // Infinity via findRegionAuto (boîte qui s'agrandit)
    let work = raw;
    if (raw.length > CAP) {
      const d2 = (s) => { const a = s[0], b = s[1], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1; let t = ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; const qx = a.x + t * dx, qy = a.y + t * dy; return (pt.x - qx) * (pt.x - qx) + (pt.y - qy) * (pt.y - qy); };
      work = raw.map(s => [s, d2(s)]).sort((a, b) => a[1] - b[1]).slice(0, CAP).map(e => e[0]);
    }
    // SOUDURE DES PETITS ÉCARTS : une extrémité proche (<= gap) du CORPS d'un autre segment est
    // RAMENÉE dessus (copie, ne touche pas la scène). Ainsi les traits « presque jointifs » — une
    // jonction en T avec un léger jour, cas courant où la zone « ne se fermait pas » — ferment
    // quand même. Les vrais croisements restent gérés par splitSegs juste après.
    let wseg = work.map(s => [{ x: s[0].x, y: s[0].y }, { x: s[1].x, y: s[1].y }]);
    const gap = (gapMm != null ? gapMm : tol);
    if (gap > tol) {
      // On ne soude QUE les extrémités LIBRES (reliées à rien à tol près) — exactement le rôle de la
      // tolérance d'écart d'AutoCAD : combler les VRAIS jours. Avant, une extrémité déjà raccordée
      // pouvait être « aspirée » vers une autre extrémité voisine : le trait se décalait et un trait
      // qui tombait PILE dessus (ex. un séparateur vertical sous la pente du toit) se décrochait.
      // Tous les déplacements sont calculés sur la géométrie d'ORIGINE puis appliqués ensemble.
      const nearW = segGrid(wseg, gap * 2);
      const orig = wseg.map(s => [{ x: s[0].x, y: s[0].y }, { x: s[1].x, y: s[1].y }]);
      const moves = [];
      for (let i = 0; i < orig.length; i++) {
        for (let k = 0; k < 2; k++) {
          const end = orig[i][k];
          let bx = end.x, by = end.y, bd = gap, found = false, connected = false;
          for (const j of nearW(end.x - gap, end.y - gap, end.x + gap, end.y + gap)) {
            if (j === i) continue;
            const c = orig[j][0], d = orig[j][1], dx = d.x - c.x, dy = d.y - c.y, l2 = dx * dx + dy * dy;
            // (1) vers une EXTRÉMITÉ de l'autre trait : ferme les COINS avec un petit jour.
            for (const cp of orig[j]) {
              const dd = Math.hypot(end.x - cp.x, end.y - cp.y);
              if (dd <= tol) connected = true;
              else if (dd < bd) { bd = dd; bx = cp.x; by = cp.y; found = true; }
            }
            // (2) vers le CORPS de l'autre trait : ferme les jonctions en T avec un léger jour.
            if (l2 >= 1e-9) {
              const t = ((end.x - c.x) * dx + (end.y - c.y) * dy) / l2;
              if (t > 1e-4 && t < 1 - 1e-4) {
                const fx = c.x + t * dx, fy = c.y + t * dy, dd = Math.hypot(end.x - fx, end.y - fy);
                if (dd <= tol) connected = true;
                else if (dd < bd) { bd = dd; bx = fx; by = fy; found = true; }
              }
            }
          }
          if (found && !connected) moves.push([i, k, bx, by]);   // extrémité LIBRE -> ramenée (≤ gap)
        }
      }
      for (const [i, k, x, y] of moves) { wseg[i][k].x = x; wseg[i][k].y = y; }
    }
    const segs = splitSegs(wseg, tol);
    if (!segs.length) return null;
    // 2) nœuds (fusion des extrémités proches)
    // Fusion des points proches par leur VRAIE distance (<= tol), en regardant la case ET ses 8
    // voisines. Avant : arrondi à une grille de tol -> deux points à 1 mm d'écart tombant de part et
    // d'autre d'une limite de case n'étaient PAS fusionnés -> micro-coupure dans un trait (ex. un
    // séparateur vertical « coupé » à 1 mm près) -> la zone traversait le trait.
    const nodes = new Map(), allNodes = [];
    const cell = v => Math.floor(v / tol);
    function node(p) {
      const cx = cell(p.x), cy = cell(p.y); let best = null, bd = tol;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const arr = nodes.get((cx + dx) + '_' + (cy + dy)); if (!arr) continue;
        for (const n of arr) { const d = Math.hypot(n.x - p.x, n.y - p.y); if (d <= bd) { bd = d; best = n; } }
      }
      if (best) return best;
      const n = { x: p.x, y: p.y, edges: [] }, k = cx + '_' + cy;
      let arr = nodes.get(k); if (!arr) nodes.set(k, arr = []); arr.push(n); allNodes.push(n);
      return n;
    }
    const halfEdges = [], seenEdge = new Set(); let nid = 0;
    const edgeKeys = ids => { const k = new Set(); for (let i = 0; i < ids.length; i++) { const a = ids[i], b = ids[(i + 1) % ids.length]; k.add(a < b ? a + '_' + b : b + '_' + a); } return k; };
    for (const [a, b] of segs) {
      const na = node(a), nb = node(b); if (na === nb) continue;
      // traits SUPERPOSÉS -> même paire de nœuds : on ne garde qu'UNE arête (sinon les faces
      // s'emmêlent et la zone « fuit », ex. le plancher doublé sous une porte).
      if (na.id == null) na.id = nid++; if (nb.id == null) nb.id = nid++;
      const ek = na.id < nb.id ? na.id + '_' + nb.id : nb.id + '_' + na.id;
      if (seenEdge.has(ek)) continue; seenEdge.add(ek);
      const h1 = { from: na, to: nb }, h2 = { from: nb, to: na };
      h1.twin = h2; h2.twin = h1;
      h1.angle = Math.atan2(nb.y - na.y, nb.x - na.x);
      h2.angle = Math.atan2(na.y - nb.y, na.x - nb.x);
      na.edges.push(h1); nb.edges.push(h2); halfEdges.push(h1, h2);
    }
    for (const n of allNodes) n.edges.sort((p, q) => p.angle - q.angle);
    // demi-arête suivante dans une face : au nœud d'arrivée, celle juste avant le jumeau (sens horaire)
    function nextHE(h) { const es = h.to.edges; const i = es.indexOf(h.twin); return es[(i - 1 + es.length) % es.length]; }
    const visited = new Set();
    const faces = [];   // toutes les faces intérieures (aire > 0), avec leur centroïde
    const blocks = [];  // contours EXTÉRIEURS des groupes de traits reliés (aire < 0) qui entourent le point
    for (const h0 of halfEdges) {
      if (visited.has(h0)) continue;
      const poly = [], ids = []; let cur = h0, guard = 0;
      do { visited.add(cur); poly.push({ x: cur.from.x, y: cur.from.y }); ids.push(cur.from.id); cur = nextHE(cur); guard++; } while (cur !== h0 && guard < 100000);
      if (guard >= 100000 || poly.length < 3) continue;
      let A = 0, cxs = 0, cys = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; A += p.x * q.y - q.x * p.y; }
      A /= 2;
      const keys = (opts && opts.blocks) ? edgeKeys(ids) : null;
      if (A <= 0) { if (opts && opts.blocks && A < 0 && pointInPolygon(pt, poly)) blocks.push({ poly, A: -A, keys }); continue; }   // faces intérieures = aire positive (sens trigo)
      for (const p of poly) { cxs += p.x; cys += p.y; }
      faces.push({ poly, A, c: { x: cxs / poly.length, y: cys / poly.length }, keys });
    }
    // Face hôte = la PLUS PETITE face contenant le point (ex. le mur).
    let outer = null;
    for (const f of faces) if (pointInPolygon(pt, f.poly) && (!outer || f.A < outer.A)) outer = f;
    if (opts && opts.blocks) {
      // cycles = TOUS les contours fermés qui entourent le point (zones + contours extérieurs), du plus petit au plus grand
      const cycles = faces.filter(f => pointInPolygon(pt, f.poly)).concat(blocks).sort((a, b) => a.A - b.A);
      return { face: outer ? { poly: outer.poly, A: outer.A } : null, blocks: blocks.sort((a, b) => a.A - b.A), cycles: cycles.map(c => withBands(c, faces, tol)).reduce((a, b) => a.concat(b), []).sort((a, b) => a.A - b.A) };
    }
    if (!outer) return null;
    // ÎLOTS (trous) : vraies zones fermées INTÉRIEURES (ex. fenêtres qui ne touchent
    // pas le bord). On exige qu'un îlot ne PARTAGE AUCUN SOMMET avec le contour hôte :
    // ça écarte les « slivers » parasites nés de lignes qui se croisent dans la zone
    // (ex. les pans de toit qui se croisent près du faîtage), lesquels ne sont PAS des
    // ouvertures et ne doivent donc pas être contournés. On ne garde que les îlots les
    // plus extérieurs (cadres imbriqués ignorés).
    const vtol = tol * 4;
    const touchesOuter = f => f.poly.some(v => outer.poly.some(o => Math.abs(o.x - v.x) < vtol && Math.abs(o.y - v.y) < vtol));
    const inside = faces.filter(f => f !== outer && f.A < outer.A - 1 && pointInPolygon(f.c, outer.poly) && !touchesOuter(f));
    const holes = inside.filter(f => !inside.some(g => g !== f && g.A > f.A && pointInPolygon(f.c, g.poly))).map(f => f.poly);
    return { outer: outer.poly, holes: holes };
  };

  // ------------------------------------------------------------------------
  // openEnds : extrémités de traits qui ne touchent RIEN (ni une autre extrémité, ni le corps d'un
  // autre trait, à tol près), dans la boîte [x0,y0,x1,y1]. Comme les cercles rouges d'AutoCAD quand
  // un contour n'est pas fermé : montre où le dessin n'est PAS réellement raccordé.
  S.openEnds = function (scene, tolMm, x0, y0, x1, y1) {
    const tol = tolMm || 1, segs = [];
    for (const e of scene.entities) {
      if (e.type === 'hatch' || e.type === 'dim' || e.type === 'image' || e.type === 'text') continue;
      for (const [a, b] of S.entitySegments(e)) segs.push([a, b]);
    }
    if (!segs.length) return [];
    const near = segGrid(segs, tol), out = [];
    for (let i = 0; i < segs.length; i++) for (const q of segs[i]) {
      if (q.x < x0 || q.x > x1 || q.y < y0 || q.y > y1) continue;
      let joined = false;
      for (const j of near(q.x - tol, q.y - tol, q.x + tol, q.y + tol)) {
        if (j === i) continue;
        const c = segs[j][0], d = segs[j][1];
        if (Math.hypot(q.x - c.x, q.y - c.y) <= tol || Math.hypot(q.x - d.x, q.y - d.y) <= tol) { joined = true; break; }
        const dx = d.x - c.x, dy = d.y - c.y, l2 = dx * dx + dy * dy; if (l2 < 1e-12) continue;
        const t = ((q.x - c.x) * dx + (q.y - c.y) * dy) / l2;
        if (t > 0 && t < 1 && Math.hypot(q.x - (c.x + t * dx), q.y - (c.y + t * dy)) <= tol) { joined = true; break; }
      }
      if (!joined && !out.some(o => Math.hypot(o.x - q.x, o.y - q.y) <= tol)) out.push({ x: q.x, y: q.y });
    }
    return out;
  };

  // ------------------------------------------------------------------------
  // findRegionAuto : comme AutoCAD, AUCUNE limite de taille de zone. On cherche la zone avec les
  // traits d'une boîte autour du clic ; si la zone trouvée touche le bord de la boîte (ou si rien
  // n'est trouvé), on DOUBLE la boîte et on recommence. Résultat exact (un trait hors de la boîte
  // ne peut pas couper une zone entièrement dedans), et rapide sur les petites zones.
  S.findRegionAuto = function (scene, pt, tolMm, gapMm, r0) {
    const items = [];
    for (const e of scene.entities) {
      if (e.type === 'hatch' || e.type === 'dim' || e.type === 'image' || e.type === 'text') continue;
      const ps = e.points || []; if (!ps.length) continue;
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (const p of ps) { if (p.x < a) a = p.x; if (p.y < b) b = p.y; if (p.x > c) c = p.x; if (p.y > d) d = p.y; }
      items.push({ e: e, a: a, b: b, c: c, d: d });
    }
    if (!items.length) return null;
    const gap = Math.max(gapMm || 0, tolMm || 1);
    let r = Math.max(r0 || 1000, gap * 6);
    for (let it = 0; it < 40; it++) {
      const x0 = pt.x - r, y0 = pt.y - r, x1 = pt.x + r, y1 = pt.y + r;
      const sub = []; for (const o of items) if (o.c >= x0 && o.a <= x1 && o.d >= y0 && o.b <= y1) sub.push(o.e);
      const all = sub.length === items.length;
      const reg = sub.length ? S.findRegion({ layers: scene.layers, entities: sub }, pt, tolMm, gapMm, Infinity) : null;
      if (reg && reg.outer) {
        const m = gap * 2; let inside = true;
        for (const p of reg.outer) if (p.x <= x0 + m || p.x >= x1 - m || p.y <= y0 + m || p.y >= y1 - m) { inside = false; break; }
        if (inside || all) return reg;
      } else if (all) return null;
      r *= 2;
    }
    return null;
  };

  // ------------------------------------------------------------------------
  // findBlocks : EMPRISE AU SOL. Renvoie les contours qui ENTOURENT le point, du plus petit au plus
  // grand : la zone fermée cliquée (comme la hachure) + le contour EXTÉRIEUR de chaque ensemble de
  // traits reliés entre eux (« bloc » : la maison entière avec son garage accolé, ses refends, ses
  // pans de toit… ; ou la maison + l'isolant qui la ceinture). { face:{poly,A}|null, blocks:[{poly,A}] }
  S.findBlocks = function (scene, pt, tolMm, r0, gapMm) {
    const items = [];
    for (const e of scene.entities) {
      if (e.type === 'hatch' || e.type === 'dim' || e.type === 'image' || e.type === 'text') continue;
      const ps = e.points || []; if (!ps.length) continue;
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (const p of ps) { if (p.x < a) a = p.x; if (p.y < b) b = p.y; if (p.x > c) c = p.x; if (p.y > d) d = p.y; }
      items.push({ e: e, a: a, b: b, c: c, d: d });
    }
    if (!items.length) return null;
    let r = Math.max(r0 || 2000, 2000), best = null, extra = false;
    for (let it = 0; it < 30; it++) {
      const x0 = pt.x - r, y0 = pt.y - r, x1 = pt.x + r, y1 = pt.y + r;
      const sub = []; for (const o of items) if (o.c >= x0 && o.a <= x1 && o.d >= y0 && o.b <= y1) sub.push(o.e);
      const all = sub.length === items.length;
      const res = sub.length ? S.findRegion({ layers: scene.layers, entities: sub }, pt, tolMm, gapMm || 0, Infinity, { blocks: true }) : null;
      const m = (tolMm || 1) * 4, inBox = poly => poly.every(p => p.x > x0 + m && p.x < x1 - m && p.y > y0 + m && p.y < y1 - m);
      if (res) {
        // Tous les traits sont dans le calcul -> contours complets, rien à filtrer.
        const blocks = all ? res.blocks : res.blocks.filter(b => inBox(b.poly)), face = (res.face && (all || inBox(res.face.poly))) ? res.face : null;
        const cycles = all ? res.cycles : res.cycles.filter(b => b.polys.every(inBox));
        best = { face, blocks, cycles };
        // Bâtiment trouvé : on agrandit encore UNE fois la boîte (pour attraper un contour d'isolant
        // ou un garage à peine plus grand), puis on s'arrête. Plus rien à ajouter -> on s'arrête.
        if (all || cycles.length >= 6) return best;
        if (cycles.length) { if (extra) return best; extra = true; }
      } else if (all) return best;
      r *= 2;
    }
    return best;
  };

  // ------------------------------------------------------------------------
  // findRegionRaster : LOGIQUE SIMPLE « zone fermée à l'écran = zone hachurable ».
  // On rasterise les traits (épaissis pour « souder » les petits jours comme à l'œil),
  // on remplit (flood-fill) depuis le clic : si le remplissage atteint le bord -> zone
  // OUVERTE (rien) ; sinon -> zone fermée, dont on extrait le contour + les trous (fenêtres).
  // Robuste aux imprécisions de tracé là où la subdivision planaire échouait.
  //   gapMm = jour max ponté (≈ épaisseur visible). Renvoie { outer, holes } en mm, ou null.
  S.findRegionRaster = function (scene, pt, gapMm, maxDim) {
    maxDim = maxDim || 560;
    const segs = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const e of scene.entities) {
      if (e.type === 'hatch' || e.type === 'dim' || e.type === 'image' || e.type === 'text') continue;
      for (const [a, b] of S.entitySegments(e)) { segs.push([a, b]); for (const p of [a, b]) { if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y; if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y; } }
    }
    if (!segs.length) return null;
    const gap = Math.max(gapMm || 1, 1);
    x0 = Math.min(x0, pt.x) - gap * 2; y0 = Math.min(y0, pt.y) - gap * 2; x1 = Math.max(x1, pt.x) + gap * 2; y1 = Math.max(y1, pt.y) + gap * 2;
    const bw = x1 - x0, bh = y1 - y0; if (bw <= 0 || bh <= 0) return null;
    let cell = Math.max(bw, bh) / maxDim; cell = Math.max(cell, gap / 4);
    const W = Math.min(maxDim, Math.max(4, Math.ceil(bw / cell) + 2)), H = Math.min(maxDim, Math.max(4, Math.ceil(bh / cell) + 2));
    const cx = bw / (W - 2), cy = bh / (H - 2);
    const col = x => Math.round((x - x0) / cx) + 1, row = y => Math.round((y - y0) / cy) + 1;
    const g = new Uint8Array(W * H), id = (c, r) => r * W + c;
    const thick = Math.max(1, Math.ceil((gap / Math.min(cx, cy)) / 2));
    const plot = (c, r) => { for (let dr = -thick; dr <= thick; dr++) for (let dc = -thick; dc <= thick; dc++) { const cc = c + dc, rr = r + dr; if (cc >= 0 && cc < W && rr >= 0 && rr < H) g[id(cc, rr)] = 1; } };
    for (const [a, b] of segs) { let c0 = col(a.x), r0 = row(a.y), c1 = col(b.x), r1 = row(b.y); const dc = Math.abs(c1 - c0), dr = Math.abs(r1 - r0), sc = c0 < c1 ? 1 : -1, sr = r0 < r1 ? 1 : -1; let err = dc - dr; for (; ;) { plot(c0, r0); if (c0 === c1 && r0 === r1) break; const e2 = 2 * err; if (e2 > -dr) { err -= dr; c0 += sc; } if (e2 < dc) { err += dc; r0 += sr; } } }
    // flood-fill depuis le clic (ramené hors d'un trait si besoin)
    let sc0 = col(pt.x), sr0 = row(pt.y);
    if (g[id(sc0, sr0)]) { let f = false; for (let rad = 1; rad <= thick + 3 && !f; rad++) for (let dr = -rad; dr <= rad && !f; dr++) for (let dc = -rad; dc <= rad && !f; dc++) { const cc = sc0 + dc, rr = sr0 + dr; if (cc > 0 && cc < W - 1 && rr > 0 && rr < H - 1 && !g[id(cc, rr)]) { sc0 = cc; sr0 = rr; f = true; } } if (!f) return null; }
    const fill = new Uint8Array(W * H), st = [id(sc0, sr0)]; fill[id(sc0, sr0)] = 1; let border = false;
    while (st.length) { const p = st.pop(); const r = (p / W) | 0, c = p - r * W; if (c === 0 || r === 0 || c === W - 1 || r === H - 1) border = true; const nb = [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]]; for (const nn of nb) { const nc = nn[0], nr = nn[1]; if (nc < 0 || nr < 0 || nc >= W || nr >= H) continue; const q = id(nc, nr); if (!g[q] && !fill[q]) { fill[q] = 1; st.push(q); } } }
    if (border) return null;   // la zone « fuit » vers le bord -> pas fermée
    // contour : arêtes de bord des cellules remplies, chaînées en boucles (outer + trous)
    const inF = (c, r) => c >= 0 && c < W && r >= 0 && r < H && fill[id(c, r)];
    const edges = new Map();
    const addEdge = (ax, ay, bx, by) => { const k = ax + ',' + ay + ',' + bx + ',' + by, k2 = bx + ',' + by + ',' + ax + ',' + ay; if (edges.has(k2)) edges.delete(k2); else edges.set(k, [ax, ay, bx, by]); };
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) { if (!fill[id(c, r)]) continue; if (!inF(c, r - 1)) addEdge(c, r, c + 1, r); if (!inF(c, r + 1)) addEdge(c + 1, r + 1, c, r + 1); if (!inF(c - 1, r)) addEdge(c, r + 1, c, r); if (!inF(c + 1, r)) addEdge(c + 1, r, c + 1, r + 1); }
    const adj = new Map(), kk = (x, y) => x + ',' + y;
    for (const v of edges.values()) { const a = kk(v[0], v[1]); if (!adj.has(a)) adj.set(a, []); adj.get(a).push([v[2], v[3]]); }
    const used = new Set(), loops = [];
    for (const v of edges.values()) { const sx = v[0], sy = v[1]; if (used.has('s' + kk(sx, sy) + '>' + kk(v[2], v[3]))) continue;
      let cur = [sx, sy], loop = [[sx, sy]], guard = 0, ok = true;
      for (; ;) { const l = adj.get(kk(cur[0], cur[1])); let nx = null; if (l) { while (l.length) { const cand = l.pop(); const ek = 'e' + kk(cur[0], cur[1]) + '>' + kk(cand[0], cand[1]); if (used.has(ek)) continue; used.add(ek); nx = cand; break; } } if (!nx) { ok = false; break; } loop.push(nx); cur = nx; if (nx[0] === sx && nx[1] === sy) break; if (++guard > 400000) { ok = false; break; } }
      if (ok && loop.length > 3) loops.push(loop);
    }
    if (!loops.length) return null;
    const wx = ci => x0 + (ci - 1.5) * cx, wy = ri => y0 + (ri - 1.5) * cy;
    function simplify(loop) {
      const pts = []; for (let i = 0; i < loop.length - 1; i++) pts.push({ x: wx(loop[i][0]), y: wy(loop[i][1]) });  // retire le doublon de fermeture
      const out = []; const n = pts.length;
      for (let i = 0; i < n; i++) { const a = pts[(i - 1 + n) % n], b = pts[i], c2 = pts[(i + 1) % n]; const d1x = b.x - a.x, d1y = b.y - a.y, d2x = c2.x - b.x, d2y = c2.y - b.y; const cr = d1x * d2y - d1y * d2x; if (Math.abs(cr) > 1e-6 * (Math.hypot(d1x, d1y) * Math.hypot(d2x, d2y) + 1)) out.push(b); }
      return out.length >= 3 ? out : pts;
    }
    const polys = loops.map(simplify).map(p => { let A = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; A += p[i].x * q.y - q.x * p[i].y; } return { p: p, A: Math.abs(A / 2) }; });
    polys.sort((a, b) => b.A - a.A);
    if (!polys.length || polys[0].A < 1) return null;
    const outer = polys[0].p, holes = polys.slice(1).filter(h => h.A > 0.03 * polys[0].A).map(h => h.p);
    return { outer: outer, holes: holes };
  };

  root.QCAD = root.QCAD || {};
  root.QCAD.snap = S;
  if (typeof module !== 'undefined' && module.exports) module.exports = S;
})(typeof window !== 'undefined' ? window : globalThis);
