import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repositoryRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDirectory = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const gameSourceDirectory = join(repositoryRoot, 'game');
const screenshotsSourceDirectory = join(repositoryRoot, 'screenshots');
const gameOutputDirectory = join(outputDirectory, 'game');
const screenshotsOutputDirectory = join(outputDirectory, 'screenshots');

mkdirSync(outputDirectory, { recursive: true });
cpSync(gameSourceDirectory, gameOutputDirectory, { recursive: true });
cpSync(screenshotsSourceDirectory, screenshotsOutputDirectory, { recursive: true });

const dossier = buildDossier(outputDirectory, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648
});
writeFileSync(join(outputDirectory, 'dossier.json'), dossier);
