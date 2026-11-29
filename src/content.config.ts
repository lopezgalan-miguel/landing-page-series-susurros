import { defineCollection } from 'astro:content';
import { file, glob } from 'astro/loaders';
import { bookSchema } from './lib/book-schema';
import { uiSchema } from './lib/ui-schema';

// El archivo es un único objeto: se envuelve en `ui` para que sea una entrada con id propio.
const ui = defineCollection({
  loader: file('src/content/ui.json', { parser: (text) => ({ ui: JSON.parse(text) }) }),
  schema: uiSchema,
});

// Un archivo YAML por libro; el id es el nombre del archivo (content-model.md).
const books = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/books' }),
  schema: bookSchema,
});

export const collections = { ui, books };
