import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { clearToken, getToken } from './api';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export default function App() {
  const [authed, setAuthed] = useState(() => Boolean(getToken()));

  useEffect(() => {
    const handleUnauth = () => setAuthed(false);
    window.addEventListener('jhc:unauthorized', handleUnauth);
    return () => window.removeEventListener('jhc:unauthorized', handleUnauth);
  }, []);

  function handleLogout() {
    clearToken();
    queryClient.clear();
    setAuthed(false);
  }

  return (
    <QueryClientProvider client={queryClient}>
      {authed ? (
        <Dashboard onLogout={handleLogout} />
      ) : (
        <Login onSuccess={() => setAuthed(true)} />
      )}
    </QueryClientProvider>
  );
}
