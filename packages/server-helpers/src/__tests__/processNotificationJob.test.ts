import { describe, it, expect, vi, beforeEach } from "vitest";
import { Types } from "mongoose";
import {
	processNotificationJob,
	type NotificationJobData,
} from "../workers/notificationWorker";

// -----------------------------------------------------------------------------
// Fixtures
// -----------------------------------------------------------------------------

const TENANT_ID = new Types.ObjectId();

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

function makeConfig(
	recipients: Array<{ _id: Types.ObjectId; display: any }>,
	overrides: { addItemToDb?: any; checkIfItemExistsOnDb?: any } = {}
) {
	return {
		models: { userTenants: makeUserTenantsModel(recipients) },
		addItemToDb: overrides.addItemToDb ?? vi.fn().mockResolvedValue({}),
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

		const insertedData = (config.addItemToDb as any).mock.calls[0][0].data;
		expect(insertedData.message).toBe(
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

		const insertedData = (config.addItemToDb as any).mock.calls[0][0].data;
		expect(insertedData.title).toBe("New task in Q4 Launch");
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

		const insertedData = (config.addItemToDb as any).mock.calls[0][0].data;
		expect(insertedData.senderId).toBe(senderId);
		expect(insertedData.senderDisplay).toEqual({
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

		const insertedData = (config.addItemToDb as any).mock.calls[0][0].data;
		expect(insertedData.senderId).toBeNull();
		expect(insertedData.senderDisplay).toBeNull();
	});

	it("empty recipients: does not insert any notifications", async () => {
		const config = makeConfig([]);

		await processNotificationJob(makeJobData(), config);

		expect(config.addItemToDb).not.toHaveBeenCalled();
	});

	it("per-recipient insert failures are logged but do not block other inserts", async () => {
		const alice = new Types.ObjectId();
		const bob = new Types.ObjectId();

		const addItemToDb = vi
			.fn()
			.mockRejectedValueOnce(new Error("DB write failed"))
			.mockResolvedValueOnce({});

		const config = makeConfig(
			[
				{ _id: alice, display: { name: "A", email: "a@x.com" } },
				{ _id: bob, display: { name: "B", email: "b@x.com" } },
			],
			{ addItemToDb }
		);

		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		await processNotificationJob(makeJobData(), config);

		// Both recipients attempted, despite first failure
		expect(addItemToDb).toHaveBeenCalledTimes(2);
		expect(errorSpy).toHaveBeenCalledWith(
			expect.stringContaining("Failed to insert notification"),
			expect.any(Error)
		);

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

		const insertedData = (config.addItemToDb as any).mock.calls[0][0].data;
		expect(String(insertedData.tenantId)).toBe(TENANT_ID.toString());
	});
});
