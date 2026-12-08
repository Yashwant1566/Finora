import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const here = dirname(fileURLToPath(import.meta.url));
const fixtureDir = join(here, "..", "fixtures");

export function fixturePath(name) {
  return join(fixtureDir, name);
}

export async function fixtureBuffer(name) {
  return readFile(fixturePath(name));
}

export function previousMonth(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
}

function isoToStatementDate(iso) {
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

function monthDate(month, day) {
  const lastDay = new Date(
    Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return new Date(
    Date.UTC(
      month.getUTCFullYear(),
      month.getUTCMonth(),
      Math.min(day, lastDay),
    ),
  )
    .toISOString()
    .slice(0, 10);
}

/**
 * Builds a deterministic digital statement dated inside a chosen month. Tests
 * use the previous calendar month so current-month windows are not affected by
 * the day the suite runs.
 */
export async function buildStatementPdf({
  month = previousMonth(),
  accountNumber = "50100123456789",
  institution = "HDFC BANK LIMITED",
  openingBalance = 125000,
  rows = [
    { day: 2, description: "Salary Credit", credit: 85000 },
    { day: 5, description: "Swiggy Order", debit: 450 },
    { day: 10, description: "Amazon Purchase", debit: 1299 },
    { day: 15, description: "Rent Payment Txn", debit: 35000 },
  ],
  extraHeader = null,
} = {}) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Courier);
  const size = 9;
  const draw = (text, x, y) =>
    page.drawText(text, { x, y, size, font, color: rgb(0, 0, 0) });

  const startDate = monthDate(month, 1);
  const endDate = monthDate(month, 31);

  draw(institution, 40, 800);
  draw(
    `Statement of Account from ${isoToStatementDate(startDate)} to ${isoToStatementDate(endDate)}`,
    40,
    784,
  );
  draw(`Account Number: ${accountNumber}`, 40, 768);
  if (extraHeader) draw(extraHeader, 40, 752);

  const tableTop = extraHeader ? 730 : 746;
  draw("Date", 40, tableTop);
  draw("Narration", 100, tableTop);
  draw("Withdrawal", 300, tableTop);
  draw("Deposit", 380, tableTop);
  draw("Balance", 460, tableTop);

  const line = (y, date, narration, withdrawal, deposit, balance) => {
    draw(date, 40, y);
    draw(narration, 100, y);
    if (withdrawal) draw(String(withdrawal), 300, y);
    if (deposit) draw(String(deposit), 380, y);
    if (balance !== null && balance !== undefined) {
      draw(String(balance), 460, y);
    }
  };

  let balance = openingBalance;
  let y = tableTop - 18;
  line(
    y,
    isoToStatementDate(startDate),
    "OPENING BALANCE",
    "",
    "",
    balance.toFixed(2),
  );

  const expectedRows = [];
  const sorted = [...rows].sort((left, right) => left.day - right.day);
  for (const row of sorted) {
    const date = monthDate(month, row.day);
    if (row.credit) {
      balance += row.credit;
    } else {
      balance -= row.debit;
    }
    y -= 18;
    line(
      y,
      isoToStatementDate(date),
      row.description,
      row.debit ?? "",
      row.credit ?? "",
      balance.toFixed(2),
    );
    expectedRows.push({
      date,
      description: row.description,
      direction: row.credit ? "credit" : "debit",
      amount: row.credit ?? row.debit,
      balance,
    });
  }

  y -= 18;
  line(
    y,
    isoToStatementDate(endDate),
    "CLOSING BALANCE",
    "",
    "",
    balance.toFixed(2),
  );

  return {
    buffer: Buffer.from(await pdf.save()),
    openingBalance,
    closingBalance: balance,
    rows: expectedRows,
    startDate,
    endDate,
  };
}

export const ENCRYPTED_FIXTURE_PASSWORD = "finora-statement-pass";
