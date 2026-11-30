import { z } from 'astro/zod';

// Esquema de los textos de interfaz (ADR-017). Sin importar el JSON, para que
// content.config.ts no cargue los datos. Estricto en cada nivel: una clave desconocida falla.
const text = z.string().trim().min(1);

// Ruta interna: empieza por «/» y no por «//» (que apuntaría a otro dominio).
const internalPath = z.string().regex(/^\/(?!\/)/);

// Plantilla con {count} una sola vez (donde va el número) y alguna palabra que diga qué se cuenta.
const countTemplate = text
  .regex(/^[^{}]*\{count\}[^{}]*$/)
  .regex(/\p{L}.*\{count\}|\{count\}.*\p{L}/u);

export const uiSchema = z.strictObject({
  skipLink: text,
  brand: z.strictObject({ name: text, initials: text, label: text }),
  nav: z.strictObject({
    label: text,
    items: z.array(z.strictObject({ label: text, href: internalPath })).min(1),
  }),
  footer: z.strictObject({
    // Sin destino hasta el PR-05: `href` no es una clave admitida.
    legalLinks: z.array(z.strictObject({ label: text })).min(1),
  }),
  home: z.strictObject({ title: text, description: text, heading: text, text }),
  notFound: z.strictObject({
    title: text,
    description: text,
    heading: text,
    text,
    homeLink: text,
  }),
  // Selector de libro de la página de libro (PR-03): etiqueta accesible y recuento de relatos.
  bookSwitcher: z.strictObject({ label: text, storyCount: countTemplate }),
  // Flechas del carrusel de relatos (PR-03): etiquetas accesibles de los dos botones, que solo
  // llevan un icono.
  carousel: z.strictObject({ previous: text, next: text }),
});

export type Ui = z.infer<typeof uiSchema>;
