// Otro libro de la serie para el enlace del cierre (frontend.md, «Acciones del cierre»): el
// siguiente por number o, desde el último, el primero. Función pura: recibe las entradas, no
// importa el módulo de colecciones de Astro.

interface SeriesBook {
  id: string;
  data: { number: number };
}

export interface OtherBook<Book extends SeriesBook> {
  book: Book;
  // next: el siguiente de la serie; previous: el primero, visto desde el último.
  direction: 'next' | 'previous';
}

export function otherBookOf<Book extends SeriesBook>(
  books: readonly Book[],
  current: SeriesBook,
): OtherBook<Book> {
  const series = [...books].sort((a, b) => a.data.number - b.data.number);
  const next = series.find(({ data }) => data.number > current.data.number);
  if (next) return { book: next, direction: 'next' };
  const first = series[0];
  if (!first || first.id === current.id)
    throw new Error(`No hay otro libro en la serie para «${current.id}».`);
  return { book: first, direction: 'previous' };
}
