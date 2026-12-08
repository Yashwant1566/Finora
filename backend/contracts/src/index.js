import { z } from "zod";

/**
 * Public API contracts.
 *
 * These schemas are the source of truth for browser <-> backend payloads.
 * The Python service mirrors the internal agent contracts in
 * ai/app/agent/schemas.py.
 */

export const messageRoleSchema = z.enum(["user", "assistant"]);

export const conversationStatusSchema = z.enum([
  "active",
  "archived",
  "deleted",
]);

export const userStatusSchema = z.enum([
  "active",
  "disabled",
  "pending_deletion",
]);

export const metadataSchema = z.record(z.string(), z.unknown());

export const messageSchema = z.object({
  id: z.uuid(),
  conversationId: z.uuid(),
  role: messageRoleSchema,
  content: z.string(),
  metadata: metadataSchema.nullable().optional(),
  createdAt: z.iso.datetime(),
});

export const conversationSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: conversationStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const userSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string(),
  status: userStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const preferencesSchema = z.object({
  currency: z.string(),
  locale: z.string(),
  preferences: metadataSchema,
  updatedAt: z.iso.datetime(),
});

export const profileResponseSchema = z.object({
  user: userSchema,
  preferences: preferencesSchema,
});

export const preferencesResponseSchema = z.object({
  preferences: preferencesSchema,
});

export const authResponseSchema = z.object({
  user: userSchema,
  accessToken: z.string().min(1),
  accessTokenExpiresAt: z.iso.datetime(),
  csrfToken: z.string().min(16),
});

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(320)
  .pipe(z.email());

const passwordSchema = z.string().min(12).max(128);

export const registerRequestSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  displayName: z.string().trim().min(1).max(80).optional(),
});

export const loginRequestSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const updateProfileRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
});

const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine((value) => /^[A-Z]{3}$/.test(value), {
    message: "Currency must be a three-letter ISO code.",
  });

const localeSchema = z
  .string()
  .trim()
  .refine((value) => /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(value), {
    message: "Locale must be a language tag such as en-IN.",
  });

export const preferencesObjectSchema = z
  .record(z.string().min(1).max(64), z.unknown())
  .refine((value) => JSON.stringify(value).length <= 8192, {
    message: "Preferences payload is too large.",
  });

export const updatePreferencesRequestSchema = z
  .object({
    currency: currencySchema.optional(),
    locale: localeSchema.optional(),
    preferences: preferencesObjectSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one preference must be provided.",
  });

export const changePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export const deleteAccountRequestSchema = z.object({
  password: z.string().min(1).max(128),
});

export const createConversationRequestSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
});

export const renameConversationRequestSchema = z.object({
  title: z.string().trim().min(1).max(120),
});

export const sendMessageRequestSchema = z.object({
  content: z.string().trim().min(1).max(4000),
});

export const conversationListResponseSchema = z.object({
  conversations: z.array(conversationSchema),
});

export const conversationResponseSchema = z.object({
  conversation: conversationSchema,
});

export const messageListResponseSchema = z.object({
  messages: z.array(messageSchema),
});

export const sendMessageResponseSchema = z.object({
  conversation: conversationSchema,
  message: messageSchema,
  assistantMessage: messageSchema,
});

/**
 * Internal backend <-> AI service contracts.
 *
 * Everything on this boundary uses snake_case. The backend is the only caller
 * of the AI service and injects the authenticated user id. The AI service never
 * trusts an id supplied by the browser.
 */

export const agentHistoryMessageSchema = z.object({
  role: messageRoleSchema,
  content: z.string().min(1).max(12000),
});

export const agentUserContextSchema = z.object({
  currency: z.string().length(3),
  locale: z.string().min(2).max(35),
});

export const agentTurnRequestSchema = z.object({
  turn_id: z.uuid(),
  user_id: z.uuid(),
  conversation_id: z.uuid(),
  messages: z.array(agentHistoryMessageSchema).min(1).max(60),
  granted_scopes: z.array(z.string().min(1).max(80)).max(20),
  user_context: agentUserContextSchema.optional(),
  approval_id: z.uuid().optional(),
  request_id: z.string().min(1).max(120).optional(),
  issued_at: z.iso.datetime(),
});

