import { describe, expect, it } from 'vitest';
import { astroEnv, BUILD_TIMEOUT, cleanOutput } from './support/project';

// Las compilaciones de prueba tienen que dar la misma salida en local y en la CI. En GitHub
// Actions Astro pinta la salida con colores ANSI («\x1b[1morder\x1b[22m»), y entonces una
// expresión como /\border\b/ deja de encontrar el campo.
describe('build helper for the unit tests', () => {
  it('runs Astro without colors and without the Vitest variables', () => {
    const env = astroEnv({ PATH: '/bin', FORCE_COLOR: '1', VITEST: 'true', VITEST_POOL_ID: '1' });
    expect(env.NO_COLOR).toBe('1');
    expect(env).not.toHaveProperty('FORCE_COLOR');
    expect(Object.keys(env).filter((key) => key.startsWith('VITEST'))).toEqual([]);
    expect(env.PATH).toBe('/bin');
    expect(env.NODE_ENV).toBe('production');
    expect(env.ASTRO_TELEMETRY_DISABLED).toBe('1');
  });

  it('removes ANSI escape codes from the output', () => {
    const output = cleanOutput('\x1b[2m09:36:01\x1b[22m \x1b[1morder\x1b[22m: Too small');
    expect(output).toBe('09:36:01 order: Too small');
    expect(output).toMatch(/\border\b/);
  });

  it('gives every real build at least five minutes, as on a slow CI runner', () => {
    expect(BUILD_TIMEOUT).toBeGreaterThanOrEqual(300_000);
  });
});
