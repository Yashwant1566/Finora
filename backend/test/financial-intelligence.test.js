import { randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  Budget,
  CategorizationFeedback,
  FinancialAccount,
  FinancialSnapshot,
  SavingsGoal,
  StatementImport,
  ToolApproval,
  Transaction as FinancialTransaction,
  TransactionCategory,
} from "../src/db/models/index.js";
import { ensureUserCategories } from "../src/modules/statements/category.service.js";
import {
  classifyTransaction,
  loadCategorizationFeedback,
} from "../src/modules/intelligence/classification.service.js";
import { classifyMerchant, normalizeMerchantDescription } from "../src/modules/intelligence/merchant-rules.js";
import {
  getFinancialOverview,
  getIncomeExpenseTrend,
} from "../src/modules/financial/analytics.service.js";
import { listToolDefinitions } from "../src/modules/tools/tool.registry.js";
import { useTestDatabase } from "./helpers/db.js";
import { bearer, registerTestUser } from "./helpers/auth.js";

const app = createApp();
useTestDatabase();

const SERVICE_TOKEN = "test-internal-token-that-is-long-enough";
const FULL_SCOPES = "financial:read,financial:write";

function monthDate(offsetMonths, day) {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offsetMonths, day),
  )
    .toISOString()
    .slice(0, 10);
}

function monthKey(offsetMonths = 0) {
  return monthDate(offsetMonths, 1).slice(0, 7);
}

function futureDate(monthsAhead) {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthsAhead, 15),
  )
    .toISOString()
    .slice(0, 10);
}

function internalHeaders(user, scopes = FULL_SCOPES) {
  return {
    "x-internal-service-token": SERVICE_TOKEN,
    "x-finora-user-id": user.user.id,
    "x-finora-scopes": scopes,
  };
}

function authedGet(user, path) {
  return request(app).get(path).set("Authorization", bearer(user.accessToken));
}

function authedPost(user, path, body = {}) {
  return request(app)
    .post(path)
    .set("Authorization", bearer(user.accessToken))
    .send(body);
}

function authedPatch(user, path, body = {}) {
  return request(app)
    .patch(path)
    .set("Authorization", bearer(user.accessToken))
    .send(body);
}

async function createConversation(user) {
  const response = await authedPost(user, "/v1/conversations", {
    title: "Phase 5 test",
  });
  expect(response.status).toBe(201);
  return response.body.conversation.id;
}

function executeTool(
  user,
  conversationId,
  toolName,
  args = {},
  { scopes = FULL_SCOPES, approvalId } = {},
) {
  const payload = {
    tool_name: toolName,
    arguments: args,
    conversation_id: conversationId,
    turn_id: randomUUID(),
  };
  if (approvalId) payload.approval_id = approvalId;
  return request(app)
    .post("/internal/v1/tools/execute")
    .set(internalHeaders(user, scopes))
    .send(payload);
}

