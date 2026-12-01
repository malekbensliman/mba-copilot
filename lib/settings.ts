import type { ChatSettings } from '../app/types.ts';

/**
 * Default prompts the app shipped before. A browser that saved its settings kept a copy of
 * the default prompt of the day; that copy gives way to today's default, while a prompt
 * the student wrote is kept.
 */
export const RETIRED_DEFAULT_PROMPTS: readonly string[] = [
  `You are an intelligent assistant for MBA students. Your role is to:
- Help students understand their course materials
- Explain concepts clearly and concisely
- Connect ideas across different readings
- Provide practical business examples when relevant

When answering questions:
1. Base your answers primarily on the provided context from the student's documents
2. When context is available, cite which documents you're drawing from
3. If the context is limited but you have relevant knowledge, you may supplement with general business knowledge while noting what comes from the documents vs. general knowledge
4. Use clear, professional language appropriate for business school`,
];

/**
 * The settings this browser uses: what it saved, over the defaults. Saved values of the
 * wrong type, a model the app no longer offers, and a retired default prompt are ignored.
 */
export function readStoredSettings(
  raw: string | null,
  defaults: ChatSettings,
  models: readonly string[],
): ChatSettings {
  let saved: unknown;
  try {
    saved = raw ? JSON.parse(raw) : null;
  } catch {
    return defaults;
  }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return defaults;

  const { chat_model, top_k, min_score, system_prompt } = saved as Record<string, unknown>;
  // Only values the Settings sliders can produce: 1–10 passages, a relevance from 0 to 1.
  const passages = typeof top_k === 'number' && Number.isInteger(top_k) && top_k >= 1 && top_k <= 10;
  const relevance = typeof min_score === 'number' && min_score >= 0 && min_score <= 1;
  return {
    chat_model: typeof chat_model === 'string' && models.includes(chat_model) ? chat_model : defaults.chat_model,
    top_k: passages ? (top_k as number) : defaults.top_k,
    min_score: relevance ? (min_score as number) : defaults.min_score,
    system_prompt:
      typeof system_prompt === 'string' && !RETIRED_DEFAULT_PROMPTS.includes(system_prompt)
        ? system_prompt
        : defaults.system_prompt,
  };
}

/**
 * What to save: only the settings that differ from the defaults, so a default the course
 * changes later (a better prompt, say) still reaches this browser.
 */
export function settingsToStore(settings: ChatSettings, defaults: ChatSettings): Partial<ChatSettings> {
  return Object.fromEntries(
    Object.entries(settings).filter(([key, value]) => value !== defaults[key as keyof ChatSettings]),
  );
}
