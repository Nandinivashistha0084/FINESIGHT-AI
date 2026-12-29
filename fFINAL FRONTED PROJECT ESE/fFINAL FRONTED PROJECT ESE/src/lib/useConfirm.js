import { useCallback, useState } from 'react';
import { useApp } from './store.js';

/**
 * Small confirm-and-run helper for destructive (or one-off) actions.
 * Usage: const dialog = useConfirm(); dialog.ask({ title, message, run, success }).
 */
export function useConfirm() {
  const { toast, refresh } = useApp();
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);

  const ask = useCallback(options => setPending(options), []);

  const close = useCallback(() => {
    if (!busy) setPending(null);
  }, [busy]);

  const confirm = useCallback(async () => {
    if (!pending || busy) return;
    setBusy(true);
    try {
      await pending.run();
      if (pending.success) toast(pending.success, 'success');
      setPending(null);
      await refresh();
    } catch (error) {
      toast(error?.message || 'That action could not be completed.', 'error');
      setPending(null);
    } finally {
      setBusy(false);
    }
  }, [pending, busy, refresh, toast]);

  return { pending, busy, ask, close, confirm };
}

/**
 * Run an async action (POST/DELETE etc.) with a toast for errors and a workspace refresh.
 * Returns null on failure and the API response on success.
 */
export function useAction() {
  const { toast, refresh } = useApp();
  const [busyKey, setBusyKey] = useState(null);

  const run = useCallback(async (key, action, { success, refreshAfter = true } = {}) => {
    setBusyKey(key);
    try {
      const result = await action();
      if (success) toast(typeof success === 'function' ? success(result) : success, 'success');
      if (refreshAfter) await refresh();
      return result ?? true;
    } catch (error) {
      toast(error?.message || 'Something went wrong. Please try again.', 'error');
      return null;
    } finally {
      setBusyKey(null);
    }
  }, [refresh, toast]);

  return { run, busyKey };
}
