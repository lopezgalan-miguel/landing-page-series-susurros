import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { imageMetadata } from 'astro/assets/utils'
import { z } from 'astro/zod'
import type { Loader, LoaderContext } from 'astro/loaders'
import { describe, expect, it, vi } from 'vitest'
import { bookSchema } from '../../src/lib/book-schema'
import { missingAttribution, validateContent } from '../../src/lib/content-validation'
import { legalSchema } from '../../src/lib/legal-schema'
import { plainText } from '../../src/lib/rich-text'
import { seriesSchema } from '../../src/lib/series-schema'
import { storySchema } from '../../src/lib/story-schema'
import { uiSchema } from '../../src/lib/ui-schema'
import { withContentValidation } from '../../src/lib/validated-loaders'
import { root } from './support/project'
import { parseMarkdown, parseYaml } from './support/yaml'

// Reglas críticas del contenido: el contenido real cumple los esquemas y las validaciones entre
// entradas, y los errores que más importan hacen fallar la compilación.

type Context = Parameters<typeof storySchema>[0]

// image() simulado, como el de Astro: la ruta tiene que apuntar a un archivo que exista y devuelve
// sus metadatos (src, width, height y format), leídos con la misma función que usa la compilación.
// Es asíncrono, como el de Astro: los esquemas se analizan con parseAsync.
const imageFrom = (dir: string) =>
  (() =>
    z.string().transform(async (src, context) => {
      const file = path.resolve(dir, src)
      if (!existsSync(file)) {
        context.addIssue({ code: 'custom', message: 'la imagen no existe', fatal: true })
        return z.NEVER
      }
      return { src: file, ...(await imageMetadata(readFileSync(file), file)) }
    })) as unknown as Context['image']

// reference() simulado: convierte el id en { id, collection }, como Astro.
const reference = ((collection: string) =>
  z.string().transform((id) => ({ id, collection }))) as unknown as Context['reference']

const contentDir = (collection: string) => path.join(root, 'src/content', collection)
const entries = (collection: string, extension: string) =>
  readdirSync(contentDir(collection))
    .filter((file) => file.endsWith(extension))
    .map((file) => ({
      id: path.basename(file, extension),
      source: readFileSync(path.join(contentDir(collection), file), 'utf8'),
    }))

const bookSchemaForTests = bookSchema({ image: imageFrom(contentDir('books')) })
const seriesSchemaForTests = seriesSchema({ image: imageFrom(contentDir('series')) })
const storySchemaForTests = storySchema({ image: imageFrom(contentDir('stories')), reference })

const books = await Promise.all(
  entries('books', '.yaml').map(async ({ id, source }) => ({
    id,
    data: await bookSchemaForTests.parseAsync(parseYaml(source)),
  })),
)
const stories = await Promise.all(
  entries('stories', '.md').map(async ({ id, source }) => ({
    id,
    data: await storySchemaForTests.parseAsync(parseMarkdown(source).data),
  })),
)

const rawBook = () => parseYaml(entries('books', '.yaml')[0].source) as Record<string, unknown>
const rawStory = (id: string) => {
  const entry = entries('stories', '.md').find((story) => story.id === id)
  if (!entry) throw new Error(`No existe el relato «${id}»`)
  return parseMarkdown(entry.source).data as Record<string, unknown>
}
const rawSeries = () =>
  parseYaml(entries('series', '.yaml')[0].source) as Record<string, unknown> & {
    owner?: Record<string, unknown>
    author: Record<string, unknown>
  }

// Rutas de los errores de un análisis fallido («seo.image», «author.updated»…).
const issuePaths = async (schema: z.ZodType, data: unknown) => {
  const result = await schema.safeParseAsync(data)
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'))
}

// PNG mínimo (firma y cabecera IHDR) con las medidas pedidas: basta para leer sus metadatos.
const tempDir = mkdtempSync(path.join(tmpdir(), 'og-'))
const pngOfSize = (width: number, height: number) => {
  const header = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header, 0)
  header.writeUInt32BE(13, 8)
  header.write('IHDR', 12, 'latin1')
  header.writeUInt32BE(width, 16)
  header.writeUInt32BE(height, 20)
  header.set([8, 6, 0, 0, 0], 24)
  const file = path.join(tempDir, `${width}x${height}.png`)
  writeFileSync(file, header)
  return file
}

