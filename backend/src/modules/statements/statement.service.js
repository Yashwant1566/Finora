import { randomUUID } from "node:crypto";
import { Op, UniqueConstraintError } from "sequelize";
import { config } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { sequelize } from "../../db/sequelize.js";
import {
  FinancialAccount,
  StatementImport,
  Transaction as FinancialTransaction,
  TransactionCategory,
} from "../../db/models/index.js";
import { ApiError } from "../../middleware/error.js";
import { listUserCategories } from "./category.service.js";
import {
  financialRoleForCategory,
  merchantFieldsForTransaction,
  recordCategoryCorrection,
} from "../intelligence/classification.service.js";
import { invalidateFinancialSnapshots } from "../financial/financial-memory.service.js";
import {
  enrichImportedTransactions,
  loadAllIntelligenceTransactions,
} from "../financial/transaction-intelligence.service.js";
import {
  findExistingDedupeOccurrences,
  markDuplicates,
} from "./duplicate.service.js";
import {
  accountFingerprint,
  sha256Hex,
  transactionDedupeKey,
} from "./encryption.js";
import {
  PdfPasswordRequiredError,
  detectPdfEncryption,
  verifyPdfPassword,
} from "./extraction/pdf.service.js";
import { processStatementImport, StatementPasswordInvalidError } from "./statement.processor.js";
import { toStatementDto, toTransactionDto } from "./statement.presenter.js";
import {
  deleteEncryptedStatement,
  readDecryptedStatement,
  saveEncryptedStatement,
} from "./storage.js";

const PDF_MAGIC = Buffer.from("%PDF-", "utf8");

function sanitizeFileName(name) {
  const base = String(name ?? "statement.pdf")
    .split(/[\\/]/)
    .pop()
    .replace(/[^\w.\- ()]/g, "_")
    .slice(0, 200);
  return base.toLowerCase().endsWith(".pdf") ? base : `${base}.pdf`;
}

export function validatePdfSignature(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 64) {
    throw new ApiError(422, "INVALID_PDF", "The uploaded file is not a valid PDF.");
  }
  const headerIndex = buffer.subarray(0, 1024).indexOf(PDF_MAGIC);
  if (headerIndex < 0) {
    throw new ApiError(422, "INVALID_PDF", "The uploaded file is not a valid PDF.");
  }
  const tail = buffer.subarray(Math.max(0, buffer.length - 2048)).toString("latin1");
  if (!tail.includes("%%EOF")) {
    throw new ApiError(
      422,
      "INVALID_PDF",
      "The PDF is incomplete or damaged.",
    );
  }
}

async function statementWithTransactions(userId, statementId, { transaction } = {}) {
  const statement = await StatementImport.findOne({
    where: { id: statementId, userId, status: { [Op.ne]: "deleted" } },
    transaction,
  });
  if (!statement) {
    throw new ApiError(404, "STATEMENT_NOT_FOUND", "Statement import not found.");
  }
  const transactions = await FinancialTransaction.findAll({
    where: { statementImportId: statement.id, userId },
    include: [
      {
        model: TransactionCategory,
        as: "category",
        required: false,
      },
    ],
    order: [
      ["rowIndex", "ASC"],
      ["createdAt", "ASC"],
    ],
    transaction,
  });
  return { statement, transactions };
}

export async function listStatements(userId, { limit = 50, status } = {}) {
  const statements = await StatementImport.findAll({
    where: {
      userId,
      ...(status ? { status } : {}),
    },
    order: [["createdAt", "DESC"]],
    limit,
  });
  return statements.map((statement) => toStatementDto(statement));
}

export async function getStatementDetail(userId, statementId) {
  const { statement, transactions } = await statementWithTransactions(
    userId,
    statementId,
  );
  const categories = await listUserCategories(userId);
  return {
    ...toStatementDto(statement, { transactions }),
    categories,
  };
}

async function processCreatedStatement(statement, password) {
  try {
    await processStatementImport({
      importId: statement.id,
      userId: statement.userId,
      password,
    });
  } catch (error) {
    if (error instanceof StatementPasswordInvalidError) {
      throw new ApiError(
        422,
        "STATEMENT_PASSWORD_INVALID",
        "The statement password is incorrect.",
      );
    }
    throw error;
  }
}

