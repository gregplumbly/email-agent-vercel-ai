import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { access, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { generateText, Output } from 'ai';
import { z } from 'zod';
import { model } from './model.js';
import { initTelemetry, shutdownTelemetry, withTrace } from './telemetry.js';

const INVOICES_DIR = join(process.cwd(), 'data', 'invoices');
const BILLS_DIR = join(process.cwd(), 'data', 'bills');
const SUPPLIERS_PATH = join(process.cwd(), 'data', 'suppliers.json');

interface Supplier {
    name: string;
    accountCode: string;
    bankAccountLast4: string;
}

const invoiceSchema = z.object({
    supplierName: z.string(),
    invoiceNumber: z.string(),
    invoiceDate: z.string(),
    dueDate: z.string(),
    currency: z
        .string()
        .regex(/^[A-Z]{3}$/)
        .describe('3-letter ISO currency code, e.g. GBP or USD'),
    subtotal: z.number(),
    vat: z.number(),
    total: z.number(),
    bankAccountLast4: z
        .string()
        .nullable()
        .describe('Last 4 digits of bank account number if shown, else null'),
    summary: z.string().describe('Short one-line description of what was billed'),
});

type ExtractedInvoice = z.infer<typeof invoiceSchema>;

async function fileExists(path: string): Promise<boolean> {
    try {
        await access(path);
        return true;
    } catch {
        return false;
    }
}

async function runChecks(
    inv: ExtractedInvoice,
    suppliers: Supplier[],
): Promise<{ flags: string[]; accountCode: string }> {
    const flags: string[] = [];

    if (Math.abs(inv.subtotal + inv.vat - inv.total) > 0.01) {
        flags.push(
            `MATH MISMATCH: subtotal (${inv.subtotal}) + vat (${inv.vat}) !== total (${inv.total})`,
        );
    }

    const supplier = suppliers.find(
        (s) => s.name.toLowerCase() === inv.supplierName.toLowerCase(),
    );

    if (!supplier) {
        flags.push(
            `UNKNOWN SUPPLIER: "${inv.supplierName}" is not in approved suppliers`,
        );
    } else if (
        inv.bankAccountLast4 &&
        inv.bankAccountLast4 !== supplier.bankAccountLast4
    ) {
        flags.push(
            `BANK DETAILS CHANGED: expected ****${supplier.bankAccountLast4}, got ****${inv.bankAccountLast4}`,
        );
    }

    if (inv.total > 1000) {
        flags.push(
            `HIGH VALUE: ${inv.currency} ${inv.total} exceeds 1000 (director approval needed)`,
        );
    }

    const safeId = inv.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
    if (await fileExists(join(BILLS_DIR, `${safeId}.json`))) {
        flags.push(`DUPLICATE: bill for ${inv.invoiceNumber} already exists`);
    }

    return { flags, accountCode: supplier?.accountCode ?? 'UNASSIGNED' };
}

const suppliers = JSON.parse(
    await readFile(SUPPLIERS_PATH, 'utf-8'),
) as Supplier[];

const files = (await readdir(INVOICES_DIR))
    .filter((f) => f.endsWith('.txt'))
    .sort();

await initTelemetry();

const rl = createInterface({ input, output });

try {
    for (const file of files) {
        const rawInvoice = await readFile(join(INVOICES_DIR, file), 'utf-8');
        console.log(`\n========== ${file} ==========`);

        const { output: rawInv, usage } = await withTrace(
            `invoice-extract:${file}`,
            {},
            () =>
                generateText({
                    model,
                    output: Output.object({ schema: invoiceSchema }),
                    prompt: `Extract the invoice fields from this document:\n\n${rawInvoice}`,
                    telemetry: { functionId: `invoice-extract:${file}` },
                }),
        );

        // Some local structured-output grammars emit a placeholder string (e.g. "unknown")
        // instead of null; normalize anything other than 4 digits to null.
        const inv: ExtractedInvoice = {
            ...rawInv,
            bankAccountLast4:
                rawInv.bankAccountLast4 && /^\d{4}$/.test(rawInv.bankAccountLast4)
                    ? rawInv.bankAccountLast4
                    : null,
        };

        const { flags, accountCode } = await runChecks(inv, suppliers);

        console.log('Extracted:', JSON.stringify(inv, null, 2));
        console.log('Suggested account code:', accountCode);
        console.log('Tokens:', usage.totalTokens);

        if (flags.length > 0) {
            console.log('\nFLAGS:');
            for (const flag of flags) console.log('  !', flag);
        } else {
            console.log('\nChecks: ALL PASSED');
        }

        const answer = (await rl.question('\nSave as Draft Bill? (y/n): '))
            .trim()
            .toLowerCase();

        if (answer === 'y' || answer === 'yes') {
            await mkdir(BILLS_DIR, { recursive: true });
            const safeId = inv.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
            const billPath = join(BILLS_DIR, `${safeId}.json`);
            await writeFile(
                billPath,
                JSON.stringify(
                    {
                        status: 'DRAFT',
                        accountCode,
                        flags,
                        ...inv,
                        approvedAt: new Date().toISOString(),
                    },
                    null,
                    2,
                ) + '\n',
                'utf-8',
            );
            console.log(`Saved draft bill -> data/bills/${safeId}.json`);
        } else {
            console.log('Skipped.');
        }
    }
} finally {
    rl.close();
    await shutdownTelemetry();
}