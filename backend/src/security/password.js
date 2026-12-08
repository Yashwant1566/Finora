import argon2 from "argon2";

/**
 * Argon2id parameters follow the OWASP minimum recommendation
 * (19 MiB memory, 2 iterations, 1 lane). They are intentionally not
 * configurable from request data.
 */
const ARGON2_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  hashLength: 32,
});

export function hashPassword(password) {
  return argon2.hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(hash, password) {
  if (typeof hash !== "string" || hash.length === 0) return false;
  try {
    return await argon2.verify(hash, password);
  } catch {
    // Malformed or unsupported hashes fail closed.
    return false;
  }
}

let dummyHashPromise;

/**
 * Verifies against a throwaway hash when the account does not exist so that
 * login latency does not reveal whether an email is registered.
 */
export async function verifyPasswordAgainstDummy(password) {
  dummyHashPromise ??= hashPassword("finora-timing-equalization-placeholder");
  const dummyHash = await dummyHashPromise;
  return verifyPassword(dummyHash, password);
}
