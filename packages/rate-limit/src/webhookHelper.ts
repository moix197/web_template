import type { NextRequest } from "next/server";
import type { WebhookSource, WebhookRateLimitConfig, RateLimitPolicy, RateLimitDeps } from "./types";
import { clientIpKey } from "./extractIp";
import { rateLimit } from "./rateLimit";

// Webhooks without a valid client IP share one bucket per source: provider
// traffic is bounded and retried, unlike the per-user limits in rateLimit().
const UNKNOWN_IP_KEY = "unknown";

export const WEBHOOK_CONFIGS: Record<WebhookSource, WebhookRateLimitConfig> = {
  paypal: {
    deriveKey(req: NextRequest): string {
      const transmissionId = req.headers.get("paypal-transmission-id");
      if (transmissionId) return transmissionId;
      const signature = req.headers.get("paypal-auth-signature");
      if (signature) return signature.slice(0, 16);
      return "paypal:no-id";
    },
    defaultPolicy: { strategy: "fixed-window", limit: 300, windowMs: 60_000, prefix: "webhook:paypal" },
  },
  mercadopago: {
    deriveKey: (req: NextRequest) => clientIpKey(req) ?? UNKNOWN_IP_KEY,
    defaultPolicy: { strategy: "fixed-window", limit: 200, windowMs: 60_000, prefix: "webhook:mercadopago" },
  },
  gmail: {
    deriveKey: (_req: NextRequest) => "gmail-push",
    defaultPolicy: { strategy: "fixed-window", limit: 60, windowMs: 60_000, prefix: "webhook:gmail" },
  },
  generic: {
    deriveKey: (req: NextRequest) => clientIpKey(req) ?? UNKNOWN_IP_KEY,
    defaultPolicy: { strategy: "fixed-window", limit: 100, windowMs: 60_000, prefix: "webhook:generic" },
  },
};

export async function rateLimitWebhook(
  req: NextRequest,
  opts: { source: WebhookSource; policy?: Partial<RateLimitPolicy>; deps?: RateLimitDeps }
): Promise<void> {
  const config = WEBHOOK_CONFIGS[opts.source];
  if (!config) throw new Error(`rateLimitWebhook: unknown source "${opts.source}"`);
  // Unchecked: spreading a Partial over a union loses the discriminant; a caller-supplied `strategy` can mismatch the default's fields.
  const merged: RateLimitPolicy = { ...config.defaultPolicy, ...opts.policy } as RateLimitPolicy;
  const derivedKey = config.deriveKey(req);
  merged.key = derivedKey;
  await rateLimit(req, merged, opts.deps);
}
