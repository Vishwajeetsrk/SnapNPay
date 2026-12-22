import {
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { MotionConfig, motion } from 'motion/react';
import {
  Bell,
  ExternalLink,
  Home,
  PlusCircle,
  Receipt,
  Sheet,
  ShieldCheck,
} from 'lucide-react';
import type { WebBrandingFull, WebUserFull } from '../extendedApi';
import { GuardiansUmbrellaSvg } from './BrandMark';
import { PlatedTabBar, type PlatedTabItem } from './ui/plated-tab-bar';

export type NavTabId = 'HOME' | 'NEW_EXPENSE' | 'SUBMISSIONS' | 'NOTIFICATIONS' | 'ADMIN' | 'PROFILE';

const EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];
const IN_OUT: [number, number, number, number] = [0.65, 0, 0.35, 1];

function initialsOf(name?: string): string {
  return (name || 'U')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
}

export function UserAvatarBubble({
  user,
  size = 34,
}: {
  user: WebUserFull;
  size?: number;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [user.avatarUrl]);

  if (user.avatarUrl && !imgFailed) {
    return (
      <img
        src={user.avatarUrl}
        alt={user.name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          objectFit: 'cover',
          border: '1.5px solid var(--border)',
          flexShrink: 0,
        }}
      />
    );
  }
  return (
    <span
      className="cb-avatar-initials"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
      aria-hidden="true"
    >
      {initialsOf(user.name)}
    </span>
  );
}

export function RisePageTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <motion.div
      key={title}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: EXPO }}
      className="cb-page-head"
    >
      <div>
        <h1 className="font-display cb-page-title">{title}</h1>
        {subtitle ? <div className="cb-page-sub">{subtitle}</div> : null}
      </div>
    </motion.div>
  );
}

export function CorbelNavShell({
  user,
  branding,
  tab,
  onSelectTab,
  isPrivileged,
  unreadAlerts = 0,
  onSignOut,
  children,
}: {
  user: WebUserFull;
  branding: WebBrandingFull;
  tab: NavTabId;
  onSelectTab: (next: NavTabId) => void;
  isPrivileged: boolean;
  unreadAlerts?: number;
  onSignOut: () => void;
  children: ReactNode;
}) {
  const [profileOpen, setProfileOpen] = useState(false);

  const navItems: PlatedTabItem<NavTabId>[] = [
    { id: 'HOME', label: 'Home', icon: <Home size={15} /> },
    ...(user.role !== 'VIEWER'
      ? [{ id: 'NEW_EXPENSE' as const, label: 'New Expense', icon: <PlusCircle size={15} /> }]
      : []),
    { id: 'SUBMISSIONS', label: 'Submissions', icon: <Receipt size={15} /> },
    { id: 'NOTIFICATIONS', label: 'Alerts', icon: <Bell size={15} />, showDot: unreadAlerts > 0 },
    ...(isPrivileged ? [{ id: 'ADMIN' as const, label: 'Admin', icon: <ShieldCheck size={15} /> }] : []),
  ];

  const titles: Record<NavTabId, { title: string; subtitle: string }> = {
    HOME: { title: 'Workspace Overview', subtitle: `${branding.organizationName} • ${user.sheetName ? `Sheet Tab: ${user.sheetName}` : 'Google Workspace Connected'}` },
    NEW_EXPENSE: { title: 'New Expense Claim', subtitle: '11 quick steps • Autofill, compression & instant Drive + Sheet sync' },
    SUBMISSIONS: { title: 'My Submissions', subtitle: 'Track approvals, receipts, payment proof, comments & Sheet rows' },
    NOTIFICATIONS: { title: 'Alerts & Activity', subtitle: 'Live updates on syncs, mismatches & system health' },
    ADMIN: { title: 'Admin Control Center', subtitle: 'Manage users, Sheet tabs, Drive, emails, OCR & system health' },
    PROFILE: { title: 'My Profile & Access', subtitle: 'Photo, display name, workspace shortcuts & security' },
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="cb-shell app-shell">
        {/* Ambient soft brand wash */}
        <div className="cb-ambient" aria-hidden="true">
          <i className="cb-blob-1" />
          <i className="cb-blob-2" />
        </div>

        {/* Glass Topbar with Brand, Magnification Dock & Profile Dropdown */}
        <header className="topbar cb-topbar">
          <div className="topbar-inner">
            <button
              type="button"
              onClick={() => onSelectTab('HOME')}
              className="brand-row"
              style={{ background: 'transparent', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left' }}
            >
              <div className="brand-logo-box">
                <GuardiansUmbrellaSvg size={28} />
              </div>
              <div>
                <div className="brand-title">{branding.appName || 'SnapNPay'}</div>
                <div className="brand-sub">{branding.organizationName}</div>
              </div>
            </button>

            <div className="cb-desktop-pills">
              <PlatedTabBar items={navItems} value={tab} onSelect={onSelectTab} />
            </div>

            <div className="cb-top-right">
              {branding.spreadsheetUrl ? (
                <a
                  href={user.sheetUrl || branding.spreadsheetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="cb-top-link"
                  title="Open Connected Google Sheet"
                >
                  <Sheet size={14} /> <span className="cb-hide-sm">Sheet</span> <ExternalLink size={11} />
                </a>
              ) : null}
              {/* Profile Dropdown (Glassmorphism style) */}
              <div className="cb-profile-dropdown-wrapper">
                <button
                  type="button"
                  className={`cb-profile-pill ${tab === 'PROFILE' ? 'active' : ''}`}
                  title="Profile Menu"
                  aria-expanded={profileOpen}
                  onClick={() => setProfileOpen((open) => !open)}
                >
                  <UserAvatarBubble user={user} size={30} />
                  <span className="cb-profile-meta">
                    <strong>{user.name.split(' ')[0]}</strong>
                    <small>{user.role}</small>
                  </span>
                </button>
                <div className={`cb-profile-dropdown-menu ${profileOpen ? 'open' : ''}`}>
                  <button onClick={() => { setProfileOpen(false); onSelectTab('PROFILE'); }} className="cb-dropdown-item">
                    Profile & Account
                  </button>
                  <button onClick={() => { setProfileOpen(false); onSignOut(); }} className="cb-dropdown-item text-danger">
                    Sign out
                  </button>
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="page-wrap cb-main">
          <RisePageTitle title={titles[tab].title} subtitle={titles[tab].subtitle} />
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, ease: EXPO }}
          >
            {children}
          </motion.div>
        </main>
      </div>
    </MotionConfig>
  );
}
