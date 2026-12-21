import React, { useEffect, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  BrowserRouter, Routes, Route, Navigate,
  useParams, useLocation, Link, useSearchParams, useNavigate,
} from 'react-router-dom';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import {
  LayoutDashboard, Bug, Layers, GitBranch,
  Puzzle, Shield, Activity, Settings, LogOut,
  Search, X, ChevronRight, BarChart3, Play,
  Sun, Moon, GripVertical, Users, Menu,
} from 'lucide-react';
import { useIsDesktop } from './hooks/useMediaQuery';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { ThemeProvider, useTheme } from './hooks/useTheme';
import { api } from './api';
import { cn } from './lib/utils';
import { JinniLogo } from './components/JinniLogo';
import { JinniLoadingOverlay } from './components/JinniLoader';
import LoginPage from './pages/LoginPage';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import VerifyEmailPage from './pages/VerifyEmailPage';
import ProjectsPage from './pages/ProjectsPage';
import SessionsPage from './pages/SessionsPage';
import BugsPage from './pages/BugsPage';
import BugDetailPage from './pages/BugDetailPage';
import SettingsPage from './pages/SettingsPage';
import ReleasesPage from './pages/ReleasesPage';
import IntegrationsPage from './pages/IntegrationsPage';
import RulesPage from './pages/RulesPage';
import SystemHealthPage from './pages/SystemHealthPage';
import OverviewPage from './pages/OverviewPage';
import ActivityFeedPage from './pages/ActivityFeedPage';
import OnboardingPage from './pages/OnboardingPage';
import ClustersPage from './pages/ClustersPage';
import PlatformAdminsPage from './pages/PlatformAdminsPage';
import NotificationBell from './components/NotificationBell';
import TeamPage from './pages/TeamPage';
import InvitePage from './pages/InvitePage';
import { safeNextPath, NEXT_PATH_KEY } from './lib/nextPath';
import VerifyEmailBanner from './components/VerifyEmailBanner';

function RequireAuth({ children }: { children: React.ReactNode }) {
  const token = localStorage.getItem('token');
  const { loading } = useAuth();
  if (!token) return <Navigate to="/login" replace />;
  // While the sign-in check runs, the page renders behind a dimmed overlay
  // with a small floating loader badge.
  return (
    <>
      {children}
      {loading && <JinniLoadingOverlay label="Loading jinAi" />}
    </>
  );
}

function OAuthTokenHandler() {
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  // OAuth sign-in lands on "/?token=<jwt>". Other pages use ?token= for their
  // own one-time tokens (email verification, password reset, invitations), so
  // only the home page may treat it as a session token.
  const token = pathname === '/' ? params.get('token') : null;
  useEffect(() => {
    if (token) {
      localStorage.setItem('token', token);
      const next = safeNextPath(sessionStorage.getItem(NEXT_PATH_KEY));
      sessionStorage.removeItem(NEXT_PATH_KEY);
      window.location.replace(next ?? '/');
    }
  }, [token]);
  return null;
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <OAuthTokenHandler />
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />
            <Route path="/invite" element={<InvitePage />} />
            <Route path="/onboarding" element={<RequireAuth><OnboardingPage /></RequireAuth>} />
            <Route path="/" element={<RequireAuth><ProjectsPage /></RequireAuth>} />
            <Route path="/platform/admins" element={<RequireAuth><PlatformAdminsPage /></RequireAuth>} />
            <Route path="/projects/:projectId/overview"      element={<RequireAuth><ProjectLayout><OverviewPage /></ProjectLayout></RequireAuth>} />
            <Route path="/projects/:projectId/sessions"      element={<RequireAuth><ProjectLayout><SessionsPage /></ProjectLayout></RequireAuth>} />
            <Route path="/projects/:projectId/bugs"          element={<RequireAuth><ProjectLayout><BugsPage /></ProjectLayout></RequireAuth>} />
            <Route path="/projects/:projectId/bugs/:bugId"   element={<RequireAuth><ProjectLayout><BugDetailPage /></ProjectLayout></RequireAuth>} />
            <Route path="/projects/:projectId/settings"      element={<RequireAuth><ProjectLayout><SettingsPage /></ProjectLayout></RequireAuth>} />
            <Route path="/projects/:projectId/releases"      element={<RequireAuth><ProjectLayout><ReleasesPage /></ProjectLayout></RequireAuth>} />
            <Route path="/projects/:projectId/integrations"  element={<RequireAuth><ProjectLayout><IntegrationsPage /></ProjectLayout></RequireAuth>} />
            <Route path="/projects/:projectId/rules"         element={<RequireAuth><ProjectLayout><RulesPage /></ProjectLayout></RequireAuth>} />
            <Route path="/projects/:projectId/clusters"      element={<RequireAuth><ProjectLayout><ClustersPage /></ProjectLayout></RequireAuth>} />
            <Route path="/projects/:projectId/health"        element={<RequireAuth><ProjectLayout><SystemHealthPage /></ProjectLayout></RequireAuth>} />
            <Route path="/projects/:projectId/activity"      element={<RequireAuth><ProjectLayout><ActivityFeedPage /></ProjectLayout></RequireAuth>} />
            <Route path="/projects/:projectId/team"          element={<RequireAuth><ProjectLayout><TeamPage /></ProjectLayout></RequireAuth>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
    </MotionConfig>
  );
}

