import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  WebApiError,
  getWebToken,
  setWebToken,
  webApi,
  type WebDropdownOption,
} from './api';
import { clearAllWebCaches, readWebCache, writeWebCache } from './cache';
import type { WebBrandingFull, WebUserFull } from './extendedApi';
import { signOutWebFirebase } from './firebase';
import { GuardiansUmbrellaSvg } from './components/BrandMark';
import { CorbelNavShell, type NavTabId } from './components/CorbelNavShell';
import { LoginView } from './components/LoginView';
import {
  EmployeeDashboard,
  NewExpenseView,
  NotificationsView,
  ProfileView,
  SubmissionsView,
} from './components/EmployeeViews';
const AdminConsole = lazy(() =>
  import('./components/AdminViews').then((m) => ({ default: m.AdminConsole }))
);

interface CachedBootstrap {
  user: WebUserFull;
  branding: WebBrandingFull;
  lists: WebDropdownOption[];
}

export function App() {
  const initialCache = getWebToken() ? readWebCache<CachedBootstrap>('bootstrap') : null;
  const [hasToken, setHasToken] = useState(Boolean(getWebToken()));
  const [user, setUser] = useState<WebUserFull | null>(initialCache?.user || null);
  const [branding, setBranding] = useState<WebBrandingFull | null>(initialCache?.branding || null);
  const [lists, setLists] = useState<WebDropdownOption[]>(initialCache?.lists || []);
  const [configVersion, setConfigVersion] = useState<string>(initialCache?.branding?.configVersion || '');
  const [tab, setTab] = useState<NavTabId>('HOME');
  const [loading, setLoading] = useState(false);
  const [loadStage, setLoadStage] = useState<'CONNECTING' | 'SYNCING' | 'READY'>('CONNECTING');
  const [loadElapsedSec, setLoadElapsedSec] = useState(0);
  const [bootError, setBootError] = useState('');

function sanitizeNonGreenBrandColor(color?: string, fallback = '#212EE4'): string {
  const clean = String(color || '').trim();
  if (!clean || /^#?(347A3D|245F30|174422|2E7D32|166534|2E6A37|1E4624)/i.test(clean)) {
    return fallback;
  }
  return clean;
}

  useEffect(() => {
    const root = document.documentElement;
    const pColor = sanitizeNonGreenBrandColor(branding?.primaryColor, '#212EE4');
    const sColor = sanitizeNonGreenBrandColor(branding?.secondaryColor, '#F9B602');
    root.style.setProperty('--green', pColor);
    root.style.setProperty('--primary', pColor);
    root.style.setProperty('--secondary', sColor);
    root.style.setProperty('--dark-green', sColor);
    root.style.setProperty('--deep-green', pColor);
    root.style.setProperty('--border', '#cdd8e9');
  }, [branding]);

  const loadBootstrap = useCallback(async () => {
    setLoading((prev) => prev || !readWebCache<CachedBootstrap>('bootstrap'));
    setLoadStage('CONNECTING');
    setLoadElapsedSec(0);
    setBootError('');
    try {
      setLoadStage('SYNCING');
      const boot = await webApi.getBootstrap();
      const bFull = boot.branding as WebBrandingFull;
      const uFull = boot.user as WebUserFull;
      setLoadStage('READY');
      setUser(uFull);
      setBranding(bFull);
      setLists(boot.lists);
      setConfigVersion(bFull.configVersion || '');
      writeWebCache<CachedBootstrap>('bootstrap', {
        user: uFull,
        branding: bFull,
        lists: boot.lists,
      });
    } catch (err) {
      if (err instanceof WebApiError && (err.status === 401 || err.status === 403)) {
        clearAllWebCaches();
        setWebToken(null);
        setHasToken(false);
      } else {
        const cached = readWebCache<CachedBootstrap>('bootstrap');
        if (!cached || !cached.user || !cached.branding) {
          setBootError(err instanceof Error ? err.message : 'Unable to connect to SnapNPay API. Please retry.');
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!loading || (user && branding)) {
      setLoadElapsedSec(0);
      return;
    }
    const t = window.setInterval(() => {
      setLoadElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(t);
  }, [loading, user, branding]);

  useEffect(() => {
    if (hasToken) {
      void loadBootstrap();
    }
  }, [hasToken, loadBootstrap]);

  // Real-time automatic sync across Web, Android, and iOS
  useEffect(() => {
    if (!hasToken) return;
    const syncNow = async () => {
      try {
        const res = await webApi.getConfigVersion();
        if (res.version && configVersion && res.version !== configVersion) {
          void loadBootstrap();
          window.dispatchEvent(new CustomEvent('snapnpay:realtime-sync'));
        }
      } catch {
        // Ignore transient offline intervals
      }
    };

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncNow();
      }
    }, 30_000);

    const onFocus = () => {
      void syncNow();
    };
    const onOnline = () => {
      void loadBootstrap();
      window.dispatchEvent(new CustomEvent('snapnpay:realtime-sync'));
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [hasToken, configVersion, loadBootstrap]);

  async function handleSignOut() {
    await signOutWebFirebase();
    clearAllWebCaches();
    setWebToken(null);
    setHasToken(false);
    setUser(null);
    setBranding(null);
  }

  function handleUserProfileUpdated(updated: WebUserFull) {
    setUser(updated);
    if (branding) {
      writeWebCache<CachedBootstrap>('bootstrap', {
        user: updated,
        branding,
        lists,
      });
    }
  }

  if (!hasToken) {
    return <LoginView onSuccess={() => setHasToken(true)} />;
  }

  if (loading && (!user || !branding)) {
    const stageText =
      loadStage === 'CONNECTING'
        ? 'Connecting securely to SnapNPay API…'
        : loadStage === 'SYNCING'
          ? 'Syncing profile, policy rules & dropdown options…'
          : 'Finalizing workspace…';
    const isSlow = loadElapsedSec >= 10;
    return (
      <div className="auth-center">
        <div className="card" style={{ textAlign: 'center', maxWidth: 400, width: '100%' }}>
          <div className="brand-logo-box" style={{ margin: '0 auto 12px', width: 54, height: 54 }}>
            <GuardiansUmbrellaSvg size={32} />
          </div>
          <h2 className="font-display">Loading SnapNPay…</h2>
          <p style={{ fontSize: 13, color: 'var(--muted)', margin: '6px 0 10px' }}>
            {stageText} ({loadElapsedSec}s)
          </p>
          <div style={{ textAlign: 'left', fontSize: 12, color: 'var(--muted)', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 10, padding: '8px 12px', marginBottom: 12, display: 'grid', gap: 4 }}>
            <div>✓ Authenticated session</div>
            <div>{loadStage === 'READY' ? '✓' : '•'} Fetching Google Sheet &amp; policy config</div>
          </div>
          {isSlow ? (
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary" onClick={() => void loadBootstrap()}>
                Retry Sync
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => void handleSignOut()}>
                Sign Out
              </button>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  if (!user || !branding) {
    return (
      <div className="auth-center">
        <div className="card" style={{ textAlign: 'center', maxWidth: 420, width: '100%' }}>
          <div className="brand-logo-box" style={{ margin: '0 auto 12px' }}>
            <GuardiansUmbrellaSvg size={28} />
          </div>
          <h2 className="font-display">Unable to Load Workspace</h2>
          <p className="muted" style={{ marginBottom: 16 }}>
            {bootError || 'SnapNPay could not load your profile and organization rules.'}
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={() => void loadBootstrap()}>
              Retry Connection
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void handleSignOut()}>
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isPrivileged = user.role === 'ADMIN' || user.role === 'FINANCE' || user.role === 'MANAGER';

  return (
    <CorbelNavShell
      user={user}
      branding={branding}
      tab={tab}
      onSelectTab={setTab}
      isPrivileged={isPrivileged}
      onSignOut={() => void handleSignOut()}
    >
      {tab === 'HOME' ? (
        <EmployeeDashboard user={user} branding={branding} onNavigate={(t) => setTab(t as NavTabId)} />
      ) : null}
      {tab === 'NEW_EXPENSE' ? (
        <NewExpenseView
          user={user}
          branding={branding}
          lists={lists}
          onSubmitted={() => setTab('SUBMISSIONS')}
        />
      ) : null}
      {tab === 'SUBMISSIONS' ? <SubmissionsView /> : null}
      {tab === 'NOTIFICATIONS' ? <NotificationsView /> : null}
      {tab === 'PROFILE' ? (
        <ProfileView
          user={user}
          branding={branding}
          onSignOut={() => void handleSignOut()}
          onProfileUpdated={handleUserProfileUpdated}
        />
      ) : null}
      {tab === 'ADMIN' && isPrivileged ? (
        <Suspense
          fallback={
            <div className="panel" style={{ padding: 28, textAlign: 'center', color: 'var(--muted)' }}>
              Loading Admin Console…
            </div>
          }
        >
          <AdminConsole branding={branding} userRole={user.role} onConfigMutated={() => void loadBootstrap()} />
        </Suspense>
      ) : null}
    </CorbelNavShell>
  );
}
