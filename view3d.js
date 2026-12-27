'use strict';
/* The driver's-seat view. Same simulation as the overhead view: this file only draws.
   Game x, y and height become three.js x, z and y. A truck heading of a becomes rotation.y = -a. */
window.makeView3D = THREE => {
  const canvas = $('view3'), R3 = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  R3.autoClear = false; let ratio = Math.min(devicePixelRatio || 1, document.body.classList.contains('touch') ? 1.5 : 2);
  const calm = matchMedia('(prefers-reduced-motion:reduce)');
  const C = h => new THREE.Color(h), mix = (a, b, t) => C(a).lerp(C(b), t);
  const world = new THREE.Scene(), cabin = new THREE.Scene();
  world.fog = new THREE.Fog('#cfe4ee', 500, 2400);
  const eye = new THREE.PerspectiveCamera(60, 1, 2, 5000), cabCam = new THREE.PerspectiveCamera(60, 1, .5, 100);
  const M = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), MB = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });

  // ---------- Building blocks ----------
  // Collects coloured, flat-shaded faces into one mesh. Points are (x, y, height).
  class Build {
    constructor(map) { this.p = []; this.n = []; this.c = []; this.map = map || (q => q); }
    tri(a, b, c, col) {
      const [A, B, D] = [a, b, c].map(this.map), u = [B[0] - A[0], B[2] - A[2], B[1] - A[1]], v = [D[0] - A[0], D[2] - A[2], D[1] - A[1]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], L = Math.hypot(...n) || 1, k = colour(col);
      for (const q of [A, B, D]) { this.p.push(q[0], q[2], q[1]); this.n.push(n[0] / L, n[1] / L, n[2] / L); this.c.push(k.r, k.g, k.b); }
    }
    quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
    // A box from (x0,y0) to (x1,y1), z0 to z1, whose top can be pulled in by `i` on each side.
    box(x0, y0, x1, y1, z0, z1, col, i = 0, top = col, j = i) {
      const lo = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], hi = [[x0 + i, y0 + j, z1], [x1 - i, y0 + j, z1], [x1 - i, y1 - j, z1], [x0 + i, y1 - j, z1]];
      for (let k = 0; k < 4; k++) { const m = (k + 1) % 4; this.quad(lo[k], hi[k], hi[m], lo[m], col); }
      this.quad(hi[0], hi[3], hi[2], hi[1], top); if (z0 > 1) this.quad(lo[0], lo[1], lo[2], lo[3], col);
    }
    // Cylinder standing up, or lying along y when `lie` is set (wheels).
    cyl(x, y, z0, z1, r, col, n = 10, r2 = r, top = col, lie) {
      const at = (k, h, q) => { const a = k / n * 6.2832; return lie ? [x + Math.cos(a) * q, y + h, z0 + Math.sin(a) * q] : [x + Math.cos(a) * q, y + Math.sin(a) * q, h]; }, h0 = lie ? 0 : z0, h1 = z1;
      for (let k = 0; k < n; k++) { this.quad(at(k, h0, r), at(k, h1, r2), at(k + 1, h1, r2), at(k + 1, h0, r), col); this.tri(at(k, h1, r2), at(0, h1, r2), at(k + 1, h1, r2), top); if (lie) this.tri(at(k, h0, r), at(0, h0, r), at(k + 1, h0, r), top); }
    }
    blob(x, y, z, r, col, squash = 1, spin = 0) {
      const c = Math.cos(spin), s = Math.sin(spin), V = ICO.map(([a, b, d]) => [x + (a * c - b * s) * r, y + (a * s + b * c) * r, z + d * r * squash]);
      for (let k = 0; k < V.length; k += 3) this.tri(V[k], V[k + 1], V[k + 2], col);
    }
    mesh(mat = M) { const g = new THREE.BufferGeometry(); for (const [k, a] of [['position', this.p], ['normal', this.n], ['color', this.c]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3)); return new THREE.Mesh(g, mat); }
  }
  const colours = new Map(), colour = h => { let c = colours.get(h); if (!c) colours.set(h, c = C(h)); return c; };
  const ICO = (() => { const g = new THREE.IcosahedronGeometry(1, 1), a = g.attributes.position, o = []; for (let k = 0; k < a.count; k++) o.push([a.getX(k), a.getZ(k), a.getY(k)]); return o; })();
  const tint = (h, k) => '#' + C(h).multiplyScalar(k).getHexString();
  const free = o => { o.traverse(m => { if (m.geometry) m.geometry.dispose(); if (m.userData.own) { if (m.material.map) m.material.map.dispose(); m.material.dispose(); } }); o.removeFromParent(); };
  // A flat sign with words on it.
  function sign(text, w, h, bg, fg, lit, face = '"Avenir Next Condensed","Arial Narrow",sans-serif') {
    const c = document.createElement('canvas'), H1 = 96, W1 = Math.round(Math.min(1024, H1 * w / h)), x = c.getContext('2d'); c.width = W1; c.height = H1;
    if (bg) { x.fillStyle = bg; x.fillRect(0, 0, W1, H1); }
    let fs = H1 * .72; x.font = `700 ${fs}px ${face}`; const tw = x.measureText(text).width; if (tw > W1 * .9) x.font = `700 ${fs *= W1 * .9 / tw}px ${face}`;
    x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, W1 / 2, H1 * .53);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new (lit ? THREE.MeshBasicMaterial : THREE.MeshLambertMaterial)({ map: t, transparent: !bg })); m.userData.own = true; return m;
  }

  // ---------- Things that move, and the trucks ----------
  function carInto(b, col) {
    b.quad([-27, -13, .4], [27, -13, .4], [27, 13, .4], [-27, 13, .4], '#26282b');
    b.box(-25, -11, 25, 11, 3.5, 11.5, col, .8, tint(col, 1.05)); b.box(-15, -10, 10, 10, 11.5, 18.5, '#1f2c35', 4, col, 1.8);
    for (const x of [-15, 14]) for (const y of [-11.6, 8.6]) b.cyl(x, y, 4, 3, 4, '#17181a', 9, 4, '#8b8f92', true);
    b.box(24.6, -9, 25.4, -4.5, 6.5, 9, '#fff3c4'); b.box(24.6, 4.5, 25.4, 9, 6.5, 9, '#fff3c4'); b.box(-25.4, -9, -24.6, -5, 7, 9.5, '#b3251e'); b.box(-25.4, 5, -24.6, 9, 7, 9.5, '#b3251e');
    b.box(25, -8, 26, 8, 3.5, 5.5, '#8b8f92'); b.box(-26, -8, -25, 8, 3.5, 5.5, '#8b8f92');
  }
  const carGeo = new Map();
  function carMesh(col) { if (!carGeo.has(col)) { const b = new Build(); carInto(b, col); carGeo.set(col, b.mesh().geometry); } return new THREE.Mesh(carGeo.get(col), M); }
  function truckMesh(skin, label) {
    const [cHop, cBody, cTop, cLine, cCab] = PAINT[skin], g = new THREE.Group(), b = new Build();
    b.quad([-50, -19, .4], [48, -19, .4], [48, 19, .4], [-50, 19, .4], '#26282b'); b.box(-46, -13, 42, 13, 6, 10, '#2b2d2e');
    b.box(-30, -17, 20, 17, 10, 45, cBody, 1.5, cTop); for (const x of [-18, -6, 6]) for (const s of [-1, 1]) b.box(x - 1, s * 17 - .7, x + 1, s * 17 + .7, 10, 44, cLine);
    b.box(-47, -16, -30, 16, 8, 39, cHop, 0, cHop); b.box(-47.5, -13, -47, 13, 14, 35, '#33383a'); b.box(-47.8, -13, -47, 13, 25, 35, '#1d2122');
    for (let k = 0; k < 9; k++) b.blob(-46.6, -10.5 + k * 2.6, 16 + k * 5 % 4, 3, ['#e6e1d3', '#4b4338', '#17191a', '#a0543f', '#5a7a68'][k % 5], 1, k); for (let k = 0; k < 8; k++) b.box(-49, -16 + k * 4, -46.8, -12 + k * 4, 10, 13.5, k % 2 ? '#26282a' : '#e0a321');
    for (const s of [-1, 1]) b.box(-49, s * 14.5 - 1, -47, s * 14.5 + 1, 14, 37, '#9da2a4'); b.box(-51, -15, -46, 15, 8, 10, '#3b3d3e');
    b.box(22, -16, 45, 16, 7, 27, cCab, .4); b.box(22, -15.6, 44.6, 15.6, 27, 40, '#24343f', 1.8, cCab); b.box(23, -14, 43, 14, 39.6, 42, cCab);
    b.box(44.8, -11, 45.6, 11, 12, 20, '#2b2d2e'); b.box(45, -16, 47, 16, 7, 10, '#9da2a4');
    for (const x of [-27, -12, 32]) for (const y of [-17.5, 12.5]) b.cyl(x, y, 6.5, 5, 6.5, '#161718', 12, 6.5, '#9da2a4', true);
    g.add(b.mesh()); const lamp = new Build(); lamp.box(45, -14, 46, -9, 12, 16, '#fff3c4'); lamp.box(45, 9, 46, 14, 12, 16, '#fff3c4'); lamp.box(28, -8, 32, 8, 42, 45, '#ffb13d'); lamp.box(-48, -15.5, -47, -13, 12, 17, '#c92a20'); lamp.box(-48, 13, -47, 15.5, 12, 17, '#c92a20'); g.add(lamp.mesh(MB));
    if (label) for (const s of [-1, 1]) { const m = sign(label.toUpperCase(), 40, 13, null, '#ffffff'); m.position.set(-5, 31, s * 18); m.rotation.y = s > 0 ? 0 : Math.PI; g.add(m); }
    return g;
  }
  const disc = new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2), shadowMat = new THREE.MeshBasicMaterial({ color: '#0d1528', transparent: true, opacity: .3, depthWrite: false });
  const shadow = r => { const m = new THREE.Mesh(disc, shadowMat); m.scale.setScalar(r); m.position.y = .5; return m; };
  function personMesh(p) {
    const g = new THREE.Group(), body = new THREE.Group(), b = new Build(), t = p.type; g.add(body); g.legs = []; g.body = body;
    if (t === 'ball') { b.blob(0, 0, 0, 6, '#e23b2e'); b.box(-6.2, -1, 6.2, 1, -1, 1, '#ffffff'); b.box(-1, -1, 1, 1, -6.2, 6.2, '#ffffff'); body.add(b.mesh()); body.position.y = 6; g.add(shadow(6)); return g; }
    if (t === 'raccoon') {
      b.blob(0, 0, 5.5, 5.5, '#77787c', .75); b.blob(7, 0, 7.5, 3.6, '#85868a', .85); b.box(8.5, -3.2, 10.4, 3.2, 7, 8.8, '#1d1d1f'); b.blob(11, 0, 6.4, 1.2, '#1d1d1f');
      for (const s of [-1, 1]) b.blob(6, s * 2.6, 10.6, 1.2, '#55565a'); for (let k = 0; k < 5; k++) b.blob(-6 - k * 2.4, 0, 6 + k * .8, 2.3, k % 2 ? '#77787c' : '#232326');
      for (const x of [-3, 4]) for (const y of [-2.5, 2.5]) b.box(x - 1, y - 1, x + 1, y + 1, 0, 4, '#232326'); body.add(b.mesh()); g.add(shadow(7)); return g;
    }
    const lady = t === 'lady', kid = t === 'kid', skin = '#e9b98f', cloth = lady ? '#8c5a9e' : kid ? '#3476b8' : '#a9c9de', k = kid ? .74 : 1.08;
    b.cyl(0, 0, 6, 16, lady ? 4.6 : t === 'robe' ? 4.4 : 3, cloth, 9, 2.7); b.blob(0, 0, 19, 2.8, skin); b.blob(2.7, 0, 18.7, .6, tint(skin, .85));
    for (const s of [-1, 1]) { b.blob(2.5, s * .95, 19.6, .36, '#23262a'); b.quad([0, s * 2.6, 15.4], [0, s * 3.9, 14.6], [6, s * 3.3, 11.6], [6, s * 2.1, 12.4], cloth); b.box(-1, s * 3.4 - .8, 1, s * 3.4 + .8, 11.5, 15.4, cloth); b.blob(6.4, s * 2.8, 12, .9, skin); }
    if (lady) { b.blob(-.7, 0, 20.4, 3, '#e6e3e6', .85); b.blob(-2.6, 0, 22, 1.6, '#e6e3e6'); for (const s of [-1, 1]) { b.box(6, s * 3.6 - .3, 6.7, s * 3.6 + .3, 0, 12, '#d5d8da'); b.box(9.5, s * 3.6 - .3, 10.2, s * 3.6 + .3, 0, 11.4, '#d5d8da'); b.box(6, s * 3.6 - .3, 10.2, s * 3.6 + .3, 11, 11.8, '#5b6468'); b.blob(6.3, s * 3.6, .9, .9, '#c4d62e'); } b.box(9.6, -3.6, 10.1, 3.6, 7, 7.7, '#d5d8da'); b.box(-2, 4.4, 2, 6, 8, 11.5, '#a3283a'); }
    if (kid) { b.blob(-.3, 0, 20.4, 3, '#e8b53a', .75); b.box(1, -2, 5, 2, 20, 20.6, '#e8b53a'); }
    if (t === 'robe') { b.blob(-.8, 0, 20.4, 2.6, '#6b5038', .6); b.box(2.4, -.5, 3.6, .5, 7, 15, '#7fa6c0'); b.blob(8.6, 0, 10.4, 4, '#1b1d1f', 1.15); b.cyl(8.6, 0, 14, 16.4, .6, '#1b1d1f', 6, 1.4); }
    body.add(b.mesh()); for (const s of [-1, 1]) { const l = new Build(); l.box(-1, s * 1.5 - .95, 1, s * 1.5 + .95, -7, 0, kid ? '#36424d' : lady ? '#e3c6a4' : skin); l.box(-1.3, s * 1.5 - 1.1, 2.7, s * 1.5 + 1.1, -7.2, -5.8, t === 'robe' ? '#c4596a' : '#3a3532'); const m = l.mesh(); m.position.y = 7.2; body.add(m); g.legs.push(m); }
    g.scale.setScalar(k); g.add(shadow(5.5)); return g;
  }
  const canGeo = (() => { const b = new Build(); b.cyl(0, 0, 0, 15, 6, '#8d989d', 12, 7.2); for (const z of [4, 9]) b.cyl(0, 0, z, z + 1, 6.8 + z * .06, '#6b767b', 12); b.cyl(0, 0, 15, 17.5, 8, '#a9b4b8', 12, 4); b.box(-2.4, -.8, 2.4, .8, 17.4, 19, '#5b6468'); for (const s of [-1, 1]) b.box(-1.6, s * 7.2 - .8, 1.6, s * 7.2 + .8, 10, 12, '#5b6468'); return b.mesh().geometry; })();
  const spillGeo = (() => { const b = new Build(); for (let k = 0; k < 9; k++) b.blob(12 + k * 5 % 11, -9 + k * 7 % 18, 1.6, 2.4, ['#e6e1d3', '#4b4338', '#a0543f'][k % 3], .7, k); return b.mesh().geometry; })();
  const moundGeo = (() => { const b = new Build(); b.blob(0, 0, 0, 13, '#ffffff', .95); b.blob(8, 5, 0, 8, '#eef3f6', .7); return b.mesh().geometry; })();
  const pinGeo = (() => { const b = new Build(); b.cyl(0, 0, 0, 9, .1, '#ffffff', 4, 5); b.box(-1.6, -1.6, 1.6, 1.6, 9, 18, '#ffffff'); return b.mesh().geometry; })();
  const pinMat = { far: new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide }), near: new THREE.MeshBasicMaterial({ color: '#ffc62e', side: THREE.DoubleSide }) };
  function fallenMesh() {
    const g = new THREE.Group(), b = new Build(); b.cyl(0, 0, 0, 190, 10, '#6b5038', 9, 5); b.cyl(0, 0, -4, 5, 17, '#6d5a3c', 9, 9);
    for (let k = 0; k < 22; k++) { const u = .42 + (k % 11) / 19; b.blob(Math.sin(k * 2.4) * 24, Math.cos(k * 2.4) * 15, 190 * u, 17 - k % 4 * 2, ['#35603a', '#477a47', '#5d9354'][k % 3], 1, k); } g.add(b.mesh()); return g;
  }

  // ---------- The town ----------
  const groundTex = new THREE.CanvasTexture(ground); groundTex.colorSpace = THREE.SRGBColorSpace; groundTex.anisotropy = Math.min(8, R3.capabilities.getMaxAnisotropy());
  const grit = document.createElement('canvas'); grit.width = grit.height = 128; { const x = grit.getContext('2d'), d = x.createImageData(128, 128); for (let k = 0; k < d.data.length; k += 4) { d.data[k] = d.data[k + 1] = d.data[k + 2] = 90 + Math.random() * 150; d.data[k + 3] = 255; } x.putImageData(d, 0, 0); }
  const gritTex = new THREE.CanvasTexture(grit); gritTex.wrapS = gritTex.wrapT = THREE.RepeatWrapping; gritTex.anisotropy = 4;
  const groundMat = new THREE.MeshLambertMaterial({ map: groundTex });
  groundMat.onBeforeCompile = s => { // fine grit up close, where the painted map would blur
    s.uniforms.uGrit = { value: gritTex };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGrit;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrit = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vGrit; uniform sampler2D uGrit;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= .72 + .3 * texture2D(uGrit, vGrit * .013).r + .22 * texture2D(uGrit, vGrit * .0031).r;');
  };
  world.add(new THREE.Mesh(new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2).translate(W / 2, 0, H / 2), groundMat));
  const beyond = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000).rotateX(-Math.PI / 2).translate(W / 2, -2, H / 2), new THREE.MeshLambertMaterial()); world.add(beyond);

  let town = null, townSnow = null; const posts3 = [];
  const SHOPS = ["Kowalski's Bakery", 'Gary’s Pizza', 'Elm Street Diner', 'Sudz Laundromat', 'Hardware', 'Barber Shop', 'Bait & Donuts', 'Shoe Repair'];
  function house(b, o) {
    const x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h, z = o.z, garage = o.what === 'garage', roof = snowy ? '#e6edf2' : o.roof, trim = '#f7f3e8', my = (y0 + y1) / 2, mx = (x0 + x1) / 2, e = 5, rz = z + (garage ? 12 : 22);
    b.box(x0, y0, x1, y1, 0, z, o.wall); b.box(x0 - .8, y0 - .8, x1 + .8, y1 + .8, 0, 4, tint(o.wall, .55));
    if (o.gable === 'x') { for (const [y, s] of [[y0 - e, 1], [y1 + e, .85]]) b.quad([x0 - e, y, z - 2], [x1 + e, y, z - 2], [x1 + e, my, rz], [x0 - e, my, rz], tint(roof, s)); for (const x of [x0, x1]) b.tri([x, y0, z], [x, y1, z], [x, my, rz - 2], o.wall); }
    else { for (const [x, s] of [[x0 - e, 1], [x1 + e, .85]]) b.quad([x, y0 - e, z - 2], [x, y1 + e, z - 2], [mx, y1 + e, rz], [mx, y0 - e, rz], tint(roof, s)); for (const y of [y0, y1]) b.tri([x0, y, z], [x1, y, z], [mx, y, rz - 2], o.wall); }
    const k = blocks.find(q => mx > q.x0 && mx < q.x1 && my > q.y0 && my < q.y1), front = k ? (my < k.yc ? -1 : 1) : (o.y < 0 ? 1 : -1);
    const wall = (y, s) => { // windows and doors on the long faces
      if (garage) { if (s === -front) { b.box(x0 + 10, y - .6, x1 - 10, y + .6, 0, 16, trim); for (const q of [4, 8, 12]) b.box(x0 + 10, y - .8, x1 - 10, y + .8, q, q + .5, '#b5b0a4'); } return; }
      const n = 3; for (let q = 0; q < n; q++) { const cx0 = x0 + (q + .5) * o.w / n;
        if (q === 1 && s === front) { b.box(cx0 - 7, y - .8, cx0 + 7, y + .8, 3, 24, trim); b.box(cx0 - 5.4, y - 1.2, cx0 + 5.4, y + 1.2, 3, 22, HOUSE[Math.round(x0 + z) % 7]); const p = y + s * 14; b.box(cx0 - 15, Math.min(y, p), cx0 + 15, Math.max(y, p), 0, 3, '#a7a196'); for (const d of [-13.5, 13.5]) b.box(cx0 + d - 1, p - s - 1, cx0 + d + 1, p - s + 1, 3, 25, trim); b.box(cx0 - 17, Math.min(y, p + s * 2), cx0 + 17, Math.max(y, p + s * 2), 25, 27, roof); }
        else { b.box(cx0 - 8, y - .7, cx0 + 8, y + .7, 11, 26, trim); b.box(cx0 - 6.4, y - 1, cx0 + 6.4, y + 1, 12.5, 24.5, '#34485a'); b.box(cx0 - .5, y - 1.2, cx0 + .5, y + 1.2, 12.5, 24.5, trim); } } };
    wall(y0, -1); wall(y1, 1);
    if (!garage) { for (const x of [x0, x1]) for (const q of [.28, .72]) { const y = lerp(y0, y1, q); b.box(x - .7, y - 8, x + .7, y + 8, 11, 26, trim); b.box(x - 1, y - 6.4, x + 1, y + 6.4, 12.5, 24.5, '#34485a'); } b.box(x0 + o.w * .72, my - 14, x0 + o.w * .72 + 9, my - 5, z, rz + 9, '#8f4a38'); }
  }
  function shop(b, g, o, n) {
    const x1 = o.x + o.w, y1 = o.y + o.h, z = o.z, yard = o.w > 200; b.box(o.x, o.y, x1, y1, 0, z, o.wall, 0, snowy ? '#e6edf2' : o.flat); b.box(o.x - 1, o.y - 1, x1 + 1, y1 + 1, z - 1, z + 3, tint(o.wall, .7), 0, snowy ? '#f3f6f8' : tint(o.wall, .7));
    const f = yard ? 1 : n < 4 ? -1 : 1, y = f < 0 ? o.y : y1, back = f < 0 ? y1 : o.y, box = (a, c, z0, z1, d, col, yy = y, s = f) => b.box(a, Math.min(yy, yy + s * d), c, Math.max(yy, yy + s * d), z0, z1, col);
    if (yard) { for (let k = 0; k < 4; k++) { box(o.x + 14 + k * 80, o.x + 76 + k * 80, 0, 32, 1, '#e8e0cc'); for (let q = 4; q < 32; q += 5) box(o.x + 14 + k * 80, o.x + 76 + k * 80, q, q + .7, 1.4, '#b9b19c'); } }
    else {
      box(o.x + 8, x1 - 46, 6, 25, 1, '#2f4656'); box(o.x + 6, x1 - 44, 4, 6, 2.5, '#efe8d8'); box(x1 - 38, x1 - 18, 0, 25, 1.2, tint(HOUSE[n % 7], .9)); box(x1 - 34, x1 - 22, 9, 22, 1.6, '#2f4656');
      for (let k = 0; k < 16; k++) { const a = o.x + 4 + k * 9; b.quad([a, y, 34], [a + 9, y, 34], [a + 9, y + f * 14, 27], [a, y + f * 14, 27], k % 2 ? '#f5efe0' : ['#b03a2e', '#2f6f58', '#2d5f8a', '#c07a22'][n % 4]); }
      for (let k = 0; k < 4; k++) box(o.x + 14 + k * 36, o.x + 32 + k * 36, z - 13, z - 4, .8, '#2f4656'); box(o.x + 30, o.x + 50, 0, 22, 1, '#5b4a3c', back, -f); box(o.x + 80, o.x + 124, 12, 24, 1, '#3b4a52', back, -f);
    }
    const s = sign(yard ? 'CITY SANITATION DEPT.' : SHOPS[n % 8], yard ? 210 : 112, yard ? 13 : 12, yard ? '#14513a' : '#f5efe0', yard ? '#ffffff' : '#2b2a26'); s.position.set(o.x + o.w / 2, yard ? 39.5 : 40.5 - Math.max(0, 53 - z), y + f * 1.6); s.rotation.y = f > 0 ? 0 : Math.PI; g.add(s);
  }
  function fence(b, o) {
    const along = o.w > o.h, L = along ? o.w : o.h, metal = o.flat === '#8f979b';
    if (metal) { for (let q = 0; q <= L; q += 28) { const x = along ? o.x + q : o.x + 1, y = along ? o.y + 1 : o.y + q; b.box(x, y, x + 2.4, y + 2.4, 0, 22, '#9aa2a6'); } for (const z of [3, 10, 17]) along ? b.box(o.x, o.y + 1.6, o.x + L, o.y + 3, z, z + 1.2, '#aeb6ba') : b.box(o.x + 1.6, o.y, o.x + 3, o.y + L, z, z + 1.2, '#aeb6ba'); for (let q = 4; q < L; q += 4) { const x = along ? o.x + q : o.x + 2, y = along ? o.y + 2 : o.y + q; b.box(x, y, x + .6, y + .6, 2, 18, '#8b9397'); } return; }
    for (let q = 0; q < L; q += 8) { const c = ['#a98660', '#9d7b57', '#b08d66', '#95734f'][(q * 7 / 8 | 0) % 4]; b.box(o.x + q, o.y + 1.5, o.x + Math.min(L, q + 7.4), o.y + 4.5, 0, 17 + q % 3 * .5, c, 0, snowy ? '#f3f6f8' : c); } b.box(o.x, o.y + .6, o.x + L, o.y + 5.4, 11, 12.6, '#86684a');
  }
  function buildTown() {
    if (town) free(town); town = new THREE.Group(); townSnow = snowy; posts3.length = 0;
    const grid = new Map(), cell = (x, y) => { const k = clamp(Math.floor(x / 867), -1, 3) + ',' + clamp(Math.floor(y / 717), -1, 3); if (!grid.has(k)) grid.set(k, new Build()); return grid.get(k); };
    let n = 0;
    for (const o of boxes) { const b = cell(o.x + o.w / 2, o.y + o.h / 2);
      if (o.what === 'fence') fence(b, o); else if (o.shop) shop(b, town, o, o.w > 200 ? 0 : n++); else if (o.roof) house(b, o);
      else { b.box(o.x, o.y, o.x + o.w, o.y + o.h, 0, o.z, o.wall, 0, snowy ? '#eef3f6' : o.flat); if (o.what === 'dumpster') { b.box(o.x - 1, o.y - 1, o.x + o.w + 1, o.y + o.h + 1, o.z, o.z + 2, '#20262a'); for (let k = 6; k < o.w; k += 10) b.box(o.x + k, o.y - .8, o.x + k + 1.5, o.y + o.h + .8, 1, o.z, '#2c5a74'); } } }
    for (const p of posts) { const b = cell(p.x, p.y), r = p.crown, cols = p.tint < .3 ? ['#8a7430', '#b2943a', '#d0ad48'] : p.tint < .65 ? ['#35603a', '#477a47', '#5d9354'] : ['#3f6a34', '#588840', '#76a350'], z = 36 + r * .7;
      b.cyl(p.x, p.y, 0, z, 4.6, '#5b4632', 7, 2.6); b.blob(p.x, p.y, z, r * .86, cols[0], .8, p.x); b.blob(p.x - r * .3, p.y - r * .2, z + r * .5, r * .7, snowy ? '#d5e0e6' : cols[1], .8, p.y); b.blob(p.x + r * .3, p.y + r * .2, z + r * .62, r * .58, snowy ? '#f1f5f8' : cols[2], .8, p.x + 1); }
    for (const p of parked) { const s = Math.abs(Math.sin(p.a)) > .5, b = cell(p.x, p.y), old = b.map; b.map = ([x, y, z]) => s ? [p.x - y, p.y + x, z] : [p.x + x, p.y + y, z]; carInto(b, p.c); if (snowy) b.box(-12, -8.5, 7, 8.5, 18.4, 20, '#f3f6f8', 1); b.map = old; }
    for (const q of blocks) { const b = cell((q.x0 + q.x1) / 2, q.yc), c = snowy ? '#f3f6f8' : '#a8a397', gap = q.kind === 'yard' ? 72 : q.hasAlley ? 44 : 0;
      for (const y of [q.y0, q.y1]) b.box(q.x0, y - 1.5, q.x1, y + 1.5, 0, 1.8, c); for (const x of [q.x0, q.x1]) if (gap) { b.box(x - 1.5, q.y0, x + 1.5, q.yc - gap, 0, 1.8, c); b.box(x - 1.5, q.yc + gap, x + 1.5, q.y1, 0, 1.8, c); } else b.box(x - 1.5, q.y0, x + 1.5, q.y1, 0, 1.8, c);
      if (q.kind === 'alley') { let last3 = null; for (let k = 0; k < 5; k++) { const x = q.x0 + 24 + k * 152, y = q.yc - ALLEY - 3; b.cyl(x, y, 0, 112, 2.4, '#5d4a38', 7, 1.8); b.box(x - 1, y - 13, x + 1, y + 13, 102, 104, '#5d4a38'); if (k === 2) b.cyl(x + 4, y, 82, 95, 4, '#8b9397', 8); if (last3) for (const o of [-11, 0, 11]) for (let m = 0; m < 5; m++) { const u = m / 5, w = (m + 1) / 5, sag = t => 105 - 40 * t * (1 - t); b.quad([lerp(last3, x, u), y + o, sag(u)], [lerp(last3, x, w), y + o, sag(w)], [lerp(last3, x, w), y + o, sag(w) + .7], [lerp(last3, x, u), y + o, sag(u) + .7], '#23262a'); } last3 = x; } }
      const p = new THREE.Group(), pb = new Build(); pb.cyl(0, 0, 0, 40, .9, '#8b9397', 6); p.add(pb.mesh()); const a = sign(HN[q.j].toUpperCase(), 34, 7.5, '#14513a', '#ffffff'), v = sign(VN[q.i].toUpperCase(), 34, 7.5, '#14513a', '#ffffff'); a.material.side = v.material.side = THREE.FrontSide;
      for (const [m, h, ry] of [[a, 36, 0], [v, 44, Math.PI / 2]]) for (const f of [0, Math.PI]) { const w = f ? m.clone() : m; if (f) w.userData = {}; w.position.set(ry ? (f ? -.3 : .3) : 0, h, ry ? 0 : (f ? -.3 : .3)); w.rotation.y = ry + f; p.add(w); }
      p.position.set(q.x0 + 9, 0, q.y0 + 9); p.fall = 0; town.add(p); posts3.push(p); }
    for (const d of decor) if (d.t === 'pile') { const b = cell(d.x, d.y); let r = 1; const q = () => (r = r * 16807 % 2147483647) / 2147483647; for (let k = 0; k < 46; k++) { const a = q() * 6.3, m = Math.sqrt(q()) * d.r; b.blob(d.x + Math.cos(a) * m, d.y + Math.sin(a) * m, (1 - m / d.r) * 11, 5 + q() * 4, ['#2f3133', '#4b4338', '#e6e1d3', '#5a7a68', '#a0543f', '#3c3e42'][k % 6], .7, k); } }
    // past the edge of the map: a tree line and the water tower
    for (let k = 0; k < 120; k++) { const a = k / 120 * 6.283, rr1 = 1 + (k * 37 % 17) / 40, x = W / 2 + Math.cos(a) * 1900 * rr1, y = H / 2 + Math.sin(a) * 1700 * rr1; if (x > -200 && x < W + 200 && y > -200 && y < H + 200) continue; cell(x, y).blob(x, y, 40, 110 + k * 53 % 70, snowy ? '#cdd9df' : ['#3f6a45', '#4c7a4c', '#5b8a52'][k % 3], .8, k); }
    const wt = cell(1300, -330); for (const [x, y] of [[-40, -40], [40, -40], [40, 40], [-40, 40]]) wt.cyl(1300 + x, -330 + y, 0, 250, 5, '#8b9397', 6); wt.cyl(1300, -330, 0, 250, 8, '#9aa2a6', 8); wt.cyl(1300, -330, 240, 310, 74, '#c9d6d8', 18); wt.cyl(1300, -330, 310, 345, 78, snowy ? '#f3f6f8' : '#a5583f', 18, 6);
    const name = sign('ELM GROVE', 130, 30, null, '#14513a'); name.position.set(1300, 276, -254); town.add(name);
    for (const b of grid.values()) town.add(b.mesh()); world.add(town);
    beyond.material.color.set(snowy ? '#eef2f5' : '#6f9a56'); groundTex.needsUpdate = true;
  }

  // ---------- Light, sky and weather ----------
  const sun = new THREE.DirectionalLight('#fff1d6', 2.3), sky = new THREE.HemisphereLight('#dcecff', '#8d8878', 2); sun.position.set(-1, 1.5, -.75); world.add(sun, sky);
  const beam = new THREE.SpotLight('#ffe8aa', 0, 620, .62, .7, 0); world.add(beam, beam.target);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(4300, 20, 14), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })); dome.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(dome.geometry.attributes.position.count * 3), 3)); dome.renderOrder = -2; world.add(dome);
  const clouds = (() => { const b = new Build(); for (let k = 0; k < 16; k++) { const a = k * 2.399, d = 1900 + k * 97 % 900, x = Math.cos(a) * d, y = Math.sin(a) * d, z = 620 + k * 131 % 420; for (let q = 0; q < 4; q++) b.blob(x + q * 90 - 130, y + q * 31 % 60, z + (q % 2) * 26, 95 - Math.abs(q - 1.5) * 18, '#ffffff', .42, k + q); } return b.mesh(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .85, fog: false, side: THREE.DoubleSide })); })(); clouds.renderOrder = -1; world.add(clouds);
  let skyKey = '';
  function setSky(g) {
    const dawn = snowy ? 0 : clamp(1 - g.t / 70, 0, 1), k = [snowy, g.rain.toFixed(2), dawn.toFixed(2)].join(); if (k === skyKey) return; skyKey = k;
    const top = snowy ? C('#a9bccb') : mix('#4f97d3', '#46515d', g.rain), low = snowy ? C('#dde6ec') : mix('#cfe4ee', '#7a868f', g.rain).lerp(C('#ffcf9a'), dawn * .55), p = dome.geometry.attributes.position, c = dome.geometry.attributes.color;
    for (let i = 0; i < p.count; i++) { const q = low.clone().lerp(top, Math.pow(clamp(p.getY(i) / 4300, 0, 1), .6)); c.setXYZ(i, q.r, q.g, q.b); } c.needsUpdate = true;
    world.fog.color.copy(low); world.fog.near = snowy ? 260 : lerp(600, 260, g.rain); world.fog.far = snowy ? 1700 : lerp(3000, 1500, g.rain); clouds.material.opacity = snowy ? 0 : .85 * (1 - g.rain); clouds.visible = clouds.material.opacity > .02;
    sun.color.copy(mix('#fff1d6', '#ffc684', dawn)); groundMat.color.set('#ffffff').multiplyScalar(1 - g.rain * .28);
  }
  const DN = 700, dropPos = new Float32Array(DN * 6), drops = Array.from({ length: DN }, () => [Math.random(), Math.random(), Math.random()]);
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(dropPos, 3)), new THREE.LineBasicMaterial({ color: '#d3e2f2', transparent: true, opacity: .45 })); lines.frustumCulled = false; world.add(lines);
  const flakePos = new Float32Array(DN * 3), flakeTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.beginPath(); x.arc(16, 16, 14, 0, 7); x.fill(); return new THREE.CanvasTexture(c); })();
  const flakes = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(flakePos, 3)), new THREE.PointsMaterial({ map: flakeTex, color: '#ffffff', size: 2.2, transparent: true, depthWrite: false })); flakes.frustumCulled = false; world.add(flakes);
  function fallOut(g) {
    lines.visible = g.rain > .02; flakes.visible = g.snow > 0; if (!lines.visible && !flakes.visible) return;
    const X = 420, Y = 150, w = (v, s) => ((v % s) + s) % s, e = eye.position, n = lines.visible ? Math.floor(DN * g.rain) : DN;
    for (let k = 0; k < n; k++) { const [a, b, c] = drops[k], sway = lines.visible ? 0 : Math.sin(g.t * 1.3 + k) * 9, x = e.x + w(a * X + sway - e.x, X) - X / 2, y = w(b * Y - g.t * (lines.visible ? 420 : 26 + k % 5 * 6), Y), z = e.z + w(c * X - e.z, X) - X / 2;
      if (lines.visible) dropPos.set([x, y, z, x + 1.5, y + 9, z], k * 6); else flakePos.set([x, y, z], k * 3); }
    const o = lines.visible ? lines : flakes; o.geometry.setDrawRange(0, lines.visible ? n * 2 : n); o.geometry.attributes.position.needsUpdate = true;
  }

  // ---------- The cab ----------
  cabin.add(new THREE.HemisphereLight('#ffffff', '#7d776c', 2.1)); const cabSun = new THREE.DirectionalLight('#fff1d6', 1.6); cabSun.position.set(-.6, 1, .5); cabin.add(cabSun);
  const target3 = (w, h) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
  const mirror = [-1, 1].map(s => ({ s, rt: target3(256, 320), cam: new THREE.PerspectiveCamera(38, .7, 3, 5000) })), rearRT = target3(448, 270), rearCam = new THREE.PerspectiveCamera(82, 448 / 270, 2, 5000);
  for (const c of [...mirror.map(m => m.cam), rearCam]) c.layers.enable(1);
  const glassMat = rt => new THREE.MeshBasicMaterial({ map: rt.texture }), flipped = (w, h) => { const g = new THREE.PlaneGeometry(w, h), u = g.attributes.uv; for (let k = 0; k < u.count; k++) u.setX(k, 1 - u.getX(k)); return g; };
  const mats = [...mirror.map(m => glassMat(m.rt)), glassMat(rearRT)];
  const dashC = document.createElement('canvas'); dashC.width = 320; dashC.height = 120; const dashX = dashC.getContext('2d'), dashT = new THREE.CanvasTexture(dashC); dashT.colorSpace = THREE.SRGBColorSpace; const dashM = new THREE.MeshBasicMaterial({ map: dashT }); let dashKey = '';
  let cab = null, wheel, arrow, wipers = [], monitor, cabKey = '', dashTop = 0, sway = 0;
  const box3 = (w, h, d, col) => { const b = new Build(); b.box(-w / 2, -d / 2, w / 2, d / 2, -h / 2, h / 2, col); return b.mesh(); };
  const arrowGeo = (() => { const b = new Build(), pts = [[0, -10], [7, 1], [2.8, 1], [2.8, 9], [-2.8, 9], [-2.8, 1], [-7, 1]]; const face = z => { b.tri([0, -10, z], [7, 1, z], [-7, 1, z], '#ffffff'); b.quad([2.8, 1, z], [2.8, 9, z], [-2.8, 9, z], [-2.8, 1, z], '#ffffff'); }; face(1.4); face(-1.4); pts.forEach((p, i) => { const q = pts[(i + 1) % 7]; b.quad([...p, -1.4], [...q, -1.4], [...q, 1.4], [...p, 1.4], '#8b8f92'); }); return b.mesh().geometry; })();
  const arrowMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: '#555555' });
  function layout() {
    const touch = document.body.classList.contains('touch'), tall = VH > VW, rect = id => $(id).getBoundingClientRect();
    const k = [VW, VH, ratio, paint, touch, $('hud').hidden, Math.round(rect('tools').bottom), Math.round(rect('right').bottom)].join(); if (k === cabKey) return; cabKey = k;
    R3.setPixelRatio(ratio); R3.setSize(VW, VH, false); const asp = VW / VH, fov = clamp(2 * Math.atan(Math.tan(.62) / asp) * 57.3, 56, 84);
    for (const c of [eye, cabCam]) { c.aspect = asp; c.fov = fov; c.updateProjectionMatrix(); } eye.base = fov;
    if (cab) free(cab); cab = new THREE.Group(); cabin.add(cab);
    const U = d => 2 * d * Math.tan(fov / 114.6) / VH, put = (o, x, y, d) => { o.position.set((x - VW / 2) * U(d), (VH / 2 - y) * U(d), -d); cab.add(o); return o; }, at = (x, y, d) => [(x - VW / 2) * U(d), -d, (VH / 2 - y) * U(d)];
    const gold = paint === 'gold', dash = gold ? '#8a6420' : '#39403f', dashHi = gold ? '#b88a30' : '#535c5a', trim = gold ? '#f0dfae' : '#262b2b', b = new Build(), D = 24, top = dashTop = VH * (tall ? .86 : .84);
    b.quad(at(-20, top, D), at(VW + 20, top, D), [VW * U(D) * .8, -15, (VH / 2 - top) * U(D)], [-VW * U(D) * .8, -15, (VH / 2 - top) * U(D)], dashHi);
    const yF = (VH / 2 - top) * U(D); b.quad([-40, -15, yF], [40, -15, yF], [40, -13, yF - 14], [-40, -13, yF - 14], dash);
    const pw = clamp(VW * .022, 8, 30); b.quad(at(-5, -5, D), at(pw * .5, -5, D), at(pw * 1.6, top, D), at(-5, top, D), trim); b.quad(at(VW + 5, -5, D), at(VW - pw * .5, -5, D), at(VW - pw * 1.6, top, D), at(VW + 5, top, D), trim); b.quad(at(-5, -5, D), at(VW + 5, -5, D), at(VW + 5, VH * .028, D), at(-5, VH * .028, D), trim); cab.add(b.mesh());
    // steering wheel
    const wr = Math.min(VH * (touch ? .15 : .19), VW * .2), wd = 14, wu = wr * U(wd); wheel = new THREE.Group(); const tm = new THREE.Mesh(new THREE.TorusGeometry(wu, wu * .085, 8, 36), new THREE.MeshLambertMaterial({ color: gold ? '#efe3c4' : '#1d2021' })); tm.userData.own = true; wheel.add(tm);
    const sp = new Build(); for (const a of [.35, 2.79, 4.71]) { const c = Math.cos(a), s = Math.sin(a), n = wu * .06; sp.quad([-s * n, 0, c * n], [s * n, 0, -c * n], [c * wu + s * n, 0, s * wu - c * n], [c * wu - s * n, 0, s * wu + c * n], '#8b8f92'); } sp.cyl(0, -wu * .1, 0, wu * .12, wu * .24, gold ? '#c08a1c' : '#14513a', 16, wu * .24, gold ? '#c08a1c' : '#14513a', true); wheel.add(sp.mesh());
    const hold = new THREE.Group(); hold.add(wheel); hold.rotation.x = -.45; put(hold, VW / 2, VH - wr * .42, wd);
    const gw = Math.min(150, VW * .24), gauge = new THREE.Mesh(new THREE.PlaneGeometry(gw * U(14.5), gw * .375 * U(14.5)), dashM); const small = touch && VH < 500; if (!tall || !touch) put(gauge, VW / 2 + (small ? -1 : 1) * (wr + gw * .72), VH - gw * .3, 14.5);
    const cup = new Build(), cu = VH * .028 * U(20); cup.cyl(0, 0, 0, cu * 2.6, cu * .8, '#f3f0e6', 12, cu); cup.cyl(0, 0, cu * .8, cu * 1.8, cu * .92, '#2f5f8a', 12, cu * 1.0); cup.cyl(0, 0, cu * 2.6, cu * 2.9, cu * 1.08, '#5a3a22', 12); if (!small && !(tall && VW < 600)) put(cup.mesh(), VW / 2 - wr * 1.75, top + VH * .05, 20);
    wipers = [.29, .66].map(f => { const L = Math.min(VH * .56, VW * .34), g = new THREE.Group(), w = new Build(), u = U(D + .5); w.box(0, -.05, L * u, .05, -1.6 * u, 1.6 * u, '#17191a'); w.box(L * .25 * u, -.1, L * u, .1, 2 * u, 6 * u, '#2b2d2e'); g.add(w.mesh()); put(g, VW * f, top + 6, D + .5); g.px = VW * f; g.py = top + 6; g.len = L; return g; });
    // mirrors fit between the signs above and the pedals below
    const show = !$('hud').hidden, L = rect('tools'), Rr = rect('right'), low = touch ? VH - (tall ? 210 : VH < 500 ? 185 : 250) : top - 14; let y0 = Math.max(show ? L.bottom : 210, show ? Rr.bottom : 210, VW <= 760 && VH > 500 ? 275 : 0) + 14, h = Math.min(low - y0, VH * .3, 240, VW * .38), inset = pw * 1.9;
    if (h < 90) { y0 = 78; h = Math.min(120, VH * .25); inset = Math.max(rect('shift').right, 140) + 12; }
    const w = h * .66;
    mirror.forEach((m, i) => { const x = i ? VW - Math.max(inset, h < 121 && inset > 100 ? VW - Rr.left + 12 : 0) - w / 2 : inset + w / 2, y = y0 + h / 2, d = 18, u = U(d), g = new THREE.Group(), f = box3((w + 12) * u, (h + 12) * u, .5, gold ? '#caa24a' : '#17191a'); f.position.z = -.3; g.add(f, new THREE.Mesh(flipped(w * u, h * u), mats[i])); put(g, x, y, d); m.cam.aspect = w / h; m.cam.updateProjectionMatrix(); });
    const mw = Math.min(370, VW * .5, VH * .52), mh = mw * .6, mu = U(12); monitor = new THREE.Group(); const mf = box3((mw + 16) * mu, (mh + 16) * mu, .4, '#17191a'); mf.position.z = -.25; const lb = sign('REAR CAMERA', 84 * mu, 15 * mu, '#17191a', '#ffc36b', true); lb.position.set(-(mw / 2 - 46) * mu, (mh / 2 - 11) * mu, .02); monitor.add(mf, new THREE.Mesh(flipped(mw * mu, mh * mu), mats[2]), lb); put(monitor, VW / 2, Math.min(top - mh / 2 + 24, VH - mh / 2 - 12), 12);
    const as = clamp(VH * .1, 42, 84), ah = new THREE.Group(); arrow = new THREE.Mesh(arrowGeo, arrowMat); ah.add(arrow); ah.rotation.x = .62; ah.scale.setScalar(as * U(20) / 20); arrowY = tall ? (VW <= 760 ? 310 : VH * .22) : Math.max(VH * .22, touch ? 172 : 128); arrowY += as * .75; put(ah, VW / 2, arrowY - as * .75, 20);
  }

  // ---------- Per-frame ----------
  let cur = null, own = null, ownKey = '', rig = null, rigKey = '', cans = [], cars = []; const folk = new Map(), downed = new Map(), wet = [];
  const N = 150, bitMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(3.4, 2.4, 3.4), new THREE.MeshLambertMaterial(), N); bitMesh.frustumCulled = false; bitMesh.setColorAt(0, C('#fff')); world.add(bitMesh);
  const TN = 260, tracks = new THREE.InstancedMesh(new THREE.PlaneGeometry(7, 7).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#4a3b22', transparent: true, opacity: .45, depthWrite: false }), TN); tracks.frustumCulled = false; tracks.count = 0; world.add(tracks); let trackN = 0;
  const chevGeo = (() => { const b = new Build(); for (const s of [-1, 1]) b.quad([-7, s * 11, 0], [-1, s * 11, 0], [9, 0, 0], [3, 0, 0], '#ffffff'); return b.mesh().geometry; })();
  const chevs = new THREE.InstancedMesh(chevGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .8, side: THREE.DoubleSide, depthWrite: false }), 24); chevs.frustumCulled = false; world.add(chevs);
  const cupMesh = (() => { const b = new Build(); b.cyl(0, 0, 4, 26, 7, '#f3f0e6', 14, 9.5); b.cyl(0, 0, 10, 19, 8, '#c07a22', 14, 9.2); b.cyl(0, 0, 26, 29, 10.3, '#5a3a22', 14, 9.6); const g = new THREE.Group(), ring = new THREE.Mesh(new THREE.RingGeometry(17, 21, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffc62e', side: THREE.DoubleSide })); ring.position.y = .8; g.cup = b.mesh(); g.steam = [0, 1, 2].map(k => { const s = new THREE.Mesh(new THREE.IcosahedronGeometry(2.6, 1), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .5, depthWrite: false })); g.add(s); return s; }); g.add(g.cup, ring); world.add(g); return g; })();
  const dumpPin = new THREE.Mesh(pinGeo, pinMat.near); dumpPin.scale.setScalar(3.4); world.add(dumpPin);
  const obj = new THREE.Object3D(), v3 = new THREE.Vector3(); let tick = 0, slow = 0, lean = 0, bob = 0, lastF = 0, mirN = 0, arrowA = 0, arrowY = 0;
  function reset(g) {
    cur = g; if (townSnow !== snowy) buildTown(); groundTex.needsUpdate = true; tracks.count = trackN = 0; wet.length = 0; for (const p of posts3) { p.fall = 0; p.rotation.set(0, 0, 0); }
    for (const m of [...folk.values(), ...downed.values()]) free(m); folk.clear(); downed.clear(); for (const m of [...cans, ...cars]) m.removeFromParent();
    cans = g.cans.map(() => { const q = new THREE.Group(), can = new THREE.Mesh(canGeo, M), spill = new THREE.Mesh(spillGeo, M), mound = new THREE.Mesh(moundGeo, M), pin = new THREE.Mesh(pinGeo, pinMat.far); q.add(can, spill, mound, pin, shadow(9)); q.p = { can, spill, mound, pin }; world.add(q); return q; });
    cars = g.cars.map(c => { const m = carMesh(c.c); world.add(m); return m; });
  }
  function sync(g, dt) {
    if (g !== cur || townSnow !== snowy) reset(g);
    const label = nameOn(paint), k = paint + label; if (k !== ownKey) { if (own) free(own); own = truckMesh(paint, label); own.traverse(o => o.layers.set(1)); world.add(own); ownKey = k; }
    own.position.set(g.x, 0, g.y); own.rotation.y = -g.a;
    const rk = rigSkin(); if (rk !== rigKey) { if (rig) free(rig); rig = truckMesh(rk, rk === 'gold' ? nameOn('gold') : ''); rig.position.set(RIG.x, 0, RIG.y); rig.rotation.y = Math.PI; world.add(rig); rigKey = rk; } rig.position.y = g.rigGlow > 0 ? Math.abs(Math.sin(g.t * 34)) * .5 : 0;
    g.cans.forEach((c, i) => { const q = cans[i], p = q.p, d = dist(c.x, c.y, g.x, g.y), hid = g.snow && !c.tipped && d > 210; q.visible = !c.state && !(hid && d > 330); if (!q.visible) return;
      q.position.set(c.x, 0, c.y); p.mound.visible = !!hid; p.can.visible = !hid; p.spill.visible = !!c.tipped; p.can.position.y = c.tipped ? 7 : c.p * 22; p.can.rotation.set(0, 0, c.tipped ? 1.45 : c.p * -.7); q.rotation.y = c.tipped ? -c.a : 0;
      p.pin.visible = d < 900 && !(hid && d > 330) && !c.p; p.pin.material = g.near === c ? pinMat.near : pinMat.far; p.pin.position.y = 29 + Math.sin(g.t * 5 + c.x) * 2.5; p.pin.scale.setScalar(clamp(d / 260, .75, 1.9)); });
    g.cars.forEach((c, i) => { cars[i].visible = c.a !== null; cars[i].position.set(c.x, 0, c.y); cars[i].rotation.y = -(c.a || 0); });
    const seen = new Set(g.people); for (const [p, m] of folk) if (!seen.has(p)) { free(m); folk.delete(p); }
    for (const p of g.people) { let m = folk.get(p); if (!m) { folk.set(p, m = personMesh(p)); world.add(m); } m.position.set(p.x, 0, p.y); m.rotation.y = -(p.type === 'raccoon' ? p.a : p.face || 0);
      if (p.type === 'ball') m.body.rotation.z = -p.phase * p.s; else if (p.type === 'raccoon') m.body.position.y = Math.abs(Math.sin(p.phase)) * 2; else { const s = Math.sin(p.phase) * .6; m.legs[0].rotation.z = s; m.legs[1].rotation.z = -s; m.body.position.y = Math.abs(Math.cos(p.phase)) * (p.type === 'lady' ? .3 : .9); } }
    for (const [t, m] of downed) if (!g.trees.includes(t)) { free(m); downed.delete(t); }
    for (const t of g.trees) { let m = downed.get(t); if (!m) { downed.set(t, m = fallenMesh()); m.position.set(t.x + (t.v ? 95 : 0), 6, t.y + (t.v ? 0 : 95)); world.add(m); } const a = t.fall * t.fall * 1.55; m.rotation.set(t.v ? 0 : -a, 0, t.v ? a : 0); }
    const nb = Math.min(N, g.bits.length); bitMesh.count = nb; for (let i = 0; i < nb; i++) { const b = g.bits[i]; obj.position.set(b.x, 5 + b.t * 26, b.y); obj.rotation.set(b.t * 9 + i, i, b.t * 6); obj.updateMatrix(); bitMesh.setMatrixAt(i, obj.matrix); bitMesh.setColorAt(i, colour(b.c)); } bitMesh.instanceMatrix.needsUpdate = true; bitMesh.instanceColor.needsUpdate = true;
    if (mode === 'play' && onLawn(g.x, g.y) && Math.abs(g.f) > 20) { const c = Math.cos(g.a), s = Math.sin(g.a); obj.rotation.set(0, -g.a, 0); for (const q of [-13, 13]) { obj.position.set(g.x - c * 28 - s * q, .5, g.y - s * 28 + c * q); obj.updateMatrix(); tracks.setMatrixAt(trackN++ % TN, obj.matrix); } tracks.count = Math.min(TN, trackN); tracks.instanceMatrix.needsUpdate = true; }
    for (const p of posts3) { if (!p.fall && truckGap(p.position.x, p.position.z) < 19) { p.fall = .01; p.dir = g.a; S.can(); } if (p.fall && p.fall < 1) { p.fall = Math.min(1, p.fall + dt * 3); p.setRotationFromAxisAngle(v3.set(Math.sin(p.dir), 0, -Math.cos(p.dir)), p.fall * 1.5); } }
    const way = mode === 'play' && g.route ? trail(g.route).slice(0, 24) : []; chevs.count = way.length; way.forEach((q, i) => { obj.position.set(q.x, .9, q.y); obj.rotation.set(0, -q.a, 0); obj.scale.setScalar(.45 + .55 * q.k); obj.updateMatrix(); chevs.setMatrixAt(i, obj.matrix); }); obj.scale.setScalar(1); chevs.instanceMatrix.needsUpdate = true; if (g.route) chevs.material.color.set(g.route.yard ? '#ffc62e' : '#ffffff');
    cupMesh.visible = !!g.coffee; if (g.coffee) { cupMesh.position.set(g.coffee.x, 0, g.coffee.y); cupMesh.cup.position.y = Math.sin(g.t * 4) * 1.5; cupMesh.cup.rotation.y = g.t; cupMesh.steam.forEach((s, k) => { const u = (g.t * .6 + k / 3) % 1; s.position.set(Math.sin(g.t * 2 + k * 2) * 3, 31 + u * 22, 0); s.scale.setScalar(.6 + u); s.material.opacity = .55 * (1 - u); }); }
    const r = g.route; dumpPin.visible = !!(r && r.yard) && !g.dumping; if (dumpPin.visible) dumpPin.position.set(YARD.x + YARD.w / 2, 46 + Math.sin(g.t * 4) * 5, YARD.y + YARD.h / 2);
  }
  function dashboard(g) {
    const mph = Math.round(Math.abs(g.f) * .19), gear = g.f < -5 ? 'R' : mph ? 'D' : 'N', lamp = g.load >= g.cap, k = mph + gear + lamp + g.t.toFixed(0); if (k === dashKey) return; dashKey = k; const x = dashX, font = s => `700 ${s}px "Avenir Next Condensed","Arial Narrow",sans-serif`;
    x.fillStyle = '#0d1412'; x.fillRect(0, 0, 320, 120); x.strokeStyle = '#6d7572'; x.lineWidth = 6; x.strokeRect(3, 3, 314, 114); x.fillStyle = '#a9f0b8'; x.textBaseline = 'middle'; x.textAlign = 'right'; x.font = font(88); x.fillText(mph, 128, 64); x.textAlign = 'left'; x.font = font(30); x.fillText('MPH', 138, 84);
    x.font = font(62); x.fillStyle = gear === 'R' ? '#ffc36b' : '#a9f0b8'; x.fillText(gear, 212, 62); x.fillStyle = lamp && g.t % 2 < 1.4 ? '#ffc62e' : '#26302d'; x.font = font(28); x.fillText('FULL', 256, 64); dashT.needsUpdate = true;
  }
  const onScreen = (x, y, z) => { v3.set(x, z, y).applyMatrix4(eye.matrixWorldInverse); const front = v3.z < -2, side = Math.sign(v3.x) || 1; if (front) { v3.applyMatrix4(eye.projectionMatrix); return [(v3.x * .5 + .5) * VW, (.5 - v3.y * .5) * VH, true]; } return [side > 0 ? VW : 0, VH * .42, false]; };
  function overlay(g, dt) {
    cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, cv.width, cv.height); cx.setTransform(DPR, 0, 0, DPR, 0, 0);
    // water on the windshield, cleared by the wipers
    const on = g.rain > .05 || g.snow > 0, a = on ? .12 + 1.55 * (.5 - .5 * Math.cos(g.t * (g.rain > .05 ? 4.4 : 2.6))) : .03; for (const w of wipers) w.rotation.z = a;
    if (on && mode === 'play') { if (wet.length < (g.snow ? 45 : 90) && Math.random() < .8) wet.push({ x: VW * (.05 + Math.random() * .9), y: VH * .04 + Math.random() * (dashTop - VH * .06), r: 1.5 + Math.random() * 3 }); }
    if (!on) wet.length = 0;
    for (let i = wet.length - 1; i >= 0; i--) { const d = wet[i]; if (!g.snow && d.r > 3.4) d.y += dt * 26; for (const w of wipers) { const dx = d.x - w.px, dy = w.py - d.y; if (Math.hypot(dx, dy) < w.len && Math.abs(Math.atan2(dy, dx) - a) < .13) { wet.splice(i, 1); break; } } }
    if (wet.length) { cx.fillStyle = g.snow ? '#ffffffb0' : '#d6e6f45c'; cx.beginPath(); for (const d of wet) { cx.moveTo(d.x + d.r, d.y); cx.arc(d.x, d.y, d.r, 0, 7); } cx.fill(); }
    if (g.gust > 0) { const across = -g.gustDir * Math.sin(g.a); drawGust(g, Math.abs(across) < .2 ? g.gustDir : Math.sign(across)); }
    if (g.flash > 0 && !calm.matches) { cx.fillStyle = `rgba(240,245,255,${g.flash * .6})`; cx.fillRect(0, 0, VW, VH); }
    const r = mode === 'play' && !g.near && !g.dumping && g.route, t = r && r.turn, words = !r || r.lost ? '' : r.around ? (r.inAlley ? 'Back out' : 'Turn around when you can') : t && t.d < 330 ? `${Math.sin(t.h - g.a) > 0 ? 'Right' : 'Left'} ${t.to}` : '';
    if (words) { cx.font = '700 22px "Avenir Next Condensed","Arial Narrow",sans-serif'; const w = cx.measureText(words).width + 24; cx.fillStyle = '#14513a'; rr(VW / 2 - w / 2, arrowY - 4, w, 34, 7); cx.fill(); cx.strokeStyle = '#e8efe6'; cx.lineWidth = 1.5; rr(VW / 2 - w / 2 + 3, arrowY - 1, w - 6, 28, 5); cx.stroke(); cx.fillStyle = '#fff'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(words, VW / 2, arrowY + 14); }
    let stack = 0; for (const b of g.bubbles) { let p; const close = dist(b.x, b.y, g.x, g.y) < 62; if (close) p = [VW / 2, dashTop - 24 - 40 * stack++]; else { const far = dist(b.x, b.y, g.x, g.y); if (far > 700) continue; p = onScreen(b.x, b.y, 30); }
      cx.font = `700 ${Math.max(17, 17 / cam.s)}px "Avenir Next Condensed","Arial Narrow",sans-serif`; const half = cx.measureText(b.text).width / 2 + 16; drawBubble({ ...b, x: clamp(p[0], half, VW - half), y: clamp(p[1], VH * .3, dashTop + 6) }); }
  }
  const chip = $('spot'); let chipKey = '';
  function prompt3(g) { // what the driver can't see: the can beside or behind the cab
    let t = '', p = 0; const n = g.near, sp = Math.hypot(g.vx, g.vy);
    if (mode === 'play' && g.dumping) t = 'Dumping…'; else if (mode === 'play' && n) { const right = -(n.x - g.x) * Math.sin(g.a) + (n.y - g.y) * Math.cos(g.a) > 0; if (g.load >= g.cap) t = "Hopper's full"; else if (n.p > 0 && sp < T.stopSpeed) { t = n.tipped ? 'Cleaning up the spill…' : 'Loading…'; p = n.p; } else t = right ? 'Can on your right. Stop! ▶' : '◀ Can on your left. Stop!'; }
    if (t !== chipKey) { chipKey = t; chip.hidden = !t; chip.firstElementChild.textContent = t; chip.classList.toggle('go', t.includes('Stop')); } chip.lastElementChild.style.width = p * 100 + '%';
  }
  function look(cam3, g, f, r, z, yaw, pitch) { const c = Math.cos(g.a), s = Math.sin(g.a), a = g.a + yaw; cam3.position.set(g.x + c * f - s * r, z, g.y + s * f + c * r); cam3.lookAt(cam3.position.x + Math.cos(a) * 100, z + Math.tan(pitch) * 100, cam3.position.z + Math.sin(a) * 100); }
  function shoot(rt, c) { R3.setRenderTarget(rt); R3.clear(); R3.render(world, c); }
  function draw3(dt) {
    const g = G; layout(); sync(g, dt); setSky(g); tick++;
    const still = calm.matches; cam.shake = Math.max(0, cam.shake - dt * 26); const sh1 = still ? 0 : cam.shake * .12, jig = g.working && !still ? Math.sin(g.t * 60) * .12 : 0;
    const acc1 = dt ? clamp((g.f - lastF) / dt / 300, -1, 1) : 0; lastF = g.f; lean = lerp(lean, still ? 0 : acc1, 1 - Math.exp(-6 * dt)); bob += Math.abs(g.f) * dt * .09;
    const lawn = onLawn(g.x, g.y) ? .9 : .13, by = still ? 0 : Math.sin(bob) * lawn * clamp(Math.abs(g.f) / 90, 0, 1);
    look(eye, g, 35 + (Math.random() - .5) * sh1, (Math.random() - .5) * sh1, 31 + by + jig + (Math.random() - .5) * sh1, still ? 0 : g.steer * (g.f < -5 ? 0 : .32), -.1 + lean * .035);
    const wantF = eye.base + (g.boosting && !still ? 11 : 0); if (Math.abs(eye.fov - wantF) > .05) { eye.fov = lerp(eye.fov, wantF, 1 - Math.exp(-5 * dt)); eye.updateProjectionMatrix(); }
    dome.position.set(eye.position.x, 0, eye.position.z); clouds.position.set(eye.position.x * .9, 0, eye.position.z * .9); fallOut(g);
    const c = Math.cos(g.a), s = Math.sin(g.a); beam.position.set(g.x + c * 46, 20, g.y + s * 46); beam.target.position.set(g.x + c * 230, 0, g.y + s * 230); beam.intensity = g.rain * 3.2;
    const fl = still ? 0 : g.flash * 3; sun.intensity = lerp(snowy ? 1.7 : 2.4, .7, g.rain) + fl; sky.intensity = lerp(snowy ? 2.1 : 1.9, 1.25, g.rain) + fl;
    wheel.rotation.z = -g.steer * 3.4; const r = mode === 'play' && g.route; arrow.parent.visible = !!r && (r.d > 60 || r.lost);
    if (r) { // straight on until the turn is close, then a clear left or right
      const soon = r.turn && r.turn.d < 90 + Math.abs(g.f) * 1.1, way = r.lost ? Math.atan2(r.aim.y - g.y, r.aim.x - g.x) : soon && !r.around ? r.turn.h : r.head, a = angDiff(way, g.a); arrowA += angDiff(a, arrowA) * (1 - Math.exp(-9 * dt)); arrow.rotation.y = -arrowA; arrowMat.color.set(r.yard ? '#ffc62e' : '#ffffff');
    }
    dashboard(g); monitor.visible = mode === 'play' && (g.f < -4 || (!!key.down && g.f < 6)); world.updateMatrixWorld();
    const wetL = lines.visible, wetF = flakes.visible; lines.visible = flakes.visible = false;
    if (monitor.visible && tick % 3) { look(rearCam, g, -49, 0, 37, Math.PI, -.42); shoot(rearRT, rearCam); }
    else { const m = mirror[mirN ^= 1]; look(m.cam, g, 41, m.s * 22, 33, Math.PI - m.s * .13, -.1); shoot(m.rt, m.cam); } lines.visible = wetL; flakes.visible = wetF; // one mirror per frame keeps an iPad happy
    R3.setRenderTarget(null); R3.clear(); R3.render(world, eye); R3.clearDepth(); R3.render(cabin, cabCam);
    overlay(g, dt); prompt3(g);
    if (mode === 'play' && dt < .1) { slow = lerp(slow, dt, .02); if (tick > 150 && slow > .027 && ratio > 1) { ratio = Math.max(1, ratio - .25); tick = 0; slow = .016; cabKey = ''; } } // drop sharpness before frame rate
  }
  return { draw: draw3, hide() { chip.hidden = true; chipKey = ''; }, relayout() { cabKey = ''; }, info: () => ({ ...R3.info.render, ratio, slow, eye, world, R3 }) };
};
