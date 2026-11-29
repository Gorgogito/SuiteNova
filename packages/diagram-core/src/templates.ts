import { laneBoxes, settleContainers } from './container';
import { newDiagram, newPage, type Connector, type Diagram, type Page, type Shape } from './model';
import { addConnector, addShape, newConnector } from './ops';
import { PLAN_METRE } from './stencils';

/*
 * Drawings to start from. They are made of our own shapes with sample texts, which `say` can give in another language.
 */

export interface Template {
  id: string;
  name: string;
  description: string;
  /** The categories of shapes shown open. */
  stencils: string[];
  build(say?: (text: string) => string): Diagram;
}

type Say = (text: string) => string;

const A4 = { width: 1123, height: 794 };

/** A page being drawn: shapes are placed by their centre and joined by name. */
function sketch(name: string, setup: Partial<Page> = {}) {
  let page: Page = { ...newPage(name), ...A4, ...setup, grid: 0 };
  const made = new Map<string, string>();
  const s = {
    put(key: string, stencil: string, x: number, y: number, text = '', over: Partial<Shape> = {}) {
      const r = addShape(page, stencil, x, y, { text, ...over });
      page = r.page;
      made.set(key, r.shape.id);
      return r.shape;
    },
    link(from: string, to: string, over: Partial<Connector> = {}, a: number | 'auto' = 'auto', b: number | 'auto' = 'auto') {
      page = addConnector(page, newConnector({ shape: made.get(from)!, port: a }, { shape: made.get(to)!, port: b }, over));
    },
    change(fn: (p: Page) => Page) {
      page = fn(page);
    },
    get page() {
      return page;
    },
    done(grid = 8): Page {
      return { ...settleContainers(page), grid };
    },
  };
  return s;
}

const drawing = (name: string, ...pages: Page[]): Diagram => ({ ...newDiagram(name), pages });
const plainLine: Partial<Connector> = { endArrow: 'none' };
const bold = (size: number): Partial<Shape> => ({ font: { family: 'Segoe UI', size, color: '#1b1b1b', bold: true, italic: false, underline: false, align: 'center', valign: 'middle' } });

// ------------------------------------------------------------ each template

function flow(say: Say): Diagram {
  const s = sketch(say('Página 1'), { width: 794, height: 1123 });
  s.put('start', 'terminator', 330, 90, say('Inicio'));
  s.put('take', 'process', 330, 210, say('Recibir el pedido'), { w: 160 });
  s.put('stock', 'decision', 330, 350, say('¿Hay existencias?'), { w: 180, h: 100 });
  s.put('send', 'process', 330, 500, say('Preparar el envío'), { w: 160 });
  s.put('bill', 'document', 330, 630, say('Factura'), { w: 140 });
  s.put('end', 'terminator', 330, 760, say('Fin'));
  s.put('ask', 'process', 600, 350, say('Pedir al proveedor'), { w: 160 });
  s.link('start', 'take', {}, 2, 0);
  s.link('take', 'stock', {}, 2, 0);
  s.link('stock', 'send', { text: say('Sí') }, 2, 0);
  s.link('stock', 'ask', { text: say('No') }, 1, 3);
  s.link('ask', 'take', {}, 0, 1);
  s.link('send', 'bill', {}, 2, 0);
  s.link('bill', 'end', {}, 2, 0);
  return drawing(say('Diagrama de flujo'), s.done());
}

function crossFunctional(say: Say): Diagram {
  const s = sketch(say('Página 1'));
  const pool = s.put('pool', 'pool', 561, 397, say('Atención de un pedido'), { w: 1040, h: 540 });
  const lanes = pool.container!.lanes!.map((l, i) => ({ ...l, title: say(['Cliente', 'Ventas', 'Almacén'][i]!), size: 180 }));
  s.change((p) => ({ ...p, shapes: p.shapes.map((x) => (x.id === pool.id ? { ...x, container: { ...x.container!, lanes } } : x)) }));
  const rows = laneBoxes(s.page.shapes.find((x) => x.id === pool.id)!).map((b) => b.rect.y + b.rect.h / 2);
  const [client, sales, store] = rows as [number, number, number];
  s.put('order', 'terminator', 170, client, say('Hace un pedido'), { w: 140 });
  s.put('note', 'process', 340, sales, say('Registrar el pedido'), { w: 130 });
  s.put('credit', 'decision', 560, sales, say('¿Crédito aprobado?'), { w: 150, h: 96 });
  s.put('pack', 'process', 750, store, say('Preparar y enviar'), { w: 130 });
  s.put('get', 'terminator', 940, client, say('Recibe el pedido'), { w: 150 });
  s.put('no', 'document', 750, client, say('Aviso de rechazo'), { w: 130 });
  s.link('order', 'note', {}, 1, 0);
  s.link('note', 'credit', {}, 1, 3);
  s.link('credit', 'pack', { text: say('Sí') }, 2, 3);
  s.link('credit', 'no', { text: say('No') }, 1, 2);
  s.link('pack', 'get', {}, 1, 2);
  return drawing(say('Funciones cruzadas'), s.done());
}

