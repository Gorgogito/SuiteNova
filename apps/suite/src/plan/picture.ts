/** A drawing in SVG turned into a PNG, as sharp as the browser allows for its size. */
import { t } from '@suitenova/core-ui';

// what a canvas can hold in the browsers the program runs on, with room to spare
const MAX_SIDE = 16000;
const MAX_AREA = 64_000_000;

/** Pixels of the picture for each pixel of the drawing: 2 when it fits, less when it is very large; null = too large. */
export function pictureScale(width: number, height: number): number | null {
  const scale = Math.min(2, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_AREA / (width * height)));
  return scale >= 0.5 ? scale : null;
}

export async function svgToPng(svg: string, width: number, height: number): Promise<Blob> {
  const scale = pictureScale(width, height);
  if (scale === null) throw new Error(t('La imagen sería demasiado grande: elige menos filas o menos fechas.'));
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const draw = canvas.getContext('2d')!;
    draw.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(t('No se pudo dibujar la imagen.')))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}