async function seedPortfolio(user) {
  const userId = user.user.id;
  const categories = await ensureUserCategories(userId);
  const accountA = await FinancialAccount.create({
    id: randomUUID(),
    userId,
    name: "HDFC Savings",
    institutionName: "HDFC Bank",
    accountType: "bank",
    accountNumberMasked: "1234",
    currency: "INR",
  });
  const accountB = await FinancialAccount.create({
    id: randomUUID(),
    userId,
    name: "ICICI Credit Card",
    institutionName: "ICICI Bank",
    accountType: "credit_card",
    accountNumberMasked: "9876",
    currency: "INR",
  });
  const statementA = await StatementImport.create({
    id: randomUUID(),
    userId,
    financialAccountId: accountA.id,
    originalFileName: "phase5-a.pdf",
    fileSha256: randomUUID().replace(/-/g, "").repeat(2),
    fileSizeBytes: 4096,
    status: "imported",
    currency: "INR",
    accountNumberMasked: "1234",
    institutionName: "HDFC Bank",
    transactionCount: 0,
    importedCount: 0,
    extractionMethod: "digital_text",
  });
  const statementB = await StatementImport.create({
    id: randomUUID(),
    userId,
    financialAccountId: accountB.id,
    originalFileName: "phase5-b.pdf",
    fileSha256: randomUUID().replace(/-/g, "").repeat(2),
    fileSizeBytes: 2048,
    status: "imported",
    currency: "INR",
    accountNumberMasked: "9876",
    institutionName: "ICICI Bank",
    transactionCount: 0,
    importedCount: 0,
    extractionMethod: "digital_text",
  });

  let rowIndex = 0;
  function row({
    description,
    normalized = description.toLowerCase(),
    direction,
    amount,
    date,
    category,
    merchantKey,
    merchantName,
    role,
    isTransfer = false,
    isRefund = false,
    status = "imported",
    isDuplicate = false,
    accountId = accountA.id,
    statementId = statementA.id,
    metadata = {},
  }) {
    rowIndex += 1;
    return {
      id: randomUUID(),
      userId,
      statementImportId: statementId,
      financialAccountId: accountId,
      categoryId: category?.id ?? null,
      transactionDate: date,
      description,
      normalizedDescription: normalized,
      direction,
      amount,
      signedAmount: direction === "debit" ? -amount : amount,
      balanceAfter: null,
      currency: "INR",
      status,
      included: status === "imported",
      confidence: 0.95,
      validationFlags: [],
      isDuplicate,
      dedupeKey: randomUUID().replace(/-/g, ""),
      dedupeOccurrence: 1,
      rowIndex,
      extractionMethod: "digital_text",
      merchantKey: merchantKey ?? null,
      merchantName: merchantName ?? null,
      classificationSource: "rule",
      classificationConfidence: 0.95,
      financialRole: role ?? (direction === "debit" ? "expense" : "income"),
      isTransfer,
      isRefund,
      editedByUser: false,
      metadata,
    };
  }

  const rows = [
    row({
      description: "ACME PAYROLL SALARY",
      direction: "credit",
      amount: 50000,
      date: monthDate(-3, 5),
      category: categories.get("salary"),
      merchantKey: "acme-payroll",
      merchantName: "ACME Payroll",
      role: "income",
    }),
    row({
      description: "ACME PAYROLL SALARY",
      direction: "credit",
      amount: 50000,
      date: monthDate(-2, 5),
      category: categories.get("salary"),
      merchantKey: "acme-payroll",
      merchantName: "ACME Payroll",
      role: "income",
    }),
    row({
      description: "ACME PAYROLL SALARY",
      direction: "credit",
      amount: 50000,
      date: monthDate(-1, 5),
      category: categories.get("salary"),
      merchantKey: "acme-payroll",
      merchantName: "ACME Payroll",
      role: "income",
    }),
    row({
      description: "NETFLIX SUBSCRIPTION",
      direction: "debit",
      amount: 499,
      date: monthDate(-3, 6),
      category: categories.get("entertainment"),
      merchantKey: "netflix",
      merchantName: "Netflix",
    }),
    row({
      description: "NETFLIX SUBSCRIPTION",
      direction: "debit",
      amount: 499,
      date: monthDate(-2, 6),
      category: categories.get("entertainment"),
      merchantKey: "netflix",
      merchantName: "Netflix",
    }),
    row({
      description: "NETFLIX SUBSCRIPTION",
      direction: "debit",
      amount: 499,
      date: monthDate(-1, 6),
      category: categories.get("entertainment"),
      merchantKey: "netflix",
      merchantName: "Netflix",
    }),
    row({
      description: "LANDLORD RENT PAYMENT",
      direction: "debit",
      amount: 20000,
      date: monthDate(-1, 7),
      category: categories.get("housing"),
      merchantKey: "landlord",
      merchantName: "Landlord",
    }),
    row({
      description: "BIGBASKET GROCERY ORDER",
      direction: "debit",
      amount: 1000,
      date: monthDate(-1, 8),
      category: categories.get("groceries"),
      merchantKey: "bigbasket",
      merchantName: "BigBasket",
    }),
    row({
      description: "BIGBASKET REFUND",
      direction: "credit",
      amount: 1000,
      date: monthDate(-1, 10),
      category: categories.get("refunds"),
      merchantKey: "bigbasket",
      merchantName: "BigBasket",
      role: "refund",
      isRefund: true,
    }),
    row({
      description: "SWIGGY ORDER",
      direction: "debit",
      amount: 500,
      date: monthDate(-1, 12),
      category: categories.get("dining"),
      merchantKey: "swiggy",
      merchantName: "Swiggy",
    }),
    row({
      description: "ZERODHA MUTUAL FUND SIP",
      direction: "debit",
      amount: 2000,
      date: monthDate(-1, 15),
      category: categories.get("investments"),
      merchantKey: "zerodha",
      merchantName: "Zerodha",
      role: "investment",
    }),
    row({
      description: "NEFT SELF TRANSFER",
      direction: "debit",
      amount: 5000,
      date: monthDate(-1, 20),
      category: categories.get("transfers"),
      merchantKey: "self-transfer",
      merchantName: "Self Transfer",
      role: "transfer",
      isTransfer: true,
    }),
    row({
      description: "IMPS SELF TRANSFER RECEIVED",
      direction: "credit",
      amount: 5000,
      date: monthDate(-1, 20),
      accountId: accountB.id,
      statementId: statementB.id,
      category: categories.get("transfers"),
      merchantKey: "self-transfer",
      merchantName: "Self Transfer",
      role: "transfer",
      isTransfer: true,
    }),
    // Excluded duplicate rows must never be counted by analytics.
    row({
      description: "LANDLORD RENT PAYMENT",
      direction: "debit",
      amount: 20000,
      date: monthDate(-1, 7),
      category: categories.get("housing"),
      merchantKey: "landlord",
      merchantName: "Landlord",
      status: "excluded",
      isDuplicate: true,
    }),
    row({
      description: "BIGBASKET GROCERY ORDER",
      direction: "debit",
      amount: 300,
      date: monthDate(0, 1),
      category: categories.get("groceries"),
      merchantKey: "bigbasket",
      merchantName: "BigBasket",
    }),
  ];

  await FinancialTransaction.bulkCreate(rows);
  return {
    categories,
    accountA,
    accountB,
    statementA,
    statementB,
    rows,
  };
}

