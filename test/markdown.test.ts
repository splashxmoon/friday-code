import assert from "node:assert/strict";
import test from "node:test";
import { md } from "../src/client/markdown.js";

/**
 * The small Markdown of issue bodies, release notes and asides (client/markdown.ts). Its output is set as HTML, so the only tags
 * it may write are its own, and the only attributes the three of a link.
 */

const A = /<a href="[^"<>\s]*" target="_blank" rel="noopener">/g;
/** Every tag in the output is one md() writes whole: no attribute but a link's own three, no link inside a link. */
function safe(html: string, note: string): void {
  const rest = html.replace(A, "").replace(/<\/?(?:p|a|code|strong|em|ul|ol|li|blockquote|pre|h[3-6]|table|thead|tbody|tr|th|td)>|<div class="table-wrap">|<\/div>/g, "");
  assert.doesNotMatch(rest, /[<>"]/, `${note}: only whole tags of its own in ${html}`);
  assert.equal((html.match(/<a[\s>]/g) ?? []).length, (html.match(A) ?? []).length, `${note}: every link is well formed`);
  assert.doesNotMatch(html, /<a [^>]*>(?:(?!<\/a>)[\s\S])*<a /, `${note}: no link inside a link`);
  // Inside a tag and outside the href's value, nothing reads as a style or a handler.
  for (const tag of html.match(/<[^>]*>/g) ?? []) assert.doesNotMatch(tag.replace(/ href="[^"]*"/, ""), /\b(?:style|on\w+)\s*=/i, `${note}: no style or handler attribute in ${tag}`);
}

test("ordinary links, addresses, bold and code render as before", () => {
  assert.equal(md("See [the docs](https://example.com/a?b=1&c=2) now"), '<p>See <a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener">the docs</a> now</p>');
  assert.equal(md("Go to https://example.com/x today"), '<p>Go to <a href="https://example.com/x" target="_blank" rel="noopener">https://example.com/x</a> today</p>');
  assert.equal(md("(http://localhost:3000/a)"), '<p>(<a href="http://localhost:3000/a" target="_blank" rel="noopener">http://localhost:3000/a</a>)</p>');
  assert.equal(md("**bold** and `code` and *soft*"), "<p><strong>bold</strong> and <code>code</code> and <em>soft</em></p>");
  assert.equal(md("[**bold**](https://example.com)"), '<p><a href="https://example.com" target="_blank" rel="noopener"><strong>bold</strong></a></p>');
  assert.equal(md("- one\n- [two](https://example.com)"), '<ul><li>one</li><li><a href="https://example.com" target="_blank" rel="noopener">two</a></li></ul>');
  assert.equal(md("<b>x</b> & \"y\""), "<p>&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;</p>");
});

test("only http(s) addresses become links", () => {
  for (const s of ["[x](javascript:alert(1))", "[x](data:text/html,hi)", "[x](file:///etc/passwd)", "[x](//example.com)", "javascript:alert(1)"]) assert.doesNotMatch(md(s), /<a/, s);
});

/** Security audit 2026-12-11: the address pass ran over the link pass's output, ending the first href early. */
test("a link holding a second address never writes an attribute", () => {
  const payloads = [
    "[x](https://a.example/(https://b/style=position:fixed;inset:0...)",
    "[x](https://a.example/(https://b/style=position:fixed;inset:0;z-index:9999)",
    "[x](https://a.example/(https://b/'onmouseover='alert(1))",
    "[x](https://a.example/(https://b/onmouseover=alert(1)//)",
    '[x](https://a.example/(https://b/"onmouseover="alert(1))',
    "[x](https://a.example/'onmouseover='alert(1)'style='position:fixed)",
    "[x](https://a.example/[y](https://b/onmouseover=alert(1)))",
    "[https://c/onmouseover=alert(1)](https://a.example/)",
    "[x (https://c/style=x](https://a.example/)",
    "https://a.example/(https://b/style=x <https://c/onload=x> `https://d/(https://e/onfocus=x`",
    "**[x](https://a.example/**(https://b/style=x**)",
  ];
  for (const p of payloads) for (const text of [p, `- ${p}`, `> ${p}`, `# ${p}`, `| ${p} |`]) safe(md(text), text);
  // The first payload: the outer link is not one (an address holds no bracket), and each address is a whole link of its own.
  const html = md(payloads[0]!);
  assert.equal(html, '<p>[x](<a href="https://a.example/" target="_blank" rel="noopener">https://a.example/</a>(<a href="https://b/style=position:fixed;inset:0..." target="_blank" rel="noopener">https://b/style=position:fixed;inset:0...</a>)</p>');
});
