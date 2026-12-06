// Generadores de JSON-LD (web.md, «Datos estructurados»). Funciones puras: reciben los datos de
// las entradas y `site` (Astro.site), no importan astro:content. Las URL son absolutas
// (absoluteUrl) y los textos van sin marcas (plainText). Un dato que no está en la colección no
// aparece: ninguna clave con null, undefined, cadena vacía ni lista vacía. Sin tipos ni
// propiedades que la especificación no pide (ADR-013).
import { plainText } from './rich-text'
import { authorPath } from './site-pages'
import { absoluteUrl } from './urls'
import { playerUrl, shortUrl } from './video'

type Site = string | URL | undefined | null

interface Link {
  name: string
  url: string
}

// Lo que los generadores leen de la serie; las claves opcionales pueden faltar o ir a null.
export interface SeriesInput {
  name?: string | null
  description?: string | null
  author: {
    name: string
    phrase?: string | null
    bio?: string | null
    profiles: readonly Link[]
  }
}

// Lo que los generadores leen de un libro: su id, que es su URL, y sus datos.
export interface BookInput {
  id: string
  data: {
    title: string
    number: number
    summary: string
    details: {
      language: string
      pages?: number | null
      publicationDate?: Date | null
    }
    editions: readonly {
      format: 'kindle' | 'paperback' | 'hardcover'
      isbn?: string | null
      url: string
    }[]
    links?: readonly Link[] | null
  }
}

// Lo que los generadores leen de un relato: su id, que es su URL (/relatos/<id>/), y sus datos.
export interface StoryInput {
  id: string
  data: {
    title: string
    order: number
    synopsis: string
    short?: string | null
  }
}

// El vídeo de un relato con Short: el identificador del Short y la ruta de la imagen de la
// fachada (la que emite astro:assets, nunca una miniatura de YouTube).
export interface VideoInput {
  id: string
  thumbnail: string
}

export interface PersonNode {
  '@type': 'Person'
  name: string
  url: string
  description?: string
  sameAs?: string[]
}

export interface WebSiteNode {
  '@type': 'WebSite'
  name?: string
  url: string
  inLanguage: string
}

export interface BookPartNode {
  '@type': 'Book'
  name: string
  url: string
  position: number
}

export interface BookSeriesNode {
  '@type': 'BookSeries'
  name?: string
  url: string
  description?: string
  author: PersonNode
  hasPart: BookPartNode[]
}

export interface EditionNode {
  '@type': 'Book'
  bookFormat: string
  isbn?: string
  url: string
  inLanguage: string
}

export interface BookNode {
  '@type': 'Book'
  name: string
  url: string
  description: string
  author: PersonNode
  inLanguage: string
  position: number
  isPartOf: { '@type': 'BookSeries'; url: string }
  numberOfPages?: number
  datePublished?: string
  workExample: EditionNode[]
  sameAs: string[]
}

export interface ProfilePageNode {
  '@type': 'ProfilePage'
  mainEntity: PersonNode
}

export interface BreadcrumbListNode {
  '@type': 'BreadcrumbList'
  itemListElement: { '@type': 'ListItem'; position: number; name: string; item: string }[]
}

export interface VideoObjectNode {
  '@type': 'VideoObject'
  name: string
  description: string
  thumbnailUrl: string
  embedUrl: string
  url: string
}

export interface ShortStoryNode {
  '@type': 'ShortStory'
  name: string
  url: string
  description: string
  author: PersonNode
  inLanguage: string
  position: number
  isPartOf: { '@type': 'Book'; name: string; url: string }
  video?: VideoObjectNode
}

export type JsonLdNode =
  WebSiteNode | BookSeriesNode | BookNode | ProfilePageNode | ShortStoryNode | BreadcrumbListNode

// La web está entera en castellano (`lang="es"` en Base).
const siteLanguage = 'es'

const bookFormats = {
  kindle: 'https://schema.org/EBook',
  paperback: 'https://schema.org/Paperback',
  hardcover: 'https://schema.org/Hardcover',
} as const

// Texto sin marcas, o undefined si falta o queda vacío; se combina con `optional`.
const plainOrNothing = (value: string | null | undefined): string | undefined => {
  const plain = value ? plainText(value).trim() : ''
  return plain === '' ? undefined : plain
}

// { [key]: value } si hay valor; {} si es undefined, null o una lista vacía. Para extenderlo con
// `...` y que la clave no aparezca cuando falta el dato.
const optional = <K extends string, V>(
  key: K,
  value: V | null | undefined,
): Partial<Record<K, V>> =>
  value === null || value === undefined || (Array.isArray(value) && value.length === 0)
    ? {}
    : ({ [key]: value } as Partial<Record<K, V>>)

