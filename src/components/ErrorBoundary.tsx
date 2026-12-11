import { Component, ErrorInfo, ReactNode } from 'react';
import { clearCaches } from '../services/storageGuard';
import { AlertCircle, RefreshCw } from 'lucide-react';

interface Props {
  children?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  // React 19's bundled Component types don't automatically expose `state`/`props`
  // when `useDefineForClassFields: false`. Re-declare them so TS sees them.
  declare state: Readonly<State>;
  declare props: Readonly<Props>;

  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center p-4 text-center">
          <div className="w-20 h-20 bg-red-500/10 rounded-full flex items-center justify-center mb-6">
            <AlertCircle className="w-10 h-10 text-red-500" />
          </div>
          <h1 className="text-3xl font-bold text-white mb-4">Something went wrong</h1>
          <p className="text-zinc-400 max-w-md mb-8">
            We encountered an unexpected error. This usually happens if there's a problem loading data or saving your progress.
          </p>
          <div className="flex gap-4">
            <button
              onClick={() => {
                // Caches only: Continue Watching, My List and playlists stay.
                try { clearCaches(); } catch { /* storage unavailable */ }
                window.location.reload();
              }}
              className="flex items-center gap-2 px-6 py-3 bg-amber-500 text-amber-950 font-bold rounded-lg hover:bg-amber-400 transition-colors"
            >
              <RefreshCw className="w-5 h-5" />
              Reset & Reload
            </button>
          </div>
          {/* The error itself only for someone who asks for it (QA: raw text on the screen). */}
          {this.state.error && (
            <details className="mt-12 max-w-2xl w-full text-left">
              <summary className="text-xs text-zinc-500 cursor-pointer select-none">Technical details</summary>
              <div className="mt-2 p-4 bg-zinc-900 rounded-lg overflow-auto">
                <p className="text-zinc-400 font-mono text-xs">{this.state.error.toString()}</p>
              </div>
            </details>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}
