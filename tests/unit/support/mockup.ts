import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { root } from './project';

// Lectura del mockup de referencia (mockups/src/), que está solo en local y fuera de git: las
// pruebas que lo usan se saltan si no existe, como en la CI.

export const mockupDir = path.join(root, 'mockups/src');
export const mockupAssetsDir = path.join(mockupDir, 'assets');
export const mockupTemplatePath = path.join(mockupDir, 'landing.template.html');

export const hasMockupTemplate = existsSync(mockupTemplatePath);
export const hasMockupAssets = existsSync(mockupAssetsDir);

export const readMockupTemplate = (): string => readFileSync(mockupTemplatePath, 'utf8');

const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};
const decodeEntities = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === '#')
      return String.fromCodePoint(
        code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10),
      );
    return entities[code.toLowerCase()] ?? match;
  });

// Convierte un fragmento HTML del mockup a la convención de content-model.md («Cursiva y salto
// de línea»): texto plano, <i> y <em> entre asteriscos y <br> como \n. Los espacios y saltos del
// código HTML se reducen a un espacio, como los muestra el navegador.
export const toContentText = (html: string): string =>
  decodeEntities(
    html
      .replace(/\s+/g, ' ')
      .replace(/\s*<br\s*\/?>\s*/gi, '\n')
      .replace(/<\/?(i|em)(\s[^>]*)?>/gi, '*')
      .replace(/<[^>]+>/g, ''),
  )
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim();

// Trozo del HTML desde `start` (incluido) hasta `end` (excluido); falla si no lo encuentra, para
// que un cambio en el mockup no deje pasar una comparación vacía.
export const slice = (html: string, start: string, end: string): string => {
  const from = html.indexOf(start);
  if (from < 0) throw new Error(`No está en el mockup: ${start}`);
  const to = html.indexOf(end, from + start.length);
  if (to < 0) throw new Error(`No está en el mockup: ${end} (después de ${start})`);
  return html.slice(from, to);
};

// Primer grupo de la expresión dentro del trozo; falla si no aparece.
export const first = (html: string, pattern: RegExp, what: string): string => {
  const match = html.match(pattern);
  if (!match) throw new Error(`No está en el mockup: ${what}`);
  return match[1];
};

// Todos los valores del primer grupo, en orden.
export const all = (html: string, pattern: RegExp): string[] =>
  [...html.matchAll(new RegExp(pattern.source, pattern.flags.replace('g', '') + 'g'))].map(
    (match) => match[1],
  );

// Atributo alt de la primera imagen del trozo.
export const imageAlt = (html: string, what: string): string =>
  decodeEntities(first(html, /<img\b[^>]*\balt="([^"]*)"/, `alt de ${what}`));

// Nombre del archivo de la primera imagen del trozo ({{archivo.webp}} en la plantilla).
export const imageSource = (html: string, what: string): string =>
  first(html, /<img\b[^>]*\bsrc="\{\{([^}]+)\}\}"/, `src de ${what}`);

// Contenido normalizado del primer elemento que casa con la expresión.
export const textOf = (html: string, pattern: RegExp, what: string): string =>
  toContentText(first(html, pattern, what));
