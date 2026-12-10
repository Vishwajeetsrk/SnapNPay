import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  Bell,
  Briefcase,
  Building2,
  Calendar,
  Camera,
  Car,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Eye,
  FileText,
  FileUp,
  FolderOpen,
  IndianRupee,
  MapPin,
  MessageSquarePlus,
  PlusCircle,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Sheet,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';
import { z } from 'zod';
import {
  webApi,
  type WebDropdownOption,
  type WebUser,
} from '../api';
import { readWebCache, writeWebCache } from '../cache';
import {
  extendedWebApi,
  type WebBrandingFull,
  type WebExpenseRecordFull,
  type WebUserFull,
} from '../extendedApi';
import { UserAvatarBubble } from './CorbelNavShell';
import { sendWebPasswordReset } from '../firebase';

const WEB_DRAFT_KEY = 'snapnpay_web_expense_draft_v3';
const WEB_QUEUE_KEY = 'snapnpay_web_offline_queue_v2';

type UploadKind = 'BILL' | 'GPAY' | 'COMMENT';

interface UploadFileEntry {
  id: string;
  kind: UploadKind;
  filename: string;
  mimeType: string;
  size: number;
  base64Content: string;
  stage: 'PREPARING' | 'READY' | 'UPLOADING' | 'VERIFYING' | 'COMPLETE' | 'FAILED';
  progress: number;
  driveFileId?: string;
  driveUrl?: string;
  error?: string;
}

interface RecentChoices {
  expenseType?: string;
  location?: string;
  cciName?: string;
  modeOfTransport?: string;
  projectAdmin?: string;
  recentValues?: Record<string, string[]>;
}

interface DashboardSummary {
  totalCount: number;
  totalAmount: number;
  syncedCount: number;
  pendingCount: number;
  mismatchCount: number;
  failedCount: number;
  byCategory?: Record<string, { count: number; amount: number }>;
  recentRecords: WebExpenseRecordFull[];
}

function StatusPill({ status }: { status: string }) {
  const s = (status || 'PENDING').toUpperCase();
  const cls =
    s === 'SYNCED' || s === 'MATCH' || s === 'PASS'
      ? 'badge badge-ok'
      : s.includes('JUSTIFICATION') || s === 'MISMATCH' || s === 'WARNING'
        ? 'badge badge-warn'
        : s.includes('FAIL') || s === 'CRITICAL'
          ? 'badge badge-err'
          : 'badge badge-muted';
  return <span className={cls}>{s.replace(/_/g, ' ')}</span>;
}

function readRawBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

async function prepareUploadFile(
  file: File
): Promise<{ filename: string; mimeType: string; size: number; base64Content: string }> {
  const mime = file.type || 'application/octet-stream';
  if (!mime.startsWith('image/') || mime === 'image/svg+xml' || file.size <= 650 * 1024) {
    const b64 = await readRawBase64(file);
    return { filename: file.name, mimeType: mime, size: file.size, base64Content: b64 };
  }

  // Fast client-side resize/compress for large mobile/camera photos (>650 KB)
  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Image read error'));
      reader.readAsDataURL(file);
    });
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode error'));
      el.src = dataUrl;
    });
    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, width, height);
      const outDataUrl = canvas.toDataURL('image/jpeg', 0.82);
      const outB64 = outDataUrl.split(',')[1] || '';
      const outBytes = Math.round((outB64.length * 3) / 4);
      if (outB64 && outBytes < file.size) {
        const cleanName = file.name.replace(/\.\w+$/, '.jpg');
        return { filename: cleanName, mimeType: 'image/jpeg', size: outBytes, base64Content: outB64 };
      }
    }
  } catch {
    // Fall back to original file
  }
  const b64 = await readRawBase64(file);
  return { filename: file.name, mimeType: mime, size: file.size, base64Content: b64 };
}

