// render.js — draws everything: desert floor, canyon track, cars, skid
// marks, dust, speed lines, HUD (lap, speed, position, time), minimap,
// countdown lights, menu and results. Camera follows the player.

import { TRACK, TRACK_HALF_WIDTH, WORLD, sectorOf } from './track.js';
import { CAR_LENGTH, CAR_WIDTH, speedKmh } from './car.js';
import { TOTAL_LAPS, fmtTime, ordinal } from './race.js';

// Deterministic speckles for the desert floor (seeded, so every run
// paints the same dunes, rocks and cacti).
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261202);
const DECOR = [];
for (let i = 0; i < 260; i++) {
  DECOR.push({
    x: rand() * WORLD.w, y: rand() * WORLD.h,
    r: 2 + rand() * 7, kind: rand() < 0.72 ? 'rock' : 'cactus',
  });
}
const DUNES = [];
for (let i = 0; i < 40; i++) {
  DUNES.push({ x: rand() * WORLD.w, y: rand() * WORLD.h, rx: 90 + rand() * 190, ry: 26 + rand() * 46 });
}

export function makeView(canvas) {
  return {
    canvas,
    ctx: canvas.getContext('2d'),
    camX: 0, camY: 0,
    skid: [],   // {x, y, angle, life}
    dust: [],   // {x, y, vx, vy, life, size}
    shake: 0,
  };
}

function drawCar(ctx, car, timeMs) {
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(2, 4, CAR_LENGTH * 0.55, CAR_WIDTH * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  // Body.
  ctx.fillStyle = car.color;
  roundRect(ctx, -CAR_LENGTH / 2, -CAR_WIDTH / 2, CAR_LENGTH, CAR_WIDTH, 7);
  ctx.fill();
  // Nose stripe and cockpit.
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(CAR_LENGTH / 2 - 12, -CAR_WIDTH / 2 + 3, 9, CAR_WIDTH - 6);
  ctx.fillStyle = '#1f2937';
  roundRect(ctx, -6, -8, 16, 16, 4);
  ctx.fill();
  // Rear wing.
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(-CAR_LENGTH / 2 - 2, -CAR_WIDTH / 2 - 2, 5, CAR_WIDTH + 4);
  // Wheels (front pair steers visually).
  ctx.fillStyle = '#111827';
  const steer = car.steerVisual * 0.35;
  wheel(ctx, 12, -CAR_WIDTH / 2 - 2, steer);
  wheel(ctx, 12, CAR_WIDTH / 2 - 2, steer);
  wheel(ctx, -12, -CAR_WIDTH / 2 - 2, 0);
  wheel(ctx, -12, CAR_WIDTH / 2 - 2, 0);
  ctx.restore();
  // Name tag above rivals.
  if (car.name !== 'YOU') {
    ctx.save();
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillText(car.name, car.x, car.y - CAR_WIDTH);
    ctx.restore();
  }
}

function wheel(ctx, x, y, steer) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(steer);
  ctx.fillRect(-6, -3, 12, 6);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawTrack(ctx) {
  const pts = TRACK.points;
  const n = TRACK.count;
  // Asphalt ribbon.
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.strokeStyle = '#3a3f4a';
  ctx.lineWidth = TRACK_HALF_WIDTH * 2;
  ctx.stroke();
  // Inner asphalt (slightly lighter) for depth.
  ctx.strokeStyle = '#454b58';
  ctx.lineWidth = TRACK_HALF_WIDTH * 2 - 14;
  ctx.stroke();
  // Edge lines: two offset strokes hugging the asphalt.
  ctx.strokeStyle = '#f5f2e8';
  ctx.lineWidth = 3;
  const off = TRACK_HALF_WIDTH - 6;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    pts.forEach((p, i) => {
      const nx = Math.cos(p.angle + Math.PI / 2) * off * side;
      const ny = Math.sin(p.angle + Math.PI / 2) * off * side;
      if (i === 0) ctx.moveTo(p.x + nx, p.y + ny);
      else ctx.lineTo(p.x + nx, p.y + ny);
    });
    ctx.closePath();
    ctx.stroke();
  }
  // Center dashes.
  ctx.strokeStyle = 'rgba(245,242,232,0.55)';
  ctx.lineWidth = 3;
  ctx.setLineDash([26, 34]);
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
  // Start / finish checker band across the track at sample 0.
  const p0 = pts[0];
  const nx = Math.cos(p0.angle + Math.PI / 2);
  const ny = Math.sin(p0.angle + Math.PI / 2);
  const fx = Math.cos(p0.angle);
  const fy = Math.sin(p0.angle);
  const rows = 2, cols = 8;
  const bandW = TRACK_HALF_WIDTH * 2;
  const cellW = bandW / cols;
  const cellL = 16;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = p0.x - nx * TRACK_HALF_WIDTH + nx * (c + 0.5) * cellW + fx * (r - 0.5) * cellL;
      const cy = p0.y - ny * TRACK_HALF_WIDTH + ny * (c + 0.5) * cellW + fy * (r - 0.5) * cellL;
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#111827';
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(p0.angle);
      ctx.fillRect(-cellL / 2, -cellW / 2, cellL, cellW);
      ctx.restore();
    }
  }
}

