import { useEffect, useMemo, useState } from 'react';
import {
  webApi,
  type WebBranding,
  type WebDropdownOption,
  type WebExpenseRecord,
  type WebUser,
} from '../api';
import { sendWebPasswordReset } from '../firebase';

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function AdminConsole({
  branding,
  onConfigMutated,
}: {
  branding: WebBranding;
  onConfigMutated: () => void;
}) {
  const [subTab, setSubTab] = useState<'USERS' | 'LISTS' | 'ORG' | 'EMAILS' | 'ENTRIES' | 'AUDIT' | 'HEALTH'>('USERS');
  const [users, setUsers] = useState<WebUser[]>([]);
  const [lists, setLists] = useState<WebDropdownOption[]>([]);
  const [entries, setEntries] = useState<WebExpenseRecord[]>([]);
  const [audits, setAudits] = useState<Array<{ logId: string; actorEmail: string; action: string; entity: string; entityId: string; timestamp: string }>>([]);
  const [health, setHealth] = useState<{ status: string; categories: Array<{ name: string; status: string; detail: string }> } | null>(null);
  const [msg, setMsg] = useState('');

  // Form states
  const [uEmail, setUEmail] = useState('');
  const [uName, setUName] = useState('');
  const [uRole, setURole] = useState('EMPLOYEE');
  const [uSheet, setUSheet] = useState('');
  const [uFolder, setUFolder] = useState('');
  const [lField, setLField] = useState('Type of expense');
  const [lValue, setLValue] = useState('');

  // Org & Live Email Design Preview state
  const [orgName, setOrgName] = useState(branding.organizationName);
  const [tagline, setTagline] = useState(branding.tagline);
  const [primaryColor, setPrimaryColor] = useState(branding.primaryColor || '#347A3D');
  const [secondaryColor, setSecondaryColor] = useState(branding.secondaryColor || '#245F30');
  const [ocrMode, setOcrMode] = useState(branding.ocrMode || 'MANUAL');
  const [gpayPolicy, setGpayPolicy] = useState(branding.gpayPolicy || 'OPTIONAL');
  const [emailLayout, setEmailLayout] = useState<'MODERN' | 'BANNER' | 'COMPACT'>('MODERN');
  const [emailAccent, setEmailAccent] = useState('#FF8A45');
  const [emailCanvas, setEmailCanvas] = useState('#FFFCF8');
  const [emailFooter, setEmailFooter] = useState('Guardians of Dreams • Internal Expense Portal');
  const [auditQuery, setAuditQuery] = useState('');

  async function refreshTab(target = subTab) {
    if (target === 'USERS') {
      const r = await webApi.adminListUsers();
      setUsers(r.items);
    } else if (target === 'LISTS') {
      const r = await webApi.adminListLists();
      setLists(r.items);
    } else if (target === 'ENTRIES') {
      const r = await webApi.listRecords({ page: 1, pageSize: 30 });
      setEntries(r.items);
    } else if (target === 'AUDIT') {
      const r = await webApi.adminListAudits(1, auditQuery);
      setAudits(r.items);
    } else if (target === 'HEALTH') {
      const r = await webApi.adminGetHealth();
      setHealth(r.health);
    }
  }

  useEffect(() => {
    void refreshTab(subTab);
  }, [subTab, auditQuery]);

  const liveEmailHtml = useMemo(() => {
    const safeOrg = escapeHtml(orgName);
    const safeFoot = escapeHtml(emailFooter);
    const headerAlign = emailLayout === 'BANNER' ? 'center' : 'left';
    const compactStyle = emailLayout === 'COMPACT' ? 'font-size:12px;' : 'font-size:14px;';
    return `<!doctype html><html><body style="margin:0;padding:20px;background:${escapeHtml(emailCanvas)};font-family:Arial,sans-serif;${compactStyle}">
      <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #DDE8DC;border-radius:14px;overflow:hidden;">
        <div style="background:${escapeHtml(primaryColor)};color:#fff;padding:18px 20px;text-align:${headerAlign};border-bottom:4px solid ${escapeHtml(emailAccent)};">
          <div style="font-size:18px;font-weight:700;">SnapNPay • ${safeOrg}</div>
          <div style="font-size:12px;opacity:.92;margin-top:4px;">Expense Synced Confirmation (Live Preview)</div>
        </div>
        <div style="padding:18px 20px;color:#17231A;">
          <p style="margin-top:0;"><strong>Reimbursement ID:</strong> RNP-20261209-PREVIEW</p>
          <p><strong>Amount:</strong> ${escapeHtml(branding.currencySymbol || '₹')}450.00 • <strong>Status:</strong> SYNCED</p>
          <a href="#" style="display:inline-block;background:${escapeHtml(secondaryColor)};color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:700;">Open Expense Portal</a>
        </div>
        <div style="padding:12px 20px;background:#F8FAF8;border-top:1px solid #DDE8DC;font-size:11.5px;color:#5B6D5E;">${safeFoot}</div>
      </div>
    </body></html>`;
  }, [orgName, emailFooter, emailCanvas, primaryColor, secondaryColor, emailAccent, emailLayout, branding.currencySymbol]);

  return (
    <div>
      <div className="card">
        <div className="nav-pills">
          {(['USERS', 'LISTS', 'ORG', 'EMAILS', 'ENTRIES', 'AUDIT', 'HEALTH'] as const).map((t) => (
            <button key={t} className={`nav-btn ${subTab === t ? 'active' : ''}`} onClick={() => setSubTab(t)}>
              {t}
            </button>
          ))}
        </div>
        {msg ? <div className="badge badge-ok" style={{ marginTop: 10 }}>{msg}</div> : null}
      </div>

      {subTab === 'USERS' ? (
        <div className="grid-2">
          <div className="card">
            <h3 className="card-title">Add / Edit User</h3>
            <div className="field">
              <label>Work Email *</label>
              <input className="input" value={uEmail} onChange={(e) => setUEmail(e.target.value)} />
            </div>
            <div className="field">
              <label>Full Name *</label>
              <input className="input" value={uName} onChange={(e) => setUName(e.target.value)} />
            </div>
            <div className="field">
              <label>Role</label>
              <select className="select" value={uRole} onChange={(e) => setURole(e.target.value)}>
                {['EMPLOYEE', 'VIEWER', 'MANAGER', 'FINANCE', 'ADMIN'].map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Sheet Tab Name</label>
              <input className="input" value={uSheet} onChange={(e) => setUSheet(e.target.value)} />
            </div>
            <div className="field">
              <label>Drive Folder ID</label>
              <input className="input" value={uFolder} onChange={(e) => setUFolder(e.target.value)} />
            </div>
            <button
              className="btn btn-primary"
              onClick={async () => {
                await webApi.adminSaveUser({ email: uEmail, name: uName, role: uRole, sheetName: uSheet, driveFolderId: uFolder, active: true });
                setUEmail('');
                setUName('');
                setUSheet('');
                setUFolder('');
                setMsg('User saved & synced across clients.');
                await refreshTab('USERS');
                onConfigMutated();
              }}
            >
              Save User
            </button>
          </div>

          <div className="card table-scroll">
            <h3 className="card-title">Organization Users ({users.length})</h3>
            <table className="data-table">
              <thead>
                <tr><th>Name</th><th>Role</th><th>Status</th><th>Action</th></tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.userId}>
                    <td><strong>{u.name}</strong><br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{u.email}</span></td>
                    <td>{u.role}</td>
                    <td><span className={`badge ${u.active ? 'badge-ok' : 'badge-err'}`}>{u.active ? 'ACTIVE' : 'DISABLED'}</span></td>
                    <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        className="btn btn-secondary"
                        style={{ minHeight: 34, padding: '4px 10px' }}
                        onClick={() => {
                          setUEmail(u.email);
                          setUName(u.name);
                          setURole(u.role);
                          setUSheet(u.sheetName || '');
                          setUFolder(u.driveFolderId || '');
                        }}
                      >
                        Edit
                      </button>
                      <button
                        className="btn btn-secondary"
                        style={{ minHeight: 34, padding: '4px 10px' }}
                        disabled={!u.active}
                        onClick={async () => {
                          const res = await webApi.adminSendPasswordReset(u.email);
                          if (res.clientTriggerRequired) {
                            await sendWebPasswordReset(u.email);
                          }
                          setMsg(`Password reset email sent to ${u.email}.`);
                        }}
                      >
                        Reset Password
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {subTab === 'LISTS' ? (
        <div className="grid-2">
          <div className="card">
            <h3 className="card-title">Add Dropdown Option</h3>
            <div className="field">
              <label>Field</label>
              <select className="select" value={lField} onChange={(e) => setLField(e.target.value)}>
                {['Type of expense', 'Location', 'CCI Name', 'Mode of transport', 'Project/Admin'].map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Value</label>
              <input className="input" value={lValue} onChange={(e) => setLValue(e.target.value)} />
            </div>
            <button
              className="btn btn-primary"
              onClick={async () => {
                if (!lValue.trim()) return;
                await webApi.adminSaveDropdown({ field: lField, value: lValue.trim(), active: true });
                setLValue('');
                setMsg('Dropdown added & propagated to mobile/web clients.');
                await refreshTab('LISTS');
                onConfigMutated();
              }}
            >
              Add Option
            </button>
          </div>
          <div className="card table-scroll">
            <h3 className="card-title">Dropdown Options ({lists.length})</h3>
            <table className="data-table">
              <thead><tr><th>Field</th><th>Label</th><th>Status</th><th>Controls</th></tr></thead>
              <tbody>
                {lists.map((o) => (
                  <tr key={o.id}>
                    <td>{o.field}</td>
                    <td>{o.displayLabel || o.value}</td>
                    <td><span className={`badge ${o.active ? 'badge-ok' : 'badge-warn'}`}>{o.active ? 'ACTIVE' : 'DISABLED'}</span></td>
                    <td style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="btn btn-secondary"
                        style={{ minHeight: 32, padding: '4px 8px' }}
                        onClick={async () => {
                          await webApi.adminEditDropdown(o.id, { active: !o.active });
                          await refreshTab('LISTS');
                          onConfigMutated();
                        }}
                      >
                        {o.active ? 'Disable' : 'Enable'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {subTab === 'ORG' ? (
        <div className="card">
          <h3 className="card-title">Organization &amp; Policy Rules (Config v{branding.configVersion || '1'})</h3>
          <div className="grid-2">
            <div>
              <div className="field"><label>Organization Name</label><input className="input" value={orgName} onChange={(e) => setOrgName(e.target.value)} /></div>
              <div className="field"><label>Tagline</label><input className="input" value={tagline} onChange={(e) => setTagline(e.target.value)} /></div>
            </div>
            <div>
              <div className="field">
                <label>OCR Mode</label>
                <select className="select" value={ocrMode} onChange={(e) => setOcrMode(e.target.value)}>
                  {['MANUAL', 'GEMINI_FREE', 'OCR_SPACE_FREE', 'OFF'].map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Payment Proof Policy</label>
                <select className="select" value={gpayPolicy} onChange={(e) => setGpayPolicy(e.target.value)}>
                  {['OPTIONAL', 'REQUIRED_ON_MISMATCH', 'ALWAYS_REQUIRED'].map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
            </div>
          </div>
          <button
            className="btn btn-primary"
            onClick={async () => {
              await webApi.adminUpdateBranding({
                organizationName: orgName,
                tagline,
                primaryColor,
                secondaryColor,
                ocrMode: ocrMode as WebBranding['ocrMode'],
                gpayPolicy: gpayPolicy as WebBranding['gpayPolicy'],
              });
              setMsg('Organization rules saved & broadcast.');
              onConfigMutated();
            }}
          >
            Save Organization Rules
          </button>
        </div>
      ) : null}

      {subTab === 'EMAILS' ? (
        <div className="grid-2">
          <div className="card">
            <h3 className="card-title">Email Design, Logo &amp; Color Controls</h3>
            <div className="field">
              <label>Layout Style</label>
              <select className="select" value={emailLayout} onChange={(e) => setEmailLayout(e.target.value as 'MODERN' | 'BANNER' | 'COMPACT')}>
                <option value="MODERN">Modern Card</option>
                <option value="BANNER">Banner Header</option>
                <option value="COMPACT">Compact Executive Table</option>
              </select>
            </div>
            <div className="field"><label>Header Color</label><input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} /></div>
            <div className="field"><label>Button Color</label><input type="color" value={secondaryColor} onChange={(e) => setSecondaryColor(e.target.value)} /></div>
            <div className="field"><label>Accent Stripe</label><input type="color" value={emailAccent} onChange={(e) => setEmailAccent(e.target.value)} /></div>
            <div className="field"><label>Canvas Color</label><input type="color" value={emailCanvas} onChange={(e) => setEmailCanvas(e.target.value)} /></div>
            <div className="field"><label>Footer Note</label><input className="input" value={emailFooter} onChange={(e) => setEmailFooter(e.target.value)} /></div>
            <button
              className="btn btn-primary"
              onClick={async () => {
                await webApi.adminUpdateBranding({ primaryColor, secondaryColor });
                setMsg('Email brand colors saved.');
                onConfigMutated();
              }}
            >
              Save Brand Colors
            </button>
          </div>
          <div className="card">
            <h3 className="card-title">Live HTML Email Preview</h3>
            <iframe title="Live Email Preview" className="email-preview-frame" sandbox="" srcDoc={liveEmailHtml} />
          </div>
        </div>
      ) : null}

      {subTab === 'ENTRIES' ? (
        <div className="card table-scroll">
          <h3 className="card-title">Organization Expense Entries ({entries.length})</h3>
          <table className="data-table">
            <thead><tr><th>ID</th><th>Employee</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {entries.map((r) => (
                <tr key={r.reimbursementId}>
                  <td><strong>{r.reimbursementId}</strong><br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{r.expenseDate} • {r.expenseType}</span></td>
                  <td>{r.location}</td>
                  <td>₹{r.enteredAmount.toFixed(2)} ({r.amountCheck})</td>
                  <td><span className="badge badge-muted">{r.status}</span></td>
                  <td>
                    <button
                      className="btn btn-secondary"
                      style={{ minHeight: 34, padding: '4px 10px' }}
                      onClick={async () => {
                        await webApi.adminRunAiCheck(r.reimbursementId);
                        setMsg(`OCR check executed for ${r.reimbursementId}`);
                        await refreshTab('ENTRIES');
                      }}
                    >
                      Run AI Check
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {subTab === 'AUDIT' ? (
        <div className="card table-scroll">
          <h3 className="card-title">Security Audit Log</h3>
          <div className="field">
            <input className="input" placeholder="Filter audit log…" value={auditQuery} onChange={(e) => setAuditQuery(e.target.value)} />
          </div>
          <table className="data-table">
            <thead><tr><th>Action</th><th>Actor</th><th>Entity</th><th>Timestamp</th></tr></thead>
            <tbody>
              {audits.map((a) => (
                <tr key={a.logId}>
                  <td><strong>{a.action}</strong></td>
                  <td>{a.actorEmail}</td>
                  <td>{a.entity} • {a.entityId}</td>
                  <td>{a.timestamp}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {subTab === 'HEALTH' ? (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 className="card-title" style={{ marginBottom: 0 }}>System Health • {health?.status || '…'}</h3>
            <button
              className="btn btn-primary"
              onClick={async () => {
                const res = await webApi.adminFixDuplicates();
                setMsg(`Detached ${res.result.detachedCount}, Re-synced ${res.result.reSyncedCount}`);
                await refreshTab('HEALTH');
              }}
            >
              Fix Row Duplicates
            </button>
          </div>
          {(health?.categories || []).map((c) => (
            <div key={c.name} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <div>
                <strong>{c.name}</strong>
                <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{c.detail}</div>
              </div>
              <span className={`badge ${c.status === 'PASS' ? 'badge-ok' : 'badge-warn'}`}>{c.status}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
