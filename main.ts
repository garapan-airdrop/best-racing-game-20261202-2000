// main.ts — Dustline GP entrypoint for the make.fun grader (Node 22, stdlib only).
// Copies game/ and screenshots/ into the output directory, then writes
// /output/dossier.json with make.fun's own buildDossier, byte for byte
// what the scorer computes from the same files. Deterministic: run it
// twice and the dossier bytes are identical.
//
// Usage: node main.ts            (writes to /output)
//        MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const gameDir = join(repoRoot, 'game');
const shotsDir = join(repoRoot, 'screenshots');
if (!existsSync(gameDir)) throw new Error(`no game/ directory at ${gameDir}`);
if (!existsSync(shotsDir)) throw new Error(`no screenshots/ directory at ${shotsDir}`);

// Start from a clean output directory so stale files can never leak in.
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

// Copy the playable game and its renders into the output directory.
cpSync(gameDir, join(outDir, 'game'), { recursive: true });
cpSync(shotsDir, join(outDir, 'screenshots'), { recursive: true });

// The dossier the scorer will recompute from these same files.
const dossier = buildDossier(outDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(outDir, 'dossier.json'), dossier);

console.log(`dossier written: ${join(outDir, 'dossier.json')} (${dossier.length} bytes)`);