export const toolExecutionStatusSchema = z.enum([
  "success",
  "denied",
  "error",
  "approval_required",
]);

export const agentTokenUsageSchema = z.object({
  prompt_tokens: z.number().int().nonnegative(),
  completion_tokens: z.number().int().nonnegative(),
  total_tokens: z.number().int().nonnegative(),
});

export const agentToolExecutionSchema = z.object({
  call_id: z.string().min(1),
  tool_name: z.string(),
  status: toolExecutionStatusSchema,
  duration_ms: z.number().int().nonnegative(),
  error: z.string().optional(),
  approval_id: z.string().optional(),
});

export const agentTurnResponseSchema = z.object({
  message: z.string().min(1),
  provider: z.string().min(1),
  model: z.string().optional(),
  iterations: z.number().int().nonnegative(),
  tool_executions: z.array(agentToolExecutionSchema),
  usage: agentTokenUsageSchema,
  duration_ms: z.number().int().nonnegative(),
});

export const financialConnectionStatusSchema = z.enum([
  "not_connected",
  "connected",
]);

export const financialPeriodSchema = z.union([
  z.enum([
    "current_month",
    "last_month",
    "last_30_days",
    "last_3_months",
    "last_6_months",
    "last_12_months",
    "current_year",
    "last_year",
  ]),
  z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/, "Use YYYY-MM for a month."),
  z.string().regex(/^\d{4}$/, "Use YYYY for a year."),
]);

export const financialAccountsResponseSchema = z.object({
  connection_status: financialConnectionStatusSchema,
  message: z.string(),
  accounts: z.array(z.unknown()),
});

export const financialTransactionsResponseSchema = z.object({
  connection_status: financialConnectionStatusSchema,
  message: z.string(),
  transactions: z.array(z.unknown()),
});

export const financialSpendingResponseSchema = z.object({
  connection_status: financialConnectionStatusSchema,
  message: z.string(),
  period: z.enum(["current_month", "last_month", "last_30_days"]),
  summary: z.unknown().nullable(),
});

/**
 * Internal AI -> backend tool execution gateway.
 *
 * The request carries no trusted identity: the user id comes only from the
 * backend-issued internal header after service-token verification. Tool names
 * and arguments are re-validated against the backend registry.
 */
export const toolExecutionRequestSchema = z
  .object({
    tool_name: z.string().min(1).max(80),
    arguments: z.record(z.string(), z.unknown()).default({}),
    conversation_id: z.uuid(),
    turn_id: z.uuid(),
    approval_id: z.uuid().optional(),
    request_id: z.string().min(1).max(120).optional(),
  })
  .strict()
  .refine((value) => JSON.stringify(value.arguments).length <= 8192, {
    message: "Tool arguments are too large.",
    path: ["arguments"],
  });

export const toolApprovalStatusSchema = z.enum([
  "pending",
  "approved",
  "rejected",
  "consumed",
  "expired",
]);

export const toolApprovalSchema = z.object({
  id: z.uuid(),
  status: toolApprovalStatusSchema,
  tool_name: z.string().optional(),
  arguments_summary: z.string().optional(),
  expires_at: z.iso.datetime().optional(),
});

export const toolApprovalDetailSchema = z.object({
  id: z.uuid(),
  conversation_id: z.uuid(),
  tool_name: z.string(),
  tool_label: z.string(),
  status: toolApprovalStatusSchema,
  arguments: z.record(z.string(), z.unknown()),
  arguments_summary: z.string(),
  expires_at: z.iso.datetime(),
  created_at: z.iso.datetime(),
  decided_at: z.iso.datetime().nullable(),
  is_executable: z.boolean(),
});

export const toolApprovalListResponseSchema = z.object({
  approvals: z.array(toolApprovalDetailSchema),
});

export const toolExecutionMetadataSchema = z.object({
  duration_ms: z.number().int().nonnegative(),
  executed_at: z.iso.datetime(),
  tool_version: z.string().min(1),
  data_source: z.string().optional(),
});

export const toolExecutionErrorSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
});

