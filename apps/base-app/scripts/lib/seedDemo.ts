/**
 * `seed:demo` core: loads an industry's `seed/demo.ts` into ONE workspace.
 *
 * Guards (all before the first write): the key matches the scaffold key rule
 * and is registered (checked before the seed module is imported); the
 * workspace exists, belongs to that industry, is not the system tenant, is
 * active and has an active owner membership; every seed item targets one of
 * the industry's categories, carries no `tenantId` and passes validation.
 *
 * Writes: `tenantId` always comes from the resolved workspace; each row is
 * looked up by `{ tenantId, ...matchOn }` first and skipped when present, so a
 * re-run creates nothing. Inserts only: no update or delete path exists.
 *
 * Output hygiene: nothing here sees the connection string; the CLI passes
 * driver errors through `sanitizeError`.
 */
import { Types } from "mongoose";
import { createFormValues, type CategoryConfig } from "@moix197/helpers";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import type { DemoSeed, DemoSeedItem } from "../../src/industries/_seed/defineDemoSeed";
import { INDUSTRY_KEY_RULE } from "./scaffoldIndustry";

const LOCAL_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "host.docker.internal", "mongo"]);
const TENANT_SLUG_RULE = /^[a-z0-9-]{1,64}$/;
const REDACTED = "<redacted>";

export type HostClass = "local" | "remote";

/** A stored row as the db helpers return it (only `_id` is read). */
export interface SeedRow {
    readonly _id: unknown;
    readonly [field: string]: unknown;
}

/** The registry entry fields the seed needs. */
export interface SeedIndustry {
    readonly key: string;
    readonly categories: Readonly<Record<string, CategoryConfig>>;
}

export interface SeedDemoDeps {
    /** `getDataFromDb` bound to the app models. */
    getDataFromDb(props: { category: string; data: Record<string, unknown>; limit?: number }): Promise<readonly SeedRow[]>;
    /** `addItemToDb` bound to the app models. */
    addItemToDb(props: { category: string; data: Record<string, unknown> }): Promise<SeedRow>;
    /** Registry lookup; `undefined` = not registered. */
    getIndustry(key: string): SeedIndustry | undefined;
    /** Dynamic import of `industries/<key>/seed/demo.ts`; called only with a validated, registered key. */
    loadSeed(key: string): Promise<unknown>;
    log(line: string): void;
}

export interface SeedDemoOptions {
    readonly industry: string;
    readonly tenantSlug: string;
    readonly dryRun: boolean;
    readonly deps: SeedDemoDeps;
}

export interface SeedDemoResult {
    readonly created: number;
    readonly skipped: number;
    readonly dryRun: boolean;
}

interface Workspace {
    readonly tenantId: unknown;
}

// ---------------------------------------------------------------- target guard

