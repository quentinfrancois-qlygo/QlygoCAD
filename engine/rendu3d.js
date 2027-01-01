// RENDU RÉALISTE de la Vue 3D (qualité « Réaliste ») — tout est calculé ici, aucune image à télécharger.
// En mouvement : une image normale par rafraîchissement. À l'arrêt : l'image s'affine en une ou deux secondes, comme une photo :
// on additionne des dizaines de vues éclairées tour à tour par un point du soleil, du ciel ou du sol (ombres douces, coins plus sombres, contours lisses).
const cl = (v, a, b) => v < a ? a : v > b ? b : v, fr = v => v - Math.floor(v);

export function creerRendu(THREE, renderer, scene, camera, MAT) {
  // ------------------------------------------------------------ bruit qui boucle
  const alea = g => () => { g = (g * 16807) % 2147483647; return g / 2147483647; };
  function bruit(n, f, g) {   // n × n points, f mailles par côté
    const r = alea(g * 7919 + 13), L = new Float32Array(f * f), o = new Float32Array(n * n), X = new Int32Array(n), X1 = new Int32Array(n), T = new Float32Array(n); for (let i = 0; i < L.length; i++) L[i] = r() * 2 - 1;
    for (let i = 0; i < n; i++) { const p = i * f / n, a = Math.floor(p), t = p - a; X[i] = a % f; X1[i] = (a + 1) % f; T[i] = t * t * (3 - 2 * t); }
    for (let y = 0; y < n; y++) { const a = X[y] * f, b = X1[y] * f, ty = T[y]; for (let x = 0; x < n; x++) { const i = X[x], j = X1[x], t = T[x], h0 = L[a + i] + (L[a + j] - L[a + i]) * t, h1 = L[b + i] + (L[b + j] - L[b + i]) * t; o[y * n + x] = h0 + (h1 - h0) * ty; } }
    return o;
  }
  const flou = (H, n, r) => { let A = H; for (let p = 0; p < 2; p++) { const B = new Float32Array(n * n), C = new Float32Array(n * n), w = 2 * r + 1;
    for (let y = 0; y < n; y++) { let s = 0; const k = y * n; for (let i = -r; i <= r; i++) s += A[k + ((i + n) % n)]; for (let x = 0; x < n; x++) { B[k + x] = s / w; s += A[k + ((x + r + 1) % n)] - A[k + ((x - r + n) % n)]; } }
    for (let x = 0; x < n; x++) { let s = 0; for (let i = -r; i <= r; i++) s += B[((i + n) % n) * n + x]; for (let y = 0; y < n; y++) { C[y * n + x] = s / w; s += B[((y + r + 1) % n) * n + x] - B[((y - r + n) % n) * n + x]; } } A = C; } return A; };
  const anis = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  function texDe(px, n, srgb) { const t = new THREE.DataTexture(px, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = anis; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t; }
  // H en mm, pas en mm : relief -> carte des normales ; ton(i) -> clarté (1 = couleur choisie), teinte(i) -> petit écart chaud / froid
  function matiere(H, n, pas, force, ton, chaud) {
    const N = new Uint8Array(n * n * 4), C = new Uint8Array(n * n * 4), B = flou(H, n, Math.max(1, Math.round(n / 170))), k = force / (2 * pas);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x, gx = (H[y * n + (x + 1) % n] - H[y * n + (x - 1 + n) % n]) * k, gy = (H[((y + 1) % n) * n + x] - H[((y - 1 + n) % n) * n + x]) * k, l = 1 / Math.sqrt(gx * gx + gy * gy + 1);
      N[i * 4] = 127.5 - gx * l * 127.5; N[i * 4 + 1] = 127.5 - gy * l * 127.5; N[i * 4 + 2] = 127.5 + l * 127.5; N[i * 4 + 3] = 255;
      const v = ton(i, H[i] - B[i]), c = chaud ? chaud(i) : 0, q = 255 * Math.pow(cl(v, 0, 1), 1 / 2.2); C[i * 4] = cl(q * (1 + c), 0, 255); C[i * 4 + 1] = cl(q, 0, 255); C[i * 4 + 2] = cl(q * (1 - c), 0, 255); C[i * 4 + 3] = 255; }
    return { map: texDe(C, n, true), nor: texDe(N, n, false) };
  }
  // ------------------------------------------------------------ ENDUITS (carreau de 0,6 m, 1,2 mm par point) : une matière par finition du dossier
  const FINI = {
    taloche: ['Taloché', 1.5], gresee: ['Grésé', 0.6], ribbe: ['Ribbé', 2.6], grattefin: ['Gratté fin', 1.8], grattemoyen: ['Gratté moyen', 3.2], lisse: ['Lissé', 0.3]
  }, cacheE = {};
  const finiDe = t => { const s = String(t || '').toLowerCase(); return /rib/.test(s) ? 'ribbe' : /liss/.test(s) ? 'lisse' : /gr[eé]s/.test(s) ? 'gresee' : /gratt/.test(s) ? (/moy|gros/.test(s) ? 'grattemoyen' : 'grattefin') : 'taloche'; };
  function enduit(f) {
    if (cacheE[f]) return cacheE[f]; const n = 512, H = new Float32Array(n * n), r = alea(101 + f.length), a = bruit(n, 256, 1), b = bruit(n, 128, 2), c = bruit(n, 48, 3), d = bruit(n, 10, 4);
    const creux = (nb, lg, la, pr, dir) => { for (let q = 0; q < nb; q++) { let x = r() * n, y = r() * n, an = dir == null ? r() * 6.283 : dir + (r() - 0.5) * 0.9; const L = lg * (0.4 + r()), w = la * (0.6 + r() * 0.8); for (let s = 0; s < L; s++) { x += Math.cos(an); y += Math.sin(an); an += (r() - 0.5) * 0.16; for (let u = -Math.ceil(w); u <= w; u++) for (let v = -Math.ceil(w); v <= w; v++) { const e = 1 - (u * u + v * v) / (w * w); if (e <= 0) continue; const i = ((Math.round(y + v) + n) % n) * n + (Math.round(x + u) + n) % n; H[i] = Math.min(H[i], -pr * Math.sqrt(e)); } } } };
    if (f === 'ribbe') { creux(1500, 46, 2.1, 2.2, Math.PI / 2); for (let i = 0; i < H.length; i++) H[i] += a[i] * 0.35 + b[i] * 0.25; }
    else if (f === 'lisse') { const e = bruit(n, 5, 9); creux(60, 160, 1.2, 0.12); for (let i = 0; i < H.length; i++) H[i] += a[i] * 0.03 + c[i] * 0.09 + e[i] * 0.35; }
    else if (f === 'gresee') for (let i = 0; i < H.length; i++) H[i] = a[i] * 0.42 + b[i] * 0.12 + d[i] * 0.1;
    else if (f === 'grattefin' || f === 'grattemoyen') { const g = f === 'grattemoyen', k = bruit(n, g ? 78 : 118, 6), l = bruit(n, g ? 150 : 210, 7); for (let i = 0; i < H.length; i++) H[i] = (g ? 2.3 : 1.35) * (Math.abs(k[i]) * 1.5 - 0.5) + (g ? 0.9 : 0.6) * l[i] + a[i] * 0.3; }
    else { const k = bruit(n, 200, 6); creux(900, 7, 1.1, 1.1); for (let i = 0; i < H.length; i++) H[i] += Math.max(0, k[i]) * 1.25 + a[i] * 0.4 + c[i] * 0.12; }
    return (cacheE[f] = matiere(H, n, 1.17, 1, (i, dh) => 0.93 + cl(dh * 0.055, -0.16, 0.05) + d[i] * 0.012 + a[i] * 0.012, i => c[i] * 0.004));
  }
  // ------------------------------------------------------------ COUVERTURES (carreau de 2,56 m, 2,5 mm par point)
  const COUV = { meca: [8, 7, 0, 26], romane: [8, 7, 0, 24], canal: [12, 6, 0, 20], plate: [16, 20, 0.5, 13], ardoise: [12, 20, 0.5, 6] }, cacheC = {};
  function couverture(t) {
    if (cacheC[t]) return cacheC[t]; const n = 1024, H = new Float32Array(n * n), pas = 2560 / n, D = COUV[t], a = bruit(n, 256, 11), b = bruit(n, 60, 12), c = bruit(n, 14, 13), U = new Float32Array(n * n), T = new Float32Array(n * n), ht = new Float32Array(4096), h2 = (p, q) => ht[(((p | 0) + 64) * 61 + ((q | 0) + 64) * 37) & 4095]; { const r = alea(4177); for (let i = 0; i < 4096; i++) ht[i] = r(); }
    if (!D) {   // zinc à joints debout, bac acier nervuré
      const bac = t === 'bac', nb = bac ? 10 : 5, w = 2560 / nb; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const m = (x * pas) % w; H[y * n + x] = bac ? 38 * cl(Math.min(m, 90 - m) / 22, 0, 1) : m < 24 ? 26 * cl(Math.min(m, 24 - m) / 5, 0, 1) : c[y * n + x] * 1.6; U[y * n + x] = 1; }
      return (cacheC[t] = matiere(H, n, pas, 1, (i, dh) => 0.9 + c[i] * 0.05 + b[i] * 0.02 + cl(dh * 0.006, -0.2, 0.04)));
    }
    const [nc, nr, st, ep] = D, prof = { meca: u => 11 * Math.pow(Math.abs(Math.sin(u * 2 * Math.PI)), 0.75) + (u > 0.93 ? 9 : 0) + (u < 0.05 ? -5 : 0), romane: u => u < 0.46 ? 44 * Math.pow(Math.sin(u / 0.46 * Math.PI), 0.75) : 3 + 4 * Math.pow(Math.abs(Math.sin((u - 0.46) / 0.54 * Math.PI * 2)), 0.8), canal: null, plate: u => 1.6 * Math.sin(u * Math.PI) - (u < 0.03 || u > 0.97 ? 5 : 0), ardoise: u => (u < 0.018 || u > 0.982 ? -3 : 0) }[t];
    for (let y = 0; y < n; y++) { const v = y / n * nr, R = Math.floor(v), s = v - R;                      // y monte vers le faîtage : le bas de chaque tuile (s = 0) recouvre le rang du dessous
      for (let x = 0; x < n; x++) { const u0 = x / n * nc + (R % 2) * st, K = Math.floor(u0) % nc, u = u0 - Math.floor(u0), i = y * n + x, m = h2(K, R), bas = t === 'plate' ? 0.02 * Math.pow(Math.abs(u - 0.5) * 2, 2) : 0;
        const p = t === 'canal' ? (K % 2 ? 46 * Math.sin(u * Math.PI) + 12 : 24 - 40 * Math.sin(u * Math.PI)) : prof(u), e = cl((s - bas) / (t === 'ardoise' ? 0.03 : 0.05), 0, 1);
        const pn = t === 'plate' || t === 'ardoise' ? 1 : cl(p / (t === 'meca' ? 14 : 44), 0, 1); H[i] = p + ep * (1 - s) * e + (m - 0.5) * (t === 'ardoise' ? 2 : 4) * (u - 0.5) + a[i] * 0.35 + b[i] * 0.5; U[i] = (0.60 + (m - 0.5) * 0.05) * (0.72 + 0.28 * pn) * (1 - 0.5 * Math.pow(cl(1 - s / (t === 'ardoise' ? 0.05 : 0.1), 0, 1), 1.5)) * (0.93 + 0.07 * cl(1 - (s - 0.85) / 0.15, 0, 1)); T[i] = 0; } }
    return (cacheC[t] = matiere(H, n, pas, 0.85, (i, dh) => U[i] + cl(dh * 0.008, -0.34, 0.06) + c[i] * 0.05 + a[i] * 0.03 + (b[i] > 0.55 ? 0.05 : 0), i => t === 'ardoise' ? T[i] * 0.03 : T[i] * 0.07));
  }
  // ------------------------------------------------------------ PELOUSE, gravier, enrobé
  function pelouse() {
    const n = 1024, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), r = alea(77); g.fillStyle = '#33451c'; g.fillRect(0, 0, n, n); g.lineCap = 'round';
    for (let i = 0; i < 26000; i++) { const x = r() * n, y = r() * n, k = i / 26000, l = 9 + r() * 17, an = -Math.PI / 2 + (r() - 0.5) * 2.6, h = 72 + r() * 26, s = 28 + r() * 22, v = 15 + k * 22 + r() * 13; g.strokeStyle = r() < 0.05 ? 'hsl(48,38%,' + (34 + r() * 16) + '%)' : 'hsl(' + h + ',' + s + '%,' + v + '%)'; g.lineWidth = 1.1 + r() * 1.5; const cx = x + Math.cos(an) * l, cy = y + Math.sin(an) * l, q = (r() - 0.5) * 8;
      for (const dx of [0, x < 30 ? n : x > n - 30 ? -n : 0]) for (const dy of [0, y < 30 ? n : y > n - 30 ? -n : 0]) { if ((dx || dy) && !(dx + dy)) continue; g.beginPath(); g.moveTo(x + dx, y + dy); g.quadraticCurveTo((x + cx) / 2 + q + dx, (y + cy) / 2 + dy, cx + dx, cy + dy); g.stroke(); } }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = anis; t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function granulat() {   // sert au gravier (de près) et à l'enrobé (plus sombre)
    const n = 512, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), r = alea(31); g.fillStyle = '#6f6b64'; g.fillRect(0, 0, n, n);
    for (let i = 0; i < 5200; i++) { const x = r() * n, y = r() * n, a = 2.5 + r() * 4.5, b = a * (0.55 + r() * 0.4), an = r() * 3.14, l = 52 + r() * 34, s = 4 + r() * 9; for (const dx of [0, x < 9 ? n : x > n - 9 ? -n : 0]) for (const dy of [0, y < 9 ? n : y > n - 9 ? -n : 0]) { g.fillStyle = 'rgba(30,26,20,.5)'; g.beginPath(); g.ellipse(x + dx + 1, y + dy + 1.4, a, b, an, 0, 7); g.fill(); g.fillStyle = 'hsl(' + (28 + r() * 16) + ',' + s + '%,' + l + '%)'; g.beginPath(); g.ellipse(x + dx, y + dy, a, b, an, 0, 7); g.fill(); } }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = anis; t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  let texSol = null, texGra = null, texMac = null;
  const macro = () => texMac || (texMac = (() => { const n = 256, A = bruit(n, 6, 21), B = bruit(n, 17, 22), C = bruit(n, 60, 23), D = bruit(n, 3, 24), p = new Uint8Array(n * n * 4); for (let i = 0; i < n * n; i++) { p[i * 4] = 127 + 120 * (A[i] * 0.55 + B[i] * 0.3 + C[i] * 0.15); p[i * 4 + 1] = 127 + 120 * (B[i] * 0.6 + C[i] * 0.4); p[i * 4 + 2] = 127 + 120 * (D[i] * 0.7 + A[i] * 0.3); p[i * 4 + 3] = 255; } return texDe(p, n, false); })());

  function grillage(col) {   // panneau rigide : fils tous les 5 cm × 20 cm
    const m = new THREE.MeshStandardMaterial({ color: col, side: THREE.DoubleSide, transparent: true, depthWrite: false, roughness: 0.6 }); m.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRw = (modelMatrix * vec4(position, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRw;').replace('#include <map_fragment>', `vec3 dn = normalize(cross(dFdx(vRw), dFdy(vRw))); vec2 q = vec2(dot(vRw.xz, normalize(vec2(-dn.z, dn.x) + 1e-5)) / 0.05, vRw.y / 0.2), w = max(fwidth(q), vec2(1e-4)), e = vec2(0.05, 0.0125);
        vec2 d = abs(fract(q) - 0.5), l = clamp((e - (0.5 - d)) / w + 0.5, 0.0, 1.0); l = mix(l, e * 2.0, smoothstep(0.35, 1.0, w)); diffuseColor.a *= max(l.x, l.y) + 0.04;`); }; m.customProgramCacheKey = () => 'rr-fil'; return m;
  }
  // ------------------------------------------------------------ petites variations à l'échelle du mur (sans elles, un mur paraît « dessiné »)
  const U = { mac: { value: null }, bas: { value: 0 }, haut: { value: 3 }, mq: { value: null }, mqR: { value: new THREE.Vector3(1e6, 1e6, 1) } };
  const PATCH = new Map();   // matière -> ses réglages d'origine
  function varier(m, amp, sale, cle, tu, mur) {   // mur : grain posé d'après la position (même sens partout, sans raccord dans les angles) ;   // tu : [tuiles par rang, rangs, décalage] — chaque tuile a sa nuance, sans répétition
    m.onBeforeCompile = sh => { sh.uniforms.uMac = U.mac; sh.uniforms.uBas = U.bas; sh.uniforms.uHaut = U.haut;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRw;\nvarying vec3 vRn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRw = (modelMatrix * vec4(position, 1.0)).xyz; vRn = mat3(modelMatrix) * normal;' + (mur ? '\n{ vec3 an = abs(vRn); vec2 u = an.y > 0.7 ? vRw.xz : vec2(an.x > an.z ? vRw.z : vRw.x, vRw.y); vMapUv = vNormalMapUv = u / 0.6; }' : ''));
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRw;\nvarying vec3 vRn;\nuniform sampler2D uMac;\nuniform float uBas;\nuniform float uHaut;').replace('#include <map_fragment>', `#include <map_fragment>
        { vec2 p = abs(vRn.y) > 0.6 ? vRw.xz : vec2(abs(vRn.x) > abs(vRn.z) ? vRw.z : vRw.x, vRw.y);
          float a = texture2D(uMac, p / 5.3).r - 0.5, b = texture2D(uMac, p / 1.37 + 0.37).g - 0.5; diffuseColor.rgb *= 1.0 + (a * 0.65 + b * 0.35) * ${amp.toFixed(3)};
          ${tu ? `{ vec2 q = vMapUv * vec2(${tu[0].toFixed(1)}, ${tu[1].toFixed(1)}); float R = floor(q.y); q.x += mod(R, 2.0) * ${tu[2].toFixed(1)}; vec2 k = vec2(floor(q.x), R), h = fract(sin(vec2(dot(k, vec2(12.9898, 78.233)), dot(k, vec2(39.346, 11.135)))) * 43758.5453); float f = 1.0 - smoothstep(0.35, 1.1, max(fwidth(q.x), fwidth(q.y))); diffuseColor.rgb *= 1.0 + ((h.x - 0.5) * 0.24 - step(0.95, h.y) * 0.13) * f; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.ggg * vec3(1.5, 1.0, 0.72), 0.16 + (h.y - 0.5) * 0.24 * f); }` : ''}
          ${sale > 0 ? `float c = texture2D(uMac, vec2(p.x / 1.9, p.y / 21.0)).g, t = texture2D(uMac, p / 3.1 + 0.6).b, h = vRw.y - uBas;
          float s = smoothstep(0.50, 0.78, c) * 0.55 + smoothstep(0.52, 0.8, t) * 0.5 + exp(-max(h, 0.0) * 2.6) * (0.6 + t * 0.5);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.70, 0.67, 0.61), clamp(s, 0.0, 1.0) * ${sale.toFixed(3)});` : ''} }`); };
    m.customProgramCacheKey = () => 'rr-' + cle;
  }
  function poser(m, o, fn) { if (!m) return; if (!PATCH.has(m)) { const s = { onBeforeCompile: m.onBeforeCompile, key: m.customProgramCacheKey, normalMap: m.normalMap, normalScale: m.normalScale && m.normalScale.clone() }; Object.keys(o).forEach(k => { s[k] = m[k]; }); PATCH.set(m, s); } Object.assign(m, o); if (fn) fn(m); m.needsUpdate = true; }
  function oter() { PATCH.forEach((s, m) => { const { key, onBeforeCompile, ...o } = s; Object.assign(m, o); m.onBeforeCompile = onBeforeCompile; m.customProgramCacheKey = key; m.needsUpdate = true; }); PATCH.clear(); }

  // ------------------------------------------------------------ CIEL : dégradé, nuages et lisière d'arbres au loin
  const S = { sol: new THREE.Vector3(-0.5, 0.62, 0.6).normalize(), k: { value: 1 }, uSol: { value: new THREE.Vector3() }, brume: new THREE.Color('#bccbd3') };
  const cielMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, uniforms: { uK: S.k, uS: S.uSol, uB: { value: S.brume }, uL: { value: 1 } },
    vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vD; uniform float uK, uL; uniform vec3 uS, uB;
      float h2(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
      float ns(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
      float fb(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * ns(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1; a *= 0.5; } return s; }
      void main() { vec3 d = normalize(vD); float y = max(d.y, 0.0), sd = max(dot(d, uS), 0.0);
        vec3 c = mix(vec3(0.66, 0.78, 0.90), vec3(0.13, 0.30, 0.66), pow(y, 0.55)); c = mix(uB * 1.02, c, smoothstep(0.0, 0.16, y)); c += vec3(1.0, 0.86, 0.66) * (pow(sd, 6.0) * 0.10 + pow(sd, 180.0) * 0.8);
        vec2 p = d.xz / (y + 0.16) * 1.15; float n = fb(p + 7.3), m = smoothstep(0.50, 0.80, n) * smoothstep(0.02, 0.22, y), o = fb(p + 7.3 + uS.xz * 0.16);
        c = mix(c, mix(vec3(0.70, 0.75, 0.82), vec3(1.08, 1.06, 1.03), clamp(0.75 + (n - o) * 3.2, 0.0, 1.0)), m * 0.88);
        if (uL > 0.5) { float az = abs(atan(d.x, d.z)) * 26.0; vec2 q = vec2(az, 0.0); float ht = 0.003 + 0.013 * ns(q * 0.35 + 3.0) + 0.010 * ns(q * 2.3) + 0.0075 * ns(q * 7.0) + 0.004 * ns(q * 19.0); float e = 1.0 - smoothstep(ht - 0.0025, ht + 0.0008, d.y);
          float lu = ns(vec2(az * 3.0, d.y * 420.0)) * 0.5 + ns(vec2(az * 1.1, d.y * 150.0)) * 0.5; vec3 fo = mix(vec3(0.045, 0.075, 0.030), vec3(0.17, 0.23, 0.085), lu * smoothstep(-0.01, ht, d.y)); c = mix(c, mix(fo, uB, 0.26 + 0.16 * ns(q * 0.3)), e); }
        if (d.y < 0.0) c = mix(c, vec3(0.16, 0.18, 0.10), smoothstep(0.0, -0.12, d.y) * (1.0 - uL));
        gl_FragColor = vec4(c * uK, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const ciel = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), cielMat); ciel.frustumCulled = false; ciel.renderOrder = -10; ciel.userData.rr = 1;
  let env = null;
  function envFaire() { if (env) env.dispose(); const sc = new THREE.Scene(), m = new THREE.Mesh(ciel.geometry, cielMat); sc.add(m); const l = cielMat.uniforms.uL, k = S.k.value; l.value = 1; S.k.value = 1; const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; const pm = new THREE.PMREMGenerator(renderer); env = pm.fromScene(sc, 0, 0.1, 100); pm.dispose(); renderer.toneMapping = tm; l.value = 1; S.k.value = k; return env.texture; }
  // clarté du ciel et du sol dans une direction (mêmes tons que le dessin du ciel)
  function clarte(d, c) { const y = d.y; if (y >= 0) { const t = Math.pow(y, 0.55); c.setRGB(0.80 + (0.46 - 0.80) * t, 0.85 + (0.56 - 0.85) * t, 0.90 + (0.76 - 0.90) * t); } else c.setRGB(0.31, 0.30, 0.24); return c; }

  // ------------------------------------------------------------ lumières et réglages de la scène
  const soleil = new THREE.DirectionalLight('#fff5e8', 4.0); soleil.castShadow = true; soleil.shadow.mapSize.set(2048, 2048); soleil.visible = false;
  const voute = new THREE.DirectionalLight('#ffffff', 1); voute.castShadow = true; voute.shadow.mapSize.set(2048, 2048); voute.visible = false;
  const R = { on: false, ctr: new THREE.Vector3(), ray: 12, exposition: 1.02 }, avant = {};
  // cadre de l'ombre : toute la scène proche, ou juste le morceau de mur regardé ; décalé d'une fraction de point à chaque passe (dx, dy)
  const vu = { c: new THREE.Vector3(), r: 40 }, LOIN = 130, vX = new THREE.Vector3(), vY = new THREE.Vector3();
  const cadrer = (l, d, dx = 0, dy = 0) => { const r = vu.r, px = 2 * r / l.shadow.mapSize.x, c = l.shadow.camera; vX.set(-d.z, 0, d.x); if (vX.lengthSq() < 1e-6) vX.set(1, 0, 0); vX.normalize(); vY.crossVectors(d, vX).normalize();
    l.target.position.copy(vu.c).addScaledVector(vX, dx * px).addScaledVector(vY, dy * px); l.position.copy(l.target.position).addScaledVector(d, LOIN); if (c.right !== r) { c.left = c.bottom = -r; c.right = c.top = r; c.near = 1; c.far = LOIN * 2; c.updateProjectionMatrix(); l.shadow.bias = -0.012 / LOIN; l.shadow.normalBias = Math.max(0.006, px * 0.9); } l.target.updateMatrixWorld(); l.updateMatrixWorld(); };
  // selon la distance de la caméra : de près, ombres très fines ; de loin, arbres et voisins compris
  const viser = (large) => { const d = camera.position.distanceTo(R.ctr), pres = !large && d < R.ray * 0.9; camera.getWorldDirection(vX); if (pres) { vu.r = cl(d * 0.7, 4, 12); vu.c.copy(camera.position).addScaledVector(vX, vu.r * 0.55); } else { vu.r = cl(R.ray * 2.6, 30, 46); vu.c.copy(R.ctr); } };
  function solPrincipal(m) { m.onBeforeCompile = sh => { sh.uniforms.uMac = U.mac; sh.uniforms.uGra = { value: texGra }; sh.uniforms.uMq = U.mq; sh.uniforms.uMqR = U.mqR;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRw = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRw;\nuniform sampler2D uMac;\nuniform sampler2D uGra;\nuniform sampler2D uMq;\nuniform vec3 uMqR;').replace('#include <map_fragment>', `{ vec2 p = vRw.xz; float L = length(vRw - cameraPosition);
        vec3 g1 = texture2D(map, p / 1.7).rgb, g2 = texture2D(map, mat2(0.8, 0.6, -0.6, 0.8) * p / 4.3).rgb, g = mix(g1, g2, clamp(0.35 + L / 90.0, 0.35, 0.75));
        float a = texture2D(uMac, p / 23.0).r - 0.5, b = texture2D(uMac, p / 6.1 + 0.3).g - 0.5, c = texture2D(uMac, p / 71.0).b - 0.5;
        g *= 1.12 + a * 0.6 + b * 0.45; g = mix(g, g.ggg * vec3(1.05, 1.0, 0.50), clamp(0.42 + a * 0.8 + c * 0.9, 0.0, 0.85));
        vec3 q3 = vec3(0.0); vec2 mu = (p - uMqR.xy) / uMqR.z; if (mu.x > 0.0 && mu.x < 1.0 && mu.y > 0.0 && mu.y < 1.0) q3 = texture2D(uMq, mu).rgb;
        #ifdef USE_COLOR
          q3 = max(q3, vColor);
        #endif
        { vec3 gr = texture2D(uGra, p / 1.1).rgb, en = texture2D(uGra, p / 0.55).rgb; g = mix(g, g * vec3(1.12, 1.02, 0.86), q3.b);
          g = mix(g, en * vec3(0.20, 0.20, 0.21) * (1.0 + b * 0.3), q3.r); g = mix(g, gr * vec3(0.62, 0.60, 0.56), q3.g); }
        diffuseColor.rgb = g; }`).replace('#include <color_fragment>', ''); };
    m.customProgramCacheKey = () => 'rr-sol' + (m.vertexColors ? 'c' : ''); m.needsUpdate = true; }
  const matSol = v => { const m = new THREE.MeshStandardMaterial({ map: texSol, roughness: 1, vertexColors: v, polygonOffset: !v, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }); solPrincipal(m); return m; };
  let mSol = null, mSolC = null, mVitre = null, mVoile = null, mNoir = null, mGrav = null;

  // réglages des matières de la maison selon le dossier (finition, couverture)
  function matieres(o) {
    U.mac.value = macro(); const E = enduit(finiDe(o.finition)), V = enduit('taloche'), C = couverture(o.couv || 'meca'), un = k => new THREE.Vector2(k, k);
    poser(MAT.enduit, { map: E.map, normalMap: E.nor, normalScale: un(1.2), bumpMap: null, roughness: 0.96 }, m => varier(m, 0.045, 0, 'neuf', null, true));
    poser(MAT.enduit2, { map: E.map, normalMap: E.nor, normalScale: un(1.2), bumpMap: null, roughness: 0.96 }, m => varier(m, 0.045, 0, 'neuf', null, true));
    poser(MAT.mur, { map: V.map, normalMap: V.nor, normalScale: un(1.1), bumpMap: null, roughness: 1 }, m => varier(m, 0.16, 0.62, 'vieux', null, true));
    poser(MAT.toit, { map: C.map, normalMap: C.nor, normalScale: un(1), bumpMap: null }, m => { const q = COUV[o.couv || 'meca']; varier(m, 0.34, 0, 'toit' + (o.couv || ''), q && q.slice(0, 3)); });
    (o.facs || []).forEach(m => poser(m, {}, x => varier(x, 0.14, 0.4, 'fac')));
    poser(MAT.soub, { map: V.map, normalMap: V.nor, normalScale: un(0.8) }, m => varier(m, 0.15, 0.5, 'soub', null, true));
    poser(MAT.appui, { map: enduit('gresee').map, normalMap: enduit('gresee').nor, normalScale: un(0.5) });
    poser(MAT.pierreB, {}, m => varier(m, 0.12, 0.12, 'pierreb')); poser(MAT.briqueB, {}, m => varier(m, 0.12, 0.1, 'briqueb'));
    poser(MAT.beton, {}, m => varier(m, 0.14, 0.2, 'beton')); poser(MAT.bois, {}, m => varier(m, 0.2, 0, 'bois'));
    [MAT.cadre, MAT.cadreV].forEach(m => poser(m, { roughness: 0.38, envMap: env.texture, envMapIntensity: 0.45 })); [MAT.porte, MAT.porteN].forEach(m => poser(m, { roughness: 0.42, envMap: env.texture, envMapIntensity: 0.45 })); [MAT.garage, MAT.garageN].forEach(m => poser(m, { roughness: 0.45, envMap: env.texture, envMapIntensity: 0.4 }));
    poser(MAT.vitre, { color: new THREE.Color('#0d1418'), roughness: 0.02, metalness: 0, envMap: env.texture, envMapIntensity: 1, opacity: 1, transparent: true, premultipliedAlpha: false }, m => {   // vitre : claire de face, miroir du ciel en biais
      m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `float fz = 0.10 + 0.80 * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 4.0); vec3 rf = getIBLRadiance(geometryViewDir, normal, 0.03); outgoingLight = rf * fz / max(fz + 0.10, 0.001); diffuseColor.a = min(1.0, fz + 0.10);\n#include <opaque_fragment>`); }; m.customProgramCacheKey = () => 'rr-vitre'; });
  }
  const toile = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t; };
  // derrière chaque vitre : pièce sombre et voilage, sinon la baie paraît vide
  function vitrage(g, w, h, x, y, z, n) {
    if (!mNoir) { mNoir = new THREE.MeshStandardMaterial({ roughness: 1, map: toile(8, 128, (q, a, b) => { const k = q.createLinearGradient(0, 0, 0, b); k.addColorStop(0, '#15161a'); k.addColorStop(0.55, '#26241f'); k.addColorStop(1, '#3a3229'); q.fillStyle = k; q.fillRect(0, 0, a, b); }) });
      mVoile = new THREE.MeshStandardMaterial({ roughness: 1, transparent: true, side: THREE.DoubleSide, map: toile(256, 64, (q, a, b) => { const I = q.createImageData(a, b); for (let j = 0; j < b; j++) for (let i = 0; i < a; i++) { const p = i / a, v = 0.80 + 0.13 * Math.sin(p * 6.283 * 9 + Math.sin(p * 6.283 * 2) * 1.6) + 0.05 * Math.sin(p * 6.283 * 23 + 1), k = (j * a + i) * 4; I.data[k] = 250 * v; I.data[k + 1] = 248 * v; I.data[k + 2] = 240 * v; I.data[k + 3] = 214 - 60 * v + 40 * Math.sin(p * 6.283 * 9); } q.putImageData(I, 0, 0); }) }); }
    const pl = (mat, ww, xx, zz, rep) => { const G = new THREE.PlaneGeometry(ww, h); if (rep) { const u = G.attributes.uv; for (let i = 0; i < u.count; i++) u.setX(i, u.getX(i) * rep + n * 0.31); } const m = new THREE.Mesh(G, mat); m.position.set(xx, y, zz); m.receiveShadow = true; m.userData.rr = 1; g.add(m); };
    pl(mNoir, w, x, z - 0.105); const L = w * (n % 2 ? 0.62 : 0.55), dr = n % 2; pl(mVoile, L, dr ? x + (w - L) / 2 : x - (w - L) / 2, z - 0.06, Math.max(0.5, L / 0.9));
  }

  // plan du sol autour de la maison (m, repère maison) : rues, chemins ; rouge = enrobé, vert = gravier ou terre, bleu = herbe haute
  function solPlan(o) { if (U.mq.value) { U.mq.value.dispose(); U.mq.value = null; U.mqR.value.set(1e6, 1e6, 1); } if (!o || !o.voies.length) { U.mq.value = macro(); return; } const n = 1024, T = 230, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), X = x => (x - o.c[0] + T / 2) / T * n, Y = y => (-y + o.c[1] + T / 2) / T * n; g.fillStyle = '#000040'; g.fillRect(0, 0, n, n); g.lineJoin = g.lineCap = 'round';
    const tr = (v, l, col) => { g.strokeStyle = col; g.lineWidth = l / T * n; g.beginPath(); v.pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](X(p[0]), Y(p[1]))); g.stroke(); }; o.voies.filter(v => !v.dur).forEach(v => tr(v, v.l, '#00ff00')); o.voies.filter(v => v.dur).forEach(v => tr(v, v.l + 2.4, '#00b000')); o.voies.filter(v => v.dur).forEach(v => tr(v, v.l, '#ff0000'));
    (o.parcelle || []).forEach(pl => { g.globalCompositeOperation = 'destination-out'; g.beginPath(); pl.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](X(p[0]), Y(p[1]))); g.fill(); g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#000'; g.fillRect(0, 0, n, n); g.globalCompositeOperation = 'source-over'; });
    const t = new THREE.CanvasTexture(c); t.flipY = false; t.anisotropy = anis; U.mq.value = t; U.mqR.value.set(o.c[0] - T / 2, -o.c[1] - T / 2, T); }
  // ------------------------------------------------------------ MAISONS VOISINES (emprises et hauteurs IGN) : murs clairs, fenêtres dessinées, toit à deux pans si le plan est rectangulaire
  let mNbM = null, mNbT = null, CACHE = [];
  // ce qui se trouve entre la caméra et la maison s'efface (voisin, arbre) ; rend vrai si quelque chose a changé
  function degager() { const P = camera.position, ux = R.ctr.x - P.x, uz = R.ctr.z - P.z, D = Math.hypot(ux, uz) || 1, haut = P.y > D * 1.6; let ch = false; CACHE.forEach(q => { const dx = q.x - P.x, dz = q.z - P.z, t = (dx * ux + dz * uz) / D, l = Math.abs(dx * uz - dz * ux) / D, on = haut || !(t > -q.r - 1 && t < D - R.ray * 0.35 && l < q.r + R.ray * 0.35 + R.ray * 0.6 * cl(t / D, 0, 1)); if (on !== q.on) { q.on = on; q.voir(on); ch = true; } }); return ch; }
  function voisins(L) {
    if (!mNbM) { const t = toile(256, 256, (g, a, b) => { g.fillStyle = '#eee'; g.fillRect(0, 0, a, b); const r = alea(3); for (let i = 0; i < 2600; i++) { g.fillStyle = 'rgba(' + (r() < 0.5 ? '0,0,0' : '255,255,255') + ',.02)'; g.fillRect(r() * a, r() * b, 3, 3); } g.fillStyle = '#d8d4cb'; g.fillRect(82, 172, 92, 6); g.fillStyle = '#f7f7f5'; g.fillRect(86, 66, 84, 106); const k = g.createLinearGradient(0, 70, 0, 168); k.addColorStop(0, '#5f6d78'); k.addColorStop(0.5, '#2d343a'); k.addColorStop(1, '#22272b'); g.fillStyle = k; g.fillRect(92, 72, 33, 94); g.fillRect(131, 72, 33, 94); g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(86, 66, 84, 5); }); t.wrapT = THREE.RepeatWrapping; t.anisotropy = anis;
      mNbM = new THREE.MeshStandardMaterial({ map: t, roughness: 1, vertexColors: true, side: THREE.DoubleSide }); const c = couverture('meca'); mNbT = new THREE.MeshStandardMaterial({ map: c.map, normalMap: c.nor, roughness: 0.95, vertexColors: true, side: THREE.DoubleSide }); }
    const g = new THREE.Group(), A = () => ({ p: [], n: [], u: [], c: [], i: [] }), MU = ['#efe9dc', '#e6dcc6', '#f2efe8', '#d8cbb2', '#e2d2b8', '#c9beae', '#b98468'], TO = ['#b06a4e', '#94543f', '#a3614a', '#7a5a4c', '#5d6168', '#8a4d3b'], col = new THREE.Color(), a3 = new THREE.Vector3(), b3 = new THREE.Vector3(), nn = new THREE.Vector3();
    const face = (G, P, UV, c) => { const k = G.p.length / 3; a3.subVectors(P[1], P[0]); b3.subVectors(P[P.length - 1], P[0]); nn.crossVectors(a3, b3).normalize(); P.forEach((q, i) => { G.p.push(q.x, q.y, q.z); G.n.push(nn.x, nn.y, nn.z); G.u.push(UV[i][0], UV[i][1]); G.c.push(c.r, c.g, c.b); }); for (let i = 1; i + 1 < P.length; i++) G.i.push(k, k + i, k + i + 1); };
    L.forEach((v, iv) => { const M = A(), T = A(); let R0 = v.ring.slice(); const e = R0.length - 1; if (Math.hypot(R0[0][0] - R0[e][0], R0[0][1] - R0[e][1]) < 0.01) R0.pop(); if (R0.length < 3) return; let ar = 0; R0.forEach((p, i) => { const q = R0[(i + 1) % R0.length]; ar += p[0] * q[1] - q[0] * p[1]; }); ar /= 2; if (ar < 0) { R0.reverse(); ar = -ar; } if (ar < 6) return;
      let B = null; R0.forEach((p, i) => { const q = R0[(i + 1) % R0.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 1) return; const ux = (q[0] - p[0]) / l, uy = (q[1] - p[1]) / l; let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; R0.forEach(o => { const a = o[0] * ux + o[1] * uy, b = -o[0] * uy + o[1] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }); const S = (a1 - a0) * (b1 - b0); if (!B || S < B.S) B = { S, ux, uy, a0, a1, b0, b1 }; }); if (!B) return;
      if (B.a1 - B.a0 < B.b1 - B.b0) B = { S: B.S, ux: -B.uy, uy: B.ux, a0: B.b0, a1: B.b1, b0: -B.a1, b1: -B.a0 }; const W = B.b1 - B.b0, gable = ar / B.S > 0.72 && W < 15, zb = v.z - 0.6, ze = v.z + cl(v.H, 2.2, 30), h = fr(iv * 0.618 + 0.17), cm = col.set(MU[Math.floor(h * MU.length)]).clone(), ct = col.set(TO[Math.floor(fr(h * 7.3) * TO.length)]).clone(), V = (x, y, z) => new THREE.Vector3(x, z, -y), Q = (a, b, z) => V(a * B.ux - b * B.uy, a * B.uy + b * B.ux, z), et = Math.max(1, Math.round((ze - v.z) / 2.8));
      const ring = gable ? [[B.a0, B.b0], [B.a1, B.b0], [B.a1, B.b1], [B.a0, B.b1]].map(q => [q[0] * B.ux - q[1] * B.uy, q[0] * B.uy + q[1] * B.ux]) : R0;
      ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), nf = l > 3 ? Math.round(l / 3.4) || 1 : 0, u1 = nf || 0.05, t0 = -0.6 / 2.8, t1 = et; face(M, [V(...p, zb), V(...q, zb), V(...q, ze), V(...p, ze)], nf ? [[0, t0], [u1, t0], [u1, t1], [0, t1]] : [[0.02, 0], [0.06, 0], [0.06, t1], [0.02, t1]], cm); });
      if (gable) { const o = 0.35, pt = W > 9 ? 0.7 : 0.82, zr = ze + W / 2 * pt, bm = (B.b0 + B.b1) / 2, ls = Math.hypot(W / 2 + o, (W / 2 + o) * pt) / 2.56, la = (B.a1 - B.a0 + 2 * o) / 2.56, zo = ze - o * pt + 0.12, zt = zr + 0.12; face(T, [Q(B.a0 - o, B.b0 - o, zo), Q(B.a1 + o, B.b0 - o, zo), Q(B.a1 + o, bm, zt), Q(B.a0 - o, bm, zt)], [[0, 0], [la, 0], [la, ls], [0, ls]], ct); face(T, [Q(B.a1 + o, B.b1 + o, zo), Q(B.a0 - o, B.b1 + o, zo), Q(B.a0 - o, bm, zt), Q(B.a1 + o, bm, zt)], [[0, 0], [la, 0], [la, ls], [0, ls]], ct);
        [B.a0, B.a1].forEach(a => face(M, [Q(a, B.b0, ze), Q(a, B.b1, ze), Q(a, bm, zr)], [[0.02, 0.05], [0.1, 0.05], [0.06, 0.1]], cm)); }
      else { const k = T.p.length / 3, sh = THREE.ShapeUtils.triangulateShape(R0.map(q => new THREE.Vector2(q[0], q[1])), []); R0.forEach(q => { T.p.push(q[0], ze, -q[1]); T.n.push(0, 1, 0); T.u.push(q[0] / 2.56, q[1] / 2.56); T.c.push(0.42, 0.42, 0.41); }); sh.forEach(t => T.i.push(k + t[0], k + t[1], k + t[2])); }
      const u = new THREE.Group(); const xs = R0.map(q => q[0]), ys = R0.map(q => -q[1]), mx = (Math.min(...xs) + Math.max(...xs)) / 2, mz = (Math.min(...ys) + Math.max(...ys)) / 2; CACHE.push({ x: mx, z: mz, r: Math.hypot(Math.max(...xs) - mx, Math.max(...ys) - mz), voir: on => { u.visible = on; }, on: true }); g.add(u);
      [[M, mNbM], [T, mNbT]].forEach(([G, m]) => { if (!G.i.length) return; const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(G.p, 3)); b.setAttribute('normal', new THREE.Float32BufferAttribute(G.n, 3)); b.setAttribute('uv', new THREE.Float32BufferAttribute(G.u, 2)); b.setAttribute('color', new THREE.Float32BufferAttribute(G.c, 3)); b.setIndex(G.i); const o = new THREE.Mesh(b, m); o.castShadow = o.receiveShadow = true; u.add(o); }); }); return g;
  }
  // ------------------------------------------------------------ ARBRES (loin de la maison, hors de la parcelle) : un seul modèle, copié
  let arbreG = null, arbreP = null, arbreM = null, troncM = null;
  function arbres(T0) {   // les plus proches en détail, les autres allégés
    if (!T0.length) return null; const g = new THREE.Group(), d2 = q => Math.hypot(q.x - R.ctr.x, q.z - R.ctr.z), O = T0.slice().sort((a, b) => d2(a) - d2(b)).slice(0, 90); planter(g, O.slice(0, 12), false); planter(g, O.slice(12), true); return g;
  }
  function planter(gr, L, loin) {
    if (!L.length) return;
    if (!(loin ? arbreP : arbreG)) { const r = alea(9), P = [], N = [], T = [], I = [], bl = []; for (let i = 0; i < 16; i++) { const a = i * 2.4, v = i / 15, k = (0.62 - 0.5 * v) * (0.75 + r() * 0.4); bl.push([Math.cos(a) * k, 0.12 + v * 0.98, Math.sin(a) * k, 0.27 + r() * 0.12]); } const CO = [];
      for (let i = 0; i < (loin ? 230 : 1150); i++) { const b = bl[i % bl.length], z = r() * 2 - 1, f = r() * 6.283, s = Math.sqrt(1 - z * z), nx = s * Math.cos(f), ny = z, nz = s * Math.sin(f), e = b[3] * (0.62 + r() * 0.45), cx = b[0] + nx * e, cy = b[1] + ny * e * 0.9, cz = b[2] + nz * e, q = (0.075 + r() * 0.055) * (loin ? 1.9 : 1), om = cl(0.42 + 0.62 * Math.hypot(cx, (cy - 0.6) * 0.8, cz) + (r() - 0.5) * 0.22 + ny * 0.12, 0.3, 1.15);
        const v = new THREE.Vector3(nx + (r() - 0.5), ny + (r() - 0.5), nz + (r() - 0.5)).normalize(), u = new THREE.Vector3(-v.z, 0.3, v.x).normalize(), w = new THREE.Vector3().crossVectors(v, u), k = P.length / 3, no = new THREE.Vector3(cx, (cy - 0.55) * 1.1 + 0.25, cz).normalize();
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, c]) => { P.push(cx + (u.x * a + w.x * c) * q, cy + (u.y * a + w.y * c) * q, cz + (u.z * a + w.z * c) * q); N.push(no.x, no.y, no.z); CO.push(om, om, om * 0.94); T.push((a + 1) / 2, (c + 1) / 2); }); I.push(k, k + 1, k + 2, k, k + 2, k + 3); }
      const arbreG0 = arbreG; arbreG = new THREE.BufferGeometry(); arbreG.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); arbreG.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); arbreG.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); arbreG.setAttribute('color', new THREE.Float32BufferAttribute(CO, 3)); arbreG.setIndex(I); if (loin) { arbreP = arbreG; arbreG = arbreG0; }
      if (!arbreM) { const tx = toile(256, 256, (g, w) => { for (let i = 0; i < 95; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * w * 0.40, x = w / 2 + Math.cos(a) * d, y = w / 2 + Math.sin(a) * d, l = 13 + r() * 13; g.save(); g.translate(x, y); g.rotate(r() * 6.283); g.fillStyle = 'hsl(' + (74 + r() * 24) + ',' + (24 + r() * 16) + '%,' + (24 + r() * 16) + '%)'; g.beginPath(); g.moveTo(-l, 0); g.quadraticCurveTo(0, -l * 0.55, l, 0); g.quadraticCurveTo(0, l * 0.55, -l, 0); g.fill(); g.restore(); } });
      arbreM = new THREE.MeshStandardMaterial({ map: tx, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1, vertexColors: true }); arbreM.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'); }; arbreM.customProgramCacheKey = () => 'rr-feuille'; troncM = new THREE.MeshStandardMaterial({ color: '#4d3f31', roughness: 1 }); } }
    const a = new THREE.InstancedMesh(loin ? arbreP : arbreG, arbreM, L.length), t = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.06, 1, 7), troncM, L.length), d = new THREE.Object3D(), c = new THREE.Color();
    L.forEach((q, i) => { d.rotation.set(0, i * 2.3, 0); d.scale.set(q.r, q.h * 0.70, q.r); d.position.set(q.x, q.y + q.h * 0.16, q.z); d.updateMatrix(); a.setMatrixAt(i, d.matrix); c.setHSL(0.16 + 0.1 * fr(i * 0.618), 0.16, 0.66 + 0.24 * fr(i * 0.37)); a.setColorAt(i, c); d.scale.set(q.r, q.h * 0.62, q.r); d.position.set(q.x, q.y + q.h * 0.3, q.z); d.updateMatrix(); t.setMatrixAt(i, d.matrix); const ma = new THREE.Matrix4(), mt = new THREE.Matrix4(), z0 = new THREE.Matrix4().makeScale(0, 0, 0); a.getMatrixAt(i, ma); t.getMatrixAt(i, mt); CACHE.push({ x: q.x, z: q.z, r: q.r, on: true, voir: on => { a.setMatrixAt(i, on ? ma : z0); t.setMatrixAt(i, on ? mt : z0); a.instanceMatrix.needsUpdate = t.instanceMatrix.needsUpdate = true; } }); });
    [a, t].forEach(m => { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; gr.add(m); });
  }
  // ------------------------------------------------------------ décor autour de la maison, refait avec elle : terrain jusqu'à l'horizon, arbres, bande de gravier, faîtières, descentes
  let decor = null;
  const vider = () => { if (decor) { scene.remove(decor); decor.traverse(o => { if (o.geometry && o.geometry !== arbreG && o.geometry !== arbreP && o.geometry !== gFait) o.geometry.dispose(); }); decor = null; } };
  // FAÎTIÈRES : demi-ronds posés le long d'une arête du toit (p, q : bouts, en m)
  let gFait = null, mFait = null;
  function faitiere(p, q) { const L = p.distanceTo(q), n = Math.max(1, Math.round(L / 0.36)); if (L < 0.2) return null; if (!gFait) { gFait = new THREE.CylinderGeometry(0.118, 0.106, 1.12, 12, 1, true, -Math.PI / 2, Math.PI); gFait.rotateX(Math.PI / 2); }
    mFait = mFait || new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide, map: enduit('gresee').map, normalMap: enduit('gresee').nor }); mFait.color.copy(MAT.toit.color).multiplyScalar(0.74);
    const m = new THREE.InstancedMesh(gFait, mFait, n), z = q.clone().sub(p).normalize(), x = new THREE.Vector3(0, 1, 0).cross(z).normalize(), y = z.clone().cross(x), M = new THREE.Matrix4(), c = new THREE.Color(); for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; M.makeBasis(x, y, z.clone().multiplyScalar(L / n)); M.setPosition(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, p.z + (q.z - p.z) * t); m.setMatrixAt(i, M); c.setScalar(0.9 + 0.2 * fr(i * 0.618)); m.setColorAt(i, c); } m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.userData.rr = 1; return m; }
  let cleD = '';
  function environ(o) {   // o : { hAt(x, y) ou null, bb (maison), parc: { x0, x1, y0, y1 } ou null, libre(x, y) }
    if (!R.on) return; const cle = [o.cle, o.arbres, ...['min', 'max'].flatMap(k => [o.bb[k].x, o.bb[k].z]).map(v => v.toFixed(1))].join(); if (decor && cle === cleD) return; cleD = cle; vider(); CACHE = []; decor = new THREE.Group(); const h = (x, y) => o.hAt ? o.hAt(x, y) : 0, c = [(o.bb.min.x + o.bb.max.x) / 2, -(o.bb.min.z + o.bb.max.z) / 2], P = o.parc;
    // couronnes de plus en plus larges : relief réel tant qu'il est connu (90 m), puis plaine
    const NA = 96, rs = [0]; for (let r = 2; r < 95; r *= 1.14) rs.push(r); [120, 170, 260, 420].forEach(r => rs.push(r)); let moy = 0; for (let a = 0; a < 24; a++) moy += h(c[0] + 80 * Math.cos(a / 24 * 6.283), c[1] + 80 * Math.sin(a / 24 * 6.283)) / 24; if (!isFinite(moy)) moy = 0;
    const pos = [], ix = []; rs.forEach(r => { for (let a = 0; a < NA; a++) { const x = c[0] + r * Math.cos(a / NA * 6.283185), y = c[1] + r * Math.sin(a / NA * 6.283185); let z = r <= 95 ? h(x, y) : moy; if (!isFinite(z)) z = moy; if (r > 60 && r <= 95) z += (moy - z) * (r - 60) / 35;
      if (P) { const d = Math.max(P.x0 - x, x - P.x1, P.y0 - y, y - P.y1); z -= d < 0 ? 0.7 : 0.03 + 0.5 * Math.max(0, 1 - d / 3) * 0.2; } pos.push(x, z - (P ? 0 : 0.012), -y); } });
    for (let i = 0; i + 1 < rs.length; i++) for (let a = 0; a < NA; a++) { const b = (a + 1) % NA, p = i * NA + a, q = i * NA + b, s = p + NA, t = q + NA; ix.push(p, s, q, q, s, t); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); const m = new THREE.Mesh(g, mSol); m.receiveShadow = true; m.userData.sol = 1; decor.add(m);
    // arbres : hors de la parcelle, jamais devant la face avant
    if (o.voisins && o.voisins.length) decor.add(voisins(o.voisins)); solPlan(o.sol);
    if (o.vrais) { const G = arbres(o.vrais.map(t => ({ x: t.x, y: h(t.x, t.y) - 0.05, z: -t.y, h: t.h, r: t.r * 1.15 }))); if (G) decor.add(G); }
    else if (o.arbres !== false) { const L = [], r = alea(5), W = o.bb.max.x - o.bb.min.x, D = o.bb.max.z - o.bb.min.z, r0 = Math.max(W, D) / 2 + 9; for (let i = 0; i < 260 && L.length < 26; i++) { const a = r() * 6.283, d = r0 + Math.pow(r(), 0.7) * 62, x = c[0] + Math.cos(a) * d, y = c[1] + Math.sin(a) * d; if (Math.sin(a) < -0.25 && d < r0 + 34) continue; if (P && x > P.x0 - 2 && x < P.x1 + 2 && y > P.y0 - 2 && y < P.y1 + 2) continue; if (o.libre && !o.libre(x, y)) continue; const hh = 5 + r() * 6.5; if (L.some(q => Math.hypot(q.x - x, q.z + y) < (q.r + hh * 0.42) * 0.8)) continue; const z = h(x, y); if (!isFinite(z)) continue; L.push({ x, y: z - 0.05, z: -y, h: hh, r: hh * (0.36 + r() * 0.14) }); } const G = arbres(L); if (G) decor.add(G); }
    scene.add(decor);
  }
  // bande de gravier au pied des murs (repère maison, mm)
  function pied(root, b, hAt, l) { const n = 0.5, add = (x0, y0, x1, y1) => { const nx = Math.max(1, Math.ceil((x1 - x0) / n)), ny = Math.max(1, Math.ceil((y1 - y0) / n)), p = [], ix = [], uv = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const x = x0 + (x1 - x0) * i / nx, y = y0 + (y1 - y0) * j / ny; p.push(x, (hAt ? hAt(x, y) : 0) + 0.018, -y); uv.push(x / 1.1, y / 1.1); } for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i; ix.push(a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); const m = new THREE.Mesh(g, mGrav); m.receiveShadow = true; m.userData.rr = 1; root.add(m); };
    const x0 = b.x / 1000, x1 = (b.x + b.w) / 1000, y0 = b.y / 1000, y1 = (b.y + b.d) / 1000; add(x0 - l, y0 - l, x1 + l, y0); add(x0 - l, y1, x1 + l, y1 + l); add(x0 - l, y0, x0, y1); add(x1, y0, x1 + l, y1); }

  // ------------------------------------------------------------ IMAGE FINE : somme de vues
  let acc = null, une = null, nG = 0, fini = false, Tm = 0, pas = 1, lent = 30; let MAXG = window.QCAD_RR_MAX || 24; const quadS = new THREE.Scene(), quadC = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const plus = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, k: { value: 1 } }, vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'varying vec2 v; uniform sampler2D t; uniform float k; void main() { gl_FragColor = vec4(min(texture2D(t, v).rgb, vec3(24.0)) * k, 1.0); }', blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation, depthTest: false, depthWrite: false, toneMapped: false });
  const sortie = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, k: { value: 1 } }, vertexShader: plus.vertexShader, fragmentShader: `varying vec2 v; uniform sampler2D t; uniform float k;
    void main() { vec3 c = texture2D(t, v).rgb * k; vec2 q = v - 0.5; c *= 1.0 - dot(q, q) * 0.22; gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0; }`, depthTest: false, depthWrite: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), plus); quad.frustumCulled = false; quadS.add(quad);
  const taille = new THREE.Vector2(), dir = new THREE.Vector3(), tint = new THREE.Color();
  function tampons() { renderer.getDrawingBufferSize(taille); const w = taille.x, h = taille.y; if (acc && acc.width === w && acc.height === h) return; if (acc) { acc.dispose(); une.dispose(); }
    const o = { type: THREE.HalfFloatType, colorSpace: THREE.LinearSRGBColorSpace, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }; acc = new THREE.WebGLRenderTarget(w, h, { ...o, depthBuffer: false }); une = new THREE.WebGLRenderTarget(w, h, o); }
  const eteints = [];
  function eteindre() { eteints.length = 0; scene.traverse(o => { if (!o.visible) return; const m = o.material; if (!m || Array.isArray(m) || o === ciel) return; if ((m.isMeshBasicMaterial || m.isSpriteMaterial || m.isLineBasicMaterial || m.isLineDashedMaterial) && m.color) { eteints.push([m, m.color.getHex()]); m.color.setHex(0); } }); }
  const rallumer = () => { for (let i = eteints.length - 1; i >= 0; i--) eteints[i][0].color.setHex(eteints[i][1]); eteints.length = 0; };
  function passe(poids) { renderer.setRenderTarget(une); renderer.clear(); renderer.render(scene, camera); quad.material = plus; plus.uniforms.t.value = une.texture; plus.uniforms.k.value = poids; renderer.setRenderTarget(acc); renderer.render(quadS, quadC); }
  // une passe : la 1re de chaque groupe de 4 est au soleil, les 3 autres sont éclairées par un point du ciel (ou du sol, qui renvoie la lumière)
  let nP = 0;
  function etape() {
    const ac = renderer.autoClear, k0 = nP % 4, w = taille.x, h = taille.y, sm = renderer.shadowMap; renderer.autoClear = false;
    if (!nP) { viser(); renderer.setRenderTarget(acc); const cc = renderer.getClearColor(new THREE.Color()).getHex(), ca = renderer.getClearAlpha(); renderer.setClearColor(0, 1); renderer.clear(); renderer.setClearColor(cc, ca); }
    camera.setViewOffset(w, h, fr(0.5 + nP * 0.7548776662) - 0.5, fr(0.5 + nP * 0.5698402910) - 0.5, w, h); sm.needsUpdate = true; const dx = fr(nP * 0.618034) - 0.5, dy = fr(nP * 0.754877) - 0.5;
    if (!k0) { const i = nP >> 2, a = fr(i * 0.618034) * 6.283, q = Math.sqrt(fr(i * 0.381966 + 0.13)) * 0.013; dir.copy(S.sol); dir.x += Math.cos(a) * q; dir.y += Math.sin(a * 1.7) * q; dir.z += Math.sin(a) * q; dir.normalize();
      voute.visible = false; soleil.visible = true; cadrer(soleil, dir, dx, dy); scene.environmentIntensity = 0.13; S.k.value = 1; passe(1); }
    else { const k = (nP >> 2) * 3 + k0 - 1, z = 1 - 2 * fr(0.31 + k * 0.7548776662), f = 6.283185 * fr(k * 0.5698402910), s = Math.sqrt(1 - z * z); dir.set(s * Math.cos(f), Math.abs(z) < 0.03 ? 0.03 : z, s * Math.sin(f)).normalize(); clarte(dir, tint); soleil.visible = false; voute.visible = true; voute.color.copy(tint); voute.intensity = 4 * Math.PI * 0.92; cadrer(voute, dir, dx, dy);
      const e0 = scene.environment, ei = []; scene.environmentIntensity = 0; S.k.value = 0; scene.fog.color.setHex(0); PATCH.forEach((s, m) => { if (m.envMap) { ei.push([m, m.envMapIntensity]); m.envMapIntensity = 0; } }); eteindre(); passe(1 / 3); rallumer(); ei.forEach(([m, v]) => { m.envMapIntensity = v; }); scene.environment = e0; scene.fog.color.copy(FOG); }
    scene.environmentIntensity = R.envVif; S.k.value = 1; voute.visible = false; soleil.visible = true; camera.clearViewOffset(); renderer.setRenderTarget(null); renderer.autoClear = ac; nP++; nG = nP >> 2;
  }
  const FOG = new THREE.Color('#a9b6b2');
  function montrer() { quad.material = sortie; sortie.uniforms.t.value = acc.texture; sortie.uniforms.k.value = 1 / nG; renderer.setRenderTarget(null); renderer.render(quadS, quadC); }

  const API = {
    R, U, finiDe, FINI, enduit, get on() { return R.on; }, get pret() { return fini; }, get n() { return nG; }, get max() { return MAXG; }, set max(v) { MAXG = v; },
    activer(on) {   // passe toute la vue dans ce rendu, ou la remet comme avant
      if (on === R.on) return; R.on = on; nG = nP = 0; fini = false;
      if (on) { avant.bg = scene.background; avant.env = scene.environment; avant.ei = scene.environmentIntensity; avant.fog = scene.fog; avant.exp = renderer.toneMappingExposure;
        S.uSol.value.copy(S.sol); envFaire(); texSol = texSol || pelouse(); texGra = texGra || granulat(); mGrav = mGrav || new THREE.MeshStandardMaterial({ map: texGra, color: '#fff6ea', roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); U.mac.value = macro(); mSol = mSol || matSol(false); mSolC = mSolC || matSol(true);
        R.envVif = 0.62; scene.background = null; scene.environment = env.texture; scene.environmentIntensity = R.envVif; scene.fog = new THREE.FogExp2(FOG, 0.0021); renderer.shadowMap.autoUpdate = false; R.vif = false; renderer.toneMappingExposure = R.exposition; scene.add(ciel, soleil, soleil.target, voute, voute.target); soleil.visible = true; }
      else { oter(); vider(); scene.remove(ciel, soleil, soleil.target, voute, voute.target); soleil.visible = voute.visible = false; scene.background = avant.bg; scene.environment = avant.env; scene.environmentIntensity = avant.ei; scene.fog = avant.fog; renderer.shadowMap.autoUpdate = true; renderer.toneMappingExposure = avant.exp; if (acc) { acc.dispose(); une.dispose(); acc = une = null; } }
    },
    matieres, couverture, vitrage, environ, pied, faitiere, grillage, get solMat() { return mSolC; }, get solUni() { return mSol; },
    cadre(ctr, ray, bas, haut) { R.ctr.copy(ctr); R.ray = ray; U.bas.value = bas; U.haut.value = haut; R.vif = false; },
    orienter(th, rasant) {   // le soleil éclaire la face regardée, de côté : c'est ce qui montre le relief ; vue de 3/4 : la grande façade au soleil, le pignon encore éclairé
      const q = Math.PI / 2, n = rasant ? Math.round(th / Math.PI) * Math.PI : Math.round(th / q) * q, d = th - n, i = Math.abs(d) > 0.2, e = 0.70; let a = i ? Math.round(th / Math.PI) * Math.PI + Math.sign(Math.sin(th - Math.round(th / Math.PI) * Math.PI)) * 0.5 : n - 0.75; if (rasant) a = n + 1.02; S.sol.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).normalize(); S.uSol.value.copy(S.sol); if (R.on) { const t = envFaire(); scene.environment = t; PATCH.forEach((s, m) => { if (m.envMap) m.envMap = t; }); R.vif = false; } },
    bouge() { nG = nP = 0; fini = false; if (R.on && degager()) R.vif = false; if (R.on && !R.vif) { R.vif = true; viser(true); cadrer(soleil, S.sol); renderer.shadowMap.needsUpdate = true; } },   // la vue ou la maison a changé : on repart d'une image simple (ombres du soleil calculées une seule fois)
    ombres() { R.vif = false; },   // la maison ou le soleil a changé
    affiner() {   // à l'arrêt : quelques passes de plus à chaque rafraîchissement, selon la puissance de l'appareil ; rend vrai si l'écran a changé
      if (fini || !R.on) return false; const t = performance.now(), d = t - Tm; Tm = t; if (nP) lent = lent * 0.7 + Math.min(d, 3000) * 0.3; if (d < 40) pas = Math.min(6, pas + 1); else if (d > 90) pas = Math.max(1, pas - 1);
      tampons(); R.vif = false; const g = nG; for (let i = 0; i < pas && nG < MAXG; i++) etape(); if (nG >= Math.min(MAXG, lent / pas > 250 ? 5 : lent / pas > 70 ? 14 : MAXG)) fini = true; if (nG > g && nG >= 3) montrer(); return nG > g; },
    complet(n) { tampons(); R.vif = false; nP = nG = 0; for (let i = 0; i < (n || 14) * 4; i++) etape(); montrer(); fini = false; nP = nG = 0; }
  };
  return API;
}
