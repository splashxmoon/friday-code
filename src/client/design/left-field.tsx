/** A field of a token's card, in the Tokens tab and where a type style is changed. */
import { useCallback, useEffect, useRef, useState } from "react";
import { TextField } from "@/components/affect/text-field";

/** One field of the card: kept on Enter, when it is left and when the card closes; Escape puts back what was there. */
export function Field({ label, text, save, select }: { label: string; text: string; save: (typed: string) => string | null; select?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const kept = useRef({ draft, text, save });
  kept.current = { draft, text, save };
  const commit = useCallback(() => {
    const { draft, text, save } = kept.current;
    if (draft === null) return;
    const why = draft.trim() === text ? null : save(draft);
    setError(why);
    if (why === null) setDraft(null);
  }, []);
  // A press outside takes the card away before the field hears that it was left.
  useEffect(() => () => {
    const { draft, text, save } = kept.current;
    if (draft !== null && draft.trim() !== text) save(draft);
  }, []);
  useEffect(() => {
    if (select) input.current?.select();
  }, [select]);
  return (
    <TextField
      ref={input}
      size="sm"
      label={label}
      value={draft ?? text}
      error={error ?? undefined}
      dir="ltr"
      spellCheck={false}
      autoComplete="off"
      autoCapitalize="off"
      onChange={(e) => (setError(null), setDraft(e.target.value))}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
          e.currentTarget.select();
        } else if (e.key === "Escape" && draft !== null) {
          e.preventDefault();
          e.stopPropagation();
          kept.current.draft = null;
          setDraft(null);
          setError(null);
        }
      }}
    />
  );
}
