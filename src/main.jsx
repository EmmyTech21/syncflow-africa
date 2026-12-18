import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import ClientApp from './ClientApp.jsx';
import AdminApp from './App.jsx';

function RootRouter() {
  const [mode, setMode] = useState(() =>
    window.location.pathname.startsWith('/admin') ? 'admin' : 'client'
  );

  useEffect(() => {
    const onPop = () => {
      setMode(window.location.pathname.startsWith('/admin') ? 'admin' : 'client');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const switchMode = (nextMode) => {
    const targetPath = nextMode === 'admin' ? '/admin' : '/';
    window.history.pushState({}, '', targetPath);
    setMode(nextMode);
  };

  return (
    <>
      {mode === 'admin' ? (
        <AdminApp onSwitchToClient={() => switchMode('client')} />
      ) : (
        <ClientApp onSwitchToAdmin={() => switchMode('admin')} />
      )}
    </>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <RootRouter />
  </React.StrictMode>
);
