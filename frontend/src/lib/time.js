export function formatRelativeTime(value, now = Date.now()) {
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return "";

  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000));

  if (seconds < 45) return "just now";
  if (seconds < 60 * 60) {
    const minutes = Math.max(1, Math.floor(seconds / 60));
    return `${minutes}m ago`;
  }
  if (seconds < 60 * 60 * 24) {
    return `${Math.floor(seconds / 3600)}h ago`;
  }
  if (seconds < 60 * 60 * 24 * 7) {
    return `${Math.floor(seconds / 86400)}d ago`;
  }

  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
  }).format(new Date(timestamp));
}
