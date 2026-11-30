import type { reference as astroReference } from 'astro:content';
import type { SchemaContext } from 'astro/content/config';
import { z } from 'astro/zod';
import { count, seoWithoutImage, text } from './schema-fields';

// Esquema de la colección `stories` (content-model.md). Sin importar datos, como el de books.
// Recibe image() del contexto de esquema de Astro y reference() de astro:content, que
// content.config.ts le pasa: así las pruebas unitarias pueden simular los dos.
// reference() no comprueba que el libro exista; eso, y que `order` no se repita, se valida
// entre entradas, fuera de este esquema.
type StoryContext = SchemaContext & { reference: typeof astroReference };

export const storySchema = ({ image, reference }: StoryContext) =>
  z.strictObject({
    title: text,
    book: reference('books'),
    order: count,
    synopsis: text,
    image: image(),
    alt: text,
    // Identificador del vídeo de YouTube (v1): se omite si falta, nunca vacío ni null.
    short: text.optional(),
    // Opcional (v1); si está, con los límites de los buscadores y sin imagen.
    seo: seoWithoutImage.optional(),
  });

export type Story = z.infer<ReturnType<typeof storySchema>>;
