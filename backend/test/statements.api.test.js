import { randomUUID } from "node:crypto";
import { access } from "node:fs/promises";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import {
  statementDetailResponseSchema,
  statementDetailSchema,
  statementImportSchema,
  statementListResponseSchema,
  statementTransactionSchema,
} from "@finora/contracts";
import { createApp } from "../src/app.js";
import { config } from "../src/config/env.js";
import {
  FinancialAccount,
  StatementImport,
  Transaction as FinancialTransaction,
  User,
} from "../src/db/models/index.js";
import { statementStorageKey } from "../src/modules/statements/storage.js";
import { purgeExpiredStatementFiles } from "../src/modules/statements/statement.service.js";
import { useTestDatabase } from "./helpers/db.js";
import { bearer, registerTestUser, TEST_PASSWORD } from "./helpers/auth.js";
import {
  ENCRYPTED_FIXTURE_PASSWORD,
  buildStatementPdf,
  fixtureBuffer,
  previousMonth,
} from "./helpers/statement-fixtures.js";

const app = createApp();
useTestDatabase();

const SERVICE_TOKEN = "test-internal-token-that-is-long-enough";
const ALL_SCOPES = "financial:read";

function uploadStatement(
  user,
  { buffer, filename = "statement.pdf", password, mime = "application/pdf" },
) {
  let call = request(app)
    .post("/v1/statements")
    .set("Authorization", bearer(user.accessToken));
  if (password !== undefined) call = call.field("password", password);
  return call.attach("file", buffer, {
    filename,
    contentType: mime,
  });
}

async function createConversation(user) {
  const response = await request(app)
    .post("/v1/conversations")
    .set("Authorization", bearer(user.accessToken))
    .send({ title: "Statement tool test" });
  expect(response.status).toBe(201);
  return response.body.conversation.id;
}

function internalHeaders(user) {
  return {
    "x-internal-service-token": SERVICE_TOKEN,
    "x-finora-user-id": user.user.id,
    "x-finora-scopes": ALL_SCOPES,
  };
}

function executeTool(user, conversationId, toolName, args = {}) {
  return request(app)
    .post("/internal/v1/tools/execute")
    .set(internalHeaders(user))
    .send({
      tool_name: toolName,
      arguments: args,
      conversation_id: conversationId,
      turn_id: randomUUID(),
    });
}

async function otherUser() {
  return registerTestUser(app);
}

async function confirmAndFetch(user, statementId) {
  const confirmed = await request(app)
    .post(`/v1/statements/${statementId}/confirm`)
    .set("Authorization", bearer(user.accessToken))
    .send({});
  return confirmed;
}

