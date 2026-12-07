import { describe, expect, it } from 'vitest'
import {
  book,
  bookSeries,
  breadcrumbList,
  graph,
  profilePage,
  shortStory,
  webSite,
} from '../../src/lib/schema'

// Generadores de JSON-LD (web.md, «Datos estructurados»). Reciben los datos de las entradas (los
// libros con su id, que es su URL) y `site`; devuelven nodos de schema.org con URL absolutas y
// textos sin marcas. Un dato que no está en la colección no aparece.

const site = 'https://uno.test/'

// Serie con todos los datos de la fase 0.
const fullSeries = {
  name: 'Voces de *Samhain*',
  description: 'Del miedo *cotidiano*\nal horror sobrenatural.',
  author: {
    name: 'Mic Llorente',
    phrase: 'Mic Llorente es el autor de *Susurros de terror*.',
    profiles: [
      { name: 'Web del autor', url: 'https://autor.test/' },
      { name: 'Goodreads', url: 'https://www.goodreads.com/author/show/1' },
    ],
  },
}

const fullBook = {
  id: 'susurros-de-terror',
  data: {
    title: 'Susurros de terror',
    number: 1,
    summary: 'Una cena, un *tren*,\nun café.',
    details: { language: 'es', pages: 212, publicationDate: new Date('2025-10-31') },
    editions: [
      {
        format: 'kindle' as const,
        asin: 'B0FVQFTXS6',
        isbn: '978-84-0000-000-1',
        url: 'https://www.amazon.es/dp/B0FVQFTXS6',
      },
      {
        format: 'paperback' as const,
        asin: 'B0FVQFTXS7',
        isbn: '978-84-0000-000-2',
        url: 'https://www.amazon.es/dp/B0FVQFTXS7',
      },
    ],
    links: [{ name: 'Goodreads', url: 'https://www.goodreads.com/book/show/1' }],
  },
}

const secondBook = {
  id: 'lamentos-de-terror',
  data: {
    title: 'Lamentos de terror',
    number: 2,
    summary: 'Un año después.',
    details: { language: 'es' },
    editions: [
      { format: 'hardcover' as const, asin: 'B0HN65S3HJ', url: 'https://amazon.es/dp/B0HN65S3HJ' },
    ],
  },
}

// Serie y libro con los datos que faltan hoy: sin nombre de la serie, descripción, biografía,
// ISBN, páginas, fecha ni enlaces; los nullish del esquema llegan como null o sin la clave.
const partialSeries = {
  name: null,
  author: {
    name: 'Mic Llorente',
    phrase: 'Mic Llorente es el autor de *Susurros de terror*.',
    profiles: [] as { name: string; url: string }[],
  },
}

const partialBook = {
  id: 'lamentos-de-terror',
  data: {
    title: 'Lamentos de terror',
    number: 2,
    summary: 'Un año después.',
    details: { language: 'es', pages: null, publicationDate: null },
    editions: [
      {
        format: 'kindle' as const,
        asin: 'B0HN65S3HJ',
        isbn: null,
        url: 'https://www.amazon.es/dp/B0HN65S3HJ',
      },
    ],
  },
}

// Serie y libro con las claves opcionales ausentes (no null): sin nombre, descripción, frase,
// biografía, páginas, fecha, ISBN ni enlaces.
const bareSeries = {
  author: { name: 'Mic Llorente', profiles: [] as { name: string; url: string }[] },
}

const bareBook = {
  id: 'lamentos-de-terror',
  data: {
    title: 'Lamentos de terror',
    number: 2,
    summary: 'Un año después.',
    details: { language: 'es' },
    editions: [
      {
        format: 'paperback' as const,
        asin: 'B0HN65S3HK',
        url: 'https://www.amazon.es/dp/B0HN65S3HK',
      },
    ],
  },
}

