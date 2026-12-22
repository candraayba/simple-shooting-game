(() => {
'use strict';
const W = 480, H = 270, RES = 2, GROUND = 236, GRAV = 900;
const ARENA_X = 3440, LEVEL_END = ARENA_X + W, CHAR_H = 44;
const DEFAULT_CFG = { src: null, headR: 0.3, legR: 0.6, tol: 40 };
const STORE = 'prajurit-tempel-char';

const $ = id => document.getElementById(id);
const cv = $('game'), ctx = cv.getContext('2d');
cv.width = W * RES; cv.height = H * RES;
ctx.imageSmoothingEnabled = false;

function resize() {
  const s = Math.min(innerWidth / W, innerHeight / H);
  cv.style.width = W * s + 'px';
  cv.style.height = H * s + 'px';
}
addEventListener('resize', resize);
resize();

// ---------- input ----------
const keys = {}, prev = {};
const KEYMAP = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'jump', KeyW: 'jump', Space: 'jump', KeyJ: 'shoot', KeyK: 'grenade' };
addEventListener('keydown', e => { const k = KEYMAP[e.code]; if (k && state === 'play') { keys[k] = true; e.preventDefault(); } });
addEventListener('keyup', e => { const k = KEYMAP[e.code]; if (k) keys[k] = false; });
document.querySelectorAll('[data-key]').forEach(b => {
  const k = b.dataset.key;
  b.addEventListener('pointerdown', e => { e.preventDefault(); keys[k] = true; b.classList.add('on'); b.setPointerCapture(e.pointerId); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'])
    b.addEventListener(t, () => { keys[k] = false; b.classList.remove('on'); });
  b.addEventListener('contextmenu', e => e.preventDefault());
});
const pressed = k => keys[k] && !prev[k];

// ---------- character ----------
let charCfg = { ...DEFAULT_CFG }, CHAR = null, defaultSrc = null;

function loadCfg() { try { Object.assign(charCfg, JSON.parse(localStorage.getItem(STORE)) || {}); } catch {} }
function saveCfg() { try { localStorage.setItem(STORE, JSON.stringify(charCfg)); } catch {} }

// assets/player.png if it exists and is readable, else the code-drawn soldier.
async function getDefaultSrc() {
  if (defaultSrc) return defaultSrc;
  try {
    const img = await CharGen.loadImage('assets/player.png');
    CharGen.build(img, DEFAULT_CFG);
    defaultSrc = img;
  } catch {
    defaultSrc = CharGen.placeholder();
  }
  return defaultSrc;
}

function armGeom(ch) { return { sx: ch.w * 0.05, sy: -ch.rects.torso.h * 0.7, L: Math.max(14, ch.w * 0.45) }; }

// Draws a cut-out character with feet at (x, y). Pose values: leg angles, lean, tilt in radians; bob as fraction of height.
function drawChar(c, ch, x, y, face, pose, scale) {
  const { parts: p, rects: r, w } = ch;
  const legH = r.legL.h, torsoH = r.torso.h, headH = r.head.h;
  c.save();
  c.translate(x, y);
  c.scale(face * scale, scale);
  const hipY = -legH + (pose.bob || 0) * ch.h;
  const leg = (img, q, ang) => {
    c.save();
    c.translate(q.x - w / 2 + q.w / 2, hipY);
    c.rotate(ang || 0);
    c.drawImage(img, -q.w / 2, 0);
    c.restore();
  };
  leg(p.legR, r.legR, pose.legR);
  leg(p.legL, r.legL, pose.legL);
  c.translate(0, hipY);
  c.rotate(pose.lean || 0);
  c.drawImage(p.torso, -w / 2, -torsoH);
  c.save();
  c.translate(0, -torsoH);
  c.rotate(pose.tilt || 0);
  c.drawImage(p.head, -w / 2, -headH);
  c.restore();
  if (pose.arm) {
    const g = armGeom(ch), th = Math.max(4, ch.h * 0.06), back = (pose.recoil || 0) * g.L * 0.2;
    c.fillStyle = ch.armColor;
    c.fillRect(g.sx - back, g.sy - th / 2, g.L * 0.7, th);
    c.fillStyle = '#222';
    c.fillRect(g.sx - back + g.L * 0.55, g.sy - th * 0.8, g.L * 0.6, th * 1.2);
    c.fillRect(g.sx - back + g.L * 0.6, g.sy, th * 0.7, th * 1.1);
    if (pose.recoil > 0.6) {
      c.fillStyle = '#ffe066';
      c.beginPath();
      c.arc(g.sx - back + g.L * 1.2, g.sy - th * 0.2, th * 1.2, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.restore();
}

function runPose(t, onGround, moving) {
  const s = Math.sin(t * 14);
  if (!onGround) return { legL: -0.6, legR: 0.35, lean: 0.05, tilt: 0, arm: true };
  if (moving) return { legL: s * 0.55, legR: -s * 0.55, lean: 0.12, bob: -Math.abs(s) * 0.03, tilt: s * 0.06, arm: true };
  return { bob: Math.sin(t * 3) * 0.008, tilt: Math.sin(t * 2) * 0.05, arm: true };
}

// ---------- level ----------
const PLATFORMS = [[500, 190, 120], [780, 160, 100], [1300, 185, 140], [1700, 170, 120], [2100, 150, 100],
  [2600, 185, 160], [3000, 165, 120], [3560, 180, 90]];
const SOLDIERS = [400, 650, 900, 1100, 1250, 1500, 1650, 1900, 2050, 2300, 2450, 2700, 2900, 3100, 3250];
const TURRETS = [[830, 160], [2150, 150], [3060, 165]];
const CRATES = [[560, 190], [1760, 170], [2680, 185]];
const POINTS = { soldier: 100, turret: 300, boss: 5000 };

let state = 'menu', cam = 0, arena = false, score = 0, shake = 0, winTimer = 0, toast = null;
let P, enemies, bullets, ebullets, grenades, shells, parts, crates, platforms;

function reset() {
  cam = 0; arena = false; score = 0; shake = 0; winTimer = 0; toast = null;
  P = { x: 60, y: GROUND, vx: 0, vy: 0, face: 1, onGround: true, hp: 3, lives: 3, inv: 0, cool: 0,
    ammo: 0, bombs: 10, t: 0, recoil: 0, dead: 0 };
  platforms = PLATFORMS.map(([x, y, w]) => ({ x, y, w }));
  enemies = [
    ...SOLDIERS.map(x => ({ type: 'soldier', x, y: GROUND, hp: 2, face: -1, cool: 1 + Math.random(), t: 0, flash: 0 })),
    ...TURRETS.map(([x, y]) => ({ type: 'turret', x, y, hp: 5, cool: 1.5, ang: Math.PI, flash: 0 })),
    { type: 'boss', x: 3800, home: 3800, y: GROUND, hp: 60, max: 60, state: 'idle', cool: 2, shots: 0, face: -1, t: 0, flash: 0 },
  ];
  bullets = []; ebullets = []; grenades = []; shells = []; parts = [];
  crates = CRATES.map(([x, y]) => ({ x, y }));
}

const overlap = (a, b) => a[0] < b[0] + b[2] && a[0] + a[2] > b[0] && a[1] < b[1] + b[3] && a[1] + a[3] > b[1];
const pbox = () => [P.x - 7, P.y - 40, 14, 40];
function ebox(e) {
  if (e.type === 'soldier') return [e.x - 8, e.y - 36, 16, 36];
  if (e.type === 'turret') return [e.x - 11, e.y - 18, 22, 18];
  return [e.x - 46, e.y - 50, 92, 50];
}
const charScale = () => CHAR_H / CHAR.h;
function muzzle() {
  const s = charScale(), g = armGeom(CHAR);
  return { x: P.x + P.face * (g.sx + g.L * 1.15) * s, y: P.y + (-CHAR.rects.legL.h + g.sy) * s };
}
const say = text => { toast = { text, t: 2 }; };

// Lands o on the ground or a one-way platform it fell through this frame.
function land(o, py) {
  if (o.y >= GROUND) { o.y = GROUND; o.vy = 0; o.onGround = true; return true; }
  if (o.vy >= 0) for (const p of platforms)
    if (py <= p.y && o.y >= p.y && o.x > p.x && o.x < p.x + p.w) { o.y = p.y; o.vy = 0; o.onGround = true; return true; }
  return false;
}

// ---------- effects ----------
function boom(x, y, n) {
  const cols = ['#ffd23f', '#ff8c1a', '#ff4d1a', '#555'];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * 120;
    parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, g: -0.05, life: 0.4 + Math.random() * 0.4,
      size: 3 + Math.random() * 5, col: cols[i % 4] });
  }
}
const spark = (x, y) => parts.push({ x, y, vx: 0, vy: 0, g: 0, life: 0.05, size: 5, col: '#fff2a8' });

function explode(x, y, r, dmg, hurtsP) {
  boom(x, y, 14);
  shake = Math.max(shake, 0.15);
  if (dmg) for (const e of enemies) {
    const b = ebox(e);
    if (Math.hypot(b[0] + b[2] / 2 - x, b[1] + b[3] / 2 - y) < r + b[2] / 2) damage(e, dmg);
  }
  if (hurtsP && Math.hypot(P.x - x, P.y - 20 - y) < r + 10) hurt();
}

function damage(e, n) {
  if (e.dead) return;
  e.hp -= n;
  e.flash = 0.08;
  if (e.hp > 0) return;
  e.dead = true;
  score += POINTS[e.type];
  if (e.type === 'boss') {
    winTimer = 2.5; shake = 1;
    for (let i = 0; i < 6; i++) boom(e.x + (Math.random() - 0.5) * 80, e.y - Math.random() * 50, 16);
  } else boom(e.x, e.y - 16, 8);
}

function hurt() {
  if (P.inv > 0 || P.dead > 0 || state !== 'play') return;
  P.hp--; P.inv = 1.2; shake = 0.2;
  if (P.hp <= 0) die();
}

// Body parts fly apart.
function die() {
  P.lives--; P.dead = 2; P.ammo = 0;
  const s = charScale(), r = CHAR.rects;
  for (const k of ['head', 'torso', 'legL', 'legR']) {
    const q = r[k];
    parts.push({ img: CHAR.parts[k], s, x: P.x + (q.x + q.w / 2 - CHAR.w / 2) * s * P.face, y: P.y - (CHAR.h - q.y - q.h / 2) * s,
      vx: (Math.random() - 0.5) * 200, vy: -200 - Math.random() * 150, rot: 0, vr: (Math.random() - 0.5) * 12, life: 2.5 });
  }
  boom(P.x, P.y - 20, 12);
}

// ---------- update ----------
function updatePlayer(dt) {
  P.t += dt; P.inv -= dt; P.cool -= dt; P.recoil = Math.max(0, P.recoil - dt * 8);
  if (P.dead > 0) {
    if ((P.dead -= dt) <= 0) {
      if (P.lives <= 0) return end('over');
      P.hp = 3; P.inv = 2; P.y = 0; P.vy = 0;
    }
    return;
  }
  const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  P.vx = dir * 110;
  if (dir) P.face = dir;
  if (pressed('jump') && P.onGround) P.vy = -360;
  const py = P.y;
  P.vy += GRAV * dt; P.y += P.vy * dt; P.x += P.vx * dt;
  P.onGround = false;
  land(P, py);
  P.x = Math.max(cam + 8, Math.min(LEVEL_END - 8, P.x));
  if (keys.shoot && P.cool <= 0) {
    const m = muzzle(), rapid = P.ammo > 0;
    bullets.push({ x: m.x, y: m.y, vx: P.face * 420, vy: rapid ? (Math.random() - 0.5) * 40 : 0 });
    P.cool = rapid ? 0.07 : 0.2;
    if (rapid) P.ammo--;
    P.recoil = 1;
    spark(m.x, m.y);
  }
  if (pressed('grenade') && P.bombs > 0) {
    P.bombs--;
    grenades.push({ x: P.x, y: P.y - 34, vx: P.face * 170 + P.vx * 0.4, vy: -280 });
  }
}

const onScreen = x => x > cam && x < cam + W;

function updSoldier(e, dt) {
  e.flash -= dt;
  const dx = P.x - e.x;
  if (Math.abs(dx) > 320) return;
  e.face = dx < 0 ? -1 : 1;
  if (Math.abs(dx) > 120) { e.x += e.face * 45 * dt; e.t += dt; }
  if ((e.cool -= dt) <= 0 && P.dead <= 0 && onScreen(e.x)) {
    ebullets.push({ x: e.x + e.face * 14, y: e.y - 24, vx: e.face * 150, vy: 0 });
    e.cool = 1.6 + Math.random() * 0.8;
  }
}

function updTurret(e, dt) {
  e.flash -= dt;
  e.ang = Math.atan2(P.y - 22 - (e.y - 12), P.x - e.x);
  if (!onScreen(e.x) || P.dead > 0) return;
  if ((e.cool -= dt) <= 0) {
    const v = 130;
    ebullets.push({ x: e.x + Math.cos(e.ang) * 16, y: e.y - 12 + Math.sin(e.ang) * 16, vx: Math.cos(e.ang) * v, vy: Math.sin(e.ang) * v });
    e.cool = 2;
  }
}

function fireShell(e) {
  const mx = e.x + e.face * 42, my = e.y - 48, T = 1.1;
  const tx = P.x + (Math.random() - 0.5) * 40;
  shells.push({ x: mx, y: my, vx: (tx - mx) / T, vy: (GROUND - my - 0.5 * GRAV * T * T) / T });
  spark(mx, my);
}

// Boss: lob 3 shells, wind up, charge to the left wall, roll back.
function updBoss(e, dt) {
  e.flash -= dt;
  if (!arena) {
    if (P.x > ARENA_X + 60) { arena = true; say('AWAS! TANK BAJA!'); }
    return;
  }
  e.t += dt;
  if (e.state === 'idle') {
    e.face = P.x < e.x ? -1 : 1;
    if ((e.cool -= dt) <= 0 && P.dead <= 0) {
      fireShell(e);
      e.cool = 1.7;
      if (++e.shots % 3 === 0) { e.state = 'wind'; e.cool = 0.7; e.face = -1; }
    }
  } else if (e.state === 'wind') {
    if ((e.cool -= dt) <= 0) e.state = 'charge';
  } else if (e.state === 'charge') {
    e.x -= 240 * dt;
    if (e.x < ARENA_X + 30) { e.x = ARENA_X + 30; e.state = 'back'; shake = 0.3; }
  } else if ((e.x += 90 * dt) >= e.home) {
    e.x = e.home; e.state = 'idle'; e.cool = 1.2;
  }
  if (overlap(pbox(), [e.x - 44, e.y - 40, 88, 40])) hurt();
}

function update(dt) {
  updatePlayer(dt);
  if (state !== 'play') return;
  for (const e of enemies) if (!e.dead) (e.type === 'soldier' ? updSoldier : e.type === 'turret' ? updTurret : updBoss)(e, dt);

  for (const b of bullets) {
    b.x += b.vx * dt; b.y += b.vy * dt;
    for (const e of enemies) if (!e.dead && overlap(ebox(e), [b.x - 2, b.y - 1, 4, 2])) { b.dead = true; damage(e, 1); break; }
  }
  for (const b of ebullets) {
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (P.dead <= 0 && overlap(pbox(), [b.x - 2, b.y - 2, 4, 4])) { b.dead = true; hurt(); }
    if (b.y > GROUND) b.dead = true;
  }
  const alive = b => !b.dead && b.x > cam - 20 && b.x < cam + W + 20 && b.y > -20;
  bullets = bullets.filter(alive);
  ebullets = ebullets.filter(alive);

  for (const g of grenades) {
    const py = g.y;
    g.vy += GRAV * dt; g.x += g.vx * dt; g.y += g.vy * dt;
    const hitE = enemies.some(e => !e.dead && overlap(ebox(e), [g.x - 3, g.y - 3, 6, 6]));
    if (land(g, py) || hitE) { g.dead = true; explode(g.x, g.y, 40, 4, false); }
  }
  grenades = grenades.filter(g => !g.dead && g.x > cam - 50 && g.x < cam + W + 50);

  for (const s of shells) {
    const py = s.y;
    s.vy += GRAV * dt; s.x += s.vx * dt; s.y += s.vy * dt;
    if (land(s, py) || overlap(pbox(), [s.x - 4, s.y - 4, 8, 8])) { s.dead = true; explode(s.x, s.y, 30, 0, true); }
  }
  shells = shells.filter(s => !s.dead);

  for (const p of parts) {
    p.vy += GRAV * (p.g ?? 1) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    if (p.img) {
      p.rot += p.vr * dt;
      if (p.y > GROUND - 4) { p.y = GROUND - 4; p.vy *= -0.3; p.vx *= 0.6; p.vr *= 0.6; }
    }
  }
  parts = parts.filter(p => p.life > 0);
  enemies = enemies.filter(e => !e.dead && e.x > cam - 120);

  for (const c of crates) if (!c.taken && P.dead <= 0 && overlap(pbox(), [c.x - 8, c.y - 14, 16, 14])) {
    c.taken = true; P.ammo += 150; P.bombs += 3; say('SENAPAN CEPAT!');
  }

  if (arena) cam += (ARENA_X - cam) * Math.min(1, dt * 4);
  else cam = Math.max(cam, Math.min(P.x - W * 0.35, LEVEL_END - W));
  if (shake > 0) shake -= dt;
  if (toast && (toast.t -= dt) <= 0) toast = null;
  if (winTimer > 0 && (winTimer -= dt) <= 0) end('win');
  Object.assign(prev, keys);
}

// ---------- render ----------
function hills(off, col, base, amp, f) {
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 8) {
    const wx = x + off;
    ctx.lineTo(x, base - amp * (0.5 + 0.5 * Math.sin(wx * f) * Math.sin(wx * f * 0.37 + 1)));
  }
  ctx.lineTo(W, H);
  ctx.fill();
}

function drawSoldier(e) {
  const s = Math.sin(e.t * 12) * 3, f = e.flash > 0;
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.scale(e.face, 1);
  ctx.fillStyle = f ? '#fff' : '#3d3d52';
  ctx.fillRect(-6 + s * 0.5, -14, 5, 14);
  ctx.fillRect(1 - s * 0.5, -14, 5, 14);
  ctx.fillStyle = f ? '#fff' : '#8a2b2b';
  ctx.fillRect(-7, -30, 14, 17);
  ctx.fillStyle = '#e8c39e';
  ctx.fillRect(-5, -37, 10, 8);
  ctx.fillStyle = '#5a1d1d';
  ctx.fillRect(-6, -39, 12, 4);
  ctx.fillStyle = '#222';
  ctx.fillRect(2, -25, 14, 3);
  ctx.restore();
}

function drawTurret(e) {
  ctx.save();
  ctx.translate(e.x, e.y - 12);
  ctx.save();
  ctx.rotate(e.ang);
  ctx.fillStyle = '#333';
  ctx.fillRect(0, -2, 18, 4);
  ctx.restore();
  ctx.fillStyle = e.flash > 0 ? '#fff' : '#6b6f7a';
  ctx.fillRect(-11, -6, 22, 18);
  ctx.fillStyle = '#ff4d4d';
  ctx.fillRect(-3, -2, 6, 4);
  ctx.restore();
}

function drawBoss(e) {
  const f = e.flash > 0, jitter = e.state === 'wind' ? (Math.random() - 0.5) * 3 : 0;
  ctx.save();
  ctx.translate(e.x + jitter, e.y);
  ctx.fillStyle = '#2a2a2a';
  ctx.fillRect(-46, -14, 92, 14);
  ctx.fillStyle = '#555';
  for (let i = 0; i < 7; i++) ctx.fillRect(-42 + i * 13, -11, 8, 8);
  ctx.fillStyle = f ? '#fff' : '#7a5a2a';
  ctx.fillRect(-42, -34, 84, 20);
  ctx.fillStyle = f ? '#fff' : '#5e4420';
  ctx.fillRect(-20, -50, 40, 16);
  ctx.save();
  ctx.translate(e.face * 18, -44);
  ctx.rotate(e.face < 0 ? Math.PI + 0.5 : -0.5);
  ctx.fillStyle = '#333';
  ctx.fillRect(0, -3, 30, 6);
  ctx.restore();
  ctx.fillStyle = '#ffd23f';
  ctx.fillRect(-8, -28, 16, 6);
  ctx.restore();
}

function text(s, x, y, align = 'left', size = 10) {
  ctx.font = `bold ${size}px monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#000';
  ctx.fillText(s, x + 1, y + 1);
  ctx.fillStyle = '#fff';
  ctx.fillText(s, x, y);
}

function render() {
  ctx.setTransform(RES, 0, 0, RES, 0, 0);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#f4b36b');
  g.addColorStop(1, '#f9e2b0');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  hills(cam * 0.2, '#c98a5a', 150, 40, 0.01);
  hills(cam * 0.5, '#8e6a4b', 190, 30, 0.02);

  ctx.save();
  ctx.translate(Math.round(-cam + (shake > 0 ? (Math.random() - 0.5) * 6 : 0)), 0);
  ctx.fillStyle = '#9c7046';
  ctx.fillRect(cam - 10, GROUND, W + 20, 4);
  ctx.fillStyle = '#6b4a2f';
  ctx.fillRect(cam - 10, GROUND + 4, W + 20, H - GROUND);
  ctx.fillStyle = '#4a3020';
  ctx.fillRect(ARENA_X, GROUND - 60, 4, 60);
  for (const p of platforms) {
    ctx.fillStyle = '#5a3d26'; ctx.fillRect(p.x, p.y, p.w, 8);
    ctx.fillStyle = '#8a6040'; ctx.fillRect(p.x, p.y, p.w, 2);
  }
  for (const c of crates) if (!c.taken) {
    ctx.fillStyle = '#c0392b'; ctx.fillRect(c.x - 8, c.y - 14, 16, 14);
    text('R', c.x, c.y - 13, 'center');
  }
  for (const e of enemies) (e.type === 'soldier' ? drawSoldier : e.type === 'turret' ? drawTurret : drawBoss)(e);
  if (P.dead <= 0 && !(P.inv > 0 && Math.floor(P.t * 20) % 2))
    drawChar(ctx, CHAR, P.x, P.y, P.face, { ...runPose(P.t, P.onGround, P.vx !== 0), recoil: P.recoil }, charScale());
  ctx.fillStyle = '#fff2a8';
  for (const b of bullets) ctx.fillRect(b.x - 3, b.y - 1, 6, 2);
  ctx.fillStyle = '#ff6a3d';
  for (const b of ebullets) ctx.fillRect(b.x - 2, b.y - 2, 4, 4);
  ctx.fillStyle = '#2f3a1f';
  for (const gr of grenades) ctx.fillRect(gr.x - 3, gr.y - 3, 6, 6);
  ctx.fillStyle = '#222';
  for (const s of shells) { ctx.beginPath(); ctx.arc(s.x, s.y, 4, 0, Math.PI * 2); ctx.fill(); }
  for (const p of parts) {
    if (p.img) {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(p.s, p.s);
      ctx.drawImage(p.img, -p.img.width / 2, -p.img.height / 2);
      ctx.restore();
    } else {
      ctx.globalAlpha = Math.min(1, p.life * 3);
      ctx.fillStyle = p.col;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();

  if (state === 'menu' || state === 'char') return;
  for (let i = 0; i < 3; i++) { ctx.fillStyle = i < P.hp ? '#ff4d4d' : '#0005'; ctx.fillRect(8 + i * 12, 8, 9, 9); }
  text(`NYAWA x${P.lives}`, 48, 8);
  text(`PELURU ${P.ammo > 0 ? P.ammo : '∞'}`, 8, 22);
  text(`BOM ${P.bombs}`, 8, 34);
  text(`SKOR ${score}`, W - 8, 8, 'right');
  const boss = enemies.find(e => e.type === 'boss');
  if (arena && boss) {
    ctx.fillStyle = '#0008'; ctx.fillRect(160, 24, 160, 6);
    ctx.fillStyle = '#ff4d4d'; ctx.fillRect(160, 24, 160 * boss.hp / boss.max, 6);
  }
  if (toast) text(toast.text, W / 2, 60, 'center', 16);
}

// ---------- character screen ----------
const pv = $('preview'), pctx = pv.getContext('2d');
let editSrc = null, editDataURL = null, editChar = null, pvT = 0;
const sliders = { headR: $('sHead'), legR: $('sLeg'), tol: $('sTol') };
const editCfg = () => ({ headR: sliders.headR.value / 100, legR: sliders.legR.value / 100, tol: +sliders.tol.value });
function setSliders(c) { sliders.headR.value = c.headR * 100; sliders.legR.value = c.legR * 100; sliders.tol.value = c.tol; }

function rebuildEdit() {
  try {
    editChar = CharGen.build(editSrc, editCfg());
    $('charErr').textContent = '';
  } catch (e) {
    editChar = null;
    $('charErr').textContent = e.name === 'SecurityError'
      ? 'Gambar tidak bisa dibaca. Buka game lewat server (python -m http.server), bukan file://.' : e.message;
  }
}

function drawPreview(dt) {
  pvT += dt;
  pctx.clearRect(0, 0, pv.width, pv.height);
  if (!editChar) return;
  const ch = editChar, s = Math.min(140 / ch.h, 120 / ch.w), y0 = 165;
  drawChar(pctx, ch, 80, y0, 1, {}, s);
  pctx.strokeStyle = '#ffd23f';
  pctx.setLineDash([4, 3]);
  for (const yy of [ch.rects.torso.y, ch.rects.legL.y]) {
    const y = y0 - (ch.h - yy) * s;
    pctx.beginPath(); pctx.moveTo(10, y); pctx.lineTo(150, y); pctx.stroke();
  }
  pctx.setLineDash([]);
  drawChar(pctx, ch, 240, y0, 1, runPose(pvT, true, true), s);
}

async function openChar() {
  editDataURL = charCfg.src;
  editSrc = editDataURL && await CharGen.loadImage(editDataURL).catch(() => null);
  if (!editSrc) { editDataURL = null; editSrc = await getDefaultSrc(); }
  setSliders(charCfg);
  rebuildEdit();
  show('charScreen');
  state = 'char';
}

$('file').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    editDataURL = await CharGen.fileToDataURL(f);
    editSrc = await CharGen.loadImage(editDataURL);
    setSliders(DEFAULT_CFG);
    rebuildEdit();
  } catch (err) {
    $('charErr').textContent = err.message;
  }
});
Object.values(sliders).forEach(s => s.addEventListener('input', rebuildEdit));
$('btnDefault').onclick = async () => { editDataURL = null; editSrc = await getDefaultSrc(); setSliders(DEFAULT_CFG); rebuildEdit(); };
$('btnUse').onclick = () => {
  if (!editChar) return;
  charCfg = { src: editDataURL, ...editCfg() };
  CHAR = editChar;
  saveCfg();
  toMenu();
};
$('btnBack').onclick = toMenu;

// ---------- screens ----------
function show(id) {
  for (const o of ['menu', 'charScreen', 'end']) $(o).classList.toggle('hidden', o !== id);
  document.body.classList.toggle('playing', !id);
}
function toMenu() { reset(); state = 'menu'; show('menu'); }
function start() {
  reset();
  for (const k in keys) keys[k] = false;
  state = 'play';
  show(null);
  const el = document.documentElement;
  if (matchMedia('(pointer: coarse)').matches && el.requestFullscreen && !document.fullscreenElement)
    el.requestFullscreen().then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
}
function end(kind) {
  state = kind;
  $('endTitle').textContent = kind === 'win' ? 'MISI SELESAI!' : 'GAME OVER';
  $('endScore').textContent = `Skor: ${score}`;
  show('end');
}
$('btnPlay').onclick = start;
$('btnRetry').onclick = start;
$('btnChar').onclick = openChar;
$('btnMenu').onclick = toMenu;

let last = 0;
function frame(t) {
  const dt = Math.min(0.033, (t - last) / 1000 || 0);
  last = t;
  if (state === 'play') update(dt);
  render();
  if (state === 'char') drawPreview(dt);
  requestAnimationFrame(frame);
}

(async () => {
  loadCfg();
  const src = charCfg.src && await CharGen.loadImage(charCfg.src).catch(() => null);
  try { CHAR = CharGen.build(src || await getDefaultSrc(), charCfg); }
  catch { CHAR = CharGen.build(CharGen.placeholder(), DEFAULT_CFG); }
  reset();
  requestAnimationFrame(frame);
})();
})();
