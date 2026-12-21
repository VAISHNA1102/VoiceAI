const { z } = require("zod");

const passwordSchema = z
  .string()
  .min(12, "Password must be at least 12 characters long")
  .refine(
    (password) => Buffer.byteLength(password, "utf8") <= 72,
    "Password must not exceed 72 bytes"
  );

const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().transform((email) => email.toLowerCase()),
    password: passwordSchema
  })
  .strict();

const loginSchema = z
  .object({
    email: z.string().trim().email().transform((email) => email.toLowerCase()),
    password: z
      .string()
      .min(1)
      .refine(
        (password) => Buffer.byteLength(password, "utf8") <= 72,
        "Password must not exceed 72 bytes"
      )
  })
  .strict();

module.exports = { registerSchema, loginSchema };
