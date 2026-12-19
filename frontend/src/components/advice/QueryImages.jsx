import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, ChevronLeft, ChevronRight, ImagePlus, X } from 'lucide-react';
import Modal from '../ui/Modal.jsx';

// Photos sent with a patient query (a report, a rash, a prescription): the PCC adds them while writing the question,
// and the doctor sees them under it. Up to five on one question.
const SERVER_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/api\/?$/, '');
export const QUERY_IMAGE_LIMIT = 5;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
// Photos are made smaller in the browser before they are sent, so this only stops a file that is far too big.
const TOO_BIG = 25 * 1024 * 1024;
const srcOf = (image) => `${SERVER_BASE}${image.url}`;
const countText = (n) => (n === 1 ? '1 image' : `${n} images`);
// Every photo on the query: the current question's and the earlier questions'.
export const queryImageCount = (row) => (row?.queryImages?.length || 0) + (row?.rounds || []).reduce((sum, r) => sum + (r.queryImages?.length || 0), 0);

// The question, its emergency mark and its photos as one form (the server reads the photos from "images").
export const queryForm = ({ query, isUrgent, stage, files = [], removeImages = [] }) => {
  const form = new FormData();
  form.append('query', query);
  form.append('isUrgent', isUrgent ? 'true' : 'false');
  if (stage !== undefined && stage !== null && stage !== '') form.append('stage', String(stage));
  if (removeImages.length) form.append('removeImages', JSON.stringify(removeImages));
  files.forEach((file) => form.append('images', file, file.name));
  return form;
};

// The saved photos of a question: small pictures; a click opens the photo large, with the others one step away.
export function QueryImages({ images = [], className = '' }) {
  const [open, setOpen] = useState(null);
  const last = images.length - 1;
  const current = open === null ? null : images[open] || null;
  useEffect(() => {
    if (!current) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') { event.stopPropagation(); setOpen(null); }
      if (event.key === 'ArrowLeft') setOpen((i) => (i > 0 ? i - 1 : i));
      if (event.key === 'ArrowRight') setOpen((i) => (i < last ? i + 1 : i));
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [current, last]);
  if (!images.length) return null;
  const arrow = 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-cardline bg-white text-charcoal hover:border-sage disabled:opacity-35';
  return (
    <div className={className}>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-charcoal/55">{countText(images.length)} with this question</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {images.map((image, index) => (
          <button key={image.id || image.url} type="button" onClick={() => setOpen(index)} title={`Open ${image.fileName || `image ${index + 1}`}`} className="h-16 w-16 overflow-hidden rounded-lg border border-cardline bg-white hover:border-sage focus:outline-none focus:ring-2 focus:ring-sage/30">
            <img src={srcOf(image)} alt={image.fileName || `Image ${index + 1}`} loading="lazy" className="h-full w-full object-cover" />
          </button>
        ))}
      </div>
      {current && createPortal(
        <Modal open onClose={() => setOpen(null)} title={images.length > 1 ? `Image ${open + 1} of ${images.length}` : 'Image'} className="max-w-4xl">
          <div className="flex items-center gap-2">
            {images.length > 1 && <button type="button" className={arrow} onClick={() => setOpen(open - 1)} disabled={open === 0} aria-label="Previous image"><ChevronLeft size={18} /></button>}
            <img src={srcOf(current)} alt={current.fileName || 'Image'} className="mx-auto max-h-[68dvh] min-w-0 max-w-full rounded object-contain" />
            {images.length > 1 && <button type="button" className={arrow} onClick={() => setOpen(open + 1)} disabled={open === last} aria-label="Next image"><ChevronRight size={18} /></button>}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-charcoal/60">
            <span className="min-w-0 break-words">{current.fileName}{current.byName ? ` · added by ${current.byName}` : ''}</span>
            <a href={srcOf(current)} target="_blank" rel="noreferrer" className="text-sm font-semibold text-sage underline">Open in new tab</a>
          </div>
        </Modal>,
        document.body,
      )}
    </div>
  );
}

// A photo chosen just now (not sent yet), shown from the device.
function LocalThumb({ file }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  return url ? <img src={url} alt={file.name} className="h-full w-full object-cover" /> : null;
}