function orgChart(say: Say): Diagram {
  // the lines that leave one box go together, as a trunk that branches
  const s = sketch(say('Página 1'), { spread: 0, jumps: false });
  s.put('title', 'text', 561, 50, say('Organigrama'), { w: 400, h: 40, ...bold(22) });
  s.put('boss', 'orgExecutive', 561, 135, say('Nombre\nDirección general'));
  s.put('help', 'orgAssistant', 820, 215, say('Nombre\nAsistente de dirección'), { w: 180 });
  s.link('boss', 'help', { ...plainLine, bends: [{ x: 561, y: 215 }] }, 2, 3);
  const areas = [say('Comercial'), say('Operaciones'), say('Administración')];
  areas.forEach((area, i) => {
    const x = 221 + i * 340;
    s.put(`m${i}`, 'orgManager', x, 305, `${say('Nombre')}\n${say('Jefatura')} · ${area}`, { w: 200 });
    s.link('boss', `m${i}`, { ...plainLine, bends: i === 1 ? undefined : [{ x: 561, y: 252 }, { x, y: 252 }] }, 2, 0);
    for (let k = 0; k < 2; k++) {
      const y = 405 + k * 90;
      s.put(`p${i}${k}`, i === 2 && k === 1 ? 'orgVacancy' : 'orgPosition', x + 25, y, i === 2 && k === 1 ? say('Puesto vacante') : `${say('Nombre')}\n${say('Puesto')}`);
      // down a spine at the left of the group
      s.link(`m${i}`, `p${i}${k}`, { ...plainLine, bends: [{ x: x - 118, y: 305 }, { x: x - 118, y }] }, 3, 3);
    }
  });
  return drawing(say('Organigrama'), s.done());
}

function bpmn(say: Say): Diagram {
  const s = sketch(say('Página 1'));
  s.put('start', 'bpmnStart', 110, 300, say('Solicitud recibida'));
  s.put('check', 'bpmnUserTask', 270, 300, say('Revisar la solicitud'), { w: 150 });
  s.put('ok', 'bpmnXor', 450, 300, say('¿Aprobada?'));
  s.put('do', 'bpmnTask', 620, 190, say('Tramitar'));
  s.put('tell', 'bpmnMessage', 800, 190, say('Avisar'));
  s.put('done', 'bpmnEnd', 940, 190, say('Atendida'));
  s.put('refuse', 'bpmnTask', 620, 420, say('Comunicar el rechazo'));
  s.put('refused', 'bpmnEnd', 800, 420, say('Rechazada'));
  s.put('log', 'bpmnDataStore', 270, 470, say('Registro de solicitudes'));
  s.put('remark', 'bpmnAnnotation', 450, 150, say('El plazo es de tres días'), { w: 160, h: 54 });
  s.link('start', 'check', {}, 1, 3);
  s.link('check', 'ok', {}, 1, 3);
  s.link('ok', 'do', { text: say('Sí') }, 0, 3);
  s.link('ok', 'refuse', { text: say('No') }, 2, 3);
  s.link('do', 'tell', {}, 1, 3);
  s.link('tell', 'done', {}, 1, 3);
  s.link('refuse', 'refused', {}, 1, 3);
  s.link('check', 'log', { dash: 'dash', endArrow: 'open' }, 2, 0);
  return drawing(say('Proceso BPMN'), s.done());
}

