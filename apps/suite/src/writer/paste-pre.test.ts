// @vitest-environment jsdom
import { writerSchema } from '@suitenova/writer-core';
import { DOMParser } from 'prosemirror-model';
import { describe, expect, it } from 'vitest';

const parse = (html: string) => {
  const div = document.createElement('div');
  div.innerHTML = html;
  return DOMParser.fromSchema(writerSchema).parse(div);
};

describe('pegar un bloque de código (<pre>)', () => {
  it('conserva las líneas y la sangría', () => {
    const doc = parse('<pre>if (a) {\n    b();\n}</pre>');
    expect(doc.childCount).toBe(1);
    expect(doc.textBetween(0, doc.content.size, '\n', '\n')).toBe('if (a) {\n    b();\n}');
  });

  it('también con retornos de Windows y resaltado en varios elementos', () => {
    const doc = parse('<pre><code><span>uno</span>\r\n<span>dos</span></code></pre><p>después</p>');
    expect(doc.textBetween(0, doc.content.size, '|', '/')).toBe('uno/dos|después');
  });
});
