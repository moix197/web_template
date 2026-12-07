/**
 * Auth.js module augmentation: the custom claims our `jwt` callback writes
 * (see buildAuthOptions) and the fields the `session` callback copies onto
 * `session.user`. Type-only.
 */
import type {} from "next-auth";
import type {} from "next-auth/jwt";

declare module "next-auth" {
    interface User {
        /** System role (`users.role`). */
        role?: string | null;
        /** `users.account` (the sign-in email). */
        account?: string;
    }
}

declare module "next-auth/jwt" {
    interface JWT {
        /** `users._id` (immutable; the per-request guard keys on it). */
        id?: string;
        role?: string | null;
        account?: string;
        image?: string | null;
        /** ms epoch of the last `users.role` re-read. */
        roleCheckedAt?: number;
    }
}
