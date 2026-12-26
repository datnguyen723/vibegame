export interface SeedGameEntry {
  id: string;
  slug: string;
  title: string;
  version: string;
  summary: string;
  category: 'Hành động' | 'Giải đố' | 'Arcade' | 'Chiến thuật' | 'Thư giãn' | 'Khác';
  controls: string;
  coverUrl: string;
  coverTheme: string;
  featured: boolean;
  plays: number;
  likes: number;
  htmlFileName: string;
  htmlContent: string;
}

const STAR_GLIDER_HTML = `<!doctype html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>Phi Thuyền Giấy</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0;user-select:none}
  html,body{width:100%;height:100%;background:#0a0d14;color:#f1f2f4;font-family:system-ui,-apple-system,sans-serif;overflow:hidden}
  canvas{display:block;width:100%;height:100%;touch-action:none}
  .hud{position:fixed;top:16px;left:20px;right:20px;display:flex;justify-content:space-between;align-items:center;pointer-events:none;font-variant-numeric:tabular-nums}
  .stat{font-size:13px;letter-spacing:0.04em;color:rgba(241,242,244,0.78)}
  .stat strong{color:#f2b705;font-size:18px;margin-left:6px}
  .overlay{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:rgba(10,13,20,0.72);backdrop-filter:blur(6px);text-align:center;padding:24px}
  .overlay.hidden{display:none}
  h1{font-size:clamp(28px,5vw,44px);font-weight:700;letter-spacing:-0.02em;margin-bottom:10px}
  p{max-width:380px;color:rgba(241,242,244,0.72);font-size:14px;line-height:1.6;margin-bottom:24px}
  button{background:#f2b705;color:#0b0d10;border:none;padding:12px 28px;border-radius:10px;font-weight:700;font-size:14px;cursor:pointer;transition:transform .15s ease,opacity .15s ease}
  button:hover{opacity:0.92;transform:translateY(-1px)}
  .score-big{font-size:36px;font-weight:700;color:#f2b705;margin-bottom:6px;font-variant-numeric:tabular-nums}
</style>
</head>
<body>
<canvas id="c"></canvas>
<div class="hud">
  <div class="stat">Điểm<strong id="score">0</strong></div>
  <div class="stat">Kỷ lục<strong id="best">0</strong></div>
  <div class="stat">Giáp<strong id="hp">3</strong></div>
</div>
<div class="overlay" id="menu">
  <h1>Phi Thuyền Giấy</h1>
  <p>Lái phi thuyền xuyên qua mưa thiên thạch. Giữ phím mũi tên / WASD hoặc kéo chuột để di chuyển. Tàu tự bắn liên tục.</p>
  <button id="startBtn">Bắt đầu chơi</button>
</div>
<div class="overlay hidden" id="gameover">
  <div class="score-big" id="finalScore">0</div>
  <p>Phi thuyền đã chạm thiên thạch. Sẵn sàng bay lượt mới?</p>
  <button id="retryBtn">Chơi lại</button>
</div>
<script>
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const scoreEl = document.getElementById('score');
const bestEl = document.getElementById('best');
const hpEl = document.getElementById('hp');
const menuEl = document.getElementById('menu');
const overEl = document.getElementById('gameover');
const finalScoreEl = document.getElementById('finalScore');

let W = 0, H = 0, dpr = 1;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
resize();
window.addEventListener('resize', resize);

let audioCtx = null;
function beep(freq, dur, vol = 0.04, type = 'triangle') {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + dur);
  } catch {}
}

let state = 'menu';
let score = 0, best = 0, hp = 3, time = 0, fireTimer = 0, spawnTimer = 0;
let ship = { x: 0, y: 0, tx: null, ty: null, invuln: 0 };
let bullets = [], rocks = [], sparks = [], stars = [];
const keys = {};

for (let i = 0; i < 80; i++) {
  stars.push({ x: Math.random() * 1600, y: Math.random() * 1000, r: Math.random() * 1.5 + 0.4, s: Math.random() * 45 + 15 });
}

window.addEventListener('keydown', e => { keys[e.code] = true; if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) e.preventDefault(); });
window.addEventListener('keyup', e => { keys[e.code] = false; });

let pointerDown = false;
function setTarget(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  ship.tx = clientX - rect.left;
  ship.ty = clientY - rect.top - 24;
}
canvas.addEventListener('pointerdown', e => { pointerDown = true; setTarget(e.clientX, e.clientY); });
canvas.addEventListener('pointermove', e => { if (pointerDown && state === 'playing') setTarget(e.clientX, e.clientY); });
window.addEventListener('pointerup', () => { pointerDown = false; ship.tx = null; ship.ty = null; });

function startGame() {
  score = 0; hp = 3; time = 0; fireTimer = 0; spawnTimer = 0;
  bullets = []; rocks = []; sparks = [];
  ship = { x: W / 2, y: H * 0.78, tx: null, ty: null, invuln: 0 };
  scoreEl.textContent = '0'; hpEl.textContent = '3';
  state = 'playing';
  menuEl.classList.add('hidden');
  overEl.classList.add('hidden');
  beep(440, 0.12, 0.05);
}

document.getElementById('startBtn').onclick = startGame;
document.getElementById('retryBtn').onclick = startGame;

function spawnRock() {
  const r = 14 + Math.random() * 24;
  const x = r + Math.random() * Math.max(40, W - r * 2);
  const speed = 110 + Math.random() * 90 + Math.min(time * 3.5, 220);
  const verts = [];
  const count = 7 + Math.floor(Math.random() * 4);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const rad = r * (0.78 + Math.random() * 0.3);
    verts.push({ x: Math.cos(a) * rad, y: Math.sin(a) * rad });
  }
  const hpR = r > 28 ? 3 : r > 20 ? 2 : 1;
  rocks.push({ x, y: -r - 10, r, vx: (Math.random() - 0.5) * 40, vy: speed, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 2.2, verts, hp: hpR, maxHp: hpR, golden: Math.random() < 0.16 });
}

function boom(x, y, color, n = 12) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = 40 + Math.random() * 160;
    sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.35 + Math.random() * 0.25, max: 0.6, color, r: 1.5 + Math.random() * 2.5 });
  }
}

let last = performance.now();
function loop(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  ctx.fillStyle = '#0a0d14';
  ctx.fillRect(0, 0, W, H);

  for (const s of stars) {
    s.y += s.s * dt * (state === 'playing' ? 1.4 : 0.5);
    if (s.y > H) { s.y = -4; s.x = Math.random() * W; }
    ctx.fillStyle = s.r > 1.4 ? 'rgba(242,183,5,0.45)' : 'rgba(241,242,244,0.28)';
    ctx.fillRect(s.x % W, s.y, s.r, s.r);
  }

  if (state === 'playing') {
    time += dt;
    const spd = 340;
    if (keys.ArrowLeft || keys.KeyA) { ship.x -= spd * dt; ship.tx = null; }
    if (keys.ArrowRight || keys.KeyD) { ship.x += spd * dt; ship.tx = null; }
    if (keys.ArrowUp || keys.KeyW) { ship.y -= spd * dt; ship.ty = null; }
    if (keys.ArrowDown || keys.KeyS) { ship.y += spd * dt; ship.ty = null; }
    if (ship.tx !== null) {
      ship.x += (ship.tx - ship.x) * Math.min(1, dt * 14);
      ship.y += (ship.ty - ship.y) * Math.min(1, dt * 14);
    }
    ship.x = Math.max(20, Math.min(W - 20, ship.x));
    ship.y = Math.max(40, Math.min(H - 28, ship.y));
    if (ship.invuln > 0) ship.invuln -= dt;

    fireTimer -= dt;
    if (fireTimer <= 0) {
      fireTimer = 0.16;
      bullets.push({ x: ship.x, y: ship.y - 20, vy: -580 });
      beep(660, 0.04, 0.015, 'sine');
    }

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer = Math.max(0.28, 0.85 - time * 0.012);
    }

    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.y += b.vy * dt;
      if (b.y < -16) bullets.splice(i, 1);
    }

    for (let i = rocks.length - 1; i >= 0; i--) {
      const r = rocks[i];
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.rot += r.vr * dt;
      if (r.y > H + r.r + 20) { rocks.splice(i, 1); continue; }

      let hit = false;
      for (let j = bullets.length - 1; j >= 0; j--) {
        const b = bullets[j];
        const dx = b.x - r.x, dy = b.y - r.y;
        if (dx * dx + dy * dy < (r.r + 4) * (r.r + 4)) {
          bullets.splice(j, 1);
          r.hp--;
          boom(b.x, b.y, r.golden ? '#f2b705' : '#e5e7eb', 4);
          if (r.hp <= 0) {
            score += r.golden ? 30 : r.maxHp * 10;
            scoreEl.textContent = score;
            if (score > best) { best = score; bestEl.textContent = best; }
            boom(r.x, r.y, r.golden ? '#f2b705' : '#d97757', 14);
            beep(r.golden ? 580 : 180, 0.11, 0.045, r.golden ? 'triangle' : 'sawtooth');
            rocks.splice(i, 1);
            hit = true;
          }
          break;
        }
      }
      if (hit) continue;

      if (ship.invuln <= 0) {
        const dx = ship.x - r.x, dy = ship.y - r.y;
        if (dx * dx + dy * dy < (r.r + 10) * (r.r + 10)) {
          hp--;
          hpEl.textContent = hp;
          ship.invuln = 1.4;
          boom(ship.x, ship.y, '#ef4444', 18);
          beep(120, 0.25, 0.07, 'sawtooth');
          rocks.splice(i, 1);
          if (hp <= 0) {
            state = 'over';
            finalScoreEl.textContent = score;
            overEl.classList.remove('hidden');
          }
        }
      }
    }

    // Draw bullets
    ctx.fillStyle = '#f2b705';
    for (const b of bullets) {
      ctx.fillRect(b.x - 1.5, b.y - 8, 3, 12);
    }

    // Draw rocks
    for (const r of rocks) {
      ctx.save();
      ctx.translate(r.x, r.y);
      ctx.rotate(r.rot);
      ctx.beginPath();
      r.verts.forEach((v, idx) => idx === 0 ? ctx.moveTo(v.x, v.y) : ctx.lineTo(v.x, v.y));
      ctx.closePath();
      ctx.fillStyle = r.golden ? '#5c4106' : '#1f2633';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = r.golden ? '#f2b705' : '#4b5563';
      ctx.stroke();
      ctx.restore();
    }

    // Draw paper ship
    if (!(ship.invuln > 0 && Math.floor(ship.invuln * 12) % 2 === 0)) {
      ctx.save();
      ctx.translate(ship.x, ship.y);
      // Thrust
      ctx.fillStyle = 'rgba(242,183,5,0.65)';
      ctx.beginPath();
      ctx.moveTo(-4, 14);
      ctx.lineTo(0, 24 + Math.random() * 6);
      ctx.lineTo(4, 14);
      ctx.fill();
      // Left wing
      ctx.fillStyle = '#f1f2f4';
      ctx.beginPath();
      ctx.moveTo(0, -18); ctx.lineTo(-16, 14); ctx.lineTo(-3, 10); ctx.closePath(); ctx.fill();
      // Right wing
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(0, -18); ctx.lineTo(16, 14); ctx.lineTo(3, 10); ctx.closePath(); ctx.fill();
      // Center fold
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(0, -18); ctx.lineTo(-3, 10); ctx.lineTo(3, 10); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  for (let i = sparks.length - 1; i >= 0; i--) {
    const p = sparks[i];
    p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    if (p.life <= 0) { sparks.splice(i, 1); continue; }
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
</script>
</body>
</html>`;

