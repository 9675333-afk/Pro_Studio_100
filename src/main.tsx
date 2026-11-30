import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface BoundaryState {
  error: Error | null;
}

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, BoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-screen w-screen items-center justify-center bg-slate-100 p-6 text-slate-900">
          <div className="max-w-md rounded-xl border border-red-200 bg-white p-6 shadow-lg">
            <h1 className="text-base font-bold text-red-700">Ошибка запуска конструктора</h1>
            <p className="mt-2 text-xs text-slate-600 break-words">
              {this.state.error.message || 'Неизвестная ошибка интерфейса'}
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.removeItem('pro100_web_autosave_v1');
                  } catch {
                    // ignore
                  }
                  window.location.reload();
                }}
                className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Сбросить сохранение и перезагрузить
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>,
);
