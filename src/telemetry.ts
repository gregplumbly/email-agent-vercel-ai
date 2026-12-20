import type { Attributes } from '@opentelemetry/api';
import type { NodeSDK } from '@opentelemetry/sdk-node';

let sdk: NodeSDK | null = null;
let otelApi: typeof import('@opentelemetry/api') | null = null;

export async function initTelemetry(): Promise<boolean> {
    if (sdk) return true;

    const publicKey = process.env.LANGFUSE_PUBLIC_KEY;
    const secretKey = process.env.LANGFUSE_SECRET_KEY;
    if (!publicKey || !secretKey) {
        return false;
    }

    const [
        { OpenTelemetry },
        { LangfuseSpanProcessor },
        { NodeSDK: OtelNodeSDK },
        { registerTelemetry },
        api,
    ] = await Promise.all([
        import('@ai-sdk/otel'),
        import('@langfuse/otel'),
        import('@opentelemetry/sdk-node'),
        import('ai'),
        import('@opentelemetry/api'),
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
    otelApi = api;
    console.log(`[telemetry] Langfuse enabled -> ${baseUrl}`);
    return true;
}

export async function withTrace<T>(
    name: string,
    attributes: Attributes,
    fn: () => Promise<T>,
): Promise<T> {
    if (!sdk || !otelApi) {
        return fn();
    }

    const { trace, SpanStatusCode } = otelApi;
    const tracer = trace.getTracer('email-agent');

    return tracer.startActiveSpan(name, { attributes }, async (span) => {
        try {
            return await fn();
        } catch (err) {
            span.recordException(err instanceof Error ? err : String(err));
            span.setStatus({
                code: SpanStatusCode.ERROR,
                message: err instanceof Error ? err.message : String(err),
            });
            throw err;
        } finally {
            span.end();
        }
    });
}

export async function shutdownTelemetry(): Promise<void> {
    if (!sdk) return;
    await sdk.shutdown();
    sdk = null;
    otelApi = null;
}
