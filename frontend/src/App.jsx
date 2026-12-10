import { useEffect, useState } from "react";
import AuthScreen from "./components/AuthScreen.jsx";
import ChatView from "./components/ChatView.jsx";
import LandingPage from "./components/LandingPage.jsx";
import Sidebar from "./components/Sidebar.jsx";
import StatementsView from "./components/statements/StatementsView.jsx";
import { BrandMark, BrandWordmark } from "./components/Brand.jsx";
import { useFinora } from "./hooks/useFinora.js";
import {
  APP_PATH,
  isAppPath,
  navigate,
  usePathname,
} from "./lib/navigation.js";

function BootScreen() {
  return (
    <div className="app-background flex h-dvh flex-col items-center justify-center px-6">
      <BrandMark className="h-12 w-12" iconClassName="h-6 w-6" />
      <p className="mt-5 text-sm text-muted">Restoring your private workspace</p>
      <span className="mt-3 h-4 w-4 animate-spin rounded-full border border-line-strong border-t-accent" />
    </div>
  );
}

function BootError({ message, onRetry }) {
  return (
    <div className="app-background flex h-dvh flex-col items-center justify-center px-6">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 text-center">
        <BrandWordmark compact />
        <h1 className="mt-5 text-lg font-medium text-ink">
          Finora couldn&apos;t start
        </h1>
        <p
          role="alert"
          className="mt-2 text-sm leading-6 text-muted"
        >
          {message}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-5 w-full rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-canvas transition-colors hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Try again
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const finora = useFinora();
  const pathname = usePathname();
  const appRoute = isAppPath(pathname);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [financialOpen, setFinancialOpen] = useState(false);
  const [view, setView] = useState("chat");

  useEffect(() => {
    if (!appRoute && pathname !== "/") {
      navigate("/", { replace: true });
    }
  }, [appRoute, pathname]);

  useEffect(() => {
    if (appRoute && finora.status === "ready" && window.location.search) {
      window.history.replaceState({}, "", APP_PATH);
    }
  }, [appRoute, finora.status]);

  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") setSidebarOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sidebarOpen]);

  useEffect(() => {
    if (!financialOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") setFinancialOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [financialOpen]);

  const openApp = (mode = null) => {
    navigate(mode ? `${APP_PATH}?mode=${mode}` : APP_PATH);
  };

  const handleLogout = async () => {
    await finora.logout();
    navigate("/");
  };

  const authMode =
    new URLSearchParams(window.location.search).get("mode") === "register"
      ? "register"
      : "login";

  if (!appRoute) {
    return (
      <LandingPage
        authenticated={finora.status === "ready"}
        onGetStarted={() =>
          openApp(finora.status === "ready" ? null : "register")
        }
        onSignIn={() => openApp("login")}
      />
    );
  }

  if (finora.status === "checking") {
    return <BootScreen />;
  }

  if (finora.status === "unauthenticated") {
    return (
      <AuthScreen
        initialMode={authMode}
        onLogin={finora.login}
        onRegister={finora.register}
        loading={finora.authLoading}
        error={finora.authError}
        onSwitchMode={finora.clearAuthError}
      />
    );
  }

  if (finora.status === "error") {
    return <BootError message={finora.bootError} onRetry={finora.bootstrap} />;
  }

  const activeConversation =
    finora.conversations.find(
      (conversation) => conversation.id === finora.activeConversationId,
    ) ?? null;

  const selectConversation = (conversationId) => {
    setView("chat");
    finora.selectConversation(conversationId);
    setSidebarOpen(false);
  };

  const startNewConversation = () => {
    setView("chat");
    finora.startNewConversation();
    setSidebarOpen(false);
  };

  const openStatements = () => {
    setView("statements");
    setSidebarOpen(false);
    setFinancialOpen(false);
    void finora.loadStatements();
  };

  const openChat = () => {
    setView("chat");
    setSidebarOpen(false);
  };

  const toggleFinancial = () => {
    const next = !financialOpen;
    setFinancialOpen(next);
    if (next) void finora.loadFinancialContext();
  };

  return (
    <div className="app-background flex h-dvh overflow-hidden">
      <aside
        aria-label="Workspace navigation"
        className="hidden w-[280px] shrink-0 border-r border-line md:block"
      >
        <Sidebar
          conversations={finora.conversations}
          activeConversationId={finora.activeConversationId}
          onNewConversation={startNewConversation}
          onSelectConversation={selectConversation}
          onLogout={handleLogout}
          user={finora.user}
          disabled={finora.sending}
          activeView={view}
          onSelectChat={openChat}
          onSelectStatements={openStatements}
        />
      </aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setSidebarOpen(false)}
            className="absolute inset-0 bg-black/65"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Workspace navigation"
            className="absolute inset-y-0 left-0 w-[min(86vw,20rem)] border-r border-line shadow-2xl"
          >
            <Sidebar
              conversations={finora.conversations}
              activeConversationId={finora.activeConversationId}
              onNewConversation={startNewConversation}
              onSelectConversation={selectConversation}
              onClose={() => setSidebarOpen(false)}
              onLogout={handleLogout}
              user={finora.user}
              disabled={finora.sending}
              activeView={view}
              onSelectChat={openChat}
              onSelectStatements={openStatements}
            />
          </div>
        </div>
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        {view === "statements" ? (
          <StatementsView
            statements={finora.statements}
            statementsLoading={finora.statementsLoading}
            statementsError={finora.statementsError}
            statementNotice={finora.statementNotice}
            activeStatementId={finora.activeStatementId}
            activeStatement={finora.activeStatement}
            statementLoading={finora.statementLoading}
            statementBusy={finora.statementBusy}
            onOpenSidebar={() => setSidebarOpen(true)}
            onRefresh={finora.loadStatements}
            onOpenStatement={finora.openStatement}
            onCloseStatement={finora.closeStatement}
            onUpload={finora.uploadStatement}
            onSubmitPassword={finora.submitStatementPassword}
            onUpdateTransaction={finora.updateStatementTransaction}
            onConfirm={finora.confirmStatement}
            onDelete={finora.deleteStatement}
            onDownload={finora.downloadStatement}
            onDismissError={finora.clearStatementError}
            onDismissNotice={finora.clearStatementNotice}
          />
        ) : (
          <ChatView
            conversation={activeConversation}
            messages={finora.messages}
            messagesLoading={finora.messagesLoading}
            sending={finora.sending}
            chatError={finora.chatError}
            onSend={finora.sendMessage}
            onOpenSidebar={() => setSidebarOpen(true)}
            onReload={
              finora.activeConversationId
                ? finora.reloadActiveConversation
                : undefined
            }
            onDismissError={finora.clearChatError}
            financialOpen={financialOpen}
            onToggleFinancial={toggleFinancial}
            pendingApprovals={finora.pendingApprovals}
            financialContext={finora.financialContext}
            financialInsights={finora.financialInsights}
            financialRecurring={finora.financialRecurring}
            financialBudgets={finora.financialBudgets}
            financialGoals={finora.financialGoals}
            financialCategories={finora.financialCategories}
            financialTransactions={finora.financialTransactions}
            financialLoading={finora.financialLoading}
            financialError={finora.financialError}
            financialNotice={finora.financialNotice}
            financialBusy={finora.financialBusy}
            approvalBusyId={finora.approvalBusyId}
            onRefreshFinancial={finora.loadFinancialContext}
            onApproveFinancial={(approvalId) =>
              finora.decideFinancialApproval(approvalId, "approve")
            }
            onRejectFinancial={(approvalId) =>
              finora.decideFinancialApproval(approvalId, "reject")
            }
            onCorrectCategory={finora.correctFinancialTransaction}
            onDismissFinancialError={finora.clearFinancialError}
            onDismissFinancialNotice={finora.clearFinancialNotice}
          />
        )}
      </main>
    </div>
  );
}
