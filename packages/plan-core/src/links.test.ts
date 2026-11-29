import { afterEach, describe, expect, it } from 'vitest';
import { dayOf, formatPredecessors, newProject, newTask, parsePredecessors, setLinkLanguage, setPredecessors, timeOf, type Project } from './index';

function project(n: number): Project {
  const p = newProject('Prueba', timeOf(dayOf(2025, 3, 3), 480));
  p.tasks = Array.from({ length: n }, (_, i) => newTask(`T${i + 1}`));
  return p;
}
const types = (text: string, p = project(3)) => parsePredecessors(text, p, 2).links.map((l) => l.type);

describe('predecessors as text', () => {
  afterEach(() => setLinkLanguage(() => 'en'));

  it('understands the Spanish and the English letters, whatever the language of the program', () => {
    for (const language of ['es', 'en'] as const) {
      setLinkLanguage(() => language);
      // fin-comienzo, comienzo-comienzo, fin-fin and comienzo-fin
      expect(['1FC', '1CC', '1FF', '1CF'].flatMap((s) => types(s))).toEqual(['FS', 'SS', 'FF', 'SF']);
      expect(['1FS', '1SS', '1FF', '1SF'].flatMap((s) => types(s))).toEqual(['FS', 'SS', 'FF', 'SF']);
      expect(types('1fc;2cf')).toEqual(['FS', 'SF']);
      expect(parsePredecessors('1XX', project(3), 2).error).toMatch(/Tipo de vínculo desconocido/);
    }
  });

  it('writes them in the language of the program and reads its own text back', () => {
    const p = project(5);
    p.tasks[4]!.links = parsePredecessors('1FS+2d;2SS-4h;3FF+3ed;4SF+50%', p, 4).links;
    setLinkLanguage(() => 'es');
    const es = formatPredecessors(p, p.tasks[4]!);
    expect(es).toBe('1FC+2d;2CC-4h;3FF+3ed;4CF+50%');
    expect(parsePredecessors(es, p, 4).links).toEqual(p.tasks[4]!.links);
    setLinkLanguage(() => 'en');
    expect(formatPredecessors(p, p.tasks[4]!)).toBe('1FS+2d;2SS-4h;3FF+3ed;4SF+50%');
    // a plain finish-to-start link is only the row number
    p.tasks[4]!.links = parsePredecessors('2FC', p, 4).links;
    expect(formatPredecessors(p, p.tasks[4]!)).toBe('2');
  });

  it('keeps a lag in percent when the predecessors of a task are replaced', () => {
    const p = project(3);
    const r = setPredecessors(p, 2, '1FC+50%;2CC-25%');
    expect(r.error).toBeUndefined();
    expect(r.project.tasks[2]!.links.map((l) => [l.type, l.lag, l.percent])).toEqual([['FS', 50, true], ['SS', -25, true]]);
    expect(formatPredecessors(r.project, r.project.tasks[2]!)).toBe('1FS+50%;2SS-25%');
    expect(p.tasks[2]!.links).toEqual([]);
  });

  it('refuses a cycle without touching the project, and counts a row written twice once', () => {
    let p = project(3);
    p = setPredecessors(p, 1, '1').project;
    const cycle = setPredecessors(p, 0, '3;2');
    expect(cycle.error).toMatch(/circular/);
    expect(cycle.project).toBe(p);
    const twice = setPredecessors(p, 2, '1;1CC+1d');
    expect(twice.project.tasks[2]!.links.map((l) => l.type)).toEqual(['FS']);
  });
});
