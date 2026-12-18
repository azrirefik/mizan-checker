// data/ is the single source of truth for Quran data. The web app (docs/),
// Chrome extension (extension/) and API (api/) each need their own copy
// because each is deployed from its own folder.
//
//   node scripts/sync-data.mjs          copy data/ into every surface
//   node scripts/sync-data.mjs --check  fail if any copy differs (used in CI)
import { readFileSync, copyFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const COPIES = {
  'data/quran-verses.min.json': ['docs/', 'extension/', 'api/'],
  'data/quran-surahs.min.json': ['docs/'],
};

const check = process.argv.includes('--check');
let stale = 0;
for (const [src, dests] of Object.entries(COPIES)) {
  const srcBuf = readFileSync(join(root, src));
  for (const dir of dests) {
    const dest = join(root, dir, src.split('/').pop());
    const same = existsSync(dest) && readFileSync(dest).equals(srcBuf);
    if (same) continue;
    if (check) {
      console.error(`out of date: ${dir}${src.split('/').pop()} (run npm run sync-data)`);
      stale++;
    } else {
      copyFileSync(join(root, src), dest);
      console.log(`updated ${dir}${src.split('/').pop()}`);
    }
  }
}
if (check && stale) process.exit(1);
if (check) console.log('all data copies match data/');
