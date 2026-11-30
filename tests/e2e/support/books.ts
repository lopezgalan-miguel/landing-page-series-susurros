import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { root } from './project';

// Datos de los libros para las e2e de la página de libro (docs/specs/003-libro.md), leídos de
// src/content/books/*.yaml con el mismo analizador YAML que usa el loader glob de Astro 7
// (@astrojs/internal-helpers/yaml, fechas como Date). Las pruebas comparan con estos archivos, no
// con valores copiados.

type ParseYaml = (source: string) => unknown;

const requireFromAstro = createRequire(
  path.join(realpathSync(path.join(root, 'node_modules/astro')), 'package.json'),
);
// Exportado: también lo usa support/stories.ts para el frontmatter de los relatos.
export const { parseYaml } = requireFromAstro('@astrojs/internal-helpers/yaml') as {
  parseYaml: ParseYaml;
};

export interface BookData {
  title: string;
  number: number;
  summary: string;
  // image: ruta del original relativa a src/content/books (la que escribe el YAML).
  premise: {
    image: string;
    alt: string;
    eyebrow: string;
    heading: string;
    text: string;
    quote: string;
  };
  // image: ruta del original relativa a src/content/books, como en premise.
  closing: { image: string; alt: string; heading: string; text: string };
  details: {
    genre: string;
    stories: number;
    pages?: number | null;
    language: string;
    publicationDate?: Date | null;
  };
  editions: { format: string; asin: string; isbn?: string | null; url: string }[];
  excerpt: string;
  faq: { question: string; answer: string }[];
  seo?: { title: string; description: string };
}

export interface Book {
  // Nombre del archivo sin extensión: es la URL del libro.
  id: string;
  data: BookData;
}

export const booksDir = (dir = root): string => path.join(dir, 'src/content/books');

// Entradas de la colección books, ordenadas por su posición en la serie.
export const readBooks = (dir = root): Book[] =>
  readdirSync(booksDir(dir))
    .filter((name) => name.endsWith('.yaml'))
    .map((name) => ({
      id: name.replace(/\.yaml$/, ''),
      data: parseYaml(readFileSync(path.join(booksDir(dir), name), 'utf8')) as BookData,
    }))
    .sort((a, b) => a.data.number - b.data.number);

// Archivo original de la imagen de la premisa, resuelto desde la carpeta de los YAML.
export const premiseImageFileOf = (book: Book, dir = root): string =>
  path.resolve(booksDir(dir), book.data.premise.image);

// Archivo original de la imagen del cierre, resuelto desde la carpeta de los YAML.
export const closingImageFileOf = (book: Book, dir = root): string =>
  path.resolve(booksDir(dir), book.data.closing.image);

// Ruta pública de un libro: el id con barra final (web.md).
export const bookPath = (book: Book): string => `/${book.id}/`;

// Texto sin las marcas de content-model.md («Cursiva y salto de línea»): la cursiva *…* pierde los
// asteriscos y cada salto de línea es un espacio. Es lo que llevan los metadatos.
export const plainOf = (text: string): string =>
  text
    .split('\n')
    .map((line) => line.replace(/\*([^*]+)\*/g, '$1'))
    .join(' ');

// Título y descripción de la página: los de seo si existe; si no, título y resumen sin marcas
// (frontend.md, «Página de libro»).
export const pageTitleOf = (book: Book): string => book.data.seo?.title ?? plainOf(book.data.title);

export const pageDescriptionOf = (book: Book): string =>
  book.data.seo?.description ?? plainOf(book.data.summary);

// Texto tal como lo lee una persona: espacios colapsados y sin los de los extremos.
export const normalizeSpace = (text: string): string => text.replace(/\s+/g, ' ').trim();
