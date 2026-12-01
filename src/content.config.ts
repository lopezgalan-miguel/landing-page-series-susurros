import { defineCollection, reference } from 'astro:content';
import { file, glob } from 'astro/loaders';
import { bookSchema } from './lib/book-schema';
import { legalSchema } from './lib/legal-schema';
import { seriesSchema } from './lib/series-schema';
import { storySchema } from './lib/story-schema';
import { uiSchema } from './lib/ui-schema';
import { withContentValidation } from './lib/validated-loaders';

// El archivo es un único objeto: se envuelve en `ui` para que sea una entrada con id propio.
const ui = defineCollection({
  loader: file('src/content/ui.json', { parser: (text) => ({ ui: JSON.parse(text) }) }),
  schema: uiSchema,
});

// books y stories se validan además entre sí al cargarse (order, libro, recuentos y number), de
// modo que la compilación falla aunque ninguna página use las colecciones (content-model.md).
const loaders = withContentValidation({
  // Un archivo YAML por libro; el id es el nombre del archivo (content-model.md).
  books: glob({ pattern: '*.yaml', base: './src/content/books' }),
  // Un archivo Markdown por relato; el id es el nombre del archivo y será el ancla.
  stories: glob({ pattern: '*.md', base: './src/content/stories' }),
});

const books = defineCollection({ loader: loaders.books, schema: bookSchema });

const stories = defineCollection({
  loader: loaders.stories,
  schema: (context) => storySchema({ ...context, reference }),
});

// Una única entrada (serie.yaml); el id es el nombre del archivo.
const series = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/series' }),
  schema: seriesSchema,
});

// Páginas legales: un archivo Markdown por página; el id es el nombre del archivo y la URL.
const legal = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/legal' }),
  schema: legalSchema,
});

export const collections = { ui, books, series, stories, legal };
