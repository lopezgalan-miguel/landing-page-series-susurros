import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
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

// Presupuestos de web.md («Rendimiento y accesibilidad»), comprobados por Lighthouse CI.
type Assertion = string | [string, Record<string, unknown>?];
type Assertions = Record<string, Assertion>;
interface LighthouseConfig {
  ci?: {
    collect?: {
      staticDistDir?: string;
      url?: string | string[];
      numberOfRuns?: number;
      settings?: Record<string, unknown>;
    };
    assert?: {
      assertions?: Assertions;
      assertMatrix?: { matchingUrlPattern?: string; assertions?: Assertions }[];
    };
    upload?: { target?: string };
  };
}

const readJson = <T>(file: string): T =>
  JSON.parse(readFileSync(path.join(root, file), 'utf8')) as T;

const lighthouseConfig = (): LighthouseConfig => {
  expect(existsSync(path.join(root, 'lighthouserc.json')), 'lighthouserc.json exists').toBe(true);
  return readJson<LighthouseConfig>('lighthouserc.json');
};

// Lighthouse CI sirve dist/ en un puerto libre y lo pone en las URL de collect.url.
const servedUrl = (page: string): string => {
  const url = new URL(page, 'http://localhost');
  url.port = '54321';
  return url.href;
};

// Las afirmaciones que Lighthouse CI aplica a una URL: las de cada entrada de assertMatrix cuyo
// patrón la cubre, o, sin matriz, las de assertions.
const assertionsFor = (config: LighthouseConfig, page: string): [string, Assertion][] => {
  const assert = config.ci?.assert ?? {};
  if (!assert.assertMatrix) return Object.entries(assert.assertions ?? {});
  const url = servedUrl(page);
  return assert.assertMatrix
    .filter((entry) => new RegExp(entry.matchingUrlPattern ?? '.*').test(url))
    .flatMap((entry) => Object.entries(entry.assertions ?? {}));
};

// Nivel y umbrales de cada afirmación con ese nombre, para comparar con el presupuesto.
const budgetsFor = (config: LighthouseConfig, page: string, audit: string) =>
  assertionsFor(config, page)
    .filter(([name]) => name === audit)
    .map(([, value]) => {
      const [level, options = {}] = Array.isArray(value) ? value : [value];
      return { level, minScore: options.minScore, maxNumericValue: options.maxNumericValue };
    });

const measuredPages = ['/', '/susurros-de-terror/', '/mic-llorente/'];

describe('performance budgets', () => {
  it('pnpm lighthouse measures the home, a book and the author on mobile, from dist/, locally', () => {
    const pkg = readJson<{
      scripts?: Record<string, string>;
      devDependencies?: Record<string, string>;
    }>('package.json');
    const script = pkg.scripts?.lighthouse ?? '';
    // Tiene que afirmar los presupuestos (autorun, o collect y assert) y no tragarse el fallo.
    expect(
      /\blhci autorun\b/.test(script) ||
        (/\blhci collect\b/.test(script) && /\blhci assert\b/.test(script)),
      `"lighthouse" asserts the budgets: ${script}`,
    ).toBe(true);
    expect(script).not.toMatch(/\|\||exit 0|--no-assert/);
    expect(pkg.devDependencies?.['@lhci/cli']).toMatch(/^\d+\.\d+\.\d+$/);

    const config = lighthouseConfig();
    const collect = config.ci?.collect ?? {};
    expect(path.normalize(collect.staticDistDir ?? '')).toBe('dist');
    const urls = [collect.url ?? []].flat().map((url) => new URL(url, 'http://localhost').pathname);
    expect(urls.toSorted()).toEqual(measuredPages.toSorted());
    expect(collect.numberOfRuns).toBeGreaterThan(1);
    // Móvil con la red y la CPU lentas que Lighthouse simula por defecto: sin preset de escritorio,
    // sin pantalla de escritorio y sin quitar la limitación.
    const settings = collect.settings ?? {};
    expect(settings.preset).toBeUndefined();
    expect(settings.formFactor ?? 'mobile').toBe('mobile');
    expect(settings.screenEmulation).toBeUndefined();
    expect(settings.throttling).toBeUndefined();
    expect(['simulate', 'devtools']).toContain(settings.throttlingMethod ?? 'simulate');

    // Los informes se quedan en .lighthouseci/, fuera de git, y nada lleva el dominio.
    expect(config.ci?.upload?.target ?? 'filesystem').toBe('filesystem');
    const site = /site:\s*'([^']+)'/.exec(
      readFileSync(path.join(root, 'astro.config.mjs'), 'utf8'),
    );
    expect(readFileSync(path.join(root, 'lighthouserc.json'), 'utf8')).not.toContain(
      new URL(site?.[1] ?? '').host,
    );
    expect(() =>
      execFileSync('git', ['check-ignore', '-q', '.lighthouseci/report.html'], { cwd: root }),
    ).not.toThrow();
  });

  it('fails the home, a book and the author when a budget of web.md is broken', () => {
    const config = lighthouseConfig();
    const budgets: [string, Record<string, number>][] = [
      ['categories:performance', { minScore: 0.95 }],
      ['categories:seo', { minScore: 1 }],
      ['categories:accessibility', { minScore: 0.95 }],
      ['largest-contentful-paint', { maxNumericValue: 2500 }],
      ['cumulative-layout-shift', { maxNumericValue: 0.1 }],
      ['resource-summary:script:size', { maxNumericValue: 10 * 1024 }],
    ];
    for (const page of measuredPages) {
      const pageBudgets =
        page === '/'
          ? [...budgets, ['resource-summary:total:size', { maxNumericValue: 500 * 1024 }] as const]
          : budgets;
      for (const [audit, threshold] of pageBudgets)
        expect(budgetsFor(config, page, audit), `${page} ${audit}`).toContainEqual({
          level: 'error',
          minScore: undefined,
          maxNumericValue: undefined,
          ...threshold,
        });
    }
  });
});

