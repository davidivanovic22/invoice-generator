import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';

// Webpack emits the worker beside the application assets; no remote service is used.
GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

export const openPdf = (data: Uint8Array) => getDocument({
  data: data.slice(),
  useSystemFonts: true
});
