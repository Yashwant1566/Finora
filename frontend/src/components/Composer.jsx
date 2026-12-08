import { useEffect, useRef, useState } from "react";
import { ArrowUpIcon } from "./icons.jsx";

const MAX_LENGTH = 4000;

export default function Composer({ onSend, sending = false }) {
  const [value, setValue] = useState("");
  const textareaRef = useRef(null);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 160)}px`;
  }, [value]);

  const submit = async () => {
    const content = value.trim();
    if (!content || sending) return;

    setValue("");
    const delivered = await onSend(content);
    if (!delivered) {
      setValue((current) => (current.trim() ? current : content));
    }
  };

  const handleKeyDown = (event) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="mx-auto w-full max-w-3xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:px-6"
    >
      <div className="rounded-2xl border border-line bg-surface shadow-[0_12px_40px_-24px_rgba(0,0,0,0.9)] transition-colors focus-within:border-line-strong">
        <label htmlFor="finora-message" className="sr-only">
          Message Finora
        </label>
        <textarea
          ref={textareaRef}
          id="finora-message"
          name="message"
          rows={1}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={handleKeyDown}
          maxLength={MAX_LENGTH}
          placeholder="Write a message…"
          className="block max-h-40 w-full resize-none bg-transparent px-4 pt-3.5 text-[15px] leading-6 text-ink outline-none placeholder:text-faint"
        />
        <div className="flex items-center gap-3 px-2.5 pb-2.5 pt-1">
          <p className="hidden flex-1 text-[10px] leading-4 text-faint sm:block">
            Messages are saved privately to your account.
          </p>
          <span className="ml-auto text-[10px] tabular-nums text-faint sm:hidden">
            {value.length > 3500 ? `${value.length}/${MAX_LENGTH}` : ""}
          </span>
          <button
            type="submit"
            disabled={!value.trim() || sending}
            aria-label="Send message"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-canvas transition-colors hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:bg-raised disabled:text-faint"
          >
            {sending ? (
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-canvas/25 border-t-canvas" />
            ) : (
              <ArrowUpIcon className="h-4.5 w-4.5" />
            )}
          </button>
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between px-1 text-[10px] text-faint">
        <span className="sm:hidden">Private workspace</span>
        <span className="ml-auto hidden sm:inline">
          Enter to send · Shift + Enter for a new line
        </span>
      </div>
    </form>
  );
}