describe('real content', () => {
  it('has the two books and their stories', () => {
    expect(books.map(({ id }) => id).sort()).toEqual(['lamentos-de-terror', 'susurros-de-terror'])
    expect(stories.length).toBe(books.reduce((sum, book) => sum + book.data.details.stories, 0))
  })

  it('passes the checks between entries', () => {
    expect(validateContent(books, stories)).toEqual([])
  })

  it('gives fifteen stories their YouTube Short and leaves el-viaje and la-hermana without one', () => {
    // Tabla del plan 010: identificador de 11 caracteres, nunca la URL entera.
    const shorts = Object.fromEntries(
      [...stories].sort((a, b) => a.id.localeCompare(b.id)).map(({ id, data }) => [id, data.short]),
    )
    expect(shorts).toEqual({
      'carne-para-el-diablo': 'XOtcF8jUUVU',
      'el-amor': 'ogVf7pF3Uog',
      'el-cafe': 'Gx04FtwnJcA',
      'el-manuscrito-perfecto': 'vc5Wpa3bMPI',
      'el-peso-de-la-culpa': '-Tk2PzQqxPA',
      'el-precio-del-exito': 'icLlqsZDFIk',
      'el-restaurante': 'pfaHLOJvKlM',
      'el-tren': 'XnFx4Dx5ryE',
      'el-viaje': undefined,
      'hasta-que-la-muerte-nos-reclame': 'n7o3pTF8kVE',
      'la-companera-de-piso': '_rs5xxF-zYM',
      'la-foto': 'cACK2tbX4Bc',
      'la-habitacion-301': '8bq4HzXDXGg',
      'la-hermana': undefined,
      'la-hora-de-comer': 'GT81Vt5PJes',
      'la-mujer': 'piB0B9pj_IY',
      'la-ultima-pasajera': 'YCZmdavnYrI',
    })
    // Sin Short, el campo se omite: ni vacío ni null en el frontmatter.
    for (const id of ['el-viaje', 'la-hermana']) {
      expect(Object.keys(rawStory(id))).not.toContain('short')
    }
  })

  it('gives the receptionist Short piB0B9pj_IY to la-mujer, of Lamentos de terror, and to no other story', () => {
    // En YouTube se titula «La recepcionista cambió de rostro por un segundo | Lamentos de terror»:
    // el único relato con una recepcionista es «La mujer» (su imagen), no «El viaje», de Susurros.
    const owners = stories.filter(({ data }) => data.short === 'piB0B9pj_IY')
    expect(owners.map(({ id }) => id)).toEqual(['la-mujer'])
    const [laMujer] = owners
    expect(laMujer?.data.book.id).toBe('lamentos-de-terror')
    // La recepcionista está en su imagen (el texto alternativo puede cambiar de redacción).
    expect(laMujer?.data.alt).toMatch(/recepcionista/iu)
    expect(rawStory('la-mujer').short).toBe('piB0B9pj_IY')

    // «El viaje» se queda sin vídeo: ni el de otro relato ni un campo vacío.
    const elViaje = stories.find(({ id }) => id === 'el-viaje')
    expect(elViaje?.data.book.id).toBe('susurros-de-terror')
    expect(elViaje?.data.short).toBeUndefined()

    // Ningún Short está en dos relatos: cada página enlaza un vídeo distinto.
    const all = stories.flatMap(({ data }) => (data.short ? [data.short] : []))
    expect(all).toHaveLength(15)
    expect(new Set(all).size).toBe(all.length)
  })

  it('keeps the Short table of spec 010 equal to the content', () => {
    // La especificación manda (CLAUDE.md): su tabla «Relato | Short» y el contenido dicen lo mismo,
    // y la frase de los relatos sin Short nombra los dos que no lo tienen.
    const spec = readFileSync(path.join(root, 'docs/specs/010-relatos.md'), 'utf8')
    const table = Object.fromEntries(
      [...spec.matchAll(/^\| `([a-z0-9-]+)` \| `([A-Za-z0-9_-]{11})` \|$/gmu)].map(
        ([, id, short]) => [id, short],
      ),
    )
    const content = Object.fromEntries(
      stories.flatMap(({ id, data }) => (data.short ? [[id, data.short]] : [])),
    )
    expect(Object.keys(table)).toHaveLength(15)
    expect(table).toEqual(content)
    expect(table['la-mujer']).toBe('piB0B9pj_IY')
    expect(table).not.toHaveProperty('el-viaje')
  })

  it('pairs Shorts and stories in every document as the content does', () => {
    // El emparejamiento erróneo (el Short de la recepcionista en «El viaje») estaba copiado en la
    // especificación, el plan del PR, docs/plan.md, content-model.md y el README. La documentación
    // es la verdad (CLAUDE.md): ninguna puede seguir diciéndolo.
    const architecture = readdirSync(path.join(root, 'docs/architecture'))
      .filter((file) => file.endsWith('.md'))
      .map((file) => `docs/architecture/${file}`)
    const documents = [
      'README.md',
      'docs/plan.md',
      'docs/specs/010-relatos.md',
      'docs/plans/010-relatos.md',
      ...architecture,
    ].map((file) => ({ file, text: readFileSync(path.join(root, file), 'utf8') }))

    const shortOf = Object.fromEntries(stories.map(({ id, data }) => [id, data.short]))
    const titles = stories.map(({ data }) => `«${plainText(data.title)}»`)
    const withoutShort = stories
      .filter(({ data }) => !data.short)
      .map(({ data }) => `«${plainText(data.title)}»`)
      .sort()
    expect(withoutShort).toEqual(['«El viaje»', '«La hermana»'])

    // Frases: las líneas que siguen un elemento de lista (sangradas) van con él; las filas de tabla
    // no se juntan.
    const sentencesOf = (text: string) =>
      text
        .replace(/\*\*/g, '')
        .replace(/\n[ \t]+(?=[^\s|])/g, ' ')
        .split(/(?<=[.!?])\s+|\n/u)

    let rows = 0
    let ownerSentences = 0
    for (const { file, text } of documents) {
      // (1) Toda fila «| `relato` | `Short` |» de una tabla es la del contenido.
      for (const [, id, short] of text.matchAll(
        /^[ \t]*\| `([a-z0-9-]+)` \| `([A-Za-z0-9_-]{11})` \|[ \t]*$/gmu,
      )) {
        rows++
        expect(shortOf[id ?? ''], `${file}: fila de ${id}`).toBe(short)
      }

      // (2) Un relato sin Short no tiene «su Short» (p. ej. «la sinopsis de «El viaje» no coincide
      // con su Short»).
      for (const title of withoutShort)
        expect(text, `${file}: ${title} con «su Short»`).not.toMatch(
          new RegExp(`${title}[^«]{0,80}?\\bsu Short\\b`, 'u'),
        )

      // (3) La frase que dice qué relatos no tienen vídeo nombra exactamente esos dos.
      for (const sentence of sentencesOf(text)) {
        if (!sentence.includes('«La hermana»') || !/short|vídeo/iu.test(sentence)) continue
        ownerSentences++
        const named = titles.filter((title) => sentence.includes(title)).sort()
        expect(named, `${file}: ${sentence}`).toEqual(withoutShort)
      }
    }
    // Las comprobaciones no pasan en vacío: la tabla de la especificación (y la del plan) y al menos
    // la frase de la especificación.
    expect(rows).toBeGreaterThanOrEqual(15)
    expect(ownerSentences).toBeGreaterThanOrEqual(1)
  })

  it('has a valid series entry and valid interface texts', async () => {
    const [series] = entries('series', '.yaml')
    await expect(seriesSchemaForTests.parseAsync(parseYaml(series.source))).resolves.toBeDefined()
    const ui = JSON.parse(readFileSync(path.join(root, 'src/content/ui.json'), 'utf8'))
    expect(() => uiSchema.parse(ui)).not.toThrow()
  })

  it('gives the series and each book an SEO image of 1200 × 630 and an update date', async () => {
    const series = await seriesSchemaForTests.parseAsync(rawSeries())
    const withSeo = [
      { id: 'series', data: series },
      ...[...books].sort((a, b) => a.id.localeCompare(b.id)),
    ]
    // Cada página con imagen propia tiene su archivo en src/assets/og/, con su nombre.
    expect(
      withSeo.map(({ data }) => {
        const image = data.seo?.image
        return (
          image && {
            file: path.relative(root, image.src),
            format: image.format,
            width: image.width,
            height: image.height,
          }
        )
      }),
    ).toEqual([
      { file: 'src/assets/og/series.jpg', format: 'jpg', width: 1200, height: 630 },
      { file: 'src/assets/og/lamentos-de-terror.jpg', format: 'jpg', width: 1200, height: 630 },
      { file: 'src/assets/og/susurros-de-terror.jpg', format: 'jpg', width: 1200, height: 630 },
    ])
    // Imagen propia: tres archivos distintos, no la misma imagen copiada con tres nombres.
    const hashes = withSeo.map(({ data }) =>
      createHash('sha256').update(readFileSync(data.seo.image.src)).digest('hex'),
    )
    expect(new Set(hashes).size).toBe(withSeo.length)
  })

  it('does not repeat a title or a description between pages', async () => {
    const series = await seriesSchemaForTests.parseAsync(rawSeries())
    const legal = entries('legal', '.md').map(({ source }) =>
      legalSchema.parse(parseMarkdown(source).data),
    )
    const ui = uiSchema.parse(
      JSON.parse(readFileSync(path.join(root, 'src/content/ui.json'), 'utf8')),
    )
    const authorDescription = series.author.phrase ?? series.author.bio ?? ''
    // Portada, libros, autor, legales, 404 y relatos: lo que cada página pone en <title> y en la
    // descripción. Los relatos, de su seo: las 17 sinopsis pasan de 155 caracteres.
    const storyPages = stories.map(({ data }) => ({
      title: data.seo?.title,
      description: data.seo?.description,
    }))
    const pages = [
      { title: series.seo?.title, description: series.seo?.description },
      ...books.map(({ data }) => ({ title: data.seo?.title, description: data.seo?.description })),
      { title: series.author.name, description: plainText(authorDescription) },
      ...legal.map(({ title, description }) => ({ title, description })),
      { title: ui.notFound.title, description: ui.notFound.description },
      ...storyPages,
    ]
    expect(stories).toHaveLength(17)
    expect(pages).toHaveLength(24)
    const normalized = (values: (string | undefined)[]) =>
      values.map((value) => value?.trim().toLocaleLowerCase('es'))
    const titles = normalized(pages.map(({ title }) => title))
    const descriptions = normalized(pages.map(({ description }) => description))
    expect(titles).not.toContain(undefined)
    expect(descriptions).not.toContain(undefined)
    expect(new Set(titles).size).toBe(titles.length)
    expect(new Set(descriptions).size).toBe(descriptions.length)
    // Límites de los buscadores en todas las páginas, no solo en las que validan con seo, y texto
    // plano: ni marcas de cursiva (*…*) ni saltos de línea en <title> ni en la descripción.
    for (const { title, description } of pages) {
      expect(title?.trim().length).toBeGreaterThan(0)
      expect(title?.length).toBeLessThanOrEqual(60)
      expect(description?.trim().length).toBeGreaterThan(0)
      expect(description?.length).toBeLessThanOrEqual(155)
      expect(title).not.toMatch(/[*\n]/)
      expect(description).not.toMatch(/[*\n]/)
    }
  })

  it('writes the seo of each story from its own title, its book and its synopsis', async () => {
    const series = await seriesSchemaForTests.parseAsync(rawSeries())
    const lower = (value: string) => value.toLocaleLowerCase('es')
    const words = (value: string) => value.match(/[\p{L}\p{N}]+/gu) ?? []
    const bookTitles = new Map(books.map(({ id, data }) => [id, data.title]))
    expect(bookTitles.size).toBe(2)
    for (const { id, data } of stories) {
      const title = data.seo?.title ?? ''
      const description = data.seo?.description ?? ''
      const bookTitle = bookTitles.get(data.book.id) ?? ''
      const otherBook = [...bookTitles.values()].find((book) => book !== bookTitle) ?? ''
      // Título: el del relato y el de su libro, nunca el del otro libro. Los dos caben siempre en
      // 60 caracteres (el más largo, «Hasta que la muerte nos reclame» y su libro, da 52).
      expect(lower(title), id).toContain(lower(data.title))
      expect(lower(title), id).toContain(lower(bookTitle))
      expect(lower(title), id).not.toContain(lower(otherBook))
      // Descripción resumida de la sinopsis, no la sinopsis ni un corte suyo: frase completa, sin
      // puntos suspensivos de recorte.
      expect(description, id).not.toBe(data.synopsis)
      expect(description, id).toMatch(/[^.][.!?]$/u)
      // Sale de su sinopsis: comparte palabras con ella y no trae nombres propios que no estén en
      // ella ni en los títulos.
      const synopsisWords = new Set(
        words(lower(plainText(data.synopsis))).filter((w) => w.length >= 5),
      )
      const shared = new Set(words(lower(description)).filter((word) => synopsisWords.has(word)))
      expect(shared.size, `${id}: ${description}`).toBeGreaterThanOrEqual(3)
      const known = new Set(
        words([plainText(data.synopsis), data.title, bookTitle, series.author.name].join(' ')),
      )
      const invented = description
        .split(/(?<=[.!?:…])\s+/u)
        .flatMap((sentence) => words(sentence).slice(1))
        .filter((word) => /^\p{Lu}\p{Ll}+$/u.test(word) && !known.has(word))
      expect(invented, `${id}: ${description}`).toEqual([])
    }
  })
})

