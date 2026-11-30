import { degrees, PDFDocument, type PDFPage } from 'pdf-lib';

/** Coordinates are fractions of the visible, rotated page, measured from its top left. */
export type SignaturePlacement = {
  id: string;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

export const MAX_PDF_BYTES = 20 * 1024 * 1024;
export const MAX_PDF_PAGES = 200;

export const visiblePage = (page: PDFPage) => {
  const crop = page.getCropBox();
  const media = page.getMediaBox();
  const x = Math.max(crop.x, media.x);
  const y = Math.max(crop.y, media.y);
  const width = Math.min(crop.x + crop.width, media.x + media.width) - x;
  const height = Math.min(crop.y + crop.height, media.y + media.height) - y;
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;
  if (width <= 0 || height <= 0 || ![0, 90, 180, 270].includes(rotation)) throw new Error('Invalid PDF page.');
  return { x, y, width, height, rotation, displayWidth: rotation % 180 ? height : width, displayHeight: rotation % 180 ? width : height };
};

/** Converts a visual box to PDF coordinates, including rotated and cropped pages. */
export const signatureCoordinates = (page: PDFPage, placement: SignaturePlacement) => {
  const box = visiblePage(page);
  const values = [placement.x, placement.y, placement.width, placement.height];
  if (!values.every(Number.isFinite) || placement.x < 0 || placement.y < 0 || placement.width <= 0 || placement.height <= 0 ||
      placement.x + placement.width > 1.000001 || placement.y + placement.height > 1.000001) throw new Error('Invalid signature position.');
  const left = placement.x * box.displayWidth;
  const bottom = (placement.y + placement.height) * box.displayHeight;
  const points: Record<number, [number, number]> = {
    0: [box.x + left, box.y + box.height - bottom],
    90: [box.x + bottom, box.y + left],
    180: [box.x + box.width - left, box.y + bottom],
    270: [box.x + box.width - bottom, box.y + box.height - left]
  };
  return { x: points[box.rotation][0], y: points[box.rotation][1], width: placement.width * box.displayWidth, height: placement.height * box.displayHeight, rotate: degrees(box.rotation) };
};

export const signPdf = async (source: Uint8Array, signaturePng: Uint8Array, placements: SignaturePlacement[]): Promise<Uint8Array> => {
  if (!source.length || source.length > MAX_PDF_BYTES || !placements.length) throw new Error('Invalid PDF signing request.');
  const document = await PDFDocument.load(source);
  const pages = document.getPages();
  if (!pages.length || pages.length > MAX_PDF_PAGES) throw new Error('Too many PDF pages.');
  const image = await document.embedPng(signaturePng);
  for (const placement of placements) {
    if (!Number.isInteger(placement.page) || !pages[placement.page]) throw new Error('Invalid signature page.');
    pages[placement.page].drawImage(image, signatureCoordinates(pages[placement.page], placement));
  }
  return document.save();
};

/** Normalizes drawn or uploaded images (including JPEG/SVG) into a PNG. */
export const signaturePng = (source: string): Promise<{ bytes: Uint8Array; ratio: number }> => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => {
    try {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 1000 / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas unavailable.');
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const binary = atob(canvas.toDataURL('image/png').split(',')[1]);
      resolve({ bytes: Uint8Array.from(binary, character => character.charCodeAt(0)), ratio: canvas.width / canvas.height });
    } catch (error) { reject(error); }
  };
  image.onerror = () => reject(new Error('Invalid signature image.'));
  image.src = source;
});
