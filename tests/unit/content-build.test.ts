import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { hasMockupTemplate, readMockupTemplate, slice } from './support/mockup';
import {
  addCollectionProbe,
  buildProject,
  probePath,
  writeInCopy,
  type BuildResult,
} from './support/project';
import {
  expectedStories,
  LAMENTOS,
  readStoryFile,
  storyIds,
  storyPath,
  SUSURROS,
  writeStory,
  type RawStory,
} from './support/stories';
import { parseYaml } from './support/yaml';

// Compilación de las colecciones con `stories` (content-model.md, «Validaciones»): la compilación
// real termina con 2 libros, 1 serie y 17 relatos; y una copia temporal con un relato mal hecho no
// compila y dice qué entrada y qué campo. Las validaciones entre entradas (order repetido o con
// huecos, libro inexistente, recuentos 10 y 7) se ejecutan en la compilación aunque ninguna página
// use la colección: reference() de Astro 7 solo registra un error si el libro no existe, sin
// detener la compilación (content-layer.js, #validateReferences).

const BUILD_TIMEOUT = 60_000;

interface ProbedImage {
  src: string;
  width: number;
  height: number;
  format: string;
}
interface ProbedStory {
  id: string;
  data: Omit<RawStory, 'book' | 'image'> & {
    book: { id: string; collection: string };
    image: ProbedImage;
  };
}
interface ProbedEntry {
  id: string;
  data: Record<string, unknown>;
}

// Cambia la entrada de un relato en la copia (frontmatter como JSON, que es YAML válido).
const editStory =
  (id: string, change: (story: RawStory) => void) =>
  (dir: string): void => {
    const storiesDir = path.join(dir, 'src/content/stories');
    const { data, body } = readStoryFile(id, storiesDir);
    change(data);
    writeStory(storyPath(id, storiesDir), data, body);
  };

// Añade a la copia un relato nuevo, copiando los datos de uno real con algunos cambios.
const addStory =
  (id: string, from: string, change: Partial<RawStory>) =>
  (dir: string): void => {
    const storiesDir = path.join(dir, 'src/content/stories');
    const { data } = readStoryFile(from, storiesDir);
    writeStory(storyPath(id, storiesDir), {
      ...data,
      title: `Relato de prueba ${id}`,
      synopsis: `Sinopsis de prueba de ${id}.`,
      alt: `Texto alternativo de prueba de ${id}.`,
      ...change,
    });
  };

const removeStory =
  (id: string) =>
  (dir: string): void =>
    rmSync(storyPath(id, path.join(dir, 'src/content/stories')));

// Cambia la entrada de un libro en la copia (JSON, que es YAML válido).
const editBook =
  (id: string, change: (book: { number: number; details: { stories: number } }) => void) =>
  (dir: string): void => {
    const file = path.join(dir, 'src/content/books', `${id}.yaml`);
    const book = parseYaml(readFileSync(file, 'utf8')) as {
      number: number;
      details: { stories: number };
    };
    change(book);
    writeFileSync(file, JSON.stringify(book, null, 2));
  };

const removeBook =
  (id: string) =>
  (dir: string): void =>
    rmSync(path.join(dir, 'src/content/books', `${id}.yaml`));

// Deja la copia con una sola página que no usa ninguna colección ni el layout: así se ve que las
// validaciones no dependen de que una página llame a getCollection.
const withoutPagesUsingContent = (dir: string): void => {
  const pagesDir = path.join(dir, 'src/pages');
  for (const entry of readdirSync(pagesDir))
    rmSync(path.join(pagesDir, entry), { recursive: true, force: true });
  writeInCopy(
    dir,
    'src/pages/index.astro',
    '<html lang="es"><head><title>Prueba</title></head><body></body></html>\n',
  );
};

const buildWith = (...changes: ((dir: string) => void)[]): BuildResult =>
  buildProject({ prepare: (dir) => changes.forEach((change) => change(dir)) });

// Como buildWith, pero la copia se compila antes una vez sin cambios: la compilación con el cambio
// encuentra la caché de contenido de la anterior y el loader glob no vuelve a validar las entradas
// que no han cambiado. La primera tiene que haber compilado.
const buildWarmWith = (...changes: ((dir: string) => void)[]): BuildResult => {
  const result = buildProject({
    warm: true,
    prepare: (dir) => changes.forEach((change) => change(dir)),
    read: [probePath('stories')],
  });
  expect(result.warmup?.status, result.warmup?.output).toBe(0);
  return result;
};

