import { useState } from "react";
import {
  confidencePercent,
  flagLabel,
  formatSignedMoney,
  formatStatementDate,
  formatMoney,
} from "../../lib/statements.js";

export default function StatementTransactionRow({
  transaction,
  categories,
  currency = "INR",
  disabled = false,
  readOnly = false,
  onUpdate,
}) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(null);
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);

  const duplicate = transaction.isDuplicate;
  const flags = transaction.flags.filter((flag) => flag !== "duplicate");
  const editable = !readOnly && !disabled && transaction.status === "staged";

  function beginEdit() {
    setForm({
      transactionDate: transaction.transactionDate,
      description: transaction.description,
      amount: String(transaction.amount),
      direction: transaction.direction,
      categoryId: transaction.category?.id ?? "",
    });
    setFormError(null);
    setEditing(true);
  }

  async function save(event) {
    event.preventDefault();
    if (!form) return;

    const description = form.description.trim();
    if (!description) {
      setFormError("Add a short description.");
      return;
    }
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError("Enter an amount greater than zero.");
      return;
    }

    const patch = {};
    if (form.transactionDate !== transaction.transactionDate) {
      patch.transaction_date = form.transactionDate;
    }
    if (description !== transaction.description) patch.description = description;
    if (amount !== Number(transaction.amount)) patch.amount = amount;
    if (form.direction !== transaction.direction) {
      patch.direction = form.direction;
    }
    if ((form.categoryId || null) !== (transaction.category?.id ?? null)) {
      patch.category_id = form.categoryId || null;
    }

    if (Object.keys(patch).length === 0) {
      setEditing(false);
      return;
    }

    setSaving(true);
    setFormError(null);
    const saved = await onUpdate(transaction.id, patch);
    setSaving(false);
    if (saved) setEditing(false);
  }

  async function toggleIncluded(event) {
    const next = event.target.checked;
    const saved = await onUpdate(transaction.id, { included: next });
    if (!saved) {
      // The hook reports the error; keep the checkbox in sync with the server.
      event.target.checked = transaction.included;
    }
  }

  return (
    <li
      className={`rounded-xl border px-3 py-3 transition-colors ${
        transaction.included
          ? "border-line bg-surface"
          : "border-line/60 bg-surface/40"
      }`}
    >
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={transaction.included}
          onChange={toggleIncluded}
          disabled={!editable}
          aria-label={`Include ${transaction.description}`}
          className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)] disabled:opacity-50"
        />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <p className="min-w-0 flex-1 text-[13px] leading-5 text-ink">
              {transaction.description}
            </p>
            <p
              className={`shrink-0 text-[13px] font-medium tabular-nums ${
                transaction.direction === "credit" ? "text-accent" : "text-body"
              }`}
            >
              {formatSignedMoney(transaction.signedAmount, currency)}
            </p>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-faint">
            <span className="tabular-nums">
              {formatStatementDate(transaction.transactionDate)}
            </span>
            <span aria-hidden="true">·</span>
            <span>{transaction.category?.name ?? "Uncategorised"}</span>
            {transaction.balanceAfter !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  Balance {formatMoney(transaction.balanceAfter, currency)}
                </span>
              </>
            )}
            {duplicate && (
              <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-1.5 py-0.5 text-amber-300">
                Possible duplicate
              </span>
            )}
            {flags.map((flag) => (
              <span
                key={flag}
                className="rounded-full border border-line-strong bg-raised px-1.5 py-0.5 text-muted"
              >
                {flagLabel(flag)}
              </span>
            ))}
            {transaction.confidence < 0.7 && (
              <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-1.5 py-0.5 text-amber-300">
                {confidencePercent(transaction.confidence)}% confidence
              </span>
            )}
            {transaction.editedByUser && (
              <span className="rounded-full border border-line-strong bg-raised px-1.5 py-0.5 text-muted">
                Edited by you
              </span>
            )}
          </div>

          {editable && !editing && (
            <button
              type="button"
              onClick={beginEdit}
              className="mt-2 rounded-md border border-line px-2 py-1 text-[10px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Edit transaction
            </button>
          )}

          {editing && form && (
            <form onSubmit={save} className="mt-3 border-t border-line pt-3">
              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] uppercase tracking-[0.14em] text-faint">
                    Date
                  </span>
                  <input
                    type="date"
                    value={form.transactionDate}
                    required
                    onChange={(event) =>
                      setForm({ ...form, transactionDate: event.target.value })
                    }
                    className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-line-strong focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[10px] uppercase tracking-[0.14em] text-faint">
                    Description
                  </span>
                  <input
                    type="text"
                    value={form.description}
                    required
                    maxLength={500}
                    onChange={(event) =>
                      setForm({ ...form, description: event.target.value })
                    }
                    className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-line-strong focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-[0.14em] text-faint">
                      Amount
                    </span>
                    <input
                      type="number"
                      value={form.amount}
                      required
                      min="0.01"
                      step="0.01"
                      onChange={(event) =>
                        setForm({ ...form, amount: event.target.value })
                      }
                      className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-line-strong focus:outline-none"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-[0.14em] text-faint">
                      Direction
                    </span>
                    <select
                      value={form.direction}
                      onChange={(event) =>
                        setForm({ ...form, direction: event.target.value })
                      }
                      className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-line-strong focus:outline-none"
                    >
                      <option value="debit">Debit</option>
                      <option value="credit">Credit</option>
                    </select>
                  </label>
                </div>

                <label className="flex flex-col gap-1">
                  <span className="text-[10px] uppercase tracking-[0.14em] text-faint">
                    Category
                  </span>
                  <select
                    value={form.categoryId}
                    onChange={(event) =>
                      setForm({ ...form, categoryId: event.target.value })
                    }
                    className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-line-strong focus:outline-none"
                  >
                    <option value="">Uncategorised</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {formError && (
                <p role="alert" className="mt-2 text-[11px] text-danger">
                  {formError}
                </p>
              )}

              <div className="mt-3 flex items-center gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-accent px-3 py-1.5 text-[11px] font-medium text-canvas transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {saving ? "Saving…" : "Save changes"}
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  disabled={saving}
                  className="rounded-lg border border-line px-3 py-1.5 text-[11px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </li>
  );
}
