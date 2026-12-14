// Un párrafo con un cuadro de texto dentro tiene bloques dentro de un <p>: en la pantalla vale, pero al volver a leer el HTML
// (imprimir, exportar) el navegador cierra el <p> antes de tiempo y todo lo que sigue se mueve.
const BLOCKS = 'address,article,aside,blockquote,details,div,dl,fieldset,figure,footer,form,h1,h2,h3,h4,h5,h6,header,hr,menu,nav,ol,p,pre,section,table,ul';

/** Change (in place) each paragraph that holds blocks into a `div` with the same attributes, so that the HTML can be read again. */
export function makeSerializable(root: Element): void {
  for (const p of [...root.querySelectorAll('p')].reverse()) {
    if (!p.querySelector(BLOCKS)) continue;
    const div = p.ownerDocument.createElement('div');
    for (const a of p.attributes) div.setAttribute(a.name, a.value);
    div.append(...p.childNodes);
    p.replaceWith(div);
  }
}
