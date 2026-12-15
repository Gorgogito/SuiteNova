/**
 * El texto que Access escribe al exportar un formulario, informe o macro (`SaveAsText`): un árbol de `Begin Tipo … End` con
 * propiedades `Nombre =valor`, bloques binarios `Nombre = Begin 0x… End` y, al final de un formulario o informe, el código de
 * su módulo (`CodeBehindForm` / `CodeBehindReport`). Aquí se lee ese árbol y se convierten las macros (XML `_AXL:` de las
 * modernas y acciones sueltas de las clásicas) a las de Nova.
 */
import type { MacroDef, MacroStep } from './basic/macro';

export interface TextNode {
  /** `Form`, `Section`, `TextBox`… ; vacío en los `Begin` sin tipo, que solo agrupan. */
  type: string;
  /** Todas las propiedades en orden (una macro clásica repite `Argument`). */
  entries: [string, string][];
  children: TextNode[];
}

export interface AccessText {
  /** `Form` o `Report` (o `Macro` si el texto no tiene objeto con tipo). */
  root: TextNode;
  /** Código del módulo del formulario o informe. */
  code: string;
}

const node = (type: string): TextNode => ({ type, entries: [], children: [] });

/** `\"`, `\\` y `\ddd` (octal: `\015\012` es un salto de línea) de las cadenas de Access. */
export function unescapeAccess(s: string): string {
  return s.replace(/\\(\d{3}|.)/g, (_, c: string) => (c.length === 3 && /^\d+$/.test(c) ? String.fromCharCode(parseInt(c, 8)) : c));
}

/** El valor de una propiedad: cadena entre comillas (con las que siguen en las líneas de continuación) o palabra suelta. */
function readValue(raw: string): { quoted: boolean; text: string } {
  const v = raw.trim();
  if (v.startsWith('"')) return { quoted: true, text: v.endsWith('"') && v.length > 1 ? v.slice(1, -1) : v.slice(1) };
  return { quoted: false, text: v };
}

/** Lee el texto de un formulario, informe o macro. */
export function parseAccessText(text: string): AccessText {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const top = node('');
  const stack: TextNode[] = [top];
  let last: { n: TextNode; i: number; quoted: boolean } | null = null;
  const code: string[] = [];
  let inCode = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (inCode) {
      code.push(line);
      continue;
    }
    const t = line.trim();
    if (!t) continue;
    if (/^CodeBehind(Form|Report)$/.test(t)) {
      inCode = true;
      continue;
    }
    // continuación de una cadena larga
    if (t.startsWith('"') && last?.quoted) {
      const piece = readValue(t).text;
      const e = last.n.entries[last.i]!;
      e[1] += piece;
      continue;
    }
    let m = /^Begin\s+(\w+)\s*$/.exec(t);
    if (m) {
      const n = node(m[1]!);
      stack[stack.length - 1]!.children.push(n);
      stack.push(n);
      last = null;
      continue;
    }
    if (/^Begin$/.test(t)) {
      const n = node('');
      stack[stack.length - 1]!.children.push(n);
      stack.push(n);
      last = null;
      continue;
    }
    m = /^([\w.]+)\s*=\s*Begin\s*$/.exec(t);
    if (m) {
      // bloque binario: se salta hasta su End
      while (++i < lines.length && lines[i]!.trim() !== 'End');
      last = null;
      continue;
    }
    if (t === 'End') {
      if (stack.length > 1) stack.pop();
      last = null;
      continue;
    }
    m = /^([\w.]+)\s*=\s*(.*)$/.exec(t);
    if (m) {
      const v = readValue(m[2]!);
      const n = stack[stack.length - 1]!;
      n.entries.push([m[1]!, v.text]);
      last = { n, i: n.entries.length - 1, quoted: v.quoted };
      continue;
    }
    // una línea de la que no se sabe nada (un `Begin` extraño): se ignora
    last = null;
  }
  // los valores entre comillas guardaron el texto sin interpretar: ahora se les quitan los escapes
  const fix = (n: TextNode): void => {
    for (const e of n.entries) if (e[1].includes('\\')) e[1] = unescapeAccess(e[1]);
    n.children.forEach(fix);
  };
  fix(top);
  const root = top.children.find((c) => c.type === 'Form' || c.type === 'Report') ?? top;
  return { root, code: code.join('\r\n').replace(/\s+$/, '') };
}

