import type { NodeSDK } from '@opentelemetry/sdk-node';

let sdk: NodeSDK | null = null;

export async function initTelemetry(): Promise<boolean> {
    if (sdk) return true;

    const publicKey = process.env.LANGFUSE_PUBLIC_KEY;
    const secretKey = process.env.LANGFUSE_SECRET_KEY;
    if (!publicKey || !secretKey) {
        return false;
    }

    const [{ OpenTelemetry }, { LangfuseSpanProcessor }, { NodeSDK: OtelNodeSDK }, { registerTelemetry }] =
        await Promise.all([
            import('@ai-sdk/otel'),
            import('@langfuse/otel'),
            import('@opentelemetry/sdk-node'),
            import('ai'),
        ]);

    const baseUrl = process.env.LANGFUSE_BASE_URL ?? 'https://cloud.langfuse.com';

    sdk = new OtelNodeSDK({
        spanProcessors: [
            new LangfuseSpanProcessor({
                publicKey,
                secretKey,
                baseUrl,
            }),
        ],
    });

    sdk.start();
    registerTelemetry(new OpenTelemetry());
    console.log(`[telemetry] Langfuse enabled -> ${baseUrl}`);
    return true;
}

export async function shutdownTelemetry(): Promise<void> {
    if (!sdk) return;
    await sdk.shutdown();
    sdk = null;
}