export const toolExecutionResponseSchema = z.object({
  status: toolExecutionStatusSchema,
  tool_name: z.string().min(1),
  result: z.record(z.string(), z.unknown()).nullable().optional(),
  error: toolExecutionErrorSchema.nullable().optional(),
  metadata: toolExecutionMetadataSchema,
  approval: toolApprovalSchema.optional(),
});

export const toolApprovalDecisionResponseSchema = z.object({
  approval: toolApprovalDetailSchema,
  execution: toolExecutionResponseSchema.nullable().optional(),
  message: messageSchema.nullable().optional(),
});

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.string(),
  version: z.string(),
  timestamp: z.iso.datetime(),
});

export const aiHealthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.literal("finora-backend"),
  ai: healthResponseSchema,
  timestamp: z.iso.datetime(),
});

export const readinessCheckSchema = z.object({
  status: z.enum(["up", "down"]),
  latencyMs: z.number().nonnegative().optional(),
  detail: z.string().optional(),
});

export const readinessResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  service: z.string(),
  version: z.string(),
  timestamp: z.iso.datetime(),
  checks: z.record(z.string(), readinessCheckSchema),
});

export const errorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string().optional(),
    details: z.unknown().optional(),
  }),
});

export const statementImportStatusSchema = z.enum([
  "uploaded",
  "processing",
  "password_required",
  "needs_review",
  "imported",
  "failed",
  "deleted",
]);

export const statementTransactionStatusSchema = z.enum([
  "staged",
  "imported",
  "excluded",
]);

export const statementDirectionSchema = z.enum(["debit", "credit"]);

export const statementReconciliationStatusSchema = z.enum([
  "balanced",
  "mismatch",
  "unavailable",
]);

export const statementCategorySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  color: z.string().nullable(),
  icon: z.string().nullable(),
});

export const statementTransactionSchema = z.object({
  id: z.uuid(),
  statementImportId: z.uuid(),
  transactionDate: z.iso.date(),
  description: z.string(),
  direction: statementDirectionSchema,
  amount: z.number().nonnegative(),
  signedAmount: z.number(),
  balanceAfter: z.number().nullable(),
  currency: z.string(),
  status: statementTransactionStatusSchema,
  included: z.boolean(),
  confidence: z.number().min(0).max(1),
  flags: z.array(z.string()),
  isDuplicate: z.boolean(),
  editedByUser: z.boolean(),
  category: statementCategorySchema.nullable(),
  extractionMethod: z.string(),
});

export const statementImportSchema = z.object({
  id: z.uuid(),
  fileName: z.string(),
  mimeType: z.string(),
  fileSizeBytes: z.number().int().nonnegative(),
  fileRetained: z.boolean(),
  status: statementImportStatusSchema,
  account: z.object({
    id: z.uuid().nullable(),
    institutionName: z.string().nullable(),
    maskedNumber: z.string().nullable(),
    currency: z.string(),
  }),
  statementPeriod: z.object({
    startDate: z.iso.date().nullable(),
    endDate: z.iso.date().nullable(),
  }),
  balances: z.object({
    opening: z.number().nullable(),
    closing: z.number().nullable(),
  }),
  reconciliation: z.object({
    status: statementReconciliationStatusSchema,
    difference: z.number().nullable(),
  }),
  extractionMethod: z.string().nullable(),
  transactionCount: z.number().int().nonnegative(),
  importedCount: z.number().int().nonnegative(),
  flaggedCount: z.number().int().nonnegative(),
  duplicateCount: z.number().int().nonnegative(),
  failure: z
    .object({ code: z.string(), message: z.string() })
    .nullable(),
  createdAt: z.iso.datetime(),
  processedAt: z.iso.datetime().nullable(),
  importedAt: z.iso.datetime().nullable(),
  alreadyImported: z.boolean(),
});

export const statementDetailSchema = statementImportSchema.extend({
  transactions: z.array(statementTransactionSchema),
  categories: z.array(statementCategorySchema),
});

export const statementListResponseSchema = z.object({
  statements: z.array(statementImportSchema),
});

export const statementDetailResponseSchema = z.object({
  statement: statementDetailSchema,
});

export const statementListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  status: statementImportStatusSchema.optional(),
});

export const statementPasswordRequestSchema = z
  .object({
    password: z.string().min(1).max(256),
  })
  .strict();

