import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import { DisplayPreferencesProvider } from './context/DisplayPreferencesProvider.jsx';
import { ThemeProvider } from './context/ThemeProvider.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ThemeProvider>
      <DisplayPreferencesProvider>
        <App />
      </DisplayPreferencesProvider>
    </ThemeProvider>
  </StrictMode>,
);
