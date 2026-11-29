import { getLocale, setLocale, t } from '@suitenova/core-ui';
import { CATEGORIES, STENCILS, TEMPLATES, templateOf, type StencilMaster, createShape } from '@suitenova/diagram-core';
import JSZip from 'jszip';
import { beforeEach, describe, expect, it } from 'vitest';
import { DiagramCtl } from './ctl';
import { forgetGalleries, galleries, masterOfGallery, openGallery, removeGallery } from './galleries';
import './messages';
import './messages-more';
import './messages-more2';
import './messages-image';
import './messages-comments';
import './messages-draw';
import './messages-text';
import './messages-look';
import './messages-templates';
import { say } from './Templates';

describe('templates in the application', () => {
  it('are offered in English too, with all their texts', () => {
    const before = getLocale();
    setLocale('en');
    try {
      const missing = new Set<string>();
      const check = (x: string) => {
        // the same word in both languages
        if (t(x) === x && /[áéíóúñ¿¡]/i.test(x)) missing.add(x);
      };
      for (const s of STENCILS) check(s.name);
      for (const c of CATEGORIES) check(c.name);
      for (const tpl of TEMPLATES) {
        check(tpl.name);
        check(tpl.description);
        tpl.build((x) => (x.split('\n').forEach(check), x));
      }
      expect([...missing]).toEqual([]);
      expect(templateOf('org')!.build(say).name).toBe('Organization Chart');
      expect(templateOf('flow')!.build(say).pages[0]!.shapes[0]!.text).toBe('Start');
    } finally {
      setLocale(before);
    }
  });

  it('take a new window and ask for their shapes', () => {
    const ctl = new DiagramCtl();
    ctl.welcome = true;
    expect(ctl.pristine).toBe(true);
    ctl.useTemplate(templateOf('network')!, (x) => x);
    expect(ctl.welcome).toBe(false);
    expect(ctl.stencilsAsked).toEqual({ open: ['network'], n: 1 });
    expect(ctl.diagram.name).toBe('Red');
    expect(ctl.dirty).toBe(false);
    // there is a drawing now: another template goes to another window
    expect(ctl.pristine).toBe(false);
  });

  it('stops offering them once something is drawn', () => {
    const ctl = new DiagramCtl();
    ctl.welcome = true;
    ctl.addStencil('rect');
    expect(ctl.welcome).toBe(false);
    expect(ctl.pristine).toBe(false);
  });
});

async function stencil(names: string[]): Promise<Uint8Array> {
  const zip = new JSZip();
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const NS = 'http://schemas.microsoft.com/office/visio/2012/main';
  const rel = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}"/>`;
  const rels = (inner: string) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${inner}</Relationships>`;
  const c = (n: string, v: number) => `<Cell N="${n}" V="${v}"/>`;
  zip.file('visio/document.xml', `<VisioDocument xmlns="${NS}"><StyleSheets/></VisioDocument>`);
  zip.file('visio/_rels/document.xml.rels', rels(rel('r1', 'masters', 'masters/masters.xml')));
  zip.file('visio/masters/masters.xml', `<Masters xmlns="${NS}" xmlns:r="${R}">${names.map((n, i) => `<Master ID="${i + 1}" Name="${n}"><PageSheet/><Rel r:id="m${i}"/></Master>`).join('')}</Masters>`);
  zip.file('visio/masters/_rels/masters.xml.rels', rels(names.map((_, i) => rel(`m${i}`, 'master', `master${i}.xml`)).join('')));
  names.forEach((_, i) => zip.file(`visio/masters/master${i}.xml`, `<MasterContents xmlns="${NS}"><Shapes><Shape ID="1">${c('PinX', 1)}${c('PinY', 1)}${c('Width', 1)}${c('Height', 1)}<Section N="Geometry" IX="0"><Row T="MoveTo" IX="1">${c('X', 0)}${c('Y', 0)}</Row><Row T="LineTo" IX="2">${c('X', 1)}${c('Y', 0)}</Row><Row T="LineTo" IX="3">${c('X', 1)}${c('Y', 1)}</Row><Row T="LineTo" IX="4">${c('X', 0)}${c('Y', 0)}</Row></Section></Shape></Shapes></MasterContents>`));
  return zip.generateAsync({ type: 'uint8array' });
}

describe('galleries of Visio', () => {
  beforeEach(() => forgetGalleries());

  it('are opened, replaced when opened again, and removed', async () => {
    const a = await openGallery('Mías.vssx', await stencil(['Uno', 'Dos']), 1000);
    expect(a.gallery.masters.map((m) => m.name)).toEqual(['Uno', 'Dos']);
    // without a database (as here) it only lasts while the window does
    expect(a.kept).toBe(false);
    const again = await openGallery('mías.VSSX', await stencil(['Tres']), 2000);
    expect(again.gallery.id).toBe(a.gallery.id);
    expect(galleries()).toHaveLength(1);
    expect(masterOfGallery(a.gallery.id, again.gallery.masters[0]!.id)!.name).toBe('Tres');
    await removeGallery(a.gallery.id);
    expect(galleries()).toHaveLength(0);
  });

  it('refuses the old format and what is not a stencil', async () => {
    await expect(openGallery('vieja.vss', new Uint8Array([1]))).rejects.toThrow(/\.vssx/);
    await expect(openGallery('rota.vssx', new Uint8Array([1, 2]))).rejects.toThrow(/válida/);
    expect(galleries()).toHaveLength(0);
  });

  it('puts a shape of a gallery on the page in one step, selected', () => {
    const ctl = new DiagramCtl();
    const one = createShape('rect', 0, 0);
    const master: StencilMaster = { id: '1', name: 'Par', shapes: [one, { ...createShape('rect', 200, 0) }], connectors: [], width: 320, height: 70 };
    ctl.addMaster(master, { x: 400, y: 300 });
    expect(ctl.basePage.shapes).toHaveLength(2);
    expect(ctl.selShapes).toHaveLength(2);
    expect(ctl.basePage.groups).toHaveLength(1);
    ctl.undo();
    expect(ctl.basePage.shapes).toHaveLength(0);
  });
});
