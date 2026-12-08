import * as createUsers from "./001-create-users.js";
import * as createConversations from "./002-create-conversations.js";
import * as createMessages from "./003-create-messages.js";
import * as addUserIdentity from "./004-add-user-identity.js";
import * as createRefreshSessions from "./005-create-refresh-sessions.js";
import * as createUserPreferences from "./006-create-user-preferences.js";
import * as addConversationStatus from "./007-add-conversation-status.js";
import * as addMessageUserId from "./008-add-message-user-id.js";
import * as createToolExecutions from "./009-create-tool-executions.js";
import * as createToolApprovals from "./010-create-tool-approvals.js";
import * as createTransactionCategories from "./011-create-transaction-categories.js";
import * as createFinancialAccounts from "./012-create-financial-accounts.js";
import * as createStatementImports from "./013-create-statement-imports.js";
import * as createTransactions from "./014-create-transactions.js";
import * as enhanceTransactionsIntelligence from "./015-enhance-transactions-intelligence.js";
import * as createFinancialIntelligence from "./016-create-financial-intelligence.js";
import * as bindToolApprovals from "./017-bind-tool-approvals.js";

/**
 * Explicit migration registry. Every schema change must be added here; there is
 * no filesystem globbing and no Sequelize sync().
 */
export const migrations = [
  { name: "001-create-users", ...createUsers },
  { name: "002-create-conversations", ...createConversations },
  { name: "003-create-messages", ...createMessages },
  { name: "004-add-user-identity", ...addUserIdentity },
  { name: "005-create-refresh-sessions", ...createRefreshSessions },
  { name: "006-create-user-preferences", ...createUserPreferences },
  { name: "007-add-conversation-status", ...addConversationStatus },
  { name: "008-add-message-user-id", ...addMessageUserId },
  { name: "009-create-tool-executions", ...createToolExecutions },
  { name: "010-create-tool-approvals", ...createToolApprovals },
  { name: "011-create-transaction-categories", ...createTransactionCategories },
  { name: "012-create-financial-accounts", ...createFinancialAccounts },
  { name: "013-create-statement-imports", ...createStatementImports },
  { name: "014-create-transactions", ...createTransactions },
  {
    name: "015-enhance-transactions-intelligence",
    ...enhanceTransactionsIntelligence,
  },
  {
    name: "016-create-financial-intelligence",
    ...createFinancialIntelligence,
  },
  { name: "017-bind-tool-approvals", ...bindToolApprovals },
];