/** Propiedad `name` (la última, sin distinguir mayúsculas), o undefined. */
export function prop(n: TextNode, name: string): string | undefined {
  const k = name.toLowerCase();
  for (let i = n.entries.length - 1; i >= 0; i--) if (n.entries[i]![0].toLowerCase() === k) return n.entries[i]![1];
  return undefined;
}
export const hasProp = (n: TextNode, name: string): boolean => prop(n, name) !== undefined;

// ------------------------------------------------------------------------------------------------ macros

interface XmlEl {
  tag: string;
  attrs: Record<string, string>;
  children: XmlEl[];
  text: string;
}

const decodeXml = (s: string): string => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d: string) => String.fromCharCode(Number(d))).replace(/&amp;/g, '&');

/** Un XML pequeño: elementos, atributos y texto (lo que escribe Access en las macros). */
function parseXml(src: string): XmlEl {
  const root: XmlEl = { tag: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const re = /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (m[5] !== undefined) {
      stack[stack.length - 1]!.text += decodeXml(m[5]);
    } else if (m[2]) {
      if (m[1]) {
        if (stack.length > 1) stack.pop();
      } else {
        const attrs: Record<string, string> = {};
        for (const a of (m[3] ?? '').matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) attrs[a[1]!] = decodeXml(a[2]!);
        const el: XmlEl = { tag: m[2]!.replace(/^.*:/, ''), attrs, children: [], text: '' };
        stack[stack.length - 1]!.children.push(el);
        if (!m[4]) stack.push(el);
      }
    }
  }
  return root;
}

export interface MacroImport {
  macro: MacroDef;
  /** Acciones de Access que Nova no tiene (se dejan como comentarios, con sus argumentos). */
  unsupported: string[];
}

type Args = Record<string, string>;
const pick = (a: Args, ...names: string[]): string => {
  for (const n of names) if (a[n] !== undefined && a[n] !== '') return a[n]!;
  return '';
};
const objKind = (v: string): string => {
  const s = v.toLowerCase();
  return s === 'form' || s === '2' ? 'form' : s === 'report' || s === '3' ? 'report' : s === 'query' || s === '1' ? 'query' : s === 'table' || s === '0' ? 'table' : '';
};
const msgType = (v: string): string => {
  const s = v.toLowerCase();
  return /crit|error|^1$/.test(s) ? 'error' : /warn|^[23]$/.test(s) ? 'warning' : /info|^4$/.test(s) ? 'info' : '';
};

