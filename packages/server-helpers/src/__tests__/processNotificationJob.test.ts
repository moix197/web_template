import { describe, it, expect, vi, beforeEach } from "vitest";
import { Types } from "mongoose";
import {
	processNotificationJob,
	type NotificationJobData,
	type NotificationWorkerConfig,
} from "../workers/notificationWorker";
import {
	makeDbMocks,
	resetDbMocks,
	getLastCallArg,
	type DbMocks,
} from "@moix197/test-utils/mocks";
import { makeTenant } from "@moix197/test-utils/fixtures";
import type { HookNotification } from "@moix197/helpers";
import { localizeFieldsForTenant } from "../localizeFieldsForTenant";
import type { DbFindQuery } from "@moix197/db/server";
import { makeFakeModel, untrusted } from "./testFakes";

vi.mock("../localizeFieldsForTenant");

const mockLocalizeFieldsForTenant = vi.mocked(localizeFieldsForTenant);

// The mock returns an already-localized payload. The real function is generic
// (`T & { [P in K]?: string }`), a shape no literal can satisfy statically.
function localizedPayload(payload: object) {
	return untrusted<Awaited<ReturnType<typeof localizeFieldsForTenant>>>(payload);
}

// -----------------------------------------------------------------------------
// Fixtures
// -----------------------------------------------------------------------------
//
// PoC migration to @moix197/test-utils:
//   - DI mocks for `addItemToDb` are sourced from `makeDbMocks()` so the
//     signature is type-checked against the real `@moix197/db/server` export.
//   - The brittle `(config.addItemToDb as any).mock.calls[0][0]` pattern is
//     replaced with `getLastCallArg<...>()`.
//   - The hand-rolled `new Types.ObjectId()` tenant id is replaced with
//     `makeTenant()` so future test fixtures gain the rest of the tenant
//     shape (status, industry, slug) without further changes.
//   - `checkIfItemExistsOnDb` stays hand-rolled — it's not in the four
//     functions covered by `makeDbMocks` and per the agnosticism rule we
//     don't extend test-utils for a single consumer.
//
// Behavior of the test file is unchanged. All 9 cases continue to pass.

const tenant = makeTenant();
const TENANT_ID = new Types.ObjectId(tenant._id);

type UserDisplay = { name?: string; email?: string };

// The code under test awaits `find(filter)` directly, so the fake query is
// both a `DbFindQuery` and a thenable resolving to the rows.
type FindResult<Row> = DbFindQuery & PromiseLike<Row[]>;

function makeFindResult<Row>(rows: Row[]): FindResult<Row> {
	const query: FindResult<Row> = {
		sort: () => query,
		select: () => query,
		populate: () => query,
		skip: () => query,
		limit: () => query,
		session: () => query,
		lean: () => {
			throw new Error("fake query: lean() is not stubbed");
		},
		then: (onFulfilled, onRejected) => Promise.resolve(rows).then(onFulfilled, onRejected),
	};
	return query;
}

function makeUserTenantsModel(
	findResults: Array<{ _id: Types.ObjectId; display?: UserDisplay; role?: string }>
) {
	const find = vi
		.fn<(filter: Record<string, unknown>) => FindResult<(typeof findResults)[number]>>()
		.mockImplementation(() => makeFindResult(findResults));
	const findById = vi.fn((id: unknown) => {
		const match = findResults.find((u) => String(u._id) === String(id));
		return {
			select: () => Promise.resolve(match || null),
		};
	});
	return Object.assign(makeFakeModel({ find }), { find, findById });
}

function makeJobData(
	overrides: Partial<NotificationJobData> = {}
): NotificationJobData {
	return {
		itemData: {
			_id: new Types.ObjectId(),
			tenantId: TENANT_ID,
			from: { email: "sender@example.com" },
			subject: "Test subject",
			title: "Email title",
		},
		hookConfig: {
			recipients: { type: "roles", roles: ["owner", "admin"] },
			notification: {
				title: "New email",
				message: "From {from.email}: {subject}",
				type: "info",
				priority: "normal",
				linkTo: { category: "incomingEmails", itemId: "_id" },
			},
		},
		userContext: {
			senderId: new Types.ObjectId().toString(),
			senderDisplay: { name: "System User", email: "sys@x.com" },
			tenantId: TENANT_ID.toString(),
		},
		...overrides,
	};
}

