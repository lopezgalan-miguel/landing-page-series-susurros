// Enlace a Amazon de un libro y un formato. Función pura: recibe los datos de la entrada, no
// importa el módulo de colecciones de Astro. Devuelve la URL tal como está en la colección; la
// etiqueta de Attribution se añade en el PR-07.

export type Format = 'kindle' | 'paperback' | 'hardcover';

interface LinkableBook {
  title: string;
  editions: readonly { format: Format; url: string }[];
}

export function amazonLink(book: LinkableBook, format?: Format): string {
  const edition =
    format === undefined ? book.editions[0] : book.editions.find((e) => e.format === format);
  if (!edition) {
    const wanted = format ?? 'ningún formato';
    throw new Error(`El libro «${book.title}» no tiene edición en formato ${wanted}.`);
  }
  return edition.url;
}
