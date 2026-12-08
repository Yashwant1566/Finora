import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, refreshSession } from "../lib/api.js";

function messageFor(error) {
  if (error instanceof ApiError) return error.message;
  return "Something went wrong. Please try again.";
}

function isExpiredSession(error) {
  return error instanceof ApiError && error.status === 401;
}

function pendingId() {
  return `pending-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`;
}

function statementNeedsProcessing(status) {
  return status === "uploaded" || status === "processing";
}

export function useFinora() {
  const [status, setStatus] = useState("checking");
  const [bootError, setBootError] = useState(null);
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState(null);
  const [statements, setStatements] = useState([]);
  const [statementsLoading, setStatementsLoading] = useState(false);
  const [statementsError, setStatementsError] = useState(null);
  const [statementNotice, setStatementNotice] = useState(null);
  const [activeStatementId, setActiveStatementId] = useState(null);
  const [activeStatement, setActiveStatement] = useState(null);
  const [statementLoading, setStatementLoading] = useState(false);
  const [statementBusy, setStatementBusy] = useState(false);
  const [financialContext, setFinancialContext] = useState(null);
  const [financialInsights, setFinancialInsights] = useState(null);
  const [financialRecurring, setFinancialRecurring] = useState(null);
  const [financialBudgets, setFinancialBudgets] = useState([]);
  const [financialGoals, setFinancialGoals] = useState([]);
  const [financialCategories, setFinancialCategories] = useState([]);
  const [financialTransactions, setFinancialTransactions] = useState([]);
  const [pendingApprovals, setPendingApprovals] = useState([]);
  const [financialLoading, setFinancialLoading] = useState(false);
  const [financialError, setFinancialError] = useState(null);
  const [financialNotice, setFinancialNotice] = useState(null);
  const [financialBusy, setFinancialBusy] = useState(false);
  const [approvalBusyId, setApprovalBusyId] = useState(null);

  const sendingRef = useRef(false);
  const loadTokenRef = useRef(0);
  const workspaceTokenRef = useRef(0);
  const statementListTokenRef = useRef(0);
  const statementDetailTokenRef = useRef(0);
  const statementPollRef = useRef(null);
  const financialTokenRef = useRef(0);

  const loadMessages = useCallback(async (conversationId) => {
    const token = ++loadTokenRef.current;
    setMessagesLoading(true);
    setChatError(null);

    try {
      const data = await api.getMessages(conversationId);
      if (token === loadTokenRef.current) {
        setMessages(data.messages);
      }
      return data.messages;
    } catch (error) {
      if (token === loadTokenRef.current) {
        setMessages([]);
        setChatError(messageFor(error));
      }
      throw error;
    } finally {
      if (token === loadTokenRef.current) {
        setMessagesLoading(false);
      }
    }
  }, []);

  const applyStatementError = useCallback((error) => {
    if (isExpiredSession(error)) {
      setStatus("unauthenticated");
      return;
    }
    setStatementsError(messageFor(error));
  }, []);

  const upsertStatement = useCallback((statement) => {
    setStatements((previous) => {
      const summary = { ...statement };
      delete summary.transactions;
      delete summary.categories;
      const exists = previous.some((item) => item.id === summary.id);
      if (exists) {
        return previous.map((item) =>
          item.id === summary.id ? summary : item,
        );
      }
      return [summary, ...previous];
    });
  }, []);

  const stopStatementPolling = useCallback(() => {
    if (statementPollRef.current) {
      clearTimeout(statementPollRef.current);
      statementPollRef.current = null;
    }
  }, []);

  const beginStatementPolling = useCallback(
    (statementId) => {
      stopStatementPolling();
      const token = statementDetailTokenRef.current;
      setStatementLoading(true);

      const tick = async () => {
        statementPollRef.current = null;
        if (token !== statementDetailTokenRef.current) return;

        try {
          const data = await api.getStatement(statementId);
          if (token !== statementDetailTokenRef.current) return;

          setActiveStatement((current) =>
            current && current.id === statementId ? data.statement : current,
          );
          upsertStatement(data.statement);

          if (statementNeedsProcessing(data.statement.status)) {
            statementPollRef.current = setTimeout(tick, 1500);
          } else {
            setStatementLoading(false);
          }
        } catch (error) {
          if (token !== statementDetailTokenRef.current) return;
          setStatementLoading(false);
          applyStatementError(error);
        }
      };

      // Processing starts asynchronously; give it a moment before the first poll.
      statementPollRef.current = setTimeout(tick, 1200);
    },
    [applyStatementError, stopStatementPolling, upsertStatement],
  );

  const loadStatements = useCallback(async () => {
    const token = ++statementListTokenRef.current;
    setStatementsLoading(true);
    setStatementsError(null);

    try {
      const data = await api.getStatements();
      if (token === statementListTokenRef.current) {
        setStatements(data.statements);
      }
      return data.statements;
    } catch (error) {
      if (token === statementListTokenRef.current) applyStatementError(error);
      return null;
    } finally {
      if (token === statementListTokenRef.current) setStatementsLoading(false);
    }
  }, [applyStatementError]);

  const closeStatement = useCallback(() => {
    statementDetailTokenRef.current += 1;
    stopStatementPolling();
    setActiveStatementId(null);
    setActiveStatement(null);
    setStatementLoading(false);
    setStatementNotice(null);
    setStatementsError(null);
  }, [stopStatementPolling]);

  const openStatement = useCallback(
    async (statementId) => {
      stopStatementPolling();
      const token = ++statementDetailTokenRef.current;
      setActiveStatementId(statementId);
      setActiveStatement(null);
      setStatementLoading(true);
      setStatementsError(null);
      setStatementNotice(null);

      try {
        const data = await api.getStatement(statementId);
        if (token !== statementDetailTokenRef.current) return null;

        setActiveStatement(data.statement);
        upsertStatement(data.statement);

        if (statementNeedsProcessing(data.statement.status)) {
          beginStatementPolling(statementId);
        } else {
          setStatementLoading(false);
        }
        return data.statement;
      } catch (error) {
        if (token === statementDetailTokenRef.current) {
          setActiveStatementId(null);
          setActiveStatement(null);
          setStatementLoading(false);
          applyStatementError(error);
        }
        return null;
      }
    },
    [
      applyStatementError,
      beginStatementPolling,
      stopStatementPolling,
      upsertStatement,
    ],
  );

  const adoptStatement = useCallback(
    (statement) => {
      statementDetailTokenRef.current += 1;
      stopStatementPolling();
      setActiveStatementId(statement.id);
      setActiveStatement(statement);
      upsertStatement(statement);
      if (statementNeedsProcessing(statement.status)) {
        beginStatementPolling(statement.id);
      } else {
        setStatementLoading(false);
      }
    },
    [beginStatementPolling, stopStatementPolling, upsertStatement],
  );

  const uploadStatement = useCallback(
    async (file, password) => {
      setStatementBusy(true);
      setStatementsError(null);
      setStatementNotice(null);

      try {
        const data = await api.uploadStatement(file, password);
        adoptStatement(data.statement);
        if (data.statement.status === "password_required") {
          setStatementNotice(
            "This PDF is password-protected. Enter its password to continue.",
          );
        }
        return data.statement;
      } catch (error) {
        applyStatementError(error);
        return null;
      } finally {
        setStatementBusy(false);
      }
    },
    [adoptStatement, applyStatementError],
  );

  const submitStatementPassword = useCallback(
    async (statementId, password) => {
      setStatementBusy(true);
      setStatementsError(null);
      setStatementNotice(null);

      try {
        const data = await api.submitStatementPassword(statementId, password);
        adoptStatement(data.statement);
        if (data.statement.status === "needs_review") {
          setStatementNotice(
            "Statement unlocked. Review the extracted transactions before importing.",
          );
        }
        return data.statement;
      } catch (error) {
        applyStatementError(error);
        return null;
      } finally {
        setStatementBusy(false);
      }
    },
    [adoptStatement, applyStatementError],
  );

  const updateStatementTransaction = useCallback(
    async (statementId, transactionId, input) => {
      setStatementBusy(true);
      setStatementsError(null);

      try {
        const data = await api.updateStatementTransaction(
          statementId,
          transactionId,
          input,
        );
        setActiveStatement((current) => {
          if (!current || current.id !== statementId) return current;
          return {
            ...current,
            transactions: current.transactions.map((row) =>
              row.id === transactionId ? data.transaction : row,
            ),
          };
        });

        // Flag and duplicate counters are derived on the server, so refresh the
        // summary without blocking the edited row from rendering.
        try {
          const refreshed = await api.getStatement(statementId);
          setActiveStatement((current) =>
            current && current.id === statementId
              ? refreshed.statement
              : current,
          );
          upsertStatement(refreshed.statement);
        } catch {
          // The row edit succeeded; a stale summary is preferable to an error.
        }

        return data.transaction;
      } catch (error) {
        applyStatementError(error);
        return null;
      } finally {
        setStatementBusy(false);
      }
    },
    [applyStatementError, upsertStatement],
  );

  const confirmStatement = useCallback(
    async (statementId) => {
      setStatementBusy(true);
      setStatementsError(null);
      setStatementNotice(null);

      try {
        const result = await api.confirmStatement(statementId);
        statementDetailTokenRef.current += 1;
        stopStatementPolling();
        setActiveStatement(result.statement);
        upsertStatement(result.statement);
        setStatementLoading(false);

        if (result.alreadyImported) {
          setStatementNotice("This statement was already imported.");
        } else {
          const imported = result.statement.importedCount;
          const skipped = result.duplicatesSkipped ?? 0;
          let message = `Imported ${imported} transaction${
            imported === 1 ? "" : "s"
          } into your account.`;
          if (skipped > 0) {
            message += ` ${skipped} duplicate${
              skipped === 1 ? "" : "s"
            } skipped.`;
          }
          setStatementNotice(message);
        }
        return result;
      } catch (error) {
        applyStatementError(error);
        return null;
      } finally {
        setStatementBusy(false);
      }
    },
    [applyStatementError, stopStatementPolling, upsertStatement],
  );

  const deleteStatement = useCallback(
    async (statementId) => {
      setStatementBusy(true);
      setStatementsError(null);

      try {
        await api.deleteStatement(statementId);
        setStatements((previous) =>
          previous.filter((item) => item.id !== statementId),
        );
        if (activeStatementId === statementId) {
          closeStatement();
        }
        setStatementNotice(
          "Statement import deleted. Its imported transactions were removed.",
        );
        return true;
      } catch (error) {
        applyStatementError(error);
        return false;
      } finally {
        setStatementBusy(false);
      }
    },
    [activeStatementId, applyStatementError, closeStatement],
  );

  const downloadStatement = useCallback(
    async (statementId) => {
      setStatementsError(null);
      try {
        await api.downloadStatement(statementId);
        return true;
      } catch (error) {
        applyStatementError(error);
        return false;
      }
    },
    [applyStatementError],
  );

  const resetFinancialState = useCallback(() => {
    financialTokenRef.current += 1;
    setFinancialContext(null);
    setFinancialInsights(null);
    setFinancialRecurring(null);
    setFinancialBudgets([]);
    setFinancialGoals([]);
    setFinancialCategories([]);
    setFinancialTransactions([]);
    setPendingApprovals([]);
    setFinancialLoading(false);
    setFinancialError(null);
    setFinancialNotice(null);
    setFinancialBusy(false);
    setApprovalBusyId(null);
  }, []);

  const applyFinancialError = useCallback((error) => {
    if (isExpiredSession(error)) {
      setStatus("unauthenticated");
      return;
    }
    setFinancialError(messageFor(error));
  }, []);

  const loadFinancialContext = useCallback(async () => {
    const token = ++financialTokenRef.current;
    setFinancialLoading(true);
    setFinancialError(null);

    try {
      const [
        context,
        insights,
        recurring,
        budgets,
        goals,
        categories,
        transactions,
        approvals,
      ] = await Promise.all([
        api.getFinancialContext(),
        api.getFinancialInsights(),
        api.getRecurringPayments(),
        api.getBudgets({ limit: 6 }),
        api.getSavingsGoals(),
        api.getFinancialCategories(),
        api.getFinancialTransactions({ period: "last_30_days", limit: 8 }),
        api.getToolApprovals({ status: "pending", limit: 20 }),
      ]);
      if (token !== financialTokenRef.current) return false;

      setFinancialContext(context);
      setFinancialInsights(insights);
      setFinancialRecurring(recurring);
      setFinancialBudgets(budgets?.budgets ?? []);
      setFinancialGoals(goals?.goals ?? []);
      setFinancialCategories(categories?.categories ?? []);
      setFinancialTransactions(transactions?.transactions ?? []);
      setPendingApprovals(approvals?.approvals ?? []);
      return true;
    } catch (error) {
      if (token === financialTokenRef.current) applyFinancialError(error);
      return false;
    } finally {
      if (token === financialTokenRef.current) setFinancialLoading(false);
    }
  }, [applyFinancialError]);

  const refreshPendingApprovals = useCallback(async () => {
    try {
      const data = await api.getToolApprovals({ status: "pending", limit: 20 });
      setPendingApprovals(data?.approvals ?? []);
    } catch (error) {
      if (isExpiredSession(error)) setStatus("unauthenticated");
    }
  }, []);

  const correctFinancialTransaction = useCallback(
    async (transactionId, categoryId) => {
      setFinancialBusy(true);
      setFinancialError(null);
      setFinancialNotice(null);

      try {
        const result = await api.correctTransactionCategory(transactionId, {
          categoryId,
          confirmed: true,
        });
        setFinancialNotice(
          `Category updated${
            result.category?.name ? ` to ${result.category.name}` : ""
          }. Finora will remember this merchant correction.`,
        );
        await loadFinancialContext();
        return result;
      } catch (error) {
        applyFinancialError(error);
        return null;
      } finally {
        setFinancialBusy(false);
      }
    },
    [applyFinancialError, loadFinancialContext],
  );

  const decideFinancialApproval = useCallback(
    async (approvalId, decision) => {
      setApprovalBusyId(approvalId);
      setFinancialError(null);
      setFinancialNotice(null);

      try {
        const result =
          decision === "approve"
            ? await api.approveToolApproval(approvalId)
            : await api.rejectToolApproval(approvalId);

        setPendingApprovals((previous) =>
          previous.filter((approval) => approval.id !== approvalId),
        );

        const message = result?.message;
        if (message && message.conversationId === activeConversationId) {
          setMessages((previous) =>
            previous.some((item) => item.id === message.id)
              ? previous
              : [...previous, message],
          );
        }

        setFinancialNotice(
          decision === "approve"
            ? "Approved action completed. The financial context has been refreshed."
            : "Action rejected. No financial changes were made.",
        );

        if (decision === "approve") {
          await loadFinancialContext();
        }
        return result;
      } catch (error) {
        if (
          error instanceof ApiError &&
          ["APPROVAL_NOT_PENDING", "APPROVAL_EXPIRED"].includes(error.code)
        ) {
          setPendingApprovals((previous) =>
            previous.filter((approval) => approval.id !== approvalId),
          );
          setFinancialNotice(error.message);
        } else {
          applyFinancialError(error);
        }
        return null;
      } finally {
        setApprovalBusyId(null);
      }
    },
    [activeConversationId, applyFinancialError, loadFinancialContext],
  );

  const loadWorkspace = useCallback(async () => {
    const token = ++workspaceTokenRef.current;
    loadTokenRef.current += 1;
    statementListTokenRef.current += 1;
    statementDetailTokenRef.current += 1;
    if (statementPollRef.current) {
      clearTimeout(statementPollRef.current);
      statementPollRef.current = null;
    }
    setActiveConversationId(null);
    setMessages([]);
    setStatements([]);
    setStatementsLoading(false);
    setStatementsError(null);
    setStatementNotice(null);
    setActiveStatementId(null);
    setActiveStatement(null);
    setStatementLoading(false);
    setStatementBusy(false);
    resetFinancialState();

    const list = await api.getConversations();
    if (token !== workspaceTokenRef.current) return;

    setConversations(list.conversations);

    if (list.conversations.length === 0) {
      setMessagesLoading(false);
      setStatus("ready");
      return;
    }

    const first = list.conversations[0];
    setActiveConversationId(first.id);
    setMessagesLoading(true);

    try {
      const data = await api.getMessages(first.id);
      if (token === workspaceTokenRef.current) {
        setMessages(data.messages);
      }
    } catch (error) {
      if (token === workspaceTokenRef.current) {
        setChatError(messageFor(error));
      }
    } finally {
      if (token === workspaceTokenRef.current) {
        setMessagesLoading(false);
        setStatus("ready");
      }
    }
  }, [resetFinancialState]);

  const bootstrap = useCallback(async () => {
    setStatus("checking");
    setBootError(null);

    try {
      const session = await refreshSession();
      setUser(session.user);
      await loadWorkspace();
    } catch (error) {
      if (isExpiredSession(error)) {
        setUser(null);
        setStatus("unauthenticated");
        return;
      }
      setBootError(messageFor(error));
      setStatus("error");
    }
  }, [loadWorkspace]);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const authenticate = useCallback(
    async (action) => {
      setAuthLoading(true);
      setAuthError(null);

      try {
        const session = await action();
        setUser(session.user);
        await loadWorkspace();
        return true;
      } catch (error) {
        if (isExpiredSession(error) && error.code !== "INVALID_CREDENTIALS") {
          setUser(null);
          setStatus("unauthenticated");
        }
        setAuthError(messageFor(error));
        return false;
      } finally {
        setAuthLoading(false);
      }
    },
    [loadWorkspace],
  );

  const login = useCallback(
    (email, password) => authenticate(() => api.login({ email, password })),
    [authenticate],
  );

  const register = useCallback(
    (input) => authenticate(() => api.register(input)),
    [authenticate],
  );

  const logout = useCallback(async () => {
    setAuthLoading(true);
    setChatError(null);
    try {
      await api.logout();
    } catch {
      // The local state is cleared regardless of server availability.
    } finally {
      workspaceTokenRef.current += 1;
      loadTokenRef.current += 1;
      statementListTokenRef.current += 1;
      statementDetailTokenRef.current += 1;
      if (statementPollRef.current) {
        clearTimeout(statementPollRef.current);
        statementPollRef.current = null;
      }
      setUser(null);
      setConversations([]);
      setActiveConversationId(null);
      setMessages([]);
      setMessagesLoading(false);
      setSending(false);
      sendingRef.current = false;
      setStatements([]);
      setStatementsLoading(false);
      setStatementsError(null);
      setStatementNotice(null);
      setActiveStatementId(null);
      setActiveStatement(null);
      setStatementLoading(false);
      setStatementBusy(false);
      resetFinancialState();
      setAuthError(null);
      setAuthLoading(false);
      setStatus("unauthenticated");
    }
  }, [resetFinancialState]);

  const selectConversation = useCallback(
    (conversationId) => {
      if (sendingRef.current || conversationId === activeConversationId) return;
      setActiveConversationId(conversationId);
      setMessages([]);
      void loadMessages(conversationId).catch((error) => {
        if (isExpiredSession(error)) setStatus("unauthenticated");
      });
    },
    [activeConversationId, loadMessages],
  );

  const startNewConversation = useCallback(() => {
    if (sendingRef.current) return;
    loadTokenRef.current += 1;
    setActiveConversationId(null);
    setMessages([]);
    setMessagesLoading(false);
    setChatError(null);
  }, []);

  const reloadActiveConversation = useCallback(() => {
    if (!activeConversationId || sendingRef.current) return;
    void loadMessages(activeConversationId).catch((error) => {
      if (isExpiredSession(error)) setStatus("unauthenticated");
    });
  }, [activeConversationId, loadMessages]);

  const sendMessage = useCallback(
    async (rawContent) => {
      const content = rawContent.trim();
      if (!content || sendingRef.current) return false;

      sendingRef.current = true;
      setSending(true);
      setChatError(null);

      let conversationId = activeConversationId;
      let createdConversation = false;
      const optimisticId = pendingId();

      try {
        if (!conversationId) {
          const data = await api.createConversation();
          conversationId = data.conversation.id;
          createdConversation = true;
          setConversations((previous) => [data.conversation, ...previous]);
          setActiveConversationId(conversationId);
          setMessages([]);
        }

        setMessages((previous) => [
          ...previous,
          {
            id: optimisticId,
            conversationId,
            role: "user",
            content,
            metadata: null,
            createdAt: new Date().toISOString(),
          },
        ]);

        const data = await api.addMessage(conversationId, content);

        setMessages((previous) => [
          ...previous.filter((message) => message.id !== optimisticId),
          data.message,
          ...(data.assistantMessage ? [data.assistantMessage] : []),
        ]);
        setConversations((previous) => [
          data.conversation,
          ...previous.filter(
            (conversation) => conversation.id !== data.conversation.id,
          ),
        ]);
        setActiveConversationId(data.conversation.id);
        // An agent turn may have created a pending write approval. Refresh the
        // queue without delaying the assistant reply.
        void refreshPendingApprovals();
        return true;
      } catch (error) {
        let resynced = false;

        // The backend commits the user message before invoking the agent, so a
        // failed turn can still leave a persisted user message. Re-read the
        // conversation instead of assuming the optimistic message was lost.
        if (conversationId && !isExpiredSession(error)) {
          try {
            const persisted = await loadMessages(conversationId);
            resynced = true;
            if (createdConversation && persisted.length === 0) {
              setConversations((previous) =>
                previous.filter(
                  (conversation) => conversation.id !== conversationId,
                ),
              );
              setActiveConversationId(null);
              setMessages([]);
            }
          } catch {
            resynced = false;
          }
        }

        if (!resynced) {
          setMessages((previous) =>
            previous.filter((message) => message.id !== optimisticId),
          );

          if (createdConversation) {
            setConversations((previous) =>
              previous.filter(
                (conversation) => conversation.id !== conversationId,
              ),
            );
            setActiveConversationId(null);
          }
        }

        if (isExpiredSession(error)) {
          setStatus("unauthenticated");
        } else {
          setChatError(messageFor(error));
        }
        return false;
      } finally {
        sendingRef.current = false;
        setSending(false);
      }
    },
    [activeConversationId, loadMessages, refreshPendingApprovals],
  );

  const deleteConversation = useCallback(
    async (conversationId) => {
      try {
        await api.deleteConversation(conversationId);
        setConversations((previous) =>
          previous.filter(
            (conversation) => conversation.id !== conversationId,
          ),
        );
        if (conversationId === activeConversationId) {
          loadTokenRef.current += 1;
          setActiveConversationId(null);
          setMessages([]);
        }
      } catch (error) {
        if (isExpiredSession(error)) {
          setStatus("unauthenticated");
        } else {
          setChatError(messageFor(error));
        }
      }
    },
    [activeConversationId],
  );

  return {
    status,
    bootError,
    user,
    authLoading,
    authError,
    conversations,
    activeConversationId,
    messages,
    messagesLoading,
    sending,
    chatError,
    statements,
    statementsLoading,
    statementsError,
    statementNotice,
    activeStatementId,
    activeStatement,
    statementLoading,
    statementBusy,
    financialContext,
    financialInsights,
    financialRecurring,
    financialBudgets,
    financialGoals,
    financialCategories,
    financialTransactions,
    pendingApprovals,
    financialLoading,
    financialError,
    financialNotice,
    financialBusy,
    approvalBusyId,
    bootstrap,
    login,
    register,
    logout,
    selectConversation,
    startNewConversation,
    sendMessage,
    deleteConversation,
    reloadActiveConversation,
    loadStatements,
    openStatement,
    closeStatement,
    uploadStatement,
    submitStatementPassword,
    updateStatementTransaction,
    confirmStatement,
    deleteStatement,
    downloadStatement,
    loadFinancialContext,
    refreshPendingApprovals,
    correctFinancialTransaction,
    decideFinancialApproval,
    clearAuthError: () => setAuthError(null),
    clearChatError: () => setChatError(null),
    clearStatementError: () => setStatementsError(null),
    clearStatementNotice: () => setStatementNotice(null),
    clearFinancialError: () => setFinancialError(null),
    clearFinancialNotice: () => setFinancialNotice(null),
  };
}