const MEMORY_TILES_HTML = `<!doctype html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Lật Hình Thực Vật</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0;user-select:none}
  html,body{width:100%;height:100%;background:#11100e;color:#f1ece4;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center}
  .wrap{width:100%;max-width:500px;padding:24px;text-align:center}
  h1{font-size:24px;font-weight:700;margin-bottom:6px;letter-spacing:-0.01em}
  .meta{display:flex;justify-content:center;gap:20px;font-size:13px;color:rgba(241,236,228,0.68);margin-bottom:20px;font-variant-numeric:tabular-nums}
  .meta strong{color:#f2b705;margin-left:4px}
  .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:22px}
  .tile{aspect-ratio:1;border-radius:12px;border:1px solid #2c2720;background:#1c1915;color:#f2b705;font-size:32px;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:transform .18s ease,background .18s ease,border-color .18s ease}
  .tile:hover:not(.matched):not(.open){border-color:#5a4d3a;transform:translateY(-2px)}
  .tile.open,.tile.matched{background:#241f18;border-color:#f2b705}
  .tile.matched{opacity:0.65;cursor:default}
  .tile svg{width:46%;height:46%;opacity:0;transform:scale(0.6);transition:opacity .16s ease,transform .16s ease}
  .tile.open svg,.tile.matched svg{opacity:1;transform:scale(1)}
  button.reset{background:#f2b705;color:#11100e;border:none;padding:10px 22px;border-radius:10px;font-weight:700;font-size:13px;cursor:pointer}
  button.reset:hover{opacity:0.92}
  .msg{min-height:22px;margin-bottom:14px;font-size:14px;color:#f2b705;font-weight:600}
</style>
</head>
<body>
<div class="wrap">
  <h1>Lật Hình Thực Vật</h1>
  <div class="meta">
    <span>Lượt lật<strong id="moves">0</strong></span>
    <span>Cặp đúng<strong id="pairs">0/8</strong></span>
    <span>Thời gian<strong id="time">0s</strong></span>
  </div>
  <div class="grid" id="grid"></div>
  <div class="msg" id="msg"></div>
  <button class="reset" id="resetBtn">Xáo lại bàn cờ</button>
</div>
<script>
const icons = [
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 22V6"/><path d="M12 14c-5 0-8-4-8-9 5 0 8 4 8 9z"/><path d="M12 11c5 0 8-3 8-8-5 0-8 3-8 8z"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="4"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M19.1 4.9l-2.8 2.8M7.7 16.3l-2.8 2.8"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l3 6 6 3-6 3-3 6-3-6-6-3 6-3 3-6z"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="12 2 20 7 20 17 12 22 4 17 4 7 12 2"/><circle cx="12" cy="12" r="3"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 21c4.5-3.5 7-7 7-11a7 7 0 0 0-14 0c0 4 2.5 7.5 7 11z"/><circle cx="12" cy="10" r="2"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 17l6-6 4 4 6-8"/><path d="M14 7h6v6"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v18M3 12h18"/><rect x="6" y="6" width="12" height="12" rx="2" transform="rotate(45 12 12)"/></svg>'
];

let audioCtx = null;
function chime(freq, dur = 0.14) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.05, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + dur);
  } catch {}
}

const gridEl = document.getElementById('grid');
const movesEl = document.getElementById('moves');
const pairsEl = document.getElementById('pairs');
const timeEl = document.getElementById('time');
const msgEl = document.getElementById('msg');

let deck = [], openIdx = [], locked = false, moves = 0, pairs = 0, sec = 0, timer = null;

function init() {
  clearInterval(timer);
  sec = 0; moves = 0; pairs = 0; openIdx = []; locked = false;
  movesEl.textContent = '0'; pairsEl.textContent = '0/8'; timeEl.textContent = '0s'; msgEl.textContent = '';
  deck = [...icons.map((svg, id) => ({ id, svg })), ...icons.map((svg, id) => ({ id, svg }))];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  gridEl.innerHTML = '';
  deck.forEach((card, idx) => {
    const btn = document.createElement('button');
    btn.className = 'tile';
    btn.innerHTML = card.svg;
    btn.onclick = () => flip(idx, btn);
    gridEl.appendChild(btn);
  });
  timer = setInterval(() => { sec++; timeEl.textContent = sec + 's'; }, 1000);
}

function flip(idx, el) {
  if (locked || el.classList.contains('open') || el.classList.contains('matched')) return;
  el.classList.add('open');
  openIdx.push({ idx, el });
  chime(360 + idx * 14, 0.08);
  if (openIdx.length === 2) {
    moves++;
    movesEl.textContent = moves;
    const [a, b] = openIdx;
    if (deck[a.idx].id === deck[b.idx].id) {
      a.el.classList.add('matched');
      b.el.classList.add('matched');
      pairs++;
      pairsEl.textContent = pairs + '/8';
      openIdx = [];
      chime(660, 0.18);
      if (pairs === 8) {
        clearInterval(timer);
        msgEl.textContent = 'Hoàn thành trong ' + moves + ' lượt · ' + sec + ' giây';
        setTimeout(() => chime(880, 0.25), 140);
      }
    } else {
      locked = true;
      setTimeout(() => {
        a.el.classList.remove('open');
        b.el.classList.remove('open');
        openIdx = [];
        locked = false;
      }, 620);
    }
  }
}

document.getElementById('resetBtn').onclick = init;
init();
</script>
</body>
</html>`;

