/**
 * Whose folders this Friday writes in (2026-12-22: a test's Friday, started on a folder of its own, wrote over the person's real
 * ~/.agents/skills/friday-backdrop/SKILL.md, naming a folder in /var/folders that was gone a minute later).
 *
 * A Friday keeps its own things in one folder: the one it was started on (startLocal's `home`, FRIDAY_HOME, else ~/.friday). A few files
 * go where the person's other programs look for them: the skills in ~/.agents/skills, Cursor's list of servers, the Chrome extension's
 * folder. Those were written in `homedir()` whatever folder the run was given, so a test or a second copy of Friday, with a home of
 * its own, changed the real ones. Both answers come from here, so they can't disagree.
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

let given: string | null = null;

/** The folder this process's Friday was started on (startLocal says it), for everything that runs in the process. Null forgets it. */
export function useFridayHome(home: string | null): void {
  given = home ? path.resolve(home) : null;
}

/** Friday's own folder: the one it was started on, else FRIDAY_HOME, else ~/.friday. */
export const fridayHome = (): string => given ?? path.resolve(process.env.FRIDAY_HOME || path.join(homedir(), ".friday"));

/**
 * The home folder what Friday writes for other programs goes in: the person's own for the Friday that is theirs (~/.friday), and for
 * any other the folder its data folder is in when that is a home's .friday, else its data folder. So one with a home of its own never
 * writes outside it. The one kept running as a service with its data elsewhere (add-computer.ts, hosts.ts) is that computer's Friday
 * when there is no other there.
 */
export function personHome(home = fridayHome(), real = homedir(), env: NodeJS.ProcessEnv = process.env): string {
  const theirs = path.join(real, ".friday");
  if (home === theirs) return real;
  if (env.FRIDAY_SERVICE === "1" && home.startsWith(real + path.sep) && !existsSync(path.join(theirs, "secret"))) return real;
  return path.basename(home) === ".friday" ? path.dirname(home) : home;
}
