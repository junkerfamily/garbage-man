'use strict';
/* The Garbage Man: one shift, one neighborhood.
   World units are roughly 1/12 m. The truck is 88 long and 34 wide; alleys are 74 wide. */

// ---------- Tuning ----------
const T = {
  shift: 300, capacity: 12, loadTime: 0.65, dumpTime: 1.8, reach: 74, stopSpeed: 26,
  maxSpeed: 205, turboSpeed: 340, reverse: 95, accel: 135, turboAccel: 330, brake: 300, drag: 0.35,
  steerMax: 0.62, wheelbase: 52, turboUnlock: 70, kidFirst: 28,
  coffeeStop: 10, coffees: 3, coffeeFirst: 15, coffeeGap: 25, // run over a coffee and the clock stops
};

// ---------- The week ----------
// rain/trees are seconds into the shift; spots 'base' is the original Tuesday route.
const DAYS = [
  { name: 'Monday', cans: 16, time: 255, kid: 45, cars: 4, noShops: true, forecast: 'Clear and dry', note: 'A short route to warm you up.', hello: 'Short route today. Follow the white arrow, stop next to each can.' },
  { name: 'Tuesday', cans: 22, time: 300, rain: 50, trees: [72], kid: 34, cars: 5, base: true, forecast: 'Storms rolling in', note: 'Full route, wet brakes, and the big trees are old.', hello: "Full route today, and the sky looks ugly. Get ahead of it." },
  { name: 'Wednesday', cans: 22, time: 310, wind: true, kid: 34, cars: 5, forecast: 'High wind', note: "The cans won't stay where people put them.", hello: "Windy one. If a can rolls off, chase it down." },
  { name: 'Thursday', cans: 22, time: 330, snow: true, kid: 38, cars: 4, forecast: 'Snow and ice', note: 'Cans are buried and the streets are slick. Watch the map.', hello: "Snowed all night. Brake early, and check the map, you won't see cans till you're close." },
  { name: 'Friday', cans: 28, time: 375, rain: 25, trees: [55, 170], wind: true, kid: 26, cars: 5, forecast: 'All of it', note: 'Double pickup, rain, wind, and trees coming down. Good luck.', hello: "Double pickup, and it's all coming down out there. Finish this and you're a legend." },
];
const SHOP = [
  { id: 'hopper', name: 'Bigger hopper', what: 'Holds 3 more cans', cost: [160, 260] },
  { id: 'lifter', name: 'Faster lifter', what: 'Loads cans 30% quicker', cost: [120, 200] },
  { id: 'brakes', name: 'Better brakes', what: 'Stops 25% harder', cost: [120, 200] },
  { id: 'tires', name: 'All-weather tires', what: 'More grip in rain and snow', cost: [140, 220] },
  { id: 'bumper', name: 'Rubber bumper', what: 'Cuts repair bills by 40%', cost: [100, 180] },
  { id: 'tank', name: 'Turbo tank', what: 'Turbo burns longer', cost: [150, 250] },
];

// ---------- Helpers ----------
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; // fixed town layout
const pick = a => a[Math.floor(Math.random() * a.length)];
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

const freshWeek = () => ({ n: 1, day: 0, bank: 0, up: {}, log: [] });
let week = freshWeek(), weekBefore = '';
try { const w = JSON.parse(store.get('gm-week')); if (w && Array.isArray(w.log) && w.up && w.day >= 0 && w.day <= DAYS.length) week = w; } catch { /* start fresh */ }
const saveWeek = () => store.set('gm-week', JSON.stringify(week));
const today = () => DAYS[Math.min(week.day, DAYS.length - 1)];
const lvl = id => week.up[id] || 0;
let rigFound = store.get('gm-rig') === '1', paint = rigFound && store.get('gm-paint') === 'gold' ? 'gold' : 'green';

// ---------- Town ----------
const W = 2600, H = 2150, HALF = 70, ALLEY = 37;
const SX = [100, 900, 1700, 2500], SY = [100, 750, 1400, 2050];
const VN = ['1st Ave', '2nd Ave', '3rd Ave', '4th Ave'], HN = ['Maple St', 'Oak St', 'Elm St', 'Birch St'];
const KIND = [['alley', 'houses', 'alley'], ['yard', 'park', 'shops'], ['houses', 'alley', 'alley']];
const RIG = { x: 684, y: 1240 };
const YARD = { x: 380, y: 1010, w: 170, h: 130 };
const CROSS = [ // where Mrs. Kowalski crosses: v = crossing a vertical street
  { v: 1, x: 900, y: 930 }, { v: 0, x: 1240, y: 750 }, { v: 1, x: 1700, y: 960 }, { v: 0, x: 1350, y: 1400 }, { v: 1, x: 900, y: 1680 }];
const solids = [];   // axis-aligned rects that stop the truck
const posts = [];    // round things that stop the truck (trees)
const boxes = [];    // drawn with height
const decor = [];    // driveways etc, painted on the ground
const parked = [];
const canSpots = [];
const HOUSE = ['#b5533c', '#5f7486', '#8a6a4f', '#7a4b52', '#4f6f64', '#9a7b4a', '#596080'];
const WALL = ['#efe6d2', '#dfe6e4', '#f1dfc4', '#e3d3cf', '#d9e0cf'];
const CARS = ['#c8493a', '#e4e2dc', '#33587d', '#2d2f33', '#7f9a8c', '#d9a53a', '#8d8f94'];

function box(x, y, w, h, z, o = {}) {
  boxes.push({ x, y, w, h, z, ...o });
  if (!o.ghost) solids.push({ x, y, w, h, what: o.what || 'house' });
}
function tree(x, y, r) { posts.push({ x, y, r: 7, crown: r, tint: rnd() }); }
const blocks = [];
for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
  const b = { i, j, kind: KIND[j][i], x0: 170 + 800 * i, x1: 830 + 800 * i, y0: 170 + 650 * j, y1: 680 + 650 * j };
  b.yc = b.y0 + 255; b.hasAlley = b.kind === 'alley' || b.kind === 'shops';
  blocks.push(b);
}
const blk = (i, j) => blocks[j * 3 + i];

for (const b of blocks) {
  const { x0, x1, y0, y1, yc } = b;
  if (b.kind === 'alley' || b.kind === 'houses') {
    for (let k = 0; k < 4; k++) for (const top of [true, false]) {
      const w = 94 + rnd() * 18, hx = x0 + 28 + k * 160 + rnd() * 8, hy = top ? y0 + 52 : y1 - 138;
      box(hx, hy, w, 86, 34 + rnd() * 10, { roof: HOUSE[Math.floor(rnd() * 7)], wall: WALL[Math.floor(rnd() * 5)], gable: rnd() < .6 ? 'x' : 'y' });
      decor.push({ t: 'drive', x: hx + w + 6, y: top ? y0 : y1 - 130, w: 26, h: 130 });
      if (rnd() < .75) tree(hx + 20 + rnd() * 50, top ? y0 + 32 : y1 - 32, 21 + rnd() * 9);
    }
    if (b.kind === 'alley') {
      for (const s of [-1, 1]) {
        box(x0 + 22, s < 0 ? yc - ALLEY - 6 : yc + ALLEY, x1 - x0 - 44, 6, 15, { flat: '#a98660', wall: '#8b6b49', what: 'fence' });
        for (let k = 0; k < 4; k++) if (rnd() < .72)
          box(x0 + 40 + k * 160 + rnd() * 30, s < 0 ? yc - ALLEY - 58 : yc + ALLEY + 8, 58, 50, 22, { roof: '#6d6a66', wall: '#d8d0c0', gable: 'y', what: 'garage' });
      }
    } else for (let k = 0; k < 7; k++) tree(x0 + 60 + k * 88 + rnd() * 30, yc - 40 + rnd() * 80, 26 + rnd() * 14);
  } else if (b.kind === 'shops') {
    for (const top of [true, false]) for (let k = 0; k < 4; k++)
      box(x0 + 22 + k * 154, top ? y0 + 24 : yc + ALLEY, 152, y1 - y0 - 255 - ALLEY - 24, 48 + rnd() * 22,
        { flat: ['#8d8a84', '#77706a', '#9b948a', '#7e8587'][(k + (top ? 0 : 2)) % 4], wall: ['#a5583f', '#c9b28d', '#8c4a3a', '#b7a99a'][(k + (top ? 1 : 0)) % 4], shop: true });
    box(x1 - 34, yc - ALLEY, 10, ALLEY * 2, 26, { flat: '#a39a90', wall: '#7c4c3c', what: 'wall' });
    for (const [dx, s] of [[130, 1], [300, -1]])
      box(x0 + dx, s < 0 ? yc - ALLEY : yc + ALLEY - 16, 44, 16, 16, { flat: '#2c5a74', wall: '#1f4256', what: 'dumpster' });
  } else if (b.kind === 'yard') {
    const f = { flat: '#8f979b', wall: '#6d757a', what: 'fence' };
    box(x0 + 20, y0 + 20, x1 - x0 - 40, 5, 18, f); box(x0 + 20, y1 - 25, x1 - x0 - 40, 5, 18, f);
    for (const x of [x0 + 20, x1 - 25]) { box(x, y0 + 25, 5, 155, 18, f); box(x, yc + 75, 5, 155, 18, f); }
    box(x0 + 70, y0 + 45, 330, 95, 46, { flat: '#77807a', wall: '#b9c0b2', shop: true });
    box(x0 + 440, y0 + 50, 130, 70, 36, { roof: '#14513a', wall: '#e8e0cc', gable: 'x' });
    for (const [px, py] of [[90, 400], [170, 425], [260, 395], [350, 430]]) decor.push({ t: 'pile', x: x0 + px, y: y0 + py, r: 40 });
    solids.push({ x: RIG.x - 45, y: RIG.y - 17, w: 90, h: 34, what: 'old rig' });
  } else {
    decor.push({ t: 'pond', x: (x0 + x1) / 2 + 40, y: yc + 10, rx: 120, ry: 70 });
    solids.push({ x: (x0 + x1) / 2 - 40, y: yc - 40, w: 160, h: 100, what: 'pond' });
    for (let k = 0; k < 34; k++) {
      const x = x0 + 50 + rnd() * (x1 - x0 - 100), y = y0 + 50 + rnd() * (y1 - y0 - 100);
      if (Math.abs(x - (x0 + x1) / 2 - 40) > 170 || Math.abs(y - yc) > 115) tree(x, y, 24 + rnd() * 16);
    }
  }
}
// Cans: two or three to a stop, 22 in all.
const alleyCans = (b, list) => list.forEach(([dx, s]) => canSpots.push({ x: b.x0 + dx, y: b.yc + s * 28, side: s, alley: true }));
const curbCans = (b, list) => list.forEach(([dx, s]) => canSpots.push({ x: b.x0 + dx, y: s < 0 ? b.y0 + 9 : b.y1 - 9, side: s }));
alleyCans(blk(0, 0), [[150, -1], [350, 1], [560, -1]]);
curbCans(blk(1, 0), [[150, 1], [470, 1], [300, -1]]);
alleyCans(blk(2, 0), [[190, 1], [480, -1]]); curbCans(blk(2, 0), [[330, -1]]);
curbCans(blk(1, 1), [[520, 1]]);
alleyCans(blk(2, 1), [[215, -1], [390, 1], [565, -1]]);
curbCans(blk(0, 2), [[180, -1], [450, -1], [320, 1]]);
alleyCans(blk(1, 2), [[140, 1], [360, -1], [540, 1]]);
alleyCans(blk(2, 2), [[170, -1], [470, 1]]); curbCans(blk(2, 2), [[330, 1]]);

const BASE = canSpots.length; // more stops for the other days
curbCans(blk(0, 0), [[200, -1], [420, 1]]); curbCans(blk(2, 0), [[250, 1]]); curbCans(blk(1, 1), [[480, -1]]); curbCans(blk(0, 1), [[250, 1]]);
curbCans(blk(0, 2), [[500, 1]]); curbCans(blk(1, 2), [[150, -1], [420, 1]]); curbCans(blk(2, 2), [[450, -1]]); curbCans(blk(2, 1), [[330, -1]]);
function spotsFor(day) {
  const ids = canSpots.map((_, i) => i); if (day.base && week.n === 1) return ids.slice(0, BASE);
  const inShops = c => c.alley && c.x > 1770 && Math.abs(c.y - 1075) < 60;
  let q = 101 + DAYS.indexOf(day) * 977 + week.n * 31; const rr = () => (q = (q * 16807) % 2147483647) / 2147483647; for (let k = 0; k < 9; k++) rr();
  const pool = ids.filter(i => !(day.noShops && inShops(canSpots[i]))); for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rr() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, day.cans + Math.min(3, week.n - 1) * 2);
}

// Cars left in awkward places in the alleys, then along the curbs.
for (const [b, dx, s] of [[blk(0, 0), 455, 1], [blk(2, 0), 330, -1], [blk(1, 2), 250, 1], [blk(2, 2), 320, -1]])
  parked.push({ x: b.x0 + dx, y: b.yc + s * 23, a: 0, w: 50, h: 22, c: CARS[Math.floor(rnd() * 7)] });
for (const b of blocks) {
  const curb = (x, y, vert) => {
    if (rnd() > .52) return;
    if (canSpots.some(c => dist(c.x, c.y, x, y) < 92)) return;
    if (CROSS.some(c => dist(c.x, c.y, x, y) < 125)) return;
    if (vert && (b.hasAlley || b.kind === 'yard') && Math.abs(y - b.yc) < 140) return;
    parked.push({ x, y, a: vert ? Math.PI / 2 : 0, w: vert ? 23 : 50, h: vert ? 50 : 23, c: CARS[Math.floor(rnd() * 7)] });
  };
  for (let x = b.x0 + 60; x < b.x1 - 50; x += 72) { curb(x, b.y0 - 14); curb(x, b.y1 + 14); }
  for (let y = b.y0 + 60; y < b.y1 - 50; y += 72) { curb(b.x0 - 14, y, true); curb(b.x1 + 14, y, true); }
}
// An alley mouth on the far side of a street needs swing room too.
for (let i = parked.length - 1; i >= 0; i--) {
  const p = parked[i];
  if (Math.abs(Math.cos(p.a)) < .5 && blocks.some(b => (b.hasAlley || b.kind === 'yard') && Math.abs(p.y - b.yc) < 105 && (Math.abs(p.x - b.x0) < 170 || Math.abs(p.x - b.x1) < 170))) parked.splice(i, 1);
}
for (const p of parked) solids.push({ x: p.x - p.w / 2, y: p.y - p.h / 2, w: p.w, h: p.h, what: 'car', car: p });
// Neighbors past the edge of the map, for looks only.
for (let k = 0; k < 17; k++) for (const [x, y] of [[k * 160 - 20, -120], [k * 160 - 20, H + 40]])
  box(x, y, 100, 80, 36, { ghost: true, roof: HOUSE[Math.floor(rnd() * 7)], wall: WALL[Math.floor(rnd() * 5)], gable: 'x' });
