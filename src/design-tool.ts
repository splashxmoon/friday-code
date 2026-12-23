import { addFrame, keepOwn } from "./design-ops.js";
import { allIds, findNode, layerName, mapNode, oneRoot, readHtml, walk, type DesignDoc, type DesignFrame, type DNode } from "./design-model.js";
import { DesignError, marked, pickTokens, tokensUsed, type Designs } from "./designs.js";
import type { MeshResult, MeshToolDef } from "./agent-mesh.js";

/**
 * design, the friday server's tool for the Design page's designs, in Friday on this computer (app.ts sets it on the mesh, as it does
 * show_ui's): a thread's agent reads what the person drew, to build it, and puts a frame on a design when they ask for one there.
 * A design open in the page takes it in within a few seconds. It reaches the designs of the workspace its thread is in and no
 * others, and asks nobody: it changes no file, and the page can undo what it did.
 */

/** Offered in every thread, so every word of it is paid for in every thread. */
export const DESIGN_TOOL: MeshToolDef = {
  name: "design",
  description:
    "The person's designs on Friday's Design page: read one to build it, or put a frame on one when they ask. html has every style inline (no classes, no <style>), states in data-hover and data-pressed, and keeps data-d on elements you keep.",
  inputSchema: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["list", "read", "add_frame", "update_frame"] },
      design: { type: "string", description: "Its id or name. Left out: the last one changed." },
      frame: { type: "string", description: "Its id or name." },
      node: { type: "string", description: "A data-d: only that element." },
      name: { type: "string" },
      w: { type: "number" },
      h: { type: "number", description: "0: as tall as what is in it." },
      html: { type: "string" },
    },
    required: ["action"],
    additionalProperties: false,
  },
  annotations: { destructiveHint: false, openWorldHint: false },
};

/** What one answer may take of an agent's context. */
const MOST = 40_000;
const sizeOf = (f: DesignFrame) => (f.w === null && f.h === null ? "sized by what is in it" : `${f.w ?? "auto"} x ${f.h ?? "auto"}`);
const frameLine = (f: DesignFrame) => `"${f.name}" (${f.id}), ${sizeOf(f)}`;
const words = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** 0 is as tall (or wide) as what is in it; anything that is no number leaves it as it is. */
const side = (v: unknown): number | null | undefined => (typeof v !== "number" || !Number.isFinite(v) || v < 0 ? undefined : v === 0 ? null : v);

/** The first few layers of something too long to show whole, each with the id to read it by. */
function outline(root: DNode): string {
  const out: string[] = [];
  walk(root, (n, _, depth) => {
    if (n.tag === "#text" || out.length >= 80) return false;
    out.push(`${"  ".repeat(depth)}${n.id} <${n.tag}> ${layerName(n)}, ${marked(n).length} characters`);
    if (depth >= 3) return false;
  });
  return out.join("\n");
}

