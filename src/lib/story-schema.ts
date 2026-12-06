import type { reference as astroReference } from 'astro:content'
import type { SchemaContext } from 'astro/content/config'
import { z } from 'astro/zod'
import { count, seoWithoutImage, text } from './schema-fields'

// Esquema de la colección `stories` (content-model.md). Sin importar datos, como el de books.
// Recibe image() del contexto de esquema de Astro y reference() de astro:content, que
// content.config.ts le pasa: así las pruebas unitarias pueden simular los dos.
// reference() no comprueba que el libro exista; eso, y que `order` no se repita, se valida
// entre entradas, fuera de este esquema.
type StoryContext = SchemaContext & { reference: typeof astroReference }

// Identificador de un vídeo de YouTube: 11 caracteres de A-Z, a-z, 0-9, - y _.
const youtubeId = z.string().regex(/^[A-Za-z0-9_-]{11}$/)

export const storySchema = ({ image, reference }: StoryContext) =>
  z.strictObject({
    title: text,
    book: reference('books'),
    order: count,
    synopsis: text,
    image: image(),
    alt: text,
    // Identificador del Short, nunca la URL: se omite si falta, nunca vacío ni null.
    short: youtubeId.optional(),
    // Obligatorio desde el PR-10: con los límites de los buscadores y sin imagen (la página de
    // relato usa la de la serie).
    seo: seoWithoutImage,
  })

export type Story = z.infer<ReturnType<typeof storySchema>>
