/**
 * Auth.js module augmentation: the custom claims our `jwt` callback writes
 * (see buildAuthOptions). Type-only.
 */
import type {} from "next-auth/jwt";

declare module "next-auth/jwt" {
    interface JWT {
        /** `users._id` (immutable; the per-request guard keys on it). */
        id?: string;
        /** System role (`users.role`). */
        role?: string | null;
        /** `users.account` as stored (the resolver types legacy rows as unknown). */
        account?: unknown;
        image?: string | null;
        /** ms epoch of the last `users.role` re-read. */
        roleCheckedAt?: number;
        /**
         * ms epoch of the interactive sign-in that created this session. Set
         * only at sign-in (never on refresh, unlike `iat`): the PWA bridge
         * requires a sign-in made after the bridge was created.
         */
        authTime?: number;
    }
}
