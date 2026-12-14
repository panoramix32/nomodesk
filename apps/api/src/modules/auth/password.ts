// Password hashing (SPEC §6, ADR-5): Argon2id with memory 19 MiB, 2 iterations, parallelism 1, as a standard PHC
// string (`$argon2id$v=19$m=19456,t=2,p=1$…`). Verification reads the parameters from the stored string, so hashes
// made with other Argon2id parameters still verify. Passwords being set are 12 to 128 characters.
import { hash, verify, type Algorithm, type Options } from "@node-rs/argon2";
import { FIELD_LIMITS, PROBLEM_CODES } from "@nomodesk/shared";
import { problem } from "../../lib/problem.js";

/** `Algorithm.Argon2id` (a const enum in the typings, so the value is spelled out). */
const ARGON2ID = 2 as Algorithm;

export const ARGON2_OPTIONS: Options = {
  algorithm: ARGON2ID,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

export const PASSWORD_MIN = FIELD_LIMITS.passwordMin;
export const PASSWORD_MAX = FIELD_LIMITS.password;

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

/** False for a wrong password and for a stored value that is not an Argon2 hash; never throws on bad input. */
export async function verifyPassword(stored: string, password: string): Promise<boolean> {
  if (!stored.startsWith("$argon2")) return false;
  try {
    return await verify(stored, password);
  } catch {
    return false;
  }
}

/** The length rule of a password being set: null when it holds, otherwise the zod-style issue code. */
export function passwordPolicyIssue(password: string): null | "too_small" | "too_big" {
  if (password.length < PASSWORD_MIN) return "too_small";
  if (password.length > PASSWORD_MAX) return "too_big";
  return null;
}

/** Throws 400 `validation.failed` on the `password` field when the length rule does not hold. */
export function assertPasswordPolicy(password: string, path = "password"): void {
  const issue = passwordPolicyIssue(password);
  if (issue) throw problem(400, PROBLEM_CODES.validation, { errors: [{ path, code: issue }] });
}