describe("Phase 5 deterministic classification and corrections", () => {
  it("classifies known merchants deterministically and learns explicit corrections", async () => {
    expect(classifyMerchant({ description: "SWIGGY 1234", direction: "debit" })).toMatchObject({
      categorySlug: "dining",
      classificationSource: "rule",
      merchantKey: "swiggy",
    });
    expect(
      classifyMerchant({ description: "NETFLIX SUBSCRIPTION", direction: "debit" }),
    ).toMatchObject({ categorySlug: "entertainment", isTransfer: false });
    expect(
      classifyMerchant({ description: "NEFT SELF TRANSFER", direction: "debit" }),
    ).toMatchObject({ categorySlug: "transfers", isTransfer: true });
    expect(
      classifyMerchant({ description: "SALARY CREDIT ACME", direction: "credit" }),
    ).toMatchObject({ categorySlug: "salary", financialRole: "income" });
    expect(
      classifyMerchant({ description: "AMAZON REFUND", direction: "credit" }),
    ).toMatchObject({ categorySlug: "refunds", isRefund: true });

    const user = await registerTestUser(app);
    const categories = await ensureUserCategories(user.user.id);
    const account = await FinancialAccount.create({
      id: randomUUID(),
      userId: user.user.id,
      name: "Savings",
      accountNumberMasked: "1111",
    });
    const statement = await StatementImport.create({
      id: randomUUID(),
      userId: user.user.id,
      financialAccountId: account.id,
      originalFileName: "correction.pdf",
      fileSha256: randomUUID().replace(/-/g, "").repeat(2),
      fileSizeBytes: 100,
      status: "imported",
    });
    const transaction = await FinancialTransaction.create({
      id: randomUUID(),
      userId: user.user.id,
      statementImportId: statement.id,
      financialAccountId: account.id,
      transactionDate: monthDate(0, 1),
      description: "SWIGGY ORDER 5521",
      normalizedDescription: "swiggy order",
      direction: "debit",
      amount: 450,
      signedAmount: -450,
      currency: "INR",
      status: "imported",
      included: true,
      confidence: 0.95,
      validationFlags: [],
      dedupeKey: randomUUID().replace(/-/g, ""),
      dedupeOccurrence: 1,
      rowIndex: 1,
      merchantKey: "swiggy",
      merchantName: "Swiggy",
      categoryId: categories.get("dining").id,
      classificationSource: "rule",
      classificationConfidence: 0.95,
      financialRole: "expense",
    });

    const corrected = await authedPatch(
      user,
      `/v1/financial/transactions/${transaction.id}/category`,
      { confirmed: true, category_id: categories.get("groceries").id },
    );
    expect(corrected.status).toBe(200);
    expect(corrected.body.category.slug).toBe("groceries");
    expect(corrected.body.classification).toMatchObject({
      source: "manual",
      confidence: 1,
      learned_for_merchant: "swiggy",
    });
    expect(corrected.body.snapshots_invalidated).toBe(true);

    const stored = await FinancialTransaction.findByPk(transaction.id);
    expect(stored.editedByUser).toBe(true);
    expect(stored.classificationSource).toBe("manual");
    expect(stored.validationFlags).toContain("user_corrected");

    const feedback = await CategorizationFeedback.findOne({
      where: { userId: user.user.id, merchantKey: "swiggy" },
    });
    expect(feedback.categorySlug).toBe("groceries");

    const learned = classifyTransaction({
      description: "SWIGGY ORDER 9911",
      direction: "debit",
      feedback: await loadCategorizationFeedback(user.user.id),
    });
    expect(learned).toMatchObject({
      categorySlug: "groceries",
      classificationSource: "learned",
      classificationReason: "user_merchant_correction",
    });
    expect(learned.classificationConfidence).toBeGreaterThan(0.9);

    const other = await registerTestUser(app);
    const otherFeedback = await loadCategorizationFeedback(other.user.id);
    expect(otherFeedback.size).toBe(0);

    const forbidden = await authedPatch(
      other,
      `/v1/financial/transactions/${transaction.id}/category`,
      { confirmed: true, category_id: categories.get("groceries").id },
    );
    expect(forbidden.status).toBe(404);
  });

  it("strips statement dates and separates UPI person transfers from merchant spending", () => {
    expect(
      normalizeMerchantDescription("29/04/2026 UPI/DR/746554993588/ANNASAH"),
    ).toBe("annasah");
    expect(
      normalizeMerchantDescription("29/04/2026 CEMTEX DEP BY SALARY"),
    ).toBe("cemtex dep salary");

    expect(
      classifyMerchant({
        description: "29/04/2026 UPI/DR/746554993588/ANNASAH",
        direction: "debit",
      }),
    ).toMatchObject({
      categorySlug: "transfers",
      financialRole: "transfer",
      isTransfer: true,
      merchantKey: "annasah",
      classificationReason: "upi_person_to_person",
    });

    expect(
      classifyMerchant({
        description: "01/09/2026 UPI/DR/870666334467/Jio",
        direction: "debit",
      }),
    ).toMatchObject({
      categorySlug: "utilities",
      financialRole: "expense",
      isTransfer: false,
      merchantKey: "jio",
    });

    expect(
      classifyMerchant({
        description: "03/01/2026 UPI/DR/348380666888/MEESHO",
        direction: "debit",
      }),
    ).toMatchObject({
      categorySlug: "shopping",
      financialRole: "expense",
      isTransfer: false,
      merchantKey: "meesho",
    });

    expect(
      classifyMerchant({
        description: "13/05/2026 UPI/CR/179881756464/ANNASAH",
        direction: "credit",
      }),
    ).toMatchObject({
      categorySlug: "transfers",
      financialRole: "transfer",
      isTransfer: true,
    });

    expect(
      classifyMerchant({
        description: "18/02/2026 CEMTEX DEP BY SALARY",
        direction: "credit",
      }),
    ).toMatchObject({
      categorySlug: "salary",
      financialRole: "income",
      isTransfer: false,
    });
  });
});

