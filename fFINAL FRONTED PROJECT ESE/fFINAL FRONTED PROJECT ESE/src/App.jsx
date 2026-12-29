import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Info,
  RefreshCw,
  TrendingUp,
  X,
} from 'lucide-react';
import { AppContext } from './lib/store.js';
import { get, patch, post, del } from './lib/api.js';
import { validPages } from './lib/navigation.js';
import {
  Button,
  EmptyState,
  PageLoader,
} from './components/ui.jsx';
import AuthPage from './components/AuthPage.jsx';
import AppShell from './components/AppShell.jsx';

// Pages are split into their own chunks so the first screen (sign-in, overview)
// does not wait for Recharts and every other workspace page.
const PersonalOverview = lazy(() => import('./pages/PersonalOverview.jsx'));
const DailyTracker = lazy(() => import('./pages/DailyTracker.jsx'));
const IncomePage = lazy(() => import('./pages/IncomePage.jsx'));
const TransactionsPage = lazy(() => import('./pages/TransactionsPage.jsx'));
const BudgetsPage = lazy(() => import('./pages/BudgetsPage.jsx'));
const GoalsBillsPage = lazy(() => import('./pages/GoalsBillsPage.jsx'));
const AiInsightsPage = lazy(() => import('./pages/AiInsightsPage.jsx'));
const GmailSyncPage = lazy(() => import('./pages/GmailSyncPage.jsx'));
const ReportsPage = lazy(() => import('./pages/ReportsPage.jsx'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage.jsx'));
const SettingsPage = lazy(() => import('./pages/SettingsPage.jsx'));

const PERSONAL_PAGES = {
  overview: PersonalOverview,
  daily: DailyTracker,
  income: IncomePage,
  expenses: TransactionsPage,
  budgets: BudgetsPage,
  goals: GoalsBillsPage,
  insights: AiInsightsPage,
  gmail: GmailSyncPage,
  reports: ReportsPage,
  notifications: NotificationsPage,
  settings: SettingsPage,
};

const THEME_KEY = 'finsight-theme';
const MODE = 'personal';
const PAGES = PERSONAL_PAGES;

/** Parse a browser pathname into a personal workspace route. */
function parseLocation(pathname) {
  const segments = String(pathname || '/').split('/').filter(Boolean);
  if (!segments.length || segments[0] !== MODE) return null;
  const requested = segments[1] || 'overview';
  const valid = validPages().includes(requested);
  return { mode: MODE, page: valid ? requested : 'overview', invalid: !valid };
}

function resolveUrlRoute() {
  const parsed = parseLocation(window.location.pathname);
  if (parsed && !parsed.invalid) return { mode: MODE, page: parsed.page };
  window.history.replaceState({}, '', `/${MODE}/overview`);
  return { mode: MODE, page: 'overview' };
}

function readInitialTheme() {
  try {
    return window.localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function ToastStack({ toasts, onDismiss }) {
  if (!toasts.length) return null;
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map(item => {
        const Icon = item.type === 'success' ? CheckCircle2 : item.type === 'error' ? AlertCircle : Info;
        return (
          <div className={`toast toast-${item.type}`} key={item.id} role="status">
            <Icon size={17} className="toast-icon" />
            <span className="toast-text">{item.message}</span>
            <button
              type="button"
              className="toast-close"
              onClick={() => onDismiss(item.id)}
              aria-label="Dismiss message"
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUserState] = useState(null);
  const [workspace, setWorkspace] = useState(null);
  const [workspaceError, setWorkspaceError] = useState('');
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [notifications, setNotifications] = useState({ items: [], unreadCount: 0 });
  const [route, setRouteStateRaw] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [theme, setTheme] = useState(readInitialTheme);

  const userRef = useRef(null);
  const routeRef = useRef(null);
  const requestSeq = useRef(0);
  const toastTimers = useRef(new Map());
  const toastSeq = useRef(0);

  const applyUser = useCallback(nextUser => {
    userRef.current = nextUser || null;
    setUserState(nextUser || null);
  }, []);

  const setRouteState = useCallback(nextRoute => {
    routeRef.current = nextRoute;
    setRouteStateRaw(nextRoute);
  }, []);

  const currentMode = useCallback(() => {
    const value = routeRef.current;
    return value && typeof value === 'object' ? value.mode : null;
  }, []);

  /* ------------------------------------------------------------------ Toasts */
  const removeToast = useCallback(id => {
    const timer = toastTimers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimers.current.delete(id);
    }
    setToasts(previous => previous.filter(item => item.id !== id));
  }, []);

  const notify = useCallback((message, type = 'info') => {
    if (!message) return;
    const id = toastSeq.current + 1;
    toastSeq.current = id;
    const kind = ['success', 'error', 'info'].includes(type) ? type : 'info';
    setToasts(previous => [...previous, { id, message: String(message), type: kind }].slice(-4));
    const timer = setTimeout(() => removeToast(id), kind === 'error' ? 6500 : 4500);
    toastTimers.current.set(id, timer);
  }, [removeToast]);

  const toast = useMemo(() => {
    const fn = (message, type) => notify(message, type);
    fn.success = message => notify(message, 'success');
    fn.error = message => notify(message, 'error');
    fn.info = message => notify(message, 'info');
    return fn;
  }, [notify]);

  useEffect(() => () => {
    for (const timer of toastTimers.current.values()) clearTimeout(timer);
    toastTimers.current.clear();
  }, []);

  /* ------------------------------------------------------------------- Theme */
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* storage unavailable — theme still applies for this session */
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme(previous => (previous === 'dark' ? 'light' : 'dark'));
  }, []);

  /* ---------------------------------------------------------------- Workspace */
  const loadWorkspace = useCallback(async (mode, { quiet = false } = {}) => {
    if (!mode) return;
    const seq = requestSeq.current + 1;
    requestSeq.current = seq;

    if (!quiet) {
      setWorkspaceLoading(true);
      setWorkspaceError('');
    }

    const [workspaceResult, notificationResult] = await Promise.allSettled([
      get(`/api/workspace?mode=${encodeURIComponent(mode)}`),
      get(`/api/notifications?mode=${encodeURIComponent(mode)}&filter=all&limit=100`),
    ]);

    if (seq !== requestSeq.current) return;

    const unauthorized = [workspaceResult, notificationResult].some(
      result => result.status === 'rejected' && result.reason?.status === 401
    );
    if (unauthorized) {
      userRef.current = null;
      routeRef.current = null;
      setUserState(null);
      setRouteStateRaw(null);
      setWorkspace(null);
      setWorkspaceError('');
      setWorkspaceLoading(false);
      setNotifications({ items: [], unreadCount: 0 });
      return;
    }

    if (workspaceResult.status === 'fulfilled' && workspaceResult.value?.mode === mode) {
      setWorkspace(workspaceResult.value);
      setWorkspaceError('');
    } else if (!quiet) {
      const reason = workspaceResult.status === 'rejected' ? workspaceResult.reason : null;
      setWorkspaceError(reason?.message || 'Unable to load this workspace right now.');
    }

    if (notificationResult.status === 'fulfilled') {
      const data = notificationResult.value;
      setNotifications({
        items: Array.isArray(data?.notifications) ? data.notifications : [],
        unreadCount: Number(data?.unreadCount) || 0,
      });
    }

    if (!quiet) setWorkspaceLoading(false);
  }, []);

  const refresh = useCallback(async () => {
    const mode = currentMode();
    if (!mode || !userRef.current) return;
    await loadWorkspace(mode, { quiet: true });
  }, [currentMode, loadWorkspace]);

  const loadNotificationsFor = useCallback(async mode => {
    if (!mode) return;
    try {
      const data = await get(`/api/notifications?mode=${encodeURIComponent(mode)}&filter=all&limit=100`);
      if (currentMode() !== mode) return;
      setNotifications({
        items: Array.isArray(data?.notifications) ? data.notifications : [],
        unreadCount: Number(data?.unreadCount) || 0,
      });
    } catch {
      /* keep the existing notification list if a reload fails */
    }
  }, [currentMode]);

  /* -------------------------------------------------------------- Notifications */
  const markNotificationRead = useCallback(async (id, read = true) => {
    const mode = currentMode();
    if (!mode) return;
    let delta = 0;
    setNotifications(previous => {
      const target = previous.items.find(item => item.id === id);
      if (!target) return previous;
      const wasRead = Boolean(target.isRead);
      const nextRead = Boolean(read);
      if (wasRead === nextRead) return previous;
      delta = nextRead ? -1 : 1;
      return {
        items: previous.items.map(item => (item.id === id ? { ...item, isRead: nextRead } : item)),
        unreadCount: Math.max(0, Number(previous.unreadCount || 0) + delta),
      };
    });
    try {
      await patch(`/api/notifications/${id}/read`, { read: Boolean(read) });
    } catch (error) {
      toast.error(error?.message || 'Unable to update that notification.');
      await loadNotificationsFor(mode);
    }
  }, [currentMode, loadNotificationsFor, toast]);

  const markAllRead = useCallback(async () => {
    const mode = currentMode();
    if (!mode) return false;
    try {
      const data = await post('/api/notifications/read-all', { mode });
      setNotifications(previous => ({
        items: previous.items.map(item => ({ ...item, isRead: true })),
        unreadCount: 0,
      }));
      const updated = Number(data?.updated) || 0;
      if (updated > 0) {
        toast.success(updated === 1 ? '1 notification marked as read.' : `${updated} notifications marked as read.`);
      } else {
        toast.info('No unread notifications to mark.');
      }
      return true;
    } catch (error) {
      toast.error(error?.message || 'Unable to mark notifications as read.');
      return false;
    }
  }, [currentMode, toast]);

  const clearRead = useCallback(async () => {
    const mode = currentMode();
    if (!mode) return false;
    try {
      const data = await post('/api/notifications/clear-read', { mode });
      setNotifications(previous => ({
        items: previous.items.filter(item => !item.isRead),
        unreadCount: previous.unreadCount,
      }));
      const deleted = Number(data?.deleted) || 0;
      if (deleted > 0) {
        toast.success(deleted === 1 ? 'Cleared 1 read notification.' : `Cleared ${deleted} read notifications.`);
      } else {
        toast.info('No read notifications to clear.');
      }
      return true;
    } catch (error) {
      toast.error(error?.message || 'Unable to clear read notifications.');
      return false;
    }
  }, [currentMode, toast]);

  const removeNotification = useCallback(async id => {
    const mode = currentMode();
    if (!mode) return false;
    try {
      await del(`/api/notifications/${id}`);
      setNotifications(previous => {
        const target = previous.items.find(item => item.id === id);
        const wasUnread = target ? !target.isRead : false;
        return {
          items: previous.items.filter(item => item.id !== id),
          unreadCount: wasUnread ? Math.max(0, Number(previous.unreadCount || 0) - 1) : previous.unreadCount,
        };
      });
      toast.success('Notification removed.');
      return true;
    } catch (error) {
      toast.error(error?.message || 'Unable to remove that notification.');
      return false;
    }
  }, [currentMode, toast]);

  /* ------------------------------------------------------------------- Boot */
  useEffect(() => {
    let cancelled = false;

    async function boot() {
      let currentUser = null;
      try {
        const data = await get('/api/auth/me');
        currentUser = data?.user || null;
      } catch (error) {
        if (error?.status !== 401) {
          // Network or server problem — fall through to the sign-in screen.
          currentUser = null;
        }
      }
      if (cancelled) return;

      const params = new URLSearchParams(window.location.search);
      const gmailParam = params.get('gmail');

      if (gmailParam) {
        if (!currentUser) {
          window.history.replaceState({}, '', '/');
        } else {
          const cleanPath = window.location.pathname || '/';
          window.history.replaceState({}, '', cleanPath);
          applyUser(currentUser);
          window.history.replaceState({}, '', `/${MODE}/gmail`);
          setRouteState({ mode: MODE, page: 'gmail' });
          setBooting(false);

          if (gmailParam === 'connected') {
            toast.success('Gmail connected. Use Sync now to import payment emails.');
          } else {
            toast.error(params.get('message') || 'Gmail could not be connected. Please try again.');
          }
          return;
        }
      }

      applyUser(currentUser);
      setRouteState(currentUser ? resolveUrlRoute() : null);
      setBooting(false);
    }

    boot();
    return () => {
      cancelled = true;
    };
  }, [applyUser, setRouteState, toast]);

  /* -------------------------------------------------- Browser back / forward */
  useEffect(() => {
    const onPopState = () => {
      if (!userRef.current) return;
      setRouteState(resolveUrlRoute());
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [setRouteState]);

  /* --------------------------------------- Load the personal workspace data */
  const activeRoute = route && typeof route === 'object' ? route : null;
  const mode = MODE;
  const page = activeRoute?.page || 'overview';
  const userId = user?.id || null;

  useEffect(() => {
    if (!userId) {
      requestSeq.current += 1;
      setWorkspace(null);
      setWorkspaceError('');
      setWorkspaceLoading(false);
      setNotifications({ items: [], unreadCount: 0 });
      return;
    }
    loadWorkspace(MODE);
  }, [userId, loadWorkspace]);

  /* ------------------------------------------------------------------ Actions */
  const navigate = useCallback(path => {
    const parsed = parseLocation(path);
    if (!parsed) return;
    window.history.pushState({}, '', `/${MODE}/${parsed.page}`);
    setRouteState({ mode: MODE, page: parsed.page });
  }, [setRouteState]);

  const handleAuthed = useCallback(nextUser => {
    if (!nextUser) return;
    applyUser(nextUser);
    window.history.pushState({}, '', `/${MODE}/overview`);
    setRouteState({ mode: MODE, page: 'overview' });
  }, [applyUser, setRouteState]);

  const logout = useCallback(async options => {
    const silent = Boolean(options && typeof options === 'object' && options.silent === true);
    try {
      await post('/api/auth/logout');
    } catch {
      /* clearing the local session still signs the user out of this screen */
    }
    requestSeq.current += 1;
    applyUser(null);
    setRouteState(null);
    setWorkspace(null);
    setWorkspaceError('');
    setWorkspaceLoading(false);
    setNotifications({ items: [], unreadCount: 0 });
    try {
      window.history.replaceState({}, '', '/');
    } catch {
      /* ignore history restrictions */
    }
    if (!silent) toast.info('Signed out.');
  }, [applyUser, setRouteState, toast]);

  /* ----------------------------------------------------------------- Context */
  const value = useMemo(() => ({
    booting,
    user,
    setUser: applyUser,
    mode,
    page,
    workspace,
    workspaceError,
    workspaceLoading,
    navigate,
    refresh,
    logout,
    toast,
    theme,
    toggleTheme,
    notifications,
    markNotificationRead,
    markAllRead,
    clearRead,
    removeNotification,
  }), [
    booting,
    user,
    applyUser,
    mode,
    page,
    workspace,
    workspaceError,
    workspaceLoading,
    navigate,
    refresh,
    logout,
    toast,
    theme,
    toggleTheme,
    notifications,
    markNotificationRead,
    markAllRead,
    clearRead,
    removeNotification,
  ]);

  if (booting) {
    return (
      <div className="loading-screen" role="status" aria-live="polite">
        <span className="brand-mark" aria-hidden="true">
          <TrendingUp size={22} strokeWidth={2.6} />
        </span>
        <span>Loading FinSight AI…</span>
      </div>
    );
  }

  let content;
  if (!user) {
    content = <AuthPage onAuthed={handleAuthed} />;
  } else {
    let pageContent;
    if (workspace?.mode === mode) {
      const PageComponent = PAGES[page] || PAGES.overview;
      pageContent = (
        <Suspense fallback={<PageLoader />}>
          <PageComponent key={`${mode}:${page}`} />
        </Suspense>
      );
    } else if (workspaceError) {
      pageContent = (
        <div className="page">
          <div className="card card-pad">
            <EmptyState
              icon={AlertCircle}
              title="We couldn’t load this workspace"
              text={workspaceError}
              action={
                <Button icon={RefreshCw} onClick={() => loadWorkspace(mode)}>
                  Try again
                </Button>
              }
            />
          </div>
        </div>
      );
    } else {
      pageContent = <PageLoader />;
    }
    content = <AppShell>{pageContent}</AppShell>;
  }

  return (
    <AppContext.Provider value={value}>
      {content}
      <ToastStack toasts={toasts} onDismiss={removeToast} />
    </AppContext.Provider>
  );
}
