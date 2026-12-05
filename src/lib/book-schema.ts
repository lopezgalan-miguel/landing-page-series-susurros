import type { SchemaContext } from 'astro/content/config';
import { z } from 'astro/zod';
import { count, faq, link, seoWithImage, text, webUrl } from './schema-fields';

// Esquema de la colección `books` (content-model.md). Sin importar datos, para que
// content.config.ts no cargue las entradas. Estricto en cada nivel: una clave desconocida falla.
// Es una función del contexto de esquema de Astro porque las imágenes pasan por image().

// Ficha de Amazon España: https y el dominio exacto, con o sin www. Se compara el nombre de host
// ya analizado, así que no valen dominios que solo lo contengan (amazon.es.evil.com).
const amazonUrl = z
  .url({ protocol: /^https$/, hostname: /^(www\.)?amazon\.es$/ })
  .regex(/^https:\/\//);

// ASIN: diez letras mayúsculas o cifras.
// Etiqueta de Attribution: parámetros «clave=valor» unidos por «&», sin «?», «#» ni espacios.
const tag = z.string().regex(/^[^\s?#&=]+=[^\s?#&=]+(&[^\s?#&=]+=[^\s?#&=]+)*$/);

const asin = z.string().regex(/^[A-Z0-9]{10}$/);

export const bookSchema = ({ image }: SchemaContext) =>
  z.strictObject({
    title: text,
    number: z.literal([1, 2]),
    summary: text,
    cover: z.strictObject({ image: image(), alt: text }),
    premise: z.strictObject({
      image: image(),
      alt: text,
      eyebrow: text,
      heading: text,
      text,
      quote: text,
    }),
    closing: z.strictObject({ image: image(), alt: text, heading: text, text }),
    // Páginas y fecha pueden faltar o ir vacías (null) hasta la fase 0.
    details: z.strictObject({
      genre: text,
      stories: count,
      pages: count.nullish(),
      language: text,
      publicationDate: z.date().nullish(),
    }),
    editions: z
      .array(
        z.strictObject({
          format: z.enum(['kindle', 'paperback', 'hardcover']),
          asin,
          isbn: text.nullish(),
          url: amazonUrl,
        }),
      )
      .min(1),
    excerpt: webUrl,
    // Etiqueta de Amazon Attribution por posición del botón: tarjeta de la portada y cierre del libro.
    attribution: z.strictObject({ card: tag, closing: tag }).partial().optional(),
    faq,
    links: z.array(link).optional(),
    seo: seoWithImage(image),
    // Fecha de la última actualización de la página del libro.
    updated: z.date(),
  });

export type Book = z.infer<ReturnType<typeof bookSchema>>;
