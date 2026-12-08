import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { config } from "../../config/env.js";

const ENVELOPE_VERSION = 1;
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;

let cachedKeys;

function deriveKey(info) {
  return Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.from(config.statement.encryptionSecret, "utf8"),
      Buffer.from("finora-statement-encryption", "utf8"),
      Buffer.from(info, "utf8"),
      32,
    ),
  );
}

function keys() {
  if (!cachedKeys) {
    cachedKeys = {
      file: deriveKey("statement-file/v1"),
      account: deriveKey("account-number/v1"),
      fingerprint: deriveKey("account-fingerprint/v1"),
    };
  }
  return cachedKeys;
}

/**
 * Binary envelope: [version][iv][auth tag][ciphertext]. The version byte keeps
 * future key or algorithm rotation unambiguous.
 */
export function encryptBuffer(plaintext) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, keys().file, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([
    Buffer.from([ENVELOPE_VERSION]),
    iv,
    cipher.getAuthTag(),
    ciphertext,
  ]);
}

export function decryptBuffer(envelope) {
  if (!Buffer.isBuffer(envelope) || envelope.length <= 1 + IV_BYTES + TAG_BYTES) {
    throw new Error("Encrypted statement payload is malformed.");
  }
  if (envelope[0] !== ENVELOPE_VERSION) {
    throw new Error("Unsupported encrypted statement payload version.");
  }

  const ivStart = 1;
  const tagStart = ivStart + IV_BYTES;
  const dataStart = tagStart + TAG_BYTES;
  const iv = envelope.subarray(ivStart, tagStart);
  const tag = envelope.subarray(tagStart, dataStart);
  const ciphertext = envelope.subarray(dataStart);

  const decipher = createDecipheriv(ALGORITHM, keys().file, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

/** Text envelope for small secrets such as an account number. */
export function encryptSecret(value) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, keys().account, iv);
  const ciphertext = Buffer.concat([
    cipher.update(String(value), "utf8"),
    cipher.final(),
  ]);
  return [
    `v${ENVELOPE_VERSION}`,
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function decryptSecret(envelope) {
  const [version, iv, tag, ciphertext] = String(envelope).split(".");
  if (version !== `v${ENVELOPE_VERSION}` || !iv || !tag || !ciphertext) {
    throw new Error("Encrypted account payload is malformed.");
  }
  const decipher = createDecipheriv(
    ALGORITHM,
    keys().account,
    Buffer.from(iv, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

export function sha256Hex(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

export function accountFingerprint({ institutionName, accountNumber, maskedNumber }) {
  const digits = String(accountNumber ?? "").replace(/\D/g, "");
  const normalized = digits.length >= 4
    ? `full:${digits}`
    : `masked:${String(institutionName ?? "").trim().toLowerCase()}|${String(maskedNumber ?? "").replace(/\D/g, "").slice(-4)}`;
  return createHmac("sha256", keys().fingerprint)
    .update(normalized)
    .digest("hex");
}

export function transactionDedupeKey({
  accountFingerprint: accountKey,
  transactionDate,
  direction,
  amount,
  description,
}) {
  const amountPaise = Math.round(Number(amount) * 100);
  return createHmac("sha256", keys().file)
    .update(
      [
        accountKey ?? "",
        transactionDate ?? "",
        direction ?? "",
        amountPaise,
        normalizeDescription(description),
      ].join("|"),
    )
    .digest("hex");
}

export function normalizeDescription(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/\b(?:upi|neft|imps|rtgs|ach|pos|atm|txn|ref|refno)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function maskAccountNumber(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const last4 = raw.replace(/\D/g, "").slice(-4);
  if (last4.length < 4) return null;
  return `XXXX XXXX ${last4}`;
}
