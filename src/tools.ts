import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tool } from 'ai';
import { z } from 'zod';

const INBOX_DIR = join(process.cwd(), 'data', 'inbox');

export interface Email {
    id: string;
    from: string;
    subject: string;
    receivedAt: string;
    unread: boolean;
    body: string;
}

export const listEmails = tool({
    description:
        'List emails currently in the inbox. Returns metadata only (no full body).',
    inputSchema: z.object({
        unreadOnly: z
            .boolean()
            .optional()
            .describe('If true, return only unread emails'),
    }),
    execute: async ({ unreadOnly }) => {
        const files = (await readdir(INBOX_DIR))
            .filter((f) => f.endsWith('.json'))
            .sort();

        const emails: Email[] = await Promise.all(
            files.map(async (file) => {
                const raw = await readFile(join(INBOX_DIR, file), 'utf-8');
                return JSON.parse(raw) as Email;
            }),
        );

        const filtered = unreadOnly ? emails.filter((e) => e.unread) : emails;

        return filtered.map(({ id, from, subject, receivedAt, unread }) => ({
            id,
            from,
            subject,
            receivedAt,
            unread,
        }));
    },
});