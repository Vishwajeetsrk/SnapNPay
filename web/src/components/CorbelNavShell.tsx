import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { MotionConfig, animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import {
  Bell,
  ExternalLink,
  FolderOpen,
  Home,
  PlusCircle,
  Receipt,
  Sheet,
  ShieldCheck,
  User,
} from 'lucide-react';
import { MagnificationDock } from './ui/magnification-dock';
import { setWebToken } from '../api';
import type { WebBrandingFull, WebUserFull } from '../extendedApi';
import { GuardiansUmbrellaSvg } from './BrandMark';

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
  if (user.avatarUrl) {
    return (
      <img
        src={user.avatarUrl}
        alt={user.name}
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

interface PillItem {
  id: NavTabId;
  label: string;
  icon: ReactNode;
}

function CorbelPillTabs({
  items,
  value,
  onSelect,
}: {
  items: PillItem[];
  value: NavTabId;
  onSelect: (id: NavTabId) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const l = useMotionValue(0);
  const r = useMotionValue(0);
  const t = useMotionValue(0);
  const b = useMotionValue(0);
  const op = useMotionValue(0);
  const clip = useTransform([l, r, t, b], ([a, c, d, e]) => `inset(${d}px ${c}px ${e}px ${a}px round 999px)`);
  const prev = useRef<[number, number] | null>(null);
  const reduce = useReducedMotion();

  const place = useCallback(
    (animated: boolean) => {
      const box = track.current;
      if (!box) return;
      const el = box.querySelector<HTMLElement>(`[data-tab="${value}"]`);
      if (!el || !el.offsetWidth) {
        animate(op, 0, { duration: 0.2 });
        prev.current = null;
        return;
      }
      const w = box.scrollWidth;
      const h = box.offsetHeight;
      const l0 = el.offsetLeft;
      const r0 = w - (el.offsetLeft + el.offsetWidth);
      t.set(el.offsetTop);
      b.set(h - (el.offsetTop + el.offsetHeight));
      const p = prev.current;
      prev.current = [l0, r0];
      if (!animated || reduce || !p) {
        l.set(l0);
        r.set(r0);
        animate(op, 1, { duration: p || !animated ? 0 : 0.25 });
        return;
      }
      animate(op, 1, { duration: 0.18 });
      const right = l0 > p[0];
      animate(l, l0, { duration: right ? 0.5 : 0.32, ease: right ? IN_OUT : [0.22, 1, 0.36, 1] });
      animate(r, r0, { duration: right ? 0.32 : 0.5, ease: right ? [0.22, 1, 0.36, 1] : IN_OUT });
    },
    [value, reduce, l, r, t, b, op]
  );

  useLayoutEffect(() => {
    place(true);
  }, [place]);

  useEffect(() => {
    const box = track.current;
    if (!box) return;
    const ro = new ResizeObserver(() => place(false));
    ro.observe(box);
    return () => ro.disconnect();
  }, [place]);

  const renderRow = (overlay: boolean) =>
    items.map((it) =>
      overlay ? (
        <span key={it.id} className="cb-pill-item cb-pill-item-active">
          {it.icon}
          <span>{it.label}</span>
        </span>
      ) : (
        <button
          key={it.id}
          type="button"
          data-tab={it.id}
          aria-current={value === it.id ? 'page' : undefined}
          onClick={() => onSelect(it.id)}
          className="cb-pill-item"
        >
          {it.icon}
          <span>{it.label}</span>
        </button>
      )
    );

  return (
    <nav aria-label="Primary Navigation" className="cb-pill-nav">
      <div ref={track} className="cb-pill-track">
        {renderRow(false)}
        <motion.span aria-hidden="true" className="cb-pill-overlay" style={{ clipPath: clip, opacity: op }}>
          {renderRow(true)}
        </motion.span>
      </div>
    </nav>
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
  children,
}: {
  user: WebUserFull;
  branding: WebBrandingFull;
  tab: NavTabId;
  onSelectTab: (next: NavTabId) => void;
  isPrivileged: boolean;
  children: ReactNode;
}) {
  const [sheetOpenNote] = useState(false);

  const navItems: PillItem[] = [
    { id: 'HOME', label: 'Home', icon: <Home size={15} /> },
    ...(user.role !== 'VIEWER'
      ? [{ id: 'NEW_EXPENSE' as const, label: 'New Expense', icon: <PlusCircle size={15} /> }]
      : []),
    { id: 'SUBMISSIONS', label: 'Submissions', icon: <Receipt size={15} /> },
    { id: 'NOTIFICATIONS', label: 'Alerts', icon: <Bell size={15} /> },
    ...(isPrivileged ? [{ id: 'ADMIN' as const, label: 'Admin', icon: <ShieldCheck size={15} /> }] : []),
  ];

  const dockItems: Array<{ id: NavTabId; label: string; icon: ReactNode }> = [
    ...navItems,
    { id: 'PROFILE', label: 'Profile', icon: <User size={17} /> },
  ];

  const titles: Record<NavTabId, { title: string; subtitle: string }> = {
    HOME: { title: 'Workspace Overview', subtitle: `${branding.organizationName} • ${user.sheetName ? `Sheet Tab: ${user.sheetName}` : 'Google Workspace Connected'}` },
    NEW_EXPENSE: { title: 'New Expense Claim', subtitle: '13 quick steps • Autofill, compression & instant Drive + Sheet sync' },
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

        {/* Left vertical floating dock (Desktop >= 1024px) & Bottom floating dock (Mobile < 1024px) */}
        <aside className="cb-dock-wrap" aria-label="Quick Dock Navigation">
          <nav className="cb-dock">
            {dockItems.map((d) => {
              const active = tab === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => onSelectTab(d.id)}
                  aria-label={d.label}
                  aria-current={active ? 'page' : undefined}
                  className={`cb-dock-btn ${active ? 'active' : ''}`}
                >
                  {d.icon}
                  <span className="cb-dock-tooltip">{d.label}</span>
                </button>
              );
            })}
            {(user.sheetUrl || branding.spreadsheetUrl) ? (
              <>
                <span className="cb-dock-sep" aria-hidden="true" />
                <a
                  href={user.sheetUrl || branding.spreadsheetUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open Google Sheet"
                  className="cb-dock-btn cb-dock-desktop-only"
                >
                  <Sheet size={17} />
                  <span className="cb-dock-tooltip">Google Sheet ↗</span>
                </a>
              </>
            ) : null}
            {(user.driveFolderUrl || branding.rootDriveFolderUrl) && !sheetOpenNote ? (
              <a
                href={user.driveFolderUrl || branding.rootDriveFolderUrl}
                target="_blank"
                rel="noreferrer"
                aria-label="Open Google Drive"
                className="cb-dock-btn cb-dock-desktop-only"
              >
                <FolderOpen size={17} />
                <span className="cb-dock-tooltip">Drive Folder ↗</span>
              </a>
            ) : null}
          </nav>
        </aside>

        {/* Glass Topbar with Brand, Sliding Corbel Pill Nav & Clickable Top Profile Avatar */}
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

            <div className="cb-desktop-pills" style={{ display: 'flex', flex: 1, justifyContent: 'center' }}>
              <MagnificationDock
                items={navItems.map(item => ({
                  icon: item.icon,
                  label: item.label,
                  isActive: item.id === tab,
                  onClick: () => onSelectTab(item.id)
                }))}
                panelHeight={58}
                baseItemSize={40}
                magnification={52}
              />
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
                >
                  <UserAvatarBubble user={user} size={30} />
                  <span className="cb-profile-meta" style={{ display: 'none' }}>
                    <strong>{user.name.split(' ')[0]}</strong>
                    <small>{user.role}</small>
                  </span>
                </button>
                <div className="cb-profile-dropdown-menu">
                  <button onClick={() => onSelectTab('PROFILE')} className="cb-dropdown-item">
                    Settings (Show all profile)
                  </button>
                  <button onClick={() => { setWebToken(null); window.location.reload(); }} className="cb-dropdown-item text-danger">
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
