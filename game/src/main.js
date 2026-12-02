// main.js — bootstrap and game loop. Also powers deterministic screenshot
// scenes via ?shot=start|race|duel|finish (used for the bounty dossier
// screenshots): the scene is staged once, then rendered frozen.

import { TRACK } from './track.js';
import { makeRace, startRace, updateRace } from './race.js';
import { makeView, draw } from './render.js';
import { makeAudio } from './audio.js';
import { makeInput } from './input.js';

const canvas = document.getElementById('game');
const race = makeRace();
const view = makeView(canvas);
const audio = makeAudio();

function fitCanvas() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}
fitCanvas();
window.addEventListener('resize', fitCanvas);

const input = makeInput(canvas, (action) => {
  audio.resume();
  if (action === 'start') {
    if (race.state === 'menu' || race.state === 'finished') startRace(race);
  } else if (action === 'restart') {
    if (race.state === 'racing' || race.state === 'countdown') startRace(race);
  } else if (action === 'mute') {
    audio.toggleMute();
  }
});

// --- Screenshot scenes -------------------------------------------------
// Stage a fixed moment, then render it frozen (no simulation steps), so a
// screenshot always shows the same frame.
function stageShot(shot) {
  if (shot === 'start') {
    startRace(race);
    race.countdownMs = 750; // first red light on
    race.countdownStep = 3;
    return true;
  }
  if (shot === 'race' || shot === 'duel') {
    startRace(race);
    race.state = 'racing';
    race.countdownStep = 0;
    race.timeMs = 87250;
    race.playerLapStartMs = 31200;
    race.lap = 2;
    race.lastLapMs = 56120;
    race.bestLapMs = 56120;
    const corner = 300; // a sweeping bend in the east half of the loop
    const spread = shot === 'duel' ? 12 : 14; // keep the whole pack in frame
    race.cars.forEach((car, i) => {
      const sample = (corner - i * spread + TRACK.count) % TRACK.count;
      // Place directly on the track (same math as grid placement).
      const p = TRACK.points[sample];
      const nx = Math.cos(p.angle + Math.PI / 2);
      const ny = Math.sin(p.angle + Math.PI / 2);
      const lateral = [0, -38, 40, -8][i];
      car.x = p.x + nx * lateral;
      car.y = p.y + ny * lateral;
      car.angle = p.angle;
      car.speed = 380 + (3 - i) * 24;
      car.sample = sample;
      car.lap = 1;
      car.sector = Math.floor((sample / TRACK.count) * 8);
      car.progress = TRACK.count + sample;
      car.offTrack = false;
    });
    race.player.speed = shot === 'duel' ? 430 : 395;
    race.position = shot === 'duel' ? 2 : 3;
    // Snap the camera to the player so the first frame is already framed.
    view.camX = 0;
    view.camY = 0;
    return true;
  }
  if (shot === 'finish') {
    startRace(race);
    race.state = 'finished';
    race.timeMs = 182340;
    race.lap = 3;
    race.position = 1;
    race.results = {
      position: 1,
      totalMs: 182340,
      bestLapMs: 58340,
      order: [
        { name: 'YOU', color: '#f59e0b', ms: 182340 },
        { name: 'MIRA', color: '#2dd4bf', ms: 184120 },
        { name: 'JUNO', color: '#a78bfa', ms: 187950 },
        { name: 'KOBO', color: '#4ade80', ms: 192480 },
      ],
    };
    race.cars.forEach((car, i) => {
      car.finished = true;
      car.finishTime = race.results.order[i].ms;
    });
    race.player.speed = 0;
    return true;
  }
  return false;
}

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const frozen = shot ? stageShot(shot) : false;

// --- Main loop ----------------------------------------------------------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, Math.max(0.001, (now - last) / 1000));
  last = now;
  if (!frozen) {
    if (race.state === 'racing') {
      updateRace(race, input.command(), dt, audio);
      const p = race.player;
      audio.update(Math.abs(p.speed) / 560, p.skidding);
    } else if (race.state === 'countdown') {
      updateRace(race, input.command(), dt, audio);
    }
  }
  draw(view, race, frozen ? 0 : dt, now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