describe("Phase 5 analytics correctness", () => {
  it("nets refunds, excludes transfers and investments, and ignores excluded duplicates", async () => {
    const user = await registerTestUser(app);
    const seeded = await seedPortfolio(user);

    const spending = await authedGet(
      user,
      "/v1/financial/analytics/spending?period=last_month",
    );
    expect(spending.status).toBe(200);
    expect(spending.body.data_source).toBe("imported_statements");
    expect(spending.body.gross_spending).toBe(21999);
    expect(spending.body.refund_total).toBe(1000);
    expect(spending.body.total_spending).toBe(20999);
    expect(spending.body.income).toBe(50000);
    expect(spending.body.investment_total).toBe(2000);
    expect(spending.body.net_savings).toBe(29001);
    expect(spending.body.savings_rate_percent).toBe(58);
    expect(spending.body.transaction_count).toBe(4);
    expect(spending.body.summary.spending_transaction_count).toBe(4);
    expect(spending.body.summary.income_transaction_count).toBe(1);
    expect(spending.body.summary.transfer_transaction_count).toBe(2);
    expect(spending.body.summary.investment_transaction_count).toBe(1);
    expect(spending.body.summary.refund_count).toBe(1);
    expect(spending.body.top_category).toBe("Housing & Rent");
    expect(spending.body.summary.categories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ slug: "groceries", gross: 1000, refunds: 1000, amount: 0 }),
        expect.objectContaining({ slug: "housing", amount: 20000 }),
      ]),
    );

    const overview = await authedGet(user, "/v1/financial/analytics/overview");
    expect(overview.status).toBe(200);
    expect(overview.body.accounts).toHaveLength(2);
    expect(overview.body.overview.monthly_spending).toBe(300);
    expect(overview.body.overview.monthly_income).toBe(0);
    expect(overview.body.data_state.transaction_count).toBe(14);

    const transactions = await authedGet(
      user,
      "/v1/financial/transactions?period=last_month&limit=100",
    );
    expect(transactions.status).toBe(200);
    expect(
      transactions.body.transactions.find(
        (item) => item.description === "BIGBASKET REFUND",
      ).is_refund,
    ).toBe(true);
    expect(
      transactions.body.transactions.some(
        (item) => item.description === "NEFT SELF TRANSFER" && item.is_transfer,
      ),
    ).toBe(true);
    expect(
      transactions.body.transactions.some(
        (item) => item.transaction_date === monthDate(-1, 7) &&
          item.description === "LANDLORD RENT PAYMENT" &&
          item.amount === 20000,
      ),
    ).toBe(true);
    expect(
      transactions.body.transactions.filter(
        (item) =>
          item.transaction_date === monthDate(-1, 7) &&
          item.description === "LANDLORD RENT PAYMENT",
      ),
    ).toHaveLength(1);

    const linkedRefund = await FinancialTransaction.findOne({
      where: { userId: user.user.id, description: "BIGBASKET REFUND" },
    });
    const groceries = await FinancialTransaction.findOne({
      where: { userId: user.user.id, description: "BIGBASKET GROCERY ORDER" },
    });
    expect(linkedRefund.refundOfTransactionId).toBe(groceries.id);
    expect(seeded.statementA.importedCount).toBe(0);
  });

  it("returns a complete-month trend without treating the partial current month as complete", async () => {
    const user = await registerTestUser(app);
    await seedPortfolio(user);

    const trend = await authedGet(user, "/v1/financial/analytics/trend?months=6");
    expect(trend.status).toBe(200);
    expect(trend.body.months).toHaveLength(6);
    expect(trend.body.months.at(-1).month).toBe(monthKey(-1));
    expect(trend.body.months.at(-1).income).toBe(50000);
    expect(trend.body.months.at(-1).spending).toBe(20999);
    expect(
      trend.body.months.some((month) => month.month === monthKey(0)),
    ).toBe(false);

    const comparison = await authedGet(
      user,
      `/v1/financial/analytics/compare?period_a=last_month&period_b=${monthKey(0)}`,
    );
    expect(comparison.status).toBe(200);
    expect(comparison.body.period_a.total_spending).toBe(20999);
    expect(comparison.body.period_b.total_spending).toBe(300);
    expect(comparison.body.higher_period).toBe("period_a");

    const invalid = await authedGet(
      user,
      "/v1/financial/analytics/spending?period=not-a-period",
    );
    expect(invalid.status).toBe(422);

    const same = await authedGet(
      user,
      "/v1/financial/analytics/compare?period_a=last_month&period_b=last_month",
    );
    expect(same.status).toBe(422);

    const noDataUser = await registerTestUser(app);
    const empty = await authedGet(noDataUser, "/v1/financial/analytics/overview");
    expect(empty.status).toBe(200);
    expect(empty.body.data_source).toBe("none");
    expect(empty.body.overview).toBeNull();
    expect(empty.body.accounts).toEqual([]);
  });

  it("detects recurring subscriptions and regular income with references", async () => {
    const user = await registerTestUser(app);
    await seedPortfolio(user);

    const response = await authedGet(user, "/v1/financial/recurring");
    expect(response.status).toBe(200);
    expect(response.body.data_source).toBe("imported_statements");
    const netflix = response.body.recurring_payments.find(
      (item) => item.merchant_key === "netflix",
    );
    expect(netflix).toMatchObject({
      kind: "subscription",
      cadence: "monthly",
      typical_amount: 499,
      occurrence_count: 3,
      is_subscription: true,
      status: "active",
    });
    expect(netflix.monthly_equivalent).toBe(499);
    expect(netflix.transaction_refs).toHaveLength(3);
    expect(netflix.next_expected_date).toBe(monthDate(0, 6));

    const income = response.body.recurring_payments.find(
      (item) => item.kind === "income",
    );
    expect(income).toMatchObject({
      merchant_key: "acme-payroll",
      typical_amount: 50000,
      is_income: true,
      direction: "credit",
    });
    expect(response.body.summary.subscription_monthly_total).toBe(499);
    expect(response.body.summary.income_monthly_total).toBe(50000);
  });

  it("produces insights with periods, derivation metadata and separated recommendations", async () => {
    const user = await registerTestUser(app);
    await seedPortfolio(user);

    const response = await authedGet(user, "/v1/financial/insights");
    expect(response.status).toBe(200);
    expect(response.body.insights.length).toBeGreaterThan(0);
    expect(response.body.detected_patterns.length).toBe(
      response.body.insights.length,
    );
    for (const insight of response.body.insights) {
      expect(insight.period).toBeTruthy();
      expect(insight.evidence.derivation).toBeTruthy();
      expect(insight.evidence.references_are_transaction_ids).toBeTypeOf("boolean");
      expect(["detected", "recommendation"]).toContain(insight.type);
    }
    for (const recommendation of response.body.recommendations) {
      expect(recommendation.is_guarantee).toBe(false);
      expect(recommendation.insight_id).toBeTruthy();
      expect(recommendation.evidence_summary).toBeTruthy();
    }
    expect(
      response.body.insights.some((item) => item.category === "recurring"),
    ).toBe(true);
    expect(response.body.disclaimer).toContain("not guarantees");
  });
});

