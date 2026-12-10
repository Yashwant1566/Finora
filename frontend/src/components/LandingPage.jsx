import {
  ArrowRightIcon,
  ArrowUpIcon,
  CheckIcon,
  DocumentIcon,
  LockIcon,
  MessageIcon,
  SparkleIcon,
  UploadIcon,
} from "./icons.jsx";
import { BrandMark } from "./Brand.jsx";

const primaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3 text-sm font-medium text-canvas transition-colors hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const secondaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-surface/60 px-5 py-3 text-sm font-medium text-ink transition-colors hover:border-line-strong hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export default function LandingPage({
  authenticated = false,
  onGetStarted = () => {},
  onSignIn = () => {},
}) {
  return (
    <div id="top" className="min-h-dvh bg-canvas text-ink">
      <header className="sticky top-0 z-40 border-b border-line/80 bg-canvas/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
          <a
            href="#top"
            aria-label="Finora home"
            className="flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
          >
            <BrandMark className="h-8 w-8" iconClassName="h-5 w-5" />
            <span className="text-[15px] font-semibold tracking-[-0.01em]">
              Finora
            </span>
          </a>

          <nav
            aria-label="Landing navigation"
            className="hidden items-center gap-7 md:flex"
          >
            <a
              href="#product"
              className="text-xs font-medium text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
            >
              Product
            </a>
            <a
              href="#how-it-works"
              className="text-xs font-medium text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
            >
              How it works
            </a>
            <a
              href="#security"
              className="text-xs font-medium text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
            >
              Security
            </a>
          </nav>

          <div className="flex items-center gap-2">
            {!authenticated && (
              <button
                type="button"
                onClick={onSignIn}
                className="hidden rounded-xl px-2.5 py-2.5 text-xs font-medium text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent min-[360px]:inline-flex sm:px-3.5"
              >
                Sign in
              </button>
            )}
            <button
              type="button"
              onClick={onGetStarted}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-xs font-medium text-canvas transition-colors hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:px-5 sm:text-sm"
            >
              {authenticated ? "Open Finora" : "Get started"}
              <ArrowRightIcon className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden">
          <div
            className="landing-grid pointer-events-none absolute inset-0"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute -top-56 left-1/2 h-[36rem] w-[64rem] -translate-x-1/2 rounded-full bg-accent/10 blur-3xl"
            aria-hidden="true"
          />
          <div className="relative mx-auto grid max-w-7xl gap-16 px-5 pb-20 pt-16 sm:px-8 sm:pt-24 lg:grid-cols-[1.02fr_0.98fr] lg:items-center lg:gap-12 lg:pb-28">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-accent/20 bg-accent/10 px-3 py-1.5 text-[11px] font-medium tracking-wide text-accent">
                <SparkleIcon className="h-3.5 w-3.5" />
                AI financial workspace
              </p>

              <h1 className="mt-6 max-w-xl text-[2.8rem] font-semibold leading-[1.02] tracking-[-0.045em] text-ink sm:text-6xl">
                Ask your money <span className="text-accent">anything.</span>
              </h1>

              <p className="mt-5 max-w-lg text-base leading-7 text-muted sm:text-lg sm:leading-8">
                Finora turns bank statements into a private, queryable financial
                history. Understand your spending, spot patterns, and plan ahead
                — in plain English.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={onGetStarted}
                  className={primaryButton}
                >
                  {authenticated ? "Open Finora" : "Get started"}
                  <ArrowRightIcon className="h-4 w-4" />
                </button>
                <a href="#how-it-works" className={secondaryButton}>
                  See how it works
                </a>
              </div>

              <ul className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-xs text-faint">
                {[
                  "No bank login",
                  "Encrypted statements",
                  "Read-only AI access",
                ].map((item) => (
                  <li key={item} className="flex items-center gap-1.5">
                    <CheckIcon className="h-3.5 w-3.5 text-accent" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <HeroPreview />
          </div>
        </section>

        <section
          id="product"
          aria-labelledby="product-heading"
          className="scroll-mt-24 border-t border-line/70 py-20 sm:py-24"
        >
          <div className="mx-auto max-w-7xl px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-accent">
                Product
              </p>
              <h2
                id="product-heading"
                className="mt-4 text-3xl font-semibold tracking-[-0.035em] text-ink sm:text-4xl"
              >
                Less dashboard. More answers.
              </h2>
              <p className="mt-4 text-base leading-7 text-muted">
                Most finance apps show you charts and leave the interpretation
                to you. Finora starts with the question you actually have.
              </p>
            </div>

            <div className="mt-10 grid gap-4 md:grid-cols-3">
              <FeatureCard
                icon={<MessageIcon className="h-5 w-5" />}
                title="Ask in plain English"
                description="Biggest transaction? Food spend last month? Am I on track? Finora queries your confirmed transactions and answers with the numbers behind them."
              />
              <FeatureCard
                icon={<DocumentIcon className="h-5 w-5" />}
                title="Every statement, accounted for"
                description="Upload a PDF. Finora extracts transactions, handles scanned statements with OCR, removes duplicates, and keeps your history organized."
              />
              <FeatureCard
                icon={<LockIcon className="h-5 w-5" />}
                title="Act with approval"
                description="Create budgets and savings goals through the chat. Every change waits for your explicit approval before it runs."
              />
            </div>
          </div>
        </section>

        <section
          id="how-it-works"
          aria-labelledby="how-heading"
          className="scroll-mt-24 border-t border-line/70 bg-panel/30 py-20 sm:py-24"
        >
          <div className="mx-auto grid max-w-7xl gap-12 px-5 sm:px-8 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-accent">
                How it works
              </p>
              <h2
                id="how-heading"
                className="mt-4 text-3xl font-semibold tracking-[-0.035em] text-ink sm:text-4xl"
              >
                From PDF to answer in three steps.
              </h2>
              <p className="mt-4 text-base leading-7 text-muted">
                No bank credentials. No screen scraping. Just the statement you
                already have.
              </p>
            </div>

            <ol className="space-y-3">
              <Step
                number="01"
                icon={<UploadIcon className="h-4.5 w-4.5" />}
                title="Upload a statement"
                description="Drop in a PDF from your bank. It is encrypted before it touches storage."
              />
              <Step
                number="02"
                icon={<MessageIcon className="h-4.5 w-4.5" />}
                title="Ask anything"
                description="Finora reads only your confirmed transactions and answers with transaction-level detail."
              />
              <Step
                number="03"
                icon={<CheckIcon className="h-4.5 w-4.5" />}
                title="Decide what's next"
                description="Set a budget or savings goal. Nothing changes until you approve it."
              />
            </ol>
          </div>
        </section>

        <section
          id="security"
          aria-labelledby="security-heading"
          className="scroll-mt-24 border-t border-line/70 py-20 sm:py-24"
        >
          <div className="mx-auto max-w-7xl px-5 sm:px-8">
            <div className="rounded-3xl border border-line bg-panel/60 p-6 sm:p-10 lg:p-12">
              <div className="grid gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-accent">
                    Security
                  </p>
                  <h2
                    id="security-heading"
                    className="mt-4 text-3xl font-semibold tracking-[-0.035em] text-ink sm:text-4xl"
                  >
                    Private by design. Read-only by default.
                  </h2>
                  <p className="mt-4 text-base leading-7 text-muted">
                    Finora is built so the AI can analyze your money without
                    ever having the power to move it.
                  </p>
                  <p className="mt-6 inline-flex items-center gap-2 rounded-full border border-accent/20 bg-accent/10 px-3 py-1.5 text-[11px] text-accent">
                    <LockIcon className="h-3.5 w-3.5" />
                    Your data stays scoped to your account
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <SecurityItem
                    title="Read-only analytics"
                    description="The agent queries a SELECT-only database role. It cannot write, alter, or delete financial records."
                  />
                  <SecurityItem
                    title="Encrypted at rest"
                    description="Statement files and account numbers are protected with AES-256-GCM encryption."
                  />
                  <SecurityItem
                    title="Scoped to you"
                    description="Every tool call is bound to your authenticated user ID. No cross-account access."
                  />
                  <SecurityItem
                    title="Approval-first writes"
                    description="Budgets and goals require an explicit, backend-issued approval before execution."
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="faq-heading"
          className="border-t border-line/70 py-20 sm:py-24"
        >
          <div className="mx-auto max-w-7xl px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-accent">
                Questions
              </p>
              <h2
                id="faq-heading"
                className="mt-4 text-3xl font-semibold tracking-[-0.035em] text-ink sm:text-4xl"
              >
                The short answers.
              </h2>
            </div>

            <div className="mt-8 grid gap-4 md:grid-cols-3">
              <FaqItem
                question="Do I need to connect my bank?"
                answer="No. Upload a PDF statement and Finora extracts the transactions for you."
              />
              <FaqItem
                question="Can Finora move my money?"
                answer="No. It has no payment or transfer tools, and the AI reads financial records through a read-only role."
              />
              <FaqItem
                question="What does the AI actually see?"
                answer="Only the confirmed transactions and aggregates needed to answer your question. Statement PDFs and passwords never enter the model context."
              />
            </div>
          </div>
        </section>

        <section className="border-t border-line/70 py-20 sm:py-24">
          <div className="mx-auto max-w-4xl px-5 text-center sm:px-8">
            <BrandMark className="mx-auto h-12 w-12" iconClassName="h-6 w-6" />
            <h2 className="mt-6 text-3xl font-semibold tracking-[-0.035em] text-ink sm:text-4xl">
              Your statements already have the answers.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-base leading-7 text-muted">
              Upload once, then ask anything. Finora keeps the numbers grounded
              and the decisions in your hands.
            </p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <button
                type="button"
                onClick={onGetStarted}
                className={primaryButton}
              >
                {authenticated ? "Open Finora" : "Create your account"}
                <ArrowRightIcon className="h-4 w-4" />
              </button>
              {!authenticated && (
                <button
                  type="button"
                  onClick={onSignIn}
                  className={secondaryButton}
                >
                  Sign in
                </button>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-panel/40">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-8 sm:px-8 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <BrandMark className="h-8 w-8" iconClassName="h-4 w-4" />
            <div>
              <p className="text-sm font-medium text-ink">finora</p>
              <p className="text-[11px] text-faint">
                A private financial workspace.
              </p>
            </div>
          </div>

          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-muted"
          >
            <a
              href="#product"
              className="transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
            >
              Product
            </a>
            <a
              href="#how-it-works"
              className="transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
            >
              How it works
            </a>
            <a
              href="#security"
              className="transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
            >
              Security
            </a>
            <button
              type="button"
              onClick={authenticated ? onGetStarted : onSignIn}
              className="transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
            >
              {authenticated ? "Open Finora" : "Sign in"}
            </button>
          </nav>

          <p className="text-[11px] text-faint">
            © {new Date().getFullYear()} Finora
          </p>
        </div>
      </footer>
    </div>
  );
}

function HeroPreview() {
  return (
    <div className="relative mx-auto w-full max-w-[30rem] lg:max-w-none">
      <div
        className="absolute -inset-8 rounded-[2.5rem] bg-accent/5 blur-3xl"
        aria-hidden="true"
      />
      <div className="landing-float relative rounded-[1.75rem] bg-gradient-to-b from-line-strong/70 via-line/40 to-line/10 p-px shadow-[0_30px_90px_-30px_rgba(0,0,0,0.95)]">
        <div className="rounded-[calc(1.75rem-1px)] bg-panel/95 p-2 backdrop-blur">
          <div className="overflow-hidden rounded-[1.35rem] border border-line/80 bg-surface/80">
            <div className="flex items-center justify-between border-b border-line/80 px-4 py-3">
              <div className="flex items-center gap-2">
                <BrandMark className="h-7 w-7" iconClassName="h-4 w-4" />
                <span className="text-xs font-medium text-ink">Finora</span>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas/60 px-2 py-1 text-[10px] text-faint">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                Private workspace
              </span>
            </div>

            <div className="space-y-4 px-4 py-5">
              <div className="flex justify-end">
                <p className="max-w-[85%] rounded-2xl rounded-br-md bg-accent px-3.5 py-2.5 text-[13px] leading-5 text-canvas">
                  How much did I spend on food last month?
                </p>
              </div>

              <div className="flex gap-2.5">
                <BrandMark
                  className="mt-0.5 h-6 w-6 shrink-0"
                  iconClassName="h-3.5 w-3.5"
                />
                <div className="max-w-[88%] rounded-2xl rounded-tl-md border border-line bg-raised/80 px-3.5 py-3 text-[13px] leading-5 text-body">
                  <p>
                    You spent{" "}
                    <span className="font-semibold text-ink">₹18,240</span> on
                    food across{" "}
                    <span className="font-semibold text-ink">
                      42 transactions
                    </span>{" "}
                    in November.
                  </p>
                  <p className="mt-2 text-muted">
                    That&apos;s 12% less than October. Your largest order was
                    ₹1,850 at Swiggy on 22 Nov.
                  </p>
                </div>
              </div>

              <div className="ml-8 rounded-xl border border-line bg-canvas/40 p-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-faint">
                    November cash flow
                  </p>
                  <p className="text-sm font-semibold text-ink">+₹8,420</p>
                </div>
                <div
                  className="mt-2.5 flex h-8 items-end gap-1"
                  aria-hidden="true"
                >
                  {[38, 52, 44, 70, 58, 86, 64, 92].map((height, index) => (
                    <span
                      key={index}
                      className="w-full rounded-sm bg-accent/30"
                      style={{ height: `${height}%` }}
                    />
                  ))}
                </div>
              </div>

              <div className="ml-8 flex flex-wrap items-center gap-2 text-[10px] text-faint">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas/50 px-2 py-1">
                  <CheckIcon className="h-3 w-3 text-accent" />
                  Searched your transactions
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas/50 px-2 py-1">
                  <LockIcon className="h-3 w-3 text-accent" />
                  Read-only
                </span>
              </div>
            </div>

            <div className="border-t border-line/80 px-4 py-3">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-canvas/50 px-3 py-2">
                <span className="text-[11px] text-faint">
                  Ask about your money…
                </span>
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-accent text-canvas">
                  <ArrowUpIcon className="h-3.5 w-3.5" />
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function FeatureCard({ icon, title, description }) {
  return (
    <article className="group rounded-2xl border border-line bg-panel/70 p-6 transition-colors hover:border-line-strong hover:bg-panel">
      <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-accent/20 bg-accent/10 text-accent">
        {icon}
      </span>
      <h3 className="mt-5 text-base font-medium text-ink">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-muted">{description}</p>
    </article>
  );
}

function Step({ number, icon, title, description }) {
  return (
    <li className="flex gap-4 rounded-2xl border border-line bg-panel/70 p-5 transition-colors hover:border-line-strong">
      <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/10 text-accent">
        {icon}
      </span>
      <div>
        <p className="text-[10px] font-medium tracking-[0.18em] text-faint">
          {number}
        </p>
        <h3 className="mt-1 text-sm font-medium text-ink">{title}</h3>
        <p className="mt-1.5 text-sm leading-6 text-muted">{description}</p>
      </div>
    </li>
  );
}

function SecurityItem({ title, description }) {
  return (
    <div className="rounded-2xl border border-line bg-canvas/40 p-4">
      <div className="flex items-center gap-2">
        <CheckIcon className="h-4 w-4 text-accent" />
        <h3 className="text-sm font-medium text-ink">{title}</h3>
      </div>
      <p className="mt-2 text-xs leading-5 text-muted">{description}</p>
    </div>
  );
}

function FaqItem({ question, answer }) {
  return (
    <article className="rounded-2xl border border-line bg-panel/70 p-5">
      <h3 className="text-sm font-medium text-ink">{question}</h3>
      <p className="mt-2 text-sm leading-6 text-muted">{answer}</p>
    </article>
  );
}
