// @vitest-environment node
/**
 * The agent docs stay small, routed, tool-neutral and true to the tree.
 *
 * `AGENTS.md` is the root instruction file for every coding agent (Codex reads it natively;
 * Claude Code reads it through the one-line `CLAUDE.md` import). Area docs live in
 * `docs/features/` and load on demand: through a `.claude/rules/` pointer in Claude Code, and
 * through the root routing table everywhere. These tests keep that split from eroding.
 */
import { existsSync, globSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const ROOT_DOC = 'AGENTS.md';
const CLAUDE_SHIM = 'CLAUDE.md';
const CLAUDE_SHIM_TEXT = '@AGENTS.md\n';
const FEATURES_DIR = 'docs/features';
const RULES_DIR = '.claude/rules';
const NESTED_ROOTS = ['src', 'tests', 'site'] as const;
const ROOT_BUDGET_BYTES = 12 * 1024;
const AREA_BUDGET_BYTES = 16 * 1024;
const POINTER_MAX_BODY_LINES = 3;
const SKIP_DIRS = new Set(['node_modules', '.svelte-kit', 'build', 'paraglide']);

const SCOPED_REF = /`((?:src|tests|site)\/[\w./-]*AGENTS\.md|docs\/features\/[\w.-]+\.md)`/g;
const REPO_PATH = /`((?:src|tests|docs|scripts|static|messages|site)\/[^`\s]+)`/g;
const GLOB_ITEM = /^\s+-\s+(["'])(.+)\1\s*$/;
const NOT_A_LITERAL_PATH = /[{}*<>…]/;

const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');
const bytes = (rel: string): number => statSync(join(ROOT, rel)).size;
const posix = (path: string): string => path.split(sep).join('/');

function codeMapSection(): string {
  const text = read(ROOT_DOC);
  const start = text.indexOf('\n## Code map\n');
  expect(start, 'AGENTS.md has a "## Code map" section').toBeGreaterThan(-1);
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end === -1 ? undefined : end);
}

const childDirs = (rel: string): string[] =>
  readdirSync(join(ROOT, rel), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

function findNamed(name: string, top: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (entry.name === name) found.push(rel);
    }
  };
  if (existsSync(join(ROOT, top))) walk(top);
  return found.sort();
}

const nestedAgentDocs = (): string[] => NESTED_ROOTS.flatMap((top) => findNamed('AGENTS.md', top));

const featureDocs = (): string[] =>
  readdirSync(join(ROOT, FEATURES_DIR))
    .filter((name) => name.endsWith('.md'))
    .map((name) => `${FEATURES_DIR}/${name}`)
    .sort();

const pointerRules = (): string[] =>
  existsSync(join(ROOT, RULES_DIR))
    ? readdirSync(join(ROOT, RULES_DIR))
        .filter((name) => name.endsWith('.md'))
        .map((name) => `${RULES_DIR}/${name}`)
        .sort()
    : [];

const scopedDocs = (): string[] => [...featureDocs(), ...nestedAgentDocs()];
const allDocs = (): string[] => [ROOT_DOC, ...scopedDocs(), ...pointerRules()];
const stem = (rel: string): string => rel.slice(rel.lastIndexOf('/') + 1, -'.md'.length);

function splitFrontMatter(text: string): { front: string[]; body: string } {
  const lines = text.split('\n');
  expect(lines[0], 'a pointer rule starts with front matter').toBe('---');
  const end = lines.indexOf('---', 1);
  expect(end, 'front matter is closed').toBeGreaterThan(0);
  return { front: lines.slice(1, end), body: lines.slice(end + 1).join('\n') };
}

function matchesAnyFile(pattern: string): boolean {
  return globSync(pattern, { cwd: ROOT }).some(
    (hit) =>
      !posix(hit)
        .split('/')
        .some((part) => SKIP_DIRS.has(part)),
  );
}

describe('agent docs', () => {
  it('names every src/lib directory and top-level route entry in the code map', () => {
    const named = new Set(
      [...codeMapSection().matchAll(/`([^`]+)`/g)].flatMap((match) => match[1].split('/')),
    );
    const expected = [...childDirs('src/lib'), ...childDirs('src/routes')];
    expect(expected.filter((dir) => !named.has(dir))).toEqual([]);
  });

  it('keeps the root doc within its budget', () => {
    const size = bytes(ROOT_DOC);
    expect(size, `${ROOT_DOC} is ${size} B: move area rules to a feature doc`).toBeLessThanOrEqual(
      ROOT_BUDGET_BYTES,
    );
  });

  it('keeps CLAUDE.md a one-line import of AGENTS.md', () => {
    expect(read(CLAUDE_SHIM)).toBe(CLAUDE_SHIM_TEXT);
  });

  it('imports nothing from the root doc', () => {
    // Codex does not expand `@path`; Claude Code would load the import at launch.
    const imports = read(ROOT_DOC)
      .split('\n')
      .filter((line) => line.trimStart().startsWith('@'));
    expect(imports).toEqual([]);
  });

  it('uses AGENTS.md, never CLAUDE.md, for nested docs', () => {
    // A directory with its own CLAUDE.md hides its AGENTS.md from Claude Code.
    const nested = [...NESTED_ROOTS, 'docs'].flatMap((top) => findNamed('CLAUDE.md', top));
    expect(nested).toEqual([]);
  });

  it.each(scopedDocs())('keeps %s within its budget', (doc) => {
    const size = bytes(doc);
    expect(size, `${doc} is ${size} B: split it`).toBeLessThanOrEqual(AREA_BUDGET_BYTES);
  });

  it('routes exactly the scoped docs from the root table', () => {
    const routed = new Set([...read(ROOT_DOC).matchAll(SCOPED_REF)].map((match) => match[1]));
    const present = new Set(scopedDocs());
    expect({
      notRouted: [...present].filter((doc) => !routed.has(doc)),
      routedButMissing: [...routed].filter((doc) => !present.has(doc)),
    }).toEqual({ notRouted: [], routedButMissing: [] });
  });

  it('gives every feature doc exactly one pointer rule of the same name', () => {
    expect(pointerRules().map(stem)).toEqual(featureDocs().map(stem));
  });

  it.each(pointerRules())('keeps %s a pointer whose globs match files', (rule) => {
    const { front, body } = splitFrontMatter(read(rule));
    expect(front[0]).toBe('paths:');
    const globs = front
      .slice(1)
      .map((line) => GLOB_ITEM.exec(line)?.[2])
      .filter((glob): glob is string => glob !== undefined);
    expect(globs.length, 'a pointer rule lists at least one quoted glob').toBeGreaterThan(0);
    expect(
      globs.filter((glob) => /[()[\]]/.test(glob)),
      'no (group) or [param] in globs',
    ).toEqual([]);
    expect(globs.filter((glob) => !matchesAnyFile(glob))).toEqual([]);
    const targets = [...body.matchAll(SCOPED_REF)].map((match) => match[1]);
    expect(targets).toEqual([`${FEATURES_DIR}/${stem(rule)}.md`]);
    expect(body.trim().split('\n').length).toBeLessThanOrEqual(POINTER_MAX_BODY_LINES);
  });

  it.each(allDocs())('names only repo paths that exist in %s', (doc) => {
    const missing = [...read(doc).matchAll(REPO_PATH)]
      .map((match) => match[1].split(/#|::|:(?=\d)/, 1)[0].replace(/\/$/, ''))
      .filter((path) => !NOT_A_LITERAL_PATH.test(path) && !existsSync(join(ROOT, path)));
    expect(missing).toEqual([]);
  });

  it('keeps no repo-root memory folder', () => {
    // Claude Code's auto memory lives under ~/.claude/projects/, so a committed memory/ never loads.
    expect(existsSync(join(ROOT, 'memory'))).toBe(false);
  });
});
