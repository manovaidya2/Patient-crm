import DateOrRangeFilter from '../../components/DateOrRangeFilter.jsx';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search, ChevronLeft, ChevronRight, Inbox, AlertTriangle, Users, Plus, Calendar, X, SlidersHorizontal, Download } from 'lucide-react';
import api from '../../api/axios.js';
import useApiQuery from '../../api/useApiQuery.js';
import Card from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Input from '../../components/ui/Input.jsx';
import Modal from '../../components/ui/Modal.jsx';
import { ALL_PATIENT_CATEGORIES, CATEGORY_LABELS, PATIENT_CATEGORIES } from '../../constants/patientCategories.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { PageHeader } from '../../components/ui/Layout.jsx';
import PaymentCancelAlerts from '../../components/payments/PaymentCancelAlerts.jsx';

const PAGE_SIZE = 10;
const OPTIONAL_PATIENT_COLUMNS = [
  { key: 'centerName', label: 'Center Name' },
  { key: 'centerId', label: 'Center ID' },
  { key: 'receivedDate', label: 'Received' },
  { key: 'followUps', label: 'Follow-ups' },
  { key: 'familySessions', label: 'Family Sessions' },
  { key: 'totalAmount', label: 'Total Amount (Current Phase)' },
];

const emptyPatientForm = {
  centerName: '',
  centerId: '',
  patientCode: '',
  patientName: '',
  category: PATIENT_CATEGORIES.AUTISM_ADHD,
  age: '',
  number: '',
  guardianName: '',
  alternateNumber: '',
  patientHistoryBy: '',
  consultationDate: '',
  relativeName: '',
  currentStage: 1,
  postCounselor: '',
};

// Avatar colour and initials for a patient row (same palette as the design mockups).
const AVATAR = ['#273238', '#657B6C', '#7C5CBF', '#B45309', '#0F4642', '#9F1D1D'];
const avatarOf = (name = '') => AVATAR[[...String(name)].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % AVATAR.length];
const initialsOf = (name = '') => String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

const categoryTone = (category) => (category === PATIENT_CATEGORIES.AUTISM_ADHD ? 'teal' : 'amber');

const formatDate = (iso) =>
  new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

