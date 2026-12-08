import { randomUUID } from "node:crypto";
import { logger } from "../../config/logger.js";
import { config } from "../../config/env.js";
import { sequelize } from "../../db/sequelize.js";
import {
  StatementImport,
  Transaction as FinancialTransaction,
} from "../../db/models/index.js";
import { ensureUserCategories } from "./category.service.js";
import {
  classifyTransaction,
  loadCategorizationFeedback,
} from "../intelligence/classification.service.js";
import {
  applyDedupeKeys,
  findExistingDedupeOccurrences,
  markDuplicates,
} from "./duplicate.service.js";
import {
  accountFingerprint,
  encryptSecret,
  maskAccountNumber,
} from "./encryption.js";
import {
  OcrUnavailableError,
  ocrPdfToText,
} from "./extraction/ocr.service.js";
import {
  InvalidPdfError,
  MAX_PDF_PAGES,
  PdfPasswordRequiredError,
  extractPdfLayout,
} from "./extraction/pdf.service.js";
import { layoutFromOcrText, parseStatementLayout } from "./extraction/parser.js";
import { readDecryptedStatement } from "./storage.js";

export class StatementPasswordInvalidError extends Error {
  constructor() {
    super("The statement password is incorrect.");
    this.name = "StatementPasswordInvalidError";
    this.code = "STATEMENT_PASSWORD_INVALID";
  }
}

function safeFailureMessage(code) {
  switch (code) {
    case "PASSWORD_REQUIRED":
      return "This statement is password protected. Enter the PDF password to continue.";
    case "PASSWORD_INVALID":
      return "The statement password is incorrect.";
    case "OCR_FAILED":
      return "The scanned statement could not be read. Try a clearer PDF or upload a digital statement.";
    case "NO_TRANSACTIONS_FOUND":
      return "No transactions could be extracted from this statement.";
    case "PDF_TOO_MANY_PAGES":
      return `The statement has more than ${MAX_PDF_PAGES} pages.`;
    case "PDF_TIMEOUT":
      return "The statement took too long to process.";
    case "FILE_UNAVAILABLE":
      return "The encrypted statement file is no longer available.";
    default:
      return "The statement could not be processed. Check that it is a supported bank statement PDF.";
  }
}

async function markFailed(importId, userId, code, extractedMetadata = {}) {
  const statementImport = await StatementImport.findOne({
    where: { id: importId, userId },
  });
  if (!statementImport || statementImport.status === "deleted") return statementImport;

  statementImport.status = "failed";
  statementImport.failureCode = code;
  statementImport.failureMessage = safeFailureMessage(code);
  statementImport.processedAt = new Date();
  statementImport.extractedMetadata = {
    ...(statementImport.extractedMetadata ?? {}),
    ...extractedMetadata,
  };
  await statementImport.save();
  return statementImport;
}

async function markPasswordRequired(importId, userId, code) {
  const statementImport = await StatementImport.findOne({
    where: { id: importId, userId },
  });
  if (!statementImport || statementImport.status === "deleted") return statementImport;

  statementImport.status = "password_required";
  statementImport.failureCode = code;
  statementImport.failureMessage = safeFailureMessage(code);
  statementImport.processedAt = new Date();
  await statementImport.save();
  return statementImport;
}

export async function extractStatement({ buffer, password }) {
  const layout = await extractPdfLayout(buffer, { password });
  const digital = parseStatementLayout(layout, {
    extractionMethod: "digital_text",
  });

  if (digital.transactions.length > 0) {
    return {
      parsed: digital,
      pageCount: layout.pageCount,
      usedOcr: false,
    };
  }

  if (!config.statement.ocrEnabled) {
    return { parsed: digital, pageCount: layout.pageCount, usedOcr: false };
  }

  const ocr = await ocrPdfToText(buffer, { password });
  const ocrLayout = layoutFromOcrText(ocr.text, ocr.pageCount);
  const fromOcr = parseStatementLayout(ocrLayout, { extractionMethod: "ocr" });
  const selected =
    fromOcr.transactions.length >= digital.transactions.length ? fromOcr : digital;

  return {
    parsed: selected,
    pageCount: layout.pageCount,
    usedOcr: selected === fromOcr,
  };
}

