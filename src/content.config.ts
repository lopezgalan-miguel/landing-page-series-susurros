import { defineCollection } from 'astro:content';
import { file } from 'astro/loaders';
import { uiSchema } from './lib/ui-schema';

// El archivo es un único objeto: se envuelve en `ui` para que sea una entrada con id propio.
const ui = defineCollection({
  loader: file('src/content/ui.json', { parser: (text) => ({ ui: JSON.parse(text) }) }),
  schema: uiSchema,
});

export const collections = { ui };
