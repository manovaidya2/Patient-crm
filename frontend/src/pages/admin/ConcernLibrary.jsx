import { useEffect, useRef, useState } from 'react';
import { BookOpen, MessageCircle, Search, Plus, Pencil, Trash2, Copy, Check, RefreshCw } from 'lucide-react';
import api from '../../api/axios.js';
import { useAuth } from '../../context/AuthContext.jsx';
import Modal from '../../components/ui/Modal.jsx';
import Button from '../../components/ui/Button.jsx';

const tabs = [{ key: 'whatsapp', label: 'WhatsApp Messages', icon: MessageCircle }, { key: 'concern', label: 'Concern Library', icon: BookOpen }];
const inputClass = 'mt-2 w-full rounded-lg border border-cardline bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-sage/30';
const messageOf = error => error.response?.data?.message || 'Unable to complete this action. Please try again.';

export default function ConcernLibrary() {
  const { user } = useAuth();
  const canManage = ['admin', 'manager'].includes(user?.role);
  const [tab, setTab] = useState('whatsapp');
  const [entries, setEntries] = useState([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [copied, setCopied] = useState('');
  const timer = useRef();
  const load = async () => {
    setLoading(true); setError('');
    try { const { data } = await api.get('/concern-library', { skipCache: true }); setEntries(data.entries); }
    catch (err) { setError(messageOf(err)); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); return () => clearTimeout(timer.current); }, []);
  const source = entries.filter(item => item.kind === tab);
  const categories = [...new Set(source.map(item => item.category).filter(Boolean))].sort();
  const rows = source.filter(item => (!category || category === item.category) && `${item.title} ${item.body} ${item.category}`.toLowerCase().includes(query.trim().toLowerCase()));
  const openEditor = item => { setFormError(''); setEditor(item || { kind: tab, title: '', category: '', body: '' }); };
  const save = async event => {
    event.preventDefault();
    if (!editor.title.trim() || !editor.body.trim()) { setFormError('Please fill in the title and content.'); return; }
    setSaving(true); setFormError('');
    try {
      const payload = { kind: editor.kind, title: editor.title, category: editor.category, body: editor.body };
      const { data } = editor._id ? await api.put(`/concern-library/${editor._id}`, payload) : await api.post('/concern-library', payload);
      setEntries(old => [data.entry, ...old.filter(item => item._id !== data.entry._id)]);
      setEditor(null);
    } catch (err) { setFormError(messageOf(err)); }
    finally { setSaving(false); }
  };
  const remove = async () => {
    setSaving(true); setFormError('');
    try { await api.delete(`/concern-library/${deleting._id}`); setEntries(old => old.filter(item => item._id !== deleting._id)); setDeleting(null); }
    catch (err) { setFormError(messageOf(err)); }
    finally { setSaving(false); }
  };
  const copy = async item => {
    try { await navigator.clipboard.writeText(item.body); clearTimeout(timer.current); setCopied(item._id); timer.current = setTimeout(() => setCopied(''), 2000); }
    catch { setError('Copy failed. Please select the text and copy it manually.'); }
  };
  const isMessage = tab === 'whatsapp';
  return <div className="w-full min-w-0 space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-4"><div className="rounded-2xl bg-sage/10 p-3 text-sage"><BookOpen size={28} /></div><div><p className="mb-1 text-xs font-semibold uppercase tracking-widest text-sage">PCC & Care Team</p><h1 className="text-2xl font-semibold text-charcoal">Concern Library</h1><p className="mt-1 text-sm text-charcoal/60">Shared messages and answers, ready when you need them.</p></div></div>
      {canManage && <Button onClick={() => openEditor()}><Plus size={17} />{isMessage ? 'Add message' : 'Add concern'}</Button>}
    </header>
    <div className="overflow-hidden rounded-2xl border border-cardline bg-white shadow-sm">
      <div role="tablist" aria-label="Library sections" className="flex border-b border-cardline bg-offwhite-100 p-2 gap-2">
        {tabs.map(({ key, label, icon: Icon }, index) => <button key={key} id={`tab-${key}`} role="tab" aria-controls="library-panel" aria-selected={tab === key} tabIndex={tab === key ? 0 : -1}
          onKeyDown={event => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) { event.preventDefault(); const next = tabs[event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - index].key; setTab(next); setCategory(''); document.getElementById(`tab-${next}`)?.focus(); } }}
          onClick={() => { setTab(key); setCategory(''); }} className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-3 text-sm font-semibold transition sm:flex-none ${tab === key ? 'bg-white text-teal-800 shadow-sm ring-1 ring-cardline' : 'text-charcoal/60 hover:bg-white/60'}`}><Icon size={18} /><span>{label}</span><span className="rounded-full bg-sage/10 px-2 py-0.5 text-xs">{entries.filter(item => item.kind === key).length}</span></button>)}
      </div>
      <div className="flex flex-wrap gap-3 p-4 sm:p-5"><div className="relative min-w-0 basis-full sm:basis-0 flex-1"><Search size={18} className="absolute left-3 top-3 text-charcoal/40" /><input aria-label="Search library" placeholder={isMessage ? 'Search messages...' : 'Search questions or answers...'} value={query} onChange={e => setQuery(e.target.value)} className="h-11 w-full rounded-lg border border-cardline bg-offwhite-100 pl-10 pr-3 text-sm" /></div><select aria-label="Filter category" value={category} onChange={e => setCategory(e.target.value)} className="h-11 max-w-full rounded-lg border border-cardline bg-white px-3 text-sm"><option value="">All categories</option>{categories.map(item => <option key={item}>{item}</option>)}</select><Button variant="outline" onClick={load} disabled={loading} aria-label="Refresh library"><RefreshCw size={16} className={loading ? 'animate-spin' : ''} /></Button></div>
    </div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <section id="library-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
      {loading ? <p className="py-16 text-center text-charcoal/60">Loading library...</p> : !rows.length ? <div className="rounded-2xl border border-dashed border-cardline bg-white/60 px-5 py-8 sm:py-10 text-center"><div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-sage/10 text-sage">{isMessage ? <MessageCircle size={30} /> : <BookOpen size={30} />}</div><h2 className="text-lg font-semibold">{query || category ? 'No matching entries' : isMessage ? 'No WhatsApp messages yet' : 'No concerns added yet'}</h2><p className="mx-auto mb-5 mt-2 max-w-md text-sm text-charcoal/60">{query || category ? 'Try another keyword or category.' : canManage ? 'Create your first entry to make it available to the care team.' : 'Messages and answers added by your manager will appear here.'}</p>{canManage && !query && !category && !error && <Button onClick={() => openEditor()}><Plus size={16} />{isMessage ? 'Create first message' : 'Add first concern'}</Button>}</div> : <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr))]">{rows.map(item => <article key={item._id} className="flex min-w-0 flex-col rounded-xl border border-cardline bg-white shadow-sm"><div className="border-b border-cardline p-5"><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-sage">{item.category || (isMessage ? 'WhatsApp message' : 'Question & answer')}</p><h2 className="break-words text-base font-semibold text-charcoal">{item.title}</h2></div><p className="flex-1 whitespace-pre-wrap break-words p-5 text-sm leading-7 text-charcoal/80">{item.body}</p><footer className="flex flex-wrap items-center justify-between gap-3 border-t border-cardline px-5 py-3"><span className="text-xs text-charcoal/50">{item.updatedByName ? `Updated by ${item.updatedByName}` : 'Team library'}</span><div className="flex items-center gap-2">{canManage && <><button className="rounded-lg p-2 text-charcoal/60 hover:bg-sage/10" aria-label={`Edit ${item.title}`} onClick={() => openEditor(item)}><Pencil size={16} /></button><button className="rounded-lg p-2 text-red-700 hover:bg-red-50" aria-label={`Delete ${item.title}`} onClick={() => { setDeleting(item); setFormError(''); }}><Trash2 size={16} /></button></>}<Button variant="outline" size="sm" onClick={() => copy(item)}>{copied === item._id ? <Check size={15} /> : <Copy size={15} />}<span aria-live="polite">{copied === item._id ? 'Copied' : isMessage ? 'Copy message' : 'Copy answer'}</span></Button></div></footer></article>)}</div>}
    </section>
    <Modal open={Boolean(editor)} onClose={() => !saving && setEditor(null)} title={`${editor?._id ? 'Edit' : 'Add'} ${editor?.kind === 'whatsapp' ? 'WhatsApp message' : 'concern'}`} className="max-w-xl">
      {editor && <form onSubmit={save} className="space-y-4"><label className="block text-sm font-medium">{editor.kind === 'whatsapp' ? 'Message title' : 'Question'} *<input autoFocus required maxLength={200} value={editor.title} onChange={e => setEditor({ ...editor, title: e.target.value })} className={inputClass} /></label><label className="block text-sm font-medium">Category <span className="font-normal text-charcoal/50">(optional)</span><input maxLength={80} list="library-categories" value={editor.category} onChange={e => setEditor({ ...editor, category: e.target.value })} className={inputClass} /><datalist id="library-categories">{categories.map(item => <option key={item} value={item} />)}</datalist></label><label className="block text-sm font-medium">{editor.kind === 'whatsapp' ? 'Message' : 'Answer'} *<textarea required maxLength={10000} rows={8} value={editor.body} onChange={e => setEditor({ ...editor, body: e.target.value })} className={`${inputClass} resize-y leading-6`} /></label>{formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}<div className="flex justify-end gap-3 border-t border-cardline pt-4"><Button variant="outline" disabled={saving} onClick={() => setEditor(null)}>Cancel</Button><Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save entry'}</Button></div></form>}
    </Modal>
    <Modal open={Boolean(deleting)} onClose={() => !saving && setDeleting(null)} title="Delete entry?">
      <p className="mb-4 break-words text-sm text-charcoal/70">“{deleting?.title}” will be removed from the shared library for everyone.</p>{formError && <p role="alert" className="mb-4 text-sm text-red-700">{formError}</p>}<div className="flex justify-end gap-3"><Button variant="outline" disabled={saving} onClick={() => setDeleting(null)}>Cancel</Button><Button variant="danger" disabled={saving} onClick={remove}>{saving ? 'Deleting...' : 'Delete entry'}</Button></div>
    </Modal>
  </div>;
}
