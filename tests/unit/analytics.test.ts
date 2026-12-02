import { describe, expect, it } from 'vitest';
import config from '../../astro.config.mjs';
import { analyticsConfig, eventBody, isProductionHost, visitBody } from '../../src/lib/analytics';

// Analítica (ADR-009, defecto: Umami autoalojado). Funciones puras de lib/analytics.ts y las dos
// variables públicas de astro.config.mjs. Formato de POST /api/send de Umami:
// { type: 'event', payload: { website, hostname, language, referrer, screen, title, url, name?, data? } }
// La visita es el mismo cuerpo sin name ni data.

const websiteId = '3f1c2b9e-0000-4000-8000-000000000001';
const endpoint = 'https://analytics.test/api/send';
// Congelados: las funciones no pueden modificar lo que reciben (se reutilizan en cada prueba).
const settings = Object.freeze({ endpoint, websiteId });

const page = Object.freeze({
  hostname: 'susurros.test',
  language: 'es-ES',
  referrer: 'https://buscador.test/',
  screen: '390x844',
  title: 'Murmullos',
  url: '/murmullos/',
});

describe('analyticsConfig', () => {
  it('gives the endpoint and the website id when both are set', () => {
    expect(analyticsConfig(endpoint, websiteId)).toStrictEqual({ endpoint, websiteId });
  });

  it('gives no config without endpoint or without website id', () => {
    expect(analyticsConfig(undefined, websiteId)).toBeUndefined();
    expect(analyticsConfig(endpoint, undefined)).toBeUndefined();
    expect(analyticsConfig('', websiteId)).toBeUndefined();
    expect(analyticsConfig(endpoint, '')).toBeUndefined();
    expect(analyticsConfig(undefined, undefined)).toBeUndefined();
  });
});

describe('isProductionHost', () => {
  it('is true only for the host of site', () => {
    expect(isProductionHost('susurros.test', 'https://susurros.test')).toBe(true);
    expect(isProductionHost('susurros.test', 'https://susurros.test/')).toBe(true);
    expect(isProductionHost('susurros.test', 'https://susurros.test/ruta/')).toBe(true);
    // Se compara el host con puerto, no solo el nombre.
    expect(isProductionHost('susurros.test:8443', 'https://susurros.test:8443')).toBe(true);
    expect(isProductionHost('susurros.test', 'https://susurros.test:8443')).toBe(false);
  });

  it('is false for localhost, preview and any other host', () => {
    const site = 'https://susurros.test';
    expect(isProductionHost('localhost:4321', site)).toBe(false);
    expect(isProductionHost('127.0.0.1:4321', site)).toBe(false);
    expect(isProductionHost('susurros.test:8080', site)).toBe(false);
    expect(isProductionHost('www.susurros.test', site)).toBe(false);
    expect(isProductionHost('susurros.test.otro.test', site)).toBe(false);
    expect(isProductionHost('otro-susurros.test', site)).toBe(false);
    // Trozos del host de site: una comparación por inclusión o por final los daría por buenos.
    expect(isProductionHost('susurros', site)).toBe(false);
    expect(isProductionHost('rros.test', site)).toBe(false);
    expect(isProductionHost('https', site)).toBe(false);
    expect(isProductionHost('', site)).toBe(false);
  });

  it('is false without a valid site', () => {
    expect(isProductionHost('susurros.test', undefined)).toBe(false);
    expect(isProductionHost('susurros.test', '')).toBe(false);
    expect(isProductionHost('susurros.test', 'no es una url')).toBe(false);
  });
});

describe('Umami bodies', () => {
  it('builds the visit with the website id and the page, without name or data', () => {
    expect(visitBody(settings, page)).toStrictEqual({
      type: 'event',
      payload: { website: websiteId, ...page },
    });
  });

  it('builds amazon_click with book, format and position from data-analytics-*', () => {
    const dataset = Object.freeze({
      analyticsEvent: 'amazon_click',
      analyticsBook: 'murmullos',
      analyticsFormat: 'paperback',
      analyticsPosition: 'closing',
      // Otros data-* del mismo elemento (el de los estilos de Astro, uno desconocido) no se envían.
      astroCidAbc123: '',
      analyticsExtra: 'no',
    });
    expect(eventBody(settings, page, dataset)).toStrictEqual({
      type: 'event',
      payload: {
        website: websiteId,
        ...page,
        name: 'amazon_click',
        data: { book: 'murmullos', format: 'paperback', position: 'closing' },
      },
    });
  });

  it('builds excerpt_click with the book only', () => {
    const dataset = Object.freeze({
      analyticsEvent: 'excerpt_click',
      analyticsBook: 'lamentos',
      // Atributos que no son de este evento no se envían.
      analyticsFormat: 'kindle',
      analyticsPosition: 'card',
    });
    expect(eventBody(settings, page, dataset)).toStrictEqual({
      type: 'event',
      payload: { website: websiteId, ...page, name: 'excerpt_click', data: { book: 'lamentos' } },
    });
  });

  it('gives no event for an element without a known event or without its book', () => {
    expect(eventBody(settings, page, {})).toBeUndefined();
    expect(eventBody(settings, page, { analyticsBook: 'murmullos' })).toBeUndefined();
    expect(
      eventBody(settings, page, { analyticsEvent: 'other_click', analyticsBook: 'murmullos' }),
    ).toBeUndefined();
    expect(eventBody(settings, page, { analyticsEvent: 'excerpt_click' })).toBeUndefined();
    expect(
      eventBody(settings, page, { analyticsEvent: 'excerpt_click', analyticsBook: '' }),
    ).toBeUndefined();
    expect(
      eventBody(settings, page, {
        analyticsEvent: 'amazon_click',
        analyticsFormat: 'kindle',
        analyticsPosition: 'card',
      }),
    ).toBeUndefined();
    // Un nombre heredado de Object.prototype no es un evento conocido.
    expect(
      eventBody(settings, page, { analyticsEvent: 'constructor', analyticsBook: 'murmullos' }),
    ).toBeUndefined();
  });
});

describe('analytics settings in astro.config', () => {
  const schema = (config.env?.schema ?? {}) as Record<string, Record<string, unknown>>;

  it('declares the endpoint and the website id as public, optional client variables', () => {
    for (const name of ['PUBLIC_ANALYTICS_ENDPOINT', 'PUBLIC_ANALYTICS_WEBSITE_ID']) {
      expect(schema[name]).toMatchObject({
        type: 'string',
        context: 'client',
        access: 'public',
        optional: true,
      });
    }
  });

  it('uses provisional values: a reserved .invalid host and the zero UUID', () => {
    const provisional = new URL(String(schema.PUBLIC_ANALYTICS_ENDPOINT?.default));
    expect(provisional.protocol).toBe('https:');
    expect(provisional.hostname.endsWith('.invalid')).toBe(true);
    expect(provisional.pathname).toBe('/api/send');
    expect(schema.PUBLIC_ANALYTICS_WEBSITE_ID?.default).toBe(
      '00000000-0000-0000-0000-000000000000',
    );
  });
});
