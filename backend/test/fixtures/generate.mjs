/**
 * Regenerates deterministic PDF fixtures used by the statement import tests.
 *
 * Run with: node test/fixtures/generate.mjs
 * The encrypted fixture is produced separately by encrypt-fixtures.py because
 * pdf-lib cannot write PDF encryption and the backend must not depend on a PDF
 * password library at runtime.
 */
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const here = dirname(fileURLToPath(import.meta.url));

const STATEMENT = {
  institution: "HDFC BANK LIMITED",
  period: "Statement of Account from 01/01/2026 to 31/01/2026",
  account: "Account Number: 50100123456789",
  opening: "125000.00",
  closing: "165402.00",
  rows: [
    { date: "02/01/2026", description: "Salary Credit", credit: "85000.00", balance: "210000.00" },
    { date: "05/01/2026", description: "Swiggy Order", debit: "450.00", balance: "209550.00" },
    { date: "10/01/2026", description: "Amazon Purchase", debit: "1299.00", balance: "208251.00" },
    { date: "15/01/2026", description: "BigBasket Groceries", debit: "2200.00", balance: "206051.00" },
    { date: "20/01/2026", description: "Rent Payment Txn", debit: "35000.00", balance: "171051.00" },
    { date: "25/01/2026", description: "UPI Transfer to Rahul", debit: "5000.00", balance: "166051.00" },
    { date: "28/01/2026", description: "Netflix Subscription", debit: "649.00", balance: "165402.00" },
  ],
};

async function digitalPdf({ subtitle } = {}) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Courier);
  const size = 9;
  const draw = (text, x, y) =>
    page.drawText(text, { x, y, size, font, color: rgb(0, 0, 0) });

  draw(STATEMENT.institution, 40, 800);
  draw(STATEMENT.period, 40, 784);
  draw(STATEMENT.account, 40, 768);
  if (subtitle) draw(subtitle, 40, 752);

  const tableTop = subtitle ? 730 : 746;
  draw("Date", 40, tableTop);
  draw("Narration", 100, tableTop);
  draw("Withdrawal", 300, tableTop);
  draw("Deposit", 380, tableTop);
  draw("Balance", 460, tableTop);

  const line = (y, date, narration, withdrawal, deposit, balance) => {
    draw(date, 40, y);
    draw(narration, 100, y);
    if (withdrawal) draw(withdrawal, 300, y);
    if (deposit) draw(deposit, 380, y);
    if (balance) draw(balance, 460, y);
  };

  let y = tableTop - 18;
  line(y, "01/01/2026", "OPENING BALANCE", "", "", STATEMENT.opening);
  for (const row of STATEMENT.rows) {
    y -= 18;
    line(y, row.date, row.description, row.debit ?? "", row.credit ?? "", row.balance);
  }
  y -= 18;
  line(y, "31/01/2026", "CLOSING BALANCE", "", "", STATEMENT.closing);

  return pdf.save();
}

async function scannedPdf() {
  const width = 1240;
  const height = 1754; // A4 at 150 DPI
  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#000000";
  context.font = "26px 'Courier New', monospace";

  const draw = (text, x, y) => context.fillText(text, x, y);
  draw(STATEMENT.institution, 88, 150);
  draw(STATEMENT.period, 88, 196);
  draw(STATEMENT.account, 88, 242);

  const tableTop = 320;
  draw("Date", 88, tableTop);
  draw("Narration", 280, tableTop);
  draw("Withdrawal", 700, tableTop);
  draw("Deposit", 880, tableTop);
  draw("Balance", 1060, tableTop);

  const line = (y, date, narration, withdrawal, deposit, balance) => {
    draw(date, 88, y);
    draw(narration, 280, y);
    if (withdrawal) draw(withdrawal, 700, y);
    if (deposit) draw(deposit, 880, y);
    if (balance) draw(balance, 1060, y);
  };

  let y = tableTop + 48;
  line(y, "01/01/2026", "OPENING BALANCE", "", "", STATEMENT.opening);
  for (const row of STATEMENT.rows) {
    y += 48;
    line(y, row.date, row.description, row.debit ?? "", row.credit ?? "", row.balance);
  }
  y += 48;
  line(y, "31/01/2026", "CLOSING BALANCE", "", "", STATEMENT.closing);

  const png = canvas.toBuffer("image/png");
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const image = await pdf.embedPng(png);
  page.drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
  return pdf.save();
}

await writeFile(join(here, "statement-digital.pdf"), await digitalPdf());
await writeFile(
  join(here, "statement-overlap.pdf"),
  await digitalPdf({ subtitle: "Continuation copy for duplicate detection" }),
);
await writeFile(join(here, "statement-scanned.pdf"), await scannedPdf());
console.log("Fixtures written to", here);
