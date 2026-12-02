import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { otherBookOf } from '../../src/lib/books';
import { amazonLink } from '../../src/lib/links';
import { plainText, richTextParts } from '../../src/lib/rich-text';
import { allowedBots, robotsTxt } from '../../src/lib/robots';
import { absoluteUrl } from '../../src/lib/urls';
import { root } from './support/project';

describe('absoluteUrl', () => {
  it('builds the canonical from site, always with a trailing slash', () => {
    expect(absoluteUrl('/', 'https://uno.test')).toBe('https://uno.test/');
    expect(absoluteUrl('/libro', 'https://uno.test/')).toBe('https://uno.test/libro/');
  });

  it('fails without site', () => {
    expect(() => absoluteUrl('/', undefined)).toThrow();
  });
});

describe('amazonLink', () => {
  const book = {
    title: 'Libro',
    editions: [
      { format: 'kindle' as const, url: 'https://www.amazon.es/dp/A' },
      { format: 'paperback' as const, url: 'https://www.amazon.es/dp/B' },
    ],
  };

  it('gives the first edition or the requested format', () => {
    expect(amazonLink(book)).toBe('https://www.amazon.es/dp/A');
    expect(amazonLink(book, 'paperback')).toBe('https://www.amazon.es/dp/B');
  });

  it('fails for a format the book does not have', () => {
    expect(() => amazonLink(book, 'hardcover')).toThrow();
  });
});

describe('amazonLink attribution', () => {
  const editions = [
    { format: 'kindle' as const, url: 'https://www.amazon.es/dp/A' },
    { format: 'paperback' as const, url: 'https://www.amazon.es/dp/B' },
  ];
  const tagged = {
    title: 'Libro',
    editions,
    attribution: {
      card: 'maas=card1&ref_=aa_maas&tag=maas',
      closing: 'maas=closing1&ref_=aa_maas&tag=maas',
    },
  };

  it('adds the tag parameters of the position to the edition URL', () => {
    expect(amazonLink(tagged, 'kindle', 'card')).toBe(
      'https://www.amazon.es/dp/A?maas=card1&ref_=aa_maas&tag=maas',
    );
    const url = new URL(amazonLink(tagged, 'kindle', 'card'));
    expect(`${url.origin}${url.pathname}`).toBe('https://www.amazon.es/dp/A');
    expect([...url.searchParams.entries()]).toEqual([
      ['maas', 'card1'],
      ['ref_', 'aa_maas'],
      ['tag', 'maas'],
    ]);
    const paperback = new URL(amazonLink(tagged, 'paperback', 'closing'));
    expect(paperback.pathname).toBe('/dp/B');
    expect(paperback.searchParams.get('maas')).toBe('closing1');
  });

  it('uses the first edition when there is no format, and still tags it', () => {
    const url = new URL(amazonLink(tagged, undefined, 'card'));
    expect(url.pathname).toBe('/dp/A');
    expect(url.searchParams.get('maas')).toBe('card1');
  });

  it('gives different URLs for card and closing of the same book', () => {
    const card = amazonLink(tagged, 'kindle', 'card');
    const closing = amazonLink(tagged, 'kindle', 'closing');
    expect(card).not.toBe(closing);
    expect(card).toContain('maas=card1');
    expect(card).not.toContain('closing1');
    expect(closing).toContain('maas=closing1');
    expect(closing).not.toContain('card1');
    // Sin efectos: la colección no cambia y repetir la llamada da lo mismo.
    expect(amazonLink(tagged, 'kindle', 'card')).toBe(card);
    expect(editions[0]?.url).toBe('https://www.amazon.es/dp/A');
  });

  it('keeps the parameters the edition URL already has', () => {
    const book = {
      title: 'Libro',
      editions: [{ format: 'kindle' as const, url: 'https://www.amazon.es/dp/A?th=1' }],
      attribution: { card: 'tag=maas' },
    };
    const url = new URL(amazonLink(book, 'kindle', 'card'));
    expect(url.searchParams.get('th')).toBe('1');
    expect(url.searchParams.get('tag')).toBe('maas');
    expect(url.pathname).toBe('/dp/A');
    // La etiqueta va en la consulta, nunca detrás de un fragmento.
    const withHash = {
      ...book,
      editions: [{ format: 'kindle' as const, url: 'https://www.amazon.es/dp/A#detalles' }],
    };
    const hashed = new URL(amazonLink(withHash, 'kindle', 'card'));
    expect(hashed.searchParams.get('tag')).toBe('maas');
    expect(hashed.hash).toBe('#detalles');
  });

  it('returns the edition URL unchanged without attribution or without that position', () => {
    const plain = { title: 'Libro', editions };
    expect(amazonLink(plain, 'kindle', 'card')).toBe('https://www.amazon.es/dp/A');
    expect(amazonLink(plain, 'kindle', 'closing')).toBe('https://www.amazon.es/dp/A');
    const onlyCard = { ...plain, attribution: { card: 'tag=maas' } };
    expect(amazonLink(onlyCard, 'kindle', 'closing')).toBe('https://www.amazon.es/dp/A');
    expect(amazonLink(onlyCard, 'kindle', 'card')).toContain('tag=maas');
    expect(amazonLink({ ...plain, attribution: {} }, 'paperback', 'card')).toBe(
      'https://www.amazon.es/dp/B',
    );
  });
});

