// car.js — arcade car physics shared by the player and the AI drivers.
// A car has a heading, a forward speed and a lateral drift velocity.
// Steering bites harder at speed, grip bleeds drift away, and leaving
// the asphalt drags the car down and kicks up dust.

import { TRACK, TRACK_HALF_WIDTH, nearestSample } from './track.js';

export const CAR_LENGTH = 46;
export const CAR_WIDTH = 24;

const MAX_SPEED = 560;        // world units / second (~205 km/h on the HUD)
const MAX_REVERSE = 180;
const ACCEL = 420;
const BRAKE = 760;
const REVERSE_ACCEL = 300;
const DRAG = 0.35;            // rolling drag, per second
const OFFTRACK_DRAG = 1.9;    // sand drag, per second
const OFFTRACK_MAX = 260;     // sand speed cap
const GRIP = 6.0;             // how fast lateral drift dies, per second
const HANDBRAKE_GRIP = 1.6;   // drifting keeps the slide alive
const TURN_RATE = 2.6;        // radians / second at full lock and full speed

export function makeCar(x, y, angle, color, name) {
  return {
    x, y, angle,
    speed: 0,          // forward speed along the heading
    driftX: 0, driftY: 0, // lateral slide velocity (world space)
    color, name,
    sample: -1,        // nearest centerline sample
    offTrack: false,
    lap: 0,
    sector: 0,
    progress: 0,       // lap * TRACK.count + sample, for positions
    finished: false,
    finishTime: 0,
    lapStart: 0,
    lastLapMs: 0,
    bestLapMs: 0,
    steerVisual: 0,    // smoothed steering, for the drawn wheels
    skidding: false,
    handbrake: false,
  };
}

// Place a car on the grid: sample `index`, slot `slot` across the track.
export function placeOnGrid(car, index, slot) {
  const p = TRACK.points[((index % TRACK.count) + TRACK.count) % TRACK.count];
  const nx = Math.cos(p.angle + Math.PI / 2);
  const ny = Math.sin(p.angle + Math.PI / 2);
  const lateral = (slot - 1.5) * 44;
  car.x = p.x + nx * lateral;
  car.y = p.y + ny * lateral;
  car.angle = p.angle;
  car.speed = 0;
  car.driftX = 0;
  car.driftY = 0;
  car.sample = index;
  car.lap = 0;
  car.sector = 0;
  car.progress = index;
}

// One physics step. `input` is { throttle: -1..1, steer: -1..1, handbrake }.
export function stepCar(car, input, dt) {
  const grip = input.handbrake ? HANDBRAKE_GRIP : GRIP;
  car.handbrake = input.handbrake;

  // Longitudinal: throttle, brake, reverse, drag.
  if (input.throttle > 0) {
    car.speed += ACCEL * input.throttle * dt;
  } else if (input.throttle < 0) {
    if (car.speed > 12) car.speed -= BRAKE * dt;
    else car.speed -= REVERSE_ACCEL * dt;
  }
  const drag = car.offTrack ? OFFTRACK_DRAG : DRAG;
  car.speed -= car.speed * drag * dt;
  const cap = car.offTrack ? OFFTRACK_MAX : MAX_SPEED;
  if (car.speed > cap) car.speed = cap;
  if (car.speed < -MAX_REVERSE) car.speed = -MAX_REVERSE;
  if (Math.abs(car.speed) < 2 && input.throttle === 0) car.speed = 0;

  // Steering: only bites while moving, weaker at very low speed.
  const speedFactor = Math.min(1, Math.abs(car.speed) / 220);
  const steer = input.steer * TURN_RATE * speedFactor * (car.speed >= 0 ? 1 : -1);
  car.angle += steer * dt;
  car.steerVisual += (input.steer - car.steerVisual) * Math.min(1, dt * 10);

  // Drift: the heading change leaves a lateral slide that grip bleeds off.
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const fwdSpeed = car.speed;
  // Recompose velocity: forward along heading plus leftover lateral slide.
  let vx = fx * fwdSpeed + car.driftX;
  let vy = fy * fwdSpeed + car.driftY;
  // Slide is the part of velocity perpendicular to the heading.
  const along = vx * fx + vy * fy;
  let lx = vx - along * fx;
  let ly = vy - along * fy;
  const decay = Math.exp(-grip * dt);
  lx *= decay;
  ly *= decay;
  car.driftX = lx;
  car.driftY = ly;
  vx = fx * along + lx;
  vy = fy * along + ly;

  car.x += vx * dt;
  car.y += vy * dt;

  // Skid when sliding hard while moving.
  const slide = Math.hypot(lx, ly);
  car.skidding = slide > 60 && Math.abs(car.speed) > 120;

  // Track position: nearest sample, off-track test, lap/sector progress.
  const near = nearestSample(car.x, car.y, car.sample);
  car.sample = near.index;
  car.offTrack = near.dist > TRACK_HALF_WIDTH;
  if (car.offTrack) {
    // Soft wall: push back toward the centerline instead of stopping dead.
    const p = TRACK.points[car.sample];
    const dx = p.x - car.x;
    const dy = p.y - car.y;
    const d = Math.hypot(dx, dy) || 1;
    const push = (near.dist - TRACK_HALF_WIDTH) * 2.2 * dt;
    car.x += (dx / d) * push;
    car.y += (dy / d) * push;
    car.speed *= (1 - 0.4 * dt);
  }
  const sector = Math.floor((car.sample / TRACK.count) * 8);
  // Lap counting: crossing the start line (sample wraps) after sweeping
  // every sector in order.
  if (car.sector === 7 && sector === 0 && car.sample < TRACK.count / 8) {
    car.lap += 1;
  }
  car.sector = sector;
  car.progress = car.lap * TRACK.count + car.sample;
}

// Speed in km/h for the HUD (world units scaled to feel like a race car).
export function speedKmh(car) {
  return Math.round(Math.abs(car.speed) * 0.366);
}