/** What was in the html that a design doesn't keep, said so the agent can put it right: it can't see the board. */
function leftOut(html: string, root: DNode, doc: DesignDoc): string {
  const out: string[] = [];
  if (/<style[\s>]/i.test(html) || /<[^>]*\sclass(?:Name)?\s*=/.test(html)) out.push("classes and <style> do nothing here: every style has to be inline");
  if (/<script[\s>]/i.test(html)) out.push("scripts were left out");
  if (/\ssrc\s*=\s*["']?\s*(?:https?:|\/|\.)/i.test(html) || /url\(\s*["']?\s*(?:https?:|\/|\.)/i.test(html)) out.push("pictures from an address were left out: use a data:image address, or draw it with CSS or inline <svg>");
  const known = new Set(doc.tokens.map((t) => t.name));
  const lost = [...tokensUsed([{ root } as DesignFrame]).keys()].filter((n) => !known.has(n) && !new RegExp(`var\\(\\s*${n}\\s*,`).test(html)).slice(0, 8);
  if (lost.length) out.push(`this design has no ${lost.join(", ")}: write the value instead`);
  return out.length ? `\nTo put right: ${out.join("; ")}.` : "";
}

export function designTool(d: { designs: (sid: string) => Promise<Designs | null>; by: string }) {
  const no = (output: string): MeshResult => ({ output, isError: true });

  /** The design meant: by id, by name (the last one changed of that name), or with nothing said the last one changed. */
  const pick = async (designs: Designs, said: string): Promise<DesignDoc | null> => {
    if (said && (await designs.rev(said)) !== null) return designs.get(said);
    const all = await designs.all();
    const hit = said ? all.find((c) => c.name.toLowerCase() === said.toLowerCase()) : all[0];
    return hit ? designs.get(hit.id) : null;
  };
  const frameIn = (doc: DesignDoc, said: string) => doc.frames.find((f) => f.id === said) ?? doc.frames.find((f) => f.name.toLowerCase() === said.toLowerCase());
  const names = (doc: DesignDoc) => doc.frames.slice(0, 40).map(frameLine).join("; ");

  const read = (doc: DesignDoc, args: Record<string, unknown>): MeshResult => {
    const head = `"${doc.name}" (${doc.id})${doc.folder ? `, for ${doc.folder}` : ""}, ${doc.frames.length} ${doc.frames.length === 1 ? "frame" : "frames"}`;
    const said = words(args.frame, 120);
    const node = words(args.node, 40);
    const only = said ? frameIn(doc, said) : node ? doc.frames.find((f) => findNode(f.root, node)) : undefined;
    if (said && !only) return no(`There's no frame "${said}" in "${doc.name}". It has: ${names(doc) || "none yet"}.`);
    const el = only && node ? findNode(only.root, node) : null;
    if (node && !el) return no(`There's no element ${node} in ${only ? `"${only.name}"` : `"${doc.name}"`}.`);
    const shown = only ? [only] : doc.frames;
    const used = tokensUsed(el && only ? [{ ...only, root: el }] : shown);
    const tokens = pickTokens(doc.tokens.filter((t) => used.has(t.name)), shown);
    const said2 = tokens.length ? `\nTokens in it: ${tokens.map((t) => `${t.name}: ${t.value}`).join("; ")}` : "";
    const notes = doc.notes.filter((n) => !n.done && shown.some((f) => f.id === n.frame)).slice(0, 20);
    const left = notes.length ? `\nNotes on it: ${notes.map((n) => `${n.node ?? n.frame}: ${n.text.replace(/\s+/g, " ").slice(0, 300)}`).join("; ")}` : "";
    if (el && only) {
      const html = marked(el);
      return { output: `${head}\n${frameLine(only)}, element ${el.id}${said2}\n${html.length <= MOST ? html : `Too long to show whole. Read a part of it with node:\n${outline(el)}`}` };
    }
    let room = MOST;
    const body = shown.map((f) => {
      const html = marked(f.root);
      if (html.length <= room) {
        room -= html.length;
        return `${frameLine(f)}\n${html}`;
      }
      return only ? `${frameLine(f)}\nToo long to show whole. Read a part of it with node:\n${outline(f.root)}` : `${frameLine(f)}: not shown, ${html.length} characters. Read it with frame.`;
    });
    return { output: `${head}${said2}${left}\n${body.join("\n") || "Nothing on it yet."}` };
  };

  const add = async (designs: Designs, args: Record<string, unknown>): Promise<MeshResult> => {
    const html = typeof args.html === "string" ? args.html : "";
    const root = oneRoot(readHtml(html, new Set()));
    if (!root) return no("html is empty: give the frame's one root element, styled inline.");
    const said = words(args.design, 120);
    let doc = await pick(designs, said);
    // An id that leads nowhere is a design that was deleted, not the name of a new one.
    if (!doc && /^d(?=[a-z]*\d)[a-z0-9]{8,}$/.test(said)) return no("That design isn't there any more. List them, or give a name to start a new one.");
    const fresh = !doc;
    doc ??= await designs.create({ name: said || words(args.name, 120) || "From a thread" }, d.by);
    const kept = await designs.adopt(doc.id, root);
    let id = "";
    const saved = await designs.change(doc.id, (now) => {
      const r = addFrame(now, { name: words(args.name, 120) || layerName(root), root: kept, w: side(args.w), h: side(args.h) });
      id = r.frame.id;
      return r.doc;
    });
    const f = saved?.frames.find((x) => x.id === id);
    if (!saved || !f) return no("That design was deleted just now. Add it to another.");
    return { output: `Added ${frameLine(f)} to ${fresh ? "a new design, " : ""}"${saved.name}" (${saved.id}). The person sees it on the Design page.${leftOut(html, f.root, saved)}` };
  };

  const update = async (designs: Designs, args: Record<string, unknown>): Promise<MeshResult> => {
    const said = words(args.design, 120);
    const doc = await pick(designs, said);
    if (!doc) return no(said ? `There's no design "${said}".` : "There are no designs yet.");
    const which = words(args.frame, 120);
    const node = words(args.node, 40);
    const at = which ? frameIn(doc, which) : node ? doc.frames.find((f) => findNode(f.root, node)) : undefined;
    if (!at) return no(`${which ? `There's no frame "${which}"` : node ? `There's no element ${node}` : "Say which frame"} in "${doc.name}". It has: ${names(doc) || "none yet"}.`);
    const html = typeof args.html === "string" ? args.html : "";
    const [name, w, h] = [words(args.name, 120), side(args.w), side(args.h)];
    if (!html.trim() && !name && w === undefined && h === undefined) return no("Nothing to change: give html, name, w or h.");
    let wrong = "";
    let drawn: DNode | null = null;
    const saved = await designs.change(doc.id, async (now) => {
      wrong = "";
      const f = now.frames.find((x) => x.id === at.id);
      if (!f) return (wrong = "That frame was deleted just now."), now;
      let root = f.root;
      if (html.trim()) {
        const old = node ? findNode(root, node) : root;
        if (!old) return (wrong = `There's no element ${node} in "${f.name}" any more.`), now;
        // Only the ids of what it replaces: one from elsewhere on the board would be there twice.
        const ids = allIds({ frames: [{ ...f, root: old }] });
        const got = oneRoot(readHtml(html, ids));
        if (!got) return (wrong = "html is empty: give the one element that takes its place, styled inline."), now;
        // It stands where the old one stood, so a note left on that is still on this.
        // What only Friday reads isn't written by the agent: an instance it wrote again is still one, with its change its own.
        drawn = keepOwn(old, await designs.adopt(now.id, findNode(got, old.id) ? got : { ...got, id: old.id }));
        const next = drawn;
        root = node ? mapNode(root, node, () => next) : next;
      }
      const next: DesignFrame = { ...f, root, ...(name ? { name } : {}), ...(w !== undefined ? { w } : {}), ...(h !== undefined ? { h } : {}) };
      return { ...now, frames: now.frames.map((x) => (x === f ? next : x)) };
    });
    if (!saved) return no("That design was deleted just now.");
    if (wrong) return no(wrong);
    const f = saved.frames.find((x) => x.id === at.id)!;
    return { output: `Changed ${frameLine(f)} in "${saved.name}". The person sees it on the Design page.${drawn ? leftOut(html, drawn, saved) : ""}` };
  };

  return {
    tool: DESIGN_TOOL,
    async call(sid: string, _lane: string, args: Record<string, unknown>): Promise<MeshResult> {
      const designs = await d.designs(sid);
      if (!designs) return no("This thread isn't in a workspace, so there are no designs here.");
      try {
        switch (args.action) {
          case "list": {
            const all = await designs.all();
            if (!all.length) return { output: "No designs yet. add_frame starts one." };
            return { output: `${all.slice(0, 40).map((c) => `"${c.name}" (${c.id}), ${c.frames} ${c.frames === 1 ? "frame" : "frames"}${c.folder ? `, for ${c.folder}` : ""}`).join("\n")}${all.length > 40 ? `\nand ${all.length - 40} older` : ""}` };
          }
          case "read": {
            const said = words(args.design, 120);
            const doc = await pick(designs, said);
            return doc ? read(doc, args) : no(said ? `There's no design "${said}".` : "There are no designs yet.");
          }
          case "add_frame":
            return await add(designs, args);
          case "update_frame":
            return await update(designs, args);
          default:
            return no("action is one of list, read, add_frame, update_frame.");
        }
      } catch (e) {
        if (e instanceof DesignError) return no(e.message);
        throw e;
      }
    },
  };
}
