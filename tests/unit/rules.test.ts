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