interface NotificationConfig {
	models: { userTenants: ReturnType<typeof makeUserTenantsModel> };
	addItemToDb: DbMocks["addItemToDb"];
	checkIfItemExistsOnDb: NotificationWorkerConfig["checkIfItemExistsOnDb"];
}

function makeConfig(
	recipients: Array<{ _id: Types.ObjectId; display: UserDisplay }>,
	overrides: {
		addItemToDb?: DbMocks["addItemToDb"];
		checkIfItemExistsOnDb?: NotificationWorkerConfig["checkIfItemExistsOnDb"];
	} = {}
): NotificationConfig {
	// Default: a fresh DbMocks bundle. Each call yields a clean
	// addItemToDb that resolves to {} — matching the original behavior.
	const dbMocks = makeDbMocks({ addItemToDb: {} });
	return {
		models: { userTenants: makeUserTenantsModel(recipients) },
		addItemToDb: overrides.addItemToDb ?? dbMocks.addItemToDb,
		checkIfItemExistsOnDb:
			overrides.checkIfItemExistsOnDb ?? vi.fn<NotificationWorkerConfig["checkIfItemExistsOnDb"]>().mockResolvedValue(null),
	};
}

// -----------------------------------------------------------------------------
// Tests
// -----------------------------------------------------------------------------

