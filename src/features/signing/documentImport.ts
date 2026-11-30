import { PDFDocument } from 'pdf-lib';
import { t } from '../../i18n';
import { MAX_PDF_BYTES, MAX_PDF_PAGES } from './pdfSigning';

export type DocumentKind = 'pdf' | 'image' | 'docx' | 'text';
export const DOCUMENT_ACCEPT = '.pdf,.docx,.png,.jpg,.jpeg,.webp,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/png,image/jpeg,image/webp,text/plain';
export class DocumentImportError extends Error {}

export const documentKind = (name: string): DocumentKind | null => {
  const extension = name.split('.').pop()?.toLowerCase();
  if (extension === 'pdf') return 'pdf';
  if (extension === 'docx') return 'docx';
  if (extension === 'txt') return 'text';
  if (extension && ['png', 'jpg', 'jpeg', 'webp'].includes(extension)) return 'image';
  return null;
};

const tooManyPages = () => new DocumentImportError(t('Choose a document with at most 200 pages.'));

const imagePdf = async (file: File): Promise<Uint8Array> => {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 4000 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pdf = await PDFDocument.create();
    const png = await pdf.embedPng(canvas.toDataURL('image/png'));
    const width = canvas.width > canvas.height ? 841.89 : 595.28;
    const height = width * canvas.height / canvas.width;
    const page = pdf.addPage([width, height]);
    page.drawImage(png, { x: 0, y: 0, width, height });
    return pdf.save();
  } finally { URL.revokeObjectURL(url); }
};

/** Render Word/text away from app styles and convert that exact preview into PDF pages. */
const renderedPdf = async (file: File, kind: 'docx' | 'text'): Promise<Uint8Array> => {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.style.cssText = 'position:fixed;left:-100000px;top:0;width:1600px;height:1200px;border:0;pointer-events:none;';
  document.body.appendChild(frame);
  try {
    const doc = frame.contentDocument;
    const win = frame.contentWindow;
    if (!doc || !win) throw new Error('Document rendering unavailable.');
    doc.open();
    doc.write('<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: blob:; font-src data: blob:; style-src \'unsafe-inline\';"><style>html,body{margin:0;background:white;color:black;}*{box-sizing:border-box;}</style></head><body></body></html>');
    doc.close();
    const body = doc.createElement('div');
    doc.body.appendChild(body);
    if (kind === 'docx') {
      const { renderAsync } = await import('docx-preview');
      await renderAsync(await file.arrayBuffer(), body, doc.head, {
        inWrapper: false, breakPages: true, ignoreLastRenderedPageBreak: false,
        useBase64URL: true, renderAltChunks: false
      });
    } else {
      const text = await file.text();
      const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
      if (text.length > 1_000_000 || lines.length > 20_000) throw tooManyPages();
      const section = doc.createElement('section');
      section.style.cssText = 'width:794px;min-height:1123px;padding:64px;background:white;color:black;font:16px/24px Arial,sans-serif;';
      for (const line of lines) {
        const paragraph = doc.createElement('p');
        paragraph.style.cssText = 'margin:0;white-space:pre-wrap;overflow-wrap:anywhere;min-height:24px;';
        paragraph.textContent = line || '\u00a0';
        section.appendChild(paragraph);
      }
      body.appendChild(section);
    }
    await Promise.all(Array.from(body.querySelectorAll('img')).map(image => image.decode()));
    await doc.fonts.ready;
    const sections = Array.from(body.querySelectorAll<HTMLElement>(kind === 'docx' ? 'section.docx' : 'section'));
    if (!sections.length) throw new Error('No document pages.');
    if (sections.length > MAX_PDF_PAGES) throw tooManyPages();
    const { toCanvas, getFontEmbedCSS } = await import('html-to-image');
    const fontEmbedCSS = await getFontEmbedCSS(body);
    const pdf = await PDFDocument.create();
    for (const section of sections) {
      const width = section.offsetWidth;
      const style = win.getComputedStyle(section);
      const sheetHeight = parseFloat(style.minHeight) || parseFloat(style.height) || width * 297 / 210;
      const height = Math.max(section.scrollHeight, section.offsetHeight);
      if (!width || !height || !sheetHeight) throw new Error('Invalid document page.');
      const bounds = section.getBoundingClientRect();
      const breaks = Array.from(section.querySelectorAll('p, li, tr, h1, h2, h3, h4'))
        .map(element => element.getBoundingClientRect().bottom - bounds.top).sort((a, b) => a - b);
      for (let top = 0; top < height - 1;) {
        if (pdf.getPageCount() >= MAX_PDF_PAGES) throw tooManyPages();
        let bottom = Math.min(height, top + sheetHeight);
        if (bottom < height) bottom = breaks.filter(point => point > top + sheetHeight / 2 && point <= bottom).pop() ?? bottom;
        const viewport = doc.createElement('div');
        viewport.style.cssText = `position:relative;overflow:hidden;background:white;width:${width}px;height:${sheetHeight}px;`;
        const clone = section.cloneNode(true) as HTMLElement;
        clone.style.margin = '0';
        clone.style.transform = `translateY(-${top}px)`;
        viewport.appendChild(clone);
        doc.body.appendChild(viewport);
        try {
          const sliceHeight = bottom - top;
          // Content after this cut belongs to the next page, leaving a clean bottom margin.
          clone.style.clipPath = `inset(${top}px 0 ${Math.max(0, height - bottom)}px 0)`;
          const canvas = await toCanvas(viewport, { width, height: sheetHeight, pixelRatio: 2, backgroundColor: '#ffffff', fontEmbedCSS });
          const png = await pdf.embedPng(canvas.toDataURL('image/png'));
          const page = pdf.addPage([width * 0.75, sheetHeight * 0.75]);
          page.drawImage(png, { x: 0, y: 0, width: width * 0.75, height: sheetHeight * 0.75 });
          top += sliceHeight;
        } finally { viewport.remove(); }
      }
    }
    return pdf.save();
  } finally { frame.remove(); }
};

export const prepareDocument = async (file: File): Promise<{ bytes: Uint8Array; kind: DocumentKind }> => {
  if (file.size > MAX_PDF_BYTES) throw new DocumentImportError(t('That file is larger than 20 MB.'));
  const kind = documentKind(file.name);
  if (!kind) throw new DocumentImportError(t('Choose a PDF, Word (.docx), PNG, JPG, WebP or TXT file. For other formats, save the document as PDF first.'));
  try {
    const bytes = kind === 'pdf' ? new Uint8Array(await file.arrayBuffer()) : kind === 'image' ? await imagePdf(file) : await renderedPdf(file, kind);
    if (bytes.length > MAX_PDF_BYTES) throw new DocumentImportError(t('The prepared document is larger than 20 MB. Use fewer pages or save a smaller PDF first.'));
    return { bytes, kind };
  } catch (error) {
    if (error instanceof DocumentImportError) throw error;
    throw new DocumentImportError(t('This document could not be prepared. Check the file or save it as PDF first.'));
  }
};
