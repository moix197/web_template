import http from "http";
import type { AddressInfo } from "net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Server as IOServer } from "socket.io";
import { io as connectClient, type Socket as ClientSocket } from "socket.io-client";
import { createHttpApp } from "../httpApp";
import { tenantRoomFor, userIdRoomFor, userTenantRoomFor } from "../security";

const SECRET = "a".repeat(32);
const TENANT_A = "64b7f0c2a1b2c3d4e5f60718";
const TENANT_B = "64b7f0c2a1b2c3d4e5f60728";

function makeId(n: number): string {
    return n.toString(16).padStart(24, "0");
}

interface Identity {
    userId: string;
    userTenantId: string;
    tenantId: string;
}

let server: http.Server;
let io: IOServer;
let baseUrl: string;
const clients: ClientSocket[] = [];

beforeAll(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const app = createHttpApp({ getIo: () => io, wsSecret: SECRET, corsOrigin: true });
    server = http.createServer(app);
    io = new IOServer(server);
    // Test stand-in for the cookie handshake: join the same rooms the real middleware joins.
    io.use((socket, next) => {
        const { userId, userTenantId, tenantId } = socket.handshake.auth as Identity;
        socket.join([tenantRoomFor(tenantId), userTenantRoomFor(userTenantId), userIdRoomFor(userId)]);
        next();
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
    clients.forEach((c) => c.close());
    io.close();
    await new Promise((r) => server.close(r));
    vi.restoreAllMocks();
});

let counter = 0;
function makeIdentity(overrides: Partial<Identity> = {}): Identity {
    counter += 2;
    return { userId: makeId(1000 + counter), userTenantId: makeId(2000 + counter), tenantId: TENANT_A, ...overrides };
}

async function connect(identity: Identity): Promise<ClientSocket> {
    const client = connectClient(baseUrl, { auth: identity, reconnection: false, transports: ["websocket"] });
    clients.push(client);
    await new Promise<void>((resolve, reject) => {
        client.once("connect", () => resolve());
        client.once("connect_error", reject);
    });
    return client;
}

function waitForServerDisconnect(client: ClientSocket): Promise<string> {
    return new Promise((resolve) => client.once("disconnect", (reason) => resolve(reason)));
}

async function postDisconnect(body: unknown, headers: Record<string, string> = { "x-ws-secret": SECRET }) {
    return fetch(`${baseUrl}/disconnect`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
    });
}

async function settle(): Promise<void> {
    await new Promise((r) => setTimeout(r, 50));
}

describe("POST /disconnect", () => {
    let target: ClientSocket;
    let identity: Identity;

    beforeEach(async () => {
        identity = makeIdentity();
        target = await connect(identity);
    });

    it.each([
        ["missing secret", {}],
        ["wrong secret", { "x-ws-secret": "b".repeat(32) }],
        ["secret prefix", { "x-ws-secret": SECRET.slice(0, 31) }],
    ])("rejects a request with %s (401) and keeps sockets", async (_label, headers) => {
        const res = await postDisconnect({ userId: identity.userId }, headers);

        expect(res.status).toBe(401);
        await settle();
        expect(target.connected).toBe(true);
    });

    it("rejects the wrong method", async () => {
        const res = await fetch(`${baseUrl}/disconnect`, { method: "GET", headers: { "x-ws-secret": SECRET } });

        expect(res.status).toBe(404);
        await settle();
        expect(target.connected).toBe(true);
    });

    it.each([
        ["empty body", {}],
        ["non-ObjectId", { userId: "not-an-id" }],
        ["operator object", { userTenantId: { $ne: null } }],
        ["two targets", { userId: makeId(1), tenantId: TENANT_A }],
        ["invalid JSON", "{nope"],
    ])("rejects a bad body (%s) and keeps sockets", async (_label, body) => {
        const res = await postDisconnect(body);

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: "bad request" });
        await settle();
        expect(target.connected).toBe(true);
    });

    it("drops every socket of a user and nobody else's", async () => {
        const secondTab = await connect({ ...identity });
        const bystander = await connect(makeIdentity());
        const dropped = Promise.all([waitForServerDisconnect(target), waitForServerDisconnect(secondTab)]);

        const res = await postDisconnect({ userId: identity.userId });

        expect(res.status).toBe(200);
        expect(await dropped).toEqual(["io server disconnect", "io server disconnect"]);
        await settle();
        expect(bystander.connected).toBe(true);
    });

    it("drops one membership's sockets", async () => {
        const otherTenantSameUser = await connect({ ...identity, userTenantId: makeId(9001), tenantId: TENANT_B });
        const dropped = waitForServerDisconnect(target);

        const res = await postDisconnect({ userTenantId: identity.userTenantId });

        expect(res.status).toBe(200);
        expect(await dropped).toBe("io server disconnect");
        await settle();
        expect(otherTenantSameUser.connected).toBe(true);
    });

    it("drops every socket of a deleted tenant only", async () => {
        const tenantB = makeIdentity({ tenantId: TENANT_B });
        const memberOfB = await connect(tenantB);
        const memberOfA = await connect(makeIdentity());
        const dropped = Promise.all([waitForServerDisconnect(memberOfB)]);

        const res = await postDisconnect({ tenantId: TENANT_B });

        expect(res.status).toBe(200);
        await dropped;
        await settle();
        expect(memberOfA.connected).toBe(true);
        expect(target.connected).toBe(true);
    });
});
