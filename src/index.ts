import { generateText } from "ai";
import { listEmails } from './tools.js';

const model = process.env.AI_GATEWAY_MODEL ?? 'google/gemini-3.8-flash'

const result = await generateText({
    model,
    tools: { listEmails },
    prompt: 'Check my unread emails.',
})

console.log('Finish reason:', result.finishReason);
console.log('Tool calls:', JSON.stringify(result.toolCalls, null, 2));
console.log('Tool results:', JSON.stringify(result.toolResults, null, 2));
console.log('Text:', JSON.stringify(result.text));
console.log('\nUsage:', result.usage);