interface NavItem {
  path: string;
  label: string;
  icon: React.ReactNode;
  badge?: string;
}

function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button
      onClick={toggleTheme}
      title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
      className="w-7 h-7 flex items-center justify-center rounded-md text-th-3 hover:text-th-2 hover:bg-th-surface-2 transition-colors duration-150"
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={theme}
          initial={{ rotate: -90, opacity: 0, scale: 0.6 }}
          animate={{ rotate: 0, opacity: 1, scale: 1 }}
          exit={{ rotate: 90, opacity: 0, scale: 0.6 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="flex"
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

function AccountMenuThemeItem() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button
      role="menuitem"
      onClick={toggleTheme}
      className="w-full flex items-center gap-3 px-4 py-3 text-sm text-th-2 hover:bg-th-surface-2"
    >
      {theme === 'dark' ? <Sun size={16} className="text-th-3" /> : <Moon size={16} className="text-th-3" />}
      {theme === 'dark' ? 'Light mode' : 'Dark mode'}
    </button>
  );
}

const SIDEBAR_MIN = 56;
const SIDEBAR_MAX = 320;
const SIDEBAR_COLLAPSE_THRESHOLD = 100; // below this snap to icon-only
const SIDEBAR_DEFAULT = 240;

/** Tooltip rendered via portal so it escapes sidebar's overflow-x-hidden */
function SidebarTooltip({ label, children, disabled }: { label: string; children: React.ReactNode; disabled?: boolean }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);

  if (disabled) return <>{children}</>;

  function showTooltip() {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPos({ top: rect.top + rect.height / 2, left: rect.right + 10 });
  }

  return (
    <div
      ref={triggerRef}
      onMouseEnter={showTooltip}
      onMouseLeave={() => setPos(null)}
    >
      {children}
      {pos && createPortal(
        <AnimatePresence>
          <motion.div
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -4 }}
            transition={{ duration: 0.12 }}
            className="fixed z-[9999] pointer-events-none -translate-y-1/2"
            style={{ top: pos.top, left: pos.left }}
          >
            <div className="bg-[var(--th-tooltip-bg)] border border-[var(--th-tooltip-border)] text-[var(--th-tooltip-text)] text-xs font-medium px-2.5 py-1.5 rounded-md shadow-lg whitespace-nowrap">
              {label}
            </div>
          </motion.div>
        </AnimatePresence>,
        document.body
      )}
    </div>
  );
}

