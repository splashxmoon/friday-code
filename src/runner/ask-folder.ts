import { tmpdir, userInfo } from "node:os";
import path from "node:path";

// On its own: imports.ts needs it, and through ask.ts it would load the adapters, which load imports.ts again.
/**
 * Each person's own where a computer has one folder for everybody's temporary files (Linux): made by another, theirs couldn't be
 * written in. It is always called friday-ask, which is how imports.ts knows Friday's own questions from a person's sessions.
 */
export const scratch = () => (process.platform === "linux" ? path.join(tmpdir(), `friday-${userInfo().uid}`, "friday-ask") : path.join(tmpdir(), "friday-ask"));
