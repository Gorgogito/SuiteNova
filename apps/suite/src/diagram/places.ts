import { renameLane, updateConnectors, updateShapes, type Diagram, type Page } from '@suitenova/diagram-core';

/*
 * The texts of a diagram, one by one: what searching, replacing and checking the spelling go through.
 */

/** Where a text is: that of a shape or a connector, the title of a lane, or what was read in a picture. */
export interface Place {
  pageId: string;
  pageName: string;
  id: string;
  kind: 'shape' | 'connector' | 'lane' | 'picture';
  lane?: string;
  text: string;
}

export function places(d: Diagram): Place[] {
  return d.pages.flatMap((p) => {
    const at = (x: Omit<Place, 'pageId' | 'pageName'>): Place => ({ pageId: p.id, pageName: p.name, ...x });
    return [
      ...p.shapes.flatMap((s) => {
        const read = (s.image?.ocr as { text?: unknown } | undefined)?.text;
        return [
          ...(s.text ? [at({ id: s.id, kind: 'shape', text: s.text })] : []),
          ...(s.container?.lanes ?? []).map((l) => at({ id: s.id, kind: 'lane', lane: l.id, text: l.title })),
          ...(typeof read === 'string' && read ? [at({ id: s.id, kind: 'picture', text: read })] : []),
        ];
      }),
      ...p.connectors.filter((c) => c.text).map((c) => at({ id: c.id, kind: 'connector', text: c.text })),
    ];
  });
}

/** What can be written over: not a picture, not a locked shape or layer. */
export function changeable(d: Diagram, f: Place): boolean {
  if (f.kind === 'picture') return false;
  const p = d.pages.find((x) => x.id === f.pageId);
  const item = f.kind === 'connector' ? p?.connectors.find((c) => c.id === f.id) : p?.shapes.find((s) => s.id === f.id);
  const layer = p?.layers?.find((l) => l.id === item?.layer) ?? p?.layers?.[0];
  return !!item && !layer?.locked && !(item as { locked?: boolean }).locked;
}

/** The text of a place changed in its page (the formats of what does not change stay). */
export function rewrite(page: Page, p: Place, text: string): Page {
  if (p.kind === 'connector') return updateConnectors(page, [p.id], { text });
  if (p.kind === 'lane') return renameLane(page, p.id, p.lane!, text);
  return updateShapes(page, [p.id], { text });
}
