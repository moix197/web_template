type SourceType = "dynamic-import" | "ast-parsed" | "static-curated" | "live-db";
type Confidence = "high" | "medium" | "low";

export function withTrustLabel<T extends object>(
    data: T,
    sourceType: SourceType,
    confidence: Confidence
): T & { _meta: { sourceType: SourceType; generatedAt: string; confidence: Confidence } } {
    return {
        ...data,
        _meta: {
            sourceType,
            generatedAt: new Date().toISOString(),
            confidence,
        },
    };
}
