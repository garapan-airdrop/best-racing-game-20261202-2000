// input.js — keyboard + click input. Arrows/WASD drive, Space drifts,
// Enter starts/restarts, M mutes, R restarts mid-race.

export function makeInput(canvas, onAction) {
  const keys = new Set();
  const input = {
    // Current driving command, recomputed every frame from held keys.
    command() {
      let throttle = 0;
      if (keys.has('ArrowUp') || keys.has('KeyW')) throttle = 1;
      else if (keys.has('ArrowDown') || keys.has('KeyS')) throttle = -1;
      let steer = 0;
      if (keys.has('ArrowLeft') || keys.has('KeyA')) steer -= 1;
      if (keys.has('ArrowRight') || keys.has('KeyD')) steer += 1;
      return {
        throttle,
        steer,
        handbrake: keys.has('Space'),
      };
    },
    clear() {
      keys.clear();
    },
  };

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'Enter') onAction('start');
    if (e.code === 'KeyR') onAction('restart');
    if (e.code === 'KeyM') onAction('mute');
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());
  canvas.addEventListener('pointerdown', () => onAction('start'));

  return input;
}
