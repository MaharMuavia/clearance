import { view } from '@forge/bridge';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { TipProvider } from '../../ui-kit/src';
import { Panel } from './Panel';
import '../../ui-kit/src/kit.css';
import './panel.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 5_000 } },
});

/** Follow the host's light or dark theme before anything is drawn, as the app does. */
async function start(): Promise<void> {
  // If the host does not say which theme is on, the tokens follow the browser's setting, which
  // may not be the host's. The panel then draws its own paper so its text stays readable.
  await view.theme.enable().catch(() => document.documentElement.classList.add('own-paper'));
  const root = document.getElementById('root');
  if (root !== null) {
    createRoot(root).render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <TipProvider delayDuration={300}>
            <Panel />
          </TipProvider>
        </QueryClientProvider>
      </StrictMode>,
    );
  }
}

void start();
