import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import {
    ToolLoopAgent,
    isStepCount,
    type ModelMessage,
    type ToolApprovalResponse,
} from 'ai';
import {
    archiveEmail,
    listEmails,
    readEmail,
    readPolicy,
    sendReply,
} from './tools.js';

const model = process.env.AI_GATEWAY_MODEL ?? 'google/gemini-3.8-flash';

const triageAgent = new ToolLoopAgent({
    model,
    instructions: [
        'You are an inbox triage assistant.',
        'Check unread emails, read any that look important, and consult the support policy before taking action.',
        'Use sendReply to reply to emails that need a response, and archiveEmail to archive marketing/noise emails.',
        'Never claim an action (like processing a refund) has already happened unless a tool did it, and do not invent timelines not in the policy.',
        'If a tool call is denied by the user, do not retry it — note it in your final summary.',
    ].join('\n'),
    tools: {
        listEmails,
        readEmail,
        readPolicy,
        sendReply,
        archiveEmail,
    },
    toolApproval: {
        sendReply: 'user-approval',
        archiveEmail: 'user-approval',
    },
    stopWhen: isStepCount(10),
    onStepEnd({ stepNumber, finishReason, toolCalls, usage }) {
        const calls = toolCalls.map((tc) => tc.toolName);
        console.log(
            `\n[Step ${stepNumber + 1}] finish=${finishReason} | in=${usage.inputTokens} out=${usage.outputTokens}` +
            (calls.length > 0 ? ` | tools=${calls.join(', ')}` : ''),
        );
    },
});

const rl = createInterface({ input, output });

try {
    const messages: ModelMessage[] = [
        {
            role: 'user',
            content: 'Triage my unread emails and take the appropriate actions.',
        },
    ];

    let result = await triageAgent.generate({ messages });

    while (result.stoppedBy === 'approval') {
        messages.push(...result.responseMessages);

        const approvalResponses: ToolApprovalResponse[] = [];

        for (const part of result.content) {
            if (part.type !== 'tool-approval-request' || part.isAutomatic) {
                continue;
            }

            console.log('\n=== APPROVAL REQUIRED ===');
            console.log('Tool:', part.toolCall.toolName);
            console.log('Args:', JSON.stringify(part.toolCall.input, null, 2));

            const answer = (await rl.question('\nApprove? (y/n): '))
                .trim()
                .toLowerCase();
            const approved = answer === 'y' || answer === 'yes';

            approvalResponses.push({
                type: 'tool-approval-response',
                approvalId: part.approvalId,
                approved,
                reason: approved ? 'Approved by user' : 'Denied by user',
            });
        }

        messages.push({
            role: 'tool',
            content: approvalResponses,
        });

        result = await triageAgent.generate({ messages });
    }

    console.log('\n--- FINAL SUMMARY ---\n');
    console.log(result.text);
    console.log('\nStopped by:', result.stoppedBy);
} finally {
    rl.close();
}