describe("processNotificationJob (regression after buildNotifications refactor)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		// Default: localizeFieldsForTenant passes through unchanged so existing
		// tests (which don't test locale behavior) are unaffected.
		mockLocalizeFieldsForTenant.mockImplementation(async (payload) => localizedPayload(payload));
	});

	it("happy path: inserts one notification per resolved recipient with correct shape", async () => {
		const alice = new Types.ObjectId();
		const bob = new Types.ObjectId();
		const config = makeConfig([
			{ _id: alice, display: { name: "Alice", email: "a@x.com" } },
			{ _id: bob, display: { name: "Bob", email: "b@x.com" } },
		]);

		await processNotificationJob(makeJobData(), config);

		expect(config.addItemToDb).toHaveBeenCalledTimes(2);
		expect(config.addItemToDb).toHaveBeenCalledWith(
			expect.objectContaining({
				category: "notifications",
				data: expect.objectContaining({
					recipientId: alice,
					recipientDisplay: { name: "Alice", email: "a@x.com" },
					title: "New email",
					message: "From sender@example.com: Test subject",
					type: "info",
					priority: "normal",
					read: false,
					relatedItem: expect.objectContaining({
						category: "incomingEmails",
						itemTitle: "Email title",
					}),
				}),
			})
		);
	});

	it("recipient query uses active filter and casts tenantId to ObjectId", async () => {
		const config = makeConfig([
			{
				_id: new Types.ObjectId(),
				display: { name: "X", email: "x@x.com" },
			},
		]);

		// Pass tenantId as a string — the most common production shape.
		const job = makeJobData();
		job.itemData.tenantId = TENANT_ID.toString();

		await processNotificationJob(job, config);

		const findCall = config.models.userTenants.find.mock.calls[0]![0];
		expect(findCall.status).toBe("active");
		expect(findCall.tenantId).toBeInstanceOf(Types.ObjectId);
		expect(String(findCall.tenantId)).toBe(TENANT_ID.toString());
	});

	it("string interpolation resolves {from.email} and {subject} against itemData", async () => {
		const config = makeConfig([
			{
				_id: new Types.ObjectId(),
				display: { name: "A", email: "a@x.com" },
			},
		]);

		await processNotificationJob(makeJobData(), config);

		const insertedArg = getLastCallArg<{ data: { message: string } }>(
			config.addItemToDb
		);
		expect(insertedArg.data.message).toBe(
			"From sender@example.com: Test subject"
		);
	});

	it("fromDbValues enrichment: pulls fields from referenced collections before interpolation", async () => {
		const config = makeConfig([
			{
				_id: new Types.ObjectId(),
				display: { name: "A", email: "a@x.com" },
			},
		]);

		// Mock the DB lookup to return a project with a title
		config.checkIfItemExistsOnDb = vi.fn().mockResolvedValue({
			_id: "proj1",
			title: "Q4 Launch",
		});

		const job = makeJobData({
			itemData: {
				_id: new Types.ObjectId(),
				tenantId: TENANT_ID,
				projectId: "proj1",
			},
			hookConfig: {
				recipients: { type: "roles", roles: ["owner"] },
				notification: {
					title: "New task in {projectTitle}",
					message: "Task created",
					linkTo: { category: "tasks", itemId: "_id" },
				},
				fromDbValues: [
					{
						name: "projects",
						dynamicData: [{ key: "_id", value: "projectId" }],
						valuesToUse: [
							{ key: "projectTitle", value: "title" },
						],
					},
				],
			},
			userContext: {
				senderId: new Types.ObjectId().toString(),
				tenantId: TENANT_ID.toString(),
			},
		});

		await processNotificationJob(job, config);

		expect(config.checkIfItemExistsOnDb).toHaveBeenCalledWith(
			expect.objectContaining({
				category: "projects",
				data: { _id: "proj1" },
			})
		);

		const insertedArg = getLastCallArg<{ data: { title: string } }>(
			config.addItemToDb
		);
		expect(insertedArg.data.title).toBe("New task in Q4 Launch");
	});

	it("fromDbValues enrichment: a missing dynamic value skips the lookup (no query)", async () => {
		const config = makeConfig([{ _id: new Types.ObjectId(), display: { name: "A", email: "a@x.com" } }]);
		config.checkIfItemExistsOnDb = vi.fn().mockResolvedValue({ _id: "proj1", title: "Wrong project" });
		const job = makeJobData({
			itemData: { _id: new Types.ObjectId(), tenantId: TENANT_ID },
			hookConfig: {
				recipients: { type: "roles", roles: ["owner"] },
				notification: { title: "New task in {projectTitle}", message: "Task created", linkTo: { category: "tasks", itemId: "_id" } },
				fromDbValues: [
					{
						name: "projects",
						dynamicData: [{ key: "projectRef", value: "projectId" }],
						valuesToUse: [{ key: "projectTitle", value: "title" }],
					},
				],
			},
			userContext: { senderId: new Types.ObjectId().toString(), tenantId: TENANT_ID.toString() },
		});

		await processNotificationJob(job, config);

		expect(config.checkIfItemExistsOnDb).not.toHaveBeenCalled();
		const insertedArg = getLastCallArg<{ data: { title: string } }>(config.addItemToDb);
		expect(insertedArg.data.title).not.toContain("Wrong project");
	});

	it("sender context: senderId and senderDisplay flow through from userContext", async () => {
		const config = makeConfig([
			{
				_id: new Types.ObjectId(),
				display: { name: "A", email: "a@x.com" },
			},
		]);
		const senderId = new Types.ObjectId().toString();

		await processNotificationJob(
			makeJobData({
				userContext: {
					senderId,
					senderDisplay: {
						name: "Carol",
						email: "carol@x.com",
					},
					tenantId: TENANT_ID.toString(),
				},
			}),
			config
		);

		const insertedArg = getLastCallArg<{
			data: { senderId: string; senderDisplay: { name: string; email: string } };
		}>(config.addItemToDb);
		expect(insertedArg.data.senderId).toBe(senderId);
		expect(insertedArg.data.senderDisplay).toEqual({
			name: "Carol",
			email: "carol@x.com",
		});
	});

	it("no sender in userContext: senderId and senderDisplay are explicitly null", async () => {
		const config = makeConfig([
			{
				_id: new Types.ObjectId(),
				display: { name: "A", email: "a@x.com" },
			},
		]);

		await processNotificationJob(
			makeJobData({
				userContext: {
					// senderId omitted — simulates system-triggered job
					tenantId: TENANT_ID.toString(),
				},
			}),
			config
		);

		const insertedArg = getLastCallArg<{
			data: { senderId: string | null; senderDisplay: unknown };
		}>(config.addItemToDb);
		expect(insertedArg.data.senderId).toBeNull();
		expect(insertedArg.data.senderDisplay).toBeNull();
	});

	it("empty recipients: does not insert any notifications", async () => {
		const config = makeConfig([]);

		await processNotificationJob(makeJobData(), config);

		expect(config.addItemToDb).not.toHaveBeenCalled();
	});

	it("per-recipient insert failures are logged but do not block other inserts", async () => {
		const alice = new Types.ObjectId();
		const bob = new Types.ObjectId();

		// Per-test override using the same DbMocks bundle. Demonstrates
		// that mocks from makeDbMocks() compose with mockRejectedValueOnce
		// just like a hand-rolled vi.fn().
		const overrideMocks = makeDbMocks();
		overrideMocks.addItemToDb
			.mockRejectedValueOnce(new Error("DB write failed"))
			.mockResolvedValueOnce({} as never);

		const config = makeConfig(
			[
				{ _id: alice, display: { name: "A", email: "a@x.com" } },
				{ _id: bob, display: { name: "B", email: "b@x.com" } },
			],
			{ addItemToDb: overrideMocks.addItemToDb }
		);

		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		await processNotificationJob(makeJobData(), config);

		// Both recipients attempted, despite first failure
		expect(overrideMocks.addItemToDb).toHaveBeenCalledTimes(2);
		expect(errorSpy).toHaveBeenCalledWith(
			expect.stringContaining("Failed to insert notification"),
			expect.any(Error)
		);

		// Show resetDbMocks works on the bundle for cleanup
		resetDbMocks(overrideMocks);
		expect(overrideMocks.addItemToDb).not.toHaveBeenCalled();

		errorSpy.mockRestore();
	});

	it("itemData tenantId missing: falls back to userContext.tenantId", async () => {
		const config = makeConfig([
			{
				_id: new Types.ObjectId(),
				display: { name: "A", email: "a@x.com" },
			},
		]);

		const job = makeJobData({
			itemData: {
				_id: new Types.ObjectId(),
				from: { email: "x@x.com" },
				subject: "s",
				// tenantId deliberately omitted
			},
			userContext: {
				senderId: new Types.ObjectId().toString(),
				tenantId: TENANT_ID.toString(),
			},
		});

		await processNotificationJob(job, config);

		const findCall = config.models.userTenants.find.mock.calls[0]![0];
		expect(String(findCall.tenantId)).toBe(TENANT_ID.toString());

		const insertedArg = getLastCallArg<{ data: { tenantId: unknown } }>(
			config.addItemToDb
		);
		expect(String(insertedArg.data.tenantId)).toBe(TENANT_ID.toString());
	});
});

