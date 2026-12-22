import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { QuranValidator, TRANSLATION_SOURCE } from './index';
import verses from '../data/quran-verses.min.json';

// QuranEnc's terms: text unchanged, publisher and source credited, version stated.
describe('QuranEnc translation', () => {
    const all = verses as Array<{ surah: number; ayah: number; translation: string; translationNotes?: string }>;

    it('every verse has a translation', () => {
        expect(all.filter((v) => !v.translation)).toEqual([]);
    });

    it('every footnote marker in a translation has its footnote', () => {
        const missing = all.filter((v) =>
            (v.translation.match(/\[\d+\]/g) || []).some((m) => !(v.translationNotes || '').includes(m))
        );
        expect(missing.map((v) => `${v.surah}:${v.ayah}`)).toEqual([]);
    });

    it('gives the cited translation unchanged, with its footnotes', () => {
        const q = new QuranValidator().validateAnswer('"إن الله غفور ودود" (2:2)').quotes[0];
        const v = all.find((x) => x.surah === 2 && x.ayah === 2)!;
        expect(q.citedTranslation).toBe(v.translation);
        expect(q.citedTranslationNotes).toBe(v.translationNotes);
    });

    it.each(['docs/index.html', 'docs/about.html', 'README.md'])('%s credits the source and version', (file) => {
        const page = readFileSync(file, 'utf8');
        expect(page).toContain(TRANSLATION_SOURCE.source);
        expect(page).toContain(TRANSLATION_SOURCE.publisher);
        expect(page).toContain(`version ${TRANSLATION_SOURCE.version}`);
    });
});
