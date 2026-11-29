import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { absoluteUrl } from '../../src/lib/urls';

const site = 'https://example.com';

// Astro expone `site` como `URL | undefined` (Astro.site); la función tiene que aceptar ese valor
// tal cual, sin que la plantilla lo convierta antes.
type SiteArg = Parameters<typeof absoluteUrl>[1];
const asSite = (value: unknown) => value as SiteArg;

describe('absoluteUrl', () => {
  describe('root', () => {
    it('returns the site with a trailing slash for "/"', () => {
      expect(absoluteUrl('/', site)).toBe('https://example.com/');
    });

    it('treats an empty path as the root', () => {
      expect(absoluteUrl('', site)).toBe('https://example.com/');
    });

    it('treats a path made only of slashes as the root', () => {
      expect(absoluteUrl('//', site)).toBe('https://example.com/');
      expect(absoluteUrl('///', 'https://example.com/')).toBe('https://example.com/');
    });
  });

  describe('pages', () => {
    it('adds the trailing slash to a path without it', () => {
      expect(absoluteUrl('/aviso-legal', site)).toBe('https://example.com/aviso-legal/');
    });

    it('keeps a single trailing slash when the path already has it', () => {
      expect(absoluteUrl('/aviso-legal/', site)).toBe('https://example.com/aviso-legal/');
    });

    it('adds the leading slash to a path without it', () => {
      expect(absoluteUrl('aviso-legal', site)).toBe('https://example.com/aviso-legal/');
      expect(absoluteUrl('aviso-legal/', site)).toBe('https://example.com/aviso-legal/');
    });

    it('handles nested paths', () => {
      expect(absoluteUrl('/susurros-de-terror/relatos', site)).toBe(
        'https://example.com/susurros-de-terror/relatos/',
      );
      expect(absoluteUrl('susurros-de-terror/relatos/', site)).toBe(
        'https://example.com/susurros-de-terror/relatos/',
      );
    });

    it('collapses repeated slashes inside and around the path', () => {
      // Una ruta que empieza por «//» no puede tratarse como URL sin protocolo hacia otro host.
      expect(absoluteUrl('//susurros-de-terror//relatos//', site)).toBe(
        'https://example.com/susurros-de-terror/relatos/',
      );
    });

    it('never produces a double slash after the protocol', () => {
      const result = absoluteUrl('/privacidad', 'https://example.com/');
      expect(result).toBe('https://example.com/privacidad/');
      expect(result.slice('https://'.length)).not.toContain('//');
    });

    it('returns a plain string', () => {
      expect(typeof absoluteUrl('/privacidad', site)).toBe('string');
    });
  });

  describe('site', () => {
    it('gives the same result with or without a trailing slash in site', () => {
      expect(absoluteUrl('/aviso-legal', 'https://example.com/')).toBe(
        'https://example.com/aviso-legal/',
      );
      expect(absoluteUrl('/aviso-legal', 'https://example.com')).toBe(
        absoluteUrl('/aviso-legal', 'https://example.com/'),
      );
      expect(absoluteUrl('/', 'https://example.com/')).toBe('https://example.com/');
      expect(absoluteUrl('aviso-legal/', 'https://example.com/')).toBe(
        'https://example.com/aviso-legal/',
      );
    });

    it('changes the result when site changes', () => {
      expect(absoluteUrl('/mic-llorente', 'https://otro-dominio.es')).toBe(
        'https://otro-dominio.es/mic-llorente/',
      );
      expect(absoluteUrl('/', 'https://otro-dominio.es')).toBe('https://otro-dominio.es/');
    });

    it('uses the site of each call, not one remembered from an earlier call', () => {
      // Detecta una implementación que guarda el primer `site` o lo lee de la configuración.
      const first = absoluteUrl('/privacidad', 'https://uno.test');
      const second = absoluteUrl('/privacidad', 'https://dos.test');
      const again = absoluteUrl('/privacidad', 'https://uno.test');
      expect(first).toBe('https://uno.test/privacidad/');
      expect(second).toBe('https://dos.test/privacidad/');
      expect(again).toBe(first);
    });

    it('does not carry any hard-coded domain', () => {
      for (const other of ['https://prueba.test', 'https://otro-dominio.es/']) {
        const result = absoluteUrl('/', other);
        expect(result).not.toContain('example.com');
        expect(result.startsWith(other.replace(/\/$/, ''))).toBe(true);
      }
    });

    it('keeps the protocol and port of site', () => {
      expect(absoluteUrl('/privacidad', 'http://localhost:4321')).toBe(
        'http://localhost:4321/privacidad/',
      );
      expect(absoluteUrl('/', 'http://localhost:4321/')).toBe('http://localhost:4321/');
    });

    it('accepts the URL object that Astro exposes as Astro.site', () => {
      const astroSite = new URL('https://example.com');
      expect(absoluteUrl('/aviso-legal', asSite(astroSite))).toBe(
        'https://example.com/aviso-legal/',
      );
      expect(absoluteUrl('/', asSite(astroSite))).toBe('https://example.com/');
    });

    it('does not modify the URL object it receives', () => {
      const astroSite = new URL('https://example.com/');
      absoluteUrl('/susurros-de-terror/relatos', asSite(astroSite));
      expect(astroSite.href).toBe('https://example.com/');
    });
  });

  describe('missing site', () => {
    it('throws a clear error when site is undefined', () => {
      expect(() => absoluteUrl('/', asSite(undefined))).toThrowError(/site/i);
      expect(() => absoluteUrl('/aviso-legal', asSite(undefined))).toThrowError(/site/i);
    });

    it('throws an Error instance, not a value or a TypeError from inside the function', () => {
      let caught: unknown;
      try {
        absoluteUrl('/', asSite(undefined));
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(Error);
      expect((caught as Error).message).toMatch(/site/i);
      // Un acceso a una propiedad de `undefined` da un TypeError sin mencionar `site`.
      expect((caught as Error).message).not.toMatch(/cannot read propert/i);
    });

    it('throws when site is an empty string', () => {
      expect(() => absoluteUrl('/', '')).toThrowError(/site/i);
    });

    it('throws when site is only whitespace', () => {
      expect(() => absoluteUrl('/', '   ')).toThrowError(/site/i);
    });

    it('throws when site is null', () => {
      expect(() => absoluteUrl('/', asSite(null))).toThrowError(/site/i);
    });

    it('throws when site is not an absolute URL', () => {
      // Sin protocolo el resultado no sería una URL absoluta y el canonical quedaría roto.
      expect(() => absoluteUrl('/', 'example.com')).toThrowError(/site/i);
      expect(() => absoluteUrl('/aviso-legal', '/aviso-legal')).toThrowError(/site/i);
    });
  });

  describe('source', () => {
    it('does not contain the domain (it only lives in site of astro.config)', () => {
      const source = readFileSync(new URL('../../src/lib/urls.ts', import.meta.url), 'utf8');
      expect(source).not.toContain('example.com');
    });
  });
});
