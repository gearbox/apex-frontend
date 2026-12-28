// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findProductionBuildIssues } from '../../scripts/check-production-build.mjs';

interface WorkerConfig {
  name: string;
  workers_dev?: boolean;
  preview_urls?: boolean;
  routes?: { pattern: string; custom_domain?: boolean }[];
}

const root = path.resolve(import.meta.dirname, '../..');
const read = (file: string): WorkerConfig & { env: Record<string, WorkerConfig> } =>
  ts.parseConfigFileTextToJson(file, readFileSync(path.join(root, file), 'utf8')).config;

const app = read('wrangler.jsonc');
const site = read('site/wrangler.jsonc');

describe('production Workers', () => {
  it.each([
    ['the app', app.env['synthara-production'], 'apex-synthara', 'studio.synthara.app'],
    ['the landing page', site.env['production'], 'synthara-site', 'synthara.app'],
  ])('%s answers only on its own domain', (_, worker, name, domain) => {
    expect(worker).toEqual({
      name,
      workers_dev: false,
      preview_urls: false,
      routes: [{ pattern: domain, custom_domain: true }],
    });
  });

  it('are never the target of a deploy without --env', () => {
    for (const config of [app, site]) {
      expect(config.name).toMatch(/-staging$/);
      expect(config.routes).toBeUndefined();
    }
    expect(app.env['synthara']).toEqual({ name: 'apex-synthara-staging' });
  });
});

it('the build downloads no translation plugin: a failed download leaves the app without texts', () => {
  const { modules } = JSON.parse(
    readFileSync(path.join(root, 'project.inlang/settings.json'), 'utf8'),
  ) as { modules: string[] };
  expect(modules).toHaveLength(1);
  for (const module of modules) expect(existsSync(path.join(root, module))).toBe(true);
});

describe('findProductionBuildIssues', () => {
  const api = 'https://api.synthara.app';
  const texts = ['Sign in', 'Войти'];
  let directory: string;
  const issuesOf = (code: string) => {
    mkdirSync(path.join(directory, '_app'), { recursive: true });
    writeFileSync(path.join(directory, '_app/chunk.js'), code);
    return findProductionBuildIssues(directory, api, texts);
  };

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'production-build-'));
  });
  afterEach(() => rmSync(directory, { recursive: true }));

  it('accepts the right address and every language', () => {
    expect(issuesOf(`const a="${api}",b="Sign in",c="Войти";`)).toEqual([]);
  });

  it('refuses a build that fell back to localhost', () => {
    expect(issuesOf('const a="http://localhost:8000",b="Sign in",c="Войти";')).toEqual([
      expect.stringContaining('contains http://localhost:8000'),
      `no file contains "${api}"`,
    ]);
  });

  it('refuses a build for another API', () => {
    expect(issuesOf(`const a="${api}.example",b="Sign in",c="Войти";`)).toEqual([
      `no file contains "${api}"`,
    ]);
  });

  it('refuses a build without the texts of one language', () => {
    expect(issuesOf(`const a="${api}",b="Sign in";`)).toEqual(['no file contains Войти']);
  });

  it('refuses fonts from a CDN', () => {
    expect(
      issuesOf(`const a="${api}",b="Sign in",c="Войти",d="https://fonts.googleapis.com/css2";`),
    ).toEqual([expect.stringContaining('contains fonts.googleapis.com')]);
  });

  it.each(['app.css', 'index.html'])('looks for them in %s too', (file) => {
    writeFileSync(path.join(directory, file), '@import "https://fonts.googleapis.com/css2";');
    expect(issuesOf(`const a="${api}",b="Sign in",c="Войти";`)).toEqual([
      `${file}: contains fonts.googleapis.com`,
    ]);
  });

  it('finds its own sample in the message files', () => {
    mkdirSync(path.join(directory, 'empty'));
    expect(findProductionBuildIssues(path.join(directory, 'empty'), api)).toHaveLength(4);
  });
});