describe("statement upload, review, confirm and agent tools", () => {
  it("runs the full digital statement lifecycle and switches tools to imported data", async () => {
    const user = await registerTestUser(app);
    const conversationId = await createConversation(user);

    const synthetic = await executeTool(
      user,
      conversationId,
      "get_financial_overview",
    );
    expect(synthetic.status).toBe(200);
    expect(synthetic.body.result.data_source).toBe("synthetic_demo");
    expect(synthetic.body.result.synthetic).toBe(true);

    const statement = await buildStatementPdf();
    const uploaded = await uploadStatement(user, {
      buffer: statement.buffer,
      filename: "hdfc-current.pdf",
    });

    expect(uploaded.status).toBe(201);
    const detailParsed = statementDetailResponseSchema.safeParse(uploaded.body);
    expect(detailParsed.success).toBe(true);
    const detail = uploaded.body.statement;
    expect(detail.status).toBe("needs_review");
    expect(detail.extractionMethod).toBe("digital_text");
    expect(detail.account).toMatchObject({
      institutionName: "HDFC Bank",
      maskedNumber: "XXXX XXXX 6789",
      currency: "INR",
    });
    expect(detail.statementPeriod).toEqual({
      startDate: statement.startDate,
      endDate: statement.endDate,
    });
    expect(detail.balances).toEqual({
      opening: statement.openingBalance,
      closing: statement.closingBalance,
    });
    expect(detail.reconciliation).toEqual({ status: "balanced", difference: 0 });
    expect(detail.transactionCount).toBe(statement.rows.length);
    expect(detail.transactions).toHaveLength(statement.rows.length);
    expect(detail.transactions.every((row) => row.status === "staged")).toBe(true);
    expect(detail.transactions.every((row) => row.included)).toBe(true);
    expect(detail.categories.length).toBeGreaterThan(5);

    // Staged rows are not financial data yet.
    const stillSynthetic = await executeTool(
      user,
      conversationId,
      "get_expense_summary",
      { period: "last_month" },
    );
    expect(stillSynthetic.body.result.data_source).toBe("synthetic_demo");

    const list = await request(app)
      .get("/v1/statements")
      .set("Authorization", bearer(user.accessToken));
    expect(list.status).toBe(200);
    expect(statementListResponseSchema.safeParse(list.body).success).toBe(true);
    expect(list.body.statements).toHaveLength(1);
    expect(statementImportSchema.safeParse(list.body.statements[0]).success).toBe(
      true,
    );

    const swiggy = detail.transactions.find(
      (row) => row.description === "Swiggy Order",
    );
    const dining = detail.categories.find((category) => category.slug === "dining");
    const updated = await request(app)
      .patch(`/v1/statements/${detail.id}/transactions/${swiggy.id}`)
      .set("Authorization", bearer(user.accessToken))
      .send({
        description: "Swiggy Order Edited",
        category_id: dining.id,
        amount: 475,
      });

    expect(updated.status).toBe(200);
    expect(statementTransactionSchema.safeParse(updated.body.transaction).success).toBe(
      true,
    );
    expect(updated.body.transaction).toMatchObject({
      description: "Swiggy Order Edited",
      direction: "debit",
      amount: 475,
      signedAmount: -475,
      editedByUser: true,
      confidence: 0.99,
    });
    expect(updated.body.transaction.category.slug).toBe("dining");
    expect(updated.body.transaction.flags).toEqual(["user_corrected"]);

    const invalidEdit = await request(app)
      .patch(`/v1/statements/${detail.id}/transactions/${swiggy.id}`)
      .set("Authorization", bearer(user.accessToken))
      .send({ amount: -10 });
    expect(invalidEdit.status).toBe(422);
    expect(invalidEdit.body.error.code).toBe("VALIDATION_ERROR");

    const confirmed = await confirmAndFetch(user, detail.id);
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.alreadyImported).toBe(false);
    expect(confirmed.body.duplicatesSkipped).toBe(0);
    expect(confirmed.body.statement.status).toBe("imported");
    expect(confirmed.body.statement.importedCount).toBe(statement.rows.length);
    expect(confirmed.body.statement.importedAt).toBeTruthy();
    expect(
      confirmed.body.statement.transactions.every(
        (row) => row.status === "imported",
      ),
    ).toBe(true);

    const repeated = await confirmAndFetch(user, detail.id);
    expect(repeated.status).toBe(200);
    expect(repeated.body.alreadyImported).toBe(true);
    expect(repeated.body.statement.importedCount).toBe(statement.rows.length);

    const overview = await executeTool(
      user,
      conversationId,
      "get_financial_overview",
    );
    expect(overview.status).toBe(200);
    expect(overview.body.result.data_source).toBe("imported_statements");
    expect(overview.body.result.synthetic).toBe(false);
    expect(overview.body.result.imported_transaction_count).toBe(
      statement.rows.length,
    );
    expect(overview.body.result.import_count).toBe(1);
    expect(overview.body.result.accounts).toHaveLength(1);
    expect(overview.body.metadata.tool_version).toBe("2.0.0");
    expect(overview.body.metadata.data_source).toBe("imported_statements");

    const expense = await executeTool(
      user,
      conversationId,
      "get_expense_summary",
      { period: "last_month" },
    );
    expect(expense.status).toBe(200);
    expect(expense.body.result.data_source).toBe("imported_statements");
    expect(expense.body.result.total_spending).toBe(475 + 1299 + 35000);
    expect(expense.body.result.transaction_count).toBe(3);
    expect(expense.body.result.top_category).toBe("Housing & Rent");

    const categories = await executeTool(
      user,
      conversationId,
      "get_category_breakdown",
      { period: "last_month", limit: 10 },
    );
    expect(categories.status).toBe(200);
    expect(categories.body.result.data_source).toBe("imported_statements");
    expect(
      categories.body.result.categories.find(
        (category) => category.category === "Housing & Rent",
      ).amount,
    ).toBe(35000);
    expect(
      categories.body.result.categories.reduce(
        (sum, category) => sum + category.amount,
        0,
      ),
    ).toBe(475 + 1299 + 35000);

    const comparison = await executeTool(
      user,
      conversationId,
      "compare_spending_periods",
      { period_a: "last_month", period_b: "current_month" },
    );
    expect(comparison.status).toBe(200);
    expect(comparison.body.result.data_source).toBe("imported_statements");
    expect(comparison.body.result.period_a.total_spending).toBe(475 + 1299 + 35000);
    expect(comparison.body.result.higher_period).toBe("period_a");
    expect(comparison.body.result.difference).toBe(475 + 1299 + 35000);

    // The downloadable copy is the owner's original and remains a valid PDF.
    const file = await request(app)
      .get(`/v1/statements/${detail.id}/file`)
      .set("Authorization", bearer(user.accessToken));
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toContain("application/pdf");
    expect(file.headers["content-disposition"]).toContain("hdfc-current.pdf");
    expect(file.body.subarray(0, 5).toString()).toBe("%PDF-");

    // Only the encrypted envelope and encrypted account number are at rest.
    const stored = await StatementImport.findByPk(detail.id);
    expect(stored.accountNumberEncrypted).toBeTruthy();
    expect(stored.accountNumberEncrypted).not.toContain("50100123456789");
    const account = await FinancialAccount.findOne({
      where: { userId: user.user.id },
    });
    expect(account.accountNumberEncrypted).not.toContain("50100123456789");
    const storedFile = await access(
      join(
        config.statement.storageDir,
        statementStorageKey(user.user.id, detail.id),
      ),
    ).then(
      () => true,
      () => false,
    );
    expect(storedFile).toBe(true);
    expect(config.statement.storageDir).toBeTruthy();

    const deleted = await request(app)
      .delete(`/v1/statements/${detail.id}`)
      .set("Authorization", bearer(user.accessToken));
    expect(deleted.status).toBe(204);
    expect(await StatementImport.findByPk(detail.id)).toBeNull();
    expect(await FinancialTransaction.count({ where: { userId: user.user.id } })).toBe(
      0,
    );
    expect(
      await FinancialAccount.count({ where: { userId: user.user.id } }),
    ).toBe(0);

    const expiredFile = await request(app)
      .get(`/v1/statements/${detail.id}/file`)
      .set("Authorization", bearer(user.accessToken));
    expect(expiredFile.status).toBe(404);

    const afterDelete = await executeTool(
      user,
      conversationId,
      "get_financial_overview",
    );
    expect(afterDelete.body.result.data_source).toBe("synthetic_demo");
    expect(afterDelete.body.result.synthetic).toBe(true);
  }, 120_000);
});

