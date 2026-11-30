import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { t } from '../../i18n';
import { createId, safeFileName } from '../../lib/files';
import { Button } from '../../ui/Button';
import { useFeedback } from '../../ui/Feedback';
import { Section } from '../../ui/Layout';
import { SignatureDialog } from '../../ui/SignatureDialog';
import { useInvoiceStore } from '../invoices/store';
import { MAX_PDF_PAGES, signaturePng, signPdf, type SignaturePlacement } from './pdfSigning';
import { DOCUMENT_ACCEPT, DocumentImportError, prepareDocument, type DocumentKind } from './documentImport';
import { resizeSignature } from './placement';
import { SignaturePagePreview } from './SignaturePagePreview';

type Source = { name: string; bytes: Uint8Array; pdf: PDFDocumentProxy; task: PDFDocumentLoadingTask; kind: DocumentKind };
type PagePreview = { image: string; width: number; height: number; page: number };

export const SignDocumentPage = () => {
  const { store, updateProfile } = useInvoiceStore();
  const { toast } = useFeedback();
  const [source, setSource] = useState<Source | null>(null);
  const [page, setPage] = useState(0);
  const [preview, setPreview] = useState<PagePreview | null>(null);
  const [signature, setSignature] = useState(store.profile.signature);
  const [image, setImage] = useState<{ bytes: Uint8Array; ratio: number } | null>(null);
  const [placements, setPlacements] = useState<SignaturePlacement[]>([]);
  const [width, setWidth] = useState(25);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);
  const [draggingFile, setDraggingFile] = useState(false);
  const [choosingSignature, setChoosingSignature] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const loadingTask = useRef<PDFDocumentLoadingTask | null>(null);
  const currentSource = useRef(source);
  currentSource.current = source;

  useEffect(() => () => {
    generation.current++;
    void loadingTask.current?.destroy();
    void currentSource.current?.task.destroy();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setImage(null);
    if (signature) signaturePng(signature).then(value => { if (!cancelled) setImage(value); }).catch(() => {
      if (!cancelled) setError(t('The signature image could not be read. Please choose another image.'));
    });
    return () => { cancelled = true; };
  }, [signature]);

  useEffect(() => {
    let cancelled = false;
    let task: RenderTask | undefined;
    setPreview(null);
    if (!source) return;
    const render = async () => {
      try {
        const pdfPage = await source.pdf.getPage(page + 1);
        if (cancelled) return;
        const viewport = pdfPage.getViewport({ scale: 1 });
        const scale = Math.min(2, 1600 / Math.max(viewport.width, viewport.height));
        const rendered = pdfPage.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(rendered.width);
        canvas.height = Math.ceil(rendered.height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas unavailable.');
        task = pdfPage.render({ canvas, viewport: rendered });
        await task.promise;
        if (!cancelled) setPreview({ image: canvas.toDataURL('image/png'), width: viewport.width, height: viewport.height, page });
      } catch {
        if (!cancelled) setError(t('This PDF page could not be displayed. Please try another document.'));
      }
    };
    void render();
    return () => { cancelled = true; task?.cancel(); };
  }, [source, page]);

  const pick = async (file: File | undefined) => {
    if (!file || saving || loading) return;
    setError('');
    setLoading(true);
    const request = ++generation.current;
    let pdf: PDFDocumentProxy | undefined;
    let task: PDFDocumentLoadingTask | undefined;
    let adopted = false;
    try {
      const { bytes, kind } = await prepareDocument(file);
      const { openPdf } = await import('./pdfPreview');
      if (generation.current !== request) return;
      task = openPdf(bytes);
      loadingTask.current = task;
      const passwordRequired = new Promise<never>((_resolve, reject) => {
        task!.onPassword = () => reject(new Error('Password-protected PDF.'));
      });
      pdf = await Promise.race([task.promise, passwordRequired]);
      if (generation.current !== request) return;
      if (!pdf.numPages || pdf.numPages > MAX_PDF_PAGES) {
        setError(t('Choose a document with at most 200 pages.'));
        return;
      }
      void currentSource.current?.task.destroy();
      setSource({ name: file.name, bytes, pdf, task, kind });
      adopted = true;
      setPlacements([]);
      setSelectedId(null);
      setZoom(100);
      setPage(0);
    } catch (error) {
      if (generation.current === request) setError(error instanceof DocumentImportError ? error.message : t('This document could not be opened. Choose a valid file without password protection.'));
    } finally {
      if (!adopted) void task?.destroy();
      if (loadingTask.current === task) loadingTask.current = null;
      if (generation.current === request) setLoading(false);
    }
  };

  const place = (x: number, y: number) => {
    if (!preview || !image || saving || loading) return;
    const boxWidth = Math.min(width / 100, image.ratio * preview.height / preview.width);
    const boxHeight = boxWidth * preview.width / (image.ratio * preview.height);
    const placement = {
      id: createId(), page, width: boxWidth, height: boxHeight,
      x: Math.max(0, Math.min(1 - boxWidth, x - boxWidth / 2)),
      y: Math.max(0, Math.min(1 - boxHeight, y - boxHeight / 2))
    };
    setPlacements(current => [...current, placement]);
    setSelectedId(placement.id);
  };

  const changePlacement = (placement: SignaturePlacement) => setPlacements(current => current.map(item => item.id === placement.id ? placement : item));
  const removePlacement = (id: string) => {
    setPlacements(current => current.filter(item => item.id !== id));
    if (selectedId === id) setSelectedId(null);
  };
  const selected = placements.find(item => item.id === selectedId && item.page === page);

  const download = async () => {
    if (!source || !image || !placements.length || loading || saving) return;
    setSaving(true);
    setError('');
    try {
      const result = await signPdf(source.bytes, image.bytes, placements);
      const url = URL.createObjectURL(new Blob([new Uint8Array(result)], { type: 'application/pdf' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${safeFileName(source.name.replace(/\.[^.]+$/, ''))}-signed.pdf`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast(t('Signed PDF downloaded.'));
    } catch {
      setError(t('The signed PDF could not be created. Please try a different PDF document.'));
    } finally { setSaving(false); }
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{t('Sign documents')}</h1>
          <p className="mt-1 text-sm text-slate-500">{t('Upload your document, then place, move and resize your signature anywhere on the page.')}</p>
        </div>
        <Button variant="primary" icon="download" disabled={!source || !image || !placements.length || loading || saving} onClick={download}>
          {saving ? t('Please wait…') : t('Download signed PDF')}
        </Button>
      </div>
      {error && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}
      <div className="grid items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-5">
          <Section title={t('Your document')} icon="file">
            <button type="button" disabled={loading || saving} aria-label={source ? t('Choose another document') : t('Choose document')}
              className={`w-full rounded-xl border-2 border-dashed px-4 py-6 text-center text-sm font-medium text-slate-700 transition disabled:opacity-50 ${draggingFile ? 'border-indigo-500 bg-indigo-50' : 'border-slate-300 hover:border-indigo-400 hover:bg-slate-50'}`}
              onClick={() => fileRef.current?.click()}
              onDragOver={event => { event.preventDefault(); if (!loading && !saving) setDraggingFile(true); }}
              onDragLeave={() => setDraggingFile(false)}
              onDrop={event => { event.preventDefault(); setDraggingFile(false); void pick(event.dataTransfer.files[0]); }}>
              {loading ? t('Preparing document…') : t('Drop a document here, or click to choose')}
            </button>
            <input ref={fileRef} type="file" accept={DOCUMENT_ACCEPT} aria-label={t('Choose document')} className="hidden" onChange={event => { void pick(event.target.files?.[0]); event.target.value = ''; }} />
            {source && <p className="mt-3 break-words text-sm font-medium text-slate-700">{source.name}</p>}
            <p className="mt-3 text-xs font-medium text-slate-600">{t('PDF, Word (.docx), PNG, JPG, WebP and TXT')}</p>
            <p className="mt-3 text-xs text-slate-500">{t('Up to 20 MB and 200 pages. Files are processed on your device.')}</p>
            <p className="mt-2 text-xs text-slate-500">{t('For other formats, save your document as PDF first.')}</p>
            {source && source.kind !== 'pdf' && <p className="mt-3 text-xs text-slate-600">{source.kind === 'docx'
              ? t('Word is converted to PDF. Check the page layout in the preview. For an exact Word layout, export a PDF from Word first.')
              : t('Your file is converted to PDF for signing and download.')}</p>}
          </Section>
          <Section title={t('Signature')} icon="pen">
            {signature && <div className="mb-3 rounded-lg bg-white p-3"><img src={signature} alt={t('Your signature')} className="h-20 w-full object-contain" /></div>}
            <Button icon="pen" disabled={saving || loading} onClick={() => setChoosingSignature(true)}>{signature ? t('Change signature') : t('Add signature')}</Button>
            <label className="mt-5 block text-sm font-medium text-slate-700">
              {t('Signature size')}: {Math.round(selected ? selected.width * 100 : width)}%
              <input type="range" min={2} max={90} value={selected ? selected.width * 100 : width} disabled={saving || loading} onChange={event => {
                const value = Number(event.target.value);
                setWidth(value);
                if (selected) changePlacement(resizeSignature(selected, value / 100));
              }} className="mt-2 block w-full" />
            </label>
            <p className="mt-2 text-xs text-slate-500">{selected ? t('Size applies to the selected signature.') : t('Size applies to the next signature you place.')}</p>
            <p className="mt-3 text-xs text-slate-500">{t('This adds a handwritten signature image to the document.')}</p>
          </Section>
          {placements.length > 0 && <Section title={t('Placed signatures')} icon="list">
            <ul className="space-y-2">
              {placements.map((placement, index) => <li key={placement.id} className="flex items-center justify-between gap-2 text-sm">
                <button className={`text-left text-indigo-700 hover:underline ${selectedId === placement.id ? 'font-semibold' : ''}`} disabled={loading || saving} onClick={() => { setPage(placement.page); setSelectedId(placement.id); }}>{t('Signature {number} · Page {page}', { number: index + 1, page: placement.page + 1 })}</button>
                <Button size="sm" variant="ghost" disabled={loading || saving} onClick={() => removePlacement(placement.id)} aria-label={t('Remove signature {number}', { number: index + 1 })}>{t('Remove')}</Button>
              </li>)}
            </ul>
          </Section>}
        </div>
        <Section title={t('Preview')} icon="eye">
          {source ? <>
            <div className="mb-3 flex items-center justify-between gap-2">
              <Button size="sm" disabled={page === 0 || loading || saving} onClick={() => setPage(current => current - 1)} aria-label={t('Previous page')} icon="chevronLeft" />
              <span className="text-sm text-slate-600" aria-live="polite">{t('Page {page} of {total}', { page: page + 1, total: source.pdf.numPages })}</span>
              <Button size="sm" disabled={page + 1 === source.pdf.numPages || loading || saving} onClick={() => setPage(current => current + 1)} aria-label={t('Next page')} icon="chevronRight" />
            </div>
            <div className="mb-3 flex items-center justify-end gap-2">
              <Button size="sm" disabled={zoom <= 50} aria-label={t('Zoom out')} onClick={() => setZoom(current => Math.max(50, current - 25))}>−</Button>
              <button type="button" className="w-14 text-center text-xs text-slate-600" onClick={() => setZoom(100)} title={t('Fit page')}>{zoom}%</button>
              <Button size="sm" disabled={zoom >= 200} aria-label={t('Zoom in')} onClick={() => setZoom(current => Math.min(200, current + 25))}>+</Button>
            </div>
            <p className="mb-3 text-xs text-slate-500">{image ? t('Click anywhere to add a signature. Drag it to move it; drag its corner to resize. Arrow keys move the selected signature.') : t('Add a signature to start signing.')}</p>
            <div className="max-h-[75vh] overflow-auto bg-slate-100 p-3">
              {preview && preview.page === page ? <div style={{ width: `${zoom}%` }} className="mx-auto">
                <SignaturePagePreview key={`${source.name}-${page}`} page={page} pageImage={preview.image} signature={signature}
                  placements={placements} selectedId={selectedId} disabled={!image || loading || saving}
                  onPlace={place} onSelect={setSelectedId} onChange={changePlacement} onRemove={removePlacement} />
              </div> : <p role="status" className="py-20 text-center text-sm text-slate-500">{t('Loading PDF preview…')}</p>}
            </div>
          </> : <p className="py-20 text-center text-sm text-slate-500">{t('Choose your document to preview and sign it anywhere on the page.')}</p>}
        </Section>
      </div>
      {choosingSignature && <SignatureDialog value={signature} profileSignature={store.profile.signature}
        notice={placements.length ? t('Changing the signature clears its existing positions. Place it again after applying the change.') : undefined}
        onClose={() => setChoosingSignature(false)} onApply={(value, remember) => {
        setSignature(value);
        // A new aspect ratio needs fresh positions to keep the preview and export identical.
        if (value !== signature) { setPlacements([]); setSelectedId(null); }
        if (remember) updateProfile({ signature: value });
        setChoosingSignature(false);
      }} />}
    </div>
  );
};
