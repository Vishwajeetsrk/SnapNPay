import { useEffect, useMemo, useState } from 'react';
import { showSuccessPopup } from './ui/SuccessPopup';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  HeartPulse,
  ListChecks,
  Mail,
  RefreshCw,
  Search,
  Send,
  Settings,
  Sheet,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Wrench,
} from 'lucide-react';
import {
  webApi,
  type WebDropdownOption,
  type WebExpenseRecord,
  type WebUser,
} from '../api';
import { AiOperationsView } from './AiOperationsView';
import { DriveAttachmentStrip } from './DriveAttachmentStrip';
import { readWebCache, writeWebCache } from '../cache';
import {
  extendedWebApi,
  type WebBrandingFull,
  type WebEmailDesign,
  type WebEmailTemplate,
  type WebExpenseRecordFull,
  type WebUserFull,
} from '../extendedApi';
import { sendWebPasswordReset } from '../firebase';

const KNOWN_USER_FOLDER_MAPS: Record<string, { email: string; billsFolderId: string; notesFolderId: string }> = {
  vishwajeet: { email: 'vishwajeetsrk@gmail.com', billsFolderId: '1V_BqBcoRRwFnBGFQ7JZ3pN6na_H8nruv', notesFolderId: '1JPvsLwf5eOXavz-Bo2ZfPcATkGSO9vyd' },
  saru: { email: 'saru@godreams.org', billsFolderId: '15PgG-hwILgVR5df_InLjg-SptI0D-9xn', notesFolderId: '1PJbb0hWzzNU5sdnPfzDTwC8uqi0WCXxt' },
  vaishnavi: { email: 'vaishnavi@godreams.org', billsFolderId: '1FBrhLYFpJVZOpxqIv0JtAzb7ziAboLTR', notesFolderId: '1JjV2-ZE6n9TeXvt81_X1qJ1wwI5AJPuB' },
  'sai veena': { email: 'saiveena@godreams.org', billsFolderId: '1FPbfA4xwir85LlJCwzUUatg6ivg68SXN', notesFolderId: '1Fd1onUM04FmDFssVpL1TYP23bFv-8UAy' },
  mohini: { email: 'mohini@godreams.org', billsFolderId: '1mhQ9ZtsSZmE2qyItglIOCjk91wSr9uct', notesFolderId: '1RmUZiwFpHC1WHg6-vmIDGxceI9pDxN1v' },
  mekha: { email: 'mekha@godreams.org', billsFolderId: '19I9errTXLqZG0hm0F9ALh6LfT7bIszV_', notesFolderId: '1ylVclMIBVkOdU67wBwCcyxU2sXce6LiG' },
  hridhu: { email: 'hridhu@godreams.org', billsFolderId: '14Da6yLhskNJWN043_bkMGx4ny9U98hMa', notesFolderId: '1KXkuZ753qldiUsIg7yYc6A75x6xbY5yI' },
  gloria: { email: 'gloria@godreams.org', billsFolderId: '1kpa3MaCP_qEoxs4ybd_1Ed1OmxWvleuu', notesFolderId: '1b_QZnnCrQ2Xyu_-zvgN5JyvbUKeP8XOJ' },
  saumya: { email: 'saumya@godreams.org', billsFolderId: '19qYEDivOss_fp1oY42qqdxLILUT4C3Ea', notesFolderId: '1cjtJgrGmVg0fuHNy6wySw72YRVSKDths' },
  navneeth: { email: 'navneeth@godreams.org', billsFolderId: '1kGX9aFF81w9QNAMzHEFBFrxrSi6mCj4H', notesFolderId: '1z-0te2Sof73x6MTouDlVYeySIZW28QvX' },
  liya: { email: 'liya@godreams.org', billsFolderId: '1Z3N8zN-1n-5g5Zs4VZheozASZJtipQM-', notesFolderId: '1s-Ov5-lInV-3vAMF20UH5cTSDsyDgAvx' },
  deepthi: { email: 'deepthi@godreams.org', billsFolderId: '1m7So-6B5jxcUWbe-8N9GoKxv5ilon9V0', notesFolderId: '1xmujFSfkjplOGO4i_jpfk1Za8EFUr-YQ' },
  anna: { email: 'anna@godreams.org', billsFolderId: '1YUzXxMgptVPGvpBJpXuZNwsT5Oc493Ua', notesFolderId: '1ZdBHp1QfX-bregdOerPWKHpvZNpCbcwv' },
  anjana: { email: 'anjana@godreams.org', billsFolderId: '1nqe7-rDhw7lN5c8r7LCCcbHLm8jYTNaF', notesFolderId: '1Nn-lSWN-QOfZNgvsJgMoBshZMW_EiM9C' },
  abhiram: { email: 'abhiram@godreams.org', billsFolderId: '18Atfu467gJvOH7PrqzbeT9uDAZTkrHdi', notesFolderId: '1YdyH9oPdiEwZ5gFH-CSM0mN4LAvscFUf' },
};

type AdminSubTab = 'USERS' | 'LISTS' | 'ORG' | 'EMAILS' | 'ENTRIES' | 'AUDIT' | 'HEALTH' | 'AI_OPS';

interface HealthReport {
  status: string;
  categories: Array<{ name: string; status: string; detail: string; action?: string }>;
  recentErrors?: Array<Record<string, unknown>>;
}

interface AuditRow {
  logId: string;
  actorEmail: string;
  action: string;
  entity: string;
  entityId: string;
  metadata?: string;
  timestamp: string;
}

const GUARDIANS_UMBRELLA_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 512 512" fill="none">
  <path d="M 183.0 136.4 A 139.0 139.0 0 0 1 380.7 151.6 L 274.6 247.3 Z" stroke="#111827" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M 112.6 277.9 A 43.6 43.6 0 1 0 160.5 349.5 L 396.1 138.0" stroke="#111827" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M 297.7 271.6 L 400.4 182.0 A 149.1 149.1 0 0 1 369.7 357.9 Z" fill="#F9B602" stroke="#111827" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function friendlyHealthLabel(name: string): { title: string; hint: string } {
  const n = name.toLowerCase();
  if (n.includes('config')) return { title: 'Organization & Branding', hint: 'Organization name, logo, tagline, and rules in Org & Rules tab.' };
  if (n.includes('spread')) return { title: 'Google Sheet Connection', hint: 'Main SnapNPay workbook where employee tabs and totals live.' };
  if (n.includes('drive')) return { title: 'Google Drive Storage', hint: 'Root folder storing receipt bills, proofs, and comment photos.' };
  if (n.includes('gmail')) return { title: 'Email Alerts (Gmail)', hint: 'Sends sync confirmations and error alerts to users & admins.' };
  if (n.includes('user')) return { title: 'Active Users & Sheet Tabs', hint: 'Checks that every active staff member has a matching Sheet tab.' };
  if (n.includes('dropdown')) return { title: 'Expense Dropdown Lists', hint: 'Options shown for Category, Location, CCI, Transport, and Project.' };
  if (n.includes('template')) return { title: 'Employee Sheet Template', hint: 'Canonical template used when auto-creating a new employee tab.' };
  if (n.includes('registry')) return { title: 'Row Tracking Registry', hint: 'Ensures no two claims ever point to the same Sheet row.' };
  if (n.includes('formula')) return { title: 'Summary Formulas & Headers', hint: 'Verifies totals and column headers on every employee tab.' };
  if (n.includes('security')) return { title: 'Allowed Email Domains', hint: 'Guards which organization email domains may sign in.' };
  if (n.includes('perf')) return { title: 'Cache & Speed', hint: 'In-memory Apps Script & API cache hit status.' };
  if (n.includes('notif')) return { title: 'Alert Email Recipients', hint: 'Admin & failure recipients who get alerted on submission errors.' };
  return { title: name, hint: 'Checked automatically across your connected Google Workspace.' };
}

function friendlyActionLabel(action: string): string {
  const map: Record<string, string> = {
    MOBILE_BRIDGE_SYNCED: 'Expense Synced to Sheet',
    MOBILE_BRIDGE_MISMATCH: 'Amount Difference Flagged',
    MOBILE_BRIDGE_UPDATED: 'Expense Updated',
    SHEET_SYNCED: 'Expense Synced to Sheet',
    SHEET_REPAIRED: 'Sheet Repaired / Restored',
    TAB_CREATED: 'Employee Sheet Tab Auto-Created',
    CONFIG_SAVED: 'Organization Rules Saved',
    BRANDING_UPDATED: 'Branding & Email Design Updated',
    EMAIL_TEMPLATE_UPDATED: 'Email Template Updated',
    USER_CREATED: 'User Created / Updated',
    REGISTRY_DUPLICATE_DETACHED: 'Duplicate Row Unlinked',
    REGISTRY_DUPLICATE_RESYNCED: 'Claim Re-Synced to Clean Row',
    RETRY_STARTED: 'Retry Started',
    FILE_UPLOADED: 'Receipt / Proof Uploaded',
    NOTES_RESOLVED: 'Health Issues Marked Resolved',
  };
  return map[action] || action.replace(/_/g, ' ');
}

function readSmallLogoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > 44 * 1024) {
      reject(new Error('Logo image must be under 44 KB for reliable email embedding, or paste an HTTPS URL.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Unable to read logo file.'));
    reader.readAsDataURL(file);
  });
}

