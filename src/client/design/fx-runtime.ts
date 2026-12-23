/**
 * The moving fills (water, dither, grain, glow), as a script with no imports: the board runs it in its sandbox, and exported
 * code carries it. A string, not a function: minifying the app would leave exported code nobody could read.
 *
 * `window.__designFx.start(root)` finds every element with a `data-fx` (a DesignFx as JSON) in `root` and keeps a canvas behind
 * what is in it; elements that come, go or change later are followed. `stop()` holds the picture, `still()` draws one of each
 * where it stands. Nothing is drawn off screen, in a hidden tab, or twice under prefers-reduced-motion.
 *
 * Water and glow are soft, so they are worked out small and scaled up; dither is drawn one pixel a cell; all of them share a few
 * milliseconds a frame, and one that has to wait goes first in the next.
 */
import type { DesignFx, FxKind } from "../../design-model.js";

/** What each looks like as it is first put on (the approved picture's colours). A colour2 left out is worked out, or see-through. */
export const FX_LOOKS: Record<FxKind, DesignFx> = {
  water: { kind: "water", color: "#3a9698", color2: "#ffc48c", amount: 50, scale: 50, speed: 40 },
  dither: { kind: "dither", color: "#2f6bdf", color2: "#161a28", amount: 50, scale: 50, speed: 40 },
  grain: { kind: "grain", color: "#d6966e", color2: "#543e34", amount: 50, scale: 50, speed: 40 },
  glow: { kind: "glow", color: "#be78ff", color2: "#181428", amount: 50, scale: 50, speed: 40 },
};