const bookUrl = (entry: BookInput, site: Site): string => absoluteUrl(`/${entry.id}/`, site)

// El autor como referencia: nombre y URL de su página.
const authorReference = (series: SeriesInput, site: Site): PersonNode => ({
  '@type': 'Person',
  name: plainText(series.author.name),
  url: absoluteUrl(authorPath, site),
})

export const webSite = (series: SeriesInput, site: Site): WebSiteNode => {
  return {
    '@type': 'WebSite',
    ...optional('name', plainOrNothing(series.name)),
    url: absoluteUrl('/', site),
    inLanguage: siteLanguage,
  }
}

// hasPart lista los libros por number sin reordenar la lista recibida.
export const bookSeries = (
  series: SeriesInput,
  books: readonly BookInput[],
  site: Site,
): BookSeriesNode => {
  return {
    '@type': 'BookSeries',
    ...optional('name', plainOrNothing(series.name)),
    url: absoluteUrl('/', site),
    ...optional('description', plainOrNothing(series.description)),
    author: authorReference(series, site),
    hasPart: [...books]
      .sort((a, b) => a.data.number - b.data.number)
      .map((entry) => ({
        '@type': 'Book',
        name: plainText(entry.data.title),
        url: bookUrl(entry, site),
        position: entry.data.number,
      })),
  }
}

export const book = (entry: BookInput, series: SeriesInput, site: Site): BookNode => {
  const { title, number, summary, details, editions, links } = entry.data
  const language = details.language
  return {
    '@type': 'Book',
    name: plainText(title),
    url: bookUrl(entry, site),
    description: plainText(summary),
    author: authorReference(series, site),
    inLanguage: language,
    position: number,
    isPartOf: { '@type': 'BookSeries', url: absoluteUrl('/', site) },
    ...optional('numberOfPages', details.pages),
    // Fecha del calendario en UTC, como las fechas de YAML.
    ...optional('datePublished', details.publicationDate?.toISOString().slice(0, 10)),
    workExample: editions.map((edition) => ({
      '@type': 'Book',
      bookFormat: bookFormats[edition.format],
      ...optional('isbn', plainOrNothing(edition.isbn)),
      url: edition.url,
      inLanguage: language,
    })),
    sameAs: [...editions.map((edition) => edition.url), ...(links ?? []).map((link) => link.url)],
  }
}

// Relato: enlazado a su libro con isPartOf. Con Short, el VideoObject va en `video`, sin
// uploadDate ni duration, que no están en la colección; sin Short no hay ninguna clave de vídeo.
export const shortStory = (
  story: StoryInput,
  entry: BookInput,
  series: SeriesInput,
  site: Site,
  video?: VideoInput,
): ShortStoryNode => {
  const name = plainText(story.data.title)
  const description = plainText(story.data.synopsis)
  return {
    '@type': 'ShortStory',
    name,
    url: absoluteUrl(`/relatos/${story.id}/`, site),
    description,
    author: authorReference(series, site),
    inLanguage: entry.data.details.language,
    position: story.data.order,
    isPartOf: { '@type': 'Book', name: plainText(entry.data.title), url: bookUrl(entry, site) },
    ...optional<'video', VideoObjectNode>(
      'video',
      video && {
        '@type': 'VideoObject',
        name,
        description,
        // Un archivo, no una página: sin la barra final de absoluteUrl.
        thumbnailUrl: new URL(video.thumbnail, absoluteUrl('/', site)).href,
        embedUrl: playerUrl(video.id),
        url: shortUrl(video.id),
      },
    ),
  }
}

export const profilePage = (series: SeriesInput, site: Site): ProfilePageNode => {
  const { phrase, bio, profiles } = series.author
  return {
    '@type': 'ProfilePage',
    mainEntity: {
      ...authorReference(series, site),
      ...optional('description', plainOrNothing(phrase) ?? plainOrNothing(bio)),
      ...optional(
        'sameAs',
        profiles.map((profile) => profile.url),
      ),
    },
  }
}

// Migas: un ListItem por elemento, numerado desde 1, con la URL absoluta de su ruta.
export const breadcrumbList = (
  items: readonly { name: string; path: string }[],
  site: Site,
): BreadcrumbListNode => {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: plainText(item.name),
      item: absoluteUrl(item.path, site),
    })),
  }
}

// Un único objeto JSON-LD con los nodos tal cual, en el orden recibido.
export const graph = (
  ...nodes: JsonLdNode[]
): {
  '@context': 'https://schema.org'
  '@graph': JsonLdNode[]
} => {
  return { '@context': 'https://schema.org', '@graph': nodes }
}