const RHYTHM_BLOCKS_HTML = `<!doctype html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no" />
<title>Xếp Khối Tối Giản</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0;user-select:none}
  html,body{width:100%;height:100%;background:#0d0f12;color:#f1f2f4;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;overflow:hidden}
  .layout{display:flex;gap:24px;align-items:flex-start;padding:16px}
  canvas{background:#14171c;border:1px solid #262b35;border-radius:10px;display:block}
  .side{width:150px;display:flex;flex-direction:column;gap:14px}
  h1{font-size:18px;font-weight:700;line-height:1.2}
  .box{border-top:1px solid #262b35;padding-top:10px;font-variant-numeric:tabular-nums}
  .lbl{font-size:12px;color:rgba(241,242,244,0.55);margin-bottom:2px}
  .val{font-size:22px;font-weight:700;color:#f2b705}
  .btns{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:4px}
  .ctrl{background:#1c2028;border:1px solid #2b313c;color:#f1f2f4;border-radius:8px;padding:10px 0;font-size:14px;cursor:pointer}
  .ctrl:active{background:#2b313c}
  .primary{background:#f2b705;color:#0d0f12;border:none;border-radius:8px;padding:10px 14px;font-weight:700;font-size:13px;cursor:pointer;width:100%}
  .hint{font-size:11px;line-height:1.5;color:rgba(241,242,244,0.5)}
  @media(max-width:480px){.layout{flex-direction:column;align-items:center;gap:12px}.side{width:100%;max-width:260px}}
</style>
</head>
<body>
<div class="layout">
  <canvas id="board" width="240" height="480"></canvas>
  <div class="side">
    <h1>Xếp Khối Tối Giản</h1>
    <div class="box"><div class="lbl">Điểm số</div><div class="val" id="score">0</div></div>
    <div class="box"><div class="lbl">Hàng đã xóa</div><div class="val" id="lines">0</div></div>
    <button class="primary" id="startBtn">Bắt đầu</button>
    <div class="btns">
      <button class="ctrl" id="lBtn">←</button>
      <button class="ctrl" id="rBtn2">↻</button>
      <button class="ctrl" id="rBtn">→</button>
      <button class="ctrl" style="grid-column:span 3" id="dBtn">Thả nhanh</button>
    </div>
    <p class="hint">Phím mũi tên hoặc WASD để di chuyển, xoay và hạ khối.</p>
  </div>
</div>
<script>
const COLS = 10, ROWS = 20, SZ = 24;
const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const scoreEl = document.getElementById('score');
const linesEl = document.getElementById('lines');
const startBtn = document.getElementById('startBtn');

const COLORS = ['#000', '#c8a258', '#e8dec8', '#6b7280', '#d97757', '#94a3b8', '#f2b705', '#4b5563'];
const SHAPES = [
  [],
  [[1,1,1,1]],
  [[2,0,0],[2,2,2]],
  [[0,0,3],[3,3,3]],
  [[4,4],[4,4]],
  [[0,5,5],[5,5,0]],
  [[0,6,0],[6,6,6]],
  [[7,7,0],[0,7,7]]
];

let grid = [], piece = null, score = 0, lines = 0, running = false, dropAcc = 0, last = 0;

function newGrid() { return Array.from({ length: ROWS }, () => Array(COLS).fill(0)); }
function spawn() {
  const id = 1 + Math.floor(Math.random() * 7);
  const m = SHAPES[id].map(r => [...r]);
  piece = { m, x: Math.floor((COLS - m[0].length) / 2), y: 0 };
  if (collide(piece.x, piece.y, piece.m)) {
    running = false;
    startBtn.textContent = 'Chơi lại';
  }
}
function collide(px, py, m) {
  for (let y = 0; y < m.length; y++)
    for (let x = 0; x < m[y].length; x++)
      if (m[y][x]) {
        const nx = px + x, ny = py + y;
        if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
        if (ny >= 0 && grid[ny][nx]) return true;
      }
  return false;
}
function merge() {
  piece.m.forEach((row, y) => row.forEach((v, x) => { if (v && piece.y + y >= 0) grid[piece.y + y][piece.x + x] = v; }));
  let cleared = 0;
  for (let y = ROWS - 1; y >= 0; y--) {
    if (grid[y].every(c => c !== 0)) {
      grid.splice(y, 1);
      grid.unshift(Array(COLS).fill(0));
      cleared++; y++;
    }
  }
  if (cleared) {
    lines += cleared;
    score += [0, 100, 300, 500, 800][cleared] || 1000;
    scoreEl.textContent = score;
    linesEl.textContent = lines;
  }
  spawn();
}
function rotate() {
  if (!running || !piece) return;
  const m = piece.m[0].map((_, i) => piece.m.map(row => row[i]).reverse());
  if (!collide(piece.x, piece.y, m)) piece.m = m;
  else if (!collide(piece.x - 1, piece.y, m)) { piece.x--; piece.m = m; }
  else if (!collide(piece.x + 1, piece.y, m)) { piece.x++; piece.m = m; }
}
function move(dx) { if (running && piece && !collide(piece.x + dx, piece.y, piece.m)) piece.x += dx; }
function drop() {
  if (!running || !piece) return;
  if (!collide(piece.x, piece.y + 1, piece.m)) piece.y++;
  else merge();
}
function hardDrop() {
  if (!running || !piece) return;
  while (!collide(piece.x, piece.y + 1, piece.m)) piece.y++;
  merge();
}
function start() {
  grid = newGrid(); score = 0; lines = 0; dropAcc = 0; running = true;
  scoreEl.textContent = '0'; linesEl.textContent = '0';
  startBtn.textContent = 'Chơi lại';
  spawn();
}
startBtn.onclick = start;
document.getElementById('lBtn').onclick = () => move(-1);
document.getElementById('rBtn').onclick = () => move(1);
document.getElementById('rBtn2').onclick = rotate;
document.getElementById('dBtn').onclick = hardDrop;

window.addEventListener('keydown', e => {
  if (!running) return;
  if (['ArrowLeft','ArrowRight','ArrowDown','ArrowUp','Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') move(-1);
  if (e.code === 'ArrowRight' || e.code === 'KeyD') move(1);
  if (e.code === 'ArrowUp' || e.code === 'KeyW') rotate();
  if (e.code === 'ArrowDown' || e.code === 'KeyS') drop();
  if (e.code === 'Space') hardDrop();
});

function drawCell(x, y, v) {
  ctx.fillStyle = COLORS[v];
  ctx.fillRect(x * SZ + 1, y * SZ + 1, SZ - 2, SZ - 2);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(x * SZ + 1, y * SZ + 1, SZ - 2, 3);
}

function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05); last = now;
  if (running) {
    const step = Math.max(0.14, 0.62 - Math.floor(lines / 5) * 0.06);
    dropAcc += dt;
    if (dropAcc >= step) { dropAcc = 0; drop(); }
  }
  ctx.fillStyle = '#14171c'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = 'rgba(255,255,255,0.03)';
  for (let x = 1; x < COLS; x++) { ctx.beginPath(); ctx.moveTo(x * SZ, 0); ctx.lineTo(x * SZ, ROWS * SZ); ctx.stroke(); }
  for (let y = 1; y < ROWS; y++) { ctx.beginPath(); ctx.moveTo(0, y * SZ); ctx.lineTo(COLS * SZ, y * SZ); ctx.stroke(); }

  if (grid.length) grid.forEach((row, y) => row.forEach((v, x) => { if (v) drawCell(x, y, v); }));
  if (running && piece) {
    let gy = piece.y;
    while (!collide(piece.x, gy + 1, piece.m)) gy++;
    ctx.globalAlpha = 0.16;
    piece.m.forEach((row, y) => row.forEach((v, x) => { if (v) drawCell(piece.x + x, gy + y, v); }));
    ctx.globalAlpha = 1;
    piece.m.forEach((row, y) => row.forEach((v, x) => { if (v) drawCell(piece.x + x, piece.y + y, v); }));
  }
  requestAnimationFrame(frame);
}
grid = newGrid();
requestAnimationFrame(frame);
</script>
</body>
</html>`;