for (let k = 0; k < 13; k++) for (const [x, y] of [[-125, k * 165 + 20], [W + 45, k * 165 + 20]])
  box(x, y, 80, 100, 36, { ghost: true, roof: HOUSE[Math.floor(rnd() * 7)], wall: WALL[Math.floor(rnd() * 5)], gable: 'y' });

function onLawn(x, y) {
  for (const b of blocks) if (x > b.x0 + 20 && x < b.x1 - 20 && y > b.y0 + 20 && y < b.y1 - 20)
    return !(b.kind === 'yard' || b.kind === 'shops' || (b.hasAlley && Math.abs(y - b.yc) < ALLEY + 6));
  return false;
}

// ---------- Ground painting ----------
const GS = 1.5, ground = document.createElement('canvas');
let gx;
let snowy = false;
function paintGround() {
  ground.width = W * GS; ground.height = H * GS;
  gx = ground.getContext('2d'); gx.setTransform(GS, 0, 0, GS, 0, 0);
  const g = gx, R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  R(snowy ? '#e3e9ee' : '#b9b4a8', 0, 0, W, H);
  g.fillStyle = '#4a4d50';
  for (const x of SX) g.fillRect(x - HALF, 30, HALF * 2, H - 60);
  for (const y of SY) g.fillRect(30, y - HALF, W - 60, HALF * 2);
  for (let k = 0; k < 9000; k++) { const x = Math.random() * W, y = Math.random() * H; R(k % 2 ? '#ffffff0b' : '#0000000f', x, y, 3 + Math.random() * 8, 2 + Math.random() * 3); }
  for (let k = 0; k < 40; k++) { const v = k % 2, s = Math.floor(Math.random() * 4); g.fillStyle = '#3e4144'; const a = Math.random(); if (v) g.fillRect(SX[s] - 40 + Math.random() * 40, a * 2000 + 60, 34, 60); else g.fillRect(a * 2400 + 60, SY[s] - 40 + Math.random() * 40, 60, 34); }
  if (snowy) { // packed snow with wheel tracks worn through it
    g.fillStyle = '#dfe7eda8'; for (const x of SX) g.fillRect(x - HALF, 30, HALF * 2, H - 60); for (const y of SY) g.fillRect(30, y - HALF, W - 60, HALF * 2);
    g.fillStyle = '#4a4d5058'; for (const o of [-34, -12, 10, 32]) { for (const x of SX) g.fillRect(x + o, 30, 7, H - 60); for (const y of SY) g.fillRect(30, y + o, W - 60, 7); }
  }
  // lane paint
  g.fillStyle = '#d8b13c';
  for (let n = 0; n < 3; n++) for (const s of SX) for (let y = SY[n] + 100; y < SY[n + 1] - 100; y += 44) g.fillRect(s - 1.5, y, 3, 24);
  for (let n = 0; n < 3; n++) for (const s of SY) for (let x = SX[n] + 100; x < SX[n + 1] - 100; x += 44) g.fillRect(x, s - 1.5, 24, 3);
  g.fillStyle = '#e9e7de';
  for (const x of SX) for (const y of SY) {
    if (y > 100) g.fillRect(x - 66, y - 84, 64, 5); if (y < 2050) g.fillRect(x + 2, y + 79, 64, 5);
    if (x > 100) g.fillRect(x - 84, y + 2, 5, 64); if (x < 2500) g.fillRect(x + 79, y - 66, 5, 64);
  }
  for (const c of CROSS) for (let k = -62; k < 62; k += 16) c.v ? R('#e9e7de', c.x + k, c.y - 17, 9, 34) : R('#e9e7de', c.x - 17, c.y + k, 34, 9);
  // street names on the asphalt
  g.fillStyle = '#ffffff55'; g.font = '700 20px "Avenir Next Condensed","Arial Narrow",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let n = 0; n < 3; n++) {
    SY.forEach((y, k) => g.fillText(HN[k].toUpperCase(), SX[n] + 200, y - 20));
    SX.forEach((x, k) => { g.save(); g.translate(x + 20, SY[n] + 190); g.rotate(Math.PI / 2); g.fillText(VN[k].toUpperCase(), 0, 0); g.restore(); });
  }
  for (const b of blocks) {
    const { x0, x1, y0, y1, yc } = b, w = x1 - x0, h = y1 - y0;
    R('#8f8b82', x0 - 2, y0 - 2, w + 4, h + 4); R(snowy ? '#eef2f5' : '#c4bfb3', x0, y0, w, h);
    g.strokeStyle = '#0000001c'; g.lineWidth = 1; g.beginPath();
    for (let x = x0; x < x1; x += 22) { g.moveTo(x, y0); g.lineTo(x, y0 + 18); g.moveTo(x, y1); g.lineTo(x, y1 - 18); }
    for (let y = y0; y < y1; y += 22) { g.moveTo(x0, y); g.lineTo(x0 + 18, y); g.moveTo(x1, y); g.lineTo(x1 - 18, y); }
    g.stroke();
    if (b.kind === 'yard') {
      R('#7d7a72', x0 + 18, y0 + 18, w - 36, h - 36);
      for (let k = 0; k < 60; k++) R('#00000012', x0 + 30 + Math.random() * 580, y0 + 30 + Math.random() * 430, 40 * Math.random(), 14);
      R('#5b5e5f', x0, yc - 70, w, 140);
      const z = YARD; g.fillStyle = '#e0a321'; g.fillRect(z.x, z.y, z.w, z.h);
      g.save(); g.beginPath(); g.rect(z.x, z.y, z.w, z.h); g.clip(); g.strokeStyle = '#26282a'; g.lineWidth = 11;
      for (let k = -160; k < 220; k += 26) { g.beginPath(); g.moveTo(z.x + k, z.y + z.h); g.lineTo(z.x + k + z.h, z.y); g.stroke(); } g.restore();
      R('#4b4e50', z.x + 9, z.y + 9, z.w - 18, z.h - 18);
      g.fillStyle = '#f0c040'; g.font = '700 29px "Avenir Next Condensed","Arial Narrow",sans-serif'; g.fillText('DUMP HERE', z.x + z.w / 2, z.y + z.h / 2 + 2);
    } else if (b.kind === 'shops') R('#8f8a80', x0 + 18, y0 + 18, w - 36, h - 36);
    else {
      R(snowy ? '#f3f6f8' : b.kind === 'park' ? '#6f9d55' : '#7ba65c', x0 + 18, y0 + 18, w - 36, h - 36);
      for (let k = 0; k < 420; k++) R(k % 2 ? '#ffffff12' : snowy ? '#8fa6b51c' : '#1c4a1c1c', x0 + 22 + Math.random() * (w - 52), y0 + 22 + Math.random() * (h - 50), 3 + Math.random() * 9, 3);
    }
    if (b.kind === 'park') { g.strokeStyle = '#d5c49c'; g.lineWidth = 15; g.beginPath(); g.moveTo(x0 + 10, y0 + 90); g.bezierCurveTo(x0 + 260, y0 + 60, x0 + 120, y1 - 60, x1 - 10, y1 - 70); g.moveTo(x1 - 10, y0 + 80); g.lineTo(x0 + 150, y0 + 95); g.stroke(); }
    if (b.hasAlley) {
      R(snowy ? '#c3ccd2' : '#77756f', x0, yc - ALLEY, w - (b.kind === 'shops' ? 30 : 0), ALLEY * 2);
      for (let k = 0; k < 90; k++) R(k % 3 ? '#0000000f' : '#ffffff12', x0 + Math.random() * (w - 40), yc - 35 + Math.random() * 62, 8 + Math.random() * 20, 5);
    }
  }
  for (const d of decor) {
    if (d.t === 'drive') R('#bdb8ac', d.x, d.y, d.w, d.h);
    if (d.t === 'pond') { g.fillStyle = '#c9b98f'; g.beginPath(); g.ellipse(d.x, d.y, d.rx + 9, d.ry + 9, 0, 0, 7); g.fill(); g.fillStyle = '#5d9bb0'; g.beginPath(); g.ellipse(d.x, d.y, d.rx, d.ry, 0, 0, 7); g.fill(); }
    if (d.t === 'pile') for (let k = 0; k < 90; k++) { const a = Math.random() * 7, r = Math.random() * d.r; g.fillStyle = pick(['#2f3133', '#4b4338', '#e6e1d3', '#5a7a68', '#a0543f', '#3c3e42']); g.beginPath(); g.arc(d.x + Math.cos(a) * r, d.y + Math.sin(a) * r, 4 + Math.random() * 6, 0, 7); g.fill(); }
  }
  // long early-morning shadows
  g.fillStyle = '#15203a40';
  for (const b of boxes) if (!b.ghost) { const s = b.z * .62; g.beginPath(); g.moveTo(b.x, b.y + b.h); g.lineTo(b.x + s, b.y + b.h + s); g.lineTo(b.x + b.w + s, b.y + b.h + s); g.lineTo(b.x + b.w + s, b.y + s); g.lineTo(b.x + b.w, b.y); g.lineTo(b.x + b.w, b.y + b.h); g.fill(); }
  for (const p of posts) { g.beginPath(); g.ellipse(p.x + 16, p.y + 16, p.crown, p.crown * .85, .7, 0, 7); g.fill(); }
}

// ---------- Sound (all synthesized) ----------
const A = { on: store.get('gm-mute') !== '1', ctx: null };
function audioStart() {
  if (A.ctx) { A.ctx.resume(); return; }
  const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
  const c = A.ctx = new C(); A.out = c.createGain(); A.out.gain.value = A.on ? .55 : 0; A.out.connect(c.destination);
  const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; A.noise = buf;
  const loop = (freq, type) => { const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = buf; s.loop = true; f.type = type; f.frequency.value = freq; g.gain.value = 0; s.connect(f).connect(g).connect(A.out); s.start(); return g; };
  A.rain = loop(2600, 'highpass'); A.whoosh = loop(700, 'bandpass'); A.crush = loop(240, 'lowpass');
  A.e1 = c.createOscillator(); A.e2 = c.createOscillator(); A.e1.type = 'sawtooth'; A.e2.type = 'square';
  A.ef = c.createBiquadFilter(); A.ef.type = 'lowpass'; A.ef.frequency.value = 220; A.eg = c.createGain(); A.eg.gain.value = 0;
  A.e1.connect(A.ef); A.e2.connect(A.ef); A.ef.connect(A.eg).connect(A.out); A.e1.start(); A.e2.start();
}
function tone(f, len, type = 'square', vol = .12, to) {
  if (!A.ctx) return; const c = A.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(vol, t); g.gain.setValueAtTime(vol, t + len * .7); g.gain.linearRampToValueAtTime(0, t + len); o.connect(g).connect(A.out); o.start(t); o.stop(t + len);
}
function burst(freq, len, vol, type = 'lowpass') {
  if (!A.ctx) return; const c = A.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = A.noise; f.type = type; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len); s.connect(f).connect(g).connect(A.out); s.start(t, Math.random()); s.stop(t + len);
}
const S = {
  can() { tone(320, .06, 'triangle', .25); burst(1800, .16, .22, 'bandpass'); setTimeout(() => tone(210, .1, 'triangle', .2), 70); },
  hit(v) { burst(500, .35, clamp(v / 200, .2, .8)); tone(90, .18, 'triangle', .4, 40); },
  good() { tone(523, .1, 'triangle', .2); setTimeout(() => tone(784, .18, 'triangle', .2), 100); },
  bad() { tone(196, .16, 'sawtooth', .12); setTimeout(() => tone(147, .26, 'sawtooth', .12), 150); },
  thunder() { burst(160, 2.2, 1); }, crack() { burst(1500, .25, .7); setTimeout(() => burst(300, .9, .9), 350); },
  horn() { for (const f of [185, 233, 277]) tone(f, .45, 'sawtooth', .1); },
  beep() { tone(1150, .3, 'square', .05); },
  gust() { burst(500, 2.4, .5, 'bandpass'); }, 
  tune() { [[0, 392], [.2, 294], [.32, 294], [.44, 330], [.64, 294], [1.04, 370], [1.24, 392]].forEach(([t, f]) => setTimeout(() => { for (const m of [1, 1.26]) tone(f * m, .16, 'sawtooth', .1); }, t * 1000)); },
  radio() { burst(2400, .09, .12, 'bandpass'); },
  turbo() { for (const [i, f] of [392, 523, 659, 784].entries()) setTimeout(() => tone(f, .14, 'square', .08), i * 90); },
};
function audioTick(p) {
  if (!A.ctx) return; const t = A.ctx.currentTime, set = (n, v) => n.setTargetAtTime(v, t, .06), run = p.mode === 'play';
  const v = Math.abs(p.f), gear = v < 60 ? v / 60 : v < 130 ? (v - 60) / 70 * .8 + .25 : (v - 130) / 120 * .7 + .35, f = 34 + gear * 42 + (p.throttle ? 6 : 0);
  set(A.e1.frequency, f); set(A.e2.frequency, f / 2); set(A.ef.frequency, 170 + gear * 260 + (p.throttle ? 120 : 0));
  set(A.eg.gain, run ? .2 + (p.throttle ? .09 : 0) : 0); set(A.rain.gain, run ? p.rain * .09 : 0); set(A.whoosh.gain, run && p.boosting ? .35 : 0); set(A.crush.gain, run && p.working ? .5 : 0);
}

// ---------- State ----------
const key = { left: 0, right: 0, up: 0, down: 0, horn: 0, turbo: 0 };
let G = null, mode = 'title', driver = store.get('gm-name') || '';
const cam = { x: 640, y: 1000, s: 1, shake: 0 };