export function EmployeeDashboard({
  user,
  branding,
  onNavigate,
}: {
  user: WebUser;
  branding: WebBrandingFull;
  onNavigate: (tab: string) => void;
}) {
  const cachedSummary = readWebCache<DashboardSummary>(`dash_${user.email}`);
  const [summary, setSummary] = useState<DashboardSummary | null>(cachedSummary);
  const [byCategory, setByCategory] = useState<Record<string, { count: number; amount: number }>>(
    cachedSummary?.byCategory || {}
  );
  const [loading, setLoading] = useState(!cachedSummary);
  const [syncingNote, setSyncingNote] = useState(false);
  const [dashboardError, setDashboardError] = useState('');

  async function load() {
    if (!summary) setLoading(true);
    setSyncingNote(true);
    setDashboardError('');
    try {
      const d = await webApi.getDashboard();
      const dashSummary = d.summary as DashboardSummary;
      if (dashSummary.byCategory) {
        setSummary(dashSummary);
        setByCategory(dashSummary.byCategory);
        writeWebCache(`dash_${user.email}`, dashSummary);
      } else {
        const r = await webApi.getReports();
        const combined = { ...dashSummary, byCategory: r.report.byCategory || {} };
        setSummary(combined);
        setByCategory(combined.byCategory || {});
        writeWebCache(`dash_${user.email}`, combined);
      }
    } catch (error) {
      setDashboardError(error instanceof Error ? error.message : 'Unable to load live dashboard metrics.');
    } finally {
      setLoading(false);
      setSyncingNote(false);
    }
  }

  useEffect(() => {
    void load();
  }, [user.email]);

  const sym = branding.currencySymbol || '₹';
  const catEntries = Object.entries(byCategory).sort((a, b) => b[1].amount - a[1].amount);
  const maxCat = catEntries.reduce((m, [, v]) => Math.max(m, v.amount), 1);

  return (
    <div>
      <div className="card">
        <div className="toolbar-row">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 className="font-display">Welcome back, {user.name.split(' ')[0]}</h2>
              <span className={`badge ${dashboardError ? (cachedSummary ? 'badge-warn' : 'badge-err') : 'badge-ok'}`}>
                <Sheet size={12} /> {dashboardError ? (cachedSummary ? 'Cached / Stale' : 'Backend unavailable') : 'Connected'}
              </span>
              {syncingNote && summary ? (
                <span className="badge badge-muted">
                  <Clock size={12} /> Refreshing…
                </span>
              ) : null}
            </div>
            <div style={{ fontSize: 13.5, color: 'var(--muted)', marginTop: 4 }}>
              Role: <strong>{user.role}</strong>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {user.role !== 'VIEWER' ? (
              <button className="btn btn-primary" onClick={() => onNavigate('NEW_EXPENSE')}>
                <PlusCircle size={16} /> New Expense
              </button>
            ) : null}
            <button className="btn btn-secondary" onClick={() => onNavigate('SUBMISSIONS')}>
              <Receipt size={15} /> My Submissions
            </button>
            {user.sheetUrl || branding.spreadsheetUrl ? (
              <a className="btn btn-secondary" href={user.sheetUrl || branding.spreadsheetUrl} target="_blank" rel="noreferrer">
                <Sheet size={15} /> Open Sheet
              </a>
            ) : null}
            {user.driveFolderUrl || branding.rootDriveFolderUrl ? (
              <a className="btn btn-secondary" href={user.driveFolderUrl || branding.rootDriveFolderUrl} target="_blank" rel="noreferrer">
                <FolderOpen size={15} /> Open Drive
              </a>
            ) : null}
          </div>
        </div>
      </div>

      {loading && !summary ? (
        <div className="card">Loading live dashboard metrics…</div>
      ) : dashboardError && !summary ? (
        <div className="card">
          <div className="card-title">Dashboard unavailable</div>
          <div className="muted" style={{ marginBottom: 12 }}>{dashboardError}</div>
          <button type="button" className="btn btn-secondary" onClick={() => void load()}>
            Retry sync
          </button>
        </div>
      ) : (
        <>
          <div className="grid-kpis" style={{ marginBottom: 16 }}>
            <div className="kpi-tile">
              <div className="kpi-val">{summary ? summary.totalCount : '—'}</div>
              <div className="kpi-lbl">Submitted</div>
            </div>
            <div className="kpi-tile">
              <div className="kpi-val" style={{ color: 'var(--warning)' }}>{summary ? summary.pendingCount : '—'}</div>
              <div className="kpi-lbl">Pending OCR</div>
            </div>
            <div className="kpi-tile">
              <div className="kpi-val" style={{ color: 'var(--success)' }}>{summary ? summary.syncedCount : '—'}</div>
              <div className="kpi-lbl">Synced to Sheet</div>
            </div>
            <div className="kpi-tile">
              <div className="kpi-val" style={{ color: '#EA580C' }}>{summary ? summary.mismatchCount : '—'}</div>
              <div className="kpi-lbl">Needs Explanation</div>
            </div>
            <div className="kpi-tile">
              <div className="kpi-val">
                {summary ? `${sym}${summary.totalAmount.toFixed(0)}` : '—'}
              </div>
              <div className="kpi-lbl">Total Claimed</div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <h3 className="card-title">Category Breakdown</h3>
              {catEntries.length === 0 ? (
                <div style={{ fontSize: 13.5, color: 'var(--muted)' }}>No categorized claims yet.</div>
              ) : (
                catEntries.map(([name, val]) => (
                  <div key={name} style={{ marginBottom: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 700 }}>
                      <span>{name}</span>
                      <span>
                        {val.count} • {sym}
                        {val.amount.toFixed(0)}
                      </span>
                    </div>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${Math.max(5, Math.round((val.amount / maxCat) * 100))}%` }} />
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="card">
              <h3 className="card-title">Recent Submissions</h3>
              {(summary?.recentRecords || []).length === 0 ? (
                <div style={{ fontSize: 13.5, color: 'var(--muted)' }}>No expenses submitted yet.</div>
              ) : (
                (summary?.recentRecords || []).map((r) => (
                  <div
                    key={r.reimbursementId}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '8px 0',
                      borderBottom: '1px solid var(--border)',
                      gap: 10,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>{r.reimbursementId}</div>
                      <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                        {r.expenseDate} • {r.expenseType} • {sym}
                        {r.enteredAmount.toFixed(2)}
                      </div>
                    </div>
                    <StatusPill status={r.status} />
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function SmartSelectField({
  label,
  fieldName,
  options,
  value,
  recentValues,
  placeholder,
  required,
  onSelect,
}: {
  label: string;
  fieldName: string;
  options: WebDropdownOption[];
  value: string;
  recentValues: string[];
  placeholder: string;
  required?: boolean;
  onSelect: (val: string) => void;
}) {
  const [filter, setFilter] = useState('');

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => `${o.value} ${o.displayLabel || ''}`.toLowerCase().includes(q));
  }, [options, filter]);

  const suggested = useMemo(() => {
    const optValues = new Set(options.map((o) => o.value));
    const recents = recentValues.filter((v) => optValues.has(v));
    if (recents.length >= 4) return recents.slice(0, 6);
    const extras = options.map((o) => o.value).filter((v) => !recents.includes(v));
    return [...recents, ...extras].slice(0, 6);
  }, [options, recentValues]);

  return (
    <div>
      <div className="field">
        <label>
          {label} {required ? '*' : '(Optional)'}
        </label>
        {options.length > 8 ? (
          <div style={{ position: 'relative', marginBottom: 8 }}>
            <Search size={15} style={{ position: 'absolute', left: 12, top: 14, color: 'var(--muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 34 }}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={`Search ${options.length} ${label.toLowerCase()} options…`}
            />
          </div>
        ) : null}
        <select
          className="select"
          value={value}
          onChange={(e) => onSelect(e.target.value)}
        >
          <option value="">{placeholder}</option>
          {filtered.map((o) => (
            <option key={o.id} value={o.value}>
              {o.displayLabel || o.value}
            </option>
          ))}
        </select>
      </div>

      {suggested.length > 0 ? (
        <div style={{ marginTop: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5 }}>
            <Sparkles size={13} color="#FF8A45" /> Quick Picks &amp; Suggestions
          </div>
          <div className="chip-wrap">
            {suggested.map((optVal) => {
              const optObj = options.find((x) => x.value === optVal);
              const labelText = optObj?.displayLabel || optVal;
              return (
                <button
                  type="button"
                  key={optVal}
                  className={`chip ${value === optVal ? 'active' : ''}`}
                  onClick={() => onSelect(optVal)}
                >
                  {labelText}
                </button>
              );
            })}
            {!required && value ? (
              <button type="button" className="chip" onClick={() => onSelect('')}>
                Clear
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <span style={{ color: 'var(--muted)', fontSize: 13 }}>No active options configured for {fieldName}.</span>
      )}
    </div>
  );
}

export function NewExpenseView({
  user,
  branding,
  lists,
  onSubmitted,
}: {
  user: WebUser;
  branding: WebBrandingFull;
  lists: WebDropdownOption[];
  onSubmitted: () => void;
}) {
  const recentKey = `recent_choices_${user.email}`;
  const savedRecent = readWebCache<RecentChoices>(recentKey, 1000 * 60 * 60 * 24 * 30) || {};

  const [step, setStep] = useState(1);
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [expenseType, setExpenseType] = useState('');
  const [location, setLocation] = useState('');
  const [cciName, setCciName] = useState('');
  const [modeOfTransport, setModeOfTransport] = useState('');
  const [projectAdmin, setProjectAdmin] = useState(user.defaultProject || savedRecent.projectAdmin || '');
  const [expenseDetails, setExpenseDetails] = useState('');
  const [enteredAmount, setEnteredAmount] = useState('');
  const [comments, setComments] = useState('');
  const [bills, setBills] = useState<UploadFileEntry[]>([]);
  const [gpay, setGpay] = useState<UploadFileEntry | null>(null);
  const [commentPhoto, setCommentPhoto] = useState<UploadFileEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [draftSavedAt, setDraftSavedAt] = useState<string>('');

  const byField = useMemo(() => {
    const map: Record<string, WebDropdownOption[]> = {};
    lists
      .filter((x) => x.active)
      .forEach((o) => {
        if (!map[o.field]) map[o.field] = [];
        map[o.field].push(o);
      });
    return map;
  }, [lists]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(WEB_DRAFT_KEY);
      if (!raw) return;
      const d = JSON.parse(raw) as Record<string, string>;
      if (d.expenseDate) setExpenseDate(d.expenseDate);
      if (d.expenseType) setExpenseType(d.expenseType);
      if (d.location) setLocation(d.location);
      if (d.cciName) setCciName(d.cciName);
      if (d.modeOfTransport) setModeOfTransport(d.modeOfTransport);
      if (d.projectAdmin) setProjectAdmin(d.projectAdmin);
      if (d.expenseDetails) setExpenseDetails(d.expenseDetails);
      if (d.enteredAmount) setEnteredAmount(d.enteredAmount);
      if (d.comments) setComments(d.comments);
    } catch {
      // Ignore draft parse error
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        WEB_DRAFT_KEY,
        JSON.stringify({
          expenseDate,
          expenseType,
          location,
          cciName,
          modeOfTransport,
          projectAdmin,
          expenseDetails,
          enteredAmount,
          comments,
        })
      );
      setDraftSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } catch {
      // Ignore storage error
    }
  }, [expenseDate, expenseType, location, cciName, modeOfTransport, projectAdmin, expenseDetails, enteredAmount, comments]);

  const maxAmount = branding.maxAmountInr || 100000;
  const maxBills = branding.maxFilesPerSubmission || 5;
  const maxMb = branding.maxFileMb || 8;
  const sym = branding.currencySymbol || '₹';

  const expenseSchema = useMemo(
    () =>
      z.object({
        expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a valid YYYY-MM-DD date'),
        expenseType: z.string().min(1, 'Select Expense Type (Step 2)'),
        location: z.string().min(1, 'Select Location (Step 3)'),
        expenseDetails: z.string().min(3, 'Enter at least 3 characters in Expense Details (Step 7)'),
        enteredAmount: z
          .number()
          .positive('Amount must be greater than 0 (Step 8)')
          .max(maxAmount, `Amount cannot exceed ${sym}${maxAmount}`),
      }),
    [maxAmount, sym]
  );

  async function handleFileSelect(files: FileList | null, kind: UploadKind) {
    if (!files || !files.length) return;
    setErr('');
    const maxBytes = maxMb * 1024 * 1024;
    const selected: UploadFileEntry[] = [];

    for (const f of Array.from(files)) {
      if (kind === 'BILL' && bills.length + selected.length >= maxBills) break;
      const prepared = await prepareUploadFile(f);
      if (prepared.size > maxBytes) {
        setErr(`${f.name} exceeds ${maxMb} MB limit even after compression.`);
        continue;
      }
      selected.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind,
        filename: prepared.filename,
        mimeType: prepared.mimeType,
        size: prepared.size,
        base64Content: prepared.base64Content,
        stage: 'READY',
        progress: 100,
      });
    }
    if (kind === 'GPAY' && selected[0]) setGpay(selected[0]);
    else if (kind === 'COMMENT' && selected[0]) setCommentPhoto(selected[0]);
    else if (selected.length) setBills((prev) => [...prev, ...selected].slice(0, maxBills));
  }

  async function uploadEntry(entry: UploadFileEntry): Promise<{ driveFileId: string; driveUrl: string }> {
    const update = (patch: Partial<UploadFileEntry>) => {
      if (entry.kind === 'GPAY') setGpay((p) => (p ? { ...p, ...patch } : null));
      else if (entry.kind === 'COMMENT') setCommentPhoto((p) => (p ? { ...p, ...patch } : null));
      else setBills((prev) => prev.map((x) => (x.id === entry.id ? { ...x, ...patch } : x)));
    };
    update({ stage: 'UPLOADING', progress: 55, error: undefined });
    const res = await extendedWebApi.uploadDocument({
      filename: entry.filename,
      mimeType: entry.mimeType,
      base64Content: entry.base64Content,
      kind: entry.kind,
    });
    update({
      stage: 'COMPLETE',
      progress: 100,
      driveFileId: res.document.driveFileId,
      driveUrl: res.document.driveUrl,
    });
    return res.document;
  }

  function applyLastUsedDefaults() {
    if (savedRecent.expenseType) setExpenseType(savedRecent.expenseType);
    if (savedRecent.location) setLocation(savedRecent.location);
    if (savedRecent.cciName) setCciName(savedRecent.cciName);
    if (savedRecent.modeOfTransport) setModeOfTransport(savedRecent.modeOfTransport);
    if (savedRecent.projectAdmin) setProjectAdmin(savedRecent.projectAdmin);
    setMsg('Filled your last used category, location, CCI, transport, and project defaults.');
  }

  function clearDraft() {
    window.localStorage.removeItem(WEB_DRAFT_KEY);
    setExpenseDate(new Date().toISOString().slice(0, 10));
    setExpenseType('');
    setLocation('');
    setCciName('');
    setModeOfTransport('');
    setProjectAdmin(user.defaultProject || '');
    setExpenseDetails('');
    setEnteredAmount('');
    setComments('');
    setBills([]);
    setGpay(null);
    setCommentPhoto(null);
    setStep(1);
    setErr('');
    setMsg('Draft cleared.');
  }

  async function handleSubmit() {
    if (busy) return;
    setErr('');
    setMsg('');
    if (user.role === 'VIEWER') {
      setErr('Viewer accounts have read-only access.');
      return;
    }
    const parsed = expenseSchema.safeParse({
      expenseDate,
      expenseType,
      location,
      expenseDetails,
      enteredAmount: Number(enteredAmount),
    });
    if (!parsed.success) {
      setErr(parsed.error.issues.map((i) => i.message).join(' • '));
      return;
    }
    if (branding.requireProjectAdmin && !projectAdmin.trim()) {
      setErr('Project / Admin selection is required by organization rules (Step 6).');
      return;
    }
    if (branding.requireCciForTravel && /travel|intercity|intracity/i.test(expenseType) && !cciName.trim()) {
      setErr('CCI Name is required for travel expenses by organization rules (Step 4).');
      return;
    }

    const reqId = `WEB-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const payload: Record<string, unknown> = {
      clientRequestId: reqId,
      ...parsed.data,
      cciName,
      modeOfTransport,
      projectAdmin,
      comments,
    };
    setBusy(true);
    try {
      const uploadedBills = await Promise.all(
        bills.map((b) =>
          b.driveFileId && b.driveUrl
            ? Promise.resolve({ driveFileId: b.driveFileId, driveUrl: b.driveUrl })
            : uploadEntry(b)
        )
      );
      if (uploadedBills.length) {
        payload.driveFileId = uploadedBills.map((d) => d.driveFileId).join('\n');
        payload.driveUrl = uploadedBills.map((d) => d.driveUrl).join('\n');
      }
      if (gpay) {
        const gdoc = gpay.driveFileId && gpay.driveUrl ? gpay : await uploadEntry(gpay);
        payload.gpayFileId = gdoc.driveFileId;
        payload.gpayUrl = gdoc.driveUrl;
      }
      if (commentPhoto) {
        const cdoc = commentPhoto.driveFileId && commentPhoto.driveUrl ? commentPhoto : await uploadEntry(commentPhoto);
        payload.commentFileId = cdoc.driveFileId;
        payload.commentUrl = cdoc.driveUrl;
      }

      const res = await webApi.createRecord(payload);

      // Save recent selections for instant future autofill
      const prevRecs = savedRecent.recentValues || {};
      const pushRecent = (key: string, val: string) => {
        if (!val) return prevRecs[key] || [];
        return [val, ...(prevRecs[key] || []).filter((x) => x !== val)].slice(0, 6);
      };
      writeWebCache<RecentChoices>(recentKey, {
        expenseType,
        location,
        cciName,
        modeOfTransport,
        projectAdmin,
        recentValues: {
          'Type of expense': pushRecent('Type of expense', expenseType),
          Location: pushRecent('Location', location),
          'CCI Name': pushRecent('CCI Name', cciName),
          'Mode of transport': pushRecent('Mode of transport', modeOfTransport),
          'Project/Admin': pushRecent('Project/Admin', projectAdmin),
        },
      });

      window.localStorage.removeItem(WEB_DRAFT_KEY);
      setMsg(`Submitted ${res.record.reimbursementId} (${res.record.status}).`);
      setBills([]);
      setGpay(null);
      setCommentPhoto(null);
      setExpenseDetails('');
      setEnteredAmount('');
      setComments('');
      setStep(1);
      onSubmitted();
    } catch (submitErr) {
      try {
        const q = JSON.parse(window.localStorage.getItem(WEB_QUEUE_KEY) || '[]') as Array<Record<string, unknown>>;
        q.push({ clientRequestId: reqId, payload });
        window.localStorage.setItem(WEB_QUEUE_KEY, JSON.stringify(q));
      } catch {
        // Ignore offline queue error
      }
      setErr(
        submitErr instanceof Error
          ? `${submitErr.message} (Saved locally with ID ${reqId}. Both you and Admin receive alerts on workspace sync errors.)`
          : 'Network error — saved locally for retry.'
      );
    } finally {
      setBusy(false);
    }
  }

  const stages: Array<{ id: number; label: string; title: string; icon: ReactNode; done: boolean }> = [
    { id: 1, label: 'Date', title: 'Date of Expense', icon: <Calendar size={13} />, done: Boolean(expenseDate) },
    { id: 2, label: 'Details', title: 'Form Details', icon: <FileText size={13} />, done: Boolean(expenseType && location && expenseDetails.trim().length >= 3) },
    { id: 3, label: 'Amount', title: 'Claim Amount', icon: <IndianRupee size={13} />, done: Number(enteredAmount) > 0 },
    { id: 4, label: 'Proof & Comment', title: 'Proof & Comments', icon: <MessageSquarePlus size={13} />, done: bills.length > 0 },
    { id: 5, label: 'Review', title: 'Review & Submit', icon: <Eye size={13} />, done: false },
  ];

  const activeStage = stages[step - 1];

  return (
    <div className="card">
      <div className="toolbar-row" style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="badge badge-ok">
            <CheckCircle2 size={12} /> Draft Autosaved {draftSavedAt ? `at ${draftSavedAt}` : ''}
          </span>
          {(savedRecent.location || savedRecent.expenseType || savedRecent.projectAdmin) ? (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ minHeight: 34, padding: '4px 10px', fontSize: 12.5 }}
              onClick={applyLastUsedDefaults}
            >
              <Sparkles size={13} /> Fill Last Choices
            </button>
          ) : null}
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          style={{ minHeight: 34, padding: '4px 10px', fontSize: 12.5 }}
          onClick={clearDraft}
        >
          <RotateCcw size={13} /> Reset Draft
        </button>
      </div>

      <div className="stage-strip">
        {stages.map((st) => (
          <button
            key={st.id}
            type="button"
            className={`stage-pill ${step === st.id ? 'active' : st.done ? 'done' : ''}`}
            onClick={() => setStep(st.id)}
          >
            {st.icon}
            <span>{st.label}</span>
          </button>
        ))}
      </div>

      <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {activeStage.icon}
        <span>
          Step {step} of 13 • {activeStage.title}
        </span>
      </h3>

      {step === 1 ? (
        <div className="field">
          <label>Date of Expense *</label>
          <input type="date" className="input" value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} />
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>
            {branding.allowFutureDates ? 'Future dates are allowed by organization policy.' : 'Defaults to today. Future dates are restricted unless allowed by Admin.'}
          </div>
        </div>
      ) : null}

      {step === 2 ? (
        <SmartSelectField
          label="Type of expense"
          fieldName="Type of expense"
          options={byField['Type of expense'] || []}
          value={expenseType}
          recentValues={savedRecent.recentValues?.['Type of expense'] || []}
          placeholder="Select Expense Type…"
          required
          onSelect={setExpenseType}
        />
      ) : null}

      {step === 3 ? (
        <SmartSelectField
          label="Location"
          fieldName="Location"
          options={byField['Location'] || []}
          value={location}
          recentValues={savedRecent.recentValues?.['Location'] || []}
          placeholder="Select Location…"
          required
          onSelect={setLocation}
        />
      ) : null}

      {step === 4 ? (
        <SmartSelectField
          label="CCI Name"
          fieldName="CCI Name"
          options={byField['CCI Name'] || []}
          value={cciName}
          recentValues={savedRecent.recentValues?.['CCI Name'] || []}
          placeholder="Select CCI / Home (Optional)…"
          required={Boolean(branding.requireCciForTravel)}
          onSelect={setCciName}
        />
      ) : null}

      {step === 5 ? (
        <SmartSelectField
          label="Mode of transport"
          fieldName="Mode of transport"
          options={byField['Mode of transport'] || []}
          value={modeOfTransport}
          recentValues={savedRecent.recentValues?.['Mode of transport'] || []}
          placeholder="Select Mode of Transport (Optional)…"
          onSelect={setModeOfTransport}
        />
      ) : null}

      {step === 6 ? (
        <SmartSelectField
          label="Project / Admin"
          fieldName="Project/Admin"
          options={byField['Project/Admin'] || []}
          value={projectAdmin}
          recentValues={savedRecent.recentValues?.['Project/Admin'] || []}
          placeholder="Select Project / Admin…"
          required={Boolean(branding.requireProjectAdmin)}
          onSelect={setProjectAdmin}
        />
      ) : null}

      {step === 7 ? (
        <div className="field">
          <label>Expense Details *</label>
          <textarea
            className="textarea"
            placeholder="Example: Auto fare from Office to CCI visit"
            value={expenseDetails}
            onChange={(e) => setExpenseDetails(e.target.value)}
          />
        </div>
      ) : null}

      {step === 8 ? (
        <div className="field">
          <label>Claim Amount ({sym}) *</label>
          <input
            type="number"
            min="1"
            step="0.01"
            placeholder="0.00"
            className="input"
            value={enteredAmount}
            onChange={(e) => setEnteredAmount(e.target.value)}
          />
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>
            Maximum allowed per claim: {sym}{maxAmount.toLocaleString()}
          </div>
        </div>
      ) : null}

      {step === 4 ? (
        <div>
          <div className="field">
            <label>Attach Bills / Receipts (Up to {maxBills} Files) *</label>
            <label className="btn btn-secondary">
              <FileUp size={16} /> Choose Receipts / PDF
              <input
                type="file"
                multiple
                accept=".jpg,.jpeg,.png,.webp,.pdf"
                style={{ display: 'none' }}
                onChange={(e) => void handleFileSelect(e.target.files, 'BILL')}
              />
            </label>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>
              Bills are auto-compressed for fast upload. Max {maxMb}MB per file.
            </div>
            {bills.length > 0 ? (
              <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {bills.map((b) => (
                  <div key={b.id} className="card" style={{ padding: 12, marginBottom: 0 }}>
                    <div className="toolbar-row" style={{ alignItems: 'center', gap: 12 }}>
                      {b.mimeType.startsWith('image/') && b.base64Content ? (
                        <img
                          src={`data:${b.mimeType};base64,${b.base64Content}`}
                          alt={b.filename}
                          style={{ width: 44, height: 44, borderRadius: 8, objectFit: 'cover', border: '1px solid var(--border)' }}
                        />
                      ) : (
                        <FileText size={28} color="var(--primary)" />
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {b.filename}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                          {Math.max(1, Math.round(b.size / 1024))} KB • {b.stage}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-danger"
                        style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }}
                        onClick={() => setBills((prev) => prev.filter((x) => x.id !== b.id))}
                      >
                        <Trash2 size={13} /> Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="field" style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
            <label>Payment Proof (Optional • 1 File)</label>
            <label className="btn btn-secondary">
              <CreditCard size={16} /> Attach GPay / Payment Proof
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.pdf"
                style={{ display: 'none' }}
                onChange={(e) => void handleFileSelect(e.target.files, 'GPAY')}
              />
            </label>
            {gpay ? (
              <div className="card" style={{ padding: 12, marginTop: 10, marginBottom: 0 }}>
                <div className="toolbar-row" style={{ alignItems: 'center', gap: 12 }}>
                  {gpay.mimeType.startsWith('image/') && gpay.base64Content ? (
                    <img
                      src={`data:${gpay.mimeType};base64,${gpay.base64Content}`}
                      alt={gpay.filename}
                      style={{ width: 44, height: 44, borderRadius: 8, objectFit: 'cover', border: '1px solid var(--border)' }}
                    />
                  ) : null}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5 }}>{gpay.filename}</div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>{Math.max(1, Math.round(gpay.size / 1024))} KB • {gpay.stage}</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger"
                    style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }}
                    onClick={() => setGpay(null)}
                  >
                    <Trash2 size={13} /> Remove
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="field" style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
            <label>Comments (Optional)</label>
            <textarea
              className="textarea"
              placeholder="Write any explanation or note (saved directly to Google Sheet Comments column)"
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              style={{ marginBottom: 12 }}
            />
            <label className="btn btn-secondary">
              <Camera size={16} /> Attach Comment Photo
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.pdf"
                style={{ display: 'none' }}
                onChange={(e) => void handleFileSelect(e.target.files, 'COMMENT')}
              />
            </label>
            {commentPhoto ? (
              <div className="card" style={{ padding: 12, marginTop: 10, marginBottom: 0 }}>
                <div className="toolbar-row" style={{ alignItems: 'center', gap: 12 }}>
                  {commentPhoto.mimeType.startsWith('image/') && commentPhoto.base64Content ? (
                    <img
                      src={`data:${commentPhoto.mimeType};base64,${commentPhoto.base64Content}`}
                      alt={commentPhoto.filename}
                      style={{ width: 44, height: 44, borderRadius: 8, objectFit: 'cover', border: '1px solid var(--border)' }}
                    />
                  ) : null}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5 }}>{commentPhoto.filename}</div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>{Math.max(1, Math.round(commentPhoto.size / 1024))} KB • {commentPhoto.stage}</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger"
                    style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }}
                    onClick={() => setCommentPhoto(null)}
                  >
                    <Trash2 size={13} /> Remove
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {step === 5 ? (
        <div>
          <div style={{ fontSize: 14, lineHeight: 1.8, marginBottom: 12 }}>
            <div>Date: <strong>{expenseDate}</strong></div>
            <div>Category: <strong>{expenseType || '—'}</strong> • Location: <strong>{location || '—'}</strong></div>
            <div>CCI / Transport / Project: <strong>{[cciName, modeOfTransport, projectAdmin].filter(Boolean).join(' • ') || '—'}</strong></div>
            <div>Details: <strong>{expenseDetails || '—'}</strong></div>
            <div>
              Amount: <strong>{sym}{Number(enteredAmount || 0).toFixed(2)}</strong>
            </div>
            <div>Receipts: <strong>{bills.length} file(s)</strong> • Payment Proof: <strong>{gpay ? gpay.filename : 'None'}</strong></div>
            <div>
              Comments: <strong>{comments || 'None'}</strong>
              {commentPhoto ? ` • Photo: ${commentPhoto.filename}` : ''}
            </div>
          </div>
          <div className="info-callout">
            Uploads securely to Google Drive and records in your Sheet tab (<strong>{user.sheetName || 'Auto-created'}</strong>). Any Sheet or sync failure automatically emails both you and the Admin.
          </div>
        </div>
      ) : null}

      {err ? (
        <div className="badge badge-err" style={{ marginTop: 12, padding: '8px 12px', borderRadius: 10 }}>
          <AlertCircle size={14} /> {err}
        </div>
      ) : null}
      {msg ? (
        <div className="badge badge-ok" style={{ marginTop: 12, padding: '8px 12px', borderRadius: 10 }}>
          <CheckCircle2 size={14} /> {msg}
        </div>
      ) : null}

      <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
        {step > 1 ? (
          <button type="button" className="btn btn-secondary" onClick={() => setStep(step - 1)} disabled={busy}>
            Back
          </button>
        ) : null}
        {step < 5 ? (
          <button type="button" className="btn btn-primary" onClick={() => setStep(step + 1)}>
            Next Step
          </button>
        ) : (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleSubmit()}>
            <CheckCircle2 size={16} /> {busy ? 'Uploading & Syncing…' : 'Submit'}
          </button>
        )}
      </div>
    </div>
  );
}

export function SubmissionsView() {
  const cached = readWebCache<WebExpenseRecordFull[]>('my_submissions');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [items, setItems] = useState<WebExpenseRecordFull[]>(cached || []);
  const [justifyingId, setJustifyingId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(!cached);
  const [err, setErr] = useState('');

  async function load() {
    if (!items.length) setLoading(true);
    setErr('');
    try {
      const res = await webApi.listRecords({ query, status, page: 1, pageSize: 30 });
      const rows = res.items as WebExpenseRecordFull[];
      setItems(rows);
      if (!query && !status) writeWebCache('my_submissions', rows);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load submissions.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [query, status]);

  return (
    <div>
      <div className="card">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <div style={{ flex: '1 1 240px', position: 'relative' }}>
            <Search size={16} style={{ position: 'absolute', left: 12, top: 14, color: 'var(--muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 36 }}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search ID, category, location…"
            />
          </div>
          <select className="select" style={{ width: 200 }} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="SYNCED">SYNCED</option>
            <option value="NEEDS_JUSTIFICATION">NEEDS JUSTIFICATION</option>
            <option value="PROCESSING">PROCESSING</option>
            <option value="FAILED_RETRYABLE">FAILED RETRYABLE</option>
          </select>
          <button className="btn btn-secondary" onClick={() => void load()}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
        {err ? <div className="badge badge-err" style={{ marginTop: 10 }}>{err}</div> : null}
      </div>

      {loading ? (
        <div className="card">Loading expense claims…</div>
      ) : items.length === 0 ? (
        <div className="card">No expense claims match this filter yet.</div>
      ) : (
        items.map((r) => (
          <div key={r.reimbursementId} className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <strong style={{ fontSize: 15, color: 'var(--deep-green)' }}>{r.reimbursementId}</strong>
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                  {r.expenseDate} • {r.expenseType} • {r.location} • Row {r.targetRow ?? 'Pending'}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <strong style={{ fontSize: 16, color: 'var(--green)' }}>₹{r.enteredAmount.toFixed(2)}</strong>
                <StatusPill status={r.status} />
              </div>
            </div>
            <p style={{ fontSize: 13.5, margin: '8px 0' }}>{r.expenseDetails}</p>
            {r.comments ? (
              <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 6 }}>
                <strong>Comment:</strong> {r.comments}
              </div>
            ) : null}
            {r.errorMessage ? (
              <div className="badge badge-err" style={{ marginBottom: 8 }}>
                {r.errorCode ? `[${r.errorCode}] ` : ''}
                {r.errorMessage}
              </div>
            ) : null}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              {r.sheetUrl ? (
                <a className="btn btn-secondary" href={r.sheetUrl} target="_blank" rel="noreferrer">
                  <Sheet size={15} /> Open Sheet Row
                </a>
              ) : null}
              {r.driveUrl ? (
                <a className="btn btn-secondary" href={r.driveUrl.split('\n')[0]} target="_blank" rel="noreferrer">
                  <ExternalLink size={15} /> View Receipt
                </a>
              ) : null}
              {r.gpayUrl ? (
                <a className="btn btn-secondary" href={r.gpayUrl} target="_blank" rel="noreferrer">
                  <CreditCard size={15} /> View Proof
                </a>
              ) : null}
              {r.commentUrl ? (
                <a className="btn btn-secondary" href={r.commentUrl} target="_blank" rel="noreferrer">
                  <Camera size={15} /> View Comment Photo
                </a>
              ) : null}
              {r.status === 'NEEDS_JUSTIFICATION' ? (
                <button className="btn btn-primary" onClick={() => setJustifyingId(r.reimbursementId)}>
                  Explain Amount Difference
                </button>
              ) : null}
              {r.status === 'FAILED_RETRYABLE' || r.status === 'SYNCED_NOTIFICATION_FAILED' ? (
                <button
                  className="btn btn-primary"
                  onClick={async () => {
                    await webApi.retryRecord(r.reimbursementId);
                    await load();
                  }}
                >
                  Retry Sync
                </button>
              ) : null}
            </div>
            {justifyingId === r.reimbursementId ? (
              <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                <textarea
                  className="textarea"
                  placeholder="Enter reason for receipt vs entered amount mismatch…"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button
                    className="btn btn-primary"
                    onClick={async () => {
                      if (!note.trim()) return;
                      await webApi.justifyRecord(r.reimbursementId, { comments: note.trim() });
                      setNote('');
                      setJustifyingId(null);
                      await load();
                    }}
                  >
                    Submit Justification
                  </button>
                  <button className="btn btn-secondary" onClick={() => setJustifyingId(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ))
      )}
    </div>
  );
}

export function NotificationsView() {
  const [items, setItems] = useState<Array<{ notificationId: string; title: string; message: string; type: string; read: boolean }>>([]);

  async function load() {
    const res = await webApi.listNotifications();
    setItems(res.items);
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="card">
      <h3 className="card-title">
        <Bell size={16} /> Notifications
      </h3>
      {items.length === 0 ? (
        <div style={{ fontSize: 13.5, color: 'var(--muted)' }}>All caught up.</div>
      ) : (
        items.map((n) => (
          <div key={n.notificationId} style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>{n.title}</strong>
              <StatusPill status={n.type} />
            </div>
            <p style={{ fontSize: 13.5, margin: '4px 0 8px' }}>{n.message}</p>
            {!n.read ? (
              <button
                className="btn btn-secondary"
                onClick={async () => {
                  await webApi.markNotificationRead(n.notificationId);
                  await load();
                }}
              >
                Mark as Read
              </button>
            ) : null}
          </div>
        ))
      )}
    </div>
  );
}

async function compressProfileAvatar(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Unable to read image.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file.'));
    el.src = dataUrl;
  });
  const size = 220;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  const side = Math.min(img.width, img.height);
  const sx = Math.max(0, (img.width - side) / 2);
  const sy = Math.max(0, (img.height - side) / 2);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
  const out = canvas.toDataURL('image/jpeg', 0.78);
  if (out.length > 44000) {
    return canvas.toDataURL('image/jpeg', 0.58);
  }
  return out;
}

export function ProfileView({
  user,
  branding,
  onSignOut,
  onProfileUpdated,
}: {
  user: WebUserFull;
  branding: WebBrandingFull;
  onSignOut: () => void;
  onProfileUpdated?: (nextUser: WebUserFull) => void;
}) {
  const [name, setName] = useState(user.name);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl || '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    setName(user.name);
    setAvatarUrl(user.avatarUrl || '');
  }, [user]);

  async function handleSaveProfile() {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const res = await extendedWebApi.updateProfile({
        name: name.trim(),
        avatarUrl: avatarUrl.trim(),
      });
      onProfileUpdated?.(res.user);
      setMsg('Profile & photo saved across Web, Android, and iOS.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to update profile.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid-2">
      <div className="card">
        <h3 className="card-title">My Profile &amp; Photo</h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16 }}>
          <UserAvatarBubble user={{ ...user, name, avatarUrl }} size={64} />
          <div>
            <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--deep-green)' }}>{name || user.name}</div>
            <div style={{ fontSize: 13, color: 'var(--muted)' }}>
              {user.email} • <strong>{user.role}</strong>
            </div>
          </div>
        </div>

        <div className="field">
          <label>Display Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label>Profile Photo (Upload or HTTPS Image URL)</label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              className="input"
              style={{ flex: '1 1 200px' }}
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
              placeholder="https://… or upload photo"
            />
            <label className="btn btn-secondary">
              <Camera size={15} /> Upload Photo
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setErr('');
                  try {
                    setAvatarUrl(await compressProfileAvatar(f));
                  } catch (ex) {
                    setErr(ex instanceof Error ? ex.message : 'Photo error.');
                  }
                }}
              />
            </label>
            {avatarUrl ? (
              <button type="button" className="btn btn-secondary" onClick={() => setAvatarUrl('')}>
                Remove Photo
              </button>
            ) : null}
          </div>
        </div>

        {err ? <div className="badge badge-err" style={{ marginBottom: 10 }}>{err}</div> : null}
        {msg ? <div className="badge badge-ok" style={{ marginBottom: 10 }}>{msg}</div> : null}

        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleSaveProfile()}>
          <CheckCircle2 size={15} /> {busy ? 'Saving…' : 'Save Profile & Photo'}
        </button>
      </div>

      <div className="card">
        <h3 className="card-title">Workspace Access &amp; Security</h3>
        <p><strong>Organization:</strong> {branding.organizationName}</p>
        <p><strong>Mapped Sheet Tab:</strong> {user.sheetName || 'Auto-created on first claim'}</p>
        <p><strong>Default Project:</strong> {user.defaultProject || 'General'}</p>
        <div className="info-callout" style={{ marginBottom: 14 }}>
          Your claims, bills, and profile stay protected by Google/Firebase Auth, encrypted session storage, and private Google Drive folder links.
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {user.sheetUrl ? (
            <a className="btn btn-secondary" href={user.sheetUrl} target="_blank" rel="noreferrer">
              <Sheet size={15} /> Open My Sheet Tab
            </a>
          ) : null}
          {user.driveFolderUrl ? (
            <a className="btn btn-secondary" href={user.driveFolderUrl} target="_blank" rel="noreferrer">
              <FolderOpen size={15} /> Open My Drive Folder
            </a>
          ) : null}
          <button
            className="btn btn-secondary"
            onClick={async () => {
              await sendWebPasswordReset(user.email);
              setMsg(`Password reset email sent to ${user.email}.`);
            }}
          >
            Send Password Reset Email
          </button>
          <button className="btn btn-danger" onClick={onSignOut}>
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