describe("Phase 5 budgets and savings goals", () => {
  it("creates, evaluates, updates and archives a budget with confirmation", async () => {
    const user = await registerTestUser(app);
    await seedPortfolio(user);

    const missingConfirmation = await authedPost(user, "/v1/financial/budgets", {
      month: monthKey(0),
      categories: [{ category_slug: "groceries", limit_amount: 500 }],
    });
    expect(missingConfirmation.status).toBe(422);

    const created = await authedPost(user, "/v1/financial/budgets", {
      confirmed: true,
      month: monthKey(0),
      name: "December plan",
      total_limit: 1000,
      categories: [
        { category_slug: "groceries", limit_amount: 200 },
        { category_slug: "dining", limit_amount: 500 },
      ],
    });
    expect(created.status).toBe(201);
    expect(created.body.budget.total_limit).toBe(1000);
    const budgetId = created.body.budget.id;

    const duplicate = await authedPost(user, "/v1/financial/budgets", {
      confirmed: true,
      month: monthKey(0),
      categories: [{ category_slug: "groceries", limit_amount: 200 }],
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("BUDGET_EXISTS");

    const status = await authedGet(
      user,
      `/v1/financial/budgets/status?budget_id=${budgetId}`,
    );
    expect(status.status).toBe(200);
    const groceries = status.body.budget.categories.find(
      (category) => category.category_slug === "groceries",
    );
    expect(groceries).toMatchObject({
      limit_amount: 200,
      actual_spending: 300,
      status: "exceeded",
      remaining: -100,
    });
    expect(status.body.budget.alerts[0]).toMatchObject({
      severity: "exceeded",
      category_slug: "groceries",
    });
    expect(status.body.budget.utilization_percent).toBe(30);

    const updated = await authedPatch(
      user,
      `/v1/financial/budgets/${budgetId}`,
      {
        confirmed: true,
        categories: [
          { category_slug: "groceries", limit_amount: 500 },
          { category_slug: "dining", limit_amount: 500 },
        ],
      },
    );
    expect(updated.status).toBe(200);
    expect(updated.body.budget.total_limit).toBe(1000);
    const recheck = await authedGet(
      user,
      `/v1/financial/budgets/status?budget_id=${budgetId}`,
    );
    expect(
      recheck.body.budget.categories.find(
        (category) => category.category_slug === "groceries",
      ).status,
    ).toBe("on_track");

    const other = await registerTestUser(app);
    expect(
      (
        await authedGet(
          other,
          `/v1/financial/budgets/status?budget_id=${budgetId}`,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await authedPatch(other, `/v1/financial/budgets/${budgetId}`, {
          confirmed: true,
          name: "Stolen",
        })
      ).status,
    ).toBe(404);

    const archived = await authedPost(
      user,
      `/v1/financial/budgets/${budgetId}/archive`,
      { confirmed: true },
    );
    expect(archived.status).toBe(200);
    expect(archived.body.budget.status).toBe("archived");
    expect(await Budget.count({ where: { userId: user.user.id } })).toBe(1);
  });

  it("creates savings goals with an explicitly illustrative scenario", async () => {
    const user = await registerTestUser(app);
    await seedPortfolio(user);

    const created = await authedPost(user, "/v1/financial/savings-goals", {
      confirmed: true,
      name: "Emergency fund",
      target_amount: 100000,
      current_amount: 20000,
      target_date: futureDate(6),
      monthly_contribution: 5000,
    });
    expect(created.status).toBe(201);
    const goalId = created.body.goal.id;
    expect(created.body.goal).toMatchObject({
      name: "Emergency fund",
      progress_percent: 20,
      remaining_amount: 80000,
      pace_status: "behind",
      is_complete: false,
    });
    expect(created.body.goal.required_monthly_to_meet_target).toBeGreaterThan(13000);
    expect(created.body.goal.scenario.recent_average_monthly_savings).toBeGreaterThan(0);
    expect(created.body.goal.scenario.is_guarantee).toBe(false);
    expect(created.body.goal.scenario.assumption).toContain("Illustrative only");

    const updated = await authedPatch(
      user,
      `/v1/financial/savings-goals/${goalId}`,
      { confirmed: true, current_amount: 100000 },
    );
    expect(updated.status).toBe(200);
    expect(updated.body.goal.status).toBe("completed");
    expect(updated.body.goal.progress_percent).toBe(100);

    const invalidDate = await authedPost(user, "/v1/financial/savings-goals", {
      confirmed: true,
      name: "Past goal",
      target_amount: 1000,
      target_date: "2020-01-01",
    });
    expect(invalidDate.status).toBe(422);

    const other = await registerTestUser(app);
    expect(
      (
        await authedGet(other, `/v1/financial/savings-goals/${goalId}`)
      ).status,
    ).toBe(404);
    const otherList = await authedGet(other, "/v1/financial/savings-goals");
    expect(otherList.status).toBe(200);
    expect(otherList.body.goals).toEqual([]);
    expect(await SavingsGoal.count({ where: { userId: user.user.id } })).toBe(1);
  });
});

describe("Phase 5 agent tools, approvals and freshness", () => {
  it("exposes exactly the twelve financial tools and keeps the probe hidden", () => {
    const exposed = listToolDefinitions()
      .filter((tool) => tool.exposedToAgent)
      .map((tool) => tool.name)
      .sort();
    expect(exposed).toEqual(
      [
        "compare_spending_periods",
        "create_budget",
        "create_savings_goal",
        "get_budget_status",
        "get_category_breakdown",
        "get_expense_summary",
        "get_financial_insights",
        "get_financial_overview",
        "get_recurring_payments",
        "get_savings_goals",
        "update_budget",
        "update_savings_goal",
      ].sort(),
    );
    expect(
      listToolDefinitions().some(
        (tool) => tool.name === "demo_approval_probe" && !tool.exposedToAgent,
      ),
    ).toBe(true);
  });

  it("binds approvals to exact arguments, executes backend-side, and enforces ownership", async () => {
    const user = await registerTestUser(app);
    const conversationId = await createConversation(user);
    const args = {
      month: monthKey(0),
      name: "Agent budget",
      total_limit: 1000,
      categories: [{ category_slug: "groceries", limit_amount: 500 }],
    };

    const pending = await executeTool(
      user,
      conversationId,
      "create_budget",
      args,
    );
    expect(pending.status).toBe(200);
    expect(pending.body.status).toBe("approval_required");
    const approvalId = pending.body.approval.id;
    expect(approvalId).toBeTruthy();

    const storedApproval = await ToolApproval.findByPk(approvalId);
    expect(storedApproval.arguments).toMatchObject({ month: monthKey(0) });
    expect(storedApproval.argumentsHash).toHaveLength(64);
    expect(storedApproval.status).toBe("pending");

    const tampered = await executeTool(
      user,
      conversationId,
      "create_budget",
      {
        ...args,
        categories: [{ category_slug: "groceries", limit_amount: 999999 }],
      },
      { approvalId },
    );
    expect(tampered.status).toBe(403);
    expect(tampered.body.error.code).toBe("APPROVAL_INVALID");

    const other = await registerTestUser(app);
    const stolen = await authedPost(
      other,
      `/v1/tool-approvals/${approvalId}/approve`,
    );
    expect(stolen.status).toBe(404);

    const approved = await authedPost(
      user,
      `/v1/tool-approvals/${approvalId}/approve`,
    );
    expect(approved.status).toBe(200);
    expect(approved.body.execution.status).toBe("success");
    expect(approved.body.approval.status).toBe("consumed");
    expect(approved.body.message.role).toBe("assistant");
    expect(approved.body.message.content).toContain("Approved action completed");
    const budget = await Budget.findOne({
      where: { userId: user.user.id, month: `${monthKey(0)}-01` },
    });
    expect(budget).toBeTruthy();
    expect(Number(budget.totalLimit)).toBe(1000);

    const replay = await executeTool(
      user,
      conversationId,
      "create_budget",
      args,
      { approvalId },
    );
    expect(replay.status).toBe(403);
    expect(replay.body.error.code).toBe("APPROVAL_INVALID");

    const readBudget = await executeTool(
      user,
      conversationId,
      "get_budget_status",
      { month: monthKey(0) },
      { scopes: "financial:read" },
    );
    expect(readBudget.status).toBe(200);
    expect(readBudget.body.status).toBe("success");
    expect(readBudget.body.result.budget.total_limit).toBe(1000);

    const denied = await executeTool(
      user,
      conversationId,
      "create_budget",
      { ...args, month: monthKey(-1), name: "No write scope" },
      { scopes: "financial:read" },
    );
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("TOOL_PERMISSION_DENIED");
  });

  it("records rejection without changing budgets", async () => {
    const user = await registerTestUser(app);
    const conversationId = await createConversation(user);
    const pending = await executeTool(
      user,
      conversationId,
      "create_savings_goal",
      {
        name: "Rejected goal",
        target_amount: 50000,
        monthly_contribution: 1000,
      },
    );
    expect(pending.body.status).toBe("approval_required");

    const rejected = await authedPost(
      user,
      `/v1/tool-approvals/${pending.body.approval.id}/reject`,
    );
    expect(rejected.status).toBe(200);
    expect(rejected.body.approval.status).toBe("rejected");
    expect(rejected.body.execution).toBeNull();
    expect(rejected.body.message.content).toContain("No changes were made");
    expect(await SavingsGoal.count({ where: { userId: user.user.id } })).toBe(0);
  });

  it("caches derived snapshots, invalidates them on new data, and refreshes by fingerprint", async () => {
    const user = await registerTestUser(app);
    const seeded = await seedPortfolio(user);
    const now = new Date();

    const first = await getFinancialOverview(user.user.id, now);
    expect(first.freshness.cached).toBe(false);
    expect(first.source_fingerprint).toHaveLength(64);
    expect(first.freshness.valid_until).toBeTruthy();
    expect(first.data_state.calculation_version).toBe("phase5-v1");
    expect(await FinancialSnapshot.count({ where: { userId: user.user.id } })).toBe(1);

    const second = await getFinancialOverview(user.user.id, now);
    expect(second.freshness.cached).toBe(true);
    expect(second.overview.monthly_spending).toBe(first.overview.monthly_spending);

    await FinancialTransaction.create({
      id: randomUUID(),
      userId: user.user.id,
      statementImportId: seeded.statementA.id,
      financialAccountId: seeded.accountA.id,
      transactionDate: monthDate(0, 1),
      description: "BIGBASKET GROCERY ORDER 2",
      normalizedDescription: "bigbasket grocery order",
      direction: "debit",
      amount: 700,
      signedAmount: -700,
      currency: "INR",
      status: "imported",
      included: true,
      confidence: 0.95,
      validationFlags: [],
      dedupeKey: randomUUID().replace(/-/g, ""),
      dedupeOccurrence: 1,
      rowIndex: 99,
      categoryId: seeded.categories.get("groceries").id,
      merchantKey: "bigbasket",
      merchantName: "BigBasket",
      classificationSource: "rule",
      classificationConfidence: 0.95,
      financialRole: "expense",
    });

    const third = await getFinancialOverview(user.user.id, now);
    expect(third.freshness.cached).toBe(false);
    expect(third.overview.monthly_spending).toBe(
      first.overview.monthly_spending + 700,
    );
    expect(third.source_fingerprint).not.toBe(first.source_fingerprint);

    const correction = await authedPatch(
      user,
      `/v1/financial/transactions/${seeded.rows.at(-1).id}/category`,
      { confirmed: true, category_id: seeded.categories.get("dining").id },
    );
    expect(correction.status).toBe(200);
    expect(await FinancialSnapshot.count({ where: { userId: user.user.id } })).toBe(0);

    const trend = await getIncomeExpenseTrend(user.user.id, 3, now);
    expect(trend.months).toHaveLength(3);
  });

  it("isolates every financial read and write by user", async () => {
    const owner = await registerTestUser(app);
    await seedPortfolio(owner);
    const intruder = await registerTestUser(app);

    const otherContext = await authedGet(intruder, "/v1/financial/context");
    expect(otherContext.status).toBe(200);
    expect(otherContext.body.data_source).toBe("none");
    expect(otherContext.body.recent_transactions).toEqual([]);

    const otherInsights = await authedGet(intruder, "/v1/financial/insights");
    expect(otherInsights.status).toBe(200);
    expect(otherInsights.body.insights).toEqual([]);

    const ownerTransaction = await FinancialTransaction.findOne({
      where: { userId: owner.user.id },
    });
    const otherCategories = await ensureUserCategories(intruder.user.id);
    const forbiddenCorrection = await authedPatch(
      intruder,
      `/v1/financial/transactions/${ownerTransaction.id}/category`,
      { confirmed: true, category_id: otherCategories.get("dining").id },
    );
    expect(forbiddenCorrection.status).toBe(404);

    expect(
      await FinancialTransaction.count({ where: { userId: intruder.user.id } }),
    ).toBe(0);
    expect(
      await FinancialAccount.count({ where: { userId: intruder.user.id } }),
    ).toBe(0);
    expect(
      await TransactionCategory.count({ where: { userId: intruder.user.id } }),
    ).toBeGreaterThan(0);
  });
});
