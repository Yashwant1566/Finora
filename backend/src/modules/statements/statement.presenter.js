function numberOrNull(value) {
  if (value === null || value === undefined) return null;
  return Number(value);
}

export function toCategoryDto(category) {
  if (!category) return null;
  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    color: category.color ?? null,
    icon: category.icon ?? null,
  };
}

export function toTransactionDto(transaction) {
  return {
    id: transaction.id,
    statementImportId: transaction.statementImportId,
    transactionDate: transaction.transactionDate,
    description: transaction.description,
    direction: transaction.direction,
    amount: numberOrNull(transaction.amount),
    signedAmount: numberOrNull(transaction.signedAmount),
    balanceAfter: numberOrNull(transaction.balanceAfter),
    currency: transaction.currency,
    status: transaction.status,
    included: transaction.included,
    confidence: numberOrNull(transaction.confidence),
    flags: Array.isArray(transaction.validationFlags)
      ? transaction.validationFlags
      : [],
    isDuplicate: transaction.isDuplicate,
    editedByUser: transaction.editedByUser,
    category: toCategoryDto(transaction.category),
    extractionMethod: transaction.extractionMethod,
  };
}

export function toStatementDto(statement, { transactions = null, alreadyImported = false } = {}) {
  const dto = {
    id: statement.id,
    fileName: statement.originalFileName,
    mimeType: statement.mimeType,
    fileSizeBytes: Number(statement.fileSizeBytes),
    fileRetained: Boolean(statement.storageKey && !statement.fileDeletedAt),
    status: statement.status,
    account: {
      id: statement.financialAccountId ?? null,
      institutionName: statement.institutionName ?? null,
      maskedNumber: statement.accountNumberMasked ?? null,
      currency: statement.currency,
    },
    statementPeriod: {
      startDate: statement.statementStartDate ?? null,
      endDate: statement.statementEndDate ?? null,
    },
    balances: {
      opening: numberOrNull(statement.openingBalance),
      closing: numberOrNull(statement.closingBalance),
    },
    reconciliation: {
      status: statement.reconciliationStatus,
      difference: numberOrNull(statement.reconciliationDifference),
    },
    extractionMethod: statement.extractionMethod ?? null,
    transactionCount: statement.transactionCount,
    importedCount: statement.importedCount,
    flaggedCount: statement.flaggedCount,
    duplicateCount: statement.duplicateCount,
    failure: statement.failureCode
      ? {
          code: statement.failureCode,
          message: statement.failureMessage ?? "The statement could not be processed.",
        }
      : null,
    createdAt: new Date(statement.createdAt).toISOString(),
    processedAt: statement.processedAt
      ? new Date(statement.processedAt).toISOString()
      : null,
    importedAt: statement.importedAt
      ? new Date(statement.importedAt).toISOString()
      : null,
    alreadyImported,
  };

  if (transactions) {
    dto.transactions = transactions.map(toTransactionDto);
  }
  return dto;
}
