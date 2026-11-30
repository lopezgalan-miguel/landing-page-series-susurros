import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Utilidades compartidas por las e2e: rutas del proyecto, textos de ui.json, el `site` de
// astro.config y compilaciones del sitio con otros valores en carpetas temporales.

export const root = fileURLToPath(new URL('../../../', import.meta.url));

export interface Ui {
  skipLink: string;
  brand: { name: string; initials: string; label: string };
  nav: { label: string; items: { label: string; href: string }[] };
  footer: { legalLinks: { label: string }[] };
  home: { title: string; description: string; heading: string; text: string };
  notFound: { title: string; description: string; heading: string; text: string; homeLink: string };
  // Selector de libro (PR-03): etiqueta accesible y plantilla del recuento con {count}.
  bookSwitcher: { label: string; storyCount: string };
  // Flechas del carrusel de relatos (PR-03): etiquetas accesibles de los dos botones.
  carousel: { previous: string; next: string };
  // Botón de Amazon (PR-03): su texto visible.
  amazon: { label: string };
  // Acciones del cierre del libro (PR-03): texto del enlace al fragmento y comienzo del enlace al
  // otro libro, al que sigue su título en cursiva («Seguir con» hacia el siguiente de la serie y
  // «Empezar por» hacia el anterior, como en el mockup).
  bookActions: { excerpt: string; nextBook: string; previousBook: string };
  // Ficha del libro (PR-03): titular de la sección, etiqueta de cada fila (con el nombre del campo
  // de details) y nombre visible de cada idioma por su código (es: «Español»).
  bookDetails: {
    heading: string;
    labels: {
      genre: string;
      stories: string;
      pages: string;
      language: string;
      publicationDate: string;
    };
    languages: Record<string, string>;
  };
  // Titular de la sección de preguntas del libro (PR-03).
  faq: { heading: string };
}

// Se lee el archivo real: las pruebas comparan con lo que dice src/content/ui.json.
export const readUi = (dir = root): Ui =>
  JSON.parse(readFileSync(path.join(dir, 'src/content/ui.json'), 'utf8')) as Ui;

export const configPath = (dir = root): string => {
  const entry = readdirSync(dir).find((name) => /^astro\.config\.(mjs|js|ts|mts)$/.test(name));
  if (!entry) throw new Error(`No hay astro.config en ${dir}`);
  return path.join(dir, entry);
};

// Valor literal de `site` en astro.config (el único sitio donde aparece el dominio).
const siteLiteral = /\bsite\s*:\s*(['"`])([^'"`]+)\1/;

export const readSite = (dir = root): string => {
  const match = readFileSync(configPath(dir), 'utf8').match(siteLiteral);
  if (!match) throw new Error('astro.config no define `site` como texto literal');
  return match[2];
};

// Todos los archivos de una carpeta, de forma recursiva.
export const listFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));

// Ruta pública de una página generada: index.html → /, a/index.html → /a/, 404.html → /404/.
export const pagePathOf = (outDir: string, file: string): string => {
  const relative = path.relative(outDir, file).split(path.sep).join('/');
  const withoutFile = relative.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '/');
  return `/${withoutFile}`.replace(/\/+/g, '/');
};

export interface BuildResult {
  status: number | null;
  output: string;
  outDir: string;
  pages: string[];
}

// Entorno de `pnpm build`, sin las variables de los ejecutores de pruebas.
const buildEnv = (): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) =>
        !key.startsWith('VITEST') && !key.startsWith('PLAYWRIGHT') && key !== 'TEST_WORKER_INDEX',
    ),
  ),
  NODE_ENV: 'production',
  ASTRO_TELEMETRY_DISABLED: '1',
});

const astroBin = path.join(root, 'node_modules/astro/bin/astro.mjs');

const runBuild = (cwd: string, args: string[], outDir: string): BuildResult => {
  const result = spawnSync(process.execPath, [astroBin, 'build', ...args], {
    cwd,
    encoding: 'utf8',
    env: buildEnv(),
  });
  const pages = existsSync(outDir)
    ? listFiles(outDir).filter((file) => file.endsWith('.html'))
    : [];
  return { status: result.status, output: `${result.stdout}\n${result.stderr}`, outDir, pages };
};

// Compila el propio repositorio con la opción --site de la CLI y salida en una carpeta temporal
// fuera del proyecto: no toca dist/ ni ningún archivo versionado.
export const buildWithSiteFlag = (site: string): BuildResult => {
  const outDir = path.join(mkdtempSync(path.join(tmpdir(), 'site-flag-')), 'dist');
  return runBuild(root, ['--site', site, '--outDir', outDir], outDir);
};

// Copia del proyecto (configuración, src/ y public/) en una carpeta temporal, para cambiar
// archivos sin tocar el repositorio. Devuelve la carpeta.
export const copyProject = (): string => {
  const dir = mkdtempSync(path.join(tmpdir(), 'site-copy-'));
  for (const entry of readdirSync(root)) {
    if (
      /^astro\.config\./.test(entry) ||
      ['package.json', 'tsconfig.json', 'src', 'public'].includes(entry)
    )
      cpSync(path.join(root, entry), path.join(dir, entry), { recursive: true });
  }
  // Ruta real: si node_modules ya es un enlace, un enlace a otro enlace confunde la resolución.
  symlinkSync(realpathSync(path.join(root, 'node_modules')), path.join(dir, 'node_modules'), 'dir');
  return dir;
};

