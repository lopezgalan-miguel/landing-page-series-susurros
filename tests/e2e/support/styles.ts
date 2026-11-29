import { expect, type Locator } from '@playwright/test';

// Utilidades para comparar estilos calculados con los valores del mockup.
// mockups/ no está en la CI: los valores esperados se copian en las pruebas.

export type Rgba = readonly [number, number, number, number];

// Colores del mockup (mockups/src/landing.template.html) como [r, g, b, alfa].
export const colors = {
  paper: [243, 233, 225, 1],
  muted: [193, 174, 170, 1],
  rose: [237, 157, 153, 1],
  ink: [16, 12, 13, 1],
  // #e5c3bd30
  line: [229, 195, 189, 0x30 / 255],
  // Borde del cuadro de la marca: #da918372
  markBorder: [218, 145, 131, 0x72 / 255],
  // Fondo del pie: #0c090a
  footer: [12, 9, 10, 1],
  // Inicio del degradado de la cabecera: #0e0a0bd9
  headerFrom: [14, 10, 11, 0xd9 / 255],
} as const satisfies Record<string, Rgba>;

// Lee un color calculado: rgb(…) o rgba(…), con comas o con la sintaxis moderna.
export const parseColor = (value: string): Rgba | null => {
  const match = value
    .trim()
    .match(
      /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/,
    );
  if (!match) return null;
  const alpha =
    match[4] === undefined
      ? 1
      : match[4].endsWith('%')
        ? Number(match[4].slice(0, -1)) / 100
        : Number(match[4]);
  return [Number(match[1]), Number(match[2]), Number(match[3]), alpha];
};

// El navegador redondea el alfa al serializarlo (0.188 → 0.19): se compara con tolerancia.
export const isColor = (value: string, expected: Rgba): boolean => {
  const color = parseColor(value);
  if (!color) return false;
  return (
    color[0] === expected[0] &&
    color[1] === expected[1] &&
    color[2] === expected[2] &&
    Math.abs(color[3] - expected[3]) <= 0.006
  );
};

export const expectColor = (value: string, expected: Rgba, label: string): void => {
  expect(isColor(value, expected), `${label}: ${value} ≠ rgba(${expected.join(', ')})`).toBe(true);
};

export const px = (value: string): number => Number.parseFloat(value);

export const expectPx = (value: string, expected: number, label: string, tolerance = 0.05) => {
  const actual = px(value);
  expect(Number.isFinite(actual), `${label}: «${value}» no es una medida`).toBe(true);
  expect(Math.abs(actual - expected), `${label}: ${value} ≠ ${expected}px`).toBeLessThanOrEqual(
    tolerance,
  );
};

// Divide una lista de valores CSS por las comas de primer nivel (no las de dentro de paréntesis).
export const splitTopLevel = (value: string): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of value) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
};

// Estilos calculados de un elemento (o de su pseudoelemento), con los nombres en kebab-case.
export const stylesOf = (
  locator: Locator,
  properties: string[],
  pseudo: string | null = null,
): Promise<Record<string, string>> =>
  locator.evaluate(
    (element, [names, pseudoElement]) => {
      const style = getComputedStyle(element, pseudoElement as string | null);
      return Object.fromEntries(
        (names as string[]).map((name) => [name, style.getPropertyValue(name)]),
      );
    },
    [properties, pseudo] as const,
  );

// Degradado vertical de la cabecera del mockup: linear-gradient(#0e0a0bd9, #0e0a0b00).
// Se admite «to bottom», «180deg» y un espacio de interpolación («in oklab»), que no cambian el
// resultado; los dos únicos colores tienen que ser el oscuro del mockup y uno transparente.
export const isHeaderGradient = (backgroundImage: string): boolean => {
  const match = backgroundImage.trim().match(/^linear-gradient\((.*)\)$/);
  if (!match) return false;
  const parts = splitTopLevel(match[1]);
  const first = parts[0] ?? '';
  const stops = parseColor(first.replace(/\s+[\d.]+%$/, '')) ? parts : parts.slice(1);
  if (stops !== parts && !/^(to bottom|180deg)?\s*(in [a-z-]+(\s+[a-z]+\s+hue)?)?$/.test(first))
    return false;
  if (stops.length !== 2) return false;
  const [from, to] = stops.map((stop) => {
    const color = stop.match(/^(rgba?\([^)]*\))\s*([\d.]+%)?$/);
    return color ? { color: color[1], position: color[2] } : null;
  });
  if (!from || !to) return false;
  if (from.position !== undefined && from.position !== '0%') return false;
  if (to.position !== undefined && to.position !== '100%') return false;
  const end = parseColor(to.color);
  return isColor(from.color, colors.headerFrom) && end !== null && end[3] === 0;
};

// Línea inferior de la cabecera al bajar: box-shadow 0 1px line (mockup) o borde inferior de 1 px.
export const hasBottomLine = (style: Record<string, string>): boolean => {
  const shadowLine = splitTopLevel(style['box-shadow'] ?? 'none').some((layer) => {
    if (layer.includes('inset')) return false;
    const color = layer.match(/rgba?\([^)]*\)/)?.[0] ?? '';
    const lengths = layer.replace(color, '').trim().split(/\s+/);
    return isColor(color, colors.line) && lengths.join(' ') === '0px 1px 0px 0px';
  });
  const borderLine =
    style['border-bottom-width'] === '1px' &&
    style['border-bottom-style'] === 'solid' &&
    isColor(style['border-bottom-color'] ?? '', colors.line);
  return shadowLine || borderLine;
};

// Transiciones desactivadas: sin propiedad o con todas las duraciones a cero.
export const transitionsOff = (style: Record<string, string>): boolean =>
  style['transition-property'] === 'none' ||
  (style['transition-duration'] ?? '0s').split(',').every((duration) => px(duration) === 0);