describe("password-protected statements", () => {
  it("stores no password, rejects a wrong one, and processes the correct one", async () => {
    const user = await registerTestUser(app);
    const encrypted = await fixtureBuffer("statement-encrypted.pdf");

    const uploaded = await uploadStatement(user, {
      buffer: encrypted,
      filename: "protected.pdf",
    });
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.statement.status).toBe("password_required");
    expect(uploaded.body.statement.transactions).toEqual([]);
    expect(uploaded.body.statement.transactionCount).toBe(0);

    const wrong = await request(app)
      .post(`/v1/statements/${uploaded.body.statement.id}/password`)
      .set("Authorization", bearer(user.accessToken))
      .send({ password: "not-the-password" });
    expect(wrong.status).toBe(422);
    expect(wrong.body.error.code).toBe("STATEMENT_PASSWORD_INVALID");

    const stillLocked = await request(app)
      .get(`/v1/statements/${uploaded.body.statement.id}`)
      .set("Authorization", bearer(user.accessToken));
    expect(stillLocked.body.statement.status).toBe("password_required");

    const correct = await request(app)
      .post(`/v1/statements/${uploaded.body.statement.id}/password`)
      .set("Authorization", bearer(user.accessToken))
      .send({ password: ENCRYPTED_FIXTURE_PASSWORD });
    expect(correct.status).toBe(200);
    expect(statementDetailSchema.safeParse(correct.body.statement).success).toBe(
      true,
    );
    expect(correct.body.statement.status).toBe("needs_review");
    expect(correct.body.statement.transactionCount).toBe(7);
    expect(correct.body.statement.reconciliation.status).toBe("balanced");

    const stored = await StatementImport.findByPk(uploaded.body.statement.id);
    const serialized = JSON.stringify(stored.get({ plain: true }));
    expect(serialized).not.toContain(ENCRYPTED_FIXTURE_PASSWORD);
    expect(serialized.toLowerCase()).not.toContain("password");

    const confirmed = await confirmAndFetch(
      user,
      uploaded.body.statement.id,
    );
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.statement.importedCount).toBe(7);
  }, 120_000);

  it("refuses to submit a password for a statement already processed", async () => {
    const user = await registerTestUser(app);
    const statement = await buildStatementPdf();
    const uploaded = await uploadStatement(user, { buffer: statement.buffer });
    expect(uploaded.body.statement.status).toBe("needs_review");

    const response = await request(app)
      .post(`/v1/statements/${uploaded.body.statement.id}/password`)
      .set("Authorization", bearer(user.accessToken))
      .send({ password: "anything" });
    expect(response.status).toBe(200);
    expect(response.body.statement.status).toBe("needs_review");
  });
});

