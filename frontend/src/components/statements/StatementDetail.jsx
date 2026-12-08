import { useState } from "react";
import {
  AlertIcon,
  CheckIcon,
  DownloadIcon,
  LockIcon,
  TrashIcon,
} from "../icons.jsx";
import {
  extractionLabel,
  formatBytes,
  formatDateRange,
  formatMoney,
  formatStatementDate,
  toneClasses,
} from "../../lib/statements.js";
import StatementStatusChip from "./StatementStatusChip.jsx";
import StatementTransactionRow from "./StatementTransactionRow.jsx";

function SummaryTile({ label, children }) {
  return (
    <div className="rounded-xl border border-line bg-canvas/40 px-3.5 py-3">
      <dt className="text-[9px] font-medium uppercase tracking-[0.18em] text-faint">
        {label}
      </dt>
      <dd className="mt-1.5 text-xs leading-5 text-body">{children}</dd>
    </div>
  );
}

function CountBadge({ label, value, tone = "muted" }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] ${toneClasses(
        tone,
      )}`}
    >
      <span className="font-medium tabular-nums text-ink">{value}</span>
      {label}
    </span>
  );
}

export default function StatementDetail({
  statement,
  busy,
  onConfirm,
  onSubmitPassword,
  onUpdateTransaction,
  onDelete,
  onDownload,
}) {
  const [password, setPassword] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const currency = statement.account.currency ?? "INR";
  const transactions = statement.transactions ?? [];
  const categories = statement.categories ?? [];
  const importedTransactions = transactions.filter(
    (row) => row.status === "imported",
  );
  const includedCount = transactions.filter((row) => row.included).length;
  const duplicateRows = transactions.filter((row) => row.isDuplicate);
  const processing =
    statement.status === "uploaded" || statement.status === "processing";
  const canConfirm =
    statement.status === "needs_review" &&
    !busy &&
    (includedCount > 0 || statement.duplicateCount > 0);
  const reconciliation = statement.reconciliation;

  async function submitPassword(event) {
    event.preventDefault();
    if (!password || busy) return;
    const submitted = password;
    // Keep the secret in component state only for the duration of the request.
    setPassword("");
    await onSubmitPassword(statement.id, submitted);
  }

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <StatementStatusChip status={statement.status} />
              <span className="text-[10px] text-faint">
                {formatBytes(statement.fileSizeBytes)} ·{" "}
                {extractionLabel(statement.extractionMethod)}
              </span>
              {statement.alreadyImported && (
                <span className="text-[10px] text-faint">
                  · already imported
                </span>
              )}
            </div>
            <h2 className="mt-2 break-words text-lg font-medium text-ink">
              {statement.fileName}
            </h2>
            <p className="mt-1 text-[11px] text-faint">
              Uploaded {formatStatementDate(statement.createdAt.slice(0, 10))}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {statement.fileRetained && (
              <button
                type="button"
                onClick={() => onDownload(statement.id)}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-canvas px-3 py-1.5 text-[11px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <DownloadIcon className="h-3.5 w-3.5" />
                Original PDF
              </button>
            )}
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-danger/25 px-3 py-1.5 text-[11px] font-medium text-danger transition-colors hover:bg-danger/10 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
            >
              <TrashIcon className="h-3.5 w-3.5" />
              Delete
            </button>
          </div>
        </div>

        {confirmDelete && (
          <div className="mt-4 rounded-xl border border-danger/25 bg-danger-surface px-3.5 py-3">
            <p className="text-xs leading-5 text-danger">
              Delete this import? Every transaction imported from it is removed,
              and the encrypted source PDF is erased.
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onDelete(statement.id)}
                disabled={busy}
                className="rounded-lg bg-danger px-3 py-1.5 text-[11px] font-medium text-canvas transition-colors hover:bg-danger/90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
              >
                {busy ? "Deleting…" : "Delete permanently"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                disabled={busy}
                className="rounded-lg border border-line px-3 py-1.5 text-[11px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink disabled:opacity-50"
              >
                Keep import
              </button>
            </div>
          </div>
        )}

        <dl className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <SummaryTile label="Account">
            <p className="truncate text-ink">
              {statement.account.institutionName ?? "Bank account"}
            </p>
            <p className="tabular-nums text-faint">
              {statement.account.maskedNumber ?? "Number not detected"}
            </p>
          </SummaryTile>
          <SummaryTile label="Statement period">
            <p className="text-ink">
              {formatDateRange(
                statement.statementPeriod.startDate,
                statement.statementPeriod.endDate,
              )}
            </p>
            <p className="text-faint">
              {extractionLabel(statement.extractionMethod)}
            </p>
          </SummaryTile>
          <SummaryTile label="Opening balance">
            <p className="tabular-nums text-ink">
              {formatMoney(statement.balances.opening, currency)}
            </p>
          </SummaryTile>
          <SummaryTile label="Closing balance">
            <p className="tabular-nums text-ink">
              {formatMoney(statement.balances.closing, currency)}
            </p>
          </SummaryTile>
        </dl>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] ${
              reconciliation.status === "balanced"
                ? toneClasses("success")
                : reconciliation.status === "mismatch"
                  ? toneClasses("warning")
                  : toneClasses("muted")
            }`}
          >
            {reconciliation.status === "balanced"
              ? "Balances reconcile"
              : reconciliation.status === "mismatch"
                ? `Balance mismatch${
                    reconciliation.difference !== null
                      ? ` · ${formatMoney(
                          Math.abs(reconciliation.difference),
                          currency,
                        )}`
                      : ""
                  }`
                : "Reconciliation unavailable"}
          </span>
          <CountBadge label="extracted" value={statement.transactionCount} />
          <CountBadge
            label="flagged"
            value={statement.flaggedCount}
            tone={statement.flaggedCount > 0 ? "warning" : "muted"}
          />
          <CountBadge
            label="duplicates"
            value={statement.duplicateCount}
            tone={statement.duplicateCount > 0 ? "warning" : "muted"}
          />
        </div>
      </section>

      {processing && (
        <section className="rounded-2xl border border-line bg-panel p-5">
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 animate-spin rounded-full border border-line-strong border-t-accent"
            />
            <div>
              <h3 className="text-sm font-medium text-ink">
                Reading your statement…
              </h3>
              <p className="mt-1.5 max-w-2xl text-xs leading-5 text-muted">
                Digital text is parsed deterministically first. Image-only pages
                fall back to OCR, which can take a minute. This import continues
                in the background, so you can leave this screen and come back.
              </p>
            </div>
          </div>
        </section>
      )}

      {statement.status === "password_required" && (
        <section className="rounded-2xl border border-amber-400/25 bg-amber-400/5 p-5">
          <div className="flex items-start gap-3">
            <LockIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-medium text-ink">
                This PDF is password-protected
              </h3>
              <p className="mt-1.5 max-w-2xl text-xs leading-5 text-muted">
                Enter the password printed or shared by your bank. Finora uses it
                only in memory to decrypt this upload and never stores it.
              </p>
              <form
                onSubmit={submitPassword}
                className="mt-3 flex flex-col gap-2 sm:flex-row"
              >
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-label="PDF password"
                  autoComplete="off"
                  maxLength={256}
                  placeholder="PDF password"
                  className="min-w-0 flex-1 rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink placeholder:text-faint focus:border-line-strong focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!password || busy}
                  className="rounded-lg bg-accent px-3.5 py-2 text-[11px] font-medium text-canvas transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {busy ? "Unlocking…" : "Unlock statement"}
                </button>
              </form>
            </div>
          </div>
        </section>
      )}

      {statement.status === "failed" && (
        <section
          role="alert"
          className="rounded-2xl border border-danger/25 bg-danger-surface p-5"
        >
          <div className="flex items-start gap-3">
            <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
            <div>
              <h3 className="text-sm font-medium text-ink">
                This statement could not be processed
              </h3>
              <p className="mt-1.5 max-w-2xl text-xs leading-5 text-danger/90">
                {statement.failure?.message ??
                  "The PDF did not contain readable statement data."}
              </p>
              {statement.failure?.code && (
                <p className="mt-1 text-[10px] uppercase tracking-[0.14em] text-danger/60">
                  {statement.failure.code}
                </p>
              )}
              <p className="mt-2 text-[11px] leading-5 text-muted">
                Delete this import and try a clearer PDF or a different export
                from your bank.
              </p>
            </div>
          </div>
        </section>
      )}

      {statement.status === "needs_review" && (
        <section className="space-y-3">
          <div className="rounded-2xl border border-line bg-panel p-4 sm:p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-medium text-ink">
                  Review before importing
                </h3>
                <p className="mt-1.5 max-w-2xl text-xs leading-5 text-muted">
                  Nothing is available to the Finora agent until you confirm.
                  Correct anything that looks wrong and untick rows you want to
                  leave out.
                </p>
              </div>
              <div className="shrink-0">
                <button
                  type="button"
                  onClick={() => onConfirm(statement.id)}
                  disabled={!canConfirm}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2.5 text-xs font-medium text-canvas transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <CheckIcon className="h-4 w-4" />
                  {busy
                    ? "Importing…"
                    : includedCount > 0
                      ? `Import ${includedCount} transaction${
                          includedCount === 1 ? "" : "s"
                        }`
                      : "Skip duplicates and finish"}
                </button>
                <p className="mt-1.5 text-center text-[10px] text-faint">
                  {includedCount} of {statement.transactionCount} selected
                </p>
              </div>
            </div>
          </div>

          {reconciliation.status === "mismatch" && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/25 bg-amber-400/5 px-3.5 py-3">
              <AlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
              <p className="text-[11px] leading-5 text-amber-200/90">
                The running balances do not reconcile with the opening and
                closing balances. Review the flagged rows carefully; importing
                does not correct the source figures.
              </p>
            </div>
          )}

          {statement.duplicateCount > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/25 bg-amber-400/5 px-3.5 py-3">
              <AlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
              <p className="text-[11px] leading-5 text-amber-200/90">
                {duplicateRows.length} row
                {duplicateRows.length === 1 ? "" : "s"} look like transactions
                already imported. They are unticked by default; tick one only if
                it is genuinely a separate transaction.
              </p>
            </div>
          )}

          <ul className="space-y-2">
            {transactions.map((transaction) => (
              <StatementTransactionRow
                key={transaction.id}
                transaction={transaction}
                categories={categories}
                currency={currency}
                disabled={busy}
                onUpdate={(transactionId, patch) =>
                  onUpdateTransaction(statement.id, transactionId, patch)
                }
              />
            ))}
          </ul>
        </section>
      )}

      {statement.status === "imported" && (
        <section className="space-y-3">
          <div className="rounded-2xl border border-accent/25 bg-accent/5 p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <div>
                <h3 className="text-sm font-medium text-ink">
                  Imported into your financial workspace
                </h3>
                <p className="mt-1.5 max-w-2xl text-xs leading-5 text-muted">
                  {statement.importedCount} transaction
                  {statement.importedCount === 1 ? "" : "s"} can now be used by
                  the Finora agent for overviews, spending summaries, categories
                  and period comparisons.
                  {!statement.fileRetained &&
                    " The original PDF has been deleted by the retention policy."}
                </p>
                {statement.importedAt && (
                  <p className="mt-1 text-[10px] text-faint">
                    Imported{" "}
                    {formatStatementDate(statement.importedAt.slice(0, 10))}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-[10px] font-medium uppercase tracking-[0.2em] text-faint">
              Imported transactions
            </h3>
            {importedTransactions.length === 0 ? (
              <p className="rounded-xl border border-line bg-surface px-3.5 py-3 text-[11px] text-muted">
                No new transactions were added. Every extracted row was already
                present from an earlier import.
              </p>
            ) : (
              <ul className="space-y-2">
                {importedTransactions.map((transaction) => (
                  <StatementTransactionRow
                    key={transaction.id}
                    transaction={transaction}
                    categories={categories}
                    currency={currency}
                    readOnly
                    onUpdate={() => {}}
                  />
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