// Pasos de cada job de un workflow, leídos por su sangría (no hay parser de YAML en el proyecto):
// los jobs a dos espacios y los pasos a seis. `commands` son las líneas de `run`, de una línea o de
// bloque (`run: |`).
interface Step {
  text: string;
  commands: string[];
}
interface Job {
  name: string;
  header: string;
  steps: Step[];
}

const commandsOf = (step: string): string[] => {
  const run = /^[ \t]*run:[ \t]*(.*)$/m.exec(step);
  if (!run) return [];
  const inline = (run[1] ?? '').trim();
  if (!/^[|>][-+]?$/.test(inline)) return [inline.replace(/^(['"])(.*)\1$/, '$2')];
  const lines: string[] = [];
  for (const line of step
    .slice(run.index + run[0].length)
    .split('\n')
    .slice(1)) {
    if (line.trim() === '') continue;
    if (/^ {0,9}\S/.test(line)) break;
    lines.push(line.trim());
  }
  return lines;
};

const workflowJobs = (file: string): Job[] => {
  const yaml = readFileSync(path.join(root, file), 'utf8').replace(/^\s*#.*$/gm, '');
  const jobs = yaml.split(/^jobs:[ \t]*$/m)[1] ?? '';
  return jobs
    .split(/^ {2}(?=[\w-]+:[ \t]*$)/m)
    .slice(1)
    .map((chunk) => {
      const [header = '', ...steps] = chunk.split(/^ {6}- /m);
      return {
        name: header.split(':')[0] ?? '',
        header,
        steps: steps.map((text) => ({ text, commands: commandsOf(text) })),
      };
    });
};

const runsCommand = (step: Step, command: string) => step.commands.includes(command);

describe('CI budgets', () => {
  it('ci.yml runs pnpm lighthouse on every PR, after the build in the same job, and lets it fail the job', () => {
    const ci = readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
    // Corre en cada PR, no solo al hacer push a develop.
    expect(ci).toMatch(/^on:[\s\S]*?^ {2}pull_request:/m);

    const job = workflowJobs('.github/workflows/ci.yml').find((candidate) =>
      candidate.steps.some((step) => runsCommand(step, 'pnpm lighthouse')),
    );
    expect(job, 'a job with a step that runs exactly "pnpm lighthouse"').toBeDefined();
    if (!job) return;
    const build = job.steps.findIndex((step) => runsCommand(step, 'pnpm build'));
    const lighthouse = job.steps.findIndex((step) => runsCommand(step, 'pnpm lighthouse'));
    expect(build, 'the same job builds dist/ first').toBeGreaterThan(-1);
    expect(lighthouse).toBeGreaterThan(build);

    // Un presupuesto roto hace fallar el job: el paso no se salta en los PR ni se traga el error.
    const step = job.steps[lighthouse]?.text ?? '';
    expect(job.header).not.toMatch(/^\s*(?:if|continue-on-error):/m);
    expect(step).not.toMatch(/^\s*continue-on-error:/m);
    const condition = /^\s*if:\s*(.+)$/m.exec(step)?.[1]?.trim();
    if (condition) expect(condition).toMatch(/^(?:\$\{\{\s*)?(?:success|always)\(\)(?:\s*\}\})?$/);
    expect(job.steps[lighthouse]?.commands.join('\n')).not.toMatch(/\|\||\bexit 0\b|set \+e/);
  });

  it('ci.yml uploads the .lighthouseci/ report when the job fails, with no secrets or tokens', () => {
    const ci = readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
    const job = workflowJobs('.github/workflows/ci.yml').find((candidate) =>
      candidate.steps.some((step) => runsCommand(step, 'pnpm lighthouse')),
    );
    const steps = job?.steps ?? [];
    const lighthouse = steps.findIndex((step) => runsCommand(step, 'pnpm lighthouse'));
    const upload = steps.findIndex(
      (step) =>
        /uses:\s*actions\/upload-artifact@/.test(step.text) && /\.lighthouseci/.test(step.text),
    );
    expect(
      upload,
      'an upload-artifact step for .lighthouseci/ in the Lighthouse job',
    ).toBeGreaterThan(-1);
    expect(upload, 'the upload comes after "pnpm lighthouse"').toBeGreaterThan(lighthouse);
    const text = steps[upload]?.text ?? '';
    expect(text).toMatch(/^\s*if:\s*(?:\$\{\{\s*)?(?:failure|always)\(\)/m);
    expect(text).toMatch(/^\s*path:\s*\.lighthouseci\/?\s*$/m);
    // El informe de Playwright se sigue subiendo, y Lighthouse CI no sube nada fuera ni usa tokens.
    expect(ci).toMatch(/path:\s*playwright-report\//);
    expect(ci).not.toMatch(/secrets\.|LHCI_[A-Z_]*TOKEN/);
  });
});
