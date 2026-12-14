// Client-side checks of the auth forms, before any request is sent. Each returns catalogue keys, never text, so the
// screens look the Greek message up themselves. Limits come from the shared contract (SPEC §5.2, §6).
import { Email, FIELD_LIMITS } from "@nomodesk/shared";

export const PASSWORD_MIN = FIELD_LIMITS.passwordMin;
export const PASSWORD_MAX = FIELD_LIMITS.password;

export type SignInErrorKey = "emailRequired" | "emailInvalid" | "passwordRequired";

export interface SignInErrors {
  email?: SignInErrorKey;
  password?: SignInErrorKey;
}

export function validateSignIn(values: { email: string; password: string }): SignInErrors {
  const errors: SignInErrors = {};
  const email = values.email.trim();
  if (email === "") errors.email = "emailRequired";
  else if (!Email.safeParse(email).success) errors.email = "emailInvalid";
  if (values.password === "") errors.password = "passwordRequired";
  return errors;
}

export function validateEmail(value: string): "emailRequired" | "emailInvalid" | undefined {
  const email = value.trim();
  if (email === "") return "emailRequired";
  if (!Email.safeParse(email).success) return "emailInvalid";
  return undefined;
}

export type PasswordErrorKey = "required" | "tooShort" | "tooLong" | "mismatch";

export interface NewPasswordErrors {
  password?: PasswordErrorKey;
  repeat?: PasswordErrorKey;
}

/** A new password entered twice: 12 to 128 characters, both entries equal. */
export function validateNewPassword(password: string, repeat: string): NewPasswordErrors {
  const errors: NewPasswordErrors = {};
  if (password === "") errors.password = "required";
  else if (password.length < PASSWORD_MIN) errors.password = "tooShort";
  else if (password.length > PASSWORD_MAX) errors.password = "tooLong";
  if (repeat === "") errors.repeat = "required";
  else if (!errors.password && repeat !== password) errors.repeat = "mismatch";
  return errors;
}

export function hasErrors(errors: object): boolean {
  return Object.values(errors).some(Boolean);
}