function transactionRecord({
  userId,
  statementImport,
  row,
  categoryId,
  classification,
  accountKey,
  extractionMethod,
}) {
  const description = String(row.description ?? "Bank transaction").slice(0, 500);
  return {
    id: randomUUID(),
    userId,
    statementImportId: statementImport.id,
    financialAccountId: null,
    categoryId: categoryId ?? null,
    transactionDate: row.transactionDate,
    description,
    normalizedDescription: classification.normalizedDescription,
    direction: row.direction,
    amount: row.amount,
    signedAmount: row.signedAmount,
    balanceAfter: row.balanceAfter,
    currency: statementImport.currency ?? "INR",
    source: "statement_import",
    status: "staged",
    included: row.included !== false,
    confidence:
      extractionMethod === "ocr"
        ? Math.min(Number(row.confidence ?? 0.5), 0.9)
        : Number(row.confidence ?? 0.5),
    validationFlags: row.flags ?? [],
    isDuplicate: Boolean(row.isDuplicate),
    dedupeKey: row.dedupeKey,
    dedupeOccurrence: row.dedupeOccurrence,
    rowIndex: row.rowIndex,
    extractionMethod,
    merchantName: classification.merchantName,
    merchantKey: classification.merchantKey,
    classificationSource: classification.classificationSource,
    classificationConfidence: classification.classificationConfidence,
    financialRole: classification.financialRole,
    isTransfer: classification.isTransfer,
    isRefund: classification.isRefund,
    editedByUser: false,
    metadata: {
      parser_flags: row.flags ?? [],
      classification: {
        reason: classification.classificationReason,
        recurring_hint: classification.recurringHint,
        known_merchant: classification.knownMerchant,
      },
    },
  };
}

