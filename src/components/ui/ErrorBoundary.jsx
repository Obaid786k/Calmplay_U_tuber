import { Component } from 'react';
import { allowLeave } from '@/lib/leaveGuard';

/**
 * Last line of defence: if anything below throws while rendering, show a calm card with
 * "Try again" (re-render — enough after a hot-reload fix in dev) and "Reload" instead of a blank page.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[Calmplay] Something broke while rendering:', error, info?.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div role="alert" className="flex h-dvh items-center justify-center bg-bg p-6 text-ink">
        <div className="flex w-full max-w-md flex-col gap-4 rounded-2xl border border-line-strong bg-surface-raised p-6 shadow-float">
          <div className="flex flex-col gap-1">
            <h1 className="m-0 text-lg font-bold">Something went wrong</h1>
            <p className="m-0 text-sm text-ink-2">
              Calmplay hit a problem and couldn't show this screen. Your queue and history are safe on this device.
            </p>
          </div>
          <code className="block max-h-28 overflow-auto rounded-lg bg-bg px-3 py-2 text-xs text-ink-muted">
            {String(error?.message || error)}
          </code>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => this.setState({ error: null })}>Try again</button>
            <button type="button" className="btn btn-primary" onClick={() => { allowLeave(); window.location.reload(); }}>Reload</button>
          </div>
        </div>
      </div>
    );
  }
}