function ProjectLayout({ children }: { children: React.ReactNode }) {
  const { projectId } = useParams<{ projectId: string }>();
  const location = useLocation();
  const nav = useNavigate();
  const { user, loading: authLoading, roleFor, refresh } = useAuth();

  // The project isn't in your memberships: maybe it was just created or you
  // just joined (stale list), so re-check once; if still missing, you have no
  // access (e.g. you were removed from the workspace).
  const hasAccess = projectId ? roleFor(projectId) !== undefined : false;
  const [recheckedFor, setRecheckedFor] = useState<string | null>(null);
  useEffect(() => {
    if (authLoading || hasAccess || !projectId || recheckedFor === projectId) return;
    let cancelled = false;
    void refresh().finally(() => { if (!cancelled) setRecheckedFor(projectId); });
    return () => { cancelled = true; };
  }, [authLoading, hasAccess, projectId, recheckedFor, refresh]);
  const noAccess = !authLoading && !hasAccess && recheckedFor === projectId;

  const handleLogout = useCallback(async () => {
    try { await api.auth.logout(); } catch { /* best-effort server revocation */ }
    localStorage.removeItem('token');
    window.location.href = '/login';
  }, []);

  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');

  // Below 1024px the sidebar is an off-canvas drawer; from 1024px up it is the
  // docked, resizable sidebar exactly as before.
  const isDesktop = useIsDesktop();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const showDrawer = !isDesktop && drawerOpen;
  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    menuButtonRef.current?.focus();
  }, []);
  // Move focus into the drawer when it opens, and keep Tab inside it.
  useEffect(() => {
    if (!showDrawer) return;
    const el = drawerRef.current;
    el?.querySelector<HTMLElement>('a[aria-current="page"], nav a')?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Tab' || !el) return;
      const items = [...el.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')];
      if (items.length === 0) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', onKey);
    // Stop the page behind from scrolling while the drawer is open.
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [showDrawer]);
  // Swipe the drawer to the left to close it.
  const swipeStartX = useRef<number | null>(null);

  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = localStorage.getItem('sidebar-width');
    return saved ? Number(saved) : SIDEBAR_DEFAULT;
  });

  const isDragging = useRef(false);
  const dragStartX = useRef(0);
  const dragStartWidth = useRef(0);

  // The icon-only state only exists for the docked (laptop) sidebar.
  const collapsed = isDesktop && sidebarWidth <= SIDEBAR_MIN;

  const startDrag = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDragging.current = true;
    dragStartX.current = e.clientX;
    dragStartWidth.current = sidebarWidth;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, [sidebarWidth]);

  useEffect(() => {
    function onMove(e: MouseEvent) {
      if (!isDragging.current) return;
      const delta = e.clientX - dragStartX.current;
      const raw = dragStartWidth.current + delta;
      const next = raw < SIDEBAR_COLLAPSE_THRESHOLD ? SIDEBAR_MIN : Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN + 1, raw));
      setSidebarWidth(next);
    }
    function onUp() {
      if (!isDragging.current) return;
      isDragging.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      setSidebarWidth((w) => {
        localStorage.setItem('sidebar-width', String(w));
        return w;
      });
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
  }, []);

  const navItems: NavItem[] = [
    { path: `/projects/${projectId}/overview`,     label: 'Overview',      icon: <LayoutDashboard size={15} /> },
    { path: `/projects/${projectId}/bugs`,         label: 'Bugs',          icon: <Bug size={15} /> },
    { path: `/projects/${projectId}/sessions`,     label: 'Sessions',      icon: <Play size={15} /> },
    { path: `/projects/${projectId}/clusters`,     label: 'Clusters',      icon: <Layers size={15} /> },
    { path: `/projects/${projectId}/releases`,     label: 'Releases',      icon: <GitBranch size={15} /> },
    { path: `/projects/${projectId}/integrations`, label: 'Integrations',  icon: <Puzzle size={15} /> },
    { path: `/projects/${projectId}/rules`,        label: 'Rules',         icon: <Shield size={15} /> },
    { path: `/projects/${projectId}/health`,       label: 'Health',        icon: <Activity size={15} /> },
    { path: `/projects/${projectId}/activity`,     label: 'Activity',      icon: <BarChart3 size={15} /> },
    { path: `/projects/${projectId}/team`,         label: 'Team',          icon: <Users size={15} /> },
    { path: `/projects/${projectId}/settings`,     label: 'Settings',      icon: <Settings size={15} /> },
  ];

  const drawerOpenRef = useRef(drawerOpen);
  useEffect(() => { drawerOpenRef.current = drawerOpen; }, [drawerOpen]);

  const allCmds = [
    ...navItems.map((n) => ({ label: n.label, action: () => nav(n.path), icon: n.icon, group: 'Navigate' })),
    { label: 'All Projects', action: () => nav('/'), icon: <ChevronRight size={14} />, group: 'Navigate' },
    { label: 'Sign out', action: handleLogout, icon: <LogOut size={14} />, group: 'Account' },
  ];

  const filteredCmds = cmdQuery
    ? allCmds.filter((c) => c.label.toLowerCase().includes(cmdQuery.toLowerCase()))
    : allCmds;

  const groupedCmds = filteredCmds.reduce<Record<string, typeof filteredCmds>>((acc, cmd) => {
    if (!acc[cmd.group]) acc[cmd.group] = [];
    acc[cmd.group].push(cmd);
    return acc;
  }, {});

  const openCmd = useCallback(() => { setDrawerOpen(false); setCmdOpen(true); setCmdQuery(''); }, []);
  const closeCmd = useCallback(() => { setCmdOpen(false); setCmdQuery(''); }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
        setCmdQuery('');
      }
      if (e.key === 'Escape') { closeCmd(); setAccountOpen(false); if (drawerOpenRef.current) closeDrawer(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeCmd, closeDrawer]);

  const initials = user?.email ? user.email[0].toUpperCase() : '?';
  const pageName = navItems.find((n) =>
    location.pathname === n.path ||
    (n.label === 'Bugs' && location.pathname.startsWith(`/projects/${projectId}/bugs`))
  )?.label ?? '';

  return (
    <div className="flex h-screen h-[100dvh] bg-th-bg text-th overflow-hidden">

      {/* ── Drawer backdrop (below 1024px) ── */}
      <AnimatePresence>
        {showDrawer && (
          <motion.div
            key="drawer-backdrop"
            className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px] lg:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={closeDrawer}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      {/* ── Sidebar: docked from 1024px up, a slide-in drawer below ── */}
      <aside
        ref={drawerRef}
        id="app-sidebar"
        aria-label="Project navigation"
        {...(!isDesktop ? { role: 'dialog', 'aria-modal': showDrawer ? true : undefined } : {})}
        inert={!isDesktop && !drawerOpen ? true : undefined}
        onTouchStart={(e) => { swipeStartX.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => {
          if (swipeStartX.current === null) return;
          const dx = e.changedTouches[0].clientX - swipeStartX.current;
          swipeStartX.current = null;
          if (!isDesktop && dx < -60) closeDrawer();
        }}
        className={cn(
          'flex-shrink-0 flex flex-col border-r border-th-sub bg-th-sidebar overflow-x-hidden',
          // Drawer (phones and tablets)
          'fixed inset-y-0 left-0 z-50 w-[min(300px,85vw)] shadow-2xl pb-safe',
          'transition-transform duration-300 ease-[var(--ease-drawer)] motion-reduce:transition-none',
          drawerOpen ? 'translate-x-0' : '-translate-x-full',
          // Docked (laptops): same as before, width set by dragging
          'lg:relative lg:inset-auto lg:z-auto lg:shadow-none lg:translate-x-0 lg:transition-none lg:w-[var(--sbw)] lg:pb-0',
        )}
        style={{ '--sbw': `${sidebarWidth}px` } as React.CSSProperties}
      >

        {/* Logo */}
        <div className={cn(
          'flex items-center h-[56px] border-b border-th-sub flex-shrink-0',
          collapsed ? 'justify-center' : 'px-3'
        )}>
          <AnimatePresence mode="wait">
            {!collapsed ? (
              <motion.div
                key="full"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="flex-1 min-w-0"
              >
                <JinniLogo size={28} variant="wordmark" />
              </motion.div>
            ) : (
              <motion.div
                key="icon"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="flex items-center justify-center"
              >
                <JinniLogo size={40} variant="lamp" />
              </motion.div>
            )}
          </AnimatePresence>
          <button
            onClick={closeDrawer}
            aria-label="Close menu"
            className="lg:hidden ml-2 w-10 h-10 flex items-center justify-center rounded-md text-th-3 hover:text-th-2 hover:bg-th-surface-2"
          >
            <X size={18} />
          </button>
        </div>

        {/* Search — fixed height so it never reflows when collapsing */}
        <div className="h-[52px] flex items-center border-b border-th-sub flex-shrink-0 px-3">
          {collapsed ? (
            <SidebarTooltip label="Search  ⌘K">
              <button
                onClick={openCmd}
                className="w-9 h-9 flex items-center justify-center rounded-md text-th-3 hover:text-th-2 hover:bg-th-surface-2 transition-colors duration-150"
              >
                <Search size={14} />
              </button>
            </SidebarTooltip>
          ) : (
            <button
              onClick={openCmd}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 lg:py-2 rounded-md bg-th-surface-2 border border-th text-th-3 text-sm lg:text-xs hover:border-th-card-hov hover:text-th-2 transition-colors duration-150 group"
            >
              <Search size={12} />
              <span className="flex-1 text-left truncate">Search...</span>
              <kbd className="text-[9px] font-mono kbd-th px-1.5 py-0.5 rounded hidden group-hover:block flex-shrink-0">⌘K</kbd>
            </button>
          )}
        </div>

        {/* Nav */}
        <nav className={cn('flex-1 py-3 overflow-y-auto', collapsed ? 'px-1.5' : 'px-2')}>
          <div className="space-y-0.5">
            {navItems.map((item, i) => {
              const active = location.pathname === item.path ||
                (item.label === 'Bugs' && location.pathname.startsWith(`/projects/${projectId}/bugs`));

              const linkContent = (
                <Link
                  to={item.path}
                  onClick={() => setDrawerOpen(false)}
                  aria-current={active ? 'page' : undefined}
                  aria-label={collapsed ? item.label : undefined}
                  className={cn(
                    'relative flex items-center rounded-md text-[15px] lg:text-[13px] font-medium transition-all duration-150',
                    collapsed
                      ? 'justify-center w-9 h-9 mx-auto'
                      : 'gap-3 px-3 py-3 lg:py-2',
                    active
                      ? 'text-th'
                      : 'text-th-3 hover:text-th-2 hover:bg-th-surface-2'
                  )}
                >
                  {/* The highlight glides from item to item. */}
                  {active && (
                    <motion.span
                      layoutId="nav-active"
                      className="absolute inset-0 rounded-md bg-th-surface-3"
                      transition={{ type: 'spring', stiffness: 500, damping: 38 }}
                    />
                  )}
                  <span className={cn(
                    'relative flex-shrink-0 transition-colors duration-150',
                    active ? 'text-th-accent-3' : 'text-th-3'
                  )}>
                    {item.icon}
                  </span>
                  {!collapsed && <span className="relative truncate">{item.label}</span>}
                  {!collapsed && item.badge && (
                    <span className="ml-auto text-[10px] font-semibold bg-[var(--th-accent)]/20 text-th-accent-3 px-1.5 py-0.5 rounded-full flex-shrink-0">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );

              return (
                <motion.div
                  key={item.path}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.04, duration: 0.25, ease: 'easeOut' }}
                >
                  <SidebarTooltip label={item.label} disabled={!collapsed}>
                    {linkContent}
                  </SidebarTooltip>
                </motion.div>
              );
            })}
          </div>
        </nav>

        {/* Bottom — user + projects link */}
        <div className={cn(
          'border-t border-th-sub flex-shrink-0',
          collapsed ? 'p-1.5 flex flex-col items-center gap-1' : 'p-3'
        )}>
          {collapsed ? (
            <SidebarTooltip label="All Projects">
              <Link
                to="/"
                className="w-9 h-9 flex items-center justify-center rounded-md text-th-3 hover:text-th-2 hover:bg-th-surface-2 transition-colors duration-150"
              >
                <ChevronRight size={13} className="rotate-180" />
              </Link>
            </SidebarTooltip>
          ) : (
            <Link
              to="/"
              className="flex items-center gap-2 px-2 py-2.5 lg:py-1.5 rounded-md text-sm lg:text-xs text-th-3 hover:text-th-2 hover:bg-th-surface-2 transition-colors duration-150"
            >
              <ChevronRight size={12} className="rotate-180" />
              <span className="truncate">All Projects</span>
            </Link>
          )}
        </div>

        {/* ── Drag handle — sits on the right border, always visible ── */}
        <div
          onMouseDown={startDrag}
          title="Drag to resize sidebar"
          className="hidden lg:block absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2 z-30 cursor-col-resize group"
        >
          <div className="flex items-center justify-center w-4 h-8 rounded-full bg-th-surface border border-th-border text-th-3 group-hover:text-th-accent-3 group-hover:border-th-accent-3 group-hover:bg-th-surface-2 transition-all duration-150 shadow-sm">
            <GripVertical size={10} />
          </div>
        </div>
      </aside>

      {/* ── Right panel ── */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">

        {/* Top header bar */}
        <header className="h-[56px] flex-shrink-0 flex items-center justify-between gap-2 pl-1.5 pr-2 sm:px-4 lg:px-6 border-b border-th-sub bg-th-header">
          {/* Menu button (below 1024px) + page breadcrumb / title */}
          <div className="flex items-center gap-1 sm:gap-2 text-sm min-w-0">
            <button
              ref={menuButtonRef}
              onClick={() => setDrawerOpen(true)}
              aria-label="Open menu"
              aria-controls="app-sidebar"
              aria-expanded={drawerOpen}
              className="lg:hidden w-10 h-10 flex-shrink-0 flex items-center justify-center rounded-md text-th-2 hover:text-th hover:bg-th-surface-2"
            >
              <Menu size={20} />
            </button>
            <span className="hidden sm:inline text-th-3 text-xs">Projects</span>
            <ChevronRight size={12} className="hidden sm:block text-th-3" />
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={pageName}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18 }}
                className="text-th-2 text-[15px] sm:text-xs font-semibold sm:font-medium truncate"
              >
                {pageName}
              </motion.span>
            </AnimatePresence>
          </div>

          {/* Right actions */}
          <div className="flex items-center gap-0.5 sm:gap-2 flex-shrink-0">
            <VerifyEmailBanner inline />
            <button
              onClick={openCmd}
              aria-label="Search"
              className="lg:hidden w-10 h-10 flex items-center justify-center rounded-md text-th-3 hover:text-th-2 hover:bg-th-surface-2"
            >
              <Search size={18} />
            </button>
            <div className="hidden sm:flex"><ThemeToggle /></div>
            <NotificationBell />
            <div className="hidden sm:block w-px h-4 bg-th-border mx-1" />
            {/* Phones: the avatar opens an account menu (theme, projects, sign out). */}
            <div className="relative sm:hidden">
              <button
                onClick={() => setAccountOpen((v) => !v)}
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={accountOpen}
                className="w-10 h-10 flex items-center justify-center rounded-full"
              >
                <span className="w-8 h-8 rounded-full bg-[var(--th-accent)]/20 border border-[var(--th-accent)]/30 flex items-center justify-center text-xs font-bold text-th-accent-3">
                  {initials}
                </span>
              </button>
              <AnimatePresence>
                {accountOpen && (
                  <>
                    <motion.div
                      className="fixed inset-0 z-40"
                      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                      onClick={() => setAccountOpen(false)}
                    />
                    <motion.div
                      role="menu"
                      initial={{ opacity: 0, scale: 0.95, y: -6 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95, y: -6 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      style={{ transformOrigin: 'top right' }}
                      className="absolute right-0 top-12 z-50 w-64 bg-th-surface border border-th rounded-xl shadow-2xl overflow-hidden"
                    >
                      <div className="px-4 py-3 border-b border-th">
                        <p className="text-[11px] text-th-3">Signed in as</p>
                        <p className="text-sm text-th truncate">{user?.email ?? 'User'}</p>
                      </div>
                      <AccountMenuThemeItem />
                      <Link
                        role="menuitem"
                        to="/"
                        onClick={() => setAccountOpen(false)}
                        className="flex items-center gap-3 px-4 py-3 text-sm text-th-2 hover:bg-th-surface-2"
                      >
                        <ChevronRight size={16} className="rotate-180 text-th-3" /> All projects
                      </Link>
                      <button
                        role="menuitem"
                        onClick={handleLogout}
                        className="w-full flex items-center gap-3 px-4 py-3 text-sm text-th-danger hover:bg-th-surface-2 border-t border-th"
                      >
                        <LogOut size={16} /> Sign out
                      </button>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
            <div className="hidden sm:flex items-center gap-2">
              <div className="w-6 h-6 rounded-full bg-[var(--th-accent)]/20 border border-[var(--th-accent)]/30 flex items-center justify-center text-[10px] font-bold text-th-accent-3 flex-shrink-0" title={user?.email ?? 'User'}>
                {initials}
              </div>
              <span className="text-xs text-th-3 max-w-[140px] truncate hidden sm:block">{user?.email ?? 'User'}</span>
              <button
                onClick={handleLogout}
                className="w-7 h-7 flex items-center justify-center rounded-md text-th-3 hover:text-th-2 hover:bg-th-surface-2 transition-colors duration-150 cursor-pointer"
                title="Sign out"
              >
                <LogOut size={13} />
              </button>
            </div>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-auto min-w-0">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="h-full anim-page"
            >
              {noAccess ? (
                <div className="max-w-md mx-auto mt-24 text-center px-6">
                  <h1 className="text-base font-semibold text-th">You don't have access to this project</h1>
                  <p className="text-xs text-th-3 mt-2">
                    It may have been deleted, or you're no longer a member of its workspace. Ask a workspace admin to invite you again.
                  </p>
                  <Link to="/" className="inline-block mt-4 text-xs text-th-accent hover:underline">Go to your projects</Link>
                </div>
              ) : children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* ── Command Palette ── */}
      <AnimatePresence>
        {cmdOpen && (
          <>
            <motion.div
              className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              onClick={closeCmd}
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Command palette"
              className="fixed inset-0 sm:inset-auto sm:top-[20%] sm:left-1/2 sm:-translate-x-1/2 w-full sm:max-w-lg z-50 sm:px-4"
              initial={{ opacity: 0, scale: 0.96, y: -8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="h-full sm:h-auto flex flex-col bg-th-surface sm:border border-th sm:rounded-xl shadow-2xl overflow-hidden">
                <div className="flex items-center gap-3 px-4 py-3 border-b border-th h-[56px] sm:h-auto flex-shrink-0">
                  <Search size={14} className="text-th-3 flex-shrink-0" />
                  <input
                    autoFocus
                    value={cmdQuery}
                    onChange={(e) => setCmdQuery(e.target.value)}
                    placeholder="Search commands..."
                    className="flex-1 bg-transparent text-sm text-th placeholder:text-th-3 outline-none"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && filteredCmds.length > 0) {
                        filteredCmds[0].action();
                        closeCmd();
                      }
                    }}
                  />
                  <button onClick={closeCmd} aria-label="Close search" className="text-th-3 hover:text-th-2 transition-colors duration-150 w-10 h-10 sm:w-auto sm:h-auto flex items-center justify-center">
                    <X size={14} />
                  </button>
                </div>

                <div className="flex-1 sm:flex-none sm:max-h-72 overflow-y-auto py-1.5 anim-stagger">
                  {Object.entries(groupedCmds).map(([group, cmds]) => (
                    <div key={group} className="mb-1">
                      <div className="px-4 py-1.5 text-[10px] font-semibold text-th-3 uppercase tracking-widest">
                        {group}
                      </div>
                      {cmds.map((cmd, i) => (
                        <button
                          key={i}
                          className="w-full flex items-center gap-3 px-4 py-3.5 sm:py-2.5 text-sm text-th-2 hover:bg-th-surface-2 hover:text-th transition-colors duration-100 text-left"
                          onClick={() => { cmd.action(); closeCmd(); }}
                        >
                          <span className="text-th-3 flex-shrink-0">{cmd.icon}</span>
                          {cmd.label}
                        </button>
                      ))}
                    </div>
                  ))}
                  {filteredCmds.length === 0 && (
                    <div className="px-4 py-8 text-center text-sm text-th-3">
                      No commands found
                    </div>
                  )}
                </div>

                <div className="hidden pointer-fine:flex border-t border-th px-4 py-2 items-center gap-4 text-[10px] text-th-3">
                  <span className="flex items-center gap-1.5"><kbd className="font-mono kbd-th px-1.5 rounded">↵</kbd> select</span>
                  <span className="flex items-center gap-1.5"><kbd className="font-mono kbd-th px-1.5 rounded">↑↓</kbd> navigate</span>
                  <span className="flex items-center gap-1.5"><kbd className="font-mono kbd-th px-1.5 rounded">esc</kbd> close</span>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