async function persistExtraction({
  statementImport,
  parsed,
  extractionMethod,
  pageCount,
  usedOcr,
}) {
  const accountKey = accountFingerprint({
    institutionName: parsed.institutionName,
    accountNumber: parsed.accountNumber,
    maskedNumber: parsed.accountNumberMasked,
  });

  return sequelize.transaction(async (transaction) => {
    const current = await StatementImport.findOne({
      where: { id: statementImport.id, userId: statementImport.userId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!current || current.status === "deleted") return null;
    if (current.status === "imported") return current;

    const categories = await ensureUserCategories(current.userId, { transaction });
    const feedback = await loadCategorizationFeedback(current.userId, {
      transaction,
    });
    const accountNumberIsMasked = /[Xx*•]/.test(parsed.accountNumber ?? "");
    const accountNumberEncrypted =
      parsed.accountNumber && !accountNumberIsMasked
        ? encryptSecret(parsed.accountNumber.replace(/\s+/g, ""))
        : current.accountNumberEncrypted;

    const rows = applyDedupeKeys(
      parsed.transactions.map((row) => ({
        ...row,
        included: true,
        isDuplicate: false,
      })),
      accountKey,
    );

    const existing = await findExistingDedupeOccurrences({
      userId: current.userId,
      dedupeKeys: rows.map((row) => row.dedupeKey),
      transaction,
    });
    const duplicateCount = markDuplicates(rows, existing);

    const records = rows.map((row) => {
      const classification = classifyTransaction({
        description: row.description,
        direction: row.direction,
        feedback,
      });
      return transactionRecord({
        userId: current.userId,
        statementImport: current,
        row,
        categoryId: categories.get(classification.categorySlug)?.id ?? null,
        classification,
        accountKey,
        extractionMethod,
      });
    });

    await FinancialTransaction.destroy({
      where: {
        userId: current.userId,
        statementImportId: current.id,
        status: "staged",
      },
      transaction,
    });

    for (let index = 0; index < records.length; index += 500) {
      await FinancialTransaction.bulkCreate(records.slice(index, index + 500), {
        transaction,
        validate: true,
      });
    }

    const flaggedCount = rows.filter(
      (row) => row.flags.length > 0 || row.isDuplicate,
    ).length;

    current.institutionName = parsed.institutionName;
    current.accountNumberMasked =
      parsed.accountNumberMasked ??
      maskAccountNumber(parsed.accountNumber);
    current.accountNumberEncrypted = accountNumberEncrypted;
    current.accountFingerprint = accountKey;
    current.currency = parsed.currency ?? "INR";
    current.statementStartDate = parsed.statementStartDate;
    current.statementEndDate = parsed.statementEndDate;
    current.openingBalance = parsed.openingBalance;
    current.closingBalance = parsed.closingBalance;
    current.reconciliationStatus = parsed.reconciliation.status;
    current.reconciliationDifference = parsed.reconciliation.difference;
    current.extractionMethod = extractionMethod;
    current.transactionCount = rows.length;
    current.flaggedCount = flaggedCount;
    current.duplicateCount = duplicateCount;
    current.status = "needs_review";
    current.failureCode = null;
    current.failureMessage = null;
    current.processedAt = new Date();
    current.extractedMetadata = {
      parser_version: parsed.parserVersion,
      parser_profile: parsed.profileKey,
      page_count: pageCount,
      ocr_used: usedOcr,
      header_found: parsed.headerFound,
      warnings: parsed.warnings,
      statement_period_ambiguous: Boolean(parsed.statementStartDate === null),
    };
    await current.save({ transaction });
    return current;
  });
}

/**
 * Extracts and stages transactions. This function is independent of the agent
 * and never sends statement content to an LLM.
 */
export async function processStatementImport({ importId, userId, password }) {
  let statementImport = await StatementImport.findOne({
    where: { id: importId, userId },
  });
  if (!statementImport || statementImport.status === "deleted") return null;
  if (statementImport.status === "imported") return statementImport;

  statementImport.status = "processing";
  statementImport.failureCode = null;
  statementImport.failureMessage = null;
  await statementImport.save();

  let buffer;
  try {
    buffer = await readDecryptedStatement(statementImport.storageKey);
  } catch (error) {
    logger.error(
      { importId, userId, err: { name: error?.name } },
      "Encrypted statement file could not be read",
    );
    return markFailed(importId, userId, "FILE_UNAVAILABLE");
  }

  try {
    const { parsed, pageCount, usedOcr } = await extractStatement({
      buffer,
      password,
    });

    if (parsed.transactions.length === 0) {
      return markFailed(importId, userId, "NO_TRANSACTIONS_FOUND", {
        parser_version: parsed.parserVersion,
        page_count: pageCount,
        header_found: parsed.headerFound,
        warnings: parsed.warnings,
      });
    }

    const saved = await persistExtraction({
      statementImport,
      parsed,
      extractionMethod: usedOcr ? "ocr" : "digital_text",
      pageCount,
      usedOcr,
    });

    logger.info(
      {
        importId,
        userId,
        transactionCount: parsed.transactions.length,
        extractionMethod: usedOcr ? "ocr" : "digital_text",
        reconciliationStatus: parsed.reconciliation.status,
      },
      "Statement extraction completed",
    );
    return saved;
  } catch (error) {
    if (error instanceof PdfPasswordRequiredError) {
      const updated = await markPasswordRequired(
        importId,
        userId,
        error.code === "PASSWORD_INVALID" ? "PASSWORD_INVALID" : "PASSWORD_REQUIRED",
      );
      if (password && error.code === "PASSWORD_INVALID") {
        throw new StatementPasswordInvalidError();
      }
      return updated;
    }

    if (error instanceof InvalidPdfError) {
      return markFailed(importId, userId, error.code);
    }
    if (error instanceof OcrUnavailableError) {
      return markFailed(importId, userId, "OCR_FAILED");
    }

    logger.error(
      {
        importId,
        userId,
        err: { name: error?.name, code: error?.code },
      },
      "Statement extraction failed",
    );
    return markFailed(importId, userId, "EXTRACTION_FAILED");
  }
}
