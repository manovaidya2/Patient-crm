import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useStaleState from '../../hooks/useStaleState.js';
import useLastCopyGuard from '../../hooks/useLastCopyGuard.js';
import useLiveEvent from '../../api/useLiveEvent.js';
import { touches, joiner } from '../../api/recordsChanged.js';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { Clapperboard } from 'lucide-react';
import { ArrowLeft, AlertTriangle, Check, X, Plus, IndianRupee, History, Paperclip, Inbox, ChevronDown, FileText, CalendarClock, HeartHandshake, Pencil, PackageCheck, PhoneCall, PhoneIncoming, PhoneOutgoing, Play, MessageSquarePlus, MessageSquareText, Send, CheckCircle2, Clock, Trash2, UserX, RotateCcw, UserRound, ClipboardList, Layers } from 'lucide-react';
import PatientPurchaseOrders from '../../components/purchaseOrders/PatientPurchaseOrders.jsx';
import BookNextAppointment from '../../components/patients/BookNextAppointment.jsx';
import MedicineSupplyByPo from '../../components/purchaseOrders/MedicineSupplyByPo.jsx';
import PhasePoPayments from '../../components/purchaseOrders/PhasePoPayments.jsx';
import PaymentCancelAlerts from '../../components/payments/PaymentCancelAlerts.jsx';
import SessionOutcomeModal, { OUTCOME_LABELS } from '../../components/patients/SessionOutcomeModal.jsx';
import SplitRows, { emptySplitRows, splitTotal, splitsPayload, splitRowsFrom } from '../../components/payments/SplitRows.jsx';
import CardChargeField, { CARD_MODE, isOnlineLike, cardAmountOf, cardChargeToSend, cardFormFrom } from '../../components/payments/CardChargeField.jsx';
import UtrRows, { emptyUtrRow, isMultiUtr, utrTotal, utrEntriesPayload, utrRowsFrom } from '../../components/payments/UtrRows.jsx';
import api from '../../api/axios.js';
import Card from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Input from '../../components/ui/Input.jsx';
import Modal from '../../components/ui/Modal.jsx';
import EditableField from '../../components/ui/EditableField.jsx';
import Drawer from '../../components/ui/Drawer.jsx';
import DictationButton from '../../components/ui/DictationButton.jsx';
import QueryCard from '../../components/advice/QueryCard.jsx';
import { QueryImagePicker, queryForm } from '../../components/advice/QueryImages.jsx';
import RefundImages from '../../components/RefundImages.jsx';
import PatientBillPanel from '../../components/PatientBillPanel.jsx';
import PatientPhoneCalls from '../../components/calls/PatientPhoneCalls.jsx';
import { PaperCompletionForm, createEmptyCompletionForm, flattenCompletionSummary, getCompletionPdfHtml } from '../../components/CompletionPaperForm.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { ALL_PATIENT_CATEGORIES, CATEGORY_LABELS, PATIENT_CATEGORIES } from '../../constants/patientCategories.js';
import { STAGES, STAGE_LABELS, STAGE_STATUS_OPTIONS } from '../../constants/treatmentStages.js';
import { PAYMENT_MODES, PAYMENT_MODE_OPTIONS } from '../../constants/paymentModes.js';
import { PATIENT_PCC_CHANGE_ROLES, ROLES, isAdminLike, roleAllowed } from '../../constants/roles.js';
import { DISPLAY_STATUS_BADGE_TONE } from '../../constants/scheduleStatuses.js';
import PatientCareCard from '../../components/care/PatientCareCard.jsx';
import { CompactAttachments, SelectedAttachments, appendSelectedFiles, removeSelectedFile } from '../../components/ui/Attachments.jsx';

const STAGE_OPTIONS = STAGES.map((n) => ({ value: n, label: STAGE_LABELS[n] }));
const YES_NO_OPTIONS = [
  { value: 'false', label: 'No' },
  { value: 'true', label: 'Yes' },
];

const toDateInputValue = (value) => (value ? String(value).slice(0, 10) : '');
// The day a phase's medicine starts (filled by the PCC after the explanation; older cases: the treatment start).
const medicineStartOf = (stage) => stage?.transit?.medicineStartDate || stage?.transit?.activatedAt || null;
const istDay = (value) => (value ? new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : '');

const isDateTodayOrPast = (value) => {
  const dateValue = toDateInputValue(value);
  if (!dateValue) return false;
  const today = new Date();
  const todayValue = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0'),
  ].join('-');
  return dateValue <= todayValue;
};

const statusStyles = {
  not_started: 'bg-offwhite-200 border-cardline text-charcoal/60',
  in_progress: 'bg-[#9C6B2E]/10 border-[#9C6B2E]/25 text-[#9C6B2E]',
  completed: 'bg-sage-muted/25 border-sage-muted text-sage',
};

// Static files (payment screenshots) are served from the API's root, not under /api
const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const SERVER_BASE = API_BASE.replace(/\/api\/?$/, '');

const formatMoney = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

const formatDate = (iso) =>
  new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

const formatDateTime = (iso) =>
  new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const padDatePart = (value) => String(value).padStart(2, '0');

const toDateTimeLocalValue = (value) => {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}-${padDatePart(date.getDate())}T${padDatePart(date.getHours())}:${padDatePart(date.getMinutes())}`;
};

const dateTimeLocalToIso = (value) => {
  if (!value) return '';
  const [datePart, timePart = '00:00'] = String(value).split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [hour, minute] = timePart.split(':').map(Number);
  if (!year || !month || !day || Number.isNaN(hour) || Number.isNaN(minute)) return value;
  return new Date(year, month - 1, day, hour, minute, 0, 0).toISOString();
};

const formatCompactDateTime = (iso) =>
  new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

const formatDuration = (seconds = 0, fallback = '') => {
  const total = Number(seconds || 0);
  if (!total) return fallback || '0s';
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return mins ? `${mins}:${String(secs).padStart(2, '0')}` : `${secs}s`;
};

const formatRole = (role) =>
  role
    ? role
        .split('_')
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ')
    : 'System';

const isClosedScheduleStatus = (status) => ['done', 'done_late', 'cancelled'].includes(status);

const sortScheduleEntries = (entries = []) =>
  [...entries].sort((a, b) => {
    const aClosed = isClosedScheduleStatus(a.displayStatus);
    const bClosed = isClosedScheduleStatus(b.displayStatus);
    if (aClosed !== bClosed) return aClosed ? 1 : -1;

    const aTime = new Date(aClosed ? a.completedAt || a.dateTime : a.dateTime).getTime();
    const bTime = new Date(bClosed ? b.completedAt || b.dateTime : b.dateTime).getTime();
    return aClosed ? bTime - aTime : aTime - bTime;
  });

const isIncomingCall = (type = '') => type.toLowerCase().includes('incoming');

const recordingSource = (call) => (call.recordingFileUrl ? `${SERVER_BASE}${call.recordingFileUrl}` : '');

const callActivityActions = new Set(['Call data received', 'Call data updated', 'Call recording updated']);

const mergeTimelineEntries = (activityEntries = [], callLogs = []) =>
  [
    ...activityEntries
      .filter((entry) => !(callLogs.length && callActivityActions.has(entry.action)))
      .map((entry) => ({
        kind: 'activity',
        id: `activity-${entry.id}`,
        time: entry.createdAt,
        entry,
      })),
    ...callLogs.map((call) => ({
      kind: 'call',
      id: `call-${call.id}`,
      time: call.actionCreationTime || call.createdAt,
      call,
    })),
  ].sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0));

// The purchase order paper this phase was started with: the paper image(s) and the main PO details. The money lines are
// worked out from this phase's payments, so they change as payments are added, approved or refunded.
const PoPaperCard = ({ poPaper, stage, canAdd, onAddImages }) => {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  if (!poPaper) return null;
  const addImages = async (event) => {
    const chosen = [...(event.target.files || [])];
    event.target.value = '';
    if (!chosen.length) return;
    setUploading(true); setUploadError('');
    try { await onAddImages(chosen); } catch (err) { setUploadError(err.response?.data?.message || 'Image could not be added'); } finally { setUploading(false); }
  };
  const pending = (stage.payments || []).filter((pay) => pay.approvalStatus === 'pending').reduce((sum, pay) => sum + Number(pay.amount || 0), 0);
  const money = [
    ['PO value', stage.totalAmount],
    ['Part payment (paid so far)', stage.amountPaid],
    ...(pending > 0 ? [['Awaiting accounts approval', pending]] : []),
    ['Outstanding', stage.remainingAmount],
  ];
  return (
    <details open className="border-t border-cardline">
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm font-bold text-charcoal">
        <span>PO Paper{poPaper.poNo ? ` · ${poPaper.poNo}` : ''}</span>
        <span className="text-xs font-normal text-charcoal/55">{poPaper.savedByName ? `Filled by ${poPaper.savedByName}` : ''}{poPaper.savedAt ? ` · ${formatDate(poPaper.savedAt)}` : ''}</span>
      </summary>
      <div className="space-y-4 px-4 pb-4">
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-cardline bg-cardline sm:grid-cols-4">
          {money.map(([label, value]) => (
            <div key={label} className="bg-offwhite-100 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-charcoal/50">{label}</p>
              <p className="mt-0.5 text-sm font-bold text-charcoal">{formatMoney(value)}</p>
            </div>
          ))}
        </div>
        {poPaper.details.length > 0 && (
          <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-cardline bg-cardline sm:grid-cols-2 lg:grid-cols-4">
            {poPaper.details.map((item) => (
              <div key={item.label} className="bg-offwhite-100 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-charcoal/50">{item.label}</p>
                <p className="mt-0.5 break-words text-sm font-bold text-charcoal">{item.value}</p>
              </div>
            ))}
          </div>
        )}
        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-charcoal/55">PO paper image</p>
          {poPaper.images.length ? (
            <div className="flex flex-wrap gap-2">
              {poPaper.images.map((file) => (
                <a key={file.url} href={`${SERVER_BASE}${file.url}`} target="_blank" rel="noreferrer" title={file.fileName} className="block overflow-hidden rounded-lg border border-cardline bg-white">
                  <img src={`${SERVER_BASE}${file.url}`} alt={file.fileName || 'PO paper'} className="h-32 w-auto max-w-[220px] object-cover" loading="lazy" />
                </a>
              ))}
            </div>
          ) : <p className="text-sm italic text-charcoal/40">No PO paper image uploaded</p>}
          {canAdd && (
            <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-cardline bg-offwhite-200 px-3 py-1.5 text-xs font-semibold text-sage hover:border-sage/60">
              <Paperclip size={13} />{uploading ? 'Uploading...' : 'Add PO paper image'}
              <input type="file" accept="image/*" multiple className="hidden" disabled={uploading} onChange={addImages} />
            </label>
          )}
          {uploadError && <p className="mt-1 text-xs text-red-700">{uploadError}</p>}
        </div>
      </div>
    </details>
  );
};

const FileLinks = ({ files = [], fallbackUrl, fallbackName = 'View file', label = 'Files', deleteUrl = '', onDeleted }) => (
  <CompactAttachments files={files} fallbackUrl={fallbackUrl} fallbackName={fallbackName} label={label} deleteUrl={deleteUrl} onDeleted={onDeleted} />
);

// The mode choices of the payment forms. "Card" is a payment made fully by card: the server saves it as online +
// "paid by card", and its card charge is typed in its own box (never in the amount).
const PAYMENT_FORM_MODES = [PAYMENT_MODE_OPTIONS[0], PAYMENT_MODE_OPTIONS[1], { value: CARD_MODE, label: 'Card' }, PAYMENT_MODE_OPTIONS[2]];

const emptyPaymentForm = {
  amount: '',
  cardCharge: '',
  utrRows: [emptyUtrRow()],
  splitRows: emptySplitRows(),
  date: new Date().toISOString().slice(0, 10),
  paymentMode: PAYMENT_MODES.ONLINE,
  payToBank: '',
  utr: '',
  transactionId: '',
  receivedBy: '',
  notes: '',
};

// Small box matching EditableField's look; clicking "+ Add" opens a Modal with the full payment form.
const AddPaymentField = ({ onAdd, extra = null, trigger = null }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(emptyPaymentForm);
  const [files, setFiles] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [banks, setBanks] = useState([]);

  useEffect(() => {
    const fetchBanks = async () => {
      try {
        const { data } = await api.get('/banks', { params: { active: 'true' } });
        setBanks(data.banks || []);
      } catch {
        setBanks([]);
      }
    };
    fetchBanks();
  }, []);

  const openModal = () => {
    setForm(emptyPaymentForm);
    setFiles([]);
    setError('');
    setModalOpen(true);
  };

  const multiUtr = isOnlineLike(form.paymentMode) && isMultiUtr(form.utrRows);
  // The part paid by card (all of a "Card" payment, the card parts of a split): its charge is kept apart from the amount.
  const cardAmountNow = cardAmountOf({ mode: form.paymentMode, amount: multiUtr ? utrTotal(form.utrRows) : form.amount, splitRows: form.splitRows });
  const handleSubmit = async (e) => {
    e.preventDefault();
    const isSplit = form.paymentMode === PAYMENT_MODES.SPLIT;
    const amt = isSplit ? splitTotal(form.splitRows) : multiUtr ? utrTotal(form.utrRows) : Number(form.amount);
    if (!amt || amt <= 0) {
      setError(isSplit ? 'Enter the amount of each part' : multiUtr ? 'Enter the amount of each UTR' : 'Enter a valid amount');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const first = form.utrRows[0] || {};
      await onAdd({ ...form, amount: amt, utr: first.utr || '', transactionId: first.transactionId || '', utrEntries: multiUtr ? utrEntriesPayload(form.utrRows) : '', splits: isSplit ? splitsPayload(form.splitRows) : '', cardCharge: cardAmountNow > 0 ? cardChargeToSend(form.cardCharge, cardAmountNow) : '', files, ...(extra || {}) });
      setModalOpen(false);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not add payment');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {trigger ? trigger(openModal) : (
      <div className="bg-offwhite-100 p-4">
        <p className="text-[11px] uppercase tracking-wide font-semibold text-charcoal/55">Add Payment</p>
        <button
          onClick={openModal}
          className="mt-1 flex items-center gap-1 text-sm font-bold text-sage hover:text-sage"
        >
          <Plus size={14} /> Add
        </button>
      </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={extra?.poNumber ? `Add Payment · ${extra.poNumber}` : 'Add Payment'}>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <div className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]">{error}</div>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              id="paymentAmount"
              type="number"
              min="0"
              label={form.paymentMode === PAYMENT_MODES.SPLIT ? 'Amount (total of the parts)' : multiUtr ? 'Amount (total of UTRs)' : form.paymentMode === CARD_MODE ? 'Amount (without card charge)' : 'Amount'}
              placeholder="0"
              value={form.paymentMode === PAYMENT_MODES.SPLIT ? splitTotal(form.splitRows) : multiUtr ? utrTotal(form.utrRows) : form.amount}
              disabled={multiUtr || form.paymentMode === PAYMENT_MODES.SPLIT}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
            />
            <Input
              id="paidDate"
              type="date"
              label="Paid Date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-charcoal mb-1.5">Payment Mode</label>
            <div className="flex gap-2">
              {PAYMENT_FORM_MODES.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setForm({ ...form, paymentMode: opt.value })}
                  className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition ${form.paymentMode === opt.value
                      ? 'bg-sage border-sage text-offwhite-100'
                      : 'bg-offwhite-200 border-cardline text-charcoal/60 hover:border-sage'
                    }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {form.paymentMode !== PAYMENT_MODES.CASH ? (
            <>
              <div>
                <label className="block text-sm font-medium text-charcoal mb-1.5">Pay to Bank (optional)</label>
                <select
                  value={form.payToBank}
                  onChange={(e) => setForm({ ...form, payToBank: e.target.value })}
                  className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20"
                >
                  <option value="">{banks.length ? 'Select bank (optional)' : 'No active bank added'}</option>
                  {banks.map((bank) => <option key={bank.id} value={bank.id}>{bank.displayName || bank.name}</option>)}
                </select>
              </div>
              {form.paymentMode === PAYMENT_MODES.SPLIT
                ? <SplitRows idPrefix="split" rows={form.splitRows} onChange={(splitRows) => setForm({ ...form, splitRows })} />
                : <UtrRows idPrefix="utr" rows={form.utrRows} onChange={(utrRows) => setForm({ ...form, utrRows })} />}
              {(cardAmountNow > 0 || form.paymentMode === CARD_MODE) && (
                <CardChargeField id={"paymentCardCharge"} cardAmount={cardAmountNow} value={form.cardCharge ?? ''} onChange={(cardCharge) => setForm((current) => ({ ...current, cardCharge }))} inputClass="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20" labelClass="block text-sm font-medium text-charcoal mb-1.5" />
              )}
            </>
          ) : (
            <Input
              id="receivedBy"
              label="Received By"
              placeholder="Name of person who received the cash"
              value={form.receivedBy}
              onChange={(e) => setForm({ ...form, receivedBy: e.target.value })}
            />
          )}

          <div>
            <label htmlFor="paymentNotes" className="block text-sm font-medium text-charcoal mb-1.5">Notes (optional)</label>
            <textarea
              id="paymentNotes"
              rows={3}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Add any payment-related note"
              className="w-full resize-y rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal placeholder:text-charcoal/40 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-charcoal mb-1.5">Screenshot (optional)</label>
            <label
              htmlFor="paymentScreenshot"
              className="inline-flex items-center gap-1.5 text-sm text-sage hover:text-sage cursor-pointer rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5"
            >
              <Paperclip size={14} />
              <span className="truncate">Attach screenshots</span>
            </label>
            <input
              type="file"
              accept="image/*"
              multiple
              id="paymentScreenshot"
              onChange={(e) => appendSelectedFiles(setFiles, e.target.files)}
              className="hidden"
            />
            <label
              htmlFor="paymentScreenshotCamera"
              className="ml-2 inline-flex items-center gap-1.5 text-sm text-sage hover:text-sage cursor-pointer rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5"
            >
              <Paperclip size={14} />
              Camera
            </label>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              id="paymentScreenshotCamera"
              onChange={(e) => appendSelectedFiles(setFiles, e.target.files)}
              className="hidden"
            />
            <SelectedAttachments files={files} onRemove={(index) => removeSelectedFile(setFiles, index)} />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Add Payment'}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
};

// Small box matching EditableField's look — upload a patient-record file for the stage,
// and once uploaded, the same box shows the file name and opens it on click.
const EditPaymentButton = ({ payment, onSave }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(emptyPaymentForm);
  const [files, setFiles] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [banks, setBanks] = useState([]);

  useEffect(() => {
    const fetchBanks = async () => {
      try {
        const { data } = await api.get('/banks', { params: { active: 'true' } });
        setBanks(data.banks || []);
      } catch {
        setBanks([]);
      }
    };
    fetchBanks();
  }, []);

  const openModal = () => {
    setForm({
      amount: payment.amount || '',
      date: payment.date ? String(payment.date).slice(0, 10) : new Date().toISOString().slice(0, 10),
      ...cardFormFrom(payment),
      payToBank: payment.payToBank || '',
      utr: payment.utr || '',
      transactionId: payment.transactionId || '',
      utrRows: utrRowsFrom(payment),
      splitRows: splitRowsFrom(payment),
      receivedBy: payment.receivedBy || '',
      notes: payment.notes || '',
    });
    setFiles([]);
    setError('');
    setModalOpen(true);
  };

  const multiUtr = isOnlineLike(form.paymentMode) && isMultiUtr(form.utrRows);
  // The part paid by card (all of a "Card" payment, the card parts of a split): its charge is kept apart from the amount.
  const cardAmountNow = cardAmountOf({ mode: form.paymentMode, amount: multiUtr ? utrTotal(form.utrRows) : form.amount, splitRows: form.splitRows });
  const handleSubmit = async (e) => {
    e.preventDefault();
    const isSplit = form.paymentMode === PAYMENT_MODES.SPLIT;
    const amt = isSplit ? splitTotal(form.splitRows) : multiUtr ? utrTotal(form.utrRows) : Number(form.amount);
    if (!amt || amt <= 0) {
      setError(isSplit ? 'Enter the amount of each part' : multiUtr ? 'Enter the amount of each UTR' : 'Enter a valid amount');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const first = form.utrRows?.[0] || {};
      await onSave(payment.id, { ...form, amount: amt, utr: first.utr || '', transactionId: first.transactionId || '', utrEntries: multiUtr ? utrEntriesPayload(form.utrRows) : '', splits: isSplit ? splitsPayload(form.splitRows) : '', cardCharge: cardAmountNow > 0 ? cardChargeToSend(form.cardCharge, cardAmountNow) : '', files });
      setModalOpen(false);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not update payment');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-sage hover:bg-sage-muted/25"
      >
        <Pencil size={12} /> Edit
      </button>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Edit Payment">
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <div className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]">{error}</div>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              id={`editPaymentAmount-${payment.id}`}
              type="number"
              min="0"
              label={form.paymentMode === PAYMENT_MODES.SPLIT ? 'Amount (total of the parts)' : multiUtr ? 'Amount (total of UTRs)' : form.paymentMode === CARD_MODE ? 'Amount (without card charge)' : 'Amount'}
              placeholder="0"
              value={form.paymentMode === PAYMENT_MODES.SPLIT ? splitTotal(form.splitRows) : multiUtr ? utrTotal(form.utrRows) : form.amount}
              disabled={multiUtr || form.paymentMode === PAYMENT_MODES.SPLIT}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
            />
            <Input
              id={`editPaidDate-${payment.id}`}
              type="date"
              label="Paid Date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-charcoal mb-1.5">Payment Mode</label>
            <div className="flex gap-2">
              {PAYMENT_FORM_MODES.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setForm({ ...form, paymentMode: opt.value })}
                  className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition ${form.paymentMode === opt.value
                      ? 'bg-sage border-sage text-offwhite-100'
                      : 'bg-offwhite-200 border-cardline text-charcoal/60 hover:border-sage'
                    }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {form.paymentMode !== PAYMENT_MODES.CASH ? (
            <>
              <div>
                <label className="block text-sm font-medium text-charcoal mb-1.5">Pay to Bank (optional)</label>
                <select
                  value={form.payToBank}
                  onChange={(e) => setForm({ ...form, payToBank: e.target.value })}
                  className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20"
                >
                  <option value="">{banks.length ? 'Select bank (optional)' : 'No active bank added'}</option>
                  {banks.map((bank) => <option key={bank.id} value={bank.id}>{bank.displayName || bank.name}</option>)}
                </select>
              </div>
              {form.paymentMode === PAYMENT_MODES.SPLIT
                ? <SplitRows idPrefix="editSplit" rows={form.splitRows} onChange={(splitRows) => setForm({ ...form, splitRows })} />
                : <UtrRows idPrefix="editUtr" rows={form.utrRows} onChange={(utrRows) => setForm({ ...form, utrRows })} />}
              {(cardAmountNow > 0 || form.paymentMode === CARD_MODE) && (
                <CardChargeField id={`editPaymentCardCharge-${payment.id}`} cardAmount={cardAmountNow} value={form.cardCharge ?? ''} onChange={(cardCharge) => setForm((current) => ({ ...current, cardCharge }))} inputClass="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20" labelClass="block text-sm font-medium text-charcoal mb-1.5" />
              )}
            </>
          ) : (
            <Input
              id={`editReceivedBy-${payment.id}`}
              label="Received By"
              placeholder="Name of person who received the cash"
              value={form.receivedBy}
              onChange={(e) => setForm({ ...form, receivedBy: e.target.value })}
            />
          )}

          <div>
            <label htmlFor={`editPaymentNotes-${payment.id}`} className="block text-sm font-medium text-charcoal mb-1.5">Notes (optional)</label>
            <textarea
              id={`editPaymentNotes-${payment.id}`}
              rows={3}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Add any payment-related note"
              className="w-full resize-y rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal placeholder:text-charcoal/40 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-charcoal mb-1.5">Screenshot (optional)</label>
            <label
              htmlFor={`editPaymentScreenshot-${payment.id}`}
              className="inline-flex items-center gap-1.5 text-sm text-sage hover:text-sage cursor-pointer rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5"
            >
              <Paperclip size={14} />
              <span className="truncate">{payment.screenshotUrl ? 'Add screenshots' : 'Attach screenshots'}</span>
            </label>
            <input
              id={`editPaymentScreenshot-${payment.id}`}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => appendSelectedFiles(setFiles, e.target.files)}
              className="hidden"
            />
            <label
              htmlFor={`editPaymentScreenshotCamera-${payment.id}`}
              className="ml-2 inline-flex items-center gap-1.5 text-sm text-sage hover:text-sage cursor-pointer rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5"
            >
              <Paperclip size={14} />
              Camera
            </label>
            <input
              id={`editPaymentScreenshotCamera-${payment.id}`}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => appendSelectedFiles(setFiles, e.target.files)}
              className="hidden"
            />
            <SelectedAttachments files={files} onRemove={(index) => removeSelectedFile(setFiles, index)} />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : 'Save Payment'}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
};

const HeaderEditButton = ({ label, value, onSave, readOnly = false, type = 'text', options = [] }) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const startEdit = () => {
    if (readOnly) return;
    setDraft(value || '');
    setError('');
    setOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onSave(draft);
      setOpen(false);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  if (readOnly) return null;

  return (
    <>
      <button
        type="button"
        onClick={startEdit}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-cardline bg-offwhite-200 text-sage shadow-sm hover:bg-sage-muted/20 hover:text-charcoal"
        title={`Edit ${label}`}
      >
        <Pencil size={14} />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Edit ${label}`} className="max-w-sm">
        <form onSubmit={handleSave} className="space-y-4">
          {type === 'select' ? (
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-charcoal/55">{label}</span>
              <select
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3 py-2 text-sm font-semibold text-charcoal outline-none focus:border-sage"
              >
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <Input label={label} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
          )}
          {error && <p className="text-xs font-semibold text-[#8C3B2E]">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
};

