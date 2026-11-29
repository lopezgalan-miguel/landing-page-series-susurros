import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Utilidades de las pruebas unitarias de contenido: rutas del proyecto y compilaciones de una
// copia temporal, como buildWith de ui.test.ts, con cambios en src/ antes de compilar.

export const root = fileURLToPath(new URL('../../../', import.meta.url));

export const fromRoot = (...parts: string[]): string => path.join(root, ...parts);

// Archivos de una carpeta (sin recorrer subcarpetas), ordenados.
export const fileNames = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name)
        .sort()
    : [];

export interface BuildResult {
  status: number | null;
  output: string;
  // dist/index.html existe: la compilación llegó a generar páginas.
  built: boolean;
  // Contenido de los archivos de dist/ pedidos en `read` (undefined si no se generaron).
  files: Record<string, string | undefined>;
}

export interface BuildOptions {
  // Cambios en la copia antes de compilar; recibe la carpeta de la copia.
  prepare?: (dir: string) => void;
  // Rutas dentro de dist/ que se leen antes de borrar la copia.
  read?: string[];
}

// Compila una copia del proyecto con `astro build`, sin las variables de Vitest, para que Astro
// compile como en `pnpm build`. Cada compilación tarda unos segundos.
export const buildProject = ({ prepare, read = [] }: BuildOptions = {}): BuildResult => {
  const dir = mkdtempSync(path.join(tmpdir(), 'content-build-'));
  try {
    for (const entry of readdirSync(root)) {
      if (
        /^astro\.config\./.test(entry) ||
        ['package.json', 'tsconfig.json', 'src', 'public'].includes(entry)
      )
        cpSync(path.join(root, entry), path.join(dir, entry), { recursive: true });
    }
    symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
    prepare?.(dir);
    const env: NodeJS.ProcessEnv = {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([key]) => !key.startsWith('VITEST')),
      ),
      NODE_ENV: 'production',
      ASTRO_TELEMETRY_DISABLED: '1',
    };
    const result = spawnSync(
      process.execPath,
      [path.join(root, 'node_modules/astro/bin/astro.mjs'), 'build'],
      { cwd: dir, encoding: 'utf8', env },
    );
    const files = Object.fromEntries(
      read.map((file) => {
        const full = path.join(dir, 'dist', file);
        return [file, existsSync(full) ? readFileSync(full, 'utf8') : undefined];
      }),
    );
    return {
      status: result.status,
      output: `${result.stdout}\n${result.stderr}`,
      built: existsSync(path.join(dir, 'dist/index.html')),
      files,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

// Escribe un archivo dentro de la copia, creando sus carpetas.
export const writeInCopy = (dir: string, file: string, content: string): void => {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
};

// Página de prueba que vuelca una colección a JSON en dist/content-probe-<colección>.json (sin _
// delante: Astro no genera las rutas que empiezan por _). Permite ver qué entrega
// getCollection en la compilación real (ids, datos e imágenes ya resueltas por image()). Solo
// existe en la copia temporal.
export const probePath = (collection: string): string => `content-probe-${collection}.json`;

export const addCollectionProbe = (dir: string, collection: string): void =>
  writeInCopy(
    dir,
    `src/pages/${probePath(collection)}.ts`,
    [
      "import { getCollection } from 'astro:content';",
      '',
      'export async function GET() {',
      `  const entries = await getCollection('${collection}');`,
      '  return new Response(JSON.stringify(entries.map(({ id, data }) => ({ id, data }))));',
      '}',
      '',
    ].join('\n'),
  );
