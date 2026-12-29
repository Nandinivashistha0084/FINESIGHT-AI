import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Database,
  Info,
  Lock,
  Mail,
  Moon,
  Palette,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  UserRound,
} from 'lucide-react';
import { useApp } from '../lib/store.js';
import { del, get, patch, post, put } from '../lib/api.js';
import { PREFERENCE_ITEMS, modeLabel } from '../lib/constants.js';
import {
  Avatar,
  Badge,
  Banner,
  Button,
  Card,
  Field,
  FormError,
  Input,
  PageHeader,
  PasswordInput,
  Toggle,
} from '../components/ui.jsx';

const BROWSER_NOTIFICATION_ITEM = {
  key: 'browserNotifications',
  title: 'Browser notifications',
  desc: 'Allow your browser to surface FinSight alerts as desktop notifications once permission is granted.',
};

export default function SettingsPage() {
  const {
    user,
    setUser,
    mode,
    workspace,
    navigate,
    refresh,
    toast,
    theme,
    toggleTheme,
    logout,
  } = useApp();

  const [name, setName] = useState(user?.name || '');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState('');

  const [prefBusy, setPrefBusy] = useState(null);
  const [prefError, setPrefError] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');

  const [aiStatus, setAiStatus] = useState(null);
  const [aiKeyInput, setAiKeyInput] = useState('');
  const [aiBusy, setAiBusy] = useState(null);
  const [aiError, setAiError] = useState('');
  const [aiTest, setAiTest] = useState(null);

  const [clearPassword, setClearPassword] = useState('');
  const [clearConfirm, setClearConfirm] = useState('');
  const [clearBusy, setClearBusy] = useState(false);
  const [clearError, setClearError] = useState('');

  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    setName(user?.name || '');
  }, [user?.id, user?.name]);

  useEffect(() => {
    let active = true;
    get('/api/ai/key')
      .then(data => {
        if (active) setAiStatus(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const preferences = user?.preferences || {};
  const gmail = workspace.gmail || {};
  const aiConfigured = Boolean(workspace.meta?.aiConfigured);
  const gmailConfigured = Boolean(gmail.configured);

  const submitProfile = async event => {
    event.preventDefault();
    if (profileBusy) return;
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setProfileError('Name must be at least 2 characters long.');
      return;
    }
    if (trimmed.length > 100) {
      setProfileError('Name must be 100 characters or fewer.');
      return;
    }
    setProfileError('');
    setProfileBusy(true);
    try {
      const data = await patch('/api/auth/profile', { name: trimmed });
      if (data?.user) setUser(data.user);
      setName(trimmed);
      toast('Profile updated.', 'success');
    } catch (error) {
      setProfileError(error?.message || 'Unable to update your profile right now.');
    } finally {
      setProfileBusy(false);
    }
  };

  const updatePreference = async (key, value) => {
    if (prefBusy) return;
    if (key === 'browserNotifications' && value) {
      if (typeof window === 'undefined' || !('Notification' in window)) {
        toast('This browser does not support desktop notifications.', 'error');
        return;
      }
      try {
        const permission = Notification.permission === 'granted'
          ? 'granted'
          : await Notification.requestPermission();
        if (permission !== 'granted') {
          toast('Browser notification permission was not granted. Allow it in your browser settings to turn this on.', 'error');
          return;
        }
      } catch {
        toast('Unable to request browser notification permission.', 'error');
        return;
      }
    }
    setPrefError('');
    setPrefBusy(key);
    try {
      const data = await patch('/api/auth/preferences', { [key]: Boolean(value) });
      if (data?.user) setUser(data.user);
      toast(
        `${key === 'browserNotifications' ? BROWSER_NOTIFICATION_ITEM.title : PREFERENCE_ITEMS.find(item => item.key === key)?.title || 'Preference'} turned ${value ? 'on' : 'off'}.`,
        'success'
      );
    } catch (error) {
      setPrefError(error?.message || 'Unable to save that preference.');
    } finally {
      setPrefBusy(null);
    }
  };

  const submitPassword = async event => {
    event.preventDefault();
    if (passwordBusy) return;
    if (!currentPassword) {
      setPasswordError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 72) {
      setPasswordError('New password must be 8–72 characters long.');
      return;
    }
    if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setPasswordError('New password needs at least one letter and one number.');
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError('New password must be different from your current password.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('The new passwords do not match.');
      return;
    }
    setPasswordError('');
    setPasswordBusy(true);
    try {
      const data = await post('/api/auth/change-password', { currentPassword, newPassword });
      toast(data?.message || 'Password changed successfully.', 'success');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (error) {
      setPasswordError(error?.message || 'Unable to change your password right now.');
    } finally {
      setPasswordBusy(false);
    }
  };

  const saveAiKey = async event => {
    event.preventDefault();
    if (aiBusy) return;
    const key = aiKeyInput.trim();
    if (!key) {
      setAiError('Paste your API key first.');
      return;
    }
    setAiError('');
    setAiTest(null);
    setAiBusy('save');
    try {
      const data = await put('/api/ai/key', { key });
      setAiStatus(data);
      setAiKeyInput('');
      toast('API key saved. FinSight AI will use it for your account, with the built-in assistant as a fallback.', 'success');
      await refresh();
    } catch (error) {
      setAiError(error?.message || 'Unable to save the API key right now.');
    } finally {
      setAiBusy(null);
    }
  };

  const removeAiKey = async () => {
    if (aiBusy) return;
    setAiError('');
    setAiTest(null);
    setAiBusy('remove');
    try {
      const data = await del('/api/ai/key');
      setAiStatus(data);
      toast('API key removed. FinSight\'s built-in assistant is now used for your account.', 'success');
      await refresh();
    } catch (error) {
      setAiError(error?.message || 'Unable to remove the API key right now.');
    } finally {
      setAiBusy(null);
    }
  };

  const testAiKey = async () => {
    if (aiBusy) return;
    setAiError('');
    setAiTest(null);
    setAiBusy('test');
    try {
      const data = await post('/api/ai/key/test', {});
      setAiTest(data);
    } catch (error) {
      setAiError(error?.message || 'Unable to test the connection right now.');
    } finally {
      setAiBusy(null);
    }
  };

  const canClear = clearConfirm.trim() === 'CLEAR' && clearPassword.length > 0 && !clearBusy;

  const submitClear = async event => {
    event.preventDefault();
    if (!canClear) return;
    setClearError('');
    setClearBusy(true);
    try {
      const data = await post('/api/workspace/clear', {
        mode: 'personal',
        password: clearPassword,
        confirm: clearConfirm.trim(),
      });
      const removed = Object.values(data?.deleted || {}).reduce((total, count) => total + Number(count || 0), 0);
      setClearPassword('');
      setClearConfirm('');
      toast(
        `Workspace cleared${removed ? ` — ${removed} record${removed === 1 ? '' : 's'} removed` : ''}. You are still signed in.`,
        'success'
      );
      await refresh();
      navigate('/personal/overview');
    } catch (error) {
      setClearError(error?.message || 'Unable to clear workspace data right now.');
    } finally {
      setClearBusy(false);
    }
  };

  const canDelete = deleteConfirm.trim() === 'DELETE' && deletePassword.length > 0 && !deleteBusy;

  const submitDelete = async event => {
    event.preventDefault();
    if (!canDelete) return;
    setDeleteError('');
    setDeleteBusy(true);
    try {
      await del('/api/auth/account', { body: { password: deletePassword } });
      setDeletePassword('');
      setDeleteConfirm('');
      toast('Your account and all workspace data were permanently deleted.', 'success');
      await logout({ silent: true });
    } catch (error) {
      setDeleteError(error?.message || 'Unable to delete your account right now.');
      setDeleteBusy(false);
    }
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow={`${modeLabel(mode)} · Settings`}
        title="Settings"
        subtitle="Manage your profile, alert preferences, password, appearance and account data."
      />

      <div className="settings-grid">
        {/* Profile */}
        <Card className="card-pad">
          <div className="card-head">
            <div>
              <div className="card-title"><UserRound size={17} /> Profile</div>
              <div className="card-sub">Your name appears across your workspace, reports and exports</div>
            </div>
            <Avatar name={user?.name || ''} size="md" />
          </div>
          <form className="stack-sm" onSubmit={submitProfile} noValidate>
            <FormError>{profileError}</FormError>
            <Field label="Full name" htmlFor="settings-name">
              <Input
                id="settings-name"
                name="name"
                autoComplete="name"
                maxLength={100}
                value={name}
                disabled={profileBusy}
                onChange={event => setName(event.target.value)}
              />
            </Field>
            <Field label="Email address" htmlFor="settings-email" hint="Your sign-in email is used for alerts and account recovery.">
              <Input id="settings-email" type="email" value={user?.email || ''} disabled readOnly />
            </Field>
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
              <Button
                type="submit"
                icon={Save}
                loading={profileBusy}
                disabled={profileBusy || name.trim() === (user?.name || '').trim()}
              >
                Save profile
              </Button>
            </div>
          </form>
        </Card>

        {/* Change password */}
        <Card className="card-pad">
          <div className="card-head">
            <div>
              <div className="card-title"><Lock size={17} /> Change password</div>
              <div className="card-sub">Use at least 8 characters with a letter and a number</div>
            </div>
            <Badge tone="success"><ShieldCheck size={12} /> Protected</Badge>
          </div>
          <form className="stack-sm" onSubmit={submitPassword} noValidate>
            <FormError>{passwordError}</FormError>
            <Field label="Current password" htmlFor="settings-current-password">
              <PasswordInput
                id="settings-current-password"
                name="current-password"
                autoComplete="current-password"
                placeholder="Enter current password"
                value={currentPassword}
                disabled={passwordBusy}
                onChange={event => setCurrentPassword(event.target.value)}
              />
            </Field>
            <Field label="New password" htmlFor="settings-new-password" hint="8–72 characters, including at least one letter and one number.">
              <PasswordInput
                id="settings-new-password"
                name="new-password"
                autoComplete="new-password"
                placeholder="Create a new password"
                value={newPassword}
                disabled={passwordBusy}
                onChange={event => setNewPassword(event.target.value)}
              />
            </Field>
            <Field label="Confirm new password" htmlFor="settings-confirm-password">
              <PasswordInput
                id="settings-confirm-password"
                name="confirm-password"
                autoComplete="new-password"
                placeholder="Repeat new password"
                value={confirmPassword}
                disabled={passwordBusy}
                onChange={event => setConfirmPassword(event.target.value)}
              />
            </Field>
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
              <Button
                type="submit"
                icon={Lock}
                loading={passwordBusy}
                disabled={passwordBusy || !currentPassword || !newPassword || !confirmPassword}
              >
                Update password
              </Button>
            </div>
          </form>
        </Card>

        {/* Notification preferences */}
        <Card className="card-pad settings-card-wide">
          <div className="card-head">
            <div>
              <div className="card-title"><Bell size={17} /> Notification preferences</div>
              <div className="card-sub">
                Choose which alerts FinSight generates for your workspace. Changes apply immediately.
              </div>
            </div>
          </div>
          <FormError>{prefError}</FormError>
          <div>
            {[...PREFERENCE_ITEMS, BROWSER_NOTIFICATION_ITEM].map(item => (
              <div className="pref-row" key={item.key}>
                <div className="toggle-info">
                  <div className="pref-title">{item.title}</div>
                  <div className="pref-desc">{item.desc}</div>
                </div>
                <Toggle
                  checked={Boolean(preferences[item.key])}
                  disabled={Boolean(prefBusy)}
                  label={`Toggle ${item.title}`}
                  onChange={next => updatePreference(item.key, next)}
                />
              </div>
            ))}
          </div>
          <div className="hint" style={{ marginTop: 12, lineHeight: 1.6 }}>
            Preferences affect alert generation for your account. Some reminders, such as an unpaid bill still appearing
            in reports, are always computed from live data even if their notification is turned off.
          </div>
        </Card>

        {/* Appearance */}
        <Card className="card-pad">
          <div className="card-head">
            <div>
              <div className="card-title"><Palette size={17} /> Appearance</div>
              <div className="card-sub">Light and dark themes are saved on this device</div>
            </div>
            <Badge tone={theme === 'dark' ? 'violet' : 'neutral'}>{theme === 'dark' ? 'Dark theme' : 'Light theme'}</Badge>
          </div>
          <p className="soft" style={{ fontSize: 13.3, lineHeight: 1.6 }}>
            FinSight uses a calm light canvas for daytime reviews and a deep ink theme for low-light bookkeeping. Charts,
            tables and printable reports adapt to your choice; printed statements stay ink-friendly.
          </p>
          <div className="stack-sm" style={{ marginTop: 14 }}>
            <Button
              variant="secondary"
              icon={theme === 'dark' ? Sun : Moon}
              onClick={toggleTheme}
              className="btn-block"
            >
              Switch to {theme === 'dark' ? 'light' : 'dark'} theme
            </Button>
          </div>
          <div className="hint" style={{ marginTop: 12, lineHeight: 1.55 }}>
            You can also toggle the theme any time from the top bar.
          </div>
        </Card>

        {/* AI assistant — optional personal key */}
        <Card className="card-pad settings-card-wide">
          <div className="card-head">
            <div>
              <div className="card-title"><Sparkles size={17} /> AI assistant</div>
              <div className="card-sub">
                Optional personal key for open-ended answers. FinSight&apos;s built-in assistant takes over automatically whenever AI isn&apos;t available.
              </div>
            </div>
            <Badge
              tone={aiStatus?.source === 'user' ? 'success' : aiStatus?.source === 'server' ? 'primary' : 'neutral'}
            >
              {aiStatus?.source === 'user'
                ? 'Personal key'
                : aiStatus?.source === 'server'
                  ? 'AI included'
                  : 'Built-in AI'}
            </Badge>
          </div>
          <p className="soft" style={{ fontSize: 13.3, lineHeight: 1.6, maxWidth: 760 }}>
            FinSight AI is ready to use out of the box. Advanced users can add a personal API key for their own quota
            and open-ended answers. The key is encrypted before it is stored with your account, is never
            shown again, and is only used for your own AI insights, assistant answers and Gmail categorisation. If the
            key is invalid, out of quota, or the AI service cannot be reached, FinSight immediately answers with its
            built-in assistant — nothing breaks.
          </p>
          <div className="hint" style={{ marginTop: 8, lineHeight: 1.6 }}>
            {aiStatus?.userKeySet
              ? `Saved key: ${aiStatus.maskedKey}. Use "Test connection" to check it.`
              : aiStatus?.source === 'server'
                ? 'FinSight AI is active for every account. Saving your own key below overrides it for your account only.'
                : 'No personal AI key yet — FinSight\'s built-in assistant is active.'}
          </div>
          <FormError>{aiError}</FormError>
          {aiTest ? (
            <div style={{ marginTop: 10, maxWidth: 760 }}>
              <Banner tone={aiTest.ok ? 'success' : 'warning'}>{aiTest.message}</Banner>
            </div>
          ) : null}
          <form className="stack-sm" onSubmit={saveAiKey} noValidate style={{ marginTop: 14, maxWidth: 520 }}>
            <Field
              label="Personal API key"
              htmlFor="settings-ai-key"
              hint="Optional. Paste your API key. It is encrypted at rest and never sent back to the browser."
            >
              <PasswordInput
                id="settings-ai-key"
                name="ai-key"
                autoComplete="off"
                placeholder="Paste your key"
                value={aiKeyInput}
                disabled={Boolean(aiBusy)}
                onChange={event => {
                  setAiKeyInput(event.target.value);
                  setAiTest(null);
                }}
              />
            </Field>
            <div className="row" style={{ justifyContent: 'flex-start', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
              <Button
                type="submit"
                icon={Save}
                loading={aiBusy === 'save'}
                disabled={Boolean(aiBusy) || !aiKeyInput.trim()}
              >
                Save key
              </Button>
              <Button
                type="button"
                variant="secondary"
                icon={Sparkles}
                loading={aiBusy === 'test'}
                disabled={Boolean(aiBusy) || !aiStatus?.configured}
                onClick={testAiKey}
              >
                Test connection
              </Button>
              {aiStatus?.userKeySet ? (
                <Button
                  type="button"
                  variant="ghost"
                  icon={Trash2}
                  loading={aiBusy === 'remove'}
                  disabled={Boolean(aiBusy)}
                  onClick={removeAiKey}
                >
                  Remove my key
                </Button>
              ) : null}
            </div>
          </form>
        </Card>

        {/* About */}
        <Card className="card-pad settings-card-wide">
          <div className="card-head">
            <div>
              <div className="card-title"><Info size={17} /> About FinSight</div>
              <div className="card-sub">Feature availability for your account and workspace</div>
            </div>
          </div>
          <div className="about-grid">
            <div className="about-item">
              <div className="k">AI engine</div>
              <div className="v">
                {aiConfigured
                  ? <><Sparkles size={14} /> {aiStatus?.source === 'user' ? 'AI-assisted (personal key)' : aiStatus?.source === 'server' ? 'AI-assisted (included)' : 'AI-assisted'}</>
                  : <><ShieldCheck size={14} /> Built-in analysis (always available)</>}
              </div>
            </div>
            <div className="about-item">
              <div className="k">Gmail sync</div>
              <div className="v">
                <Mail size={14} /> {gmailConfigured ? 'Enabled' : workspace.meta?.demoMailboxEnabled === false ? 'Unavailable' : 'Sample mailbox only'}
              </div>
            </div>
            <div className="about-item">
              <div className="k">Real-time Gmail updates</div>
              <div className="v">
                <Bell size={14} /> {gmail.pubsubConfigured ? 'Enabled' : 'Periodic sync'}
              </div>
            </div>
            {workspace.meta?.demoMailboxEnabled !== false ? (
              <div className="about-item">
                <div className="k">Sample mailbox</div>
                <div className="v">
                  <Database size={14} /> {workspace.meta?.demoMailboxAvailable === false ? 'Unavailable' : 'Available offline'}
                </div>
              </div>
            ) : null}
            <div className="about-item">
              <div className="k">Data privacy</div>
              <div className="v">
                <Database size={14} /> Private to your account
              </div>
            </div>
            <div className="about-item">
              <div className="k">Currency &amp; time zone</div>
              <div className="v">
                <Info size={14} /> INR (₹) · dates follow server time zone
              </div>
            </div>
            {import.meta.env.DEV ? (
              <div className="about-item" style={{ gridColumn: '1 / -1' }}>
                <div className="k">Authorized Gmail redirect URI</div>
                <div className="v" style={{ fontFamily: 'var(--font-mono)', fontWeight: 550, overflowWrap: 'anywhere', display: 'block' }}>
                  {gmail.redirectUri || 'Managed by the server administrator.'}
                </div>
              </div>
            ) : null}
          </div>
          <div className="hint" style={{ marginTop: 12, lineHeight: 1.6 }}>
            FinSight AI – Smart Budget Tracker &amp; Financial Analyser. Insights and projections are educational estimates,
            not tax, legal or investment advice.
          </div>
        </Card>

        {/* Clear workspace — keeps the account */}
        <Card className="card-pad settings-card-wide danger-card">
          <div className="card-head">
            <div>
              <div className="card-title"><RefreshCw size={17} /> Clear workspace data</div>
              <div className="card-sub">Start fresh without deleting your account — you stay signed in</div>
            </div>
            <Badge tone="warning">Keeps your account</Badge>
          </div>
          <p className="soft" style={{ fontSize: 13.3, lineHeight: 1.6, maxWidth: 760 }}>
            Want an empty dashboard again? Clearing your workspace removes its income, transactions, budgets, goals,
            bills, alerts and Gmail import history. The Gmail connection is disconnected so old emails are not
            re-imported. Your login, password, name, email, notification preferences and theme are kept.
          </p>
          <form className="stack-sm" onSubmit={submitClear} noValidate style={{ marginTop: 14, maxWidth: 520 }}>
            <FormError>{clearError}</FormError>
            <Field label="Confirm your password" htmlFor="settings-clear-password">
              <PasswordInput
                id="settings-clear-password"
                name="clear-password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={clearPassword}
                disabled={clearBusy}
                onChange={event => setClearPassword(event.target.value)}
              />
            </Field>
            <Field
              label="Type CLEAR to confirm"
              htmlFor="settings-clear-confirm"
              hint="Type the word CLEAR in capital letters to enable the button."
            >
              <Input
                id="settings-clear-confirm"
                name="clear-confirm"
                autoComplete="off"
                placeholder="CLEAR"
                value={clearConfirm}
                disabled={clearBusy}
                onChange={event => setClearConfirm(event.target.value)}
              />
            </Field>
            <div className="row" style={{ justifyContent: 'flex-start', marginTop: 4 }}>
              <Button
                type="submit"
                variant="danger"
                icon={RefreshCw}
                loading={clearBusy}
                disabled={!canClear}
              >
                Clear workspace data
              </Button>
            </div>
          </form>
        </Card>

        {/* Danger zone */}
        <Card className="card-pad settings-card-wide danger-card">
          <div className="card-head">
            <div>
              <div className="card-title"><AlertTriangle size={17} /> Delete account</div>
              <div className="card-sub">Permanently delete your login and everything inside it</div>
            </div>
            <Badge tone="danger">Irreversible</Badge>
          </div>
          <p className="soft" style={{ fontSize: 13.3, lineHeight: 1.6, maxWidth: 760 }}>
            This is different from clearing workspace data above: deleting your account removes your login as well as
            all workspace transactions, budgets, goals, bills, Gmail connections and tokens, notification history and
            preferences. This cannot be undone and there is no backup or export after deletion.
          </p>
          <form className="stack-sm" onSubmit={submitDelete} noValidate style={{ marginTop: 14, maxWidth: 520 }}>
            <FormError>{deleteError}</FormError>
            <Field label="Confirm your password" htmlFor="settings-delete-password">
              <PasswordInput
                id="settings-delete-password"
                name="delete-password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={deletePassword}
                disabled={deleteBusy}
                onChange={event => setDeletePassword(event.target.value)}
              />
            </Field>
            <Field
              label="Type DELETE to confirm"
              htmlFor="settings-delete-confirm"
              hint="Type the word DELETE in capital letters to enable the button."
            >
              <Input
                id="settings-delete-confirm"
                name="delete-confirm"
                autoComplete="off"
                placeholder="DELETE"
                value={deleteConfirm}
                disabled={deleteBusy}
                onChange={event => setDeleteConfirm(event.target.value)}
              />
            </Field>
            <div className="row" style={{ justifyContent: 'flex-start', marginTop: 4 }}>
              <Button
                type="submit"
                variant="danger"
                icon={Trash2}
                loading={deleteBusy}
                disabled={!canDelete}
              >
                Delete my account permanently
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
