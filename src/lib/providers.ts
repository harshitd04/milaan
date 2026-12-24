/** Names and defaults shared by the settings screen and the server. */
export const PROVIDERS = {
  deepseek: { name: "DeepSeek", header: "x-deepseek-key", env: "DEEPSEEK_API_KEY", url: "https://platform.deepseek.com/api_keys" },
  openrouter: { name: "OpenRouter", header: "x-openrouter-key", env: "OPENROUTER_API_KEY", url: "https://openrouter.ai/settings/keys" },
  openai: { name: "OpenAI", header: "x-openai-key", env: "OPENAI_API_KEY", url: "https://platform.openai.com/api-keys" },
} as const;

export type ProviderId = keyof typeof PROVIDERS;
/** Order of preference. DeepSeek leads because it also does OCR with positions. The first one with a key is used. */
export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];
