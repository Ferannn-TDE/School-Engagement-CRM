export function LoadingSpinner() {
  return (
    <div role="status" className="flex flex-col items-center justify-center h-64 gap-4">
      <div className="w-8 h-8 border-4 border-neutral-200 border-t-siue-red rounded-full animate-spin" aria-hidden="true" />
      <p className="text-sm text-neutral-500">Loading data…</p>
    </div>
  );
}
