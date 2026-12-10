import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import LandingPage from "../components/LandingPage.jsx";

describe("LandingPage", () => {
  it("renders the proposition and both entry points", () => {
    render(<LandingPage onGetStarted={vi.fn()} onSignIn={vi.fn()} />);

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /ask your money anything/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: /get started/i }).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("button", { name: /sign in/i }).length,
    ).toBeGreaterThan(0);
  });

  it("opens the workspace for an authenticated visitor", async () => {
    const user = userEvent.setup();
    const onGetStarted = vi.fn();

    render(
      <LandingPage
        authenticated
        onGetStarted={onGetStarted}
        onSignIn={vi.fn()}
      />,
    );

    await user.click(
      screen.getAllByRole("button", { name: /open finora/i })[0],
    );

    expect(onGetStarted).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole("button", { name: /sign in/i }),
    ).not.toBeInTheDocument();
  });
});