// =============================================================================
// Phase 2: localizeFieldsForTenant wiring (i18n)
// =============================================================================

describe("processNotificationJob — i18n (Phase 2)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("es-tenant: localizeFieldsForTenant returns Spanish strings → addItemToDb receives Spanish title/message with tokens interpolated", async () => {
		// Arrange: mock localizeFieldsForTenant to return es strings (token in message)
		mockLocalizeFieldsForTenant.mockResolvedValue(localizedPayload({
			title: "Nueva tarea creada",
			message: "Se agregó una nueva tarea 'Mi tarea' al proyecto",
			type: "info",
			priority: "normal",
			linkTo: { category: "wedding_videography_tasks", itemId: "_id" },
		}));

		const config = makeConfig([
			{ _id: new Types.ObjectId(), display: { name: "A", email: "a@x.com" } },
		]);

		const job = makeJobData({
			hookConfig: {
				recipients: { type: "roles", roles: ["owner"] },
				notification: {
					title: { en: "New Task Created", es: "Nueva tarea creada" },
					message: { en: "A new task '{title}' was added to the project", es: "Se agregó una nueva tarea '{title}' al proyecto" },
					type: "info",
					priority: "normal",
					linkTo: { category: "wedding_videography_tasks", itemId: "_id" },
				},
			},
		});

		await processNotificationJob(job, config);

		const insertedArg = getLastCallArg<{ data: { title: string; message: string } }>(config.addItemToDb);
		expect(insertedArg.data.title).toBe("Nueva tarea creada");
		// Token '{title}' was already resolved in the mock return (simulating translate→interpolate order)
		expect(insertedArg.data.message).toBe("Se agregó una nueva tarea 'Mi tarea' al proyecto");
	});

	it("en-tenant: localizeFieldsForTenant returns English strings → addItemToDb receives English output", async () => {
		mockLocalizeFieldsForTenant.mockResolvedValue(localizedPayload({
			title: "New Task Created",
			message: "A new task 'My task' was added to the project",
			type: "info",
			priority: "normal",
			linkTo: { category: "wedding_videography_tasks", itemId: "_id" },
		}));

		const config = makeConfig([
			{ _id: new Types.ObjectId(), display: { name: "B", email: "b@x.com" } },
		]);

		await processNotificationJob(makeJobData(), config);

		const insertedArg = getLastCallArg<{ data: { title: string; message: string } }>(config.addItemToDb);
		expect(insertedArg.data.title).toBe("New Task Created");
		expect(insertedArg.data.message).toBe("A new task 'My task' was added to the project");
	});

	it("localizeFieldsForTenant is called with ['title','message'] and correct tenantId", async () => {
		mockLocalizeFieldsForTenant.mockResolvedValue(localizedPayload({
			title: "t",
			message: "m",
			type: "info",
			priority: "normal",
			linkTo: { category: "x", itemId: "_id" },
		}));

		const config = makeConfig([
			{ _id: new Types.ObjectId(), display: { name: "C", email: "c@x.com" } },
		]);

		const job = makeJobData();
		await processNotificationJob(job, config);

		expect(mockLocalizeFieldsForTenant).toHaveBeenCalledWith(
			expect.objectContaining({ title: expect.anything(), message: expect.anything() }),
			["title", "message"],
			// tenantId comes from enrichedData.tenantId which is the raw ObjectId (TS cast only)
			expect.anything(),
			expect.objectContaining({ getDataFromDb: expect.any(Function) }),
		);
		// Verify tenantId value matches TENANT_ID regardless of type
		const actualTenantId = mockLocalizeFieldsForTenant.mock.calls[0]![2];
		expect(String(actualTenantId)).toBe(TENANT_ID.toString());
	});

	it("addItemToDb NOT called when localizeFieldsForTenant throws", async () => {
		mockLocalizeFieldsForTenant.mockRejectedValue(new Error("locale resolution failed"));

		const config = makeConfig([
			{ _id: new Types.ObjectId(), display: { name: "D", email: "d@x.com" } },
		]);

		await expect(processNotificationJob(makeJobData(), config)).rejects.toThrow("locale resolution failed");
		expect(config.addItemToDb).not.toHaveBeenCalled();
	});

	it("translate-then-interpolate order: {title} token in Spanish message is interpolated with enriched data value", async () => {
		// localizeFieldsForTenant returns the es string still containing {title} token
		// (it translates structure→string but does NOT interpolate tokens)
		mockLocalizeFieldsForTenant.mockResolvedValue(localizedPayload({
			title: "Nueva tarea creada",
			message: "Se agregó una nueva tarea '{title}' al proyecto",
			type: "info",
			priority: "normal",
			linkTo: { category: "wedding_videography_tasks", itemId: "_id" },
		}));

		const config = makeConfig([
			{ _id: new Types.ObjectId(), display: { name: "E", email: "e@x.com" } },
		]);

		const job = makeJobData({
			itemData: {
				_id: new Types.ObjectId(),
				tenantId: TENANT_ID,
				title: "Q4 Promo",
			},
			hookConfig: {
				recipients: { type: "roles", roles: ["owner"] },
				notification: {
					title: { en: "New Task Created", es: "Nueva tarea creada" },
					message: { en: "A new task '{title}' was added to the project", es: "Se agregó una nueva tarea '{title}' al proyecto" },
					type: "info",
					priority: "normal",
					linkTo: { category: "wedding_videography_tasks", itemId: "_id" },
				},
			},
		});

		await processNotificationJob(job, config);

		const insertedArg = getLastCallArg<{ data: { message: string } }>(config.addItemToDb);
		// After localizeFieldsForTenant translates {en,es}→"Se agregó...'{title}'...",
		// buildNotifications interpolates {title} → "Q4 Promo"
		expect(insertedArg.data.message).toBe("Se agregó una nueva tarea 'Q4 Promo' al proyecto");
	});
});

