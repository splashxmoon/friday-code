/**
 * Whether what is asked can look at a picture, known before anything is sent (the Design page's chat says so by its box).
 *
 * Every coding tool Friday runs is handed pictures (runner/ask.ts): as part of the message, or as files it opens itself. What can't
 * look at one is the model behind it, where that reads only words. Those are known by the names they go by; a model with a name that
 * says nothing is let try, and is told to say so when it can't see what it was sent (designs.ts designPrompt).
 */
const WORDS_ONLY = /deepseek|gpt-oss|gpt-3\.5|\bo[13]-mini|codestral|devstral|mercury|grok-code|kimi-k2(?!\.[5-9])|minimax-m|qwen[\d.]*-?coder|qwq|llama-?3(?:\.[13])?(?![.\d])|glm-[\d.]+(?!v|[\d.]*v)|command-r|nemotron|starcoder|phi-[34](?!.*vision)/i;
const SEEING = /vision|[-_.]vl(?:[-_.:]|$)|\d+(?:\.\d+)?v(?:[-_.:]|$)|multimodal|omni/i;
export const seesPictures = (model: string): boolean => !WORDS_ONLY.test(model) || SEEING.test(model);
