import { Budget } from "./budget.js";
import { BudgetCategory } from "./budget-category.js";
import { CategorizationFeedback } from "./categorization-feedback.js";
import { Conversation } from "./conversation.js";
import { FinancialAccount } from "./financial-account.js";
import { FinancialSnapshot } from "./financial-snapshot.js";
import { Message } from "./message.js";
import { RefreshSession } from "./refresh-session.js";
import { SavingsGoal } from "./savings-goal.js";
import { StatementImport } from "./statement-import.js";
import { ToolApproval } from "./tool-approval.js";
import { ToolExecution } from "./tool-execution.js";
import { Transaction } from "./transaction.js";
import { TransactionCategory } from "./transaction-category.js";
import { User } from "./user.js";
import { UserPreference } from "./user-preference.js";

User.hasMany(Conversation, {
  foreignKey: "userId",
  as: "conversations",
  onDelete: "CASCADE",
});

Conversation.belongsTo(User, {
  foreignKey: "userId",
  as: "user",
});

Conversation.hasMany(Message, {
  foreignKey: "conversationId",
  as: "messages",
  onDelete: "CASCADE",
});

Message.belongsTo(Conversation, {
  foreignKey: "conversationId",
  as: "conversation",
});

User.hasMany(Message, {
  foreignKey: "userId",
  as: "messages",
  onDelete: "CASCADE",
});

Message.belongsTo(User, {
  foreignKey: "userId",
  as: "user",
});

User.hasMany(RefreshSession, {
  foreignKey: "userId",
  as: "refreshSessions",
  onDelete: "CASCADE",
});

RefreshSession.belongsTo(User, {
  foreignKey: "userId",
  as: "user",
});

User.hasOne(UserPreference, {
  foreignKey: "userId",
  as: "preferences",
  onDelete: "CASCADE",
});

UserPreference.belongsTo(User, {
  foreignKey: "userId",
  as: "user",
});

User.hasMany(ToolExecution, {
  foreignKey: "userId",
  as: "toolExecutions",
  onDelete: "CASCADE",
});

ToolExecution.belongsTo(User, {
  foreignKey: "userId",
  as: "user",
});

Conversation.hasMany(ToolExecution, {
  foreignKey: "conversationId",
  as: "toolExecutions",
  onDelete: "CASCADE",
});

ToolExecution.belongsTo(Conversation, {
  foreignKey: "conversationId",
  as: "conversation",
});

User.hasMany(ToolApproval, {
  foreignKey: "userId",
  as: "toolApprovals",
  onDelete: "CASCADE",
});

ToolApproval.belongsTo(User, {
  foreignKey: "userId",
  as: "user",
});

Conversation.hasMany(ToolApproval, {
  foreignKey: "conversationId",
  as: "toolApprovals",
  onDelete: "CASCADE",
});

ToolApproval.belongsTo(Conversation, {
  foreignKey: "conversationId",
  as: "conversation",
});

User.hasMany(FinancialAccount, {
  foreignKey: "userId",
  as: "financialAccounts",
  onDelete: "CASCADE",
});

FinancialAccount.belongsTo(User, {
  foreignKey: "userId",
  as: "user",
});

User.hasMany(TransactionCategory, {
  foreignKey: "userId",
  as: "transactionCategories",
  onDelete: "CASCADE",
});

TransactionCategory.belongsTo(User, {
  foreignKey: "userId",
  as: "user",
});

User.hasMany(StatementImport, {
  foreignKey: "userId",
  as: "statementImports",
  onDelete: "CASCADE",
});

StatementImport.belongsTo(User, {
  foreignKey: "userId",
  as: "user",
});

FinancialAccount.hasMany(StatementImport, {
  foreignKey: "financialAccountId",
  as: "statementImports",
  onDelete: "SET NULL",
});

StatementImport.belongsTo(FinancialAccount, {
  foreignKey: "financialAccountId",
  as: "financialAccount",
});

User.hasMany(Transaction, {
  foreignKey: "userId",
  as: "transactions",
  onDelete: "CASCADE",
});

Transaction.belongsTo(User, {
  foreignKey: "userId",
  as: "user",
});

StatementImport.hasMany(Transaction, {
  foreignKey: "statementImportId",
  as: "transactions",
  onDelete: "CASCADE",
});

Transaction.belongsTo(StatementImport, {
  foreignKey: "statementImportId",
  as: "statementImport",
});

FinancialAccount.hasMany(Transaction, {
  foreignKey: "financialAccountId",
  as: "transactions",
  onDelete: "SET NULL",
});

Transaction.belongsTo(FinancialAccount, {
  foreignKey: "financialAccountId",
  as: "financialAccount",
});

TransactionCategory.hasMany(Transaction, {
  foreignKey: "categoryId",
  as: "transactions",
  onDelete: "SET NULL",
});

Transaction.belongsTo(TransactionCategory, {
  foreignKey: "categoryId",
  as: "category",
});

User.hasMany(CategorizationFeedback, {
  foreignKey: "userId",
  as: "categorizationFeedback",
  onDelete: "CASCADE",
});

CategorizationFeedback.belongsTo(User, {
  foreignKey: "userId",
  as: "user",
});

CategorizationFeedback.belongsTo(TransactionCategory, {
  foreignKey: "categoryId",
  as: "category",
});

User.hasMany(Budget, {
  foreignKey: "userId",
  as: "budgets",
  onDelete: "CASCADE",
});

Budget.belongsTo(User, {
  foreignKey: "userId",
  as: "user",
});

Budget.hasMany(BudgetCategory, {
  foreignKey: "budgetId",
  as: "categories",
  onDelete: "CASCADE",
});

BudgetCategory.belongsTo(Budget, {
  foreignKey: "budgetId",
  as: "budget",
});

BudgetCategory.belongsTo(TransactionCategory, {
  foreignKey: "categoryId",
  as: "category",
});

User.hasMany(SavingsGoal, {
  foreignKey: "userId",
  as: "savingsGoals",
  onDelete: "CASCADE",
});

SavingsGoal.belongsTo(User, {
  foreignKey: "userId",
  as: "user",
});

User.hasMany(FinancialSnapshot, {
  foreignKey: "userId",
  as: "financialSnapshots",
  onDelete: "CASCADE",
});

FinancialSnapshot.belongsTo(User, {
  foreignKey: "userId",
  as: "user",
});

export {
  Budget,
  BudgetCategory,
  CategorizationFeedback,
  Conversation,
  FinancialAccount,
  FinancialSnapshot,
  Message,
  RefreshSession,
  SavingsGoal,
  StatementImport,
  ToolApproval,
  ToolExecution,
  Transaction,
  TransactionCategory,
  User,
  UserPreference,
};