function newGame() {
  solids.length = solids.filter(s => s.what !== 'fallen tree').length; // the fallen tree is always last
  for (const p of parked) p.dent = 0;
  const day = today();
  G = {
    day, shift: day.time + Math.min(3, week.n - 1) * 14, cap: 12 + 3 * lvl('hopper'), loadTime: T.loadTime * .7 ** lvl('lifter'), brake: T.brake * 1.25 ** lvl('brakes'), dry: 1 - .32 * lvl('tires'), bump: .6 ** lvl('bumper'), burn: 3.2 + 1.9 * lvl('tank'),
    snow: day.snow ? 1 : 0, gust: 0, gustAt: 9, gustDir: 1, rigHonks: 0, rigGlow: 0,
    t: 0, left: day.time + Math.min(3, week.n - 1) * 14, x: 640, y: 1075, a: 0, vx: 0, vy: 0, f: 0, steer: 0, throttle: 0,
    load: 0, dumped: 0, picked: 0, dumping: 0, boss: 45, turbo: false, tank: 0, boosting: false,
    damage: 0, tips: 0, complaints: 0, rain: 0, flash: 0, lawn: 0, lawnCool: 0, hitCool: 0, pedCool: 0, hornCool: 0, beep: 0, working: false,
    cans: spotsFor(day).map(i => canSpots[i]).map((c, i) => ({ ...c, state: 0, p: 0, a: 0, raccoon: i === 10, dx: 0, dy: 0 })),
    people: [], bubbles: [], bits: [], trees: [], robeAt: [4, 12, 18], kidAt: T.kidFirst, lady: null,
    cars: [[1, 0], [2, 0], [0, 2], [1, 2], [1, 1]].slice(0, day.cars).map(([i, j], k) => ({ b: blk(i, j), s: k * 517 + 200, x: 0, y: 0, a: null, v: 0, c: CARS[(k * 3 + 1) % 7], stuck: 0 })),
    said: {}, navT: 0, route: null, plan: null, brew: 0, coffee: null, poured: 0, coffeeAt: T.coffeeFirst,
  };
  G.lady = { type: 'lady', spot: 0, dir: 1, state: 'wait', x: 0, y: 0, wait: 0, stop: 0, phase: 0 }; placeLady();
  G.people.push(G.lady); radioQ.length = 0; radioT = 0; $('radio').classList.remove('on');
  Object.keys(key).forEach(k => key[k] = 0);
}
function placeLady() { const l = G.lady, c = CROSS[l.spot]; l.state = 'wait'; l.wait = 0; l.x = c.x - (c.v ? 84 * l.dir : 0); l.y = c.y - (c.v ? 0 : 84 * l.dir); l.face = c.v ? (l.dir > 0 ? 0 : Math.PI) : l.dir * Math.PI / 2; }

const radioQ = []; let radioT = 0;
function say(text, now) { if (now) { radioQ.length = 0; radioT = 0; } if (radioQ.length < 3) radioQ.push(text); }
function once(k, text) { if (!G.said[k]) { G.said[k] = 1; say(text); } }
function bubble(x, y, text, o = {}) { G.bubbles.push({ x, y, text, t: o.t || 2.6, max: o.t || 2.6, ...o }); }
function mood(n) {
  G.boss = clamp(G.boss + n, 0, 100);
  if (!G.turbo && G.boss >= T.turboUnlock) { G.turbo = true; G.tank = 1; S.turbo(); say(document.body.classList.contains('touch') ? "I like what I'm hearing. Turbo's on. Not in the alleys!" : "I like what I'm hearing. Turbo's on, hold Shift. Not in the alleys!", true); }
}
function complain(x, y, text, n) { bubble(x, y, text, { bad: 1 }); G.complaints++; mood(-n); S.bad(); }

const DIRS = () => { const c = Math.cos(G.a), s = Math.sin(G.a); return [[-28 * c, -28 * s], [0, 0], [28 * c, 28 * s]]; };
const RAD = 16.5;

// Pushes the truck out of whatever it touched, swings it, and returns how hard it hit.
function bump(ox, oy, nx, ny, pen) {
  G.x += nx * pen; G.y += ny * pen; G.a += (ox * ny - oy * nx) * pen / 1500;
  const vn = G.vx * nx + G.vy * ny; if (vn < 0) { G.vx -= nx * vn * 1.15; G.vy -= ny * vn * 1.15; }
  return Math.max(0, -vn);
}
function crash(v, what, car, x, y) {
  if (v < 38 || G.hitCool > 0) return;
  G.hitCool = .8; const cost = Math.max(5, Math.round(v * (what === 'car' ? .22 : .12) * G.bump / 5) * 5);
  G.damage += cost; cam.shake = Math.min(12, v / 14); S.hit(v);
  bubble(G.x, G.y - 40, '-$' + cost, { bad: 1, t: 1.4 });
  for (let k = 0; k < 8; k++) G.bits.push({ x, y, vx: Math.random() * 160 - 80, vy: Math.random() * 160 - 80, t: .6, c: pick(['#ddd', '#999', '#e0a321']) });
  if (what === 'car') { if (car) car.dent = 1; complain(x, y - 20, pick(['My car!', 'Hey! I just washed that!', 'You owe me a mirror!']), 6); }
  else mood(-Math.min(4, v / 45));
  if (G.damage > 80) once('dmg', "That truck's got to last us, you know.");
}

// ---------- Simulation ----------
function step(dt) {
  const g = G; g.t += dt; if (g.brew > 0) { const s = Math.min(dt, g.brew); g.brew -= s; g.shift += s; } g.left = Math.max(0, g.shift - g.t);
  for (const k of ['hitCool', 'pedCool', 'hornCool', 'lawnCool', 'flash']) g[k] = Math.max(0, g[k] - dt);

  // --- truck ---
  const c0 = Math.cos(g.a), s0 = Math.sin(g.a), full = g.load / G.cap;
  let f = g.vx * c0 + g.vy * s0, l = -g.vx * s0 + g.vy * c0;
  const slick = Math.max(g.rain * .45, g.snow * .58) * g.dry, wet = 1 - slick, lawn = onLawn(g.x, g.y);
  g.boosting = !!(key.turbo && g.turbo && g.tank > 0 && key.up && !lawn);
  if (g.boosting) g.tank = Math.max(0, g.tank - dt / g.burn);
  const top = lawn ? 75 : g.boosting ? T.turboSpeed : T.maxSpeed * (1 - full * .12);
  g.throttle = 0; g.braking = false;
  if (key.up) { if (f < -5) { f = Math.min(0, f + g.brake * wet * dt); g.braking = true; } else if (f < top) { f = Math.min(top, f + (g.boosting ? T.turboAccel : T.accel * (1 - full * .3)) * dt); g.throttle = 1; } }
  else if (key.down) { if (f > 5) { f = Math.max(0, f - g.brake * wet * (1 - full * .25) * dt); g.braking = true; } else { f = Math.max(-T.reverse, f - 95 * dt); g.throttle = 1; } }
  else { f -= f * T.drag * dt; f -= Math.sign(f) * Math.min(Math.abs(f), 32 * dt); }
  if (f > top) f -= Math.min(f - top, (lawn ? 260 : 130) * dt);
  l *= Math.exp(-(g.boosting ? 4 : 10) * (1 - slick * 1.27) * dt);
  const want = (key.right - key.left) * T.steerMax / (1 + Math.max(0, Math.abs(f) - 70) / 150);
  g.steer += clamp(want - g.steer, -2.8 * dt, 2.8 * dt);
  const da = f * Math.tan(g.steer) / T.wheelbase * dt * (1 - slick * .2);
  g.a += da; const c1 = Math.cos(g.a), s1 = Math.sin(g.a);
  g.vx = c1 * f - s1 * l; g.vy = s1 * f + c1 * l;
  g.x += g.vx * dt + (c1 - c0) * 22; g.y += g.vy * dt + (s1 - s0) * 22; // pivots near the rear axle
  g.f = f;

  // --- things that don't move ---
  for (const [ox, oy] of DIRS()) {
    for (const r of solids) {
      const px = g.x + ox, py = g.y + oy, qx = clamp(px, r.x, r.x + r.w), qy = clamp(py, r.y, r.y + r.h);
      let dx = px - qx, dy = py - qy, d = Math.hypot(dx, dy); if (d >= RAD) continue;
      if (d < .01) { const L = px - r.x, R = r.x + r.w - px, U = py - r.y, D = r.y + r.h - py, m = Math.min(L, R, U, D); dx = m === L ? -1 : m === R ? 1 : 0; dy = dx ? 0 : m === U ? -1 : 1; crash(bump(ox, oy, dx, dy, m + RAD), r.what, r.car, qx, qy); }
      else crash(bump(ox, oy, dx / d, dy / d, RAD - d), r.what, r.car, qx, qy);
    }
    for (const p of posts) { const dx = g.x + ox - p.x, dy = g.y + oy - p.y, d = Math.hypot(dx, dy), m = RAD + p.r; if (d < m && d > .01) crash(bump(ox, oy, dx / d, dy / d, m - d), 'tree', null, p.x, p.y); }
    const ex = g.x + ox, ey = g.y + oy, e = 30 + RAD;
    if (ex < e) crash(bump(ox, oy, 1, 0, e - ex), 'curb', null, ex, ey); if (ex > W - e) crash(bump(ox, oy, -1, 0, ex - W + e), 'curb', null, ex, ey);
    if (ey < e) crash(bump(ox, oy, 0, 1, e - ey), 'curb', null, ex, ey); if (ey > H - e) crash(bump(ox, oy, 0, -1, ey - H + e), 'curb', null, ex, ey);
  }
  const speed = Math.hypot(g.vx, g.vy);
  if (lawn && speed > 20) {
    g.lawn += dt; gx.fillStyle = '#5b4a2a30'; for (const s of [-13, 13]) gx.fillRect(g.x - c1 * 28 - s1 * s - 3, g.y - s1 * 28 + c1 * s - 3, 6, 6);
    if (g.lawn > .45 && g.lawnCool <= 0) { g.lawnCool = 7; complain(g.x, g.y - 50, pick(['Get off my lawn!', 'My begonias!', 'I just seeded that!']), 5); once('lawn', "Stay off the grass. My phone's ringing already."); }
  } else g.lawn = 0;

  if (g.x > 2230 && g.x < 2330 && Math.abs(g.y - 1075) < 40) once('dead', "Dead end back there. You'll have to back her out.");
  // --- backup beeper, horn ---
  if (f < -12) { g.beep -= dt; if (g.beep <= 0) { g.beep = .7; S.beep(); } } else g.beep = 0;
  if (key.horn && g.hornCool <= 0) { g.hornCool = 1; paint === 'gold' ? S.tune() : S.horn(); honk();
    if (!rigFound && dist(g.x, g.y, RIG.x, RIG.y) < 140) { g.rigGlow = ++g.rigHonks; if (g.rigHonks < 3) bubble(RIG.x, RIG.y - 22, ['*cough*', '*rrr-rrr-rrr*'][g.rigHonks - 1]); else return wakeRig(); }
  }

  // --- cans ---
  g.working = false;
  const ax = g.x - c1 * 40, ay = g.y - s1 * 40, seg = (x, y) => { const t = clamp(((x - ax) * c1 + (y - ay) * s1) / 80, 0, 1); return dist(x, y, ax + c1 * 80 * t, ay + s1 * 80 * t); };
  let near = null, nd = T.reach;
  for (const c of g.cans) {
    if (c.state) continue; const d = seg(c.x, c.y);
    if (d < 24 && speed > 12) { // clipped it
      const n = Math.max(d, 1), t = clamp(((c.x - ax) * c1 + (c.y - ay) * s1), 0, 80); c.dx = (c.x - ax - c1 * t) / n * speed * .9 + g.vx * .5; c.dy = (c.y - ay - s1 * t) / n * speed * .9 + g.vy * .5;
      if (!c.tipped) { c.tipped = true; c.a = Math.random() * 6; S.can(); complain(c.x, c.y - 20, 'Clang!', 3); g.complaints--; once('tip', 'You knocked one over. Takes twice as long to clean up.'); }
    }
    if (c.dx || c.dy) { const nx = c.x + c.dx * dt, ny = c.y + c.dy * dt; if (!solids.some(r => nx > r.x - 8 && nx < r.x + r.w + 8 && ny > r.y - 8 && ny < r.y + r.h + 8) && nx > 40 && nx < W - 40 && ny > 40 && ny < H - 40) { c.x = nx; c.y = ny; } else { c.dx *= -.3; c.dy *= -.3; } c.dx *= Math.exp(-4 * dt); c.dy *= Math.exp(-4 * dt); if (Math.abs(c.dx) + Math.abs(c.dy) < 3) c.dx = c.dy = 0; }
    if (d < nd) { nd = d; near = c; }
  }
  g.near = near;
  if (near && speed < T.stopSpeed) {
    if (g.load >= G.cap) once('full', "You're full! Follow the yellow arrow back to the yard and dump it.");
    else {
      near.p += dt / (g.loadTime * (near.tipped ? 2 : 1)); g.working = true;
      if (near.p >= 1) {
        near.state = 1; g.load++; g.picked++; S.can(); mood(2.6); g.tank = Math.min(1, g.tank + .25);
        for (let k = 0; k < 9; k++) G.bits.push({ x: near.x, y: near.y, vx: (g.x - c1 * 40 - near.x) * 2 + Math.random() * 60 - 30, vy: (g.y - s1 * 40 - near.y) * 2 + Math.random() * 60 - 30, t: .45, c: pick(['#e6e1d3', '#4b4338', '#2f3133', '#a0543f']) });
        if (near.raccoon) { g.people.push({ type: 'raccoon', x: near.x, y: near.y, t: 5, a: near.side > 0 ? 1.2 : -1.2, phase: 0 }); bubble(near.x, near.y - 20, 'Raccoon!'); once('coon', "Raccoon? That's Gary. He's on every route."); }
        if (g.robeAt.includes(g.picked)) { g.robeAt = g.robeAt.filter(n => n !== g.picked); robeGuy(near); }
        const togo = g.cans.length - g.picked;
        if (!togo) say("That's the last can! Bring it home and dump it.", true);
        else if (g.load === G.cap) once('full', "You're full! Follow the yellow arrow back to the yard and dump it.");
        else if (g.picked === 1) say(`See? Easy. Now do that ${togo} more times.`);
      }
    }
  }
  // --- the yard ---
  if (g.load && g.x > YARD.x && g.x < YARD.x + YARD.w && g.y > YARD.y && g.y < YARD.y + YARD.h && speed < T.stopSpeed) {
    g.dumping += dt; g.working = true; if (Math.random() < .5) g.bits.push({ x: g.x - c1 * 46, y: g.y - s1 * 46, vx: -c1 * 60 + Math.random() * 50 - 25, vy: -s1 * 60 + Math.random() * 50 - 25, t: .7, c: pick(['#e6e1d3', '#4b4338', '#2f3133', '#a0543f']) });
    if (g.dumping > T.dumpTime * (.4 + .6 * g.load / G.cap)) { bubble(g.x, g.y - 40, g.load + ' cans dumped'); g.dumped += g.load; g.load = 0; g.dumping = 0; g.tank = 1; S.good(); mood(8); if (g.dumped < g.cans.length) { if (!rigFound && !g.said.rig) once('rig', "See that old rig by the south fence? Nobody's got the heart to scrap her. Give her a honk if you're feeling sentimental."); else say(pick(['Good load. Back out there.', "She's empty. Go get the rest."])); } }
  } else g.dumping = 0;

  weather(dt); people(dt, speed); traffic(dt); coffee();
  g.navT -= dt; if (g.navT <= 0) { g.navT = .12; g.route = guide(); }

  for (const b of g.bubbles) b.t -= dt; g.bubbles = g.bubbles.filter(b => b.t > 0);
  for (const b of g.bits) { b.t -= dt; b.x += b.vx * dt; b.y += b.vy * dt; } g.bits = g.bits.filter(b => b.t > 0);
  if (g.left < 60) once('min', 'One minute left on your shift!');
  if (g.left < 60 && g.load && g.left < 25) once('dumplast', "Get back and dump! What's in the hopper only counts half.");
  if (g.dumped >= g.cans.length || g.left <= 0) finish();
}