// Once the medicine department has made it (or it is already on its way), only Admin can still update the request.
const MEDICINE_DONE_STATUSES = ['made', 'sent_to_courier'];

// Create / update form for one medicine request — shared by "New Request" and each row's "Update Request".
const MedicineRequestModal = ({ open, onClose, request, onRequest }) => {
  const [medicines, setMedicines] = useState('');
  const [notes, setNotes] = useState('');
  const [files, setFiles] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setMedicines(request?.medicines || '');
    setNotes(request?.notes || '');
    setFiles([]);
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onRequest({ medicines, notes, files });
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not send medicine request');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Request Medicine">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <div className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]">{error}</div>}
        <div>
          <label className="block text-sm font-medium text-charcoal mb-1.5">Medicine Details (optional)</label>
          <textarea
            rows={4}
            value={medicines}
            onChange={(e) => setMedicines(e.target.value)}
            placeholder="Medicine names, quantity, dose..."
            className="w-full resize-none rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal placeholder:text-charcoal/40 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-charcoal mb-1.5">Notes</label>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional notes for medicine department"
            className="w-full resize-none rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal placeholder:text-charcoal/40 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-charcoal mb-1.5">Prescription (optional)</label>
          <p className="mb-1.5 text-xs text-charcoal/60">Not needed: the Medicine Department reads the patient's whole file from the Records Room.</p>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-sage hover:text-sage">
            <Paperclip size={14} />
            <span className="truncate">Attach prescriptions</span>
            <input type="file" accept="image/*,.pdf,.doc,.docx" multiple onChange={(e) => appendSelectedFiles(setFiles, e.target.files)} className="hidden" />
          </label>
          <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-sage hover:text-sage">
            <Paperclip size={14} />
            Camera
            <input type="file" accept="image/*" capture="environment" onChange={(e) => appendSelectedFiles(setFiles, e.target.files)} className="hidden" />
          </label>
          <SelectedAttachments files={files} onRemove={(index) => removeSelectedFile(setFiles, index)} />
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Sending...' : 'Send Request'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

// One medicine request as a compact collapsible row — summary always visible,
// full medicine / packaging / courier detail only when expanded.
const MedicineRequestRow = ({ request, label, canRequest, onRequest, deleteUrl, onAttachmentDeleted }) => {
  const [open, setOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <div className="rounded-lg border border-cardline bg-offwhite-100">
      <div className="flex flex-col items-start sm:flex-row sm:items-center justify-between gap-3 px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="flex min-w-0 w-full sm:w-auto flex-1 items-center gap-2 sm:gap-3 text-left"
          aria-expanded={open}
        >
          <ChevronDown size={16} className={`shrink-0 text-sage transition-transform ${open ? 'rotate-180' : ''}`} />
          <div className="min-w-0">
            <p className="text-sm font-bold text-charcoal">
              {label}
              {request?.poNumber && <span className="ml-2 rounded-full bg-[#E9EFE9] px-2 py-0.5 font-mono text-[11px] font-bold text-sage">{request.poNumber}</span>}
              <span className="block sm:inline sm:ml-2 text-sm font-semibold text-sage">{request?.statusLabel || 'Not Requested'}</span>
            </p>
            <p className="mt-0.5 truncate text-xs text-charcoal/55">
              {request?.requestedAt ? formatDateTime(request.requestedAt) : '-'}
              {request?.medicines ? ` · ${request.medicines.replace(/\s+/g, ' ')}` : ''}
            </p>
          </div>
        </button>
        {canRequest && (
          <Button size="sm" variant="outline" onClick={() => setModalOpen(true)} className="shrink-0">
            <Plus size={14} /> Update Request
          </Button>
        )}
      </div>

      {open && (
        <div className="grid gap-4 border-t border-cardline p-3.5 xl:grid-cols-[1fr_1fr_1.35fr]">
          <div className="rounded-lg border border-cardline bg-offwhite-200 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-charcoal/55">Medicines</p>
            <p className="mt-1 whitespace-pre-line text-sm text-charcoal">{request.medicines || '-'}</p>
            {request.notes && <p className="mt-2 whitespace-pre-line text-xs text-charcoal/60">{request.notes}</p>}
          </div>
          <div className="rounded-lg border border-cardline bg-offwhite-200 p-3.5 text-sm text-charcoal/70">
            <p>Requested by <span className="font-semibold text-charcoal">{request.requestedByName || '-'}</span></p>
            <p className="mt-1">Requested: {request.requestedAt ? formatDateTime(request.requestedAt) : '-'}</p>
            {request.inProcessAt && <p className="mt-1">In process: {formatDateTime(request.inProcessAt)}</p>}
            {request.madeAt && <p className="mt-1">Medicine made: {formatDateTime(request.madeAt)}</p>}
            {request.sentToCourierAt && <p className="mt-1">Sent to courier: {formatDateTime(request.sentToCourierAt)}</p>}
            {(request.packagedByName || request.chitsWrittenByName || request.lastMedicineCheckedByName) && (
              <div className="mt-2 rounded-lg border border-cardline bg-offwhite-100 px-3 py-2 text-xs text-charcoal/65">
                <p>Packaging by: <span className="font-semibold text-charcoal">{request.packagedByName || '-'}</span></p>
                <p className="mt-1">Chits written by: <span className="font-semibold text-charcoal">{request.chitsWrittenByName || '-'}</span></p>
                <p className="mt-1">Last checking by: <span className="font-semibold text-charcoal">{request.lastMedicineCheckedByName || '-'}</span></p>
                <p className="mt-1">Filled by: <span className="font-semibold text-charcoal">{request.packagingDetailsFilledByName || '-'}</span></p>
              </div>
            )}
            <FileLinks files={request.prescriptionFiles} fallbackUrl={request.prescriptionUrl} fallbackName={request.prescriptionFileName || 'Prescription'} label="Prescriptions" deleteUrl={deleteUrl} onDeleted={onAttachmentDeleted} />
            <FileLinks files={request.medicineImages} fallbackUrl={request.medicineImageUrl} fallbackName={request.medicineImageFileName || 'Medicine image'} label="Medicine Images" deleteUrl={deleteUrl} onDeleted={onAttachmentDeleted} />
          </div>
          <div className="rounded-lg border border-cardline bg-offwhite-200 p-3.5 text-sm text-charcoal/70">
            <p className="font-semibold text-charcoal">{request.courier?.deliveryMode === 'self' ? 'Self Pickup' : 'Courier'}</p>
            <p className="mt-1">Status: {request.courier?.deliveryMode === 'self' ? 'Delivered' : (request.courier?.statusLabel || 'Courier Pending')}</p>
            {request.courier?.deliveryMode !== 'self' && <p className="mt-1">Via: {request.courier?.courierPartner || '-'}</p>}
            {request.courier?.deliveryMode !== 'self' && <p className="mt-1">Tracking: {request.courier?.trackingNumber || '-'}</p>}
            <p className="mt-1">Receiver: {request.courier?.receiverName || '-'} {request.courier?.receiverPhone ? `(${request.courier.receiverPhone})` : ''}</p>
            {request.courier?.deliveryMode !== 'self' && <p className="mt-1">Courier paid by: {request.courier?.paymentPaidBy === 'client' ? 'Client' : 'Clinic'} - {formatMoney(request.courier?.paymentAmount || 0)}</p>}
            {request.courier?.deliveryMode !== 'self' && <p className="mt-1">Dispatched: {request.courier?.dispatchedAt ? formatDateTime(request.courier.dispatchedAt) : '-'}</p>}
            <p className="mt-1">Delivered: {request.courier?.deliveredAt ? formatDateTime(request.courier.deliveredAt) : '-'}</p>
            <p className="mt-1">Received by: {request.courier?.receivedByName || request.courier?.receiverName || '-'}</p>
            <FileLinks files={request.courier?.packageImages} fallbackUrl={request.courier?.packageImageUrl} fallbackName={request.courier?.packageImageFileName || 'Package image'} label={request.courier?.deliveryMode === 'self' ? 'Images' : 'Package Images'} deleteUrl={deleteUrl} onDeleted={onAttachmentDeleted} />
            <FileLinks files={request.courier?.deliveryProofImages} fallbackUrl={request.courier?.deliveryProofUrl} fallbackName={request.courier?.deliveryProofFileName || 'Delivery proof'} label={request.courier?.deliveryMode === 'self' ? 'Images' : 'Delivery Proofs'} deleteUrl={deleteUrl} onDeleted={onAttachmentDeleted} />
          </div>
        </div>
      )}

      <MedicineRequestModal open={modalOpen} onClose={() => setModalOpen(false)} request={request} onRequest={onRequest} />
    </div>
  );
};

// All of a phase's medicine requests in ONE card — the whole card collapses, and each
// request inside is its own collapsible row so several requests don't stack into
// several huge cards.
const MedicineRequestsSection = ({ requests = [], canRequest, isAdmin = false, onNewRequest, onUpdateRequest, deleteUrl, onAttachmentDeleted }) => {
  const [collapsed, setCollapsed] = useState(false);
  const [newModalOpen, setNewModalOpen] = useState(false);
  const total = requests.length;

  return (
    <Card className="mt-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-charcoal">
            <PackageCheck size={17} className="text-sage" /> Medicine & Courier Status
            {total > 0 && (
              <span className="rounded-full bg-sage-muted/25 px-2 py-0.5 text-[11px] font-bold text-sage">{total}</span>
            )}
          </h2>
          {total === 0 && <p className="mt-1 text-sm text-charcoal/55">Medicine request has not been sent yet.</p>}
        </div>
        <div className="flex items-center gap-2">
          {canRequest && (
            <Button size="sm" onClick={() => setNewModalOpen(true)}>
              <Plus size={14} /> New Request
            </Button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-sage hover:bg-sage-muted/20"
            aria-label={collapsed ? 'Expand medicine and courier status' : 'Collapse medicine and courier status'}
            title={collapsed ? 'Expand' : 'Collapse'}
          >
            <ChevronDown size={18} className={`transition-transform ${collapsed ? '' : 'rotate-180'}`} />
          </button>
        </div>
      </div>

      {!collapsed && total > 0 && (
        <div className="mt-4 space-y-2.5">
          {requests.map((request, index) => (
            <MedicineRequestRow
              key={request.id || index}
              request={request}
              label={`Request ${total - index}`}
              canRequest={canRequest && (isAdmin || !MEDICINE_DONE_STATUSES.includes(request.status))}
              onRequest={(payload) => onUpdateRequest(request, payload)}
              deleteUrl={deleteUrl}
              onAttachmentDeleted={onAttachmentDeleted}
            />
          ))}
        </div>
      )}

      <MedicineRequestModal
        open={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        onRequest={onNewRequest}
      />
    </Card>
  );
};

// Card used for both Follow-ups and Family Sessions on a patient's details page —
// lists scheduled entries with a status dropdown, and a Modal to schedule a new one.
const ScheduleCard = ({
  icon: Icon,
  title,
  entries,
  onAdd,
  onUpdateStatus,
  onUploadVideo,
  onDelete,
  onFetchNotes,
  onAddNote,
  onDeleteNote,
  canAdd = true,
  canUpdate = true,
  canEditEntries = false,
  canDeleteEntries = false,
  formType = 'followup_full',
  allowShortFollowUp = false,
  patient,
  stageNumber,
  onAttachmentDeleted,
  onNoteOutcome,
  canOpenPlan = false,
}) => {
  const completionPaperRef = useRef(null);
  const [collapsed, setCollapsed] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [dateTime, setDateTime] = useState('');
  const [notes, setNotes] = useState('');
  const [followUpType, setFollowUpType] = useState('normal');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deletingEntryId, setDeletingEntryId] = useState(null);

  const [doneModalOpen, setDoneModalOpen] = useState(false);
  const [doneEntryId, setDoneEntryId] = useState(null);
  const [doneEntry, setDoneEntry] = useState(null);
  const [doneName, setDoneName] = useState('');
  const [doneDetails, setDoneDetails] = useState('');
  const [trackerSubmissionUrl, setTrackerSubmissionUrl] = useState('');
  const [doneFiles, setDoneFiles] = useState([]);
  const [doneVideo, setDoneVideo] = useState(null);
  const [meetRecordingUrl, setMeetRecordingUrl] = useState('');
  const [doneForm, setDoneForm] = useState(() => createEmptyCompletionForm(formType));
  const [doneSaving, setDoneSaving] = useState(false);
  const [doneError, setDoneError] = useState('');
  const [recordingModalOpen, setRecordingModalOpen] = useState(false);
  const [recordingEntry, setRecordingEntry] = useState(null);
  const [recordingUrl, setRecordingUrl] = useState('');
  const [recordingSaving, setRecordingSaving] = useState(false);
  const [recordingError, setRecordingError] = useState('');
  const [rescheduleModalOpen, setRescheduleModalOpen] = useState(false);
  const [rescheduleEntry, setRescheduleEntry] = useState(null);
  const [rescheduleDateTime, setRescheduleDateTime] = useState('');
  const [rescheduleSaving, setRescheduleSaving] = useState(false);
  const [rescheduleError, setRescheduleError] = useState('');
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editEntry, setEditEntry] = useState(null);
  const [editDateTime, setEditDateTime] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editFollowUpType, setEditFollowUpType] = useState('normal');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelEntry, setCancelEntry] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelSaving, setCancelSaving] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [notesDrawerOpen, setNotesDrawerOpen] = useState(false);
  const [notesList, setNotesList] = useState([]);
  const [notesLoading, setNotesLoading] = useState(false);
  const [notesError, setNotesError] = useState('');
  const [noteText, setNoteText] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);

  const openModal = () => {
    setDateTime('');
    setNotes('');
    setFollowUpType('normal');
    setError('');
    setModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!dateTime) {
      setError('Pick a date & time');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onAdd({ dateTime: dateTimeLocalToIso(dateTime), notes, followUpType: (formType === 'followup_full' || allowShortFollowUp) ? followUpType : undefined });
      setModalOpen(false);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const openDoneModal = (entry) => {
    const defaultName = patient?.guardianName || patient?.relativeName || '';
    const phaseAgeText = (patient?.stages || []).find((s) => s.number === stageNumber)?.age || patient?.age || '';
    const filledOn = formatDateTime(new Date());
    const patientLine = [
      patient?.patientName,
      `ID: ${patient?.patientCode || `PT-${String(patient?.id || '').slice(-6).toUpperCase()}`}`,
      phaseAgeText ? `Age: ${phaseAgeText}` : '',
      defaultName ? `Parent/Relative: ${defaultName}` : '',
      patient?.number ? `${patient?.category === PATIENT_CATEGORIES.AUTISM_ADHD ? "Father's Number" : 'Phone Number'}: ${patient.number}` : '',
    ].filter(Boolean).join(' | ');
    const dateLine = [
      `Date: ${filledOn}`,
      `Phase: ${stageNumber || '-'}`,
    ].filter(Boolean).join(' | ');

    setDoneEntryId(entry.id);
    setDoneEntry({ ...entry, patientLine, dateLine });
    setDoneName('');
    setDoneDetails('');
    setTrackerSubmissionUrl('');
    setDoneFiles([]);
    setDoneVideo(null);
    setMeetRecordingUrl('');
    setDoneForm(createEmptyCompletionForm(formType));
    setDoneError('');
    setDoneModalOpen(true);
  };

  const handleDoneSubmit = async (e) => {
    e.preventDefault();
    const isShortFollowUp = doneEntry?.followUpType === 'sfs';
    const isTrackerFollowUp = doneEntry?.followUpType === 'tracker';
    const isVideoFollowUp = doneEntry?.followUpType === 'video';
    if (isVideoFollowUp && !doneVideo) {
      setDoneError('Select the requested video');
      return;
    }
    if (isVideoFollowUp && doneVideo.size > 300 * 1024 * 1024) {
      setDoneError('Video must be 300 MB or smaller before compression');
      return;
    }
    if (isShortFollowUp && allowShortFollowUp && !doneDetails.trim()) {
      setDoneError('Add a short follow-up note');
      return;
    }
    if (isShortFollowUp && !doneDetails.trim()) {
      if (!doneFiles.length) {
        setDoneError('Add a note or upload a photo/file');
        return;
      }
    }
    if (isTrackerFollowUp && !trackerSubmissionUrl.trim()) {
      setDoneError('Tracker submission link is required');
      return;
    }
    setDoneSaving(true);
    setDoneError('');
    try {
      if (isVideoFollowUp) {
        await onUploadVideo(doneEntryId, doneVideo);
        setDoneModalOpen(false);
        return;
      }
      const completionDetails = isShortFollowUp
        ? doneDetails.trim()
        : isTrackerFollowUp
          ? 'Tracker submitted'
          : flattenCompletionSummary(doneForm);
      await onUpdateStatus(doneEntryId, 'completed', {
        completionName: isShortFollowUp ? (allowShortFollowUp ? 'Short Follow-up' : 'SFS Call') : isTrackerFollowUp ? 'Tracker Submission' : (doneName.trim() || 'Follow-up'),
        completionDetails,
        files: doneFiles,
        ...(isTrackerFollowUp ? { trackerSubmissionUrl: trackerSubmissionUrl.trim() } : {}),
        ...(formType === 'family_section_a' ? { meetRecordingUrl } : {}),
        completionFormType: isShortFollowUp ? 'sfs' : isTrackerFollowUp ? 'tracker' : formType,
        completionFormData: (isShortFollowUp || isTrackerFollowUp)
          ? null
          : {
              meta: {
                patient: doneEntry?.patientLine || '',
                dateRecord: doneEntry?.dateLine || '',
                completedBy: doneName,
              },
              sections: doneForm,
            },
        completionHtml: (isShortFollowUp || isTrackerFollowUp) ? '' : getCompletionPdfHtml(completionPaperRef.current),
      });
      setDoneModalOpen(false);
    } catch (err) {
      setDoneError(err.response?.data?.message || 'Could not save');
    } finally {
      setDoneSaving(false);
    }
  };

  const openCancelModal = (entry) => {
    setCancelEntry(entry);
    setCancelReason('');
    setCancelError('');
    setCancelModalOpen(true);
  };

  const handleCancelSubmit = async (e) => {
    e.preventDefault();
    if (!cancelReason.trim()) {
      setCancelError('Cancellation reason is required');
      return;
    }
    setCancelSaving(true);
    setCancelError('');
    try {
      await onUpdateStatus(cancelEntry.id, 'cancelled', { cancelReason: cancelReason.trim() });
      setCancelModalOpen(false);
    } catch (err) {
      setCancelError(err.response?.data?.message || 'Could not cancel');
    } finally {
      setCancelSaving(false);
    }
  };

  const openNotesDrawer = async () => {
    setNoteText('');
    setNotesError('');
    setNotesDrawerOpen(true);
    setNotesLoading(true);
    try {
      const list = await onFetchNotes?.();
      setNotesList(list || []);
    } catch (err) {
      setNotesError(err.response?.data?.message || 'Could not load notes');
    } finally {
      setNotesLoading(false);
    }
  };

  const handleAddNote = async () => {
    if (!noteText.trim()) return;
    setNoteSaving(true);
    setNotesError('');
    try {
      const list = await onAddNote?.(noteText.trim());
      setNotesList(list || []);
      setNoteText('');
    } catch (err) {
      setNotesError(err.response?.data?.message || 'Could not add note');
    } finally {
      setNoteSaving(false);
    }
  };

  const handleDeleteNote = async (noteId) => {
    setNotesError('');
    try {
      const list = await onDeleteNote?.(noteId);
      setNotesList(list || []);
    } catch (err) {
      setNotesError(err.response?.data?.message || 'Could not delete note');
    }
  };

  const handleTrackerSent = (entryId) => {
    onUpdateStatus(entryId, 'sent');
  };

  const openRecordingModal = (entry) => {
    setRecordingEntry(entry);
    setRecordingUrl(entry.meetRecordingUrl || '');
    setRecordingError('');
    setRecordingModalOpen(true);
  };

  const handleRecordingSubmit = async (e) => {
    e.preventDefault();
    if (!recordingEntry?.id) {
      setRecordingError('Family session not found');
      return;
    }
    setRecordingSaving(true);
    setRecordingError('');
    try {
      await onUpdateStatus(recordingEntry.id, undefined, { meetRecordingUrl: recordingUrl.trim() });
      setRecordingModalOpen(false);
    } catch (err) {
      setRecordingError(err.response?.data?.message || 'Could not save recording link');
    } finally {
      setRecordingSaving(false);
    }
  };

  const openEditModal = (entry) => {
    setEditEntry(entry);
    setEditDateTime(toDateTimeLocalValue(entry.dateTime));
    setEditNotes(entry.notes || '');
    setEditFollowUpType(entry.followUpType || 'normal');
    setEditError('');
    setEditModalOpen(true);
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editEntry?.id) {
      setEditError('Schedule entry not found');
      return;
    }
    if (!editDateTime) {
      setEditError('Pick a date & time');
      return;
    }
    setEditSaving(true);
    setEditError('');
    try {
      await onUpdateStatus(editEntry.id, undefined, {
        dateTime: dateTimeLocalToIso(editDateTime),
        notes: editNotes,
        ...((formType === 'followup_full' || allowShortFollowUp) ? { followUpType: editFollowUpType } : {}),
      });
      setEditModalOpen(false);
    } catch (err) {
      setEditError(err.response?.data?.message || 'Could not update');
    } finally {
      setEditSaving(false);
    }
  };

  const openRescheduleModal = (entry) => {
    setRescheduleEntry(entry);
    setRescheduleDateTime(toDateTimeLocalValue(entry.dateTime));
    setRescheduleError('');
    setRescheduleModalOpen(true);
  };

  const handleRescheduleSubmit = async (e) => {
    e.preventDefault();
    if (!rescheduleDateTime) {
      setRescheduleError('Pick a new date & time');
      return;
    }
    if (!rescheduleEntry?.id) {
      setRescheduleError('Schedule entry not found');
      return;
    }
    setRescheduleSaving(true);
    setRescheduleError('');
    try {
      await onUpdateStatus(rescheduleEntry.id, rescheduleEntry.status || 'scheduled', {
        dateTime: dateTimeLocalToIso(rescheduleDateTime),
      });
      setRescheduleModalOpen(false);
    } catch (err) {
      setRescheduleError(err.response?.data?.message || 'Could not reschedule');
    } finally {
      setRescheduleSaving(false);
    }
  };

  const sortedEntries = sortScheduleEntries(entries);

  const handleDeleteEntry = async (entry) => {
    if (!window.confirm(`Delete this ${title === 'Follow-ups' ? 'follow-up' : 'family session'} scheduled for ${formatDateTime(entry.dateTime)}?`)) return;
    setDeletingEntryId(entry.id);
    setDeleteError('');
    try {
      await onDelete(entry.id);
    } catch (err) {
      setDeleteError(err.response?.data?.message || 'Could not delete entry');
    } finally {
      setDeletingEntryId(null);
    }
  };

  return (
    <Card className="mt-5">
      <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between mb-4">
        <h2 className="font-display text-base font-bold text-charcoal flex items-center gap-2">
          <Icon size={17} className="text-sage" /> {title}
        </h2>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          {!collapsed && (
            <Button size="sm" variant="outline" onClick={openNotesDrawer}>
              <MessageSquareText size={14} /> Notes
            </Button>
          )}
          {canAdd && !collapsed && (
            <Button size="sm" onClick={openModal}>
              <Plus size={14} /> Schedule
            </Button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-sage hover:bg-sage-muted/20"
            aria-label={collapsed ? `Expand ${title}` : `Collapse ${title}`}
            title={collapsed ? 'Expand' : 'Collapse'}
          >
            <ChevronDown size={18} className={`transition-transform ${collapsed ? '' : 'rotate-180'}`} />
          </button>
        </div>
      </div>

      {deleteError && <p className="mb-3 text-xs text-[#8C3B2E]">{deleteError}</p>}
      {collapsed ? null : entries.length === 0 ? (
        <p className="text-sm text-charcoal/55">Nothing scheduled yet.</p>
      ) : (
        <ul className="space-y-2">
          {sortedEntries.map((e) => {
            // Sessions made by the old Treatment Delivery plan are ordinary follow-ups now (that page was removed).
            const isPlan = false;
            const canAct = canUpdate && !isPlan && (e.displayStatus === 'upcoming' || e.displayStatus === 'late');
            const isTracker = formType === 'followup_full' && e.followUpType === 'tracker';
            const isVideo = formType === 'followup_full' && e.followUpType === 'video';
            const canMarkSentTrackerDone = canUpdate && isTracker && e.status === 'sent';
            const canUploadRequestedVideo = canUpdate && isVideo && e.status === 'sent';
            const canActOnScheduled = canAct && e.status === 'scheduled';
            return (
              <li key={e.id} className="rounded-lg border border-cardline bg-offwhite-200 p-3">
                <div className="flex flex-col items-stretch sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-charcoal">{formatDateTime(e.dateTime)}</p>
                    {e.delivery?.title && <p className="mt-0.5 text-sm font-bold text-charcoal">{e.delivery.title}</p>}
                    {(formType === 'followup_full' || allowShortFollowUp) && e.followUpType !== 'normal' && (
                      <span className="mt-1 inline-flex rounded-full bg-sage-muted/25 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sage">
                        {e.followUpType === 'tracker' ? 'Tracker' : e.followUpType === 'video' ? 'Video Upload' : allowShortFollowUp ? 'Short Follow-up' : 'SFS'}
                      </span>
                    )}
                    {e.notes && <p className="mt-0.5 text-xs text-charcoal/60 truncate">{e.notes}</p>}
                    <p className="mt-0.5 text-[11px] text-charcoal/40">By {e.createdByName || 'Unknown'}</p>
                  </div>
                  <div className="max-w-full sm:shrink-0 flex flex-wrap items-center sm:justify-end gap-1.5">
                    {e.convertedAt ? <Badge tone="default">Moved to Care Schedule</Badge> : <Badge tone={DISPLAY_STATUS_BADGE_TONE[e.displayStatus]}>{e.displayStatusLabel}</Badge>}
                    {canEditEntries && !isPlan && (
                      <Button size="sm" variant="outline" onClick={() => openEditModal(e)}>
                        <Pencil size={14} /> Edit
                      </Button>
                    )}
                    {canDeleteEntries && !isPlan && (
                      <button
                        type="button"
                        title="Delete entry"
                        aria-label="Delete entry"
                        onClick={() => handleDeleteEntry(e)}
                        disabled={deletingEntryId === e.id}
                        className="p-1.5 text-[#8C3B2E] hover:bg-[#8C3B2E]/10 disabled:opacity-50"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                    {(canActOnScheduled || canMarkSentTrackerDone || canUploadRequestedVideo) && (
                      <>
                        {canActOnScheduled && (
                          <Button size="sm" variant="outline" onClick={() => openRescheduleModal(e)}>
                            <CalendarClock size={14} /> Reschedule
                          </Button>
                        )}
                        {canActOnScheduled && isTracker && (
                          <Button size="sm" variant="outline" onClick={() => handleTrackerSent(e.id)}>
                            Tracker Sent
                          </Button>
                        )}
                        {canActOnScheduled && isVideo && (
                          <Button size="sm" variant="outline" onClick={() => handleTrackerSent(e.id)}>
                            <Play size={14} /> Video Requested
                          </Button>
                        )}
                        {!isVideo && (canActOnScheduled || canMarkSentTrackerDone) && (
                          <Button size="sm" variant="outline" onClick={() => openDoneModal(e)}>
                            Mark Done
                          </Button>
                        )}
                        {canUploadRequestedVideo && (
                          <Button size="sm" onClick={() => openDoneModal(e)}>
                            <Play size={14} /> Upload Video
                          </Button>
                        )}
                        {(canActOnScheduled || canUploadRequestedVideo) && (
                          <button
                            type="button"
                            onClick={() => openCancelModal(e)}
                            aria-label="Cancel"
                            className="p-1.5 rounded-md text-charcoal/40 hover:bg-sage-muted/20 hover:text-[#8C3B2E]"
                          >
                            <X size={14} />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {(e.displayStatus === 'done' || e.displayStatus === 'done_late') && (e.outcome || (canUpdate && onNoteOutcome)) && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                    {e.outcome && (
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${e.outcome === 'improvement' ? 'bg-[#E8F5EC] text-[#1F6B41]' : 'bg-[#FDECEA] text-[#9F1D1D]'}`}>
                        {OUTCOME_LABELS[e.outcome]}
                      </span>
                    )}
                    {e.outcomeNote && <span className="min-w-0 break-words text-charcoal/75">{e.outcomeNote}{e.outcomeByName ? <span className="text-charcoal/50"> · {e.outcomeByName}</span> : null}</span>}
                    {canUpdate && onNoteOutcome && (
                      <button type="button" onClick={() => onNoteOutcome(e)} className="font-semibold text-sage hover:underline">
                        {e.outcome ? 'Edit progress' : 'Note progress'}
                      </button>
                    )}
                  </div>
                )}
                {(e.displayStatus === 'done' || e.displayStatus === 'done_late') && e.completionName && (
                  <div className="mt-2.5 pt-2.5 border-t border-cardline-soft text-xs text-charcoal/70">
                    <p>
                      <span className="font-semibold text-charcoal">{e.completionName}</span> · {formatDateTime(e.completedAt)}{e.completedByName ? <> · done by <span className="font-semibold text-charcoal">{e.completedByName}</span></> : null}
                    </p>
                    {e.completionPdfUrl && <CompactAttachments files={[{ url: e.completionPdfUrl, fileName: e.completionPdfName || 'Completion PDF' }]} label="PDF" deleteUrl={canDeleteEntries ? `/patients/${patient.id || patient._id}/attachments` : ''} onDeleted={onAttachmentDeleted} />}
                    {e.meetRecordingUrl && (
                      <a
                        href={e.meetRecordingUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="ml-3 mt-1 inline-flex items-center gap-1 font-semibold text-sage hover:text-charcoal"
                      >
                        <Paperclip size={13} /> Meet Recording
                      </a>
                    )}
                    {formType === 'family_section_a' && e.followUpType !== 'sfs' && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {!e.meetRecordingUrl && (
                          <span className="rounded-full bg-[#9C6B2E]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#9C6B2E]">
                            Recording link pending
                          </span>
                        )}
                        {canUpdate && (
                          <Button size="sm" variant="outline" onClick={() => openRecordingModal(e)}>
                            <Paperclip size={13} /> {e.meetRecordingUrl ? 'Edit Meet Link' : 'Add Meet Link'}
                          </Button>
                        )}
                      </div>
                    )}
                    {e.trackerSubmissionUrl && (
                      <a
                        href={e.trackerSubmissionUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="ml-3 mt-1 inline-flex items-center gap-1 font-semibold text-sage hover:text-charcoal"
                      >
                        <Paperclip size={13} /> Tracker Link
                      </a>
                    )}
                    {e.videoUrl && (
                      <div className="mt-3 max-w-xl">
                        <video
                          controls
                          preload="metadata"
                          src={`${SERVER_BASE}${e.videoUrl}`}
                          className="aspect-video w-full rounded-lg border border-cardline bg-black"
                        >
                          Your browser cannot play this video.
                        </video>
                        <CompactAttachments files={[{ url: e.videoUrl, fileName: e.videoFileName || 'Follow-up video' }]} label={e.videoSize ? `Video (${(e.videoSize / (1024 * 1024)).toFixed(1)} MB)` : 'Video'} deleteUrl={canDeleteEntries ? `/patients/${patient.id || patient._id}/attachments` : ''} onDeleted={onAttachmentDeleted} />
                      </div>
                    )}
                    <CompactAttachments files={e.completionFiles || []} label="Uploads" deleteUrl={canDeleteEntries ? `/patients/${patient.id || patient._id}/attachments` : ''} onDeleted={onAttachmentDeleted} />
                    <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-charcoal/60">{e.completionDetails}</p>
                  </div>
                )}
                {isTracker && e.status === 'sent' && e.trackerSentAt && (
                  <div className="mt-2.5 pt-2.5 border-t border-cardline-soft text-xs text-charcoal/70">
                    <p>
                      <span className="font-semibold text-charcoal">Tracker sent</span> · {formatDateTime(e.trackerSentAt)}
                      {e.trackerSentByName ? ` by ${e.trackerSentByName}` : ''}
                    </p>
                  </div>
                )}
                {isVideo && e.status === 'sent' && e.videoRequestedAt && (
                  <div className="mt-2.5 border-t border-cardline-soft pt-2.5 text-xs text-charcoal/70">
                    <p>
                      <span className="font-semibold text-charcoal">Video requested</span> · {formatDateTime(e.videoRequestedAt)}
                      {e.videoRequestedByName ? ` by ${e.videoRequestedByName}` : ''}
                    </p>
                    <p className="mt-0.5 text-charcoal/55">Waiting for the requested video upload.</p>
                  </div>
                )}
                {e.status === 'cancelled' && e.cancelReason && (
                  <div className="mt-2.5 pt-2.5 border-t border-cardline-soft text-xs">
                    <p className="font-semibold text-[#8C3B2E]">
                      Cancelled{e.cancelledAt ? ` · ${formatDateTime(e.cancelledAt)}` : ''}
                      {e.cancelledByName ? ` by ${e.cancelledByName}` : ''}
                    </p>
                    <p className="mt-0.5 whitespace-pre-line text-charcoal/60">Reason: {e.cancelReason}</p>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={`Schedule ${title.replace(/s$/, '')}`}>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <div className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]">{error}</div>}
          <div className="w-full">
            <label className="block text-sm font-medium text-charcoal mb-1.5">Date & Time</label>
            <input
              type="datetime-local"
              value={dateTime}
              onChange={(e) => setDateTime(e.target.value)}
              className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition"
            />
          </div>
          {(formType === 'followup_full' || allowShortFollowUp) && (
            <div className="w-full">
              <label className="block text-sm font-medium text-charcoal mb-1.5">Follow-up Type</label>
              <select
                value={followUpType}
                onChange={(e) => setFollowUpType(e.target.value)}
                className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition"
              >
                <option value="normal">{allowShortFollowUp ? 'Family Session' : 'Normal follow-up'}</option>
                <option value="sfs">{allowShortFollowUp ? 'Short Follow-up' : 'SFS short follow-up'}</option>
                {!allowShortFollowUp && <option value="tracker">Tracker</option>}
                {!allowShortFollowUp && <option value="video">Video Upload</option>}
              </select>
            </div>
          )}
          <div className="w-full">
            <label className="block text-sm font-medium text-charcoal mb-1.5">Notes (optional)</label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal placeholder:text-charcoal/40 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition resize-none"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Schedule'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={rescheduleModalOpen} onClose={() => setRescheduleModalOpen(false)} title={`Reschedule ${title.replace(/s$/, '')}`}>
        <form onSubmit={handleRescheduleSubmit} className="space-y-4">
          {rescheduleError && <div className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]">{rescheduleError}</div>}
          <div className="rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-3 text-sm text-charcoal/70">
            Current schedule: <span className="font-semibold text-charcoal">{rescheduleEntry?.dateTime ? formatDateTime(rescheduleEntry.dateTime) : '-'}</span>
          </div>
          <div className="w-full">
            <label className="block text-sm font-medium text-charcoal mb-1.5">New Date & Time</label>
            <input
              type="datetime-local"
              value={rescheduleDateTime}
              onChange={(e) => setRescheduleDateTime(e.target.value)}
              className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setRescheduleModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={rescheduleSaving}>
              {rescheduleSaving ? 'Saving...' : 'Reschedule'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={cancelModalOpen} onClose={() => setCancelModalOpen(false)} title={`Cancel ${title.replace(/s$/, '')}`}>
        <form onSubmit={handleCancelSubmit} className="space-y-4">
          {cancelError && <div className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]">{cancelError}</div>}
          <div className="rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-3 text-sm text-charcoal/70">
            Scheduled: <span className="font-semibold text-charcoal">{cancelEntry?.dateTime ? formatDateTime(cancelEntry.dateTime) : '-'}</span>
          </div>
          <div className="w-full">
            <label className="block text-sm font-medium text-charcoal mb-1.5">Reason for cancellation</label>
            <textarea
              rows={3}
              autoFocus
              placeholder="Why is this being cancelled?"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal placeholder:text-charcoal/40 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition resize-none"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setCancelModalOpen(false)}>
              Back
            </Button>
            <Button type="submit" disabled={cancelSaving}>
              {cancelSaving ? 'Cancelling...' : 'Confirm Cancel'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={editModalOpen} onClose={() => setEditModalOpen(false)} title={`Edit ${title.replace(/s$/, '')}`}>
        <form onSubmit={handleEditSubmit} className="space-y-4">
          {editError && <div className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]">{editError}</div>}
          <div className="w-full">
            <label className="block text-sm font-medium text-charcoal mb-1.5">Date & Time</label>
            <input
              type="datetime-local"
              value={editDateTime}
              onChange={(e) => setEditDateTime(e.target.value)}
              className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition"
            />
          </div>
          {(formType === 'followup_full' || allowShortFollowUp) && (
            <div className="w-full">
              <label className="block text-sm font-medium text-charcoal mb-1.5">Follow-up Type</label>
              <select
                value={editFollowUpType}
                onChange={(e) => setEditFollowUpType(e.target.value)}
                className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition"
              >
                <option value="normal">{allowShortFollowUp ? 'Family Session' : 'Normal follow-up'}</option>
                <option value="sfs">{allowShortFollowUp ? 'Short Follow-up' : 'SFS short follow-up'}</option>
                {!allowShortFollowUp && <option value="tracker">Tracker</option>}
                {!allowShortFollowUp && <option value="video">Video Upload</option>}
              </select>
            </div>
          )}
          <div className="w-full">
            <label className="block text-sm font-medium text-charcoal mb-1.5">Notes</label>
            <textarea
              rows={3}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal placeholder:text-charcoal/40 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition resize-none"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setEditModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={editSaving}>
              {editSaving ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={doneModalOpen} onClose={() => setDoneModalOpen(false)} title={doneEntry?.followUpType === 'video' ? 'Upload Requested Video' : `Mark ${title.replace(/s$/, '')} Done`} className={(allowShortFollowUp && doneEntry?.followUpType === 'sfs') || doneEntry?.followUpType === 'video' ? 'max-w-lg' : 'max-w-5xl'}>
        <form onSubmit={handleDoneSubmit} className="space-y-4">
          {doneError && <div className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]">{doneError}</div>}
          {doneEntry?.followUpType === 'video' ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-sage-muted/50 bg-sage-muted/10 p-4">
                <p className="text-sm font-semibold text-charcoal">Requested video</p>
                <p className="mt-1 text-xs leading-5 text-charcoal/60">
                  Select an MP4, MOV, WebM, AVI or 3GP video. It will be compressed and converted to a browser-compatible MP4.
                </p>
              </div>
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-sage/50 bg-offwhite-200 px-5 py-8 text-center transition hover:bg-sage-muted/10">
                <Play size={28} className="text-sage" />
                <span className="mt-2 text-sm font-semibold text-charcoal">Select video</span>
                <span className="mt-1 text-xs text-charcoal/50">Maximum original file size: 300 MB</span>
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,video/x-msvideo,video/3gpp,.mp4,.mov,.webm,.avi,.3gp"
                  onChange={(event) => setDoneVideo(event.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>
              {doneVideo && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-cardline bg-white px-3.5 py-3 text-sm">
                  <span className="min-w-0 truncate font-medium text-charcoal">{doneVideo.name}</span>
                  <span className="shrink-0 text-xs text-charcoal/55">{(doneVideo.size / (1024 * 1024)).toFixed(1)} MB</span>
                </div>
              )}
            </div>
          ) : doneEntry?.followUpType === 'sfs' ? (
            <div className="w-full">
              <label className="block text-sm font-medium text-charcoal mb-1.5">{allowShortFollowUp ? 'Short Follow-up Note' : 'SFS Note'}</label>
              <textarea
                rows={5}
                placeholder="Enter call note..."
                value={doneDetails}
                onChange={(e) => setDoneDetails(e.target.value)}
                className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal placeholder:text-charcoal/40 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition resize-y"
              />
            </div>
          ) : doneEntry?.followUpType === 'tracker' ? (
            <Input
              id="trackerSubmissionUrl"
              label="Tracker Submission Link"
              placeholder="Paste parent tracker submission link"
              value={trackerSubmissionUrl}
              onChange={(e) => setTrackerSubmissionUrl(e.target.value)}
            />
          ) : (
            <>
              <Input
                id="doneName"
                label="Talked with which person"
                placeholder="Enter the person you talked with"
                value={doneName}
                onChange={(e) => setDoneName(e.target.value)}
              />
              <div ref={completionPaperRef}>
                <PaperCompletionForm
                  formType={formType}
                  formData={doneForm}
                  onChange={setDoneForm}
                  patientMeta={{
                    patientLine: doneEntry?.patientLine || '',
                    dateLine: doneEntry?.dateLine || '',
                  }}
                />
              </div>
              {formType === 'family_section_a' && (
                <div>
                  <Input
                    id="meetRecordingUrl"
                    label="Google Meet Recording Link (optional)"
                    placeholder="Paste later if recording is not ready"
                    value={meetRecordingUrl}
                    onChange={(e) => setMeetRecordingUrl(e.target.value)}
                  />
                  <p className="mt-1 text-xs text-charcoal/50">
                    Session can be marked done now. Add the Drive recording link later from the completed session row.
                  </p>
                </div>
              )}
            </>
          )}
          {(!doneEntry || !['tracker', 'video'].includes(doneEntry?.followUpType)) && !(allowShortFollowUp && doneEntry?.followUpType === 'sfs') ? (
            <div>
              <label className="block text-sm font-medium text-charcoal mb-1.5">Upload Photo / File</label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-sage hover:text-sage">
                <Paperclip size={14} />
                Attach files
                <input
                  type="file"
                  accept="image/*,.pdf,.doc,.docx"
                  multiple
                  onChange={(e) => appendSelectedFiles(setDoneFiles, e.target.files)}
                  className="hidden"
                />
              </label>
              <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-sage hover:text-sage">
                <Paperclip size={14} />
                Camera
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => appendSelectedFiles(setDoneFiles, e.target.files)}
                  className="hidden"
                />
              </label>
              <SelectedAttachments files={doneFiles} onRemove={(index) => removeSelectedFile(setDoneFiles, index)} />
            </div>
          ) : null}
          <div className="hidden">
            <label className="block text-sm font-medium text-charcoal mb-1.5">Details</label>
            <textarea
              rows={4}
              placeholder="What happened in this session…"
              value={doneDetails}
              onChange={(e) => setDoneDetails(e.target.value)}
              className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal placeholder:text-charcoal/40 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition resize-none"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setDoneModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={doneSaving}>
              {doneSaving ? (doneEntry?.followUpType === 'video' ? 'Compressing & uploading...' : 'Saving…') : (doneEntry?.followUpType === 'video' ? 'Upload & Mark Done' : 'Mark Done')}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={recordingModalOpen} onClose={() => setRecordingModalOpen(false)} title="Family Session Recording Link">
        <form onSubmit={handleRecordingSubmit} className="space-y-4">
          {recordingError && <div className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]">{recordingError}</div>}
          <div className="rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-3 text-sm text-charcoal/70">
            Session: <span className="font-semibold text-charcoal">{recordingEntry?.dateTime ? formatDateTime(recordingEntry.dateTime) : '-'}</span>
          </div>
          <Input
            id="familySessionRecordingUrl"
            label="Google Drive Meet Recording Link"
            placeholder="Paste recording link when it is ready"
            value={recordingUrl}
            onChange={(e) => setRecordingUrl(e.target.value)}
          />
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setRecordingModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={recordingSaving}>
              {recordingSaving ? 'Saving...' : 'Save Link'}
            </Button>
          </div>
        </form>
      </Modal>

      <Drawer
        open={notesDrawerOpen}
        onClose={() => setNotesDrawerOpen(false)}
        title={`${title} Notes — Phase ${stageNumber}`}
      >
        <p className="mb-4 text-xs text-charcoal/55">
          Private reminders only you can see — nobody else on the team can read these.
        </p>
        {notesError && <div className="mb-3 rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]">{notesError}</div>}
        <div className="space-y-2">
          <textarea
            rows={3}
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="Likh kar yaad rakhein..."
            className="w-full resize-y rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal placeholder:text-charcoal/40 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition"
          />
          <div className="flex justify-end">
            <Button size="sm" onClick={handleAddNote} disabled={noteSaving || !noteText.trim()}>
              {noteSaving ? 'Saving...' : 'Add Note'}
            </Button>
          </div>
        </div>

        <div className="mt-5 space-y-3">
          {notesLoading ? (
            <p className="text-center text-sm text-charcoal/55 py-6">Loading…</p>
          ) : notesList.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <MessageSquareText size={20} className="text-charcoal/30" />
              <p className="text-sm text-charcoal/50">No notes yet</p>
            </div>
          ) : (
            notesList.map((note) => (
              <div key={note.id} className="rounded-lg border border-cardline bg-offwhite-200 p-3">
                <p className="whitespace-pre-line text-sm text-charcoal">{note.text}</p>
                <div className="mt-2 flex items-center justify-between text-[11px] text-charcoal/45">
                  <span>{formatDateTime(note.createdAt)}</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteNote(note.id)}
                    aria-label="Delete note"
                    className="p-1 text-charcoal/35 hover:text-[#8C3B2E]"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </Drawer>
    </Card>
  );
};

const ActivityTimeline = ({ entries = [], callLogs = [] }) => {
  const [collapsed, setCollapsed] = useState(false);
  const [openCallId, setOpenCallId] = useState(null);
  const timelineEntries = mergeTimelineEntries(entries, callLogs);

  return (
    <Card className="mt-5">
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-display text-base font-bold text-charcoal flex items-center gap-2">
          <History size={17} className="text-sage" /> Patient Timeline
        </h2>
        <div className="flex items-center gap-2">
          <Badge tone="teal">{timelineEntries.length}</Badge>
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-sage hover:bg-sage-muted/20"
            aria-label={collapsed ? 'Expand patient timeline' : 'Collapse patient timeline'}
            title={collapsed ? 'Expand' : 'Collapse'}
          >
            <ChevronDown size={18} className={`transition-transform ${collapsed ? '' : 'rotate-180'}`} />
          </button>
        </div>
      </div>

      {collapsed ? null : timelineEntries.length === 0 ? (
        <div className="flex flex-col items-center text-center gap-2 py-8">
          <Inbox size={22} className="text-charcoal/35" />
          <p className="text-sm text-charcoal font-medium">No timeline yet</p>
          <p className="text-xs text-charcoal/55">Actions on this patient will appear here automatically.</p>
        </div>
      ) : (
        <ol className="overflow-hidden rounded-lg border border-cardline bg-offwhite-100">
          {timelineEntries.map((item) => {
            if (item.kind === 'call') {
              const call = item.call;
              const source = recordingSource(call);
              const expanded = openCallId === call.id;
              const CallIcon = isIncomingCall(call.callType) ? PhoneIncoming : PhoneOutgoing;

              return (
                <li key={item.id} className="border-b border-cardline-soft last:border-0 px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <CallIcon size={15} className={isIncomingCall(call.callType) ? 'text-sage' : 'text-[#9C6B2E]'} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-charcoal/60">
                        <span className="font-bold text-charcoal">{formatDuration(call.durationSeconds, call.durationText)}</span>
                        <span>{call.callType}</span>
                        <time className="text-charcoal/45">{formatCompactDateTime(call.actionCreationTime || call.createdAt)}</time>
                        {call.callAction && <span className="max-w-full truncate italic text-charcoal/55">{call.callAction}</span>}
                      </div>
                    </div>
                    {source ? (
                      <button
                        type="button"
                        onClick={() => setOpenCallId(expanded ? null : call.id)}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-offwhite-300 text-charcoal hover:bg-sage-muted/30"
                        aria-label={expanded ? 'Hide recording player' : 'Play recording'}
                        title={expanded ? 'Hide recording' : 'Play recording'}
                      >
                        <Play size={13} fill="currentColor" />
                      </button>
                    ) : (
                      <span className="shrink-0 text-[10px] font-semibold text-charcoal/35">Recording pending</span>
                    )}
                  </div>
                  {expanded && source && (
                    <div className="mt-2 rounded-full bg-offwhite-300 px-2 py-1">
                      <audio controls src={source} className="h-8 w-full" />
                    </div>
                  )}
                </li>
              );
            }

            const entry = item.entry;
            return (
              <li key={item.id} className="border-b border-cardline-soft last:border-0 px-3 py-2.5">
                <div className="flex items-start gap-2">
                  <History size={14} className="mt-0.5 shrink-0 text-sage" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                      <p className="truncate text-xs font-bold text-charcoal">{entry.action}</p>
                      <time className="shrink-0 text-[11px] font-medium text-charcoal/45">
                        {formatCompactDateTime(entry.createdAt)}
                      </time>
                    </div>
                    {entry.details && <p className="mt-0.5 line-clamp-1 text-[11px] text-charcoal/60">{entry.details}</p>}
                    <p className="mt-0.5 text-[10px] text-charcoal/40">
                      By {entry.actorName || 'System'} | {formatRole(entry.actorRole)}
                    </p>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
};

const AdvicePanel = ({ rows = [], canRequest, onRequest, onEditRequest, onChanged, stageNumber }) => {
  const { user } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  // Each query of this phase keeps its number (Query 1 = the first raised); open ones are listed first.
  const [show, setShow] = useState('all');
  const numberOf = useMemo(() => new Map([...rows].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)).map((r, i) => [r.id, i + 1])), [rows]);
  const openCount = rows.filter((r) => r.progress !== 'solved').length;
  const shownRows = rows
    .filter((r) => show === 'all' || (show === 'open' ? r.progress !== 'solved' : r.progress === 'solved'))
    .sort((a, b) => (Number(a.progress === 'solved') - Number(b.progress === 'solved')) || (numberOf.get(b.id) - numberOf.get(a.id)));
  const [modalOpen, setModalOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [isUrgent, setIsUrgent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [editTarget, setEditTarget] = useState(null);
  const [editQuery, setEditQuery] = useState('');
  const [editUrgent, setEditUrgent] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  // Photos sent with the question: new ones, and (while editing) the saved ones taken off.
  const [images, setImages] = useState([]);
  const [editImages, setEditImages] = useState([]);
  const [editRemoved, setEditRemoved] = useState([]);

  const openModal = () => {
    setQuery('');
    setImages([]);
    setIsUrgent(false);
    setError('');
    setModalOpen(true);
  };

  const submitRequest = async (e) => {
    e.preventDefault();
    if (!query.trim()) {
      setError('Query is required');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onRequest({ query: query.trim(), isUrgent, images });
      setModalOpen(false);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not send advice request.');
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (row) => {
    setEditTarget(row);
    setEditQuery(row.query || '');
    setEditImages([]);
    setEditRemoved([]);
    setEditUrgent(Boolean(row.isUrgent));
    setEditError('');
  };

  const submitEdit = async (e) => {
    e.preventDefault();
    if (!editQuery.trim()) {
      setEditError('Query is required');
      return;
    }
    setEditSaving(true);
    setEditError('');
    try {
      await onEditRequest(editTarget.id, { query: editQuery.trim(), isUrgent: editUrgent, images: editImages, removeImages: editRemoved });
      setEditTarget(null);
    } catch (err) {
      setEditError(err.response?.data?.message || 'Could not edit advice request.');
    } finally {
      setEditSaving(false);
    }
  };

  return (
    <Card className="mt-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-charcoal">
            <MessageSquareText size={17} className="text-sage" /> Patient Queries to Doctor {stageNumber ? `| Phase ${stageNumber}` : ''}
          </h2>
          <p className="mt-1 text-sm text-charcoal/55">Raise the patient's query, send the doctor's answer to the patient and mark it solved. Make a Query follow-up when the patient needs a call. All queries: Patient Queries page.</p>
        </div>
        <div className="flex items-center gap-2">
          {canRequest && (
            <Button size="sm" onClick={openModal}>
              <MessageSquarePlus size={14} /> Raise query to doctor
            </Button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-sage hover:bg-sage-muted/20"
            aria-label={collapsed ? 'Expand doctor advice' : 'Collapse doctor advice'}
            title={collapsed ? 'Expand' : 'Collapse'}
          >
            <ChevronDown size={18} className={`transition-transform ${collapsed ? '' : 'rotate-180'}`} />
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="mt-4 space-y-3">
          {rows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-cardline bg-offwhite-200 py-8 text-center">
              <Inbox size={22} className="text-charcoal/35" />
              <p className="text-sm font-semibold text-charcoal">No queries for this phase yet</p>
              <p className="text-xs text-charcoal/55">Raise the patient's query to the doctor; the answer and follow-ups appear here.</p>
            </div>
          ) : (
            <>
            <div className="flex flex-wrap items-center gap-1.5">
              {[['all', `All ${rows.length}`], ['open', `Open ${openCount}`], ['solved', `Solved ${rows.length - openCount}`]].map(([key, text]) => (
                <button key={key} type="button" aria-pressed={show === key} onClick={() => setShow(key)} className={`rounded-full border px-3 py-1 text-xs font-semibold ${show === key ? 'border-sage bg-sage text-white' : 'border-cardline bg-white text-charcoal/70'}`}>{text}</button>
              ))}
              <span className="text-xs text-charcoal/50">Each query is separate; inside it, every question to the doctor and its answer in order.</span>
            </div>
            {!shownRows.length && <p className="rounded-lg border border-dashed border-cardline py-6 text-center text-sm text-charcoal/55">Nothing here.</p>}
            {shownRows.map((row) => (
              <QueryCard key={row.id} row={row} number={numberOf.get(row.id)} showPatient={false} canAct={canRequest} onChanged={onChanged} onEdit={(isAdminLike(user) || String(row.requestedBy || '') === String(user?.id || user?._id || '')) ? openEditModal : undefined} />
            ))}
            </>
          )}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Request Doctor Advice">
        <form onSubmit={submitRequest} className="space-y-4">
          {error && <div className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]">{error}</div>}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-charcoal">Query</label>
            <div className="relative">
              <textarea
                rows={6}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Write the query for the doctor..."
                className="w-full resize-y rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 pr-24 text-sm text-charcoal placeholder:text-charcoal/40 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20"
              />
              <DictationButton value={query} onChange={setQuery} className="absolute bottom-2 right-2" />
            </div>
          </div>
          <QueryImagePicker files={images} setFiles={setImages} disabled={saving} />
          <label className="flex items-start gap-2 rounded-lg border border-[#B42318]/25 bg-[#B42318]/5 px-3.5 py-3 text-sm text-charcoal">
            <input
              type="checkbox"
              checked={isUrgent}
              onChange={(e) => setIsUrgent(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#B42318]"
            />
            <span>
              <span className="block font-semibold text-[#B42318]">Mark as emergency</span>
              <span className="text-xs text-charcoal/60">Doctor sidebar and dashboard will show a red alert until advice is given.</span>
            </span>
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Sending...' : (
                <>
                  <Send size={14} /> Send Request
                </>
              )}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!editTarget} onClose={() => setEditTarget(null)} title="Edit Advice Request">
        <form onSubmit={submitEdit} className="space-y-4">
          {editError && <div className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]">{editError}</div>}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-charcoal">Query</label>
            <div className="relative">
              <textarea
                rows={6}
                value={editQuery}
                onChange={(e) => setEditQuery(e.target.value)}
                placeholder="Write the query for the doctor..."
                className="w-full resize-y rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 pr-24 text-sm text-charcoal placeholder:text-charcoal/40 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20"
              />
              <DictationButton value={editQuery} onChange={setEditQuery} className="absolute bottom-2 right-2" />
            </div>
          </div>
          <QueryImagePicker files={editImages} setFiles={setEditImages} saved={(editTarget?.queryImages || []).filter((image) => !editRemoved.includes(image.id))} onRemoveSaved={(image) => setEditRemoved((now) => [...now, image.id])} disabled={editSaving} />
          <label className="flex items-start gap-2 rounded-lg border border-[#B42318]/25 bg-[#B42318]/5 px-3.5 py-3 text-sm text-charcoal">
            <input
              type="checkbox"
              checked={editUrgent}
              onChange={(e) => setEditUrgent(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#B42318]"
            />
            <span>
              <span className="block font-semibold text-[#B42318]">Mark as emergency</span>
              <span className="text-xs text-charcoal/60">Doctor sidebar and dashboard will show a red alert until advice is given.</span>
            </span>
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={editSaving}>
              {editSaving ? 'Saving...' : 'Save Request'}
            </Button>
          </div>
        </form>
      </Modal>
    </Card>
  );
};

const PO_TAB_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MANAGER, ROLES.POST_COUNSELOR, ROLES.IN_TRANSIT];
// Tabs that work on one phase at a time (they share the phase picker).
const PHASE_TABS = ['phases', 'medicine', 'sessions'];

const PatientDetails = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  // Admin, Manager, Doctor, In Transit, and a PCC (who gives the patient to another PCC; not "Unassigned").
  const canAssignDoctor = PATIENT_PCC_CHANGE_ROLES.includes(user?.role);
  const pccChanger = user?.role === ROLES.ASSISTANT_DOCTOR;
  const isLimitedViewer = user?.role === ROLES.SALES_TEAM;
  const [patient, setPatient] = useStaleState(`patient:${id}`, null);
  // Optional "facing problem / improvement found" popup after a follow-up or family session is done.
  const [outcomeTarget, setOutcomeTarget] = useState(null);
  const [loading, setLoading] = useState(!patient);
  const [loadError, setLoadError] = useState('');
  const [callLogs, setCallLogs] = useStaleState(`patient-calls:${id}`, []);
  // "Call" in the header: the time it was pressed - the Calls tab looks for the calls of the 10 minutes before.
  const [callSearchAt, setCallSearchAt] = useState(0);
  const [adviceRows, setAdviceRows] = useStaleState(`patient-advice:${id}`, []);
  const [doctorOptions, setDoctorOptions] = useState([]);
  const [postCounselorOptions, setPostCounselorOptions] = useState([]);

  // Which stage's tab is currently open (independent of the patient's actual "current stage")
  const [activeStageTab, setActiveStageTab] = useState(null);
  const [timelineOpen, setTimelineOpen] = useState(false);

  // Which stage's small Status/Date popover is open (null = none)
  const [openInfoStage, setOpenInfoStage] = useState(null);
  const [stageForm, setStageForm] = useState({ number: null, status: 'not_started', date: '' });
  const [stageSaving, setStageSaving] = useState(false);
  const [stageFormError, setStageFormError] = useState('');
  const [approveSaving, setApproveSaving] = useState(false);
  const [approveError, setApproveError] = useState('');
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [closeReason, setCloseReason] = useState('');
  const [closeSaving, setCloseSaving] = useState(false);
  const [closeError, setCloseError] = useState('');
  const [reactivateSaving, setReactivateSaving] = useState(false);
  const [reactivateError, setReactivateError] = useState('');
  const [approvingPaymentId, setApprovingPaymentId] = useState(null);
  const [paymentApproveError, setPaymentApproveError] = useState('');
  const [financialAction, setFinancialAction] = useState(null);
  const [financialForm, setFinancialForm] = useState({ amount: '', reason: '', paymentMode: 'online', referenceNumber: '', payoutNote: '' });
  const [financialSaving, setFinancialSaving] = useState(false);
  const [financialError, setFinancialError] = useState('');
  const [refundFiles, setRefundFiles] = useState([]);
  const [refundMode, setRefundMode] = useState('full');
  const [deletingPaymentId, setDeletingPaymentId] = useState(null);
  const [recordRoomFiles, setRecordRoomFiles] = useStaleState(`patient-record-room:${id}`, []);
  const [deletingPatient, setDeletingPatient] = useState(false);
  const [deletePatientError, setDeletePatientError] = useState('');

  // The page opens at once on the last copy seen in this browser (kept in memory only). Until the fresh record has
  // arrived nothing on it can be pressed or typed in, and if the fresh record differs the page is made again from it,
  // so a form is never filled from an old copy (hooks/useLastCopyGuard).
  const guard = useLastCopyGuard(`patient:${id}`);
  const onScreen = useRef({ id, fresh: false, copy: null });
  onScreen.current = { id, fresh: guard.fresh, copy: patient ? { patient, callLogs, adviceRows, recordRoomFiles } : null };

  // force: asked of the server even when this browser read the same thing less than a minute ago.
  const loadPatientData = useCallback(
    async ({ silent = false, force = false } = {}) => {
      if (!silent) {
        setLoading(true);
        setLoadError('');
      }
      const config = force ? { forceRefresh: true } : undefined;
      try {
        const [patientRes, callsRes, adviceRes, roomRes] = await Promise.all([
          api.get(`/patients/${id}`, config),
          isLimitedViewer ? Promise.resolve({ data: { callLogs: [] } }) : api.get(`/patients/${id}/calls`, config),
          isLimitedViewer ? Promise.resolve({ data: { rows: [] } }) : api.get(`/advice/patients/${id}`, config),
          // Records Room PDFs are a bonus on this page: if they fail to load, the rest of the patient still opens.
          api.get(`/patients/${id}/record-room`, config).catch(() => ({ data: { records: [] } })),
        ]);
        // Another patient was opened while this answer was on its way: it is not this page's any more.
        if (onScreen.current.id !== id) return;
        const next = { patient: patientRes.data.patient, callLogs: callsRes.data.callLogs || [], adviceRows: adviceRes.data.rows || [], recordRoomFiles: roomRes.data.records || [] };
        guard.arrived(onScreen.current.copy, next);
        setPatient(next.patient);
        setCallLogs(next.callLogs);
        setAdviceRows(next.adviceRows);
        setRecordRoomFiles(next.recordRoomFiles);
        setLoadError('');
      } catch (err) {
        // The fresh record could not be read: an old copy is not left on the screen as if it were the current one.
        if (onScreen.current.id === id && (!silent || !onScreen.current.fresh)) setLoadError(err.response?.data?.message || 'Could not load this patient.');
      } finally {
        if (!silent && onScreen.current.id === id) setLoading(false);
      }
    },
    [id, isLimitedViewer, guard.arrived]
  );

  useEffect(() => {
    // With a last copy on the screen the fresh record is read behind it; without one the page shows "Loading".
    loadPatientData({ silent: Boolean(onScreen.current.copy), force: true });
  }, [loadPatientData]);

  // A phase can have several POs: their payments are shown apart (GET /patients/:id/purchase-orders).
  const [poSplit, setPoSplit] = useStaleState(`patient-po-split:${id}`, {});
  useEffect(() => {
    // Asked once the fresh patient is here (the last copy of the split shows until then).
    if (!patient || !guard.fresh) return;
    api.get(`/patients/${id}/purchase-orders`, { skipCache: true }).then(({ data }) => setPoSplit(data.phases || {})).catch(() => setPoSplit({}));
  }, [id, patient, guard.fresh]);

  // The page asks for the patient again: when the database reports that this patient changed (the live signal,
  // whoever changed it), after a save made from this browser, when the window comes back, and once a minute in case a
  // signal was missed. (It used to wake every 5 seconds.) A run of changes is one request.
  const loadRef = useRef(loadPatientData);
  loadRef.current = loadPatientData;
  const refreshSoon = useMemo(() => joiner(() => { if (document.visibilityState === 'visible') loadRef.current({ silent: true, force: true }); }, { waitMs: 500, everyMs: 2500 }), []);
  useLiveEvent('records:changed', (payload) => { if (touches(payload, [['patient', id]])) refreshSoon(); });
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible') loadRef.current({ silent: true }); };
    const intervalId = window.setInterval(refreshSoon, 60000);
    window.addEventListener('crm:data-changed', refreshSoon);
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);

    return () => {
      refreshSoon.cancel();
      window.clearInterval(intervalId);
      window.removeEventListener('crm:data-changed', refreshSoon);
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [refreshSoon]);

  // Only roles that can assign a doctor need the dropdown options
  useEffect(() => {
    if (!canAssignDoctor) return;
    const fetchAssignableStaff = async () => {
      try {
        const doctorRes = await api.get('/users/assistant-doctors');
        setDoctorOptions(doctorRes.data.doctors);
      } catch (err) {
        // Non-critical — the field just won't have options if this fails
      }
    };
    fetchAssignableStaff();
  }, [canAssignDoctor]);

  useEffect(() => {
    if (!roleAllowed([ROLES.ADMIN, ROLES.POST_COUNSELOR], user)) return;
    const fetchPostCounselors = async () => {
      try {
        const { data } = await api.get('/users/post-counselors');
        setPostCounselorOptions(data.postCounselors || []);
      } catch {
        setPostCounselorOptions([]);
      }
    };
    fetchPostCounselors();
  }, [user?.role]);

  // Default the open tab to the patient's current stage, once, after the patient loads
  useEffect(() => {
    if (patient && activeStageTab === null) {
      setActiveStageTab(patient.currentStage);
    }
  }, [patient, activeStageTab]);

  const isAutism = patient?.category === PATIENT_CATEGORIES.AUTISM_ADHD;
  const guardianKey = isAutism ? 'guardianName' : 'relativeName';
  const isPsychologist = user?.role === ROLES.PSYCHOLOGIST;
  // A PCC reading a patient who is not theirs (e.g. covering one follow-up): everything read only.
  const readOnlyView = Boolean(patient?.readOnly);
  const isReceptionistAccounts = user?.role === ROLES.IN_TRANSIT;
  const isAdmin = user?.role === ROLES.ADMIN; // deleting stays Admin-only
  const canManage = isAdminLike(user);
  // The Treatment Delivery page is for the Admin, the Manager and the PCC.
  const canOpenDeliveryPlan = isAdminLike(user) || [ROLES.DOCTOR, ROLES.ASSISTANT_DOCTOR].includes(user?.role);
  const canMakeBills = roleAllowed([ROLES.ADMIN, ROLES.DOCTOR, ROLES.RECEPTIONIST, ROLES.POST_COUNSELOR], user);
  const isPostCounselor = user?.role === ROLES.POST_COUNSELOR;
  const canEditStageDetails = roleAllowed([ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT, ROLES.POST_COUNSELOR], user);
  // Marking a phase Not started / In progress / Completed, right in the Care team list.
  const canSetPhaseStatus = (canEditStageDetails || roleAllowed([ROLES.ASSISTANT_DOCTOR, ROLES.MANAGER], user)) && !readOnlyView;
  const [phaseStatusError, setPhaseStatusError] = useState('');
  const setPhaseStatus = async (stage, status) => {
    if (status === stage.status) return;
    if (status === 'completed' && !window.confirm(`Mark ${STAGE_LABELS[stage.number]} as completed?`)) return;
    setPhaseStatusError('');
    try { const { data } = await api.patch(`/patients/${id}/stages/${stage.number}`, { status }); setPatient(data.patient); }
    catch (err) { setPhaseStatusError(err.response?.data?.message || 'Phase status could not be changed'); }
  };
  const canEditMedicineSupply = (canEditStageDetails || user?.role === ROLES.ASSISTANT_DOCTOR) && !readOnlyView;
  const canEditPatientIdentity = roleAllowed([ROLES.ADMIN, ROLES.POST_COUNSELOR, ROLES.ASSISTANT_DOCTOR, ROLES.PSYCHOLOGIST], user) && !readOnlyView;
  const canEditPatientRecords = roleAllowed([ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT, ROLES.POST_COUNSELOR, ROLES.ASSISTANT_DOCTOR, ROLES.PSYCHOLOGIST], user) && !readOnlyView;
  const canAddPayment = roleAllowed([ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT, ROLES.POST_COUNSELOR, ROLES.ASSISTANT_DOCTOR, ROLES.PSYCHOLOGIST], user) && !readOnlyView;
  // Medicine is requested from its purchase order (Purchase Orders > PO details). Only Admin keeps the old
  // direct request here, for records made before purchase orders.
  const canRequestMedicine = canManage;
  const canUpdateFamilySessions = !readOnlyView;
  const canEditPatientDetails = !isLimitedViewer && !isPsychologist && !isReceptionistAccounts && !readOnlyView;
  const canEditPostCounselor = canManage || isPostCounselor;
  const canEditPayments = canManage || isPostCounselor;

  // Every field goes through the same PATCH endpoint; the response is the fresh patient record.
  const saveField = async (fieldKey, rawValue) => {
    const numericFields = ['currentStage'];
    const payload = { [fieldKey]: numericFields.includes(fieldKey) ? Number(rawValue) : rawValue };
    const { data } = await api.patch(`/patients/${id}`, payload);
    setPatient(data.patient);
  };

  // Package Name / Total Amount save individually and immediately, same as the fields above.
  const saveStageField = async (fieldKey, rawValue) => {
    const numberFields = ['totalAmount', 'medicineMonthsGiven'];
    const booleanFields = ['medicineFullyGiven', 'medicineConnectDone'];
    const dateFields = ['consultationDate', 'medicineNextConnectDate', 'medicineTakenDate', 'medicineExplainDate'];
    const payload = {
      [fieldKey]: numberFields.includes(fieldKey)
        ? Number(rawValue) || 0
        : booleanFields.includes(fieldKey)
          ? rawValue === true || rawValue === 'true'
          : dateFields.includes(fieldKey)
            ? rawValue || null
            : rawValue,
    };
    const { data } = await api.patch(`/patients/${id}/stages/${activeStageTab}`, payload);
    setPatient(data.patient);
  };

  const openStageInfo = (s) => {
    if (openInfoStage === s.number) {
      setOpenInfoStage(null);
      return;
    }
    setStageForm({
      number: s.number,
      status: s.status,
      date: s.date ? s.date.slice(0, 10) : '',
    });
    setStageFormError('');
    setOpenInfoStage(s.number);
  };

  const saveStageInfo = async () => {
    setStageSaving(true);
    setStageFormError('');
    try {
      const { data } = await api.patch(`/patients/${id}/stages/${stageForm.number}`, {
        status: stageForm.status,
        date: stageForm.date || null,
      });
      setPatient(data.patient);
      setOpenInfoStage(null);
    } catch (err) {
      setStageFormError(err.response?.data?.message || 'Could not save phase');
    } finally {
      setStageSaving(false);
    }
  };

  const handleAddPayment = async (payload) => {
    const formData = new FormData();
    formData.append('amount', payload.amount);
    formData.append('date', payload.date);
    formData.append('paymentMode', payload.paymentMode);
    formData.append('notes', payload.notes || '');
    // Card charge: in its own field, never in the amount (the balance goes down by the amount only).
    if (payload.cardCharge !== '' && payload.cardCharge != null) formData.append('cardCharge', payload.cardCharge);
    if (isOnlineLike(payload.paymentMode)) {
      formData.append('payToBank', payload.payToBank || '');
      formData.append('utr', payload.utr || '');
      formData.append('transactionId', payload.transactionId || '');
      if (payload.utrEntries) formData.append('utrEntries', payload.utrEntries);
    } else if (payload.paymentMode === PAYMENT_MODES.SPLIT) {
      formData.append('payToBank', payload.payToBank || '');
      formData.append('splits', payload.splits || '[]');
    } else {
      formData.append('receivedBy', payload.receivedBy || '');
    }
    if (payload.purchaseOrderId) formData.append('purchaseOrderId', payload.purchaseOrderId);
    (payload.files || []).forEach((file) => formData.append('screenshot', file));
    const { data } = await api.post(`/patients/${id}/stages/${activeStageTab}/payments`, formData);
    setPatient(data.patient);
  };

  const handleUpdatePayment = async (paymentId, payload) => {
    const formData = new FormData();
    formData.append('amount', payload.amount);
    formData.append('date', payload.date);
    formData.append('paymentMode', payload.paymentMode);
    formData.append('notes', payload.notes || '');
    // Card charge: in its own field, never in the amount (the balance goes down by the amount only).
    if (payload.cardCharge !== '' && payload.cardCharge != null) formData.append('cardCharge', payload.cardCharge);
    if (isOnlineLike(payload.paymentMode)) {
      formData.append('payToBank', payload.payToBank || '');
      formData.append('utr', payload.utr || '');
      formData.append('transactionId', payload.transactionId || '');
      // Always sent on edit so going back to one UTR clears the old list.
      formData.append('utrEntries', payload.utrEntries || '[]');
    } else if (payload.paymentMode === PAYMENT_MODES.SPLIT) {
      formData.append('payToBank', payload.payToBank || '');
      formData.append('splits', payload.splits || '[]');
    } else {
      formData.append('receivedBy', payload.receivedBy || '');
    }
    (payload.files || []).forEach((file) => formData.append('screenshot', file));
    const { data } = await api.patch(`/patients/${id}/stages/${activeStageTab}/payments/${paymentId}`, formData);
    setPatient(data.patient);
  };

  const handleDeletePayment = async (stageNumber, payment) => {
    if (!window.confirm(`Delete the ${formatMoney(payment.amount)} payment from Phase ${stageNumber}?`)) return;
    setDeletingPaymentId(payment.id);
    setPaymentApproveError('');
    try {
      const { data } = await api.delete(`/patients/${id}/stages/${stageNumber}/payments/${payment.id}`);
      setPatient(data.patient);
    } catch (err) {
      setPaymentApproveError(err.response?.data?.message || 'Could not delete payment');
    } finally {
      setDeletingPaymentId(null);
    }
  };

  const handleDeletePatient = async () => {
    const label = patient.patientCode || patient.patientName;
    if (!window.confirm(`Permanently delete ${patient.patientName} (${label}) and all related patient records? This cannot be undone.`)) return;
    setDeletingPatient(true);
    setDeletePatientError('');
    try {
      await api.delete(`/patients/${id}`);
      navigate('/admin/patients', { replace: true });
    } catch (err) {
      setDeletePatientError(err.response?.data?.message || 'Could not delete patient');
      setDeletingPatient(false);
    }
  };

  const handleApprovePayment = async (stageNumber, paymentId) => {
    setApprovingPaymentId(paymentId);
    setPaymentApproveError('');
    try {
      const { data } = await api.patch(`/patients/${id}/stages/${stageNumber}/payments/${paymentId}/approve`);
      setPatient(data.patient);
    } catch (err) {
      setPaymentApproveError(err.response?.data?.message || 'Could not approve payment');
    } finally {
      setApprovingPaymentId(null);
    }
  };

  const openFinancialAction = (type, payment, refund = null) => {
    setRefundMode('full');
    setFinancialAction({ type, payment, refund, stageNumber: activeStageTab });
    setFinancialForm({ amount: '', reason: '', paymentMode: 'online', referenceNumber: '', payoutNote: '' });
    setFinancialError('');
    setRefundFiles([]);
  };

  const submitFinancialAction = async (event) => {
    event.preventDefault();
    const { type, payment, refund, stageNumber } = financialAction;
    const base = `/patients/${id}/stages/${stageNumber}/payments/${payment?.id}`;
    setFinancialSaving(true);
    setFinancialError('');
    try {
      let response;
      if (type === 'cancel') response = await api.patch(`${base}/cancel`, { reason: financialForm.reason });
      if (type === 'initiate' || type === 'pay') {
        const body = new FormData();
        const values = type === 'initiate' ? { amount: refundMode === 'full' ? totalRefundable : financialForm.amount, refundMode, reason: financialForm.reason } : { action: 'pay', paymentMode: financialForm.paymentMode, referenceNumber: financialForm.referenceNumber, payoutNote: financialForm.payoutNote };
        Object.entries(values).forEach(([key, value]) => body.append(key, value));
        refundFiles.forEach((file) => body.append('screenshot', file));
        response = type === 'initiate' ? await api.post(`/patients/${id}/refunds`, body) : await api.patch(`${base}/refunds/${refund.id}`, body);
      }
      if (type === 'settle') response = await api.patch(`${base}/refunds/${refund.id}`, { action: 'settle' });
      setPatient(response.data.patient);
      setFinancialAction(null);
    } catch (err) {
      setFinancialError(err.response?.data?.message || 'Could not update payment');
    } finally {
      setFinancialSaving(false);
    }
  };

  const handleRequestMedicine = async ({ medicines, notes, files = [], requestId, createNew = false }) => {
    const formData = new FormData();
    formData.append('medicines', medicines);
    formData.append('notes', notes || '');
    if (requestId) formData.append('requestId', requestId);
    if (createNew) formData.append('createNew', 'true');
    files.forEach((file) => formData.append('prescription', file));
    const { data } = await api.post(`/patients/${id}/stages/${activeStageTab}/medicine-request`, formData);
    setPatient(data.patient);
  };

  const patchScheduleEntry = async (url, payload) => {
    const files = payload.files || [];
    if (!files.length) {
      const { files: _files, ...jsonPayload } = payload;
      return api.patch(url, jsonPayload);
    }

    const formData = new FormData();
    Object.entries(payload).forEach(([key, value]) => {
      if (key === 'files' || value === undefined) return;
      formData.append(key, typeof value === 'object' && value !== null ? JSON.stringify(value) : value);
    });
    files.forEach((file) => formData.append('completionFiles', file));
    return api.patch(url, formData);
  };

   const handleAddFollowUp = async ({ dateTime, notes, followUpType }) => {
    const { data } = await api.post(`/patients/${id}/stages/${activeStageTab}/followups`, { dateTime, notes, followUpType });
    setPatient(data.patient);
  };

  const handleUpdateFollowUpStatus = async (entryId, status, extra = {}) => {
    const { data } = await patchScheduleEntry(`/patients/${id}/stages/${activeStageTab}/followups/${entryId}`, { status, ...extra });
    setPatient(data.patient);
    if (status === 'completed') setOutcomeTarget({ field: 'followups', stage: activeStageTab, entryId, label: 'Follow-up' });
  };

  const handleUploadFollowUpVideo = async (entryId, video) => {
    const formData = new FormData();
    formData.append('video', video);
    const { data } = await api.post(`/patients/${id}/stages/${activeStageTab}/followups/${entryId}/video`, formData);
    setPatient(data.patient);
    setOutcomeTarget({ field: 'followups', stage: activeStageTab, entryId, label: 'Follow-up' });
  };

  const handleDeleteFollowUp = async (entryId) => {
    const { data } = await api.delete(`/patients/${id}/stages/${activeStageTab}/followups/${entryId}`);
    setPatient(data.patient);
  };

  const handleAddFamilySession = async ({ dateTime, notes, followUpType }) => {
    const { data } = await api.post(`/patients/${id}/stages/${activeStageTab}/family-sessions`, {
      dateTime,
      notes,
      followUpType,
    });
    setPatient(data.patient);
  };

  const handleUpdateFamilySessionStatus = async (entryId, status, extra = {}) => {
    const { data } = await patchScheduleEntry(`/patients/${id}/stages/${activeStageTab}/family-sessions/${entryId}`, { status, ...extra });
    setPatient(data.patient);
    if (status === 'completed') setOutcomeTarget({ field: 'family-sessions', stage: activeStageTab, entryId, label: 'Family session' });
  };

  const handleDeleteFamilySession = async (entryId) => {
    const { data } = await api.delete(`/patients/${id}/stages/${activeStageTab}/family-sessions/${entryId}`);
    setPatient(data.patient);
  };

  // One shared notepad per stage for Follow-ups and one for Family Sessions — every
  // user only ever sees/adds/removes their own notes here, never a teammate's.
  const fetchScheduleNotes = async (scheduleField) => {
    const { data } = await api.get(`/patients/${id}/stages/${activeStageTab}/${scheduleField}/notes`);
    return data.notes;
  };

  const addScheduleNote = async (scheduleField, text) => {
    const { data } = await api.post(`/patients/${id}/stages/${activeStageTab}/${scheduleField}/notes`, { text });
    return data.notes;
  };

  const deleteScheduleNote = async (scheduleField, noteId) => {
    const { data } = await api.delete(`/patients/${id}/stages/${activeStageTab}/${scheduleField}/notes/${noteId}`);
    return data.notes;
  };

  const handleRequestAdvice = async ({ query, isUrgent, images = [] }) => {
    if (!activeStageTab) return;
    await api.post(`/advice/patients/${id}`, queryForm({ query, isUrgent, stage: activeStageTab, files: images }));
    await loadPatientData({ silent: true });
  };

  const handleEditAdviceRequest = async (requestId, { query, isUrgent, images = [], removeImages = [] }) => {
    await api.patch(`/advice/${requestId}/request`, queryForm({ query, isUrgent, files: images, removeImages }));
    await loadPatientData({ silent: true });
  };

  const handleApprovePatient = async () => {
    setApproveSaving(true);
    setApproveError('');
    try {
      const { data } = await api.patch(`/patients/${id}/approve`);
      setPatient(data.patient);
    } catch (err) {
      setApproveError(err.response?.data?.message || 'Could not approve patient');
    } finally {
      setApproveSaving(false);
    }
  };

  const openCloseModal = () => {
    setCloseReason('');
    setCloseError('');
    setCloseModalOpen(true);
  };

  const handleClosePatient = async (e) => {
    e.preventDefault();
    setCloseSaving(true);
    setCloseError('');
    try {
      const { data } = await api.patch(`/patients/${id}/status`, { isActive: false, reason: closeReason.trim() });
      setPatient(data.patient);
      setCloseModalOpen(false);
    } catch (err) {
      setCloseError(err.response?.data?.message || 'Could not close patient');
    } finally {
      setCloseSaving(false);
    }
  };

  // The "Actor patient" tag: put on / taken off here; the patient is then on the Actor patients card (home).
  const [tagSaving, setTagSaving] = useState(false);
  const isActorPatient = Boolean(patient?.tags?.includes('actor'));
  // "Known person" (Doctor / Admin): their medicine goes on without waiting for a payment.
  const isKnownPerson = Boolean(patient?.tags?.includes('known'));
  const toggleKnownTag = async () => {
    if (!window.confirm(isKnownPerson
      ? 'Remove the "Known person" tag? Payments are needed again before medicine release and handover.'
      : 'Tag as "Known person"? Their medicine then goes on to release and handover without waiting for a payment, and a pending exception payment of their PO counts as approved.')) return;
    setTagSaving(true);
    try {
      const { data } = await api.patch(`/patients/${id}/tags`, { tag: 'known', on: !isKnownPerson });
      setPatient(data.patient);
    } catch (err) {
      window.alert(err.response?.data?.message || 'Could not change the tag');
    } finally {
      setTagSaving(false);
    }
  };
  const toggleActorTag = async () => {
    if (isActorPatient && !window.confirm('Remove the "Actor patient" tag from this patient?')) return;
    setTagSaving(true);
    try {
      const { data } = await api.patch(`/patients/${id}/tags`, { tag: 'actor', on: !isActorPatient });
      setPatient(data.patient);
    } catch (err) {
      window.alert(err.response?.data?.message || 'Could not change the tag');
    } finally {
      setTagSaving(false);
    }
  };

  const handleReactivatePatient = async () => {
    setReactivateSaving(true);
    setReactivateError('');
    try {
      const { data } = await api.patch(`/patients/${id}/status`, { isActive: true });
      setPatient(data.patient);
    } catch (err) {
      setReactivateError(err.response?.data?.message || 'Could not reactivate patient');
    } finally {
      setReactivateSaving(false);
    }
  };

  // Live view of the open tab's stage (reflects payments as they're added)
  const activeStage = patient?.stages?.find((s) => s.number === activeStageTab);
  const refundablePayments = (patient?.stages || []).flatMap((stage) => (stage.payments || []).map((pay) => ({ ...pay, stageNumber: stage.number })))
    .filter((pay) => pay.approvalStatus === 'approved')
    .map((pay) => ({ ...pay, availableCents: Math.max(0, Math.round(Number(pay.amount) * 100) - (pay.refunds || []).reduce((sum, refund) => sum + Math.round(Number(refund.amount) * 100), 0)) }))
    .filter((pay) => pay.availableCents > 0);
  const totalRefundable = refundablePayments.reduce((sum, pay) => sum + pay.availableCents, 0) / 100;
  const patientRefunds = (patient?.stages || []).flatMap((stage) => stage.payments || []).flatMap((pay) => pay.refunds || []);
  const hasPendingRefund = patientRefunds.some((refund) => refund.status === 'initiated');
  const hasPaidRefund = patientRefunds.some((refund) => ['paid', 'settled'].includes(refund.status));
  // The typed medicine-connect reminder (next connect date) was retired: the supply is read PO by PO now.
  const activeMedicineConnectDue = false;
  const activeStageAdviceRows = adviceRows.filter((row) => Number(row.stage) === Number(activeStageTab));
  const canRequestAdvice = roleAllowed([ROLES.ADMIN, ROLES.ASSISTANT_DOCTOR, ROLES.PSYCHOLOGIST], user) && !readOnlyView;
  const postCounselorSelectOptions = [
    { value: '', label: 'Not selected' },
    ...(activeStage?.postCounselor?.id && !postCounselorOptions.some((counselor) => String(counselor.id) === String(activeStage.postCounselor.id))
      ? [{ value: activeStage.postCounselor.id, label: activeStage.postCounselor.name }]
      : []),
    ...postCounselorOptions.map((counselor) => ({ value: counselor.id, label: counselor.name })),
  ];

  // Page tabs. The open tab is kept in the URL (?tab=) so a link or the Back button returns to it.
  const anyPendingPayment = (patient?.stages || []).some((stage) => (stage.payments || []).some((pay) => pay.approvalStatus === 'pending'));
  const pageTabs = [
    { key: 'overview', label: 'Overview', icon: UserRound },
    ...(PO_TAB_ROLES.includes(user?.role) ? [{ key: 'orders', label: 'Purchase Orders', icon: ClipboardList }] : []),
    { key: 'phases', label: 'Phases & Payments', icon: IndianRupee, dot: anyPendingPayment },
    { key: 'medicine', label: 'Medicine', icon: PackageCheck, dot: Boolean(patient?.hasDueMedicineConnect) },
    ...(!isLimitedViewer ? [{ key: 'sessions', label: 'Sessions & Advice', icon: CalendarClock }, { key: 'calls', label: 'Calls', icon: PhoneCall }, { key: 'activity', label: 'Activity', icon: History }] : []),
  ];
  const requestedTab = searchParams.get('tab');
  const activeTab = pageTabs.some((tab) => tab.key === requestedTab) ? requestedTab : 'overview';
  const openTab = (key) => setSearchParams((params) => { const next = new URLSearchParams(params); if (key === 'overview') next.delete('tab'); else next.set('tab', key); return next; }, { replace: true });
  const stageTotals = (patient?.stages || []).reduce((sum, stage) => ({ paid: sum.paid + Number(stage.amountPaid || 0), left: sum.left + Number(stage.remainingAmount || 0) }), { paid: 0, left: 0 });
  const phaseTabTitle = { phases: ['Treatment phases & payments', 'Package, payments, bills and PO paper of the selected phase.'], medicine: ['Medicine supply & requests', 'Medicine given, next connect and the medicine requests of the selected phase.'], sessions: ['Follow-ups, family sessions & advice', 'Sessions and doctor advice of the selected phase.'] }[activeTab] || ['', ''];

  return (
    <div className="patient-details">
      <button
        type="button"
        onClick={() => {
          // Genuine "back" — returns to whichever page/list state (Dashboard, Follow-ups,
          // a specific All Patients page/search, etc.) this was opened from. Only when
          // there's nowhere to go back to (direct link, fresh tab) does it fall back.
          const historyIndex = window.history.state?.idx;
          if (typeof historyIndex === 'number' && historyIndex > 0) {
            navigate(-1);
          } else {
            navigate('/admin/patients');
          }
        }}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-sage hover:text-charcoal mb-5"
      >
        <ArrowLeft size={15} /> Back
      </button>
      {patient && !guard.fresh && !loadError && <span className="ml-3 text-xs text-charcoal/55" role="status">Showing the last copy. Checking for changes...</span>}
      <PaymentCancelAlerts patientId={id} className="mb-4" />

      {!patient && !loadError ? (
        <Card className="text-center text-sm text-charcoal/55 py-10">Loading patient…</Card>
      ) : loadError ? (
        <Card className="flex flex-col items-center text-center gap-2 py-10">
          <AlertTriangle size={22} className="text-[#8C3B2E]" />
          <p className="text-sm text-charcoal font-medium">{loadError}</p>
          <Button variant="outline" size="sm" onClick={() => window.location.reload()} className="mt-1">
            Try again
          </Button>
        </Card>
      ) : null}
      {/* The patient's own part: shut (nothing can be pressed) while it still shows the last copy. */}
      <div ref={guard.ref} key={guard.version} className={guard.className} aria-busy={!guard.fresh}>
      {!patient || loadError ? null : (
        <>
        <Card padded={false} className="overflow-hidden">
          <div className="flex flex-wrap items-start gap-4 p-4 sm:p-5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-charcoal font-display text-lg font-extrabold text-white sm:h-14 sm:w-14" aria-hidden="true">
              {(patient.patientName || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}
            </span>
            <div className="min-w-[220px] flex-1">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <h1 className="min-w-0 break-words font-display text-xl font-extrabold leading-tight text-charcoal sm:text-[22px]">{patient.patientName}</h1>
                <HeaderEditButton
                  label="Patient Name"
                  value={patient.patientName || ''}
                  onSave={(val) => saveField('patientName', val)}
                  readOnly={!canEditPatientIdentity}
                />
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-0.5 rounded-full bg-[#E9EFE9] py-0.5 pl-2.5 pr-1 font-mono text-[11px] font-bold text-sage">
                  {patient.patientCode || `PT-${String(patient.id).slice(-6).toUpperCase()}`}
                  <HeaderEditButton
                    label="Patient ID"
                    value={patient.patientCode || ''}
                    onSave={(val) => saveField('patientCode', val)}
                    readOnly={!canEditPatientIdentity}
                  />
                </span>
                <span className="inline-flex items-center gap-0.5">
                  <Badge tone={isAutism ? 'teal' : 'amber'}>{patient.categoryLabel}</Badge>
                  <HeaderEditButton
                    label="Category"
                    type="select"
                    options={ALL_PATIENT_CATEGORIES.map((category) => ({ value: category, label: CATEGORY_LABELS[category] }))}
                    value={patient.category}
                    onSave={(val) => saveField('category', val)}
                    readOnly={!canEditPatientIdentity}
                  />
                </span>
                {!patient.isActive ? <Badge tone="inactive">Inactive</Badge> : patient.approvalStatus === 'pending' ? <Badge tone="orange">Approval pending</Badge> : <Badge tone="green">Approved · Active</Badge>}
                {isActorPatient && <span title={patient.tagMeta?.actor ? `Tagged by ${patient.tagMeta.actor.byName || '-'} on ${formatDate(patient.tagMeta.actor.at)}` : 'Actor patient'}><Badge tone="purple"><Clapperboard size={11} />Actor patient</Badge></span>}
                {hasPendingRefund && <Badge tone="amber">Refund initiated</Badge>}
                {hasPaidRefund && <Badge tone="teal">Refunded</Badge>}
              </div>
              <p className="mt-1.5 text-[12.5px] text-charcoal/60">
                {[patient.age ? `Age ${patient.age}` : '', patient[guardianKey] || '', patient.number || '', `Added ${formatDate(patient.createdAt)}`].filter(Boolean).join(' · ')}
              </p>
              {patient.approvalStatus === 'approved' && patient.approvedByName && (
                <p className="mt-0.5 text-xs text-charcoal/45">
                  Approved by {patient.approvedByName}{patient.approvedAt ? ` on ${formatDate(patient.approvedAt)}` : ''}
                </p>
              )}
            </div>
            <div className="flex w-full flex-col items-stretch gap-3 sm:w-auto sm:items-end">
              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                {/* Call: not a dial - fetches this patient's calls of the last 10 minutes from the staff phones (Calls tab). */}
                {!isLimitedViewer
                  ? <button type="button" onClick={() => { setCallSearchAt(Date.now()); openTab('calls'); }} title="पिछले 10 min की calls (call app वाले phones से) लाएँ" className="inline-flex items-center gap-1.5 rounded-[10px] border border-cardline bg-white px-3 py-2 text-xs font-bold text-charcoal hover:bg-[#FBF7ED]"><PhoneOutgoing size={14} />Call</button>
                  : patient.number && <a href={`tel:${patient.number}`} className="inline-flex items-center gap-1.5 rounded-[10px] border border-cardline bg-white px-3 py-2 text-xs font-bold text-charcoal hover:bg-[#FBF7ED]"><PhoneOutgoing size={14} />Call</a>}
                {patient.number && <a href={`https://wa.me/91${String(patient.number).replace(/\D/g, '').slice(-10)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-[10px] border border-cardline bg-white px-3 py-2 text-xs font-bold text-charcoal hover:bg-[#FBF7ED]"><MessageSquareText size={14} />WhatsApp</a>}
                {/* Book the patient's next visit (PCC / Manager / Admin), like Reception's direct appointment. */}
                {roleAllowed([ROLES.ADMIN, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR], user) && <BookNextAppointment patientId={id} compact />}
                {patient.canEditTags && (
                  <button
                    type="button"
                    onClick={toggleActorTag}
                    disabled={tagSaving}
                    className={`inline-flex items-center gap-1.5 rounded-[10px] border px-3 py-2 text-xs font-bold transition disabled:opacity-50 ${isActorPatient ? 'border-[#4C2F8F]/30 bg-[#EFE9FA] text-[#4C2F8F] hover:bg-[#E4DBF7]' : 'border-cardline bg-white text-charcoal hover:bg-[#FBF7ED]'}`}
                  >
                    <Clapperboard size={14} />{tagSaving ? 'Saving...' : isActorPatient ? 'Remove Actor tag' : 'Tag as Actor patient'}
                  </button>
                )}
                {(patient.canTagKnown || isKnownPerson) && (
                  <button
                    type="button"
                    onClick={patient.canTagKnown ? toggleKnownTag : undefined}
                    disabled={tagSaving || !patient.canTagKnown}
                    title={patient.canTagKnown ? 'Known person: medicine goes on without waiting for a payment' : 'Known person (tagged by the Doctor / Admin)'}
                    className={`inline-flex items-center gap-1.5 rounded-[10px] border px-3 py-2 text-xs font-bold transition disabled:cursor-default ${isKnownPerson ? 'border-[#1F6B41]/30 bg-[#E7F4EC] text-[#1F6B41] hover:bg-[#DCEFE3]' : 'border-cardline bg-white text-charcoal hover:bg-[#FBF7ED]'}`}
                  >
                    <HeartHandshake size={14} />{tagSaving ? 'Saving...' : isKnownPerson ? (patient.canTagKnown ? 'Known person · remove' : 'Known person') : 'Tag as Known person'}
                  </button>
                )}
                {patient.canToggleActive && patient.isActive && (
                  <button
                    type="button"
                    onClick={openCloseModal}
                    className="inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-2 text-xs font-semibold text-charcoal/60 hover:bg-[#F3EEE2]"
                  >
                    <UserX size={14} /> Close Patient
                  </button>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={handleDeletePatient}
                    disabled={deletingPatient}
                    className="inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-2 text-xs font-semibold text-[#8C3B2E] hover:bg-[#8C3B2E]/8 disabled:opacity-50"
                  >
                    <Trash2 size={14} /> {deletingPatient ? 'Deleting...' : 'Delete Patient'}
                  </button>
                )}
              </div>
              <div className="w-full space-y-1 rounded-xl bg-[#FBF7ED] px-3 py-2 text-xs text-charcoal/60 sm:w-auto">
                <div className="grid grid-cols-[76px_minmax(80px,auto)_34px] items-center gap-1">
                  <span className="text-[10px] font-bold uppercase">Center Name</span>
                  <span className="font-semibold text-charcoal">{patient.centerName || 'Not added'}</span>
                  <HeaderEditButton label="Center Name" value={patient.centerName || ''} onSave={(val) => saveField('centerName', val)} readOnly={!canEditPatientDetails} />
                </div>
                <div className="grid grid-cols-[76px_minmax(80px,auto)_34px] items-center gap-1">
                  <span className="text-[10px] font-bold uppercase">Center ID</span>
                  <span className="font-semibold text-charcoal">{patient.centerId || 'Not added'}</span>
                  <HeaderEditButton label="Center ID" value={patient.centerId || ''} onSave={(val) => saveField('centerId', val)} readOnly={!canEditPatientDetails} />
                </div>
              </div>
            </div>
            {deletePatientError && <p className="w-full text-xs text-[#8C3B2E]">{deletePatientError}</p>}
          </div>

          {!patient.isActive && (
            <div className="mx-6 mb-2 flex flex-col gap-3 rounded-lg border border-charcoal/20 bg-charcoal/5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <UserX size={18} className="mt-0.5 shrink-0 text-charcoal/55" />
                <div>
                  <p className="text-sm font-bold text-charcoal">Inactive patient</p>
                  <p className="mt-0.5 text-xs text-charcoal/60">
                    Closed {formatDate(patient.inactivatedAt)}{patient.inactivatedByName ? ` by ${patient.inactivatedByName}` : ''}
                    {patient.inactiveReason ? ` — ${patient.inactiveReason}` : ''}. Hidden from the patient list and no follow-up/family-session reminders fire while closed.
                  </p>
                  {reactivateError && <p className="mt-1 text-xs font-semibold text-[#8C3B2E]">{reactivateError}</p>}
                </div>
              </div>
              {patient.canToggleActive && (
                <Button size="sm" variant="outline" onClick={handleReactivatePatient} disabled={reactivateSaving} className="shrink-0">
                  <RotateCcw size={14} /> {reactivateSaving ? 'Reactivating...' : 'Reactivate'}
                </Button>
              )}
            </div>
          )}

          {patient.approvalStatus === 'pending' && (
            <div className="mx-6 mb-2 flex flex-col gap-3 rounded-lg border border-[#9C6B2E]/35 bg-[#9C6B2E]/8 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <Clock size={18} className="mt-0.5 shrink-0 text-[#9C6B2E]" />
                <div>
                  <p className="text-sm font-bold text-[#9C6B2E]">Pending accounts approval</p>
                  <p className="mt-0.5 text-xs text-charcoal/60">
                    This patient was just added and stays hidden from the assigned PCC until approved. Check the package and payments below, then approve.
                  </p>
                  {approveError && <p className="mt-1 text-xs font-semibold text-[#8C3B2E]">{approveError}</p>}
                </div>
              </div>
              {patient.canApprove && (
                <Button size="sm" onClick={handleApprovePatient} disabled={approveSaving} className="shrink-0">
                  <Check size={14} /> {approveSaving ? 'Approving...' : 'Approve Patient'}
                </Button>
              )}
            </div>
          )}

          {/* At-a-glance strip: where the patient is and what is owed */}
          {readOnlyView && <p className="flex flex-wrap items-center gap-2 border-t border-[#F0E8D8] bg-[#EEF3FB] px-4 py-2 text-[12.5px] font-semibold text-[#24476F]"><UserRound size={14} />Read only — is patient ke PCC {patient.assignedDoctor?.name || '—'} hain. Aap sab padh sakte hain; badlav sirf assigned PCC karega. Aapko diya gaya follow-up / session Follow-ups &amp; Family Sessions se complete karein.</p>}
          <div className="grid gap-2.5 border-t border-[#F0E8D8] bg-[#FCFAF5] p-3 sm:p-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
            {[
              ['Current phase', STAGE_LABELS[patient.currentStage] || '-', Layers, ''],
              // The patient's file from the Records Room, up here where everyone sees it (it used to sit inside the phase).
              ['Patient file (Records Room)', recordRoomFiles.length ? (
                <span className="block">
                  {recordRoomFiles.map((file) => <a key={file.id} href={`${SERVER_BASE}${file.pdfUrl}`} target="_blank" rel="noreferrer" title={file.pdfName} className="block truncate text-sage hover:text-charcoal hover:underline">{file.pdfName}</a>)}
                  <span className="block truncate text-[11px] font-semibold text-charcoal/55">{recordRoomFiles.map((file) => [file.pdfPageCount ? `${file.pdfPageCount} pages` : 'PDF', file.pdfUpdatedAt ? `updated ${formatDate(file.pdfUpdatedAt)}` : ''].filter(Boolean).join(' · ')).join(' | ')}</span>
                </span>
              ) : <span className="text-sm font-semibold italic text-charcoal/40">Not scanned yet</span>, FileText, ''],
              ['PCC', patient.assignedDoctor?.name || 'Not assigned', UserRound, ''],
              ['Paid (verified)', formatMoney(stageTotals.paid), IndianRupee, 'green'],
              ['Balance', formatMoney(stageTotals.left), Clock, stageTotals.left > 0 ? 'orange' : ''],
            ].map(([label, value, Icon, tone]) => (
              <div key={label} className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${tone === 'orange' ? 'border-[#FDBA74] bg-[#FFF7ED]' : tone === 'green' ? 'border-[#CFE6D7] bg-[#F6FBF7]' : 'border-[#EFE3CF] bg-white'}`}>
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${tone === 'orange' ? 'bg-[#F97316]/15 text-[#C2410C]' : tone === 'green' ? 'bg-[#2F8F5B]/12 text-[#1F6B41]' : 'bg-sage/10 text-sage'}`}><Icon size={17} /></span>
                <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-wide text-charcoal/50">{label}</p><p className={`truncate font-display text-[15px] font-extrabold ${tone === 'orange' ? 'text-[#C2410C]' : tone === 'green' ? 'text-[#1F6B41]' : 'text-charcoal'}`}>{value}</p></div>
              </div>
            ))}
          </div>
        </Card>

        {/* Page tabs */}
        <nav className="sticky top-0 z-20 mt-4 flex gap-1 overflow-x-auto border-b border-[#E8DFCB] bg-cream/95 backdrop-blur" aria-label="Patient sections">
          {pageTabs.map(({ key, label, icon: Icon, dot }) => (
            <button key={key} type="button" onClick={() => openTab(key)} aria-current={activeTab === key ? 'page' : undefined}
              className={`relative -mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-[13px] font-semibold transition ${activeTab === key ? 'border-sage text-charcoal' : 'border-transparent text-charcoal/60 hover:text-charcoal'}`}>
              <Icon size={15} className={activeTab === key ? 'text-sage' : ''} />{label}
              {dot && <span className="rounded-full bg-[#F97316] px-1.5 text-[10px] font-bold leading-4 text-white" aria-label="needs attention">!</span>}
            </button>
          ))}
        </nav>

        {activeTab === 'overview' && (
        <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className="rounded-[14px] border border-[#E8DFCB] bg-white p-4 sm:p-[18px]">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="font-display text-[14px] font-bold text-charcoal">Contact &amp; family</h2>
            <span className="text-[11.5px] text-charcoal/55">Click a value to edit it</span>
          </div>
          <div className="space-y-0.5">
            <EditableField layout="row" label="Age" value={patient.age ?? ''} onSave={(val) => saveField('age', val)} readOnly={!canEditPatientDetails} />
            <EditableField layout="row" label={isAutism ? "Father's Number" : 'Phone Number'} value={patient.number} placeholder="Not added" onSave={(val) => saveField('number', val)} readOnly={!canEditPatientDetails} />
            <EditableField layout="row" label={isAutism ? 'Father / Mother Name' : 'Relative Name'} value={patient[guardianKey]} placeholder="Not added" onSave={(val) => saveField(guardianKey, val)} readOnly={!canEditPatientDetails} />
            <EditableField layout="row" label={isAutism ? "Mother's Number" : 'Relative Number'} value={patient.alternateNumber} placeholder="Not added" onSave={(val) => saveField('alternateNumber', val)} readOnly={!canEditPatientDetails} />
          </div>
          {(patient.profileFields || []).length > 0 && (
            <div className="mt-3 border-t border-[#F0E8D8] pt-3">
              <p className="mb-1 px-2 text-[10.5px] font-bold uppercase tracking-wide text-sage">Child &amp; family details</p>
              <div className="space-y-0.5">
                {patient.profileFields.map((definition) => (
                  <EditableField
                    key={definition.key}
                    layout="row"
                    label={definition.label}
                    type={definition.type === 'select' ? 'select' : definition.type === 'date' ? 'date' : 'text'}
                    options={definition.type === 'select' ? [{ value: '', label: 'Not added' }, ...definition.options.map((option) => ({ value: option, label: option }))] : undefined}
                    value={patient[definition.key] || ''}
                    placeholder="Not added"
                    onSave={(val) => saveField(definition.key, val)}
                    readOnly={!canEditPatientDetails}
                  />
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="rounded-[14px] border border-[#E8DFCB] bg-white p-4 sm:p-[18px]">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="font-display text-[14px] font-bold text-charcoal">Care team</h2>
          </div>
          <div className="space-y-0.5">
            <EditableField layout="row" label="Current Phase" type="select" options={STAGE_OPTIONS} value={patient.currentStage} onSave={(val) => saveField('currentStage', val)} readOnly={!canEditPatientDetails} />
            {canAssignDoctor ? (
              <EditableField
                layout="row"
                label="Assigned PCC"
                type="select"
                options={[...(pccChanger ? [] : [{ value: '', label: 'Unassigned' }]), ...doctorOptions.map((d) => ({ value: d.id, label: d.name }))]}
                value={patient.assignedDoctor?.id || ''}
                onSave={(val) => saveField('assignedDoctor', val || null)}
              />
            ) : null}
            {canAssignDoctor && <p className="px-2 pb-1 text-[11px] text-charcoal/55">A new PCC gets everything still to be done for this patient (open Care Schedule sessions, the medicine explanation not given yet); what was already done stays with who did it.</p>}
            {canAssignDoctor ? null : (
              <div className="grid grid-cols-[minmax(0,140px)_minmax(0,1fr)] gap-3 px-2 py-1.5 text-[13px]"><span className="text-[12.5px] font-medium text-charcoal/60">Assigned PCC</span><span className="font-semibold text-charcoal">{patient.assignedDoctor?.name || 'Not assigned'}</span></div>
            )}
          </div>
          <div className="mt-3 border-t border-[#F0E8D8] pt-3">
            <p className="mb-1 px-2 text-[10.5px] font-bold uppercase tracking-wide text-charcoal/60">Treatment phases</p>
            {phaseStatusError && <p role="alert" className="mx-2 mb-1 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{phaseStatusError}</p>}
            <ol>
              {(patient.stages || []).map((stage) => {
                const current = stage.number === patient.currentStage;
                const started = Number(stage.totalAmount || 0) > 0 || (stage.status && stage.status !== 'not_started');
                const request = [...(stage.medicineRequests || [])].reverse().find((r) => r.status && r.status !== 'cancelled');
                return (
                  <li key={stage.number} className="flex items-center gap-1.5">
                    <button type="button" onClick={() => { setActiveStageTab(stage.number); openTab('phases'); }} className={`grid min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-[#FBF7ED] ${canSetPhaseStatus ? 'grid-cols-[28px_minmax(0,1fr)]' : 'grid-cols-[28px_minmax(0,1fr)_auto]'}`}>
                      <span className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-extrabold ${current ? 'border-2 border-[#FDBA74] bg-[#FFF1E6] text-[#C2410C]' : started ? 'bg-[#E6F2EA] text-[#1F6B41]' : 'bg-[#F3EEE2] text-charcoal/45'}`}>{stage.number}</span>
                      <span className="min-w-0">
                        <span className={`block truncate text-[13px] ${started || current ? 'font-bold text-charcoal' : 'text-charcoal/55'}`}>{STAGE_LABELS[stage.number]}{stage.packageName ? ` · ${stage.packageName}` : ''}</span>
                        <span className="block truncate text-[11.5px] text-charcoal/55">{[stage.purchaseOrder && `PO ${stage.purchaseOrder}`, medicineStartOf(stage) && `medicine started ${formatDate(medicineStartOf(stage))}`, request?.statusLabel && `medicine ${request.statusLabel}`, Number(stage.totalAmount || 0) > 0 && `${formatMoney(stage.amountPaid)} / ${formatMoney(stage.totalAmount)}`].filter(Boolean).join(' · ') || 'Not started'}</span>
                      </span>
                      {!canSetPhaseStatus && <Badge tone={current ? 'orange' : started ? 'green' : 'default'}>{stage.statusLabel || (started ? 'Started' : 'Not started')}</Badge>}
                    </button>
                    {canSetPhaseStatus && (
                      <select aria-label={`${STAGE_LABELS[stage.number]} status`} value={stage.status || 'not_started'} onChange={(e) => setPhaseStatus(stage, e.target.value)}
                        className={`mr-1 shrink-0 cursor-pointer rounded-full border px-2 py-1 text-[11px] font-bold focus:outline-none focus:ring-2 focus:ring-sage/30 ${stage.status === 'completed' ? 'border-[#A7D3B8] bg-[#E6F2EA] text-[#1F6B41]' : stage.status === 'in_progress' ? 'border-[#FDBA74] bg-[#FFF1E6] text-[#C2410C]' : 'border-[#E8DFCB] bg-[#F3EEE2] text-charcoal/65'}`}>
                        {STAGE_STATUS_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                      </select>
                    )}
                  </li>
                );
              })}
            </ol>
            {/* Right under the phases: the PCC books the patient's next visit (like Reception's direct appointment). */}
            {roleAllowed([ROLES.ADMIN, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR], user) && <div className="mt-2 overflow-hidden rounded-xl border border-[#EFE3CF]"><BookNextAppointment patientId={id} /></div>}
          </div>
        </section>
        </div>
        <aside className="space-y-4">
          {(() => {
            // What still needs someone on this patient, read from the same data the tabs show.
            const attention = [];
            if (patient.approvalStatus === 'pending') attention.push(['Patient approval pending', 'Approve after checking package and payments', 'phases']);
            (patient.stages || []).forEach((stage) => {
              const pending = (stage.payments || []).filter((pay) => pay.approvalStatus === 'pending');
              if (pending.length) attention.push([`${STAGE_LABELS[stage.number]}: ${pending.length} payment(s) to verify`, formatMoney(pending.reduce((sum, pay) => sum + Number(pay.amount || 0), 0)), 'phases']);
              if (Number(stage.remainingAmount || 0) > 0 && Number(stage.totalAmount || 0) > 0) attention.push([`${STAGE_LABELS[stage.number]}: balance ${formatMoney(stage.remainingAmount)}`, `of ${formatMoney(stage.totalAmount)}`, 'phases']);
              (stage.medicineRequests || []).filter((r) => ['requested', 'in_process', 'made'].includes(r.status)).forEach((r) => attention.push([`${STAGE_LABELS[stage.number]}: medicine ${r.statusLabel || r.status}`, [r.poNumber, r.supplyLabel].filter(Boolean).join(' · '), 'medicine']));
            });
            return (
              <section className={`rounded-[14px] p-4 ${attention.length ? 'border-2 border-[#FDBA74] bg-[#FFF7ED]' : 'border border-[#E8DFCB] bg-white'}`}>
                <h3 className={`mb-2 font-display text-[13.5px] font-bold ${attention.length ? 'text-[#C2410C]' : 'text-charcoal'}`}>Needs attention</h3>
                {attention.length ? (
                  <ul className="space-y-2">
                    {attention.slice(0, 6).map(([title, detail, tab]) => (
                      <li key={title}><button type="button" onClick={() => openTab(tab)} className="w-full rounded-xl border border-[#FED7AA] bg-white px-3 py-2 text-left hover:shadow-sm"><span className="block text-[12.5px] font-bold text-charcoal">{title}</span>{detail && <span className="block text-[11.5px] text-charcoal/60">{detail}</span>}</button></li>
                    ))}
                  </ul>
                ) : <p className="flex items-center gap-2 text-[12.5px] text-charcoal/65"><CheckCircle2 size={16} className="text-[#2F8F5B]" />Nothing pending on this patient.</p>}
              </section>
            );
          })()}
          {!isLimitedViewer && (patient.activityLog || []).length > 0 && (
            <section className="rounded-[14px] border border-[#E8DFCB] bg-white p-4">
              <div className="mb-2 flex items-center justify-between"><h3 className="font-display text-[13.5px] font-bold text-charcoal">Recent activity</h3><button type="button" className="text-xs font-semibold text-sage hover:underline" onClick={() => openTab('activity')}>All</button></div>
              <ol className="space-y-2.5">
                {[...(patient.activityLog || [])].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)).slice(0, 5).map((entry, index) => (
                  <li key={entry.id || index} className="text-[12px]">
                    <p className="text-[11px] text-charcoal/50">{formatDate(entry.createdAt)}{entry.actorName ? ` · ${entry.actorName}` : ''}</p>
                    <p className="font-semibold text-charcoal">{entry.action}</p>
                    {entry.details && <p className="line-clamp-2 text-charcoal/60">{entry.details}</p>}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </aside>
        </div>
        )}
        </>
      )}

      {!loading && !loadError && patient && activeTab === 'orders' && <PatientPurchaseOrders patient={patient} />}

      {!loading && !loadError && patient && PHASE_TABS.includes(activeTab) && (
        <Card className="mt-4" padded={false}>
          <div className="p-3.5 sm:p-6 pb-0 sm:pb-0 flex flex-wrap gap-3 items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-charcoal">{phaseTabTitle[0]}</h2>
              <p className="mt-0.5 text-xs text-charcoal/55">{phaseTabTitle[1]}</p>
            </div>
            <Badge tone="teal">Current: {STAGE_LABELS[patient.currentStage]}</Badge>
          </div>

          {/* Compact phase picker on the Medicine and Sessions tabs */}
          {activeTab !== 'phases' && (
            <div className="flex flex-wrap gap-1.5 p-3.5 sm:px-6 sm:pt-4" role="tablist" aria-label="Phase">
              {patient.stages.map((s) => (
                <button key={s.number} type="button" role="tab" aria-selected={activeStageTab === s.number} onClick={() => setActiveStageTab(s.number)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${activeStageTab === s.number ? 'border-sage bg-sage text-white' : 'border-cardline bg-white text-charcoal/70 hover:border-sage/60'}`}>
                  {STAGE_LABELS[s.number]}{patient.currentStage === s.number && <Check size={12} />}
                  <span className={`text-[10px] font-normal ${activeStageTab === s.number ? 'text-white/80' : 'text-charcoal/45'}`}>{s.statusLabel}</span>
                </button>
              ))}
            </div>
          )}

          {/* Phase tabs */}
          {activeTab === 'phases' && <div className="p-3.5 sm:p-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {patient.stages.map((s) => {
              const isCurrent = patient.currentStage === s.number;
              const isActiveTab = activeStageTab === s.number;
              const infoOpen = openInfoStage === s.number;
              return (
                <div
                  key={s.number}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setActiveStageTab(s.number);
                    setOpenInfoStage(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      setActiveStageTab(s.number);
                      setOpenInfoStage(null);
                    }
                  }}
                  className={`relative min-h-[104px] rounded-lg border p-3 pb-6 text-left cursor-pointer transition ${statusStyles[s.status]} ${isActiveTab ? 'ring-2 ring-sage ring-offset-1 ring-offset-cream' : 'hover:brightness-95'
                    }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-[10px] uppercase tracking-wide font-semibold opacity-70">Phase {s.number}</p>
                    {isCurrent && <Check size={12} className="shrink-0 opacity-80" />}
                  </div>
                  <p className="mt-1 text-xs font-bold">{s.statusLabel}</p>
                  {s.totalAmount > 0 && (
                    <p className="mt-1 text-[10px] font-semibold opacity-80">
                      {formatMoney(s.amountPaid)} / {formatMoney(s.totalAmount)}
                    </p>
                  )}
                  {s.date && <p className="mt-1 text-[10px] opacity-70">{formatDate(s.date)}</p>}
                  <p className="mt-1 truncate text-[10px] font-semibold opacity-75">
                    PC: {s.postCounselor?.name || 'Not set'}
                  </p>

                  {/* Toggle — always fixed in the bottom-right corner, regardless of card content */}
                  {canEditStageDetails && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openStageInfo(s);
                      }}
                      aria-label={`Toggle phase info for Phase ${s.number}`}
                      className="absolute bottom-1.5 right-1.5 rounded p-0.5 hover:bg-sage-muted/20"
                    >
                      <ChevronDown size={13} className={`opacity-60 transition-transform ${infoOpen ? 'rotate-180' : ''}`} />
                    </button>
                  )}

                  {/* Small floating popover — doesn't push the page layout */}
                  {canEditStageDetails && infoOpen && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute left-0 right-0 top-full mt-2 z-20 rounded-lg border border-cardline bg-offwhite-100 shadow-card p-3 space-y-2.5"
                    >
                      <div>
                        <label className="block text-[10px] uppercase tracking-wide font-semibold text-charcoal/55 mb-1">
                          Status
                        </label>
                        <select
                          value={stageForm.status}
                          onChange={(e) => setStageForm({ ...stageForm, status: e.target.value })}
                          className="w-full rounded-md border border-cardline bg-offwhite-200 px-2 py-1.5 text-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-sage/20"
                        >
                          {STAGE_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase tracking-wide font-semibold text-charcoal/55 mb-1">
                          Date
                        </label>
                        <input
                          type="date"
                          value={stageForm.date}
                          onChange={(e) => setStageForm({ ...stageForm, date: e.target.value })}
                          className="w-full rounded-md border border-cardline bg-offwhite-200 px-2 py-1.5 text-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-sage/20"
                        />
                      </div>
                      {stageFormError && <p className="text-[10px] text-[#8C3B2E]">{stageFormError}</p>}
                      <div className="flex items-center justify-end gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setOpenInfoStage(null)}
                          disabled={stageSaving}
                          className="text-[11px] text-charcoal/55 hover:text-charcoal px-1.5 py-1"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={saveStageInfo}
                          disabled={stageSaving}
                          className="text-[11px] font-semibold text-offwhite-100 bg-sage hover:bg-[#56695D] rounded-md px-2.5 py-1 disabled:opacity-60"
                        >
                          {stageSaving ? 'Saving…' : 'Save'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>}

          {/* Tab content — details for the selected phase, shown inline below the tabs */}
          {activeStage && (
            <div className="px-3.5 pb-3.5 sm:px-6 sm:pb-6">
              {activeTab === 'phases' && <>
              <div className="mb-4 grid grid-cols-1 gap-px border border-cardline bg-cardline sm:grid-cols-2">
                <EditableField
                  label={`Age - Phase ${activeStage.number}`}
                  value={activeStage.age || ''}
                  placeholder={patient.age ? `${patient.age} (patient's age)` : 'Not added'}
                  onSave={(val) => saveStageField('age', val)}
                  readOnly={!canEditPatientDetails}
                />
                <EditableField
                  label={`Patient History By - Phase ${activeStage.number}`}
                  value={activeStage.patientHistoryBy || ''}
                  placeholder="Not added"
                  onSave={(val) => saveStageField('patientHistoryBy', val)}
                  readOnly={!canEditPatientDetails}
                />
                <EditableField
                  label={`Consultation Date - Phase ${activeStage.number}`}
                  type="date"
                  value={toDateInputValue(activeStage.consultationDate)}
                  placeholder="Not added"
                  onSave={(val) => saveStageField('consultationDate', val)}
                  readOnly={!(canEditStageDetails || user?.role === ROLES.ASSISTANT_DOCTOR || user?.role === ROLES.MANAGER)}
                />
                {/* Filled by the PCC on the Medicine Explanations page after the explanation. */}
                <EditableField
                  label={`Medicine Start Date - Phase ${activeStage.number}`}
                  type="date"
                  value={istDay(medicineStartOf(activeStage))}
                  placeholder={activeStage.transit?.explanationCompletedAt ? 'Explained - the PCC fills the start date' : 'Not started yet'}
                  readOnly
                />
              </div>
              {/* Package card — compact, same small-field style as Age/Phone/etc above */}
              <div className="rounded-lg border border-cardline bg-offwhite-100 overflow-hidden">
                <div className="flex flex-wrap gap-2 items-center justify-between px-4 pt-3.5 pb-2.5">
                  <h3 className="text-sm font-bold text-charcoal">Package - Phase {activeStage.number}</h3>
                  <button
                    type="button"
                    onClick={() => setTimelineOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-[10px] border border-sage bg-sage px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#56695D]"
                    title="Payments and refunds of this phase"
                  >
                    <History size={14} /> View payment details
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-7 gap-px bg-cardline border-t border-cardline">
                  <EditableField
                    label="Package Name"
                    value={activeStage.packageName}
                    placeholder="Not added"
                    onSave={(val) => saveStageField('packageName', val)}
                    readOnly={!canEditStageDetails}
                  />
                  <EditableField
                    label="Post Counselor"
                    type="select"
                    options={postCounselorSelectOptions}
                    value={activeStage.postCounselor?.id || ''}
                    onSave={(val) => saveStageField('postCounselor', val || null)}
                    readOnly={!canEditPostCounselor}
                  />
                  <EditableField
                    label="Purchase Order No."
                    value={activeStage.purchaseOrder || ''}
                    placeholder="Not added"
                    onSave={(val) => saveStageField('purchaseOrder', val)}
                    readOnly={!canEditStageDetails}
                  />
                  <EditableField
                    label="Total Amount"
                    type="number"
                    value={activeStage.totalAmount || ''}
                    placeholder="0"
                    onSave={(val) => saveStageField('totalAmount', val)}
                    readOnly={!canEditStageDetails}
                  />
                  <div className="bg-offwhite-100 p-4">
                    <p className="text-[11px] uppercase tracking-wide font-semibold text-charcoal/55">Net paid</p>
                    <p className="mt-1 text-sm font-bold text-charcoal">{formatMoney(activeStage.amountPaid)}</p>
                    {activeStage.payments.some((pay) => pay.refunds?.length) && <div className="mt-1 space-y-1 text-[11px] text-charcoal">
                      <p>Received: {formatMoney(activeStage.payments.filter((pay) => pay.approvalStatus === 'approved').reduce((sum, pay) => sum + Number(pay.amount || 0), 0))}</p>
                      <p>Refunded: {formatMoney(activeStage.payments.reduce((sum, pay) => sum + Number(pay.refundedAmount || 0), 0))}</p>
                      <p>Refund pending: {formatMoney(activeStage.payments.flatMap((pay) => pay.refunds || []).filter((refund) => refund.status === 'initiated').reduce((sum, refund) => sum + Number(refund.amount || 0), 0))}</p>
                    </div>}
                    {activeStage.payments.some((pay) => pay.approvalStatus === 'pending') && (
                      <p className="mt-1 text-[11px] font-semibold text-[#9C6B2E]">
                        {activeStage.payments.filter((pay) => pay.approvalStatus === 'pending').length} payment(s) pending accounts approval
                      </p>
                    )}
                    {activeStage.totalAmount > 0 && (
                      <div className="mt-1.5 h-1 rounded-full bg-cardline overflow-hidden">
                        <div
                          className="h-full bg-sage transition-all"
                          style={{
                            width: `${Math.min((activeStage.amountPaid / activeStage.totalAmount) * 100, 100)}%`,
                          }}

                        />
                      </div>
                    )}
                  </div>
                  <div className="bg-offwhite-100 p-4">
                    <p className="text-[11px] uppercase tracking-wide font-semibold text-charcoal/55">Amount Left</p>
                    <p className="mt-1 text-sm font-bold text-charcoal">{formatMoney(activeStage.remainingAmount)}</p>
                  </div>
                  {canAddPayment ? (
                    <div className="bg-offwhite-100">
                      <AddPaymentField onAdd={handleAddPayment} />
                      {patient.canApprove && <div className="px-4 pb-3">
                        <Button size="sm" variant="outline" disabled={!refundablePayments.length} onClick={() => openFinancialAction('initiate', refundablePayments[0])}><RotateCcw size={14} />Refund payment</Button>
                      </div>}
                    </div>
                  ) : (
                    <div className="bg-offwhite-100 p-4">
                      <p className="text-[11px] uppercase tracking-wide font-semibold text-charcoal/55">Add Payment</p>
                      <p className="mt-1 text-sm font-bold italic text-charcoal/35">Read only</p>
                    </div>
                  )}
                </div>
                <PhasePoPayments
                  stage={activeStage}
                  split={poSplit[activeStage.number]}
                  addFor={canAddPayment ? (po) => <AddPaymentField onAdd={handleAddPayment} extra={{ purchaseOrderId: po.id, poNumber: po.poNumber }} trigger={(open) => <Button size="sm" variant="outline" onClick={open}><Plus size={14} />Add payment</Button>} /> : null}
                />
                {canMakeBills && <PatientBillPanel patient={patient} stage={activeStage} />}
                <PoPaperCard
                  poPaper={activeStage.poPaper}
                  stage={activeStage}
                  canAdd={roleAllowed([ROLES.ADMIN, ROLES.POST_COUNSELOR], user)}
                  onAddImages={async (files) => {
                    const body = new FormData();
                    files.forEach((file) => body.append('screenshot', file));
                    const { data } = await api.post(`/patients/${id}/stages/${activeStage.number}/po-paper/images`, body);
                    setPatient(data.patient);
                  }}
                />
              </div>
              </>}

              {activeTab === 'medicine' && <>
              <div
                className={`rounded-lg border overflow-hidden ${
                  activeMedicineConnectDue
                    ? 'border-[#B42318]/35 bg-[#B42318]/5'
                    : 'border-cardline bg-offwhite-100'
                }`}
              >
                <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5">
                  <div>
                    <h3 className="text-sm font-bold text-charcoal">Medicine Supply - Phase {activeStage.number}</h3>
                    <p className={`mt-0.5 text-xs ${activeMedicineConnectDue ? 'font-semibold text-[#B42318]' : 'text-charcoal/50'}`}>
                      {activeMedicineConnectDue
                        ? 'Medicine connect is due. Mark connected to clear the reminder.'
                        : 'Every PO of this phase: the months of medicine it covers, when it reached the patient and was explained.'}
                    </p>
                  </div>
                  <PackageCheck size={18} className={activeMedicineConnectDue ? 'text-[#B42318]' : 'text-sage'} />
                </div>
                {/* PO by PO, read from the purchase orders and their medicine (nothing typed here). */}
                <MedicineSupplyByPo split={poSplit[activeStage.number]} />
              </div>

              {!canRequestMedicine && PO_TAB_ROLES.includes(user?.role) && (
                <p className="mt-4 rounded-lg border border-sage/30 bg-sage/5 px-3 py-2 text-xs text-charcoal/70">
                  A medicine request is sent from its purchase order: open the <button type="button" className="font-semibold text-sage hover:underline" onClick={() => openTab('orders')}>Purchase Orders</button> tab and the PO.
                </p>
              )}
              <MedicineRequestsSection
                requests={activeStage.medicineRequests || []}
                canRequest={canRequestMedicine}
                isAdmin={canManage}
                onNewRequest={(payload) => handleRequestMedicine({ ...payload, createNew: true })}
                onUpdateRequest={(request, payload) => handleRequestMedicine({ ...payload, requestId: request.id })}
                deleteUrl={isAdmin ? `/patients/${patient.id || patient._id}/attachments` : ''}
                onAttachmentDeleted={() => loadPatientData({ silent: true })}
              />
              </>}

              {activeTab === 'sessions' && !isLimitedViewer && <>
              {canOpenDeliveryPlan && <div className="mt-5"><PatientCareCard patientId={patient.id || patient._id} /></div>}
              {/* The old follow-ups / family sessions stay exactly as they were (forms, photos, PDFs, videos, outcomes); nothing
                  new is scheduled here any more - new ones are on the Care Schedule above. Shown only when the phase has old ones. */}
              {(activeStage.followUps || []).length > 0 && (
                <ScheduleCard
                  icon={CalendarClock}
                  title="Follow-ups (old)"
                  entries={activeStage.followUps}
                  onAdd={handleAddFollowUp}
                  onUpdateStatus={handleUpdateFollowUpStatus}
                  onUploadVideo={handleUploadFollowUpVideo}
                  onNoteOutcome={(entry) => setOutcomeTarget({ field: 'followups', stage: activeStage.number, entryId: entry.id, label: 'Follow-up', outcome: entry.outcome, note: entry.outcomeNote })}
                  onDelete={handleDeleteFollowUp}
                  onFetchNotes={() => fetchScheduleNotes('followups')}
                  onAddNote={(text) => addScheduleNote('followups', text)}
                  onDeleteNote={(noteId) => deleteScheduleNote('followups', noteId)}
                  canAdd={false}
                  canUpdate={!isPsychologist && !readOnlyView}
                  canEditEntries={canManage}
                  canDeleteEntries={isAdmin}
                  formType="followup_full"
                  patient={patient}
                  stageNumber={activeStage.number}
                  onAttachmentDeleted={() => loadPatientData({ silent: true })}
                />
              )}
              {(activeStage.familySessions || []).length > 0 && (
                <ScheduleCard
                  icon={HeartHandshake}
                  title="Family Sessions (old)"
                  entries={activeStage.familySessions}
                  onAdd={handleAddFamilySession}
                  onUpdateStatus={handleUpdateFamilySessionStatus}
                  onNoteOutcome={(entry) => setOutcomeTarget({ field: 'family-sessions', stage: activeStage.number, entryId: entry.id, label: 'Family session', outcome: entry.outcome, note: entry.outcomeNote })}
                  onDelete={handleDeleteFamilySession}
                  onFetchNotes={() => fetchScheduleNotes('family-sessions')}
                  onAddNote={(text) => addScheduleNote('family-sessions', text)}
                  onDeleteNote={(noteId) => deleteScheduleNote('family-sessions', noteId)}
                  canAdd={false}
                  canUpdate={canUpdateFamilySessions}
                  canEditEntries={canManage}
                  canDeleteEntries={isAdmin}
                  formType="family_section_a"
                  allowShortFollowUp
                  patient={patient}
                  stageNumber={activeStage.number}
                  onAttachmentDeleted={() => loadPatientData({ silent: true })}
                />
              )}
              <AdvicePanel
                rows={activeStageAdviceRows}
                canRequest={canRequestAdvice}
                onRequest={handleRequestAdvice}
                onEditRequest={handleEditAdviceRequest}
                onChanged={() => loadPatientData({ silent: true })}
                stageNumber={activeStage.number}
              />
              </>}
            </div>
          )}
        </Card>
      )}

      {!isLimitedViewer && !loading && !loadError && patient && activeTab === 'calls' && <PatientPhoneCalls patientId={id} patientName={patient.patientName} searchAt={callSearchAt} />}
      {!isLimitedViewer && !loading && !loadError && patient && activeTab === 'activity' && <ActivityTimeline entries={patient.activityLog || []} callLogs={callLogs} />}
      </div>

      <Drawer
        open={timelineOpen}
        onClose={() => setTimelineOpen(false)}
        title={activeStage ? `Payments & refunds - Phase ${activeStage.number}` : 'Payments & refunds'}
      >
        {paymentApproveError && (
          <div className="mb-3 rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]">{paymentApproveError}</div>
        )}
        {!activeStage || activeStage.payments.length === 0 ? (
          <div className="flex flex-col items-center text-center gap-2 py-10">
            <Inbox size={22} className="text-charcoal/35" />
            <p className="text-sm text-charcoal font-medium">No payments yet</p>
            <p className="text-xs text-charcoal/55">Payments added for this phase will show up here.</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {activeStage.payments.map((pay) => (
              <li key={pay.id || `${pay.amount}-${pay.date}`} className="min-w-0 break-words rounded-lg border border-cardline bg-offwhite-200 p-3.5">
                {/* Wraps instead of running out of the drawer on a narrow screen. */}
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                  <span className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-charcoal">
                    <IndianRupee size={12} /> {Number(pay.amount).toLocaleString('en-IN')}
                    {(() => { const po = (poSplit[activeStage.number]?.purchaseOrders || []).find((o) => o.paymentIds.includes(String(pay.id))); return po ? <span className="whitespace-nowrap rounded-full bg-[#E9EFE9] px-2 py-0.5 font-mono text-[11px] font-bold text-sage">{po.poNumber}</span> : (poSplit[activeStage.number]?.purchaseOrders || []).length > 1 ? <span className="whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">Not on a PO</span> : null; })()}
                  </span>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                     {canEditPayments && pay.approvalStatus === 'pending' && <EditPaymentButton payment={pay} onSave={handleUpdatePayment} />}
                     {isAdmin && pay.approvalStatus === 'pending' && (
                       <button
                         type="button"
                         title="Delete payment"
                         aria-label="Delete payment"
                         onClick={() => handleDeletePayment(activeStage.number, pay)}
                         disabled={deletingPaymentId === pay.id}
                         className="p-1.5 text-[#8C3B2E] hover:bg-[#8C3B2E]/10 disabled:opacity-50"
                       >
                         <Trash2 size={15} />
                       </button>
                     )}
                    <Badge tone={pay.paymentMode === 'cash' ? 'amber' : 'teal'}>{pay.paymentModeLabel}</Badge>
                    {pay.approvalStatus === 'pending' && <Badge tone="amber">Pending Approval</Badge>}
                    {pay.approvalStatus === 'cancelled' && <Badge tone="danger">Cancelled</Badge>}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] text-charcoal/55">
                  <span>Paid: {formatDate(pay.date)}</span>
                  <span>Recorded: {formatDateTime(pay.createdAt)}</span>
                </div>
                {pay.paymentMode === 'online' && (pay.payToBankName || pay.utr || pay.transactionId) && (
                  <p className="mt-1.5 text-[11px] text-charcoal/60">
                    {pay.payToBankName && <>Bank: {pay.payToBankName}</>}
                    {pay.payToBankName && (pay.utr || pay.transactionId) && ' · '}
                    {pay.utr && <>UTR: {pay.utr}</>}
                    {pay.utr && pay.transactionId && ' · '}
                    {pay.transactionId && <>Txn ID: {pay.transactionId}</>}
                  </p>
                )}
                {pay.paymentMode === 'cash' && pay.receivedBy && (
                  <p className="mt-1.5 text-[11px] text-charcoal/60">Received by: {pay.receivedBy}</p>
                )}
                {pay.cardCharge > 0 && (
                  <p className="mt-1.5 inline-block rounded-md bg-[#FBF3DC] px-2 py-1 text-[11px] font-semibold text-[#7A5A12]">Card charge: Rs {Number(pay.cardCharge).toLocaleString('en-IN')} (apart from the amount, not counted in the balance)</p>
                )}
                {pay.notes && (
                  <div className="mt-2 rounded-md border border-cardline-soft bg-offwhite-100 px-3 py-2">
                    <p className="text-[10px] font-semibold uppercase text-charcoal/50">Notes</p>
                    <p className="mt-0.5 whitespace-pre-line break-words text-xs text-charcoal/75">{pay.notes}</p>
                  </div>
                )}
                <p className="mt-1 text-xs text-charcoal/60">Recorded by {pay.recordedByName || 'Unknown'}</p>
                {pay.editedByName && (
                  <p className="mt-1 text-xs font-semibold text-[#8C3B2E]">
                    Edited by {pay.editedByName}{pay.editedAt ? ` · ${formatDateTime(pay.editedAt)}` : ''}
                  </p>
                )}
                {pay.approvalStatus === 'approved' && pay.approvedByName && (
                  <p className="mt-1 text-xs text-charcoal/40">
                    Approved by {pay.approvedByName}{pay.approvedAt ? ` · ${formatDateTime(pay.approvedAt)}` : ''}
                  </p>
                )}
                {pay.approvalStatus === 'cancelled' && (
                  <p className="mt-2 text-xs text-[#8C3B2E]">Cancelled by {pay.cancelledByName} on {formatDateTime(pay.cancelledAt)}. Reason: {pay.cancellationReason}</p>
                )}
                {pay.approvalStatus === 'approved' && (
                  <div className="mt-2 rounded-md border border-cardline-soft bg-offwhite-100 px-3 py-2 text-xs text-charcoal">
                    <div className="flex flex-wrap justify-between gap-2"><span>Received: <strong>{Number(pay.amount).toLocaleString('en-IN')}</strong></span><span>Refunded: <strong>{Number(pay.refundedAmount || 0).toLocaleString('en-IN')}</strong></span><span>Net paid: <strong>{Number(pay.netAmount ?? pay.amount).toLocaleString('en-IN')}</strong></span></div>
                  </div>
                )}
                {(pay.refunds || []).map((refund) => (
                  <div key={refund.id} className="mt-2 border-l-2 border-sage pl-3 text-xs text-charcoal">
                    <div className="flex flex-wrap items-center justify-between gap-2"><strong>{formatMoney(refund.amount)} - {{ initiated: 'Refund pending', paid: 'Refund paid', settled: 'Settled' }[refund.status]}</strong>{patient.canApprove && refund.status === 'initiated' && <Button size="sm" variant="outline" onClick={() => openFinancialAction('pay', pay, refund)}>Record refund paid</Button>}{patient.canApprove && refund.status === 'paid' && <Button size="sm" variant="outline" onClick={() => openFinancialAction('settle', pay, refund)}>Settle refund</Button>}</div>
                    <p>Reason: {refund.reason}</p>
                    <p>Initiated by {refund.initiatedByName} on {formatDateTime(refund.initiatedAt)}</p>
                    {refund.paidAt && <p>Paid by {refund.paidByName} on {formatDateTime(refund.paidAt)} via {refund.paymentMode}{refund.referenceNumber ? ` | Ref: ${refund.referenceNumber}` : ''}</p>}
                    {refund.payoutNote && <p>Note: {refund.payoutNote}</p>}
                    {refund.settledAt && <p>Settled by {refund.settledByName} on {formatDateTime(refund.settledAt)}</p>}
                    <CompactAttachments files={refund.proofFiles || []} label="Refund images" deleteUrl={isAdmin ? `/patients/${patient.id || patient._id}/attachments` : ''} onDeleted={() => loadPatientData({ silent: true })} />
                  </div>
                ))}
                <FileLinks files={pay.screenshotFiles} fallbackUrl={pay.screenshotUrl} fallbackName="Payment screenshot" label="Screenshots" deleteUrl={isAdmin ? `/patients/${patient.id || patient._id}/attachments` : ''} onDeleted={() => loadPatientData({ silent: true })} />
                {patient.canApprove && pay.approvalStatus !== 'cancelled' && (
                  <div className="mt-2 flex flex-wrap gap-2 border-t border-cardline-soft pt-2">
                    {(pay.refunds || []).length === 0 && <Button size="sm" variant="outline" onClick={() => openFinancialAction('cancel', pay)}>Cancel payment</Button>}
                  </div>
                )}
                {pay.approvalStatus === 'pending' && patient.canApprove && (
                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-cardline-soft pt-2.5">
                    <p className="text-[11px] font-semibold text-[#9C6B2E]">Verify and approve this payment</p>
                    <Button
                      size="sm"
                      onClick={() => handleApprovePayment(activeStage.number, pay.id)}
                      disabled={approvingPaymentId === pay.id}
                    >
                      <Check size={13} /> {approvingPaymentId === pay.id ? 'Approving...' : 'Approve'}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Drawer>

      <Modal open={Boolean(financialAction)} onClose={() => !financialSaving && setFinancialAction(null)} title={{ cancel: 'Cancel payment', initiate: 'Initiate refund', pay: 'Record refund payout', settle: 'Confirm refund settlement' }[financialAction?.type] || ''}>
        <form onSubmit={submitFinancialAction} className="space-y-4">
          {financialError && <p className="text-sm text-[#8C3B2E]">{financialError}</p>}
          {financialAction?.type === 'initiate' && <div className="space-y-3 text-sm text-charcoal">
            <div><p className="font-semibold">Total available to refund</p><p className="mt-1 text-xl font-bold">{formatMoney(totalRefundable)}</p><p className="mt-1 text-xs text-charcoal/70">{refundablePayments.length} approved payments across all phases</p></div>
            <fieldset className="flex flex-wrap gap-4"><legend className="mb-2 font-medium">Refund amount</legend>
              <label className="flex items-center gap-2"><input type="radio" name="refundMode" value="full" checked={refundMode === 'full'} onChange={() => setRefundMode('full')} disabled={financialSaving} />Full refund</label>
              <label className="flex items-center gap-2"><input type="radio" name="refundMode" value="custom" checked={refundMode === 'custom'} onChange={() => setRefundMode('custom')} disabled={financialSaving} />Custom amount</label>
            </fieldset>
            <label className="block">Amount to refund<input type="number" min="0.01" max={totalRefundable} step="0.01" required readOnly={refundMode === 'full'} value={refundMode === 'full' ? totalRefundable : financialForm.amount} onChange={(event) => setFinancialForm({ ...financialForm, amount: event.target.value })} className="mt-1 w-full rounded-md border border-cardline bg-offwhite-100 px-3 py-2" /></label>
          </div>}
          {financialAction?.type !== 'initiate' && <p className="text-sm text-charcoal">Original payment: {Number(financialAction?.payment?.amount || 0).toLocaleString('en-IN')}</p>}
          {financialAction?.refund && <p className="text-base font-bold text-charcoal">Refund: {formatMoney(financialAction.refund.amount)}</p>}
          {financialAction?.type === 'cancel' && <p className="text-sm text-charcoal/70">Use cancellation only for an incorrect payment entry. If money was received and later returned, record a refund instead.</p>}
          {['cancel', 'initiate'].includes(financialAction?.type) && <label className="block text-sm text-charcoal">Reason<textarea required rows={3} value={financialForm.reason} onChange={(event) => setFinancialForm({ ...financialForm, reason: event.target.value })} className="mt-1 w-full rounded-md border border-cardline bg-offwhite-100 px-3 py-2" /></label>}
          {financialAction?.type === 'pay' && <><label className="block text-sm text-charcoal">Payout mode<select value={financialForm.paymentMode} onChange={(event) => setFinancialForm({ ...financialForm, paymentMode: event.target.value })} className="mt-1 w-full rounded-md border border-cardline bg-offwhite-100 px-3 py-2"><option value="online">Online</option><option value="cash">Cash</option></select></label><label className="block text-sm text-charcoal">UTR / transaction reference (optional)<input value={financialForm.referenceNumber} onChange={(event) => setFinancialForm({ ...financialForm, referenceNumber: event.target.value })} className="mt-1 w-full rounded-md border border-cardline bg-offwhite-100 px-3 py-2" /></label><label className="block text-sm text-charcoal">Payout note<input value={financialForm.payoutNote} onChange={(event) => setFinancialForm({ ...financialForm, payoutNote: event.target.value })} className="mt-1 w-full rounded-md border border-cardline bg-offwhite-100 px-3 py-2" /></label></>}
          {['initiate', 'pay'].includes(financialAction?.type) && <><CompactAttachments files={financialAction?.refund?.proofFiles || []} label="Saved images" /><RefundImages files={refundFiles} onChange={setRefundFiles} disabled={financialSaving} /></>}
          {financialAction?.type === 'settle' && <p className="text-sm text-charcoal/70">Confirm that this payout matches the bank or cash record.</p>}
          <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={financialSaving} onClick={() => setFinancialAction(null)}>Back</Button><Button type="submit" disabled={financialSaving}>{financialSaving ? 'Saving...' : { cancel: 'Cancel payment', initiate: 'Save pending refund', pay: 'Confirm refund paid', settle: 'Confirm settlement' }[financialAction?.type]}</Button></div>
        </form>
      </Modal>

      <Modal open={closeModalOpen} onClose={() => setCloseModalOpen(false)} title="Close Patient">
        <form onSubmit={handleClosePatient} className="space-y-4">
          {closeError && <div className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]">{closeError}</div>}
          <p className="text-sm text-charcoal/70">
            This moves {patient?.patientName} to Inactive Patients — it drops off the main patient list and stops
            generating follow-up/family-session/medicine-connect reminders. Nothing is deleted, and it can be
            reactivated any time.
          </p>
          <div>
            <label className="block text-sm font-medium text-charcoal mb-1.5">Reason (optional)</label>
            <textarea
              rows={3}
              value={closeReason}
              onChange={(e) => setCloseReason(e.target.value)}
              placeholder="e.g. Medicine stopped, treatment discontinued"
              className="w-full resize-y rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal placeholder:text-charcoal/40 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setCloseModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={closeSaving}>
              {closeSaving ? 'Closing...' : 'Close Patient'}
            </Button>
          </div>
        </form>
      </Modal>
      <SessionOutcomeModal patientId={id} target={outcomeTarget} onClose={() => setOutcomeTarget(null)} onSaved={(next) => next && setPatient(next)} />
    </div>
  );
};

export default PatientDetails;
