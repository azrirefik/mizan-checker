// Entry for the browser bundle served at azri.work/mizan-checker/mizan.js.
// Same engine as the npm package, with the verse data built in, exposed as
// window.Mizan. Build with: npm run build:browser
export { QuranValidator } from './validator';
export { default as TRANSLATION_SOURCE } from '../data/translation-source.json';
