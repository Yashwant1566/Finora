import { useState } from "react";
import { BrandMark, BrandWordmark } from "./Brand.jsx";
import { LockIcon } from "./icons.jsx";

const inputClass =
  "mt-1.5 block w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-faint focus:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export default function AuthScreen({
  initialMode = "login",
  onLogin,
  onRegister,
  loading,
  error,
  onSwitchMode,
}) {
  const [mode, setMode] = useState(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");

  const isRegister = mode === "register";

  const switchMode = () => {
    setMode(isRegister ? "login" : "register");
    setPassword("");
    onSwitchMode?.();
  };

  const submit = async (event) => {
    event.preventDefault();
    if (loading) return;

    if (isRegister) {
      await onRegister({
        email,
        password,
        ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
      });
      return;
    }

    await onLogin(email, password);
  };

  return (
    <div className="app-background flex min-h-dvh flex-col items-center justify-center px-6 py-10">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center">
          <BrandMark className="h-12 w-12" iconClassName="h-6 w-6" />
          <div className="mt-5">
            <BrandWordmark />
          </div>
          <p className="mt-3 max-w-xs text-sm leading-6 text-muted">
            Your private financial workspace. Conversations and preferences stay
            attached to your account.
          </p>
        </div>

        <div className="mt-8 rounded-2xl border border-line bg-panel p-6">
          <div className="flex rounded-xl border border-line bg-surface p-1">
            <button
              type="button"
              onClick={() => !isRegister || switchMode()}
              aria-pressed={!isRegister}
              className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                isRegister ? "text-muted hover:text-ink" : "bg-raised text-ink"
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => isRegister || switchMode()}
              aria-pressed={isRegister}
              className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                isRegister ? "bg-raised text-ink" : "text-muted hover:text-ink"
              }`}
            >
              Create account
            </button>
          </div>

          <form onSubmit={submit} className="mt-5 space-y-4">
            {isRegister && (
              <div>
                <label
                  htmlFor="finora-name"
                  className="text-xs font-medium text-muted"
                >
                  Display name
                </label>
                <input
                  id="finora-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  maxLength={80}
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder="How should Finora address you?"
                  className={inputClass}
                />
              </div>
            )}

            <div>
              <label
                htmlFor="finora-email"
                className="text-xs font-medium text-muted"
              >
                Email
              </label>
              <input
                id="finora-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                maxLength={320}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                className={inputClass}
              />
            </div>

            <div>
              <label
                htmlFor="finora-password"
                className="text-xs font-medium text-muted"
              >
                Password
              </label>
              <input
                id="finora-password"
                name="password"
                type="password"
                autoComplete={isRegister ? "new-password" : "current-password"}
                required
                minLength={isRegister ? 12 : 1}
                maxLength={128}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={
                  isRegister ? "At least 12 characters" : "Your password"
                }
                className={inputClass}
              />
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2.5 text-xs leading-5 text-danger"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-canvas transition-colors hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading && (
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-canvas/30 border-t-canvas" />
              )}
              {isRegister ? "Create account" : "Sign in"}
            </button>
          </form>
        </div>

        <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-[11px] leading-5 text-faint">
          <LockIcon className="h-3 w-3" />
          Argon2id password hashing · HttpOnly refresh cookies
        </p>
      </div>
    </div>
  );
}
