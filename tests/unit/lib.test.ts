import { describe, expect, it } from 'vitest';
import { otherBookOf } from '../../src/lib/books';
import { amazonLink } from '../../src/lib/links';
import { plainText, richTextParts } from '../../src/lib/rich-text';
import { absoluteUrl } from '../../src/lib/urls';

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
