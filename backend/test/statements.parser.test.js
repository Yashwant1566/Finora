import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { inspectPdf } from "../src/modules/statements/extraction/pdf.service.js";
import {
  layoutFromOcrText,
  parseStatementLayout,
} from "../src/modules/statements/extraction/parser.js";
import {
  parseDateToken,
  parseStatementPeriod,
} from "../src/modules/statements/extraction/dates.js";

function item(str, x) {
  return { str, x, y: 0, width: str.length * 5 };
}

function rowLine(text, cells) {
  return { text, items: cells };
}

function columnsHeader() {
  return rowLine("Date Narration Withdrawal Deposit Balance", [
    item("Date", 40),
    item("Narration", 100),
    item("Withdrawal", 300),
    item("Deposit", 380),
    item("Balance", 460),
  ]);
}

function digitalLayout({ opening = 1000, closing = 1400, debitBalance = 1400, mismatch = false } = {}) {
  const lines = [
    { text: "HDFC BANK LIMITED" },
    { text: "Statement of Account from 01/04/2026 to 30/04/2026" },
    { text: "Account Number: 50100123456789" },
    columnsHeader(),
    rowLine("01/04/2026 OPENING BALANCE 1000.00", [
      item("01/04/2026", 40),
      item("OPENING", 100),
      item("BALANCE", 145),
      item("1000.00", 460),
    ]),
    rowLine("02/04/2026 Salary Credit 500.00 1500.00", [
      item("02/04/2026", 40),
      item("Salary", 100),
      item("Credit", 145),
      item("500.00", 380),
      item("1500.00", 460),
    ]),
    rowLine(`${mismatch ? "05/04/2026 Swiggy Order 100.00 1350.00" : "05/04/2026 Swiggy Order 100.00 1400.00"}`, [
      item("05/04/2026", 40),
      item("Swiggy", 100),
      item("Order", 145),
      item("100.00", 300),
      item(mismatch ? "1350.00" : "1400.00", 460),
    ]),
    rowLine(`30/04/2026 CLOSING BALANCE ${closing.toFixed(2)}`, [
      item("30/04/2026", 40),
      item("CLOSING", 100),
      item("BALANCE", 160),
      item(`${closing.toFixed(2)}`, 460),
    ]),
  ];

  return {
    pageCount: 1,
    pages: [
      {
        pageNumber: 1,
        lines,
        characters: lines.reduce((sum, line) => sum + line.text.length, 0),
      },
    ],
    characters: 500,
  };
}

describe("statement date parsing", () => {
  it("accepts the date formats used by Indian bank statements", () => {
    expect(parseDateToken("31/01/2026")).toEqual({
      iso: "2026-01-31",
      ambiguous: false,
    });
    expect(parseDateToken("05-Jan-2026").iso).toBe("2026-01-05");
    expect(parseDateToken("January 5, 2026").iso).toBe("2026-01-05");
    expect(parseDateToken("2026-01-05").iso).toBe("2026-01-05");
  });

  it("rejects impossible calendar dates", () => {
    expect(parseDateToken("31/02/2026")).toBeNull();
    expect(parseDateToken("13/13/2026")).toBeNull();
    expect(parseDateToken("not a date")).toBeNull();
  });

  it("parses an explicit statement period", () => {
    expect(
      parseStatementPeriod("Statement of Account from 01/04/2026 to 30/04/2026"),
    ).toEqual({
      startDate: "2026-04-01",
      endDate: "2026-04-30",
      ambiguous: false,
    });
  });
});

