import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import StatementsView from "../components/statements/StatementsView.jsx";

const CATEGORY = {
  id: "00000000-0000-4000-8000-000000000201",
  name: "Dining",
  slug: "dining",
  color: null,
  icon: null,
};

function transaction(overrides = {}) {
  return {
    id: "00000000-0000-4000-8000-000000000101",
    statementImportId: "00000000-0000-4000-8000-000000000001",
    transactionDate: "2026-01-05",
    description: "Swiggy Order",
    direction: "debit",
    amount: 450,
    signedAmount: -450,
    balanceAfter: 209550,
    currency: "INR",
    status: "staged",
    included: true,
    confidence: 0.95,
    flags: [],
    isDuplicate: false,
    editedByUser: false,
    category: CATEGORY,
    extractionMethod: "digital_text",
    ...overrides,
  };
}

function statement(overrides = {}) {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    fileName: "hdfc-january.pdf",
    mimeType: "application/pdf",
    fileSizeBytes: 24_000,
    fileRetained: true,
    status: "needs_review",
    account: {
      id: null,
      institutionName: "HDFC Bank",
      maskedNumber: "XXXX XXXX 6789",
      currency: "INR",
    },
    statementPeriod: { startDate: "2026-01-01", endDate: "2026-01-31" },
    balances: { opening: 125000, closing: 165402 },
    reconciliation: { status: "balanced", difference: 0 },
    extractionMethod: "digital_text",
    transactionCount: 2,
    importedCount: 0,
    flaggedCount: 1,
    duplicateCount: 1,
    failure: null,
    createdAt: "2026-01-31T10:00:00.000Z",
    processedAt: "2026-01-31T10:00:05.000Z",
    importedAt: null,
    alreadyImported: false,
    transactions: [
      transaction(),
      transaction({
        id: "00000000-0000-4000-8000-000000000102",
        description: "Swiggy Order",
        included: false,
        isDuplicate: true,
        flags: ["duplicate"],
        confidence: 0.9,
      }),
    ],
    categories: [CATEGORY],
    ...overrides,
  };
}

function renderView(overrides = {}) {
  const props = {
    statements: [],
    statementsLoading: false,
    statementsError: null,
    statementNotice: null,
    activeStatementId: null,
    activeStatement: null,
    statementLoading: false,
    statementBusy: false,
    onOpenSidebar: vi.fn(),
    onRefresh: vi.fn(),
    onOpenStatement: vi.fn(),
    onCloseStatement: vi.fn(),
    onUpload: vi.fn().mockResolvedValue(null),
    onSubmitPassword: vi.fn().mockResolvedValue(null),
    onUpdateTransaction: vi.fn().mockResolvedValue(transaction()),
    onConfirm: vi.fn(),
    onDelete: vi.fn(),
    onDownload: vi.fn(),
    onDismissError: vi.fn(),
    onDismissNotice: vi.fn(),
    ...overrides,
  };
  render(<StatementsView {...props} />);
  return props;
}

function detailView(overrides = {}, statementOverrides = {}) {
  const active = statement(statementOverrides);
  return {
    active,
    ...renderView({
      activeStatementId: active.id,
      activeStatement: active,
      ...overrides,
    }),
  };
}