export const statementTransactionUpdateSchema = z
  .object({
    transaction_date: z.iso.date().optional(),
    description: z.string().trim().min(1).max(500).optional(),
    amount: z.number().positive().max(1_000_000_000_000).optional(),
    direction: statementDirectionSchema.optional(),
    category_id: z.uuid().nullable().optional(),
    included: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided.",
  });

export const statementConfirmRequestSchema = z.object({}).strict();

export const statementFileParamsSchema = z.object({
  statementId: z.uuid(),
});

export const statementTransactionParamsSchema = z.object({
  statementId: z.uuid(),
  transactionId: z.uuid(),
});

export const financialInsightSchema = z.object({
  id: z.string(),
  type: z.enum(["detected", "recommendation"]),
  category: z.string(),
  title: z.string(),
  detail: z.string(),
  severity: z.enum(["info", "positive", "warning"]),
  period: z.record(z.string(), z.unknown()).nullable(),
  evidence: z.record(z.string(), z.unknown()),
  recommendation: z.record(z.string(), z.unknown()).optional(),
});

export const financialInsightsResponseSchema = z.object({
  data_source: z.string(),
  synthetic: z.boolean(),
  currency: z.string(),
  generated_at: z.iso.datetime(),
  period: z.record(z.string(), z.unknown()).nullable(),
  insights: z.array(financialInsightSchema),
  detected_patterns: z.array(financialInsightSchema),
  recommendations: z.array(z.record(z.string(), z.unknown())),
  data_state: z.record(z.string(), z.unknown()).nullable(),
  message: z.string().optional(),
});

export const budgetCategoryInputSchema = z
  .object({
    category_slug: z.string().trim().min(1).max(60),
    limit_amount: z.number().nonnegative().max(1_000_000_000_000),
  })
  .strict();

export const createBudgetRequestSchema = z
  .object({
    confirmed: z.literal(true),
    month: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-\d{2})?$/),
    name: z.string().trim().min(1).max(120).optional(),
    total_limit: z.number().nonnegative().max(1_000_000_000_000).nullable().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
    categories: z.array(budgetCategoryInputSchema).min(1).max(40),
  })
  .strict();

export const updateBudgetRequestSchema = z
  .object({
    confirmed: z.literal(true),
    name: z.string().trim().min(1).max(120).optional(),
    total_limit: z.number().nonnegative().max(1_000_000_000_000).nullable().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
    status: z.enum(["active", "archived"]).optional(),
    categories: z.array(budgetCategoryInputSchema).min(1).max(40).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 1, {
    message: "At least one budget field must be provided.",
  });

export const budgetStatusQuerySchema = z
  .object({
    month: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-\d{2})?$/).optional(),
    budget_id: z.uuid().optional(),
  })
  .strict();

export const createSavingsGoalRequestSchema = z
  .object({
    confirmed: z.literal(true),
    name: z.string().trim().min(1).max(120),
    target_amount: z.number().positive().max(1_000_000_000_000),
    current_amount: z.number().nonnegative().max(1_000_000_000_000).optional(),
    target_date: z.iso.date().nullable().optional(),
    monthly_contribution: z.number().nonnegative().max(1_000_000_000_000).nullable().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

export const updateSavingsGoalRequestSchema = z
  .object({
    confirmed: z.literal(true),
    name: z.string().trim().min(1).max(120).optional(),
    target_amount: z.number().positive().max(1_000_000_000_000).optional(),
    current_amount: z.number().nonnegative().max(1_000_000_000_000).optional(),
    target_date: z.iso.date().nullable().optional(),
    monthly_contribution: z.number().nonnegative().max(1_000_000_000_000).nullable().optional(),
    status: z.enum(["active", "paused", "cancelled"]).optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 1, {
    message: "At least one savings goal field must be provided.",
  });

export const transactionCategoryCorrectionSchema = z
  .object({
    confirmed: z.literal(true),
    category_id: z.uuid(),
  })
  .strict();

export const toolApprovalParamsSchema = z.object({
  approvalId: z.uuid(),
});

export const scopeFinancialRead = "financial:read";
export const scopeFinancialWrite = "financial:write";
