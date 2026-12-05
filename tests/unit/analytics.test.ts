import { describe, expect, it } from 'vitest';
import { eventBody, isProductionHost } from '../../src/lib/analytics';

// Analítica (ADR-009, defecto: Umami autoalojado). Las dos reglas que deciden qué sale: solo desde
// el host de `site`, y cada evento con sus datos y ninguno más.

const settings = { endpoint: 'https://analytics.test/api/send', websiteId: 'id' };
const page = {
  hostname: 'susurros.test',
  language: 'es-ES',
  referrer: '',
  screen: '390x844',
  title: 'Murmullos',
  url: '/murmullos/',
};

describe('isProductionHost', () => {
  it('is true only for the exact host of site, port included', () => {
    const site = 'https://susurros.test';
    expect(isProductionHost('susurros.test', site)).toBe(true);
    for (const host of ['localhost:4321', 'susurros.test:8080', 'www.susurros.test', 'rros.test'])
      expect(isProductionHost(host, site), host).toBe(false);
    expect(isProductionHost('susurros.test', undefined)).toBe(false);
  });
});

describe('eventBody', () => {
  it('sends book, format and position for amazon_click, and only the book for excerpt_click', () => {
    const dataset = {
      analyticsBook: 'murmullos',
      analyticsFormat: 'paperback',
      analyticsPosition: 'closing',
    };
    expect(
      eventBody(settings, page, { ...dataset, analyticsEvent: 'amazon_click' })?.payload,
    ).toMatchObject({
      name: 'amazon_click',
      data: { book: 'murmullos', format: 'paperback', position: 'closing' },
    });
    expect(
      eventBody(settings, page, { ...dataset, analyticsEvent: 'excerpt_click' })?.payload.data,
    ).toStrictEqual({ book: 'murmullos' });
  });

  it('gives no event for an unknown event or without the book', () => {
    expect(
      eventBody(settings, page, { analyticsEvent: 'other', analyticsBook: 'a' }),
    ).toBeUndefined();
    expect(eventBody(settings, page, { analyticsEvent: 'excerpt_click' })).toBeUndefined();
  });
});