function weather(dt) {
  const g = G, d = g.day;
  if (d.rain && g.t > d.rain) { once('rain', "Here comes the rain. Brakes'll be mush, give yourself room."); g.rain = Math.min(1, g.rain + dt / 6); }
  if (d.trees && g.trees.length < d.trees.length && g.t > d.trees[g.trees.length]) dropTree();
  for (const t of g.trees) t.fall = Math.min(1, t.fall + dt * 1.6);
  if (g.rain > .8 && Math.random() < dt / 22) { g.flash = .3; setTimeout(S.thunder, 700); }
  if (d.wind) { // gusts roll the loose cans east or west
    if (g.gust > 0) {
      g.gust -= dt;
      for (const c of g.cans) if (!c.state && !c.p && c !== g.near) { c.dx = lerp(c.dx, g.gustDir * (55 + (c.x * 7 % 40)), dt * 3); c.a += c.dx * dt * .1; }
    } else if (g.t > g.gustAt) { g.gust = 2.1; g.gustAt = g.t + 13 + Math.random() * 6; g.gustDir = Math.random() < .5 ? 1 : -1; S.gust(); once('wind', 'There go the cans! Keep an eye on the map.'); }
  }
}
function coffee() { // one hot cup at a time, in a driving lane somewhere nearby
  const g = G, c = g.coffee;
  if (!c) {
    if (g.poured >= T.coffees || g.t < g.coffeeAt) return;
    const spots = []; for (let n = 0; n < 3; n++) for (let k = 0; k < 4; k++) for (const o of [150, 230, 420, 500]) for (const s of [-26, 26]) { spots.push({ x: SX[n] + o, y: SY[k] + s, name: HN[k] }); if (o < 500) spots.push({ x: SX[k] + s, y: SY[n] + o, name: VN[k] }); }
    const ok = spots.filter(p => { const d = dist(p.x, p.y, g.x, g.y); return d > 320 && d < 1000 && !g.trees.some(t => dist(t.x, t.y, p.x, p.y) < 200) && !CROSS.some(q => dist(q.x, q.y, p.x, p.y) < 70); });
    if (ok.length) { g.coffee = pick(ok); g.poured++; once('coffee', `Somebody left a hot coffee on ${g.coffee.name}. Run it over and I'll stop the clock for ten seconds.`); }
  } else if (g.trees.some(t => dist(t.x, t.y, c.x, c.y) < 130)) { g.coffee = null; g.poured--; } // a tree landed on it; pour another
  else if (truckGap(c.x, c.y) < 32) { g.coffee = null; g.brew += T.coffeeStop; g.coffeeAt = g.t + T.coffeeGap; S.good(); burst(3200, .5, .15, 'highpass'); bubble(g.x, g.y - 44, 'Coffee break! Clock stopped', { t: 2.6 }); for (let k = 0; k < 12; k++) g.bits.push({ x: c.x, y: c.y, vx: Math.random() * 200 - 100, vy: Math.random() * 200 - 100, t: .6, c: pick(['#5a3a22', '#f3f0e6', '#7a5232']) }); }
}
function dropTree() {
  // Drop it on the street the driver is most likely to want next, but never on top of them.
  const g = G; let best = null, bd = 1e9; const gx0 = g.load > 5 ? 900 : g.x, gy0 = g.load > 5 ? 1075 : g.y;
  const consider = (x, y, v, name) => { if (dist(x, y, g.x, g.y) < 430 || g.trees.some(t => dist(t.x, t.y, x, y) < 900)) return; const d = dist(x, y, gx0, gy0) + dist(x, y, g.x, g.y) * .5; if (d < bd) { bd = d; best = { x, y, v, name }; } };
  for (let n = 0; n < 3; n++) for (let k = 1; k < 3; k++) { consider(SX[n] + 560, SY[k], 0, HN[k]); consider(SX[k], SY[n] + (n === 1 ? 480 : 470), 1, VN[k]); }
  if (!best) return;
  const L = 93, t = { ...best, fall: 0 }; t.r = t.v ? { x: t.x - L, y: t.y - 13, w: L * 2, h: 26 } : { x: t.x - 13, y: t.y - L, w: 26, h: L * 2 };
  g.trees = [...g.trees, t]; solids.push({ ...t.r, what: 'fallen tree' }); g.flash = .5; S.thunder(); S.crack(); say(`Tree down on ${t.name}! You'll have to go around.`, true);
}

function robeGuy(c) {
  const a = Math.random() * 6.28, y = c.alley ? c.y + c.side * 14 : c.y - c.side * 40;
  G.people.push({ type: 'robe', x: c.x + Math.cos(a) * 20, y, t: 15, phase: 0, face: 0 }); bubble(c.x, y - 24, 'WAIT! One more bag!', { t: 3 }); once('robe', "Hold up, somebody's chasing you. Stop and take the bag.");
}
function honk() {
  for (const c of G.cars) if (c.v < 5 && !c.back && dist(c.x, c.y, G.x, G.y) < 150) { c.back = 1.8; bubble(c.x, c.y - 22, pick(['Okay, okay!', 'Fine, backing up!'])); }
  for (const p of G.people) { const d = dist(p.x, p.y, G.x, G.y); if (d > 300) continue;
    if (p.type === 'lady' && p.state === 'cross') { p.stop = 2.5; p.rude = true; complain(p.x, p.y - 26, pick(['Well! I never!', "Don't you honk at me!", 'I know your mother!']), 6); }
    if (p.type === 'kid' && !p.done) { p.stop = 1.6; bubble(p.x, p.y - 22, 'Whoa!'); }
    if (p.type === 'raccoon') p.t = Math.min(p.t, 3);
  }
}
const truckGap = (x, y) => { let m = 1e9; for (const [ox, oy] of DIRS()) m = Math.min(m, dist(x, y, G.x + ox, G.y + oy)); return m; };

function people(dt, speed) {
  const g = G, d0 = dist(g.lady.x, g.lady.y, g.x, g.y), l = g.lady, spot = CROSS[l.spot];
  l.stop = Math.max(0, l.stop - dt);
  if (l.state === 'wait') {
    const toward = (l.x - g.x) * g.vx + (l.y - g.y) * g.vy > 0;
    if (d0 < 340 && d0 > 130 && toward && speed > 30) { l.state = 'cross'; l.wait = 0; l.rude = false; bubble(l.x, l.y - 26, pick(['Yoo-hoo! Coming through!', 'My turn, dear!', 'Hold your horses!'])); once('lady', "That's Mrs. Kowalski. You wait for her. Everybody waits for her."); }
  } else if (l.state === 'cross') {
    if (!l.stop && truckGap(l.x, l.y) > 30) { const v = 27 * dt * l.dir; if (spot.v) l.x += v; else l.y += v; l.phase += dt * 5; }
    if (d0 < 260 && speed < 14) l.wait += dt;
    if (!l.stop && truckGap(l.x, l.y) <= 30) { l.huff = (l.huff || 0) + dt; if (l.huff > 1.5) { l.huff = -4; bubble(l.x, l.y - 26, "You're parked on my crosswalk!"); } }
    const went = spot.v ? (l.x - spot.x) * l.dir : (l.y - spot.y) * l.dir;
    if (went > 84) {
      l.state = 'done';
      if (l.wait > 1 && !l.rude) { g.tips += 20; mood(12); S.good(); bubble(l.x, l.y - 26, pick(['Such a gentleman! Have a cookie.', 'Bless you, dear. Cookies!', 'You remind me of my Walter.']), { t: 3.5 }); bubble(g.x, g.y - 44, '+$20 tip', { t: 2 }); say(`Mrs. Kowalski just called. Says ${driver || 'our driver'}'s a sweetheart.`); }
    }
  } else if (d0 > 800) { l.spot = (l.spot + 1) % CROSS.length; if (dist(CROSS[l.spot].x, CROSS[l.spot].y, g.x, g.y) < 600) l.spot = (l.spot + 1) % CROSS.length; l.dir = Math.random() < .5 ? 1 : -1; placeLady(); }

  // a ball, and then the kid
  if (g.t > g.kidAt && speed > 95 && Math.max(Math.abs(Math.cos(g.a)), Math.abs(Math.sin(g.a))) > .97) {
    const h = Math.abs(Math.cos(g.a)) > .7, sgn = Math.sign(h ? Math.cos(g.a) : Math.sin(g.a)), line = h ? SY.find(y => Math.abs(y - g.y) < 60) : SX.find(x => Math.abs(x - g.x) < 60);
    const ahead = (h ? g.x : g.y) + sgn * (250 + speed * .55), clear = (h ? SX : SY).every(v => Math.abs(v - ahead) > 150) && ahead > 100 && ahead < (h ? W : H) - 100;
    if (line && clear) {
      g.kidAt = g.t + T.kidEvery; const s = line === 100 ? -1 : line === (h ? 2050 : 2500) ? 1 : Math.random() < .5 ? 1 : -1; // always comes from a house, not the map edge
      const mk = (type, off) => ({ type, h, s, phase: 0, stop: 0, x: h ? ahead : line - s * off, y: h ? line - s * off : ahead, start: h ? line : line, face: h ? s * Math.PI / 2 : (s > 0 ? 0 : Math.PI) });
      g.people.push({ ...mk('ball', 74), v: 105 }, { ...mk('kid', 122), v: 62 }); bubble(h ? ahead : line - s * 100, h ? line - s * 100 : ahead, 'My ball!'); once('kid', 'Ball in the street means a kid in the street.');
    }
  }
  for (const p of g.people) {
    if (p.type === 'ball') { p.v = Math.max(16, p.v - 24 * dt); const trav = (p.h ? p.y : p.x) - p.start; if (trav * p.s < 46) p[p.h ? 'y' : 'x'] += p.s * p.v * dt; p.phase += dt * p.v * .1; }
    if (p.type === 'kid') {
      p.stop = Math.max(0, p.stop - dt); const trav = ((p.h ? p.y : p.x) - p.start) * p.s;
      if (truckGap(p.x, p.y) < 150 && speed < 14) p.waited = true;
      if (!p.done && !p.stop && truckGap(p.x, p.y) > 32) { p[p.h ? 'y' : 'x'] += p.s * p.v * dt; p.phase += dt * 12; if (trav > 44 && !p.got) { p.got = true; g.people.forEach(b => { if (b.type === 'ball') b.t = -1; }); bubble(p.x, p.y - 22, p.waited || truckGap(p.x, p.y) < 200 ? 'Thanks, mister!' : 'Got it!'); if (speed < 14 && truckGap(p.x, p.y) < 260) { mood(5); S.good(); } } if (trav > 100) p.done = p.t = -1; }
    }
    if (p.type === 'robe') {
      p.t -= dt; const d = dist(p.x, p.y, g.x, g.y); p.face = Math.atan2(g.y - p.y, g.x - p.x); p.phase += dt * 12;
      if (d > 42) { p.x += Math.cos(p.face) * 78 * dt; p.y += Math.sin(p.face) * 78 * dt; }
      if (d < 62 && speed < T.stopSpeed) { p.t = -1; g.tips += 10; mood(8); S.can(); S.good(); bubble(g.x, g.y - 44, 'Thanks, pal! +$10', { t: 2.4 }); }
      else if (p.t <= 0) { bubble(p.x, p.y - 22, 'Aw, nuts!', { bad: 1 }); mood(-3); }
    }
    if (p.type === 'raccoon') { p.t -= dt; p.x += Math.cos(p.a) * 95 * dt; p.y += Math.sin(p.a) * 95 * dt; p.phase += dt * 14; }
    // Nobody gets hurt in this town: they jump back, and you hear about it.
    if ((p.type === 'lady' && p.state === 'cross') || p.type === 'kid') for (const [ox, oy] of DIRS()) {
      const dx = p.x - g.x - ox, dy = p.y - g.y - oy, d = Math.hypot(dx, dy) || 1; if (d > 27) continue;
      p.x += dx / d * (30 - d); p.y += dy / d * (30 - d);
      if (speed > 22 && g.pedCool <= 0) { g.pedCool = 3; g.vx = g.vy = 0; cam.shake = 6; p.stop = 2; p.rude = true; if (p.type === 'lady') { complain(p.x, p.y - 26, '*whacks truck with purse*', 16); say('Did you just bump MRS. KOWALSKI? She has my home number!', true); } else { complain(p.x, p.y - 22, 'Hey! Watch it!', 14); say('Slow DOWN around the kids!', true); } }
    }
  }
  g.people = g.people.filter(p => p.type === 'lady' || !(p.t <= 0));
}

