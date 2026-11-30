import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from './project';

// Lee YAML con el mismo analizador que usa el loader glob de Astro 7 para las entradas .yaml
// (@astrojs/internal-helpers/yaml: esquema core y fechas como Date). Así las pruebas ven los datos
// tal como los ve la compilación, sin añadir una dependencia al proyecto.

type ParseYaml = (source: string) => unknown;

const astroDir = realpathSync(path.join(root, 'node_modules/astro'));
const requireFromAstro = createRequire(path.join(astroDir, 'package.json'));
const helperPath = requireFromAstro.resolve('@astrojs/internal-helpers/yaml');

const helper = (await import(pathToFileURL(helperPath).href)) as { parseYaml: ParseYaml };

export const parseYaml: ParseYaml = (source) => helper.parseYaml(source);

// Separa el frontmatter YAML y el cuerpo de una entrada Markdown con el mismo analizador que usa
// el loader glob de Astro 7 para las entradas .md (@astrojs/internal-helpers/frontmatter).
type ParseFrontmatter = (code: string) => { frontmatter: Record<string, unknown>; content: string };

const frontmatterHelper = (await import(
  pathToFileURL(requireFromAstro.resolve('@astrojs/internal-helpers/frontmatter')).href
)) as { parseFrontmatter: ParseFrontmatter };

export const parseMarkdown = (code: string): { data: unknown; body: string } => {
  const { frontmatter, content } = frontmatterHelper.parseFrontmatter(code);
  return { data: frontmatter, body: content };
};
