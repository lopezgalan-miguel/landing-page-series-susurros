// Validaciones entre entradas de books y stories (content-model.md, «Validaciones»). Funciones
// puras, sin astro:content: reciben las entradas tal como las entrega getCollection, { id, data },
// con el libro del relato ya resuelto por reference() como { id }. reference() no comprueba que el
// libro exista: lo comprueba esta función.

// Solo los campos que leen las validaciones; las entradas reales traen más.
export type BookInput = {
  id: string;
  data: {
    number: number;
    details: { stories: number };
    attribution?: { card?: string; closing?: string };
  };
};
export type StoryInput = { id: string; data: { book: { id: string }; order: number } };

// Un error: las entradas implicadas (ids), el campo y un mensaje que los nombra.
export type ContentIssue = { entries: string[]; field: string; message: string };

const quoted = (ids: readonly string[]) => ids.map((id) => `«${id}»`).join(', ');

// Agrupa los elementos por una clave, sin cambiar la lista que recibe.
const groupBy = <T, K>(items: readonly T[], key: (item: T) => K): Map<K, T[]> => {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
};

const sortedIds = (entries: readonly { id: string }[]) => entries.map(({ id }) => id).sort();

// number sin repetir entre los libros: un error por cada number compartido.
const repeatedNumbers = (books: readonly BookInput[]): ContentIssue[] =>
  [...groupBy(books, (entry) => entry.data.number)]
    .filter(([, group]) => group.length > 1)
    .map(([number, group]) => {
      const entries = sortedIds(group);
      return {
        entries,
        field: 'number',
        message: `Los libros ${quoted(entries)} repiten number ${number}.`,
      };
    });

// Relatos cuyo libro no está en books: un error por relato.
const missingBooks = (stories: readonly StoryInput[], bookIds: Set<string>): ContentIssue[] =>
  stories
    .filter((entry) => !bookIds.has(entry.data.book.id))
    .map((entry) => ({
      entries: [entry.id],
      field: 'book',
      message: `El relato «${entry.id}» tiene en book el libro «${entry.data.book.id}», que no existe.`,
    }));

// order sin repetir dentro del libro: un error por cada order compartido, con todos sus relatos.
const repeatedOrders = (bookId: string, stories: readonly StoryInput[]): ContentIssue[] =>
  [...groupBy(stories, (entry) => entry.data.order)]
    .filter(([, group]) => group.length > 1)
    .map(([order, group]) => {
      const entries = sortedIds(group);
      return {
        entries,
        field: 'order',
        message: `Los relatos ${quoted(entries)} del libro «${bookId}» repiten order ${order}.`,
      };
    });

// Órdenes consecutivos desde 1: los distintos, ordenados, tienen que ser 1, 2, 3…
const orderGaps = (bookId: string, stories: readonly StoryInput[]): ContentIssue[] => {
  const orders = [...new Set(stories.map((entry) => entry.data.order))].sort((a, b) => a - b);
  if (orders.every((order, index) => order === index + 1)) return [];
  return [
    {
      entries: [bookId],
      field: 'order',
      message: `Los relatos del libro «${bookId}» tienen order ${orders.join(', ')}: tienen que ser consecutivos desde 1.`,
    },
  ];
};

// Recuento: el libro tiene los relatos que dice su ficha (details.stories).
const countMismatch = (book: BookInput, stories: readonly StoryInput[]): ContentIssue[] => {
  const expected = book.data.details.stories;
  if (stories.length === expected) return [];
  return [
    {
      entries: [book.id],
      field: 'details.stories',
      message: `El libro «${book.id}» tiene ${stories.length} relatos y su details.stories espera ${expected}.`,
    },
  ];
};

// Todos los errores entre entradas, no solo el primero. Los relatos sin libro solo dan error de
// book: no cuentan para el order ni para el recuento de ningún libro.
export const validateContent = (
  books: readonly BookInput[],
  stories: readonly StoryInput[],
): ContentIssue[] => {
  const bookIds = new Set(books.map(({ id }) => id));
  const storiesByBook = groupBy(stories, (entry) => entry.data.book.id);

  return [
    ...repeatedNumbers(books),
    ...missingBooks(stories, bookIds),
    ...books.flatMap((book) => {
      const own = storiesByBook.get(book.id) ?? [];
      return [
        ...repeatedOrders(book.id, own),
        ...orderGaps(book.id, own),
        ...countMismatch(book, own),
      ];
    }),
  ];
};

// Lanza un Error con todos los errores, uno por línea, para que la compilación falle.
export const assertValidContent = (
  books: readonly BookInput[],
  stories: readonly StoryInput[],
): void => {
  const issues = validateContent(books, stories);
  if (issues.length === 0) return;
  const lines = issues.map((issue) => `- ${issue.message}`);
  throw new Error(`El contenido de books y stories no es válido:\n${lines.join('\n')}`);
};

// Etiquetas de Amazon Attribution que faltan: una por libro y posición sin etiqueta. No son un
// error de contenido (la web funciona sin ellas): quien las llama avisa, no falla.
export const missingAttribution = (books: readonly BookInput[]): ContentIssue[] =>
  books.flatMap((book) =>
    (['card', 'closing'] as const)
      .filter((position) => !book.data.attribution?.[position])
      .map((position) => ({
        entries: [book.id],
        field: `attribution.${position}`,
        message: `El libro «${book.id}» no tiene etiqueta de Attribution en ${position}: el botón enlaza a la ficha sin etiqueta.`,
      })),
  );
