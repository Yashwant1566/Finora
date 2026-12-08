import { SparkleIcon } from "./icons.jsx";

export function BrandMark({ className = "", iconClassName = "" }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/10 text-accent ${className}`}
    >
      <SparkleIcon className={iconClassName} />
    </span>
  );
}

export function BrandWordmark({ compact = false }) {
  return (
    <div className="flex items-center gap-2.5">
      <BrandMark className="h-8 w-8" iconClassName="h-5 w-5" />
      {!compact && (
        <span className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
          finora
        </span>
      )}
    </div>
  );
}
