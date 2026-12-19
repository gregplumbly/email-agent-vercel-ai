import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tool } from 'ai';
import { z } from 'zod';

const INBOX_DIR = join(process.cwd(), 'data', 'inbox');
const POLICY_PATH = join(process.cwd(), 'data', 'policy.md');
const SENT_DIR = join(process.cwd(), 'data', 'sent');
const ARCHIVED_DIR = join(process.cwd(), 'data', 'archived');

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

export const readEmail = tool({
    description: 'Read the full content (including body) of a single email by ID.',
    inputSchema: z.object({
        id: z.string().describe('The email ID, e.g. "001"'),
    }),
    execute: async ({ id }) => {
        if (!/^\w+$/.test(id)) {
            return { error: `Invalid email ID "${id}".` };
        }

        try {
            const raw = await readFile(join(INBOX_DIR, `${id}.json`), 'utf-8');
            return JSON.parse(raw) as Email;
        } catch {
            return { error: `Email "${id}" not found.` };
        }
    },
});

export const readPolicy = tool({
    description: 'Read the company support policy and guidelines.',
    inputSchema: z.object({}),
    execute: async () => {
        const policy = await readFile(POLICY_PATH, 'utf-8');
        return { policy };
    },
});

export const sendReply = tool({
    description:
        'Send an email reply (saved locally to data/sent/ for this demo).',
    inputSchema: z.object({
        replyToId: z.string().describe('The ID of the email being replied to'),
        to: z.string().describe('Recipient email address'),
        subject: z.string().describe('Reply subject line'),
        body: z.string().describe('Full reply message body'),
    }),
    execute: async ({ replyToId, to, subject, body }) => {
        if (!/^\w+$/.test(replyToId)) {
            return { error: `Invalid email ID "${replyToId}".` };
        }

        await mkdir(SENT_DIR, { recursive: true });
        const filename = `reply-${replyToId}-${Date.now()}.json`;
        const payload = {
            replyToId,
            to,
            subject,
            body,
            sentAt: new Date().toISOString(),
        };
        await writeFile(
            join(SENT_DIR, filename),
            JSON.stringify(payload, null, 2) + '\n',
            'utf-8',
        );
        return { status: 'sent', file: `data/sent/${filename}` };
    },
});

export const archiveEmail = tool({
    description:
        'Archive an email by moving it from data/inbox/ to data/archived/.',
    inputSchema: z.object({
        id: z.string().describe('The email ID to archive, e.g. "003"'),
        reason: z.string().describe('Short reason for archiving'),
    }),
    execute: async ({ id, reason }) => {
        if (!/^\w+$/.test(id)) {
            return { error: `Invalid email ID "${id}".` };
        }

        await mkdir(ARCHIVED_DIR, { recursive: true });
        try {
            await rename(
                join(INBOX_DIR, `${id}.json`),
                join(ARCHIVED_DIR, `${id}.json`),
            );
            return { status: 'archived', id, reason };
        } catch {
            return { error: `Email "${id}" could not be archived (not found).` };
        }
    },
});