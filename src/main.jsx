import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import ClientApp from './ClientApp.jsx';
import AdminApp from './App.jsx';

const ADMIN_PATH = import.meta.env.VITE_ADMIN_PATH || '/sf-ops-99';

function RootRouter() {
  const isAdminRoute = () => window.location.pathname.startsWith(ADMIN_PATH);
  const [mode, setMode] = useState(() => (isAdminRoute() ? 'admin' : 'client'));

  useEffect(() => {
    const onPop = () => setMode(isAdminRoute() ? 'admin' : 'client');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const switchMode = (nextMode) => {
    const targetPath = nextMode === 'admin' ? ADMIN_PATH : '/';
    window.history.pushState({}, '', targetPath);
    setMode(nextMode);
  };

  return mode === 'admin' ? (
    <AdminApp onSwitchToClient={() => switchMode('client')} />
  ) : (
    <ClientApp />
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <RootRouter />
  </React.StrictMode>
);