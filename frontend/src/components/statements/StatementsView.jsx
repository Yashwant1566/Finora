import { useRef, useState } from "react";
import ErrorBanner from "../ErrorBanner.jsx";
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DocumentIcon,
  LockIcon,
  MenuIcon,
  RefreshIcon,
  UploadIcon,
} from "../icons.jsx";
import {
  formatBytes,
  formatDateRange,
} from "../../lib/statements.js";
import { formatRelativeTime } from "../../lib/time.js";
import StatementDetail from "./StatementDetail.jsx";
import StatementStatusChip from "./StatementStatusChip.jsx";

function StatementListItem({ statement, onOpen }) {
  return (
    <li>
      <div className="flex items-stretch rounded-2xl border border-line bg-surface transition-colors hover:border-line-strong">
        <button
          type="button"
          onClick={() => onOpen(statement.id)}
          className="min-w-0 flex-1 rounded-2xl px-4 py-3.5 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
        >
          <div className="flex flex-wrap items-center gap-2">
            <StatementStatusChip status={statement.status} />
            <span className="text-[10px] text-faint">
              {formatRelativeTime(statement.createdAt)}
            </span>
          </div>
          <p className="mt-1.5 truncate text-[13px] font-medium text-ink">
            {statement.fileName}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-faint">
            <span>{statement.account.institutionName ?? "Bank"}</span>
            {statement.account.maskedNumber && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {statement.account.maskedNumber}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>
              {formatDateRange(
                statement.statementPeriod.startDate,
                statement.statementPeriod.endDate,
              )}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {statement.transactionCount} transaction
              {statement.transactionCount === 1 ? "" : "s"}
            </span>
            {statement.importedCount > 0 && (
              <span className="text-accent">
                {statement.importedCount} imported
              </span>
            )}
            {statement.duplicateCount > 0 && (
              <span className="text-amber-300">
                {statement.duplicateCount} duplicate
                {statement.duplicateCount === 1 ? "" : "s"}
              </span>
            )}
            {statement.failure && (
              <span className="text-danger">{statement.failure.message}</span>
            )}
          </div>
        </button>
        <div className="flex items-center pr-3 text-faint">
          <ChevronRightIcon className="h-4 w-4" />
        </div>
      </div>
    </li>
  );
}

export default function StatementsView({
  statements,
  statementsLoading,
  statementsError,
  statementNotice,
  activeStatementId,
  activeStatement,
  statementLoading,
  statementBusy,
  onOpenSidebar,
  onRefresh,
  onOpenStatement,
  onCloseStatement,
  onUpload,
  onSubmitPassword,
  onUpdateTransaction,
  onConfirm,
  onDelete,
  onDownload,
  onDismissError,
  onDismissNotice,
}) {
  const [file, setFile] = useState(null);
  const [password, setPassword] = useState("");
  const [fileError, setFileError] = useState(null);
  const fileInputRef = useRef(null);

  function selectFile(event) {
    const next = event.target.files?.[0] ?? null;
    setFileError(null);
    if (!next) {
      setFile(null);
      return;
    }
    if (
      next.type !== "application/pdf" &&
      !next.name?.toLowerCase().endsWith(".pdf")
    ) {
      setFile(null);
      setFileError("Choose a PDF bank statement.");
      return;
    }
    setFile(next);
  }

  async function submitUpload(event) {
    event.preventDefault();
    if (!file || statementBusy) return;
    setFileError(null);
    const uploaded = await onUpload(file, password);
    if (uploaded) {
      setFile(null);
      setPassword("");
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function retry() {
    if (activeStatementId) onOpenStatement(activeStatementId);
    else onRefresh();
  }

  const viewing = Boolean(activeStatementId);
  const title = viewing
    ? (activeStatement?.fileName ?? "Statement import")
    : "Bank statements";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line px-4 sm:px-6">
        <button
          type="button"
          onClick={onOpenSidebar}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:hidden"
          aria-label="Open navigation"
        >
          <MenuIcon className="h-4.5 w-4.5" />
        </button>

        <div className="min-w-0 flex-1">
          <p className="text-[9px] font-medium uppercase tracking-[0.22em] text-faint">
            Statement imports
          </p>
          <h1 className="truncate text-sm font-medium text-ink">{title}</h1>
        </div>

        <span className="hidden items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[10px] text-muted sm:flex">
          <LockIcon className="h-3 w-3 text-accent" />
          Encrypted at rest
        </span>
      </header>

      <section className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
        <div className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6">
          {(statementsError || statementNotice) && (
            <div className="mb-4 space-y-2">
              {statementsError && (
                <ErrorBanner
                  message={statementsError}
                  onReload={retry}
                  onDismiss={onDismissError}
                />
              )}
              {statementNotice && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-xl border border-accent/25 bg-accent/5 px-3.5 py-3"
                >
                  <CheckIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                  <p className="flex-1 text-xs leading-5 text-accent/90">
                    {statementNotice}
                  </p>
                  <button
                    type="button"
                    onClick={onDismissNotice}
                    className="shrink-0 rounded-md px-2 py-0.5 text-[11px] text-accent/70 transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    Dismiss
                  </button>
                </div>
              )}
            </div>
          )}

          {viewing ? (
            <div>
              <button
                type="button"
                onClick={onCloseStatement}
                className="mb-3 inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] font-medium text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <ChevronLeftIcon className="h-3.5 w-3.5" />
                All imports
              </button>

              {statementLoading && !activeStatement ? (
                <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-5 py-8">
                  <span
                    aria-hidden="true"
                    className="h-4 w-4 animate-spin rounded-full border border-line-strong border-t-accent"
                  />
                  <p className="text-xs text-muted">Loading statement…</p>
                </div>
              ) : activeStatement ? (
                <StatementDetail
                  statement={activeStatement}
                  busy={statementBusy}
                  onConfirm={onConfirm}
                  onSubmitPassword={onSubmitPassword}
                  onUpdateTransaction={onUpdateTransaction}
                  onDelete={onDelete}
                  onDownload={onDownload}
                />
              ) : (
                <div className="rounded-2xl border border-line bg-surface px-5 py-8 text-center">
                  <p className="text-xs text-muted">
                    The statement could not be loaded.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-7">
              <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
                    <UploadIcon className="h-4.5 w-4.5" />
                  </span>
                  <div>
                    <h2 className="text-sm font-medium text-ink">
                      Import a bank statement
                    </h2>
                    <p className="mt-1 max-w-2xl text-xs leading-5 text-muted">
                      Upload a PDF from your bank. Digital text is parsed
                      deterministically; scanned pages fall back to OCR. Nothing
                      reaches the Finora agent until you review and confirm the
                      extracted transactions.
                    </p>
                  </div>
                </div>

                <form
                  onSubmit={submitUpload}
                  className="mt-4 grid gap-3 lg:grid-cols-[1fr_auto] lg:items-end"
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <span className="text-[10px] font-medium uppercase tracking-[0.16em] text-faint">
                        PDF file
                      </span>
                      <div className="mt-1.5 flex items-center gap-2.5">
                        <input
                          ref={fileInputRef}
                          id="statement-file"
                          type="file"
                          accept="application/pdf,.pdf"
                          onChange={selectFile}
                          aria-label="Statement PDF"
                          className="sr-only"
                        />
                        <label
                          htmlFor="statement-file"
                          className="shrink-0 cursor-pointer rounded-lg border border-line bg-canvas px-3 py-1.5 text-[11px] font-medium text-ink transition-colors hover:border-line-strong focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent"
                        >
                          Choose PDF
                        </label>
                        <span className="min-w-0 truncate text-[11px] text-faint">
                          {file
                            ? `${file.name} · ${formatBytes(file.size)}`
                            : "No file selected"}
                        </span>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="statement-password"
                        className="text-[10px] font-medium uppercase tracking-[0.16em] text-faint"
                      >
                        PDF password{" "}
                        <span className="normal-case tracking-normal text-faint/70">
                          (optional)
                        </span>
                      </label>
                      <input
                        id="statement-password"
                        type="password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        autoComplete="off"
                        maxLength={256}
                        placeholder="Only if the PDF is protected"
                        className="mt-1.5 w-full rounded-lg border border-line bg-canvas px-3 py-1.5 text-xs text-ink placeholder:text-faint focus:border-line-strong focus:outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={!file || statementBusy}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2.5 text-xs font-medium text-canvas transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {statementBusy ? (
                      <>
                        <span
                          aria-hidden="true"
                          className="h-3.5 w-3.5 animate-spin rounded-full border border-canvas/40 border-t-canvas"
                        />
                        Uploading…
                      </>
                    ) : (
                      <>
                        <UploadIcon className="h-4 w-4" />
                        Upload &amp; analyze
                      </>
                    )}
                  </button>
                </form>

                {fileError && (
                  <p role="alert" className="mt-2 text-[11px] text-danger">
                    {fileError}
                  </p>
                )}

                <p className="mt-3 text-[10px] leading-5 text-faint">
                  PDFs are encrypted at rest, restricted to your account, and
                  automatically deleted after the retention window (30 days by
                  default). Statement contents and passwords are never sent to
                  the AI model.
                </p>
              </section>

              <section aria-labelledby="statement-history-heading">
                <div className="flex items-center justify-between">
                  <h2
                    id="statement-history-heading"
                    className="text-[10px] font-medium uppercase tracking-[0.2em] text-faint"
                  >
                    Import history
                  </h2>
                  <button
                    type="button"
                    onClick={onRefresh}
                    disabled={statementsLoading}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] font-medium text-faint transition-colors hover:text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <RefreshIcon
                      className={`h-3 w-3 ${
                        statementsLoading ? "animate-spin" : ""
                      }`}
                    />
                    Refresh
                  </button>
                </div>

                <div className="mt-2.5">
                  {statementsLoading && statements.length === 0 ? (
                    <div className="space-y-2" aria-label="Loading imports">
                      {[0, 1].map((row) => (
                        <div
                          key={row}
                          className="h-[74px] animate-pulse rounded-2xl border border-line bg-surface/60"
                        />
                      ))}
                    </div>
                  ) : statements.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-line px-5 py-9 text-center">
                      <DocumentIcon className="mx-auto h-5 w-5 text-faint" />
                      <p className="mt-3 text-sm font-medium text-ink">
                        No statements imported yet
                      </p>
                      <p className="mt-1 text-xs leading-5 text-muted">
                        Upload a PDF above to extract and review your first
                        statement.
                      </p>
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {statements.map((statement) => (
                        <StatementListItem
                          key={statement.id}
                          statement={statement}
                          onOpen={onOpenStatement}
                        />
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
