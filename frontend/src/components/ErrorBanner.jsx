export default function ErrorBanner({ message, onReload, onDismiss }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-1 sm:px-6">
      <div
        role="alert"
        className="flex flex-col gap-2.5 rounded-xl border border-danger/20 bg-danger-surface px-3.5 py-3 sm:flex-row sm:items-center"
      >
        <p className="flex-1 text-xs leading-5 text-danger/90">{message}</p>
        <div className="flex shrink-0 items-center gap-2">
          {onReload && (
            <button
              type="button"
              onClick={onReload}
              className="rounded-md border border-danger/25 px-2.5 py-1 text-[11px] font-medium text-danger transition-colors hover:bg-danger/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
            >
              Reload
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-md px-2 py-1 text-[11px] text-danger/70 transition-colors hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}