/** The part of a `mongodb://` / `mongodb+srv://` URI between the scheme and any `?` or `#`. */
function uriBeforeQuery(uri: string): string | undefined {
    const match = /^mongodb(?:\+srv)?:\/\/(.*)$/i.exec(uri.trim());
    return match?.[1]?.split(/[?#]/)[0];
}

/** Host names of a `mongodb://` / `mongodb+srv://` URI; `null` when it cannot be parsed. */
export function extractMongoHosts(uri: string): string[] | null {
    const beforeQuery = uriBeforeQuery(uri);
    if (beforeQuery === undefined) return null;
    const [authority = ""] = beforeQuery.slice(beforeQuery.lastIndexOf("@") + 1).split("/");
    const hosts = authority.split(",").map(stripPort).filter(Boolean);
    return hosts.length > 0 ? hosts : null;
}

function stripPort(hostWithPort: string): string {
    const host = hostWithPort.trim().toLowerCase();
    if (host.startsWith("[")) return host.slice(0, host.indexOf("]") + 1);
    const [name = ""] = host.split(":");
    return name;
}

/** `local` only when every host is a known local name; anything unparseable is `remote`. */
export function classifyMongoHost(uri: string): HostClass {
    const hosts = extractMongoHosts(uri);
    return hosts !== null && hosts.every((host) => LOCAL_HOSTS.has(host)) ? "local" : "remote";
}

export function assertTargetAllowed(hostClass: HostClass, yes: boolean): void {
    if (hostClass === "remote" && !yes) {
        throw new Error("Refusing to seed a remote database without --yes.");
    }
}

/** The only description of the target ever printed: no URI, host or credentials. */
export function describeTarget(target: { hostClass: HostClass; dbName: string; tenantSlug: string; industry: string }): string {
    return `Target: ${target.hostClass} database "${target.dbName}", workspace "${target.tenantSlug}", industry "${target.industry}"`;
}

// ---------------------------------------------------------------- redaction

function userInfoOf(uri: string): string | undefined {
    const beforeQuery = uriBeforeQuery(uri);
    if (beforeQuery === undefined) return undefined;
    const at = beforeQuery.lastIndexOf("@");
    return at > 0 ? beforeQuery.slice(0, at) : undefined;
}

function secretFragments(uri: string | undefined): string[] {
    if (!uri) return [];
    const userInfo = userInfoOf(uri);
    const fragments = [uri, uri.trim()];
    if (userInfo) {
        fragments.push(userInfo, safeDecode(userInfo));
        const password = userInfo.slice(userInfo.indexOf(":") + 1);
        if (userInfo.includes(":") && password.length >= 4) fragments.push(password, safeDecode(password));
    }
    // Longest first so a fragment never leaves part of a longer one behind.
    return [...new Set(fragments.filter(Boolean))].sort((a, b) => b.length - a.length);
}

function safeDecode(value: string): string {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}

/** Removes the connection string, its credentials and any other mongodb URI from `text`. */
export function sanitizeText(text: string, uri: string | undefined): string {
    let clean = text;
    for (const fragment of secretFragments(uri)) clean = clean.split(fragment).join(REDACTED);
    return clean.replace(/mongodb(?:\+srv)?:\/\/[^\s"'`]+/gi, `mongodb://${REDACTED}`);
}

export function sanitizeError(error: unknown, uri: string | undefined): string {
    const message = error instanceof Error ? error.message : String(error);
    return sanitizeText(message, uri);
}

// ---------------------------------------------------------------- seed shape

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((entry: unknown) => typeof entry === "string");
}

function isDemoSeedItem(item: unknown): item is DemoSeedItem {
    return (
        isRecord(item) &&
        typeof item.category === "string" &&
        isStringArray(item.matchOn) &&
        isRecord(item.data) &&
        (item.ref === undefined || typeof item.ref === "string") &&
        (item.refs === undefined || (isRecord(item.refs) && Object.values(item.refs).every((v) => typeof v === "string")))
    );
}

/** Runtime check of the loaded module's default export (the seed file is code, but still checked). */
export function readDemoSeed(moduleValue: unknown, industry: string): DemoSeed {
    const seed = isRecord(moduleValue) && "default" in moduleValue ? moduleValue.default : moduleValue;
    if (!isRecord(seed) || !Array.isArray(seed.items)) {
        throw new Error(`industries/${industry}/seed/demo.ts must default-export defineDemoSeed({ items: [...] }).`);
    }
    const rawItems: unknown[] = seed.items;
    const items = rawItems.map((item, index) => {
        if (!isDemoSeedItem(item)) throw new Error(`Seed item #${index} is malformed (category, matchOn, data required).`);
        return item;
    });
    return { ...seed, items };
}

/** Structural checks over the whole seed before any read or write. */
export function assertSeedStructure(seed: DemoSeed, industry: SeedIndustry): void {
    const labels = new Set<string>();
    seed.items.forEach((item, index) => {
        const fail = (reason: string): never => {
            throw new Error(`Seed item #${index}: ${reason}`);
        };
        if (Object.prototype.hasOwnProperty.call(item.data, "tenantId")) fail("must not set tenantId (the workspace's is always used).");
        if (!Object.prototype.hasOwnProperty.call(industry.categories, item.category)) {
            fail(`category "${item.category}" is not a category of industry "${industry.key}".`);
        }
        if (item.matchOn.length === 0) fail("matchOn must name at least one field.");
        for (const field of item.matchOn) {
            if (!(field in item.data) && !(field in (item.refs ?? {}))) fail(`matchOn field "${field}" has no value.`);
        }
        for (const [field, label] of Object.entries(item.refs ?? {})) {
            if (!labels.has(label)) fail(`ref "${label}" (field "${field}") must name an earlier item.`);
        }
        if (item.ref !== undefined) {
            if (labels.has(item.ref)) fail(`ref "${item.ref}" is used twice.`);
            labels.add(item.ref);
        }
    });
}

// ---------------------------------------------------------------- guards

/** Registry lookup by OWN key only: `byKey` is a plain object, so "constructor" etc. must not count as registered. */
export function findRegisteredIndustry<T>(byKey: Readonly<Partial<Record<string, T>>>, key: string): T | undefined {
    return Object.prototype.hasOwnProperty.call(byKey, key) ? byKey[key] : undefined;
}

export function assertSeedableIndustry(key: string, deps: Pick<SeedDemoDeps, "getIndustry">): SeedIndustry {
    if (!INDUSTRY_KEY_RULE.test(key)) throw new Error(`Invalid industry key "${key}".`);
    const industry = deps.getIndustry(key);
    if (!industry) throw new Error(`Industry "${key}" is not registered.`);
    return industry;
}

async function resolveWorkspace(tenantSlug: string, industry: string, deps: SeedDemoDeps): Promise<Workspace> {
    if (!TENANT_SLUG_RULE.test(tenantSlug)) throw new Error(`Invalid workspace slug "${tenantSlug}".`);
    const [tenant] = await deps.getDataFromDb({ category: "tenants", data: { slug: tenantSlug }, limit: 1 });
    if (!tenant) throw new Error(`Workspace "${tenantSlug}" was not found.`);
    if (tenant.isSystem === true) throw new Error(`Workspace "${tenantSlug}" is the system workspace; refusing.`);
    if (tenant.industry !== industry) {
        throw new Error(`Workspace "${tenantSlug}" belongs to industry "${String(tenant.industry)}", not "${industry}"; refusing.`);
    }
    if (tenant.status !== "active") throw new Error(`Workspace "${tenantSlug}" is not active; refusing.`);
    return { tenantId: tenant._id };
}

async function assertActiveOwner(workspace: Workspace, tenantSlug: string, deps: SeedDemoDeps): Promise<void> {
    const [owner] = await deps.getDataFromDb({
        category: "userTenants",
        data: { tenantId: workspace.tenantId, role: "owner", status: "active" },
        limit: 1,
    });
    if (!owner) throw new Error(`Workspace "${tenantSlug}" has no active owner membership; refusing.`);
}

// ---------------------------------------------------------------- per item

function validateItem(item: DemoSeedItem, index: number, industry: SeedIndustry, refIds: Readonly<Record<string, unknown>>) {
    const config = industry.categories[item.category];
    // `assertSeedStructure` already refused an unknown category.
    if (!config) throw new Error(`Seed item #${index}: category "${item.category}" is not a category of industry "${industry.key}".`);
    const validFields = createFormValues(config.forms?.create) ?? [];
    const values = { ...item.data, ...refIds };
    try {
        return validateValuesFromDataModelAndReturnOnlyValidOnes({ configs: industry.categories, category: item.category, values, validFields });
    } catch (error) {
        // The item index only: seed values are not echoed.
        throw new Error(`Seed item #${index} (${item.category}) failed validation: ${error instanceof Error ? error.message : String(error)}`);
    }
}

/** The matchOn values, picked one by one (never spread from data); a missing one would widen the lookup. */
function pickMatchValues(item: DemoSeedItem, index: number, values: Readonly<Record<string, unknown>>): Record<string, unknown> {
    const picked: Record<string, unknown> = {};
    for (const field of item.matchOn) {
        if (values[field] === undefined || values[field] === null) {
            throw new Error(`Seed item #${index}: matchOn field "${field}" is not a valid create field.`);
        }
        picked[field] = values[field];
    }
    return picked;
}

function refIdsFor(item: DemoSeedItem, idsByLabel: ReadonlyMap<string, unknown>): Record<string, unknown> | null {
    const ids: Record<string, unknown> = {};
    for (const [field, label] of Object.entries(item.refs ?? {})) {
        const id = idsByLabel.get(label);
        if (id === undefined) return null;
        ids[field] = String(id);
    }
    return ids;
}

/** Validates every item with placeholder ids for refs, so a bad item stops the run before any write. */
function prevalidateSeed(seed: DemoSeed, industry: SeedIndustry): void {
    const placeholder = String(new Types.ObjectId());
    seed.items.forEach((item, index) => {
        const refIds = Object.fromEntries(Object.keys(item.refs ?? {}).map((field) => [field, placeholder]));
        pickMatchValues(item, index, validateItem(item, index, industry, refIds));
    });
}

// ---------------------------------------------------------------- entry point

export async function seedDemo({ industry: key, tenantSlug, dryRun, deps }: SeedDemoOptions): Promise<SeedDemoResult> {
    const industry = assertSeedableIndustry(key, deps);
    const seed = readDemoSeed(await deps.loadSeed(key), key);
    assertSeedStructure(seed, industry);
    prevalidateSeed(seed, industry);

    const workspace = await resolveWorkspace(tenantSlug, key, deps);
    await assertActiveOwner(workspace, tenantSlug, deps);

    const idsByLabel = new Map<string, unknown>();
    let created = 0;
    let skipped = 0;
    for (const [index, item] of seed.items.entries()) {
        const refIds = refIdsFor(item, idsByLabel);
        if (refIds === null) {
            // Dry run only: the referenced row would be created by this run, so this one cannot exist yet.
            created++;
            continue;
        }
        const values = validateItem(item, index, industry, refIds);
        const [existing] = await deps.getDataFromDb({ category: item.category, data: { ...pickMatchValues(item, index, values), tenantId: workspace.tenantId }, limit: 1 });
        if (existing) {
            skipped++;
            if (item.ref !== undefined) idsByLabel.set(item.ref, existing._id);
            continue;
        }
        created++;
        if (dryRun) continue;
        const row = await deps.addItemToDb({ category: item.category, data: { ...values, tenantId: workspace.tenantId } });
        if (item.ref !== undefined) idsByLabel.set(item.ref, row._id);
    }

    deps.log(dryRun ? `Dry run: would create ${created}, skip ${skipped}.` : `Done: created ${created}, skipped ${skipped}.`);
    return { created, skipped, dryRun };
}
