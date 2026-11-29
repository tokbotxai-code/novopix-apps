import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Po wdrożeniu stare karty przeglądarki wskazują na pliki, których już nie ma (nowe nazwy po przebudowie). Zamiast pustej zakładki odświeżamy stronę, raz na 30 s.
function reloadOnceForNewVersion() {
  try {
    const last = Number(sessionStorage.getItem('np-reload-at') || 0);
    if (Date.now() - last < 30000) return;
    sessionStorage.setItem('np-reload-at', String(Date.now()));
  } catch { /* brak sessionStorage: odśwież mimo to */ }
  location.reload();
}
window.addEventListener('vite:preloadError', (e) => { e.preventDefault(); reloadOnceForNewVersion(); });
window.addEventListener('unhandledrejection', (e) => {
  const msg = String((e.reason && (e.reason.message || e.reason)) || '');
  if (/dynamically imported module|Importing a module script failed|Failed to fetch dynamically/i.test(msg)) reloadOnceForNewVersion();
});

createRoot(document.getElementById('root')!).render(<App />);
