import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from './Button';

interface ErrorBannerProps {
  message: string;
  title?: string;
  /** Without it, the button reloads the whole page. */
  onRetry?: () => void;
}

export function ErrorBanner({ message, title = 'Failed to load data', onRetry }: ErrorBannerProps) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center h-64 gap-4 px-8 text-center">
      <div className="w-12 h-12 rounded-full bg-error/10 flex items-center justify-center">
        <AlertTriangle size={24} className="text-error" />
      </div>
      <div>
        <p className="text-sm font-medium text-neutral-800 mb-1">{title}</p>
        <p className="text-xs text-neutral-500 max-w-sm">{message}</p>
      </div>
      <Button
        size="sm"
        variant="secondary"
        onClick={onRetry ?? (() => window.location.reload())}
      >
        <RefreshCw size={14} />
        {onRetry ? 'Retry' : 'Refresh page'}
      </Button>
    </div>
  );
}

/**
 * The same inside a card or above a list: what didn't load, why, and Retry. Shown in
 * place of the list, so a failed load never looks like an empty one (audit A14).
 */
export function LoadError({ title, message, onRetry }: { title: string; message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-error/30 bg-error/5 p-3">
      <div className="flex min-w-0 items-start gap-2 text-sm">
        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-error" aria-hidden="true" />
        <div className="min-w-0 break-words">
          <p className="font-medium text-neutral-800">{title}</p>
          <p className="text-neutral-600">{message}</p>
        </div>
      </div>
      <Button size="sm" variant="secondary" onClick={onRetry}>
        <RefreshCw size={14} /> Retry
      </Button>
    </div>
  );
}
