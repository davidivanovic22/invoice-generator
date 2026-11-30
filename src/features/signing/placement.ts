import type { SignaturePlacement } from './pdfSigning';

const clamp = (value: number, maximum: number) => Math.max(0, Math.min(maximum, value));

/** Keep the complete signature on the visible page, including its bottom/right edges. */
export const moveSignature = (placement: SignaturePlacement, x: number, y: number): SignaturePlacement => ({
  ...placement,
  x: clamp(x, 1 - placement.width),
  y: clamp(y, 1 - placement.height)
});

/** Resize from the bottom-right corner without stretching the signature image. */
export const resizeSignature = (placement: SignaturePlacement, width: number): SignaturePlacement => {
  const ratio = placement.height / placement.width;
  const maximum = Math.min(1 - placement.x, (1 - placement.y) / ratio);
  const nextWidth = Math.max(Math.min(0.02, maximum), Math.min(maximum, width));
  return { ...placement, width: nextWidth, height: nextWidth * ratio };
};