export async function createStatementImport({ userId, file, password }) {
  if (!file?.buffer) {
    throw new ApiError(422, "STATEMENT_FILE_REQUIRED", "A PDF file is required.");
  }
  if (file.buffer.length > config.statement.maxFileBytes) {
    throw new ApiError(
      413,
      "STATEMENT_FILE_TOO_LARGE",
      `Statements must be ${config.statement.maxFileMb} MB or smaller.`,
    );
  }
  if (password !== undefined && password !== null && String(password).length > 256) {
    throw new ApiError(
      422,
      "VALIDATION_ERROR",
      "The PDF password must be 256 characters or fewer.",
    );
  }

  validatePdfSignature(file.buffer);
  const fileSha256 = sha256Hex(file.buffer);

  const duplicate = await StatementImport.findOne({
    where: {
      userId,
      fileSha256,
      status: { [Op.notIn]: ["failed", "deleted"] },
    },
  });
  if (duplicate) {
    throw new ApiError(
      409,
      "STATEMENT_DUPLICATE",
      "This statement has already been uploaded.",
      { statementImportId: duplicate.id, status: duplicate.status },
    );
  }

  let encryption;
  try {
    encryption = await detectPdfEncryption(file.buffer);
  } catch (error) {
    throw new ApiError(
      422,
      "INVALID_PDF",
      error?.message ?? "The PDF could not be read.",
    );
  }

  if (encryption.encrypted && password) {
    try {
      await verifyPdfPassword(file.buffer, password);
    } catch (error) {
      if (
        error instanceof PdfPasswordRequiredError &&
        error.code === "PASSWORD_INVALID"
      ) {
        throw new ApiError(
          422,
          "STATEMENT_PASSWORD_INVALID",
          "The statement password is incorrect.",
        );
      }
      throw new ApiError(
        422,
        "INVALID_PDF",
        "The password-protected PDF could not be read.",
      );
    }
  }

  const statementImport = await StatementImport.create({
    id: randomUUID(),
    userId,
    originalFileName: sanitizeFileName(file.originalname),
    mimeType: "application/pdf",
    fileSha256,
    fileSizeBytes: file.size ?? file.buffer.length,
    storageKey: null,
    status:
      encryption.encrypted && !password ? "password_required" : "processing",
    currency: "INR",
    extractedMetadata: {
      uploaded_page_count: encryption.pageCount,
      encrypted: encryption.encrypted,
    },
  }).catch((error) => {
    // The pre-check above is not atomic; the partial unique index is the
    // authority when two uploads race.
    if (error instanceof UniqueConstraintError) {
      throw new ApiError(
        409,
        "STATEMENT_DUPLICATE",
        "This statement has already been uploaded.",
      );
    }
    throw error;
  });

  try {
    const stored = await saveEncryptedStatement({
      userId,
      importId: statementImport.id,
      buffer: file.buffer,
    });
    statementImport.storageKey = stored.storageKey;
    await statementImport.save();
  } catch (error) {
    await StatementImport.destroy({ where: { id: statementImport.id } }).catch(
      () => {},
    );
    logger.error(
      { userId, err: { name: error?.name } },
      "Statement file could not be stored",
    );
    throw new ApiError(
      500,
      "STATEMENT_STORAGE_FAILED",
      "The statement could not be stored securely.",
    );
  }

  if (statementImport.status === "password_required") {
    return getStatementDetail(userId, statementImport.id);
  }

  if (config.statement.processingMode === "inline" || (encryption.encrypted && password)) {
    await processCreatedStatement(statementImport, password);
  } else {
    const { scheduleStatementProcessing } = await import("./statement.queue.js");
    await scheduleStatementProcessing({
      importId: statementImport.id,
      userId,
    });
  }

  return getStatementDetail(userId, statementImport.id);
}

export async function submitStatementPassword({ userId, statementId, password }) {
  const statement = await StatementImport.findOne({
    where: { id: statementId, userId, status: { [Op.ne]: "deleted" } },
  });
  if (!statement) {
    throw new ApiError(404, "STATEMENT_NOT_FOUND", "Statement import not found.");
  }
  if (statement.status === "needs_review" || statement.status === "imported") {
    return getStatementDetail(userId, statementId);
  }
  if (statement.status !== "password_required") {
    throw new ApiError(
      409,
      "STATEMENT_NOT_AWAITING_PASSWORD",
      "This statement is not waiting for a password.",
    );
  }

  try {
    await processStatementImport({
      importId: statement.id,
      userId,
      password,
    });
  } catch (error) {
    if (error instanceof StatementPasswordInvalidError) {
      throw new ApiError(
        422,
        "STATEMENT_PASSWORD_INVALID",
        "The statement password is incorrect.",
      );
    }
    throw error;
  }
  return getStatementDetail(userId, statementId);
}

