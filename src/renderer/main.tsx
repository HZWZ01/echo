import { createRoot } from 'react-dom/client';
import { App } from './App';
import 'lxgw-wenkai-webfont/lxgwwenkai-regular.css';
import '@fontsource/caveat/latin-400.css';
import './styles.css';

createRoot(document.getElementById('root')!).render(<App />);