export const FX_RUNTIME = String.raw`(() => {
  if (window.__designFx) return;
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const { sin, exp, min, max, round } = Math;
  const unit = (n) => max(0, min(1, n));
  const items = new Map();
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const noise = new Float32Array(65536);
  for (let i = 0; i < 65536; i++) noise[i] = (sin(i * 12.9898) * 43758.5453) % 1;
  let root = document, playing = false, frame = 0, clock = 0, last = 0;

  // Any CSS colour as [r, g, b]. The canvas never has a transition, or it would answer with the colour before.
  const dot = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  function rgb(canvas, color) {
    canvas.style.color = color;
    dot.fillStyle = getComputedStyle(canvas).color;
    dot.fillRect(0, 0, 1, 1);
    return [...dot.getImageData(0, 0, 1, 1).data];
  }

  function read(it) {
    const { kind, color, color2, amount = 50, scale = 50, speed = 40 } = JSON.parse(it.text);
    const a = rgb(it.canvas, color), b = color2 ? rgb(it.canvas, color2) : null, half = max(a[0], a[1], a[2]) / 2;
    // Mixed from: a deeper shade of itself (water), or the second colour.
    const from = kind === "water" ? a.map((c) => half + (c / 2 - half) * 1.3) : b || (kind === "grain" ? a.map((c) => c * 0.4) : a);
    Object.assign(it, { kind, a, from, clear: !b && /dither|glow/.test(kind), light: b || a.map((c) => c + (255 - c) * 0.7), amount: amount / 50, zoom: 2 ** ((scale - 50) / 25), speed: speed / 40 });
    it.canvas.style.imageRendering = kind === "dither" ? "pixelated" : "";
  }

  function draw(it) {
    const { canvas, kind, a, from, light, amount, zoom, clear } = it, w = canvas.offsetWidth, h = canvas.offsetHeight;
    const long = max(w, h), ar = w / h, t = (clock / 1000) * it.speed;
    if (!w || !h) return;
    // The soft ones are worked out small and scaled up; dither has a pixel a cell.
    const size = kind === "water" ? 160 * max(1, min(2, 1 / zoom)) : kind === "glow" ? 96 : kind === "dither" ? min(480, long / max(1, 3 * zoom)) : min(800, (long * 2) / max(1, zoom));
    const W = max(1, round((w * size) / long)), H = max(1, round((h * size) / long));
    if (!it.image || canvas.width !== W || canvas.height !== H) it.image = it.ctx.createImageData((canvas.width = W), (canvas.height = H));
    const px = it.image.data;
    const wave = (u, v) => sin(u * ar * 5 + v * 9 + t + sin(v * 14 + u * 4 - t * 0.7) * 0.9) * 0.5 + sin(u * ar * 11 - v * 22 + t * 0.6 + sin(u * 9 + t * 0.4) * 1.4) * 0.28;
    for (let j = 0, o = 0; j < H; j++)
      for (let i = 0; i < W; i++, o += 4) {
        const u = i / W, v = j / H;
        let k = v, shine = 0, add = 0;
        if (kind === "water") {
          const s = wave(u / zoom, v / zoom) * amount;
          k = unit(0.55 - v * 0.35 + s * 0.42);
          shine = unit(exp(-((u - 0.7) ** 2 * ar * ar * 5 + (v - 0.3) ** 2 * 7)) * (0.75 + s * 0.5));
        } else if (kind === "dither") k = v * 0.9 + wave(u, v) * 0.25 + (amount - 1) / 2 > (BAYER[(j % 4) * 4 + (i % 4)] + 0.5) / 16 ? 1 : 0;
        else if (kind === "grain") add = noise[(j * 977 + i * 31 + ~~(t * 9) * 7919) & 65535] * 38 * amount;
        else k = unit(exp(-((u - 0.5 - sin(t * 0.8) * 0.07) ** 2 + (v - 0.6 - sin(t * 0.5) * 0.06) ** 2) * (9 / zoom)) * amount);
        for (let c = 0; c < 3; c++) {
          const base = from[c] + (a[c] - from[c]) * k;
          px[o + c] = base + (light[c] - base) * shine + add;
        }
        px[o + 3] = clear ? k * 255 : 255;
      }
    it.ctx.putImageData(it.image, 0, 0);
    it.drawn = true;
    it.due = clock + (kind === "dither" || kind === "grain" ? 75 : 33);
  }

  function tick(now) {
    frame = 0;
    if (!playing || calm.matches) return;
    clock += min(50, now - last);
    last = now;
    for (const [el, it] of [...items]) {
      if (!it.seen || clock < it.due || (it.drawn && !it.speed)) continue;
      draw(it);
      // To the back, so they take turns.
      items.delete(el);
      items.set(el, it);
      if (performance.now() - now > 6) break;
    }
    wake();
  }
  const wake = () => (frame ||= requestAnimationFrame(tick));

  const redraw = (it, all) => it && (it.seen || all === true ? draw(it) : (it.drawn = false));
  const inView = new IntersectionObserver((all) =>
    all.forEach((s) => {
      const it = items.get(s.target);
      if (it && (it.seen = s.isIntersecting) && !it.drawn) draw(it);
    }),
  );
  const sized = new ResizeObserver((all) => all.forEach((s) => redraw(items.get(s.target))));

  function scan(all) {
    for (const [el, it] of items) {
      if (el.isConnected && el.dataset.fx) continue;
      inView.unobserve(el);
      sized.unobserve(el);
      it.canvas.remove();
      items.delete(el);
    }
    for (const el of root.querySelectorAll("[data-fx]:not(img,input,textarea,select,video,svg,svg *)")) {
      let it = items.get(el);
      if (!it) {
        const canvas = document.createElement("canvas");
        canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;z-index:-1;border-radius:inherit;pointer-events:none;transition:none!important";
        items.set(el, (it = { canvas, ctx: canvas.getContext("2d"), due: 0 }));
        inView.observe(el);
        sized.observe(el);
      }
      if (it.canvas.parentNode !== el) el.prepend(it.canvas);
      if (all !== true && it.text === el.dataset.fx) continue;
      it.text = el.dataset.fx;
      read(it);
      redraw(it, all);
    }
  }
  const changes = new MutationObserver(scan);
  // One picture of each, on screen or not, its colours read again.
  function still(r) {
    root = r || root;
    changes.disconnect();
    changes.observe(root, { subtree: true, childList: true, attributeFilter: ["data-fx"] });
    scan(true);
  }

  // :where weighs nothing, so an element's own position wins.
  const css = new CSSStyleSheet();
  css.replaceSync(":where([data-fx]) { position: relative; isolation: isolate }");
  document.adoptedStyleSheets.push(css);
  calm.addEventListener("change", wake);

  window.__designFx = {
    still,
    start(r) {
      playing = true;
      still(r);
      wake();
    },
    stop() {
      playing = false;
    },
  };
})();`;
