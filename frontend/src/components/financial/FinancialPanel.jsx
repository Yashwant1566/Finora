import {
  AlertIcon,
  CloseIcon,
  RefreshIcon,
  SparkleIcon,
} from "../icons.jsx";

const currency = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const shortDate = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

function money(value) {
  const number = Number(value);
  return Number.isFinite(number) ? currency.format(number) : "—";
}

function percent(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return `${Math.round(number * 10) / 10}%`;
}

function dateLabel(value) {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : shortDate.format(parsed);
}

function barWidth(value, max) {
  if (!Number.isFinite(value) || max <= 0) return 0;
  return Math.max(0, Math.min(100, (Math.abs(value) / max) * 100));
}

function Section({ title, count, children }) {
  return (
    <section aria-label={title}>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-[10px] font-medium uppercase tracking-[0.18em] text-faint">
          {title}
        </h3>
        {count !== undefined && count !== null ? (
          <span className="text-[10px] tabular-nums text-faint">{count}</span>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value, detail }) {
  return (
    <div className="rounded-xl border border-line bg-surface/70 px-3 py-2.5">
      <p className="text-[9px] font-medium uppercase tracking-[0.16em] text-faint">
        {label}
      </p>
      <p className="mt-1 truncate text-sm font-medium tabular-nums text-ink">
        {value}
      </p>
      {detail ? <p className="mt-0.5 text-[10px] text-faint">{detail}</p> : null}
    </div>
  );
}

function ApprovalCard({ approval, busy, disabled, onApprove, onReject }) {
  return (
    <article
      aria-label={`Approval for ${approval.tool_label}`}
      className="rounded-xl border border-accent/25 bg-accent/[0.045] p-3"
    >
      <div className="flex items-start gap-2">
        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-accent/25 text-accent">
          <SparkleIcon className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-ink">{approval.tool_label}</p>
          <p className="mt-1 break-words text-[11px] leading-5 text-muted">
            {approval.arguments_summary}
          </p>
          <p className="mt-1 text-[10px] text-faint">
            Waiting for your decision · expires {dateLabel(approval.expires_at)}
          </p>
        </div>
      </div>
      <div className="mt-2.5 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onApprove(approval.id)}
          disabled={disabled || busy}
          className="flex-1 rounded-lg bg-accent px-2.5 py-1.5 text-[11px] font-medium text-canvas transition-colors hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? "Working…" : "Approve"}
        </button>
        <button
          type="button"
          onClick={() => onReject(approval.id)}
          disabled={disabled || busy}
          className="flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
        >
          Reject
        </button>
      </div>
    </article>
  );
}

function SeverityPill({ severity }) {
  const styles =
    severity === "warning" || severity === "exceeded"
      ? "border-danger/25 text-danger"
      : severity === "positive"
        ? "border-accent/25 text-accent"
        : "border-line text-muted";
  return (
    <span
      className={`rounded-full border px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.12em] ${styles}`}
    >
      {severity ?? "info"}
    </span>
  );
}

export default function FinancialPanel({
  context,
  insights,
  recurring,
  budgets = [],
  goals = [],
  categories = [],
  transactions = [],
  approvals = [],
  loading = false,
  error = null,
  notice = null,
  busy = false,
  approvalBusyId = null,
  onRefresh,
  onClose,
  onApprove,
  onReject,
  onCorrectCategory,
  onDismissError,
  onDismissNotice,
}) {
  const overview = context?.overview ?? null;
  const insightItems = insights?.insights ?? [];
  const budget = budgets[0] ?? null;
  const subscriptionSummary = recurring?.summary ?? null;
  const recurringItems = (recurring?.recurring_payments ?? []).slice(0, 3);
  const categoryItems = (context?.categories ?? []).slice(0, 5);
  const categoryMax = Math.max(
    ...categoryItems.map((category) => Math.abs(Number(category.amount ?? 0))),
    1,
  );
  const visibleTransactions = transactions.slice(0, 6);
  const hasAnything =
    Boolean(overview) ||
    approvals.length > 0 ||
    insightItems.length > 0 ||
    budgets.length > 0 ||
    goals.length > 0 ||
    Boolean(subscriptionSummary);
  const noFinancialData = !loading && context?.data_source === "none";

  return (
    <aside
      aria-label="Financial context"
      className="flex h-full flex-col border-line bg-panel"
    >
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-line px-4">
        <div className="min-w-0">
          <p className="text-[9px] font-medium uppercase tracking-[0.2em] text-faint">
            Context
          </p>
          <h2 className="truncate text-sm font-medium text-ink">
            Financial picture
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh financial context"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshIcon className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close financial context"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto scrollbar-thin px-4 py-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-danger/20 bg-danger-surface px-3 py-2.5"
          >
            <div className="flex items-start gap-2">
              <AlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" />
              <p className="flex-1 text-[11px] leading-5 text-danger/90">
                {error}
              </p>
            </div>
            <div className="mt-1.5 flex justify-end gap-2">
              <button
                type="button"
                onClick={onRefresh}
                className="rounded-md border border-danger/25 px-2 py-1 text-[10px] font-medium text-danger transition-colors hover:bg-danger/10"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={onDismissError}
                className="rounded-md px-2 py-1 text-[10px] text-danger/70 transition-colors hover:text-danger"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-accent/20 bg-accent/[0.05] px-3 py-2.5"
          >
            <p className="flex-1 text-[11px] leading-5 text-accent/90">
              {notice}
            </p>
            <button
              type="button"
              onClick={onDismissNotice}
              aria-label="Dismiss financial notice"
              className="text-[10px] text-accent/60 transition-colors hover:text-accent"
            >
              ×
            </button>
          </div>
        )}

        {loading && !context ? (
          <div role="status" className="space-y-2.5">
            <p className="text-[11px] text-faint">Loading your financial context…</p>
            <div className="h-16 animate-pulse rounded-xl border border-line bg-surface/60" />
            <div className="h-24 animate-pulse rounded-xl border border-line bg-surface/60" />
            <div className="h-20 animate-pulse rounded-xl border border-line bg-surface/60" />
          </div>
        ) : null}

        {approvals.length > 0 && (
          <Section title="Waiting for your approval" count={approvals.length}>
            <div className="space-y-2">
              {approvals.map((approval) => (
                <ApprovalCard
                  key={approval.id}
                  approval={approval}
                  busy={approvalBusyId === approval.id}
                  disabled={busy}
                  onApprove={onApprove}
                  onReject={onReject}
                />
              ))}
            </div>
            <p className="mt-2 text-[10px] leading-4 text-faint">
              Nothing changes until you approve the exact proposal shown above.
            </p>
          </Section>
        )}

        {overview && (
          <Section
            title={context?.period_label ?? "This month"}
            count={context?.data_state?.transaction_count}
          >
            <div className="grid grid-cols-2 gap-2">
              <Stat label="Income" value={money(overview.monthly_income)} />
              <Stat label="Net spending" value={money(overview.monthly_spending)} />
              <Stat
                label="Savings rate"
                value={percent(overview.savings_rate_percent)}
                detail={`Saved ${money(overview.monthly_savings)}`}
              />
              <Stat
                label="Investments"
                value={money(overview.investments)}
                detail={
                  overview.refunds > 0
                    ? `${money(overview.refunds)} refunds netted`
                    : "Transfers excluded"
                }
              />
            </div>
          </Section>
        )}

        {noFinancialData && (
          <div className="rounded-xl border border-dashed border-line px-4 py-5">
            <SparkleIcon className="h-4 w-4 text-accent" />
            <p className="mt-2 text-xs font-medium text-ink">
              No confirmed statement data yet
            </p>
            <p className="mt-1 text-[11px] leading-5 text-muted">
              Import a bank statement and confirm its transactions to unlock
              spending, insights, budgets and goals.
            </p>
          </div>
        )}

        {insightItems.length > 0 && (
          <Section title="Insights" count={insightItems.length}>
            <div className="space-y-2">
              {insightItems.slice(0, 3).map((insight) => (
                <article
                  key={insight.id}
                  className="rounded-xl border border-line bg-surface/70 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[11px] font-medium leading-5 text-ink">
                      {insight.title}
                    </p>
                    <SeverityPill severity={insight.severity} />
                  </div>
                  <p className="mt-1 text-[11px] leading-5 text-muted">
                    {insight.detail}
                  </p>
                  <p className="mt-1.5 text-[9px] uppercase tracking-[0.14em] text-faint">
                    {insight.type === "recommendation"
                      ? "Suggestion"
                      : "Detected pattern"}
                  </p>
                </article>
              ))}
            </div>
          </Section>
        )}

        {budget && (
          <Section title="Monthly budget">
            <div className="rounded-xl border border-line bg-surface/70 p-3">
              <div className="flex items-baseline justify-between gap-2">
                <p className="truncate text-xs font-medium text-ink">
                  {budget.name}
                </p>
                <span className="shrink-0 text-[10px] tabular-nums text-muted">
                  {money(budget.actual_spending)} / {money(budget.total_limit)}
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-raised">
                <div
                  className={`h-full rounded-full ${
                    budget.status === "exceeded"
                      ? "bg-danger"
                      : budget.status === "approaching"
                        ? "bg-amber-300"
                        : "bg-accent"
                  }`}
                  style={{
                    width: `${Math.max(
                      0,
                      Math.min(100, Number(budget.utilization_percent ?? 0)),
                    )}%`,
                  }}
                />
              </div>
              <p className="mt-1.5 text-[10px] text-faint">
                {percent(budget.utilization_percent)} used ·{" "}
                {money(budget.remaining)} remaining
              </p>
              {(budget.alerts ?? []).slice(0, 2).map((alert) => (
                <p
                  key={`${alert.category_slug ?? "total"}-${alert.severity}`}
                  className={`mt-1.5 text-[10px] ${
                    alert.severity === "exceeded" ? "text-danger" : "text-amber-300"
                  }`}
                >
                  {alert.message}
                </p>
              ))}
            </div>
          </Section>
        )}

        {goals.length > 0 && (
          <Section title="Savings goals" count={goals.length}>
            <div className="space-y-2">
              {goals.slice(0, 3).map((goal) => (
                <div
                  key={goal.id}
                  className="rounded-xl border border-line bg-surface/70 p-3"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="truncate text-xs font-medium text-ink">
                      {goal.name}
                    </p>
                    <span className="shrink-0 text-[10px] tabular-nums text-muted">
                      {percent(goal.progress_percent)}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-raised">
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{
                        width: `${Math.max(
                          0,
                          Math.min(100, Number(goal.progress_percent ?? 0)),
                        )}%`,
                      }}
                    />
                  </div>
                  <p className="mt-1.5 text-[10px] text-faint">
                    {money(goal.current_amount)} of {money(goal.target_amount)}{" "}
                    saved
                    {goal.target_date ? ` · by ${dateLabel(goal.target_date)}` : ""}
                  </p>
                  {goal.pace_status === "behind" &&
                  goal.required_monthly_to_meet_target ? (
                    <p className="mt-1 text-[10px] text-amber-300">
                      Needs about{" "}
                      {money(goal.required_monthly_to_meet_target)} per month to
                      meet the target date.
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </Section>
        )}

        {subscriptionSummary &&
        subscriptionSummary.committed_monthly_total > 0 && (
          <Section
            title="Recurring commitments"
            count={subscriptionSummary.active_count}
          >
            <div className="rounded-xl border border-line bg-surface/70 p-3">
              <p className="text-xs font-medium text-ink">
                {money(subscriptionSummary.committed_monthly_total)} per month
              </p>
              <p className="mt-0.5 text-[10px] text-faint">
                {money(subscriptionSummary.subscription_monthly_total)}{" "}
                subscriptions · {money(subscriptionSummary.emi_monthly_total)}{" "}
                EMIs · {money(subscriptionSummary.bill_monthly_total)} bills
              </p>
              <ul className="mt-2 space-y-1.5">
                {recurringItems.map((item) => (
                  <li
                    key={`${item.direction}-${item.merchant_key}`}
                    className="flex items-baseline justify-between gap-2 text-[10px]"
                  >
                    <span className="truncate text-muted">
                      {item.merchant_name} · {item.cadence}
                    </span>
                    <span className="shrink-0 tabular-nums text-body">
                      {money(item.typical_amount)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </Section>
        )}

        {categoryItems.length > 0 && (
          <Section title="Top categories">
            <div className="space-y-2">
              {categoryItems.map((category) => (
                <div key={category.slug}>
                  <div className="flex items-baseline justify-between gap-2 text-[10px]">
                    <span className="truncate text-muted">{category.name}</span>
                    <span className="shrink-0 tabular-nums text-body">
                      {money(category.amount)}
                    </span>
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-raised">
                    <div
                      className="h-full rounded-full bg-accent/70"
                      style={{
                        width: `${barWidth(Number(category.amount ?? 0), categoryMax)}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </Section>
        )}

        {visibleTransactions.length > 0 && (
          <Section title="Recent transactions">
            <div className="space-y-2">
              {visibleTransactions.map((transaction) => (
                <div
                  key={transaction.id}
                  className="rounded-xl border border-line bg-surface/70 p-2.5"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="truncate text-[11px] font-medium text-ink">
                      {transaction.description}
                    </p>
                    <span
                      className={`shrink-0 text-[11px] tabular-nums ${
                        transaction.direction === "credit"
                          ? "text-accent"
                          : "text-body"
                      }`}
                    >
                      {transaction.direction === "credit" ? "+" : "−"}
                      {money(transaction.amount)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="text-[9px] text-faint">
                      {dateLabel(transaction.transaction_date)}
                      {transaction.is_refund ? " · Refund" : ""}
                      {transaction.is_transfer ? " · Transfer" : ""}
                    </span>
                    <label className="sr-only" htmlFor={`category-${transaction.id}`}>
                      Category for {transaction.description}
                    </label>
                    <select
                      id={`category-${transaction.id}`}
                      value={transaction.category?.id ?? ""}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (value && value !== transaction.category?.id) {
                          onCorrectCategory(transaction.id, value);
                        }
                      }}
                      disabled={busy || transaction.is_transfer}
                      aria-label={`Category for ${transaction.description}`}
                      className="max-w-[8.5rem] rounded-md border border-line bg-surface px-1.5 py-1 text-[10px] text-muted transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <option value="" disabled>
                        Uncategorised
                      </option>
                      {categories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[9px] leading-4 text-faint">
              Changing a category saves your correction and teaches Finora this
              merchant for future imports.
            </p>
          </Section>
        )}

        {!loading && !hasAnything && !noFinancialData && (
          <div className="rounded-xl border border-dashed border-line px-4 py-5">
            <SparkleIcon className="h-4 w-4 text-accent" />
            <p className="mt-2 text-xs font-medium text-ink">
              Financial context will appear here
            </p>
            <p className="mt-1 text-[11px] leading-5 text-muted">
              Ask Finora about spending, budgets or savings goals, or import a
              statement to build your picture.
            </p>
          </div>
        )}

        <p className="border-t border-line pt-3 text-[9px] leading-4 text-faint">
          Derived by the backend from confirmed statement imports. Recommendations
          are suggestions, not guarantees. No bank connection or payment action is
          involved.
        </p>
      </div>
    </aside>
  );
}
