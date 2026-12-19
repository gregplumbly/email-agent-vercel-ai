import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';

const local = createOpenAICompatible({
    name: 'local',
    baseURL: process.env.LOCAL_BASE_URL ?? 'http://localhost:11434/v1',
    supportsStructuredOutputs: true, // needed for Output.object in invoices.ts
});

// Set LOCAL_MODEL to use a local server (Ollama by default); otherwise AI Gateway is used.
export const model: LanguageModel = process.env.LOCAL_MODEL
    ? local(process.env.LOCAL_MODEL)
    : (process.env.AI_GATEWAY_MODEL ?? 'google/gemini-3.8-flash');