function network(say: Say): Diagram {
  const s = sketch(say('Página 1'), { spread: 0, jumps: false });
  s.put('title', 'text', 561, 50, say('Red de la oficina'), { w: 400, h: 40, ...bold(22) });
  s.put('net', 'netCloud', 130, 200, say('Internet'));
  s.put('wall', 'netFirewall', 320, 200, say('Cortafuegos'));
  s.put('router', 'netRouter', 480, 200, say('Enrutador'));
  s.put('switch', 'netSwitch', 660, 200);
  s.put('switchName', 'text', 660, 155, say('Conmutador'), { w: 120, h: 26 });
  s.put('web', 'netServer', 860, 140, say('Servidor'));
  s.put('data', 'netDatabase', 990, 140, say('Base de datos'));
  s.put('wifi', 'netAccessPoint', 880, 340, say('Wi-Fi'));
  s.put('laptop', 'netLaptop', 880, 500, say('Portátil'));
  s.put('mobile', 'netMobile', 1020, 500, say('Teléfono móvil'));
  const wire: Partial<Connector> = { ...plainLine, routing: 'straight' };
  s.link('net', 'wall', wire, 1, 3);
  s.link('wall', 'router', wire, 1, 3);
  s.link('router', 'switch', wire, 1, 3);
  s.link('switch', 'web', wire);
  s.link('web', 'data', wire, 1, 3);
  s.link('switch', 'wifi', wire, 2, 3);
  for (const k of ['laptop', 'mobile']) s.link('wifi', k, { ...wire, dash: 'dash' }, 2, 0);
  ['pc1', 'pc2', 'pc3'].forEach((k, i) => {
    s.put(k, 'netPc', 330 + i * 160, 500, `PC ${i + 1}`);
    s.link('switch', k, { ...plainLine, bends: [{ x: 660, y: 420 }, { x: 330 + i * 160, y: 420 }] }, 2, 0);
  });
  s.put('printer', 'netPrinter', 170, 500, say('Impresora'));
  s.link('switch', 'printer', { ...plainLine, bends: [{ x: 660, y: 420 }, { x: 170, y: 420 }] }, 2, 0);
  return drawing(say('Red'), s.done());
}

function timeline(say: Say): Diagram {
  const s = sketch(say('Página 1'));
  s.put('title', 'text', 561, 90, say('Hitos del proyecto'), { w: 500, h: 40, ...bold(22) });
  s.put('bar', 'timelineBar', 561, 400, '', { w: 960, h: 28 });
  const phases = [say('Análisis'), say('Diseño'), say('Construcción'), say('Puesta en marcha')];
  phases.forEach((name, i) => s.put(`f${i}`, 'timelinePhase', 201 + i * 240, 455, name, { w: 240 }));
  const marks: [number, string][] = [
    [81, `${say('Inicio')}\n15/01`],
    [321, `${say('Diseño aprobado')}\n03/03`],
    [681, `${say('Primera versión')}\n20/06`],
    [1041, `${say('Entrega')}\n30/09`],
  ];
  marks.forEach(([x, text], i) => s.put(`m${i}`, 'milestone', x, 400, text));
  s.put('talk', 'timelineEvent', 501, 280, say('Revisión con el cliente'), { w: 160 });
  s.put('test', 'timelineInterval', 741, 540, say('Pruebas'), { w: 360 });
  return drawing(say('Línea del tiempo'), s.done());
}

