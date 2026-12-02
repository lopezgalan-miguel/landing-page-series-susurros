import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { root } from './support/project';

// Reglas del repositorio (CLAUDE.md) que se pueden romper sin que falle nada más.

const filesIn = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? filesIn(full) : [full];
  });

describe('repository rules', () => {
  it('writes the domain only in astro.config', () => {
    const config = readFileSync(path.join(root, 'astro.config.mjs'), 'utf8');
    const host = new URL(/site:\s*'([^']+)'/.exec(config)?.[1] ?? '').host;
    const withDomain = ['src', 'public']
      .flatMap((dir) => filesIn(path.join(root, dir)))
      .filter((file) => /\.(astro|ts|json|ya?ml|md|css|html|txt)$/.test(file))
      .filter((file) => readFileSync(file, 'utf8').includes(host));
    expect(withDomain).toEqual([]);
  });

  it('keeps mockups/ out of git', () => {
    expect(() =>
      execFileSync('git', ['check-ignore', '-q', 'mockups/index.html'], { cwd: root }),
    ).not.toThrow();
  });
});

// Presupuestos de web.md («Rendimiento y accesibilidad»): Lighthouse CI los afirma como error y la
// CI lo ejecuta en cada PR, así que un presupuesto roto hace fallar el PR.
describe('performance budgets', () => {
  it('lighthouserc.json fails on every budget of web.md', () => {
    const config = JSON.parse(readFileSync(path.join(root, 'lighthouserc.json'), 'utf8')) as {
      ci: { assert: { assertMatrix: { assertions: Record<string, [string, object]> }[] } };
    };
    const assertions = Object.assign(
      {},
      ...config.ci.assert.assertMatrix.map((entry) => entry.assertions),
    ) as Record<string, [string, object]>;
    expect(assertions).toMatchObject({
      'categories:performance': ['error', { minScore: 0.95 }],
      'categories:seo': ['error', { minScore: 1 }],
      'categories:accessibility': ['error', { minScore: 0.95 }],
      'largest-contentful-paint': ['error', { maxNumericValue: 2500 }],
      'cumulative-layout-shift': ['error', { maxNumericValue: 0.1 }],
      'resource-summary:total:size': ['error', { maxNumericValue: 500 * 1024 }],
    });
  });

  it('the CI runs pnpm lighthouse after the build and lets it fail the job', () => {
    const ci = readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
    expect(ci).toMatch(/pnpm build[\s\S]*run: pnpm lighthouse/);
    expect(ci).not.toMatch(/continue-on-error/);
  });
});
