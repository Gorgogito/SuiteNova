import { boundsOf, rectsIntersect } from './geometry';
import { isGlued, type Connector, type Diagram, type Page, type Shape } from './model';
import { stencilOf } from './stencils';

/*
 * Checking a drawing, as Visio does with its rules for flowcharts, BPMN and cross-functional diagrams. Each rule looks
 * only at the kinds of shapes it speaks of, so a drawing of anything else has nothing to say.
 */

export type RuleSet = 'general' | 'flow' | 'bpmn' | 'cross';

export interface Rule {
  id: string;
  set: RuleSet;
  severity: 'error' | 'warning';
  /** What is wrong, said of the thing it is found on. */
  message: string;
}

export const RULES: Rule[] = [
  { id: 'loose', set: 'general', severity: 'error', message: 'Un extremo del conector no está unido a ninguna forma.' },
  { id: 'alone', set: 'general', severity: 'warning', message: 'La forma no está unida a ninguna otra.' },
  { id: 'double', set: 'general', severity: 'warning', message: 'Hay otro conector que une las mismas formas en el mismo sentido.' },
  { id: 'flow-decision', set: 'flow', severity: 'error', message: 'Una decisión necesita al menos dos salidas.' },
  { id: 'flow-label', set: 'flow', severity: 'warning', message: 'La salida de una decisión no tiene rótulo.' },
  { id: 'flow-same', set: 'flow', severity: 'warning', message: 'Dos salidas de la decisión tienen el mismo rótulo.' },
  { id: 'flow-in', set: 'flow', severity: 'warning', message: 'A este paso no llega ningún conector y no es un inicio.' },
  { id: 'flow-out', set: 'flow', severity: 'warning', message: 'De este paso no sale ningún conector y no es un fin.' },
  { id: 'flow-end', set: 'flow', severity: 'warning', message: 'Una forma de inicio o fin tiene a la vez entradas y salidas.' },
  { id: 'flow-text', set: 'flow', severity: 'warning', message: 'La forma no tiene texto.' },
  { id: 'bpmn-start', set: 'bpmn', severity: 'error', message: 'A un evento de inicio no puede llegar un flujo de secuencia.' },
  { id: 'bpmn-end', set: 'bpmn', severity: 'error', message: 'De un evento de fin no puede salir un flujo de secuencia.' },
  { id: 'bpmn-activity', set: 'bpmn', severity: 'warning', message: 'La actividad necesita un flujo de entrada y otro de salida.' },
  { id: 'bpmn-event', set: 'bpmn', severity: 'warning', message: 'El evento intermedio necesita un flujo de entrada y otro de salida.' },
  { id: 'bpmn-gateway', set: 'bpmn', severity: 'warning', message: 'La compuerta no separa ni une caminos.' },
  { id: 'bpmn-nostart', set: 'bpmn', severity: 'warning', message: 'El proceso no tiene ningún evento de inicio.' },
  { id: 'bpmn-noend', set: 'bpmn', severity: 'warning', message: 'El proceso no tiene ningún evento de fin.' },
  { id: 'cross-lane', set: 'cross', severity: 'warning', message: 'La forma no está en ningún carril.' },
];

const RULE = new Map(RULES.map((r) => [r.id, r]));

export interface Issue {
  /** The same from one check to the next while the thing is wrong in the same way. */
  id: string;
  rule: string;
  severity: 'error' | 'warning';
  message: string;
  page: string;
  shape?: string;
  connector?: string;
}

