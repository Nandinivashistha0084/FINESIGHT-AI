import { useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Check,
  KeyRound,
  LineChart,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  User,
  Wallet,
} from 'lucide-react';
import { post } from '../lib/api.js';
import { firstName } from '../lib/format.js';
import { useApp } from '../lib/store.js';
import { Button, Field, FormError, Input, PasswordInput } from './ui.jsx';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function passwordProblem(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) return 'Password must be 8–72 characters long.';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Password needs at least one letter and one number.';
  return '';
}

const FEATURES = [
  { icon: Wallet, title: 'Built for everyday money', text: 'Budgets, daily allowances, savings goals and bills stay neatly together in one workspace.' },
  { icon: Mail, title: 'Gmail that understands payments', text: 'Bank alerts and receipts are parsed into facts. Anything unclear waits in a review queue.' },
  { icon: Sparkles, title: 'AI insights, always available', text: 'Smart, AI-assisted analysis when available, backed by a dependable built-in analyst that always works.' },
  { icon: ShieldCheck, title: 'Security by default', text: 'bcrypt password hashing, httpOnly JWT sessions, encrypted Gmail tokens and user-scoped data.' },
];

export default function AuthPage({ onAuthed }) {
  const { toast } = useApp();
  const [tab, setTab] = useState('login'); // login | register
  const [view, setView] = useState('form'); // form | forgot | reset
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [devToken, setDevToken] = useState('');
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const switchTab = next => {
    setTab(next);
    setView('form');
    setError('');
    setInfo('');
    setPassword('');
    setConfirm('');
  };

  const goForgot = () => {
    setView('forgot');
    setError('');
    setInfo('');
    setDevToken('');
  };

  const goReset = token => {
    setView('reset');
    setResetToken(token || '');
    setError('');
    setPassword('');
    setConfirm('');
  };

  async function handleLogin(event) {
    event.preventDefault();
    setError('');
    if (!email.trim()) return setError('Enter your email address.');
    if (!EMAIL_RE.test(email.trim())) return setError('Enter a valid email address.');
    if (!password) return setError('Enter your password.');
    setLoading(true);
    try {
      const data = await post('/api/auth/login', { email: email.trim().toLowerCase(), password });
      toast(`Welcome back, ${firstName(data.user.name)}!`, 'success');
      onAuthed(data.user);
    } catch (err) {
      setError(err.message || 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(event) {
    event.preventDefault();
    setError('');
    if (name.trim().length < 2) return setError('Enter your full name (at least 2 characters).');
    if (!EMAIL_RE.test(email.trim())) return setError('Enter a valid email address.');
    const problem = passwordProblem(password);
    if (problem) return setError(problem);
    if (password !== confirm) return setError('Passwords do not match.');
    setLoading(true);
    try {
      const data = await post('/api/auth/register', { name: name.trim(), email: email.trim().toLowerCase(), password });
      toast('Account created. Your personal workspace is ready.', 'success');
      onAuthed(data.user);
    } catch (err) {
      setError(err.message || 'Unable to create the account.');
    } finally {
      setLoading(false);
    }
  }

  async function handleForgot(event) {
    event.preventDefault();
    setError('');
    setInfo('');
    if (!EMAIL_RE.test(email.trim())) return setError('Enter the email address you registered with.');
    setLoading(true);
    try {
      const data = await post('/api/auth/forgot-password', { email: email.trim().toLowerCase() });
      setInfo(data.message || 'If an account matches that email, a reset code has been issued.');
      setDevToken(data.devResetToken || '');
      if (data.devResetToken) setResetToken(data.devResetToken);
    } catch (err) {
      setError(err.message || 'Unable to start a password reset.');
    } finally {
      setLoading(false);
    }
  }

  async function handleReset(event) {
    event.preventDefault();
    setError('');
    if (!resetToken.trim()) return setError('Enter the reset code you received.');
    const problem = passwordProblem(password);
    if (problem) return setError(problem);
    if (password !== confirm) return setError('Passwords do not match.');
    setLoading(true);
    try {
      await post('/api/auth/reset-password', { token: resetToken.trim(), password });
      toast('Password updated. Sign in with your new password.', 'success');
      setView('form');
      setTab('login');
      setPassword('');
      setConfirm('');
      setResetToken('');
      setDevToken('');
      setInfo('');
    } catch (err) {
      setError(err.message || 'Unable to reset the password.');
    } finally {
      setLoading(false);
    }
  }

  const heading =
    view === 'forgot' ? 'Forgot your password?'
      : view === 'reset' ? 'Set a new password'
        : tab === 'login' ? 'Welcome back' : 'Create your account';
  const description =
    view === 'forgot' ? 'Enter your account email and we will issue a single-use reset code that expires in 30 minutes.'
      : view === 'reset' ? 'Choose a strong password between 8 and 72 characters with at least one letter and one number.'
        : tab === 'login' ? 'Sign in to open your personal finance workspace.'
          : 'Start with a clean, empty workspace. Your data stays private to your account.';

  return (
    <div className="auth-page">
      <section className="auth-hero" aria-label="About FinSight AI">
        <div className="auth-brand">
          <span className="brand-mark" aria-hidden="true"><TrendingUp size={20} strokeWidth={2.6} /></span>
          <div>
            <div className="brand-name">FinSight <span>AI</span></div>
            <div className="brand-tag">Smart Budget Tracker &amp; Financial Analyser</div>
          </div>
        </div>

        <div>
          <h1 className="auth-headline">
            Every rupee, <em>in focus.</em>
          </h1>
          <p className="auth-sub">
            Plan your salary, protect your savings and stay on top of everyday spending — with a daily spending
            allowance, category budgets and a review-first Gmail sync that never guesses.
          </p>
          <div className="auth-features">
            {FEATURES.map(feature => (
              <div className="auth-feature" key={feature.title}>
                <span className="auth-feature-icon"><feature.icon size={14} /></span>
                <span><b>{feature.title}.</b> {feature.text}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="auth-preview" aria-hidden="true">
          <div className="auth-preview-top">
            <span>Safe to spend today</span>
            <span className="provider-pill" style={{ background: 'rgba(52,211,153,.16)', color: '#6ee7b7' }}>
              <Sparkles size={11} /> Personal workspace
            </span>
          </div>
          <div className="auth-preview-value">₹1,240</div>
          <div className="auth-preview-bars">
            {[38, 54, 42, 68, 48, 76, 58, 88, 64, 72, 52, 80, 60, 92].map((height, index) => (
              <span key={index} style={{ height: `${height}%`, opacity: index === 13 ? 1 : 0.55 + index * 0.025 }} />
            ))}
          </div>
          <div className="auth-preview-foot">
            <span>14 days left in December</span>
            <span>On track</span>
          </div>
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <div className="auth-mobile-brand">
            <span className="brand-mark" aria-hidden="true"><TrendingUp size={19} strokeWidth={2.6} /></span>
            <div className="brand-name">FinSight <span>AI</span></div>
          </div>

          <h2 className="auth-title">{heading}</h2>
          <p className="auth-desc">{description}</p>

          {view === 'form' ? (
            <>
              <div className="auth-tabs" role="tablist" aria-label="Authentication">
                <button type="button" role="tab" aria-selected={tab === 'login'} className={`auth-tab ${tab === 'login' ? 'active' : ''}`} onClick={() => switchTab('login')}>
                  Sign in
                </button>
                <button type="button" role="tab" aria-selected={tab === 'register'} className={`auth-tab ${tab === 'register' ? 'active' : ''}`} onClick={() => switchTab('register')}>
                  Create account
                </button>
              </div>

              <form className="auth-form" onSubmit={tab === 'login' ? handleLogin : handleRegister} noValidate>
                {error ? <FormError>{error}</FormError> : null}

                {tab === 'register' ? (
                  <Field label="Full name" htmlFor="auth-name">
                    <div className="input-wrap">
                      <User size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-3)', pointerEvents: 'none' }} />
                      <input
                        id="auth-name"
                        className="input"
                        style={{ paddingLeft: 38 }}
                        type="text"
                        placeholder="e.g. Utkarsh Sharma"
                        autoComplete="name"
                        maxLength={100}
                        value={name}
                        onChange={event => setName(event.target.value)}
                      />
                    </div>
                  </Field>
                ) : null}

                <Field label="Email address" htmlFor="auth-email">
                  <div className="input-wrap">
                    <Mail size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-3)', pointerEvents: 'none' }} />
                    <input
                      id="auth-email"
                      className="input"
                      style={{ paddingLeft: 38 }}
                      type="email"
                      placeholder="you@example.com"
                      autoComplete="email"
                      value={email}
                      onChange={event => setEmail(event.target.value)}
                    />
                  </div>
                </Field>

                <Field label="Password" htmlFor="auth-password" hint={tab === 'register' ? '8–72 characters with at least one letter and one number.' : undefined}>
                  <PasswordInput
                    id="auth-password"
                    value={password}
                    onChange={event => setPassword(event.target.value)}
                    placeholder={tab === 'register' ? 'Create a strong password' : 'Enter your password'}
                    autoComplete={tab === 'register' ? 'new-password' : 'current-password'}
                  />
                </Field>

                {tab === 'register' ? (
                  <Field label="Confirm password" htmlFor="auth-confirm">
                    <PasswordInput
                      id="auth-confirm"
                      value={confirm}
                      onChange={event => setConfirm(event.target.value)}
                      placeholder="Re-enter your password"
                      autoComplete="new-password"
                    />
                  </Field>
                ) : null}

                {tab === 'login' ? (
                  <div className="auth-row-between">
                    <span className="hint row-tight"><Lock size={12} /> Secure httpOnly session cookie</span>
                    <button type="button" className="link-btn" onClick={goForgot}>Forgot password?</button>
                  </div>
                ) : (
                  <span className="hint">By creating an account you agree to use FinSight AI responsibly for your own records.</span>
                )}

                <Button type="submit" size="lg" loading={loading} iconRight={!loading ? ArrowRight : undefined} className="btn-block">
                  {tab === 'login' ? 'Sign in securely' : 'Create my account'}
                </Button>
              </form>
            </>
          ) : null}

          {view === 'forgot' ? (
            <form className="auth-form" style={{ marginTop: 22 }} onSubmit={handleForgot} noValidate>
              {error ? <FormError>{error}</FormError> : null}
              <Field label="Account email" htmlFor="forgot-email">
                <Input
                  id="forgot-email"
                  type="email"
                  placeholder="you@example.com"
                  autoComplete="email"
                  value={email}
                  onChange={event => setEmail(event.target.value)}
                />
              </Field>
              {info ? (
                <div className="auth-devbox" role="status">
                  {info}
                  {devToken ? (
                    <div style={{ marginTop: 8 }}>
                      <div style={{ fontWeight: 700, marginBottom: 4 }}>Development reset code</div>
                      <code>{devToken}</code>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <Button type="submit" size="lg" loading={loading} icon={KeyRound} className="btn-block">
                {info && devToken ? 'Request another code' : 'Send reset code'}
              </Button>
              {info || devToken ? (
                <Button type="button" variant="soft" size="lg" className="btn-block" icon={KeyRound} onClick={() => goReset(devToken || '')}>
                  I have a reset code
                </Button>
              ) : null}
              <button type="button" className="link-btn" style={{ textAlign: 'center' }} onClick={() => { setView('form'); setError(''); setInfo(''); }}>
                Back to sign in
              </button>
            </form>
          ) : null}

          {view === 'reset' ? (
            <form className="auth-form" style={{ marginTop: 22 }} onSubmit={handleReset} noValidate>
              {error ? <FormError>{error}</FormError> : null}
              <Field label="Reset code" htmlFor="reset-token" hint="Paste the code from your reset request or email.">
                <Input
                  id="reset-token"
                  type="text"
                  placeholder="Reset code"
                  autoComplete="one-time-code"
                  value={resetToken}
                  onChange={event => setResetToken(event.target.value)}
                />
              </Field>
              <Field label="New password" htmlFor="reset-password">
                <PasswordInput
                  id="reset-password"
                  value={password}
                  onChange={event => setPassword(event.target.value)}
                  placeholder="New password"
                  autoComplete="new-password"
                />
              </Field>
              <Field label="Confirm new password" htmlFor="reset-confirm">
                <PasswordInput
                  id="reset-confirm"
                  value={confirm}
                  onChange={event => setConfirm(event.target.value)}
                  placeholder="Re-enter new password"
                  autoComplete="new-password"
                />
              </Field>
              <Button type="submit" size="lg" loading={loading} icon={BadgeCheck} className="btn-block">
                Update password
              </Button>
              <button type="button" className="link-btn" style={{ textAlign: 'center' }} onClick={() => switchTab('login')}>
                Back to sign in
              </button>
            </form>
          ) : null}

          <div className="auth-trust">
            <span><Check size={13} /> Personal finance workspace</span>
            <span><Check size={13} /> Built-in analysis, always available</span>
            <span><Check size={13} /> Review-first Gmail sync</span>
          </div>
        </div>
      </section>
    </div>
  );
}