// =============================================================================
// Phase 3: remaining configs — comments / incomingEmails / memberships (i18n)
// =============================================================================
//
// Data-driven: one fixture per config shape. localizeFieldsForTenant is mocked
// to return the es structure-resolved string (tokens still embedded) so each
// case asserts that buildNotifications interpolates the tokens against itemData
// AFTER translation — proving translate-then-interpolate order end-to-end for
// every newly-localized config.

describe("processNotificationJob — i18n Phase 3 (remaining configs)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	interface Phase3Case {
		name: string;
		// es string returned by the (mocked) localize step — still contains tokens
		esTitle: string;
		esMessage: string;
		itemData: Record<string, unknown>;
		notification: HookNotification;
		expectedTitle: string;
		expectedMessage: string;
	}

	const cases: Phase3Case[] = [
		{
			name: "comments (es-tenant): {createdByDisplay.name} mention token interpolated into Spanish",
			esTitle: "Te mencionaron",
			esMessage: "{createdByDisplay.name} te mencionó en un comentario",
			itemData: {
				_id: new Types.ObjectId(),
				tenantId: TENANT_ID,
				scope: "weddings",
				scopeId: new Types.ObjectId(),
				createdByDisplay: { name: "Ana", email: "ana@x.com" },
			},
			notification: {
				title: { en: "You were mentioned", es: "Te mencionaron" },
				message: {
					en: "{createdByDisplay.name} mentioned you in a comment",
					es: "{createdByDisplay.name} te mencionó en un comentario",
				},
				type: "info",
				priority: "normal",
				linkTo: { category: "{scope}", itemId: "scopeId" },
			},
			expectedTitle: "Te mencionaron",
			expectedMessage: "Ana te mencionó en un comentario",
		},
		{
			name: "incomingEmails (es-tenant): {from.email} + {subject} tokens interpolated into Spanish",
			esTitle: "Nuevo correo recibido",
			esMessage: "Nuevo correo de {from.email}: {subject}",
			itemData: {
				_id: new Types.ObjectId(),
				tenantId: TENANT_ID,
				from: { email: "cliente@x.com" },
				subject: "Cotización boda",
			},
			notification: {
				title: { en: "New Email Received", es: "Nuevo correo recibido" },
				message: {
					en: "New email from {from.email}: {subject}",
					es: "Nuevo correo de {from.email}: {subject}",
				},
				type: "info",
				priority: "normal",
				linkTo: { category: "incomingEmails", itemId: "_id" },
			},
			expectedTitle: "Nuevo correo recibido",
			expectedMessage: "Nuevo correo de cliente@x.com: Cotización boda",
		},
		{
			name: "memberships (es-tenant): {title} token interpolated into Spanish",
			esTitle: "Acceso otorgado",
			esMessage: "Se te ha otorgado acceso a: {title}",
			itemData: {
				_id: new Types.ObjectId(),
				tenantId: TENANT_ID,
				scope: "weddings",
				scopeId: new Types.ObjectId(),
				title: "Boda García",
			},
			notification: {
				title: { en: "Access Granted", es: "Acceso otorgado" },
				message: {
					en: "You've been granted access to: {title}",
					es: "Se te ha otorgado acceso a: {title}",
				},
				type: "info",
				priority: "normal",
				linkTo: { category: "{scope}", itemId: "scopeId" },
			},
			expectedTitle: "Acceso otorgado",
			expectedMessage: "Se te ha otorgado acceso a: Boda García",
		},
	];

	it.each(cases)("$name", async (c) => {
		mockLocalizeFieldsForTenant.mockResolvedValue(localizedPayload({
			...c.notification,
			title: c.esTitle,
			message: c.esMessage,
		}));

		const config = makeConfig([
			{ _id: new Types.ObjectId(), display: { name: "R", email: "r@x.com" } },
		]);

		const job = makeJobData({
			itemData: c.itemData,
			hookConfig: {
				recipients: { type: "roles", roles: ["owner"] },
				notification: c.notification,
			},
			userContext: {
				senderId: new Types.ObjectId().toString(),
				tenantId: TENANT_ID.toString(),
			},
		});

		await processNotificationJob(job, config);

		const insertedArg = getLastCallArg<{ data: { title: string; message: string } }>(
			config.addItemToDb
		);
		expect(insertedArg).toEqual(
			expect.objectContaining({
				data: expect.objectContaining({
					title: c.expectedTitle,
					message: c.expectedMessage,
				}),
			})
		);
		// Token did not survive as a literal — it was interpolated away.
		expect(insertedArg.data.message).not.toContain("{");
	});
});