const BPMN_ACTIVITY = new Set(['bpmnTask', 'bpmnSubprocess', 'bpmnUserTask']);
const BPMN_START = new Set(['bpmnStart']);
const BPMN_END = new Set(['bpmnEnd']);
const BPMN_MIDDLE = new Set(['bpmnIntermediate', 'bpmnTimer', 'bpmnMessage']);
const BPMN_GATEWAY = new Set(['bpmnXor', 'bpmnAnd', 'bpmnOr', 'bpmnEventGateway', 'bpmnComplex']);
/** Not steps of a process: what is joined to them says nothing about the order. */
const BPMN_ASIDE = new Set(['bpmnData', 'bpmnDataStore', 'bpmnAnnotation', 'bpmnLane']);
/** Flowchart steps, which are expected to have a way in and a way out. */
const FLOW_STEP = new Set(['process', 'decision', 'data', 'predefined', 'manualInput', 'preparation', 'delay', 'manualOp', 'sortStep', 'extract', 'merge', 'summing', 'or', 'display', 'card']);
/** Documents and stores often end a branch, and are often only joined from one side. */
const FLOW_STORE = new Set(['document', 'database', 'storedData', 'internalStorage']);
const FLOW_JUMP = new Set(['offPage', 'flowConnector']);

const isFlow = (s: Shape) => stencilOf(s.stencil).category === 'flow';
const isBpmn = (s: Shape) => stencilOf(s.stencil).category === 'bpmn' && s.stencil !== 'bpmnLane';