/** Una acción de Access (nombre moderno o clásico, argumentos por nombre) como paso de Nova; null si Nova no la tiene. */
function toStep(action: string, a: Args): MacroStep | null {
  const step = (id: MacroStep['action'], args: Args): MacroStep => ({ action: id, args: Object.fromEntries(Object.entries(args).filter(([, v]) => v !== '')) });
  switch (action) {
    case 'OpenForm':
      return step('OpenForm', { form: pick(a, 'FormName'), where: pick(a, 'WhereCondition') });
    case 'OpenReport':
      return step('OpenReport', { report: pick(a, 'ReportName') });
    case 'OpenTable':
      return step('OpenTable', { table: pick(a, 'TableName') });
    case 'OpenQuery':
      return step('OpenQuery', { query: pick(a, 'QueryName') });
    case 'SelectObject':
      return step('SelectObject', { kind: objKind(pick(a, 'ObjectType')) || 'form', name: pick(a, 'ObjectName') });
    case 'RunSQL':
      return step('RunSQL', { sql: pick(a, 'SQLStatement', 'SQL') });
    case 'RunMacro':
      return step('RunMacro', { macro: pick(a, 'MacroName') });
    case 'RunCode':
      return step('RunCode', { proc: pick(a, 'FunctionName', 'Function') });
    case 'MessageBox':
    case 'MsgBox':
      return step('MessageBox', { message: pick(a, 'Message'), title: pick(a, 'Title'), type: msgType(pick(a, 'Type')) });
    case 'SetValue':
      return step('SetValue', { item: pick(a, 'Item'), expression: pick(a, 'Expression') });
    case 'GoToRecord': {
      const r = pick(a, 'Record').toLowerCase();
      const rec = /^(0|prev)/.test(r) ? 'previous' : /^(1|next)/.test(r) ? 'next' : /^(2|first)/.test(r) ? 'first' : /^(3|last)/.test(r) ? 'last' : /^(5|new)/.test(r) ? 'new' : '';
      return rec ? step('GoToRecord', { record: rec, form: pick(a, 'ObjectName') }) : null;
    }
    case 'SearchForRecord':
      return null; // lleva una condición «Where» que no se puede traducir a campo y valor
    case 'ApplyFilter':
      return step('ApplyFilter', { where: pick(a, 'WhereCondition'), form: '' });
    case 'ShowAllRecords':
      return step('ShowAllRecords', {});
    case 'Requery':
      return step('Requery', {});
    case 'SetTempVar':
      return step('SetTempVar', { name: pick(a, 'Name'), expression: pick(a, 'Expression') });
    case 'RemoveTempVar':
      return step('RemoveTempVar', { name: pick(a, 'Name') });
    case 'SetLocalVar':
      return step('SetLocalVar', { name: pick(a, 'Name'), expression: pick(a, 'Expression') });
    case 'CloseWindow':
    case 'Close':
      return step('CloseWindow', { kind: objKind(pick(a, 'ObjectType')), name: pick(a, 'ObjectName') });
    case 'StopMacro':
      return step('StopMacro', {});
    case 'StopAllMacros':
      return step('StopAllMacros', {});
    case 'RaiseError':
      return step('RaiseError', { message: pick(a, 'ErrorDescription', 'Message'), number: pick(a, 'ErrorNumber', 'Number') });
    case 'CancelEvent':
      return step('CancelEvent', {});
    case 'SetField':
      return step('SetField', { name: pick(a, 'Name'), expression: pick(a, 'Value', 'Expression') });
    case 'DeleteRecord':
      return step('DeleteRecord', { table: pick(a, 'Table'), where: pick(a, 'WhereCondition') });
    default:
      return null;
  }
}

const describeAction = (name: string, a: Args): string => `No importada: ${name}${Object.keys(a).length ? ' (' + Object.entries(a).filter(([, v]) => v !== '').map(([k, v]) => `${k}=${v}`).join(', ') + ')' : ''}`;

function statements(el: XmlEl | undefined, out: MacroStep[], unsupported: string[]): void {
  if (!el) return;
  for (const c of el.children) {
    if (c.tag === 'Comment') {
      out.push({ action: 'Comment', args: { text: c.text.trim() } });
    } else if (c.tag === 'Action') {
      const name = c.attrs.Name ?? '';
      const args: Args = {};
      for (const g of c.children) if (g.tag === 'Argument') args[g.attrs.Name ?? ''] = g.text.trim();
      const s = name === 'OnError' ? onError(args) : toStep(name, args);
      if (s) out.push(s);
      else {
        unsupported.push(name);
        out.push({ action: 'Comment', args: { text: describeAction(name, args) } });
      }
    } else if (c.tag === 'ConditionalBlock') {
      const ifEl = c.children.find((x) => x.tag === 'If');
      const step: MacroStep = { action: 'If', args: {}, condition: ifEl?.children.find((x) => x.tag === 'Condition')?.text.trim() ?? '', children: [] };
      statements(ifEl?.children.find((x) => x.tag === 'Statements'), step.children!, unsupported);
      const elseIfs = c.children.filter((x) => x.tag === 'ElseIf');
      if (elseIfs.length) {
        step.elseIfs = elseIfs.map((e) => {
          const steps: MacroStep[] = [];
          statements(e.children.find((x) => x.tag === 'Statements'), steps, unsupported);
          return { condition: e.children.find((x) => x.tag === 'Condition')?.text.trim() ?? '', steps };
        });
      }
      const elseEl = c.children.find((x) => x.tag === 'Else');
      if (elseEl) {
        step.elseSteps = [];
        statements(elseEl.children.find((x) => x.tag === 'Statements'), step.elseSteps, unsupported);
      }
      out.push(step);
    } else if (c.tag === 'Submacro') {
      const step: MacroStep = { action: 'Submacro', args: { name: c.attrs.Name ?? '' }, children: [] };
      statements(c.children.find((x) => x.tag === 'Statements'), step.children!, unsupported);
      out.push(step);
    } else if (c.tag === 'Group') {
      const step: MacroStep = { action: 'Group', args: { name: c.attrs.GroupName ?? c.attrs.Name ?? '' }, children: [] };
      statements(c.children.find((x) => x.tag === 'Statements'), step.children!, unsupported);
      out.push(step);
    }
  }
}

