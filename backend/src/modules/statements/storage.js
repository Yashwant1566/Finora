import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { config } from "../../config/env.js";
import { decryptBuffer, encryptBuffer } from "./encryption.js";

function storageRoot() {
  return resolve(config.statement.storageDir);
}

function safePath(storageKey) {
  if (typeof storageKey !== "string" || storageKey.length === 0) {
    throw new Error("A statement storage key is required.");
  }
  const root = storageRoot();
  const target = resolve(root, storageKey);
  if (target !== root && !target.startsWith(`${root}${sep}`)) {
    throw new Error("Statement storage key escapes the storage root.");
  }
  return target;
}

export function statementStorageKey(userId, importId) {
  return `${userId}/${importId}.pdf.enc`;
}

export async function saveEncryptedStatement({ userId, importId, buffer }) {
  const storageKey = statementStorageKey(userId, importId);
  const target = safePath(storageKey);
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });

  const encrypted = encryptBuffer(buffer);
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, encrypted, { mode: 0o600 });
  await rename(temporary, target);

  return { storageKey, storedBytes: encrypted.length };
}

export async function readDecryptedStatement(storageKey) {
  const encrypted = await readFile(safePath(storageKey));
  return decryptBuffer(encrypted);
}

export async function deleteEncryptedStatement(storageKey) {
  if (!storageKey) return false;
  try {
    await rm(safePath(storageKey), { force: true });
    return true;
  } catch {
    return false;
  }
}

export async function deleteAllUserStatements(userId) {
  if (!/^[0-9a-f-]{36}$/i.test(String(userId))) return false;
  try {
    await rm(safePath(String(userId)), { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

export async function statementFileExists(storageKey) {
  if (!storageKey) return false;
  try {
    const info = await stat(safePath(storageKey));
    return info.isFile();
  } catch {
    return false;
  }
}
