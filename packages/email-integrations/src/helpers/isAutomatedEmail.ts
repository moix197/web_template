const DEFAULT_PATTERN = /^no-?reply@|^notifications?@|^mailer@|^do-not-reply@|^bounce@/i;

export function isAutomatedEmail(normalized: {
    rawMetadata: { listUnsubscribe?: string; listId?: string };
    from?: { email?: string };
}): { automated: boolean; reason?: string } {
    if (normalized.rawMetadata.listUnsubscribe) return { automated: true, reason: "listUnsubscribe" };
    if (normalized.rawMetadata.listId) return { automated: true, reason: "listId" };
    if (DEFAULT_PATTERN.test(normalized.from?.email ?? "")) return { automated: true, reason: "automatedSender" };
    return { automated: false };
}
