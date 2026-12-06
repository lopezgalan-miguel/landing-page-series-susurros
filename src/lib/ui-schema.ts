import { z } from 'astro/zod'

// Esquema de los textos de interfaz (ADR-017). Sin importar el JSON, para que
// content.config.ts no cargue los datos. Estricto en cada nivel: una clave desconocida falla.
const text = z.string().trim().min(1)

// Ruta interna: empieza por «/» y no por «//» (que apuntaría a otro dominio).
const internalPath = z.string().regex(/^\/(?!\/)/)

// Plantilla con un hueco ({count}, {book}…) una sola vez y alguna palabra más que lo acompañe.
const template = (slot: string) =>
  text
    .regex(new RegExp(`^[^{}]*\\{${slot}\\}[^{}]*$`))
    .regex(new RegExp(`\\p{L}.*\\{${slot}\\}|\\{${slot}\\}.*\\p{L}`, 'u'))

// {count}: donde va el número; la palabra dice qué se cuenta.
const countTemplate = template('count')

// {book}: donde va el título del libro.
const bookTemplate = template('book')

// {story}: donde va el título del relato.
const storyTemplate = template('story')

// Código de idioma como el de details.language en books (ISO 639: «es»), no un nombre.
const languageCode = z.string().regex(/^[a-z]{2,3}$/)

export const uiSchema = z.strictObject({
  skipLink: text,
  brand: z.strictObject({ name: text, initials: text, label: text }),
  nav: z.strictObject({
    label: text,
    items: z.array(z.strictObject({ label: text, href: internalPath })).min(1),
  }),
  footer: z.strictObject({
    // Enlaces legales del pie (PR-05): cada uno con etiqueta y ruta interna de su página.
    legalLinks: z.array(z.strictObject({ label: text, href: internalPath })).min(1),
  }),
  // Interfaz de la portada (PR-04): titular de la sección de libros, botón del hero hacia ella,
  // aviso de desplazamiento y enlace de cada tarjeta a la página de su libro, con el número de
  // relatos, y enlace del bloque del autor a su página. Título, descripción y textos de la portada salen de `series`.
  home: z.strictObject({
    booksHeading: text,
    discover: text,
    scroll: text,
    seeStories: countTemplate,
    authorLink: text,
  }),
  // Página del autor (PR-04): titulares de la lista de sus libros y de sus perfiles oficiales.
  // Nombre, frase fija, biografía y perfiles salen de `series`.
  author: z.strictObject({ booksHeading: text, profilesHeading: text }),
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
  // Botón de Amazon (PR-03): texto visible; el nombre accesible le añade el título del libro.
  amazon: z.strictObject({ label: text }),
  // Acciones del cierre del libro (PR-03): enlace al fragmento y comienzo del enlace al otro libro,
  // al que la página añade su título en cursiva: hacia el siguiente de la serie o hacia el anterior.
  bookActions: z.strictObject({ excerpt: text, nextBook: text, previousBook: text }),
  // Ficha del libro (PR-03): titular de la sección, etiqueta de cada fila con el nombre del campo
  // de details y nombre visible de cada idioma por su código. Las etiquetas de páginas y fecha son
  // obligatorias aunque hoy falte el dato. Un código sin nombre no pinta la fila del idioma.
  bookDetails: z.strictObject({
    heading: text,
    labels: z.strictObject({
      genre: text,
      stories: text,
      pages: text,
      language: text,
      publicationDate: text,
    }),
    languages: z.record(languageCode, text),
  }),
  // Preguntas del libro (PR-03): titular de la sección.
  faq: z.strictObject({ heading: text }),
  // Página de relato (PR-10): enlace a su libro, con el título donde va {book}, titular del
  // fragmento de apertura y textos del vídeo: nombre accesible del enlace al Short y title del
  // reproductor, con el título del relato donde va {story}.
  story: z.strictObject({
    bookLink: bookTemplate,
    excerptHeading: text,
    videoLink: storyTemplate,
    playerTitle: storyTemplate,
  }),
  // Páginas legales (PR-05): titular del bloque del titular y etiqueta de cada dato de
  // series.owner.
  legal: z.strictObject({
    ownerHeading: text,
    ownerLabels: z.strictObject({ name: text, taxId: text, address: text, email: text }),
  }),
})

export type Ui = z.infer<typeof uiSchema>
