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

// seo de books y series: además, imagen de Open Graph opcional, resuelta con image().
export const seoWithImage = (image: SchemaContext['image']) =>
  z.strictObject({ ...seoTexts, image: image().optional() });
