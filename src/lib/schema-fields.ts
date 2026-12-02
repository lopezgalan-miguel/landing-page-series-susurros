import type { SchemaContext } from 'astro/content/config';
import { z } from 'astro/zod';

// Piezas comunes de los esquemas de books, stories y series (content-model.md). Sin datos.

// Texto obligatorio: no vale vacío, solo espacios ni null. No convierte otros tipos.
export const text = z.string().trim().min(1);

// Entero positivo: número de relatos, páginas y posición de un relato.
export const count = z.int().positive();

// URL web (http o https); z.url() admitiría también javascript: o mailto:.
export const webUrl = z.httpUrl();

// Enlace con nombre: perfiles del libro (links) y del autor (profiles).
export const link = z.strictObject({ name: text, url: webUrl });

// Preguntas frecuentes: la lista puede estar vacía; pregunta y respuesta, no.
export const faq = z.array(z.strictObject({ question: text, answer: text }));

// Título y descripción con los límites de los buscadores (en caracteres).
const seoTexts = { title: text.max(60), description: text.max(155) };

// seo de un relato: solo título y descripción.
export const seoWithoutImage = z.strictObject(seoTexts);

// Medidas exactas de la imagen de Open Graph (content-model.md, «Imágenes»).
const ogSize = { width: 1200, height: 630 };

// seo de books y series: además, imagen de Open Graph obligatoria, resuelta con image() y de
// 1200 × 630 exactos. Las medidas se comprueban cuando image() da los metadatos; con el loader
// glob de Astro 7, image() devuelve solo la referencia al archivo (una cadena), sin medidas, y
// la regla se cumple en la compilación sobre el HTML de dist/ (content-model.md, «Validaciones»).
export const seoWithImage = (image: SchemaContext['image']) =>
  z.strictObject({
    ...seoTexts,
    image: image().refine(
      (metadata: unknown) =>
        typeof metadata !== 'object' ||
        metadata === null ||
        ('width' in metadata &&
          'height' in metadata &&
          metadata.width === ogSize.width &&
          metadata.height === ogSize.height),
      { message: `La imagen de Open Graph tiene que medir ${ogSize.width} × ${ogSize.height}.` },
    ),
  });
