
import { useEffect, useState } from 'react';
import './App.css';

function App() {
  const [apiData, setApiData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('http://127.0.0.1:8000/api/test')
      .then((response) => {
       if (!response.ok) {
  throw new Error(`HTTP Error: ${response.status}`);
}
        return response.json();
      })
      .then((data) => setApiData(data))
      .catch((err) => setError(err.message));
  }, []);

  return (
    <div>
      <h1>WolloGate</h1>

      {apiData && (
        <pre>{JSON.stringify(apiData, null, 2)}</pre>
      )}

      {error && <p>Error: {error}</p>}
    </div>
  );
}

export default App;