function floorPlan(say: Say): Diagram {
  const s = sketch(say('Página 1'), { units: 'm', scale: 50 });
  const m = PLAN_METRE;
  // the flat starts here; everything is given in metres from its corner
  const left = 183;
  const top = 160;
  /** A thing of the plan by its corner and size in metres. */
  const at = (key: string, stencil: string, x: number, y: number, w: number, h: number, text = '', over: Partial<Shape> = {}) =>
    s.put(key, stencil, left + (x + w / 2) * m, top + (y + h / 2) * m, text, { w: w * m, h: h * m, ...over });
  const named: Partial<Shape> = { font: { family: 'Segoe UI', size: 13, color: '#1b1b1b', bold: false, italic: false, underline: false, align: 'center', valign: 'middle' } };
  s.put('title', 'text', left + 5 * m, top - 0.8 * m, say('Plano del piso · 10 m × 6,5 m'), { w: 420, h: 36, ...bold(18) });
  // each name sits where no furniture covers it
  const rooms: [string, number, number, number, number, Partial<Shape['font']>][] = [
    [say('Salón'), 0, 0, 5, 4, {}],
    [say('Cocina'), 5, 0, 3, 4, { valign: 'top' }],
    [say('Baño'), 8, 0, 2, 2.5, {}],
    [say('Estudio'), 8, 2.5, 2, 4, {}],
    [say('Dormitorio principal'), 0, 4, 4.4, 2.5, { align: 'right' }],
    [say('Dormitorio'), 4.4, 4, 3.6, 2.5, { align: 'left' }],
  ];
  rooms.forEach(([name, x, y, w, h, font], i) => at(`room${i}`, 'planRoom', x, y, w, h, name, { font: { ...named.font!, ...font } }));
  // a door stands with its opening on the wall: turned half round it swings downwards
  const door = (key: string, x: number, wall: number, down: boolean) => at(key, 'planDoor', x, down ? wall - 0.05 : wall - 0.85, 0.9, 0.9, '', down ? { rot: 180 } : {});
  door('in', 0.6, 0, true);
  door('d1', 3.1, 4, true);
  door('d2', 4.8, 4, true);
  const window = (key: string, x: number, y: number, w: number) => at(key, 'planWindow', x, y - 0.075, w, 0.15);
  window('w1', 2.4, 0, 1.6);
  window('w2', 5.8, 0, 1.4);
  window('w3', 1.4, 6.5, 1.6);
  window('w4', 5.4, 6.5, 1.6);
  at('sofa', 'planSofa', 0.25, 2.85, 2, 0.9);
  at('round', 'planRoundTable', 3.5, 1.9, 1, 1);
  at('plant', 'planPlant', 4.35, 0.2, 0.5, 0.5);
  at('counter', 'planCabinet', 5.15, 0.25, 0.6, 0.5);
  at('stove', 'planStove', 7.25, 0.25, 0.6, 0.6);
  at('table', 'planTable', 5.7, 2.2, 1.6, 0.9);
  at('chair1', 'planChair', 6.25, 1.65, 0.5, 0.5);
  at('chair2', 'planChair', 6.25, 3.15, 0.5, 0.5, '', { rot: 180 });
  at('toilet', 'planToilet', 8.2, 0.2, 0.4, 0.7);
  at('sink', 'planSink', 9.2, 0.2, 0.6, 0.45);
  at('bath', 'planBathtub', 8.2, 1.55, 1.7, 0.75);
  at('bed1', 'planBed', 0.2, 4.35, 1.5, 2);
  at('bed2', 'planBed', 6.3, 4.35, 1.5, 2);
  at('closet1', 'planCabinet', 2.4, 5.9, 1.6, 0.5);
  at('desk', 'planDesk', 8.3, 5.6, 1.4, 0.7);
  at('seat', 'planChair', 8.75, 5.05, 0.5, 0.5);
  return drawing(say('Plano sencillo'), s.done());
}

export const TEMPLATES: Template[] = [
  { id: 'blank', name: 'Diagrama en blanco', description: 'Una página vacía.', stencils: ['basic', 'flow'], build: (say = (x) => x) => drawing(say('Diagrama'), newPage(say('Página 1'))) },
  { id: 'flow', name: 'Diagrama de flujo', description: 'Los pasos de un proceso y sus decisiones.', stencils: ['flow', 'basic'], build: (say = (x) => x) => flow(say) },
  { id: 'cross', name: 'Funciones cruzadas', description: 'Un proceso repartido en carriles, uno por responsable.', stencils: ['flow', 'extra'], build: (say = (x) => x) => crossFunctional(say) },
  { id: 'org', name: 'Organigrama', description: 'Dirección, jefaturas y puestos.', stencils: ['org'], build: (say = (x) => x) => orgChart(say) },
  { id: 'bpmn', name: 'Proceso BPMN', description: 'Eventos, tareas y compuertas en notación BPMN.', stencils: ['bpmn'], build: (say = (x) => x) => bpmn(say) },
  { id: 'network', name: 'Red', description: 'Equipos de una red y cómo se conectan.', stencils: ['network'], build: (say = (x) => x) => network(say) },
  { id: 'timeline', name: 'Línea del tiempo', description: 'Fases, hitos y fechas a lo largo de una línea.', stencils: ['timeline'], build: (say = (x) => x) => timeline(say) },
  { id: 'plan', name: 'Plano sencillo', description: 'Un piso a escala 1:50 con paredes, puertas y muebles.', stencils: ['plan'], build: (say = (x) => x) => floorPlan(say) },
];

export const templateOf = (id: string): Template | undefined => TEMPLATES.find((t) => t.id === id);
