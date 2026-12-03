import { z } from "zod";

/**
 * Keep zod 3's short "Required" for a missing field.
 *
 * zod 4 answers a missing field that has no message of its own with "Invalid input: expected string, received
 * undefined", which reached API clients (an empty sign-in, for example). Fields with their own message keep it;
 * every other issue keeps zod's default.
 */
z.config({
  customError: (issue) => (issue.code === "invalid_type" && issue.input === undefined ? "Required" : undefined),
});
