/**
 * Deterministic, local-first merchant recognition and classification.
 *
 * No transaction content leaves the backend for classification unless the
 * optional AI fallback is explicitly enabled. These rules produce a stable
 * merchant key, a category, a confidence and a financial role. User corrections
 * are applied ahead of these rules by the classification service.
 */

const KNOWN_MERCHANTS = Object.freeze([
  // Food delivery and dining
  { key: "swiggy", name: "Swiggy", category: "dining", patterns: [/\bswiggy\b/i] },
  { key: "zomato", name: "Zomato", category: "dining", patterns: [/\bzomato\b/i] },
  { key: "eatfit", name: "EatFit", category: "dining", patterns: [/\beatfit\b/i] },
  { key: "dominos", name: "Domino's", category: "dining", patterns: [/\bdominos?\b/i] },
  { key: "pizzahut", name: "Pizza Hut", category: "dining", patterns: [/\bpizza\s*hut\b/i] },
  { key: "mcdonalds", name: "McDonald's", category: "dining", patterns: [/\bmcdonald'?s?\b/i] },
  { key: "kfc", name: "KFC", category: "dining", patterns: [/\bkfc\b/i] },
  { key: "starbucks", name: "Starbucks", category: "dining", patterns: [/\bstarbucks\b/i] },
  { key: "bluetokai", name: "Blue Tokai", category: "dining", patterns: [/\bblue\s*tokai\b/i] },
  { key: "chaayos", name: "Chaayos", category: "dining", patterns: [/\bchaayos\b/i] },
  { key: "yogabar", name: "Yogabar", category: "dining", patterns: [/\byogabar\b/i] },
  { key: "delhiver", name: "Delhiver", category: "dining", patterns: [/\bdelhiver\b/i] },

  // Groceries and quick commerce
  { key: "bigbasket", name: "BigBasket", category: "groceries", patterns: [/\bbig\s*basket\b/i] },
  { key: "blinkit", name: "Blinkit", category: "groceries", patterns: [/\bblinkit\b/i] },
  { key: "zepto", name: "Zepto", category: "groceries", patterns: [/\bzepto\b/i] },
  { key: "dmart", name: "DMart", category: "groceries", patterns: [/\bdmart\b|\bd\s*mart\b/i] },
  { key: "instamart", name: "Swiggy Instamart", category: "groceries", patterns: [/\binstamart\b/i] },
  { key: "jiomart", name: "JioMart", category: "groceries", patterns: [/\bjio\s*mart\b/i] },
  { key: "relianceretail", name: "Reliance Retail", category: "groceries", patterns: [/\breliance\s*(?:fresh|smart|retail)\b/i] },
  { key: "more", name: "More Supermarket", category: "groceries", patterns: [/\bmore\s*(?:retail|supermarket)\b/i] },
  { key: "spencers", name: "Spencer's", category: "groceries", patterns: [/\bspencer'?s\b/i] },

  // Shopping
  { key: "amazon", name: "Amazon", category: "shopping", patterns: [/\bamazon\b|\bamzn\b/i] },
  { key: "flipkart", name: "Flipkart", category: "shopping", patterns: [/\bflipkart\b/i] },
  { key: "myntra", name: "Myntra", category: "shopping", patterns: [/\bmyntra\b/i] },
  { key: "ajio", name: "AJIO", category: "shopping", patterns: [/\bajio\b/i] },
  { key: "meesho", name: "Meesho", category: "shopping", patterns: [/\bmeesho\b/i] },
  { key: "nykaa", name: "Nykaa", category: "shopping", patterns: [/\bnykaa\b/i] },
  { key: "tatacliq", name: "Tata CLiQ", category: "shopping", patterns: [/\btata\s*cliq\b/i] },
  { key: "croma", name: "Croma", category: "shopping", patterns: [/\bcroma\b/i] },
  { key: "decathlon", name: "Decathlon", category: "shopping", patterns: [/\bdecathlon\b/i] },
  { key: "ikea", name: "IKEA", category: "shopping", patterns: [/\bikea\b/i] },
  { key: "lifestyle", name: "Lifestyle", category: "shopping", patterns: [/\blifestyle\b/i] },

  // Transport and travel
  { key: "uber", name: "Uber", category: "transport", patterns: [/\buber\b/i] },
  { key: "ola", name: "Ola", category: "transport", patterns: [/\bola\b(?!\s*(?:money|wallet))/i] },
  { key: "rapido", name: "Rapido", category: "transport", patterns: [/\brapido\b/i] },
  { key: "pmpml", name: "PMPML", category: "transport", patterns: [/\bpmpml\b/i] },
  { key: "msrtc", name: "MSRTC", category: "transport", patterns: [/\bmsrtc\b/i] },
  { key: "irctc", name: "IRCTC", category: "transport", patterns: [/\birctc\b|\bindian\s*railways?\b/i] },
  { key: "metro", name: "Metro Rail", category: "transport", patterns: [/\bmetro\b/i] },
  { key: "fastag", name: "FASTag", category: "transport", patterns: [/\bfastag\b|\bnetc\b/i] },
  { key: "fuel", name: "Fuel Station", category: "transport", patterns: [/\b(?:petrol|diesel|fuel|hpcl|iocl|bpcl|shell|nayara)\b/i] },
  { key: "parking", name: "Parking", category: "transport", patterns: [/\bparking\b|\btoll\b/i] },
  { key: "makemytrip", name: "MakeMyTrip", category: "travel", patterns: [/\bmake\s*my\s*trip\b/i] },
  { key: "goibibo", name: "Goibibo", category: "travel", patterns: [/\bgoibibo\b/i] },
  { key: "cleartrip", name: "Cleartrip", category: "travel", patterns: [/\bcleartrip\b/i] },
  { key: "ixigo", name: "ixigo", category: "travel", patterns: [/\bixigo\b/i] },
  { key: "airbnb", name: "Airbnb", category: "travel", patterns: [/\bairbnb\b/i] },
  { key: "oyo", name: "OYO", category: "travel", patterns: [/\boyo\b/i] },
  { key: "booking", name: "Booking.com", category: "travel", patterns: [/\bbooking\.com\b/i] },
  { key: "indigo", name: "IndiGo", category: "travel", patterns: [/\bindigo\b/i] },
  { key: "airindia", name: "Air India", category: "travel", patterns: [/\bair\s*india\b/i] },
  { key: "vistara", name: "Vistara", category: "travel", patterns: [/\bvistara\b/i] },

  // Utilities and bills
  { key: "airtel", name: "Airtel", category: "utilities", patterns: [/\bairtel\b/i] },
  { key: "jio", name: "Jio", category: "utilities", patterns: [/\bjio\b(?!\s*mart)/i] },
  { key: "vi", name: "Vi", category: "utilities", patterns: [/\b(?:vodafone|vi\s*(?:mobile|recharge|postpaid|prepaid))\b/i] },
  { key: "tatapower", name: "Tata Power", category: "utilities", patterns: [/\btata\s*power\b/i] },
  { key: "adanitransmission", name: "Adani Electricity", category: "utilities", patterns: [/\badani\s*(?:electricity|transmission)\b/i] },
  { key: "bescom", name: "BESCOM", category: "utilities", patterns: [/\bbescom\b/i] },
  { key: "mahanagargas", name: "Mahanagar Gas", category: "utilities", patterns: [/\bmahanagar\s*gas\b/i] },
  { key: "broadband", name: "Broadband", category: "utilities", patterns: [/\b(?:broadband|fiber|fibre|leased\s*line)\b/i] },
  { key: "utility", name: "Utility Bill", category: "utilities", patterns: [/\b(?:electricity|water\s*bill|gas\s*bill|piped\s*gas|dth|tata\s*sky)\b/i] },

  // Health
  { key: "apollopharmacy", name: "Apollo Pharmacy", category: "health", patterns: [/\bapollo\s*(?:pharmacy|hospital|clinic)?\b/i] },
  { key: "pharmeasy", name: "PharmEasy", category: "health", patterns: [/\bpharmeasy\b/i] },
  { key: "netmeds", name: "Netmeds", category: "health", patterns: [/\bnetmeds\b/i] },
  { key: "truemeds", name: "Truemeds", category: "health", patterns: [/\btruemeds\b/i] },
  { key: "1mg", name: "Tata 1mg", category: "health", patterns: [/\b1mg\b|\btata\s*1mg\b/i] },
  { key: "practo", name: "Practo", category: "health", patterns: [/\bpracto\b/i] },
  { key: "hospital", name: "Hospital", category: "health", patterns: [/\b(?:hospital|clinic|diagnostic|pathology|medical)\b/i] },
  { key: "medplus", name: "MedPlus", category: "health", patterns: [/\bmedplus\b/i] },

  // Entertainment and subscriptions
  { key: "netflix", name: "Netflix", category: "entertainment", recurring: "subscription", patterns: [/\bnetflix\b/i] },
  { key: "primevideo", name: "Prime Video", category: "entertainment", recurring: "subscription", patterns: [/\bprime\s*video\b|\bamazon\s*prime\b/i] },
  { key: "spotify", name: "Spotify", category: "entertainment", recurring: "subscription", patterns: [/\bspotify\b/i] },
  { key: "hotstar", name: "JioHotstar", category: "entertainment", recurring: "subscription", patterns: [/\bhotstar\b|\bdisney\s*\+\b/i] },
  { key: "zee5", name: "ZEE5", category: "entertainment", recurring: "subscription", patterns: [/\bzee5\b/i] },
  { key: "sonyliv", name: "SonyLIV", category: "entertainment", recurring: "subscription", patterns: [/\bsony\s*liv\b/i] },
  { key: "youtubepremium", name: "YouTube Premium", category: "entertainment", recurring: "subscription", patterns: [/\byou\s*tube\s*(?:premium|music)\b/i] },
  { key: "bookmyshow", name: "BookMyShow", category: "entertainment", patterns: [/\bbook\s*my\s*show\b/i] },
  { key: "pvr", name: "PVR INOX", category: "entertainment", patterns: [/\bpvr\b|\binox\b/i] },
  { key: "steam", name: "Steam", category: "entertainment", patterns: [/\bsteam\b/i] },
  { key: "googleone", name: "Google One", category: "utilities", recurring: "subscription", patterns: [/\bgoogle\s*one\b/i] },
  { key: "icloud", name: "iCloud", category: "utilities", recurring: "subscription", patterns: [/\bicloud\b|\bapple\s*storage\b/i] },
  { key: "adobe", name: "Adobe", category: "utilities", recurring: "subscription", patterns: [/\badobe\b/i] },
  { key: "microsoft365", name: "Microsoft 365", category: "utilities", recurring: "subscription", patterns: [/\bmicrosoft\s*365\b|\boffice\s*365\b/i] },

  // Education
  { key: "udemy", name: "Udemy", category: "education", patterns: [/\budemy\b/i] },
  { key: "coursera", name: "Coursera", category: "education", patterns: [/\bcoursera\b/i] },
  { key: "unacademy", name: "Unacademy", category: "education", patterns: [/\bunacademy\b/i] },
  { key: "byjus", name: "BYJU'S", category: "education", patterns: [/\bbyju'?s?\b/i] },
  { key: "vedantu", name: "Vedantu", category: "education", patterns: [/\bvedantu\b/i] },
  { key: "school", name: "School Fees", category: "education", patterns: [/\b(?:school|tuition|college|university|exam\s*fee)\b/i] },

  // Housing
  { key: "rent", name: "Rent", category: "housing", recurring: "bill", patterns: [/\brent\b|\blandlord\b/i] },
  { key: "nobroker", name: "NoBroker", category: "housing", patterns: [/\bno\s*broker\b/i] },
  { key: "society", name: "Society Maintenance", category: "housing", patterns: [/\b(?:society|maintenance)\b/i] },

  // Investments
  { key: "zerodha", name: "Zerodha", category: "investments", patterns: [/\bzerodha\b/i] },
  { key: "groww", name: "Groww", category: "investments", patterns: [/\bgroww\b/i] },
  { key: "upstox", name: "Upstox", category: "investments", patterns: [/\bupstox\b/i] },
  { key: "angelone", name: "Angel One", category: "investments", patterns: [/\bangel\s*one\b/i] },
  { key: "kuvera", name: "Kuvera", category: "investments", patterns: [/\bkuvera\b/i] },
  { key: "indmoney", name: "INDmoney", category: "investments", patterns: [/\bind\s*money\b/i] },
  { key: "smallcase", name: "smallcase", category: "investments", patterns: [/\bsmallcase\b/i] },
  { key: "mutualfund", name: "Mutual Fund", category: "investments", patterns: [/\b(?:mutual\s*fund|sip|elss|nps|ppf|sukanya\s*samriddhi)\b/i] },

  // Loans and EMI
  { key: "bajajfinance", name: "Bajaj Finance", category: "fees", recurring: "emi", patterns: [/\bbajaj\s*(?:finance|finserv)\b/i] },
  { key: "tatacapital", name: "Tata Capital", category: "fees", recurring: "emi", patterns: [/\btata\s*capital\b/i] },
  { key: "hdb", name: "HDB Financial", category: "fees", recurring: "emi", patterns: [/\bhdb\s*financial\b/i] },
  { key: "emi", name: "Loan EMI", category: "fees", recurring: "emi", patterns: [/\b(?:emi|equated\s*monthly|loan\s*instal?ment)\b/i] },
]);

const REFUND_PATTERN = /\b(?:refund|reversal|reversed|chargeback|returned|credit\s*note)\b/i;
const SALARY_PATTERN = /\b(?:salary|payroll|stipend|wages?|employer)\b/i;
const INCOME_PATTERN = /\b(?:interest\s*(?:paid|credit|earned)|dividend|cashback|reward|fd\s*interest)\b/i;
const UPI_PATTERN = /\bupi\b/i;
const BUSINESS_NAME_PATTERN =
  /\b(?:store|stores|mart|shop|shoppe|enterprise|enterprises|traders?|trading|agency|services?|solutions?|technolog(?:y|ies)|systems?|industries|restaurant|restaurants|cafe|hotel|pharmacy|medical|hospital|clinic|diagnostics?|school|college|institute|academy|bank|finance|capital|insurance|travels?|tours?|transport|logistics|suppliers?|distributors?|kendra|bhavan|complex|mall|market|supermarket|provision|kirana|bakery|foods?|kitchen|dairy|farm|garments?|textiles?|fashion|electronics|computers?|mobiles?|digital|studio|salon|spa|gym|fitness|petrol|fuel|gas|electricity|water|broadband|recharge|postpaid|prepaid|bills?|subscription|premium|membership|policy|loans?|emi|rent)\b/i;
const TRANSFER_PATTERN =
  /\b(?:self\s*(?:transfer|account)?|own\s*account|internal\s*transfer|credit\s*card\s*(?:bill|payment)|card\s*payment|atm\s*(?:withdrawal|cash)|cash\s*withdrawal|bank\s*transfer|fund\s*transfer|neft|imps|rtgs|upi\s*transfer)\b/i;
const INVESTMENT_PATTERN =
  /\b(?:zerodha|groww|upstox|angel\s*one|kuvera|indmoney|smallcase|mutual\s*fund|sip|elss|nps|ppf|sukanya\s*samriddhi|fixed\s*deposit|recurring\s*deposit)\b/i;
const FEE_PATTERN = /\b(?:charges?|fees?|penalty|gst|late\s*fee|processing\s*fee|annual\s*fee|service\s*charge)\b/i;

const KEYWORD_CATEGORIES = Object.freeze([
  { category: "groceries", pattern: /\b(?:grocer|supermarket|vegetable|fruit|kirana|provision)\b/i },
  { category: "dining", pattern: /\b(?:restaurant|cafe|coffee|pizza|burger|food|bakery|hotel\s*restaurant|dhaba)\b/i },
  { category: "transport", pattern: /\b(?:auto\s*ride|taxi|cab|bus|train|toll|parking|petrol|diesel|fuel)\b/i },
  { category: "utilities", pattern: /\b(?:electricity|water\s*bill|broadband|recharge|postpaid|prepaid|gas\s*bill|dth)\b/i },
  { category: "shopping", pattern: /\b(?:shopping|mall|retail|store|apparel|fashion|electronics)\b/i },
  { category: "health", pattern: /\b(?:pharmacy|medical|hospital|clinic|diagnostic|pathology|health)\b/i },
  { category: "entertainment", pattern: /\b(?:movie|cinema|gaming|concert|event|subscription)\b/i },
  { category: "travel", pattern: /\b(?:flight|hotel|airbnb|travel|tour|visa)\b/i },
  { category: "education", pattern: /\b(?:school|tuition|course|college|university|book|exam)\b/i },
  { category: "housing", pattern: /\b(?:rent|landlord|housing|society|maintenance)\b/i },
]);

const NOISE_TOKENS = new Set([
  "upi",
  "imps",
  "neft",
  "rtgs",
  "ach",
  "ecs",
  "pos",
  "txn",
  "trf",
  "transfer",
  "ref",
  "rrn",
  "utr",
  "dr",
  "cr",
  "debit",
  "credit",
  "payment",
  "paid",
  "paytm",
  "phonepe",
  "gpay",
  "googlepay",
  "bharatpe",
  "bank",
  "transaction",
  "online",
  "merchant",
  "purchase",
  "order",
  "successful",
  "success",
  "failed",
]);

function collapse(value) {
  return value.replace(/\s+/g, " ").trim();
}

/**
 * Converts bank narration noise into a stable, human-readable merchant string.
 * Reference numbers, card masks, UPI handles and payment-rail tokens are
 * removed. The original description remains untouched on the transaction.
 */
export function normalizeMerchantDescription(description) {
  let text = String(description ?? "")
    .toLowerCase()
    .replace(/\b\d{1,2}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{2,4}\b/g, " ")
    .replace(/[|/\\*#~]+/g, " ")
    .replace(/[^a-z0-9@.&+\- ]+/g, " ")
    .replace(/\b(?:xx+|x{2,}\d+)\b/g, " ")
    .replace(/\b\d{4,}\b/g, " ")
    .replace(/\b[a-z]{1,4}\d{5,}[a-z0-9]*\b/g, " ")
    .replace(/\b[a-z0-9._%+-]+@[a-z0-9.-]+\b/g, " ");

  const tokens = text
    .split(/\s+/)
    .map((token) => token.replace(/^[.&+\-]+|[.&+\-]+$/g, ""))
    .filter(Boolean)
    .filter((token) => !NOISE_TOKENS.has(token))
    .filter((token) => !(token.length >= 6 && /\d/.test(token)))
    .filter((token) => !/^(?:from|to|by|via|on|for|of|the|and)$/.test(token));

  text = collapse(tokens.join(" "));
  return text || collapse(String(description ?? "").toLowerCase());
}

function knownMerchant(description) {
  return KNOWN_MERCHANTS.find((merchant) =>
    merchant.patterns.some((pattern) => pattern.test(description)),
  );
}

/**
 * UPI narrations usually identify the counterparty by name after the reference
 * number. When the name looks like a person and no merchant/business signal is
 * present, treat the movement as a transfer instead of consumption. This keeps
 * person-to-person payments from inflating spending and income.
 */
function isLikelyPersonUpiCounterparty(raw, normalized) {
  if (!UPI_PATTERN.test(raw)) return false;
  if (BUSINESS_NAME_PATTERN.test(normalized)) return false;

  const tokens = normalized.split(" ").filter(Boolean);
  if (tokens.length === 0 || tokens.length > 4) return false;
  if (tokens.some((token) => /\d/.test(token))) return false;

  // At this point known merchants, category keywords, transfers, investments,
  // and fees have already been ruled out. An unrecognised UPI counterparty with
  // a short name (including initials such as "Nitin C" or "M S") is treated as
  // person-to-person rather than consumption.
  return true;
}

function displayName(normalized) {
  const words = normalized
    .split(" ")
    .filter(Boolean)
    .slice(0, 4)
    .map((word) => {
      if (word.length <= 3 && word === word.toUpperCase()) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    });
  return words.join(" ").slice(0, 120) || "Unknown merchant";
}

function merchantKeyFor(normalized, known) {
  if (known) return known.key;
  return (
    normalized
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 100) || "unknown"
  );
}

function roleFor(slug, direction, { isTransfer, isRefund } = {}) {
  if (isRefund) return "refund";
  if (isTransfer || slug === "transfers") return "transfer";
  if (slug === "investments") return "investment";
  if (direction === "credit") return "income";
  return "expense";
}

export function financialRoleForCategory(
  slug,
  direction,
  { isTransfer = false, isRefund = false } = {},
) {
  return roleFor(slug, direction, { isTransfer, isRefund });
}

/**
 * Classifies one narration. The caller may override the category with a user
 * correction before this function is used.
 */
export function classifyMerchant({ description, direction = "debit" }) {
  const raw = String(description ?? "");
  const normalized = normalizeMerchantDescription(raw);
  const known = knownMerchant(raw) ?? knownMerchant(normalized);
  const merchantName = known?.name ?? displayName(normalized);
  const merchantKey = merchantKeyFor(normalized, known);

  let categorySlug;
  let source = "rule";
  let confidence = 0.75;
  let isTransfer = false;
  let isRefund = false;
  let recurringHint = known?.recurring ?? null;
  let reason = "merchant_rule";

  if (REFUND_PATTERN.test(raw)) {
    categorySlug = "refunds";
    confidence = 0.92;
    isRefund = true;
    reason = "refund_or_reversal_pattern";
  } else if (direction === "credit" && SALARY_PATTERN.test(raw)) {
    categorySlug = "salary";
    confidence = 0.95;
    recurringHint = recurringHint ?? "income";
    reason = "salary_pattern";
  } else if (direction === "credit" && INCOME_PATTERN.test(raw)) {
    categorySlug = "salary";
    confidence = 0.85;
    recurringHint = recurringHint ?? "income";
    reason = "income_pattern";
  } else if (known?.category) {
    categorySlug = known.category;
    confidence = 0.95;
    reason = "known_merchant";
  } else if (TRANSFER_PATTERN.test(raw)) {
    categorySlug = "transfers";
    confidence = 0.9;
    isTransfer = true;
    reason = "transfer_pattern";
  } else if (INVESTMENT_PATTERN.test(raw)) {
    categorySlug = "investments";
    confidence = 0.88;
    reason = "investment_pattern";
  } else if (FEE_PATTERN.test(raw)) {
    categorySlug = "fees";
    confidence = 0.85;
    reason = "fee_pattern";
  } else {
    const keyword = KEYWORD_CATEGORIES.find((rule) => rule.pattern.test(raw));
    if (keyword) {
      categorySlug = keyword.category;
      confidence = 0.78;
      reason = "keyword_rule";
    } else if (isLikelyPersonUpiCounterparty(raw, normalized)) {
      categorySlug = "transfers";
      confidence = 0.6;
      isTransfer = true;
      reason = "upi_person_to_person";
    } else if (direction === "credit") {
      categorySlug = "other";
      confidence = 0.45;
      source = "fallback";
      reason = "unmatched_credit";
    } else {
      categorySlug = "other";
      confidence = 0.4;
      source = "fallback";
      reason = "unmatched_debit";
    }
  }

  return {
    merchantName,
    merchantKey,
    normalizedDescription: normalized,
    categorySlug,
    classificationSource: source,
    classificationConfidence: confidence,
    isTransfer,
    isRefund,
    financialRole: roleFor(categorySlug, direction, { isTransfer, isRefund }),
    recurringHint: isRefund || isTransfer ? null : recurringHint,
    classificationReason: reason,
    knownMerchant: known?.key ?? null,
  };
}

export function isKnownSubscriptionMerchant(merchantKey) {
  return KNOWN_MERCHANTS.some(
    (merchant) => merchant.key === merchantKey && merchant.recurring === "subscription",
  );
}

export function isKnownRecurringMerchant(merchantKey) {
  return KNOWN_MERCHANTS.some(
    (merchant) => merchant.key === merchantKey && Boolean(merchant.recurring),
  );
}

export { KNOWN_MERCHANTS };