function carPos(c) { // clockwise around a block, in the right-hand lane
  const o = 48, w = c.b.x1 - c.b.x0 + o * 2, h = c.b.y1 - c.b.y0 + o * 2, x = c.b.x0 - o, y = c.b.y0 - o; let s = c.s % (2 * (w + h));
  if (s < w) return [x + s, y, 0]; s -= w; if (s < h) return [x + w, y + s, Math.PI / 2]; s -= h; if (s < w) return [x + w - s, y + h, Math.PI]; return [x, y + h - (s - w), -Math.PI / 2];
}
function traffic(dt) {
  const g = G;
  for (const c of g.cars) {
    const [x, y, a] = carPos(c); c.x = x; c.y = y; if (c.a === null) c.a = a; c.a += angDiff(a, c.a) * Math.min(1, dt * 7);
    const cx = Math.cos(a), cy = Math.sin(a); let blocked = truckGap(x + cx * 48, y + cy * 48) < 38 || truckGap(x + cx * 24, y + cy * 24) < 36;
    for (const p of g.people) if (p.type !== 'robe' && dist(p.x, p.y, x + cx * 55, y + cy * 55) < 48) blocked = true;
    for (const t of g.trees) { const px = x + cx * 50, py = y + cy * 50; if (dist(clamp(px, t.r.x, t.r.x + t.r.w), clamp(py, t.r.y, t.r.y + t.r.h), px, py) < 32) { blocked = true; if (dist(x, y, g.x, g.y) > 900) { c.s += 260; c.a = null; } } }
    c.back = Math.max(0, (c.back || 0) - dt);
    c.v = c.back > 0 ? (truckGap(x - cx * 45, y - cy * 45) < 38 ? 0 : -65) : blocked ? Math.max(0, c.v - 260 * dt) : Math.min(80, c.v + 70 * dt); c.s += c.v * dt; if (c.s < 0) c.s += 2 * (c.b.x1 - c.b.x0 + c.b.y1 - c.b.y0 + 192);
    if (blocked && dist(x, y, g.x, g.y) < 130) { c.stuck += dt; if (c.stuck > 4) { c.stuck = -3; c.back = 1.8; tone(420, .3, 'square', .06); bubble(x, y - 22, pick(['Move it!', 'Some of us have jobs!', 'Beep beep!']), { bad: 1 }); } } else c.stuck = 0;
    for (const [ox, oy] of DIRS()) for (const k of [-13, 13]) { const px = x + cx * k, py = y + cy * k, dx = g.x + ox - px, dy = g.y + oy - py, d = Math.hypot(dx, dy); if (d < RAD + 11 && d > .01) { crash(bump(ox, oy, dx / d, dy / d, RAD + 11 - d), 'car', null, px, py); c.v = 0; } }
  }
}

// ---------- Dispatch directions: shortest way by street and alley ----------
function graph(trees) {
  const nodes = [], segs = [], at = new Map(), node = (x, y) => { const k = x + ',' + y; if (!at.has(k)) { at.set(k, nodes.length); nodes.push({ x, y }); } return at.get(k); };
  const seg = (x0, y0, x1, y1) => {
    for (const t of trees) { // cut the street on both sides of the trunk
      if (t.v && x0 === x1 && x0 === t.x && t.y > y0 && t.y < y1) { segs.push([node(x0, y0), node(x0, t.y - 75)], [node(x0, t.y + 75), node(x1, y1)]); return; }
      if (!t.v && y0 === y1 && y0 === t.y && t.x > x0 && t.x < x1) { segs.push([node(x0, y0), node(t.x - 75, y0)], [node(t.x + 75, y0), node(x1, y1)]); return; }
    }
    segs.push([node(x0, y0), node(x1, y1)]);
  };
  for (const x of SX) for (let n = 0; n < 3; n++) { const m = SY[n] + 325; seg(x, SY[n], x, m); seg(x, m, x, SY[n + 1]); }
  for (const y of SY) for (let n = 0; n < 3; n++) seg(SX[n], y, SX[n + 1], y);
  for (const b of blocks) if (b.hasAlley || b.kind === 'yard') seg(SX[b.i], b.yc, b.kind === 'shops' ? b.x1 - 85 : SX[b.i + 1], b.yc);
  return { nodes, segs };
}
// In somebody's yard, or on the sidewalk beside it, the alley is on the other side of a fence.
const offAlley = (x, y) => blocks.find(b => x > b.x0 - 55 && x < b.x1 + 55 && y > b.y0 && y < b.y1 && Math.abs(y - b.yc) > ALLEY + 8 && b.kind !== 'yard');
function project(gr, x, y, truck) {
  let best = null, bd = 1e9;
  const yard = truck && offAlley(x, y);
  gr.segs.forEach(([a, b], i) => { const A = gr.nodes[a], B = gr.nodes[b]; if (yard && A.y === yard.yc && B.y === yard.yc) return; const qx = clamp(x, Math.min(A.x, B.x), Math.max(A.x, B.x)), qy = clamp(y, Math.min(A.y, B.y), Math.max(A.y, B.y)), d = dist(x, y, qx, qy); if (d < bd) { bd = d; best = { x: qx, y: qy, i }; } });
  return best;
}
let gCache = null, gTree;
// Works out the best route from here. guide() below decides when a new one is needed.
function plan() {
  const g = G; if (!gCache || gTree !== g.trees) { gCache = graph(g.trees); gTree = g.trees; }
  const gr = gCache, N = gr.nodes, open = g.cans.filter(c => !c.state), yard = !!g.load && (g.load >= G.cap || !open.length);
  const goals = yard ? [{ x: YARD.x + YARD.w / 2, y: YARD.y + YARD.h / 2 }] : open; if (!goals.length) return null;
  const st = project(gr, g.x, g.y, true), c = Math.cos(g.a), s = Math.sin(g.a), behind = (x, y) => (x - g.x) * c + (y - g.y) * s < -30 ? 450 : 0; // turning a truck around costs time
  const D = N.map(() => 1e9), prev = N.map(() => -1), done = new Set();
  const deadEnd = n => gr.segs.filter(q => q.includes(n)).length < 2; // no use driving on to a wall or a trunk to turn around
  for (const n of gr.segs[st.i]) if (!deadEnd(n)) D[n] = dist(st.x, st.y, N[n].x, N[n].y) + behind(N[n].x, N[n].y);
  for (;;) { let u = -1; D.forEach((d, i) => { if (!done.has(i) && d < 1e9 && (u < 0 || d < D[u])) u = i; }); if (u < 0) break; done.add(u); for (const [a, b] of gr.segs) { const v = a === u ? b : b === u ? a : -1; if (v < 0) continue; const d = D[u] + dist(N[u].x, N[u].y, N[v].x, N[v].y); if (d < D[v]) { D[v] = d; prev[v] = u; } } }
  let best = null;
  for (const t of goals) {
    const e = project(gr, t.x, t.y); let d = 1e9, via = -1;
    if (e.i === st.i) d = dist(st.x, st.y, e.x, e.y) + behind(e.x, e.y);
    for (const n of gr.segs[e.i]) { const q = D[n] + dist(N[n].x, N[n].y, e.x, e.y); if (q < d) { d = q; via = n; } }
    if (!best || d < best.d) best = { d, via, e, t };
  }
  const path = [best.e]; for (let n = best.via; n >= 0; n = prev[n]) path.unshift(N[n]); path.unshift(st);
  const way = path.filter((p, i) => !i || dist(p.x, p.y, path[i - 1].x, path[i - 1].y) > 1); if (way.length < 2) way.push({ ...way[0] });
  return { way, at: 0, goal: best.t, gx: best.t.x, gy: best.t.y, yard, trees: g.trees, off: Math.max(125, dist(st.x, st.y, g.x, g.y) + 75) };
}
// Sticks with one route, like a good GPS, until the job is done or the driver has clearly gone another way.
function guide() {
  const g = G, yard = !!g.load && (g.load >= g.cap || g.cans.every(c => c.state)); let r = g.plan;
  const along = () => { // nearest point on the route, close to where we were a moment ago
    const lot = offAlley(g.x, g.y); let s0 = 0, best = null; r.way.forEach((b, i) => { if (!i) return; const a = r.way[i - 1], L = dist(a.x, a.y, b.x, b.y) || 1, t = clamp(((g.x - a.x) * (b.x - a.x) + (g.y - a.y) * (b.y - a.y)) / L, 0, L); const s1 = s0 + t; if (s1 > r.at - 70 && s1 < r.at + 260 && !(lot && a.y === lot.yc && b.y === lot.yc)) { const x = lerp(a.x, b.x, t / L), y = lerp(a.y, b.y, t / L), d = dist(x, y, g.x, g.y); if (!best || d < best.d - .5) best = { d, s: s1, x, y, i }; } s0 += L; });
    return best;
  };
  let p = null;
  const stale = !r || r.yard !== yard || r.trees !== g.trees || (!yard && (r.goal.state || dist(r.goal.x, r.goal.y, r.gx, r.gy) > 80));
  if (!stale) { p = along(); const e = r.way[r.way.length - 1], q = r.way[r.way.length - 2], L = dist(q.x, q.y, e.x, e.y) || 1, past = ((g.x - e.x) * (e.x - q.x) + (g.y - e.y) * (e.y - q.y)) / L; if (!p || p.d > r.off || (L > 1 && p.i === r.way.length - 1 && past > 125)) p = null; }
  if (!p) { r = g.plan = plan(); if (!r) return null; p = along() || { d: dist(r.way[0].x, r.way[0].y, g.x, g.y), s: 0, ...r.way[0], i: 1 }; r.at = 0; }
  if (p.d < 60) r.off = 125; r.at = Math.max(r.at, p.s);
  const path = [{ x: p.x, y: p.y }, ...r.way.slice(p.i)], end = path[path.length - 1], c = Math.cos(g.a), s = Math.sin(g.a);
  let aim = r.goal, left = 150, d = 0, turn = null, head = null;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], L = dist(a.x, a.y, b.x, b.y); if (L < 1) continue; const h = Math.atan2(b.y - a.y, b.x - a.x);
    if (head === null) head = h; else if (!turn && Math.abs(angDiff(h, head)) > .5) { const v = Math.abs(Math.sin(h)) > .7, st = v ? VN[SX.findIndex(q => Math.abs(q - a.x) < 5)] : HN[SY.findIndex(q => Math.abs(q - a.y) < 5)]; turn = { d, h, to: st ? 'on ' + st : r.yard && i === path.length - 1 ? 'into the yard' : 'into the alley' }; }
    if (left !== null) { if (left < L) { aim = { x: lerp(a.x, b.x, left / L), y: lerp(a.y, b.y, left / L) }; left = null; } else left -= L; } d += L;
  }
  if (head === null) head = Math.atan2(r.goal.y - g.y, r.goal.x - g.x);
  const around = d > 90 && Math.cos(head - g.a) < -.6 && !(turn && turn.d < 100); // the route is behind the truck
  return { aim, path, goal: r.goal, stopAt: end, d, yard: r.yard, turn, head, around, inAlley: blocks.some(b => b.hasAlley && g.x > b.x0 && g.x < b.x1 && Math.abs(g.y - b.yc) < ALLEY + 8), lost: p.d > 100 };
}
// ---------- End of shift ----------
function finish() {
  const g = G; mode = 'over'; const all = g.dumped >= g.cans.length, n = g.cans.length;
  const eff = (g.dumped + g.load * .5) / n, early = all ? Math.floor(g.left) : 0;
  const pts = eff * 62 + g.boss * .28 + Math.min(10, early / 4) - Math.min(28, g.complaints + g.damage / 25), grade = pts >= 92 ? 'A+' : pts >= 82 ? 'A' : pts >= 68 ? 'B' : pts >= 52 || all ? 'C' : pts >= 34 ? 'D' : 'F';
  const cansPay = Math.round((g.dumped + g.load * .5) * 12), pay = cansPay + g.tips + early * 2 - g.damage;
  const who = driver || 'Driver';
  const quote = { 'A+': `${who}, I've been doing this thirty years. That was beautiful.`, A: `Now that's a route. Coffee's on me, ${who}.`, B: 'Solid work. Couple of phone calls, nothing I can\'t handle.', C: 'You got through it. Half the job is not hitting things.', D: 'I had people calling all morning. Get some sleep.', F: 'Thought it was easy, huh?' }[grade];
  week.day++; week.bank += Math.max(0, pay); week.log.push({ grade, pay, cans: g.dumped, of: n, complaints: g.complaints }); saveWeek();
  const best = +store.get('gm-best') || 0, rec = pay > best; if (rec) store.set('gm-best', pay);
  $('stamp').textContent = grade; $('rHead').textContent = `${g.day.name}: ${all ? 'route complete' : "shift's over"}`; $('rQuote').textContent = `“${quote}” Sal`;
  $('rTable').innerHTML = [[`Cans dumped, ${g.dumped} of ${n}` + (g.load ? ` (${g.load} still in the truck)` : ''), cansPay], ['Tips', g.tips], [`Done early, ${early} seconds`, early * 2], ['Damage', -g.damage]].map(([a, b]) => `<tr><td>${a}</td><td>${money(b)}</td></tr>`).join('') + `<tr><td>Phone complaints</td><td>${g.complaints}</td></tr><tr class="total"><td>${rec ? 'Pay, a new best' : 'Pay'}</td><td>${money(pay)}</td></tr>`;
  $('bNext').textContent = week.day >= DAYS.length ? 'See your week' : 'Take it to the garage'; $('bAgain').textContent = `Redo ${g.day.name} instead`;
  setTimeout(() => { $('results').hidden = false; $('hud').hidden = true; }, 900); grade[0] < 'C' ? S.turbo() : S.bad();
}
const SCREENS = ['title', 'results', 'paused', 'garage', 'weekEnd', 'egg'];
function show(id) { for (const k of SCREENS) $(k).hidden = k !== id; $('hud').hidden = id !== null; }
function garage() {
  mode = 'menu'; show('garage'); const d = today();
  $('gBank').textContent = money(week.bank);
  $('gItems').replaceChildren(...SHOP.map(it => {
    const have = lvl(it.id), max = have >= it.cost.length, li = document.createElement('li'), info = document.createElement('div'), b = document.createElement('button');
    info.innerHTML = `<b>${it.name}</b><span>${it.what}</span>`;
    b.type = 'button'; b.className = 'buy'; b.textContent = max ? 'Maxed out' : (have ? 'Again ' : '') + money(it.cost[have]); b.disabled = max || week.bank < it.cost[have];
    b.setAttribute('aria-label', max ? `${it.name}, maxed out` : `Buy ${it.name} for ${money(it.cost[have])}`);
    b.onclick = () => { if (lvl(it.id) !== have || week.bank < it.cost[have]) return; week.bank -= it.cost[have]; week.up[it.id] = have + 1; saveWeek(); S.good(); garage(); };
    li.append(info, b); return li;
  }));
  $('gPaint').hidden = !rigFound; $('bPaint').textContent = paint === 'gold' ? 'Drive the green truck' : 'Drive the old rig';
  $('gDay').textContent = `${d.name}: ${d.forecast}`; $('gNote').textContent = d.note; $('bGo').textContent = `Punch in for ${d.name}`;
}
function weekEnd() {
  mode = 'menu'; show('weekEnd'); const val = { 'A+': 5, A: 4, B: 3, C: 2, D: 1, F: 0 }, avg = week.log.reduce((a, l) => a + val[l.grade], 0) / Math.max(1, week.log.length), who = driver || 'Driver';
  const [head, quote] = avg >= 4 ? ['Garbage Man of the Year', `They ought to name a street after you, ${who}.`] : avg >= 3 ? ['Garbage Man of the Week', `Your picture's going up by the coffee machine, ${who}.`] : avg >= 2 ? ['A week of honest work', "Not everybody makes it to Friday. You did."] : ['You survived', "Still think it's easy?"];
  $('wHead').textContent = head; $('wQuote').textContent = `“${quote}” Sal`;
  $('wTable').innerHTML = week.log.map((l, i) => `<tr><td>${DAYS[i].name}</td><td>${l.cans} of ${l.of}</td><td class="g">${l.grade}</td><td>${money(l.pay)}</td></tr>`).join('') + `<tr class="total"><td>Week ${week.n}</td><td></td><td></td><td>${money(week.log.reduce((a, l) => a + l.pay, 0))}</td></tr>`;
}
function wakeRig() {
  mode = 'egg'; rigFound = true; store.set('gm-rig', '1'); store.set('gm-paint', 'gold'); Object.keys(key).forEach(k => key[k] = 0); S.tune(); mood(15);
  bubble(RIG.x, RIG.y - 22, 'VROOM!'); render(0);
  setTimeout(() => { paint = 'gold'; G.rigGlow = 0; show('egg'); }, 1500);
}
const money = n => (n < 0 ? '-$' : '$') + Math.abs(n);

