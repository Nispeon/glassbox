import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../renderer/styles.css';
import './web-demo.css';
import { WebDemoApp } from './WebDemoApp.js';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <WebDemoApp />
    </StrictMode>,
  );
}