// Recorre el JSON-LD y devuelve las rutas de los valores vacíos: undefined, null, cadena vacía
// (o solo espacios) y listas u objetos vacíos.
const emptyValues = (value: unknown, path = '$'): string[] => {
  if (value === undefined || value === null) return [path]
  if (typeof value === 'string') return value.trim() === '' ? [path] : []
  if (Array.isArray(value))
    return value.length === 0
      ? [path]
      : value.flatMap((item, index) => emptyValues(item, `${path}[${index}]`))
  if (typeof value === 'object') {
    const entries = Object.entries(value)
    return entries.length === 0
      ? [path]
      : entries.flatMap(([key, item]) => emptyValues(item, `${path}.${key}`))
  }
  return []
}

describe('JSON-LD generators', () => {
  it('builds Book and BookSeries from complete data, with absolute URLs and plain text', () => {
    expect(book(fullBook, fullSeries, site)).toEqual({
      '@type': 'Book',
      name: 'Susurros de terror',
      url: 'https://uno.test/susurros-de-terror/',
      description: 'Una cena, un tren, un café.',
      author: { '@type': 'Person', name: 'Mic Llorente', url: 'https://uno.test/mic-llorente/' },
      inLanguage: 'es',
      position: 1,
      isPartOf: { '@type': 'BookSeries', url: 'https://uno.test/' },
      numberOfPages: 212,
      datePublished: '2025-10-31',
      workExample: [
        {
          '@type': 'Book',
          bookFormat: 'https://schema.org/EBook',
          isbn: '978-84-0000-000-1',
          url: 'https://www.amazon.es/dp/B0FVQFTXS6',
          inLanguage: 'es',
        },
        {
          '@type': 'Book',
          bookFormat: 'https://schema.org/Paperback',
          isbn: '978-84-0000-000-2',
          url: 'https://www.amazon.es/dp/B0FVQFTXS7',
          inLanguage: 'es',
        },
      ],
      sameAs: [
        'https://www.amazon.es/dp/B0FVQFTXS6',
        'https://www.amazon.es/dp/B0FVQFTXS7',
        'https://www.goodreads.com/book/show/1',
      ],
    })

    expect(book(secondBook, fullSeries, site).workExample).toEqual([
      {
        '@type': 'Book',
        bookFormat: 'https://schema.org/Hardcover',
        url: 'https://amazon.es/dp/B0HN65S3HJ',
        inLanguage: 'es',
      },
    ])

    // La posición y el idioma salen de cada libro, no son fijos.
    const english = book(
      { ...secondBook, data: { ...secondBook.data, details: { language: 'en' } } },
      fullSeries,
      site,
    )
    expect(english).toMatchObject({
      position: 2,
      inLanguage: 'en',
      workExample: [{ inLanguage: 'en' }],
    })

    // Los libros llegan desordenados: hasPart los lista por number, sin reordenar la lista recibida.
    const unordered = [secondBook, fullBook]
    expect(bookSeries(fullSeries, unordered, site)).toEqual({
      '@type': 'BookSeries',
      name: 'Voces de Samhain',
      url: 'https://uno.test/',
      description: 'Del miedo cotidiano al horror sobrenatural.',
      author: { '@type': 'Person', name: 'Mic Llorente', url: 'https://uno.test/mic-llorente/' },
      hasPart: [
        {
          '@type': 'Book',
          name: 'Susurros de terror',
          url: 'https://uno.test/susurros-de-terror/',
          position: 1,
        },
        {
          '@type': 'Book',
          name: 'Lamentos de terror',
          url: 'https://uno.test/lamentos-de-terror/',
          position: 2,
        },
      ],
    })
    expect(unordered.map((entry) => entry.id)).toEqual(['lamentos-de-terror', 'susurros-de-terror'])

    expect(webSite(fullSeries, site)).toEqual({
      '@type': 'WebSite',
      name: 'Voces de Samhain',
      url: 'https://uno.test/',
      inLanguage: 'es',
    })
  })

  it('leaves out every missing datum instead of writing it empty', () => {
    const series = partialSeries
    const jsonLd = graph(
      webSite(series, site),
      bookSeries(series, [partialBook], site),
      book(partialBook, series, site),
      profilePage(series, site),
      breadcrumbList([{ name: 'Lamentos de terror', path: '/lamentos-de-terror/' }], site),
    )

    // Un único objeto con @context y los nodos tal cual, en el orden recibido.
    expect(jsonLd).toEqual({
      '@context': 'https://schema.org',
      '@graph': [
        webSite(series, site),
        bookSeries(series, [partialBook], site),
        book(partialBook, series, site),
        profilePage(series, site),
        breadcrumbList([{ name: 'Lamentos de terror', path: '/lamentos-de-terror/' }], site),
      ],
    })
    expect(emptyValues(jsonLd)).toEqual([])

    const serialized = JSON.stringify(jsonLd)
    for (const key of ['isbn', 'numberOfPages', 'datePublished', 'dateModified', 'aggregateRating'])
      expect(serialized).not.toContain(`"${key}"`)
    expect(serialized).not.toContain('null')

    // Sin nombre de la serie, WebSite y BookSeries salen sin name; sin perfiles, Person sin sameAs.
    expect(webSite(series, site)).toEqual({
      '@type': 'WebSite',
      url: 'https://uno.test/',
      inLanguage: 'es',
    })
    expect(bookSeries(series, [partialBook], site)).not.toHaveProperty('name')
    expect(bookSeries(series, [partialBook], site)).not.toHaveProperty('description')
    expect(profilePage(series, site).mainEntity).not.toHaveProperty('sameAs')

    // Sin links, sameAs del libro solo lleva Amazon; la edición, sin isbn.
    const partial = book(partialBook, series, site)
    expect(partial.sameAs).toEqual(['https://www.amazon.es/dp/B0HN65S3HJ'])
    expect(partial.workExample).toEqual([
      {
        '@type': 'Book',
        bookFormat: 'https://schema.org/EBook',
        url: 'https://www.amazon.es/dp/B0HN65S3HJ',
        inLanguage: 'es',
      },
    ])
    expect(
      book({ ...partialBook, data: { ...partialBook.data, links: [] } }, series, site).sameAs,
    ).toEqual(['https://www.amazon.es/dp/B0HN65S3HJ'])
    expect(partial.position).toBe(2)
  })

  it('leaves out optional keys that are absent, not only those that are null', () => {
    const jsonLd = graph(
      webSite(bareSeries, site),
      bookSeries(bareSeries, [bareBook], site),
      book(bareBook, bareSeries, site),
      profilePage(bareSeries, site),
    )
    expect(emptyValues(jsonLd)).toEqual([])

    expect(webSite(bareSeries, site)).toEqual({
      '@type': 'WebSite',
      url: 'https://uno.test/',
      inLanguage: 'es',
    })
    expect(book(bareBook, bareSeries, site)).not.toHaveProperty('numberOfPages')
    expect(book(bareBook, bareSeries, site)).not.toHaveProperty('datePublished')

    // Sin frase ni biografía, Person no lleva description; con solo la biografía, la lleva de ella.
    expect(profilePage(bareSeries, site).mainEntity).toEqual({
      '@type': 'Person',
      name: 'Mic Llorente',
      url: 'https://uno.test/mic-llorente/',
    })
    const withBio = { author: { ...bareSeries.author, bio: 'Escribe *terror*\ndesde niño.' } }
    expect(profilePage(withBio, site).mainEntity).toHaveProperty(
      'description',
      'Escribe terror desde niño.',
    )
  })

  it('builds ProfilePage with Person sameAs and numbered breadcrumbs on the given site', () => {
    const profile = profilePage(fullSeries, site)
    expect(profile['@type']).toBe('ProfilePage')
    expect(profile.mainEntity).toEqual({
      '@type': 'Person',
      name: 'Mic Llorente',
      url: 'https://uno.test/mic-llorente/',
      description: 'Mic Llorente es el autor de Susurros de terror.',
      sameAs: ['https://autor.test/', 'https://www.goodreads.com/author/show/1'],
    })

    expect(
      breadcrumbList(
        [
          { name: 'Inicio', path: '/' },
          { name: 'Susurros de terror', path: '/susurros-de-terror/' },
        ],
        'https://otro.test',
      ),
    ).toEqual({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: 'https://otro.test/' },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Susurros de terror',
          item: 'https://otro.test/susurros-de-terror/',
        },
      ],
    })
  })
})

