import { useEffect, useState } from 'react';
import {
  Bell,
  CheckCheck,
  ChevronRight,
  LogOut,
  Menu,
  Moon,
  Sun,
  TrendingUp,
  UserRound,
  X,
} from 'lucide-react';
import { useApp } from '../lib/store.js';
import { findNavItem, navFor } from '../lib/navigation.js';
import { timeAgo } from '../lib/format.js';
import { notificationIcon } from '../lib/notificationIcons.js';
import { Avatar, Button, IconButton, cx } from './ui.jsx';

export default function AppShell({ children }) {
  const {
    user,
    mode,
    page,
    navigate,
    logout,
    theme,
    toggleTheme,
    notifications,
    markAllRead,
    markNotificationRead,
  } = useApp();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const groups = navFor();
  const navItem = findNavItem(page) || {
    title: 'Overview',
    sub: 'Your money at a glance',
  };
  const items = notifications?.items || [];
  const unreadCount = notifications?.unreadCount || 0;

  useEffect(() => {
    setSidebarOpen(false);
    setNotifOpen(false);
  }, [page, mode]);

  useEffect(() => {
    if (!sidebarOpen && !notifOpen) return undefined;
    const onKey = event => {
      if (event.key === 'Escape') {
        setSidebarOpen(false);
        setNotifOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sidebarOpen, notifOpen]);

  const go = key => {
    setSidebarOpen(false);
    navigate(`/${mode}/${key}`);
  };

  return (
    <div className="app-shell">
      {sidebarOpen ? (
        <div
          className="sidebar-scrim"
          role="presentation"
          onClick={() => setSidebarOpen(false)}
        />
      ) : null}

      <aside className={cx('app-sidebar', sidebarOpen && 'open')} aria-label="Primary navigation">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <TrendingUp size={20} strokeWidth={2.6} />
          </span>
          <div>
            <div className="brand-name">
              FinSight <span>AI</span>
            </div>
            <div className="brand-tag">Smart Budget Tracker</div>
          </div>
          <button
            type="button"
            className="icon-btn side-close"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
          >
            <X size={17} />
          </button>
        </div>

        <div className="side-workspace">
          <span className="side-workspace-icon">
            <UserRound size={18} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div className="side-workspace-label">Active workspace</div>
            <div className="side-workspace-name">Personal</div>
          </div>
        </div>

        <nav className="side-nav">
          {groups.map(group => (
            <div key={group.label}>
              <div className="side-group-label">{group.label}</div>
              {group.items.map(item => {
                const Icon = item.icon;
                const active = page === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={cx('side-link', active && 'active')}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => go(item.key)}
                  >
                    <Icon size={17} />
                    <span>{item.label}</span>
                    {item.key === 'notifications' && unreadCount > 0 ? (
                      <span className="side-badge" aria-label={`${unreadCount} unread notifications`}>
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="side-foot">
          <div className="side-user">
            <Avatar name={user?.name || ''} size="md" />
            <div className="side-user-info">
              <div className="side-user-name">{user?.name}</div>
              <div className="side-user-email">{user?.email}</div>
            </div>
            <IconButton icon={LogOut} label="Sign out" onClick={logout} />
          </div>
        </div>
      </aside>

      <div className="app-body">
        <header className="app-topbar">
          <button
            type="button"
            className="icon-btn menu-btn"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open navigation"
          >
            <Menu size={18} />
          </button>

          <div className="topbar-title">
            <h1>{navItem.title}</h1>
            <p>{navItem.sub}</p>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="icon-btn"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
            >
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </button>

            <div className="notif-wrap">
              <button
                type="button"
                className={cx('icon-btn', unreadCount > 0 && 'has-badge')}
                onClick={() => setNotifOpen(open => !open)}
                aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
                aria-expanded={notifOpen}
                aria-haspopup="dialog"
              >
                <Bell size={17} />
                {unreadCount > 0 ? (
                  <span className="ping">{unreadCount > 99 ? '99+' : unreadCount}</span>
                ) : null}
              </button>

              {notifOpen ? (
                <>
                  <div
                    role="presentation"
                    style={{ position: 'fixed', inset: 0, zIndex: 55 }}
                    onClick={() => setNotifOpen(false)}
                  />
                  <div className="notif-pop" role="dialog" aria-label="Notifications">
                    <div className="notif-pop-head">
                      <h3>
                        Notifications{' '}
                        {unreadCount > 0 ? (
                          <span className="badge badge-primary" style={{ marginLeft: 4 }}>
                            {unreadCount} new
                          </span>
                        ) : null}
                      </h3>
                      <button
                        type="button"
                        className="card-link"
                        onClick={markAllRead}
                        disabled={unreadCount === 0}
                        style={{ opacity: unreadCount === 0 ? 0.45 : 1 }}
                      >
                        <CheckCheck size={14} /> Mark all read
                      </button>
                    </div>

                    {items.length === 0 ? (
                      <div className="empty sm" style={{ padding: '26px 16px' }}>
                        <div className="empty-title">You&apos;re all caught up</div>
                        <p className="empty-text">
                          Alerts about budgets, bills, goals and payments will show up here.
                        </p>
                      </div>
                    ) : (
                      <div className="notif-pop-list">
                        {items.slice(0, 8).map(item => {
                          const Icon = notificationIcon(item.type);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              className={cx('notif-pop-item', !item.isRead && 'unread')}
                              onClick={() => {
                                if (!item.isRead) markNotificationRead(item.id, true);
                              }}
                            >
                              <span className={cx('notif-pop-dot', item.severity)}>
                                <Icon size={15} />
                              </span>
                              <span style={{ minWidth: 0, flex: 1 }}>
                                <span className="notif-pop-title" style={{ display: 'block' }}>
                                  {item.title}
                                </span>
                                <span className="notif-pop-msg" style={{ display: '-webkit-box' }}>
                                  {item.message}
                                </span>
                                <span className="notif-pop-time" style={{ display: 'block' }}>
                                  {timeAgo(item.createdAt)}
                                </span>
                              </span>
                              {!item.isRead ? (
                                <span className="notif-unread-dot" style={{ marginTop: 7 }} />
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className="notif-pop-foot">
                      <span className="hint">
                        {items.length > 8 ? `Latest 8 of ${items.length}` : `${modeLabel(mode)} workspace`}
                      </span>
                      <Button
                        size="sm"
                        variant="soft"
                        iconRight={ChevronRight}
                        onClick={() => navigate(`/${mode}/notifications`)}
                      >
                        Open center
                      </Button>
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </header>

        <main className="app-main" id="main-content">
          {children}
        </main>
      </div>
    </div>
  );
}
