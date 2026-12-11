/**
 * A reply that says what it is about to do and then stops.
 *
 * "Let me look at the evaluation files." is a promise, and ending the turn
 * there breaks it: the person is left to type "continue" at something that
 * already knows what comes next. This recognises that shape — the last thing
 * said is an intention, not an answer — so the run can be told to carry on.
 * It errs towards letting a finished answer through: a wrong guess costs one
 * extra turn, a missed one costs the person's attention.
 */
const NOT_A_PROMISE = /let me know|i'll be (here|happy|glad|around)|i'll leave (it|this)|i will leave|let's (talk|chat|discuss)/i;
const INTENT = /^(?:(?:ok(?:ay)?|now|next|first|then|so|alright|great)[,.]?\s+)*(?:let me|let's|i'll|i will|i'm going to|i am going to|i need to|i should|i can now|going to)\b/i;

/**
 * A next step put off until something outside the agent happens, or a time comes: "I'll report once it finishes", "I'll check again
 * in 30 minutes", "I'll act when a thread posts a question", "the wakeup is scheduled". Not a promise broken by the turn ending:
 * told to keep going, the agent could only say "still running" again, a turn spent on nothing (Arun, 2026-12-10: "make the Friday
 * told nudges more smarter and not just spam"; 33 of the week's 45 nudges in his sessions were these). Friday wakes it instead
 * (agent-mesh autoWake).
 */
const DEFERRED =
  /\b(?:when|once|after|until|as soon as)\b.{0,80}?\b(?:finish(?:es|ed)?|completes?|lands?|arrives?|reports?|repl(?:y|ies)|answers?|comes? (?:in|back)|(?:is|are|'s|'re|has|have) (?:done|in|ready|out|free|finished)|posts?|frees?)\b|\bI(?:'ll| will) (?:keep )?(?:wait(?:ing)?|check (?:again|back)|look again|be (?:notified|woken|told))\b|\bat (?:my|the) (?:next )?(?:\d+-minute )?(?:wake(?:-?up)?|check)\b|\b(?:again|back) (?:in|at) (?:about |around )?(?:\d|an?\b|half)|\b(?:wake(?:-?up)?|monitor|waiter)\b.{0,30}\b(?:scheduled|set|notif\w+|reports?)\b|\bnotification\b/i;

/** The last line of a reply when it puts its next step off (DEFERRED), else "". */
export function putOff(text: string): string {
  const t = text.trim();
  if (!t || t.endsWith("?")) return "";
  const last = t.split(/\n+/).filter(Boolean).at(-1)!.trim();
  return DEFERRED.test(last) ? last : "";
}

export function announcesAction(text: string): boolean {
  const t = text.trim();
  if (!t || t.endsWith("?")) return false;
  const last = t.split(/\n+/).filter(Boolean).at(-1)!.trim();
  // Said and left hanging: a colon with nothing after it promises what never comes.
  if (/:$/.test(last) && !/```/.test(t)) return true;
  // Put off until something else happens: waiting, not stalled.
  if (DEFERRED.test(last)) return false;
  const sentence = last.split(/(?<=[.!])\s+/).at(-1) ?? last;
  return !NOT_A_PROMISE.test(sentence) && INTENT.test(sentence.trim());
}
