import { readFile } from "node:fs/promises";
import path from "node:path";
import { GUIDE_MARK } from "./backdrops.js";

/**
 * The one skill that teaches a coding agent to run linked threads well in Friday (docs/superpowers/specs/
 * 2026-12-22-friday-command-and-skill-design.md; Arun, 2026-12-22: "We can do it like paradev and fix any gaps").
 *
 * One text, read only when the work needs it: as a skill file in the shared library, which each coding tool reads by itself or is told
 * of (runner/shared-skills.ts), and as `friday help orchestrate` for a tool with no skills or a sandbox that can't see the file. What
 * it says is therefore not in the instructions every conversation carries. Every command line in it is run by a test.
 */
export const ORCHESTRATE = `# Splitting work into linked threads in Friday

Only for an agent inside a Friday thread. You are in one if you have Friday's tools (start_session, manage_threads) or \`friday list\` answers. If you have neither, stop reading: this isn't for you, and nothing here will work.

A linked thread is another agent, on its own task, in its own copy of the code. You stay the lead: you decide the split, answer what comes back, and check the result. Friday keeps the list, says where each one stands, wakes you, and brings the work together.

## Use the tools, or the command

Use Friday's tool when it is in your list. Otherwise run the command in your shell. They do the same thing under the same rules.

| To | Tool | Command |
| --- | --- | --- |
| Propose threads | start_session | \`friday start plan.json\` |
| See them all | manage_threads list | \`friday list\` |
| Read one | manage_threads check | \`friday read "Rates"\` |
| Tell one something | message_session | \`friday tell "Rates" "The type is Money, not number"\` |
| Ask one something | ask_session | \`friday ask "Rates" "Which file has the rounding?"\` |
| Give one more work | manage_threads hand_off | \`friday hand "Rates" --file note.md\` |
| Be woken when one ends | wake_me_when thread | \`friday wake --thread "Rates" --then "Read its API"\` |
| Wait here instead | manage_threads wait | \`friday wait --all --for 90\` |
| Stop one | manage_threads stop | \`friday stop "Rates"\` |
| Bring them together | manage_threads bring_together | \`friday bring\` |
| Agree a shared shape | propose_agreement | \`friday agree --with "Cart" --title "Money" --terms "amount: cents" --files src/money.ts\` |

If the shell can't find \`friday\`, run "$FRIDAY_CLI" in its place. \`friday help <verb>\` says what each takes, \`--json\` gives one line of JSON, and \`friday tools\` lists everything else Friday can do here. Put long text in a file rather than in quotes.

## Split only when it pays

Split when there are two to four pieces that touch different files and can each be finished alone. Do it yourself when the pieces lean on each other, when it is one small change, or when you'd spend longer explaining it than doing it. A linked thread can't start threads of its own.

## Write each task so it stands alone

The other agent sees your task and the code, and nothing of your conversation. Say:

- what to build and why, in the person's own words where you have them
- where: the files and folders it owns. No two threads own the same file
- what done looks like, and the command that proves it
- anything it must not touch

If two threads share a type, an endpoint or a name, put it in the plan as an agreement, with its exact terms. Use after only when one truly builds on another's finished work: it starts once that one ends.

\`\`\`json
{
  "threads": [
    { "title": "Rates", "does": "Rate lookups", "task": "Add ...", "owns": ["src/rates/"] },
    { "title": "Cart", "does": "Totals in the cart", "task": "Use ...", "owns": ["src/cart/"], "after": ["Rates"] }
  ],
  "agreements": [
    { "title": "Money", "terms": "Money is { cents: number, currency: string }", "files": ["src/money.ts"], "between": ["Rates", "Cart"] }
  ]
}
\`\`\`

## Then let go

1. Propose the threads and end your turn with one line on why you split it this way. The person presses Start. Friday tells you when they have.
2. End your turn again. Friday wakes you when a thread stops short, needs something, or hands you a report. Don't do their parts, don't check in, don't poll. Wait in your shell only when you have something to do the moment one ends.
3. When you are woken, read that thread. Trust where Friday says it stands (done, checks failed, stopped short, waiting on the person) and the files it changed, over what it says about itself.
4. Fix what you can with one clear note to it. If the same thing fails twice, change the task or do it yourself. Don't ask the person to settle what you can settle.

## Bring it together and check once

When the last thread ends, Friday merges them into your branch as one commit by itself. If two of them changed the same lines it asks you: answer with settle, keeping what both meant. To bring some in sooner, use bring.

Friday runs no checks on the result. That is yours, once: read the whole diff, run the project's tests and type check, open anything that shows on screen. Fix what is wrong here, in your own thread. Then finish with what changed, what you ran and what it showed, and what is still open.
`;

const SKILL = `---
name: friday-orchestrate
description: Split a task into linked threads in the Friday app, each its own coding agent in its own copy of the code, and bring their work back together. Use inside a Friday thread when work divides into separate pieces that can run at once, when asked to parallelize, delegate or use several agents, or to check on, message or merge linked threads. Not outside Friday.
---
${GUIDE_MARK}

${ORCHESTRATE}`;

/** The skill in the shared library, kept current, and never over a version someone made their own (they took Friday's line out). */
export async function ensureOrchestrateSkill(library: string, write: (file: string, text: string) => Promise<unknown>): Promise<void> {
  const file = path.join(library, "friday-orchestrate", "SKILL.md");
  const now = await readFile(file, "utf8").catch(() => null);
  if (now === null || (now.includes(GUIDE_MARK) && now !== SKILL)) await write(file, SKILL);
}
export const ORCHESTRATE_SKILL = SKILL;
