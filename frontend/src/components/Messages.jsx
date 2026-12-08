import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { BrandMark } from "./Brand.jsx";

const markdownComponents = {
  a({ node: _node, ...props }) {
    return <a {...props} target="_blank" rel="noreferrer noopener" />;
  },
};

export function UserMessage({ content }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[88%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md border border-line bg-raised px-4 py-3 text-[15px] leading-6 text-ink sm:max-w-[75%]">
        {content}
      </div>
    </div>
  );
}

export function AssistantMessage({ content, metadata }) {
  const agent = metadata?.agent;
  const tools = Array.isArray(agent?.tools) ? agent.tools : [];

  return (
    <div className="flex gap-3.5">
      <BrandMark className="mt-0.5 h-7 w-7" iconClassName="h-4 w-4" />
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex items-baseline gap-2">
          <span className="text-xs font-medium text-ink">Finora</span>
          <span className="text-[9px] font-medium uppercase tracking-[0.16em] text-faint">
            Agent
          </span>
        </div>
        <div className="assistant-markdown break-words">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={markdownComponents}
          >
            {content ?? ""}
          </ReactMarkdown>
        </div>
        {tools.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10px] text-faint">
            <span className="rounded-full border border-line bg-surface px-2 py-0.5">
              {tools.length} read-only {tools.length === 1 ? "tool" : "tools"}
            </span>
            {agent.iterations ? (
              <span>{agent.iterations} reasoning steps</span>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

export function ThinkingMessage() {
  return (
    <div
      className="flex gap-3.5"
      role="status"
      aria-label="Finora is thinking"
    >
      <BrandMark className="mt-0.5 h-7 w-7" iconClassName="h-4 w-4" />
      <div>
        <div className="mb-1.5 flex items-baseline gap-2">
          <span className="text-xs font-medium text-ink">Finora</span>
          <span className="text-[9px] font-medium uppercase tracking-[0.16em] text-faint">
            Agent
          </span>
        </div>
        <div className="flex h-7 items-center gap-1.5">
          <span className="thinking-dot h-1.5 w-1.5 rounded-full bg-accent" />
          <span className="thinking-dot h-1.5 w-1.5 rounded-full bg-accent" />
          <span className="thinking-dot h-1.5 w-1.5 rounded-full bg-accent" />
        </div>
      </div>
    </div>
  );
}

export function MessagesLoading() {
  return (
    <div
      className="flex flex-1 items-center justify-center py-16"
      role="status"
    >
      <div className="flex items-center gap-2.5 text-xs text-faint">
        <span className="h-3.5 w-3.5 animate-spin rounded-full border border-line-strong border-t-accent" />
        Loading conversation
      </div>
    </div>
  );
}