// Hay una línea propia de la salida que cumple todas las condiciones.
const hasLine = (output: string, ...checks: (RegExp | string)[]): boolean =>
  ownLines(output).some((line) =>
    checks.every((check) => (typeof check === 'string' ? line.includes(check) : check.test(line))),
  );

// Mensaje de Astro al fallar el esquema: «stories → <id> data does not match collection schema».
const schemaErrorOf = (id: string) => new RegExp(`stories → ${id}\\b`);

// Líneas de la salida, sin el aviso de referencias de Astro («Invalid content reference…»), que
// no detiene la compilación: lo que queda tiene que venir de las validaciones del proyecto.
const ownLines = (output: string): string[] =>
  output.split('\n').filter((line) => !/Invalid content reference/.test(line));

const failed = (result: BuildResult) => {
  expect(result.status, result.output).not.toBe(0);
  expect(result.built, result.output).toBe(false);
};

describe('content build with the stories collection', () => {
  // La compilación real, con páginas de prueba que vuelcan las tres colecciones.
  let real: BuildResult;
  const probed: { books: ProbedEntry[]; series: ProbedEntry[]; stories: ProbedStory[] } = {
    books: [],
    series: [],
    stories: [],
  };
  beforeAll(() => {
    real = buildProject({
      prepare: (dir) => {
        for (const collection of ['books', 'series', 'stories'])
          addCollectionProbe(dir, collection);
      },
      read: [probePath('books'), probePath('series'), probePath('stories'), '404.html'],
    });
    for (const collection of ['books', 'series', 'stories'] as const) {
      const json = real.files[probePath(collection)];
      if (json) Object.assign(probed, { [collection]: JSON.parse(json) as unknown });
    }
  }, BUILD_TIMEOUT);

  it('builds the real project with 2 books, 1 series entry and 17 stories', () => {
    expect(real.status, real.output).toBe(0);
    expect(real.built).toBe(true);
    // Sin la colección declarada, getCollection('stories') solo avisa y devuelve una lista vacía.
    expect(real.output).not.toMatch(/collection "?stories"? does not exist|not defined/i);
    expect(real.output).not.toMatch(/Invalid content reference/);
    expect(probed.books).toHaveLength(2);
    expect(probed.series).toHaveLength(1);
    expect(probed.stories).toHaveLength(17);
    expect(real.files['404.html'], real.output).toBeDefined();
  });

  it('getCollection("stories") returns 10 stories of Susurros and 7 of Lamentos', () => {
    const books = probed.stories.map(({ data }) => data.book.id);
    expect(books.filter((book) => book === SUSURROS)).toHaveLength(10);
    expect(books.filter((book) => book === LAMENTOS)).toHaveLength(7);
    expect(books).toHaveLength(17);
  });

  it('getCollection("stories") returns the 17 entries with their file name as id', () => {
    expect(probed.stories.map(({ id }) => id).sort()).toEqual([...storyIds].sort());
  });

  it('resolves each book with reference() to an existing entry of books', () => {
    expect(probed.stories).toHaveLength(17);
    const bookIds = probed.books.map(({ id }) => id);
    for (const { id, book, order } of expectedStories) {
      const built = probed.stories.find((entry) => entry.id === id);
      expect(built?.data.book, id).toEqual({ id: book, collection: 'books' });
      expect(bookIds, id).toContain(built?.data.book.id);
      expect(built?.data.order, id).toBe(order);
    }
  });

  it('the built entries keep the texts of the files unchanged', () => {
    expect(probed.stories).toHaveLength(17);
    for (const id of storyIds) {
      const { data } = readStoryFile(id);
      const built = probed.stories.find((entry) => entry.id === id);
      expect(
        { title: built?.data.title, synopsis: built?.data.synopsis, alt: built?.data.alt },
        id,
      ).toEqual({ title: data.title, synopsis: data.synopsis, alt: data.alt });
      expect(Object.keys(built?.data ?? {}).sort(), id).toEqual(
        ['alt', 'book', 'image', 'order', 'synopsis', 'title'].sort(),
      );
    }
  });

  it('resolves each story image with image() to its own square WebP file', () => {
    expect(probed.stories).toHaveLength(17);
    for (const { id, data } of probed.stories) {
      expect(typeof data.image, id).toBe('object');
      expect(data.image.src, id).toMatch(new RegExp(`/${id}\\.[\\w-]+\\.webp$`));
      expect(data.image.format, id).toBe('webp');
      expect(Number.isInteger(data.image.width) && data.image.width > 0, id).toBe(true);
      // Imagen cuadrada (content-model.md).
      expect(data.image.height, id).toBe(data.image.width);
    }
  });

  it.skipIf(!hasMockupTemplate)(
    'resolves each story image with the size that the mockup declares for it',
    () => {
      expect(probed.stories).toHaveLength(17);
      const html = readMockupTemplate();
      for (const { id, source } of expectedStories) {
        const img = slice(html, `<img src="{{${source}}}"`, '>');
        const width = Number(img.match(/\bwidth="(\d+)"/)?.[1]);
        const height = Number(img.match(/\bheight="(\d+)"/)?.[1]);
        const built = probed.stories.find((entry) => entry.id === id);
        expect({ width: built?.data.image.width, height: built?.data.image.height }, id).toEqual({
          width,
          height,
        });
      }
    },
  );

  it(
    'builds with only a page that uses no collection (control of the next cases)',
    { timeout: BUILD_TIMEOUT },
    () => {
      const result = buildWith(withoutPagesUsingContent);
      expect(result.status, result.output).toBe(0);
      expect(result.built).toBe(true);
    },
  );
});

