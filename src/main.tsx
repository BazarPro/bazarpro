import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// The font of the app, self-hosted: the same on every device and in the screenshots
// (system-ui differs per platform). Only the subsets a page needs are downloaded.
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import '@fontsource/inter/900.css';
import '@fontsource/bricolage-grotesque/600.css';
import '@fontsource/bricolage-grotesque/700.css';
import '@fontsource/bricolage-grotesque/800.css';
import './styles/index.css';
import { textsReady } from './i18n';
import App from './App.tsx';
import { ApiClient } from './lib/api/client';
import { ApiProvider } from './lib/api/react';
import { initPlausible } from './lib/plausible';
import { openPersistedQueries } from './lib/api/persistedQueries';
import { isOfflineAvailable } from './lib/offlineMode';
import { reloadForNewDeploy } from './lib/lazyPage';

import { applyColorTheme, rememberedColorTheme } from './lib/colorTheme';

// The colour scheme of the last visit right away, before the config loads: no blue flash
applyColorTheme(rememberedColorTheme());

const client = new ApiClient();

// Statistics never matter to the app: without the tracker's code it just counts nothing
void initPlausible(client).catch(() => undefined);

async function start() {
  // At the same time as the page's own chunk (lazyPage): the first render needs both
  const texts = textsReady();
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.warn('Offline startup unavailable', error);
    });
  }
  if (isOfflineAvailable()) client.setPersistence(await openPersistedQueries());
  await texts.catch(reloadForNewDeploy);
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ApiProvider client={client}>
        <App />
      </ApiProvider>
    </StrictMode>
  );
}

void start();