export function checkPage(page: Page): Issue[] {
  const out: Issue[] = [];
  const add = (rule: string, what: { shape?: string; connector?: string } = {}) => {
    const r = RULE.get(rule)!;
    out.push({ id: `${rule}:${what.shape ?? what.connector ?? ''}`, rule, severity: r.severity, message: r.message, page: page.id, ...what });
  };
  const shapes = page.shapes.filter((s) => !s.container && !s.deco);
  const byId = new Map(page.shapes.map((s) => [s.id, s]));
  const into = new Map<string, Connector[]>();
  const from = new Map<string, Connector[]>();
  const touched = new Set<string>();
  const pairs = new Set<string>();
  // a diagram that is only lines (or has none) is not a set of relations to check
  const joined = page.connectors.some((c) => isGlued(c.from) || isGlued(c.to));
  for (const c of page.connectors) {
    if (joined && (!isGlued(c.from) || !isGlued(c.to))) add('loose', { connector: c.id });
    for (const end of [c.from, c.to]) if (isGlued(end)) touched.add(end.shape);
    if (!isGlued(c.from) || !isGlued(c.to)) continue;
    const a = byId.get(c.from.shape);
    const b = byId.get(c.to.shape);
    if (!a || !b) continue;
    const pair = `${a.id}>${b.id}>${c.text}`;
    if (pairs.has(pair)) add('double', { connector: c.id });
    pairs.add(pair);
    // a line to a note, to data, or dashed (messages and associations) is not the flow of the process
    if (BPMN_ASIDE.has(a.stencil) || BPMN_ASIDE.has(b.stencil) || a.stencil === 'umlNote' || b.stencil === 'umlNote') continue;
    if (c.dash !== 'solid' && (isBpmn(a) || isBpmn(b))) continue;
    // a line with the arrow at its start runs the other way
    const back = c.startArrow !== 'none' && c.endArrow === 'none';
    const [s, t] = back ? [b, a] : [a, b];
    from.set(s.id, [...(from.get(s.id) ?? []), c]);
    into.set(t.id, [...(into.get(t.id) ?? []), c]);
  }
  const ins = (s: Shape) => into.get(s.id)?.length ?? 0;
  const outs = (s: Shape) => from.get(s.id)?.length ?? 0;
  const flow = shapes.filter(isFlow);
  const bpmn = shapes.filter(isBpmn);
  const pools = page.shapes.filter((s) => s.container?.kind === 'pool');

  if (joined) {
    for (const s of [...flow, ...bpmn]) if (!touched.has(s.id) && !BPMN_ASIDE.has(s.stencil)) add('alone', { shape: s.id });
    for (const s of flow) {
      if (!touched.has(s.id)) continue;
      if (s.stencil === 'decision') {
        const lines = from.get(s.id) ?? [];
        if (lines.length < 2) add('flow-decision', { shape: s.id });
        const labels = new Set<string>();
        for (const c of lines) {
          const label = c.text.trim().toLowerCase();
          if (!label) add('flow-label', { connector: c.id });
          else if (labels.has(label)) add('flow-same', { connector: c.id });
          labels.add(label);
        }
      }
      if (s.stencil === 'terminator') {
        if (ins(s) && outs(s)) add('flow-end', { shape: s.id });
      } else if (FLOW_STEP.has(s.stencil) && !FLOW_JUMP.has(s.stencil)) {
        if (!ins(s)) add('flow-in', { shape: s.id });
        // a step whose only way on is to a document still goes on
        if (!outs(s)) add('flow-out', { shape: s.id });
      }
      if (!s.text.trim() && (FLOW_STEP.has(s.stencil) || FLOW_STORE.has(s.stencil) || s.stencil === 'terminator') && !['merge', 'summing', 'or'].includes(s.stencil)) add('flow-text', { shape: s.id });
    }
    const steps = bpmn.filter((s) => !BPMN_ASIDE.has(s.stencil));
    for (const s of steps) {
      if (!touched.has(s.id)) continue;
      if (BPMN_START.has(s.stencil) && ins(s)) add('bpmn-start', { shape: s.id });
      if (BPMN_END.has(s.stencil) && outs(s)) add('bpmn-end', { shape: s.id });
      if (BPMN_ACTIVITY.has(s.stencil) && (!ins(s) || !outs(s))) add('bpmn-activity', { shape: s.id });
      if (BPMN_MIDDLE.has(s.stencil) && (!ins(s) || !outs(s))) add('bpmn-event', { shape: s.id });
      if (BPMN_GATEWAY.has(s.stencil) && (!ins(s) || !outs(s) || (ins(s) < 2 && outs(s) < 2))) add('bpmn-gateway', { shape: s.id });
    }
    if (steps.some((s) => BPMN_ACTIVITY.has(s.stencil) || BPMN_GATEWAY.has(s.stencil))) {
      if (!steps.some((s) => BPMN_START.has(s.stencil) || s.stencil === 'bpmnTimer' || (s.stencil === 'bpmnMessage' && !ins(s)))) add('bpmn-nostart');
      if (!steps.some((s) => BPMN_END.has(s.stencil))) add('bpmn-noend');
    }
  }
  if (pools.length) {
    // notes and titles may stand outside the lanes
    for (const s of [...flow, ...bpmn]) if (!BPMN_ASIDE.has(s.stencil) && !(s.lane && pools.some((p) => p.id === s.parent))) add('cross-lane', { shape: s.id });
    // a pool only speaks of the shapes of its own drawing
    return out.filter((i) => i.rule !== 'cross-lane' || pools.some((p) => rectsIntersect(boundsOf(p), boundsOf(byId.get(i.shape!)!))) || touchesPool(page, i.shape!, pools));
  }
  return out;
}

/** True when a shape outside the pools is joined to one inside. */
function touchesPool(page: Page, id: string, pools: Shape[]): boolean {
  const inside = new Set(page.shapes.filter((s) => s.parent && pools.some((p) => p.id === s.parent)).map((s) => s.id));
  return page.connectors.some((c) => isGlued(c.from) && isGlued(c.to) && ((c.from.shape === id && inside.has(c.to.shape)) || (c.to.shape === id && inside.has(c.from.shape))));
}

/** True when the user asked to leave this one, or all of its rule, aside on its page. */
export const isIgnored = (page: Pick<Page, 'ignored'>, issue: Pick<Issue, 'id' | 'rule'>): boolean => !!page.ignored?.some((x) => x === issue.id || x === `${issue.rule}:*`);

/** All the issues of the pages that print, ignored ones included. */
export function checkDiagram(d: Diagram): Issue[] {
  return d.pages.filter((p) => !p.isBackground).flatMap(checkPage);
}
