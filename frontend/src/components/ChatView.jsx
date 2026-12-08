import { useEffect, useRef } from "react";
import Composer from "./Composer.jsx";
import EmptyState from "./EmptyState.jsx";
import ErrorBanner from "./ErrorBanner.jsx";
import {
  AssistantMessage,
  MessagesLoading,
  UserMessage,
} from "./Messages.jsx";
import FinancialPanel from "./financial/FinancialPanel.jsx";
import { LockIcon, MenuIcon, SparkleIcon } from "./icons.jsx";

export default function ChatView({
  conversation,
  messages,
  messagesLoading,
  sending,
  chatError,
  onSend,
  onOpenSidebar,
  onReload,
  onDismissError,
  financialOpen = false,
  onToggleFinancial,
  pendingApprovals = [],
  financialContext,
  financialInsights,
  financialRecurring,
  financialBudgets = [],
  financialGoals = [],
  financialCategories = [],
  financialTransactions = [],
  financialLoading = false,
  financialError = null,
  financialNotice = null,
  financialBusy = false,
  approvalBusyId = null,
  onRefreshFinancial,
  onApproveFinancial,
  onRejectFinancial,
  onCorrectCategory,
  onDismissFinancialError,
  onDismissFinancialNotice,
}) {
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, sending, messagesLoading]);

  const isEmpty = !messagesLoading && messages.length === 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line px-4 sm:px-6">
        <button
          type="button"
          onClick={onOpenSidebar}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:hidden"
          aria-label="Open conversation history"
        >
          <MenuIcon className="h-4.5 w-4.5" />
        </button>

        <div className="min-w-0 flex-1">
          <p className="text-[9px] font-medium uppercase tracking-[0.22em] text-faint">
            Finora agent
          </p>
          <h1 className="truncate text-sm font-medium text-ink">
            {conversation?.title ?? "New conversation"}
          </h1>
        </div>

        <span className="hidden items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[10px] text-muted sm:flex">
          <LockIcon className="h-3 w-3 text-accent" />
          Private account
        </span>

        <button
          type="button"
          onClick={onToggleFinancial}
          aria-expanded={financialOpen}
          aria-controls="financial-context-panel"
          className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
            financialOpen
              ? "border-accent/30 bg-accent/[0.07] text-accent"
              : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink"
          }`}
        >
          <SparkleIcon className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Financial context</span>
          {pendingApprovals.length > 0 && (
            <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[9px] font-semibold tabular-nums text-canvas">
              {pendingApprovals.length}
            </span>
          )}
        </button>
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-1 flex-col">
          <section
            aria-label="Conversation"
            className="min-h-0 flex-1 overflow-y-auto scrollbar-thin"
          >
            <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 sm:px-6">
              {messagesLoading ? (
                <MessagesLoading />
              ) : isEmpty ? (
                <EmptyState onSuggestion={onSend} disabled={sending} />
              ) : (
                <div className="flex-1 space-y-7 py-8">
                  {messages.map((message) =>
                    message.role === "assistant" ? (
                      <AssistantMessage
                        key={message.id}
                        content={message.content}
                        metadata={message.metadata}
                      />
                    ) : (
                      <UserMessage key={message.id} content={message.content} />
                    ),
                  )}
                </div>
              )}
              <div ref={endRef} />
            </div>
          </section>

          <div className="shrink-0 border-t border-line bg-canvas/85 backdrop-blur">
            {chatError && (
              <div className="pt-3">
                <ErrorBanner
                  message={chatError}
                  onReload={onReload}
                  onDismiss={onDismissError}
                />
              </div>
            )}
            <Composer onSend={onSend} sending={sending} />
          </div>
        </div>

        {financialOpen && (
          <>
            <button
              type="button"
              aria-label="Close financial context"
              onClick={onToggleFinancial}
              className="fixed inset-0 z-40 bg-black/65 lg:hidden"
            />
            <div
              id="financial-context-panel"
              className="fixed inset-y-0 right-0 z-50 h-full w-[min(92vw,24rem)] border-l border-line shadow-2xl lg:static lg:z-auto lg:w-[22rem] lg:shrink-0 lg:shadow-none"
            >
              <FinancialPanel
                context={financialContext}
                insights={financialInsights}
                recurring={financialRecurring}
                budgets={financialBudgets}
                goals={financialGoals}
                categories={financialCategories}
                transactions={financialTransactions}
                approvals={pendingApprovals}
                loading={financialLoading}
                error={financialError}
                notice={financialNotice}
                busy={financialBusy}
                approvalBusyId={approvalBusyId}
                onRefresh={onRefreshFinancial}
                onClose={onToggleFinancial}
                onApprove={(approvalId) =>
                  onApproveFinancial?.(approvalId)
                }
                onReject={(approvalId) => onRejectFinancial?.(approvalId)}
                onCorrectCategory={onCorrectCategory}
                onDismissError={onDismissFinancialError}
                onDismissNotice={onDismissFinancialNotice}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