describe('content that must fail', () => {
  const book = rawBook
  const schema = bookSchemaForTests

  it('rejects an Amazon link outside amazon.es', async () => {
    const data = book()
    data.editions = [
      { format: 'kindle', asin: 'B0FVQFTXS6', url: 'https://www.amazon.com/dp/B0FVQFTXS6' },
    ]
    expect((await schema.safeParseAsync(data)).success).toBe(false)
  })

  it('accepts an attribution tag made of query parameters and rejects a URL', async () => {
    // Las tres posiciones del botón: tarjeta de la portada, cierre del libro y página de relato.
    for (const position of ['card', 'closing', 'story']) {
      const withTag = (tag: string) => ({ ...book(), attribution: { [position]: tag } })
      expect(
        await issuePaths(schema, withTag('maas=maas_adg_1&ref_=aa_maas&tag=maas')),
        position,
      ).toEqual([])
      expect(
        await issuePaths(schema, withTag('https://www.amazon.es/dp/A?tag=maas')),
        position,
      ).toEqual([`attribution.${position}`])
    }
  })

  it('rejects an image that does not exist', async () => {
    const data = book()
    data.cover = { image: '../../assets/books/no-existe.webp', alt: 'Portada' }
    expect((await schema.safeParseAsync(data)).success).toBe(false)
  })

  it('rejects a story whose book does not exist or whose order is repeated', () => {
    const [first, second] = stories
    const broken = [
      { ...first, data: { ...first.data, book: { id: 'no-existe' } } },
      { ...second, data: { ...second.data, order: 99 } },
      ...stories.slice(2),
    ]
    const fields = validateContent(books, broken).map((issue) => issue.field)
    expect(fields).toContain('book')
    expect(fields).toContain('order')
  })

  it('rejects a series entry without the owner data', async () => {
    // La serie real tiene que traer los cuatro datos del titular: si no, esta prueba no prueba nada.
    expect(Object.keys(rawSeries().owner ?? {}).sort()).toEqual([
      'address',
      'email',
      'name',
      'taxId',
    ])
    const withoutOwner = rawSeries()
    delete withoutOwner.owner
    expect((await seriesSchemaForTests.safeParseAsync(withoutOwner)).success).toBe(false)
  })

  it('rejects a book or a series entry without seo', async () => {
    const without = (data: Record<string, unknown>, key: string) =>
      Object.fromEntries(Object.entries(data).filter(([name]) => name !== key))
    const bookWithout = (key: string) => without(book(), key)
    const seriesWithout = (key: string) => without(rawSeries(), key)
    expect(await issuePaths(schema, bookWithout('seo'))).toEqual(['seo'])
    expect(await issuePaths(seriesSchemaForTests, seriesWithout('seo'))).toEqual(['seo'])
  })

  it('rejects a story Short that is not a YouTube identifier and a story without seo', async () => {
    const withShort = (short: unknown) => ({ ...rawStory('la-foto'), short })
    // Control: identificadores válidos, también los que empiezan por - o _.
    for (const short of ['cACK2tbX4Bc', '-Tk2PzQqxPA', '_rs5xxF-zYM']) {
      expect(await issuePaths(storySchemaForTests, withShort(short))).toEqual([])
    }
    // La URL entera, uno de 10 y otro de 12 caracteres, un carácter no admitido, vacío y null.
    for (const short of [
      'https://www.youtube.com/shorts/cACK2tbX4Bc',
      'youtu.be/cACK2tbX4Bc',
      'cACK2tbX4B',
      'cACK2tbX4Bcc',
      'cACK2tbX4B!',
      'cACK2 bX4Bc',
      '',
      null,
    ]) {
      expect(await issuePaths(storySchemaForTests, withShort(short))).toEqual(['short'])
    }
    // Sin seo, o con imagen de Open Graph (la página de relato usa la de la serie): falla en seo.
    const { seo, ...withoutSeo } = rawStory('la-foto')
    expect(await issuePaths(storySchemaForTests, withoutSeo)).toEqual(['seo'])
    expect(
      await issuePaths(storySchemaForTests, {
        ...withoutSeo,
        seo: { ...(seo as object), image: '../../assets/og/series.jpg' },
      }),
    ).toEqual(['seo'])
  })

  it('rejects an SEO image that does not measure exactly 1200 × 630', async () => {
    const withSeoImage = (image: string) => ({
      ...book(),
      seo: { title: 'Título de prueba', description: 'Descripción de prueba', image },
    })
    // Control: la misma entrada con una imagen de 1200 × 630 sí cumple el esquema.
    expect(await issuePaths(schema, withSeoImage(pngOfSize(1200, 630)))).toEqual([])
    // Sin imagen, la portada (640 × 1025), una más alta y una más ancha: todas fallan en seo.
    for (const data of [
      { ...book(), seo: { title: 'Título de prueba', description: 'Descripción de prueba' } },
      withSeoImage('../../assets/books/susurros-de-terror-cover.webp'),
      withSeoImage(pngOfSize(1200, 631)),
      withSeoImage(pngOfSize(1201, 630)),
      withSeoImage(pngOfSize(2400, 1260)),
    ]) {
      const paths = await issuePaths(schema, data)
      expect(paths).toEqual([expect.stringMatching(/^seo(\.image)?$/)])
    }
    // La serie valida igual: la regla vale para todo seo con imagen, no solo para los libros.
    const seriesSeo = { title: 'Título de prueba', description: 'Descripción de prueba' }
    expect(
      await issuePaths(seriesSchemaForTests, {
        ...rawSeries(),
        seo: { ...seriesSeo, image: pngOfSize(1200, 630) },
      }),
    ).toEqual([])
    for (const seo of [seriesSeo, { ...seriesSeo, image: pngOfSize(1200, 631) }]) {
      expect(await issuePaths(seriesSchemaForTests, { ...rawSeries(), seo })).toEqual([
        expect.stringMatching(/^seo(\.image)?$/),
      ])
    }
  })

  it('rejects interface texts with a missing key', () => {
    const ui = JSON.parse(readFileSync(path.join(root, 'src/content/ui.json'), 'utf8'))
    delete ui.notFound.homeLink
    expect(uiSchema.safeParse(ui).success).toBe(false)
  })
})

