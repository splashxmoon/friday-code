import path from "node:path";
import { fileURLToPath } from "node:url";
import type { BuildOptions, Plugin } from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
export const CLIENT_ENTRY = path.join(here, "client", "main.tsx");

/**
 * esbuild options for the browser bundle, shared by the dev server (built in
 * memory at startup) and the desktop build (written to disk). Code-split so
 * heavy pieces like syntax highlighting load only when used.
 */
/**
 * `@/…` is src/client/… (tsconfig.json paths). esbuild applies a tsconfig's paths only to files outside node_modules, and run as
 * `npx github:splashxmoon/friday-code` the whole app is inside node_modules, so every `@/` import failed to resolve there: resolved
 * here instead, wherever the code sits.
 */
const clientAlias: Plugin = {
  name: "client-alias",
  setup(build) {
    build.onResolve({ filter: /^@\// }, (args) => build.resolve(`./${args.path.slice(2)}`, { resolveDir: path.join(here, "client"), kind: args.kind, importer: args.importer }));
  },
};

/**
 * CSS modules (the aicss components' `*.module.css`) with their class and keyframe names as `<file>_<name>`, readable and stable,
 * whatever the rest of the bundle's names are minified to. Minified alongside everything else, they were two letters, and one of
 * them landed on "ba", the literal class bot-avatars puts on its canvas, which then took the module's position:absolute and flew to
 * the corner of the page. Each module is scoped on its own (esbuild's own local-css, unminified), and its CSS joins the bundle as
 * ordinary CSS with its names already given; the component gets the same map of names it always did.
 */
const cssModules: Plugin = {
  name: "css-modules-named",
  setup(b) {
    const scoped = new Map<string, string>();
    b.onResolve({ filter: /\.module\.css$/ }, async (args) => {
      if (args.pluginData?.plain) return undefined;
      const r = await b.resolve(args.path, { resolveDir: args.resolveDir, kind: args.kind, importer: args.importer, pluginData: { plain: true } });
      return r.errors.length ? { errors: r.errors } : { path: r.path, namespace: "css-module" };
    });
    b.onLoad({ filter: /.*/, namespace: "css-module" }, async (args) => {
      // Loaded here, not with the file: the packaged app's server imports this file and ships without esbuild.
      const { build } = await import("esbuild");
      const out = await build({
        stdin: { contents: `import names from ${JSON.stringify(args.path)}; globalThis.__cssNames = names;`, resolveDir: path.dirname(args.path), loader: "js" },
        bundle: true,
        write: false,
        format: "iife",
        outdir: "out",
        loader: { ".module.css": "local-css" },
        minifyWhitespace: true,
        logLevel: "silent",
      });
      const js = out.outputFiles.find((f) => f.path.endsWith(".js"))!.text;
      const css = out.outputFiles.find((f) => f.path.endsWith(".css"))?.text ?? "";
      const box: { __cssNames?: Record<string, string> } = {};
      new Function("globalThis", js)(box);
      scoped.set(args.path, css);
      return { contents: `import ${JSON.stringify(`${args.path}?scoped`)}; export default ${JSON.stringify(box.__cssNames ?? {})};`, loader: "js", resolveDir: path.dirname(args.path), watchFiles: [args.path] };
    });
    b.onResolve({ filter: /\?scoped$/ }, (args) => ({ path: args.path, namespace: "css-module-scoped" }));
    b.onLoad({ filter: /.*/, namespace: "css-module-scoped" }, (args) => ({ contents: scoped.get(args.path.replace(/\?scoped$/, "")) ?? "", loader: "css", resolveDir: path.dirname(args.path) }));
  },
};

/**
 * The Design page's icons, each a copy of its own. lucide-react is one list of them all, and esbuild puts everything a list names
 * in the chunk that first reads the list: the first load reads it, so Design's 49 icons were 2.4 KB brotli of the first load
 * though the page itself waits to be opened (2026-12-22). An icon the app shows as well is in twice, some 100 bytes each, and
 * only once Design is opened. What isn't an icon, a type among them, still comes from the list.
 */
const designIcons: Plugin = {
  name: "design-icons",
  setup(build) {
    let files: Promise<Map<string, string>> | undefined;
    const read = async (resolveDir: string) => {
      const { readFile } = await import("node:fs/promises");
      const list = await build.resolve("lucide-react", { kind: "import-statement", resolveDir });
      const at = new Map<string, string>();
      if (list.errors.length) return at;
      for (const m of (await readFile(list.path, "utf8")).matchAll(/export \{([^}]*)\} from ['"](\.\/icons\/[^'"]+)['"]/g))
        for (const n of m[1]!.matchAll(/default as (\w+)/g)) at.set(n[1]!, path.join(path.dirname(list.path), m[2]!));
      return at;
    };
    build.onLoad({ filter: /[\\/]src[\\/]client[\\/]design[\\/][^\\/]+\.tsx$/ }, async (args) => {
      const { readFile } = await import("node:fs/promises");
      const src = await readFile(args.path, "utf8");
      if (!src.includes('from "lucide-react"')) return undefined;
      const at = await (files ??= read(path.dirname(args.path)));
      const contents = src.replace(/^import \{([^}]*)\} from "lucide-react";?/gm, (all: string, names: string) => {
        const own: string[] = [];
        const rest: string[] = [];
        for (const name of names.split(",").map((n) => n.trim()).filter(Boolean)) {
          const [, from = "", to = from] = /^(\w+)(?:\s+as\s+(\w+))?$/.exec(name) ?? [];
          const file = at.get(from);
          if (file) own.push(`import ${to} from ${JSON.stringify(`design-icon:${file}`)};`);
          else rest.push(name);
        }
        if (rest.length) own.push(`import { ${rest.join(", ")} } from "lucide-react";`);
        // As many lines as it was, so what the maps say of the rest of the file stays true.
        return own.join(" ") + "\n".repeat(all.split("\n").length - 1);
      });
      return { contents, loader: "tsx", resolveDir: path.dirname(args.path) };
    });
    build.onResolve({ filter: /^design-icon:/ }, (args) => ({ path: args.path.slice(12), namespace: "design-icon", sideEffects: false }));
    build.onLoad({ filter: /.*/, namespace: "design-icon" }, async (args) => {
      const { readFile } = await import("node:fs/promises");
      return { contents: await readFile(args.path, "utf8"), loader: "js", resolveDir: path.dirname(args.path) };
    });
  },
};