// Cambia el valor de `site` en astro.config de una copia; falla si no lo encuentra una sola vez.
export const replaceSiteInCopy = (dir: string, site: string): void => {
  const file = configPath(dir);
  const source = readFileSync(file, 'utf8');
  const current = readSite(dir);
  const occurrences = source.split(current).length - 1;
  if (occurrences !== 1) throw new Error(`El dominio aparece ${occurrences} veces en astro.config`);
  writeFileSync(file, source.replace(current, site));
};

export const writeUiInCopy = (dir: string, ui: Ui): void => {
  mkdirSync(path.join(dir, 'src/content'), { recursive: true });
  writeFileSync(path.join(dir, 'src/content/ui.json'), JSON.stringify(ui, null, 2));
};

// Escribe un archivo cualquiera (p. ej. una página de prueba en src/pages/) dentro de una copia.
export const writeFileInCopy = (dir: string, relativePath: string, source: string): void => {
  const file = path.join(dir, relativePath);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, source);
};

export const buildCopy = (dir: string): BuildResult => runBuild(dir, [], path.join(dir, 'dist'));

export const removeDir = (dir: string): void => rmSync(dir, { recursive: true, force: true });

// Lectura sencilla de etiquetas del HTML generado, sin navegador.
// Las comillas cuentan: un «>» dentro de un atributo entrecomillado es válido y no cierra la etiqueta.
const attributesPattern = `(?:[^>"']|"[^"]*"|'[^']*')*`;

export const tagsOf = (html: string, tag: string): string[] =>
  html.match(new RegExp(`<${tag}\\b${attributesPattern}>`, 'gi')) ?? [];

export const attrOf = (tagHtml: string, name: string): string | undefined => {
  const match = tagHtml.match(
    new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'),
  );
  return match ? (match[2] ?? match[3] ?? match[4]) : undefined;
};

export const canonicalsOf = (html: string): string[] =>
  tagsOf(html, 'link')
    .filter((tag) => (attrOf(tag, 'rel') ?? '').toLowerCase().split(/\s+/).includes('canonical'))
    .map((tag) => attrOf(tag, 'href') ?? '');

export const metaContentOf = (html: string, name: string): string[] =>
  tagsOf(html, 'meta')
    .filter((tag) => (attrOf(tag, 'name') ?? '').toLowerCase() === name)
    .map((tag) => attrOf(tag, 'content') ?? '');

export const titlesOf = (html: string): string[] =>
  [...html.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi)].map((match) => match[1]);

// Entidades que Astro puede emitir al escapar textos.
export const decodeEntities = (text: string): string =>
  text
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

// Nodos de texto del HTML generado (sin scripts, estilos ni comentarios), decodificados y con los
// espacios colapsados. Solo los que tienen alguna letra: el resto no es texto para personas.
export const textNodesOf = (html: string): string[] =>
  html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .split(new RegExp(`</?[a-z!][^\\s>/]*${attributesPattern}>`, 'gi'))
    .map((text) => decodeEntities(text).replace(/\s+/g, ' ').trim())
    .filter((text) => /\p{L}/u.test(text));

// Valores de los atributos que leen las personas o los lectores de pantalla.
export const readableAttributesOf = (html: string): string[] =>
  tagsOf(html.replace(/<!--[\s\S]*?-->/g, ''), '[a-z][a-z0-9-]*').flatMap((tag) =>
    ['aria-label', 'alt', 'title', 'placeholder']
      .map((name) => attrOf(tag, name))
      .filter((value): value is string => value !== undefined)
      .map(decodeEntities),
  );

// Todos los textos de un objeto de ui.json, menos las rutas (claves `href`).
export const stringsOf = (value: unknown, key = ''): string[] => {
  if (typeof value === 'string') return key === 'href' ? [] : [value];
  if (Array.isArray(value)) return value.flatMap((item) => stringsOf(item));
  if (value && typeof value === 'object')
    return Object.entries(value).flatMap(([name, item]) => stringsOf(item, name));
  return [];
};

// Copia de ui.json con cada texto sustituido por otro distinto y único (las rutas no cambian).
// `special` fuerza el valor de algunas claves, con la ruta separada por puntos (p. ej. home.text).
// Las marcas de sustitución de una plantilla ({count}) se conservan al final del texto marcado:
// el esquema las exige.
export const markedUi = (ui: Ui, special: Record<string, string> = {}): Ui => {
  let counter = 0;
  const mark = (value: unknown, keyPath: string, key: string): unknown => {
    if (typeof value === 'string') {
      if (key === 'href') return value;
      counter += 1;
      const placeholders = value.match(/\{[a-z]+\}/gi) ?? [];
      return (
        special[keyPath] ??
        [`Texto marcado ${counter} con eñe y tilde: añá`, ...placeholders].join(' ')
      );
    }
    if (Array.isArray(value))
      return value.map((item, index) => mark(item, `${keyPath}.${index}`, ''));
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([name, item]) => [
          name,
          mark(item, keyPath ? `${keyPath}.${name}` : name, name),
        ]),
      );
    return value;
  };
  return mark(ui, '', '') as Ui;
};