const AllPatients = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isLimitedViewer = ['receptionist', 'sales_team'].includes(user?.role);
  const [searchParams, setSearchParams] = useSearchParams();

  // Restored from the URL on mount so the browser/router "back" button (from a
  // patient's details page) lands on the same page/search/filter, not a reset list.
  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const [center, setCenter] = useState(() => searchParams.get('center') || searchParams.get('centerName') || searchParams.get('centerId') || '');
  const [debouncedCenter, setDebouncedCenter] = useState(() => searchParams.get('center') || searchParams.get('centerName') || searchParams.get('centerId') || '');
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedCenter((previous) => {
        if (previous !== center) setPage(1);
        return center;
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [center]);
  const [debouncedSearch, setDebouncedSearch] = useState(() => searchParams.get('search') || '');
  const [categoryFilter, setCategoryFilter] = useState(() => searchParams.get('category') || '');
  // A PCC sees their own patients, or every patient (read only for the ones not theirs).
  const isPcc = user?.role === 'assistant_doctor';
  const [scopeAll, setScopeAll] = useState(() => searchParams.get('scope') === 'all');
  // The Admin (and the Super Admin, who works as one) sees which PCC each patient is with, and one PCC's patients
  // ('' = all patients, 'none' = not assigned to a PCC).
  const isAdmin = user?.role === 'admin';
  const [pccFilter, setPccFilter] = useState(() => (isAdmin ? searchParams.get('pcc') || '' : ''));
  const [amountStatus, setAmountStatus] = useState(() => searchParams.get('amountStatus') || '');
  const [dateFilter, setDateFilter] = useState(() => searchParams.get('date') || '');
  const [consultationDateFilter, setConsultationDateFilter] = useState(
    () => searchParams.get('consultationDate') || '',
  );
  const [page, setPage] = useState(() => Number(searchParams.get('page')) || 1);
  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState(emptyPatientForm);
  const [addSaving, setAddSaving] = useState(false);
  const [addError, setAddError] = useState('');
  const [codeCheck, setCodeCheck] = useState({ code: '', status: 'idle' });
  const [postCounselorOptions, setPostCounselorOptions] = useState([]);
  const optionalColumnsStorageKey = `crm_patient_optional_columns_v2_${user?._id || user?.id || 'guest'}`;
  const [optionalColumns, setOptionalColumns] = useState(() => {
    try {
      const stored = localStorage.getItem(`crm_patient_optional_columns_v2_${user?._id || user?.id || 'guest'}`);
      return stored === null ? ['receivedDate'] : JSON.parse(stored);
    } catch {
      return ['receivedDate'];
    }
  });
  const [columnsOpen, setColumnsOpen] = useState(false);
  // Download CSV (Admin): the whole list, every page, with the personal details.
  const canExport = user?.role === 'admin';
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  // Track the previous filter values (not just "have we mounted") so React 18 StrictMode's
  // dev-only double-invoke of this effect — same values, twice — can't misread its own
  // second pass as a real change and reset the restored page back to 1.
  const prevFiltersRef = useRef({ categoryFilter, dateFilter, consultationDateFilter, amountStatus });

  useEffect(() => {
    localStorage.setItem(optionalColumnsStorageKey, JSON.stringify(optionalColumns));
  }, [optionalColumns, optionalColumnsStorageKey]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch((prev) => {
        if (prev !== search) setPage(1);
        return search;
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const prev = prevFiltersRef.current;
    if (
      prev.categoryFilter !== categoryFilter ||
      prev.amountStatus !== amountStatus ||
      prev.dateFilter !== dateFilter ||
      prev.consultationDateFilter !== consultationDateFilter
    ) {
      setPage(1);
    }
    prevFiltersRef.current = { categoryFilter, dateFilter, consultationDateFilter, amountStatus };
  }, [categoryFilter, dateFilter, consultationDateFilter, amountStatus]);

  // Keep the URL in sync (replace, not push) so it always reflects the current
  // page/search/filters without spamming browser history on every keystroke/click.
  useEffect(() => {
    const params = {};
    if (page > 1) params.page = String(page);
    if (debouncedSearch) params.search = debouncedSearch;
    if (debouncedCenter) params.center = debouncedCenter;
    if (categoryFilter) params.category = categoryFilter;
    if (amountStatus) params.amountStatus = amountStatus;
    if (dateFilter) params.date = dateFilter;
    if (consultationDateFilter) params.consultationDate = consultationDateFilter;
    if (pccFilter) params.pcc = pccFilter;
    setSearchParams(params, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, debouncedSearch, categoryFilter, dateFilter, consultationDateFilter, amountStatus, debouncedCenter, pccFilter]);

  const { data, loading, error } = useApiQuery('/patients', {
    params: {
      page, limit: PAGE_SIZE,
      search: debouncedSearch || undefined,
      center: debouncedCenter || undefined,
      category: categoryFilter || undefined,
      amountStatus: amountStatus || undefined,
      receivedDate: dateFilter || undefined,
      consultationDate: consultationDateFilter || undefined,
      scope: isPcc && scopeAll ? 'all' : undefined,
      pcc: isAdmin && pccFilter ? pccFilter : undefined,
    },
  });
  const patients = data?.patients || [];
  // How many patients each PCC has (the other filters on); the last ones stay on screen while a new list loads.
  const [pccCounts, setPccCounts] = useState(null);
  useEffect(() => { if (data?.pccCounts) setPccCounts(data.pccCounts); }, [data]);
  const choosePcc = (value) => { setPccFilter(value); setPage(1); };
  const pages = data?.pages || 1;
  const total = data?.total || 0;
  const hasFilters = Boolean(debouncedSearch || categoryFilter || dateFilter || consultationDateFilter || amountStatus || debouncedCenter || pccFilter);
  const loadError = error && !data ? error.response?.data?.message || 'Could not load patients.' : '';

  useEffect(() => {
    const fetchPostCounselors = async () => {
      try {
        const { data } = await api.get('/users/post-counselors');
        setPostCounselorOptions(data.postCounselors || []);
      } catch {
        setPostCounselorOptions([]);
      }
    };
    if (addOpen) fetchPostCounselors();
  }, [addOpen]);

  useEffect(() => {
    if (!addOpen) return;
    const code = addForm.patientCode.trim().toUpperCase();
    if (!code) {
      setCodeCheck({ code: '', status: 'idle' });
      return;
    }

    const controller = new AbortController();
    setCodeCheck({ code, status: 'checking' });
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get('/patients/check-code', { params: { code }, signal: controller.signal });
        setCodeCheck({ code, status: data.exists ? 'duplicate' : 'available' });
      } catch (err) {
        if (!controller.signal.aborted) setCodeCheck({ code, status: 'error' });
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [addOpen, addForm.patientCode]);

  const updateAddForm = (field, value) => {
    setAddForm((current) => ({ ...current, [field]: value }));
  };

  const openAddModal = () => {
    setAddForm(emptyPatientForm);
    setAddError('');
    setCodeCheck({ code: '', status: 'idle' });
    setAddOpen(true);
  };

  const handleAddPatient = async (e) => {
    e.preventDefault();
    const code = addForm.patientCode.trim().toUpperCase();
    if (!code) return;
    setAddSaving(true);
    setAddError('');
    try {
      const check = await api.get('/patients/check-code', { params: { code } });
      if (check.data.exists) {
        setCodeCheck({ code, status: 'duplicate' });
        return;
      }
      const { data } = await api.post('/patients', {
        ...addForm,
        patientCode: code,
        age: addForm.age.trim(),
        currentStage: Number(addForm.currentStage),
        postCounselor: addForm.postCounselor || null,
      });
      setAddOpen(false);
      navigate(`/admin/patients/${data.patient.id}`);
    } catch (err) {
      const message = err.response?.data?.message || 'Could not add patient.';
      if (/patient.?id already exists|patientcode already exists/i.test(message)) {
        setCodeCheck({ code, status: 'duplicate' });
      } else {
        setAddError(message);
      }
    } finally {
      setAddSaving(false);
    }
  };

  // The same filters as the list on screen; with no filter, every patient.
  const downloadCsv = async () => {
    setExporting(true);
    setExportError('');
    try {
      const response = await api.get('/patients/export', {
        skipCache: true,
        responseType: 'blob',
        params: {
          search: debouncedSearch || undefined,
          center: debouncedCenter || undefined,
          category: categoryFilter || undefined,
          amountStatus: amountStatus || undefined,
          receivedDate: dateFilter || undefined,
          consultationDate: consultationDateFilter || undefined,
          pcc: isAdmin && pccFilter ? pccFilter : undefined,
        },
      });
      const today = new Date();
      const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      const url = URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `All-Patients-${day}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      // The error comes back as a Blob (responseType), so read its message from the JSON text.
      let message = 'Could not download the patient list.';
      try { message = JSON.parse(await err.response.data.text()).message || message; } catch { /* keep the default */ }
      setExportError(message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <PageHeader icon={Users} title="All Patients" subtitle={`Patients - ${total} total.`}
        actions={<div className="flex flex-wrap items-center gap-2">
          {isPcc && (
            <div className="inline-flex overflow-hidden rounded-[10px] border border-cardline bg-white" role="group" aria-label="Which patients">
              {[[false, 'My patients'], [true, 'All patients']].map(([all, label]) => <button key={label} type="button" aria-pressed={scopeAll === all} onClick={() => { setScopeAll(all); setPage(1); }} className={`px-3 py-2 text-xs font-bold ${scopeAll === all ? 'bg-charcoal text-white' : 'text-charcoal/70 hover:bg-[#FBF7ED]'}`}>{label}</button>)}
            </div>
          )}
          <Button variant="outline" onClick={() => setColumnsOpen(true)}>
            <SlidersHorizontal size={15} /> Columns
          </Button>
          {canExport && <Button variant="outline" onClick={downloadCsv} disabled={exporting}
            title={hasFilters ? 'Downloads every patient that matches these filters, with personal details' : 'Downloads every patient in this list, with personal details'}>
            <Download size={15} /> {exporting ? 'Preparing CSV...' : 'Download CSV'}
          </Button>}
          {!isLimitedViewer && <Button onClick={openAddModal}>
            <Plus size={16} /> Add Patient
          </Button>}
        </div>} />
      {/* Payments this user added that were cancelled: shown until marked checked. */}
      <PaymentCancelAlerts className="mb-4" />
      {exportError && (
        <div className="mt-4 flex items-start justify-between gap-3 rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]">
          <span>{exportError}</span>
          <button type="button" onClick={() => setExportError('')} aria-label="Close" className="rounded-md p-0.5 hover:bg-[#8C3B2E]/10"><X size={14} /></button>
        </div>
      )}

      <Modal open={columnsOpen} onClose={() => setColumnsOpen(false)} title="Patient list columns">
        <div className="space-y-3">
          <p className="text-sm text-charcoal/60">Choose optional columns for your own patient list view.</p>
          {OPTIONAL_PATIENT_COLUMNS.filter((column) => !isLimitedViewer || !['followUps', 'familySessions'].includes(column.key)).map((column) => (
            <label key={column.key} className="flex cursor-pointer items-center justify-between rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-3 text-sm font-semibold text-charcoal">
              <span>{column.label}</span>
              <input
                type="checkbox"
                checked={optionalColumns.includes(column.key)}
                onChange={(event) => setOptionalColumns((current) => event.target.checked
                  ? [...new Set([...current, column.key])]
                  : current.filter((key) => key !== column.key))}
                className="h-4 w-4 accent-sage"
              />
            </label>
          ))}
          <div className="flex justify-end">
            <Button type="button" onClick={() => setColumnsOpen(false)}>Done</Button>
          </div>
        </div>
      </Modal>

      <Card className="mt-6" padded={false}>
        <div className="space-y-3 border-b border-cardline-soft p-4 sm:p-5">
          {isAdmin && pccCounts && (
            <div>
              <p id="pcc-filter-label" className="mb-1 block text-[10px] font-semibold uppercase text-charcoal/55">Patients by PCC</p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby="pcc-filter-label">
                {[['', 'All patients', pccCounts.all], ...pccCounts.pccs.map((p) => [p.id, p.active ? p.name : `${p.name} (inactive)`, p.count]), ['none', 'Not assigned', pccCounts.none]].map(([value, label, count]) => {
                  const on = pccFilter === value;
                  return (
                    <button key={value || 'all'} type="button" aria-pressed={on} onClick={() => choosePcc(value)}
                      className={`inline-flex items-center gap-1.5 rounded-[10px] border px-3 py-1.5 text-xs font-bold transition-colors ${on ? 'border-charcoal bg-charcoal text-white' : 'border-cardline bg-white text-charcoal/75 hover:bg-[#FBF7ED]'}`}>
                      {label}<span className={`rounded-full px-1.5 text-[11px] ${on ? 'bg-white/20' : 'bg-[#F3EEE2] text-charcoal/70'}`}>{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="self-end sm:col-span-2">
              <label htmlFor="patient-search" className="mb-1 block text-[10px] font-semibold uppercase text-charcoal/55">Patient Search</label>
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-charcoal/40" />
                <input
                  id="patient-search"
                  placeholder="Patient ID, name, father or mother number"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-lg border border-cardline bg-offwhite-200 py-2.5 pl-9 pr-3.5 text-sm text-charcoal placeholder:text-charcoal/40 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition"
                />
              </div>
            </div>
            <div className="self-end">
            <label htmlFor="received-date-filter" className="mb-1 block text-[10px] font-semibold uppercase text-charcoal/55">
              Received Date Filter
            </label>
            <div className="relative">
              <Calendar size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-charcoal/40" />
              <input
                id="received-date-filter"
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="w-full rounded-lg border border-cardline bg-offwhite-200 py-2.5 pl-9 pr-10 text-sm text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition"
              />
              {dateFilter && (
                <button
                  type="button"
                  onClick={() => setDateFilter('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-charcoal/45 hover:bg-sage-muted/25 hover:text-charcoal"
                  aria-label="Clear received date filter"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            </div>
            <div className="self-end">
            <label htmlFor="consultation-date-filter" className="mb-1 block text-[10px] font-semibold uppercase text-charcoal/55">
              Consultation Date Filter
            </label>
            <DateOrRangeFilter id="consultation-date-filter" value={consultationDateFilter} onChange={setConsultationDateFilter} placeholder="Any date or range" />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <div>
              <label htmlFor="category-filter" className="mb-1 block text-[10px] font-semibold uppercase text-charcoal/55">Category</label>
              <select id="category-filter" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition">
                <option value="">All categories</option>
                {ALL_PATIENT_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="center-filter" className="mb-1 block text-[10px] font-semibold uppercase text-charcoal/55">Center</label>
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-charcoal/40" />
                <input id="center-filter" value={center} maxLength={120} onChange={(e) => setCenter(e.target.value)} placeholder="Center name or ID" className="w-full rounded-lg border border-cardline bg-offwhite-200 py-2.5 pl-9 pr-3.5 text-sm text-charcoal placeholder:text-charcoal/40 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition" />
              </div>
            </div>
            <div>
              <label htmlFor="package-amount-filter" className="mb-1 block text-[10px] font-semibold uppercase text-charcoal/55">Total Amount (Current Phase)</label>
              <select id="package-amount-filter" value={amountStatus} onChange={(event) => setAmountStatus(event.target.value)} className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20">
                <option value="">All amounts</option><option value="missing">Amount not added</option><option value="added">Amount added</option>
              </select>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-charcoal/55">Loading patients…</div>
        ) : loadError ? (
          <div className="p-10 flex flex-col items-center text-center gap-2">
            <AlertTriangle size={22} className="text-[#8C3B2E]" />
            <p className="text-sm text-charcoal font-medium">{loadError}</p>
            <Button variant="outline" size="sm" onClick={() => setPage((p) => p)} className="mt-1">
              Try again
            </Button>
          </div>
        ) : patients.length === 0 ? (
          <div className="p-10 flex flex-col items-center text-center gap-2">
            <Inbox size={22} className="text-charcoal/35" />
            <p className="text-sm text-charcoal font-medium">{hasFilters ? 'No patients match these filters' : 'No patients yet'}</p>
            <p className="text-xs text-charcoal/55">
              {!hasFilters && total === 0
                ? 'Patients sent from the CRM webhook will appear here automatically.'
                : 'Try a different search or filter.'}
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="patient-list-table w-full table-fixed text-center text-xs">
                <thead>
                  <tr className="border-b border-[#56695D] bg-[#56695D] text-center text-[10px] font-bold uppercase text-white">
                    <th className="w-[8%] px-3 py-2.5 font-semibold">Patient ID</th>
                    <th className="w-[15%] px-3 py-2.5 text-left font-semibold">Patient Name</th>
                    <th className="w-[14%] px-3 py-2.5 font-semibold">Category</th>
                    <th className="w-[6%] px-3 py-2.5 font-semibold">Age</th>
                    <th className="w-[12%] px-3 py-2.5 font-semibold">Phone / Father's Number</th>
                    <th className="w-[11%] px-3 py-2.5 font-semibold">Guardian / Relative</th>
                    <th className="w-[12%] px-3 py-2.5 font-semibold">Mother's / Relative Number</th>
                    <th className="w-[11%] px-3 py-2.5 font-semibold">Consultation Date</th>
                    {optionalColumns.includes('receivedDate') && <th className="w-[11%] px-3 py-2.5 font-semibold">Received</th>}
                    {optionalColumns.includes('centerName') && <th className="px-3 py-2.5 font-semibold">Center Name</th>}
                    {optionalColumns.includes('centerId') && <th className="px-3 py-2.5 font-semibold">Center ID</th>}
                    {optionalColumns.includes('totalAmount') && <th className="w-[12%] px-3 py-2.5 font-semibold">Total Amount</th>}
                    {!isLimitedViewer && optionalColumns.includes('followUps') && <th className="w-[12%] px-3 py-2.5 font-semibold">Follow-ups</th>}
                    {!isLimitedViewer && optionalColumns.includes('familySessions') && <th className="w-[14%] px-3 py-2.5 font-semibold">Family Sessions</th>}
                  </tr>
                </thead>
                <tbody>
                  {patients.map((p) => {
                    return (
                      <tr
                      key={p.id}
                      onClick={() => navigate(`/admin/patients/${p.id}`)}
                      className={`border-b border-cardline-soft last:border-0 cursor-pointer ${
                        p.hasDueMedicineConnect
                          ? 'bg-[#B42318]/10 hover:bg-[#B42318]/15'
                          : 'hover:bg-offwhite-300/25'
                      }`}
                    >
                      <td data-label="Patient ID" className="break-words px-3 py-3 font-mono text-[10.5px] font-bold text-charcoal/65">{p.patientCode}</td>
                      <td data-label="Patient name" className="break-words px-3 py-3 text-left text-charcoal"><span className="flex min-w-0 items-center gap-2.5"><span aria-hidden="true" className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-[10px] font-display text-[11px] font-extrabold text-white sm:flex" style={{ background: avatarOf(p.patientName) }}>{initialsOf(p.patientName)}</span><span className="min-w-0"><b className="block break-words text-[12.5px] font-bold">{p.patientName}</b>{isAdmin && p.pccName !== undefined && <span className={`block text-[10.5px] ${p.pccName ? 'text-sage' : 'text-charcoal/45'}`}>{p.pccName ? `PCC: ${p.pccName}` : 'No PCC'}</span>}</span></span></td>
                      <td data-label="Category" className="px-3 py-3">
                        <div className="flex flex-wrap items-center justify-center gap-1.5">
                          <Badge tone={categoryTone(p.category)}>{p.categoryLabel}</Badge>
                          {p.approvalStatus === 'pending' && (
                            <span className="inline-flex items-center rounded-full bg-[#9C6B2E]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#9C6B2E]">
                              Pending Approval
                            </span>
                          )}
                        </div>
                      </td>
                      <td data-label="Age" className="break-words px-3 py-3 text-charcoal/70">{p.age}</td>
                      <td data-label="Phone / Father's number" className="break-words px-3 py-3 text-charcoal/70">{p.number}</td>
                      <td data-label="Guardian / Relative" className="break-words px-3 py-3 text-charcoal/70">
                        {p.guardianName || p.relativeName || '—'}
                      </td>
                      <td data-label="Mother's / Relative number" className="break-words px-3 py-3 text-charcoal/70">{p.alternateNumber || '—'}</td>
                      <td data-label="Consultation date" className="px-3 py-3 text-charcoal/55">
                        {p.consultationDate ? formatDate(p.consultationDate) : '—'}
                      </td>
                      {optionalColumns.includes('receivedDate') && <td data-label="Received" className="px-3 py-3 text-charcoal/55">{formatDate(p.createdAt)}</td>}
                      {optionalColumns.includes('centerName') && <td data-label="Center Name" className="break-words px-3 py-3">{p.centerName || 'Not added'}</td>}
                      {optionalColumns.includes('centerId') && <td data-label="Center ID" className="break-words px-3 py-3">{p.centerId || 'Not added'}</td>}
                      {optionalColumns.includes('totalAmount') && <td data-label="Total amount" className="px-3 py-3 text-charcoal">
                        <span className="font-semibold">{Number(p.totalAmount) > 0 ? `Rs ${Number(p.totalAmount).toLocaleString('en-IN')}` : 'Not added'}</span>
                        <span className="mt-1 block text-[10px] text-charcoal/60">Phase {p.currentStage}</span>
                      </td>}
                      {!isLimitedViewer && optionalColumns.includes('followUps') && (
                        <td data-label="Follow-ups" className="px-3 py-3 text-charcoal/70">
                          <span className="font-semibold text-charcoal">{p.followUpTotal || 0}</span>
                          <span className="text-charcoal/45"> total</span>
                          <span className="mt-0.5 block text-[10px] text-sage">{p.followUpCompleted || 0} complete</span>
                        </td>
                      )}
                      {!isLimitedViewer && optionalColumns.includes('familySessions') && (
                        <td data-label="Family sessions" className="px-3 py-3 text-charcoal/70">
                          <span className="font-semibold text-charcoal">{p.familySessionTotal || 0}</span>
                          <span className="text-charcoal/45"> total</span>
                          <span className="mt-0.5 block text-[10px] text-sage">{p.familySessionCompleted || 0} complete</span>
                        </td>
                      )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between px-5 py-3.5 border-t border-cardline-soft">
              <span className="text-xs text-charcoal/55 flex items-center gap-1.5">
                <Users size={13} /> Page {page} of {pages}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setPage((p) => Math.max(p - 1, 1))}
                  disabled={page <= 1}
                  aria-label="Previous page"
                  className="p-1.5 rounded-md text-sage hover:bg-sage-muted/25 disabled:opacity-30 disabled:pointer-events-none"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  onClick={() => setPage((p) => Math.min(p + 1, pages))}
                  disabled={page >= pages}
                  aria-label="Next page"
                  className="p-1.5 rounded-md text-sage hover:bg-sage-muted/25 disabled:opacity-30 disabled:pointer-events-none"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </>
        )}
      </Card>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Patient Manually" className="max-w-2xl">
        <form onSubmit={handleAddPatient} className="space-y-4">
          {addError && <div className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]">{addError}</div>}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Input
                id="patientCode"
                label="Patient ID"
                placeholder="PT-E67640"
                value={addForm.patientCode}
                onChange={(e) => updateAddForm('patientCode', e.target.value)}
                error={codeCheck.code === addForm.patientCode.trim().toUpperCase() && codeCheck.status === 'duplicate' ? 'Duplicate Patient ID. Enter a different ID.' : undefined}
                required
              />
              {codeCheck.code === addForm.patientCode.trim().toUpperCase() && codeCheck.status === 'checking' && (
                <p className="mt-1 text-xs text-charcoal/55">Checking Patient ID...</p>
              )}
            </div>
            <Input
              id="patientName"
              label="Patient Name"
              value={addForm.patientName}
              onChange={(e) => updateAddForm('patientName', e.target.value)}
              required
            />
            <Input id="centerName" label="Center Name" value={addForm.centerName} maxLength={120} onChange={(e) => updateAddForm('centerName', e.target.value)} />
            <Input id="centerId" label="Center ID" value={addForm.centerId} maxLength={80} onChange={(e) => updateAddForm('centerId', e.target.value)} />
            <div>
              <label htmlFor="category" className="block text-sm font-medium text-charcoal mb-1.5">
                Category
              </label>
              <select
                id="category"
                value={addForm.category}
                onChange={(e) => updateAddForm('category', e.target.value)}
                className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition"
              >
                {ALL_PATIENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>
            <Input
              id="age"
              label="Age"
              placeholder="e.g. 4.5 years"
              value={addForm.age}
              onChange={(e) => updateAddForm('age', e.target.value)}
              required
            />
            <Input
              id="number"
              label={addForm.category === PATIENT_CATEGORIES.AUTISM_ADHD ? "Father's Number" : 'Phone Number'}
              value={addForm.number}
              onChange={(e) => updateAddForm('number', e.target.value)}
              required
            />
            
            {addForm.category === PATIENT_CATEGORIES.AUTISM_ADHD ? (
              <>
                <Input
                  id="guardianName"
                  label="Father / Mother Name"
                  value={addForm.guardianName}
                  onChange={(e) => updateAddForm('guardianName', e.target.value)}
                  required
                />
                <Input
                  id="alternateNumber"
                  label="Mother's Number"
                  value={addForm.alternateNumber}
                  onChange={(e) => updateAddForm('alternateNumber', e.target.value)}
                />
              </>
            ) : (
              <>
                <Input
                  id="relativeName"
                  label="Relative Name"
                  value={addForm.relativeName}
                  onChange={(e) => updateAddForm('relativeName', e.target.value)}
                />
                <Input
                  id="alternateNumber"
                  label="Relative Number"
                  value={addForm.alternateNumber}
                  onChange={(e) => updateAddForm('alternateNumber', e.target.value)}
                />
              </>
            )}
            <div>
              <label htmlFor="currentStage" className="block text-sm font-medium text-charcoal mb-1.5">
                Current Phase
              </label>
              <select
                id="currentStage"
                value={addForm.currentStage}
                onChange={(e) => updateAddForm('currentStage', e.target.value)}
                className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition"
              >
                {[1, 2, 3, 4, 5, 6].map((stage) => (
                  <option key={stage} value={stage}>
                    Phase {stage}
                  </option>
                ))}
              </select>
            </div>
            <Input
              id="patientHistoryBy"
              label={`Patient History By - Phase ${addForm.currentStage}`}
              placeholder="Name"
              value={addForm.patientHistoryBy}
              onChange={(e) => updateAddForm('patientHistoryBy', e.target.value)}
            />
            <Input
              id="consultationDate"
              label={`Consultation Date - Phase ${addForm.currentStage}`}
              type="date"
              value={addForm.consultationDate}
              onChange={(e) => updateAddForm('consultationDate', e.target.value)}
            />
            <div>
              <label htmlFor="postCounselor" className="block text-sm font-medium text-charcoal mb-1.5">
                Post Counselor
              </label>
              <select
                id="postCounselor"
                value={addForm.postCounselor}
                onChange={(e) => updateAddForm('postCounselor', e.target.value)}
                className="w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 transition"
              >
                <option value="">Not selected</option>
                {postCounselorOptions.map((counselor) => (
                  <option key={counselor.id} value={counselor.id}>
                    {counselor.name}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-charcoal/45">Saved for the selected current phase.</p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={addSaving || (codeCheck.code === addForm.patientCode.trim().toUpperCase() && codeCheck.status === 'duplicate')}>
              {addSaving ? 'Saving...' : 'Add Patient'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default AllPatients;
