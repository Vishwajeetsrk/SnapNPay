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
import { LoadingManager, type LoadingSnapshot } from './services/loadingManager';
import { type LoadingStage } from './utils/loadingProgress';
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
  const managerRef = useState(() => new LoadingManager(initialCache ? 'cached' : 'cold'))[0];
  const [loadState, setLoadState] = useState<LoadingSnapshot>(() => managerRef.getState());

  useEffect(() => {
    return managerRef.subscribe(setLoadState);
  }, [managerRef]);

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
    const cached = readWebCache<CachedBootstrap>('bootstrap');
    const hasCache = Boolean(cached?.user && cached?.branding);
    const mgr = managerRef;
    let activeStage: LoadingStage = 'INITIALIZING';
    mgr.reset(hasCache ? 'cached' : 'cold');
    mgr.completeStage('INITIALIZING');

    setLoading((prev) => prev || !hasCache);
    try {
      activeStage = 'RESTORING_SESSION';
      mgr.startStage('RESTORING_SESSION');
      const token = getWebToken();
      if (!token) {
        throw new WebApiError(401, 'SNP-AUTH-001', 'No active SnapNPay session found.');
      }
      mgr.completeStage('RESTORING_SESSION');

      activeStage = 'RESTORING_CACHE';
      mgr.startStage('RESTORING_CACHE');
      if (hasCache && cached) {
        setUser(cached.user);
        setBranding(cached.branding);
        setLists(cached.lists || []);
        setConfigVersion(cached.branding.configVersion || '');
        mgr.completeStage('RESTORING_CACHE');
        mgr.completeStage('READY');
        setLoading(false);
      } else {
        mgr.completeStage('RESTORING_CACHE');
      }

      activeStage = 'AUTHENTICATING';
      mgr.startStage('AUTHENTICATING');
      mgr.completeStage('AUTHENTICATING');

      activeStage = 'LOADING_CONFIG';
      mgr.startStage('LOADING_CONFIG');
      const prefetchRecordsPromise =
        !hasCache && !readWebCache('my_submissions')
          ? webApi.listRecords({ page: 1, pageSize: 10 }).catch(() => null)
          : Promise.resolve(null);
      const boot = await webApi.getBootstrap();
      const bFull = boot.branding as WebBrandingFull;
      if (!bFull || !bFull.organizationName) {
        throw new Error('Organization configuration payload is incomplete.');
      }
      mgr.completeStage('LOADING_CONFIG');

      activeStage = 'LOADING_PROFILE';
      mgr.startStage('LOADING_PROFILE');
      const uFull = boot.user as WebUserFull;
      if (!uFull || !uFull.email) {
        throw new Error('User profile mapping could not be verified.');
      }
      mgr.completeStage('LOADING_PROFILE');

      activeStage = 'LOADING_DROPDOWNS';
      mgr.startStage('LOADING_DROPDOWNS');
      if (!Array.isArray(boot.lists)) {
        throw new Error('Dropdown configuration failed to load.');
      }
      mgr.completeStage('LOADING_DROPDOWNS');

      activeStage = 'LOADING_SUBMISSIONS';
      mgr.startStage('LOADING_SUBMISSIONS');
      void prefetchRecordsPromise.then((rec) => {
        if (rec && Array.isArray(rec.items)) {
          writeWebCache('my_submissions', rec.items);
        }
      });
      mgr.completeStage('LOADING_SUBMISSIONS');

      activeStage = 'SYNCING_WORKSPACE';
      mgr.startStage('SYNCING_WORKSPACE');
      writeWebCache<CachedBootstrap>('bootstrap', {
        user: uFull,
        branding: bFull,
        lists: boot.lists,
      });
      mgr.completeStage('SYNCING_WORKSPACE');

      activeStage = 'VERIFYING';
      mgr.startStage('VERIFYING');
      setUser(uFull);
      setBranding(bFull);
      setLists(boot.lists);
      setConfigVersion(bFull.configVersion || '');
      mgr.completeStage('VERIFYING');

      mgr.completeStage('READY');
      if (import.meta.env.DEV && mgr.getState().totalDurationMs !== undefined) {
        console.info(
          `[SnapNPay Startup] mode=${mgr.getState().startupMode} totalMs=${mgr.getState().totalDurationMs}`
        );
      }
    } catch (err) {
      if (err instanceof WebApiError && (err.status === 401 || err.status === 403)) {
        clearAllWebCaches();
        setWebToken(null);
        setHasToken(false);
      } else {
        const latestCached = readWebCache<CachedBootstrap>('bootstrap');
        if (!latestCached || !latestCached.user || !latestCached.branding) {
          const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
          mgr.failStage(activeStage, err, isOffline);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [managerRef]);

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
        stage={loadState.stage}
        targetProgress={loadState.progress}
        subtitle={loadState.subtitle}
        errorCode={loadState.errorCode}
        errorMessage={loadState.errorMessage}
        onRetry={() => void loadBootstrap()}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  if (!user || !branding) {
    return (
      <LoadingScreen
        stage="ERROR"
        targetProgress={0}
        errorCode={loadState.errorCode || 'SNP-LOAD-008'}
        errorMessage={loadState.errorMessage || 'SnapNPay could not load your profile and organization rules.'}
        onRetry={() => void loadBootstrap()}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  const isPrivileged = user.role === 'ADMIN' || user.role === 'FINANCE' || user.role === 'MANAGER';
  const cachedDash = readWebCache<{ unreadNotifications?: number }>('dashboard');
  const unreadAlerts = Number(cachedDash?.unreadNotifications || 0);

  return (
    <>
      <SuccessPopupHost />
      <CorbelNavShell
      user={user}
      branding={branding}
      tab={tab}
      onSelectTab={setTab}
      isPrivileged={isPrivileged}
      unreadAlerts={unreadAlerts}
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
          <AdminConsole
            branding={branding}
            userRole={user.role}
            userEmail={user.email}
            onConfigMutated={() => void loadBootstrap()}
          />
        </Suspense>
      ) : null}
      </CorbelNavShell>
    </>
  );
}
