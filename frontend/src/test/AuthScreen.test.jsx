import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import AuthScreen from "../components/AuthScreen.jsx";

describe("AuthScreen", () => {
  it("switches between sign in and account creation", async () => {
    const user = userEvent.setup();
    render(<AuthScreen onLogin={vi.fn()} onRegister={vi.fn()} />);

    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.queryByLabelText("Display name")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(screen.getByLabelText("Display name")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "autocomplete",
      "new-password",
    );
  });

  it("submits login credentials and shows an error", async () => {
    const user = userEvent.setup();
    const onLogin = vi.fn().mockResolvedValue(false);
    render(
      <AuthScreen
        onLogin={onLogin}
        onRegister={vi.fn()}
        error="Email or password is incorrect."
      />,
    );

    await user.type(screen.getByLabelText("Email"), "alice@example.com");
    await user.type(screen.getByLabelText("Password"), "secret-password");
    const submit = screen
      .getAllByRole("button", { name: "Sign in" })
      .at(-1);
    await user.click(submit);

    expect(onLogin).toHaveBeenCalledWith(
      "alice@example.com",
      "secret-password",
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Email or password is incorrect.",
    );
  });
});
