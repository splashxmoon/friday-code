import { OwnHostMark, ownHostMarked } from "../model-lane-add.js";
import { Icon, type IconName } from "../icons.js";

/**
 * Where people get models, with the address each one's OpenAI-compatible API lives at. `keys` is where the provider hands out keys,
 * for "Get a key". `picks` are the models a new key starts with, the ones of them the provider lists.
 */
export interface Provider {
  id: string;
  name: string;
  baseUrl: string;
  picks: string[];
  keys?: string;
  /** For one with no mark of its own (BrandMarks.tsx). */
  icon?: IconName;
}
export const PROVIDERS: Provider[] = [
  { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", picks: ["gpt-6.2-sol", "gpt-6-luna"], keys: "https://platform.openai.com/api-keys" },
  { id: "anthropic", name: "Anthropic", baseUrl: "https://api.anthropic.com/v1", picks: ["claude-sonnet-5-6", "claude-opus-5-6"], keys: "https://console.anthropic.com/settings/keys" },
  { id: "google", name: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", picks: ["gemini-3.8-flash"], keys: "https://aistudio.google.com/apikey" },
  { id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1", picks: [], keys: "https://console.groq.com/keys" },
  { id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", picks: ["deepseek-chat", "deepseek-reasoner"], keys: "https://platform.deepseek.com/api_keys" },
  { id: "mistral", name: "Mistral", baseUrl: "https://api.mistral.ai/v1", picks: ["mistral-large-latest", "codestral-latest"], keys: "https://console.mistral.ai/api-keys" },
  { id: "together", name: "Together", baseUrl: "https://api.together.xyz/v1", picks: [], keys: "https://api.together.ai/settings/api-keys" },
  { id: "xai", name: "xAI", baseUrl: "https://api.x.ai/v1", picks: [], keys: "https://console.x.ai" },
  // Any server that speaks the OpenAI chat API; one of your own may take no key, as LM Studio's and Ollama's don't.
  { id: "custom", name: "Another server", baseUrl: "", picks: [] },
];
/** The servers people run themselves, which take no key: their address in one press. */
export const LOCAL_SERVERS: { id: string; name: string; baseUrl: string }[] = [
  { id: "ollama", name: "Ollama", baseUrl: "http://localhost:11434/v1" },
  { id: "lmstudio", name: "LM Studio", baseUrl: "http://localhost:1234/v1" },
];

/** The provider's name for a saved server: its own, one of the servers people run themselves, or none for an address. */
export const providerName = (id?: string) => (id === "custom" ? undefined : PROVIDERS.find((p) => p.id === id)?.name ?? LOCAL_SERVERS.find((p) => p.id === id)?.name);
/** An address as saved ones are kept (runner/own-models.ts cleanUrl), to tell whether two are the same. */
export const cleanAddress = (u: string) => u.trim().replace(/\/+$/, "").replace(/\/chat\/completions$/, "");

export const ProviderMark = ({ id, size = 16 }: { id?: string | undefined; size?: number }) => (id && ownHostMarked(id) ? <OwnHostMark provider={id} size={size} /> : <Icon name={PROVIDERS.find((p) => p.id === id)?.icon ?? "server"} size={size} />);

/** Models that don't hold a conversation: heard, drawn, spoken, ranked or turned into numbers. */
const NOT_CHAT = /whisper|transcri|tts|speech|audio|realtime|embed|rerank|moderation|guard|image|dall-e|imagen|veo|sora|video|ocr|clip|babbage|davinci|aqa/i;
/** What a new key starts with: the provider's usual ones it really has, else its first that can chat, else its first. */
export function startWith(found: string[], picks: string[]): string[] {
  const known = picks.filter((p) => found.includes(p));
  return known.length ? known : [found.find((m) => !NOT_CHAT.test(m)) ?? found[0]].filter((m): m is string => !!m);
}