function onError(a: Args): MacroStep {
  const goto = pick(a, 'GoTo').toLowerCase();
  return { action: 'OnError', args: goto === 'next' ? { mode: 'next' } : goto === 'macro name' || pick(a, 'MacroName') ? { mode: 'macro', macro: pick(a, 'MacroName') } : { mode: 'fail' } };
}

/** El XML de una macro moderna (`<UserInterfaceMacro>`) como macro de Nova. */
export function macroFromXml(xml: string): MacroImport {
  const unsupported: string[] = [];
  const steps: MacroStep[] = [];
  const r = parseXml(xml);
  const top = r.children.find((c) => c.tag === 'UserInterfaceMacro' || c.tag === 'DataMacros' || c.tag === 'Macro') ?? r.children[0];
  statements(top?.children.find((c) => c.tag === 'Statements') ?? top, steps, unsupported);
  return { macro: { steps }, unsupported };
}

/** Una macro exportada con `SaveAsText`: XML moderno (`Comment ="_AXL:…"`) o acciones clásicas. */
export function macroFromText(text: string): MacroImport {
  const { root } = parseAccessText(text);
  const holders = [root, ...root.children];
  const axl = holders.flatMap((h) => h.entries).find(([k, v]) => k === 'Comment' && v.startsWith('_AXL:'));
  if (axl) return macroFromXml(axl[1].slice(5));
  // clásica: cada `Begin … End` es una acción, con sus argumentos en orden
  const unsupported: string[] = [];
  const steps: MacroStep[] = [];
  const ORDER: Record<string, string[]> = {
    OpenForm: ['FormName', 'View', 'FilterName', 'WhereCondition', 'DataMode', 'WindowMode', 'OpenArgs'],
    OpenReport: ['ReportName', 'View', 'FilterName', 'WhereCondition', 'WindowMode', 'OpenArgs'],
    OpenTable: ['TableName', 'View', 'DataMode'],
    OpenQuery: ['QueryName', 'View', 'DataMode'],
    MsgBox: ['Message', 'Beep', 'Type', 'Title'],
    RunSQL: ['SQLStatement', 'UseTransaction'],
    RunMacro: ['MacroName', 'RepeatCount', 'RepeatExpression'],
    RunCode: ['FunctionName'],
    SetValue: ['Item', 'Expression'],
    GoToRecord: ['ObjectType', 'ObjectName', 'Record', 'Offset'],
    ApplyFilter: ['FilterName', 'WhereCondition'],
    Close: ['ObjectType', 'ObjectName', 'Save'],
    SetTempVar: ['Name', 'Expression'],
    RemoveTempVar: ['Name'],
  };
  for (const n of root.children.length ? root.children : [root]) {
    const action = prop(n, 'Action');
    if (!action) {
      const c = prop(n, 'Comment');
      if (c) steps.push({ action: 'Comment', args: { text: c } });
      continue;
    }
    const names = ORDER[action] ?? [];
    const args: Args = {};
    n.entries.filter(([k]) => k === 'Argument').forEach(([, v], i) => {
      args[names[i] ?? `Argumento${i + 1}`] = v;
    });
    const s = toStep(action, args);
    if (s) {
      const cond = prop(n, 'Condition');
      if (cond) s.condition = cond;
      steps.push(s);
    } else {
      unsupported.push(action);
      steps.push({ action: 'Comment', args: { text: describeAction(action, args) } });
    }
  }
  return { macro: { steps }, unsupported };
}
