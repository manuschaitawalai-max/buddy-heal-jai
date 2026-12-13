import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Toast } from './components/Toast';
import { testFirestoreConnection } from './services/firebase';
import { AdminSheetsView } from './views/AdminSheetsView';
import './index.css';

function AdminStandaloneApp() {
  const [toastState, setToastState] = useState<{ visible: boolean; emoji: string; text: string }>({
    visible: false,
    emoji: '💙',
    text: '',
  });
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    void testFirestoreConnection();
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = useCallback((emoji: string, text: string) => {
    setToastState({ visible: true, emoji, text });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastState((prev) => ({ ...prev, visible: false }));
    }, 3200);
  }, []);

  const handleExitAdmin = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.location.href = './';
    }
  }, []);

  return (
    <>
      <AdminSheetsView onExitAdmin={handleExitAdmin} onToast={showToast} />
      <Toast
        visible={toastState.visible}
        emoji={toastState.emoji}
        text={toastState.text}
      />
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <AdminStandaloneApp />
    </ErrorBoundary>
  </StrictMode>
);
