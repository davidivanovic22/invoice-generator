import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { t } from '../../i18n';
import type { SignaturePlacement } from './pdfSigning';
import { moveSignature, resizeSignature } from './placement';

type Props = {
  page: number;
  pageImage: string;
  signature: string;
  placements: SignaturePlacement[];
  selectedId: string | null;
  disabled: boolean;
  onPlace: (x: number, y: number) => void;
  onSelect: (id: string | null) => void;
  onChange: (placement: SignaturePlacement) => void;
  onRemove: (id: string) => void;
};

type Gesture = {
  pointerId: number;
  kind: 'move' | 'resize';
  placement: SignaturePlacement;
  startX: number;
  startY: number;
  pageWidth: number;
  pageHeight: number;
};

export const SignaturePagePreview = ({ page, pageImage, signature, placements, selectedId, disabled, onPlace, onSelect, onChange, onRemove }: Props) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);

  const begin = (event: PointerEvent<HTMLButtonElement>, placement: SignaturePlacement, kind: Gesture['kind']) => {
    if (disabled || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const box = rootRef.current?.getBoundingClientRect();
    if (!box?.width || !box.height) return;
    onSelect(placement.id);
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { pointerId: event.pointerId, kind, placement, startX: event.clientX, startY: event.clientY, pageWidth: box.width, pageHeight: box.height };
  };

  const keyboard = (event: KeyboardEvent<HTMLButtonElement>, placement: SignaturePlacement, resizing = false) => {
    if (disabled) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      onRemove(placement.id);
      return;
    }
    if (event.key === 'Escape') { onSelect(null); return; }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const box = rootRef.current?.getBoundingClientRect();
    if (!box?.width || !box.height) return;
    const step = event.shiftKey ? 10 : 2;
    const dx = event.key === 'ArrowLeft' ? -step / box.width : event.key === 'ArrowRight' ? step / box.width : 0;
    const dy = event.key === 'ArrowUp' ? -step / box.height : event.key === 'ArrowDown' ? step / box.height : 0;
    onChange(resizing
      ? resizeSignature(placement, placement.width + dx + dy * placement.width / placement.height)
      : moveSignature(placement, placement.x + dx, placement.y + dy));
  };

  return <div ref={rootRef} className="relative w-full bg-white shadow-sm ring-1 ring-slate-200"
    onPointerMove={event => {
      const active = gesture.current;
      if (!active || active.pointerId !== event.pointerId || disabled) return;
      const dx = (event.clientX - active.startX) / active.pageWidth;
      const dy = (event.clientY - active.startY) / active.pageHeight;
      onChange(active.kind === 'move'
        ? moveSignature(active.placement, active.placement.x + dx, active.placement.y + dy)
        : resizeSignature(active.placement, active.placement.width + dx));
    }}
    onPointerUp={() => { gesture.current = null; }}
    onPointerCancel={() => {
      if (gesture.current) onChange(gesture.current.placement);
      gesture.current = null;
    }}
    onLostPointerCapture={() => { gesture.current = null; }}>
    <img src={pageImage} alt={t('PDF page {page}', { page: page + 1 })} className="pointer-events-none block w-full" draggable={false} />
    <button type="button" aria-label={t('Place signature on page {page}', { page: page + 1 })} disabled={disabled}
      className="absolute inset-0 h-full w-full enabled:cursor-crosshair focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500"
      onClick={event => {
        const box = event.currentTarget.getBoundingClientRect();
        if (event.detail === 0) onPlace(0.5, 0.5);
        else onPlace((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
      }} />
    {placements.map((placement, index) => placement.page === page && <div key={placement.id} data-signature-id={placement.id}
      className={`absolute ${selectedId === placement.id ? 'ring-2 ring-indigo-500' : 'ring-1 ring-indigo-300'}`}
      style={{ left: `${placement.x * 100}%`, top: `${placement.y * 100}%`, width: `${placement.width * 100}%`, height: `${placement.height * 100}%` }}>
      <button type="button" disabled={disabled} aria-label={t('Move signature {number}', { number: index + 1 })} aria-pressed={selectedId === placement.id}
        className="block h-full w-full touch-none cursor-move focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-700"
        onClick={() => onSelect(placement.id)} onFocus={() => onSelect(placement.id)}
        onPointerDown={event => begin(event, placement, 'move')} onKeyDown={event => keyboard(event, placement)}>
        <img src={signature} alt="" draggable={false} className="pointer-events-none h-full w-full object-fill" />
      </button>
      {selectedId === placement.id && <button type="button" disabled={disabled} aria-label={t('Resize signature {number}', { number: index + 1 })}
        title={t('Drag to resize')}
        className="absolute -bottom-2.5 -right-2.5 flex h-6 w-6 touch-none cursor-nwse-resize items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white shadow ring-2 ring-white"
        onPointerDown={event => begin(event, placement, 'resize')} onKeyDown={event => keyboard(event, placement, true)}>↘</button>}
    </div>)}
  </div>;
};
