import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import { Button } from './Button';
import { SignaturePad } from './ImageInputs';

type Props = {
  value: string;
  profileSignature: string;
  onClose: () => void;
  onApply: (signature: string, remember: boolean) => void;
  preview?: (signature: string) => ReactNode;
  notice?: string;
};

/** Keeps signature edits local until the user applies them. */
export const SignatureDialog = ({ value, profileSignature, onClose, onApply, preview, notice }: Props) => {
  const [signature, setSignature] = useState(value);
  const [ready, setReady] = useState(Boolean(value));
  const [remember, setRemember] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const root = rootRef.current;
    root?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
      }
      if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase())) event.stopPropagation();
      if (event.key !== 'Tab' || !root) return;
      const controls = Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled):not([type="file"]), [tabindex="0"]'));
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === root)) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === root)) {
        event.preventDefault();
        first?.focus();
      }
    };
    root?.addEventListener('keydown', onKey);
    return () => {
      root?.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-3 backdrop-blur-[2px] sm:p-6" onMouseDown={onClose}>
      <div ref={rootRef} role="dialog" aria-modal="true" aria-labelledby="signature-dialog-title" tabIndex={-1}
        className={`flex max-h-[94vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl outline-none ${preview ? 'max-w-5xl' : 'max-w-xl'}`}
        onMouseDown={event => event.stopPropagation()}>
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 id="signature-dialog-title" className="text-lg font-semibold text-slate-900">{t('Sign document')}</h2>
          <p className="mt-1 text-sm text-slate-500">{t('Draw or upload your signature, then apply it to this document.')}</p>
        </div>
        <div className={`min-h-0 overflow-y-auto ${preview ? 'grid gap-5 p-5 md:grid-cols-2' : 'p-5'}`}>
          <div className="min-w-0 space-y-4">
            <SignaturePad key={signature} value={signature} onChange={value => { setSignature(value); setReady(Boolean(value)); }} onReadyChange={setReady} />
            {profileSignature && signature !== profileSignature && (
              <Button size="sm" onClick={() => { setSignature(profileSignature); setReady(true); }}>{t('Use saved signature')}</Button>
            )}
            {notice && <p className="text-sm text-slate-600">{notice}</p>}
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" className="mt-1" checked={remember} onChange={event => setRemember(event.target.checked)} />
              {t('Save as my business signature for future documents')}
            </label>
            <p className="text-xs text-slate-500">{t('This adds a handwritten signature image to the document.')}</p>
          </div>
          {preview && <div className="pointer-events-none min-w-0 overflow-hidden rounded-xl bg-slate-100 p-2" aria-label={t('Preview')}>{preview(signature)}</div>}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4">
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button variant="primary" icon="pen" disabled={!signature || !ready} onClick={() => onApply(signature, remember)}>{t('Apply signature')}</Button>
        </div>
      </div>
    </div>
  );
};