export async function updateStatementTransaction({
  userId,
  statementId,
  transactionId,
  input,
}) {
  const statement = await StatementImport.findOne({
    where: { id: statementId, userId, status: { [Op.ne]: "deleted" } },
  });
  if (!statement) {
    throw new ApiError(404, "STATEMENT_NOT_FOUND", "Statement import not found.");
  }
  if (statement.status !== "needs_review") {
    throw new ApiError(
      409,
      "STATEMENT_NOT_EDITABLE",
      "Only statements awaiting review can be edited.",
    );
  }

  const row = await FinancialTransaction.findOne({
    where: {
      id: transactionId,
      statementImportId: statement.id,
      userId,
      status: "staged",
    },
  });
  if (!row) {
    throw new ApiError(
      404,
      "STATEMENT_TRANSACTION_NOT_FOUND",
      "The extracted transaction was not found.",
    );
  }

  const substantiveChange =
    input.transaction_date !== undefined ||
    input.description !== undefined ||
    input.amount !== undefined ||
    input.direction !== undefined;

  if (input.transaction_date !== undefined) {
    row.transactionDate = input.transaction_date;
  }
  if (input.description !== undefined) {
    row.description = input.description.trim().slice(0, 500);
    row.normalizedDescription = row.description.toLowerCase().replace(/\s+/g, " ");
  }
  if (input.amount !== undefined) {
    row.amount = input.amount;
  }
  if (input.direction !== undefined) {
    row.direction = input.direction;
  }
  if (input.included !== undefined) {
    row.included = input.included;
  }

  let correctedCategory = null;
  if (input.category_id !== undefined) {
    if (input.category_id === null) {
      row.categoryId = null;
    } else {
      const category = await TransactionCategory.findOne({
        where: { id: input.category_id, userId },
      });
      if (!category) {
        throw new ApiError(
          422,
          "CATEGORY_NOT_FOUND",
          "The selected category was not found.",
        );
      }
      row.categoryId = category.id;
      correctedCategory = category;
    }
    const merchant = merchantFieldsForTransaction(row);
    row.merchantName = row.merchantName ?? merchant.merchantName;
    row.merchantKey = row.merchantKey ?? merchant.merchantKey;
    row.classificationSource = "manual";
    row.classificationConfidence = 1;
    row.isTransfer = correctedCategory?.slug === "transfers";
    row.isRefund = correctedCategory?.slug === "refunds";
    row.financialRole = financialRoleForCategory(
      correctedCategory?.slug ?? "other",
      row.direction,
      { isTransfer: row.isTransfer, isRefund: row.isRefund },
    );
    row.editedByUser = true;
    if (!row.validationFlags?.includes("user_corrected")) {
      row.validationFlags = [...(row.validationFlags ?? []), "user_corrected"];
    }
  }

  if (substantiveChange) {
    row.signedAmount =
      row.direction === "credit" ? Number(row.amount) : -Number(row.amount);
    row.dedupeKey = transactionDedupeKey({
      accountFingerprint: statement.accountFingerprint,
      transactionDate: row.transactionDate,
      direction: row.direction,
      amount: row.amount,
      description: row.description,
    });
    row.dedupeOccurrence = 1;
    row.confidence = 0.99;
    row.editedByUser = true;
    row.validationFlags = ["user_corrected"];
  }

  const existing = await findExistingDedupeOccurrences({
    userId,
    dedupeKeys: [row.dedupeKey],
  });
  const duplicates = markDuplicates([row], existing);
  if (duplicates === 0) {
    row.isDuplicate = false;
    row.validationFlags = row.validationFlags.filter(
      (flag) => flag !== "duplicate",
    );
    if (!substantiveChange) row.included = input.included ?? row.included;
  }

  await row.save();

  if (correctedCategory) {
    await recordCategoryCorrection({
      userId,
      merchantKey: row.merchantKey,
      category: correctedCategory,
    });
    await invalidateFinancialSnapshots(userId);
  }

  const allRows = await FinancialTransaction.findAll({
    where: { statementImportId: statement.id, userId },
    attributes: ["validationFlags", "isDuplicate"],
  });
  statement.flaggedCount = allRows.filter(
    (item) =>
      item.isDuplicate ||
      (Array.isArray(item.validationFlags) && item.validationFlags.length > 0),
  ).length;
  statement.duplicateCount = allRows.filter((item) => item.isDuplicate).length;
  await statement.save();

  const saved = await FinancialTransaction.findByPk(row.id, {
    include: [{ model: TransactionCategory, as: "category", required: false }],
  });
  return toTransactionDto(saved);
}

