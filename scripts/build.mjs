import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const target = new URL('temperature-thermometer-card.js', root);

export async function buildCard({ minify = true } = {}) {
  const { outputFiles } = await build({
    absWorkingDir: fileURLToPath(root),
    entryPoints: ['temperature-thermometer-card_src.js'],
    bundle: true,
    format: 'iife',
    target: 'es2020',
    minify,
    write: false,
    banner: {
      js: '/*! Temperature Thermometer Card | SPDX-License-Identifier: GPL-3.0-only\n' +
        ' * Source and license: https://github.com/VitisEK/temperature-thermometer-card */',
    },
  });
  return outputFiles[0].text;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = await buildCard();
  if (process.argv.includes('--check')) {
    if (output !== await readFile(target, 'utf8')) {
      console.error('temperature-thermometer-card.js is out of date. Run npm run build.');
      process.exitCode = 1;
    }
  } else {
    await writeFile(target, output);
  }
}
