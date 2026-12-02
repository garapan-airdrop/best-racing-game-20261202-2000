// track.js — Dustline GP circuit: a closed Catmull-Rom spline through canyon
// control points, sampled into a centerline the cars, the AI and the
// renderer all share. Also owns lap/checkpoint bookkeeping on that line.

export const TRACK_HALF_WIDTH = 88;
export const SECTOR_COUNT = 8;

// Control points of the canyon loop (world units, 2800 x 1900 world).
// Shape: long start straight, fast right kink, hairpin at the east end,
// S-curves through the south, then a sweeping climb back to the straight.
const CONTROL = [
  [420, 620], [760, 420], [1250, 360], [1720, 400], [2100, 560],
  [2320, 900], [2220, 1240], [1900, 1380], [1820, 1650], [1380, 1720],
  [1000, 1560], [700, 1680], [420, 1450], [360, 1020],
];

const SAMPLES_PER_SEGMENT = 48;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (p2[0] - p0[0]) * t +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
      (3 * p1[0] - p0[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (p2[1] - p0[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (3 * p1[1] - p0[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Sample the closed spline into evenly spaced centerline points with a
// heading (angle) and a signed curvature estimate at each point.
function buildCenterline() {
  const raw = [];
  const n = CONTROL.length;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL[(i - 1 + n) % n];
    const p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % n];
    const p3 = CONTROL[(i + 2) % n];
    for (let s = 0; s < SAMPLES_PER_SEGMENT; s++) {
      raw.push(catmullRom(p0, p1, p2, p3, s / SAMPLES_PER_SEGMENT));
    }
  }
  // Resample to even spacing so progress maps linearly to distance.
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1];
    const b = raw[i % raw.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[raw.length];
  const count = 640;
  const step = total / count;
  const points = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const d = i * step;
    while (j < raw.length - 1 && cum[j + 1] < d) j++;
    const a = raw[j];
    const b = raw[(j + 1) % raw.length];
    const seg = cum[j + 1] - cum[j] || 1;
    const t = Math.min(1, Math.max(0, (d - cum[j]) / seg));
    points.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  const out = points.map((p, i) => {
    const prev = points[(i - 1 + count) % count];
    const next = points[(i + 1) % count];
    const angle = Math.atan2(next[1] - prev[1], next[0] - prev[0]);
    const a2 = Math.atan2(points[(i + 4) % count][1] - p[1], points[(i + 4) % count][0] - p[0]);
    let curve = a2 - angle;
    while (curve > Math.PI) curve -= 2 * Math.PI;
    while (curve < -Math.PI) curve += 2 * Math.PI;
    return { x: p[0], y: p[1], angle, curve };
  });
  return { points: out, length: total, count };
}

export const TRACK = buildCenterline();

// World bounds, for the background and the minimap.
export const WORLD = { w: 2800, h: 1900 };

// Index of the centerline sample nearest to (x, y). Searches a window
// around a hint index (the car's last known sample) and falls back to a
// full scan when the hint is stale (teleports, race setup).
export function nearestSample(x, y, hint) {
  const pts = TRACK.points;
  const n = TRACK.count;
  let best = hint >= 0 ? hint : 0;
  let bestD = Infinity;
  const consider = (i) => {
    const p = pts[((i % n) + n) % n];
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) { bestD = d; best = ((i % n) + n) % n; }
  };
  if (hint >= 0) {
    for (let k = -48; k <= 48; k++) consider(hint + k);
    // If the window's best is still far, the hint was wrong: full scan.
    if (bestD > 320 * 320) {
      for (let i = 0; i < n; i += 2) consider(i);
    }
  } else {
    for (let i = 0; i < n; i++) consider(i);
  }
  return { index: best, dist: Math.sqrt(bestD) };
}

// Sector (checkpoint) a sample index belongs to, 0..SECTOR_COUNT-1.
export function sectorOf(index) {
  return Math.floor((index / TRACK.count) * SECTOR_COUNT);
}

// Point on the centerline ahead of a sample, plus a lateral offset
// (positive = left of the driving direction).
export function pointAhead(index, ahead, lateral) {
  const p = TRACK.points[((index + ahead) % TRACK.count + TRACK.count) % TRACK.count];
  const nx = Math.cos(p.angle + Math.PI / 2);
  const ny = Math.sin(p.angle + Math.PI / 2);
  return { x: p.x + nx * lateral, y: p.y + ny * lateral, angle: p.angle };
}

// Curvature a few samples ahead, for AI braking decisions.
export function curveAhead(index, ahead) {
  let sum = 0;
  for (let k = 0; k < 6; k++) {
    sum += TRACK.points[((index + ahead + k) % TRACK.count + TRACK.count) % TRACK.count].curve;
  }
  return sum / 6;
}
