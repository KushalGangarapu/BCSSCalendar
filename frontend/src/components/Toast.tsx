import { useState, useCallback, useRef } from 'react';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { ToastContext } from '../context/toastContextDef';

interface Toast {
    id: number; 
    message: string; 
    type: 'success' | 'error';
}

export const ToastProvider = ({ children }: { children: React.ReactNode }) => {
    const [toasts, setToasts] = useState<Toast[]>([]);
    const nextIdRef = useRef(1);

    const toast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
        const id = nextIdRef.current++;
        setToasts(prev => [...prev, { id, message, type }]);
        setTimeout(() => {
            setToasts(prev => prev.filter(t => t.id !== id));
        }, 3200);
    }, []);

    return (
        <ToastContext.Provider value={{ toast }}>
            {children}
            <div className="toast-container" role="status" aria-live="polite" aria-atomic="true">
                {toasts.map(t => (
                    <div key={t.id} className={`toast ${t.type === 'error' ? 'toast-error' : 'toast-success'}`}>
                        {t.type === 'success' ? <CheckCircle2 size={18} className="toast-icon" /> : <AlertCircle size={18} className="toast-icon" />}
                        <span className="toast-message">{t.message}</span>
                    </div>
                ))}
            </div>
        </ToastContext.Provider>
    );
};
