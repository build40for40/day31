import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/mirror.css';

const root = createRoot(document.getElementById('root')!);

// Dev only spike: /day31/?afterpicture=1 under `vite dev`. The check is a
// build time constant, so none of this reaches the production bundle.
if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('afterpicture')) {
  void import('./dev/AfterPictureDev').then(({ AfterPictureDev }) => root.render(<AfterPictureDev />));
} else if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('afterpicturecard')) {
  void import('./dev/AfterPictureCardDev').then(({ AfterPictureCardDev }) => root.render(<AfterPictureCardDev />));
} else {
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
