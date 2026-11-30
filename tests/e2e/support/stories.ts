import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseYaml, type Book } from './books';
import { root } from './project';

// Relatos para las e2e de la página de libro (docs/specs/003-libro.md), leídos del frontmatter de
// src/content/stories/*.md con el mismo analizador YAML que usa Astro. Las pruebas comparan con
// estos archivos, no con valores copiados.

export interface StoryData {
  title: string;
  book: string;
  order: number;
  synopsis: string;
  // Ruta del original relativa a src/content/stories (la que escribe el frontmatter).
  image: string;
  alt: string;
}

export interface Story {
  // Nombre del archivo sin extensión: es el ancla del relato en la página de su libro.
  id: string;
  data: StoryData;
}

export const storiesDir = (dir = root): string => path.join(dir, 'src/content/stories');

const frontmatterOf = (source: string, file: string): string => {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) throw new Error(`${file} no tiene frontmatter`);
  return match[1] ?? '';
};

// Todas las entradas de la colección stories, en el orden de los archivos.
export const readStories = (dir = root): Story[] =>
  readdirSync(storiesDir(dir))
    .filter((name) => name.endsWith('.md'))
    .sort()
    .map((name) => ({
      id: name.replace(/\.md$/, ''),
      data: parseYaml(
        frontmatterOf(readFileSync(path.join(storiesDir(dir), name), 'utf8'), name),
      ) as StoryData,
    }));

// Relatos de un libro ordenados por `order`: el orden en que los pinta su página.
export const storiesOfBook = (book: Book, stories: readonly Story[]): Story[] =>
  stories
    .filter((story) => story.data.book === book.id)
    .sort((a, b) => a.data.order - b.data.order);

// Archivo original de la imagen de un relato, resuelto desde la carpeta de los Markdown.
export const storyImageFileOf = (story: Story, dir = root): string =>
  path.resolve(storiesDir(dir), story.data.image);

// Número decorativo del relato: su `order` a dos cifras (01, 02… 10).
export const storyNumberOf = (story: Story): string => String(story.data.order).padStart(2, '0');