describe('rich text', () => {
  it('turns *text* into italics and keeps line breaks', () => {
    expect(richTextParts('Un *libro*\notro')).toEqual([
      { type: 'text', text: 'Un ' },
      { type: 'em', text: 'libro' },
      { type: 'br' },
      { type: 'text', text: 'otro' },
    ]);
    expect(plainText('El miedo *tiene voz.*')).toBe('El miedo tiene voz.');
  });
});

describe('otherBookOf', () => {
  const books = [
    { id: 'uno', data: { number: 1 } },
    { id: 'dos', data: { number: 2 } },
  ];

  it('gives the next book, and the first one from the last', () => {
    expect(otherBookOf(books, books[0])).toEqual({ book: books[1], direction: 'next' });
    expect(otherBookOf(books, books[1])).toEqual({ book: books[0], direction: 'previous' });
  });
});

// Bots de la tabla de web.md («Visibilidad en buscadores de IA»): la primera columna, separada
// por comas. La lista de robots.ts tiene que ser exactamente esa.
const webMdBots = (): string[] => {
  const webMd = readFileSync(path.join(root, 'docs/architecture/web.md'), 'utf8');
  const table = webMd.split('| Bot |')[1]?.split(/\n\s*\n/)[0] ?? '';
  return table
    .split('\n')
    .slice(2)
    .flatMap((row) => (row.split('|')[1] ?? '').split(','))
    .map((bot) => bot.trim())
    .filter(Boolean);
};

describe('robotsTxt', () => {
  it('lists exactly the bots of web.md', () => {
    const bots = webMdBots();
    expect(bots).toHaveLength(11);
    expect([...allowedBots].sort()).toEqual([...bots].sort());
  });

  it('allows every bot and everyone else, and ends with the absolute sitemap of site', () => {
    // site con ruta y sin barra final: el sitemap va en la raíz del origen y sin barra final.
    const text = robotsTxt('https://uno.test/sub');
    const groups = text.trim().split(/\n\s*\n/);
    const lines = text.split('\n').map((line) => line.trim());

    // Nada bloqueado: ni un Disallow con ruta.
    expect(lines.filter((line) => /^disallow:\s*\S/i.test(line))).toEqual([]);

    // Cada bot (y `*`) tiene su grupo con `Allow: /`.
    for (const bot of [...allowedBots, '*']) {
      const group = groups.find((g) =>
        g.split('\n').some((line) => line.trim() === `User-agent: ${bot}`),
      );
      expect(group, bot).toBeDefined();
      expect(
        group?.split('\n').map((line) => line.trim()),
        bot,
      ).toContain('Allow: /');
    }

    const nonEmpty = lines.filter(Boolean);
    expect(nonEmpty.at(-1)).toBe('Sitemap: https://uno.test/sitemap.xml');
    expect(nonEmpty.filter((line) => line.startsWith('Sitemap:'))).toHaveLength(1);

    // Otro site, también como URL (lo que da context.site): su origen y ningún otro dominio.
    for (const site of ['https://dos.test/', new URL('https://dos.test/')]) {
      const sitemaps = robotsTxt(site)
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => /^sitemap:/i.test(line));
      expect(sitemaps, String(site)).toEqual(['Sitemap: https://dos.test/sitemap.xml']);
      expect(robotsTxt(site), String(site)).not.toMatch(/uno\.test/);
    }
  });

  it('fails without site', () => {
    expect(() => robotsTxt(undefined)).toThrow();
  });
});
