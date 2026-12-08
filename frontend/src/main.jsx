import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { ServerWakeup } from './components/ServerWakeup.jsx';
import './styles/index.css';

createRoot(document.getElementById('root')).render(
  <ServerWakeup>
    <App />
  </ServerWakeup>,
);
