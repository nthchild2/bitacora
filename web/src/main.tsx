import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
// the kit's design first, then what is Bitácora's own
import 'vault-kit/tokens.css';
import 'vault-kit/ui.css';
import './ui.css';
import './screens.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
