import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { EngineMark, LinearMark, SlackMark } from "./BrandMarks.js";
import { FridayMark, Icon } from "./icons.js";
import { openOutside } from "./openOutside.js";
import { BlobFace } from "./teammate-face.js";
import { REPO_URL, WHATS_NEW, notesUrl, type BentoArt } from "./whats-new.js";
import "./whats-new-bento.css";

/**
 * What's new as the release's own bento (Arun, 2026-12-01, of the v0.4.9 cover: "instead of the whats new modal thing we should
 * have this appear with our own modal design for it"). The kit dialog's frame, close and foot (whats-new.css); inside, a headline
 * tile with what else came, then the release's tiles, each a small piece of the app over one title line and one description line,
 * the same in every tile. Loaded only when the sheet opens (WhatsNew.tsx).
 */
export function BentoSheet({ onClose }: { onClose: () => void }) {
  const got = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    got.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const { version, summary, bento } = WHATS_NEW;
  if (!bento) return null;
  return createPortal(
    <div className="overlay wn-overlay wnb-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="wn wnb" role="dialog" aria-modal="true" aria-label={`What's new in Friday ${version}`}>
        <div className="wnb-grid">
          <div className="wnb-hero">
            <div className="wnb-brand">
              <FridayMark size={22} />
              Friday
            </div>
            <span className="wnb-ver">
              <i aria-hidden="true" />
              New in {version}
            </span>
            <h2>{bento.headline}</h2>
            <p className="wnb-sub">{summary}</p>
            {bento.also.length > 0 && (
              <div className="wnb-also">
                <h3>Also new</h3>
                <ul>
                  {bento.also.map((a) => (
                    <li key={a}>
                      <span className="wnb-tick" aria-hidden="true">
                        <Icon name="check" size={10} />
                      </span>
                      {a}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          {bento.tiles.map((t, i) => (
            <div key={t.art} className={`wnb-tile${i === 0 ? " wide" : ""}`} style={{ animationDelay: `${60 + i * 45}ms` }}>
              <div className="wnb-stage" aria-hidden="true">
                <Art art={t.art} />
              </div>
              <div className="wnb-cap">
                <b>{t.title}</b>
                <span>{t.line}</span>
              </div>
            </div>
          ))}
        </div>
        <button type="button" className="wn-x wnb-x" aria-label="Close" onClick={onClose}>
          <Icon name="x" size={14} />
        </button>
        <footer className="wn-foot">
          <button type="button" className="wn-notes" onClick={() => openOutside(notesUrl(version))}>
            Read the full notes
            <Icon name="arrowUpRight" size={13} />
          </button>
          <button type="button" className="wn-notes wn-star" onClick={() => openOutside(REPO_URL)}>
            <Icon name="star" size={13} />
            Star on GitHub
          </button>
          <button ref={got} type="button" className="btn small primary wn-got" onClick={onClose}>
            Got it
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}

// The tiles' drawings: small pieces of the app as the release cover draws them (HQ release-covers/0.4.11).
const CAPTAIN = "v2:Ivy-7";
const tick = <span className="wnb-mk ok" aria-hidden="true"><Icon name="check" size={9} /></span>;

function Art({ art }: { art: BentoArt }) {
  // 0.4.24 ("Design it. Build it."): the Design page's chat, canvas and controls, the Models page's limits, local model and key, a plan
  // gone on with, a step cut short by a message, the sidebar's threads by project. As the cover draws them (HQ release-covers/0.4.24).
  if (art === "design")
    return (
      <div className="wnb-card wnb-dsn">
        <div className="wnb-dsnchat">
          <div className="wnb-who"><EngineMark tool="claude" size={12} />Claude Code</div>
          <div className="wnb-dsnst"><Icon name="check" size={11} />Read Card.tsx</div>
          <div className="wnb-dsnst on"><span className="wnb-mk live" aria-hidden="true" />Drawing Trip</div>
          <div className="wnb-dsnask">Ask<i /></div>
        </div>
        <div className="wnb-dsnboard">
          <span className="wnb-dsntag">Drawing Trip</span>
          <div className="wnb-dsnframe"><b>Sunrise paddle</b><span>2 hours</span><i>Book a spot<em>$48</em></i></div>
        </div>
        <div className="wnb-dsnctl">
          <div>Fill<span><i className="fill" />EF6A3A</span></div>
          <div>Type<span>Inter<em>14</em></span></div>
          <div>Shadow<span><i className="shade" />Soft</span></div>
        </div>
      </div>
    );
  if (art === "models")
    return (
      <div className="wnb-card wnb-rows wnb-mdl">
        {([["claude", "Claude Code", 38], ["codex", "Codex", 18]] as const).map(([t, name, pct]) => (
          <div key={t} className="wnb-line"><EngineMark tool={t} size={12} /><span>{name}</span><i className="wnb-track"><i style={{ width: `${pct}%` }} /></i><em>{pct}%</em></div>
        ))}
        <div className="wnb-line"><Icon name="box" size={12} /><span>Qwen3 8B</span><em className="ok">Running</em></div>
        <div className="wnb-line"><Icon name="key" size={12} /><span>Mistral</span><em className="ok">Working</em></div>
      </div>
    );
  if (art === "finish")
    return (
      <div className="wnb-card wnb-rows wnb-steps wnb-fin">
        <div className="wnb-hd"><EngineMark tool="codex" size={12} /><b>Plan</b><em>2 of 3</em></div>
        <div className="wnb-line">{tick}<span>Fix the rounding</span></div>
        <div className="wnb-line">{tick}<span>Add a test</span></div>
        <div className="wnb-line"><span className="wnb-mk live" aria-hidden="true" /><span>Update the docs</span><em className="wnb-run">Goes on</em></div>
      </div>
    );
  if (art === "sendnow")
    return (
      <div className="wnb-card wnb-rows wnb-now">
        <div className="wnb-line wnb-later"><span className="wnb-mk todo" aria-hidden="true" /><span>Running tests</span><em>cut short</em></div>
        <div className="wnb-nowsaid"><span className="wnb-bub">Round to cents first</span></div>
        <div className="wnb-line"><span className="wnb-mk live" aria-hidden="true" /><b>Rounding to cents</b></div>
      </div>
    );
  if (art === "projects")
    return (
      <div className="wnb-card wnb-side">
        <div className="wnb-proj"><i>H</i>harbor<em>2</em></div>
        <div className="wnb-thr on"><i className="wnb-sd w" /><b>Sync offline edits</b><span>feat/sync</span><span className="wnb-df"><span className="a">+71</span><span className="d">−2</span></span><EngineMark tool="claude" size={11} /></div>
        <div className="wnb-thr"><i className="wnb-sd d" /><b>Fix the checkout test</b><span>fix/checkout</span><span className="wnb-df"><span className="a">+12</span><span className="d">−3</span></span><EngineMark tool="codex" size={11} /></div>
      </div>
    );
  // 0.4.23 ("Less disk. More talk."): Settings › Storage's total and its button, a message from one thread to another, the clean-up's
  // steps, the split card's accounts, a bar of whole thread tabs. As the release cover draws them (HQ release-covers/0.4.23).
  if (art === "storage")
    return (
      <div className="wnb-card wnb-sto">
        <div className="wnb-stoh"><span><b>8.2 GB</b>Friday uses</span><span><b>74 GB</b>free on this disk</span><i>Free 3.1 GB</i></div>
        <div className="wnb-stob">{([["w", 46], ["t", 20], ["p", 16], ["c", 10], ["o", 8]] as const).map(([k, w]) => <i key={k} className={k} style={{ width: `${w}%` }} />)}</div>
        {([["w", "Workspaces", "3.8 GB"], ["t", "Trash", "1.6 GB"], ["p", "Projects", "1.3 GB"]] as const).map(([k, name, size]) => (
          <div key={k} className="wnb-line"><i className={`wnb-stok ${k}`} /><span>{name}</span><em>{size}</em></div>
        ))}
      </div>
    );
  if (art === "reach")
    return (
      <div className="wnb-card wnb-agree">
        <div className="wnb-who"><EngineMark tool="claude" size={11} />Totals<Icon name="arrowRight" size={11} /><EngineMark tool="codex" size={11} />Receipts</div>
        <p>I changed how cents round. Check your totals.</p>
        <div className="wnb-line">{tick}<span>Delivered</span></div>
      </div>
    );
  if (art === "cleanup")
    return (
      <div className="wnb-card wnb-rows wnb-steps">
        <div className="wnb-line">{tick}<span>Work kept on its branch</span></div>
        <div className="wnb-line">{tick}<span>Packages cleared</span><em>1.9 GB</em></div>
        <div className="wnb-line">{tick}<span>Caches cleared</span><em>420 MB</em></div>
        <div className="wnb-line wnb-later"><span className="wnb-mk todo" aria-hidden="true" /><span>Next clean-up</span><em>in 6 h</em></div>
      </div>
    );
  if (art === "accounts")
    return (
      <div className="wnb-card wnb-qtabs">
        <div className="wnb-qt on"><EngineMark tool="claude" size={13} /><span>Main</span><em>34% used</em><Icon name="check" size={12} /></div>
        <div className="wnb-qt"><EngineMark tool="claude" size={13} /><span>Work</span><em>12% used</em></div>
        <div className="wnb-qt"><EngineMark tool="claude" size={13} /><span>Team</span><em>0% used</em></div>
      </div>
    );
  if (art === "wholetabs")
    return (
      <div className="wnb-card wnb-tabbar">
        <span className="on"><i className="wnb-sd w" /><EngineMark tool="claude" size={12} /><b>Totals</b><Icon name="x" size={11} /></span>
        <span><i className="wnb-sd d" /><b>Icons</b></span>
      </div>
    );
  // 0.4.21 (2026-12-20, "Talk to Friday."): the listening well over the jobs it split, a question, its states, quick start's tabs,
  // a branch renamed. As the release cover draws them (HQ release-covers/0.4.21).
  if (art === "talk")
    return (
      <div className="wnb-card wnb-talk">
        <div className="wnb-well"><i className="wnb-rec" /><b>Listening</b><span className="wnb-bars">{[5,11,16,8,14,6,12,17,9,4,10,15,7,13].map((h, i) => <i key={i} style={{ height: h }} />)}</span><em>0:18</em></div>
        <p className="wnb-heard">Fix the rounding, add dark mode, <span>and research how others do invoices</span></p>
        {([["Fix the rounding", "Here", "claude", "Claude Code"], ["Dark mode in settings", "New thread", "codex", "Codex"], ["Invoice research", "New thread", "claude", "Claude Code"]] as const).map(([t, w, tool, name]) => (
          <div key={t} className="wnb-job"><span>{t}</span><em className={w === "Here" ? "" : "n"}>{w}</em><span className="wnb-taker"><EngineMark tool={tool} size={12} />{name}</span></div>
        ))}
        <div className="wnb-talkft"><span><Icon name="check" size={10} />3 jobs · 2 new threads</span><i>Send 1 · start 2 threads</i></div>
      </div>
    );
  if (art === "ask")
    return (
      <div className="wnb-card wnb-ask">
        <div className="wnb-qh"><b>Research patching</b><span>Who takes it?</span></div>
        <div className="wnb-qc"><p>Who should do the research?</p><div className="wnb-opts"><i>Claude Code</i><i>Both</i></div></div>
      </div>
    );
  if (art === "states")
    return (
      <div className="wnb-card wnb-rows wnb-steps wnb-states">
        <div className="wnb-line wnb-later"><span className="wnb-mk todo" aria-hidden="true" /><span>Starting the mic</span></div>
        <div className="wnb-line"><span className="wnb-mk" aria-hidden="true"><i className="wnb-rec" /></span><b>Listening</b><em>0:12</em></div>
        <div className="wnb-line"><span className="wnb-mk live" aria-hidden="true" /><b>Splitting into jobs</b><em>0:14</em></div>
        <div className="wnb-line">{tick}<span>Sent · started 2 threads</span></div>
      </div>
    );
  if (art === "quicktabs")
    return (
      <div className="wnb-card wnb-qtabs">
        <div className="wnb-qt on"><i className="wnb-sd w" /><span>Fix the rounding</span><em>working</em></div>
        <div className="wnb-qt"><i className="wnb-sd a" /><span>Dark mode in settings</span><em>asks you</em></div>
        <div className="wnb-qt"><i className="wnb-sd d" /><span>Invoice research</span><em>done</em></div>
      </div>
    );
  if (art === "branch")
    return (
      <div className="wnb-card wnb-brn">
        <div className="wnb-bl">Branch</div>
        <div className="wnb-bf">fix/cart-rounding<i /></div>
        <div className="wnb-bo">friday/fix-the-rounding-c86f</div>
      </div>
    );
  // 0.4.15 (2026-12-09, "The crew works overnight"): the night's log, a coding tool's own check, the phone, Slack and Linear, the repo's ways.
  if (art === "night")
    return (
      <div className="wnb-card wnb-rows wnb-night">
        <div className="wnb-hd"><Icon name="moon" size={12} /><b>While you were away</b><em>11 pm – 7 am</em></div>
        <div className="wnb-line"><BlobFace seed="Sage" size={14} /><span><b>Sage</b> replied in #support</span><em>allowed overnight · <u>Undo</u></em></div>
        <div className="wnb-line"><BlobFace seed="Nova" size={14} /><span><b>Nova</b> pushed nova/docs-fix</span><em><u>Undo</u></em></div>
        <div className="wnb-line"><span className="wnb-mk todo" aria-hidden="true" /><span>Deploy to production</span><em>waits for you</em></div>
      </div>
    );
  if (art === "done")
    return (
      <div className="wnb-card wnb-rows wnb-done">
        <div className="wnb-hd"><EngineMark tool="claude" size={12} /><b>Claude Code</b></div>
        <div className="wnb-line">{tick}<span>Done means</span><em>tests pass</em></div>
        <div className="wnb-line">{tick}<span>Checked</span><em>14 tests</em></div>
        <div className="wnb-line">{tick}<span>Second review</span><em>Codex</em></div>
      </div>
    );
  if (art === "phone")
    return (
      <div className="wnb-ph">
        <div className="wnb-card wnb-note">
          <div className="wnb-who"><FridayMark size={12} />Friday<span>now</span></div>
          <b>Claude Code needs you</b>
          <span>Run the migration?</span>
          <div className="wnb-btns"><i className="p">Allow</i><i>Deny</i></div>
        </div>
      </div>
    );
  if (art === "chat")
    return (
      <div className="wnb-card wnb-rows wnb-agents">
        <div className="wnb-row"><SlackMark size={12} /><b>Maya</b><span>@Friday fix login</span></div>
        <div className="wnb-row"><LinearMark size={12} /><b>ENG-212</b><span>To Friday</span></div>
        <div className="wnb-row"><FridayMark size={12} /><b>Friday</b><span className="wnb-chip">On it</span></div>
      </div>
    );
  if (art === "ways")
    return (
      <div className="wnb-card wnb-rows wnb-ways">
        <div className="wnb-hd"><Icon name="folder" size={12} /><b>web-app</b><em>how it works</em></div>
        <div className="wnb-line"><span>Test</span><code>npm test</code></div>
        <div className="wnb-line"><span>Lint</span><code>npm run lint</code></div>
        <div className="wnb-line"><span>Commits</span><code>fix(cart): …</code></div>
      </div>
    );
  // 0.4.14 (Arun, 2026-12-08: the "Your crew, always on" cover, approved): the box, the crew kept running, Race, clean cards, limits.
  if (art === "box")
    return (
      <div className="wnb-card wnb-box">
        <span className="wnb-ctx"><Icon name="terminal" size={11} />Terminal · <code>npm test</code> · <b>3 failed</b></span>
        <p className="wnb-typed">fix these and open a PR</p>
        <div className="wnb-row wnb-to"><EngineMark tool="claude" size={12} /><span>Goes to <b>Claude Code</b></span><kbd>Tab</kbd></div>
      </div>
    );
  if (art === "keep")
    return (
      <div className="wnb-card wnb-keep">
        <b>Keep the crew working?</b>
        <span>Sage and Nova are on tasks.</span>
        <div className="wnb-btns"><i className="p">Keep running</i><i>Quit all</i></div>
      </div>
    );
  if (art === "race")
    return (
      <div className="wnb-card wnb-rows wnb-agents">
        <div className="wnb-row"><EngineMark tool="claude" size={12} /><b>Claude Code</b><span>+4 −0</span></div>
        <div className="wnb-row"><EngineMark tool="codex" size={12} /><b>Codex</b><span className="wnb-chip">Leads</span></div>
        <div className="wnb-row"><EngineMark tool="cursor" size={12} /><b>Cursor</b><span>Running tests…</span></div>
      </div>
    );
  if (art === "cards")
    return (
      <div className="wnb-card wnb-rows wnb-agents">
        <div className="wnb-row"><Icon name="file" size={12} /><b>Tracker</b><span>Doc · Sage</span></div>
        <div className="wnb-row"><Icon name="grid" size={12} /><b>Channels</b><span>Table · 24 rows</span></div>
        <div className="wnb-row"><Icon name="mail" size={12} /><b>Hello</b><span>Email · Send</span></div>
      </div>
    );
  if (art === "limits")
    return (
      <div className="wnb-card wnb-rows wnb-agents">
        <div className="wnb-row"><BlobFace seed="Sage" size={14} /><b>Sage</b><span>Haiku</span></div>
        <div className="wnb-row"><BlobFace seed="Nova" size={14} /><b>Nova</b><span>Sonnet · a refactor</span></div>
      </div>
    );
  if (art === "ticket")
    return (
      <div className="wnb-flow">
        <div className="wnb-card wnb-issue">
          <div className="wnb-who"><b className="wnb-num">#214</b>Issue</div>
          <p>Cart total is off</p>
        </div>
        <span className="wnb-arrow" aria-hidden="true"><Icon name="arrowRight" size={13} /></span>
        <div className="wnb-card wnb-rows wnb-steps">
          <div className="wnb-line">{tick}<span>Planned</span></div>
          <div className="wnb-line">{tick}<span>Built</span></div>
          <div className="wnb-line">{tick}<span>Checked</span></div>
          <div className="wnb-line">{tick}<span>Reviewed</span></div>
        </div>
        <span className="wnb-arrow" aria-hidden="true"><Icon name="arrowRight" size={13} /></span>
        <div className="wnb-card wnb-pr">
          <div className="wnb-who"><Icon name="gitPullRequest" size={13} />Fix rounding</div>
          <span className="wnb-chip">Ready to merge</span>
        </div>
      </div>
    );
  if (art === "layout")
    return (
      <div className="wnb-card wnb-quad">
        {(["claude", "codex", "cursor", "claude"] as const).map((t, i) => (
          <div key={i} className="wnb-q">
            <div className="wnb-qh"><EngineMark tool={t} size={11} />{["Cart fix", "Search", "Sign-up", "Dark mode"][i]}</div>
            <i style={{ width: `${[78, 62, 70, 54][i]}%` }} />
            <i style={{ width: `${[52, 74, 44, 66][i]}%` }} />
          </div>
        ))}
      </div>
    );
  if (art === "review")
    return (
      <div className="wnb-card wnb-rv">
        <div className="wnb-seg"><span className="on">Changes</span><span>Summary</span><span>Commits</span></div>
        <div className="wnb-row"><Icon name="file" size={12} /><b>cart.ts</b><span><em className="ad">+8</em> <em className="rm">−3</em></span></div>
        <div className="wnb-row"><Icon name="file" size={12} /><b>cart.test.ts</b><span><em className="ad">+21</em></span></div>
      </div>
    );
  if (art === "browser")
    return (
      <div className="wnb-card wnb-br">
        <div className="wnb-url"><Icon name="globe" size={11} /><span>localhost:3000</span><Icon name="phone" size={11} /></div>
        <div className="wnb-page">
          <i style={{ width: "46%" }} />
          <div className="wnb-pt"><i style={{ width: "70%" }} /><i style={{ width: "52%" }} /></div>
          <span className="wnb-pin" aria-hidden="true"><Icon name="pointer" size={12} /></span>
        </div>
      </div>
    );
  if (art === "move")
    return (
      <div className="wnb-mv">
        <div className="wnb-card wnb-pc"><Icon name="monitor" size={14} /><b>MacBook</b><span>here</span></div>
        <div className="wnb-card wnb-th"><EngineMark tool="claude" size={12} /><b>Cart fix</b><span>fix/cart</span></div>
        <div className="wnb-card wnb-pc"><Icon name="server" size={14} /><b>Studio</b><span>carries on</span></div>
      </div>
    );
  if (art === "tabs")
    return (
      <div className="wnb-card wnb-win">
        <div className="wnb-grp" style={{ flex: 0.62 }}>
          <div className="wnb-bar">
            <span className="wnb-tb on"><EngineMark tool="claude" size={11} />Dark mode</span>
          </div>
          <div className="wnb-bd">
            <span className="wnb-bub me">Add a dark mode</span>
            <div className="wnb-said"><b><EngineMark tool="claude" size={11} />Claude Code</b>Done: a toggle in the header.</div>
          </div>
        </div>
        <div className="wnb-grp" style={{ flex: 1.6 }}>
          <div className="wnb-bar">
            <span className="wnb-tb">Thread <span className="wnb-n">2</span></span>
            <span className="wnb-tb on"><Icon name="file" size={11} />theme.ts</span>
            <span className="wnb-tb"><Icon name="globe" size={11} />localhost</span>
            <span className="wnb-tb"><Icon name="terminal" size={11} />Terminal</span>
          </div>
          <div className="wnb-bd">
            <div className="wnb-code"><i>1</i><em>export const</em> themes = {"{"}</div>
            <div className="wnb-code ad"><i>2</i>  dark: <span className="s">"#141416"</span>,</div>
            <div className="wnb-code ad"><i>3</i>  light: <span className="s">"#ffffff"</span>,</div>
            <div className="wnb-code"><i>4</i>{"};"}</div>
          </div>
        </div>
      </div>
    );
  if (art === "checks")
    return (
      <div className="wnb-card wnb-checks">
        <div className="wnb-who"><EngineMark tool="claude" size={14} />Claude Code</div>
        <p>Dark mode on every page.</p>
        <div className="wnb-row">{tick}<b>Verified</b><span>14 tests</span></div>
        <div className="wnb-row">{tick}<b>Walked</b><span>in a browser</span></div>
        <div className="wnb-row">{tick}<b>Reviewed</b><span>by Codex</span></div>
      </div>
    );
  if (art === "threadtab")
    return (
      <>
        <div className="wnb-card wnb-rows wnb-agents">
          <div className="wnb-hd">Agents <span>2</span></div>
          <div className="wnb-row"><EngineMark tool="claude" size={14} /><b>Claude Code</b><span className="wnb-chip">Checked</span></div>
          <div className="wnb-row"><EngineMark tool="codex" size={14} /><b>Codex</b><span className="wnb-chip">Done</span></div>
        </div>
        <div className="wnb-add"><Icon name="plus" size={12} />Add agent</div>
      </>
    );
  // 0.4.18 (2026-12-16): the "Split it up. Land it as one." cover's tiles (HQ release-covers/0.4.18): linked threads, the checks,
  // the Pull request panel, Work in, the message box. Each row says what that part of the app says, in its words.
  // 0.4.19 (2026-12-18, "Every repo. Nothing lost."): repos in one thread, the Messages list, a move off a computer that went away,
  // Commit and open PR under a reply, a setup read from .paradev.
  if (art === "repos")
    return (
      <div className="wnb-card wnb-rows wnb-sealed">
        {(["web", "api", "shared"] as const).map((r, i) => (
          <div className="wnb-line" key={r}><Icon name="folder" size={12} /><span>{r}</span><em><code>{["+48 −12", "+31 −4", "+9 −2"][i]}</code></em></div>
        ))}
        <div className="wnb-foot"><b>3 repos</b><em>One commit and ship</em></div>
      </div>
    );
  if (art === "messages")
    return (
      <div className="wnb-card wnb-rows wnb-sealed">
        <div className="wnb-line"><code>3</code><span>Fix the cart totals for tax</span></div>
        <div className="wnb-line wnb-cur"><code>7</code><span>Round to two places</span></div>
        <div className="wnb-line"><code>12</code><span>Add a test for 0.005</span></div>
      </div>
    );
  if (art === "away")
    return (
      <div className="wnb-card wnb-rows wnb-sealed">
        <div className="wnb-line"><span className="wnb-mk todo" aria-hidden="true" /><span>MacM4 offline</span><em>10 min</em></div>
        <div className="wnb-line">{tick}<span>Last turn's work</span><em>saved</em></div>
        <div className="wnb-line"><span className="wnb-mk live" aria-hidden="true" /><span>Carrying on</span><em>Studio</em></div>
      </div>
    );
  if (art === "commitpr")
    return (
      <div className="wnb-ph">
        <div className="wnb-card wnb-note">
          <span>Totals round to two places now.</span>
          <div className="wnb-btns"><i className="p">Commit and open PR</i></div>
        </div>
      </div>
    );
  if (art === "setup")
    return (
      <div className="wnb-card wnb-rows wnb-ways">
        <div className="wnb-hd"><Icon name="file" size={12} /><b>.paradev/config.json</b></div>
        <div className="wnb-line"><span>Setup</span><code>npm ci</code></div>
        <div className="wnb-line">{tick}<span>Set up on this computer</span></div>
      </div>
    );
  if (art === "linked")
    return (
      <div className="wnb-card wnb-rows wnb-agents wnb-linked">
        <div className="wnb-row">{tick}<b>Cart totals</b><span className="wnb-tool"><EngineMark tool="claude" size={11} />Claude Code</span><span className="wnb-st"><span className="wnb-chip">Done</span></span></div>
        <div className="wnb-row"><span className="wnb-mk live" aria-hidden="true" /><b>Tax rules</b><span className="wnb-tool"><EngineMark tool="codex" size={11} />Codex</span><span className="wnb-st"><span className="wnb-chip going">Checking</span></span></div>
        <div className="wnb-row"><span className="wnb-mk todo" aria-hidden="true" /><b>Receipts</b><span className="wnb-tool"><EngineMark tool="claude" size={11} />Claude Code</span><span className="wnb-st"><span className="wnb-chip held">Waits on tax.ts</span></span></div>
        <div className="wnb-foot"><b>3 linked threads</b><em>Lands as one commit</em></div>
      </div>
    );
  if (art === "fastchecks")
    return (
      <div className="wnb-card wnb-rows wnb-sealed">
        <div className="wnb-line">{tick}<span>Type check</span><em>4.1 s</em></div>
        <div className="wnb-line">{tick}<span>Tests</span><em>12 of 412</em></div>
        <div className="wnb-line"><span className="wnb-mk live" aria-hidden="true" /><span>Merged copy</span><em className="wnb-run">Checking</em></div>
      </div>
    );
  if (art === "prpanel")
    return (
      <div className="wnb-card wnb-rows wnb-prp">
        <div className="wnb-hd"><Icon name="gitPullRequest" size={12} /><b>#818 Cart rounding</b><em>Open</em></div>
        <div className="wnb-line">{tick}<span>Checks</span><em>6 passed</em></div>
        <div className="wnb-line">{tick}<span>Review</span><em>Approved</em></div>
        <div className="wnb-btns wnb-pad"><i className="p">Squash and merge</i><i>Watch</i></div>
      </div>
    );
  if (art === "workin")
    return (
      <div className="wnb-card wnb-menu">
        <div className="wnb-hd"><b>Runs on</b></div>
        <div className="wnb-mi"><Icon name="monitor" size={13} />This Mac</div>
        <div className="wnb-mi on"><Icon name="monitor" size={13} />Mac mini<Icon name="check" size={12} /></div>
        <div className="wnb-mi"><Icon name="plus" size={13} />Add a computer…</div>
        <div className="wnb-mi"><Icon name="box" size={13} />Sandbox</div>
      </div>
    );
  if (art === "composer")
    return (
      <div className="wnb-cmp">
        <div className="wnb-card wnb-note">
          <div className="wnb-who">Queued<span>sends after this turn</span></div>
          <b>Also update the README</b>
          <div className="wnb-btns"><i>Send now</i><i>Take back</i></div>
        </div>
        <div className="wnb-card wnb-mbox">
          <span className="wnb-plus"><Icon name="plus" size={12} /><i aria-hidden="true" /></span>
          <span className="wnb-file"><b>Pasted text</b>900 lines</span>
        </div>
      </div>
    );
  // 0.4.20 (2026-12-20, "Any computer. Every step."): Runs on, a computer set up step by step, an agreement kept, usage per account.
  if (art === "runson")
    return (
      <div className="wnb-card wnb-rows wnb-agents wnb-runson">
        <div className="wnb-row"><i className="wnb-dot" /><b>This Mac</b><span>MacBook Pro</span></div>
        <div className="wnb-row cur"><i className="wnb-dot" /><b>boat</b><span>Linux VM · UTM</span><span className="wnb-go">Set up and link</span></div>
        <div className="wnb-row"><i className="wnb-dot" /><b>edai400</b><span>ssh</span><span className="wnb-chip held">Linked</span></div>
        <div className="wnb-row"><i className="wnb-dot off" /><b>Studio</b><span>Tailscale · asleep</span></div>
      </div>
    );
  if (art === "placesteps")
    return (
      <div className="wnb-card wnb-rows wnb-steps">
        <div className="wnb-line">{tick}<span>Sending the repo</span><em>2.1 MB</em></div>
        <div className="wnb-line">{tick}<span>Cloning on boat</span><em>4 s</em></div>
        <div className="wnb-line"><span className="wnb-mk live" aria-hidden="true" /><span>Signing in Codex</span><em>now</em></div>
        <div className="wnb-line wnb-later"><span className="wnb-mk todo" aria-hidden="true" /><span>Starting the thread</span></div>
      </div>
    );
  if (art === "agree")
    return (
      <div className="wnb-card wnb-agree">
        <div className="wnb-who"><EngineMark tool="claude" size={11} /><EngineMark tool="codex" size={11} />Agreed between agents</div>
        <p>The API returns cents; the web app formats them.</p>
        <div className="wnb-line">{tick}<span>Kept in the code</span></div>
      </div>
    );
  if (art === "calm")
    return (
      <div className="wnb-card wnb-rows wnb-agents wnb-calm">
        <div className="wnb-row cur"><b>Round the cart total</b><span className="wnb-df"><span className="a">+12</span><span className="d">−3</span></span></div>
        <div className="wnb-row"><span>Tax test for 0.005</span><span className="wnb-chip">PR open</span></div>
        <div className="wnb-row"><span>Cents in the API</span><span className="wnb-chip merged">Merged</span></div>
      </div>
    );
  if (art === "usage")
    return (
      <div className="wnb-card wnb-usage">
        {([["claude", "Claude · Max", "62% · 3 h", 62], ["codex", "Codex · Pro", "18% · Mon", 18]] as const).map(([t, name, when, pct]) => (
          <div key={t} className="wnb-acct">
            <div className="wnb-who"><EngineMark tool={t} size={11} /><b>{name}</b><em>{when}</em></div>
            <i className="wnb-track"><i style={{ width: `${pct}%` }} /></i>
          </div>
        ))}
      </div>
    );
  // 0.4.16 (2026-12-11): the "Your own personal software factory" cover's tiles.
  if (art === "steps")
    return (
      <div className="wnb-card wnb-rows wnb-steps">
        <div className="wnb-line">{tick}<span>Project</span><em>web-app</em></div>
        <div className="wnb-line">{tick}<span>Plans with</span><em><EngineMark tool="claude" size={11} /> Claude Code · <EngineMark tool="codex" size={11} /> Codex</em></div>
        <div className="wnb-line"><span className="wnb-mk live" aria-hidden="true" /><span>Ships as</span><em>Pull request</em></div>
        <div className="wnb-btns"><i>Back</i><i className="p">Continue</i></div>
      </div>
    );
  if (art === "note")
    return (
      <div className="wnb-card wnb-note">
        <code className="wnb-add-line">4 + ## Notes</code>
        <div className="wnb-row"><b>You</b><span>on line 4</span><span className="wnb-chip">On it</span></div>
        <p>One line is enough.</p>
      </div>
    );
  if (art === "commit")
    return (
      <div className="wnb-card wnb-commit">
        <div className="wnb-btns"><i>Commit</i><i className="p">Commit and open PR</i></div>
      </div>
    );
  if (art === "search")
    return (
      <div className="wnb-card wnb-rows wnb-search">
        <p className="wnb-typed">slack</p>
        <div className="wnb-row"><SlackMark size={13} /><b>Slack</b><span>Connections</span></div>
        <div className="wnb-line">{tick}<span>Morning brief in Slack</span></div>
      </div>
    );
  if (art === "sealed")
    return (
      <div className="wnb-card wnb-rows wnb-sealed">
        <div className="wnb-line">{tick}<span>Keys sealed</span></div>
        <div className="wnb-line">{tick}<span>Agents kept from keys</span></div>
        <div className="wnb-line">{tick}<span>Old phones cut off</span></div>
      </div>
    );
  if (art === "git")
    return (
      <div className="wnb-card wnb-git">
        <div className="wnb-msg">Add a dark mode toggle</div>
        <div className="wnb-split">
          <span><Icon name="gitCommit" size={13} />Commit 3 files</span>
          <span><Icon name="chevronDown" size={11} /></span>
        </div>
        <div className="wnb-next">then <b>Push</b> · <b>Create pull request</b></div>
      </div>
    );
  return (
    <div className="wnb-card wnb-rows wnb-capt">
      <div className="wnb-hd"><BlobFace seed={CAPTAIN} size={18} /><b>web-app</b><em>Dark mode</em></div>
      <div className="wnb-line">{tick}<span>Plan approved</span><em>9:02</em></div>
      <div className="wnb-line"><span className="wnb-mk live" aria-hidden="true" /><span>Building</span><em>2 agents</em></div>
      <div className="wnb-line"><span className="wnb-mk todo" aria-hidden="true" /><span>Release</span><em>your OK</em></div>
    </div>
  );
}
