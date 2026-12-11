/**
 * Friday's own secrets, kept so that reading its files does not give them away (reported 2026-12-11: an agent listing
 * configuration read the relay secret out of data.json and printed it).
 *
 * The desktop app hands a vault over as it starts (desktop.ts): the system's own store behind it, the Keychain on a Mac, the
 * data protection service on Windows, the keyring on Linux. What is sealed is kept as `fv1:` and text only this app, as this
 * person, can open. A program that reads the file gets that text and nothing it can use.
 *
 * Without one (Friday started from the command line, a Linux with no keyring) nothing is sealed and everything reads as
 * before. What was sealed and can't be opened (the keyring gone, the data moved to another computer) is as if it were not there:
 * whoever asked makes a new one.
 */

export interface Vault {
  seal(text: string): string;
  open(sealed: string): string;
}

const MARK = "fv1:";
let vault: Vault | null = null;
let warned = false;

export function setVault(v: Vault | null): void {
  vault = v;
  warned = false;
}
export const hasVault = (): boolean => !!vault;
export const isSealed = (text: string): boolean => text.startsWith(MARK);

/** Sealed when there is a vault; as it is otherwise, and when sealing fails (a keyring that stopped answering). */
export function seal(text: string): string {
  if (!vault || isSealed(text)) return text;
  try {
    return MARK + vault.seal(text);
  } catch (e) {
    // Security audit 2026-12-11: kept plain so nothing is lost, but said once for each vault handed over, so a store that stopped sealing isn't silent.
    // Never the value, only why.
    if (!warned) {
      warned = true;
      console.error(`[friday] the system's store didn't seal a secret (${e instanceof Error ? e.name : "error"}); it is kept unsealed.`);
    }
    return text;
  }
}

/** What was kept, opened: plain text as it is, sealed text opened, null when it can't be. */
export function unseal(kept: string): string | null {
  if (!isSealed(kept)) return kept;
  if (!vault) return null;
  try {
    return vault.open(kept.slice(MARK.length)) || null;
  } catch {
    return null;
  }
}