describe("duplicate detection", () => {
  it("rejects the same file, skips already-imported rows, and allows retry after deletion", async () => {
    const user = await registerTestUser(app);
    const conversationId = await createConversation(user);
    const digital = await fixtureBuffer("statement-digital.pdf");
    const overlap = await fixtureBuffer("statement-overlap.pdf");

    const first = await uploadStatement(user, {
      buffer: digital,
      filename: "january.pdf",
    });
    expect(first.status).toBe(201);
    const firstId = first.body.statement.id;
    expect((await confirmAndFetch(user, firstId)).status).toBe(200);

    const duplicateFile = await uploadStatement(user, {
      buffer: digital,
      filename: "january-again.pdf",
    });
    expect(duplicateFile.status).toBe(409);
    expect(duplicateFile.body.error.code).toBe("STATEMENT_DUPLICATE");
    expect(duplicateFile.body.error.details.statementImportId).toBe(firstId);

    const overlapping = await uploadStatement(user, {
      buffer: overlap,
      filename: "january-copy.pdf",
    });
    expect(overlapping.status).toBe(201);
    expect(overlapping.body.statement.duplicateCount).toBe(7);
    expect(
      overlapping.body.statement.transactions.every((row) => row.isDuplicate),
    ).toBe(true);

    const importedOverlap = await confirmAndFetch(
      user,
      overlapping.body.statement.id,
    );
    expect(importedOverlap.status).toBe(200);
    expect(importedOverlap.body.statement.importedCount).toBe(0);
    expect(importedOverlap.body.duplicatesSkipped).toBe(7);
    expect(importedOverlap.body.statement.duplicateCount).toBe(7);
    expect(
      importedOverlap.body.statement.transactions.every(
        (row) => row.status === "excluded",
      ),
    ).toBe(true);

    const overview = await executeTool(
      user,
      conversationId,
      "get_financial_overview",
    );
    expect(overview.body.result.imported_transaction_count).toBe(7);

    const deleted = await request(app)
      .delete(`/v1/statements/${firstId}`)
      .set("Authorization", bearer(user.accessToken));
    expect(deleted.status).toBe(204);

    const retried = await uploadStatement(user, {
      buffer: digital,
      filename: "january-retry.pdf",
    });
    expect(retried.status).toBe(201);
    expect(retried.body.statement.status).toBe("needs_review");
  }, 120_000);
});

