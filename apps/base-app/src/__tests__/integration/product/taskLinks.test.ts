/** The links of a new wedding task, in the email that goes out and in the notification, through the real create route. */
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { getConfigByCategory } from "@/data/config/configs";
import { create, openWorkspace, startDatabase, stored } from "../extrasHarness";

const sendMail = vi.hoisted(() => vi.fn<(mail: { to: string; html: string }) => Promise<object>>(async () => ({ messageId: "1" })));

vi.unmock("@moix197/product");
vi.unmock("@moix197/product/server");
vi.hoisted(() => {
    process.env.NEXTAUTH_SECRET = "integration-test-session-secret-0123456789";
    process.env.NEXT_PUBLIC_APP_URL = "https://studio.example.com";
    process.env.SMTP_URL = "smtp://127.0.0.1:1";
});
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail, close: vi.fn() }) }, createTransport: () => ({ sendMail, close: vi.fn() }) }));
vi.mock("@/lib/systemBootstrap", () => ({ ensureSystemBootstrap: vi.fn(async () => undefined), systemNotInitializedResponse: vi.fn() }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: vi.fn() }) }));

let db: TestDbHandle;
beforeAll(async () => {
    db = await startDatabase();
});
afterAll(async () => {
    await teardownTestDb(db);
});

it("open the task's own page in its workspace", async () => {
    const studio = await openWorkspace("weddings", {});
    await studio.addPerson("vic", "videographer");
    const wedding = await studio.add("weddings", { tenantId: studio.tenantId, title: "Ana and Leo" });
    const project = await studio.add("projects", { tenantId: studio.tenantId, title: "Ana and Leo", status: "active", dataId: wedding._id, dataModel: "Wedding" });
    const answer = await create(studio.owner, studio.tenantId, "tasks", { title: "Film the vows", kind: "filming", priority: "normal", status: "todo", visibility: "public", scopeId: String(project._id) });
    expect(answer.status).toBe(200);

    const [task] = await stored("tasks");
    expect(sendMail).toHaveBeenCalledTimes(1);
    const { to, html } = sendMail.mock.calls[0]![0];
    expect(to).toBe("vic@example.com");
    expect(html).toContain(`href="https://studio.example.com/dashboard/acme/tasks/${String(task!._id)}"`);
    expect(Object.keys(getConfigByCategory("weddings"))).toContain("tasks");
    expect(html).not.toMatch(/href="[^"]*\{/);
});
