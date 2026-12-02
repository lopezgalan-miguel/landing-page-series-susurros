import type { SchemaContext } from 'astro/content/config';
import { z } from 'astro/zod';
import { faq, link, seoWithImage, text } from './schema-fields';

// Esquema de la colección `series` (content-model.md). Sin importar datos, como el de books.
// Estricto en cada nivel: una clave desconocida falla. Es una función del contexto de esquema
// de Astro porque las imágenes pasan por image().
export const seriesSchema = ({ image }: SchemaContext) =>
  z.strictObject({
    // El mockup no tiene nombre de serie: puede faltar o quedar sin valor (null) hasta la fase 0.
    name: text.nullish(),
    // Frase fija de la serie: solo puede faltar hasta la fase 0.
    description: text.optional(),
    hero: z.strictObject({
      image: image(),
      // Variante de la imagen para móvil (900 × 507), decorativa como la principal.
      mobileImage: image(),
      // La imagen del mockup es decorativa: la clave es obligatoria y admite la cadena vacía.
      alt: z.string(),
      eyebrow: text,
      tagline: text,
      text,
    }),
    // Fondo decorativo de «Los libros» (1740 × 980): sin texto alternativo.
    booksBackground: image(),
    author: z.strictObject({
      name: text,
      // Frase fija y biografía: solo pueden faltar hasta la fase 0.
      phrase: text.optional(),
      bio: text.optional(),
      profiles: z.array(link),
      // Fecha de la última actualización de la página del autor.
      updated: z.date(),
    }),
    faq,
    // Datos del titular del sitio (aviso legal): los cuatro son obligatorios. Son texto, no
    // z.email(), para admitir los marcadores «Pendiente: …» hasta la fase 0.
    owner: z.strictObject({ name: text, taxId: text, address: text, email: text }),
    // Los mismos límites e imagen de Open Graph que en books.
    seo: seoWithImage(image),
    // Fecha de la última actualización de la portada.
    updated: z.date(),
  });

export type Series = z.infer<ReturnType<typeof seriesSchema>>;
