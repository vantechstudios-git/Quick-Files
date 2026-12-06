import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initTauriBridge} from './services/tauriBridge.ts';

initTauriBridge();

createRoot(document.getElementById('root')!).render(<App />);
