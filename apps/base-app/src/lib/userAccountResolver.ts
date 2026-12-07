/**
 * The ONE way sign-in paths find or create a `users` row by email (magic
 * link, OTP, Google). Emails are normalised (trim + lowercase) everywhere,
 * but rows created before that may hold a mixed-case `account`; an exact
 * lookup missed them and a new, empty user (no memberships) was created.
 *
 * Resolution: exact match on the normalised email; else a case-insensitive
 * exact match (legacy rows): one → that user, its `account` rewritten to
 * the normalised value (best effort); several → refuse (never guess which
 * identity to sign into); none → create with the normalised email.
 *
 * An exact hit is also checked for case-insensitive duplicates (a legacy
 * `Bob@X.com` beside a `bob@x.com`), else sign-in would silently land on
 * the lowercase row. That costs one regex query per sign-in (the `jwt`
 * callback's lookup right after `signIn` skips it), so it can be
 * switched off with `AUTH_LEGACY_ACCOUNT_CHECK=off` once
 * `scripts/normalize-user-accounts.ts` reports no collisions and no
 * rewrites: new rows are always stored normalised, so none can appear later.
 *
 * All DB access is injected (`UserAccountDeps`), so this is unit-testable.
 */
import { escapeRegex } from "@moix197/helpers/src/filterParser";
import { normalizeEmail } from "@moix197/helpers/src/normalizeEmail";

export interface UserAccountRecord {
    _id?: unknown;
    id?: string;
    account?: unknown;
    role?: string;
    name?: string;
    image?: string;
}

export interface NewUserDefaults {
    accountType: "email" | "google";
    /** Provider profile name (Google) or the email's local part. */
    name?: string | null;
    /** Provider profile picture (Google) or "". */
    image?: unknown;
}

export interface UserAccountDeps {
    /** Users matching a Mongo filter on `account`, at most `limit`. */
    findUsers: (filter: Record<string, unknown>, limit: number) => Promise<UserAccountRecord[]>;
    createUser: (values: Record<string, unknown>) => Promise<UserAccountRecord>;
    setUserAccount: (userId: string, account: string) => Promise<void>;
    logError?: (message: string, meta?: Record<string, unknown>) => void;
    /** Whether an exact hit is checked for case-insensitive duplicates (default: yes). */
    checkExactMatchDuplicates?: () => boolean;
}

/** `AUTH_LEGACY_ACCOUNT_CHECK`: anything but `off` keeps the exact-hit duplicate check (safe default). */
export function isLegacyAccountCheckEnabled(value: string | undefined = process.env.AUTH_LEGACY_ACCOUNT_CHECK): boolean {
    return value?.trim().toLowerCase() !== "off";
}

export interface FindUserByEmailOptions {
    /**
     * Run the exact-hit duplicate check (default: yes, when enabled in deps).
     * Only the NextAuth `jwt` callback passes false: it runs right after the
     * `signIn` callback already resolved (and checked) the same email.
     */
    checkDuplicates?: boolean;
}

/** Several users match one email case-insensitively: sign-in is refused. */
export class AmbiguousAccountError extends Error {
    constructor() {
        super("Several user accounts match this email");
        this.name = "AmbiguousAccountError";
    }
}

const DUPLICATE_KEY_ERROR = 11000;
// Enough to tell "one" from "several"; any second match already refuses.
const LEGACY_MATCH_LIMIT = 10;

function isDuplicateKeyError(error: unknown): boolean {
    return (error as { code?: unknown } | null)?.code === DUPLICATE_KEY_ERROR;
}

function userIdOf(user: UserAccountRecord): string {
    return String(user._id ?? user.id ?? "");
}

/**
 * Filter value matching a stored email equal to `normalized` up to case and
 * surrounding whitespace (what `normalizeEmail` folds). Fully escaped and
 * anchored, and a `$regex` string, which Mongoose passes through without a
 * path's `lowercase` setter.
 */
export function emailEqualsIgnoringCase(normalized: string): { $regex: string; $options: string } {
    return { $regex: `^\\s*${escapeRegex(normalized)}\\s*$`, $options: "i" };
}

export function legacyAccountFilter(normalized: string): Record<string, unknown> {
    return { account: emailEqualsIgnoringCase(normalized) };
}

async function findLegacyMatches(normalized: string, deps: UserAccountDeps): Promise<UserAccountRecord[]> {
    const candidates = await deps.findUsers(legacyAccountFilter(normalized), LEGACY_MATCH_LIMIT);
    // Same equivalence as everywhere else, whatever the DB's case folding did.
    return candidates.filter(
        (user) => typeof user.account === "string" && normalizeEmail(user.account) === normalized,
    );
}

/** Rewrites a legacy row's account; a failure is logged and never blocks sign-in. */
async function adoptLegacyUser(
    user: UserAccountRecord,
    normalized: string,
    deps: UserAccountDeps,
): Promise<UserAccountRecord> {
    const logError = deps.logError ?? console.error;
    try {
        await deps.setUserAccount(userIdOf(user), normalized);
        return { ...user, account: normalized };
    } catch (error) {
        logError("[auth] could not normalise a legacy account; signing in with it unchanged", {
            userId: userIdOf(user),
            duplicate: isDuplicateKeyError(error),
        });
        return user;
    }
}

function refuseAmbiguous(matches: UserAccountRecord[], deps: UserAccountDeps): never {
    (deps.logError ?? console.error)(
        "[auth] sign-in refused: several users match one email case-insensitively",
        { userIds: matches.map(userIdOf) },
    );
    throw new AmbiguousAccountError();
}

/** The exact row, unless a legacy mixed-case row shares its address. */
async function confirmExactMatch(
    exact: UserAccountRecord,
    normalized: string,
    deps: UserAccountDeps,
    checkDuplicates: boolean,
): Promise<UserAccountRecord> {
    if (!checkDuplicates || !(deps.checkExactMatchDuplicates?.() ?? true)) return exact;
    const matches = await findLegacyMatches(normalized, deps);
    if (matches.length > 1) refuseAmbiguous(matches, deps);
    return exact;
}

/**
 * The user for `email`, or null. Throws `AmbiguousAccountError` when
 * several rows match case-insensitively (logged at error with their ids).
 */
export async function findUserByEmail(
    email: string,
    deps: UserAccountDeps,
    { checkDuplicates = true }: FindUserByEmailOptions = {},
): Promise<UserAccountRecord | null> {
    const normalized = normalizeEmail(email);
    const [exact] = await deps.findUsers({ account: normalized }, 1);
    if (exact) return confirmExactMatch(exact, normalized, deps, checkDuplicates);

    const legacy = await findLegacyMatches(normalized, deps);
    if (legacy.length === 0) return null;
    if (legacy.length > 1) refuseAmbiguous(legacy, deps);
    return adoptLegacyUser(legacy[0], normalized, deps);
}

/**
 * `findUserByEmail`, else a new user with the normalised email. A
 * concurrent first sign-in for the same email (unique index) gets the row
 * the other request created.
 */
export async function findOrCreateUserByEmail(
    email: string,
    defaults: NewUserDefaults,
    deps: UserAccountDeps,
): Promise<UserAccountRecord> {
    const existing = await findUserByEmail(email, deps);
    if (existing) return existing;
    const account = normalizeEmail(email);
    try {
        return await deps.createUser({ ...defaults, account });
    } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        const [winner] = await deps.findUsers({ account }, 1);
        if (!winner) throw error;
        return winner;
    }
}
