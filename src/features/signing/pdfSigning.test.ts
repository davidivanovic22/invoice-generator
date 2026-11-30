import { degrees, PDFArray, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { signatureCoordinates, signPdf, type SignaturePlacement } from './pdfSigning';

const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aY9sAAAAASUVORK5CYII=', 'base64'));
const placement: SignaturePlacement = { id: 'signature', page: 0, x: 0.1, y: 0.2, width: 0.3, height: 0.1 };

test.each([
  [0, 90, 450, 120, 50],
  [90, 170, 150, 150, 40],
  [180, 410, 250, 120, 50],
  [270, 330, 550, 150, 40]
])('places signatures in visual coordinates on cropped pages rotated %s degrees', async (rotation, x, y, width, height) => {
  const document = await PDFDocument.create();
  const page = document.addPage([600, 800]);
  page.setCropBox(50, 100, 400, 500);
  page.setRotation(degrees(rotation));
  const coordinates = signatureCoordinates(page, placement);
  expect(coordinates.x).toBeCloseTo(x, 8);
  expect(coordinates.y).toBeCloseTo(y, 8);
  expect(coordinates.width).toBeCloseTo(width, 8);
  expect(coordinates.height).toBeCloseTo(height, 8);
  expect(coordinates.rotate).toEqual(degrees(rotation));
});

test('signing retains all original pages, text content and form values and leaves the source unchanged', async () => {
  const original = await PDFDocument.create();
  original.setTitle('Original contract');
  const first = original.addPage([600, 800]);
  first.drawText('Original selectable contract text');
  const second = original.addPage([800, 600]);
  second.setRotation(degrees(90));
  const last = original.addPage([300, 400]);
  last.drawText('Untouched appendix');
  const field = original.getForm().createTextField('client');
  field.setText('Acme');
  field.addToPage(first, { x: 30, y: 30, width: 120, height: 20 });
  const bytes = await original.save();
  const before = bytes.slice();
  const output = await signPdf(bytes, png, [placement, { ...placement, id: 'second', page: 1 }]);
  const signed = await PDFDocument.load(output);
  const loadedOriginal = await PDFDocument.load(bytes);
  const streams = (document: PDFDocument, index: number) => {
    const contents = document.getPage(index).node.Contents();
    const refs = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [];
    return refs.map(ref => {
      const stream = document.context.lookup(ref);
      if (!(stream instanceof PDFRawStream)) throw new Error('Expected original PDF content stream.');
      return stream.contents;
    });
  };
  for (let page = 0; page < 3; page++) {
    const signedStreams = streams(signed, page);
    for (const stream of streams(loadedOriginal, page)) {
      expect(signedStreams.some(signedStream => Buffer.from(signedStream).equals(Buffer.from(stream)))).toBe(true);
    }
  }
  expect(bytes).toEqual(before);
  expect(signed.getPageCount()).toBe(3);
  expect(signed.getTitle()).toBe('Original contract');
  expect(signed.getForm().getTextField('client').getText()).toBe('Acme');
  expect(signed.getPages().map(page => page.getSize())).toEqual([{ width: 600, height: 800 }, { width: 800, height: 600 }, { width: 300, height: 400 }]);
  expect(signed.getPage(1).getRotation().angle).toBe(90);
  expect(signed.getPage(0).node.Contents()).toBeDefined();
  expect(signed.getPage(2).node.Contents()).toBeDefined();
  expect(signed.getPage(1).node.Resources()?.lookup(PDFName.of('XObject'))).toBeDefined();
  expect(signed.getPage(2).node.Resources()?.lookup(PDFName.of('XObject'))?.toString()).toBe('<<\n>>');
});

test.each([
  { ...placement, page: -1 },
  { ...placement, page: 5 },
  { ...placement, page: 0.5 },
  { ...placement, x: NaN },
  { ...placement, width: 0 },
  { ...placement, y: -0.1 },
  { ...placement, x: 0.9 }
])('rejects invalid placements instead of exporting a missing or clipped signature: %j', async invalid => {
  const document = await PDFDocument.create();
  document.addPage();
  await expect(signPdf(await document.save(), png, [invalid])).rejects.toThrow(/Invalid signature/);
});

test('rejects empty signing requests and malformed PDFs', async () => {
  await expect(signPdf(new Uint8Array(), png, [placement])).rejects.toThrow();
  await expect(signPdf(new Uint8Array([1, 2, 3]), png, [placement])).rejects.toThrow();
  await expect(signPdf(new Uint8Array([1]), png, [])).rejects.toThrow();
});
