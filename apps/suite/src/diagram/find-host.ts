import { t } from '@suitenova/core-ui';
import { settleContainers, updatePage, type Diagram } from '@suitenova/diagram-core';
import { expandReplacement, findInText, replaceAllInText, type Compiled, type Match } from '@suitenova/find-core';
import type { FindHost, FindRequest, FindStatus } from '../find';
import type { DiagramCtl } from './ctl';
import { changeable, places, rewrite, type Place } from './places';

type Found = Place & { match: Match };

const matches = (d: Diagram, q: Compiled): Found[] => places(d).flatMap((p) => findInText(q, p.text).map((match) => ({ ...p, match })));

/** Search and replace in a diagram: the text of shapes, connectors and lanes of every page (and of its pictures, to find only). */
export function diagramFindHost(ctl: DiagramCtl): FindHost {
  let last: FindRequest | null = null;
  let cur = -1;
  const status = (list: Found[]): FindStatus => ({ count: list.length, current: list.length ? cur : -1 });
  const writable = (f: Place) => changeable(ctl.diagram, f);
  const show = (f: Found | undefined) => {
    if (!f) return;
    if (ctl.pageId !== f.pageId) ctl.goToPage(f.pageId);
    if (f.kind === 'connector') ctl.setSelection([], [f.id]);
    else ctl.setSelection([f.id]);
    ctl.revealItem(f.id);
  };
  const kindName = (f: Found) => (f.kind === 'picture' ? t('imagen') : f.kind === 'connector' ? t('línea') : f.kind === 'lane' ? t('carril') : t('forma'));
  return {
    features: { modes: ['normal', 'regex'], replace: true },
    selectionText: () => '',
    find(req) {
      last = req;
      const list = matches(ctl.diagram, req.query);
      // from the page on screen on
      const here = ctl.diagram.pages.findIndex((p) => p.id === ctl.pageId);
      const i = list.findIndex((f) => ctl.diagram.pages.findIndex((p) => p.id === f.pageId) >= here);
      cur = list.length ? Math.max(0, i) : -1;
      show(list[cur]);
      return status(list);
    },
    step(dir) {
      if (!last) return { count: 0, current: -1 };
      const list = matches(ctl.diagram, last.query);
      if (!list.length) return status(list);
      cur = (cur + dir + list.length) % list.length;
      show(list[cur]);
      return status(list);
    },
    replaceCurrent(req, template) {
      last = req;
      let list = matches(ctl.diagram, req.query);
      if (!list.length) return status(list);
      cur = Math.min(Math.max(cur, 0), list.length - 1);
      const f = list[cur]!;
      if (writable(f)) {
        const put = expandReplacement(req.query, f.match, template);
        const text = f.text.slice(0, f.match.start) + put + f.text.slice(f.match.end);
        if (ctl.pageId !== f.pageId) ctl.goToPage(f.pageId);
        ctl.edit((p) => rewrite(p, f, text));
        list = matches(ctl.diagram, req.query);
        // on to what follows what was written (which may match again)
        const after = list.findIndex((x) => x.id === f.id && x.kind === f.kind && x.lane === f.lane && x.match.start >= f.match.start + put.length);
        if (after >= 0) cur = after;
        else {
          const next = list.findIndex((x, i) => i >= cur && !(x.id === f.id && x.kind === f.kind && x.lane === f.lane));
          cur = next >= 0 ? next : list.length ? 0 : -1;
        }
      } else cur = (cur + 1) % list.length;
      show(list[cur]);
      return status(list);
    },
    replaceAll(req, template) {
      let total = 0;
      let next = ctl.diagram;
      for (const p of places(ctl.diagram)) {
        if (!writable(p)) continue;
        const r = replaceAllInText(req.query, p.text, template);
        if (!r.count || r.text === p.text) continue;
        total += r.count;
        next = updatePage(next, p.pageId, (page) => settleContainers(rewrite(page, p, r.text)));
      }
      // one step to undo, whatever the pages
      if (total) ctl.commit(next);
      cur = -1;
      return total;
    },
    list: (req) => matches(ctl.diagram, req.query).map((f, i) => ({ label: `${f.pageName} · ${kindName(f)}`, detail: (f.text.split('\n').find((l) => findInText(req.query, l).length) ?? f.text).slice(0, 80), go: () => { cur = i; show(f); } })),
    clear() {
      cur = -1;
    },
  };
}
