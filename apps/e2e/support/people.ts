import { randomBytes } from "node:crypto";
import { expect, type APIResponse, type BrowserContext, type Page } from "@playwright/test";
import { isRecord } from "../setup/isRecord";
import { testSettings } from "./appSettings";
import { readCode, readLink, waitForMail } from "./mail";
import { readSetting } from "./settings";

export interface Workspace {
    id: string;
    slug: string;
    name: string;
}

export type Item = Record<string, unknown> & { _id: string };

/** Different in every test and every run, so tests never meet each other's data. */
export const unique = (word: string) => `${word} ${randomBytes(4).toString("hex")}`;

/** A contact who can buy, with what the app requires on top. */
export const makeContact = (displayName: string) => ({
    displayName, email: "grace@example.com", kind: "person", defaultCurrency: "USD", roles: ["customer"], ...testSettings.contact,
});

const isItem = (value: unknown): value is Item => isRecord(value) && typeof value._id === "string";

/** The app's answer. The app says `err: true` for what it refused. */
export interface Answer {
    status: number;
    body: Record<string, unknown>;
}

async function readAnswer(response: APIResponse): Promise<Answer> {
    const body: unknown = await response.json();
    return { status: response.status(), body: isRecord(body) ? body : {} };
}

/** Somebody with an address and a browser of their own. */
export class Person {
    constructor(
        readonly email: string,
        readonly context: BrowserContext,
        readonly page: Page,
    ) {}

    /** Asks the app's API as this person's browser would, with its session. */
    async post(path: string, data: object): Promise<Answer> {
        return readAnswer(await this.context.request.post(path, { data, headers: { origin: readSetting("E2E_APP_URL") } }));
    }

    async get(path: string, params: Record<string, string> = {}): Promise<Answer> {
        return readAnswer(await this.context.request.get(path, { params }));
    }

    /**
     * Signs in with the code of a real sign-in mail, the way of the installed
     * app. Faster than the screens, which `sign-in.spec.ts` tests.
     */
    async signIn(): Promise<void> {
        const asked = await this.post("/api/auth/send-magic-link", { email: this.email });
        expect(asked.status, "asking for a sign-in mail").toBe(200);
        const otpCode = readCode(await waitForMail(this.email));
        const signedIn = await this.post("/api/auth/verify-otp", { email: this.email, otpCode });
        expect(signedIn, "signing in with the mailed code").toMatchObject({ status: 200, body: { ok: true } });
    }

    /** What new workspaces can be made for, the default first. */
    async listIndustries(): Promise<string[]> {
        const { body } = await this.get("/api/workspaceIndustries");
        const industries: unknown[] = Array.isArray(body.industries) ? body.industries : [];
        return industries.filter(isRecord).map(({ value }) => String(value));
    }

    async createWorkspace(industry?: string, name = unique("Workspace")): Promise<Workspace> {
        const data = { name, industry: industry ?? (await this.listIndustries())[0], language: "en", timezone: "UTC" };
        const { body } = await this.post("/api/create", { category: "tenants", activeTenant: null, data });
        expect(body.err, `making a workspace: ${String(body.message)}`).toBeFalsy();
        const value = isItem(body.value) ? body.value : undefined;
        return { id: value?._id ?? "", slug: String(value?.slug), name };
    }

    /** The app's answer to a change of an item. */
    async update(category: string, workspace: Workspace, id: string, data: object): Promise<Answer> {
        return this.post("/api/update", { category, activeTenant: { _id: workspace.id }, id, data });
    }

    /** Adds an item to a workspace and returns it. */
    async create(category: string, workspace: Workspace, data: object): Promise<Item> {
        const { body } = await this.post("/api/create", { category, activeTenant: { _id: workspace.id }, data });
        if (!isItem(body.value)) throw new Error(`Creating in ${category} failed: ${String(body.message)}`);
        return body.value;
    }

    /** The app's answer to a deletion. */
    async remove(category: string, workspace: Workspace, id: string): Promise<Answer> {
        return this.post("/api/delete", { category, activeTenant: { _id: workspace.id }, id });
    }

    /** Opens a page of a workspace. */
    async open(workspace: Workspace, page = ""): Promise<void> {
        await this.page.goto(`/dashboard/${workspace.slug}${page}`);
    }

    /** The items of a category this person may see; without a workspace, the workspaces themselves. */
    async list(category: string, workspace?: Pick<Workspace, "id">, params?: Record<string, string>): Promise<Item[]> {
        return (await this.readList(category, workspace, params)).filter(isItem);
    }

    private async readList(category: string, workspace?: Pick<Workspace, "id">, params?: Record<string, string>): Promise<unknown[]> {
        const { body } = await this.get("/api/getData", { category, ...(workspace ? { activeTenantId: workspace.id } : {}), ...params });
        const value = isRecord(body.result) ? body.result.value : undefined;
        if (!Array.isArray(value)) throw new Error(`Reading ${category} failed: ${String(body.message)}`);
        return value;
    }

    /** The keys of the roles somebody can be invited with. */
    async listRoles(workspace: Workspace): Promise<string[]> {
        return (await this.readList("roles", workspace)).filter(isRecord).map(({ value }) => String(value));
    }

    /** Invites `guest` through the app and lets them accept by the mailed link's token. Returns the id of the new membership. */
    async addMember(guest: Person, workspace: Workspace, role: string): Promise<string> {
        const before = (await this.list("userTenants", workspace)).map(({ _id }) => _id);
        const invited = await this.post("/api/generateWorkspaceInvite", { activeTenant: { _id: workspace.id }, data: { account: guest.email, role } });
        expect(invited.body.err, `inviting: ${String(invited.body.message)}`).toBeFalsy();
        // The first mail was the sign-in code.
        const link = new URL(readLink(await waitForMail(guest.email, 2), "/dashboard/acceptinvite"));
        const { token, tenantId } = Object.fromEntries(link.searchParams);
        const accepted = await guest.post("/api/acceptinvite", { token, tenantId });
        expect(accepted.body.err, `accepting: ${String(accepted.body.message)}`).toBeFalsy();
        const added = (await this.list("userTenants", workspace)).find(({ _id }) => !before.includes(_id));
        if (!added) throw new Error("The new member is not in the list of members");
        return added._id;
    }
}

const REFUSED = [200, 400, 401, 403, 404];

/** Fails unless the app said no. A crash (500) or too many requests (429) is no refusal. */
export function expectRefused({ status, body }: Answer, what: string, statuses = REFUSED): void {
    expect(statuses.includes(status) && body.err === true, `${what} is refused, the app said ${status} ${JSON.stringify(body)}`).toBe(true);
}

/**
 * KNOWN GAP: somebody outside the workspace, or who touches its last owner, gets
 * the answer of a crash (500), not of a refusal. So a test that uses this must
 * also show that the same request works for the right person, or that nothing changed.
 */
export const expectRefusedLikeCrash = (answer: Answer, what: string) => expectRefused(answer, what, [...REFUSED, 500]);

/** The app's name, from the manifest every visitor can read. */
export async function readAppName(person: Person): Promise<string> {
    const { body } = await person.get("/manifest.webmanifest");
    return String(body.name);
}
