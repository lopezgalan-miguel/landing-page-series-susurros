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
import { stripVTControlCharacters } from 'node:util';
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
  // Con `warm`, la compilación previa de la copia sin cambios.
  warmup?: { status: number | null; output: string };
}

export interface BuildOptions {
  // Cambios en la copia antes de compilar; recibe la carpeta de la copia.
  prepare?: (dir: string) => void;
  // Rutas dentro de dist/ que se leen antes de borrar la copia.
  read?: string[];
  // Compila antes una vez la copia sin cambios, para que la compilación de prueba encuentre la
  // caché de contenido de una compilación anterior, como un segundo `pnpm build` en local: el
  // loader glob no vuelve a validar las entradas que no han cambiado.
  warm?: boolean;
}

// Cachés que Astro y Vite escriben en node_modules/ (la caché de contenido de Astro está en
// node_modules/.astro/data-store.json, su cacheDir por defecto). No se comparten con la copia.
const sharedCaches = new Set(['.astro', '.vite', '.vite-temp', '.vitest-cache']);

// node_modules/ propio de la copia: enlaces simbólicos a cada paquete del proyecto, sin sus
// cachés. Si la copia enlazara la carpeta entera, todas las compilaciones de prueba (y la real)
// leerían y escribirían la misma caché de contenido: una prueba vería las entradas de otra y una
// validación que dependa del orden en que terminan los loaders pasaría en local gracias a la caché
// y fallaría en la CI, que compila sin ella.
const linkNodeModules = (dir: string): void => {
  const source = path.join(root, 'node_modules');
  const target = path.join(dir, 'node_modules');
  mkdirSync(target);
  for (const entry of readdirSync(source))
    if (!sharedCaches.has(entry)) symlinkSync(path.join(source, entry), path.join(target, entry));
};

// Copia temporal del proyecto (configuración, src/ y public/) con su propio node_modules/.
const copyProjectTo = (prefix: string): string => {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  for (const entry of readdirSync(root)) {
    if (
      /^astro\.config\./.test(entry) ||
      ['package.json', 'tsconfig.json', 'src', 'public'].includes(entry)
    )
      cpSync(path.join(root, entry), path.join(dir, entry), { recursive: true });
  }
  linkNodeModules(dir);
  return dir;
};

// Tiempo máximo de una prueba que compila el proyecto de verdad. En local tarda unos segundos,
// pero en el runner de la CI, con varias compilaciones en paralelo y las imágenes en AVIF, una
// sola compilación ha llegado a 90 s.
export const BUILD_TIMEOUT = 300_000;

// Entorno de `pnpm build` y `pnpm typecheck`, sin las variables de Vitest y sin colores: en
// GitHub Actions Astro pinta la salida con códigos ANSI y las pruebas buscan texto en ella.
export const astroEnv = (base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(
    Object.entries(base).filter(([key]) => !key.startsWith('VITEST') && key !== 'FORCE_COLOR'),
  ),
  NO_COLOR: '1',
  NODE_ENV: 'production',
  ASTRO_TELEMETRY_DISABLED: '1',
});

// Salida de Astro sin códigos ANSI, por si alguna herramienta los pinta igualmente.
export const cleanOutput = (output: string): string => stripVTControlCharacters(output);

const runAstro = (dir: string, command: 'build' | 'check') =>
  spawnSync(process.execPath, [path.join(root, 'node_modules/astro/bin/astro.mjs'), command], {
    cwd: dir,
    encoding: 'utf8',
    env: astroEnv(),
  });

export interface CheckResult {
  status: number | null;
  output: string;
}

// Ejecuta `astro check` (lo mismo que `pnpm typecheck`) sobre una copia del proyecto con los
// cambios de `prepare`. Sirve para probar que un uso mal tipado de un componente no pasa el
// chequeo de tipos. La copia no lleva tests/: solo se comprueba src/.
export const checkProject = ({ prepare }: Pick<BuildOptions, 'prepare'> = {}): CheckResult => {
  const dir = copyProjectTo('content-check-');
  try {
    prepare?.(dir);
    const result = runAstro(dir, 'check');
    return { status: result.status, output: cleanOutput(`${result.stdout}\n${result.stderr}`) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

// Compila una copia del proyecto con `astro build`, sin las variables de Vitest, para que Astro
// compile como en `pnpm build`. Cada compilación tarda unos segundos.
export const buildProject = ({
  prepare,
  read = [],
  warm = false,
}: BuildOptions = {}): BuildResult => {
  const dir = copyProjectTo('content-build-');
  try {
    const astroBuild = () => runAstro(dir, 'build');
    let warmup: BuildResult['warmup'];
    if (warm) {
      const first = astroBuild();
      warmup = { status: first.status, output: cleanOutput(`${first.stdout}\n${first.stderr}`) };
      // Sin el dist/ de la primera: `built` dice si la segunda llegó a generar páginas.
      rmSync(path.join(dir, 'dist'), { recursive: true, force: true });
    }
    prepare?.(dir);
    const result = astroBuild();
    const files = Object.fromEntries(
      read.map((file) => {
        const full = path.join(dir, 'dist', file);
        return [file, existsSync(full) ? readFileSync(full, 'utf8') : undefined];
      }),
    );
    return {
      status: result.status,
      output: cleanOutput(`${result.stdout}\n${result.stderr}`),
      built: existsSync(path.join(dir, 'dist/index.html')),
      files,
      ...(warmup && { warmup }),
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