const BRICK_BREAKER_HTML = `<!doctype html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no" />
<title>Phá Gạch Ánh Kim</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0;user-select:none}
  html,body{width:100%;height:100%;background:#12151a;color:#f1f2f4;font-family:system-ui,-apple-system,sans-serif;overflow:hidden}
  canvas{display:block;width:100%;height:100%;touch-action:none}
  .hud{position:fixed;top:16px;left:20px;right:20px;display:flex;justify-content:space-between;pointer-events:none;font-size:13px;color:rgba(241,242,244,0.72);font-variant-numeric:tabular-nums}
  .hud strong{color:#f2b705;font-size:17px;margin-left:6px}
  .ov{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:rgba(18,21,26,0.76);backdrop-filter:blur(6px);text-align:center;padding:24px}
  .ov.hidden{display:none}
  h1{font-size:clamp(26px,5vw,40px);margin-bottom:10px}
  p{color:rgba(241,242,244,0.7);font-size:14px;max-width:340px;margin-bottom:22px;line-height:1.5}
  button{background:#f2b705;color:#12151a;border:none;border-radius:10px;padding:12px 28px;font-weight:700;font-size:14px;cursor:pointer}
</style>
</head>
<body>
<canvas id="c"></canvas>
<div class="hud">
  <span>Điểm<strong id="score">0</strong></span>
  <span>Màn<strong id="level">1</strong></span>
  <span>Lượt bóng<strong id="lives">3</strong></span>
</div>
<div class="ov" id="menu">
  <h1>Phá Gạch Ánh Kim</h1>
  <p>Di chuyển chuột, kéo tay hoặc dùng phím ← → để đỡ bóng vàng phá sạch các hàng gạch.</p>
  <button id="startBtn">Bắt đầu chơi</button>
</div>
<script>
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const scoreEl = document.getElementById('score');
const levelEl = document.getElementById('level');
const livesEl = document.getElementById('lives');
const menuEl = document.getElementById('menu');

let W = 0, H = 0, dpr = 1;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
resize(); window.addEventListener('resize', () => { resize(); if (state === 'playing') layoutBricks(); });

let audioCtx = null;
function ping(freq, dur = 0.06) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.04, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + dur);
  } catch {}
}

let state = 'menu', score = 0, level = 1, lives = 3;
let paddle = { x: 0, w: 120, h: 14 };
let ball = { x: 0, y: 0, vx: 220, vy: -320, r: 9 };
let bricks = [], sparks = [];
const keys = {};

function layoutBricks() {
  const cols = 8, rows = Math.min(3 + level, 6);
  const gap = 8;
  const areaW = Math.min(W - 48, 760);
  const startX = (W - areaW) / 2;
  const bw = (areaW - gap * (cols - 1)) / cols;
  const bh = 26;
  const colors = ['#c86d51', '#f1e6d2', '#475569', '#d4a359'];
  bricks = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      bricks.push({ x: startX + c * (bw + gap), y: 74 + r * (bh + gap), w: bw, h: bh, alive: true, color: colors[(r + c) % colors.length] });
    }
  }
}

function resetBall() {
  ball.x = W / 2;
  ball.y = H - 80;
  const dir = Math.random() > 0.5 ? 1 : -1;
  const spd = 290 + level * 28;
  ball.vx = dir * spd * 0.65;
  ball.vy = -spd * 0.85;
}

function startGame() {
  score = 0; level = 1; lives = 3;
  scoreEl.textContent = '0'; levelEl.textContent = '1'; livesEl.textContent = '3';
  paddle.w = Math.min(130, W * 0.24);
  paddle.x = W / 2 - paddle.w / 2;
  layoutBricks(); resetBall();
  state = 'playing'; menuEl.classList.add('hidden');
}

document.getElementById('startBtn').onclick = startGame;
window.addEventListener('keydown', e => { keys[e.code] = true; });
window.addEventListener('keyup', e => { keys[e.code] = false; });
canvas.addEventListener('pointermove', e => {
  if (state !== 'playing') return;
  const rect = canvas.getBoundingClientRect();
  paddle.x = Math.max(0, Math.min(W - paddle.w, e.clientX - rect.left - paddle.w / 2));
});

function burst(x, y, color) {
  for (let i = 0; i < 8; i++) {
    const a = Math.random() * Math.PI * 2, s = 50 + Math.random() * 140;
    sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.35, color });
  }
}

let last = performance.now();
function loop(now) {
  const dt = Math.min((now - last) / 1000, 0.04); last = now;
  ctx.fillStyle = '#12151a'; ctx.fillRect(0, 0, W, H);

  if (state === 'playing') {
    if (keys.ArrowLeft || keys.KeyA) paddle.x -= 480 * dt;
    if (keys.ArrowRight || keys.KeyD) paddle.x += 480 * dt;
    paddle.x = Math.max(0, Math.min(W - paddle.w, paddle.x));

    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    if (ball.x - ball.r < 0) { ball.x = ball.r; ball.vx *= -1; ping(260); }
    if (ball.x + ball.r > W) { ball.x = W - ball.r; ball.vx *= -1; ping(260); }
    if (ball.y - ball.r < 0) { ball.y = ball.r; ball.vy *= -1; ping(300); }

    const py = H - 42;
    if (ball.vy > 0 && ball.y + ball.r >= py && ball.y - ball.r <= py + paddle.h && ball.x >= paddle.x && ball.x <= paddle.x + paddle.w) {
      const hit = (ball.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2);
      const speed = Math.hypot(ball.vx, ball.vy);
      ball.vx = hit * speed * 0.78;
      ball.vy = -Math.sqrt(Math.max(12000, speed * speed - ball.vx * ball.vx));
      ball.y = py - ball.r;
      ping(380);
    }

    let aliveCount = 0;
    for (const b of bricks) {
      if (!b.alive) continue;
      aliveCount++;
      if (ball.x + ball.r > b.x && ball.x - ball.r < b.x + b.w && ball.y + ball.r > b.y && ball.y - ball.r < b.y + b.h) {
        b.alive = false;
        ball.vy *= -1;
        score += 10;
        scoreEl.textContent = score;
        burst(b.x + b.w / 2, b.y + b.h / 2, b.color);
        ping(520 + level * 30);
        break;
      }
    }

    if (aliveCount === 0) {
      level++; levelEl.textContent = level;
      layoutBricks(); resetBall();
    }

    if (ball.y > H + 20) {
      lives--; livesEl.textContent = lives;
      ping(140, 0.22);
      if (lives <= 0) {
        state = 'menu';
        menuEl.querySelector('h1').textContent = 'Hết lượt · ' + score + ' điểm';
        menuEl.querySelector('#startBtn').textContent = 'Chơi lại';
        menuEl.classList.remove('hidden');
      } else {
        resetBall();
      }
    }

    for (const b of bricks) {
      if (!b.alive) continue;
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, 5);
      ctx.fill();
    }

    // Paddle
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.roundRect(paddle.x, py, paddle.w, paddle.h, 7);
    ctx.fill();

    // Ball
    ctx.fillStyle = '#f2b705';
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = sparks.length - 1; i >= 0; i--) {
    const p = sparks[i];
    p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    if (p.life <= 0) { sparks.splice(i, 1); continue; }
    ctx.globalAlpha = Math.max(0, p.life / 0.35);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, 4, 4);
    ctx.globalAlpha = 1;
  }

  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
</script>
</body>
</html>`;

