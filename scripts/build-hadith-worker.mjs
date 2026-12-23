// Builds docs/mizan-hadith.js, the worker of the Hadith page.
//
//   npm run build:browser   (docs/mizan.js, then this)
//
// The Quran engine imports its data from data/. Here those files become empty
// lists, and the worker fills them from the files the site already has.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const OUT = 'docs/mizan-hadith.js';

await build({
  entryPoints: ['src/hadith/worker.ts'],
  outfile: OUT,
  bundle: true,
  format: 'iife',
  minify: true,
  charset: 'utf8',
  target: 'es2020',
  plugins: [
    {
      name: 'quran-data-from-the-site',
      setup(b) {
        b.onLoad({ filter: /[\\/]data[\\/]quran-(verses|surahs)\.min\.json$/ }, () => ({ contents: 'export default []', loader: 'js' }));
      },
    },
  ],
});

// The page and the service worker name the exact build, so a new page never
// runs with an old worker from a cache.
const hash = createHash('sha256').update(readFileSync(OUT)).digest('hex').slice(0, 12);
for (const file of ['docs/hadith.html', 'docs/sw.js']) {
  const text = readFileSync(file, 'utf8');
  const next = text.replace(/mizan-hadith\.js\?v=\w+/g, `mizan-hadith.js?v=${hash}`);
  if (!next.includes(`mizan-hadith.js?v=${hash}`)) throw new Error(`${file} does not name mizan-hadith.js?v=`);
  if (next !== text) writeFileSync(file, next);
}
console.log(`${OUT} ${hash}`);
