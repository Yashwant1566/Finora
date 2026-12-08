import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import Composer from "../components/Composer.jsx";

describe("Composer", () => {
  it("sends on Enter and clears the field after success", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockResolvedValue(true);

    render(<Composer onSend={onSend} />);

    const textarea = screen.getByLabelText("Message Finora");
    await user.type(textarea, "What is my balance?{Enter}");

    expect(onSend).toHaveBeenCalledWith("What is my balance?");
    expect(textarea).toHaveValue("");
  });

  it("restores the message when delivery fails", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockResolvedValue(false);

    render(<Composer onSend={onSend} />);

    const textarea = screen.getByLabelText("Message Finora");
    await user.type(textarea, "Try this again{Enter}");

    expect(await screen.findByDisplayValue("Try this again")).toBe(textarea);
  });

  it("does not submit empty content", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockResolvedValue(true);

    render(<Composer onSend={onSend} />);

    const textarea = screen.getByLabelText("Message Finora");
    await user.type(textarea, "   {Enter}");

    expect(onSend).not.toHaveBeenCalled();
  });

  it("disables the send button while a response is pending", () => {
    render(<Composer onSend={vi.fn()} sending />);

    expect(screen.getByLabelText("Send message")).toBeDisabled();
  });
});