describe("deterministic statement parser", () => {
  it("extracts positioned debit, credit and balance columns", () => {
    const parsed = parseStatementLayout(digitalLayout());

    expect(parsed.institutionName).toBe("HDFC Bank");
    expect(parsed.accountNumber).toBe("50100123456789");
    expect(parsed.accountNumberMasked).toBe("XXXX XXXX 6789");
    expect(parsed.statementStartDate).toBe("2026-04-01");
    expect(parsed.statementEndDate).toBe("2026-04-30");
    expect(parsed.openingBalance).toBe(1000);
    expect(parsed.closingBalance).toBe(1400);
    expect(parsed.reconciliation).toEqual({ status: "balanced", difference: 0 });
    expect(parsed.transactions).toHaveLength(2);

    const [salary, swiggy] = parsed.transactions;
    expect(salary).toMatchObject({
      transactionDate: "2026-04-02",
      description: "Salary Credit",
      direction: "credit",
      amount: 500,
      signedAmount: 500,
      balanceAfter: 1500,
    });
    expect(swiggy).toMatchObject({
      transactionDate: "2026-04-05",
      description: "Swiggy Order",
      direction: "debit",
      amount: 100,
      signedAmount: -100,
      balanceAfter: 1400,
    });
    expect(salary.flags).toEqual([]);
    expect(swiggy.flags).toEqual([]);
    expect(swiggy.confidence).toBeGreaterThanOrEqual(0.8);
  });

  it("infers direction and reconciliation from plain OCR text", () => {
    const text = [
      "HDFC BANK LIMITED",
      "Statement of Account from 01/04/2026 to 30/04/2026",
      "Account Number: 50100123456789",
      "Date Narration Withdrawal Deposit Balance",
      "01/04/2026 OPENING BALANCE 1000.00",
      "02/04/2026 Salary Credit 500.00 1500.00",
      "05/04/2026 Swiggy Order 100.00 1400.00",
      "30/04/2026 CLOSING BALANCE 1400.00",
    ].join("\n");

    const parsed = parseStatementLayout(layoutFromOcrText(text, 1), {
      extractionMethod: "ocr",
    });

    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.transactions[0].direction).toBe("credit");
    expect(parsed.transactions[1].direction).toBe("debit");
    expect(parsed.reconciliation.status).toBe("balanced");
    expect(parsed.transactions.every((row) => row.extractionMethod === "ocr")).toBe(
      true,
    );
  });

  it("flags a corrupted running balance and low confidence", () => {
    const parsed = parseStatementLayout(
      digitalLayout({ closing: 1350, mismatch: true }),
    );

    const swiggy = parsed.transactions[1];
    expect(swiggy.flags).toContain("balance_mismatch");
    expect(swiggy.flags).toContain("low_confidence");
    expect(swiggy.confidence).toBeLessThan(0.7);
    expect(parsed.reconciliation.status).toBe("mismatch");
    expect(parsed.reconciliation.difference).toBe(-50);
  });

  it("reports statements with no header or rows instead of inventing data", () => {
    const parsed = parseStatementLayout(
      layoutFromOcrText("Some unrelated PDF text without transactions", 1),
    );

    expect(parsed.transactions).toEqual([]);
    expect(parsed.warnings.map((warning) => warning.code)).toContain(
      "header_not_detected",
    );
    expect(parsed.warnings.map((warning) => warning.code)).toContain(
      "no_transactions_found",
    );
  });
});

describe("PDF statement page limits", () => {
  async function blankPdf(pageCount) {
    const pdf = await PDFDocument.create();
    for (let index = 0; index < pageCount; index += 1) {
      pdf.addPage([595, 842]);
    }
    return Buffer.from(await pdf.save());
  }

  it("accepts statements up to 70 pages and rejects larger files", async () => {
    const fiftyFourPages = await inspectPdf(await blankPdf(54));
    expect(fiftyFourPages).toEqual({ encrypted: false, pageCount: 54 });

    const seventyPages = await inspectPdf(await blankPdf(70));
    expect(seventyPages).toEqual({ encrypted: false, pageCount: 70 });

    await expect(inspectPdf(await blankPdf(71))).rejects.toMatchObject({
      code: "PDF_TOO_MANY_PAGES",
      message: "Statements above 70 pages are not supported.",
    });
  });
});
