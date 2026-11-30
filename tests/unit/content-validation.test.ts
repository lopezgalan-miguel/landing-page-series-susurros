import { describe, expect, it } from 'vitest';
import {
  assertValidContent,
  validateContent,
  type ContentIssue,
} from '../../src/lib/content-validation';

// Validaciones entre entradas de books y stories (content-model.md, «Validaciones»): funciones
// puras que reciben las entradas tal como las entrega getCollection, { id, data }, con el libro
// del relato ya resuelto por reference() como { id, collection }. Cada error dice las entradas
// implicadas (ids), el campo y un mensaje que los nombra. Aún no se enganchan a la compilación.

type BookEntry = { id: string; data: { number: number; details: { stories: number } } };
type StoryEntry = { id: string; data: { book: { id: string; collection: string }; order: number } };

const SUSURROS = 'susurros-de-terror';
const LAMENTOS = 'lamentos-de-terror';

// Relatos de cada libro, por orden (los ids son los nombres de archivo de src/content/stories/).
const SUSURROS_STORIES = [
  'la-foto',
  'el-restaurante',
  'el-amor',
  'hasta-que-la-muerte-nos-reclame',
  'el-cafe',
  'la-hora-de-comer',
  'la-habitacion-301',
  'el-tren',
  'el-viaje',
  'la-companera-de-piso',
];
const LAMENTOS_STORIES = [
  'la-hermana',
  'el-peso-de-la-culpa',
  'la-ultima-pasajera',
  'el-precio-del-exito',
  'carne-para-el-diablo',
  'el-manuscrito-perfecto',
  'la-mujer',
];

// Entradas mínimas: solo los campos que leen las validaciones.
const book = (id: string, number: number, stories: number): BookEntry => ({
  id,
  data: { number, details: { stories } },
});
const story = (id: string, bookId: string, order: number): StoryEntry => ({
  id,
  data: { book: { id: bookId, collection: 'books' }, order },
});

// Las colecciones válidas: 2 libros y 17 relatos (10 y 7), órdenes 1..10 y 1..7.
const validBooks = (): BookEntry[] => [book(SUSURROS, 1, 10), book(LAMENTOS, 2, 7)];
const validStories = (): StoryEntry[] => [
  ...SUSURROS_STORIES.map((id, index) => story(id, SUSURROS, index + 1)),
  ...LAMENTOS_STORIES.map((id, index) => story(id, LAMENTOS, index + 1)),
];

// Cambia el order de un relato de la lista.
const withOrder = (stories: StoryEntry[], id: string, order: number): StoryEntry[] =>
  stories.map((entry) => (entry.id === id ? story(entry.id, entry.data.book.id, order) : entry));

// Las entradas por orden alfabético de id: mezcla los dos libros y desordena los order, para
// que ninguna regla dependa de que los relatos lleguen agrupados o por orden.
const shuffled = (stories: StoryEntry[]): StoryEntry[] =>
  [...stories].sort((a, b) => a.id.localeCompare(b.id));

// Entradas y campo de cada error, sin el mensaje y con las entradas ordenadas, para comparar
// sin depender del orden en que la función recorre las listas.
const shapeOf = (issue: ContentIssue) => ({
  entries: [...issue.entries].sort(),
  field: issue.field,
});
const shapes = (issues: ContentIssue[]) => issues.map(shapeOf);
const issuesWith = (issues: ContentIssue[], field: string) =>
  issues.filter((issue) => issue.field === field);

// Comprueba que el mensaje nombra cada entrada, el campo y los textos indicados.
const expectMessageNames = (issue: ContentIssue, extra: string[] = []) => {
  for (const id of issue.entries) expect(issue.message, issue.message).toContain(id);
  expect(issue.message, issue.message).toContain(issue.field);
  for (const value of extra) expect(issue.message, issue.message).toContain(value);
};

