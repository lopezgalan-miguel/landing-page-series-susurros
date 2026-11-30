import { readFileSync } from 'node:fs';

// Medidas de las imágenes sin descodificarlas: se leen de la cabecera de un WebP (originales de
// src/assets/ y variantes servidas) o de la caja `ispe` de un AVIF. Así las e2e comparan los
// anchos del srcset con el original sin depender de ninguna librería de imágenes.

export interface ImageSize {
  format: 'webp' | 'avif';
  width: number;
  height: number;
}

const ascii = (buffer: Buffer, start: number, length: number): string =>
  buffer.toString('latin1', start, start + length);

// WebP: RIFF....WEBP y un primer bloque VP8X (extendido), VP8 (con pérdida) o VP8L (sin pérdida).
const webpSize = (buffer: Buffer): ImageSize | null => {
  if (ascii(buffer, 0, 4) !== 'RIFF' || ascii(buffer, 8, 4) !== 'WEBP') return null;
  const chunk = ascii(buffer, 12, 4);
  if (chunk === 'VP8X')
    return {
      format: 'webp',
      width: 1 + buffer.readUIntLE(24, 3),
      height: 1 + buffer.readUIntLE(27, 3),
    };
  if (chunk === 'VP8 ') {
    // Código de inicio del fotograma clave: 9d 01 2a.
    if (buffer[23] !== 0x9d || buffer[24] !== 0x01 || buffer[25] !== 0x2a) return null;
    return {
      format: 'webp',
      width: buffer.readUInt16LE(26) & 0x3fff,
      height: buffer.readUInt16LE(28) & 0x3fff,
    };
  }
  if (chunk === 'VP8L') {
    if (buffer[20] !== 0x2f) return null;
    const bits = buffer.readUInt32LE(21);
    return { format: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return null;
};

// AVIF (ISOBMFF): caja ftyp con la marca avif o avis y una caja ispe con ancho y alto en 32 bits.
const avifSize = (buffer: Buffer): ImageSize | null => {
  if (ascii(buffer, 4, 4) !== 'ftyp') return null;
  const ftypLength = buffer.readUInt32BE(0);
  const brands = ascii(buffer, 8, Math.max(0, ftypLength - 8));
  if (!/avi[fs]/.test(brands)) return null;
  const ispe = buffer.indexOf('ispe', 0, 'latin1');
  if (ispe < 4) return null;
  // Tras el tipo: versión y banderas (4 bytes), ancho y alto.
  return {
    format: 'avif',
    width: buffer.readUInt32BE(ispe + 8),
    height: buffer.readUInt32BE(ispe + 12),
  };
};

// Medidas y formato real de un archivo de imagen; null si no es WebP ni AVIF.
export const imageSizeOf = (buffer: Buffer): ImageSize | null =>
  webpSize(buffer) ?? avifSize(buffer);

export const imageFileSize = (file: string): ImageSize => {
  const size = imageSizeOf(readFileSync(file));
  if (!size) throw new Error(`${file} no es un WebP ni un AVIF legible`);
  return size;
};

export interface SrcsetCandidate {
  url: string;
  descriptor: string;
}

// Candidatos de un srcset: «url 480w, url 960w». Las URL de Astro no llevan comas ni espacios.
export const parseSrcset = (srcset: string): SrcsetCandidate[] =>
  srcset
    .split(',')
    .map((candidate) => candidate.trim())
    .filter(Boolean)
    .map((candidate) => {
      const [url = '', descriptor = ''] = candidate.split(/\s+/);
      return { url, descriptor };
    });

// Ancho de un descriptor «480w»; NaN si el descriptor no es de ancho.
export const widthOf = (descriptor: string): number =>
  /^\d+w$/.test(descriptor) ? Number(descriptor.slice(0, -1)) : Number.NaN;
