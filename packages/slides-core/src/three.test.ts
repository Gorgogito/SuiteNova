import { describe, expect, it } from 'vitest';
import { bevelOf, cameraOf, cameraTransform } from './three';

describe('3D que se dibuja', () => {
  it('cámara predefinida, giro propio del archivo y perspectiva', () => {
    expect(cameraOf('<a:scene3d><a:camera prst="orthographicFront"/></a:scene3d>')).toBeUndefined();
    expect(cameraOf('<a:scene3d><a:camera prst="isometricTopUp"/></a:scene3d>')).toEqual({ lat: 324.6, lon: 314.7, rev: 60.2 });
    // lo que PowerPoint escribe al poner giro X 30, Y 20, Z 10
    const own = cameraOf('<a:camera prst="orthographicFront"><a:rot lat="1200000" lon="19800000" rev="21000000"/></a:camera>')!;
    expect(own).toEqual({ lat: 20, lon: 330, rev: 350 });
    expect(cameraTransform(own, 100, 50)).toBe('rotateZ(10deg) rotateX(340deg) rotateY(30deg)');
    expect(cameraTransform(cameraOf('<a:camera prst="perspectiveLeft"/>')!, 140, 100)).toMatch(/^perspective\(507px\) /);
  });

  it('bisel', () => {
    expect(bevelOf('<a:sp3d><a:bevelT w="101600" h="101600"/></a:sp3d>')).toBe(8);
    expect(bevelOf('<a:sp3d><a:bevelT/></a:sp3d>')).toBe(6);
    expect(bevelOf('<a:sp3d/>')).toBeUndefined();
  });
});
