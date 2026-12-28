import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** What a build uses when `VITE_API_BASE_URL` is missing (`src/lib/utils/constants.ts`). */
const DEVELOPMENT_URL = 'http://localhost:8000';

/** Would get every visitor's IP address, and the privacy policy does not name it. */
const FONT_CDN = 'fonts.googleapis.com';

/** A text of the sign-in page. Every build shows it, in every language. */
const SAMPLE_MESSAGE = 'auth_login_subtitle';
const LOCALES = ['en', 'ru', 'sr'];

/** @returns {string[]} */
function sampleTexts() {
  return LOCALES.map((locale) => {
    const file = new URL(`../messages/${locale}.json`, import.meta.url);
    const text = JSON.parse(readFileSync(file, 'utf8'))[SAMPLE_MESSAGE];
    if (!text) throw new Error(`messages/${locale}.json has no ${SAMPLE_MESSAGE}`);
    return text;
  });
}

/**
 * Mistakes that leave the build green: without `VITE_API_BASE_URL` it calls the
 * visitor's own computer, and without the message plugin Paraglide compiles no texts.
 * @param {string} directory @param {string} apiBaseUrl @param {string[]} [texts] @returns {string[]}
 */
export function findProductionBuildIssues(directory, apiBaseUrl, texts = sampleTexts()) {
  const files = readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.(js|css|html)$/.test(file))
    .map((file) => ({ file, code: readFileSync(path.join(directory, file), 'utf8') }));
  const missing = [`"${apiBaseUrl}"`, ...texts].filter(
    (expected) => !files.some(({ code }) => code.includes(expected)),
  );
  return [
    ...[DEVELOPMENT_URL, FONT_CDN].flatMap((forbidden) =>
      files
        .filter(({ code }) => code.includes(forbidden))
        .map(({ file }) => `${file}: contains ${forbidden}`),
    ),
    ...missing.map((expected) => `no file contains ${expected}`),
  ];
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (invokedPath === import.meta.url) {
  const apiBaseUrl = process.argv[2];
  if (!apiBaseUrl) throw new Error('Supply the expected API base URL');
  const issues = findProductionBuildIssues('build', apiBaseUrl);
  if (issues.length > 0) {
    console.error('This build must not go to production:');
    for (const issue of issues) console.error(`- ${issue}`);
    process.exitCode = 1;
  } else {
    console.log(`Production build verified: ${apiBaseUrl}, texts in ${LOCALES.join(', ')}`);
  }
}
