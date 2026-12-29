import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  Inbox,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import { clampPercent } from '../lib/format.js';

export function cx(...parts) {
  return parts.filter(Boolean).join(' ');
}

/* ---------- Buttons ---------- */
export function Button({
  variant = 'primary',
  size,
  icon: Icon,
  iconRight: IconRight,
  loading = false,
  children,
  className,
  type = 'button',
  disabled,
  ...rest
}) {
  const variantClass =
    variant === 'primary' ? 'btn-primary'
      : variant === 'secondary' ? 'btn-secondary'
        : variant === 'ghost' ? 'btn-ghost'
          : variant === 'soft' ? 'btn-soft'
            : variant === 'danger' ? 'btn-danger'
              : variant === 'danger-soft' ? 'btn-danger-soft'
                : variant === 'glass' ? 'btn-glass'
                  : '';
  return (
    <button
      type={type}
      className={cx('btn', variantClass, size === 'sm' && 'btn-sm', size === 'lg' && 'btn-lg', className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <Loader2 size={16} className="spin" /> : Icon ? <Icon size={size === 'sm' ? 15 : 16} /> : null}
      {children}
      {IconRight && !loading ? <IconRight size={size === 'sm' ? 14 : 15} /> : null}
    </button>
  );
}

export function IconButton({ icon: Icon, label, variant = 'ghost', size = 16, className, type = 'button', ...rest }) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cx('btn', variant === 'ghost' ? 'btn-ghost' : variant === 'secondary' ? 'btn-secondary' : variant === 'danger-soft' ? 'btn-danger-soft' : 'btn-ghost', 'btn-icon', className)}
      {...rest}
    >
      <Icon size={size} />
    </button>
  );
}

