// ai.js — rival drivers. Each one chases a point ahead on the centerline
// (its own racing line, offset to one side), brakes for corners it can
// see coming, and rubber-bands gently so the field stays close.

import { TRACK, pointAhead, curveAhead } from './track.js';

export function makeDriver(car, skill, lineOffset) {
  return {
    car,
    skill,            // 0..1: top speed share and corner confidence
    lineOffset,       // lateral offset from the centerline, world units
    targetSpeed: 0,
    wobble: Math.random() * Math.PI * 2,
  };
}

// Steer toward a point: returns -1..1.
function steerToward(car, tx, ty) {
  const dx = tx - car.x;
  const dy = ty - car.y;
  const want = Math.atan2(dy, dx);
  let diff = want - car.angle;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  return Math.max(-1, Math.min(1, diff * 2.2));
}

export function driveAI(driver, dt, timeSec, playerProgress) {
  const car = driver.car;
  if (car.finished) return { throttle: 0, steer: 0, handbrake: false };

  // Lookahead grows with speed so the car aims down the road, not at its nose.
  const speed = Math.abs(car.speed);
  const look = 26 + speed * 0.055;
  const target = pointAhead(car.sample, Math.round(look), driver.lineOffset);

  // Corner ahead: brake when the road bends hard within the next stretch.
  const bend = Math.abs(curveAhead(car.sample, 30)) +
    Math.abs(curveAhead(car.sample, 55)) * 0.7;
  let topSpeed = 560 * (0.86 + driver.skill * 0.13);
  if (bend > 0.055) topSpeed *= 0.62;
  else if (bend > 0.03) topSpeed *= 0.8;

  // Rubber-band: a rival far behind the player finds a little extra pace,
  // one far ahead eases off, so the field stays close for a whole race.
  const gap = playerProgress - car.progress;
  if (gap > 260) topSpeed *= 1.07;
  else if (gap < -420) topSpeed *= 0.93;

  // A slow weave on the straights, so rivals do not look glued to a rail.
  const weave = Math.sin(timeSec * 0.7 + driver.wobble) * 12;
  const target2 = pointAhead(car.sample, Math.round(look), driver.lineOffset + weave);

  const steer = steerToward(car, target2.x, target2.y);
  const throttle = speed < topSpeed ? 1 : 0;
  const handbrake = false;

  // If the car is beached off-track, steer back toward the centerline.
  if (car.offTrack) {
    const home = pointAhead(car.sample, 10, 0);
    return { throttle: 0.6, steer: steerToward(car, home.x, home.y), handbrake: false };
  }
  return { throttle, steer, handbrake };
}
