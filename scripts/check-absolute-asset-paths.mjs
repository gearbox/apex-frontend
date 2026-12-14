import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const htmlRoots = ['build', '.svelte-kit/output/prerendered/pages'];

/** @param {string} html @returns {string[]} */
export function findRelativeAssetPathIssues(html) {
  const issues = [];

  if (/(?:\.\/|\.\.\/)_app\//.test(html)) {
    issues.push('contains a relative _app asset path');
  }

  if (/new\s+URL\(\s*["']\.["']\s*,/.test(html)) {
    issues.push('computes the application base from the current URL');
  }

  return issues;
}

/** @param {string} directory @returns {string[]} */
function findHtmlFiles(directory) {
  if (!statSync(directory, { throwIfNoEntry: false })?.isDirectory()) return [];

  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return findHtmlFiles(entryPath);
    return entry.isFile() && entry.name.endsWith('.html') ? [entryPath] : [];
  });
}

/** @param {string[]} [roots] @returns {string[]} */
export function checkAbsoluteAssetPaths(roots = htmlRoots) {
  const failures = [];

  for (const root of roots) {
    for (const file of findHtmlFiles(root)) {
      const html = readFileSync(file, 'utf8');
      for (const issue of findRelativeAssetPathIssues(html)) {
        failures.push(`${file}: ${issue}`);
      }
    }
  }

  return failures;
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (invokedPath === import.meta.url) {
  const failures = checkAbsoluteAssetPaths();
  if (failures.length > 0) {
    console.error('Found relative SvelteKit asset paths in built HTML:');
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
  } else {
    console.log('Built HTML uses root-absolute SvelteKit asset paths.');
  }
}
