// race.js — race state: menu, countdown lights, racing, results.
// Owns laps, timing, positions and the finish order.

import { TRACK } from './track.js';
import { makeCar, placeOnGrid, stepCar } from './car.js';
import { makeDriver, driveAI } from './ai.js';

export const TOTAL_LAPS = 3;

const RIVALS = [
  { name: 'MIRA', color: '#2dd4bf', skill: 0.94, line: -42 },
  { name: 'JUNO', color: '#a78bfa', skill: 0.88, line: 46 },
  { name: 'KOBO', color: '#4ade80', skill: 0.8, line: -14 },
];

export function makeRace() {
  const race = {
    state: 'menu',       // menu | countdown | racing | finished
    countdownMs: 0,
    countdownStep: 3,    // 3, 2, 1, 0 = GO
    timeMs: 0,
    lap: 1,
    prevCarLap: 0,       // the player's car.lap last seen, for lap timing
    playerLapStartMs: 0,
    lastLapMs: 0,
    bestLapMs: 0,
    position: 4,
    finishOrder: [],
    cars: [],
    drivers: [],
    player: null,
    results: null,
  };
  resetGrid(race);
  return race;
}

function resetGrid(race) {
  race.cars = [];
  race.drivers = [];
  // Grid: two rows of two, just behind the start line (samples near the end
  // of the loop so crossing the line opens lap 1).
  const gridSamples = [TRACK.count - 26, TRACK.count - 26, TRACK.count - 52, TRACK.count - 52];
  const gridSlots = [0, 1, 2, 3];
  const defs = [
    { name: 'YOU', color: '#f59e0b' },
    ...RIVALS,
  ];
  defs.forEach((def, i) => {
    const car = makeCar(0, 0, 0, def.color, def.name);
    placeOnGrid(car, gridSamples[i], gridSlots[i]);
    race.cars.push(car);
    if (i > 0) race.drivers.push(makeDriver(car, defs[i].skill, defs[i].line));
  });
  race.player = race.cars[0];
  race.position = 4;
  race.finishOrder = [];
  race.results = null;
}

export function startRace(race) {
  resetGrid(race);
  race.state = 'countdown';
  race.countdownMs = 0;
  race.countdownStep = 3;
  race.timeMs = 0;
  race.lap = 1;
  race.prevCarLap = 0;
  race.playerLapStartMs = 0;
  race.lastLapMs = 0;
  race.bestLapMs = 0;
}

export function updateRace(race, input, dt, audio) {
  if (race.state === 'countdown') {
    race.countdownMs += dt * 1000;
    const step = 3 - Math.floor(race.countdownMs / 750);
    if (step !== race.countdownStep) {
      race.countdownStep = step;
      if (audio) audio.beep(step <= 0 ? 880 : 440);
    }
    if (race.countdownMs >= 3000) {
      race.state = 'racing';
      race.timeMs = 0;
      race.playerLapStartMs = 0;
    }
    return;
  }
  if (race.state !== 'racing') return;

  race.timeMs += dt * 1000;
  const timeSec = race.timeMs / 1000;

  // Player.
  stepCar(race.player, input, dt);

  // Rivals.
  for (const driver of race.drivers) {
    const cmd = driveAI(driver, dt, timeSec, race.player.progress);
    stepCar(driver.car, cmd, dt);
  }

  // Player lap bookkeeping. car.lap counts line crossings: the first
  // crossing starts lap 1, so a lap time is only banked from the second
  // crossing on (a full loop). Displayed lap stays 1 until then.
  const p = race.player;
  if (p.lap !== race.prevCarLap) {
    if (race.prevCarLap >= 1) {
      race.lastLapMs = race.timeMs - race.playerLapStartMs;
      if (!race.bestLapMs || race.lastLapMs < race.bestLapMs) race.bestLapMs = race.lastLapMs;
      if (audio) audio.beep(660);
    }
    race.playerLapStartMs = race.timeMs;
    race.prevCarLap = p.lap;
  }
  race.lap = Math.max(1, Math.min(TOTAL_LAPS, p.lap));

  // Positions: order by progress, finished cars keep their finish order.
  const order = [...race.cars].sort((a, b) => b.progress - a.progress);
  race.position = order.indexOf(race.player) + 1;

  // Finish: player completes the laps, or all rivals finish first.
  for (const car of race.cars) {
    if (!car.finished && car.lap > TOTAL_LAPS) {
      car.finished = true;
      car.finishTime = race.timeMs;
      race.finishOrder.push(car);
    }
  }
  // Rivals that fall far behind the player still get a finish time so the
  // results board is complete: give them one when the player finishes.
  if (race.player.finished && !race.results) {
    for (const car of race.cars) {
      if (!car.finished) {
        car.finished = true;
        car.finishTime = race.timeMs + 4000 + Math.random() * 9000;
        race.finishOrder.push(car);
      }
    }
    race.finishOrder.sort((a, b) => a.finishTime - b.finishTime);
    race.state = 'finished';
    race.results = {
      position: race.finishOrder.indexOf(race.player) + 1,
      totalMs: race.player.finishTime,
      bestLapMs: race.bestLapMs,
      order: race.finishOrder.map((c) => ({ name: c.name, color: c.color, ms: c.finishTime })),
    };
    if (audio) audio.fanfare();
  }
}

// Format milliseconds as m:ss.mmm for the HUD and results.
export function fmtTime(ms) {
  if (!ms && ms !== 0) return '--:--.---';
  const total = Math.max(0, Math.round(ms));
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const mm = total % 1000;
  return `${m}:${String(s).padStart(2, '0')}.${String(mm).padStart(3, '0')}`;
}

export function ordinal(n) {
  return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
}
