import { useEffect, useMemo, useState } from 'react';
import { Bell, CheckCircle2, ExternalLink, FileUp, PlusCircle, RefreshCw, Search, Trash2 } from 'lucide-react';
import { z } from 'zod';
import {
  webApi,
  type WebBranding,
  type WebDropdownOption,
  type WebExpenseRecord,
  type WebUser,
} from '../api';
import { sendWebPasswordReset } from '../firebase';

const WEB_DRAFT_KEY = 'snapnpay_web_expense_draft_v2';
const WEB_QUEUE_KEY = 'snapnpay_web_offline_queue_v2';

const expenseSchema = z.object({
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a valid YYYY-MM-DD date'),
  expenseType: z.string().min(1, 'Select Expense Type'),
  location: z.string().min(1, 'Select Location'),
  expenseDetails: z.string().min(3, 'Enter at least 3 characters in Details'),
  enteredAmount: z.number().positive('Amount must be greater than 0').max(100000),
});

interface UploadFileEntry {
  id: string;
  kind: 'BILL' | 'GPAY';
  filename: string;
  mimeType: string;
  size: number;
  base64Content: string;
  stage: 'PREPARING' | 'UPLOADING' | 'VERIFYING' | 'COMPLETE' | 'FAILED';
  progress: number;
  driveFileId?: string;
  driveUrl?: string;
  error?: string;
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
  return <span className={cls}>{s}</span>;
}

