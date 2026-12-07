import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/lib/queryClient';
import { db } from '@/lib/db';
import { PlayerProvider } from '@/features/player/PlayerProvider';
import { UiProvider } from '@/features/ui/UiProvider';
import '@/features/pwa/installPrompt';
import App from '@/App';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import './index.css';

const root = createRoot(document.getElementById('root'));

function StorageBlocked() {
  return (
    <div className="flex h-dvh items-center justify-center p-6 text-center">
      <div className="max-w-sm">
        <h1 className="text-lg font-bold">Your browser is blocking site storage</h1>
        <p className="text-sm text-ink-muted">Calmplay keeps your queue and history on this device. Allow site storage for this page, then reload.</p>
      </div>
    </div>
  );
}

db.open()
  .then(() => {
    root.render(
      <StrictMode>
        <ErrorBoundary>
          <QueryClientProvider client={queryClient}>
            <UiProvider>
              <PlayerProvider>
                <App />
              </PlayerProvider>
            </UiProvider>
          </QueryClientProvider>
        </ErrorBoundary>
      </StrictMode>,
    );
  })
  .catch(() => root.render(<StorageBlocked />));