/**
 * A lazy chunk's own stylesheet (chunks/*.css) is never loaded: esbuild writes one per chunk that imports CSS, but the page only
 * links app.css, which already has every one of those rules (bench/chunk-css.mts: 124 files, 27 MB, no rule app.css lacks).
 * Dropped from the output, so the dev server doesn't hold them and the desktop app doesn't ship them.
 */
const noChunkCss: Plugin = {
  name: "no-chunk-css",
  setup(build) {
    const isChunkCss = (f: string) => /[\\/]chunks[\\/][^\\/]+\.css(\.map)?$/.test(f);
    build.onEnd(async (r) => {
      if (r.outputFiles) {
        for (let i = r.outputFiles.length - 1; i >= 0; i--) if (isChunkCss(r.outputFiles[i]!.path)) r.outputFiles.splice(i, 1);
        return;
      }
      const dir = path.join(build.initialOptions.outdir!, "chunks");
      const { readdir, rm } = await import("node:fs/promises");
      for (const f of await readdir(dir).catch(() => [] as string[])) if (isChunkCss(path.join(dir, f))) await rm(path.join(dir, f), { force: true });
    });
  },
};

export function clientBuildOptions(outdir: string, write: boolean): BuildOptions {
  return {
    plugins: [clientAlias, designIcons, cssModules, noChunkCss],
    // replay.js: a recording or watch link's page on its own, a fraction of app.js and its chunks (src/fast-load.ts, shellRoute).
    // The open-source edition (FRIDAY_EDITION=local, src/local/main.ts) is the app alone, from its own entry.
    entryPoints:
      // And voice input's worker (voice-worker.ts): Whisper on this computer, loaded only when the mic is first pressed.
      { app: path.join(here, "client", "local-main.tsx"), "voice-worker": path.join(here, "client", "voice-worker.ts") },
    bundle: true,
    format: "esm",
    splitting: true,
    target: "es2022",
    jsx: "automatic",
    // Names minified too (spec 13: 1,984 KB at start, whitespace minified only), with CSS modules' class names kept as they were
    // written (cssModules above): minified with the rest they were two letters, and one of them clashed with a library's own class.
    minifyWhitespace: true,
    minifySyntax: true,
    minifyIdentifiers: true,
    outdir,
    entryNames: "[name]",
    chunkNames: "chunks/[name]-[hash]",
    assetNames: "assets/[name]-[hash]",
    // The aicss components style themselves with CSS modules; class names are scoped at build time (cssModules).
    loader: { ".woff": "file", ".woff2": "file", ".ttf": "file", ".module.css": "local-css" },
    define: { "process.env.NODE_ENV": '"production"' },
    // The open-source edition's scripts each get a map beside them, never loaded by the page (no sourceMappingURL comment): Point
    // at it reads one only when someone points, to name the component and the file and line it is defined at (point-source.ts;
    // Arun, 2026-12-02). Nothing is added to the scripts themselves, so no first load grows. The hosted client builds none.
    ...(process.env.FRIDAY_EDITION === "local" ? { sourcemap: "external" as const, sourcesContent: false } : {}),
    write,
    logLevel: "error",
  };
}
