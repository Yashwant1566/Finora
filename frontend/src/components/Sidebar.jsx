import { BrandWordmark } from "./Brand.jsx";
import {
  CloseIcon,
  DocumentIcon,
  LockIcon,
  MessageIcon,
  PlusIcon,
} from "./icons.jsx";
import { formatRelativeTime } from "../lib/time.js";

export default function Sidebar({
  conversations,
  activeConversationId,
  onNewConversation,
  onSelectConversation,
  onClose,
  onLogout,
  user,
  disabled = false,
  activeView = "chat",
  onSelectChat,
  onSelectStatements,
}) {
  return (
    <div className="flex h-full flex-col bg-panel">
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-line px-4">
        <BrandWordmark />
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            autoFocus
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            aria-label="Close navigation"
          >
            <CloseIcon className="h-4.5 w-4.5" />
          </button>
        )}
      </div>

      <div className="shrink-0 px-3 pt-4">
        <button
          type="button"
          onClick={onNewConversation}
          disabled={disabled}
          className="flex w-full items-center gap-2.5 rounded-xl border border-line bg-surface px-3 py-2.5 text-[13px] font-medium text-ink transition-colors hover:border-line-strong hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
        >
          <PlusIcon className="h-4 w-4 text-accent" />
          New conversation
        </button>

        <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl border border-line bg-surface/60 p-1">
          <button
            type="button"
            onClick={onSelectChat}
            aria-current={activeView === "chat" ? "page" : undefined}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent ${
              activeView === "chat"
                ? "bg-raised text-ink"
                : "text-muted hover:text-ink"
            }`}
          >
            <MessageIcon className="h-3.5 w-3.5" />
            Chat
          </button>
          <button
            type="button"
            onClick={onSelectStatements}
            aria-current={activeView === "statements" ? "page" : undefined}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent ${
              activeView === "statements"
                ? "bg-raised text-ink"
                : "text-muted hover:text-ink"
            }`}
          >
            <DocumentIcon className="h-3.5 w-3.5" />
            Statements
          </button>
        </div>
      </div>

      <nav
        aria-label="Conversation history"
        className="mt-6 flex min-h-0 flex-1 flex-col"
      >
        <div className="flex items-center justify-between px-5">
          <span className="text-[10px] font-medium uppercase tracking-[0.2em] text-faint">
            History
          </span>
          {conversations.length > 0 && (
            <span className="text-[10px] tabular-nums text-faint">
              {conversations.length}
            </span>
          )}
        </div>

        <div className="mt-2 min-h-0 flex-1 overflow-y-auto scrollbar-thin px-2 pb-4">
          {conversations.length === 0 ? (
            <div className="mx-1 mt-2 rounded-xl border border-dashed border-line px-4 py-5">
              <MessageIcon className="h-4 w-4 text-faint" />
              <p className="mt-2.5 text-xs leading-5 text-muted">
                Your conversations will appear here.
              </p>
            </div>
          ) : (
            <ul className="space-y-0.5">
              {conversations.map((conversation) => {
                const active = conversation.id === activeConversationId;
                return (
                  <li key={conversation.id}>
                    <button
                      type="button"
                      onClick={() => onSelectConversation(conversation.id)}
                      disabled={disabled}
                      aria-current={active ? "page" : undefined}
                      className={`w-full rounded-lg px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent disabled:cursor-not-allowed ${
                        active
                          ? "bg-raised"
                          : "hover:bg-surface"
                      }`}
                    >
                      <span
                        className={`block truncate text-[13px] leading-5 ${
                          active ? "text-ink" : "text-muted"
                        }`}
                      >
                        {conversation.title}
                      </span>
                      <span className="mt-0.5 block text-[10px] text-faint">
                        {formatRelativeTime(conversation.updatedAt)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </nav>

      <div className="shrink-0 border-t border-line p-3">
        <div className="flex items-center gap-3 rounded-xl bg-surface/60 px-3 py-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line-strong bg-raised text-xs font-medium text-muted">
            {(user?.displayName ?? "Account").slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-ink">
              {user?.displayName ?? "Account"}
            </p>
            <p className="flex items-center gap-1 truncate text-[10px] text-faint">
              <LockIcon className="h-3 w-3 shrink-0" />
              <span className="truncate">{user?.email}</span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="mt-2 w-full rounded-lg border border-line bg-surface px-3 py-2 text-[11px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
