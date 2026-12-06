// Enlace a Amazon de un libro y un formato. Función pura: recibe los datos de la entrada, no
// importa el módulo de colecciones de Astro. Devuelve la URL de la edición con los parámetros de
// la etiqueta de Attribution de la posición del botón; sin etiqueta, la URL tal cual.

export type Format = 'kindle' | 'paperback' | 'hardcover'

// Dónde va el botón: tarjeta de la portada, cierre del libro y página de relato. Cada posición
// tiene su etiqueta de Attribution (content-model.md, «attribution»).
export const positions = ['card', 'closing', 'story'] as const

export type Position = (typeof positions)[number]

interface LinkableBook {
  title: string
  editions: readonly { format: Format; url: string }[]
  attribution?: { [position in Position]?: string | undefined } | undefined
}

export const amazonLink = (book: LinkableBook, format?: Format, position?: Position): string => {
  const edition =
    format === undefined ? book.editions[0] : book.editions.find((e) => e.format === format)
  if (!edition) {
    const wanted = format ?? 'ningún formato'
    throw new Error(`El libro «${book.title}» no tiene edición en formato ${wanted}.`)
  }
  const tag = position && book.attribution?.[position]
  if (!tag) return edition.url
  const url = new URL(edition.url)
  for (const [key, value] of new URLSearchParams(tag)) url.searchParams.append(key, value)
  return url.href
}
