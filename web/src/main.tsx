import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import '@fontsource-variable/outfit';
import '@fontsource-variable/plus-jakarta-sans';
import './ui.css';
import './screens.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
