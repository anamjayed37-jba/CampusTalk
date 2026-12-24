import React from 'react';
import { ShieldAlert, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Something unexpected happened.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('CampusTalk ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let friendlyText = 'We encountered a temporary issue loading this view.';
    if (this.state.message.includes('Missing or insufficient permissions')) {
      friendlyText = 'Permission denied while accessing your session data. Please reload or scan your Student ID card again.';
    }

    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="ct-card max-w-md w-full rounded-3xl p-8 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#9278ff]/20 text-[#c8baff] mx-auto mb-5 flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-[#f5f7ff] mb-2">Something interrupted CampusTalk</h2>
          <p className="text-sm text-[#a8b2ca] mb-6">{friendlyText}</p>
          <button
            onClick={() => window.location.reload()}
            className="ct-btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Reload CampusTalk
          </button>
        </div>
      </div>
    );
  }
}