export async function confirmStatementImport({ userId, statementId }) {
  let alreadyImported = false;
  let duplicatesSkipped = 0;

  try {
    await sequelize.transaction(async (transaction) => {
      const statement = await StatementImport.findOne({
        where: { id: statementId, userId },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!statement) {
        throw new ApiError(
          404,
          "STATEMENT_NOT_FOUND",
          "Statement import not found.",
        );
      }
      if (statement.status === "imported") {
        alreadyImported = true;
        return;
      }
      if (statement.status !== "needs_review") {
        throw new ApiError(
          409,
          "STATEMENT_NOT_REVIEWABLE",
          "This statement is not ready to import.",
        );
      }

      const rows = await FinancialTransaction.findAll({
        where: { statementImportId: statement.id, userId, status: "staged" },
        order: [["rowIndex", "ASC"]],
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (rows.length === 0) {
        throw new ApiError(
          422,
          "NO_TRANSACTIONS_SELECTED",
          "There are no extracted transactions to import.",
        );
      }

      const fingerprint =
        statement.accountFingerprint ??
        accountFingerprint({
          institutionName: statement.institutionName,
          maskedNumber: statement.accountNumberMasked,
        });

      const [account] = await FinancialAccount.findOrCreate({
        where: { userId, accountFingerprint: fingerprint },
        defaults: {
          id: randomUUID(),
          userId,
          name: `${statement.institutionName ?? "Imported bank account"}${
            statement.accountNumberMasked
              ? ` •••• ${statement.accountNumberMasked.slice(-4)}`
              : ""
          }`,
          institutionName: statement.institutionName,
          accountType: "bank",
          accountNumberMasked: statement.accountNumberMasked,
          accountNumberEncrypted: statement.accountNumberEncrypted,
          accountFingerprint: fingerprint,
          currency: statement.currency ?? "INR",
          source: "statement_import",
          metadata: { first_statement_import_id: statement.id },
        },
        transaction,
      });

      if (!statement.accountNumberEncrypted && statement.accountNumberMasked) {
        // Only a masked number exists; keep the account for grouping.
        account.accountNumberMasked = statement.accountNumberMasked;
      }
      account.institutionName =
        account.institutionName ?? statement.institutionName;
      await account.save({ transaction });

      const selectedRows = new Set(rows.filter((row) => row.included));
      const candidateRows = rows.filter(
        (row) => row.included || row.isDuplicate,
      );
      if (candidateRows.length === 0) {
        throw new ApiError(
          422,
          "NO_TRANSACTIONS_SELECTED",
          "Select at least one transaction to import.",
        );
      }

      const existing = await findExistingDedupeOccurrences({
        userId,
        dedupeKeys: candidateRows.map((row) => row.dedupeKey),
        transaction,
      });

      let importedCount = 0;
      for (const row of rows) {
        const duplicate =
          (selectedRows.has(row) || row.isDuplicate) &&
          existing.get(row.dedupeKey)?.has(row.dedupeOccurrence);

        if (duplicate) {
          row.isDuplicate = true;
          row.included = false;
          if (!row.validationFlags?.includes("duplicate")) {
            row.validationFlags = [...(row.validationFlags ?? []), "duplicate"];
          }
          row.status = "excluded";
          duplicatesSkipped += 1;
        } else if (row.included) {
          row.status = "imported";
          row.financialAccountId = account.id;
          importedCount += 1;
        } else {
          row.status = "excluded";
        }
        await row.save({ transaction });
      }

      statement.status = "imported";
      statement.financialAccountId = account.id;
      statement.accountFingerprint = fingerprint;
      statement.importedAt = new Date();
      statement.processedAt = statement.processedAt ?? new Date();
      statement.importedCount = importedCount;
      statement.duplicateCount = rows.filter((row) => row.isDuplicate).length;
      statement.flaggedCount = rows.filter(
        (row) =>
          row.isDuplicate ||
          (Array.isArray(row.validationFlags) && row.validationFlags.length > 0),
      ).length;
      await statement.save({ transaction });
    });
  } catch (error) {
    if (error instanceof UniqueConstraintError) {
      throw new ApiError(
        409,
        "STATEMENT_IMPORT_CONFLICT",
        "Some transactions were imported concurrently. Refresh and review the statement again.",
      );
    }
    throw error;
  }

  if (alreadyImported) {
    return {
      statement: await getStatementDetail(userId, statementId),
      alreadyImported: true,
    };
  }

  try {
    await enrichImportedTransactions(userId);
    await loadAllIntelligenceTransactions(userId);
    await invalidateFinancialSnapshots(userId);
  } catch (error) {
    logger.warn(
      {
        userId,
        statementId,
        err: { name: error?.name, message: error?.message },
      },
      "Post-import intelligence derivation will be completed lazily",
    );
  }

  return {
    statement: await getStatementDetail(userId, statementId),
    alreadyImported: false,
    duplicatesSkipped,
  };
}

export async function deleteStatementImport({ userId, statementId }) {
  const statement = await StatementImport.findOne({
    where: { id: statementId, userId, status: { [Op.ne]: "deleted" } },
  });
  if (!statement) {
    throw new ApiError(404, "STATEMENT_NOT_FOUND", "Statement import not found.");
  }

  const storageKey = statement.storageKey;
  const accountId = statement.financialAccountId;

  await sequelize.transaction(async (transaction) => {
    await statement.destroy({ transaction });
  });

  await deleteEncryptedStatement(storageKey);
  await invalidateFinancialSnapshots(userId);

  if (accountId) {
    const remainingImports = await StatementImport.count({
      where: { financialAccountId: accountId },
    });
    const remainingTransactions = await FinancialTransaction.count({
      where: { financialAccountId: accountId, status: "imported" },
    });
    if (remainingImports === 0 && remainingTransactions === 0) {
      await FinancialAccount.destroy({
        where: { id: accountId, userId },
      });
    }
  }
}

export async function readStatementFile({ userId, statementId }) {
  const statement = await StatementImport.findOne({
    where: { id: statementId, userId, status: { [Op.ne]: "deleted" } },
  });
  if (!statement) {
    throw new ApiError(404, "STATEMENT_NOT_FOUND", "Statement import not found.");
  }
  if (!statement.storageKey || statement.fileDeletedAt) {
    throw new ApiError(
      410,
      "STATEMENT_FILE_EXPIRED",
      "The original statement file is no longer retained.",
    );
  }
  try {
    const buffer = await readDecryptedStatement(statement.storageKey);
    return { buffer, fileName: statement.originalFileName };
  } catch (error) {
    logger.error(
      {
        statementId,
        userId,
        err: { name: error?.name, message: error?.message, stack: error?.stack },
      },
      "Statement file could not be decrypted",
    );
    throw new ApiError(
      500,
      "STATEMENT_FILE_UNAVAILABLE",
      "The statement file could not be read.",
    );
  }
}

export async function purgeExpiredStatementFiles({ now = new Date() } = {}) {
  const cutoff = new Date(
    now.getTime() - config.statement.fileRetentionDays * 86_400_000,
  );
  const expired = await StatementImport.findAll({
    where: {
      storageKey: { [Op.ne]: null },
      fileDeletedAt: null,
      [Op.or]: [
        { processedAt: { [Op.lt]: cutoff } },
        { processedAt: null, createdAt: { [Op.lt]: cutoff } },
      ],
    },
    limit: 500,
  });

  let purged = 0;
  for (const statement of expired) {
    try {
      await deleteEncryptedStatement(statement.storageKey);
      statement.storageKey = null;
      statement.fileDeletedAt = new Date();
      await statement.save();
      purged += 1;
    } catch (error) {
      logger.warn(
        { statementId: statement.id, err: { name: error?.name } },
        "Expired statement file could not be purged",
      );
    }
  }
  return purged;
}

export async function deleteStatementFilesForUser(userId) {
  const statements = await StatementImport.findAll({
    where: { userId, storageKey: { [Op.ne]: null } },
    attributes: ["id", "storageKey"],
  });
  for (const statement of statements) {
    await deleteEncryptedStatement(statement.storageKey);
  }
  const { deleteAllUserStatements } = await import("./storage.js");
  await deleteAllUserStatements(userId);
  return statements.length;
}
