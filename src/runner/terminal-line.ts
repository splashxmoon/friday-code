/** A command as one line a person can read and run themselves, for the shell of the computer it ran on. */

/** One word to a POSIX shell, quoted only when it has to be. */
const posix = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);
/** One word to PowerShell: single-quoted, its quotes doubled. */
const pwsh = (s: string) => `'${s.replace(/'/g, "''")}'`;

/**
 * The line to type: variables first (the account the lane runs as), then the program and its arguments. PowerShell on
 * Windows, which sets variables apart and runs a quoted path with `&`; a POSIX shell anywhere else.
 */
export function shellLine(env: Record<string, string>, argv: string[], platform: NodeJS.Platform = process.platform): string {
  const names = Object.keys(env).filter((k) => /^[A-Za-z_]\w*$/.test(k));
  if (platform === "win32") {
    const sets = names.map((k) => `$env:${k}=${pwsh(env[k]!)}; `).join("");
    return `${sets}& ${argv.map(pwsh).join(" ")}`;
  }
  const sets = names.map((k) => `${k}=${posix(env[k]!)} `).join("");
  return `${sets}${argv.map(posix).join(" ")}`;
}
