const STATUS_META = {
  uploaded: { label: "Uploaded", tone: "info" },
  processing: { label: "Processing", tone: "info" },
  password_required: { label: "Password required", tone: "warning" },
  needs_review: { label: "Needs review", tone: "warning" },
  imported: { label: "Imported", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  deleted: { label: "Deleted", tone: "muted" },
};

const TONE_CLASSES = {
  success: "border-accent/25 bg-accent/10 text-accent",
  warning: "border-amber-400/25 bg-amber-400/10 text-amber-300",
  danger: "border-danger/25 bg-danger-surface text-danger",
  info: "border-sky-400/25 bg-sky-400/10 text-sky-300",
  muted: "border-line bg-surface text-muted",
};

const FLAG_LABELS = {
  balance_mismatch: "Balance mismatch",
  low_confidence: "Low confidence",
  duplicate: "Possible duplicate",
  user_corrected: "Edited by you",
  missing_balance: "No running balance",
  out_of_period: "Outside statement period",
  out_of_order: "Out of order",
  ambiguous_date: "Ambiguous date",
  direction_uncertain: "Direction uncertain",
  zero_amount: "Zero amount",
  closing_balance_mismatch: "Closing balance mismatch",
};

const EXTRACTION_LABELS = {
  digital_text: "Digital text",
  ocr: "OCR",
};

export function statusMeta(status) {
  return STATUS_META[status] ?? { label: status ?? "Unknown", tone: "muted" };
}

export function toneClasses(tone) {
  return TONE_CLASSES[tone] ?? TONE_CLASSES.muted;
}

export function flagLabel(flag) {
  if (FLAG_LABELS[flag]) return FLAG_LABELS[flag];
  return String(flag)
    .split("_")
    .filter(Boolean)
    .map((word) => word[0]?.toUpperCase() + word.slice(1))
    .join(" ");
}

export function extractionLabel(method) {
  if (!method) return "Not available";
  return EXTRACTION_LABELS[method] ?? method.replace(/_/g, " ");
}

export function formatMoney(value, currency = "INR") {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "—";
  }
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency || "INR",
      maximumFractionDigits: 2,
    }).format(Number(value));
  } catch {
    return `₹${Number(value).toFixed(2)}`;
  }
}

export function formatSignedMoney(value, currency = "INR") {
  if (value === null || value === undefined) return "—";
  const amount = Number(value);
  const sign = amount > 0 ? "+" : amount < 0 ? "−" : "";
  return `${sign}${formatMoney(Math.abs(amount), currency)}`;
}

export function formatStatementDate(value) {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function formatDateRange(startDate, endDate) {
  if (!startDate && !endDate) return "Period not detected";
  if (startDate && endDate) {
    return `${formatStatementDate(startDate)} – ${formatStatementDate(endDate)}`;
  }
  return formatStatementDate(startDate ?? endDate);
}

export function formatBytes(bytes) {
  const size = Number(bytes);
  if (!Number.isFinite(size) || size <= 0) return "0 KB";
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function confidencePercent(confidence) {
  const value = Number(confidence);
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.max(0, Math.min(1, value)) * 100);
}
