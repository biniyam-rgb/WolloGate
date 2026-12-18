import { useEffect, useState } from 'react';
import { API_BASE_URL, apiRequest, ensureCsrfCookie } from './lib/api';
import './App.css';

function App() {
  const [apiData, setApiData] = useState(null);
  const [csrfReady, setCsrfReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function verifyPhaseOneConnection() {
      try {
        const [testResponse, xsrfToken] = await Promise.all([
          apiRequest('/api/test'),
          ensureCsrfCookie(),
        ]);

        if (!active) return;
        setApiData(testResponse);
        setCsrfReady(Boolean(xsrfToken));
      } catch (err) {
        if (!active) return;
        setError(err.message || 'Unable to reach WolloGate API');
      }
    }

    verifyPhaseOneConnection();

    return () => {
      active = false;
    };
  }, []);

  return (
    <div>
      <h1>WolloGate</h1>
      <p>Phase 1 Environment Readiness Check</p>
      <p>API Target: {API_BASE_URL}</p>
      <p>Sanctum CSRF Cookie: {csrfReady ? 'Ready' : 'Waiting / Not Set'}</p>

      {apiData && <pre>{JSON.stringify(apiData, null, 2)}</pre>}
      {error && <p>Error: {error}</p>}
    </div>
  );
}

export default App;