// ---------- Drawing ----------
const cv = $('view'), cx = cv.getContext('2d'); let VW = 0, VH = 0, DPR = 1;
function resize() { DPR = Math.min(2, devicePixelRatio || 1); VW = innerWidth; VH = innerHeight; cv.width = VW * DPR; cv.height = VH * DPR; cam.s = Math.max(VW / 1250, VH / 860); }
const K = .0021, P = (x, y, z) => { const s = 1 + z * K; return [cam.x + (x - cam.x) * s, cam.y + (y - cam.y) * s]; };
function poly(c, pts) { cx.fillStyle = c; cx.beginPath(); pts.forEach((p, i) => i ? cx.lineTo(p[0], p[1]) : cx.moveTo(p[0], p[1])); cx.closePath(); cx.fill(); }
function shade(hex, k) { const n = parseInt(hex.slice(1), 16), f = v => clamp(Math.round(v * k), 0, 255); return `rgb(${f(n >> 16)},${f(n >> 8 & 255)},${f(n & 255)})`; }
const shadeC = new Map(), sh = (h, k) => { const q = h + k; let v = shadeC.get(q); if (!v) shadeC.set(q, v = shade(h, k)); return v; };

function drawBox(b) {
  const top = b.shop || b.roof ? (snowy ? '#dfe7ed' : b.flat || b.roof) : b.flat;
  const x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h, z = b.z, base = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], up = base.map(p => P(p[0], p[1], z)), sides = [.62, .8, .92, 1];
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; poly(sh(b.wall, [.72, .62, .78, 1][i]), [base[i], base[j], up[j], up[i]]); }
  if (b.shop) { // windows on the two long faces
    for (const [i, j, k] of [[0, 1, .3], [3, 2, .3]]) for (let n = 0; n < 4; n++) { const u0 = (n + .2) / 4, u1 = (n + .8) / 4, q = (u, v) => { const p = [lerp(base[i][0], base[j][0], u), lerp(base[i][1], base[j][1], u)], r = P(p[0], p[1], z); return [lerp(p[0], r[0], v), lerp(p[1], r[1], v)]; }; poly('#2c3b45', [q(u0, k), q(u1, k), q(u1, .75), q(u0, .75)]); }
  }
  if (b.flat) { poly(top, up); if (b.shop) { cx.strokeStyle = sh(top, 1.25); cx.lineWidth = 4; cx.stroke(); const [ux, uy] = P(b.x + b.w * .7, b.y + b.h * .4, z + 6); cx.fillStyle = sh(b.flat, .7); cx.fillRect(ux - 13, uy - 11, 28, 24); cx.fillStyle = '#d5d7d6'; cx.fillRect(ux - 15, uy - 14, 27, 22); } return; }
  const e = 5, E = [P(x0 - e, y0 - e, z), P(x1 + e, y0 - e, z), P(x1 + e, y1 + e, z), P(x0 - e, y1 + e, z)], rz = z + 20, mx = (x0 + x1) / 2, my = (y0 + y1) / 2, c = top;
  if (b.gable === 'x') { const i = b.w * .16, a = P(x0 + i, my, rz), d = P(x1 - i, my, rz); poly(sh(c, 1.12), [E[0], E[1], d, a]); poly(sh(c, .82), [E[3], E[2], d, a]); poly(sh(c, 1.02), [E[0], a, E[3]]); poly(sh(c, .72), [E[1], d, E[2]]); }
  else { const i = b.h * .1, a = P(mx, y0 + i, rz), d = P(mx, y1 - i, rz); poly(sh(c, 1.12), [E[0], a, d, E[3]]); poly(sh(c, .76), [E[1], a, d, E[2]]); poly(sh(c, 1), [E[0], a, E[1]]); poly(sh(c, .86), [E[3], d, E[2]]); }
  if (b.w > 80) { const [qx, qy] = P(x0 + b.w * .72, y0 + b.h * .3, rz + 5); cx.fillStyle = '#00000030'; cx.fillRect(qx - 4, qy - 3, 14, 14); cx.fillStyle = '#8f4a38'; cx.fillRect(qx - 7, qy - 7, 13, 13); cx.fillStyle = '#2b2523'; cx.fillRect(qx - 4, qy - 4, 7, 7); }
}
function drawTree(p) {
  const [tx, ty] = P(p.x, p.y, 20); cx.strokeStyle = '#5b4632'; cx.lineWidth = 8; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(p.x, p.y); cx.lineTo(tx, ty); cx.stroke();
  const cols = p.tint < .3 ? ['#7c6a2c', '#a58a35', '#c8a743'] : p.tint < .65 ? ['#35603a', '#477a47', '#5d9354'] : ['#3f6a34', '#588840', '#76a350'], sway = G ? Math.sin(G.t * 2.2 + p.x) * (G.rain * 3.4 + .7) : 0;
  [[26, 1, 0], [40, .76, -.12], [52, .46, -.2]].forEach(([z, k, o], i) => { const [x, y] = P(p.x + p.crown * o + sway * i * .5, p.y + p.crown * o, z), r = p.crown * k; cx.fillStyle = snowy && i ? ['', '#c9d6dd', '#eff4f7'][i] : cols[i]; cx.beginPath(); for (let n = 0; n < 7; n++) { const a = n / 7 * 6.283 + p.x; cx.moveTo(x + Math.cos(a) * r * .55 + r * .5, y + Math.sin(a) * r * .55); cx.arc(x + Math.cos(a) * r * .55, y + Math.sin(a) * r * .55, r * .5, 0, 6.3); } cx.fill(); });
}
const rr = (x, y, w, h, r) => { cx.beginPath(); cx.roundRect ? cx.roundRect(x, y, w, h, r) : cx.rect(x, y, w, h); };
function drawCar(x, y, a, c, moving, dent) {
  cx.save(); cx.translate(x, y); cx.fillStyle = '#0d152840'; cx.save(); cx.translate(5, 6); cx.rotate(a); rr(-25, -11, 50, 22, 7); cx.fill(); cx.restore();
  cx.rotate(a); cx.fillStyle = '#1b1c1e'; for (const [wx, wy] of [[-17, -12], [10, -12], [-17, 8], [10, 8]]) cx.fillRect(wx, wy, 9, 4);
  cx.fillStyle = c; rr(-25, -11, 50, 22, 6); cx.fill(); cx.fillStyle = '#22303a'; rr(-15, -9, 28, 18, 4); cx.fill(); cx.fillStyle = sh(c, 1.15); rr(-10, -8.5, 16, 17, 3); cx.fill();
  cx.fillStyle = '#fff3c4'; cx.fillRect(22, -9, 3, 5); cx.fillRect(22, 4, 3, 5); cx.fillStyle = '#b3251e'; cx.fillRect(-25, -9, 3, 5); cx.fillRect(-25, 4, 3, 5);
  if (dent) { cx.strokeStyle = '#1b1c1e'; cx.lineWidth = 1.5; cx.beginPath(); cx.moveTo(12, -10); cx.lineTo(16, -4); cx.lineTo(13, 0); cx.lineTo(19, 6); cx.moveTo(16, -4); cx.lineTo(21, -3); cx.stroke(); }
  cx.restore();
}
const PAINT = { green: ['#1f5a38', '#2f8a55', '#3ea368', '#22683f', '#f3f0e6'], gold: ['#7a5310', '#d39a1e', '#f0c04a', '#9a6c12', '#fff6da'], rust: ['#4d4038', '#7d6a58', '#927c66', '#5a4a3d', '#b5a893'] };
const nameOn = skin => skin === 'gold' ? 'Randy' : driver || 'SANITATION'; // the gold rig is Randy's, whoever is driving
function drawTruck(g, skin = paint, label = nameOn(skin)) {
  const [cHop, cBody, cTop, cLine, cCab] = PAINT[skin];
  cx.save(); cx.translate(g.x, g.y); cx.fillStyle = '#0d152850'; cx.save(); cx.translate(11, 13); cx.rotate(g.a); rr(-45, -17, 90, 34, 5); cx.fill(); cx.restore();
  cx.rotate(g.a); const jig = g.working ? Math.sin(g.t * 60) * .7 : 0; cx.translate(0, jig);
  cx.fillStyle = '#161718'; for (const s of [-1, 1]) { cx.fillRect(-32, s * 16 - 3, 13, 6); cx.fillRect(-17, s * 16 - 3, 13, 6); cx.save(); cx.translate(30, s * 15); cx.rotate(g.steer); cx.fillRect(-7, -3.5, 14, 7); cx.restore(); }
  cx.fillStyle = '#2b2d2e'; cx.fillRect(-46, -14, 88, 28);
  // hopper
  cx.fillStyle = cHop; rr(-47, -16, 18, 32, 3); cx.fill(); cx.fillStyle = '#17191a'; cx.fillRect(-44, -12, 11, 24);
  if (g.load) { const cs = ['#e6e1d3', '#4b4338', '#7d8b63', '#a0543f', '#3a3c40']; for (let k = 0; k < g.load * 1.6; k++) { cx.fillStyle = cs[k % 5]; cx.beginPath(); cx.arc(-43 + (k * 5) % 10, -10 + (k * 7.3) % 20, 2.8, 0, 7); cx.fill(); } }
  // body
  cx.fillStyle = cBody; rr(-30, -17, 50, 34, 3); cx.fill(); cx.fillStyle = cTop; rr(-28, -13, 46, 20, 2); cx.fill();
  cx.strokeStyle = cLine; cx.lineWidth = 1.5; for (const x of [-18, -6, 6]) { cx.beginPath(); cx.moveTo(x, -16); cx.lineTo(x, 16); cx.stroke(); }
  cx.fillStyle = '#fff'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; const nm = label.toUpperCase(); let fs = 15; cx.font = `700 ${fs}px "Avenir Next Condensed","Arial Narrow",sans-serif`; const tw = cx.measureText(nm).width; if (tw > 44) { fs = Math.max(6, fs * 44 / tw); cx.font = `700 ${fs}px "Avenir Next Condensed","Arial Narrow",sans-serif`; }
  const flip = Math.cos(g.a) < -.01; cx.save(); cx.translate(-5, 0); if (flip) cx.rotate(Math.PI); cx.fillText(nm, 0, 1); cx.restore();
  // cab
  cx.fillStyle = cCab; rr(22, -15, 23, 30, 5); cx.fill(); cx.fillStyle = '#24343f'; rr(36, -13, 6, 26, 2); cx.fill(); cx.fillStyle = '#dcd8cb'; rr(24, -12, 10, 24, 2); cx.fill();
  cx.fillStyle = cCab; cx.fillRect(37, -19, 3, 4); cx.fillRect(37, 15, 3, 4);
  cx.fillStyle = (g.t * 3 % 1) < .5 ? '#ffb13d' : '#c26a10'; cx.fillRect(26, -8, 4, 16);
  cx.fillStyle = g.braking ? '#ff3b2f' : '#8d1f18'; cx.fillRect(-48, -15, 3, 6); cx.fillRect(-48, 9, 3, 6); if (g.f < -8) { cx.fillStyle = '#fff'; cx.fillRect(-48, -8, 3, 4); cx.fillRect(-48, 4, 3, 4); }
  if (g.boosting) for (const s of [-1, 1]) { const L = 18 + Math.random() * 16; cx.fillStyle = '#ff9a2e'; cx.beginPath(); cx.moveTo(-48, s * 11 - 4); cx.lineTo(-48 - L, s * 11); cx.lineTo(-48, s * 11 + 4); cx.fill(); cx.fillStyle = '#ffe9a8'; cx.beginPath(); cx.moveTo(-48, s * 11 - 2); cx.lineTo(-48 - L * .5, s * 11); cx.lineTo(-48, s * 11 + 2); cx.fill(); }
  cx.restore();
}
const rigSkin = () => paint === 'gold' ? 'green' : rigFound && mode !== 'egg' ? 'gold' : 'rust'; // which truck is parked in the yard
function drawPerson(p) {
  cx.save(); cx.translate(p.x, p.y);
  if (p.type === 'ball') { cx.fillStyle = '#0003'; cx.beginPath(); cx.arc(3, 4, 7, 0, 7); cx.fill(); cx.fillStyle = '#e23b2e'; cx.beginPath(); cx.arc(0, 0, 7, 0, 7); cx.fill(); cx.strokeStyle = '#fff'; cx.lineWidth = 2.5; cx.rotate(p.phase); cx.beginPath(); cx.moveTo(-7, 0); cx.lineTo(7, 0); cx.stroke(); cx.restore(); return; }
  if (p.type === 'raccoon') { cx.rotate(p.a); cx.fillStyle = '#6f7074'; cx.beginPath(); cx.ellipse(0, 0, 9, 5.5, 0, 0, 7); cx.fill(); cx.beginPath(); cx.arc(10, 0, 5, 0, 7); cx.fill(); cx.fillStyle = '#1d1d1f'; cx.fillRect(10, -4, 3, 8); for (let k = 0; k < 4; k++) { cx.fillStyle = k % 2 ? '#6f7074' : '#232326'; cx.fillRect(-13 - k * 3, -2 + Math.sin(p.phase + k) * 1.5, 3.2, 4.5); } cx.restore(); return; }
  const L = p.type === 'lady', kid = p.type === 'kid', w = Math.sin(p.phase) * 4, k = kid ? 1.05 : 1.35;
  cx.fillStyle = '#0003'; cx.beginPath(); cx.ellipse(6, 8, 11 * k, 7 * k, .7, 0, 7); cx.fill(); cx.rotate(p.face || 0); cx.scale(k, k);
  cx.fillStyle = '#3a3532'; cx.beginPath(); cx.ellipse(w, -3.5, 4, 2.3, 0, 0, 7); cx.ellipse(-w, 3.5, 4, 2.3, 0, 0, 7); cx.fill();
  cx.fillStyle = L ? '#8c5a9e' : kid ? '#3476b8' : '#c7dbe8'; cx.beginPath(); cx.ellipse(0, 0, 6, 9, 0, 0, 7); cx.fill();
  cx.fillStyle = '#e9b98f'; cx.beginPath(); cx.arc(7, -7, 2.5, 0, 7); cx.arc(7, 7, 2.5, 0, 7); cx.fill();
  if (L) { cx.strokeStyle = '#d5d8da'; cx.lineWidth = 1.8; cx.beginPath(); cx.moveTo(6, -8); cx.lineTo(13, -8); cx.lineTo(13, 8); cx.lineTo(6, 8); cx.stroke(); cx.fillStyle = '#a3283a'; cx.fillRect(-3, 8, 6, 5); }
  if (p.type === 'robe') { cx.fillStyle = '#26282b'; cx.beginPath(); cx.arc(12, 0, 6.5, 0, 7); cx.fill(); }
  cx.fillStyle = L ? '#e6e3e6' : kid ? '#7b4a26' : '#e9b98f'; cx.beginPath(); cx.arc(0, 0, 5, 0, 7); cx.fill(); if (L) { cx.beginPath(); cx.arc(-4, 0, 3, 0, 7); cx.fill(); } if (kid) { cx.fillStyle = '#e8b53a'; cx.beginPath(); cx.arc(0, 0, 4.2, 0, 7); cx.fill(); cx.fillRect(3, -3, 4, 6); }
  cx.restore();
}
function drawCan(c, g) {
  if (g.snow && !c.tipped) { const d = dist(c.x, c.y, g.x, g.y); if (d > 330) return; if (d > 210) { cx.fillStyle = '#fff'; cx.beginPath(); cx.arc(c.x, c.y, 13, 0, 7); cx.fill(); cx.fillStyle = '#b9c8d1'; cx.beginPath(); cx.arc(c.x + 3, c.y + 3, 5, 0, 7); cx.fill(); return; } }
  const near = g.near === c, pulse = 1 + Math.sin(g.t * 5 + c.x) * .12;
  cx.strokeStyle = near ? '#ffd34d' : '#ffffffb0'; cx.lineWidth = near ? 3.5 : 2; cx.beginPath(); cx.arc(c.x, c.y, 17 * pulse, 0, 7); cx.stroke();
  cx.save(); cx.translate(c.x, c.y); cx.fillStyle = '#0004'; cx.beginPath(); cx.ellipse(5, 6, 10, 9, 0, 0, 7); cx.fill();
  if (c.tipped) { cx.rotate(c.a); for (let k = 0; k < 7; k++) { cx.fillStyle = ['#e6e1d3', '#4b4338', '#a0543f'][k % 3]; cx.beginPath(); cx.arc(13 + (k * 5) % 9, -8 + (k * 7) % 17, 3, 0, 7); cx.fill(); } cx.fillStyle = '#5b6468'; cx.fillRect(-10, -7, 20, 14); cx.fillStyle = '#879196'; cx.fillRect(-10, -4, 20, 4); }
  else { cx.fillStyle = '#4c5559'; cx.beginPath(); cx.arc(0, 0, 10, 0, 7); cx.fill(); cx.fillStyle = '#99a4a9'; cx.beginPath(); cx.arc(-1, -1, 8, 0, 7); cx.fill(); cx.strokeStyle = '#5b6468'; cx.lineWidth = 2.5; cx.beginPath(); cx.moveTo(-5, -1); cx.lineTo(3, -1); cx.stroke(); }
  cx.restore();
  if (c.p > 0) { cx.strokeStyle = '#8fe06a'; cx.lineWidth = 5; cx.beginPath(); cx.arc(c.x, c.y, 21, -1.57, -1.57 + 6.283 * c.p); cx.stroke(); }
}
function drawCoffee(c, g) {
  const r = 24 + Math.sin(g.t * 5) * 2; cx.save(); cx.translate(c.x, c.y); cx.fillStyle = '#ffc62e55'; cx.beginPath(); cx.arc(0, 0, r, 0, 7); cx.fill(); cx.strokeStyle = '#ffc62e'; cx.lineWidth = 3; cx.stroke();
  cx.fillStyle = '#0004'; cx.beginPath(); cx.arc(5, 6, 14, 0, 7); cx.fill(); cx.fillStyle = '#f3f0e6'; cx.beginPath(); cx.arc(0, 0, 14, 0, 7); cx.fill(); cx.fillStyle = '#5a3a22'; cx.beginPath(); cx.arc(0, 0, 11, 0, 7); cx.fill(); cx.fillStyle = '#8a5d3a'; cx.beginPath(); cx.arc(-3, -3, 4, 0, 7); cx.fill();
  cx.strokeStyle = '#ffffffb0'; cx.lineWidth = 2.5; cx.lineCap = 'round'; cx.beginPath(); for (const o of [-6, 0, 6]) { const w = Math.sin(g.t * 4 + o) * 3; cx.moveTo(o, -14); cx.quadraticCurveTo(o + w, -21, o - w, -28); } cx.stroke(); cx.restore();
}
function drawFallen(t) {
  cx.save(); cx.translate(t.x, t.y); if (t.v) cx.rotate(-Math.PI / 2); const L = 190 * (t.fall * t.fall); cx.translate(0, 95);
  cx.fillStyle = '#6d5a3c'; cx.beginPath(); cx.arc(0, 0, 15, 0, 7); cx.fill();
  cx.fillStyle = '#0d152845'; cx.fillRect(2, -L + 8, 16, L); cx.fillStyle = '#6b5038'; cx.beginPath(); cx.moveTo(-10, 0); cx.lineTo(-6, -L); cx.lineTo(6, -L); cx.lineTo(10, 0); cx.fill(); cx.fillStyle = '#866648'; cx.fillRect(-6, -L, 4, L);
  const cs = ['#35603a', '#477a47', '#5d9354']; for (let k = 0; k < 20; k++) { const u = .42 + (k % 10) / 17; cx.fillStyle = cs[k % 3]; cx.beginPath(); cx.arc(Math.sin(k * 2.4) * 25 * t.fall, -L * u, 17 - (k % 4) * 2, 0, 7); cx.fill(); }
  cx.restore();
}
function drawBubble(b) {
  const up = (b.max - b.t) * 7, al = Math.min(1, b.t * 3); cx.globalAlpha = al; const fs = Math.max(17, 17 / cam.s); cx.font = `700 ${fs}px "Avenir Next Condensed","Arial Narrow",sans-serif`; const w = cx.measureText(b.text).width + 18, h = fs + 12, x = b.x, y = b.y - 16 - up;
  cx.fillStyle = b.bad ? '#8e2c21' : '#fffdf4'; rr(x - w / 2, y - h, w, h, 8); cx.fill(); cx.beginPath(); cx.moveTo(x - 6, y - 1); cx.lineTo(x + 6, y - 1); cx.lineTo(x, y + 8); cx.fill(); cx.fillStyle = b.bad ? '#fff' : '#23251f'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(b.text, x, y - h / 2 + 1); cx.globalAlpha = 1;
}