/* ---------- Surfaces ---------- */
export function Card({ className, children, ...rest }) {
  return (
    <div className={cx('card', className)} {...rest}>
      {children}
    </div>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions }) {
  return (
    <header className="page-head">
      <div>
        {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
        <h1 className="page-title">{title}</h1>
        {subtitle ? <p className="page-sub">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
  );
}

export function StatCard({ label, value, icon: Icon, tone = 'tone-primary', meta, delta, deltaTone = 'flat', className, title }) {
  return (
    <div className={cx('stat-card', className)} title={title}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {Icon ? (
          <span className={cx('stat-icon', tone)}>
            <Icon size={17} />
          </span>
        ) : null}
      </div>
      <div className="stat-value">{value}</div>
      <div className="stat-meta">
        {delta !== undefined && delta !== null && delta !== '' ? (
          <span className={cx('delta', deltaTone)}>{delta}</span>
        ) : null}
        {meta ? <span>{meta}</span> : null}
      </div>
    </div>
  );
}

export function Badge({ tone = 'neutral', children, dot = false, className }) {
  return (
    <span className={cx('badge', tone && tone !== 'neutral' ? `badge-${tone}` : '', className)}>
      {dot ? <span className="badge-dot" /> : null}
      {children}
    </span>
  );
}

export function ProgressBar({ value, color, bar = 'bar-green', size, ariaLabel }) {
  const width = clampPercent(value);
  return (
    <div className={cx('progress', size === 'sm' && 'sm', size === 'lg' && 'lg')} role="progressbar" aria-valuenow={Math.round(width)} aria-valuemin={0} aria-valuemax={100} aria-label={ariaLabel}>
      <span className={color ? undefined : bar} style={{ width: `${width}%`, ...(color ? { background: color } : null) }} />
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, text, action, size, children }) {
  return (
    <div className={cx('empty', size === 'sm' && 'sm')}>
      <div className="empty-icon">
        <Icon size={size === 'sm' ? 20 : 24} />
      </div>
      <div className="empty-title">{title}</div>
      {text ? <p className="empty-text">{text}</p> : null}
      {action || children ? <div className="empty-actions">{action || children}</div> : null}
    </div>
  );
}

export function Banner({ tone = 'info', icon: Icon, children, className }) {
  const fallback = tone === 'warning' || tone === 'danger' ? AlertTriangle : tone === 'success' ? CheckCircle2 : Info;
  const IconComponent = Icon || fallback;
  return (
    <div className={cx('banner', `banner-${tone}`, className)}>
      <IconComponent size={17} />
      <div>{children}</div>
    </div>
  );
}

/* ---------- Forms ---------- */
export function Field({ label, htmlFor, hint, error, optional, children, className }) {
  return (
    <div className={cx('field', className)}>
      {label ? (
        <label className="label" htmlFor={htmlFor}>
          {label}
          {optional ? <span className="opt">Optional</span> : null}
        </label>
      ) : null}
      {children}
      {error ? <div className="field-error">{error}</div> : hint ? <div className="hint">{hint}</div> : null}
    </div>
  );
}

export function Input({ className, ...rest }) {
  return <input className={cx('input', className)} {...rest} />;
}

export function Select({ className, children, ...rest }) {
  return (
    <select className={cx('select', className)} {...rest}>
      {children}
    </select>
  );
}

export function Textarea({ className, ...rest }) {
  return <textarea className={cx('textarea', className)} {...rest} />;
}

export function MoneyInput({ value, onChange, placeholder = '0', disabled, autoFocus, id, name }) {
  return (
    <div className="input-wrap has-prefix">
      <span className="input-prefix">₹</span>
      <input
        id={id}
        name={name}
        className="input"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        autoFocus={autoFocus}
        onChange={event => {
          const next = event.target.value.replace(/[^\d.]/g, '');
          if (/^\d*\.?\d{0,2}$/.test(next)) onChange(next);
        }}
      />
    </div>
  );
}

export function PasswordInput({ value, onChange, placeholder, autoComplete, id, name, disabled }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="input-wrap has-suffix">
      <input
        id={id}
        name={name}
        className="input"
        type={visible ? 'text' : 'password'}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        disabled={disabled}
        onChange={onChange}
        style={{ paddingRight: 42 }}
      />
      <button
        type="button"
        className="input-suffix-btn"
        onClick={() => setVisible(v => !v)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        tabIndex={-1}
      >
        {visible ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Search…', ariaLabel }) {
  return (
    <div className="search-box">
      <Search size={15} />
      <input
        className="input"
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        onChange={event => onChange(event.target.value)}
      />
    </div>
  );
}

export function Toggle({ checked, onChange, disabled, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled}
      className={cx('switch', checked && 'on')}
      onClick={() => onChange(!checked)}
    />
  );
}

export function CheckRow({ checked, onChange, children, disabled }) {
  return (
    <label className="check-row">
      <input type="checkbox" checked={Boolean(checked)} disabled={disabled} onChange={event => onChange(event.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

export function Segmented({ options, value, onChange, className, ariaLabel }) {
  return (
    <div className={cx('segmented', className)} role="tablist" aria-label={ariaLabel}>
      {options.map(option => {
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={value === option.value}
            className={cx(value === option.value && 'active')}
            onClick={() => onChange(option.value)}
          >
            {Icon ? <Icon size={14} /> : null}
            {option.label}
            {option.count !== undefined && option.count !== null ? <span className="count">{option.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Modal ---------- */
export function Modal({ open, onClose, title, subtitle, children, footer, size, icon: Icon, tone }) {
  const titleId = useId();
  useEffect(() => {
    if (!open) return undefined;
    const onKey = event => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;
  // Portal to <body> so page-level transforms/animations can never trap or clip
  // the fixed backdrop (which previously stopped tall dialogs from scrolling).
  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose?.();
      }}
      role="presentation"
    >
      <div className={cx('modal', size === 'sm' && 'modal-sm', size === 'lg' && 'modal-lg')} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-head">
          <div className="row-tight" style={{ alignItems: 'flex-start', gap: 10 }}>
            {Icon ? (
              <span className={cx('stat-icon', tone || 'tone-primary')} style={{ marginTop: 1 }}>
                <Icon size={17} />
              </span>
            ) : null}
            <div>
              <h2 className="modal-title" id={titleId}>{title}</h2>
              {subtitle ? <div className="modal-sub">{subtitle}</div> : null}
            </div>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close dialog">
            <X size={17} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title = 'Are you sure?',
  message,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  tone = 'danger',
  loading = false,
  icon: Icon = AlertTriangle,
}) {
  return (
    <Modal
      open={open}
      onClose={loading ? () => {} : onClose}
      title={title}
      size="sm"
      icon={Icon}
      tone={tone === 'danger' ? 'tone-red' : 'tone-amber'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>{cancelLabel}</Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
        </>
      }
    >
      <div className="soft" style={{ fontSize: 13.6, lineHeight: 1.6 }}>{message}</div>
    </Modal>
  );
}

/* ---------- Form error banner ---------- */
export function FormError({ children }) {
  if (!children) return null;
  return (
    <div className="form-error" role="alert">
      <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
      <span>{children}</span>
    </div>
  );
}

/* ---------- Small helpers ---------- */
export function Avatar({ name = '', size = 'sm', plain = false, style }) {
  const text = String(name).trim();
  const letters = text
    ? text.split(/\s+/).length === 1
      ? text.slice(0, 2).toUpperCase()
      : `${text.split(/\s+/)[0][0]}${text.split(/\s+/).slice(-1)[0][0]}`.toUpperCase()
    : 'FS';
  return (
    <span className={cx('avatar', size, plain && 'plain')} style={style} aria-hidden="true">
      {letters}
    </span>
  );
}

export function CardSkeleton({ lines = 3 }) {
  return (
    <div className="card card-pad">
      {Array.from({ length: lines }).map((_, index) => (
        <div key={index} className={cx('skeleton skeleton-line', index === 0 ? 'w-40' : index % 2 ? 'w-80' : 'w-60')} />
      ))}
    </div>
  );
}

export function PageLoader({ label = 'Loading your workspace…' }) {
  return (
    <div className="stack" aria-busy="true" aria-live="polite">
      <div className="skeleton" style={{ height: 34, width: '38%' }} />
      <div className="stat-grid">
        {[0, 1, 2, 3].map(index => (
          <div key={index} className="card skeleton-card">
            <div className="skeleton skeleton-line w-40" />
            <div className="skeleton" style={{ height: 26, width: '70%', margin: '10px 0' }} />
            <div className="skeleton skeleton-line w-60" />
          </div>
        ))}
      </div>
      <div className="grid-main-side">
        <div className="card skeleton-card" style={{ height: 320 }} />
        <div className="card skeleton-card" style={{ height: 320 }} />
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
