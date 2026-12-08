import { BrandMark } from "./Brand.jsx";
import { ArrowRightIcon } from "./icons.jsx";

const SUGGESTIONS = [
  "How are my accounts looking?",
  "Where did I spend the most last month?",
  "What can you help me with?",
];

export default function EmptyState({ onSuggestion, disabled = false }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center py-12 sm:py-16">
      <BrandMark className="h-12 w-12" iconClassName="h-6 w-6" />

      <h2 className="mt-6 text-center text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
        What should we look at?
      </h2>
      <p className="mt-3 max-w-md text-center text-sm leading-6 text-muted">
        Finora is your private financial workspace. Conversations are saved to
        your account; agent responses arrive in a later phase.
      </p>

      <div className="mt-8 grid w-full max-w-2xl gap-2 sm:grid-cols-3">
        {SUGGESTIONS.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            onClick={() => onSuggestion(suggestion)}
            disabled={disabled}
            className="group flex min-h-[76px] flex-col justify-between rounded-xl border border-line bg-surface/60 p-3.5 text-left transition-colors hover:border-line-strong hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span className="text-xs leading-5 text-muted group-hover:text-ink">
              {suggestion}
            </span>
            <ArrowRightIcon className="mt-3 h-3.5 w-3.5 self-end text-faint transition-colors group-hover:text-accent" />
          </button>
        ))}
      </div>

      <p className="mt-8 flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-faint">
        Read-only agent
        <span className="h-0.5 w-0.5 rounded-full bg-faint" />
        No money movement
      </p>
    </div>
  );
}