describe("processNotificationJob fromDbValues tenant pinning", () => {
	const PROJECT_ID = new Types.ObjectId().toString();
	const tenantScopedModel = makeFakeModel({ schema: { path: (p: string) => (p === "tenantId" ? {} : undefined) } });
	const fromDbValues = [
		{
			name: "projects",
			dynamicData: [{ key: "_id", value: "projectId" }],
			valuesToUse: [{ key: "projectTitle", value: "title" }],
		},
	];

	function makePinningJob(itemTenantId: unknown, contextTenantId?: string): NotificationJobData {
		return makeJobData({
			itemData: { _id: new Types.ObjectId(), tenantId: itemTenantId, projectId: PROJECT_ID },
			hookConfig: {
				recipients: { type: "roles", roles: ["owner"] },
				notification: { title: "New task in {projectTitle}", message: "m", linkTo: { category: "tasks", itemId: "_id" } },
				fromDbValues,
			},
			userContext: { senderId: new Types.ObjectId().toString(), tenantId: contextTenantId },
		});
	}

	beforeEach(() => {
		vi.clearAllMocks();
		mockLocalizeFieldsForTenant.mockImplementation(async (payload) => localizedPayload(payload));
	});

	it("ANDs the job's tenant into lookups of tenant-scoped models", async () => {
		const base = makeConfig([{ _id: new Types.ObjectId(), display: { name: "A", email: "a@x.com" } }]);
		const checkIfItemExistsOnDb = vi.fn<NotificationWorkerConfig["checkIfItemExistsOnDb"]>().mockResolvedValue({ title: "Q4" });
		const config: NotificationWorkerConfig = {
			...base,
			models: { ...base.models, projects: tenantScopedModel },
			checkIfItemExistsOnDb,
		};

		await processNotificationJob(makePinningJob(TENANT_ID), config);

		expect(checkIfItemExistsOnDb).toHaveBeenCalledWith(
			expect.objectContaining({ category: "projects", data: { _id: PROJECT_ID, tenantId: TENANT_ID.toString() } }),
		);
	});

	it.each(["", "not-an-id"])("falls back to the user's tenant when itemData.tenantId is %j", async (itemTenantId) => {
		const base = makeConfig([{ _id: new Types.ObjectId(), display: { name: "A", email: "a@x.com" } }]);
		const checkIfItemExistsOnDb = vi.fn<NotificationWorkerConfig["checkIfItemExistsOnDb"]>().mockResolvedValue({ title: "Q4" });
		const config: NotificationWorkerConfig = {
			...base,
			models: { ...base.models, projects: tenantScopedModel },
			checkIfItemExistsOnDb,
		};

		await processNotificationJob(makePinningJob(itemTenantId, TENANT_ID.toString()), config);

		expect(checkIfItemExistsOnDb).toHaveBeenCalledWith(
			expect.objectContaining({ data: { _id: PROJECT_ID, tenantId: TENANT_ID.toString() } }),
		);
	});

	it("throws before any lookup or insert when the job carries no tenantId", async () => {
		const config = makeConfig([{ _id: new Types.ObjectId(), display: { name: "A", email: "a@x.com" } }]);

		await expect(processNotificationJob(makePinningJob(undefined, undefined), config)).rejects.toThrow("Job has no tenantId");
		expect(config.checkIfItemExistsOnDb).not.toHaveBeenCalled();
		expect(config.addItemToDb).not.toHaveBeenCalled();
	});
});
