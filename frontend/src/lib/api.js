const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "/api").replace(/\/+$/, "");

function queryString(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export class ApiError extends Error {
  constructor(message, { status = 0, code = "REQUEST_FAILED", details } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let accessToken = null;
let csrfToken = null;
let refreshRequest = null;

export function clearAuthState() {
  accessToken = null;
  csrfToken = null;
}

function rememberSession(payload) {
  accessToken = payload?.accessToken ?? null;
  csrfToken = payload?.csrfToken ?? null;
  return payload;
}

function readCookie(name) {
  if (typeof document === "undefined") return null;
  const prefix = `${name}=`;
  const entry = document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith(prefix));
  return entry ? decodeURIComponent(entry.slice(prefix.length)) : null;
}

function currentCsrfToken() {
  return csrfToken ?? readCookie("finora_csrf");
}

function networkError(error) {
  if (error?.name === "TimeoutError" || error?.name === "AbortError") {
    return new ApiError("The request took too long. Please try again.", {
      code: "REQUEST_TIMEOUT",
    });
  }
  return new ApiError(
    "Unable to reach the FINORA service. Check that the backend is running.",
    { code: "NETWORK_ERROR" },
  );
}

async function request(
  path,
  { method = "GET", body, auth = true, retry = true, timeout = 30_000 } = {},
) {
  const headers = { accept: "application/json" };
  // Multipart uploads must let the browser set the boundary header itself.
  const isFormData =
    typeof FormData !== "undefined" && body instanceof FormData;
  if (body !== undefined && !isFormData) {
    headers["content-type"] = "application/json";
  }
  if (auth && accessToken) headers.authorization = `Bearer ${accessToken}`;

  const csrf = currentCsrfToken();
  if (csrf && method !== "GET") headers["x-csrf-token"] = csrf;

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: "include",
      headers,
      body,
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    throw networkError(error);
  }

  if (response.status === 204) return null;

  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (response.status === 401 && auth && retry) {
    try {
      await refreshSession();
      return request(path, { method, body, auth, retry: false, timeout });
    } catch {
      // Refresh failed; fall through to the original error.
    }
  }

  if (!response.ok) {
    throw new ApiError(
      payload?.error?.message ?? "The request could not be completed.",
      {
        status: response.status,
        code: payload?.error?.code ?? "REQUEST_FAILED",
        details: payload?.error?.details,
      },
    );
  }

  return payload;
}

async function requestFile(
  path,
  { auth = true, retry = true, timeout = 60_000 } = {},
) {
  const headers = { accept: "application/pdf" };
  if (auth && accessToken) headers.authorization = `Bearer ${accessToken}`;

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: "GET",
      credentials: "include",
      headers,
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    throw networkError(error);
  }

  if (response.status === 401 && auth && retry) {
    try {
      await refreshSession();
      return requestFile(path, { auth, retry: false, timeout });
    } catch {
      // Refresh failed; fall through to the original error.
    }
  }

  if (!response.ok) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    throw new ApiError(
      payload?.error?.message ?? "The statement file could not be downloaded.",
      {
        status: response.status,
        code: payload?.error?.code ?? "REQUEST_FAILED",
        details: payload?.error?.details,
      },
    );
  }

  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  return { blob, fileName: match?.[1] ?? "statement.pdf" };
}