describe("upload validation and ownership isolation", () => {
  it("rejects missing auth, unsupported types, corrupt PDFs and invalid ids", async () => {
    const user = await registerTestUser(app);
    const digital = await fixtureBuffer("statement-digital.pdf");

    const unauthenticated = await request(app)
      .post("/v1/statements")
      .attach("file", digital, {
        filename: "statement.pdf",
        contentType: "application/pdf",
      });
    expect(unauthenticated.status).toBe(401);

    const textFile = await uploadStatement(user, {
      buffer: Buffer.from("not a pdf at all"),
      filename: "notes.txt",
      mime: "text/plain",
    });
    expect(textFile.status).toBe(415);
    expect(textFile.body.error.code).toBe("STATEMENT_UNSUPPORTED_TYPE");

    const fakePdf = await uploadStatement(user, {
      buffer: Buffer.from("This is not a PDF but claims to be one."),
      filename: "fake.pdf",
    });
    expect(fakePdf.status).toBe(422);
    expect(fakePdf.body.error.code).toBe("INVALID_PDF");

    const truncated = await uploadStatement(user, {
      buffer: Buffer.concat([
        Buffer.from("%PDF-1.7\n"),
        Buffer.alloc(200, 0x20),
      ]),
      filename: "truncated.pdf",
    });
    expect(truncated.status).toBe(422);
    expect(truncated.body.error.code).toBe("INVALID_PDF");

    const invalidId = await request(app)
      .get("/v1/statements/not-a-uuid")
      .set("Authorization", bearer(user.accessToken));
    expect(invalidId.status).toBe(422);
    expect(invalidId.body.error.code).toBe("VALIDATION_ERROR");

    const oversized = await uploadStatement(user, {
      buffer: Buffer.concat([
        Buffer.from("%PDF-1.7\n"),
        Buffer.alloc(16 * 1024 * 1024, 0x20),
      ]),
      filename: "huge.pdf",
    });
    expect(oversized.status).toBe(413);
    expect(oversized.body.error.code).toBe("STATEMENT_FILE_TOO_LARGE");
  }, 60_000);

  it("never exposes another user's statement, file, review or deletion", async () => {
    const owner = await registerTestUser(app);
    const intruder = await otherUser();
    const statement = await buildStatementPdf();
    const uploaded = await uploadStatement(owner, {
      buffer: statement.buffer,
      filename: "private.pdf",
    });
    const statementId = uploaded.body.statement.id;
    const transactionId = uploaded.body.statement.transactions[0].id;

    const list = await request(app)
      .get("/v1/statements")
      .set("Authorization", bearer(intruder.accessToken));
    expect(list.status).toBe(200);
    expect(list.body.statements).toEqual([]);

    for (const response of [
      await request(app)
        .get(`/v1/statements/${statementId}`)
        .set("Authorization", bearer(intruder.accessToken)),
      await request(app)
        .get(`/v1/statements/${statementId}/file`)
        .set("Authorization", bearer(intruder.accessToken)),
      await request(app)
        .patch(`/v1/statements/${statementId}/transactions/${transactionId}`)
        .set("Authorization", bearer(intruder.accessToken))
        .send({ description: "hijacked" }),
      await request(app)
        .post(`/v1/statements/${statementId}/confirm`)
        .set("Authorization", bearer(intruder.accessToken))
        .send({}),
      await request(app)
        .delete(`/v1/statements/${statementId}`)
        .set("Authorization", bearer(intruder.accessToken)),
    ]) {
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("STATEMENT_NOT_FOUND");
    }

    const ownerDetail = await request(app)
      .get(`/v1/statements/${statementId}`)
      .set("Authorization", bearer(owner.accessToken));
    expect(ownerDetail.status).toBe(200);
    expect(ownerDetail.body.statement.status).toBe("needs_review");
    expect(
      ownerDetail.body.statement.transactions.find(
        (row) => row.id === transactionId,
      ).description,
    ).not.toBe("hijacked");
  }, 60_000);
});

