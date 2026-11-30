import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { plainText, richTextParts } from '../../src/lib/rich-text';
import { fromRoot } from './support/project';
import { parseMarkdown, parseYaml } from './support/yaml';

// lib/rich-text.ts: convierte el texto plano de las colecciones (content-model.md, «Cursiva y salto
// de línea») en fragmentos { type: 'text' | 'em', text } y { type: 'br' }, sin HTML. plainText
// devuelve el mismo texto sin marcas, para atributos y metadatos.

describe('richTextParts', () => {
  it('returns a single identical text fragment when there are no marks', () => {
    expect(richTextParts('Una noche cualquiera.')).toEqual([
      { type: 'text', text: 'Una noche cualquiera.' },
    ]);
  });

  it('returns no fragments for an empty string', () => {
    expect(richTextParts('')).toEqual([]);
  });

  it('splits an emphasised title in the middle of a sentence without asterisks', () => {
    expect(richTextParts('Lee *Susurros de terror* esta noche.')).toEqual([
      { type: 'text', text: 'Lee ' },
      { type: 'em', text: 'Susurros de terror' },
      { type: 'text', text: ' esta noche.' },
    ]);
  });

  it('emits no empty text fragments when the emphasis is at the start or the end', () => {
    expect(richTextParts('*Hola* mundo')).toEqual([
      { type: 'em', text: 'Hola' },
      { type: 'text', text: ' mundo' },
    ]);
    expect(richTextParts('Hola *mundo*')).toEqual([
      { type: 'text', text: 'Hola ' },
      { type: 'em', text: 'mundo' },
    ]);
    expect(richTextParts('*todo*')).toEqual([{ type: 'em', text: 'todo' }]);
  });

  it('handles two emphases in the same text, read from the real Lamentos YAML', () => {
    const book = parseYaml(
      readFileSync(fromRoot('src/content/books/lamentos-de-terror.yaml'), 'utf8'),
    ) as { closing: { text: string } };
    expect(richTextParts(book.closing.text)).toEqual([
      { type: 'em', text: 'Lamentos de terror' },
      { type: 'text', text: ' continúa la noche que empezó en ' },
      { type: 'em', text: 'Susurros de terror' },
      {
        type: 'text',
        text: '. Puede leerse de forma independiente, pero quien conozca el primer libro reconocerá algunas voces.',
      },
    ]);
  });

  it('produces a break fragment for a newline', () => {
    expect(richTextParts('Primera línea\nSegunda línea')).toEqual([
      { type: 'text', text: 'Primera línea' },
      { type: 'br' },
      { type: 'text', text: 'Segunda línea' },
    ]);
  });

  it('keeps a break between two emphases and one at the very end', () => {
    expect(richTextParts('*a*\n*b*')).toEqual([
      { type: 'em', text: 'a' },
      { type: 'br' },
      { type: 'em', text: 'b' },
    ]);
    expect(richTextParts('fin\n')).toEqual([{ type: 'text', text: 'fin' }, { type: 'br' }]);
  });

  it('keeps one break per newline, including consecutive and leading ones', () => {
    expect(richTextParts('a\n\nb')).toEqual([
      { type: 'text', text: 'a' },
      { type: 'br' },
      { type: 'br' },
      { type: 'text', text: 'b' },
    ]);
    expect(richTextParts('\ninicio')).toEqual([{ type: 'br' }, { type: 'text', text: 'inicio' }]);
    expect(richTextParts('\n')).toEqual([{ type: 'br' }]);
  });

  it('keeps the spaces around marks and breaks untouched', () => {
    expect(richTextParts('  uno  *dos*  \n  tres  ')).toEqual([
      { type: 'text', text: '  uno  ' },
      { type: 'em', text: 'dos' },
      { type: 'text', text: '  ' },
      { type: 'br' },
      { type: 'text', text: '  tres  ' },
    ]);
  });

  it('mixes emphasis and breaks in reading order', () => {
    expect(richTextParts('Antes de *la noche*\ny después, *otra*.')).toEqual([
      { type: 'text', text: 'Antes de ' },
      { type: 'em', text: 'la noche' },
      { type: 'br' },
      { type: 'text', text: 'y después, ' },
      { type: 'em', text: 'otra' },
      { type: 'text', text: '.' },
    ]);
  });

  it('keeps an unpaired asterisk as text', () => {
    expect(richTextParts('Nota * al margen')).toEqual([{ type: 'text', text: 'Nota * al margen' }]);
    expect(richTextParts('*sin cerrar')).toEqual([{ type: 'text', text: '*sin cerrar' }]);
  });

  it('keeps the third asterisk as text when only two of three pair up', () => {
    expect(richTextParts('*uno* y *dos')).toEqual([
      { type: 'em', text: 'uno' },
      { type: 'text', text: ' y *dos' },
    ]);
  });

  it('keeps an unpaired asterisk next to a break as text', () => {
    expect(richTextParts('*a\nb')).toEqual([
      { type: 'text', text: '*a' },
      { type: 'br' },
      { type: 'text', text: 'b' },
    ]);
  });

  it('does not treat an empty pair of asterisks as emphasis', () => {
    expect(richTextParts('a ** b')).toEqual([{ type: 'text', text: 'a ** b' }]);
    expect(richTextParts('**')).toEqual([{ type: 'text', text: '**' }]);
    expect(plainText('a ** b')).toBe('a ** b');
  });

  it('returns a new array on every call, so a component cannot alter the next one', () => {
    const first = richTextParts('Lee *esto*');
    first.push({ type: 'br' });
    expect(richTextParts('Lee *esto*')).toEqual([
      { type: 'text', text: 'Lee ' },
      { type: 'em', text: 'esto' },
    ]);
  });

  it('never injects HTML: angle brackets stay as literal text', () => {
    expect(richTextParts('<b>negrita</b> *cursiva*')).toEqual([
      { type: 'text', text: '<b>negrita</b> ' },
      { type: 'em', text: 'cursiva' },
    ]);
  });

  it('gives the real synopsis of "La mujer" an emphasis fragment with "Susurros de terror"', () => {
    const { data } = parseMarkdown(
      readFileSync(fromRoot('src/content/stories/la-mujer.md'), 'utf8'),
    );
    const synopsis = (data as { synopsis: string }).synopsis;
    expect(richTextParts(synopsis)).toEqual([
      { type: 'text', text: 'Una mujer sube a un avión con su hijo y un ejemplar de ' },
      { type: 'em', text: 'Susurros de terror' },
      {
        type: 'text',
        text: ', escrito por su exmarido. Al abrirlo, vuelve a leer el relato de su divorcio. Entonces comienzan las turbulencias.',
      },
    ]);
  });
});

