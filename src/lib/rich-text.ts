// Texto plano de las colecciones a fragmentos, sin HTML (content-model.md, «Cursiva y salto de
// línea»): *…* es cursiva y \n es salto de línea. Los asteriscos sin pareja se dejan como texto.

export type RichTextPart =
  { type: 'text'; text: string } | { type: 'em'; text: string } | { type: 'br' };

const EMPHASIS = /\*([^*]+)\*/g;

const pushText = (parts: RichTextPart[], text: string): void => {
  if (text === '') return;
  const last = parts.at(-1);
  if (last?.type === 'text') last.text += text;
  else parts.push({ type: 'text', text });
};

// Devuelve un array nuevo en cada llamada.
export const richTextParts = (text: string): RichTextPart[] => {
  const parts: RichTextPart[] = [];
  text.split('\n').forEach((line, index) => {
    if (index > 0) parts.push({ type: 'br' });
    let cursor = 0;
    for (const match of line.matchAll(EMPHASIS)) {
      pushText(parts, line.slice(cursor, match.index));
      parts.push({ type: 'em', text: match[1] ?? '' });
      cursor = match.index + match[0].length;
    }
    pushText(parts, line.slice(cursor));
  });
  return parts;
};

// El mismo texto sin marcas, para atributos y metadatos: sin asteriscos de cursiva y con un
// espacio por cada salto de línea.
export const plainText = (text: string): string =>
  richTextParts(text)
    .map((part) => (part.type === 'br' ? ' ' : part.text))
    .join('');
