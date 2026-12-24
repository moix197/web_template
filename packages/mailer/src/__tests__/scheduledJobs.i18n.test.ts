/**
 * i18n tests for the tasks digest email (the notifications summary: notificationDigest.test.ts).
 *
 * Verifies that:
 * - An ES-language tenant receives a Spanish subject line
 * - A tenant with no language set falls back to English
 * - Singular/plural count interpolation is correct for both locales
 * - sendCustomEmail is NOT called when there are no records
 *
 * sendCustomEmail and getDataFromDb are DI-mocked; no real DB or mailer calls.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
    buildTasksDigestContent,
    sendDailyTasksDigest,
    type ScheduledJobDependencies,
} from "../helpers/scheduledJobs";

// ---------------------------------------------------------------------------
// Mock heavy side-effect dependencies
// ---------------------------------------------------------------------------

vi.mock("../mailer", () => ({
    sendCustomEmail: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock("@moix197/observability/server", () => ({
    logger: {
        info: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn(),
        error: vi.fn(),
    },
}));

vi.mock("@moix197/helpers", () => ({
    processInBatchesWithProgress: vi.fn(async (items, processor) => {
        const results = [];
        for (const item of items) {
            results.push(await processor(item));
        }
        return {
            results,
            summary: {
                total: items.length,
                successful: items.length,
                failed: 0,
                duration: 10,
            },
        };
    }),
}));

// ---------------------------------------------------------------------------
// Fixture factories
// ---------------------------------------------------------------------------

function makeTenant(overrides?: { language?: string; slug?: string }) {
    return {
        _id: "tenant-1",
        slug: overrides?.slug ?? "test-tenant",
        language: overrides?.language,
    };
}

function makeTask(overrides?: { tenantId?: ReturnType<typeof makeTenant>; assigneeId?: string }) {
    const tenant = overrides?.tenantId ?? makeTenant();
    const assigneeId = overrides?.assigneeId ?? "user-1";
    return {
        _id: "task-1",
        title: "Prepare budget",
        status: "pending",
        priority: "high",
        dueAt: new Date(Date.now() + 86400000), // Tomorrow
        tenantId: tenant,
        assignees: [
            {
                subjectId: {
                    _id: { toString: () => assigneeId },
                    display: {
                        email: "user@example.com",
                        name: "Ana",
                    },
                },
            },
        ],
    };
}

function makeDeps(getDataFromDbImpl: () => Promise<unknown[] | null>): ScheduledJobDependencies {
    return {
        getDataFromDb: vi.fn().mockImplementation(getDataFromDbImpl),
        models: { tasks: Object.assign(vi.fn(), { find: vi.fn(), findOne: vi.fn() }) },
        systemTenantId: "system-tenant-id",
    };
}

// ---------------------------------------------------------------------------
// Pure builder tests — no DB or mailer needed
// ---------------------------------------------------------------------------

describe("buildTasksDigestContent", () => {
    it("returns English subject for singular count", () => {
        const content = buildTasksDigestContent("Ana", 1);
        expect(content.subject.en).toBe("You have 1 upcoming task");
    });

    it("returns English subject for plural count", () => {
        const content = buildTasksDigestContent("Ana", 4);
        expect(content.subject.en).toBe("You have 4 upcoming tasks");
    });

    it("returns Spanish subject for singular count", () => {
        const content = buildTasksDigestContent("Ana", 1);
        expect(content.subject.es).toBe("Tienes 1 tarea próxima");
    });

    it("returns Spanish subject for plural count", () => {
        const content = buildTasksDigestContent("Ana", 3);
        expect(content.subject.es).toBe("Tienes 3 tareas próximas");
    });

    it("returns Spanish greeting with correct verb agreement for singular", () => {
        const content = buildTasksDigestContent("Pedro", 1);
        expect(content.greeting.es).toBe("Hola Pedro, tienes 1 tarea que requiere tu atención");
    });

    it("returns Spanish greeting with correct verb agreement for plural", () => {
        const content = buildTasksDigestContent("Pedro", 3);
        expect(content.greeting.es).toBe("Hola Pedro, tienes 3 tareas que requieren tu atención");
    });

    it("moreLabel — singular Spanish", () => {
        const content = buildTasksDigestContent("Ana", 12);
        expect(content.moreLabel(1).es).toBe("+ 1 tarea más");
    });

    it("moreLabel — plural Spanish", () => {
        const content = buildTasksDigestContent("Ana", 15);
        expect(content.moreLabel(4).es).toBe("+ 4 tareas más");
    });
});

// ---------------------------------------------------------------------------
// Integration-style tests: sendDailyTasksDigest with DI mocks
// ---------------------------------------------------------------------------

describe("sendDailyTasksDigest", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("sends Spanish subject for an ES-language tenant", async () => {
        const { sendCustomEmail } = await import("../mailer");

        const esTenant = makeTenant({ language: "es" });
        const task = makeTask({ tenantId: esTenant });

        const deps = makeDeps(() => Promise.resolve([task]));
        await sendDailyTasksDigest(deps);

        expect(sendCustomEmail).toHaveBeenCalledOnce();
        expect(
            (sendCustomEmail as ReturnType<typeof vi.fn>).mock.calls[0]![0].subject
        ).toBe("Tienes 1 tarea próxima");
    });

    it("sends English subject for a tenant with no language set (fallback)", async () => {
        const { sendCustomEmail } = await import("../mailer");

        const noLangTenant = makeTenant({ language: undefined });
        const task = makeTask({ tenantId: noLangTenant });

        const deps = makeDeps(() => Promise.resolve([task]));
        await sendDailyTasksDigest(deps);

        expect(sendCustomEmail).toHaveBeenCalledOnce();
        expect(
            (sendCustomEmail as ReturnType<typeof vi.fn>).mock.calls[0]![0].subject
        ).toBe("You have 1 upcoming task");
    });

    it("uses plural Spanish subject for multiple tasks", async () => {
        const { sendCustomEmail } = await import("../mailer");

        const esTenant = makeTenant({ language: "es" });
        const assigneeId = "user-1";
        const tasks = [1, 2, 3].map(() => makeTask({ tenantId: esTenant, assigneeId }));

        const deps = makeDeps(() => Promise.resolve(tasks));
        await sendDailyTasksDigest(deps);

        expect(sendCustomEmail).toHaveBeenCalledOnce();
        expect(
            (sendCustomEmail as ReturnType<typeof vi.fn>).mock.calls[0]![0].subject
        ).toBe("Tienes 3 tareas próximas");
    });

    it("passes its filter where the database reads it, never every task", async () => {
        const deps = makeDeps(() => Promise.resolve([]));
        await sendDailyTasksDigest(deps);
        expect(deps.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ data: { $or: [expect.objectContaining({ dueAt: expect.anything() }), expect.anything()] } }),
        );
    });

    it("does NOT call sendCustomEmail when no upcoming tasks exist", async () => {
        const { sendCustomEmail } = await import("../mailer");

        const deps = makeDeps(() => Promise.resolve([]));
        const result = await sendDailyTasksDigest(deps);

        expect(sendCustomEmail).not.toHaveBeenCalled();
        expect(result.emailsSent).toBe(0);
        expect(result.message).toBe("No upcoming tasks");
    });

    it("does NOT call sendCustomEmail when getDataFromDb returns null", async () => {
        const { sendCustomEmail } = await import("../mailer");

        const deps = makeDeps(() => Promise.resolve(null));
        const result = await sendDailyTasksDigest(deps);

        expect(sendCustomEmail).not.toHaveBeenCalled();
        expect(result.emailsSent).toBe(0);
    });

    it("sends nothing and reads nothing when the app has no tasks category", async () => {
        const { sendCustomEmail } = await import("../mailer");

        const deps = { ...makeDeps(() => Promise.resolve([makeTask({})])), models: {} };
        const result = await sendDailyTasksDigest(deps);

        expect(deps.getDataFromDb).not.toHaveBeenCalled();
        expect(sendCustomEmail).not.toHaveBeenCalled();
        expect(result).toEqual(expect.objectContaining({ success: true, emailsSent: 0 }));
    });
});