describe('validateContent', () => {
  describe('valid collections', () => {
    it('returns no issues for 2 books and 17 stories (10 and 7, orders 1..10 and 1..7)', () => {
      expect(validateContent(validBooks(), validStories())).toEqual([]);
    });

    it('does not depend on the order in which the entries arrive', () => {
      const stories = validStories().reverse();
      const books = validBooks().reverse();
      expect(validateContent(books, stories)).toEqual([]);
    });

    it('takes the expected story count from details.stories of each book, not from a constant', () => {
      // Un libro con 3 relatos y otro con 1, si sus fichas dicen 3 y 1, es válido.
      const books = [book(SUSURROS, 1, 3), book(LAMENTOS, 2, 1)];
      const stories = [
        story('la-foto', SUSURROS, 1),
        story('el-restaurante', SUSURROS, 2),
        story('el-amor', SUSURROS, 3),
        story('la-hermana', LAMENTOS, 1),
      ];
      expect(validateContent(books, stories)).toEqual([]);
    });

    it('accepts book ids other than the two of the series', () => {
      const books = [book('otro-libro', 1, 2)];
      const stories = [story('uno', 'otro-libro', 1), story('dos', 'otro-libro', 2)];
      expect(validateContent(books, stories)).toEqual([]);
    });

    it('returns no issues for empty collections', () => {
      expect(validateContent([], [])).toEqual([]);
    });

    it('does not modify the entries it receives', () => {
      const books = validBooks();
      const stories = withOrder(validStories(), 'el-restaurante', 1);
      const before = JSON.stringify({ books, stories });
      validateContent(books, stories);
      expect(JSON.stringify({ books, stories })).toBe(before);
    });
  });

  describe('order repeated within a book', () => {
    // «El restaurante» pasa a order 1, el de «La foto»: repetido y, además, falta el 2.
    const stories = () => withOrder(validStories(), 'el-restaurante', 1);

    it('reports an issue that names the two entries and the field order', () => {
      const issues = validateContent(validBooks(), stories());
      expect(shapes(issues)).toContainEqual({
        entries: ['el-restaurante', 'la-foto'],
        field: 'order',
      });
      const repeated = issuesWith(issues, 'order').find((issue) => issue.entries.length === 2);
      expect(repeated).toBeDefined();
      expectMessageNames(repeated as ContentIssue);
    });

    it('does not name the story of the other book with the same order', () => {
      const issues = validateContent(validBooks(), stories());
      const named = issues.flatMap((issue) => issue.entries);
      expect(named).not.toContain('la-hermana');
      expect(named).not.toContain(LAMENTOS);
    });

    it('names every entry when three stories share the same order', () => {
      const three = withOrder(stories(), 'el-amor', 1);
      const issues = issuesWith(validateContent(validBooks(), three), 'order');
      const named = new Set(issues.flatMap((issue) => issue.entries));
      for (const id of ['la-foto', 'el-restaurante', 'el-amor'])
        expect(named.has(id), id).toBe(true);
      expect(named.has('la-hermana')).toBe(false);
    });

    it('reports a repeated order even when the book count and the order set look right', () => {
      // Libro de 3 relatos con órdenes 1, 2 y 2: el recuento cuadra, el order no.
      const books = [book(SUSURROS, 1, 3), book(LAMENTOS, 2, 1)];
      const entries = [
        story('la-foto', SUSURROS, 1),
        story('el-restaurante', SUSURROS, 2),
        story('el-amor', SUSURROS, 2),
        story('la-hermana', LAMENTOS, 1),
      ];
      const issues = validateContent(books, entries);
      expect(shapes(issues)).toContainEqual({
        entries: ['el-amor', 'el-restaurante'],
        field: 'order',
      });
      expect(issues.every((issue) => issue.field === 'order')).toBe(true);
      // La pareja repetida se informa una sola vez, no una por cada relato.
      const repeated = issues.filter((issue) => issue.entries.includes('el-amor'));
      expect(repeated).toHaveLength(1);
    });

    it('detects a repeated order when the two stories are far apart in the list', () => {
      // «El viaje» (9) pasa a order 1, el de «La foto». Por orden alfabético, entre los dos hay
      // otros relatos: una comprobación que solo compare cada relato con el anterior no lo ve.
      const entries = shuffled(withOrder(validStories(), 'el-viaje', 1));
      const ids = entries.map((entry) => entry.id);
      expect(Math.abs(ids.indexOf('el-viaje') - ids.indexOf('la-foto'))).toBeGreaterThan(1);
      const issues = validateContent(validBooks(), entries);
      expect(shapes(issues)).toContainEqual({ entries: ['el-viaje', 'la-foto'], field: 'order' });
      expect(issues.every((issue) => issue.field === 'order')).toBe(true);
      const named = issues.flatMap((issue) => issue.entries);
      expect(named).not.toContain(LAMENTOS);
      expect(named).not.toContain('la-hermana');
    });
  });

  describe('same order in different books', () => {
    it('is not an issue', () => {
      // En las colecciones válidas, cada order del 1 al 7 aparece en los dos libros.
      const issues = validateContent(validBooks(), validStories());
      expect(issues).toEqual([]);
    });

    it('is not an issue with two books of a single story each', () => {
      const books = [book(SUSURROS, 1, 1), book(LAMENTOS, 2, 1)];
      const stories = [story('la-foto', SUSURROS, 1), story('la-hermana', LAMENTOS, 1)];
      expect(validateContent(books, stories)).toEqual([]);
    });
  });

  describe('book that does not exist', () => {
    // Un relato más, que apunta a un libro que no está en books.
    const stories = () => [...validStories(), story('el-huerfano', 'libro-inexistente', 1)];

    it('reports exactly one issue that names the entry, the field book and the value', () => {
      const issues = validateContent(validBooks(), stories());
      expect(shapes(issues)).toEqual([{ entries: ['el-huerfano'], field: 'book' }]);
      expectMessageNames(issues[0] as ContentIssue, ['libro-inexistente']);
    });

    it('reports it even when the book id only differs in case or spacing', () => {
      for (const id of ['Susurros-de-terror', ' susurros-de-terror', 'susurros-de-terror ']) {
        const entries = validStories().map((entry) =>
          entry.id === 'la-foto' ? story('la-foto', id, 1) : entry,
        );
        const issues = validateContent(validBooks(), entries);
        expect(shapes(issuesWith(issues, 'book')), JSON.stringify(id)).toEqual([
          { entries: ['la-foto'], field: 'book' },
        ]);
      }
    });

    it('reports it for every story whose book does not exist', () => {
      const entries = [
        ...validStories(),
        story('el-huerfano', 'libro-inexistente', 1),
        story('el-otro-huerfano', 'otro-inexistente', 1),
      ];
      const issues = validateContent(validBooks(), entries);
      expect(shapes(issues)).toEqual(
        expect.arrayContaining([
          { entries: ['el-huerfano'], field: 'book' },
          { entries: ['el-otro-huerfano'], field: 'book' },
        ]),
      );
      expect(issues).toHaveLength(2);
    });

    it('reports only book issues for two stories of the same missing book with the same order', () => {
      // Los dos huérfanos comparten libro fantasma y order: no hay order repetido ni recuento
      // de un libro que no existe, solo dos errores de book.
      const entries = [
        ...validStories(),
        story('el-huerfano', 'libro-inexistente', 1),
        story('el-otro-huerfano', 'libro-inexistente', 1),
      ];
      const issues = validateContent(validBooks(), entries);
      expect(shapes(issues)).toEqual(
        expect.arrayContaining([
          { entries: ['el-huerfano'], field: 'book' },
          { entries: ['el-otro-huerfano'], field: 'book' },
        ]),
      );
      expect(issues).toHaveLength(2);
    });

    it('reports every story when there are no books at all', () => {
      const issues = validateContent([], [story('la-foto', SUSURROS, 1)]);
      expect(shapes(issues)).toEqual([{ entries: ['la-foto'], field: 'book' }]);
      expectMessageNames(issues[0] as ContentIssue, [SUSURROS]);
    });
  });

  describe('orders that are not consecutive from 1', () => {
    it('reports a gap (1, 2, 4…) naming the book and the field order', () => {
      // Lamentos con órdenes 1, 2, 4, 5, 6, 7 y 8: siete relatos, como dice su ficha.
      const stories = validStories().map((entry) =>
        entry.data.book.id === LAMENTOS && entry.data.order >= 3
          ? story(entry.id, LAMENTOS, entry.data.order + 1)
          : entry,
      );
      const issues = validateContent(validBooks(), stories);
      expect(shapes(issues)).toEqual([{ entries: [LAMENTOS], field: 'order' }]);
      expectMessageNames(issues[0] as ContentIssue);
    });

    it('reports orders that do not start at 1 naming the book and the field order', () => {
      // Susurros con órdenes 2..11: diez relatos, sin repetir, pero sin el 1.
      const stories = validStories().map((entry) =>
        entry.data.book.id === SUSURROS ? story(entry.id, SUSURROS, entry.data.order + 1) : entry,
      );
      const issues = validateContent(validBooks(), stories);
      expect(shapes(issues)).toEqual([{ entries: [SUSURROS], field: 'order' }]);
      expectMessageNames(issues[0] as ContentIssue);
    });

    it('reports a gap also when the stories arrive mixed and out of order', () => {
      const stories = shuffled(withOrder(validStories(), 'la-ultima-pasajera', 8));
      const issues = validateContent(validBooks(), stories);
      expect(shapes(issues)).toEqual([{ entries: [LAMENTOS], field: 'order' }]);
    });

    it('reports a book whose only story does not have order 1', () => {
      const books = [book(SUSURROS, 1, 1)];
      const issues = validateContent(books, [story('la-foto', SUSURROS, 2)]);
      expect(shapes(issues)).toEqual([{ entries: [SUSURROS], field: 'order' }]);
    });

    it('reports a gap in one book without naming the other', () => {
      const stories = withOrder(validStories(), 'la-mujer', 9);
      const issues = validateContent(validBooks(), stories);
      expect(shapes(issues)).toEqual([{ entries: [LAMENTOS], field: 'order' }]);
    });
  });

  describe('story count of each book', () => {
    it('reports a book with 9 stories when 10 are expected, naming the book and both counts', () => {
      // Sin «La compañera de piso» (order 10): órdenes 1..9, consecutivos.
      const stories = validStories().filter((entry) => entry.id !== 'la-companera-de-piso');
      const issues = validateContent(validBooks(), stories);
      expect(shapes(issues)).toEqual([{ entries: [SUSURROS], field: 'details.stories' }]);
      expectMessageNames(issues[0] as ContentIssue, ['9', '10']);
    });

    it('reports a book with 8 stories when 7 are expected, naming the book and both counts', () => {
      const stories = [...validStories(), story('un-relato-de-mas', LAMENTOS, 8)];
      const issues = validateContent(validBooks(), stories);
      expect(shapes(issues)).toEqual([{ entries: [LAMENTOS], field: 'details.stories' }]);
      expectMessageNames(issues[0] as ContentIssue, ['8', '7']);
    });

    it('reports a book with no stories at all, naming the book and both counts', () => {
      const stories = validStories().filter((entry) => entry.data.book.id !== LAMENTOS);
      const issues = validateContent(validBooks(), stories);
      expect(shapes(issues)).toEqual([{ entries: [LAMENTOS], field: 'details.stories' }]);
      expectMessageNames(issues[0] as ContentIssue, ['0', '7']);
    });

    it('compares with details.stories of the book, also when it is not 10 nor 7', () => {
      // La ficha dice 9 y hay 10: el error sale del dato, no de una constante.
      const books = [book(SUSURROS, 1, 9), book(LAMENTOS, 2, 7)];
      const issues = validateContent(books, validStories());
      expect(shapes(issues)).toEqual([{ entries: [SUSURROS], field: 'details.stories' }]);
      expectMessageNames(issues[0] as ContentIssue, ['9', '10']);
    });

    it('tells the expected count from the actual one', () => {
      // Ficha de 10 con 9 relatos y ficha de 9 con 10: los mensajes no pueden ser iguales.
      const missing = validStories().filter((entry) => entry.id !== 'la-companera-de-piso');
      const [fewer] = validateContent(validBooks(), missing);
      const [more] = validateContent([book(SUSURROS, 1, 9), book(LAMENTOS, 2, 7)], validStories());
      expect(fewer?.field).toBe('details.stories');
      expect(more?.field).toBe('details.stories');
      expect(fewer?.message).not.toBe(more?.message);
    });

    it('does not count the stories of the other book', () => {
      // Los dos libros con la misma ficha de 10: Lamentos, con 7, falla; Susurros, no.
      const books = [book(SUSURROS, 1, 10), book(LAMENTOS, 2, 10)];
      const issues = validateContent(books, validStories());
      expect(shapes(issues)).toEqual([{ entries: [LAMENTOS], field: 'details.stories' }]);
    });
  });

  describe('book number repeated', () => {
    it('reports an issue that names the two entries and the field number', () => {
      const books = [book(SUSURROS, 1, 10), book(LAMENTOS, 1, 7)];
      const issues = validateContent(books, validStories());
      expect(shapes(issues)).toEqual([{ entries: [LAMENTOS, SUSURROS].sort(), field: 'number' }]);
      expectMessageNames(issues[0] as ContentIssue);
    });

    it('names only the books that share the number', () => {
      const books = [book(SUSURROS, 1, 10), book(LAMENTOS, 2, 7), book('tercer-libro', 1, 0)];
      const issues = issuesWith(validateContent(books, validStories()), 'number');
      expect(shapes(issues)).toEqual([
        { entries: [SUSURROS, 'tercer-libro'].sort(), field: 'number' },
      ]);
      expectMessageNames(issues[0] as ContentIssue);
    });

    it('does not report two books with different numbers', () => {
      const books = [book(SUSURROS, 2, 10), book(LAMENTOS, 1, 7)];
      expect(validateContent(books, validStories())).toEqual([]);
    });
  });

  describe('several failures at once', () => {
    // Order repetido en Susurros, un relato sin libro, un relato de más en Lamentos y number
    // repetido: cuatro reglas a la vez.
    const books = () => [book(SUSURROS, 1, 10), book(LAMENTOS, 1, 7)];
    const stories = () => [
      ...withOrder(validStories(), 'el-restaurante', 1),
      story('el-huerfano', 'libro-inexistente', 1),
      story('un-relato-de-mas', LAMENTOS, 8),
    ];

    it('reports all of them, not only the first one', () => {
      const issues = validateContent(books(), stories());
      expect(shapes(issues)).toEqual(
        expect.arrayContaining([
          { entries: ['el-restaurante', 'la-foto'], field: 'order' },
          { entries: ['el-huerfano'], field: 'book' },
          { entries: [LAMENTOS], field: 'details.stories' },
          { entries: [LAMENTOS, SUSURROS].sort(), field: 'number' },
        ]),
      );
      for (const issue of issues) expectMessageNames(issue);
    });

    it('reports every repeated order of every book', () => {
      const entries = withOrder(
        withOrder(validStories(), 'el-restaurante', 1),
        'el-peso-de-la-culpa',
        1,
      );
      const issues = validateContent(validBooks(), entries);
      expect(shapes(issues)).toEqual(
        expect.arrayContaining([
          { entries: ['el-restaurante', 'la-foto'], field: 'order' },
          { entries: ['el-peso-de-la-culpa', 'la-hermana'], field: 'order' },
        ]),
      );
    });
  });
});

