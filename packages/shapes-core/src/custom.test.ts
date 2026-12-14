import { describe, expect, it } from 'vitest';
import { customPaths } from './custom';

describe('geometría libre', () => {
  it('una ruta sin tamaño propio viene en EMU (los conectores de SmartArt)', () => {
    const [path] = customPaths([{ w: 0, h: 0, cmds: [['M', 0, 0], ['L', 127000, 254000]] }], 10, 20);
    expect(path!.d).toBe('M0 0L10 20');
  });
  it('con tamaño propio, se escala a la forma', () => {
    const [path] = customPaths([{ w: 100, h: 100, cmds: [['M', 0, 0], ['L', 100, 50]] }], 10, 20);
    expect(path!.d).toBe('M0 0L10 10');
  });
});