describe('missing attribution tags', () => {
  it('reports the book and position of each tag that is missing', () => {
    const book = (
      id: string,
      attribution?: { card?: string; closing?: string; story?: string },
    ) => ({
      id,
      data: { number: 1, details: { stories: 0 }, attribution },
    })
    const found = missingAttribution([
      book('a', { card: 'tag=maas' }),
      book('b'),
      book('c', { card: 'tag=maas', closing: 'tag=maas', story: 'tag=maas' }),
    ])
    expect(found.map(({ entries, field }) => `${entries[0]} ${field}`).sort()).toEqual([
      'a attribution.closing',
      'a attribution.story',
      'b attribution.card',
      'b attribution.closing',
      'b attribution.story',
    ])
    expect(found.every(({ message }) => /«[ab]»/.test(message))).toBe(true)
  })

  // La compilación avisa con el logger del loader y no falla: un aviso por etiqueta que falta.
  it('warns once per missing tag while loading, without failing', async () => {
    const tagged = books.map((entry, index) => ({
      ...entry,
      data: {
        ...entry.data,
        attribution:
          index === 0
            ? { card: 'maas=1&tag=maas', closing: 'maas=2&tag=maas', story: 'maas=3&tag=maas' }
            : {},
      },
    }))
    const warn = vi.fn()
    const context = (values: unknown[]) =>
      ({
        store: { values: () => values },
        logger: { warn, info: vi.fn(), error: vi.fn(), debug: vi.fn() },
      }) as unknown as LoaderContext
    const noop: Loader = { name: 'noop', load: async () => {} }
    const loaders = withContentValidation({ books: noop, stories: noop })

    await loaders.books.load(context(tagged))
    await loaders.stories.load(context(stories))

    // Tres posiciones por libro: card, closing y story.
    expect(warn).toHaveBeenCalledTimes((tagged.length - 1) * 3)
  })
})
