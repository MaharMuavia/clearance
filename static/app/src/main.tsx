import { view } from '@forge/bridge';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import '../../ui-kit/src/kit.css';
import './app.css';

/**
 * Follow the host's light or dark theme before anything is drawn. The bridge sets
 * `data-color-mode` on <html> and keeps it current; the tokens key on that attribute.
 */
async function start(): Promise<void> {
  await view.theme.enable().catch(() => undefined);
  const root = document.getElementById('root');
  if (root !== null) {
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  }
}

void start();
