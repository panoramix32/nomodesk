// Sign-in, password and session shapes (SPEC §5, §6). The six `/auth/…` paths are served by Better Auth and are not
// entries of the route table; these schemas validate the forms that call them.
import { z } from "zod";
import { Email, FIELD_LIMITS } from "./common.js";
import { PersonSchema, PracticeSchema } from "./people.js";

/** The six Better Auth paths the API routes (SPEC §6 allow-list). Everything else under `/auth/` answers 404. */
export const AUTH_PATHS = {
  signIn: { method: "POST", path: "/auth/sign-in/email" },
  signOut: { method: "POST", path: "/auth/sign-out" },
  requestPasswordReset: { method: "POST", path: "/auth/request-password-reset" },
  resetPassword: { method: "POST", path: "/auth/reset-password" },
  changePassword: { method: "POST", path: "/auth/change-password" },
  getSession: { method: "GET", path: "/auth/get-session" },
} as const;
export const AUTH_BASE_PATH = "/auth";

/** A password being set: 12 to 128 characters. */
export const NewPassword = z.string().min(FIELD_LIMITS.passwordMin).max(FIELD_LIMITS.password);
/** A password being checked (sign-in, current password): not empty, at most 128 characters. */
export const PasswordInput = z.string().min(1).max(FIELD_LIMITS.password);

export const SignInInput = z.strictObject({
  email: Email,
  password: PasswordInput,
});
export type SignInInput = z.infer<typeof SignInInput>;

export const RequestResetInput = z.strictObject({
  email: Email,
});
export type RequestResetInput = z.infer<typeof RequestResetInput>;

export const ResetPasswordInput = z.strictObject({
  token: z.string().min(1).max(512),
  newPassword: NewPassword,
});
export type ResetPasswordInput = z.infer<typeof ResetPasswordInput>;

export const ChangePasswordInput = z.strictObject({
  currentPassword: PasswordInput,
  newPassword: NewPassword,
});
export type ChangePasswordInput = z.infer<typeof ChangePasswordInput>;

/** `GET /me`: the signed-in person, the practice and whether the ready screen is still due. No public flags here. */
export const MeResponse = z.object({
  person: PersonSchema,
  practice: PracticeSchema,
  firstLogin: z.boolean(),
});
export type MeResponse = z.infer<typeof MeResponse>;
