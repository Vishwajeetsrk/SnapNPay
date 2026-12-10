import { useCallback, useEffect, useState } from 'react';
import { Bell, Home, PlusCircle, Receipt, ShieldCheck, User } from 'lucide-react';
import {
  WebApiError,
  getWebToken,
  setWebToken,
  webApi,
  type WebBranding,
  type WebDropdownOption,
  type WebUser,
} from './api';
import { signOutWebFirebase } from './firebase';
import { GuardiansUmbrellaSvg } from './components/BrandMark';
import { LoginView } from './components/LoginView';
import {
  EmployeeDashboard,
  NewExpenseView,
  NotificationsView,
  ProfileView,
  SubmissionsView,
} from './components/EmployeeViews';
import { AdminConsole } from './components/AdminViews';

type ActiveTab = 'HOME' | 'NEW_EXPENSE' | 'SUBMISSIONS' | 'NOTIFICATIONS' | 'PROFILE' | 'ADMIN';

export function App() {
  const [hasToken, setHasToken] = useState(Boolean(getWebToken()));
  const [user, setUser] = useState<WebUser | null>(null);
  const [branding, setBranding] = useState<WebBranding | null>(null);
  const [lists, setLists] = useState<WebDropdownOption[]>([]);
  const [configVersion, setConfigVersion] = useState<string>('');
  const [tab, setTab] = useState<ActiveTab>('HOME');
  const [loading, setLoading] = useState(false);
  const [bootError, setBootError] = useState('');

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setBootError('');
    try {
      const boot = await webApi.getBootstrap();
      setUser(boot.user);
      setBranding(boot.branding);
      setLists(boot.lists);
      setConfigVersion(boot.branding.configVersion || '');
    } catch (err) {
      if (err instanceof WebApiError && (err.status === 401 || err.status === 403)) {
        setWebToken(null);
        setHasToken(false);
      } else {
        setBootError(err instanceof Error ? err.message : 'Unable to connect to SnapNPay API. Please retry.');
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

  // Automatic config propagation across Web, Android, and iOS
  useEffect(() => {
    if (!hasToken) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await webApi.getConfigVersion();
        if (res.version && configVersion && res.version !== configVersion) {
          void loadBootstrap();
        }
      } catch {
        // Ignore transient offline intervals
      }
    }, 30_000);

    const onFocus = async () => {
      try {
        const res = await webApi.getConfigVersion();
        if (res.version && configVersion && res.version !== configVersion) {
          void loadBootstrap();
        }
      } catch {
        // Ignore offline focus
      }
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [hasToken, configVersion, loadBootstrap]);

  async function handleSignOut() {
    await signOutWebFirebase();
    setWebToken(null);
    setHasToken(false);
    setUser(null);
    setBranding(null);
  }

  if (!hasToken) {
    return <LoginView onSuccess={() => setHasToken(true)} />;
  }

  if (loading && (!user || !branding)) {
    return (
      <div className="auth-center">
        <div className="card" style={{ textAlign: 'center', maxWidth: 340, width: '100%' }}>
          <div className="brand-logo-box" style={{ margin: '0 auto 12px' }}>
            <GuardiansUmbrellaSvg size={28} />
          </div>
          <h2 className="font-display">Loading SnapNPay…</h2>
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
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-row">
            <div className="brand-logo-box">
              <GuardiansUmbrellaSvg size={28} />
            </div>
            <div>
              <div className="brand-title">{branding.appName || 'SnapNPay'}</div>
              <div className="brand-sub">
                {branding.organizationName} • {branding.tagline}
              </div>
            </div>
          </div>

          <nav className="nav-pills" aria-label="Primary Navigation">
            <button className={`nav-btn ${tab === 'HOME' ? 'active' : ''}`} onClick={() => setTab('HOME')}>
              <Home size={15} /> Home
            </button>
            <button className={`nav-btn ${tab === 'NEW_EXPENSE' ? 'active' : ''}`} onClick={() => setTab('NEW_EXPENSE')}>
              <PlusCircle size={15} /> New Expense
            </button>
            <button className={`nav-btn ${tab === 'SUBMISSIONS' ? 'active' : ''}`} onClick={() => setTab('SUBMISSIONS')}>
              <Receipt size={15} /> Submissions
            </button>
            <button className={`nav-btn ${tab === 'NOTIFICATIONS' ? 'active' : ''}`} onClick={() => setTab('NOTIFICATIONS')}>
              <Bell size={15} /> Alerts
            </button>
            {isPrivileged ? (
              <button className={`nav-btn ${tab === 'ADMIN' ? 'active' : ''}`} onClick={() => setTab('ADMIN')}>
                <ShieldCheck size={15} /> Admin
              </button>
            ) : null}
            <button className={`nav-btn ${tab === 'PROFILE' ? 'active' : ''}`} onClick={() => setTab('PROFILE')}>
              <User size={15} /> {user.name.split(' ')[0]}
            </button>
          </nav>
        </div>
      </header>

      <main className="page-wrap">
        {tab === 'HOME' ? (
          <EmployeeDashboard user={user} branding={branding} onNavigate={(t) => setTab(t as ActiveTab)} />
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
        {tab === 'PROFILE' ? <ProfileView user={user} branding={branding} onSignOut={() => void handleSignOut()} /> : null}
        {tab === 'ADMIN' && isPrivileged ? (
          <AdminConsole branding={branding} onConfigMutated={() => void loadBootstrap()} />
        ) : null}
      </main>
    </div>
  );
}