function readFileAsBase64(file: File): Promise<string> {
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

export function EmployeeDashboard({
  user,
  branding,
  onNavigate,
}: {
  user: WebUser;
  branding: WebBranding;
  onNavigate: (tab: string) => void;
}) {
  const [summary, setSummary] = useState<{
    totalCount: number;
    totalAmount: number;
    syncedCount: number;
    pendingCount: number;
    mismatchCount: number;
    failedCount: number;
    recentRecords: WebExpenseRecord[];
  } | null>(null);
  const [byCategory, setByCategory] = useState<Record<string, { count: number; amount: number }>>({});
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const [d, r] = await Promise.all([webApi.getDashboard(), webApi.getReports()]);
      setSummary(d.summary);
      setByCategory(r.report.byCategory || {});
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const sym = branding.currencySymbol || '₹';
  const catEntries = Object.entries(byCategory).sort((a, b) => b[1].amount - a[1].amount);
  const maxCat = catEntries.reduce((m, [, v]) => Math.max(m, v.amount), 1);

  return (
    <div>
      <div className="card">
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div>
            <h2 className="font-display">Welcome back, {user.name}</h2>
            <div style={{ fontSize: 13.5, color: 'var(--muted)', marginTop: 4 }}>
              {user.email} • Role: <strong>{user.role}</strong> • Sheet Tab: <strong>{user.sheetName || '—'}</strong>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {user.role !== 'VIEWER' ? (
              <button className="btn btn-primary" onClick={() => onNavigate('NEW_EXPENSE')}>
                <PlusCircle size={16} /> New Expense
              </button>
            ) : null}
            <button className="btn btn-secondary" onClick={() => onNavigate('SUBMISSIONS')}>
              My Submissions
            </button>
            {user.sheetUrl ? (
              <a className="btn btn-secondary" href={user.sheetUrl} target="_blank" rel="noreferrer">
                <ExternalLink size={15} /> Open Sheet
              </a>
            ) : null}
            {user.driveFolderUrl ? (
              <a className="btn btn-secondary" href={user.driveFolderUrl} target="_blank" rel="noreferrer">
                <ExternalLink size={15} /> Open Drive
              </a>
            ) : null}
          </div>
        </div>
      </div>

      {loading && !summary ? (
        <div className="card">Loading live dashboard metrics…</div>
      ) : (
        <>
          <div className="grid-kpis" style={{ marginBottom: 16 }}>
            <div className="kpi-tile">
              <div className="kpi-val">{summary?.totalCount ?? 0}</div>
              <div className="kpi-lbl">Submitted</div>
            </div>
            <div className="kpi-tile">
              <div className="kpi-val" style={{ color: 'var(--warning)' }}>{summary?.pendingCount ?? 0}</div>
              <div className="kpi-lbl">Pending</div>
            </div>
            <div className="kpi-tile">
              <div className="kpi-val" style={{ color: 'var(--success)' }}>{summary?.syncedCount ?? 0}</div>
              <div className="kpi-lbl">Matched / Synced</div>
            </div>
            <div className="kpi-tile">
              <div className="kpi-val" style={{ color: '#EA580C' }}>{summary?.mismatchCount ?? 0}</div>
              <div className="kpi-lbl">Mismatch</div>
            </div>
            <div className="kpi-tile">
              <div className="kpi-val">
                {sym}
                {(summary?.totalAmount ?? 0).toFixed(0)}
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

export function NewExpenseView({
  user,
  branding,
  lists,
  onSubmitted,
}: {
  user: WebUser;
  branding: WebBranding;
  lists: WebDropdownOption[];
  onSubmitted: () => void;
}) {
  const [step, setStep] = useState(1);
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [expenseType, setExpenseType] = useState('');
  const [location, setLocation] = useState('');
  const [cciName, setCciName] = useState('');
  const [modeOfTransport, setModeOfTransport] = useState('');
  const [projectAdmin, setProjectAdmin] = useState(user.defaultProject || '');
  const [expenseDetails, setExpenseDetails] = useState('');
  const [enteredAmount, setEnteredAmount] = useState('');
  const [comments, setComments] = useState('');
  const [bills, setBills] = useState<UploadFileEntry[]>([]);
  const [gpay, setGpay] = useState<UploadFileEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const byField = useMemo(() => {
    const map: Record<string, WebDropdownOption[]> = {};
    lists.filter((x) => x.active).forEach((o) => {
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
    } catch {
      // Ignore storage error
    }
  }, [expenseDate, expenseType, location, cciName, modeOfTransport, projectAdmin, expenseDetails, enteredAmount, comments]);

  async function handleFileSelect(files: FileList | null, kind: 'BILL' | 'GPAY') {
    if (!files || !files.length) return;
    setErr('');
    const maxBills = branding.maxFilesPerSubmission || 5;
    const maxBytes = (branding.maxFileMb || 10) * 1024 * 1024;
    const selected: UploadFileEntry[] = [];

    for (const f of Array.from(files)) {
      if (kind === 'BILL' && bills.length + selected.length >= maxBills) break;
      if (f.size > maxBytes) {
        setErr(`${f.name} exceeds ${branding.maxFileMb || 10} MB limit.`);
        continue;
      }
      const b64 = await readFileAsBase64(f);
      selected.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind,
        filename: f.name,
        mimeType: f.type || 'application/octet-stream',
        size: f.size,
        base64Content: b64,
        stage: 'PREPARING',
        progress: 0,
      });
    }
    if (kind === 'GPAY' && selected[0]) setGpay(selected[0]);
    else if (selected.length) setBills((prev) => [...prev, ...selected].slice(0, maxBills));
  }

  async function uploadEntry(entry: UploadFileEntry): Promise<{ driveFileId: string; driveUrl: string }> {
    const update = (patch: Partial<UploadFileEntry>) => {
      if (entry.kind === 'GPAY') setGpay((p) => (p ? { ...p, ...patch } : null));
      else setBills((prev) => prev.map((x) => (x.id === entry.id ? { ...x, ...patch } : x)));
    };
    update({ stage: 'UPLOADING', progress: 50, error: undefined });
    const res = await webApi.uploadDocument({
      filename: entry.filename,
      mimeType: entry.mimeType,
      base64Content: entry.base64Content,
      kind: entry.kind,
    });
    update({ stage: 'VERIFYING', progress: 85 });
    update({
      stage: 'COMPLETE',
      progress: 100,
      driveFileId: res.document.driveFileId,
      driveUrl: res.document.driveUrl,
    });
    return res.document;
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
      const billDocs = [];
      for (const b of bills) {
        if (b.driveFileId && b.driveUrl) billDocs.push({ driveFileId: b.driveFileId, driveUrl: b.driveUrl });
        else billDocs.push(await uploadEntry(b));
      }
      if (billDocs.length) {
        payload.driveFileId = billDocs.map((d) => d.driveFileId).join('\n');
        payload.driveUrl = billDocs.map((d) => d.driveUrl).join('\n');
      }
      if (gpay) {
        const gdoc = gpay.driveFileId && gpay.driveUrl ? gpay : await uploadEntry(gpay);
        payload.gpayFileId = gdoc.driveFileId;
        payload.gpayUrl = gdoc.driveUrl;
      }

      const res = await webApi.createRecord(payload);
      window.localStorage.removeItem(WEB_DRAFT_KEY);
      setMsg(`Submitted ${res.record.reimbursementId} (${res.record.status}).`);
      setBills([]);
      setGpay(null);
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
          ? `${submitErr.message} (Saved locally with ID ${reqId})`
          : 'Network error — saved locally for retry.'
      );
    } finally {
      setBusy(false);
    }
  }

  const stageNames = [
    '1 Date',
    '2 Type',
    '3 Location',
    '4 CCI',
    '5 Transport',
    '6 Project',
    '7 Details',
    '8 Amount',
    '9 Receipts (<=5)',
    '10 Proof (<=1)',
    '11 Comments',
    '12 Review',
    '13 Submit',
  ];

  const renderSelect = (fieldName: string, val: string, setVal: (v: string) => void) => {
    const opts = byField[fieldName] || [];
    return (
      <div className="chip-wrap">
        {opts.map((o) => (
          <button
            type="button"
            key={o.id}
            className={`chip ${val === o.value ? 'active' : ''}`}
            onClick={() => setVal(o.value)}
          >
            {o.displayLabel || o.value}
          </button>
        ))}
        {opts.length === 0 ? <span style={{ color: 'var(--muted)', fontSize: 13 }}>No active options in {fieldName}.</span> : null}
      </div>
    );
  };

  return (
    <div className="card">
      <div className="chip-wrap" style={{ marginBottom: 16 }}>
        {stageNames.map((label, idx) => (
          <button
            key={label}
            type="button"
            className={`chip ${step === idx + 1 ? 'active' : ''}`}
            onClick={() => setStep(idx + 1)}
          >
            {label}
          </button>
        ))}
      </div>

      <h3 className="card-title">{stageNames[step - 1]}</h3>

      {step === 1 ? (
        <div className="field">
          <label>Date of Expense</label>
          <input type="date" className="input" value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} />
        </div>
      ) : null}
      {step === 2 ? renderSelect('Type of expense', expenseType, setExpenseType) : null}
      {step === 3 ? renderSelect('Location', location, setLocation) : null}
      {step === 4 ? renderSelect('CCI Name', cciName, setCciName) : null}
      {step === 5 ? renderSelect('Mode of transport', modeOfTransport, setModeOfTransport) : null}
      {step === 6 ? renderSelect('Project/Admin', projectAdmin, setProjectAdmin) : null}
      {step === 7 ? (
        <div className="field">
          <label>Expense Details *</label>
          <textarea className="textarea" value={expenseDetails} onChange={(e) => setExpenseDetails(e.target.value)} />
        </div>
      ) : null}
      {step === 8 ? (
        <div className="field">
          <label>Amount ({branding.currencySymbol || '₹'}) *</label>
          <input
            type="number"
            min="1"
            step="0.01"
            className="input"
            value={enteredAmount}
            onChange={(e) => setEnteredAmount(e.target.value)}
          />
        </div>
      ) : null}
      {step === 9 ? (
        <div>
          <label className="btn btn-secondary" style={{ marginBottom: 12 }}>
            <FileUp size={16} /> Attach Bills (JPEG, PNG, WEBP, PDF • Max {branding.maxFilesPerSubmission || 5})
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.pdf"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => void handleFileSelect(e.target.files, 'BILL')}
            />
          </label>
          {bills.map((b) => (
            <div key={b.id} className="card" style={{ padding: 12, marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>
                  {b.filename} ({Math.max(1, Math.round(b.size / 1024))} KB) — {b.stage} ({b.progress}%)
                </strong>
                <button
                  type="button"
                  className="btn btn-danger"
                  style={{ minHeight: 34, padding: '4px 10px' }}
                  onClick={() => setBills((p) => p.filter((x) => x.id !== b.id))}
                >
                  <Trash2 size={14} /> Remove
                </button>
              </div>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${b.progress}%` }} />
              </div>
            </div>
          ))}
        </div>
      ) : null}
      {step === 10 ? (
        <div>
          <label className="btn btn-secondary" style={{ marginBottom: 12 }}>
            <FileUp size={16} /> Attach Payment Proof (Optional)
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.pdf"
              style={{ display: 'none' }}
              onChange={(e) => void handleFileSelect(e.target.files, 'GPAY')}
            />
          </label>
          {gpay ? (
            <div className="card" style={{ padding: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>
                  {gpay.filename} — {gpay.stage} ({gpay.progress}%)
                </strong>
                <button type="button" className="btn btn-danger" onClick={() => setGpay(null)}>
                  Remove
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      {step === 11 ? (
        <div className="field">
          <label>Comments (Optional)</label>
          <textarea className="textarea" value={comments} onChange={(e) => setComments(e.target.value)} />
        </div>
      ) : null}
      {step === 12 || step === 13 ? (
        <div style={{ fontSize: 14, lineHeight: 1.7 }}>
          <div>Date: <strong>{expenseDate}</strong></div>
          <div>Category: <strong>{expenseType || '—'}</strong> • Location: <strong>{location || '—'}</strong></div>
          <div>CCI / Transport / Project: <strong>{[cciName, modeOfTransport, projectAdmin].filter(Boolean).join(' • ') || '—'}</strong></div>
          <div>Details: <strong>{expenseDetails || '—'}</strong></div>
          <div>
            Amount: <strong>{branding.currencySymbol || '₹'}{Number(enteredAmount || 0).toFixed(2)}</strong>
          </div>
          <div>Receipts: <strong>{bills.length}</strong> • Proof: <strong>{gpay ? gpay.filename : 'None'}</strong></div>
        </div>
      ) : null}

      {err ? <div className="badge badge-err" style={{ marginTop: 12 }}>{err}</div> : null}
      {msg ? <div className="badge badge-ok" style={{ marginTop: 12 }}>{msg}</div> : null}

      <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
        {step > 1 ? (
          <button type="button" className="btn btn-secondary" onClick={() => setStep(step - 1)} disabled={busy}>
            Back
          </button>
        ) : null}
        {step < 13 ? (
          <button type="button" className="btn btn-primary" onClick={() => setStep(step + 1)}>
            Next Step
          </button>
        ) : (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleSubmit()}>
            <CheckCircle2 size={16} /> {busy ? 'Submitting…' : 'Submit Expense'}
          </button>
        )}
      </div>
    </div>
  );
}

export function SubmissionsView() {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [items, setItems] = useState<WebExpenseRecord[]>([]);
  const [justifyingId, setJustifyingId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await webApi.listRecords({ query, status, page: 1, pageSize: 30 });
      setItems(res.items);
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
            <option value="NEEDS_JUSTIFICATION">NEEDS_JUSTIFICATION</option>
            <option value="PROCESSING">PROCESSING</option>
            <option value="FAILED_RETRYABLE">FAILED_RETRYABLE</option>
          </select>
          <button className="btn btn-secondary" onClick={() => void load()}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </div>

      {loading ? (
        <div className="card">Loading expense claims…</div>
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
            {r.errorMessage ? (
              <div className="badge badge-err" style={{ marginBottom: 8 }}>
                {r.errorCode ? `[${r.errorCode}] ` : ''}
                {r.errorMessage}
              </div>
            ) : null}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              {r.sheetUrl ? (
                <a className="btn btn-secondary" href={r.sheetUrl} target="_blank" rel="noreferrer">
                  Open Sheet
                </a>
              ) : null}
              {r.driveUrl ? (
                <a className="btn btn-secondary" href={r.driveUrl.split('\n')[0]} target="_blank" rel="noreferrer">
                  View Receipt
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

export function ProfileView({ user, branding, onSignOut }: { user: WebUser; branding: WebBranding; onSignOut: () => void }) {
  const [msg, setMsg] = useState('');
  return (
    <div className="card">
      <h3 className="card-title">Profile &amp; Access</h3>
      <p><strong>Name:</strong> {user.name}</p>
      <p><strong>Email:</strong> {user.email}</p>
      <p><strong>Role:</strong> {user.role}</p>
      <p><strong>Mapped Sheet Tab:</strong> {user.sheetName || '—'}</p>
      <p><strong>Organization:</strong> {branding.organizationName}</p>
      {msg ? <div className="badge badge-ok" style={{ marginBottom: 10 }}>{msg}</div> : null}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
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
  );
}
