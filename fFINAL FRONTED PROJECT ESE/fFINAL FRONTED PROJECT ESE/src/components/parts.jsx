import { ConfirmDialog, cx } from './ui.jsx';

/** Compact metric tile used inside the 4-column mini grids. */
export function MiniMetric({ label, value, hint, tone, icon: Icon, className }) {
  return (
    <div className={cx('mini-metric', className)}>
      <div className="mini-label">
        {Icon ? <Icon size={13} /> : null}
        {label}
      </div>
      <div className={cx('mini-value', tone)}>{value}</div>
      {hint ? <div className="hint">{hint}</div> : null}
    </div>
  );
}

/** Renders the shared confirm dialog driven by useConfirm(). */
export function ConfirmHost({ dialog }) {
  if (!dialog) return null;
  const pending = dialog.pending;
  return (
    <ConfirmDialog
      open={Boolean(pending)}
      onClose={dialog.close}
      onConfirm={dialog.confirm}
      title={pending?.title || 'Are you sure?'}
      message={pending?.message || ''}
      confirmLabel={pending?.confirmLabel || 'Delete'}
      cancelLabel={pending?.cancelLabel || 'Cancel'}
      tone={pending?.tone || 'danger'}
      loading={dialog.busy}
    />
  );
}
