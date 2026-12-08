import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AssistantMessage, UserMessage } from "../components/Messages.jsx";

const assistantContent = `Based on your confirmed imported bank statements:

### Highest Spending Transaction

Your highest single spending amount is **₹996.55** to **Yogabar** on \`2026-10-05\`.

* **₹996.55** — Yogabar
* **₹949.05** — Yogabar

| Merchant | Amount |
| --- | --- |
| Yogabar | ₹996.55 |

[View statement](https://example.com/statement)
`;

describe("Messages", () => {
  it("renders assistant markdown as typography instead of raw markers", () => {
    render(
      <AssistantMessage
        content={assistantContent}
        metadata={{
          agent: {
            iterations: 3,
            tools: [
              { callId: "call-1", toolName: "get_expense_summary" },
              { callId: "call-2", toolName: "get_financial_overview" },
            ],
          },
        }}
      />,
    );

    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "Highest Spending Transaction",
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("cell", { name: "Yogabar" })).toBeInTheDocument();
    expect(
      screen
        .getAllByText("₹996.55")
        .filter((node) => node.tagName === "STRONG"),
    ).toHaveLength(2);

    const link = screen.getByRole("link", { name: "View statement" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer noopener");

    expect(screen.getByText("2 read-only tools")).toBeInTheDocument();
    expect(screen.getByText("3 reasoning steps")).toBeInTheDocument();
    expect(screen.queryByText(/\*\*/)).not.toBeInTheDocument();
    expect(screen.queryByText(/###/)).not.toBeInTheDocument();
  });

  it("keeps user text literal and does not render markdown", () => {
    const { container } = render(
      <UserMessage content={"**not bold** and ### not a heading"} />,
    );

    expect(container).toHaveTextContent("**not bold** and ### not a heading");
    expect(container.querySelector("strong")).toBeNull();
    expect(container.querySelector("h3")).toBeNull();
  });

  it("does not render raw HTML from assistant output", () => {
    const { container } = render(
      <AssistantMessage content={'<script>alert("xss")</script>'} />,
    );

    expect(container.querySelector("script")).toBeNull();
  });
});