describe("OCR fallback", () => {
  it("extracts a scanned image-only statement through OCR", async () => {
    const user = await registerTestUser(app);
    const scanned = await fixtureBuffer("statement-scanned.pdf");

    const uploaded = await uploadStatement(user, {
      buffer: scanned,
      filename: "scanned.pdf",
    });

    expect(uploaded.status).toBe(201);
    expect(uploaded.body.statement.status).toBe("needs_review");
    expect(uploaded.body.statement.extractionMethod).toBe("ocr");
    expect(uploaded.body.statement.transactionCount).toBe(7);
    expect(uploaded.body.statement.reconciliation.status).toBe("balanced");
    expect(
      uploaded.body.statement.transactions.every(
        (row) => row.extractionMethod === "ocr",
      ),
    ).toBe(true);
  }, 180_000);
});

describe("retention and account deletion", () => {
  it("purges the encrypted source file after the retention window", async () => {
    const user = await registerTestUser(app);
    const statement = await buildStatementPdf();
    const uploaded = await uploadStatement(user, {
      buffer: statement.buffer,
    });
    const statementId = uploaded.body.statement.id;
    await confirmAndFetch(user, statementId);

    const old = new Date(Date.now() - 400 * 86_400_000);
    await StatementImport.update(
      { processedAt: old },
      { where: { id: statementId } },
    );

    const purged = await purgeExpiredStatementFiles();
    expect(purged).toBeGreaterThanOrEqual(1);

    const detail = await request(app)
      .get(`/v1/statements/${statementId}`)
      .set("Authorization", bearer(user.accessToken));
    expect(detail.status).toBe(200);
    expect(detail.body.statement.fileRetained).toBe(false);

    const file = await request(app)
      .get(`/v1/statements/${statementId}/file`)
      .set("Authorization", bearer(user.accessToken));
    expect(file.status).toBe(410);
    expect(file.body.error.code).toBe("STATEMENT_FILE_EXPIRED");
  }, 60_000);

  it("removes encrypted files when an account is deleted", async () => {
    const user = await registerTestUser(app);
    const statement = await buildStatementPdf();
    const uploaded = await uploadStatement(user, {
      buffer: statement.buffer,
    });
    const statementId = uploaded.body.statement.id;
    await confirmAndFetch(user, statementId);

    const storagePath = join(
      config.statement.storageDir,
      statementStorageKey(user.user.id, statementId),
    );
    await expect(access(storagePath)).resolves.toBeUndefined();

    const deleted = await request(app)
      .delete("/v1/users/me")
      .set("Authorization", bearer(user.accessToken))
      .send({ password: TEST_PASSWORD });
    expect(deleted.status).toBe(204);

    await expect(access(storagePath)).rejects.toThrow();
    expect(await User.findByPk(user.user.id)).toBeNull();
  }, 60_000);
});

describe("monthly fixture helper", () => {
  it("keeps generated rows inside the previous calendar month", async () => {
    const month = previousMonth(new Date("2026-12-05T00:00:00Z"));
    const statement = await buildStatementPdf({ month });
    expect(statement.startDate.startsWith("2026-11")).toBe(true);
    expect(statement.endDate.startsWith("2026-11")).toBe(true);
    expect(statement.closingBalance).toBe(
      statement.rows.reduce(
        (balance, row) =>
          row.direction === "credit" ? balance + row.amount : balance - row.amount,
        statement.openingBalance,
      ),
    );
  });
});
