// Enlace a Amazon de un libro y un formato. Función pura: recibe los datos de la entrada, no
// importa el módulo de colecciones de Astro. Devuelve la URL de la edición con los parámetros de
// la etiqueta de Attribution de la posición del botón; sin etiqueta, la URL tal cual.

export type Format = 'kindle' | 'paperback' | 'hardcover';

interface LinkableBook {
  title: string;
  editions: readonly { format: Format; url: string }[];
  attribution?: { card?: string | undefined; closing?: string | undefined } | undefined;
}

export type Position = 'card' | 'closing';

export function amazonLink(book: LinkableBook, format?: Format, position?: Position): string {
  const edition =
    format === undefined ? book.editions[0] : book.editions.find((e) => e.format === format);
  if (!edition) {
    const wanted = format ?? 'ningún formato';
    throw new Error(`El libro «${book.title}» no tiene edición en formato ${wanted}.`);
  }
  const tag = position && book.attribution?.[position];
  if (!tag) return edition.url;
  const url = new URL(edition.url);
  for (const [key, value] of new URLSearchParams(tag)) url.searchParams.append(key, value);
  return url.href;
}