// JSON-LD de relato (web.md, «Datos estructurados»; especificación 010). shortStory(story, book,
// series, site, video?) recibe el relato con su id (su URL es /relatos/<id>/), su libro, la serie
// y `site`. Con Short, `video` lleva el identificador del Short y la ruta de la imagen de la
// fachada (la que emite astro:assets, nunca una miniatura de YouTube); el VideoObject va en la
// propiedad `video` del ShortStory. Sin Short no se pasa `video` y no aparece ninguna clave de vídeo.
const shortId = 'cACK2tbX4Bc'

const storyWithShort = {
  id: 'la-foto',
  data: {
    title: 'La *foto*',
    order: 3,
    synopsis: 'Camila vende *fotos*\npor internet.',
    short: shortId,
  },
}

const storyWithoutShort = {
  id: 'la-hermana',
  data: {
    title: 'La hermana',
    order: 1,
    synopsis: 'Joaquín enseña a *su hermana*\na hablar otra vez.',
  },
}

const facade = { id: shortId, thumbnail: '/_astro/la-foto.Ab12Cd.webp' }

describe('story JSON-LD', () => {
  it('builds ShortStory linked to its book, with a VideoObject of the Short', () => {
    // toStrictEqual: una clave con undefined (uploadDate, duration) tampoco vale.
    expect(shortStory(storyWithShort, fullBook, fullSeries, site, facade)).toStrictEqual({
      '@type': 'ShortStory',
      name: 'La foto',
      url: 'https://uno.test/relatos/la-foto/',
      description: 'Camila vende fotos por internet.',
      author: { '@type': 'Person', name: 'Mic Llorente', url: 'https://uno.test/mic-llorente/' },
      inLanguage: 'es',
      position: 3,
      isPartOf: {
        '@type': 'Book',
        name: 'Susurros de terror',
        url: 'https://uno.test/susurros-de-terror/',
      },
      video: {
        '@type': 'VideoObject',
        name: 'La foto',
        description: 'Camila vende fotos por internet.',
        // La imagen de la fachada, absoluta y sin barra final: es un archivo, no una página.
        thumbnailUrl: 'https://uno.test/_astro/la-foto.Ab12Cd.webp',
        // Sin autoplay: eso es del reproductor de la fachada, no un dato del vídeo.
        embedUrl: 'https://www.youtube-nocookie.com/embed/cACK2tbX4Bc',
        url: 'https://www.youtube.com/shorts/cACK2tbX4Bc',
      },
    })
  })

  it('leaves out the video when the story has no Short', () => {
    // toStrictEqual: `video: undefined` tampoco vale, aunque JSON.stringify lo borraría.
    expect(shortStory(storyWithoutShort, bareBook, bareSeries, site)).toStrictEqual({
      '@type': 'ShortStory',
      name: 'La hermana',
      url: 'https://uno.test/relatos/la-hermana/',
      description: 'Joaquín enseña a su hermana a hablar otra vez.',
      author: { '@type': 'Person', name: 'Mic Llorente', url: 'https://uno.test/mic-llorente/' },
      inLanguage: 'es',
      position: 1,
      isPartOf: {
        '@type': 'Book',
        name: 'Lamentos de terror',
        url: 'https://uno.test/lamentos-de-terror/',
      },
    })
  })
})
