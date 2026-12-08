import { statusMeta, toneClasses } from "../../lib/statements.js";

export default function StatementStatusChip({ status, className = "" }) {
  const meta = statusMeta(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${toneClasses(
        meta.tone,
      )} ${className}`}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 rounded-full bg-current"
      />
      {meta.label}
    </span>
  );
}