// Choose photos, take one with the phone camera, or paste a screenshot (Ctrl+V) while the form is open.
// `files` / `setFiles`: the new photos (a state setter). `saved` / `onRemoveSaved`: photos already on the question.
export function QueryImagePicker({ files, setFiles, saved = [], onRemoveSaved, disabled = false }) {
  const id = useId();
  const [note, setNote] = useState('');
  const total = saved.length + files.length;
  const room = Math.max(0, QUERY_IMAGE_LIMIT - total);
  const add = (list) => {
    const incoming = Array.from(list || []);
    if (!incoming.length) return;
    const rightType = incoming.filter((file) => TYPES.includes(file.type));
    const rightSize = rightType.filter((file) => file.size <= TOO_BIG);
    const taken = rightSize.slice(0, room);
    const problems = [];
    if (rightType.length < incoming.length) problems.push('Only JPG, PNG or WebP images can be added.');
    if (rightSize.length < rightType.length) problems.push('An image over 25 MB is too large.');
    if (taken.length < rightSize.length) problems.push(`A question can have up to ${QUERY_IMAGE_LIMIT} images.`);
    setNote(problems.join(' '));
    if (taken.length) setFiles((now) => [...now, ...taken].slice(0, Math.max(0, QUERY_IMAGE_LIMIT - saved.length)));
  };
  // The paste listener always calls the newest `add` (it knows how much room is left).
  const addRef = useRef(add);
  addRef.current = add;
  useEffect(() => {
    if (disabled) return undefined;
    const onPaste = (event) => {
      const pasted = Array.from(event.clipboardData?.files || []).filter((file) => file.type.startsWith('image/'));
      if (!pasted.length) return; // pasted words go into the box as usual
      event.preventDefault();
      addRef.current(pasted);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [disabled]);
  const full = room === 0;
  const button = `inline-flex items-center gap-1.5 rounded-lg border border-cardline bg-white px-3 py-2 text-sm font-semibold text-sage ${disabled || full ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:border-sage'}`;
  const tile = 'relative h-16 w-16 rounded-lg border border-cardline bg-white';
  const cross = 'absolute -right-1.5 -top-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full border border-white bg-[#9B3D30] text-white shadow-sm hover:bg-[#7E2F25] disabled:opacity-60';
  const onChoose = (event) => { add(event.target.files); event.target.value = ''; };
  return (
    <div>
      <p className="mb-1 text-sm font-medium text-charcoal">Images for the doctor (optional){total > 0 && <span className="ml-1.5 text-xs font-normal text-charcoal/55">{total} of {QUERY_IMAGE_LIMIT}</span>}</p>
      <div className="flex flex-wrap gap-2">
        <label htmlFor={`${id}-files`} className={button}><ImagePlus size={14} />Add images</label>
        <input id={`${id}-files`} type="file" multiple accept={TYPES.join(',')} className="hidden" disabled={disabled || full} onChange={onChoose} />
        <label htmlFor={`${id}-camera`} className={button}><Camera size={14} />Take photo</label>
        <input id={`${id}-camera`} type="file" accept="image/*" capture="environment" className="hidden" disabled={disabled || full} onChange={onChoose} />
      </div>
      {total > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-3">
          {saved.map((image, index) => (
            <div key={image.id || image.url} className={tile}>
              <img src={srcOf(image)} alt={image.fileName || `Image ${index + 1}`} className="h-full w-full rounded-lg object-cover" />
              {onRemoveSaved && <button type="button" className={cross} disabled={disabled} onClick={() => { onRemoveSaved(image); setNote(''); }} aria-label={`Remove ${image.fileName || `image ${index + 1}`}`} title="Remove this image"><X size={12} strokeWidth={3} /></button>}
            </div>
          ))}
          {files.map((file, index) => (
            <div key={`${file.name}-${file.lastModified}-${index}`} className={tile} title={file.name}>
              <div className="h-full w-full overflow-hidden rounded-lg"><LocalThumb file={file} /></div>
              <button type="button" className={cross} disabled={disabled} onClick={() => { setFiles((now) => now.filter((_, i) => i !== index)); setNote(''); }} aria-label={`Remove ${file.name}`} title="Remove this image"><X size={12} strokeWidth={3} /></button>
            </div>
          ))}
        </div>
      )}
      {note && <p className="mt-1.5 text-xs font-medium text-[#8C3B2E]" role="alert">{note}</p>}
      <p className="mt-1.5 text-xs text-charcoal/55">Up to {QUERY_IMAGE_LIMIT} images (JPG, PNG or WebP). You can also paste a screenshot here with Ctrl+V.</p>
    </div>
  );
}