function draw(dt) {
  const g = G, lead = mode === 'title' ? 0 : .42;
  const tx = g.x + clamp(g.vx * lead, -120, 120), ty = g.y + clamp(g.vy * lead, -95, 95), e = 1 - Math.exp(-4.5 * dt);
  if (mode === 'title') { cam.t = (cam.t || 0) + dt * .05; cam.x = 1300 + Math.cos(cam.t) * 720; cam.y = 1075 + Math.sin(cam.t) * 560; } else { cam.x = lerp(cam.x, tx, e); cam.y = lerp(cam.y, ty, e); }
  cam.shake = Math.max(0, cam.shake - dt * 26); const calm = matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 1, sx = (Math.random() - .5) * cam.shake * calm, sy = (Math.random() - .5) * cam.shake * calm;
  const s = cam.s * DPR, hw = VW / cam.s / 2, hh = VH / cam.s / 2;
  cx.setTransform(1, 0, 0, 1, 0, 0); cx.fillStyle = snowy ? '#eef2f5' : '#6f9a56'; cx.fillRect(0, 0, cv.width, cv.height);
  cx.setTransform(s, 0, 0, s, cv.width / 2 - (cam.x + sx) * s, cv.height / 2 - (cam.y + sy) * s);
  const ax = Math.max(0, cam.x - hw - 10), ay = Math.max(0, cam.y - hh - 10), bx = Math.min(W, cam.x + hw + 10), by = Math.min(H, cam.y + hh + 10);
  cx.drawImage(ground, ax * GS, ay * GS, (bx - ax) * GS, (by - ay) * GS, ax, ay, bx - ax, by - ay);
  const vis = (x, y, m) => Math.abs(x - cam.x) < hw + m && Math.abs(y - cam.y) < hh + m;

  for (const p of parked) if (vis(p.x, p.y, 40)) drawCar(p.x, p.y, p.a, p.c, 0, p.dent);
  for (const c of g.cars) if (c.a !== null && vis(c.x, c.y, 40)) drawCar(c.x, c.y, c.a, c.c, 1);
  for (const c of g.cans) if (!c.state && vis(c.x, c.y, 40)) drawCan(c, g);
  if (g.coffee && vis(g.coffee.x, g.coffee.y, 40)) drawCoffee(g.coffee, g);
  if (vis(RIG.x, RIG.y, 80)) { // she sits by the south fence until somebody asks nicely; then the two trucks trade places
    if (g.rigGlow > 0) { cx.fillStyle = `rgba(255,225,130,${.2 + g.rigGlow * .12})`; cx.beginPath(); cx.moveTo(RIG.x - 44, RIG.y - 8); cx.lineTo(RIG.x - 230, RIG.y - 60); cx.lineTo(RIG.x - 230, RIG.y + 60); cx.lineTo(RIG.x - 44, RIG.y + 8); cx.fill(); }
    drawTruck({ x: RIG.x, y: RIG.y, a: Math.PI, t: .3, steer: 0, load: 0, f: 0 }, rigSkin(), rigSkin() === 'gold' ? nameOn('gold') : '');
  }
  if (mode !== 'title') drawTruck(g);
  for (const p of g.people) if (vis(p.x, p.y, 40)) drawPerson(p);
  for (const b of g.bits) { cx.globalAlpha = Math.min(1, b.t * 4); cx.fillStyle = b.c; cx.fillRect(b.x - 3, b.y - 3, 6, 6); } cx.globalAlpha = 1;
  const items = [];
  for (const b of boxes) { const x = b.x + b.w / 2, y = b.y + b.h / 2; if (vis(x, y, Math.max(b.w, b.h) / 2 + 40)) { const qx = clamp(cam.x, b.x, b.x + b.w), qy = clamp(cam.y, b.y, b.y + b.h); items.push([dist(qx, qy, cam.x, cam.y), b, 0]); } }
  for (const p of posts) if (vis(p.x, p.y, 60)) items.push([dist(p.x, p.y, cam.x, cam.y), p, 1]);
  items.sort((a, b) => b[0] - a[0]); for (const [, o, t] of items) t ? drawTree(o) : drawBox(o);
  for (const t of g.trees) if (vis(t.x, t.y, 130)) drawFallen(t);

  // light and weather, in screen space
  cx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const dawn = clamp(1 - g.t / 70, 0, 1) * .1; if (dawn) { cx.fillStyle = `rgba(255,170,80,${dawn})`; cx.fillRect(0, 0, VW, VH); }
  if (g.rain > 0) {
    cx.fillStyle = `rgba(22,36,62,${g.rain * .4})`; cx.fillRect(0, 0, VW, VH);
    const px = VW / 2 + (g.x - cam.x) * cam.s, py = VH / 2 + (g.y - cam.y) * cam.s; // headlights
    if (mode !== 'title') { cx.save(); cx.globalCompositeOperation = 'lighter'; cx.translate(px, py); cx.rotate(g.a); cx.scale(cam.s, cam.s); const gr = cx.createRadialGradient(44, 0, 5, 44, 0, 260); gr.addColorStop(0, `rgba(255,232,170,${.42 * g.rain})`); gr.addColorStop(1, 'rgba(255,232,170,0)'); cx.fillStyle = gr; for (const q of [-10, 10]) { cx.beginPath(); cx.moveTo(44, q); cx.lineTo(300, q * 2 - 75); cx.lineTo(300, q * 2 + 75); cx.fill(); } cx.restore(); }
    cx.strokeStyle = `rgba(205,222,240,${.42 * g.rain})`; cx.lineWidth = 1.3; cx.beginPath(); for (let k = 0; k < 150 * g.rain; k++) { const x = Math.random() * (VW + 60), y = Math.random() * VH; cx.moveTo(x, y); cx.lineTo(x - 7, y + 24); } cx.stroke();
  }
  if (g.snow && mode !== 'title') {
    cx.fillStyle = 'rgba(70,100,140,.13)'; cx.fillRect(0, 0, VW, VH); cx.fillStyle = '#fffffff0'; cx.beginPath();
    for (let k = 0; k < 130; k++) { const sp = 45 + k % 7 * 14, x = ((k * 97.3 + Math.sin(g.t + k) * 18 - cam.x * cam.s * .5) % VW + VW) % VW, y = ((k * 61.7 + g.t * sp - cam.y * cam.s * .5) % VH + VH) % VH, q = 1.2 + k % 4 * .7; cx.moveTo(x + q, y); cx.arc(x, y, q, 0, 7); } cx.fill();
  }
  if (g.gust > 0) drawGust(g, g.gustDir);
  if (g.flash > 0 && calm) { cx.fillStyle = `rgba(240,245,255,${g.flash * .7})`; cx.fillRect(0, 0, VW, VH); }
  cx.setTransform(s, 0, 0, s, cv.width / 2 - cam.x * s, cv.height / 2 - cam.y * s);
  if (mode === 'play') {
    if (g.route) for (const q of trail(g.route)) { cx.save(); cx.translate(q.x, q.y); cx.rotate(q.a); cx.globalAlpha = q.k * .8; cx.strokeStyle = g.route.yard ? '#ffc62e' : '#fff'; cx.lineWidth = 5; cx.lineCap = cx.lineJoin = 'round'; cx.beginPath(); cx.moveTo(-6, -10); cx.lineTo(5, 0); cx.lineTo(-6, 10); cx.stroke(); cx.restore(); }
    const t = target(); if (t) { const a = Math.atan2(t.y - g.y, t.x - g.x), d = dist(t.x, t.y, g.x, g.y); if (d > 120) { const R = 84 + Math.sin(g.t * 6) * 4; cx.save(); cx.translate(g.x + Math.cos(a) * R, g.y + Math.sin(a) * R); cx.rotate(a); cx.fillStyle = t.yard ? '#ffc62e' : '#fff'; cx.strokeStyle = '#1d2320'; cx.lineWidth = 2.5; cx.beginPath(); cx.moveTo(19, 0); cx.lineTo(-9, -13); cx.lineTo(-3, 0); cx.lineTo(-9, 13); cx.closePath(); cx.stroke(); cx.fill(); cx.restore(); } }
  }
  for (const b of g.bubbles) drawBubble(b);
}
function drawGust(g, dir) { // streaks and leaves, in screen space
  const al = Math.min(1, g.gust, (2.1 - g.gust) * 3); cx.strokeStyle = `rgba(255,255,255,${.5 * al})`; cx.lineWidth = 2; cx.beginPath(); for (let k = 0; k < 26; k++) { const L = 90 + k % 5 * 40, x = ((k * 173 + g.t * 900 * dir) % (VW + 300) + VW + 300) % (VW + 300) - 150, y = (k * 0.61803 % 1) * VH; cx.moveTo(x, y); cx.quadraticCurveTo(x + L / 2, y - 9, x + L, y + 3); } cx.stroke();
    for (let k = 0; k < 14; k++) { cx.fillStyle = ['#c8a743', '#a5583f', '#f2efe4'][k % 3]; const x = ((k * 211 + g.t * 520 * dir) % VW + VW) % VW, y = (k * .38197 % 1) * VH + Math.sin(g.t * 6 + k) * 22; cx.save(); cx.translate(x, y); cx.rotate(g.t * 9 + k); cx.fillRect(-5, -3, 10, 6); cx.restore(); }
}
// Chevrons on the road along the route, in the right-hand lane.
function trail(r) {
  const out = [], P2 = r.path; let s0 = 0; const total = r.d;
  for (let i = 1; i < P2.length && s0 < 620; i++) {
    const a = P2[i - 1], b = P2[i], L = dist(a.x, a.y, b.x, b.y); if (L < 1) continue; const h = Math.atan2(b.y - a.y, b.x - a.x), c = Math.cos(h), s = Math.sin(h), last = i === P2.length - 1;
    const off = Math.abs(s) < .5 && SY.every(y => Math.abs(y - a.y) > 5) ? 0 : 26; // alleys have one lane
    for (let q = 46 - ((total - s0) % 46 ? 46 - (total - s0) % 46 : 0); q < L; q += 46) { const w = s0 + q; if (w < 70 || w > 620 || (i > 1 && q < 30) || (!last && L - q < 30)) continue; out.push({ x: a.x + c * q - s * off, y: a.y + s * q + c * off, a: h, k: Math.min(1, (620 - w) / 200) }); }
    s0 += L;
  }
  return out;
}
function target() { const r = G.route; return r && { ...r.aim, yard: r.yard }; }

