// Analítica sin cookies (ADR-009, defecto: Umami autoalojado). Funciones puras: no importan nada
// de Astro ni tocan el navegador; el componente Analytics les pasa lo que lee de la página.

export interface AnalyticsConfig {
  readonly endpoint: string;
  readonly websiteId: string;
}

/** Datos de la página que Umami recibe con cada visita y cada evento. */
export interface PageInfo {
  readonly hostname: string;
  readonly language: string;
  readonly referrer: string;
  readonly screen: string;
  readonly title: string;
  readonly url: string;
}

/** Cuerpo de `POST /api/send` de Umami. La visita no lleva `name` ni `data`. */
export interface UmamiBody {
  readonly type: 'event';
  readonly payload: PageInfo & {
    readonly website: string;
    readonly name?: string;
    readonly data?: Readonly<Record<string, string>>;
  };
}

/** Los `data-analytics-*` de un elemento (su `dataset`) u otro objeto con las mismas claves. */
export type AnalyticsDataset = Readonly<Record<string, string | undefined>>;

// Cada campo de `data` y el `data-analytics-*` del que sale, en la forma de `dataset`.
const datasetKeys = {
  book: 'analyticsBook',
  format: 'analyticsFormat',
  position: 'analyticsPosition',
} as const;

type Field = keyof typeof datasetKeys;

// Eventos conocidos y los campos que envía cada uno. El libro es obligatorio en todos.
const events = new Map<string, readonly Field[]>([
  ['amazon_click', ['book', 'format', 'position']],
  ['excerpt_click', ['book']],
]);

/** Sin punto de envío o sin identificador del sitio no hay analítica. */
export function analyticsConfig(
  endpoint?: string,
  websiteId?: string,
): AnalyticsConfig | undefined {
  return endpoint && websiteId ? { endpoint, websiteId } : undefined;
}

/** Verdadero solo si `host` (con puerto, como `location.host`) es el host de `site`. */
export function isProductionHost(host: string, site?: string): boolean {
  if (!host || !site) return false;
  try {
    return new URL(site).host === host;
  } catch {
    return false;
  }
}

export function visitBody(config: AnalyticsConfig, page: PageInfo): UmamiBody {
  return { type: 'event', payload: { website: config.websiteId, ...page } };
}

/** El evento de un elemento con `data-analytics-event`, o nada si no es conocido o le falta el libro. */
export function eventBody(
  config: AnalyticsConfig,
  page: PageInfo,
  dataset: AnalyticsDataset,
): UmamiBody | undefined {
  const name = dataset.analyticsEvent;
  const fields = name ? events.get(name) : undefined;
  if (!name || !fields || !dataset.analyticsBook) return undefined;

  const data: Record<string, string> = {};
  for (const field of fields) {
    const value = dataset[datasetKeys[field]];
    if (value) data[field] = value;
  }
  return { type: 'event', payload: { ...visitBody(config, page).payload, name, data } };
}
