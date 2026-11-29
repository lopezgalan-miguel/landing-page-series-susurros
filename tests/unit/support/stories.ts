import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fromRoot } from './project';
import { parseMarkdown } from './yaml';

// Datos fijos de la colección `stories` (content-model.md) que comparten stories.test.ts y
// content-build.test.ts: un archivo Markdown por relato en src/content/stories/<id>.md, con el
// libro, la posición y el título del mockup, y su imagen en src/assets/stories/<id>.webp, copiada
// de mockups/src/assets/r-sNN.webp (Susurros) o r-lNN.webp (Lamentos) por orden.

export const storiesDir = fromRoot('src/content/stories');
export const storyAssetsDir = fromRoot('src/assets/stories');

export const SUSURROS = 'susurros-de-terror';
export const LAMENTOS = 'lamentos-de-terror';

const susurros = [
  ['la-foto', 'La foto'],
  ['el-restaurante', 'El restaurante'],
  ['el-amor', 'El amor'],
  ['hasta-que-la-muerte-nos-reclame', 'Hasta que la muerte nos reclame'],
  ['el-cafe', 'El café'],
  ['la-hora-de-comer', 'La hora de comer'],
  ['la-habitacion-301', 'La habitación 301'],
  ['el-tren', 'El tren'],
  ['el-viaje', 'El viaje'],
  ['la-companera-de-piso', 'La compañera de piso'],
] as const;

const lamentos = [
  ['la-hermana', 'La hermana'],
  ['el-peso-de-la-culpa', 'El peso de la culpa'],
  ['la-ultima-pasajera', 'La última pasajera'],
  ['el-precio-del-exito', 'El precio del éxito'],
  ['carne-para-el-diablo', 'Carne para el diablo'],
  ['el-manuscrito-perfecto', 'El manuscrito perfecto'],
  ['la-mujer', 'La mujer'],
] as const;

export interface ExpectedStory {
  id: string;
  title: string;
  book: string;
  order: number;
  // Clave del mockup (id del panel «relatos-<key>») e imagen de mockups/src/assets/.
  key: 'susurros' | 'lamentos';
  source: string;
}

const pad = (order: number) => String(order).padStart(2, '0');

export const expectedStories: ExpectedStory[] = [
  ...susurros.map(([id, title], index) => ({
    id,
    title,
    book: SUSURROS,
    order: index + 1,
    key: 'susurros' as const,
    source: `r-s${pad(index + 1)}.webp`,
  })),
  ...lamentos.map(([id, title], index) => ({
    id,
    title,
    book: LAMENTOS,
    order: index + 1,
    key: 'lamentos' as const,
    source: `r-l${pad(index + 1)}.webp`,
  })),
];

export const storyIds = expectedStories.map(({ id }) => id);

// Frontmatter de la entrada tal como está en el archivo, antes del esquema.
export interface RawStory {
  title: string;
  book: string;
  order: number;
  synopsis: string;
  image: string;
  alt: string;
  short?: string;
  seo?: { title: string; description: string };
}

export const storyPath = (id: string, dir = storiesDir): string => path.join(dir, `${id}.md`);

export const readStoryFile = (id: string, dir = storiesDir): { data: RawStory; body: string } => {
  const file = storyPath(id, dir);
  if (!existsSync(file)) throw new Error(`Falta la entrada ${path.relative(dir, file)}`);
  const { data, body } = parseMarkdown(readFileSync(file, 'utf8'));
  return { data: data as RawStory, body };
};

export const readStory = (id: string, dir = storiesDir): RawStory => readStoryFile(id, dir).data;

// Escribe una entrada Markdown: frontmatter como JSON (que es YAML válido) y el cuerpo.
export const writeStory = (file: string, data: unknown, body = ''): void =>
  writeFileSync(file, `---\n${JSON.stringify(data, null, 2)}\n---\n${body}`);

export const storyAssetName = (id: string): string => `${id}.webp`;
export const storyAssetPath = (id: string): string => path.join(storyAssetsDir, storyAssetName(id));