const mp = $('map').getContext('2d');
function drawMap() {
  const g = G; mp.setTransform(.1, 0, 0, .1, 0, 0); mp.fillStyle = '#0c3324'; mp.fillRect(0, 0, W, H); mp.fillStyle = '#5b8f77'; for (const x of SX) mp.fillRect(x - 40, 60, 80, H - 120); for (const y of SY) mp.fillRect(60, y - 40, W - 120, 80);
  for (const b of blocks) if (b.hasAlley) mp.fillRect(b.x0, b.yc - 18, b.x1 - b.x0 - (b.kind === 'shops' ? 40 : 0), 36); mp.fillStyle = '#ffc62e'; mp.fillRect(YARD.x - 40, YARD.y - 10, 250, 150); mp.fillStyle = '#5b8f77'; mp.fillRect(YARD.x + 210, 1045, 260, 60); mp.fillRect(170, 1045, 170, 60);
  mp.fillStyle = '#fff'; for (const c of g.cans) if (!c.state) { mp.beginPath(); mp.arc(c.x, c.y, 38, 0, 7); mp.fill(); }
  for (const { x, y } of g.trees) { mp.strokeStyle = '#ff6a55'; mp.lineWidth = 32; mp.beginPath(); mp.moveTo(x - 60, y - 60); mp.lineTo(x + 60, y + 60); mp.moveTo(x + 60, y - 60); mp.lineTo(x - 60, y + 60); mp.stroke(); }
  if (g.coffee) { mp.fillStyle = '#8a5230'; mp.strokeStyle = '#ffd9a0'; mp.lineWidth = 24; mp.beginPath(); mp.arc(g.coffee.x, g.coffee.y, 50, 0, 7); mp.fill(); mp.stroke(); }
  mp.save(); mp.translate(g.x, g.y); mp.rotate(g.a); mp.fillStyle = '#ff9a2e'; mp.strokeStyle = '#000'; mp.lineWidth = 18; mp.beginPath(); mp.moveTo(100, 0); mp.lineTo(-70, -68); mp.lineTo(-70, 68); mp.closePath(); mp.stroke(); mp.fill(); mp.restore();
}
const txt = (id, v) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
function hud(dt) {
  const g = G, s = Math.ceil(g.left); txt('clock', Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')); $('clock').classList.toggle('low', s <= 30); $('clock').classList.toggle('stopped', g.brew > 0); $('brew').style.width = clamp(g.brew / T.coffeeStop, 0, 1) * 100 + '%';
  txt('cans', `${g.picked} / ${g.cans.length}`); txt('hopper', `${g.load} / ${G.cap}`); txt('damage', '$' + g.damage); $('hopperBar').style.width = g.load / G.cap * 100 + '%'; $('hopperBar').classList.toggle('full', g.load >= G.cap);
  $('bossBar').style.width = g.boss + '%'; txt('mood', g.boss >= T.turboUnlock ? 'Thrilled' : g.boss >= 55 ? 'Happy' : g.boss >= 35 ? 'OK' : g.boss >= 15 ? 'Grumpy' : 'Furious'); $('mouth').setAttribute('d', `M13 30 Q20 ${23.5 + g.boss * .13} 27 30`);
  $('turboGauge').hidden = !g.turbo; $('tTurbo').hidden = !g.turbo; $('turboBar').style.width = g.tank * 100 + '%'; $('tTurbo').style.opacity = .4 + g.tank * .6;
  radioT -= dt; if (radioT <= 0) { if (radioQ.length) { $('radioText').textContent = radioQ.shift(); $('radio').classList.add('on'); radioT = 4.4; S.radio(); } else $('radio').classList.remove('on'); }
  drawMap();
}

// ---------- Input ----------
const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', Space: 'horn', ShiftLeft: 'turbo', ShiftRight: 'turbo' };
addEventListener('keydown', e => { if (mode !== 'play' && mode !== 'pause') return; if (e.code === 'KeyP' || e.code === 'Escape') { if (!e.repeat) pause(mode === 'play'); return; } if (mode === 'pause' || e.metaKey || e.ctrlKey) return; if (e.code === 'KeyM') return mute(); if (e.code === 'KeyV') { if (!e.repeat) swapSeat(); return; } const k = KEYS[e.code]; if (k) { key[k] = 1; e.preventDefault(); } });
addEventListener('keyup', e => { const k = KEYS[e.code]; if (k) key[k] = 0; });
addEventListener('blur', () => { Object.keys(key).forEach(k => key[k] = 0); });
for (const b of document.querySelectorAll('#touch button')) {
  const set = v => e => { e.preventDefault(); key[b.dataset.k] = v; b.classList.toggle('down', !!v); if (v) try { b.setPointerCapture(e.pointerId); } catch { /* synthetic */ } };
  b.addEventListener('pointerdown', set(1)); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, set(0));
}
addEventListener('contextmenu', e => { if (mode === 'play') e.preventDefault(); });
document.addEventListener('touchmove', e => { if (mode === 'play') e.preventDefault(); }, { passive: false });
if (matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 1) document.body.classList.add('touch');
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') pause(true); });
function pause(on) { if (on && mode === 'play') { mode = 'pause'; $('paused').hidden = false; Object.keys(key).forEach(k => key[k] = 0); } else if (!on && mode === 'pause') { mode = 'play'; $('paused').hidden = true; last = 0; } }
function mute() { A.on = !A.on; store.set('gm-mute', A.on ? '0' : '1'); if (A.ctx) A.out.gain.value = A.on ? .55 : 0; $('bMute').textContent = A.on ? 'Sound on' : 'Sound off'; }
$('bMute').textContent = A.on ? 'Sound on' : 'Sound off';
$('bPause').onclick = e => { e.currentTarget.blur(); pause(true); }; $('bResume').onclick = () => pause(false); $('bMute').onclick = e => { e.currentTarget.blur(); mute(); };
function start() {
  audioStart(); if (document.activeElement) document.activeElement.blur(); weekBefore = JSON.stringify(week); newGame(); snowy = !!G.day.snow; paintGround(); mode = 'play'; cam.x = G.x; cam.y = G.y; last = 0; show(null);
  say(`Morning, ${driver || 'rookie'}. ${G.cans.length} cans. ${G.day.hello}`);
}
function titleCard() {
  const going = week.day > 0 || week.n > 1; $('bNew').hidden = !going;
  $('bStart').textContent = week.day >= DAYS.length ? 'See your week' : going ? `Back to work: ${today().name}` : 'Punch in for Monday';
  if (store.get('gm-best')) $('best').textContent = 'Best day so far: ' + money(+store.get('gm-best'));
}
$('startForm').addEventListener('submit', e => { e.preventDefault(); driver = $('name').value.trim(); store.set('gm-name', driver); audioStart(); week.day >= DAYS.length ? weekEnd() : week.day > 0 || week.n > 1 ? garage() : start(); });
let sure = 0;
$('bNew').onclick = () => { if (!sure) { sure = 1; $('bNew').textContent = 'Sure? This clears your pay and upgrades'; setTimeout(() => { sure = 0; $('bNew').textContent = 'Start over from Monday'; }, 4000); return; } week = freshWeek(); saveWeek(); titleCard(); };
$('bNext').onclick = () => week.day >= DAYS.length ? weekEnd() : garage();
$('bAgain').onclick = () => { week = JSON.parse(weekBefore); saveWeek(); start(); };
$('bGo').onclick = start;
$('bPaint').onclick = () => { paint = paint === 'gold' ? 'green' : 'gold'; store.set('gm-paint', paint); garage(); };
$('bWeek').onclick = () => { week = { ...week, n: week.n + 1, day: 0, log: [] }; saveWeek(); garage(); };
$('bEgg').onclick = () => { show(null); mode = 'play'; last = 0; say("Is that... the OLD RIG? Haven't heard that horn in years. Go on, take her out.", true); };
$('name').value = driver; titleCard();

// ---------- Which seat ----------
// The 3D view loads the first time somebody asks for it. 'seat' is what they want; view3 is ready or null.
let seat = store.get('gm-view') === 'driver' ? 'driver' : 'above', view3 = null, loading3 = false;
const inCab = () => seat === 'driver' && view3 && mode !== 'title';
function render(dt) {
  const cab = inCab(); if ($('view3').hidden === !!cab) { $('view3').hidden = !cab; if (!cab && view3) view3.hide(); }
  cab ? view3.draw(dt) : draw(dt);
}
function seatLabel() { $('bView').textContent = loading3 ? 'Climbing in…' : seat === 'driver' ? 'View from above' : "Driver's seat"; document.body.classList.toggle('cab', seat === 'driver'); if (view3) view3.relayout(); }
async function loadCab() {
  if (view3 || loading3) return; loading3 = true; seatLabel();
  try { const THREE = await import('./vendor/three.min.js'); view3 = makeView3D(THREE); $('view3').addEventListener('webglcontextlost', () => { seat = 'above'; seatLabel(); }); }
  catch (e) { console.error(e); seat = 'above'; say("Can't get the driver's seat working on this device. You'll have to watch from above."); }
  loading3 = false; seatLabel();
}
function swapSeat() { if (loading3) return; seat = seat === 'driver' ? 'above' : 'driver'; store.set('gm-view', seat); cam.x = G.x; cam.y = G.y; if (seat === 'driver') loadCab(); seatLabel(); }
$('bView').onclick = e => { e.currentTarget.blur(); swapSeat(); };
seatLabel(); if (seat === 'driver') loadCab();

// ---------- Main loop ----------
let last = 0, acc = 0; const DT = 1 / 60;
function frame(now) {
  const dt = Math.min(.1, last ? (now - last) / 1000 : DT); last = now;
  if (mode === 'play') { acc += dt; while (acc >= DT && mode === 'play') { step(DT); acc -= DT; } hud(dt); }
  else if (mode === 'title') traffic(Math.min(dt, .033));
  if (mode !== 'pause') render(dt); audioTick({ ...G, mode }); requestAnimationFrame(frame);
}
addEventListener('resize', resize); resize(); paintGround(); newGame(); requestAnimationFrame(frame);