describe('plainText', () => {
  it('returns text without marks unchanged', () => {
    expect(plainText('Una noche cualquiera.')).toBe('Una noche cualquiera.');
    expect(plainText('')).toBe('');
  });

  it('removes the asterisks of an emphasis', () => {
    expect(plainText('Lee *Susurros de terror* esta noche.')).toBe(
      'Lee Susurros de terror esta noche.',
    );
  });

  it('replaces a newline with a single space', () => {
    expect(plainText('Primera\nSegunda')).toBe('Primera Segunda');
    expect(plainText('*a*\n*b*')).toBe('a b');
  });

  it('keeps an unpaired asterisk', () => {
    expect(plainText('Nota * al margen')).toBe('Nota * al margen');
    expect(plainText('*uno* y *dos')).toBe('uno y *dos');
  });

  it('matches the real synopsis of "La mujer" with no asterisks', () => {
    const { data } = parseMarkdown(
      readFileSync(fromRoot('src/content/stories/la-mujer.md'), 'utf8'),
    );
    const synopsis = (data as { synopsis: string }).synopsis;
    expect(plainText(synopsis)).toBe(
      'Una mujer sube a un avión con su hijo y un ejemplar de Susurros de terror, escrito por su exmarido. Al abrirlo, vuelve a leer el relato de su divorcio. Entonces comienzan las turbulencias.',
    );
  });

  it('removes both emphases of the real Lamentos closing', () => {
    const book = parseYaml(
      readFileSync(fromRoot('src/content/books/lamentos-de-terror.yaml'), 'utf8'),
    ) as { closing: { text: string } };
    expect(plainText(book.closing.text)).toBe(
      'Lamentos de terror continúa la noche que empezó en Susurros de terror. Puede leerse de forma independiente, pero quien conozca el primer libro reconocerá algunas voces.',
    );
  });

  it('turns every newline into a space and keeps the rest of the spacing', () => {
    expect(plainText('a\n\nb')).toBe('a  b');
    expect(plainText('Antes de *la noche*\ny después')).toBe('Antes de la noche y después');
    expect(plainText('**')).toBe('**');
  });
});

// Propiedad sobre todos los textos reales de las colecciones: lo que se pinta (fragmentos) y lo
// que va a atributos y metadatos (plainText) salen del mismo dato y dicen lo mismo.
const collectStrings = (value: unknown, out: string[] = []): string[] => {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((item) => collectStrings(item, out));
  else if (value && typeof value === 'object' && !(value instanceof Date))
    Object.values(value).forEach((item) => collectStrings(item, out));
  return out;
};

const contentTexts = (): string[] => {
  const books = readdirSync(fromRoot('src/content/books'))
    .filter((name) => name.endsWith('.yaml'))
    .map((name) => parseYaml(readFileSync(fromRoot('src/content/books', name), 'utf8')));
  const stories = readdirSync(fromRoot('src/content/stories'))
    .filter((name) => name.endsWith('.md'))
    .map((name) => parseMarkdown(readFileSync(fromRoot('src/content/stories', name), 'utf8')).data);
  return collectStrings([...books, ...stories]);
};

describe('richTextParts and plainText on every real collection text', () => {
  const texts = contentTexts();

  it('reads a meaningful set of texts, including the two with emphasis', () => {
    expect(texts.length).toBeGreaterThan(50);
    expect(texts.filter((text) => text.includes('*')).length).toBeGreaterThanOrEqual(2);
  });

  it('agrees with plainText: joining the fragments, with a space per break, gives the plain text', () => {
    for (const text of texts) {
      const joined = richTextParts(text)
        .map((part) => (part.type === 'br' ? ' ' : part.text))
        .join('');
      expect(joined, text).toBe(plainText(text));
    }
  });

  it('leaves texts without asterisks or newlines as a single identical fragment', () => {
    for (const text of texts.filter((t) => t !== '' && !/[*\n]/.test(t))) {
      expect(richTextParts(text), text).toEqual([{ type: 'text', text }]);
      expect(plainText(text), text).toBe(text);
    }
  });

  it('never emits empty or adjacent text fragments, nor asterisks inside an emphasis', () => {
    for (const text of texts) {
      const parts = richTextParts(text);
      parts.forEach((part, index) => {
        if (part.type === 'br') return;
        expect(part.text, text).not.toBe('');
        if (part.type === 'em') expect(part.text, text).not.toContain('*');
        if (part.type === 'text') expect(parts[index + 1]?.type, text).not.toBe('text');
      });
    }
  });
});
