import { type CollectionEntry, getCollection } from 'astro:content';
import { beforeAll, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { getStoriesByBook, sortStoriesOfBook } from '../../src/lib/stories';
import { type BuildResult, buildProject, writeInCopy } from './support/project';
import { expectedStories, LAMENTOS, SUSURROS } from './support/stories';

// getCollection('stories') lee .astro/data-store.json, que solo crea `astro dev` y no existe en una
// copia limpia (CI). Para que la prueba no dependa de él, se sustituye astro:content por las
// entradas reales leídas de disco, en un orden que no es el de `order`. Si el contenido llegara
// sin entradas, las pruebas fallan (hay una comprobación de recuento) en vez de pasar en vacío.
vi.mock('astro:content', async () => {
  const { readStory, storyIds } = await import('./support/stories');
  // Orden alfabético por id: distinto del orden de lectura de cada libro.
  const entries = storyIds
    .toSorted()
    .map((id) => ({ id, collection: 'stories', data: readStory(id) }))
    .map((e) => ({
      ...e,
      data: { ...e.data, book: { collection: 'books', id: e.data.book } },
    }));
  // Como getCollection de Astro: solo la colección pedida (las demás aquí no tienen entradas) y, si
  // se pasa, aplica el filtro. Así una función que lea otra colección o ignore el nombre falla, y
  // una que filtre con el segundo argumento de getCollection funciona igual que en Astro.
  return {
    getCollection: vi.fn(
      async (name: string, filter?: (item: (typeof entries)[number]) => unknown) =>
        name === 'stories' ? entries.filter((item) => (filter ? filter(item) : true)) : [],
    ),
  };
});

// Relatos de un libro ya ordenados (frontend.md, lib/stories.ts): la parte pura filtra por libro y
// ordena por `order` sin mutar la lista; getStoriesByBook la aplica a la colección `stories`.

// Entrada mínima con la forma de la colección: data.book es una referencia { collection, id }.
const entry = (id: string, book: string, order: number) => ({
  id,
  collection: 'stories' as const,
  data: { title: id, book: { collection: 'books' as const, id: book }, order },
});

const ids = (list: { id: string }[]) => list.map((item) => item.id);

describe('sortStoriesOfBook (pure part)', () => {
  const unsorted = [
    entry('c', 'libro-a', 3),
    entry('x', 'libro-b', 1),
    entry('a', 'libro-a', 1),
    entry('y', 'libro-b', 2),
    entry('b', 'libro-a', 2),
  ];

  it('returns only the stories of the requested book, ordered by order ascending', () => {
    expect(ids(sortStoriesOfBook(unsorted, 'libro-a'))).toEqual(['a', 'b', 'c']);
    expect(ids(sortStoriesOfBook(unsorted, 'libro-b'))).toEqual(['x', 'y']);
  });

  it('does not modify the list it receives', () => {
    const copy = [...unsorted];
    const result = sortStoriesOfBook(unsorted, 'libro-a');
    expect(ids(unsorted)).toEqual(ids(copy));
    expect(unsorted).toHaveLength(5);
    expect(result).not.toBe(unsorted);
  });

  it('does not modify the entries either, and works on a frozen list of frozen entries', () => {
    // Una ordenación en el sitio (sort sobre la lista recibida) o tocar data lanza con freeze.
    const deepFreeze = <T>(value: T): T => {
      if (value && typeof value === 'object') {
        Object.values(value).forEach(deepFreeze);
        Object.freeze(value);
      }
      return value;
    };
    const frozen = deepFreeze(unsorted.map((item) => structuredClone(item)));
    const before = structuredClone(frozen);
    expect(ids(sortStoriesOfBook(frozen, 'libro-a'))).toEqual(['a', 'b', 'c']);
    expect(ids(sortStoriesOfBook(frozen, 'libro-b'))).toEqual(['x', 'y']);
    expect(frozen).toEqual(before);
  });

  it('returns a new list even when every entry belongs to the book and is already sorted', () => {
    const sorted = [entry('a', 'libro-a', 1), entry('b', 'libro-a', 2)];
    const result = sortStoriesOfBook(sorted, 'libro-a');
    expect(ids(result)).toEqual(['a', 'b']);
    expect(result).not.toBe(sorted);
  });

  it('returns an empty list for a book without stories or an unknown book', () => {
    expect(sortStoriesOfBook(unsorted, 'libro-sin-relatos')).toEqual([]);
    expect(sortStoriesOfBook(unsorted, '')).toEqual([]);
    expect(sortStoriesOfBook([], 'libro-a')).toEqual([]);
  });

  it('does not match books by prefix, suffix, case or surrounding spaces', () => {
    expect(sortStoriesOfBook(unsorted, 'libro')).toEqual([]);
    expect(sortStoriesOfBook(unsorted, 'libro-a-2')).toEqual([]);
    expect(sortStoriesOfBook(unsorted, 'a')).toEqual([]);
    expect(sortStoriesOfBook(unsorted, 'LIBRO-A')).toEqual([]);
    expect(sortStoriesOfBook(unsorted, ' libro-a ')).toEqual([]);
  });

  it('filters by the referenced book, not by the id or title of the story', () => {
    // El id y el título del relato coinciden con otro libro: solo cuenta data.book.id.
    const list = [
      entry('libro-b', 'libro-a', 2),
      entry('z', 'libro-a', 1),
      entry('libro-a', 'libro-b', 1),
    ];
    expect(ids(sortStoriesOfBook(list, 'libro-a'))).toEqual(['z', 'libro-b']);
    expect(ids(sortStoriesOfBook(list, 'libro-b'))).toEqual(['libro-a']);
  });

  it('sorts numerically, not alphabetically: story 10 goes after story 9', () => {
    const list = [10, 2, 9, 1, 11, 3].map((order) => entry(`s${order}`, 'libro-a', order));
    expect(ids(sortStoriesOfBook(list, 'libro-a'))).toEqual(['s1', 's2', 's3', 's9', 's10', 's11']);
  });

  it('sorts a list given in reverse order and a shuffled one of the same book', () => {
    // Un comparador booleano (a > b) o una ordenación parcial no resiste estas entradas.
    const orders = [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
    const reversed = orders.map((order) => entry(`s${order}`, 'libro-a', order));
    const shuffled = [7, 12, 1, 10, 3, 9, 5, 2, 11, 6, 4, 8].map((order) =>
      entry(`s${order}`, 'libro-a', order),
    );
    const expected = [...orders].reverse().map((order) => `s${order}`);
    expect(ids(sortStoriesOfBook(reversed, 'libro-a'))).toEqual(expected);
    expect(ids(sortStoriesOfBook(shuffled, 'libro-a'))).toEqual(expected);
  });

  it('keeps the type of the entries it receives', () => {
    const list = [entry('a', 'libro-a', 1)];
    expectTypeOf(sortStoriesOfBook(list, 'libro-a')).toEqualTypeOf<typeof list>();
  });

  it('returns the very same entries, not copies', () => {
    const result = sortStoriesOfBook(unsorted, 'libro-a');
    expect(result).toHaveLength(3);
    expect(result[0]).toBe(unsorted[2]);
    expect(result[1]).toBe(unsorted[4]);
    expect(result[2]).toBe(unsorted[0]);
  });
});

describe('getStoriesByBook (real content)', () => {
  const expectedIds = (book: string) =>
    expectedStories.filter((story) => story.book === book).map((story) => story.id);

  it('starts from a collection with the 17 real stories, so no test below passes on an empty one', async () => {
    const collection = await getCollection('stories');
    expect(collection).toHaveLength(17);
    expect(ids(collection)).not.toEqual(expectedStories.map((story) => story.id));
  });

  it('gives the 10 stories of susurros-de-terror from "La foto" to "La compañera de piso"', async () => {
    const stories = await getStoriesByBook(SUSURROS);
    expect(ids(stories)).toEqual(expectedIds(SUSURROS));
    expect(stories).toHaveLength(10);
    expect(stories[0].data.title).toBe('La foto');
    expect(stories[9].data.title).toBe('La compañera de piso');
    expect(stories.map((story) => story.data.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('gives the 7 stories of lamentos-de-terror from "La hermana" to "La mujer"', async () => {
    const stories = await getStoriesByBook(LAMENTOS);
    expect(ids(stories)).toEqual(expectedIds(LAMENTOS));
    expect(stories).toHaveLength(7);
    expect(stories[0].data.title).toBe('La hermana');
    expect(stories[6].data.title).toBe('La mujer');
    expect(stories.map((story) => story.data.order)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('returns an empty list for an unknown book', async () => {
    expect(await getStoriesByBook('no-existe')).toEqual([]);
  });

  it('returns an empty list for an empty id, a story id or a book id in another case', async () => {
    expect(await getStoriesByBook('')).toEqual([]);
    expect(await getStoriesByBook('la-foto')).toEqual([]);
    expect(await getStoriesByBook(SUSURROS.toUpperCase())).toEqual([]);
  });

  it('returns the entries of the stories collection as they are, with all their fields', async () => {
    const collection = await getCollection('stories');
    for (const book of [SUSURROS, LAMENTOS]) {
      const stories = await getStoriesByBook(book);
      for (const story of stories) {
        expect(story.collection).toBe('stories');
        expect(story.data.book).toEqual({ collection: 'books', id: book });
        // La misma entrada que da la colección, no una copia ni una reconstruida desde disco.
        expect(story).toBe(collection.find((item: { id: string }) => item.id === story.id));
      }
    }
  });

  it('reads the stories collection with getCollection, and no other collection', async () => {
    const mocked = vi.mocked(getCollection);
    mocked.mockClear();
    await getStoriesByBook(SUSURROS);
    await getStoriesByBook(LAMENTOS);
    expect(mocked).toHaveBeenCalled();
    // Tipado explícito: con los tipos de astro:content, mock.calls queda como never.
    const calls = mocked.mock.calls as unknown as [string, ...unknown[]][];
    for (const [name] of calls) expect(name).toBe('stories');
  });

  it('splits the 17 stories between the two books, with none left out or repeated', async () => {
    const all = [...(await getStoriesByBook(SUSURROS)), ...(await getStoriesByBook(LAMENTOS))];
    const collection = await getCollection('stories');
    expect(all).toHaveLength(17);
    expect(new Set(ids(all)).size).toBe(17);
    expect(ids(all).sort()).toEqual(ids(collection).sort());
  });

  it('does not reorder the collection that getCollection returns, and repeats its result', async () => {
    const before = ids(await getCollection('stories'));
    const first = ids(await getStoriesByBook(SUSURROS));
    const second = ids(await getStoriesByBook(SUSURROS));
    expect(second).toEqual(first);
    expect(ids(await getCollection('stories'))).toEqual(before);
  });

  it('is typed as a list of entries of the stories collection', () => {
    expectTypeOf(getStoriesByBook).parameter(0).toEqualTypeOf<string>();
    expectTypeOf(getStoriesByBook).returns.resolves.toEqualTypeOf<CollectionEntry<'stories'>[]>();
  });
});

// Las pruebas de arriba simulan astro:content. Esta compila de verdad una copia del proyecto con un
// endpoint que llama a getStoriesByBook, para comprobar que la función funciona con la colección y
// las referencias reales de Astro (data.book tal como lo entrega reference('books')) y no solo con
// la simulación. El endpoint solo existe en la copia temporal.
describe('getStoriesByBook (real Astro build)', () => {
  const BUILD_TIMEOUT = 60_000;
  const probe = 'stories-by-book-probe.json';
  const probedBooks = [SUSURROS, LAMENTOS, 'no-existe', 'la-foto'];
  interface ProbedStory {
    id: string;
    collection: string;
    title: string;
    order: number;
    book: unknown;
  }
  let result: BuildResult;
  let probed: Record<string, ProbedStory[]>;

  beforeAll(() => {
    result = buildProject({
      prepare: (dir) =>
        writeInCopy(
          dir,
          `src/pages/${probe}.ts`,
          [
            "import { getStoriesByBook } from '../lib/stories';",
            '',
            'export async function GET() {',
            '  const result: Record<string, unknown> = {};',
            `  for (const book of ${JSON.stringify(probedBooks)})`,
            '    result[book] = (await getStoriesByBook(book)).map(({ id, collection, data }) => ({',
            '      id,',
            '      collection,',
            '      title: data.title,',
            '      order: data.order,',
            '      book: data.book,',
            '    }));',
            '  return new Response(JSON.stringify(result));',
            '}',
            '',
          ].join('\n'),
        ),
      read: [probe],
    });
    const json = result.files[probe];
    probed = json === undefined ? {} : (JSON.parse(json) as Record<string, ProbedStory[]>);
  }, BUILD_TIMEOUT);

  it('builds and generates the probe that calls getStoriesByBook', () => {
    expect(result.status, result.output).toBe(0);
    expect(result.files[probe], result.output).toBeDefined();
  });

  it('gives the stories of each book in the order of the mockup, with their titles', () => {
    for (const book of [SUSURROS, LAMENTOS]) {
      const expected = expectedStories
        .filter((story) => story.book === book)
        .map(({ id, title, order }) => ({ id, title, order }));
      expect(probed[book]?.map(({ id, title, order }) => ({ id, title, order }))).toEqual(expected);
    }
    expect(probed[SUSURROS]).toHaveLength(10);
    expect(probed[LAMENTOS]).toHaveLength(7);
  });

  it('returns entries of the stories collection that reference their book', () => {
    for (const book of [SUSURROS, LAMENTOS])
      for (const story of probed[book] ?? []) {
        expect(story.collection).toBe('stories');
        expect(story.book).toEqual({ collection: 'books', id: book });
      }
  });

  it('returns an empty list for an unknown book and for a story id', () => {
    expect(probed['no-existe']).toEqual([]);
    expect(probed['la-foto']).toEqual([]);
  });
});