describe("statement upload", () => {
  it("shows an empty history and uploads a selected PDF with an optional password", async () => {
    const user = userEvent.setup();
    const uploaded = statement();
    const props = renderView({
      onUpload: vi.fn().mockResolvedValue(uploaded),
    });

    expect(screen.getByText("No statements imported yet")).toBeInTheDocument();

    const file = new File(["%PDF-1.7"], "hdfc.pdf", {
      type: "application/pdf",
    });
    await user.upload(screen.getByLabelText("Statement PDF"), file);
    await user.type(screen.getByLabelText(/PDF password/), "unlock-me");
    await user.click(
      screen.getByRole("button", { name: "Upload & analyze" }),
    );

    await waitFor(() =>
      expect(props.onUpload).toHaveBeenCalledWith(file, "unlock-me"),
    );
  });

  it("rejects a non-PDF selection without calling the API", async () => {
    const props = renderView();

    const file = new File(["notes"], "notes.txt", { type: "text/plain" });
    fireEvent.change(screen.getByLabelText("Statement PDF"), {
      target: { files: [file] },
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Choose a PDF bank statement.",
    );
    expect(
      screen.getByRole("button", { name: "Upload & analyze" }),
    ).toBeDisabled();
    expect(props.onUpload).not.toHaveBeenCalled();
  });
});

describe("import history", () => {
  it("opens an import from the history list", async () => {
    const user = userEvent.setup();
    const listed = statement();
    const props = renderView({ statements: [listed] });

    await user.click(
      screen.getByRole("button", { name: /hdfc-january.pdf/i }),
    );

    expect(props.onOpenStatement).toHaveBeenCalledWith(listed.id);
  });
});

describe("statement review", () => {
  it("shows the extracted rows, edits one, and confirms the included count", async () => {
    const user = userEvent.setup();
    const updateTransaction = vi.fn().mockResolvedValue(transaction());
    const confirm = vi.fn();
    const { active } = detailView({
      onUpdateTransaction: updateTransaction,
      onConfirm: confirm,
    });

    expect(screen.getByText("Review before importing")).toBeInTheDocument();
    expect(
      screen.getByText(/rows? look like transactions already imported/i),
    ).toBeInTheDocument();

    const firstRow = screen.getAllByText("Swiggy Order")[0].closest("li");
    await user.click(
      within(firstRow).getByRole("button", { name: "Edit transaction" }),
    );
    const amount = within(firstRow).getByLabelText("Amount");
    await user.clear(amount);
    await user.type(amount, "500");
    await user.click(
      within(firstRow).getByRole("button", { name: "Save changes" }),
    );

    await waitFor(() =>
      expect(updateTransaction).toHaveBeenCalledWith(
        active.id,
        active.transactions[0].id,
        { amount: 500 },
      ),
    );

    await user.click(
      screen.getByRole("button", { name: "Import 1 transaction" }),
    );
    expect(confirm).toHaveBeenCalledWith(active.id);
  });

  it("allows finishing a statement whose rows are all duplicates", () => {
    const duplicateOnly = statement({
      transactionCount: 2,
      duplicateCount: 2,
      transactions: [
        transaction({ included: false, isDuplicate: true, flags: ["duplicate"] }),
        transaction({
          id: "00000000-0000-4000-8000-000000000103",
          included: false,
          isDuplicate: true,
          flags: ["duplicate"],
        }),
      ],
    });
    const props = renderView({
      activeStatementId: duplicateOnly.id,
      activeStatement: duplicateOnly,
    });

    const button = screen.getByRole("button", {
      name: "Skip duplicates and finish",
    });
    expect(button).toBeEnabled();
    button.click();
    expect(props.onConfirm).toHaveBeenCalledWith(duplicateOnly.id);
  });
});

describe("password-protected statements", () => {
  it("submits the PDF password and never keeps it after the request", async () => {
    const user = userEvent.setup();
    const submitPassword = vi.fn().mockResolvedValue(statement());
    const { active } = detailView(
      { onSubmitPassword: submitPassword },
      {
        status: "password_required",
        transactionCount: 0,
        flaggedCount: 0,
        duplicateCount: 0,
        transactions: [],
      },
    );

    const input = screen.getByLabelText("PDF password");
    await user.type(input, "bank-secret");
    await user.click(
      screen.getByRole("button", { name: "Unlock statement" }),
    );

    await waitFor(() =>
      expect(submitPassword).toHaveBeenCalledWith(active.id, "bank-secret"),
    );
    expect(input).toHaveValue("");
  });
});

describe("imported statements", () => {
  it("shows imported data and reports when the source PDF was deleted", () => {
    const imported = statement({
      status: "imported",
      fileRetained: false,
      importedCount: 1,
      importedAt: "2026-02-01T09:30:00.000Z",
      transactions: [transaction({ status: "imported" })],
    });
    renderView({
      activeStatementId: imported.id,
      activeStatement: imported,
    });

    expect(
      screen.getByText("Imported into your financial workspace"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/original PDF has been deleted/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Import 1 transaction/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Original PDF" }),
    ).not.toBeInTheDocument();
  });
});
