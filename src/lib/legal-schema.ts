import { z } from 'astro/zod';
import { text } from './schema-fields';

// Esquema de la colección `legal` (content-model.md): el frontmatter de aviso-legal.md y
// privacidad.md. Sin importar datos, para que content.config.ts no cargue las entradas. Estricto:
// una clave desconocida falla. El cuerpo Markdown es el texto de la página.
export const legalSchema = z.strictObject({
  // Es el h1 y el <title> de la página.
  title: text.max(60),
  description: text.max(155),
  // Fecha de la última actualización del texto; YAML la convierte en Date, como publicationDate.
  updated: z.date(),
});

export type Legal = z.infer<typeof legalSchema>;