describe('assertValidContent', () => {
  it('does not throw for valid collections', () => {
    expect(() => assertValidContent(validBooks(), validStories())).not.toThrow();
  });

  it('throws an Error whose message has every issue', () => {
    const books = [book(SUSURROS, 1, 10), book(LAMENTOS, 1, 7)];
    const stories = [
      ...withOrder(validStories(), 'el-restaurante', 1),
      story('el-huerfano', 'libro-inexistente', 1),
    ];
    const issues = validateContent(books, stories);
    expect(issues.length).toBeGreaterThanOrEqual(3);

    let thrown: unknown;
    try {
      assertValidContent(books, stories);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    const message = (thrown as Error).message;
    for (const issue of issues) expect(message).toContain(issue.message);
    for (const id of [
      'el-restaurante',
      'la-foto',
      'el-huerfano',
      'libro-inexistente',
      SUSURROS,
      LAMENTOS,
    ]) {
      expect(message).toContain(id);
    }
    for (const field of ['order', 'book', 'number']) expect(message).toContain(field);
  });

  it('throws for a single issue', () => {
    const stories = validStories().filter((entry) => entry.id !== 'la-mujer');
    const [issue] = validateContent(validBooks(), stories);
    expect(issue).toBeDefined();
    let thrown: unknown;
    try {
      assertValidContent(validBooks(), stories);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    const message = (thrown as Error).message;
    expect(message).toContain((issue as ContentIssue).message);
    expect(message).toContain(LAMENTOS);
    expect(message).toContain('details.stories');
  });
});
