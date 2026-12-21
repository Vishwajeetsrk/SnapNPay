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
import { LoadingScreen } from './components/LoadingScreen';
import { STAGE_PROGRESS_MAP, type LoadingStage } from './utils/loadingProgress';
import { CorbelNavShell, type NavTabId } from './components/CorbelNavShell';
import { LoginView } from './components/LoginView';
import { SuccessPopupHost } from './components/ui/SuccessPopup';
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
  const [loadStage, setLoadStage] = useState<LoadingStage>('INITIALIZING');
  const [bootError, setBootError] = useState('');

function sanitizeBrandColor(color?: string, fallback = '#142847'): string {
  const clean = String(color || '').trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(clean)) {
    return fallback;
  }
  return clean;
}

  useEffect(() => {
    const root = document.documentElement;
    const pColor = sanitizeBrandColor(branding?.primaryColor, '#142847');
    const sColor = sanitizeBrandColor(branding?.secondaryColor, '#FDBF08');
    root.style.setProperty('--green', pColor);
    root.style.setProperty('--primary', pColor);
    root.style.setProperty('--secondary', sColor);
    root.style.setProperty('--dark-green', sColor);
    root.style.setProperty('--deep-green', pColor);
    root.style.setProperty('--border', '#cdd8e9');
  }, [branding]);

  const loadBootstrap = useCallback(async () => {
    const hasCache = Boolean(readWebCache<CachedBootstrap>('bootstrap'));
    setLoading((prev) => prev || !hasCache);
    setLoadStage('AUTHENTICATING');
    setBootError('');
    try {
      setLoadStage('LOADING_CONFIG');
      const bootPromise = webApi.getBootstrap();
      setLoadStage('SYNCING_WORKSPACE');
      const boot = await bootPromise;
      setLoadStage('VERIFYING');
      const bFull = boot.branding as WebBrandingFull;
      const uFull = boot.user as WebUserFull;
      setLoadStage('READY');
      if (!hasCache) {
        await new Promise((resolve) => window.setTimeout(resolve, 180));
      }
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
          setLoadStage('ERROR');
          setBootError(err instanceof Error ? err.message : 'Unable to connect to SnapNPay API. Please retry.');
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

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
    return (
      <LoadingScreen
        stage={loadStage}
        targetProgress={STAGE_PROGRESS_MAP[loadStage]}
      />
    );
  }

  if (!user || !branding) {
    return (
      <LoadingScreen
        stage="ERROR"
        targetProgress={0}
        errorMessage={bootError || 'SnapNPay could not load your profile and organization rules.'}
        onRetry={() => void loadBootstrap()}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  const isPrivileged = user.role === 'ADMIN' || user.role === 'FINANCE' || user.role === 'MANAGER';

  return (
    <>
      <SuccessPopupHost />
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
      {tab === 'SUBMISSIONS' ? <SubmissionsView user={user} lists={lists} /> : null}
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
    </>
  );
}
