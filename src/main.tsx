import { createRoot } from 'react-dom/client';
import './styles.css';

/** On a phone there is no Electron: build the same `window.native` first, then start the interface (api.ts reads it when it loads). */
async function start() {
  if (!(window as any).native) await (await import('./mobile/shim')).installMobile();
  const { default: App } = await import('./App');
  createRoot(document.getElementById('root')!).render(<App />);
}
start();
