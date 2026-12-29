import { useEffect, useState } from 'react';
import { get } from './api.js';

/**
 * Loads GET /api/ai/insights for a workspace mode.
 * `version` can be bumped to force a re-fetch (e.g. a workspace refresh counter).
 */
export function useInsights(mode, version) {
  const [state, setState] = useState({ loading: true, analysis: null, error: '' });

  useEffect(() => {
    if (!mode) return undefined;
    let cancelled = false;
    setState(previous => ({ ...previous, loading: true, error: '' }));
    get(`/api/ai/insights?mode=${encodeURIComponent(mode)}`)
      .then(data => {
        if (cancelled) return;
        setState({ loading: false, analysis: data?.analysis || null, error: '' });
      })
      .catch(error => {
        if (cancelled) return;
        setState({
          loading: false,
          analysis: null,
          error: error?.message || 'Unable to load insights right now.',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [mode, version]);

  return state;
}