export const SEED_GAMES: SeedGameEntry[] = [
  {
    id: 'phi-thuyen-giay',
    slug: 'phi-thuyen-giay',
    title: 'Phi Thuyền Giấy',
    version: '1.0',
    summary: 'Lái phi thuyền giấy né cơn mưa thiên thạch, thu thập mảnh vỡ vàng và chinh phục điểm cao ngay trên trình duyệt.',
    category: 'Hành động',
    controls: 'WASD / Phím mũi tên hoặc kéo chuột / chạm để điều khiển',
    coverUrl: '/src/assets/images/cover_star_glider_1798250633710.jpg',
    coverTheme: 'slate-amber',
    featured: true,
    plays: 142,
    likes: 34,
    htmlFileName: 'phi-thuyen-giay.html',
    htmlContent: STAR_GLIDER_HTML,
  },
  {
    id: 'lat-hinh-thuc-vat',
    slug: 'lat-hinh-thuc-vat',
    title: 'Lật Hình Thực Vật',
    version: '1.0',
    summary: 'Trò chơi rèn trí nhớ tối giản với những viên gạch gốm mộc và âm thanh chuông êm dịu khi tìm đúng từng cặp.',
    category: 'Giải đố',
    controls: 'Nhấn chuột hoặc chạm vào từng ô để lật hình',
    coverUrl: '/src/assets/images/cover_memory_tiles_1798250634159.jpg',
    coverTheme: 'walnut-gold',
    featured: false,
    plays: 89,
    likes: 21,
    htmlFileName: 'lat-hinh-thuc-vat.html',
    htmlContent: MEMORY_TILES_HTML,
  },
  {
    id: 'xep-khoi-toi-gian',
    slug: 'xep-khoi-toi-gian',
    title: 'Xếp Khối Tối Giản',
    version: '1.0',
    summary: 'Bản xếp khối nhịp độ nhanh với bảng màu đá xám, đồng thau và kem ngà cùng bóng gợi ý vị trí rơi.',
    category: 'Giải đố',
    controls: '← → di chuyển, ↑ xoay khối, ↓ hạ nhanh, Space thả thẳng',
    coverUrl: '/src/assets/images/cover_rhythm_blocks_1798250632732.jpg',
    coverTheme: 'obsidian-brass',
    featured: false,
    plays: 118,
    likes: 29,
    htmlFileName: 'xep-khoi-toi-gian.html',
    htmlContent: RHYTHM_BLOCKS_HTML,
  },
  {
    id: 'pha-gach-anh-kim',
    slug: 'pha-gach-anh-kim',
    title: 'Phá Gạch Ánh Kim',
    version: '1.0',
    summary: 'Đỡ quả cầu ánh kim phá vỡ từng hàng gạch nhiều màu sắc. Tốc độ bóng tăng dần qua mỗi màn chơi mới.',
    category: 'Arcade',
    controls: 'Di chuyển chuột, kéo tay hoặc dùng phím ← →',
    coverUrl: '/src/assets/images/cover_brick_breaker_1798250633734.jpg',
    coverTheme: 'graphite-coral',
    featured: false,
    plays: 96,
    likes: 24,
    htmlFileName: 'pha-gach-anh-kim.html',
    htmlContent: BRICK_BREAKER_HTML,
  },
];