describe('content build fails with a wrong story', () => {
  it.each([
    [
      'without alt',
      (story: RawStory) => {
        delete (story as Partial<RawStory>).alt;
      },
    ],
    [
      'with an empty alt',
      (story: RawStory) => {
        story.alt = '';
      },
    ],
    [
      'with an alt of only spaces',
      (story: RawStory) => {
        story.alt = '   ';
      },
    ],
  ])(
    'a story %s fails and the output names the entry and the alt field',
    (_label, change) => {
      const result = buildWith(editStory('el-tren', change));
      failed(result);
      expect(result.output).toMatch(schemaErrorOf('el-tren'));
      expect(result.output).toMatch(/\balt\b/);
    },
    BUILD_TIMEOUT,
  );

  it(
    'a story without alt fails even when no page uses the collection',
    { timeout: BUILD_TIMEOUT },
    () => {
      const result = buildWith(
        withoutPagesUsingContent,
        editStory('la-mujer', (story) => {
          delete (story as Partial<RawStory>).alt;
        }),
      );
      failed(result);
      expect(result.output).toMatch(schemaErrorOf('la-mujer'));
      expect(result.output).toMatch(/\balt\b/);
    },
  );

  it(
    'two stories of the same book with the same order fail, naming both entries and order',
    { timeout: BUILD_TIMEOUT },
    () => {
      // el-restaurante pasa a order 1, como la-foto: los dos de Susurros.
      const result = buildWith(
        editStory('el-restaurante', (story) => {
          story.order = 1;
        }),
      );
      failed(result);
      const lines = ownLines(result.output);
      // Una línea dice el campo y las dos entradas que lo repiten.
      expect(
        lines.some(
          (line) =>
            /\border\b/.test(line) && line.includes('la-foto') && line.includes('el-restaurante'),
        ),
        result.output,
      ).toBe(true);
    },
  );

  it(
    'a repeated order fails even when no page uses the collection',
    { timeout: BUILD_TIMEOUT },
    () => {
      const result = buildWith(
        withoutPagesUsingContent,
        editStory('el-peso-de-la-culpa', (story) => {
          story.order = 1;
        }),
      );
      failed(result);
      expect(
        ownLines(result.output).some(
          (line) =>
            /\border\b/.test(line) &&
            line.includes('la-hermana') &&
            line.includes('el-peso-de-la-culpa'),
        ),
        result.output,
      ).toBe(true);
    },
  );

  it(
    'a gap in the orders of a book fails, naming the book and order',
    { timeout: BUILD_TIMEOUT },
    () => {
      // la-mujer pasa de 7 a 8: Lamentos tiene 1..6 y 8, sin repetidos ni cambio de recuento.
      const result = buildWith(
        editStory('la-mujer', (story) => {
          story.order = 8;
        }),
      );
      failed(result);
      expect(
        ownLines(result.output).some((line) => /\border\b/.test(line) && line.includes(LAMENTOS)),
        result.output,
      ).toBe(true);
    },
  );

  it(
    'a story whose book does not exist fails, naming the entry and the book field',
    { timeout: BUILD_TIMEOUT },
    () => {
      // Un relato nuevo de un libro inexistente: los recuentos y órdenes de los dos libros reales
      // siguen bien, así que solo puede fallar la comprobación del libro.
      const result = buildWith(
        addStory('relato-huerfano', 'la-foto', { book: 'cuentos-de-terror', order: 1 }),
      );
      failed(result);
      expect(
        ownLines(result.output).some(
          (line) =>
            /\bbook\b/.test(line) &&
            line.includes('relato-huerfano') &&
            line.includes('cuentos-de-terror'),
        ),
        result.output,
      ).toBe(true);
    },
  );

  it(
    'a story whose book does not exist fails even when no page uses the collection',
    { timeout: BUILD_TIMEOUT },
    () => {
      const result = buildWith(
        withoutPagesUsingContent,
        editStory('la-mujer', (story) => {
          story.book = 'lamentos-del-terror';
        }),
      );
      failed(result);
      expect(
        ownLines(result.output).some((line) => /\bbook\b/.test(line) && line.includes('la-mujer')),
        result.output,
      ).toBe(true);
    },
  );

  it(
    'removing a story of Susurros (9 instead of 10) fails by the count of the book',
    { timeout: BUILD_TIMEOUT },
    () => {
      // Se quita el último (order 10): los órdenes 1..9 siguen sin huecos ni repetidos, así que
      // solo puede fallar el recuento.
      const result = buildWith(removeStory('la-companera-de-piso'));
      failed(result);
      expect(
        ownLines(result.output).some(
          (line) => line.includes(SUSURROS) && /\b9\b/.test(line) && /\b10\b/.test(line),
        ),
        result.output,
      ).toBe(true);
    },
  );

  it(
    'removing a story fails by the count even when no page uses the collection',
    { timeout: BUILD_TIMEOUT },
    () => {
      const result = buildWith(withoutPagesUsingContent, removeStory('la-companera-de-piso'));
      failed(result);
      expect(
        ownLines(result.output).some(
          (line) => line.includes(SUSURROS) && /\b9\b/.test(line) && /\b10\b/.test(line),
        ),
        result.output,
      ).toBe(true);
    },
  );

  it(
    'an eighth story of Lamentos (8 instead of 7) fails by the count of the book',
    { timeout: BUILD_TIMEOUT },
    () => {
      // Order 8, a continuación del 7: sin huecos ni repetidos, solo sobra un relato.
      const result = buildWith(addStory('el-octavo-lamento', 'la-mujer', { order: 8 }));
      failed(result);
      expect(
        ownLines(result.output).some(
          (line) => line.includes(LAMENTOS) && /\b8\b/.test(line) && /\b7\b/.test(line),
        ),
        result.output,
      ).toBe(true);
    },
  );

  it(
    'a story with an order of 0 fails by the schema, naming the entry and order',
    { timeout: BUILD_TIMEOUT },
    () => {
      const result = buildWith(
        editStory('la-foto', (story) => {
          story.order = 0;
        }),
      );
      failed(result);
      expect(result.output).toMatch(schemaErrorOf('la-foto'));
      expect(result.output).toMatch(/\border\b/);
    },
  );

  it(
    'a story with an unknown key fails: the build uses the strict stories schema',
    { timeout: BUILD_TIMEOUT },
    () => {
      const result = buildWith(
        editStory('el-cafe', (story) => {
          Object.assign(story, { subtitle: 'Clave que el modelo no tiene' });
        }),
      );
      failed(result);
      expect(result.output).toMatch(schemaErrorOf('el-cafe'));
      expect(result.output).toContain('subtitle');
    },
  );

  it(
    'a story that references an image that does not exist fails',
    { timeout: BUILD_TIMEOUT },
    () => {
      // image() de Astro resuelve la ruta al compilar; con una página que use la colección.
      const result = buildWith(
        editStory('el-viaje', (story) => {
          story.image = '../../assets/stories/no-existe.webp';
        }),
        (dir) => addCollectionProbe(dir, 'stories'),
      );
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/no-existe\.webp/);
    },
  );

  it(
    'removing the book Lamentos fails: its stories reference a book that does not exist',
    { timeout: BUILD_TIMEOUT },
    () => {
      // Los relatos no cambian: solo falta su libro. Una validación con los libros escritos a mano
      // en el código, en lugar de los de la colección books, no lo vería.
      const result = buildWith(withoutPagesUsingContent, removeBook(LAMENTOS));
      failed(result);
      for (const { id } of expectedStories.filter(({ book }) => book === LAMENTOS))
        expect(hasLine(result.output, /\bbook\b/, id, LAMENTOS), `${id}\n${result.output}`).toBe(
          true,
        );
      // Los de Susurros siguen con su libro.
      expect(hasLine(result.output, /\bbook\b/, 'la-foto'), result.output).toBe(false);
    },
  );

  it(
    'the count follows the book: Susurros with details.stories 9 and 10 stories fails',
    { timeout: BUILD_TIMEOUT },
    () => {
      // Los relatos no cambian: el recuento se compara con la ficha del libro (content-model.md,
      // details.stories), no con un número fijo en el código.
      const result = buildWith(
        withoutPagesUsingContent,
        editBook(SUSURROS, (book) => {
          book.details.stories = 9;
        }),
      );
      failed(result);
      expect(hasLine(result.output, SUSURROS, /\b9\b/, /\b10\b/), result.output).toBe(true);
    },
  );

  it(
    'two books with the same number fail, naming number and both books',
    { timeout: BUILD_TIMEOUT },
    () => {
      // El esquema de books admite number 1 en los dos: solo lo ve la validación entre entradas,
      // que tiene que estar enganchada también para books, no solo para stories.
      const result = buildWith(
        withoutPagesUsingContent,
        editBook(LAMENTOS, (book) => {
          book.number = 1;
        }),
      );
      failed(result);
      expect(hasLine(result.output, /\bnumber\b/, SUSURROS, LAMENTOS), result.output).toBe(true);
    },
  );

  it(
    'reports every error between entries, not only the first one',
    { timeout: BUILD_TIMEOUT },
    () => {
      // Un order repetido en Susurros y un relato nuevo de un libro inexistente a la vez.
      const result = buildWith(
        withoutPagesUsingContent,
        editStory('el-amor', (story) => {
          story.order = 2;
        }),
        addStory('relato-huerfano', 'la-foto', { book: 'cuentos-de-terror', order: 1 }),
      );
      failed(result);
      expect(hasLine(result.output, /\border\b/, 'el-restaurante', 'el-amor'), result.output).toBe(
        true,
      );
      expect(
        hasLine(result.output, /\bbook\b/, 'relato-huerfano', 'cuentos-de-terror'),
        result.output,
      ).toBe(true);
    },
  );
});

