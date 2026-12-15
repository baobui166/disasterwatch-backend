import { z } from "zod";
import LIMITS from "../core/limits.ts";
import { vnPhone } from "./phone.ts";

// Keep in sync with the password check in the frontend.
export const passwordIssue = (password: string, email?: string): string | null => {
  if (
    !/\p{Ll}/u.test(password) ||
    !/\p{Lu}/u.test(password) ||
    !/[0-9]/.test(password) ||
    !/[^\p{L}\p{N}\s]/u.test(password)
  ) {
    return "Password must include a lowercase letter, an uppercase letter, a number and a symbol";
  }
  const lower = password.toLowerCase();
  const address = String(email ?? "").trim().toLowerCase();
  const local = address.split("@")[0];
  if (
    address &&
    (lower.includes(address) || (local.length >= 3 && lower.includes(local)))
  ) {
    return "Password must not contain your email";
  }
  return null;
};

export const register = {
  body: z
    .object({
      name: z.string().trim().min(1, "Name is required").max(LIMITS.PERSON_NAME),
      email: z.email("Invalid email address").max(LIMITS.EMAIL).trim().toLowerCase(),
      password: z
        .string()
        .min(8, "Password must be at least 8 characters")
        .max(100),
      // Required (decided 2026-12-14): the teams call it back. Accounts made
      // before then may have none, and keep the first help request's number.
      phone: vnPhone,
    })
    .superRefine(({ password, email }, ctx) => {
      const message = passwordIssue(password, email);
      if (message) {
        ctx.addIssue({ code: "custom", path: ["password"], message });
      }
    }),
};

export const login = {
  body: z.object({
    email: z.email("Invalid email address").max(LIMITS.EMAIL).trim().toLowerCase(),
    password: z.string().min(1, "Password is required"),
    remember: z.boolean().optional(),
  }),
};

// The account page, saved with one button: the name and phone number the
// teams see and call back, and a new password when one is given, with the
// current one. The email is the sign-in and does not change. The new
// password's rule is checked in the service, against the account's email.
export const updateMe = {
  body: z
    .object({
      name: z.string().trim().min(1, "Name is required").max(LIMITS.PERSON_NAME),
      phone: vnPhone,
      currentPassword: z.string().min(1).max(100).optional(),
      newPassword: z
        .string()
        .min(8, "Password must be at least 8 characters")
        .max(100)
        .optional(),
    })
    .superRefine(({ currentPassword, newPassword }, ctx) => {
      if (newPassword !== undefined && currentPassword === undefined) {
        ctx.addIssue({ code: "custom", path: ["currentPassword"], message: "Current password is required" });
      }
      if (currentPassword !== undefined && newPassword === undefined) {
        ctx.addIssue({ code: "custom", path: ["newPassword"], message: "New password is required" });
      }
    }),
};

export type RegisterInput = z.infer<typeof register.body>;
export type LoginInput = z.infer<typeof login.body>;
export type UpdateMeInput = z.infer<typeof updateMe.body>;
