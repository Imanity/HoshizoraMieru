import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app.tsx';
import './ui/theme.css';

const root = document.getElementById('root');
if (!root) throw new Error('缺少 #root');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