// Un segundo `pnpm build` en local encuentra la caché de contenido del primero
// (node_modules/.astro) y el loader glob no vuelve a analizar ni validar las entradas que no han
// cambiado. Las validaciones entre entradas tienen que mirar el conjunto entero de la colección,
// no solo las entradas que se acaban de validar con el esquema.
describe('content build with the content cache of a previous build', () => {
  it(
    'builds again with the 17 stories when nothing changes',
    { timeout: 2 * BUILD_TIMEOUT },
    () => {
      const result = buildProject({
        warm: true,
        prepare: (dir) => addCollectionProbe(dir, 'stories'),
        read: [probePath('stories')],
      });
      expect(result.warmup?.status, result.warmup?.output).toBe(0);
      expect(result.status, result.output).toBe(0);
      expect(result.built, result.output).toBe(true);
      const stories = JSON.parse(result.files[probePath('stories')] ?? '[]') as ProbedStory[];
      expect(stories.map(({ id }) => id).sort()).toEqual([...storyIds].sort());
    },
  );

  it(
    'fails when only one of the two stories with the same order has changed',
    { timeout: 2 * BUILD_TIMEOUT },
    () => {
      // la-foto sigue igual (sale de la caché); solo cambia el-restaurante.
      const result = buildWarmWith(
        editStory('el-restaurante', (story) => {
          story.order = 1;
        }),
      );
      failed(result);
      expect(hasLine(result.output, /\border\b/, 'la-foto', 'el-restaurante'), result.output).toBe(
        true,
      );
    },
  );

  it(
    'fails when a book is removed and its stories have not changed',
    { timeout: 2 * BUILD_TIMEOUT },
    () => {
      const result = buildWarmWith(removeBook(LAMENTOS));
      failed(result);
      expect(hasLine(result.output, /\bbook\b/, 'la-mujer', LAMENTOS), result.output).toBe(true);
    },
  );

  it(
    'fails by the count when a story is removed and the others have not changed',
    { timeout: 2 * BUILD_TIMEOUT },
    () => {
      const result = buildWarmWith(removeStory('la-companera-de-piso'));
      failed(result);
      expect(hasLine(result.output, SUSURROS, /\b9\b/, /\b10\b/), result.output).toBe(true);
    },
  );
});
