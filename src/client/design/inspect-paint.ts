/**
 * The four effects painted small, for their thumbnails in the right panel. The real ones (fx-runtime.ts) are a script the board runs
 * in its sandbox; the app's own page runs no such script, so this is the same picture worked out here, in a few hundred points.
 */
import type { DesignFx, FxKind } from "../../design-model.js";
import { readColor, type Rgba, type TokenBook } from "./inspect-values.js";

/** Points across and down. Dither and grain are drawn as they are; the soft ones are scaled up. */
const SIZE: Record<FxKind, [number, number]> = { water: [44, 32], dither: [22, 16], grain: [84, 60], glow: [28, 20] };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const { sin, exp, min, max } = Math;
const unit = (n: number) => max(0, min(1, n));
type Three = [number, number, number];
const three = (c: Rgba | null, or: Three): Three => (c ? [c.r, c.g, c.b] : or);
/** Its own scatter, the same each time: the runtime's shows as stripes at this size. */
const noise = new Float32Array(65536);
for (let i = 0, n = 1; i < noise.length; i++) noise[i] = (n = (n * 48271) % 2147483647) / 1073741823.5 - 1;

/** One picture of an effect, `t` seconds in. */
export function paintFx(canvas: HTMLCanvasElement, fx: DesignFx, book: TokenBook, t: number): void {
  const [W, H] = SIZE[fx.kind];
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const image = ctx.createImageData(W, H);
  const px = image.data;
  const { kind } = fx;
  const a = three(readColor(fx.color, book), [47, 107, 223]);
  const b = fx.color2 ? readColor(fx.color2, book) : null;
  const half = max(...a) / 2;
  const from: Three = kind === "water" ? (a.map((c) => half + (c / 2 - half) * 1.3) as Three) : three(b, kind === "grain" ? (a.map((c) => c * 0.4) as Three) : a);
  const light = three(b, a.map((c) => c + (255 - c) * 0.7) as Three);
  const clear = !b && (kind === "dither" || kind === "glow");
  const amount = fx.amount / 50;
  const zoom = 2 ** ((fx.scale - 50) / 25);
  const s = t * (fx.speed / 40);
  const ar = W / H;
  const wave = (u: number, v: number) => sin(u * ar * 5 + v * 9 + s + sin(v * 14 + u * 4 - s * 0.7) * 0.9) * 0.5 + sin(u * ar * 11 - v * 22 + s * 0.6 + sin(u * 9 + s * 0.4) * 1.4) * 0.28;
  for (let j = 0, o = 0; j < H; j++)
    for (let i = 0; i < W; i++, o += 4) {
      const u = i / W;
      const v = j / H;
      let k = v;
      let shine = 0;
      let add = 0;
      if (kind === "water") {
        const w = wave(u / zoom, v / zoom) * amount;
        k = unit(0.55 - v * 0.35 + w * 0.42);
        shine = unit(exp(-((u - 0.7) ** 2 * ar * ar * 5 + (v - 0.3) ** 2 * 7)) * (0.75 + w * 0.5));
      } else if (kind === "dither") k = v * 0.9 + wave(u, v) * 0.25 + (amount - 1) / 2 > (BAYER[(j % 4) * 4 + (i % 4)]! + 0.5) / 16 ? 1 : 0;
      else if (kind === "grain") add = noise[(j * 977 + i * 31 + ~~(s * 9) * 7919) & 65535]! * 38 * amount;
      else k = unit(exp(-((u - 0.5 - sin(s * 0.8) * 0.07) ** 2 + (v - 0.6 - sin(s * 0.5) * 0.06) ** 2) * (9 / zoom)) * amount);
      for (let c = 0; c < 3; c++) {
        const base = from[c]! + (a[c]! - from[c]!) * k;
        px[o + c] = base + (light[c]! - base) * shine + add;
      }
      px[o + 3] = clear ? k * 255 : 255;
    }
  ctx.putImageData(image, 0, 0);
}
