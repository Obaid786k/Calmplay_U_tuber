import { useState } from 'react';
import { useInstallState, promptInstall, browserName } from '@/features/pwa/installPrompt';
import { DownloadIcon } from '@/components/icons';
import { notify } from '@/lib/notify';
import Dialog from '@/components/ui/Dialog';

/**
 * Install Calmplay as an app. Shown whenever this browser can install it and it isn't installed yet:
 * one click opens the browser's install window when the browser has offered one; otherwise the
 * button explains the two steps with the browser's own install button (browsers often don't offer
 * their prompt — after a dismissal, or by their own timing rules — so we can't rely on it).
 */
export default function InstallButton({ compact = false }) {
  const state = useInstallState();
  const [help, setHelp] = useState(false);
  if (state === 'installed' || state === 'unsupported') return null;

  async function onClick() {
    if (state === 'available') {
      const ok = await promptInstall();
      if (ok) notify.success('Calmplay is installed', { id: 'installed' });
      return;
    }
    setHelp(true);
  }

  return (
    <>
      {compact ? (
        <button type="button" className="ib ib-md hidden sm:inline-flex" onClick={onClick} aria-label="Install app" title="Install app"><DownloadIcon size={18} /></button>
      ) : (
        <button type="button" className="btn" onClick={onClick}><DownloadIcon size={16} />Install app</button>
      )}
      <Dialog
        open={help}
        onClose={() => setHelp(false)}
        title={state === 'ios' ? 'Add Calmplay to your Home Screen' : 'Install Calmplay'}
        labelledBy="install-help-title"
        footer={<button type="button" className="btn btn-primary" onClick={() => setHelp(false)}>Got it</button>}
      >
        <InstallSteps state={state} />
      </Dialog>
    </>
  );
}

function InstallSteps({ state }) {
  if (state === 'ios') return <>In Safari, tap the Share button, then choose “Add to Home Screen”.</>;

  // The dev server has no service worker (vite.config devOptions) — nothing can install there.
  if (import.meta.env.DEV) {
    return (
      <div className="flex flex-col gap-2">
        <p className="m-0">This is the development server, which can't be installed as an app.</p>
        <p className="m-0">In a terminal run <kbd>npm run pwa</kbd>, then open <b>http://localhost:4173</b> and install from there.</p>
      </div>
    );
  }

  const steps = browserName() === 'edge'
    ? ['In the address bar, click the “App available” icon (a square with a ＋).', 'Click “Install”.']
    : browserName() === 'chrome'
      ? ['In the address bar, click the install icon (a screen with a ↓), or open the ⋮ menu → “Cast, save and share” → “Install page as app…”.', 'Click “Install”.']
      : ['Open your browser menu and look for “Install app” or “Add to Home screen”.', 'Confirm.'];
  return (
    <div className="flex flex-col gap-2">
      <p className="m-0">Your browser shows its own install button:</p>
      <ol className="m-0 flex flex-col gap-1.5 pl-5">{steps.map((s) => <li key={s}>{s}</li>)}</ol>
      <p className="m-0 text-xs text-ink-muted">Calmplay then opens in its own window and works offline.</p>
    </div>
  );
}