function saveBlob({ blob, fileName }) {
  if (
    typeof document === "undefined" ||
    typeof URL?.createObjectURL !== "function"
  ) {
    return;
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function refreshSession() {
  if (!refreshRequest) {
    refreshRequest = request("/v1/auth/refresh", {
      method: "POST",
      body: JSON.stringify({}),
      auth: false,
      retry: false,
    })
      .then(rememberSession)
      .catch((error) => {
        clearAuthState();
        throw error;
      })
      .finally(() => {
        refreshRequest = null;
      });
  }
  return refreshRequest;
}

export const api = {
  register: (input) =>
    request("/v1/auth/register", {
      method: "POST",
      body: JSON.stringify(input),
      auth: false,
      retry: false,
    }).then(rememberSession),
  login: (input) =>
    request("/v1/auth/login", {
      method: "POST",
      body: JSON.stringify(input),
      auth: false,
      retry: false,
    }).then(rememberSession),
  logout: async () => {
    try {
      await request("/v1/auth/logout", {
        method: "POST",
        body: JSON.stringify({}),
        auth: false,
        retry: false,
      });
    } finally {
      clearAuthState();
    }
  },
  getProfile: () => request("/v1/users/me"),
  updateProfile: (input) =>
    request("/v1/users/me", {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  updatePreferences: (input) =>
    request("/v1/users/me/preferences", {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  changePassword: (input) =>
    request("/v1/users/me/password", {
      method: "PUT",
      body: JSON.stringify(input),
    }).then(rememberSession),
  deleteAccount: async (input) => {
    try {
      await request("/v1/users/me", {
        method: "DELETE",
        body: JSON.stringify(input),
      });
    } finally {
      clearAuthState();
    }
  },
  getConversations: () => request("/v1/conversations"),
  createConversation: () =>
    request("/v1/conversations", {
      method: "POST",
      body: JSON.stringify({}),
    }),
  getMessages: (conversationId) =>
    request(`/v1/conversations/${conversationId}/messages`),
  addMessage: (conversationId, content) =>
    request(`/v1/conversations/${conversationId}/messages`, {
      method: "POST",
      body: JSON.stringify({ content }),
    }),
  renameConversation: (conversationId, title) =>
    request(`/v1/conversations/${conversationId}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    }),
  deleteConversation: (conversationId) =>
    request(`/v1/conversations/${conversationId}`, { method: "DELETE" }),
  getStatements: () => request("/v1/statements"),
  getStatement: (statementId) => request(`/v1/statements/${statementId}`),
  uploadStatement: (file, password) => {
    const form = new FormData();
    form.append("file", file, file.name);
    if (password) form.append("password", password);
    return request("/v1/statements", {
      method: "POST",
      body: form,
      // OCR of a scanned statement can take well over the default timeout.
      timeout: 180_000,
    });
  },
  submitStatementPassword: (statementId, password) =>
    request(`/v1/statements/${statementId}/password`, {
      method: "POST",
      body: JSON.stringify({ password }),
      timeout: 180_000,
    }),
  updateStatementTransaction: (statementId, transactionId, input) =>
    request(
      `/v1/statements/${statementId}/transactions/${transactionId}`,
      {
        method: "PATCH",
        body: JSON.stringify(input),
      },
    ),
  confirmStatement: (statementId) =>
    request(`/v1/statements/${statementId}/confirm`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  deleteStatement: (statementId) =>
    request(`/v1/statements/${statementId}`, { method: "DELETE" }),
  downloadStatement: async (statementId) => {
    const file = await requestFile(`/v1/statements/${statementId}/file`);
    saveBlob(file);
    return file;
  },
  getFinancialContext: () => request("/v1/financial/context"),
  getFinancialCategories: () => request("/v1/financial/categories"),
  getFinancialTransactions: ({ period = "current_month", limit = 20 } = {}) =>
    request(
      `/v1/financial/transactions${queryString({ period, limit })}`,
    ),
  correctTransactionCategory: (transactionId, { categoryId, confirmed = true }) =>
    request(`/v1/financial/transactions/${transactionId}/category`, {
      method: "PATCH",
      body: JSON.stringify({
        category_id: categoryId,
        confirmed,
      }),
    }),
  getFinancialSpending: (period = "current_month") =>
    request(`/v1/financial/analytics/spending${queryString({ period })}`),
  getFinancialOverview: () => request("/v1/financial/analytics/overview"),
  getFinancialInsights: () => request("/v1/financial/insights"),
  getRecurringPayments: ({ lookbackMonths = 6, includeIncome = true } = {}) =>
    request(
      `/v1/financial/recurring${queryString({
        lookback_months: lookbackMonths,
        include_income: includeIncome,
      })}`,
    ),
  getBudgets: ({ limit = 12 } = {}) =>
    request(`/v1/financial/budgets${queryString({ limit })}`),
  getBudgetStatus: ({ budgetId, month } = {}) =>
    request(
      `/v1/financial/budgets/status${queryString({
        budget_id: budgetId,
        month,
      })}`,
    ),
  createBudget: (input) =>
    request("/v1/financial/budgets", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateBudget: (budgetId, input) =>
    request(`/v1/financial/budgets/${budgetId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  archiveBudget: (budgetId) =>
    request(`/v1/financial/budgets/${budgetId}/archive`, {
      method: "POST",
      body: JSON.stringify({ confirmed: true }),
    }),
  getSavingsGoals: ({ status } = {}) =>
    request(`/v1/financial/savings-goals${queryString({ status })}`),
  getSavingsGoal: (goalId) => request(`/v1/financial/savings-goals/${goalId}`),
  createSavingsGoal: (input) =>
    request("/v1/financial/savings-goals", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateSavingsGoal: (goalId, input) =>
    request(`/v1/financial/savings-goals/${goalId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  getToolApprovals: ({ status = "pending", conversationId, limit = 20 } = {}) =>
    request(
      `/v1/tool-approvals${queryString({
        status,
        conversation_id: conversationId,
        limit,
      })}`,
    ),
  approveToolApproval: (approvalId) =>
    request(`/v1/tool-approvals/${approvalId}/approve`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  rejectToolApproval: (approvalId) =>
    request(`/v1/tool-approvals/${approvalId}/reject`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
};
