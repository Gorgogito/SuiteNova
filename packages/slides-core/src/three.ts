/*
 * Lo poco de formato 3D que se dibuja: el giro de la cámara y el bisel. El resto (luces, material, extrusión, contorno) se conserva en el
 * archivo sin dibujarse.
 */

/** Ángulos [lat, lon, rev, campo de visión] de las cámaras de Office que giran, medidos en PowerPoint. */
const PRESETS: Record<string, [number, number, number, number?]> = {
  isometricTopUp: [324.6, 314.7, 60.2],
  isometricTopDown: [324.6, 45.3, 299.8],
  isometricBottomUp: [35.4, 45.3, 60.2],
  isometricBottomDown: [35.4, 314.7, 299.8],
  isometricLeftUp: [325, 45, 0],
  isometricLeftDown: [35, 45, 0],
  isometricRightUp: [35, 315, 0],
  isometricRightDown: [325, 315, 0],
  isometricOffAxis1Left: [18, 64, 0],
  isometricOffAxis1Right: [18, 334, 0],
  isometricOffAxis1Top: [301.3, 306.5, 57.6],
  isometricOffAxis2Left: [18, 26, 0],
  isometricOffAxis2Right: [18, 296, 0],
  isometricOffAxis2Top: [301.3, 53.5, 302.4],
  isometricOffAxis3Left: [342, 64, 0],
  isometricOffAxis3Right: [342, 334, 0],
  isometricOffAxis3Bottom: [58.7, 306.5, 302.4],
  isometricOffAxis4Left: [342, 26, 0],
  isometricOffAxis4Right: [342, 296, 0],
  isometricOffAxis4Bottom: [58.7, 53.5, 57.6],
  perspectiveLeft: [0, 20, 0],
  perspectiveRight: [0, 340, 0],
  perspectiveAbove: [340, 0, 0],
  perspectiveBelow: [20, 0, 0],
  perspectiveAboveLeftFacing: [39.3, 14.3, 341.1],
  perspectiveAboveRightFacing: [39.3, 345.7, 18.9],
  perspectiveContrastingLeftFacing: [10.4, 43.9, 356.4],
  perspectiveContrastingRightFacing: [10.4, 316.1, 3.6],
  perspectiveHeroicLeftFacing: [349, 14.3, 2.6],
  perspectiveHeroicRightFacing: [349, 345.7, 357.4],
  perspectiveHeroicExtremeLeftFacing: [8.1, 34.5, 357.1, 80],
  perspectiveHeroicExtremeRightFacing: [8.1, 325.5, 2.9, 80],
  perspectiveRelaxed: [309.6, 0, 0],
  perspectiveRelaxedModerately: [324.8, 0, 0],
};

export interface Camera3d {
  lat: number;
  lon: number;
  rev: number;
  /** Campo de visión en grados si la cámara tiene perspectiva. */
  fov?: number;
}

const attr = (tag: string, name: string): string | undefined => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/** El giro que pide `a:scene3d`, si lo hay. */
export function cameraOf(xml3d: string | undefined): Camera3d | undefined {
  const camera = xml3d && /<a:camera\b[^>]*?(\/>|>[\s\S]*?<\/a:camera>)/.exec(xml3d)?.[0];
  if (!camera) return undefined;
  const prst = attr(camera, 'prst') ?? '';
  const preset = PRESETS[prst];
  const own = /<a:rot\b[^>]*>/.exec(camera)?.[0];
  const deg = (name: string) => Number(attr(own!, name) ?? 0) / 60000;
  const [lat, lon, rev] = own ? [deg('lat'), deg('lon'), deg('rev')] : (preset ?? [0, 0, 0]);
  if (!lat && !lon && !rev) return undefined;
  const fov = attr(camera, 'fov');
  return { lat, lon, rev, ...(/^perspective/.test(prst) ? { fov: fov ? Number(fov) / 60000 : (preset?.[3] ?? 45) } : {}) };
}

/** La transformación CSS de una forma de `w` × `h` vista por esa cámara. */
export function cameraTransform(c: Camera3d, w: number, h: number): string {
  const distance = c.fov ? (3 * Math.max(w, h)) / 2 / Math.tan((c.fov * Math.PI) / 360) : 0;
  const turn = (v: number) => (v ? Math.round((360 - v) * 100) / 100 : 0);
  return `${distance ? `perspective(${Math.round(distance)}px) ` : ''}rotateZ(${turn(c.rev)}deg) rotateX(${turn(c.lat)}deg) rotateY(${turn(c.lon)}deg)`;
}

/** Anchura en puntos del bisel superior (`a:bevelT`), si lo hay. */
export function bevelOf(xml3d: string | undefined): number | undefined {
  const bevel = xml3d && /<a:bevelT\b[^>]*>/.exec(xml3d)?.[0];
  if (!bevel) return undefined;
  return Number(attr(bevel, 'w') ?? 76200) / 12700;
}
