import { useState } from 'react';
import {
  Bell,
  CheckCheck,
  Clock,
  Inbox,
  Mail,
  MailOpen,
  Trash2,
} from 'lucide-react';
import { useApp } from '../lib/store.js';
import { modeLabel } from '../lib/constants.js';
import { formatDateTime, timeAgo } from '../lib/format.js';
import { notificationIcon, NOTIFICATION_TONES } from '../lib/notificationIcons.js';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  PageHeader,
  Segmented,
  cx,
} from '../components/ui.jsx';

const SEVERITY_LABELS = {
  critical: 'Critical',
  warning: 'Warning',
  success: 'Positive',
  info: 'Info',
};

export default function NotificationsPage() {
  const {
    mode,
    navigate,
    notifications,
    markAllRead,
    clearRead,
    markNotificationRead,
    removeNotification,
  } = useApp();
  const [tab, setTab] = useState('all');
  const [busy, setBusy] = useState(null);

  const items = notifications?.items || [];
  const unreadCount = notifications?.unreadCount || 0;
  const unreadItems = items.filter(item => !item.isRead);
  const readItems = items.filter(item => item.isRead);

  const tabOptions = [
    { value: 'all', label: 'All', count: items.length },
    { value: 'unread', label: 'Unread', count: unreadItems.length },
    { value: 'read', label: 'Read', count: readItems.length },
  ];

  const visible = tab === 'all' ? items : tab === 'unread' ? unreadItems : readItems;

  const handleMarkAll = async () => {
    if (busy) return;
    setBusy('all');
    try {
      await markAllRead();
    } finally {
      setBusy(null);
    }
  };

  const handleClearRead = async () => {
    if (busy) return;
    setBusy('clear');
    try {
      await clearRead();
    } finally {
      setBusy(null);
    }
  };

  const handleToggle = async item => {
    if (busy) return;
    setBusy(`toggle-${item.id}`);
    try {
      await markNotificationRead(item.id, !item.isRead);
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async item => {
    if (busy) return;
    setBusy(`delete-${item.id}`);
    try {
      await removeNotification(item.id);
    } finally {
      setBusy(null);
    }
  };

  const emptyState = (() => {
    if (items.length === 0) {
      return {
        icon: Bell,
        title: 'No notifications yet',
        text: 'Alerts about budgets, due bills, savings goals, invoice payments, vendor bills and Gmail sync will appear here as FinSight works through your numbers.',
        action: (
          <Button
            size="sm"
            variant="soft"
            icon={Inbox}
            onClick={() => navigate(`/${mode}/${mode === 'business' ? 'cashflow' : 'overview'}`)}
          >
            Back to {mode === 'business' ? 'cash flow' : 'overview'}
          </Button>
        ),
      };
    }
    if (tab === 'unread') {
      return {
        icon: CheckCheck,
        title: 'You’re all caught up',
        text: 'Every notification in this workspace has been read. New alerts will show up here as your figures change.',
        action: (
          <Button size="sm" variant="soft" onClick={() => setTab('all')}>
            Show all notifications
          </Button>
        ),
      };
    }
    if (tab === 'read') {
      return {
        icon: Mail,
        title: 'No read notifications yet',
        text: 'Notifications stay unread until you open or mark them. Once read, they move here so you can keep the unread list focused.',
        action: (
          <Button size="sm" variant="soft" onClick={() => setTab('unread')}>
            Show unread notifications
          </Button>
        ),
      };
    }
    return null;
  })();

  return (
    <div className="page">
      <PageHeader
        eyebrow={`${modeLabel(mode)} Mode · Notifications`}
        title="Notification Center"
        subtitle={
          mode === 'business'
            ? 'Payment reminders, overdue invoices, vendor bills, advances and Gmail sync decisions for your business workspace — with read state and history.'
            : 'Budget warnings, due bills, savings goal milestones, daily allowance nudges and Gmail sync decisions for your personal workspace — with read state and history.'
        }
        actions={
          <>
            <Button
              variant="secondary"
              icon={CheckCheck}
              loading={busy === 'all'}
              disabled={Boolean(busy) || unreadCount === 0}
              onClick={handleMarkAll}
            >
              Mark all read
            </Button>
            <Button
              variant="secondary"
              icon={Trash2}
              loading={busy === 'clear'}
              disabled={Boolean(busy) || readItems.length === 0}
              onClick={handleClearRead}
            >
              Clear read
            </Button>
          </>
        }
      />

      <div className="mini-grid">
        <div className="mini-metric">
          <div className="mini-label"><Bell size={13} /> Unread</div>
          <div className="mini-value">{unreadCount}</div>
          <div className="hint">Waiting for your attention</div>
        </div>
        <div className="mini-metric">
          <div className="mini-label"><MailOpen size={13} /> Read</div>
          <div className="mini-value">{readItems.length}</div>
          <div className="hint">Latest {items.length} notifications loaded</div>
        </div>
        <div className="mini-metric">
          <div className="mini-label"><Clock size={13} /> History</div>
          <div className="mini-value">{items.length}</div>
          <div className="hint">{modeLabel(mode)} workspace only</div>
        </div>
        <div className="mini-metric">
          <div className="mini-label"><Inbox size={13} /> Showing</div>
          <div className="mini-value">{visible.length}</div>
          <div className="hint">
            {tab === 'all' ? 'All notifications' : tab === 'unread' ? 'Unread only' : 'Read only'}
          </div>
        </div>
      </div>

      <Card className="card-pad">
        <div className="filter-bar">
          <Segmented
            options={tabOptions}
            value={tab}
            onChange={setTab}
            ariaLabel="Filter notifications"
          />
          <span className="hint">
            {unreadCount > 0
              ? `${unreadCount} unread in this workspace`
              : 'No unread notifications in this workspace'}
          </span>
        </div>

        {visible.length === 0 ? (
          <EmptyState
            icon={emptyState?.icon || Bell}
            title={emptyState?.title || 'Nothing to show'}
            text={emptyState?.text}
            action={emptyState?.action}
          />
        ) : (
          <div className="notif-list">
            {visible.map(item => {
              const Icon = notificationIcon(item.type);
              const severity = ['critical', 'warning', 'success', 'info'].includes(item.severity)
                ? item.severity
                : 'info';
              const tone = NOTIFICATION_TONES[severity] || 'info';
              const isBusy = busy === `toggle-${item.id}` || busy === `delete-${item.id}`;
              return (
                <article
                  key={item.id}
                  className={cx('notif-card', !item.isRead && 'unread')}
                >
                  <span className={cx('notif-card-icon', severity)} aria-hidden="true">
                    <Icon size={18} />
                  </span>
                  <div className="notif-card-body">
                    <div className="notif-card-title">
                      {!item.isRead ? (
                        <span className="notif-unread-dot" aria-label="Unread" role="img" />
                      ) : null}
                      <span>{item.title}</span>
                      <Badge tone={tone}>{SEVERITY_LABELS[severity] || 'Info'}</Badge>
                    </div>
                    <div className="notif-card-msg">{item.message}</div>
                    <div className="notif-card-time">
                      <span className="row-tight">
                        <Clock size={12} /> {timeAgo(item.createdAt) || 'Just now'}
                      </span>
                      <span>·</span>
                      <span>{formatDateTime(item.createdAt)}</span>
                      {!item.isRead ? <span className="badge badge-primary">Unread</span> : null}
                    </div>
                  </div>
                  <div className="notif-card-actions">
                    <IconButton
                      icon={item.isRead ? Mail : MailOpen}
                      label={item.isRead ? 'Mark as unread' : 'Mark as read'}
                      disabled={Boolean(busy)}
                      onClick={() => handleToggle(item)}
                    />
                    <IconButton
                      icon={Trash2}
                      label="Delete notification"
                      variant="danger-soft"
                      disabled={Boolean(busy) || isBusy}
                      onClick={() => handleDelete(item)}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {items.length > 0 ? (
          <div className="hint" style={{ marginTop: 14, lineHeight: 1.6 }}>
            FinSight regenerates alerts from your live figures each time a workspace loads, so clearing a notification keeps
            it hidden instead of letting the same alert reappear. Preferences for which alerts you receive live in{' '}
            <button
              type="button"
              className="card-link"
              onClick={() => navigate(`/${mode}/settings`)}
            >
              Settings
            </button>
            .
          </div>
        ) : null}
      </Card>
    </div>
  );
}
