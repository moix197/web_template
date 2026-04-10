import { describe, it, expect, vi, beforeEach } from "vitest";
import { Types } from "mongoose";
import {
	processNotificationJob,
	type NotificationJobData,
} from "../workers/notificationWorker";
import {
	makeDbMocks,
	resetDbMocks,
	getLastCallArg,
	type DbMocks,
} from "@moix197/test-utils/mocks";
import { makeTenant } from "@moix197/test-utils/fixtures";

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

function makeUserTenantsModel(
	findResults: Array<{ _id: Types.ObjectId; display?: any; role?: string }>
) {
	return {
		find: vi.fn().mockResolvedValue(findResults),
		findById: vi.fn((id: any) => {
			const match = findResults.find(
				(u) => String(u._id) === String(id)
			);
			return {
				select: () => Promise.resolve(match || null),
			};
		}),
	};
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
	checkIfItemExistsOnDb: (args: any) => Promise<any>;
}

function makeConfig(
	recipients: Array<{ _id: Types.ObjectId; display: any }>,
	overrides: {
		addItemToDb?: DbMocks["addItemToDb"];
		checkIfItemExistsOnDb?: any;
	} = {}
): NotificationConfig {
	// Default: a fresh DbMocks bundle. Each call yields a clean
	// addItemToDb that resolves to {} — matching the original behavior.
	const dbMocks = makeDbMocks({ addItemToDb: {} });
	return {
		models: { userTenants: makeUserTenantsModel(recipients) },
		addItemToDb: overrides.addItemToDb ?? dbMocks.addItemToDb,
		checkIfItemExistsOnDb:
			overrides.checkIfItemExistsOnDb ?? vi.fn().mockResolvedValue(null),
	};
}

// -----------------------------------------------------------------------------
// Tests
// -----------------------------------------------------------------------------

describe("processNotificationJob (regression after buildNotifications refactor)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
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

		const findCall = (config.models.userTenants.find as any).mock.calls[0][0];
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

		const findCall = (config.models.userTenants.find as any).mock.calls[0][0];
		expect(String(findCall.tenantId)).toBe(TENANT_ID.toString());

		const insertedArg = getLastCallArg<{ data: { tenantId: unknown } }>(
			config.addItemToDb
		);
		expect(String(insertedArg.data.tenantId)).toBe(TENANT_ID.toString());
	});
});
