import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { LoadingProgress } from './LoadingProgress';
import { runWithConcurrency } from '../services/loadingManager';
import { GlassDatePicker } from './ui/glass-calendar';
import { showSuccessPopup } from './ui/SuccessPopup';
import {
  AlertCircle,
  Bell,
  Briefcase,
  Building2,
  Calendar,
  Camera,
  Car,
  Check,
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
import { DriveAttachmentStrip, extractCommentPhotoUrls, stripCommentPhotoTag } from './DriveAttachmentStrip';
import { sendWebPasswordReset } from '../firebase';

const WEB_DRAFT_KEY = 'snapnpay_web_expense_draft_v3';
const WEB_QUEUE_KEY = 'snapnpay_web_offline_queue_v2';
const WEB_AUTOSYNC_KEY = 'snapnpay_web_autosync_v1';
const WEB_DRAFT_IDB_NAME = 'snapnpay_web_draft_db';
const WEB_DRAFT_IDB_STORE = 'draft_files';

function openWebDraftDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(WEB_DRAFT_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(WEB_DRAFT_IDB_STORE)) {
        db.createObjectStore(WEB_DRAFT_IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

async function saveWebDraftFilesIdb(bills: UploadFileEntry[], commentPhoto: UploadFileEntry | null): Promise<void> {
  try {
    const db = await openWebDraftDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(WEB_DRAFT_IDB_STORE, 'readwrite');
      tx.objectStore(WEB_DRAFT_IDB_STORE).put({ bills, commentPhoto }, 'active_draft_files');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal in private browsing or test SSR
  }
}

async function loadWebDraftFilesIdb(): Promise<{ bills: UploadFileEntry[]; commentPhoto: UploadFileEntry | null } | null> {
  try {
    const db = await openWebDraftDb();
    const res = await new Promise<{ bills?: UploadFileEntry[]; commentPhoto?: UploadFileEntry | null } | undefined>((resolve, reject) => {
      const tx = db.transaction(WEB_DRAFT_IDB_STORE, 'readonly');
      const req = tx.objectStore(WEB_DRAFT_IDB_STORE).get('active_draft_files');
      req.onsuccess = () => resolve(req.result as { bills?: UploadFileEntry[]; commentPhoto?: UploadFileEntry | null } | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!res) return null;
    return {
      bills: Array.isArray(res.bills) ? res.bills : [],
      commentPhoto: res.commentPhoto || null,
    };
  } catch {
    return null;
  }
}

async function clearWebDraftFilesIdb(): Promise<void> {
  try {
    const db = await openWebDraftDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(WEB_DRAFT_IDB_STORE, 'readwrite');
      tx.objectStore(WEB_DRAFT_IDB_STORE).delete('active_draft_files');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}

type UploadKind = 'BILL' | 'COMMENT';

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
    s === 'APPROVED' || s === 'SYNCED' || s === 'MATCH' || s === 'PASS' || s === 'UPLOADED' || s === 'ACTIVE' || s === 'CONNECTED'
      ? 'badge badge-ok'
      : s.includes('JUSTIFICATION') || s === 'MISMATCH' || s === 'WARNING'
        ? 'badge badge-warn'
        : s.includes('FAIL') || s === 'CRITICAL'
          ? 'badge badge-err'
          : 'badge badge-muted';
  return <span className={cls}>{s === 'APPROVED' ? 'Approved ✓' : s.replace(/_/g, ' ')}</span>;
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
  if (!mime.startsWith('image/') || mime === 'image/svg+xml') {
    const b64 = await readRawBase64(file);
    return { filename: file.name, mimeType: mime, size: file.size, base64Content: b64 };
  }

  // Fast client-side resize/compress for camera & gallery photos (max 900px @ 55% JPEG)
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
    const maxEdge = 1000;
    const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, width, height);
      const outDataUrl = canvas.toDataURL('image/jpeg', 0.62);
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
  const [selectedRecent, setSelectedRecent] = useState<WebExpenseRecordFull | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  async function openRecentDetail(rec: WebExpenseRecordFull) {
    setSelectedRecent(rec);
    setDetailLoading(true);
    try {
      const full = await webApi.getRecord(rec.reimbursementId);
      if (full?.record) {
        setSelectedRecent(full.record as WebExpenseRecordFull);
      }
    } catch {
      // Keep summary record snapshot if live fetch fails
    } finally {
      setDetailLoading(false);
    }
  }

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
    const onRealtime = () => {
      void load();
    };
    window.addEventListener('snapnpay:realtime-sync', onRealtime);
    return () => window.removeEventListener('snapnpay:realtime-sync', onRealtime);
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
                  <button
                    key={r.reimbursementId}
                    type="button"
                    onClick={() => void openRecentDetail(r as WebExpenseRecordFull)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      background: 'transparent',
                      border: 0,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 6px',
                      borderBottom: '1px solid var(--border)',
                      gap: 10,
                      cursor: 'pointer',
                      borderRadius: 10,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--deep-green)' }}>{r.reimbursementId}</div>
                      <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                        {r.expenseDate} • {r.expenseType} • {sym}
                        {r.enteredAmount.toFixed(2)}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <StatusPill status={r.status} />
                      <span style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 700 }}>View →</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {selectedRecent ? (
            <div
              role="dialog"
              aria-modal="true"
              style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(15, 23, 42, 0.45)',
                backdropFilter: 'blur(6px)',
                zIndex: 60,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 16,
              }}
              onClick={() => setSelectedRecent(null)}
            >
              <div
                className="card"
                style={{ maxWidth: 540, width: '100%', maxHeight: '88vh', overflowY: 'auto', margin: 0, background: '#fff' }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="toolbar-row" style={{ marginBottom: 10 }}>
                  <div>
                    <h3 className="card-title" style={{ marginBottom: 2 }}>{selectedRecent.reimbursementId}</h3>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                      {selectedRecent.expenseDate} • {selectedRecent.expenseType} • {selectedRecent.location}
                    </div>
                  </div>
                  <button type="button" className="btn btn-secondary" onClick={() => setSelectedRecent(null)}>
                    Close
                  </button>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                  <StatusPill status={selectedRecent.status} />
                  <span className="badge badge-muted">Check: {selectedRecent.amountCheck || 'PENDING'}</span>
                  {detailLoading ? <span className="badge badge-muted">Syncing details…</span> : null}
                </div>
                <div style={{ fontSize: 13.5, lineHeight: 1.7, display: 'grid', gap: 4 }}>
                  <div><strong>Amount:</strong> {sym}{Number(selectedRecent.enteredAmount || 0).toFixed(2)}</div>
                  {selectedRecent.cciName ? <div><strong>CCI Name:</strong> {selectedRecent.cciName}</div> : null}
                  {selectedRecent.modeOfTransport ? <div><strong>Transport:</strong> {selectedRecent.modeOfTransport}</div> : null}
                  {selectedRecent.projectAdmin ? <div><strong>Project/Admin:</strong> {selectedRecent.projectAdmin}</div> : null}
                  <div><strong>Details:</strong> {selectedRecent.expenseDetails || '—'}</div>
                  {stripCommentPhotoTag(selectedRecent.comments) ? (
                    <div><strong>Comments:</strong> {stripCommentPhotoTag(selectedRecent.comments)}</div>
                  ) : null}
                  {selectedRecent.targetRow ? (
                    <div><strong>Sheet Row:</strong> {selectedRecent.sheetName || 'Employee Tab'} (Row {selectedRecent.targetRow})</div>
                  ) : null}
                </div>
                <div style={{ marginTop: 10 }}>
                  <DriveAttachmentStrip
                    driveUrl={selectedRecent.driveUrl}
                    gpayUrl={selectedRecent.gpayUrl}
                    commentUrl={selectedRecent.commentUrl}
                    comments={selectedRecent.comments}
                  />
                </div>
                {selectedRecent.errorMessage ? (
                  <div className="badge badge-err" style={{ marginTop: 10 }}>{selectedRecent.errorMessage}</div>
                ) : null}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
                  {selectedRecent.sheetUrl ? (
                    <a className="btn btn-secondary" href={selectedRecent.sheetUrl} target="_blank" rel="noreferrer">
                      <Sheet size={15} /> Open Sheet Row
                    </a>
                  ) : null}
                  {selectedRecent.driveUrl ? (
                    <a className="btn btn-secondary" href={selectedRecent.driveUrl.split('\n')[0]} target="_blank" rel="noreferrer">
                      <ExternalLink size={15} /> View Receipt
                    </a>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setSelectedRecent(null);
                      onNavigate('SUBMISSIONS');
                    }}
                  >
                    Open in Submissions
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function splitMultiValuesUi(raw: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let depth = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      const t = buf.trim();
      if (t) parts.push(t);
      buf = '';
    } else {
      buf += ch;
    }
  }
  const last = buf.trim();
  if (last) parts.push(last);
  return parts;
}

function resolveCanonicalSingleValue(raw: string, options: WebDropdownOption[]): string {
  const clean = String(raw || '').trim();
  if (!clean || /^https?:\/\//i.test(clean) || /Dec 2026|2026|GMT|Standard Time|\d{4}-\d{2}-\d{2}/i.test(clean)) return '';
  if (!options || options.length === 0) return clean;
  const exact = options.find((o) => o.value === clean);
  if (exact) return exact.value;
  const lower = clean.toLowerCase();
  const ci = options.find((o) => o.value.toLowerCase() === lower);
  if (ci) return ci.value;
  const prefixMatches = options.filter((o) => o.value.toLowerCase().startsWith(`${lower} (`));
  if (prefixMatches.length === 1) return prefixMatches[0].value;
  return clean;
}

function isImageEntry(mimeType?: string, filename?: string): boolean {
  if (String(mimeType || '').toLowerCase().startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(String(filename || ''));
}

function getOptionsForFieldWeb(byFieldMap: Record<string, WebDropdownOption[]>, fieldName: string): WebDropdownOption[] {
  const target = String(fieldName || '').trim().toLowerCase();
  const mkOpt = (id: string, field: string, value: string): WebDropdownOption => ({
    id,
    field,
    value,
    displayLabel: value,
    active: true,
    sortOrder: 1,
    usageCount: 0,
  });

  if (byFieldMap) {
    if (Array.isArray(byFieldMap[fieldName]) && byFieldMap[fieldName].length > 0) {
      return byFieldMap[fieldName];
    }
    const norm = (s: string) => String(s || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
    const targetNorm = norm(fieldName);
    const aliasGroup =
      targetNorm.includes('cci')
        ? ['cciname', 'nameofcci', 'cci', 'ccis']
        : targetNorm.includes('type') || targetNorm.includes('expense')
          ? ['typeofexpense', 'expensetype', 'type']
          : targetNorm.includes('transport')
            ? ['modeoftransport', 'transport', 'transportmode']
            : targetNorm.includes('project')
              ? ['projectadmin', 'project']
              : [targetNorm];
    for (const k of Object.keys(byFieldMap)) {
      if ((k.trim().toLowerCase() === target || aliasGroup.includes(norm(k))) && Array.isArray(byFieldMap[k]) && byFieldMap[k].length > 0) {
        return byFieldMap[k];
      }
    }
  }

  if (target.includes('type') || target.includes('expense')) {
    return [
      mkOpt('t1', 'Type of expense', 'Accommodation'),
      mkOpt('t2', 'Type of expense', 'Food Allowance'),
      mkOpt('t3', 'Type of expense', 'Intercity Travel'),
      mkOpt('t4', 'Type of expense', 'Intracity Travel'),
      mkOpt('t5', 'Type of expense', 'Worshop / Trainings'),
    ];
  }

  if (target.includes('project')) {
    return [
      mkOpt('p1', 'Project / Admin', 'CAP (all direct & indirect CAP expenses)'),
      mkOpt('p2', 'Project / Admin', 'Project Ops (Scholastic, Financial Aid, Ops Lite)'),
      mkOpt('p3', 'Project / Admin', 'COO\'s Office (Office Admin, Finance, Facilities)'),
      mkOpt('p4', 'Project / Admin', 'Fundraising & Partnerships'),
    ];
  }
  if (target.includes('location')) {
    return [
      mkOpt('l1', 'Location', 'BLR'),
      mkOpt('l2', 'Location', 'CHN'),
      mkOpt('l3', 'Location', 'COK'),
      mkOpt('l4', 'Location', 'DEL'),
      mkOpt('l5', 'Location', 'HYD'),
      mkOpt('l6', 'Location', 'KOL'),
      mkOpt('l7', 'Location', 'MUM'),
    ];
  }
  if (target.includes('transport')) {
    return [
      mkOpt('tr1', 'Mode of transport', 'App-based'),
      mkOpt('tr2', 'Mode of transport', 'Local'),
      mkOpt('tr3', 'Mode of transport', 'Scooter'),
    ];
  }
  if (target.includes('cci')) {
    const defaultCcis = [
      'Aarons Nest',
      'Ashwasa Bhavan',
      'Auxillium Navajeevana Society',
      'BETHEL MISSION TRUST',
      'BLR Office',
      'Beth Abi',
      'CARMIT Childrens Home',
      'CHILD',
      'Children of Deccan Foundation',
      'DBAI Bosco Illam',
      'DBAI Bosco Illam Boys',
      'Day Spring Centre',
      'Don Bosco Anbu Illam',
      'Don Bosco Girls',
      'Don Bosco Sneha Bhavan',
      'Don Bosco Welfare Centre Society',
      'Home of Faith Charitable Trust',
      'Jeevidham Trust',
      'MS ADHARANE CHARITABLE TRUST CHILDRENS HOME',
      'Makkala Jeevodhaya',
      'Megha Foundation',
      'Pragathi Balabhavan',
      'Preshithalaya Boys Home',
      'RIVER OF LIFE CHARITABLE TRUST',
      'Refuge Foundation',
      'SEVA CHAKKARA SAMAJAM BOYS',
      'SEVA CHAKKARA SAMAJAM GIRLS',
      'Shaun care foundation',
      'Sri Adharsha Foundation',
      'St Annes prem Nivas home for the street',
      'Surabhi Samruddi Girls Home',
      'Udhayavasal Boys Home',
    ];
    return defaultCcis.map((name, idx) => mkOpt(`c${idx + 1}`, 'CCI Name', name));
  }
  return [];
}

function SmartSelectField({
  label,
  fieldName,
  options,
  value,
  placeholder,
  required,
  multiSelect,
  onSelect,
}: {
  label: string;
  fieldName: string;
  options: WebDropdownOption[];
  value: string;
  recentValues?: string[];
  placeholder: string;
  required?: boolean;
  multiSelect?: boolean;
  onSelect: (val: string) => void;
}) {
  const [filter, setFilter] = useState('');

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => `${o.value} ${o.displayLabel || ''}`.toLowerCase().includes(q));
  }, [options, filter]);

  const selectedList = useMemo(() => {
    const clean = value.trim();
    if (!clean) return [];
    if (!multiSelect) return [clean];
    if (options.some((o) => o.value === clean)) return [clean];
    return splitMultiValuesUi(clean);
  }, [value, multiSelect, options]);

  const selectedSet = useMemo(() => new Set(selectedList.map((x) => x.toLowerCase())), [selectedList]);

  function toggleValue(optVal: string) {
    if (!multiSelect) {
      onSelect(optVal);
      setFilter('');
      return;
    }
    const lower = optVal.toLowerCase();
    const exists = selectedList.some((x) => x.toLowerCase() === lower);
    const next = exists ? selectedList.filter((x) => x.toLowerCase() !== lower) : [...selectedList, optVal];
    onSelect(next.join(', '));
  }

  return (
    <div>
      <div className="field">
        <label>
          {label} {required ? '*' : '(Optional)'}{' '}
          {multiSelect ? <span style={{ fontWeight: 500, color: 'var(--muted)' }}>• Select one or more</span> : null}
        </label>
        {multiSelect && selectedList.length > 0 ? (
          <div className="chip-wrap" style={{ marginBottom: 10 }}>
            {selectedList.map((item) => (
              <button
                key={`sel-${item}`}
                type="button"
                className="chip active"
                onClick={() => toggleValue(item)}
                title="Tap to remove"
              >
                {item} ×
              </button>
            ))}
          </div>
        ) : null}
        {options.length >= 6 ? (
          <div style={{ position: 'relative', marginBottom: 8 }}>
            <Search size={15} style={{ position: 'absolute', left: 12, top: 14, color: 'var(--muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 34 }}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={placeholder || `Search ${options.length} ${label.toLowerCase()} options…`}
            />
          </div>
        ) : null}
        <div className="picker-list" role="listbox" aria-label={fieldName} aria-multiselectable={Boolean(multiSelect)}>
          {filtered.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--muted)', padding: '10px 4px' }}>
              No options match "{filter.trim()}".
            </div>
          ) : (
            filtered.map((o) => {
              const selected = selectedSet.has(o.value.toLowerCase());
              return (
                <button
                  key={o.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`picker-option ${selected ? 'active' : ''}`}
                  onClick={() => toggleValue(o.value)}
                >
                  <span>{o.displayLabel || o.value}</span>
                  {multiSelect ? (
                    <span
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: 6,
                        border: `1.5px solid ${selected ? 'var(--green)' : 'var(--border)'}`,
                        background: selected ? 'var(--green)' : '#ffffff',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {selected ? <Check size={13} color="#ffffff" /> : null}
                    </span>
                  ) : selected ? (
                    <Check size={16} color="var(--green)" />
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      </div>

      {value && (!required || multiSelect) ? (
        <div style={{ marginTop: 6 }}>
          <button type="button" className="chip" onClick={() => onSelect('')}>
            {multiSelect ? 'Clear All' : 'Clear Selection'}
          </button>
        </div>
      ) : null}
    </div>
  );
}

type WebSubmitOutcome =
  | {
      kind: 'ONLINE_SUCCESS';
      reimbursementId: string;
      status: string;
      targetRow?: number | null;
      sheetName: string;
      billsCount: number;
      amount: number;
      durationSec: number;
      submittedAt: string;
      emailMessage: string;
    }
  | {
      kind: 'SAVED_OFFLINE';
      clientRequestId: string;
    }
  | {
      kind: 'SUBMISSION_FAILED';
      clientRequestId: string;
      detail: string;
      billsAlreadyUploaded: boolean;
    };

function formatWebEmailStatus(status?: string): string {
  const s = String(status || '').toUpperCase();
  if (s === 'SENT') return 'An email notification was sent.';
  if (s === 'FAILED') return 'Email notification could not be sent. Your local submission is still safe.';
  if (s === 'QUEUED') return 'Email notification will be sent when the system is available.';
  return '';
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
  const [commentPhoto, setCommentPhoto] = useState<UploadFileEntry | null>(null);
  const [submitPhase, setSubmitPhase] = useState<'READY' | 'VALIDATING' | 'SAVING' | 'UPLOADING' | 'SYNCING' | 'OFFLINE' | 'FAILED'>('READY');
  const [isOnline, setIsOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [activeClientReqId, setActiveClientReqId] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<WebSubmitOutcome | null>(null);
  const [infoMsg, setInfoMsg] = useState('');
  const [err, setErr] = useState('');
  const [draftSavedAt, setDraftSavedAt] = useState<string>('');
  const [submitElapsedSec, setSubmitElapsedSec] = useState(0);
  const [uploadDoneCount, setUploadDoneCount] = useState(0);
  const [uploadTotalCount, setUploadTotalCount] = useState(0);
  const [previewLightbox, setPreviewLightbox] = useState<{ src: string; name: string } | null>(null);
  const busy =
    submitPhase === 'VALIDATING' ||
    submitPhase === 'SAVING' ||
    submitPhase === 'UPLOADING' ||
    submitPhase === 'SYNCING';

  useEffect(() => {
    const updateNet = () => {
      const online = typeof navigator === 'undefined' ? true : navigator.onLine;
      setIsOnline(online);
      setSubmitPhase((prev) => (prev === 'READY' || prev === 'OFFLINE' ? (online ? 'READY' : 'OFFLINE') : prev));
    };
    window.addEventListener('online', updateNet);
    window.addEventListener('offline', updateNet);
    return () => {
      window.removeEventListener('online', updateNet);
      window.removeEventListener('offline', updateNet);
    };
  }, []);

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

  // Auto-resolve short project names (e.g. "CAP") to canonical active option ("CAP (...)")
  useEffect(() => {
    const projOpts = byField['Project/Admin'] || [];
    if (!projOpts.length || !projectAdmin) return;
    const resolved = resolveCanonicalSingleValue(projectAdmin, projOpts);
    if (resolved !== projectAdmin) {
      setProjectAdmin(resolved);
    }
  }, [byField, projectAdmin]);

  // Warm up Vercel + Apps Script when user enters Step 10/11 so final Submit is fast
  useEffect(() => {
    if (step >= 10 && isOnline) {
      void webApi.getConfigVersion().catch(() => undefined);
    }
  }, [step, isOnline]);

  // Track live upload/sync duration so users always know progress & ETA
  useEffect(() => {
    if (!busy) {
      setSubmitElapsedSec(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setSubmitElapsedSec(Math.max(1, Math.floor((Date.now() - started) / 1000)));
    }, 500);
    return () => window.clearInterval(timer);
  }, [busy]);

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
    void loadWebDraftFilesIdb().then((savedFiles) => {
      if (!savedFiles) return;
      if (savedFiles.bills.length) setBills(savedFiles.bills);
      if (savedFiles.commentPhoto) setCommentPhoto(savedFiles.commentPhoto);
    });
  }, []);

  useEffect(() => {
    void saveWebDraftFilesIdb(bills, commentPhoto);
  }, [bills, commentPhoto]);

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
        expenseType: z.string().min(1, 'Select Type of Expense (Step 2)'),
        location: z.string().min(1, 'Select Location (Step 3)'),
        expenseDetails: z.string().min(3, 'Enter at least 3 characters in Expense Details (Step 6)'),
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
    if (kind === 'BILL' && bills.length >= maxBills) {
      setErr(`Maximum ${maxBills} bills allowed per expense.`);
      return;
    }
    const maxImgBytes = Math.max(10, maxMb) * 1024 * 1024;
    const maxPdfBytes = Math.max(15, maxMb) * 1024 * 1024;
    const selected: UploadFileEntry[] = [];

    for (const f of Array.from(files)) {
      if (kind === 'BILL' && bills.length + selected.length >= maxBills) {
        setErr(`Maximum ${maxBills} bills allowed per expense.`);
        break;
      }
      const prepared = await prepareUploadFile(f);
      const isPdf = prepared.mimeType === 'application/pdf' || /\.pdf$/i.test(prepared.filename);
      const limitBytes = isPdf ? maxPdfBytes : maxImgBytes;
      if (prepared.size > limitBytes) {
        setErr('File is too large. Maximum allowed size is 10 MB for images and 15 MB for PDFs.');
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
    if (kind === 'COMMENT' && selected[0]) setCommentPhoto(selected[0]);
    else if (selected.length) setBills((prev) => [...prev, ...selected].slice(0, maxBills));
  }

  async function uploadEntry(
    entry: UploadFileEntry,
    recordId: string,
    billNumber?: number
  ): Promise<{ driveFileId: string; driveUrl: string }> {
    const update = (patch: Partial<UploadFileEntry>) => {
      if (entry.kind === 'COMMENT') setCommentPhoto((p) => (p ? { ...p, ...patch } : null));
      else setBills((prev) => prev.map((x) => (x.id === entry.id ? { ...x, ...patch } : x)));
    };
    update({ stage: 'UPLOADING', progress: 5, error: undefined });
    try {
      const res = await extendedWebApi.uploadDocument(
        {
          filename: entry.filename,
          mimeType: entry.mimeType,
          base64Content: entry.base64Content,
          kind: entry.kind,
          recordId,
          billNumber,
        },
        (pct) => update({ stage: pct >= 95 ? 'VERIFYING' : 'UPLOADING', progress: pct })
      );
      update({
        stage: 'COMPLETE',
        progress: 100,
        driveFileId: res.document.driveFileId,
        driveUrl: res.document.driveUrl,
      });
      return res.document;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed';
      update({ stage: 'FAILED', progress: 0, error: msg });
      throw err;
    }
  }

  function applyLastUsedDefaults() {
    if (savedRecent.expenseType) setExpenseType(savedRecent.expenseType);
    if (savedRecent.location) setLocation(savedRecent.location);
    if (savedRecent.cciName) setCciName(savedRecent.cciName);
    if (savedRecent.modeOfTransport) setModeOfTransport(savedRecent.modeOfTransport);
    if (savedRecent.projectAdmin) setProjectAdmin(savedRecent.projectAdmin);
    setInfoMsg('Filled your last used category, location, CCI, transport, and project defaults.');
  }

  function clearDraft() {
    window.localStorage.removeItem(WEB_DRAFT_KEY);
    void clearWebDraftFilesIdb();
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
    setCommentPhoto(null);
    setStep(1);
    setErr('');
    setOutcome(null);
    setInfoMsg('Draft cleared.');
  }

  function saveWebQueueItem(
    reqId: string,
    payload: Record<string, unknown>,
    syncStatus: string,
    lastError = '',
    snapshot?: { bills?: UploadFileEntry[]; commentPhoto?: UploadFileEntry | null }
  ) {
    try {
      const billsList = snapshot?.bills || bills;
      const commentEntry = snapshot && 'commentPhoto' in snapshot ? snapshot.commentPhoto : commentPhoto;
      const existing = JSON.parse(window.localStorage.getItem(WEB_QUEUE_KEY) || '[]') as Array<Record<string, unknown>>;
      const filtered = existing.filter((x) => x.clientRequestId !== reqId);
      filtered.unshift({
        clientRequestId: reqId,
        payload,
        syncStatus,
        lastError,
        createdAt: new Date().toISOString(),
        bills: billsList.map((b) => ({
          id: b.id,
          kind: b.kind,
          filename: b.filename,
          mimeType: b.mimeType,
          size: b.size,
          base64Content: b.driveFileId && b.driveUrl ? '' : b.base64Content,
          driveFileId: b.driveFileId,
          driveUrl: b.driveUrl,
        })),
        commentPhoto: commentEntry
          ? {
              id: commentEntry.id,
              kind: commentEntry.kind,
              filename: commentEntry.filename,
              mimeType: commentEntry.mimeType,
              size: commentEntry.size,
              base64Content: commentEntry.driveFileId && commentEntry.driveUrl ? '' : commentEntry.base64Content,
              driveFileId: commentEntry.driveFileId,
              driveUrl: commentEntry.driveUrl,
            }
          : null,
      });
      window.localStorage.setItem(WEB_QUEUE_KEY, JSON.stringify(filtered));
    } catch {
      // Ignore quota issue
    }
  }

  function removeWebQueueItem(reqId: string) {
    try {
      const existing = JSON.parse(window.localStorage.getItem(WEB_QUEUE_KEY) || '[]') as Array<Record<string, unknown>>;
      window.localStorage.setItem(WEB_QUEUE_KEY, JSON.stringify(existing.filter((x) => x.clientRequestId !== reqId)));
    } catch {
      // Ignore
    }
  }

  function resetWebForm(preserveOutcome = false) {
    setActiveClientReqId(null);
    setExpenseDate(new Date().toISOString().slice(0, 10));
    setExpenseType('');
    setLocation('');
    setCciName('');
    setModeOfTransport('');
    setProjectAdmin('');
    setBills([]);
    setCommentPhoto(null);
    setExpenseDetails('');
    setEnteredAmount('');
    setComments('');
    setStep(1);
    if (!preserveOutcome) setOutcome(null);
    setInfoMsg('');
    setErr('');
    window.localStorage.removeItem(WEB_DRAFT_KEY);
    void clearWebDraftFilesIdb();
    setSubmitPhase(typeof navigator !== 'undefined' && !navigator.onLine ? 'OFFLINE' : 'READY');
  }

  async function handleSubmit() {
    if (busy) return;
    const submitStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    setErr('');
    setOutcome(null);
    if (user.role === 'VIEWER') {
      setErr('Viewer accounts have read-only access.');
      return;
    }
    setSubmitPhase('VALIDATING');
    const parsed = expenseSchema.safeParse({
      expenseDate,
      expenseType,
      location,
      expenseDetails,
      enteredAmount: Number(enteredAmount),
    });
    if (!parsed.success) {
      setSubmitPhase(isOnline ? 'READY' : 'OFFLINE');
      setErr(parsed.error.issues.map((i) => i.message).join(' • '));
      return;
    }
    if (branding.requireProjectAdmin && !projectAdmin.trim()) {
      setSubmitPhase(isOnline ? 'READY' : 'OFFLINE');
      setErr('Project / Admin selection is required by organization rules (Step 10).');
      return;
    }
    if (branding.requireCciForTravel && /travel|intercity|intracity/i.test(expenseType) && !cciName.trim()) {
      setSubmitPhase(isOnline ? 'READY' : 'OFFLINE');
      setErr('CCI Name is required for travel expenses by organization rules (Step 4).');
      return;
    }
    if (bills.length > maxBills) {
      setSubmitPhase(isOnline ? 'READY' : 'OFFLINE');
      setErr(`Maximum ${maxBills} bills allowed per expense.`);
      return;
    }
    if (bills.some((b) => b.stage === 'UPLOADING') || commentPhoto?.stage === 'UPLOADING') {
      setSubmitPhase(isOnline ? 'READY' : 'OFFLINE');
      setErr('Please wait for your attachment upload to finish before submitting.');
      return;
    }
    if (bills.some((b) => b.stage === 'FAILED') || commentPhoto?.stage === 'FAILED') {
      setSubmitPhase('FAILED');
      setErr('One or more attachments failed to upload. Tap Retry or Remove the failed file before submitting.');
      return;
    }

    const reqId = activeClientReqId || `EXP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    setActiveClientReqId(reqId);
    const payload: Record<string, unknown> = {
      clientRequestId: reqId,
      ...parsed.data,
      cciName,
      modeOfTransport,
      projectAdmin: resolveCanonicalSingleValue(projectAdmin, getOptionsForFieldWeb(byField, 'Project/Admin')),
      comments,
    };

    const onlineNow = typeof navigator === 'undefined' ? true : navigator.onLine;
    setIsOnline(onlineNow);
    setSubmitPhase('SAVING');

    if (!onlineNow) {
      saveWebQueueItem(reqId, payload, 'SAVED_OFFLINE', '');
      window.localStorage.removeItem(WEB_DRAFT_KEY);
      setSubmitPhase('OFFLINE');
      setOutcome({ kind: 'SAVED_OFFLINE', clientRequestId: reqId });
      return;
    }

    saveWebQueueItem(reqId, payload, 'UPLOADING', '');
    let billsUploadedOk = bills.length === 0 || bills.every((b) => Boolean(b.driveFileId && b.driveUrl));
    try {
      setSubmitPhase('UPLOADING');
      const pendingUploadTotal =
        bills.filter((b) => !(b.driveFileId && b.driveUrl)).length +
        (commentPhoto && !(commentPhoto.driveFileId && commentPhoto.driveUrl) ? 1 : 0);
      setUploadDoneCount(0);
      setUploadTotalCount(pendingUploadTotal);
      const trackUpload = async (entry: UploadFileEntry, billNum?: number) => {
        const uploaded = await uploadEntry(entry, reqId, billNum);
        setUploadDoneCount((c) => c + 1);
        return uploaded;
      };
      const uploadTasks: Array<() => Promise<{ kind: 'BILL' | 'COMMENT'; index?: number; doc: { driveFileId: string; driveUrl: string } }>> = [
        ...bills.map((b, idx) => async () => {
          if (b.driveFileId && b.driveUrl) {
            return { kind: 'BILL' as const, index: idx, doc: { driveFileId: b.driveFileId, driveUrl: b.driveUrl } };
          }
          const doc = await trackUpload(b, idx + 1);
          return { kind: 'BILL' as const, index: idx, doc };
        }),
        ...(commentPhoto
          ? [
              async () => {
                if (commentPhoto.driveFileId && commentPhoto.driveUrl) {
                  return {
                    kind: 'COMMENT' as const,
                    doc: { driveFileId: commentPhoto.driveFileId, driveUrl: commentPhoto.driveUrl },
                  };
                }
                const doc = await trackUpload(commentPhoto);
                return { kind: 'COMMENT' as const, doc };
              },
            ]
          : []),
      ];
      const taskResults = await runWithConcurrency(uploadTasks, 2);
      const uploadedBills = taskResults
        .filter((r): r is { kind: 'BILL'; index: number; doc: { driveFileId: string; driveUrl: string } } => r.kind === 'BILL')
        .sort((a, b) => a.index - b.index)
        .map((r) => r.doc);
      const uploadedComment = taskResults.find((r) => r.kind === 'COMMENT')?.doc || null;
      billsUploadedOk = true;
      const syncedBillsSnapshot = bills.map((b, idx) =>
        uploadedBills[idx]
          ? { ...b, stage: 'COMPLETE' as const, progress: 100, driveFileId: uploadedBills[idx].driveFileId, driveUrl: uploadedBills[idx].driveUrl }
          : b
      );
      const syncedCommentSnapshot = commentPhoto && uploadedComment
        ? { ...commentPhoto, stage: 'COMPLETE' as const, progress: 100, driveFileId: uploadedComment.driveFileId, driveUrl: uploadedComment.driveUrl }
        : commentPhoto;
      if (uploadedBills.length) {
        payload.driveFileId = uploadedBills.map((d) => d.driveFileId).join('\n');
        payload.driveUrl = uploadedBills.map((d) => d.driveUrl).join('\n');
      }
      if (uploadedComment) {
        payload.commentFileId = uploadedComment.driveFileId;
        payload.commentUrl = uploadedComment.driveUrl;
      }

      saveWebQueueItem(reqId, payload, 'PROCESSING', '', {
        bills: syncedBillsSnapshot,
        commentPhoto: syncedCommentSnapshot,
      });
      setSubmitPhase('SYNCING');
      const res = await webApi.createRecord(payload);
      const endMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const durationSec = Math.max(0.1, (endMs - submitStartMs) / 1000);
      const submittedAt = new Date().toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });

      removeWebQueueItem(reqId);
      window.localStorage.removeItem(WEB_DRAFT_KEY);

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

      resetWebForm(true);
      setSubmitPhase('READY');
      showSuccessPopup({
        title: 'Expense Submitted & Synced',
        message: `${res.record.reimbursementId} recorded in ${user.sheetName || user.name}${res.record.targetRow ? ` (Row ${res.record.targetRow})` : ''}.`,
        linkUrl: res.record.sheetUrl || undefined,
        linkLabel: 'Open Sheet Row',
      });
      setOutcome({
        kind: 'ONLINE_SUCCESS',
        reimbursementId: res.record.reimbursementId,
        status: res.record.status || 'SYNCED',
        targetRow: res.record.targetRow,
        sheetName: user.sheetName || user.name,
        billsCount: bills.length,
        amount: Number(parsed.data.enteredAmount || 0),
        durationSec,
        submittedAt,
        emailMessage: formatWebEmailStatus(res.emailNotificationStatus),
      });
    } catch (submitErr) {
      const rawDetail = submitErr instanceof Error ? submitErr.message : 'Workspace sync could not finish.';
      if (/signal is aborted|aborted without reason|timeout|longer than expected|network|connection|502|503|504/i.test(rawDetail)) {
        try {
          await new Promise((r) => setTimeout(r, 900));
          const check = await webApi.listRecords({ query: reqId, page: 1, pageSize: 5, refresh: true });
          const matched = (check.items || []).find(
            (r) =>
              r.clientRequestId === reqId &&
              ['SYNCED', 'SYNCED_NOTIFICATION_FAILED', 'NEEDS_JUSTIFICATION'].includes(String(r.status || '').toUpperCase())
          );
          if (matched) {
            removeWebQueueItem(reqId);
            window.localStorage.removeItem(WEB_DRAFT_KEY);
            resetWebForm(true);
            setSubmitPhase('READY');
            setOutcome({
              kind: 'ONLINE_SUCCESS',
              reimbursementId: matched.reimbursementId,
              status: matched.status || 'SYNCED',
              targetRow: matched.targetRow,
              sheetName: user.sheetName || user.name,
              billsCount: bills.length,
              amount: Number(enteredAmount || 0),
              durationSec: Math.max(0.1, ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - submitStartMs) / 1000),
              submittedAt: new Date().toLocaleString('en-IN', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: true,
              }),
              emailMessage: formatWebEmailStatus(
                (matched as { emailNotificationStatus?: 'SENT' | 'FAILED' | 'SKIPPED' | 'QUEUED' }).emailNotificationStatus
              ),
            });
            return;
          }
        } catch {
          // Proceed to failure outcome card cleanly
        }
      }
      const humanizeWebSyncError = (msg: string): string => {
        const s = String(msg || '').trim();
        if (!s || /signal is aborted|aborted without reason|timeout|longer than|504|502|503/i.test(s)) {
          return 'Google Sheet took too long to reply. Your bills are safe — tap Retry Now.';
        }
        if (/Upstream workspace sync error(?:\s*\([^)]+\))?\.?$/i.test(s)) {
          return 'Google Sheet could not save this row right now (often caused by missing Sheet tab / Drive folder after a Sheet switch, or a blocking summary row). Tap Retry Now or ask Admin to check Users & System Health.';
        }
        if (/SAFE_WRITE_BLOCKED|summary|protected row/i.test(s)) {
          return 'A Summary/Total or protected row is blocking new entries in your Google Sheet tab. Ask Admin to inspect the tab.';
        }
        if (/DriveFolderId|SNP-DRIVE-|folder/i.test(s)) {
          return 'Your Google Drive bills folder is missing or inaccessible. Ask Admin to check Users -> Drive Folder.';
        }
        if (/SheetName|does not exist/i.test(s)) {
          return 'Your Google Sheet tab is missing. Ask Admin to run Repair All Sheets.';
        }
        return s;
      };
      const detail = humanizeWebSyncError(rawDetail);
      const latestBills = bills.map((b, idx) =>
        payload.driveFileId && !b.driveFileId
          ? {
              ...b,
              driveFileId: String(payload.driveFileId).split('\n')[idx] || b.driveFileId,
              driveUrl: String(payload.driveUrl || '').split('\n')[idx] || b.driveUrl,
            }
          : b
      );
      const latestComment =
        commentPhoto && payload.commentFileId && !commentPhoto.driveFileId
          ? {
              ...commentPhoto,
              driveFileId: String(payload.commentFileId),
              driveUrl: String(payload.commentUrl || ''),
            }
          : commentPhoto;
      saveWebQueueItem(reqId, payload, 'FAILED', detail, { bills: latestBills, commentPhoto: latestComment });
      setSubmitPhase('FAILED');
      setOutcome({
        kind: 'SUBMISSION_FAILED',
        clientRequestId: reqId,
        detail,
        billsAlreadyUploaded: bills.length > 0 && billsUploadedOk,
      });
    }
  }

  const stages: Array<{ id: number; label: string; title: string; icon: ReactNode; done: boolean }> = [
    { id: 1, label: '1 Date', title: 'Date of Expense', icon: <Calendar size={13} />, done: Boolean(expenseDate) },
    { id: 2, label: '2 Type', title: 'Type of Expense', icon: <Tag size={13} />, done: Boolean(expenseType) },
    { id: 3, label: '3 Location', title: 'Location', icon: <MapPin size={13} />, done: Boolean(location) },
    { id: 4, label: '4 CCI', title: 'CCI Name', icon: <Building2 size={13} />, done: Boolean(cciName) },
    { id: 5, label: '5 Transport', title: 'Mode of Transport', icon: <Car size={13} />, done: Boolean(modeOfTransport) },
    { id: 6, label: '6 Details', title: 'Expense Details', icon: <FileText size={13} />, done: expenseDetails.trim().length >= 3 },
    { id: 7, label: `7 Bills (Max ${maxBills})`, title: `Attach Bills (Max ${maxBills} Files)`, icon: <Receipt size={13} />, done: bills.length > 0 },
    { id: 8, label: '8 Amount', title: 'Amount (INR)', icon: <IndianRupee size={13} />, done: Number(enteredAmount) > 0 },
    { id: 9, label: '9 Comments', title: 'Comments (Optional)', icon: <MessageSquarePlus size={13} />, done: Boolean(comments.trim() || commentPhoto) },
    { id: 10, label: '10 Project/Admin', title: 'Project / Admin', icon: <Briefcase size={13} />, done: Boolean(projectAdmin) },
    { id: 11, label: '11 Review & Submit', title: 'Review Expense & Submit', icon: <Eye size={13} />, done: false },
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
          Step {step} of 11 • {activeStage.title}
        </span>
      </h3>

      {step === 1 ? (
        <div className="field">
          <label>Date of Expense *</label>
          <GlassDatePicker
            mode="inline"
            value={expenseDate}
            allowFutureDates={Boolean(branding.allowFutureDates)}
            onChange={(iso) => setExpenseDate(iso)}
            ariaLabel="Date of Expense"
          />
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>
            {branding.allowFutureDates ? 'Future dates are allowed by organization policy.' : 'Defaults to today. Future dates are restricted unless allowed by Admin.'}
          </div>
        </div>
      ) : null}

      {step === 2 ? (
        <SmartSelectField
          label="Type of expense"
          fieldName="Type of expense"
          options={getOptionsForFieldWeb(byField, 'Type of expense')}
          value={expenseType}
          placeholder="Search Expense Type…"
          required
          onSelect={setExpenseType}
        />
      ) : null}

      {step === 3 ? (
        <SmartSelectField
          label="Location"
          fieldName="Location"
          options={getOptionsForFieldWeb(byField, 'Location')}
          value={location}
          placeholder="Search Location…"
          required
          onSelect={setLocation}
        />
      ) : null}

      {step === 4 ? (
        <SmartSelectField
          label="CCI Name"
          fieldName="CCI Name"
          options={getOptionsForFieldWeb(byField, 'CCI Name')}
          value={cciName}
          placeholder="Search CCI / Home (Optional)…"
          required={Boolean(branding.requireCciForTravel)}
          onSelect={setCciName}
        />
      ) : null}

      {step === 5 ? (
        <SmartSelectField
          label="Mode of transport"
          fieldName="Mode of transport"
          options={getOptionsForFieldWeb(byField, 'Mode of transport')}
          value={modeOfTransport}
          placeholder="Search Mode of Transport (Optional)…"
          onSelect={setModeOfTransport}
        />
      ) : null}

      {step === 6 ? (
        <div className="field">
          <label>Expense Details *</label>
          <textarea
            className="textarea"
            placeholder="Example: Cab from office to CCI"
            value={expenseDetails}
            onChange={(e) => setExpenseDetails(e.target.value)}
          />
        </div>
      ) : null}

      {step === 7 ? (
        <div>
          <div className="field">
            <label>Bills ({bills.length}/{maxBills} max • JPG, PNG, WebP, PDF)</label>
            <label className={`btn btn-secondary ${bills.length >= maxBills ? 'opacity-50 pointer-events-none' : ''}`}>
              <FileUp size={16} /> Add Bill ({bills.length}/{maxBills})
              <input
                type="file"
                multiple
                disabled={bills.length >= maxBills}
                accept=".jpg,.jpeg,.png,.webp,.pdf"
                style={{ display: 'none' }}
                onChange={(e) => void handleFileSelect(e.target.files, 'BILL')}
              />
            </label>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>
              Max {maxBills} files • Images up to 10 MB, PDFs up to 15 MB.
            </div>
            {bills.length > 0 ? (
              <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {bills.map((b, idx) => (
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
                          Bill {idx + 1}: {b.filename}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                          {(b.mimeType === 'application/pdf' ? 'PDF' : b.mimeType.replace('image/', '').toUpperCase())} • {Math.max(1, Math.round(b.size / 1024))} KB • {b.stage}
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
        </div>
      ) : null}

      {step === 8 ? (
        <div className="field">
          <label>Amount (INR {sym}) *</label>
          <input
            type="number"
            min="1"
            step="0.01"
            placeholder="0.00"
            className="input"
            value={enteredAmount}
            onChange={(e) => setEnteredAmount(e.target.value)}
          />
        </div>
      ) : null}

      {step === 9 ? (
        <div>
          <div className="field">
            <label>Comments (Optional)</label>
            <textarea
              className="textarea"
              placeholder="Write any explanation or note (saved directly to Google Sheet Comments column)"
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              style={{ marginBottom: 12 }}
            />
            <label className="btn btn-secondary">
              <Camera size={16} /> Attach Comment Photo (Optional)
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

      {step === 10 ? (
        <SmartSelectField
          label="Project / Admin"
          fieldName="Project/Admin"
          options={getOptionsForFieldWeb(byField, 'Project/Admin')}
          value={projectAdmin}
          placeholder="Select Project / Admin…"
          required={Boolean(branding.requireProjectAdmin)}
          onSelect={setProjectAdmin}
        />
      ) : null}

      {step === 11 ? (
        <div style={{ display: 'grid', gap: 10 }}>
          <div className={isOnline ? 'badge badge-ok' : 'badge badge-warn'} style={{ padding: '8px 12px', borderRadius: 10, width: 'fit-content' }}>
            {isOnline ? <CheckCircle2 size={14} /> : <Clock size={14} />}
            {isOnline ? 'Online • Ready to submit to Google Workspace' : 'Offline • Will save on this device until connected'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
            <div style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 12, background: 'var(--warm)' }}>
              <div style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--secondary)', marginBottom: 4 }}>EXPENSE</div>
              <div style={{ fontSize: 13.5, lineHeight: 1.7 }}>
                <div>Date: <strong>{expenseDate}</strong></div>
                <div>Category: <strong>{expenseType || '—'}</strong> • {location || '—'}</div>
                {cciName ? <div>CCI: <strong>{cciName}</strong></div> : null}
                {modeOfTransport ? <div>Transport: <strong>{modeOfTransport}</strong></div> : null}
                {projectAdmin ? <div>Project: <strong>{projectAdmin}</strong></div> : null}
                <div>Details: <strong>{expenseDetails || '—'}</strong></div>
                <div style={{ color: 'var(--green)', fontWeight: 800, fontSize: 15 }}>Amount: {sym}{Number(enteredAmount || 0).toFixed(2)}</div>
              </div>
            </div>
            <div style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 12, background: 'var(--warm)' }}>
              <div style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--secondary)', marginBottom: 6 }}>ATTACHMENTS & COMMENTS</div>
              <div style={{ fontSize: 13.5, lineHeight: 1.7 }}>
                <div style={{ color: 'var(--secondary)' }}>Bills: <strong>{bills.length} file(s)</strong></div>
                {bills.length ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '8px 0 10px' }}>
                    {bills.map((f) => {
                      const imgSrc =
                        isImageEntry(f.mimeType, f.filename) && f.base64Content
                          ? `data:${f.mimeType || 'image/jpeg'};base64,${f.base64Content}`
                          : '';
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => imgSrc && setPreviewLightbox({ src: imgSrc, name: f.filename })}
                          title={f.filename}
                          style={{ width: 72, height: 72, padding: 0, borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)', background: '#fff', cursor: imgSrc ? 'pointer' : 'default' }}
                        >
                          {imgSrc ? (
                            <img src={imgSrc} alt={f.filename} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                          ) : (
                            <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, color: 'var(--secondary)', padding: 4, textAlign: 'center' }}>
                              <FileText size={18} />
                              <span style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', width: '100%' }}>{f.filename}</span>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                <div style={{ marginTop: 6 }}>Comments: <strong>{comments || 'None'}</strong></div>
                {commentPhoto ? (
                  <div style={{ margin: '8px 0 4px' }}>
                    <div>Note Photo: <strong>{commentPhoto.filename}</strong></div>
                    {isImageEntry(commentPhoto.mimeType, commentPhoto.filename) && commentPhoto.base64Content ? (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewLightbox({
                            src: `data:${commentPhoto.mimeType || 'image/jpeg'};base64,${commentPhoto.base64Content}`,
                            name: commentPhoto.filename,
                          })
                        }
                        style={{ padding: 0, borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)', background: '#fff', marginTop: 4, cursor: 'pointer', display: 'inline-block' }}
                      >
                        <img
                          src={`data:${commentPhoto.mimeType || 'image/jpeg'};base64,${commentPhoto.base64Content}`}
                          alt={commentPhoto.filename}
                          style={{ width: 72, height: 72, objectFit: 'cover', display: 'block' }}
                        />
                      </button>
                    ) : (
                      <div className="thumb-card" style={{ marginTop: 4, width: 72, height: 72, alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, color: 'var(--secondary)' }}>
                        <FileText size={18} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>{commentPhoto.filename}</span>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {err ? (
        <div className="badge badge-err" style={{ marginTop: 12, padding: '8px 12px', borderRadius: 10 }}>
          <AlertCircle size={14} /> {err}
        </div>
      ) : null}
      {infoMsg ? (
        <div className="badge badge-ok" style={{ marginTop: 12, padding: '8px 12px', borderRadius: 10 }}>
          <CheckCircle2 size={14} /> {infoMsg}
        </div>
      ) : null}

      {outcome?.kind === 'ONLINE_SUCCESS' ? (
        <div
          className="card"
          style={{
            marginTop: 14,
            borderColor: outcome.billsCount > 0 ? '#86EFAC' : '#FDE047',
            background: outcome.billsCount > 0 ? '#ECFDF5' : '#FEF9C3',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontWeight: 800,
              color: '#142847',
              fontSize: 16,
            }}
          >
            {outcome.billsCount > 0 ? (
              <>
                <CheckCircle2 size={20} /> Expense submitted successfully
              </>
            ) : (
              <>
                <AlertCircle size={20} /> Expense recorded — no receipts attached
              </>
            )}
          </div>
          <div style={{ fontSize: 13, lineHeight: 1.75, marginTop: 8 }}>
            <div>Expense ID: <strong>{outcome.reimbursementId}</strong></div>
            <div>Amount: <strong>{sym}{outcome.amount.toFixed(2)}</strong></div>
            <div>
              Bills:{' '}
              <strong style={{ color: outcome.billsCount > 0 ? undefined : '#B45309' }}>
                {outcome.billsCount} uploaded{outcome.billsCount === 0 ? ' (attach receipts if required by Finance)' : ''}
              </strong>
            </div>
            <div>Saved to: <strong>{outcome.sheetName} reimbursement sheet</strong>{outcome.targetRow ? ` (Row ${outcome.targetRow})` : ''}</div>
            <div>Submitted: <strong>{outcome.submittedAt}</strong></div>
            <div>Time taken: <strong>{outcome.durationSec.toFixed(1)} seconds</strong></div>
            <div>Status: <strong>{outcome.status === 'SYNCED' ? 'Submitted' : outcome.status}</strong></div>
            {outcome.emailMessage ? <div style={{ color: 'var(--secondary)' }}>{outcome.emailMessage}</div> : null}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" onClick={() => { resetWebForm(); onSubmitted(); }}>
              View Expense
            </button>
            <button type="button" className="btn btn-primary" onClick={() => resetWebForm()}>
              Submit Another Expense
            </button>
          </div>
        </div>
      ) : null}

      {outcome?.kind === 'SAVED_OFFLINE' ? (
        <div className="card" style={{ marginTop: 14, borderColor: '#FDE68A', background: '#FFFBEB' }}>
          <div style={{ fontWeight: 800, color: '#92400E', fontSize: 15 }}>Saved Offline</div>
          <p style={{ margin: '6px 0', fontSize: 13.5, lineHeight: 1.6 }}>
            Your expense is safely saved on this device. It has not been submitted to the finance system yet.
            SnapNPay will submit it automatically when your internet connection is available.
          </p>
          <div style={{ fontSize: 12.5, color: '#92400E', fontWeight: 700 }}>Status: Waiting for connection</div>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>Draft ID: {outcome.clientRequestId}</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" onClick={() => { resetWebForm(); onSubmitted(); }}>
              View Submission
            </button>
            <button type="button" className="btn btn-primary" onClick={() => resetWebForm()}>
              Keep Working
            </button>
          </div>
        </div>
      ) : null}

      {outcome?.kind === 'SUBMISSION_FAILED' ? (
        <div className="card" style={{ marginTop: 14, borderColor: '#FECACA', background: '#FEF2F2' }}>
          <div style={{ fontWeight: 800, color: '#991B1B', fontSize: 15 }}>
            {outcome.billsAlreadyUploaded ? 'Sheet update pending — bills saved' : 'Submission could not complete'}
          </div>
          <div style={{ fontSize: 13.5, lineHeight: 1.65, marginTop: 6 }}>
            <div>
              <strong>What happened:</strong>{' '}
              {outcome.billsAlreadyUploaded
                ? `Your bills were uploaded, but the expense could not yet be added to the reimbursement sheet${outcome.detail ? `: ${outcome.detail}` : '.'}`
                : `SnapNPay could not finish submitting your expense (${outcome.detail}).`}
            </div>
            <div><strong>Impact:</strong> Your expense and uploaded bill references are safely preserved. Retry will not create duplicates.</div>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>
            Error code: SNP-SUBMIT-001 • Ref: {outcome.clientRequestId}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleSubmit()}>
              Retry Now
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => { resetWebForm(); onSubmitted(); }}>
              Keep Saved
            </button>
          </div>
        </div>
      ) : null}

      {busy ? (() => {
        const allFiles = [...bills, ...(commentPhoto ? [commentPhoto] : [])];
        const avgFilePct = allFiles.length
          ? Math.round(
              allFiles.reduce((acc, f) => acc + (f.driveFileId ? 100 : f.progress || 0), 0) /
                allFiles.length
            )
          : 100;
        const anyVerifying = allFiles.some((f) => f.stage === 'VERIFYING');
        const realPct =
          submitPhase === 'VALIDATING'
            ? 12
            : submitPhase === 'SAVING'
              ? 22
              : submitPhase === 'UPLOADING'
                ? Math.max(24, Math.min(82, 24 + Math.round(avgFilePct * 0.58)))
                : 92;
        const stageSub =
          submitPhase === 'UPLOADING'
            ? anyVerifying
              ? 'Verifying Google Drive...'
              : `Uploading receipts (${uploadDoneCount} of ${Math.max(1, uploadTotalCount)})...`
            : submitPhase === 'SYNCING'
              ? 'Syncing Google Workspace...'
              : 'Validating expense details...';
        return (
          <div className="card" style={{ marginTop: 12, background: 'var(--warm)', borderColor: 'var(--border)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, fontWeight: 800, color: 'var(--deep-green)', marginBottom: 6 }}>
              <span>{stageSub}</span>
              <span>{submitElapsedSec}s elapsed</span>
            </div>
            <LoadingProgress
              compact
              progress={realPct}
              label=""
              subtitle={stageSub}
            />
            <div style={{ fontSize: 12, color: 'var(--secondary)', marginTop: 6, lineHeight: 1.6 }}>
              <div>✓ Step 1/4 Expense details validated</div>
              <div>{submitPhase === 'SYNCING' ? '✓' : submitPhase === 'UPLOADING' ? '•' : '•'} Step 2/4 Uploading bills ({uploadDoneCount}/{Math.max(0, uploadTotalCount)})</div>
              <div>{submitPhase === 'SYNCING' ? '•' : '•'} Step 3/4 Saving expense to Google Sheet</div>
              <div>• Step 4/4 Verifying workspace</div>
            </div>
          </div>
        );
      })() : null}

      {previewLightbox ? (
        <div
          onClick={() => setPreviewLightbox(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 120,
            background: 'rgba(15, 23, 42, 0.78)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <img
            src={previewLightbox.src}
            alt={previewLightbox.name}
            style={{ maxWidth: '92vw', maxHeight: '78vh', borderRadius: 12, boxShadow: '0 20px 50px rgba(0,0,0,0.45)' }}
          />
          <div style={{ color: '#fff', fontSize: 13, marginTop: 10, fontWeight: 700 }}>
            {previewLightbox.name} (Tap anywhere to close)
          </div>
        </div>
      ) : null}

      {!outcome ? (
        <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
          {step > 1 ? (
            <button type="button" className="btn btn-secondary" onClick={() => setStep(step - 1)} disabled={busy}>
              Back
            </button>
          ) : null}
          {step < 11 ? (
            <button type="button" className="btn btn-primary" onClick={() => setStep(step + 1)}>
              Next Step
            </button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleSubmit()}>
              <CheckCircle2 size={16} />{' '}
              {submitPhase === 'VALIDATING'
                ? 'Checking...'
                : submitPhase === 'SAVING'
                  ? 'Saving...'
                  : submitPhase === 'UPLOADING'
                    ? 'Uploading...'
                    : submitPhase === 'SYNCING'
                      ? 'Submitting...'
                      : submitPhase === 'FAILED'
                        ? 'Retry Submission'
                        : isOnline
                          ? 'Submit'
                          : 'Save Offline'}
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function SubmissionsView({ user, lists = [] }: { user?: WebUserFull; lists?: WebDropdownOption[] } = {}) {
  const cached = readWebCache<WebExpenseRecordFull[]>('my_submissions');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [items, setItems] = useState<WebExpenseRecordFull[]>(cached || []);
  const [localQueue, setLocalQueue] = useState<Array<Record<string, unknown>>>(() => {
    try {
      return JSON.parse(window.localStorage.getItem(WEB_QUEUE_KEY) || '[]') as Array<Record<string, unknown>>;
    } catch {
      return [];
    }
  });
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [autoSyncQueue, setAutoSyncQueue] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(WEB_AUTOSYNC_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [previewLocalImg, setPreviewLocalImg] = useState<{ src: string; name: string } | null>(null);
  const [justifyingId, setJustifyingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editType, setEditType] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editCci, setEditCci] = useState('');
  const [editTransport, setEditTransport] = useState('');
  const [editProject, setEditProject] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editDetails, setEditDetails] = useState('');
  const [editComments, setEditComments] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editElapsedSec, setEditElapsedSec] = useState(0);
  const [busyAdminId, setBusyAdminId] = useState<string | null>(null);

  useEffect(() => {
    if (!editSaving) {
      setEditElapsedSec(0);
      return;
    }
    const started = Date.now();
    setEditElapsedSec(1);
    const iv = window.setInterval(() => {
      setEditElapsedSec(Math.max(1, Math.round((Date.now() - started) / 1000)));
    }, 1000);
    return () => window.clearInterval(iv);
  }, [editSaving]);
  const [actionMsg, setActionMsg] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(!cached);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedLabel, setLastSyncedLabel] = useState<string>('');
  const [err, setErr] = useState('');
  const roleUpper = String(user?.role || '').toUpperCase();
  const canAdminReview = roleUpper === 'ADMIN' || roleUpper === 'FINANCE' || roleUpper === 'MANAGER';
  const canAdminDelete = roleUpper === 'ADMIN' || roleUpper === 'FINANCE';
  const editLists = useMemo(() => {
    const map: Record<string, WebDropdownOption[]> = {};
    (lists || [])
      .filter((x) => x.active)
      .forEach((o) => {
        if (!map[o.field]) map[o.field] = [];
        map[o.field].push(o);
      });
    return {
      expenseTypes: getOptionsForFieldWeb(map, 'Type of expense').map((o) => o.value),
      locations: getOptionsForFieldWeb(map, 'Location').map((o) => o.value),
      cciNames: getOptionsForFieldWeb(map, 'CCI Name').map((o) => o.value),
      transportModes: getOptionsForFieldWeb(map, 'Mode of transport').map((o) => o.value),
      projects: getOptionsForFieldWeb(map, 'Project/Admin').map((o) => o.value),
    };
  }, [lists]);

  function reloadLocalQueue() {
    try {
      setLocalQueue(JSON.parse(window.localStorage.getItem(WEB_QUEUE_KEY) || '[]') as Array<Record<string, unknown>>);
    } catch {
      setLocalQueue([]);
    }
  }

  function removeLocalWebItem(reqId: string) {
    try {
      const cur = JSON.parse(window.localStorage.getItem(WEB_QUEUE_KEY) || '[]') as Array<Record<string, unknown>>;
      const next = cur.filter((x) => String(x.clientRequestId || '') !== reqId);
      window.localStorage.setItem(WEB_QUEUE_KEY, JSON.stringify(next));
      setLocalQueue(next);
    } catch {
      // Ignore
    }
  }

  function reconcileLocalWebQueue(serverRows: WebExpenseRecordFull[]) {
    if (!serverRows.length) return;
    try {
      const cur = JSON.parse(window.localStorage.getItem(WEB_QUEUE_KEY) || '[]') as Array<Record<string, unknown>>;
      if (!cur.length) return;
      const syncedSet = serverRows.filter((r) => String(r.status || '').toUpperCase() !== 'FAILED_RETRYABLE');
      const next = cur.filter((qItem) => {
        const reqId = String(qItem.clientRequestId || '').trim();
        const p = (qItem.payload as Record<string, unknown>) || {};
        const pDate = String(p.expenseDate || '').trim();
        const pType = String(p.expenseType || '').trim().toLowerCase();
        const pLoc = String(p.location || '').trim().toLowerCase();
        const pAmt = Math.round(Number(p.enteredAmount || 0) * 100);
        const alreadySynced = syncedSet.some((srv) => {
          if (reqId && srv.clientRequestId === reqId) return true;
          return (
            srv.expenseDate === pDate &&
            Math.round(Number(srv.enteredAmount || 0) * 100) === pAmt &&
            String(srv.expenseType || '').trim().toLowerCase() === pType &&
            String(srv.location || '').trim().toLowerCase() === pLoc
          );
        });
        return !alreadySynced;
      });
      if (next.length !== cur.length) {
        window.localStorage.setItem(WEB_QUEUE_KEY, JSON.stringify(next));
        setLocalQueue(next);
      }
    } catch {
      // Ignore
    }
  }

  async function retryLocalWebItem(qItem: Record<string, unknown>) {
    const reqId = String(qItem.clientRequestId || '');
    if (!reqId || retryingId) return;
    setRetryingId(reqId);
    setErr('');
    try {
      const basePayload: Record<string, unknown> = {
        ...((qItem.payload as Record<string, unknown>) || {}),
        clientRequestId: reqId,
      };
      const qBills = Array.isArray(qItem.bills) ? (qItem.bills as Array<Record<string, unknown>>) : [];
      const qGpay = (qItem.gpay as Record<string, unknown> | null) || null;
      const qComment = (qItem.commentPhoto as Record<string, unknown> | null) || null;
      const uploadQueuedDoc = async (doc: Record<string, unknown>, kind: 'BILL' | 'GPAY' | 'COMMENT') => {
        if (doc.driveFileId && doc.driveUrl) {
          return { driveFileId: String(doc.driveFileId), driveUrl: String(doc.driveUrl) };
        }
        const res = await extendedWebApi.uploadDocument({
          filename: String(doc.filename || 'attachment.jpg'),
          mimeType: String(doc.mimeType || 'image/jpeg'),
          base64Content: String(doc.base64Content || ''),
          kind,
        });
        return res.document;
      };
      const [upBills, upGpay, upComment] = await Promise.all([
        qBills.length && !basePayload.driveUrl
          ? Promise.all(qBills.map((b) => uploadQueuedDoc(b, 'BILL')))
          : Promise.resolve(null),
        qGpay && !basePayload.gpayUrl ? uploadQueuedDoc(qGpay, 'GPAY') : Promise.resolve(null),
        qComment && !basePayload.commentUrl ? uploadQueuedDoc(qComment, 'COMMENT') : Promise.resolve(null),
      ]);
      if (upBills?.length) {
        basePayload.driveFileId = upBills.map((x) => x.driveFileId).join('\n');
        basePayload.driveUrl = upBills.map((x) => x.driveUrl).join('\n');
      }
      if (upGpay) {
        basePayload.gpayFileId = upGpay.driveFileId;
        basePayload.gpayUrl = upGpay.driveUrl;
      }
      if (upComment) {
        basePayload.commentFileId = upComment.driveFileId;
        basePayload.commentUrl = upComment.driveUrl;
      }
      await webApi.createRecord(basePayload);
      const nextQ = localQueue.filter((x) => x.clientRequestId !== reqId);
      window.localStorage.setItem(WEB_QUEUE_KEY, JSON.stringify(nextQ));
      reloadLocalQueue();
      await load();
    } catch (e) {
      setErr(e instanceof Error ? `[SNP-SUBMIT-001] ${e.message}` : 'Could not complete sync yet.');
    } finally {
      setRetryingId(null);
    }
  }

  async function syncAllWebQueue() {
    if (syncingAll || !localQueue.length) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setErr('Device appears offline. Queued items will sync automatically once internet returns.');
      return;
    }
    setSyncingAll(true);
    setActionMsg('');
    setErr('');
    let syncedCount = 0;
    try {
      const snapshot = JSON.parse(window.localStorage.getItem(WEB_QUEUE_KEY) || '[]') as Array<Record<string, unknown>>;
      for (const qItem of snapshot) {
        try {
          await retryLocalWebItem(qItem);
          syncedCount++;
        } catch {
          // Continue syncing remaining queue items
        }
      }
      if (syncedCount > 0) {
        setActionMsg(`Synced ${syncedCount} queued expense(s) to Google Sheet.`);
      }
    } finally {
      setSyncingAll(false);
    }
  }

  function toggleWebAutoSync() {
    const next = !autoSyncQueue;
    setAutoSyncQueue(next);
    try {
      window.localStorage.setItem(WEB_AUTOSYNC_KEY, next ? '1' : '0');
    } catch {
      // Ignore storage error
    }
    setActionMsg(next ? 'Auto Sync Queue enabled — queued claims sync automatically when online.' : 'Manual Queue enabled — tap Sync Queue Now when ready.');
    if (next && localQueue.length > 0 && typeof navigator !== 'undefined' && navigator.onLine) {
      void syncAllWebQueue();
    }
  }

  useEffect(() => {
    const onBackOnline = () => {
      if (autoSyncQueue && localQueue.length > 0) {
        void syncAllWebQueue();
      }
    };
    window.addEventListener('online', onBackOnline);
    return () => window.removeEventListener('online', onBackOnline);
  }, [autoSyncQueue, localQueue.length]);

  async function load(manualRefresh = false) {
    reloadLocalQueue();
    if (!items.length && !manualRefresh) setLoading(true);
    setRefreshing(true);
    setErr('');
    try {
      const res = await webApi.listRecords({
        query,
        status: status === 'APPROVED' ? '' : status,
        page: 1,
        pageSize: 50,
        refresh: manualRefresh,
      });
      const rows = (res.items as WebExpenseRecordFull[]).filter(
        (r) =>
          !['DUPLICATE_REMOVED', 'DELETED_IN_SHEET'].includes(String(r.status || '').toUpperCase()) &&
          (status !== 'APPROVED' || String(r.amountCheck || '').toUpperCase() === 'MATCH')
      );
      setItems(rows);
      reconcileLocalWebQueue(rows);
      setLastSyncedLabel(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      if (!query && !status) writeWebCache('my_submissions', rows);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load submissions.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void load(false);
    const onRealtime = () => {
      void load(false);
    };
    window.addEventListener('snapnpay:realtime-sync', onRealtime);
    return () => window.removeEventListener('snapnpay:realtime-sync', onRealtime);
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
          <select
            className="select"
            style={{ flex: '1 1 170px', minWidth: 0, width: '100%', maxWidth: 230 }}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All Statuses</option>
            <option value="APPROVED">APPROVED ✓</option>
            <option value="SYNCED">SYNCED</option>
            <option value="NEEDS_JUSTIFICATION">NEEDS JUSTIFICATION</option>
            <option value="PROCESSING">PROCESSING</option>
            <option value="FAILED_RETRYABLE">FAILED RETRYABLE</option>
          </select>
          <button
            type="button"
            className="live-sync-pill"
            style={{
              cursor: 'pointer',
              background: autoSyncQueue ? '#DCFCE7' : '#FEF3C7',
              borderColor: autoSyncQueue ? '#86EFAC' : '#FCD34D',
              color: autoSyncQueue ? '#166534' : '#92400E',
            }}
            onClick={toggleWebAutoSync}
            title="Toggle automatic or manual queue sync"
          >
            <span className="live-dot-pulse" style={!autoSyncQueue ? { background: '#D97706' } : undefined} />
            {autoSyncQueue ? 'Auto Sync: ON' : 'Manual Queue'}
          </button>
          {localQueue.length > 0 ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={syncingAll}
              onClick={() => void syncAllWebQueue()}
            >
              <RefreshCw size={15} className={syncingAll ? 'snp-spin' : ''} />{' '}
              {syncingAll ? 'Syncing Queue…' : `Sync Queue Now (${localQueue.length})`}
            </button>
          ) : null}
          <button type="button" className="btn btn-secondary" disabled={refreshing} onClick={() => void load(true)}>
            <RefreshCw size={15} className={refreshing ? 'snp-spin' : ''} />{' '}
            {refreshing ? 'Refreshing…' : lastSyncedLabel ? `Refresh • ${lastSyncedLabel}` : 'Refresh'}
          </button>
        </div>
        {actionMsg ? <div className="badge badge-ok" style={{ marginTop: 10 }}>{actionMsg}</div> : null}
        {err ? <div className="badge badge-err" style={{ marginTop: 10 }}>{err}</div> : null}
      </div>

      {localQueue.map((qItem) => {
        const reqId = String(qItem.clientRequestId || '');
        const p = (qItem.payload as Record<string, unknown>) || {};
        const qStatus = String(qItem.syncStatus || 'SAVED_OFFLINE').toUpperCase();
        const qBills = Array.isArray(qItem.bills) ? (qItem.bills as Array<Record<string, unknown>>) : [];
        const qComment = (qItem.commentPhoto as Record<string, unknown> | null) || null;
        const driveUrlsFromPayload = String(p.driveUrl || '').split(/\s+|\n+/).filter((u) => /^https?:\/\//i.test(u));
        const commentUrlFromPayload = String(p.commentUrl || '').trim();
        const allQueuedAttachments: Array<{ label: string; filename: string; mimeType: string; b64?: string; url?: string }> = [
          ...qBills.map((b, idx) => ({
            label: qBills.length > 1 ? `Bill ${idx + 1}` : 'Receipt Bill',
            filename: String(b.filename || `bill_${idx + 1}`),
            mimeType: String(b.mimeType || 'image/jpeg'),
            b64: String(b.base64Content || ''),
            url: String(b.driveUrl || driveUrlsFromPayload[idx] || ''),
          })),
          ...(!qBills.length
            ? driveUrlsFromPayload.map((u, idx) => ({
                label: driveUrlsFromPayload.length > 1 ? `Bill ${idx + 1}` : 'Receipt Bill',
                filename: `Uploaded Bill ${idx + 1}`,
                mimeType: 'application/octet-stream',
                url: u,
              }))
            : []),
          ...(qComment
            ? [{
                label: 'Comment Photo',
                filename: String(qComment.filename || 'comment-photo'),
                mimeType: String(qComment.mimeType || 'image/jpeg'),
                b64: String(qComment.base64Content || ''),
                url: String(qComment.driveUrl || commentUrlFromPayload || ''),
              }]
            : commentUrlFromPayload
              ? [{
                  label: 'Comment Photo',
                  filename: 'Uploaded Comment Photo',
                  mimeType: 'application/octet-stream',
                  url: commentUrlFromPayload,
                }]
              : []),
        ];
        return (
          <div key={reqId} className="card" style={{ borderColor: qStatus === 'FAILED' ? '#FECACA' : '#FDE68A' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <strong style={{ fontSize: 15, color: 'var(--deep-green)' }}>
                  {qStatus === 'FAILED' ? 'Saved on this device' : 'Saved Offline'}
                </strong>
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                  {String(p.expenseDate || '')} • {String(p.expenseType || 'Expense')} • {String(p.location || '')}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>Draft ID: {reqId}</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <strong style={{ fontSize: 16, color: 'var(--green)' }}>₹{Number(p.enteredAmount || 0).toFixed(2)}</strong>
                <span className={qStatus === 'FAILED' ? 'badge badge-err' : 'badge badge-warn'}>
                  {qStatus === 'FAILED' ? 'Retry Needed' : 'Waiting for connection'}
                </span>
              </div>
            </div>
            {allQueuedAttachments.length > 0 ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
                {allQueuedAttachments.map((att, idx) => {
                  const isImg = att.mimeType.startsWith('image/') && Boolean(att.b64);
                  const dataSrc = isImg ? `data:${att.mimeType};base64,${att.b64}` : '';
                  return (
                    <div
                      key={`${reqId}-att-${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: 6,
                        borderRadius: 10,
                        border: '1px solid var(--border)',
                        background: '#FFFDF7',
                      }}
                    >
                      {dataSrc ? (
                        <button
                          type="button"
                          onClick={() => setPreviewLocalImg({ src: dataSrc, name: att.filename })}
                          style={{ padding: 0, border: 'none', background: 'none', cursor: 'pointer', borderRadius: 6, overflow: 'hidden' }}
                        >
                          <img src={dataSrc} alt={att.filename} style={{ width: 44, height: 44, objectFit: 'cover', display: 'block' }} />
                        </button>
                      ) : null}
                      <div style={{ fontSize: 12, lineHeight: 1.3 }}>
                        <div style={{ fontWeight: 700, color: 'var(--deep-green)' }}>{att.label}</div>
                        <div style={{ color: 'var(--muted)', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {att.filename}
                        </div>
                        {att.url ? (
                          <a href={att.url} target="_blank" rel="noreferrer" style={{ color: 'var(--green)', fontWeight: 700, fontSize: 11.5 }}>
                            View Uploaded File ↗
                          </a>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
            {qItem.lastError ? (
              <div className="badge badge-err" style={{ marginTop: 8, whiteSpace: 'normal', lineHeight: 1.45 }}>
                <strong>Why it paused:</strong>{' '}
                {/Upstream workspace sync error(?:\s*\([^)]+\))?\.?$/i.test(String(qItem.lastError))
                  ? 'Google Sheet could not save this row right now (check Users -> Sheet Tab / Drive Folder or blocking summary row). Tap Retry Now.'
                  : String(qItem.lastError)}
              </div>
            ) : null}
            <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={retryingId === reqId || syncingAll}
                onClick={() => void retryLocalWebItem(qItem)}
              >
                {retryingId === reqId ? 'Retrying...' : 'Retry Now'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={retryingId === reqId || syncingAll}
                onClick={() => removeLocalWebItem(reqId)}
              >
                Discard Draft
              </button>
            </div>
          </div>
        );
      })}
      {previewLocalImg ? (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewLocalImg(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.8)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: 20,
          }}
        >
          <div style={{ maxWidth: 680, width: '100%', background: '#fff', borderRadius: 14, padding: 14 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <strong>{previewLocalImg.name}</strong>
              <button type="button" className="btn btn-secondary" onClick={() => setPreviewLocalImg(null)}>Close</button>
            </div>
            <img src={previewLocalImg.src} alt={previewLocalImg.name} style={{ width: '100%', maxHeight: '72vh', objectFit: 'contain', borderRadius: 8 }} />
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="card">Loading expense claims…</div>
      ) : items.length === 0 && !localQueue.length ? (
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
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 16, color: 'var(--green)' }}>₹{r.enteredAmount.toFixed(2)}</strong>
                {String(r.amountCheck || '').toUpperCase() === 'MATCH' ? (
                  <span className="badge badge-ok">Approved ✓</span>
                ) : String(r.amountCheck || '').toUpperCase() === 'MISMATCH' ? (
                  <StatusPill status="MISMATCH" />
                ) : String(r.status || '').toUpperCase() === 'SYNCED' ? (
                  <span className="badge badge-muted">Pending Check</span>
                ) : null}
                <StatusPill status={r.status} />
              </div>
            </div>
            <p style={{ fontSize: 13.5, margin: '8px 0' }}>{r.expenseDetails}</p>
            <DriveAttachmentStrip
              driveUrl={r.driveUrl}
              gpayUrl={r.gpayUrl}
              commentUrl={r.commentUrl}
              comments={r.comments}
            />
            {stripCommentPhotoTag(r.comments) ? (
              <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 6, marginBottom: 6 }}>
                <strong>Comment:</strong> {stripCommentPhotoTag(r.comments)}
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
              {r.commentUrl || extractCommentPhotoUrls(r.comments).length ? (
                <a
                  className="btn btn-secondary"
                  href={r.commentUrl || extractCommentPhotoUrls(r.comments)[0]}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Camera size={15} /> View Comment Photo
                </a>
              ) : null}
              {r.status === 'NEEDS_JUSTIFICATION' ? (
                <button className="btn btn-primary" onClick={() => setJustifyingId(r.reimbursementId)}>
                  Explain Amount Difference
                </button>
              ) : null}
              {String(r.amountCheck || 'PENDING').toUpperCase() !== 'MATCH' ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    if (editingId === r.reimbursementId) {
                      setEditingId(null);
                    } else {
                      setEditingId(r.reimbursementId);
                      setEditDate((r.expenseDate || '').slice(0, 10));
                      setEditType(r.expenseType || '');
                      setEditLocation(r.location || '');
                      setEditCci(r.cciName || '');
                      setEditTransport(r.modeOfTransport || '');
                      setEditProject(r.projectAdmin || '');
                      setEditAmount(String(r.enteredAmount ?? ''));
                      setEditDetails(r.expenseDetails || '');
                      setEditComments(stripCommentPhotoTag(r.comments));
                    }
                  }}
                >
                  Edit &amp; Resubmit
                </button>
              ) : (
                <span className="badge badge-ok" title="Approved expenses are locked">Approved • Edit Locked</span>
              )}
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
              {canAdminReview && r.amountCheck !== 'MATCH' ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ background: '#16A34A', borderColor: '#16A34A' }}
                  disabled={busyAdminId === `approve-${r.reimbursementId}`}
                  onClick={async () => {
                    setBusyAdminId(`approve-${r.reimbursementId}`);
                    setErr('');
                    setActionMsg('');
                    try {
                      await webApi.adminReviewRecord(r.reimbursementId, { decision: 'APPROVE' });
                      setActionMsg(`Approved ${r.reimbursementId} as Matched.`);
                      showSuccessPopup({
                        title: 'Expense Approved (Matched)',
                        message: `${r.reimbursementId} has been marked Matched.`,
                        linkUrl: r.sheetUrl || undefined,
                        linkLabel: 'Open Sheet Row',
                      });
                      await load(true);
                    } catch (e) {
                      setErr(e instanceof Error ? e.message : 'Approve failed.');
                    } finally {
                      setBusyAdminId(null);
                    }
                  }}
                >
                  {busyAdminId === `approve-${r.reimbursementId}` ? 'Approving…' : 'Approve (Match)'}
                </button>
              ) : null}
              {canAdminReview ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ color: '#991B1B', borderColor: '#FECACA' }}
                  disabled={busyAdminId === `mismatch-${r.reimbursementId}`}
                  onClick={async () => {
                    const issue = window.prompt(
                      `Describe the issue for ${r.reimbursementId} (sent to ${r.email} so they can edit & resubmit):`,
                      r.errorMessage || 'Receipt amount or bill attachment mismatch'
                    );
                    if (!issue || !issue.trim()) return;
                    setBusyAdminId(`mismatch-${r.reimbursementId}`);
                    setErr('');
                    setActionMsg('');
                    try {
                      await webApi.adminReviewRecord(r.reimbursementId, { decision: 'MISMATCH', issueNote: issue.trim() });
                      setActionMsg(`Flagged ${r.reimbursementId} as Mismatch & notified ${r.email}.`);
                      showSuccessPopup({
                        title: 'Issue Flagged & Employee Notified',
                        message: `${r.reimbursementId} flagged as Mismatch and emailed to ${r.email}.`,
                      });
                      showSuccessPopup({
                        title: 'Issue Flagged & Notified',
                        message: `Flagged ${r.reimbursementId} as Mismatch & sent email alert to ${r.email}.`,
                      });
                      await load(true);
                    } catch (e) {
                      setErr(e instanceof Error ? e.message : 'Mismatch flag failed.');
                    } finally {
                      setBusyAdminId(null);
                    }
                  }}
                >
                  Flag Issue
                </button>
              ) : null}
              {canAdminDelete ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ color: '#991B1B', borderColor: '#FECACA' }}
                  disabled={busyAdminId === `delete-${r.reimbursementId}`}
                  onClick={async () => {
                    const confirmed = window.confirm(
                      `Permanently delete ${r.reimbursementId} from ${r.sheetName || 'its Google Sheet'} and trash only its linked bills, payment proof, and comment photo in Google Drive? The audit log is retained.`
                    );
                    if (!confirmed) return;
                    setBusyAdminId(`delete-${r.reimbursementId}`);
                    setErr('');
                    setActionMsg('');
                    try {
                      const res = await webApi.deleteRecord(r.reimbursementId);
                      if (!res.deleted) throw new Error('The server did not confirm deletion.');
                      setActionMsg(`Deleted ${r.reimbursementId} from Google Sheet and trashed linked Drive files.`);
                      showSuccessPopup({
                        title: 'Expense Deleted',
                        message: `${r.reimbursementId} was removed from Google Sheet and Drive.`,
                      });
                      await load(true);
                    } catch (e) {
                      setErr(e instanceof Error ? e.message : 'Delete failed.');
                    } finally {
                      setBusyAdminId(null);
                    }
                  }}
                >
                  {busyAdminId === `delete-${r.reimbursementId}` ? 'Deleting…' : 'Delete (Sheet & Drive)'}
                </button>
              ) : null}
            </div>
            {editingId === r.reimbursementId && String(r.amountCheck || 'PENDING').toUpperCase() !== 'MATCH' ? (
              <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)', display: 'grid', gap: 10 }}>
                <div style={{ fontWeight: 700, fontSize: 13 }}>Edit &amp; Resubmit Expense (Full Details)</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
                  <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 600 }}>
                    Date
                    <GlassDatePicker
                      mode="modal"
                      value={editDate}
                      allowFutureDates={false}
                      onChange={(iso) => setEditDate(iso)}
                      ariaLabel="Edit expense date"
                    />
                  </label>
                  <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 600 }}>
                    Type of Expense
                    {editLists.expenseTypes.length ? (
                      <select className="select" value={editType} onChange={(e) => setEditType(e.target.value)}>
                        <option value="">Select type…</option>
                        {editLists.expenseTypes.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                        {editType && !editLists.expenseTypes.includes(editType) ? <option value={editType}>{editType}</option> : null}
                      </select>
                    ) : (
                      <input type="text" className="input" value={editType} onChange={(e) => setEditType(e.target.value)} />
                    )}
                  </label>
                  <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 600 }}>
                    Location
                    {editLists.locations.length ? (
                      <select className="select" value={editLocation} onChange={(e) => setEditLocation(e.target.value)}>
                        <option value="">Select location…</option>
                        {editLists.locations.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                        {editLocation && !editLists.locations.includes(editLocation) ? <option value={editLocation}>{editLocation}</option> : null}
                      </select>
                    ) : (
                      <input type="text" className="input" value={editLocation} onChange={(e) => setEditLocation(e.target.value)} />
                    )}
                  </label>
                  <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 600 }}>
                    CCI Name
                    {editLists.cciNames.length ? (
                      <select className="select" value={editCci} onChange={(e) => setEditCci(e.target.value)}>
                        <option value="">Select CCI…</option>
                        {editLists.cciNames.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                        {editCci && !editLists.cciNames.includes(editCci) ? <option value={editCci}>{editCci}</option> : null}
                      </select>
                    ) : (
                      <input type="text" className="input" value={editCci} onChange={(e) => setEditCci(e.target.value)} />
                    )}
                  </label>
                  <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 600 }}>
                    Mode of Transport
                    {editLists.transportModes.length ? (
                      <select className="select" value={editTransport} onChange={(e) => setEditTransport(e.target.value)}>
                        <option value="">Select transport…</option>
                        {editLists.transportModes.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                        {editTransport && !editLists.transportModes.includes(editTransport) ? <option value={editTransport}>{editTransport}</option> : null}
                      </select>
                    ) : (
                      <input type="text" className="input" value={editTransport} onChange={(e) => setEditTransport(e.target.value)} />
                    )}
                  </label>
                  <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 600 }}>
                    Project / Admin
                    {editLists.projects.length ? (
                      <select className="select" value={editProject} onChange={(e) => setEditProject(e.target.value)}>
                        <option value="">Select project…</option>
                        {editLists.projects.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                        {editProject && !editLists.projects.includes(editProject) ? <option value={editProject}>{editProject}</option> : null}
                      </select>
                    ) : (
                      <input type="text" className="input" value={editProject} onChange={(e) => setEditProject(e.target.value)} />
                    )}
                  </label>
                  <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 600 }}>
                    Amount (₹)
                    <input
                      type="number"
                      className="input"
                      placeholder="Amount"
                      value={editAmount}
                      onChange={(e) => setEditAmount(e.target.value)}
                    />
                  </label>
                  <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 600 }}>
                    Expense Details
                    <input
                      type="text"
                      className="input"
                      placeholder="Expense details"
                      value={editDetails}
                      onChange={(e) => setEditDetails(e.target.value)}
                    />
                  </label>
                </div>
                <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 600 }}>
                  Comments / Note for Finance
                  <input
                    type="text"
                    className="input"
                    placeholder="Comments / note for Finance"
                    value={editComments}
                    onChange={(e) => setEditComments(e.target.value)}
                  />
                </label>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={editSaving}
                    onClick={async () => {
                      const started = Date.now();
                      setEditSaving(true);
                      setErr('');
                      try {
                        const photoTags = extractCommentPhotoUrls(r.comments);
                        const preservedComments =
                          editComments.trim() +
                          (!r.commentUrl && photoTags.length
                            ? `${editComments.trim() ? '\n' : ''}[Photo: ${photoTags[0]}]`
                            : '');
                        const res = await webApi.updateRecord(r.reimbursementId, {
                          expenseDate: editDate || undefined,
                          expenseType: editType || undefined,
                          location: editLocation || undefined,
                          cciName: editCci,
                          modeOfTransport: editTransport,
                          projectAdmin: editProject,
                          enteredAmount: Number(editAmount),
                          expenseDetails: editDetails,
                          comments: preservedComments,
                        });
                        const elapsedSec = ((Date.now() - started) / 1000).toFixed(1);
                        const rowLabel = res?.record?.targetRow ? `Row ${res.record.targetRow}` : 'Google Sheet';
                        setEditingId(null);
                        setActionMsg(`Updated ${r.reimbursementId} and synced to ${rowLabel} in ${elapsedSec}s.`);
                        showSuccessPopup({
                          title: 'Expense Updated & Synced',
                          message: `${r.reimbursementId} changes were saved directly to ${rowLabel} in ${elapsedSec}s.`,
                          linkUrl: res?.record?.sheetUrl || r.sheetUrl || undefined,
                          linkLabel: 'Open Sheet Row',
                        });
                        await load(true);
                      } catch (e) {
                        setErr(e instanceof Error ? e.message : 'Unable to save edits.');
                      } finally {
                        setEditSaving(false);
                      }
                    }}
                  >
                    {editSaving ? `Saving to Sheet (${editElapsedSec}s)…` : 'Save & Resubmit'}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => setEditingId(null)}>
                    Cancel
                  </button>
                  {editSaving ? (
                    <span className="muted" style={{ fontSize: 12 }}>
                      Syncing to Google Sheet ({editElapsedSec}s elapsed • usually 4–12s)
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}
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
  const size = 156;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  const side = Math.min(img.width, img.height);
  const sx = Math.max(0, (img.width - side) / 2);
  const sy = Math.max(0, (img.height - side) / 2);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
  for (const q of [0.74, 0.58, 0.44, 0.32]) {
    const out = canvas.toDataURL('image/jpeg', q);
    if (out.length <= 36000) return out;
  }
  return canvas.toDataURL('image/jpeg', 0.28);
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
                  setMsg('');
                  setBusy(true);
                  try {
                    const compressed = await compressProfileAvatar(f);
                    setAvatarUrl(compressed);
                    const res = await extendedWebApi.updateProfile({
                      name: name.trim() || user.name,
                      avatarUrl: compressed,
                    });
                    onProfileUpdated?.(res.user);
                    setMsg('Photo uploaded & synced across Web, Android, and iOS.');
                  } catch (ex) {
                    setErr(ex instanceof Error ? ex.message : 'Photo upload error.');
                  } finally {
                    setBusy(false);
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
