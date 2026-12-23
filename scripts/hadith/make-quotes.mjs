// Write test-data/hadith-quotes.json from the IslamicEval 2026 train and dev sets.
// It keeps only the hadith quotes and their labels, not the questions or answers.
// Use: node scripts/hadith/make-quotes.mjs <folder with train_set and dev_set>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('Give the IslamicEval 2026 folder');
const quotes = [];
for (const set of ['train', 'dev'])
    for (const line of readFileSync(join(dir, `${set}_set`, `${set}.jsonl`), 'utf8').split('\n').filter(Boolean)) {
        const r = JSON.parse(line);
        // Offsets count whole characters, not UTF-16 units.
        const chars = Array.from(r.generated_answer);
        for (const a of r.annotations)
            if (a.label === 'Hadith')
                for (const s of a.segments)
                    if (s.type === 'matn')
                        quotes.push({
                            text: chars.slice(s.span_start, s.span_end).join(''),
                            label: s.label,
                            correctable: s.label === 'incorrect' && Array.isArray(a.correction),
                        });
    }
const credit = {
    source: 'IslamicEval 2026 shared task, train and dev sets',
    url: 'https://sites.google.com/view/islamiceval2026/',
    licence: 'CC BY 4.0, https://creativecommons.org/licenses/by/4.0/',
    changes: 'Only the hadith quotes (matn) and their labels are kept. Questions, answers and corrections are left out. The quotes are unchanged. "correctable" is true when the source gives a corrected text for an incorrect quote.',
};
writeFileSync('test-data/hadith-quotes.json', `{"credit":${JSON.stringify(credit, null, 1)},\n"quotes":[\n${quotes.map((q) => JSON.stringify(q)).join(',\n')}\n]}\n`);
console.log(`${quotes.length} quotes`);
