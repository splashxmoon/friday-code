/**
 * A picture that was adjusted: lighter, warmer, turned. CSS can't do all of that, so the page draws it anew from the picture it was, and
 * the design holds the drawn one like any other: whatever shows a design, or takes its code, has a plain picture. Which picture it was
 * made from and how is said in its own data URL, `data:image/webp;from=a1b2…;look=e10.r1;base64,…`, so it goes wherever the picture goes
 * (a save, undo, a version, a second element) and can be taken back from there. A browser passes over what it doesn't know in one.
 */
export interface PictureLook {
  exposure: number;
  contrast: number;
  saturation: number;
  warmth: number;
  tint: number;
  highlights: number;
  shadows: number;
  /** Quarter turns, clockwise. */
  turn: number;
  flipX: boolean;
  flipY: boolean;
  /** Percent. */
  shown: number;
}
export const PLAIN_LOOK: PictureLook = { exposure: 0, contrast: 0, saturation: 0, warmth: 0, tint: 0, highlights: 0, shadows: 0, turn: 0, flipX: false, flipY: false, shown: 100 };
export type Tone = "exposure" | "contrast" | "saturation" | "warmth" | "tint" | "highlights" | "shadows";
const TONES: Record<Tone, string> = { exposure: "e", contrast: "c", saturation: "s", warmth: "w", tint: "t", highlights: "h", shadows: "d" };
const NAMES = Object.fromEntries(Object.entries(TONES).map(([k, v]) => [v, k])) as Record<string, Tone>;
const whole = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n) || 0));

/** "" when nothing about it was changed. */
export function writeLook(l: PictureLook): string {
  const out = (Object.keys(TONES) as Tone[]).flatMap((k) => ((n) => (n ? [`${TONES[k]}${n}`] : []))(whole(l[k], -100, 100)));
  const turn = ((whole(l.turn, -400, 400) % 4) + 4) % 4;
  if (turn) out.push(`r${turn}`);
  if (l.flipX) out.push("x1");
  if (l.flipY) out.push("y1");
  if (whole(l.shown, 0, 100) < 100) out.push(`o${whole(l.shown, 0, 100)}`);
  return out.join(".");
}
export function readLook(text: string): PictureLook {
  const l = { ...PLAIN_LOOK };
  for (const [, k, n] of text.matchAll(/([a-z])(-?\d{1,3})/g)) {
    const tone = NAMES[k!];
    if (tone) l[tone] = whole(Number(n), -100, 100);
    else if (k === "r") l.turn = whole(Number(n), 0, 3);
    else if (k === "x") l.flipX = true;
    else if (k === "y") l.flipY = true;
    else if (k === "o") l.shown = whole(Number(n), 0, 100);
  }
  return l;
}
const MADE = /^\s*data:image\/[\w+.-]+;from=(a[0-9a-f]{20});look=([a-z0-9.-]{2,80});base64,/i;
/** What an adjusted picture was made from, by its id, and how; null for one that is as it came. */
export function originOf(url: string): { from: string; look: string } | null {
  const m = MADE.exec(url.slice(0, 240));
  return m ? { from: m[1]!, look: m[2]! } : null;
}
export const withOrigin = (url: string, from: string, look: string): string => url.replace(/^data:(image\/[\w+.-]+);base64,/, (_, kind: string) => `data:${kind};from=${from};look=${look};base64,`);
/** For code that leaves the app: only the picture. */
export const withoutOrigin = (url: string): string => (originOf(url) ? url.replace(/;from=[^;,]*;look=[^;,]*/, "") : url);

const linear = Float32Array.from({ length: 256 }, (_, n) => ((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))(n / 255));
const screen = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
/** Its light and colours changed, pixel by pixel (red, green, blue, alpha), in place. */
export function tonePixels(px: Uint8ClampedArray, l: PictureLook): void {
  const stop = 2 ** (l.exposure / 50);
  const gains = [stop * (1 + l.warmth * 0.003 + l.tint * 0.001), stop * (1 - l.tint * 0.0025), stop * (1 - l.warmth * 0.003 + l.tint * 0.001)];
  // Light first, as a lens would, in tables: a picture has millions of pixels and only 256 steps.
  const [R, G, B] = gains.map((g) => Float32Array.from({ length: 256 }, (_, n) => screen(Math.min(1, linear[n]! * g)))) as [Float32Array, Float32Array, Float32Array];
  const [high, low] = [l.highlights / 100, l.shadows / 100];
  const steep = l.contrast >= 0 ? 1 + l.contrast / 80 : 1 + l.contrast / 125;
  const vivid = l.saturation >= 0 ? 1 + l.saturation / 66 : 1 + l.saturation / 100;
  for (let i = 0; i < px.length; i += 4) {
    let r = R[px[i]!]!;
    let g = G[px[i + 1]!]!;
    let b = B[px[i + 2]!]!;
    if (high || low) {
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      // Each only where it means something, and never so far that what was lighter comes out darker.
      const to = y + high * y * y * (high > 0 ? 0.72 * (1 - y) : 0.33 * y) + low * 0.72 * (1 - y) ** 2 * (low > 0 ? Math.sqrt(y) : y);
      const by = y > 0.001 ? Math.max(0, to) / y : 1;
      r *= by;
      g *= by;
      b *= by;
    }
    if (steep !== 1) (r = (r - 0.5) * steep + 0.5), (g = (g - 0.5) * steep + 0.5), (b = (b - 0.5) * steep + 0.5);
    if (vivid !== 1) {
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = y + (r - y) * vivid;
      g = y + (g - y) * vivid;
      b = y + (b - y) * vivid;
    }
    px[i] = r * 255;
    px[i + 1] = g * 255;
    px[i + 2] = b * 255;
  }
}
export const hasTone = (l: PictureLook): boolean => (Object.keys(TONES) as Tone[]).some((k) => l[k] !== 0);
/** Seen after turning, left and right are left and right: a turn swaps which way a flip goes. */
export const turned = (l: PictureLook): PictureLook => ({ ...l, turn: (l.turn + 1) % 4, flipX: l.flipY, flipY: l.flipX });