function drawBackground(ctx, view) {
  const { w, h } = WORLD;
  // Sand base with a warm gradient feel (two flat tones + dunes).
  ctx.fillStyle = '#d9a066';
  ctx.fillRect(-400, -400, w + 800, h + 800);
  ctx.fillStyle = 'rgba(190,130,70,0.5)';
  for (const d of DUNES) {
    ctx.beginPath();
    ctx.ellipse(d.x, d.y, d.rx, d.ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Rocks and cacti (kept off the asphalt: decor far from the line stays).
  for (const d of DECOR) {
    if (d.kind === 'rock') {
      ctx.fillStyle = '#8d6b4a';
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.arc(d.x - d.r * 0.3, d.y - d.r * 0.3, d.r * 0.45, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = '#2f7d32';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(d.x, d.y + 12);
      ctx.lineTo(d.x, d.y - 12);
      ctx.moveTo(d.x, d.y + 2);
      ctx.lineTo(d.x - 8, d.y - 2);
      ctx.moveTo(d.x, d.y + 4);
      ctx.lineTo(d.x + 8, d.y - 4);
      ctx.stroke();
    }
  }
}

function drawParticles(view, dt) {
  const ctx = view.ctx;
  // Skid marks fade slowly.
  view.skid = view.skid.filter((s) => (s.life -= dt * 0.25) > 0);
  ctx.fillStyle = 'rgba(20,16,12,0.5)';
  for (const s of view.skid) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.5, s.life);
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle);
    ctx.fillRect(-7, -2, 14, 4);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  // Dust puffs.
  view.dust = view.dust.filter((d) => (d.life -= dt) > 0);
  for (const d of view.dust) {
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    ctx.fillStyle = `rgba(214,178,132,${Math.min(0.7, d.life * 0.9)})`;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.size * (1.6 - d.life), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawHUD(view, race) {
  const { ctx, canvas } = view;
  const W = canvas.width;
  const p = race.player;
  ctx.save();
  // Top bar.
  ctx.fillStyle = 'rgba(12,10,8,0.72)';
  roundRect(ctx, 12, 12, W - 24, 64, 10);
  ctx.fill();
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`LAP ${race.lap}/${TOTAL_LAPS}`, 28, 52);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${speedKmh(p)} km/h`, W / 2, 54);
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillStyle = '#fbbf24';
  ctx.textAlign = 'right';
  ctx.fillText(ordinal(race.position), W - 28, 44);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillText(fmtTime(race.timeMs), W - 28, 66);
  // Lap times under the bar.
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(248,250,252,0.85)';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillText(`LAST ${fmtTime(race.lastLapMs)}   BEST ${fmtTime(race.bestLapMs)}`, 28, 96);
  // Off-track warning.
  if (p.offTrack && race.state === 'racing') {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fca5a5';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText('OFF TRACK — SAND SLOWS YOU DOWN', W / 2, 128);
  }
  ctx.restore();
}

function drawMinimap(view, race) {
  const { ctx, canvas } = view;
  const size = 168;
  const x0 = canvas.width - size - 16;
  const y0 = canvas.height - size - 16;
  const sx = size / WORLD.w;
  const sy = size / WORLD.h;
  ctx.save();
  ctx.fillStyle = 'rgba(12,10,8,0.72)';
  roundRect(ctx, x0 - 8, y0 - 8, size + 16, size + 16, 10);
  ctx.fill();
  ctx.strokeStyle = '#e8e4d8';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  TRACK.points.forEach((p, i) => {
    const x = x0 + p.x * sx;
    const y = y0 + p.y * sy;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.stroke();
  for (const car of race.cars) {
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.arc(x0 + car.x * sx, y0 + car.y * sy, car === race.player ? 6 : 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}

function drawCountdown(view, race) {
  const { ctx, canvas } = view;
  const W = canvas.width;
  const H = canvas.height;
  ctx.save();
  ctx.textAlign = 'center';
  if (race.countdownStep > 0) {
    ctx.fillStyle = 'rgba(12,10,8,0.55)';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 3; i++) {
      const cx = W / 2 + (i - 1) * 90;
      ctx.beginPath();
      ctx.arc(cx, H / 2 - 40, 34, 0, Math.PI * 2);
      ctx.fillStyle = i < 3 - race.countdownStep + 1 && race.countdownStep <= 3 - i
        ? '#ef4444' : '#334155';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.fillText(race.countdownStep, W / 2, H / 2 + 90);
  } else {
    ctx.fillStyle = '#4ade80';
    ctx.font = 'bold 84px system-ui, sans-serif';
    ctx.fillText('GO!', W / 2, H / 2 + 30);
  }
  ctx.restore();
}

function drawMenu(view) {
  const { ctx, canvas } = view;
  const W = canvas.width;
  const H = canvas.height;
  ctx.save();
  ctx.fillStyle = 'rgba(12,10,8,0.62)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 72px system-ui, sans-serif';
  ctx.fillText('DUSTLINE GP', W / 2, H / 2 - 110);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '24px system-ui, sans-serif';
  ctx.fillText('Canyon Rush — 3 laps, 4 cars, one dusty crown', W / 2, H / 2 - 62);
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText('Arrows / WASD to drive  •  SPACE to drift  •  ENTER to race', W / 2, H / 2 + 10);
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.fillText('Press ENTER or click to start', W / 2, H / 2 + 70);
  ctx.restore();
}

function drawResults(view, race) {
  const { ctx, canvas } = view;
  const W = canvas.width;
  const H = canvas.height;
  const r = race.results;
  ctx.save();
  ctx.fillStyle = 'rgba(12,10,8,0.66)';
  ctx.fillRect(0, 0, W, H);
  const bw = 520;
  const bh = 320;
  const x0 = (W - bw) / 2;
  const y0 = (H - bh) / 2;
  ctx.fillStyle = '#1c1917';
  roundRect(ctx, x0, y0, bw, bh, 14);
  ctx.fill();
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.fillText(r.position === 1 ? 'YOU WIN!' : `FINISHED ${ordinal(r.position)}`, W / 2, y0 + 58);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillText(`Total  ${fmtTime(r.totalMs)}      Best lap  ${fmtTime(r.bestLapMs)}`, W / 2, y0 + 96);
  ctx.textAlign = 'left';
  r.order.forEach((entry, i) => {
    const y = y0 + 140 + i * 34;
    ctx.fillStyle = entry.color;
    ctx.beginPath();
    ctx.arc(x0 + 60, y - 6, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '19px system-ui, sans-serif';
    ctx.fillText(`${i + 1}.  ${entry.name}`, x0 + 84, y);
    ctx.textAlign = 'right';
    ctx.fillText(fmtTime(entry.ms), x0 + bw - 40, y);
    ctx.textAlign = 'left';
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText('Press ENTER to race again', W / 2, y0 + bh - 22);
  ctx.restore();
}

// Main draw. `dt` advances particles; camera eases toward the player.
export function draw(view, race, dt, timeMs) {
  const { ctx, canvas } = view;
  const W = canvas.width;
  const H = canvas.height;
  const p = race.player;

  // Camera: follow the player, look a little ahead of motion.
  const lookX = p.x + Math.cos(p.angle) * 90;
  const lookY = p.y + Math.sin(p.angle) * 90;
  const tx = lookX - W / 2;
  const ty = lookY - H / 2;
  if (view.camX === 0 && view.camY === 0) {
    view.camX = tx;
    view.camY = ty;
  }
  const k = Math.min(1, dt * 5);
  view.camX += (tx - view.camX) * k;
  view.camY += (ty - view.camY) * k;
  const shake = view.shake > 0 ? (view.shake -= dt * 2) * 3 : 0;
  const shX = shake ? (Math.random() - 0.5) * shake : 0;
  const shY = shake ? (Math.random() - 0.5) * shake : 0;

  ctx.clearRect(0, 0, W, H);
  ctx.save();
  ctx.translate(-view.camX + shX, -view.camY + shY);
  drawBackground(ctx, view);
  drawTrack(ctx);

  // Skid marks and dust from driving.
  for (const car of race.cars) {
    if (car.skidding && race.state === 'racing') {
      view.skid.push({ x: car.x - Math.cos(car.angle) * 14, y: car.y - Math.sin(car.angle) * 14, angle: car.angle, life: 1 });
      if (view.skid.length > 400) view.skid.shift();
    }
    if (car.offTrack && Math.abs(car.speed) > 60 && race.state === 'racing') {
      view.dust.push({
        x: car.x - Math.cos(car.angle) * 18, y: car.y - Math.sin(car.angle) * 18,
        vx: (Math.random() - 0.5) * 40, vy: (Math.random() - 0.5) * 40,
        life: 0.9, size: 5 + Math.random() * 6,
      });
      if (view.dust.length > 240) view.dust.shift();
    }
  }
  drawParticles(view, dt);

  // Cars: rivals first, player on top.
  const sorted = [...race.cars].sort((a, b) => (a === p ? 1 : b === p ? -1 : 0));
  for (const car of sorted) drawCar(ctx, car, timeMs);
  ctx.restore();

  // Screen-space overlays.
  if (race.state === 'menu') {
    drawMenu(view);
  } else {
    drawHUD(view, race);
    drawMinimap(view, race);
    if (race.state === 'countdown') drawCountdown(view, race);
    if (race.state === 'finished') drawResults(view, race);
  }
}
