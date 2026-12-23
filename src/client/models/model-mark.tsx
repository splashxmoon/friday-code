import type { ReactNode } from "react";
import { ModelHostMark, VendorMark } from "../BrandMarks.js";
import { Icon } from "../icons.js";

/** Who made a model, told from its name: their mark where the app has one, else their letter in their colour, else a plain box. */
const MAKERS: [RegExp, (size: number) => ReactNode][] = [
  [/gpt-?oss|openai/i, (s) => <VendorMark vendor="OpenAI" size={s} />],
  [/deepseek/i, (s) => <VendorMark vendor="DeepSeek" size={s} />],
  [/gemma/i, (s) => <VendorMark vendor="Google" size={s} />],
  [/mistral|mixtral|devstral|codestral|magistral|ministral/i, (s) => <ModelHostMark id="mistral" size={s} />],
  [/qwen|qwq/i, (s) => <Letter size={s} color="#6a5cf0">Q</Letter>],
  [/llama/i, (s) => <Letter size={s} color="#0866ff">L</Letter>],
  [/\bphi/i, (s) => <Letter size={s} color="#0f7a6c">P</Letter>],
  [/\bglm|chatglm/i, (s) => <Letter size={s} color="#2f5bd8">G</Letter>],
  [/kimi/i, (s) => <Letter size={s} color="#26262b">K</Letter>],
];
export function Letter({ size, color, children }: { size: number; color: string; children: ReactNode }) {
  return (
    <b className="mdp-letter" style={{ width: size + 2, height: size + 2, background: color }}>
      {children}
    </b>
  );
}
export function ModelMark({ name, size = 16 }: { name: string; size?: number }) {
  return <>{MAKERS.find(([re]) => re.test(name))?.[1](size) ?? <Icon name="box" size={size} />}</>;
}
