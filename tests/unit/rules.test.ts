import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { root } from './support/project'

// Reglas del repositorio (CLAUDE.md) que se pueden romper sin que falle nada más.

const filesIn = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    return statSync(full).isDirectory() ? filesIn(full) : [full]
  })

describe('repository rules', () => {
  it('writes the domain only in astro.config', () => {
    const config = readFileSync(path.join(root, 'astro.config.mjs'), 'utf8')
    const host = new URL(/site:\s*'([^']+)'/.exec(config)?.[1] ?? '').host
    const withDomain = ['src', 'public']
      .flatMap((dir) => filesIn(path.join(root, dir)))
      .filter((file) => /\.(astro|ts|json|ya?ml|md|css|html|txt)$/.test(file))
      .filter((file) => readFileSync(file, 'utf8').includes(host))
    expect(withDomain).toEqual([])
  })

  it('keeps mockups/ out of git', () => {
    expect(() =>
      execFileSync('git', ['check-ignore', '-q', 'mockups/index.html'], { cwd: root }),
    ).not.toThrow()
  })
})

// Presupuestos de web.md («Rendimiento y accesibilidad»): Lighthouse CI los afirma como error y la
// CI lo ejecuta en cada PR, así que un presupuesto roto hace fallar el PR.
describe('performance budgets', () => {
  it('lighthouserc.json fails on every budget of web.md', () => {
    const config = JSON.parse(readFileSync(path.join(root, 'lighthouserc.json'), 'utf8')) as {
      ci: { assert: { assertMatrix: { assertions: Record<string, [string, object]> }[] } }
    }
    const assertions = Object.assign(
      {},
      ...config.ci.assert.assertMatrix.map((entry) => entry.assertions),
    ) as Record<string, [string, object]>
    expect(assertions).toMatchObject({
      'categories:performance': ['error', { minScore: 0.95 }],
      'categories:seo': ['error', { minScore: 1 }],
      'categories:accessibility': ['error', { minScore: 0.95 }],
      'largest-contentful-paint': ['error', { maxNumericValue: 2500 }],
      'cumulative-layout-shift': ['error', { maxNumericValue: 0.1 }],
      'resource-summary:total:size': ['error', { maxNumericValue: 500 * 1024 }],
    })
  })

  it('lighthouserc.json measures the home, a book page, the author and a story page', () => {
    const config = JSON.parse(readFileSync(path.join(root, 'lighthouserc.json'), 'utf8')) as {
      ci: { collect: { url: string[] } }
    }
    expect(config.ci.collect.url).toEqual([
      '/',
      '/susurros-de-terror/',
      '/mic-llorente/',
      '/relatos/la-foto/',
    ])
    // La página de relato que se mide existe y tiene Short: es la que carga la fachada del vídeo.
    const story = readFileSync(path.join(root, 'src/content/stories/la-foto.md'), 'utf8')
    expect(story).toMatch(/^short:\s*\S+/m)
  })

  it('lighthouserc.json applies every page budget to each measured URL, the story page included', () => {
    const config = JSON.parse(readFileSync(path.join(root, 'lighthouserc.json'), 'utf8')) as {
      ci: {
        collect: { url: string[] }
        assert: {
          assertMatrix: { matchingUrlPattern: string; assertions: Record<string, unknown> }[]
        }
      }
    }
    // Lighthouse CI sirve dist/ en un puerto local cualquiera y compara el patrón con la URL entera.
    const budgets = [
      'categories:performance',
      'categories:seo',
      'categories:accessibility',
      'largest-contentful-paint',
      'cumulative-layout-shift',
      'resource-summary:script:size',
    ]
    expect(config.ci.collect.url).toContain('/relatos/la-foto/')
    for (const url of config.ci.collect.url) {
      const applied = config.ci.assert.assertMatrix
        .filter((entry) =>
          new RegExp(entry.matchingUrlPattern).test(`http://localhost:45678${url}`),
        )
        .flatMap((entry) => Object.keys(entry.assertions))
      expect(applied, url).toEqual(expect.arrayContaining(budgets))
    }
  })

  it('never gives the deploy secrets to a step that installs or builds', () => {
    const deploy = readFileSync(path.join(root, '.woodpecker/deploy.yaml'), 'utf8')
    const steps =
      deploy
        .split(/^steps:$/m)[1]
        ?.split(/^ {2}- name: /m)
        .slice(1) ?? []
    const building = steps.filter((step) => /pnpm (install|build)/.test(step))
    expect(building.length).toBeGreaterThan(0)
    for (const step of building) expect(step).not.toMatch(/from_secret|\*secretos/)
  })

  it('the CI runs pnpm lighthouse after the build and lets it fail the job', () => {
    const ci = readFileSync(path.join(root, '.woodpecker/ci.yaml'), 'utf8')
    expect(ci).toMatch(/pnpm build[\s\S]*pnpm lighthouse/)
    expect(ci).not.toMatch(/failure:\s*ignore/)
  })
})