export function AdminConsole({
  branding,
  userRole = 'EMPLOYEE',
  userEmail = '',
  onConfigMutated,
}: {
  branding: WebBrandingFull;
  userRole?: string;
  userEmail?: string;
  onConfigMutated: () => void;
}) {
  const isOwnerVishwajeet =
    String(userEmail || '').trim().toLowerCase() === 'vishwajeetsrk@gmail.com' &&
    userRole === 'ADMIN';
  const [subTab, setSubTab] = useState<AdminSubTab>('USERS');
  const [users, setUsers] = useState<WebUserFull[]>(() => readWebCache<WebUserFull[]>('admin_users') || []);
  const [lists, setLists] = useState<WebDropdownOption[]>(() => readWebCache<WebDropdownOption[]>('admin_lists') || []);
  const [entries, setEntries] = useState<WebExpenseRecordFull[]>(() => readWebCache<WebExpenseRecordFull[]>('admin_entries') || []);
  const [audits, setAudits] = useState<AuditRow[]>(() => readWebCache<AuditRow[]>('admin_audits') || []);
  const [templates, setTemplates] = useState<WebEmailTemplate[]>(() => readWebCache<WebEmailTemplate[]>('admin_tpls') || []);
  const [health, setHealth] = useState<HealthReport | null>(() => readWebCache<HealthReport>('admin_health'));

  const [tabLoading, setTabLoading] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Users form
  const [uEmail, setUEmail] = useState('');
  const [editingOldEmail, setEditingOldEmail] = useState('');
  const [uName, setUName] = useState('');
  const [uRole, setURole] = useState('EMPLOYEE');
  const [uSheet, setUSheet] = useState('');
  const [uFolder, setUFolder] = useState('');
  const [uNotesFolder, setUNotesFolder] = useState('');
  const [uProject, setUProject] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [showUPassword, setShowUPassword] = useState(false);
  const [uActive, setUActive] = useState(true);
  const [provReport, setProvReport] = useState<Awaited<ReturnType<typeof webApi.adminProvisionWorkspace>>['result'] | null>(null);

  // Lists form + filter
  const [editingListId, setEditingListId] = useState<string | null>(null);
  const [lField, setLField] = useState('Type of expense');
  const [lValue, setLValue] = useState('');
  const [lLabel, setLLabel] = useState('');
  const [listFilterField, setListFilterField] = useState('');
  const [listSearch, setListSearch] = useState('');

  // Entries filter
  const [entrySearch, setEntrySearch] = useState('');
  const [entryStatus, setEntryStatus] = useState('');
  const [entriesTotal, setEntriesTotal] = useState<number>(0);
  const [aiCheckingId, setAiCheckingId] = useState<string | null>(null);
  const [aiBatchRunning, setAiBatchRunning] = useState(false);
  const [aiCheckResultBanner, setAiCheckResultBanner] = useState<{
    title: string;
    detail: string;
    ok: boolean;
    sheetUrl?: string;
    driveUrl?: string;
  } | null>(null);
  const canDeleteEntries = userRole === 'ADMIN' || userRole === 'FINANCE' || userRole === 'SUPER_ADMIN';

  // Org & Policy rules state
  const [appName, setAppName] = useState(branding.appName || 'SnapNPay');
  const [orgName, setOrgName] = useState(branding.organizationName);
  const [shortName, setShortName] = useState(branding.shortName || 'GoD');
  const [tagline, setTagline] = useState(branding.tagline);
  const [supportEmail, setSupportEmail] = useState(branding.supportEmail || '');
  const [websiteUrl, setWebsiteUrl] = useState(branding.websiteUrl || 'https://godreams.org/');
  const [logoUrl, setLogoUrl] = useState(branding.logoUrl || '');
  const [currencySymbol, setCurrencySymbol] = useState(branding.currencySymbol || '₹');
  const [primaryColor, setPrimaryColor] = useState(branding.primaryColor || '#fdbf08');
  const [secondaryColor, setSecondaryColor] = useState(branding.secondaryColor || '#314d7c');
  const [ocrMode, setOcrMode] = useState(branding.ocrMode || 'MANUAL');
  const [gpayPolicy, setGpayPolicy] = useState(branding.gpayPolicy || 'OPTIONAL');
  const [maxAmountInr, setMaxAmountInr] = useState(String(branding.maxAmountInr ?? 100000));
  const [maxFilesPerSub, setMaxFilesPerSub] = useState(String(branding.maxFilesPerSubmission ?? 5));
  const [maxFileMb, setMaxFileMb] = useState(String(branding.maxFileMb ?? 8));
  const [allowFutureDates, setAllowFutureDates] = useState(Boolean(branding.allowFutureDates));
  const [requireCciForTravel, setRequireCciForTravel] = useState(Boolean(branding.requireCciForTravel));
  const [requireProjectAdmin, setRequireProjectAdmin] = useState(Boolean(branding.requireProjectAdmin));
  const [workspaceSpreadsheetId, setWorkspaceSpreadsheetId] = useState(branding.workspaceSpreadsheetId || branding.spreadsheetUrl || '');
  const [workspaceDriveFolderId, setWorkspaceDriveFolderId] = useState(branding.workspaceDriveFolderId || branding.rootDriveFolderUrl || '');

  // Email Design, Logo & Notification state
  const ed = branding.emailDesign;
  const [emailLayout, setEmailLayout] = useState<WebEmailDesign['layoutStyle']>(ed?.layoutStyle || 'MODERN_CARD');
  const [emailHeaderColor, setEmailHeaderColor] = useState(ed?.headerColor || '#142847');
  const [emailButtonColor, setEmailButtonColor] = useState(ed?.buttonColor || '#142847');
  const [emailAccent, setEmailAccent] = useState(ed?.accentColor || '#ff8a45');
  const [emailCanvas, setEmailCanvas] = useState(ed?.canvasColor || '#fffcf8');
  const [emailFooter, setEmailFooter] = useState(
    ed?.footerNote || 'Retrying failed uploads or sheet syncs from SnapNPay never creates duplicate rows or duplicate Reimbursement IDs.'
  );
  const [emailLogoUrl, setEmailLogoUrl] = useState(ed?.logoUrl || '');
  const [emailShowLogo, setEmailShowLogo] = useState(ed?.showLogo ?? true);
  const [emailShowQuickLinks, setEmailShowQuickLinks] = useState(ed?.showQuickLinks ?? true);
  const [adminEmails, setAdminEmails] = useState(ed?.adminNotificationEmails || '');
  const [financeEmails, setFinanceEmails] = useState(ed?.financeNotificationEmails || '');
  const [failureEmails, setFailureEmails] = useState(ed?.failureNotificationEmails || '');
  const [notifySync, setNotifySync] = useState(ed?.notifyEmployeeOnSync ?? true);
  const [notifyMismatch, setNotifyMismatch] = useState(ed?.notifyAdminOnMismatch ?? true);
  const [notifyFailure, setNotifyFailure] = useState(ed?.notifyOnFailure ?? true);
  const [previewKind, setPreviewKind] = useState<'SYNCED' | 'FAILED'>('SYNCED');

  // Template editor state
  const [tplKey, setTplKey] = useState('SUBMISSION_SYNCED');
  const [tplEnabled, setTplEnabled] = useState(true);
  const [tplRecipients, setTplRecipients] = useState('EMPLOYEE');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');

  const [auditQuery, setAuditQuery] = useState('');

  // Sync form defaults when branding refreshes
  useEffect(() => {
    setAppName(branding.appName || 'SnapNPay');
    setOrgName(branding.organizationName || 'Guardians of Dreams');
    setShortName(branding.shortName || 'GoD');
    setTagline(branding.tagline || '');
    setSupportEmail(branding.supportEmail || '');
    setWebsiteUrl(branding.websiteUrl || 'https://godreams.org/');
    setLogoUrl(branding.logoUrl || '');
    setCurrencySymbol(branding.currencySymbol || '₹');
    setPrimaryColor(branding.primaryColor || '#fdbf08');
    setSecondaryColor(branding.secondaryColor || '#314d7c');
    setOcrMode(branding.ocrMode || 'MANUAL');
    setGpayPolicy(branding.gpayPolicy || 'OPTIONAL');
    setMaxAmountInr(String(branding.maxAmountInr ?? 100000));
    setMaxFilesPerSub(String(branding.maxFilesPerSubmission ?? 5));
    setMaxFileMb(String(branding.maxFileMb ?? 8));
    setAllowFutureDates(Boolean(branding.allowFutureDates));
    setRequireCciForTravel(Boolean(branding.requireCciForTravel));
    setRequireProjectAdmin(Boolean(branding.requireProjectAdmin));
    setWorkspaceSpreadsheetId(branding.workspaceSpreadsheetId || branding.spreadsheetUrl || '');
    setWorkspaceDriveFolderId(branding.workspaceDriveFolderId || branding.rootDriveFolderUrl || '');
    if (branding.emailDesign) {
      const d = branding.emailDesign;
      setEmailLayout(d.layoutStyle || 'MODERN_CARD');
      setEmailHeaderColor(d.headerColor || '#142847');
      setEmailButtonColor(d.buttonColor || '#142847');
      setEmailAccent(d.accentColor || '#ff8a45');
      setEmailCanvas(d.canvasColor || '#fffcf8');
      if (d.footerNote) setEmailFooter(d.footerNote);
      setEmailLogoUrl(d.logoUrl || '');
      setEmailShowLogo(d.showLogo ?? true);
      setEmailShowQuickLinks(d.showQuickLinks ?? true);
      setAdminEmails(d.adminNotificationEmails || '');
      setFinanceEmails(d.financeNotificationEmails || '');
      setFailureEmails(d.failureNotificationEmails || '');
      setNotifySync(d.notifyEmployeeOnSync ?? true);
      setNotifyMismatch(d.notifyAdminOnMismatch ?? true);
      setNotifyFailure(d.notifyOnFailure ?? true);
    }
  }, [branding]);

  useEffect(() => {
    const found = templates.find((t) => t.templateKey === tplKey);
    if (found) {
      setTplEnabled(Boolean(found.enabled));
      setTplRecipients(found.recipientsRule || 'EMPLOYEE');
      setTplSubject(found.subjectTemplate || '');
      setTplBody(found.bodyTemplate || '');
    }
  }, [tplKey, templates]);

  async function refreshTab(target: AdminSubTab = subTab, fullHealth = false) {
    setErr('');
    setTabLoading(true);
    try {
      if (target === 'USERS') {
        const r = await webApi.adminListUsers();
        const rows = r.items as WebUserFull[];
        setUsers(rows);
        writeWebCache('admin_users', rows);
      } else if (target === 'LISTS') {
        const r = await webApi.adminListLists();
        setLists(r.items);
        writeWebCache('admin_lists', r.items);
      } else if (target === 'EMAILS') {
        const r = await extendedWebApi.adminListEmailTemplates();
        setTemplates(r.items);
        writeWebCache('admin_tpls', r.items);
      } else if (target === 'ENTRIES') {
        const r = await webApi.listRecords({
          query: entrySearch,
          status: entryStatus,
          page: 1,
          pageSize: 200,
        });
        const rows = r.items as WebExpenseRecordFull[];
        setEntries(rows);
        setEntriesTotal(typeof (r as { total?: number }).total === 'number' ? (r as { total: number }).total : rows.length);
        if (!entrySearch && !entryStatus) writeWebCache('admin_entries', rows);
      } else if (target === 'AUDIT') {
        const r = await webApi.adminListAudits(1, auditQuery);
        setAudits(r.items);
        if (!auditQuery) writeWebCache('admin_audits', r.items);
      } else if (target === 'HEALTH') {
        const r = await extendedWebApi.adminGetHealth(fullHealth);
        setHealth(r.health);
        writeWebCache('admin_health', r.health);
      }

    } catch (e) {
      setErr(e instanceof Error ? e.message : `Unable to load ${target} data.`);
    } finally {
      setTabLoading(false);
    }
  }

  async function deleteEntry(record: WebExpenseRecordFull) {
    if (!canDeleteEntries || busyAction) return;
    const confirmed = window.confirm(
      `Permanently delete ${record.reimbursementId} from ${record.sheetName || 'its employee sheet'} and trash only its linked bills, payment proof, and comment photo? The audit log is retained.`
    );
    if (!confirmed) return;
    setBusyAction(`delete-${record.reimbursementId}`);
    setErr('');
    setMsg('');
    try {
      const result = await webApi.deleteRecord(record.reimbursementId);
      if (!result.deleted) throw new Error('The server did not confirm deletion.');
      setMsg(`Deleted ${record.reimbursementId} from its Sheet row and trashed its linked Drive files.`);
      await refreshTab('ENTRIES');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Delete failed.');
    } finally {
      setBusyAction('');
    }
  }

  useEffect(() => {
    void refreshTab(subTab);
  }, [subTab, auditQuery, entrySearch, entryStatus]);

  useEffect(() => {
    if (!msg) return;
    showSuccessPopup({ title: 'Saved & Synced', message: msg });
  }, [msg]);

  const liveEmailHtml = useMemo(() => {
    const safeOrg = escapeHtml(orgName || 'Guardians of Dreams');
    const safeApp = escapeHtml(appName || 'SnapNPay');
    const safeFoot = escapeHtml(emailFooter);
    const chosenLogo = (emailLogoUrl || logoUrl || '').trim();
    const logoTag = !emailShowLogo
      ? ''
      : chosenLogo
        ? `<img src="${escapeHtml(chosenLogo)}" alt="${safeOrg} Logo" style="width:42px;height:42px;border-radius:10px;background:#fff;padding:3px;object-fit:contain;" />`
        : `<div style="width:42px;height:42px;border-radius:10px;background:#fff;display:inline-flex;align-items:center;justify-content:center;padding:4px;">${GUARDIANS_UMBRELLA_SVG}</div>`;
    const isBanner = emailLayout === 'BANNER_HEADER';
    const isFail = previewKind === 'FAILED';
    const compactFont = emailLayout === 'COMPACT_EXEC' ? '12.5px' : '13.5px';

    const isYellowBtn = /fdbf08|f9b602|eab308|facc15|fef9c3|fde047|yellow/i.test(emailButtonColor);
    const btnTextColor = isYellowBtn ? '#142847' : '#ffffff';

    return `<!doctype html><html><body style="margin:0;padding:16px;background:${escapeHtml(emailCanvas)};font-family:'Merriweather',Georgia,Arial,sans-serif;font-size:${compactFont};color:#142847;">
      <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #CDD8E9;border-radius:${emailLayout === 'COMPACT_EXEC' ? '8px' : '14px'};overflow:hidden;">
        <div style="background:${escapeHtml(emailHeaderColor)};color:#fff;padding:18px 20px;${isBanner ? 'text-align:center;' : 'display:flex;align-items:center;gap:12px;'}">
          ${logoTag ? `<div style="${isBanner ? 'margin:0 auto 8px;display:inline-block;' : ''}">${logoTag}</div>` : ''}
          <div>
            <div style="font-size:18px;font-weight:800;">${safeApp} • ${safeOrg}</div>
            <div style="font-size:12px;opacity:.9;margin-top:2px;">${isFail ? 'Submission Failure & Recovery Alert' : 'Expense Synced Confirmation (Live Preview)'}</div>
          </div>
        </div>
        ${isBanner ? `<div style="height:5px;background:${escapeHtml(emailAccent)};"></div>` : ''}
        <div style="padding:18px 20px;">
          <span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;background:${isFail ? '#FEE2E2' : '#DCFCE7'};color:${isFail ? '#991B1B' : '#166534'};">${isFail ? 'FAILED_RETRYABLE' : 'SYNCED'}</span>
          <h3 style="margin:10px 0 12px;font-size:16px;color:#142847;">${isFail ? 'Temporary issue syncing your claim' : 'Your expense was safely recorded in Google Sheet'}</h3>
          <table width="100%" cellspacing="0" cellpadding="6" style="border:1px solid #CDD8E9;border-collapse:collapse;font-size:13px;">
            <tr><td style="border-bottom:1px solid #CDD8E9;color:#575757;">Claim ID</td><td style="border-bottom:1px solid #CDD8E9;font-weight:700;">RNP-20261210-PREVIEW</td></tr>
            <tr><td style="border-bottom:1px solid #CDD8E9;color:#575757;">Amount</td><td style="border-bottom:1px solid #CDD8E9;font-weight:700;">${escapeHtml(currencySymbol)}450.00</td></tr>
            <tr><td style="color:#575757;">Sheet &amp; Drive</td><td style="font-weight:700;">Vishwajeet (Row 5) • Receipt + Comment Photo Linked</td></tr>
          </table>
          ${isFail ? `<div style="margin-top:12px;padding:10px 12px;background:#FFFCF8;border-left:4px solid ${escapeHtml(emailAccent)};font-size:12.5px;"><strong>Why it happened / Issue:</strong> Google Workspace took longer than expected or had a temporary sync error. Your bills and expense are safe — tap Retry Sync in SnapNPay without creating duplicate rows.</div>` : ''}
          ${emailShowQuickLinks ? `<div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;">
            <a href="#" style="display:inline-block;background:${escapeHtml(emailButtonColor)};color:${btnTextColor};text-decoration:none;padding:9px 14px;border-radius:8px;font-weight:700;font-size:12.5px;">Open SnapNPay Portal</a>
            <a href="#" style="display:inline-block;background:#fff;color:${escapeHtml(emailHeaderColor)};border:1px solid #CDD8E9;text-decoration:none;padding:8px 12px;border-radius:8px;font-weight:700;font-size:12.5px;">Open Google Sheet</a>
            <a href="#" style="display:inline-block;background:#fff;color:${escapeHtml(emailHeaderColor)};border:1px solid #CDD8E9;text-decoration:none;padding:8px 12px;border-radius:8px;font-weight:700;font-size:12.5px;">View Comment Photo</a>
          </div>` : ''}
        </div>
        <div style="padding:12px 20px;background:#FFFCF8;border-top:1px solid #CDD8E9;font-size:11.5px;color:#575757;">${safeFoot}</div>
      </div>
    </body></html>`;
  }, [orgName, appName, emailFooter, emailLogoUrl, logoUrl, emailShowLogo, emailShowQuickLinks, emailLayout, previewKind, emailHeaderColor, emailButtonColor, emailAccent, emailCanvas, currencySymbol]);

  const filteredLists = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return lists.filter((o) => {
      if (listFilterField && o.field !== listFilterField) return false;
      if (q && !`${o.field} ${o.value} ${o.displayLabel || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [lists, listFilterField, listSearch]);

  const tabs: Array<{ id: AdminSubTab; label: string; icon: JSX.Element }> = [
    ...(isOwnerVishwajeet ? [{ id: 'AI_OPS' as AdminSubTab, label: 'AI Operations', icon: <Bot size={14} /> }] : []),
    { id: 'USERS', label: 'Users', icon: <Users size={14} /> },
    { id: 'LISTS', label: 'Dropdown Lists', icon: <ListChecks size={14} /> },
    { id: 'ORG', label: 'Org & Rules', icon: <Settings size={14} /> },
    { id: 'EMAILS', label: 'Emails & Alerts', icon: <Mail size={14} /> },
    { id: 'ENTRIES', label: 'All Expenses', icon: <Sheet size={14} /> },
    { id: 'AUDIT', label: 'Activity Log', icon: <Activity size={14} /> },
    { id: 'HEALTH', label: 'System Health', icon: <HeartPulse size={14} /> },
  ];

  async function saveOrgAndEmailSettings(overrideFields?: Partial<WebEmailDesign>) {
    setBusyAction('save_branding');
    setErr('');
    setMsg('');
    try {
      await extendedWebApi.adminUpdateBrandingFull({
        appName,
        organizationName: orgName,
        shortName,
        tagline,
        supportEmail,
        websiteUrl,
        logoUrl,
        currencySymbol,
        primaryColor,
        secondaryColor,
        ocrMode,
        gpayPolicy,
        maxAmountInr: Number(maxAmountInr) || 100000,
        maxFilesPerSubmission: Number(maxFilesPerSub) || 5,
        maxFileMb: Number(maxFileMb) || 8,
        allowFutureDates,
        requireCciForTravel,
        requireProjectAdmin,
        ...(workspaceSpreadsheetId.trim() ? { workspaceSpreadsheetId: workspaceSpreadsheetId.trim() } : {}),
        ...(workspaceDriveFolderId.trim() ? { workspaceDriveFolderId: workspaceDriveFolderId.trim() } : {}),
        emailDesign: {
          layoutStyle: emailLayout,
          headerColor: overrideFields?.headerColor || emailHeaderColor,
          buttonColor: overrideFields?.buttonColor || emailButtonColor,
          accentColor: overrideFields?.accentColor || emailAccent,
          canvasColor: overrideFields?.canvasColor || emailCanvas,
          footerNote: emailFooter,
          logoUrl: emailLogoUrl,
          showLogo: emailShowLogo,
          showQuickLinks: emailShowQuickLinks,
          adminNotificationEmails: adminEmails,
          financeNotificationEmails: financeEmails,
          failureNotificationEmails: failureEmails,
          notifyEmployeeOnSync: notifySync,
          notifyAdminOnMismatch: notifyMismatch,
          notifyOnFailure: notifyFailure,
        },
      });
      setMsg('Settings saved to Google Sheet and automatically synced across Web, Android, and iOS.');
      onConfigMutated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to save settings.');
    } finally {
      setBusyAction('');
    }
  }

  return (
    <div>
      <div className="card">
        <div className="toolbar-row" style={{ marginBottom: 12 }}>
          <div>
            <h2 className="font-display text-lg font-extrabold text-[#142847] sm:text-xl">Admin Control Center</h2>
            <div style={{ fontSize: 13, color: 'var(--muted)' }}>
              {isOwnerVishwajeet
                ? 'Manage AI Operations, users, Sheet tabs, Drive folders, expense rules, emails & health checks.'
                : 'Manage users, Sheet tabs, Drive folders, expense rules, emails & health checks.'}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {branding.spreadsheetUrl ? (
              <a className="btn btn-secondary min-h-[44px]" href={branding.spreadsheetUrl} target="_blank" rel="noreferrer">
                <Sheet size={15} /> Sheet
              </a>
            ) : null}
            {branding.rootDriveFolderUrl ? (
              <a className="btn btn-secondary min-h-[44px]" href={branding.rootDriveFolderUrl} target="_blank" rel="noreferrer">
                <FolderOpen size={15} /> Drive
              </a>
            ) : null}
            <button className="btn btn-secondary min-h-[44px]" onClick={() => void refreshTab(subTab)}>
              <RefreshCw size={15} className={tabLoading ? 'snp-spin' : ''} /> {tabLoading ? 'Refreshing…' : 'Reload'}
            </button>
          </div>
        </div>

        <div className="nav-pills">
          {tabs.map((t) => (
            <button key={t.id} className={`nav-btn ${subTab === t.id ? 'active' : ''}`} onClick={() => setSubTab(t.id)}>
              {t.icon} {t.label}
            </button>
          ))}
        </div>
        {err ? <div className="badge badge-err" style={{ marginTop: 10, padding: '8px 12px', borderRadius: 10 }}>{err}</div> : null}
        {msg ? <div className="badge badge-ok" style={{ marginTop: 10, padding: '8px 12px', borderRadius: 10 }}>{msg}</div> : null}
      </div>

      {subTab === 'AI_OPS' && isOwnerVishwajeet ? <AiOperationsView /> : null}

      {subTab === 'USERS' ? (
        <div className="grid-2">
          <div className="card">
            <h3 className="card-title">Add / Edit Staff User</h3>
            <div className="info-callout" style={{ marginBottom: 12 }}>
              If a user&apos;s Google Sheet tab does not exist yet, SnapNPay creates it automatically from your template on their first claim (or via <strong>Repair All Sheets</strong> in System Health).
            </div>
            <div className="field">
              <label>Quick Select / Auto-fill Staff Member</label>
              <select
                className="select"
                onChange={(e) => {
                  const key = e.target.value.toLowerCase();
                  if (!key) return;
                  const formattedName = key.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
                  setUName(formattedName);
                  setUSheet(formattedName);
                  const known = KNOWN_USER_FOLDER_MAPS[key];
                  if (known) {
                    setUEmail(known.email);
                    setUFolder(known.billsFolderId);
                    setUNotesFolder(known.notesFolderId);
                  } else {
                    if (!uEmail) setUEmail(`${key.replace(/\s+/g, '')}@godreams.org`);
                  }
                }}
              >
                <option value="">-- Select staff member to auto-fill details --</option>
                {Object.keys(KNOWN_USER_FOLDER_MAPS).map((k) => (
                  <option key={k} value={k}>
                    {k.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')} ({KNOWN_USER_FOLDER_MAPS[k].email})
                  </option>
                ))}
              </select>
            </div>
            <div className="field"><label>Work Email *</label><input className="input" value={uEmail} onChange={(e) => setUEmail(e.target.value)} placeholder="name@godreams.org" /></div>
            <div className="field"><label>Full Name *</label><input className="input" value={uName} onChange={(e) => setUName(e.target.value)} /></div>
            <div className="field">
              <label>Role</label>
              <select className="select" value={uRole} onChange={(e) => setURole(e.target.value)}>
                {['EMPLOYEE', 'VIEWER', 'MANAGER', 'FINANCE', 'ADMIN', 'SUPER_ADMIN'].map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
            <div className="field"><label>Sheet Tab Name</label><input className="input" value={uSheet} onChange={(e) => setUSheet(e.target.value)} placeholder="e.g. Vishwajeet" /></div>
            <div className="field"><label>Bills Drive Folder ID (or URL)</label><input className="input" value={uFolder} onChange={(e) => setUFolder(e.target.value)} placeholder="Paste Bills folder ID or link" /></div>
            <div className="field"><label>GPay / Notes Folder ID (or URL)</label><input className="input" value={uNotesFolder} onChange={(e) => setUNotesFolder(e.target.value)} placeholder="Paste Notes folder ID or link" /></div>
            <div className="field"><label>Default Project (Autofill)</label><input className="input" value={uProject} onChange={(e) => setUProject(e.target.value)} placeholder="Optional project default" /></div>
            <div className="field">
              <label>Sign-In Password (Optional • min 6 chars)</label>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type={showUPassword ? 'text' : 'password'}
                  className="input"
                  value={uPassword}
                  onChange={(e) => setUPassword(e.target.value)}
                  placeholder="Leave blank to keep unchanged / use Reset Password"
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 40, padding: '0 10px' }}
                  aria-label={showUPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowUPassword((v) => !v)}
                >
                  {showUPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>
                Stored securely in Firebase Authentication only (never written to Google Sheet).
              </div>
            </div>
            <div className="toggle-row">
              <span>Account Active (can sign in &amp; sync)</span>
              <input type="checkbox" checked={uActive} onChange={(e) => setUActive(e.target.checked)} />
            </div>
            <button
              className="btn btn-primary"
              disabled={busyAction === 'save_user'}
              onClick={async () => {
                setErr('');
                setMsg('');
                if (!uEmail.trim() || !uEmail.includes('@')) {
                  setErr('Enter a valid Work Email before saving.');
                  return;
                }
                if (!uName.trim()) {
                  setErr('Enter Full Name before saving.');
                  return;
                }
                if (uPassword && uPassword.length < 6) {
                  setErr('Password must be at least 6 characters.');
                  return;
                }
                setBusyAction('save_user');
                try {
                  await webApi.adminSaveUser({
                    oldEmail: editingOldEmail || uEmail,
                    email: uEmail,
                    name: uName,
                    role: uRole,
                    sheetName: uSheet,
                    driveFolderId: uFolder,
                    notesFolderId: uNotesFolder,
                    defaultProject: uProject,
                    ...(uPassword ? { password: uPassword } : {}),
                    active: uActive,
                  });
                  const hadPassword = Boolean(uPassword);
                  setUEmail('');
                  setEditingOldEmail('');
                  setUName('');
                  setUSheet('');
                  setUFolder('');
                  setUNotesFolder('');
                  setUProject('');
                  setUPassword('');
                  setUActive(true);
                  setMsg(
                    hadPassword
                      ? 'User & password saved in Firebase Auth and synced across Web, Android, and iOS.'
                      : 'User saved & synced across Web, Android, and iOS.'
                  );
                  await refreshTab('USERS');
                  onConfigMutated();
                } catch (e) {
                  setErr(e instanceof Error ? e.message : 'Unable to save user.');
                } finally {
                  setBusyAction('');
                }
              }}
            >
              {busyAction === 'save_user' ? 'Saving…' : 'Save User'}
            </button>
          </div>

          <div className="card">
            <div className="toolbar-row" style={{ marginBottom: 10, gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <div>
                <h3 className="card-title" style={{ marginBottom: 2 }}>Organization Users ({users.length})</h3>
                <div className="muted" style={{ fontSize: 12 }}>
                  Auto-provisions <code>Assets</code>, <code>Logs</code>, <code>Gpay-Proofs_Notes</code>, <code>brand</code>, <code>bills/&lt;User&gt;</code> &amp; Sheet tabs safely (no duplicates, never deletes history).
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={Boolean(busyAction)}
                  onClick={async () => {
                    setErr('');
                    setMsg('');
                    setBusyAction('verify_prov');
                    try {
                      const res = await webApi.adminProvisionWorkspace(true);
                      setProvReport(res.result);
                      setMsg(`Verified ${res.result.summary?.totalUsers ?? 0} user mappings (${res.result.summary?.missingCount ?? 0} missing, ${res.result.summary?.ambiguousCount ?? 0} ambiguous).`);
                    } catch (e) {
                      setErr(e instanceof Error ? e.message : 'Unable to verify Drive & Sheet mappings.');
                    } finally {
                      setBusyAction('');
                    }
                  }}
                >
                  {busyAction === 'verify_prov' ? 'Verifying…' : 'Verify Drive & Sheet'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={Boolean(busyAction)}
                  onClick={async () => {
                    setErr('');
                    setMsg('');
                    setBusyAction('run_prov');
                    try {
                      const res = await webApi.adminProvisionWorkspace(false);
                      setProvReport(res.result);
                      setMsg(`Provisioned folders & Sheet tabs: ${res.result.summary?.readyCount ?? 0}/${res.result.summary?.totalUsers ?? 0} users ready.`);
                      await refreshTab('USERS');
                      onConfigMutated();
                    } catch (e) {
                      setErr(e instanceof Error ? e.message : 'Unable to provision missing folders/tabs.');
                    } finally {
                      setBusyAction('');
                    }
                  }}
                >
                  {busyAction === 'run_prov' ? 'Provisioning…' : 'Provision Missing Folders & Tabs'}
                </button>
              </div>
            </div>
            {provReport ? (
              <div style={{ marginBottom: 14, padding: 12, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--surface-2)', fontSize: 12.5 }}>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>
                  {provReport.dryRun ? 'Verification Report (Dry Run)' : 'Provisioning Complete'} • Root: {provReport.root?.name || 'SnapNPay'} ({provReport.root?.status || 'PASS'})
                </div>
                {provReport.topLevel ? (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                    {Object.entries(provReport.topLevel).map(([k, v]) => (
                      <span
                        key={k}
                        className={`badge ${v.status === 'PASS' || v.status === 'CREATED' ? 'badge-ok' : v.status === 'AMBIGUOUS' ? 'badge-err' : 'badge-warn'}`}
                      >
                        {k}: {v.status}
                      </span>
                    ))}
                  </div>
                ) : null}
                {provReport.users && provReport.users.length > 0 ? (
                  <div style={{ display: 'grid', gap: 4, maxHeight: 180, overflowY: 'auto' }}>
                    {provReport.users.map((ur) => (
                      <div key={ur.email} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, borderBottom: '1px solid var(--border)', paddingBottom: 4 }}>
                        <span><strong>{ur.name}</strong> ({ur.sheetName})</span>
                        <span>
                          Sheet: <strong>{ur.sheetStatus}</strong> • Bills: <strong>{ur.billsFolder.status}</strong> • Notes: <strong>{ur.notesFolder.status}</strong>
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="table-scroll hidden md:block">
              <table className="data-table">
                <thead>
                  <tr><th>Name</th><th>Role</th><th>Links</th><th>Status</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.userId}>
                      <td>
                        <strong>{u.name}</strong>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>{u.email}</div>
                        {u.sheetName ? <div style={{ fontSize: 11.5, color: 'var(--secondary)' }}>Tab: {u.sheetName}</div> : null}
                      </td>
                      <td>{u.role}</td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {u.sheetUrl ? (
                            <a href={u.sheetUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12, fontWeight: 700 }}>
                              Sheet Tab ↗
                            </a>
                          ) : <span style={{ fontSize: 12, color: 'var(--muted)' }}>No Sheet</span>}
                          {u.driveFolderUrl ? (
                            <a href={u.driveFolderUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12, fontWeight: 700 }}>
                              Bills Folder ↗
                            </a>
                          ) : <span style={{ fontSize: 12, color: 'var(--muted)' }}>No Bills</span>}
                          {u.notesFolderUrl ? (
                            <a href={u.notesFolderUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12, fontWeight: 700 }}>
                              Notes Folder ↗
                            </a>
                          ) : null}
                        </div>
                      </td>
                      <td><span className={`badge ${u.active ? 'badge-ok' : 'badge-err'}`}>{u.active ? 'ACTIVE' : 'DISABLED'}</span></td>
                      <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          className="btn btn-secondary"
                          style={{ minHeight: 38, padding: '4px 10px' }}
                          onClick={() => {
                            setUEmail(u.email);
                            setEditingOldEmail(u.email);
                            setUName(u.name);
                            setURole(u.role);
                            setUSheet(u.sheetName || '');
                            setUFolder(u.driveFolderId || '');
                            setUNotesFolder(u.notesFolderId || '');
                            setUProject(u.defaultProject || '');
                            setUActive(Boolean(u.active));
                          }}
                        >
                          Edit
                        </button>
                        <button
                          className="btn btn-secondary"
                          style={{ minHeight: 38, padding: '4px 10px' }}
                          disabled={!u.active}
                          onClick={async () => {
                            try {
                              const res = await webApi.adminSendPasswordReset(u.email);
                              if (res.clientTriggerRequired) await sendWebPasswordReset(u.email);
                              setMsg(`Password reset email sent to ${u.email}.`);
                            } catch (e) {
                              setErr(e instanceof Error ? e.message : 'Unable to send reset.');
                            }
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

            <div className="grid gap-3 md:hidden">
              {users.map((u) => (
                <div key={u.userId} className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <strong className="block truncate text-sm text-[#142847]">{u.name}</strong>
                      <div className="truncate text-xs text-slate-500">{u.email}</div>
                      {u.sheetName ? <div className="mt-0.5 text-xs font-medium text-slate-600">Tab: {u.sheetName}</div> : null}
                    </div>
                    <span className={`badge ${u.active ? 'badge-ok' : 'badge-err'}`}>{u.role}</span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-3 text-xs font-bold">
                    {u.sheetUrl ? <a href={u.sheetUrl} target="_blank" rel="noreferrer">Open Sheet ↗</a> : null}
                    {u.driveFolderUrl ? <a href={u.driveFolderUrl} target="_blank" rel="noreferrer">Open Drive ↗</a> : null}
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      className="btn btn-secondary min-h-[44px] flex-1 text-xs"
                      onClick={() => {
                        setUEmail(u.email);
                        setUName(u.name);
                        setURole(u.role);
                        setUSheet(u.sheetName || '');
                        setUFolder(u.driveFolderId || '');
                        setUProject(u.defaultProject || '');
                        setUActive(Boolean(u.active));
                      }}
                    >
                      Edit User
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary min-h-[44px] flex-1 text-xs"
                      disabled={!u.active}
                      onClick={async () => {
                        try {
                          const res = await webApi.adminSendPasswordReset(u.email);
                          if (res.clientTriggerRequired) await sendWebPasswordReset(u.email);
                          setMsg(`Password reset email sent to ${u.email}.`);
                        } catch (e) {
                          setErr(e instanceof Error ? e.message : 'Unable to send reset.');
                        }
                      }}
                    >
                      Reset Pass
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {subTab === 'LISTS' ? (
        <div className="grid-2">
          <div className="card">
            <h3 className="card-title">{editingListId ? 'Edit Dropdown Option' : 'Add Dropdown Option'}</h3>
            <div className="info-callout" style={{ marginBottom: 12 }}>
              Add, rename, reorder, disable, or delete options for any form step. Changes sync across <strong>Web, Android, iOS, and Google Sheet</strong>. Options already used on past claims are protected from deletion (disable them instead).
            </div>
            <div className="field">
              <label>Field</label>
              <select className="select" value={lField} onChange={(e) => setLField(e.target.value)} disabled={Boolean(editingListId)}>
                {['Type of expense', 'Location', 'CCI Name', 'Mode of transport', 'Project/Admin'].map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Option Value *</label>
              <input className="input" value={lValue} onChange={(e) => setLValue(e.target.value)} placeholder="Enter exact sheet value…" />
            </div>
            <div className="field">
              <label>Display Label (Optional)</label>
              <input className="input" value={lLabel} onChange={(e) => setLLabel(e.target.value)} placeholder="Blank uses same text as Value" />
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                className="btn btn-primary"
                disabled={busyAction === 'save-list'}
                onClick={async () => {
                  if (!lValue.trim()) {
                    setErr('Option Value is required.');
                    return;
                  }
                  setErr('');
                  setMsg('');
                  setBusyAction('save-list');
                  try {
                    const cleanVal = lValue.trim();
                    const cleanLbl = lLabel.trim() || cleanVal;
                    if (editingListId) {
                      await webApi.adminEditDropdown(editingListId, {
                        value: cleanVal,
                        displayLabel: cleanLbl,
                      });
                      setMsg('Dropdown option updated & synced across Web, Android, iOS, and Sheet.');
                      showSuccessPopup({ title: 'Option Updated', message: `${lField}: ${cleanLbl}` });
                    } else {
                      await webApi.adminSaveDropdown({
                        field: lField,
                        value: cleanVal,
                        displayLabel: cleanLbl,
                        active: true,
                      });
                      setMsg('Dropdown added & synced to Web, Android, iOS, and Sheet.');
                      showSuccessPopup({ title: 'Option Added', message: `${lField}: ${cleanLbl}` });
                    }
                    setEditingListId(null);
                    setLValue('');
                    setLLabel('');
                    await refreshTab('LISTS');
                    onConfigMutated();
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : 'Failed to save dropdown option.');
                  } finally {
                    setBusyAction('');
                  }
                }}
              >
                {busyAction === 'save-list' ? 'Saving…' : editingListId ? 'Save Changes' : 'Add Option'}
              </button>
              {editingListId ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setEditingListId(null);
                    setLValue('');
                    setLLabel('');
                  }}
                >
                  Cancel Edit
                </button>
              ) : null}
            </div>
          </div>
          <div className="card">
            <div className="toolbar-row" style={{ marginBottom: 10 }}>
              <h3 className="card-title" style={{ marginBottom: 0 }}>Dropdown Options ({filteredLists.length} of {lists.length})</h3>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {lists.filter((x) => x.active).length === 0 ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ minHeight: 38, padding: '4px 12px', fontSize: 12.5 }}
                    disabled={busyAction === 'seed-starter-lists'}
                    onClick={async () => {
                      setErr('');
                      setMsg('');
                      setBusyAction('seed-starter-lists');
                      try {
                        const starter: Array<[string, string]> = [
                          ['Type of expense', 'Accommodation'],
                          ['Type of expense', 'Food Allowance'],
                          ['Type of expense', 'Intercity Travel'],
                          ['Type of expense', 'Intracity Travel'],
                          ['Type of expense', 'Worshop / Trainings'],
                          ['Location', 'BLR'],
                          ['Location', 'CHN'],
                          ['Location', 'COK'],
                          ['Location', 'DEL'],
                          ['Location', 'HYD'],
                          ['Location', 'KOL'],
                          ['Location', 'MUM'],
                          ['Mode of transport', 'App-based'],
                          ['Mode of transport', 'Local'],
                          ['Mode of transport', 'Scooter'],
                          ['Project/Admin', 'CAP (all direct & indirect CAP expenses)'],
                          ['Project/Admin', 'Project Ops (Scholastic, Financial Aid, Ops Lite)'],
                          ['Project/Admin', "COO's Office (Office Admin, Finance, Facilities)"],
                          ['Project/Admin', 'Fundraising & Partnerships'],
                        ];
                        for (const [f, v] of starter) {
                          await webApi.adminSaveDropdown({ field: f, value: v, displayLabel: v, active: true });
                        }
                        await refreshTab('LISTS');
                        onConfigMutated();
                        setMsg(`Loaded ${starter.length} starter dropdown options and synced across Web, Android, iOS, and Sheet.`);
                        showSuccessPopup({ title: 'Starter Options Loaded', message: `${starter.length} options saved to SnapNPay_Lists.` });
                      } catch (e) {
                        setErr(e instanceof Error ? e.message : 'Unable to load starter options.');
                      } finally {
                        setBusyAction('');
                      }
                    }}
                  >
                    {busyAction === 'seed-starter-lists' ? 'Loading…' : 'Load Starter Options'}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 38, padding: '4px 12px', fontSize: 12.5 }}
                  disabled={busyAction === 'sync-lists'}
                  onClick={async () => {
                    setErr('');
                    setMsg('');
                    setBusyAction('sync-lists');
                    try {
                      await extendedWebApi.adminRepairSheets(false);
                      await refreshTab('LISTS');
                      onConfigMutated();
                      setMsg('Dropdowns synced & repaired from Google Sheet.');
                      showSuccessPopup({ title: 'Lists Synced', message: 'Normalized and imported options from your Google Sheet.' });
                    } catch (e) {
                      setErr(e instanceof Error ? e.message : 'Unable to sync dropdowns from Sheet.');
                    } finally {
                      setBusyAction('');
                    }
                  }}
                >
                  <RefreshCw size={13} className={busyAction === 'sync-lists' ? 'snp-spin' : ''} />
                  {busyAction === 'sync-lists' ? 'Syncing…' : 'Sync & Repair from Sheet'}
                </button>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              <select className="select" style={{ flex: '1 1 170px' }} value={listFilterField} onChange={(e) => setListFilterField(e.target.value)}>
                <option value="">All Fields</option>
                {['Type of expense', 'Location', 'CCI Name', 'Mode of transport', 'Project/Admin'].map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
              <div style={{ flex: '1 1 200px', position: 'relative' }}>
                <Search size={15} style={{ position: 'absolute', left: 10, top: 14, color: 'var(--muted)' }} />
                <input className="input" style={{ paddingLeft: 32 }} value={listSearch} onChange={(e) => setListSearch(e.target.value)} placeholder="Search options…" />
              </div>
            </div>
            <div className="table-scroll hidden md:block">
              <table className="data-table">
                <thead><tr><th>Field</th><th>Label</th><th>Status</th><th>Controls</th></tr></thead>
                <tbody>
                  {filteredLists.map((o) => {
                    const toggling = busyAction === `toggle-${o.id}`;
                    const reordering = busyAction === `reorder-${o.id}`;
                    const deleting = busyAction === `delete-${o.id}`;
                    const rowBusy = toggling || reordering || deleting;
                    return (
                    <tr key={o.id}>
                      <td>{o.field}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{o.displayLabel || o.value}</div>
                        {o.displayLabel && o.displayLabel !== o.value ? (
                          <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>Sheet value: {o.value}</div>
                        ) : null}
                      </td>
                      <td>
                        <span className={`badge ${rowBusy ? 'badge-warn' : o.active ? 'badge-ok' : 'badge-warn'}`}>
                          {toggling ? (o.active ? 'DISABLING…' : 'ENABLING…') : o.active ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ minHeight: 36, padding: '4px 10px' }}
                            disabled={rowBusy}
                            onClick={() => {
                              setEditingListId(o.id);
                              setLField(o.field);
                              setLValue(o.value);
                              setLLabel(o.displayLabel || o.value);
                              setErr('');
                              setMsg('');
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className={`btn ${o.active ? 'btn-secondary' : 'btn-primary'}`}
                            style={{ minHeight: 36, padding: '4px 10px' }}
                            disabled={rowBusy}
                            onClick={async () => {
                              const nextActive = !o.active;
                              setErr('');
                              setBusyAction(`toggle-${o.id}`);
                              try {
                                await webApi.adminEditDropdown(o.id, { active: nextActive });
                                setLists((prev) => prev.map((x) => (x.id === o.id ? { ...x, active: nextActive } : x)));
                                await refreshTab('LISTS');
                                onConfigMutated();
                                showSuccessPopup({
                                  title: nextActive ? 'Option Enabled' : 'Option Disabled',
                                  message: `${o.field}: ${o.displayLabel || o.value}`,
                                });
                              } catch (e) {
                                setErr(e instanceof Error ? e.message : 'Status update failed.');
                              } finally {
                                setBusyAction('');
                              }
                            }}
                          >
                            {toggling ? (
                              <><RefreshCw size={13} className="snp-spin" /> {o.active ? 'Disabling…' : 'Enabling…'}</>
                            ) : (
                              o.active ? 'Disable' : 'Enable'
                            )}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ minHeight: 36, padding: '4px 8px' }}
                            title="Move Up"
                            disabled={rowBusy}
                            onClick={async () => {
                              setErr('');
                              setBusyAction(`reorder-${o.id}`);
                              try {
                                await webApi.adminReorderDropdown(o.id, 'UP');
                                await refreshTab('LISTS');
                                onConfigMutated();
                              } catch (e) {
                                setErr(e instanceof Error ? e.message : 'Reorder failed.');
                              } finally {
                                setBusyAction('');
                              }
                            }}
                          >
                            {reordering ? <RefreshCw size={13} className="snp-spin" /> : '↑'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ minHeight: 36, padding: '4px 8px' }}
                            title="Move Down"
                            disabled={rowBusy}
                            onClick={async () => {
                              setErr('');
                              setBusyAction(`reorder-${o.id}`);
                              try {
                                await webApi.adminReorderDropdown(o.id, 'DOWN');
                                await refreshTab('LISTS');
                                onConfigMutated();
                              } catch (e) {
                                setErr(e instanceof Error ? e.message : 'Reorder failed.');
                              } finally {
                                setBusyAction('');
                              }
                            }}
                          >
                            {reordering ? <RefreshCw size={13} className="snp-spin" /> : '↓'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ minHeight: 36, padding: '4px 10px', color: '#991B1B', borderColor: '#FECACA' }}
                            disabled={rowBusy}
                            onClick={async () => {
                              if (!window.confirm(`Permanently delete "${o.displayLabel || o.value}" from ${o.field}?`)) return;
                              setErr('');
                              setBusyAction(`delete-${o.id}`);
                              try {
                                await webApi.adminDeleteDropdown(o.id);
                                setLists((prev) => prev.filter((x) => x.id !== o.id));
                                setMsg(`Deleted "${o.displayLabel || o.value}".`);
                                await refreshTab('LISTS');
                                onConfigMutated();
                              } catch (e) {
                                setErr(e instanceof Error ? e.message : 'Delete failed (disable used options instead).');
                              } finally {
                                setBusyAction('');
                              }
                            }}
                          >
                            {deleting ? <RefreshCw size={13} className="snp-spin" /> : <Trash2 size={14} />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                  })}
                </tbody>
              </table>
            </div>
            <div className="grid gap-2.5 md:hidden">
              {filteredLists.map((o) => {
                const toggling = busyAction === `toggle-${o.id}`;
                const reordering = busyAction === `reorder-${o.id}`;
                const deleting = busyAction === `delete-${o.id}`;
                const rowBusy = toggling || reordering || deleting;
                return (
                <div key={o.id} className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold uppercase text-slate-500">{o.field}</div>
                      <div className="truncate text-sm font-bold text-[#142847]">{o.displayLabel || o.value}</div>
                    </div>
                    <span className={`badge ${rowBusy ? 'badge-warn' : o.active ? 'badge-ok' : 'badge-warn'}`}>
                      {toggling ? (o.active ? 'DISABLING…' : 'ENABLING…') : o.active ? 'ACTIVE' : 'DISABLED'}
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      className="btn btn-secondary min-h-[38px] px-3 text-xs"
                      disabled={rowBusy}
                      onClick={() => {
                        setEditingListId(o.id);
                        setLField(o.field);
                        setLValue(o.value);
                        setLLabel(o.displayLabel || o.value);
                        setErr('');
                        setMsg('');
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className={`btn ${o.active ? 'btn-secondary' : 'btn-primary'} min-h-[38px] px-3 text-xs`}
                      disabled={rowBusy}
                      onClick={async () => {
                        const nextActive = !o.active;
                        setErr('');
                        setBusyAction(`toggle-${o.id}`);
                        try {
                          await webApi.adminEditDropdown(o.id, { active: nextActive });
                          setLists((prev) => prev.map((x) => (x.id === o.id ? { ...x, active: nextActive } : x)));
                          await refreshTab('LISTS');
                          onConfigMutated();
                          showSuccessPopup({
                            title: nextActive ? 'Option Enabled' : 'Option Disabled',
                            message: `${o.field}: ${o.displayLabel || o.value}`,
                          });
                        } catch (e) {
                          setErr(e instanceof Error ? e.message : 'Status update failed.');
                        } finally {
                          setBusyAction('');
                        }
                      }}
                    >
                      {toggling ? (
                        <><RefreshCw size={12} className="snp-spin" /> {o.active ? 'Disabling…' : 'Enabling…'}</>
                      ) : (
                        o.active ? 'Disable' : 'Enable'
                      )}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary min-h-[38px] px-2.5 text-xs"
                      disabled={rowBusy}
                      onClick={async () => {
                        setErr('');
                        setBusyAction(`reorder-${o.id}`);
                        try {
                          await webApi.adminReorderDropdown(o.id, 'UP');
                          await refreshTab('LISTS');
                          onConfigMutated();
                        } catch (e) {
                          setErr(e instanceof Error ? e.message : 'Reorder failed.');
                        } finally {
                          setBusyAction('');
                        }
                      }}
                    >
                      {reordering ? <RefreshCw size={12} className="snp-spin" /> : '↑'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary min-h-[38px] px-2.5 text-xs"
                      disabled={rowBusy}
                      onClick={async () => {
                        setErr('');
                        setBusyAction(`reorder-${o.id}`);
                        try {
                          await webApi.adminReorderDropdown(o.id, 'DOWN');
                          await refreshTab('LISTS');
                          onConfigMutated();
                        } catch (e) {
                          setErr(e instanceof Error ? e.message : 'Reorder failed.');
                        } finally {
                          setBusyAction('');
                        }
                      }}
                    >
                      {reordering ? <RefreshCw size={12} className="snp-spin" /> : '↓'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary min-h-[38px] px-3 text-xs"
                      style={{ color: '#991B1B', borderColor: '#FECACA' }}
                      disabled={rowBusy}
                      onClick={async () => {
                        if (!window.confirm(`Permanently delete "${o.displayLabel || o.value}" from ${o.field}?`)) return;
                        setErr('');
                        setBusyAction(`delete-${o.id}`);
                        try {
                          await webApi.adminDeleteDropdown(o.id);
                          setLists((prev) => prev.filter((x) => x.id !== o.id));
                          setMsg(`Deleted "${o.displayLabel || o.value}".`);
                          await refreshTab('LISTS');
                          onConfigMutated();
                        } catch (e) {
                          setErr(e instanceof Error ? e.message : 'Delete failed (disable used options instead).');
                        } finally {
                          setBusyAction('');
                        }
                      }}
                    >
                      {deleting ? 'Deleting…' : 'Delete'}
                    </button>
                  </div>
                </div>
              );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {subTab === 'ORG' ? (
        <div className="card">
          <h3 className="card-title">Organization &amp; Policy Rules (Config v{branding.configVersion || '1'})</h3>
          <div className="info-callout" style={{ marginBottom: 16 }}>
            Changes saved here automatically update <strong>Web, Android, iOS, and Email alerts</strong> within seconds. Both Google Sheet and Google Drive remain synced in real time.
          </div>
          <div className="grid-2">
            <div>
              <div className="field"><label>App Name</label><input className="input" value={appName} onChange={(e) => setAppName(e.target.value)} /></div>
              <div className="field"><label>Organization Name</label><input className="input" value={orgName} onChange={(e) => setOrgName(e.target.value)} /></div>
              <div className="field"><label>Short Name</label><input className="input" value={shortName} onChange={(e) => setShortName(e.target.value)} /></div>
              <div className="field"><label>Tagline</label><input className="input" value={tagline} onChange={(e) => setTagline(e.target.value)} /></div>
              <div className="field"><label>Support Email</label><input className="input" value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} placeholder="finance@godreams.org" /></div>
              <div className="field"><label>Website URL</label><input className="input" value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} /></div>
              <div className="field">
                <label>Organization Logo URL (HTTPS or Upload &lt;44 KB)</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  {logoUrl ? (
                    <img
                      src={logoUrl}
                      alt="Logo preview"
                      style={{ width: 38, height: 38, borderRadius: 8, objectFit: 'contain', border: '1px solid var(--border)', background: '#fff', padding: 2 }}
                    />
                  ) : null}
                  <input className="input" style={{ flex: '1 1 180px', minWidth: 0 }} value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} placeholder="https://… (blank uses Guardians Umbrella SVG)" />
                  <label className="btn btn-secondary" style={{ whiteSpace: 'nowrap' }}>
                    <Upload size={15} /> Upload
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp"
                      style={{ display: 'none' }}
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        try {
                          setLogoUrl(await readSmallLogoFile(f));
                        } catch (ex) {
                          setErr(ex instanceof Error ? ex.message : 'Logo upload failed.');
                        }
                      }}
                    />
                  </label>
                </div>
              </div>
              <div className="field"><label>Main Google Sheet ID (or URL)</label><input className="input" value={workspaceSpreadsheetId} onChange={(e) => setWorkspaceSpreadsheetId(e.target.value)} placeholder="Paste Google Sheet ID or URL" /></div>
              <div className="field"><label>Root Drive Folder ID (or URL)</label><input className="input" value={workspaceDriveFolderId} onChange={(e) => setWorkspaceDriveFolderId(e.target.value)} placeholder="1omPiyNcZZcgRXAAgxbY7kP_gO-AeRzoT" /></div>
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
              <div className="grid-2" style={{ gap: 10 }}>
                <div className="field"><label>Max Amount ({currencySymbol})</label><input type="number" className="input" value={maxAmountInr} onChange={(e) => setMaxAmountInr(e.target.value)} /></div>
                <div className="field"><label>Max Receipts / Claim</label><input type="number" className="input" value={maxFilesPerSub} onChange={(e) => setMaxFilesPerSub(e.target.value)} /></div>
              </div>
              <div className="grid-2" style={{ gap: 10 }}>
                <div className="field"><label>Max File Size (MB)</label><input type="number" className="input" value={maxFileMb} onChange={(e) => setMaxFileMb(e.target.value)} /></div>
                <div className="field"><label>Currency Symbol</label><input className="input" value={currencySymbol} onChange={(e) => setCurrencySymbol(e.target.value)} /></div>
              </div>
              <div className="grid-2" style={{ gap: 10, marginBottom: 8 }}>
                <div className="color-row"><input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} /> <span style={{ fontSize: 13 }}>Primary Color ({primaryColor})</span></div>
                <div className="color-row"><input type="color" value={secondaryColor} onChange={(e) => setSecondaryColor(e.target.value)} /> <span style={{ fontSize: 13 }}>Secondary Color ({secondaryColor})</span></div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 32, padding: '3px 9px', fontSize: 11.5 }}
                  onClick={() => { setPrimaryColor('#212EE4'); setSecondaryColor('#F9B602'); }}
                >
                  Vibrant Blue (#212EE4) &amp; Gold (#F9B602)
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 32, padding: '3px 9px', fontSize: 11.5 }}
                  onClick={() => { setPrimaryColor('#142847'); setSecondaryColor('#FDBF08'); }}
                >
                  Deep Navy (#142847) &amp; Yellow (#FDBF08)
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 32, padding: '3px 9px', fontSize: 11.5 }}
                  onClick={() => { setPrimaryColor('#347A3D'); setSecondaryColor('#245F30'); }}
                >
                  Guardians Green (#347A3D)
                </button>
              </div>

              <div className="toggle-row">
                <span>Allow future expense dates</span>
                <input type="checkbox" checked={allowFutureDates} onChange={(e) => setAllowFutureDates(e.target.checked)} />
              </div>
              <div className="toggle-row">
                <span>Require CCI Name for Travel claims</span>
                <input type="checkbox" checked={requireCciForTravel} onChange={(e) => setRequireCciForTravel(e.target.checked)} />
              </div>
              <div className="toggle-row">
                <span>Require Project/Admin on every claim</span>
                <input type="checkbox" checked={requireProjectAdmin} onChange={(e) => setRequireProjectAdmin(e.target.checked)} />
              </div>
            </div>
          </div>

          <button className="btn btn-primary" disabled={busyAction === 'save_branding'} onClick={() => void saveOrgAndEmailSettings()}>
            {busyAction === 'save_branding' ? 'Saving Rules…' : 'Save All Organization Rules'}
          </button>

          <div className="grid-2" style={{ marginTop: 18 }}>
            <div className="info-callout">
              <strong style={{ display: 'block', marginBottom: 4 }}>How OCR Mode Works (Gemini AI Helper)</strong>
              {ocrMode === 'MANUAL' ? (
                <span><strong>MANUAL (Fastest):</strong> Saves bills right away with zero wait. Admin can tap <em>AI Check</em> on any entry in <strong>All Expenses</strong> to scan receipts with Gemini.</span>
              ) : ocrMode === 'GEMINI_FREE' ? (
                <span><strong>GEMINI_FREE:</strong> Automatically sends bill photos &amp; PDFs from Drive to Google Gemini (<code>gemini-3-flash-preview</code> / <code>gemini-flash-latest</code>) via <code>GEMINI_API_KEY</code> to read totals &amp; detect mismatches.</span>
              ) : ocrMode === 'OCR_SPACE_FREE' ? (
                <span><strong>OCR_SPACE_FREE:</strong> Automatically scans receipt text using OCR.space via <code>OCR_SPACE_API_KEY</code> and checks against the entered amount.</span>
              ) : (
                <span><strong>OFF:</strong> Skips AI extraction and marks entries cleanly for manual finance review.</span>
              )}
            </div>

            <div className="info-callout">
              <strong style={{ display: 'block', marginBottom: 4 }}>Global Safety &amp; Data Protection Rules</strong>
              <span>
                • <strong>Excel / Sheet:</strong> Zero-overwrite lock, formula &amp; footer protection, auto-tab creation.<br />
                • <strong>Photos &amp; Drive:</strong> Magic-byte check, size limits, private Drive links per user.<br />
                • <strong>Users &amp; Entries:</strong> Server RBAC, domain guard, idempotent IDs, User + Admin error emails.
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {subTab === 'EMAILS' ? (
        <div>
          <div className="grid-2">
            <div className="card">
              <h3 className="card-title">Email Design, Logo, Colors &amp; Alerts</h3>
              <div className="field">
                <label>Email Design Layout</label>
                <select className="select" value={emailLayout} onChange={(e) => setEmailLayout(e.target.value as WebEmailDesign['layoutStyle'])}>
                  <option value="MODERN_CARD">Modern Card (Rounded Header + Quick Buttons)</option>
                  <option value="BANNER_HEADER">Banner Header (Centered Logo + Accent Strip)</option>
                  <option value="COMPACT_EXEC">Compact Executive Table (Finance Dense)</option>
                </select>
              </div>
              <div className="toggle-row">
                <span>Show Guardians Logo in Email</span>
                <input type="checkbox" checked={emailShowLogo} onChange={(e) => setEmailShowLogo(e.target.checked)} />
              </div>
              <div className="toggle-row">
                <span>Show Sheet / Drive / Bill / Comment Quick Buttons</span>
                <input type="checkbox" checked={emailShowQuickLinks} onChange={(e) => setEmailShowQuickLinks(e.target.checked)} />
              </div>
              <div className="grid-2" style={{ gap: 10, marginBottom: 12 }}>
                <div className="color-row"><input type="color" value={emailHeaderColor} onChange={(e) => setEmailHeaderColor(e.target.value)} /> <span>Header Background ({emailHeaderColor})</span></div>
                <div className="color-row"><input type="color" value={emailButtonColor} onChange={(e) => setEmailButtonColor(e.target.value)} /> <span>Primary Button ({emailButtonColor})</span></div>
                <div className="color-row"><input type="color" value={emailAccent} onChange={(e) => setEmailAccent(e.target.value)} /> <span>Error / Accent Stripe ({emailAccent})</span></div>
                <div className="color-row"><input type="color" value={emailCanvas} onChange={(e) => setEmailCanvas(e.target.value)} /> <span>Background Canvas ({emailCanvas})</span></div>
              </div>
              <div className="field">
                <label>Email Custom Logo URL (Blank inherits Org Logo)</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input className="input" style={{ flex: '1 1 200px', minWidth: 0 }} value={emailLogoUrl} onChange={(e) => setEmailLogoUrl(e.target.value)} placeholder="Blank uses Org / Umbrella logo" />
                  <button type="button" className="btn btn-secondary" onClick={() => setEmailLogoUrl('')}>Use Default</button>
                </div>
              </div>
              <div className="field"><label>Email Footer Note</label><input className="input" value={emailFooter} onChange={(e) => setEmailFooter(e.target.value)} /></div>

              <h4 className="font-display" style={{ fontSize: 14, color: 'var(--deep-green)', margin: '12px 0 8px' }}>Automatic Notification Recipients</h4>
              <div className="field"><label>Admin Alert Emails (comma-separated)</label><input className="input" value={adminEmails} onChange={(e) => setAdminEmails(e.target.value)} placeholder="admin@godreams.org" /></div>
              <div className="field"><label>Finance Alert Emails</label><input className="input" value={financeEmails} onChange={(e) => setFinanceEmails(e.target.value)} placeholder="finance@godreams.org" /></div>
              <div className="field"><label>Error / Failure Alert Emails</label><input className="input" value={failureEmails} onChange={(e) => setFailureEmails(e.target.value)} placeholder="Notifies BOTH Employee + Admin on any error" /></div>
              <div className="toggle-row"><span>Email employee when claim syncs</span><input type="checkbox" checked={notifySync} onChange={(e) => setNotifySync(e.target.checked)} /></div>
              <div className="toggle-row"><span>Email admin on amount mismatch</span><input type="checkbox" checked={notifyMismatch} onChange={(e) => setNotifyMismatch(e.target.checked)} /></div>
              <div className="toggle-row"><span>Email BOTH employee &amp; admin on any error</span><input type="checkbox" checked={notifyFailure} onChange={(e) => setNotifyFailure(e.target.checked)} /></div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                <button className="btn btn-primary" disabled={busyAction === 'save_branding'} onClick={() => void saveOrgAndEmailSettings()}>
                  {busyAction === 'save_branding' ? 'Saving…' : 'Save Email Design & Colors'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busyAction === 'test_email'}
                  onClick={async () => {
                    setBusyAction('test_email');
                    try {
                      const res = await extendedWebApi.adminSendTestEmail();
                      setMsg(res.result?.error ? `Email notice: ${res.result.error}` : 'Live test email dispatched via Gmail!');
                    } catch (e) {
                      setErr(e instanceof Error ? e.message : 'Unable to send test email.');
                    } finally {
                      setBusyAction('');
                    }
                  }}
                >
                  <Send size={15} /> {busyAction === 'test_email' ? 'Sending…' : 'Send Test Email'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setEmailHeaderColor('#212EE4');
                    setEmailButtonColor('#212EE4');
                    setEmailAccent('#F9B602');
                    setEmailCanvas('#FFFCF8');
                  }}
                >
                  Vibrant Blue (#212EE4) &amp; Gold (#F9B602)
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setEmailHeaderColor('#142847');
                    setEmailButtonColor('#142847');
                    setEmailAccent('#ff8a45');
                    setEmailCanvas('#fffcf8');
                  }}
                >
                  Reset to SnapNPay Defaults
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setEmailHeaderColor('#347A3D');
                    setEmailButtonColor('#347A3D');
                    setEmailAccent('#245F30');
                    setEmailCanvas('#FFFCF8');
                  }}
                >
                  Guardians Green (#347A3D)
                </button>
              </div>
            </div>

            <div className="card">
              <div className="toolbar-row" style={{ marginBottom: 10 }}>
                <h3 className="card-title" style={{ marginBottom: 0 }}>Live HTML Email Preview</h3>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className={`chip ${previewKind === 'SYNCED' ? 'active' : ''}`} onClick={() => setPreviewKind('SYNCED')}>
                    Preview Synced
                  </button>
                  <button type="button" className={`chip ${previewKind === 'FAILED' ? 'active' : ''}`} onClick={() => setPreviewKind('FAILED')}>
                    Preview Error Alert
                  </button>
                </div>
              </div>
              <iframe title="Live Email Preview" className="email-preview-frame" sandbox="" srcDoc={liveEmailHtml} />
            </div>
          </div>

          <div className="card">
            <h3 className="card-title">Edit Email Subject &amp; Message Templates</h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              {['SUBMISSION_SYNCED', 'MISMATCH_NEEDS_JUSTIFICATION', 'SUBMISSION_FAILED', 'NOTIFICATION_TEST'].map((k) => (
                <button key={k} type="button" className={`chip ${tplKey === k ? 'active' : ''}`} onClick={() => setTplKey(k)}>
                  {k}
                </button>
              ))}
            </div>
            <div className="grid-2">
              <div>
                <div className="field"><label>Recipients Rule (comma-separated: EMPLOYEE, ADMIN, FINANCE, FAILURE)</label><input className="input" value={tplRecipients} onChange={(e) => setTplRecipients(e.target.value)} /></div>
                <div className="toggle-row"><span>Template Enabled</span><input type="checkbox" checked={tplEnabled} onChange={(e) => setTplEnabled(e.target.checked)} /></div>
                <div className="field"><label>Email Subject Template</label><input className="input" value={tplSubject} onChange={(e) => setTplSubject(e.target.value)} /></div>
              </div>
              <div className="field">
                <label>Email Body Message (Placeholders: {'{{reimbursementId}}'}, {'{{amount}}'}, {'{{status}}'}, {'{{details}}'})</label>
                <textarea className="textarea" style={{ minHeight: 136 }} value={tplBody} onChange={(e) => setTplBody(e.target.value)} />
              </div>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                try {
                  await extendedWebApi.adminSaveEmailTemplate({
                    templateKey: tplKey,
                    enabled: tplEnabled,
                    recipientsRule: tplRecipients,
                    subjectTemplate: tplSubject,
                    bodyTemplate: tplBody,
                  });
                  setMsg(`Saved template ${tplKey} to Google Sheet.`);
                  await refreshTab('EMAILS');
                } catch (e) {
                  setErr(e instanceof Error ? e.message : 'Unable to save template.');
                }
              }}
            >
              Save Template ({tplKey})
            </button>
          </div>
        </div>
      ) : null}

      {subTab === 'ENTRIES' ? (
        <div className="card table-scroll">
          {(() => {
            const sym = branding.currencySymbol || '₹';
            const totalAmt = entries.reduce((acc, row) => acc + (Number(row.enteredAmount) || 0), 0);
            const syncedCnt = entries.filter((row) => String(row.status || '').toUpperCase() === 'SYNCED').length;
            const pendingOcrCnt = entries.filter((row) => !row.amountCheck || String(row.amountCheck).toUpperCase() === 'PENDING').length;
            const needsJustCnt = entries.filter((row) => String(row.status || '').toUpperCase() === 'NEEDS_JUSTIFICATION').length;
            return (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: 14 }}>
                <button type="button" onClick={() => setEntryStatus('')} style={{ textAlign: 'left', padding: '10px 12px', borderRadius: 12, border: entryStatus === '' ? '1.5px solid var(--primary)' : '1px solid var(--border)', background: 'var(--surface-2)', cursor: 'pointer' }}>
                  <div className="muted" style={{ fontSize: 11, fontWeight: 700 }}>SUBMITTED</div>
                  <div style={{ fontSize: 20, fontWeight: 800 }}>{entriesTotal || entries.length}</div>
                </button>
                <button type="button" onClick={() => setEntryStatus('SYNCED')} style={{ textAlign: 'left', padding: '10px 12px', borderRadius: 12, border: entryStatus === 'SYNCED' ? '1.5px solid var(--primary)' : '1px solid var(--border)', background: '#F0FDF4', cursor: 'pointer' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#166534' }}>SYNCED</div>
                  <div style={{ fontSize: 20, fontWeight: 800, color: '#166534' }}>{syncedCnt}</div>
                </button>
                <button type="button" onClick={() => setEntryStatus('')} style={{ textAlign: 'left', padding: '10px 12px', borderRadius: 12, border: '1px solid var(--border)', background: '#FFFBEB', cursor: 'pointer' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#92400E' }}>PENDING OCR</div>
                  <div style={{ fontSize: 20, fontWeight: 800, color: '#92400E' }}>{pendingOcrCnt}</div>
                </button>
                <button type="button" onClick={() => setEntryStatus('NEEDS_JUSTIFICATION')} style={{ textAlign: 'left', padding: '10px 12px', borderRadius: 12, border: entryStatus === 'NEEDS_JUSTIFICATION' ? '1.5px solid var(--primary)' : '1px solid var(--border)', background: '#FEF2F2', cursor: 'pointer' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#991B1B' }}>NEEDS EXPLANATION</div>
                  <div style={{ fontSize: 20, fontWeight: 800, color: '#991B1B' }}>{needsJustCnt}</div>
                </button>
                <div style={{ padding: '10px 12px', borderRadius: 12, border: '1px solid var(--border)', background: 'var(--surface-2)' }}>
                  <div className="muted" style={{ fontSize: 11, fontWeight: 700 }}>TOTAL CLAIMED</div>
                  <div style={{ fontSize: 20, fontWeight: 800 }}>{sym}{totalAmt.toFixed(2)}</div>
                </div>
              </div>
            );
          })()}
          <div className="toolbar-row" style={{ marginBottom: 12, gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <div>
              <h3 className="card-title" style={{ marginBottom: 2 }}>All Organization Expenses ({entries.length}{entriesTotal > entries.length ? ` of ${entriesTotal}` : ''})</h3>
              <div className="muted" style={{ fontSize: 12 }}>
                {isOwnerVishwajeet
                  ? <>Claims show <strong>Check: PENDING</strong> when OCR Mode is <code>MANUAL</code> (0s submit delay). Click <strong>AI Check</strong> on any row or use <strong>Approve Pending OCR</strong>.</>
                  : <>Review submitted expenses, open Sheet rows &amp; Drive receipts, approve <strong>Pending OCR</strong> claims, flag issues, or delete entries.</>}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', width: '100%' }}>
              <input className="input" style={{ flex: '1 1 200px', minWidth: 0, maxWidth: 280 }} placeholder="Search employee, ID, category…" value={entrySearch} onChange={(e) => setEntrySearch(e.target.value)} />
              <select className="select" style={{ flex: '1 1 160px', minWidth: 0, maxWidth: 200 }} value={entryStatus} onChange={(e) => setEntryStatus(e.target.value)}>
                <option value="">All Statuses</option>
                <option value="SYNCED">SYNCED</option>
                <option value="NEEDS_JUSTIFICATION">NEEDS JUSTIFICATION</option>
                <option value="FAILED_RETRYABLE">FAILED RETRYABLE</option>
              </select>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busyAction === 'dedup' || aiBatchRunning}
                onClick={async () => {
                  setBusyAction('dedup');
                  setAiCheckResultBanner(null);
                  try {
                    const res = await webApi.adminFixDuplicates({ dryRun: false });
                    const r = res.result;
                    const summary = `Smart Deduplicate finished: Removed ${r.removedCount ?? 0} duplicate claim(s), Detached ${r.detachedCount ?? 0} row conflict(s), Re-synced ${r.reSyncedCount ?? 0}.`;
                    setAiCheckResultBanner({ title: 'Auto-Deduplicate Complete', detail: summary, ok: true });
                    setMsg(summary);
                    await refreshTab('ENTRIES');
                  } catch (e) {
                    const m = e instanceof Error ? e.message : 'Smart deduplicate failed.';
                    setAiCheckResultBanner({ title: 'Deduplicate Failed', detail: m, ok: false });
                  } finally {
                    setBusyAction('');
                  }
                }}
              >
                {busyAction === 'dedup' ? 'Removing Duplicates…' : 'Remove Duplicates'}
              </button>
              {isOwnerVishwajeet ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={aiBatchRunning}
                  onClick={async () => {
                    setAiBatchRunning(true);
                    setAiCheckResultBanner(null);
                    try {
                      const batch = await webApi.adminRunAiCheckPending({ limit: 6 });
                      const summary = `Checked ${batch.checkedCount} pending claim(s): ${batch.matchedCount} MATCH, ${batch.mismatchedCount} MISMATCH, ${batch.failedCount} skipped/error.`;
                      setAiCheckResultBanner({ title: 'Batch AI Receipt Check Complete', detail: summary, ok: batch.failedCount === 0 });
                      setMsg(summary);
                      await refreshTab('ENTRIES');
                    } catch (e) {
                      const m = e instanceof Error ? e.message : 'Batch AI check failed.';
                      setAiCheckResultBanner({ title: 'Batch AI Check Failed', detail: m, ok: false });
                    } finally {
                      setAiBatchRunning(false);
                    }
                  }}
                >
                  <Sparkles size={14} /> {aiBatchRunning ? 'Checking Receipts…' : 'AI Check Pending'}
                </button>
              ) : null}
              {entries.some((r) => String(r.amountCheck || '').toUpperCase() === 'PENDING') ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ background: '#16A34A', borderColor: '#16A34A' }}
                  disabled={busyAction === 'approve-all-pending' || aiBatchRunning}
                  onClick={async () => {
                    const pendingList = entries.filter((r) => String(r.amountCheck || '').toUpperCase() === 'PENDING');
                    if (!pendingList.length) return;
                    const confirmed = window.confirm(
                      `Approve all ${pendingList.length} Pending OCR claim(s) as MATCHED?`
                    );
                    if (!confirmed) return;
                    setBusyAction('approve-all-pending');
                    setErr('');
                    setMsg('');
                    let approved = 0;
                    let failed = 0;
                    for (const item of pendingList) {
                      try {
                        await webApi.adminReviewRecord(item.reimbursementId, { decision: 'APPROVE' });
                        approved++;
                      } catch {
                        failed++;
                      }
                    }
                    setMsg(`Approved ${approved} Pending OCR claim(s) as MATCHED${failed ? ` (${failed} failed)` : ''}.`);
                    await refreshTab('ENTRIES');
                    setBusyAction('');
                  }}
                >
                  {busyAction === 'approve-all-pending'
                    ? 'Approving Pending…'
                    : `Approve Pending OCR (${entries.filter((r) => String(r.amountCheck || '').toUpperCase() === 'PENDING').length})`}
                </button>
              ) : null}
            </div>
          </div>

          {aiCheckResultBanner && (
            <div
              className={`alert ${aiCheckResultBanner.ok ? 'alert-ok' : 'alert-err'}`}
              style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
            >
              <div>
                <strong>{aiCheckResultBanner.title}:</strong> {aiCheckResultBanner.detail}
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {aiCheckResultBanner.sheetUrl && (
                  <a className="btn btn-secondary" style={{ minHeight: 28, padding: '2px 8px', fontSize: 12 }} href={aiCheckResultBanner.sheetUrl} target="_blank" rel="noreferrer">
                    Open Sheet
                  </a>
                )}
                {aiCheckResultBanner.driveUrl && (
                  <a className="btn btn-secondary" style={{ minHeight: 28, padding: '2px 8px', fontSize: 12 }} href={aiCheckResultBanner.driveUrl} target="_blank" rel="noreferrer">
                    Open Receipt
                  </a>
                )}
                <button type="button" className="btn btn-ghost" style={{ minHeight: 28, padding: '2px 8px', fontSize: 12 }} onClick={() => setAiCheckResultBanner(null)}>
                  Dismiss
                </button>
              </div>
            </div>
          )}
          {entries.length === 0 ? (
            <div className="info-callout">
              {tabLoading ? 'Loading organization expenses from Google Sheet Registry…' : 'No expense claims match this filter yet.'}
            </div>
          ) : (
            <>
              <div className="table-scroll hidden md:block">
                <table className="data-table">
                  <thead><tr><th>ID &amp; Date</th><th>Employee</th><th>Amount</th><th>Status</th><th>Links &amp; Controls</th></tr></thead>
                  <tbody>
                    {entries.map((r) => (
                      <tr key={r.reimbursementId}>
                        <td>
                          <strong>{r.reimbursementId}</strong>
                          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{r.expenseDate} • {r.expenseType} • {r.location}</div>
                          <DriveAttachmentStrip
                            driveUrl={r.driveUrl}
                            gpayUrl={r.gpayUrl}
                            commentUrl={r.commentUrl}
                            comments={r.comments}
                            compact
                            maxItems={3}
                          />
                        </td>
                        <td>
                          <strong>{r.name || r.email}</strong>
                          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{r.email}</div>
                          {r.sheetName ? <div style={{ fontSize: 11.5, color: 'var(--secondary)' }}>Tab: {r.sheetName}{r.targetRow ? ` (Row ${r.targetRow})` : ''}</div> : null}
                        </td>
                        <td>
                          <strong>{branding.currencySymbol || '₹'}{r.enteredAmount.toFixed(2)}</strong>
                          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Check: {r.amountCheck}</div>
                        </td>
                        <td>
                          <span className={`badge ${r.status === 'SYNCED' ? 'badge-ok' : r.status.includes('FAIL') ? 'badge-err' : 'badge-warn'}`}>{r.status}</span>
                          {r.errorMessage ? <div style={{ fontSize: 11.5, color: 'var(--danger)', marginTop: 4 }}>{r.errorMessage}</div> : null}
                        </td>
                        <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {r.sheetUrl ? (
                            <a className="btn btn-secondary" style={{ minHeight: 38, padding: '4px 10px', fontSize: 12 }} href={r.sheetUrl} target="_blank" rel="noreferrer">
                              <Sheet size={13} /> Sheet
                            </a>
                          ) : null}
                          {r.driveUrl ? (
                            <a className="btn btn-secondary" style={{ minHeight: 38, padding: '4px 10px', fontSize: 12 }} href={r.driveUrl.split('\n')[0]} target="_blank" rel="noreferrer">
                              <ExternalLink size={13} /> Receipt
                            </a>
                          ) : null}
                          {r.status !== 'SYNCED' ? (
                            <button
                              className="btn btn-primary"
                              style={{ minHeight: 38, padding: '4px 10px', fontSize: 12 }}
                              onClick={async () => {
                                await webApi.retryRecord(r.reimbursementId);
                                setMsg(`Retried ${r.reimbursementId}`);
                                await refreshTab('ENTRIES');
                              }}
                            >
                              Retry Sync
                            </button>
                          ) : null}
                          {r.amountCheck !== 'MATCH' ? (
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{ minHeight: 38, padding: '4px 10px', fontSize: 12, background: '#16A34A', borderColor: '#16A34A' }}
                              disabled={busyAction === `approve-${r.reimbursementId}`}
                              onClick={async () => {
                                setBusyAction(`approve-${r.reimbursementId}`);
                                setErr('');
                                try {
                                  await webApi.adminReviewRecord(r.reimbursementId, { decision: 'APPROVE' });
                                  setMsg(`Approved ${r.reimbursementId} as Matched.`);
                                  await refreshTab('ENTRIES');
                                } catch (e) {
                                  setErr(e instanceof Error ? e.message : 'Approve failed.');
                                } finally {
                                  setBusyAction('');
                                }
                              }}
                            >
                              {busyAction === `approve-${r.reimbursementId}` ? 'Approving…' : 'Approve (Match)'}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ minHeight: 38, padding: '4px 10px', fontSize: 12, color: '#991B1B', borderColor: '#FECACA' }}
                            disabled={busyAction === `mismatch-${r.reimbursementId}`}
                            onClick={async () => {
                              const issue = window.prompt(
                                `Describe the issue for ${r.reimbursementId} (sent to ${r.email} so they can edit & resubmit):`,
                                r.errorMessage || 'Receipt amount or bill attachment mismatch'
                              );
                              if (!issue || !issue.trim()) return;
                              setBusyAction(`mismatch-${r.reimbursementId}`);
                              setErr('');
                              try {
                                await webApi.adminReviewRecord(r.reimbursementId, { decision: 'MISMATCH', issueNote: issue.trim() });
                                setMsg(`Flagged ${r.reimbursementId} as Mismatch & notified ${r.email}.`);
                                await refreshTab('ENTRIES');
                              } catch (e) {
                                setErr(e instanceof Error ? e.message : 'Mismatch flag failed.');
                              } finally {
                                setBusyAction('');
                              }
                            }}
                          >
                            Flag Issue
                          </button>
                          {isOwnerVishwajeet ? (
                            <button
                              className="btn btn-secondary"
                              disabled={aiCheckingId === r.reimbursementId || aiBatchRunning}
                              style={{ minHeight: 38, padding: '4px 10px', fontSize: 12 }}
                              onClick={async () => {
                                setAiCheckingId(r.reimbursementId);
                                setAiCheckResultBanner(null);
                                try {
                                  const resp = await webApi.adminRunAiCheck(r.reimbursementId);
                                  const res = (resp.result || {}) as Record<string, unknown>;
                                  const chkStatus = String(res.amountCheck || 'CHECKED');
                                  const billAmt = res.billAmount !== null && res.billAmount !== undefined && res.billAmount !== ''
                                    ? `₹${Number(res.billAmount).toFixed(2)}`
                                    : 'Unreadable';
                                  const entAmt = `₹${Number(res.enteredAmount ?? r.enteredAmount ?? 0).toFixed(2)}`;
                                  const prov = [res.provider, res.model].filter(Boolean).join(' • ');
                                  const merch = res.merchant ? ` • Merchant: ${String(res.merchant)}` : '';
                                  const noteTxt = res.notes ? ` (${String(res.notes)})` : '';
                                  const summary = `${r.reimbursementId}: Entered ${entAmt} vs Receipt ${billAmt} -> ${chkStatus}${prov ? ` via ${prov}` : ''}${merch}${noteTxt}`;
                                  setAiCheckResultBanner({
                                    title: `AI Check: ${chkStatus}`,
                                    detail: summary,
                                    ok: chkStatus === 'MATCH',
                                    sheetUrl: String(res.sheetUrl || r.sheetUrl || ''),
                                    driveUrl: String(res.driveUrl || (r.driveUrl ? r.driveUrl.split(/[\s\n,]+/)[0] : '')),
                                  });
                                  setMsg(summary);
                                  await refreshTab('ENTRIES');
                                } catch (e) {
                                  const errMsg = e instanceof Error ? e.message : 'AI Check failed.';
                                  setAiCheckResultBanner({
                                    title: `AI Check Failed (${r.reimbursementId})`,
                                    detail: errMsg,
                                    ok: false,
                                    sheetUrl: r.sheetUrl || '',
                                    driveUrl: r.driveUrl ? r.driveUrl.split(/[\s\n,]+/)[0] : '',
                                  });
                                } finally {
                                  setAiCheckingId(null);
                                }
                              }}
                            >
                              <Sparkles size={13} /> {aiCheckingId === r.reimbursementId ? 'Checking…' : 'AI Check'}
                            </button>
                          ) : null}
                          {canDeleteEntries ? (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ minHeight: 38, padding: '4px 10px', fontSize: 12, color: '#991B1B', borderColor: '#FECACA' }}
                              disabled={Boolean(busyAction)}
                              onClick={() => void deleteEntry(r)}
                            >
                              <Trash2 size={13} /> {busyAction === `delete-${r.reimbursementId}` ? 'Deleting…' : 'Delete'}
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid gap-3 md:hidden">
                {entries.map((r) => (
                  <div key={r.reimbursementId} className="rounded-xl border border-slate-200 bg-white p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <strong className="text-sm text-[#142847]">{r.reimbursementId}</strong>
                        <div className="text-xs text-slate-500">
                          {r.expenseDate} • {r.expenseType} • {r.location}
                        </div>
                      </div>
                      <span className={`badge ${r.status === 'SYNCED' ? 'badge-ok' : r.status.includes('FAIL') ? 'badge-err' : 'badge-warn'}`}>
                        {r.status}
                      </span>
                    </div>
                    {r.errorMessage ? (
                      <div className="mt-1.5 text-xs font-medium text-rose-700">{r.errorMessage}</div>
                    ) : null}
                    <div className="mt-2 flex items-baseline justify-between gap-2">
                      <div className="text-xs text-slate-600">
                        <strong>{r.name || r.email}</strong>
                        {r.sheetName ? ` · ${r.sheetName}${r.targetRow ? ` Row ${r.targetRow}` : ''}` : ''}
                      </div>
                      <strong className="text-base text-[#142847]">
                        {branding.currencySymbol || '₹'}{r.enteredAmount.toFixed(2)}
                      </strong>
                    </div>
                    <DriveAttachmentStrip
                      driveUrl={r.driveUrl}
                      gpayUrl={r.gpayUrl}
                      commentUrl={r.commentUrl}
                      comments={r.comments}
                      compact
                      maxItems={3}
                    />
                    <div className="mt-3 flex flex-wrap gap-2">
                      {isOwnerVishwajeet ? (
                        <button
                          type="button"
                          className="btn btn-primary min-h-[44px] flex-1 text-xs"
                          disabled={aiCheckingId === r.reimbursementId || aiBatchRunning}
                          onClick={async () => {
                            setAiCheckingId(r.reimbursementId);
                            setAiCheckResultBanner(null);
                            try {
                              const resp = await webApi.adminRunAiCheck(r.reimbursementId);
                              const res = (resp.result || {}) as Record<string, unknown>;
                              const chkStatus = String(res.amountCheck || 'CHECKED');
                              setMsg(`${r.reimbursementId}: AI Check -> ${chkStatus}`);
                              await refreshTab('ENTRIES');
                            } catch (e) {
                              setErr(e instanceof Error ? e.message : 'AI Check failed.');
                            } finally {
                              setAiCheckingId(null);
                            }
                          }}
                        >
                          <Sparkles size={13} /> {aiCheckingId === r.reimbursementId ? 'Checking…' : 'AI Check Receipt'}
                        </button>
                      ) : null}
                      {r.amountCheck !== 'MATCH' ? (
                        <button
                          type="button"
                          className="btn btn-primary min-h-[44px] px-3 text-xs"
                          style={{ background: '#16A34A', borderColor: '#16A34A' }}
                          disabled={busyAction === `approve-${r.reimbursementId}`}
                          onClick={async () => {
                            setBusyAction(`approve-${r.reimbursementId}`);
                            setErr('');
                            try {
                              await webApi.adminReviewRecord(r.reimbursementId, { decision: 'APPROVE' });
                              setMsg(`Approved ${r.reimbursementId} as Matched.`);
                              await refreshTab('ENTRIES');
                            } catch (e) {
                              setErr(e instanceof Error ? e.message : 'Approve failed.');
                            } finally {
                              setBusyAction('');
                            }
                          }}
                        >
                          {busyAction === `approve-${r.reimbursementId}` ? 'Approving…' : 'Approve (Match)'}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-secondary min-h-[44px] px-3 text-xs text-rose-800"
                        disabled={busyAction === `mismatch-${r.reimbursementId}`}
                        onClick={async () => {
                          const issue = window.prompt(
                            `Describe the issue for ${r.reimbursementId} (sent to ${r.email} so they can edit & resubmit):`,
                            r.errorMessage || 'Receipt amount or bill attachment mismatch'
                          );
                          if (!issue || !issue.trim()) return;
                          setBusyAction(`mismatch-${r.reimbursementId}`);
                          setErr('');
                          try {
                            await webApi.adminReviewRecord(r.reimbursementId, { decision: 'MISMATCH', issueNote: issue.trim() });
                            setMsg(`Flagged ${r.reimbursementId} as Mismatch & notified ${r.email}.`);
                            await refreshTab('ENTRIES');
                          } catch (e) {
                            setErr(e instanceof Error ? e.message : 'Mismatch flag failed.');
                          } finally {
                            setBusyAction('');
                          }
                        }}
                      >
                        Flag Issue
                      </button>
                      {r.status !== 'SYNCED' ? (
                        <button
                          type="button"
                          className="btn btn-secondary min-h-[44px] px-3 text-xs"
                          onClick={async () => {
                            try {
                              await webApi.retryRecord(r.reimbursementId);
                              setMsg(`Retried ${r.reimbursementId}`);
                              await refreshTab('ENTRIES');
                            } catch (e) {
                              setErr(e instanceof Error ? e.message : 'Retry failed.');
                            }
                          }}
                        >
                          Retry Sync
                        </button>
                      ) : null}
                      {r.sheetUrl ? (
                        <a className="btn btn-secondary min-h-[44px] px-3 text-xs" href={r.sheetUrl} target="_blank" rel="noreferrer">
                          <Sheet size={14} /> Sheet
                        </a>
                      ) : null}
                      {r.driveUrl ? (
                        <a className="btn btn-secondary min-h-[44px] px-3 text-xs" href={r.driveUrl.split('\n')[0]} target="_blank" rel="noreferrer">
                          <ExternalLink size={14} /> Bill
                        </a>
                      ) : null}
                      {canDeleteEntries ? (
                        <button
                          type="button"
                          className="btn btn-secondary min-h-[44px] px-3 text-xs text-rose-800"
                          disabled={Boolean(busyAction)}
                          onClick={() => void deleteEntry(r)}
                        >
                          <Trash2 size={14} /> {busyAction === `delete-${r.reimbursementId}` ? 'Deleting…' : 'Delete'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      ) : null}

      {subTab === 'AUDIT' ? (
        <div className="card">
          <h3 className="card-title">Activity &amp; Change Log</h3>
          <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 12 }}>
            Plain timeline showing who submitted, updated, repaired, or changed settings and when.
          </div>
          <div className="field">
            <input className="input" placeholder="Search by employee email, claim ID, or action…" value={auditQuery} onChange={(e) => setAuditQuery(e.target.value)} />
          </div>
          <div className="table-scroll hidden md:block">
            <table className="data-table">
              <thead><tr><th>What Happened</th><th>Who</th><th>Claim / Item</th><th>Details &amp; Time</th></tr></thead>
              <tbody>
                {audits.map((a) => (
                  <tr key={a.logId}>
                    <td><strong>{friendlyActionLabel(a.action)}</strong></td>
                    <td>{a.actorEmail}</td>
                    <td>{a.entityId || a.entity}</td>
                    <td>
                      {a.metadata ? <div style={{ fontSize: 12, color: 'var(--deep-green)' }}>{a.metadata}</div> : null}
                      <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{a.timestamp}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid gap-2.5 md:hidden">
            {audits.map((a) => (
              <div key={a.logId} className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-sm font-bold text-[#142847]">{friendlyActionLabel(a.action)}</div>
                <div className="mt-0.5 text-xs text-slate-600">{a.actorEmail} • {a.entityId || a.entity}</div>
                {a.metadata ? <div className="mt-1 text-xs text-slate-700">{a.metadata}</div> : null}
                <div className="mt-1 text-[11px] text-slate-400">{a.timestamp}</div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {subTab === 'HEALTH' ? (
        <div className="card">
          <div className="toolbar-row" style={{ marginBottom: 12 }}>
            <div>
              <h3 className="card-title" style={{ marginBottom: 2 }}>
                System Health • {health?.status === 'PASS' ? 'Everything Healthy' : health?.status || 'Checking…'}
              </h3>
              <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                Clear view of what is connected, any issues found, and one-click fixes.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-secondary" onClick={() => void refreshTab('HEALTH', false)}>
                <RefreshCw size={14} /> Quick Check
              </button>
              <button className="btn btn-secondary" onClick={() => void refreshTab('HEALTH', true)}>
                <Sparkles size={14} /> Full Workbook &amp; Formula Scan
              </button>
              <button
                className="btn btn-secondary"
                disabled={busyAction === 'repair_sheets'}
                onClick={async () => {
                  setBusyAction('repair_sheets');
                  try {
                    const res = await extendedWebApi.adminRepairSheets(false);
                    setMsg(`Checked & repaired ${res.result.checkedCount} employee Sheet tab(s).`);
                    await refreshTab('HEALTH', false);
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : 'Unable to repair sheets.');
                  } finally {
                    setBusyAction('');
                  }
                }}
              >
                <Wrench size={14} /> {busyAction === 'repair_sheets' ? 'Repairing…' : 'Create Missing Tabs & Repair Sheets'}
              </button>
              <button
                className="btn btn-primary"
                disabled={busyAction === 'dedup_health'}
                onClick={async () => {
                  setBusyAction('dedup_health');
                  setErr('');
                  try {
                    const res = await webApi.adminFixDuplicates({ dryRun: false });
                    const r = res.result;
                    setMsg(`Removed ${r.removedCount ?? 0} duplicate(s), Detached ${r.detachedCount ?? 0}, Re-synced ${r.reSyncedCount ?? 0}.`);
                    await refreshTab('HEALTH', false);
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : 'Unable to deduplicate.');
                  } finally {
                    setBusyAction('');
                  }
                }}
              >
                {busyAction === 'dedup_health' ? 'Scanning & Removing…' : 'Smart Scan & Remove Duplicates'}
              </button>
              <button
                className="btn btn-secondary"
                onClick={async () => {
                  const res = await extendedWebApi.adminResolveNotes('ALL');
                  setMsg(`Marked ${res.resolvedCount} old health note(s) as resolved.`);
                  await refreshTab('HEALTH', false);
                }}
              >
                Mark Notes Resolved
              </button>
            </div>
          </div>
          {(health?.categories || []).map((c) => {
            const info = friendlyHealthLabel(c.name);
            return (
              <div key={c.name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid var(--border)', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 260px' }}>
                  <strong>{info.title}</strong>
                  <div style={{ fontSize: 13, color: 'var(--text)', marginTop: 2 }}>{c.detail}</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>{info.hint}</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {c.action === 'OPEN_USERS' ? <button className="btn btn-secondary" style={{ minHeight: 40, padding: '4px 10px' }} onClick={() => setSubTab('USERS')}>Fix in Users →</button> : null}
                  {c.action === 'OPEN_LISTS' ? <button className="btn btn-secondary" style={{ minHeight: 40, padding: '4px 10px' }} onClick={() => setSubTab('LISTS')}>Fix in Lists →</button> : null}
                  {c.action === 'OPEN_ORG' ? <button className="btn btn-secondary" style={{ minHeight: 40, padding: '4px 10px' }} onClick={() => setSubTab('ORG')}>Fix in Org &amp; Rules →</button> : null}
                  {c.action === 'OPEN_NOTIFICATIONS' ? <button className="btn btn-secondary" style={{ minHeight: 40, padding: '4px 10px' }} onClick={() => setSubTab('EMAILS')}>Set Emails →</button> : null}
                  {c.action === 'OPEN_ENTRIES' ? <button className="btn btn-secondary" style={{ minHeight: 40, padding: '4px 10px' }} onClick={() => setSubTab('ENTRIES')}>Review Expenses →</button> : null}
                  {c.action === 'ANALYZE_WORKBOOK' ? <button className="btn btn-secondary" style={{ minHeight: 40, padding: '4px 10px' }} onClick={() => void refreshTab('HEALTH', true)}>Scan Formulas</button> : null}
                  <span className={`badge ${c.status === 'PASS' ? 'badge-ok' : c.status === 'WARNING' ? 'badge-warn' : 'badge-err'}`}>
                    {c.status === 'PASS' ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
                    {c.status === 'PASS' ? 'OK' : c.status}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
