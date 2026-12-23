import { describe, it, expect, vi, beforeEach } from "vitest";
import { Types } from "mongoose";
import { buildNotifications } from "../../notificationHelpers";
import type {
	BuildNotificationsArgs,
	NotificationRecord,
} from "../../notificationHelpers";
import type { RecipientsConfig } from "../../recipientHelpers";

type RolesRecipients = Extract<RecipientsConfig, { type: "roles" }>;
type UserDisplayDoc = { display: { name: string; email: string } };

// -----------------------------------------------------------------------------
// Fixture factories
// -----------------------------------------------------------------------------

const TENANT_ID = new Types.ObjectId();

/**
 * Build a mock `userTenants` model that returns the given list from `.find()`.
 * Captures the query filter for assertions.
 */
function makeUserTenantsModel(
	findResults: Array<{ _id: Types.ObjectId; display?: { name?: string; email?: string }; role?: string; status?: string }>
) {
	const findSpy = vi.fn().mockResolvedValue(findResults);

	// findById is used by getUserDisplay — return a doc by matching _id string
	const findByIdSpy = vi.fn((id: unknown) => {
		const match = findResults.find(
			(u) => String(u._id) === String(id)
		);
		return {
			select: () => Promise.resolve(match || null),
		};
	});

	return {
		find: findSpy,
		findById: findByIdSpy,
		__spies: { findSpy, findByIdSpy },
	};
}

function makeRecipientsConfig(
	overrides: Partial<RolesRecipients> = {}
): RolesRecipients {
	return {
		type: "roles",
		roles: ["owner", "admin"],
		...overrides,
	};
}

function makeArgs(
	overrides: Partial<BuildNotificationsArgs> = {}
): BuildNotificationsArgs {
	const defaultModel = makeUserTenantsModel([
		{
			_id: new Types.ObjectId(),
			display: { name: "Alice", email: "alice@example.com" },
			role: "owner",
		},
	]);
	return {
		recipients: makeRecipientsConfig(),
		notification: {
			title: "New email",
			message: "From {from.email}: {subject}",
			type: "info",
			priority: "normal",
			linkTo: { category: "incomingEmails", itemId: "_id" },
		},
		itemValues: {
			_id: new Types.ObjectId(),
			tenantId: TENANT_ID,
			from: { email: "sender@example.com" },
			subject: "Hello",
		},
		models: { userTenants: defaultModel },
		...overrides,
	};
}

// -----------------------------------------------------------------------------
// Tests
// -----------------------------------------------------------------------------

describe("buildNotifications", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("happy path: roles recipients → returns NotificationRecord[] with correct shape", async () => {
		const alice = new Types.ObjectId();
		const bob = new Types.ObjectId();
		const model = makeUserTenantsModel([
			{ _id: alice, display: { name: "Alice", email: "a@x.com" } },
			{ _id: bob, display: { name: "Bob", email: "b@x.com" } },
		]);

		const result = await buildNotifications(
			makeArgs({ models: { userTenants: model } })
		);

		expect(result).toHaveLength(2);
		expect(result[0]).toMatchObject<Partial<NotificationRecord>>({
			recipientId: alice,
			recipientDisplay: { name: "Alice", email: "a@x.com" },
			senderId: null,
			senderDisplay: null,
			type: "info",
			priority: "normal",
			read: false,
		});
		expect(result[0]!.relatedItem.category).toBe("incomingEmails");
		expect(result[0]!.tenantId).toBe(TENANT_ID);
		expect(result[0]!.createdAt).toBeInstanceOf(Date);
	});

	it("string interpolation: replaces {from.email} and {subject}", async () => {
		const result = await buildNotifications(makeArgs());
		expect(result[0]!.message).toBe("From sender@example.com: Hello");
	});

	it("missing interpolation values resolve to empty string (not literal {foo})", async () => {
		const args = makeArgs();
		args.itemValues.subject = undefined; // unset subject
		const result = await buildNotifications(args);
		expect(result[0]!.message).toBe("From sender@example.com: ");
	});

	it("caller-provided fallback in itemValues flows through interpolation", async () => {
		// This is how Phase 4 will handle missing subjects: pre-populate
		// `itemValues.subject = email.subject || "(no subject)"`.
		const args = makeArgs();
		args.itemValues.subject = "(no subject)";
		const result = await buildNotifications(args);
		expect(result[0]!.message).toBe("From sender@example.com: (no subject)");
	});

	it("active filter + ObjectId cast: passes status=active and casts string tenantId", async () => {
		const model = makeUserTenantsModel([
			{
				_id: new Types.ObjectId(),
				display: { name: "X", email: "x@x.com" },
			},
		]);
		const args = makeArgs({ models: { userTenants: model } });
		// Pass tenantId as a string to exercise the ObjectId cast
		args.itemValues.tenantId = TENANT_ID.toString();

		await buildNotifications(args);

		expect(model.find).toHaveBeenCalledTimes(1);
		const filter = model.find.mock.calls[0]![0];
		expect(filter.status).toBe("active");
		expect(filter.role).toEqual({ $in: ["owner", "admin"] });
		// tenantId should be an ObjectId, not a string
		expect(filter.tenantId).toBeInstanceOf(Types.ObjectId);
		expect(String(filter.tenantId)).toBe(TENANT_ID.toString());
	});

	it("empty recipients: returns empty array without crashing", async () => {
		const model = makeUserTenantsModel([]);
		const result = await buildNotifications(
			makeArgs({ models: { userTenants: model } })
		);
		expect(result).toEqual([]);
	});

	it("no sender provided: senderId and senderDisplay set explicitly to null", async () => {
		const result = await buildNotifications(makeArgs());
		expect(result[0]!.senderId).toBeNull();
		expect(result[0]!.senderDisplay).toBeNull();
		// Explicit presence check — not `undefined`
		expect("senderId" in result[0]!).toBe(true);
		expect("senderDisplay" in result[0]!).toBe(true);
	});

	it("sender provided: senderId and senderDisplay flow through", async () => {
		const senderId = new Types.ObjectId();
		const result = await buildNotifications(
			makeArgs({
				sender: {
					id: senderId,
					display: { name: "Carol", email: "c@x.com" },
				},
			})
		);
		expect(result[0]!.senderId).toBe(senderId);
		expect(result[0]!.senderDisplay).toEqual({
			name: "Carol",
			email: "c@x.com",
		});
	});

	it("specificUsers recipient type: resolves IDs from itemValues fields", async () => {
		const targetId = new Types.ObjectId();
		const model = makeUserTenantsModel([
			{
				_id: targetId,
				display: { name: "Target", email: "t@x.com" },
			},
		]);
		const args = makeArgs({
			recipients: { type: "specificUsers", fields: ["assignedTo"] },
			models: { userTenants: model },
		});
		args.itemValues.assignedTo = targetId;

		const result = await buildNotifications(args);
		expect(result).toHaveLength(1);
		expect(result[0]!.recipientId).toBe(targetId);
		// specificUsers ids are confirmed with a tenant-scoped lookup
		expect(model.find).toHaveBeenCalledWith({
			_id: { $in: [targetId] },
			tenantId: TENANT_ID,
			status: "active",
		});
	});

	it("specificUsers: comment mentions notify only memberships of the item's tenant", async () => {
		const ana = new Types.ObjectId();
		const foreign = new Types.ObjectId();
		// The tenant-scoped find returns only Ana: `foreign` belongs to another tenant.
		const model = makeUserTenantsModel([{ _id: ana, display: { name: "Ana", email: "ana@x.com" } }]);
		const args = makeArgs({
			recipients: { type: "specificUsers", fields: ["mentions.*.subjectId"] },
			models: { userTenants: model },
		});
		args.itemValues.tenantId = String(TENANT_ID);
		args.itemValues.mentions = [
			{ subjectId: String(ana), display: { name: "Ana" } },
			{ subjectId: String(foreign), display: { name: "Eve" } },
			{ subjectId: "not-an-id", display: { name: "Bad" } },
		];

		const result = await buildNotifications(args);
		expect(result.map((n) => String(n.recipientId))).toEqual([String(ana)]);
		const filter = model.find.mock.calls[0]![0];
		expect(filter.tenantId).toEqual(TENANT_ID);
		expect(filter._id.$in.map(String)).toEqual([String(ana), String(foreign)]);
	});

	it("specificUsers: an inactive member is not a recipient", async () => {
		const active = new Types.ObjectId();
		const invited = new Types.ObjectId();
		const members = [
			{ _id: active, status: "active", display: { name: "A", email: "a@x.com" } },
			{ _id: invited, status: "invited", display: { name: "I", email: "i@x.com" } },
		];
		const model = makeUserTenantsModel(members);
		// Apply the status filter like Mongo would.
		model.find.mockImplementation((filter: { status?: string }) =>
			Promise.resolve(members.filter((m) => m.status === filter.status))
		);
		const args = makeArgs({
			recipients: { type: "specificUsers", fields: ["mentions.*.subjectId"] },
			models: { userTenants: model },
		});
		args.itemValues.mentions = [{ subjectId: String(active) }, { subjectId: String(invited) }];

		const result = await buildNotifications(args);
		expect(result.map((n) => n.recipientId)).toEqual([active]);
	});

	it("specificUsers: no tenantId means no recipients and no lookup", async () => {
		const target = new Types.ObjectId();
		const model = makeUserTenantsModel([{ _id: target, display: { name: "T", email: "t@x.com" } }]);
		const args = makeArgs({
			recipients: { type: "specificUsers", fields: ["assignedTo"] },
			models: { userTenants: model },
		});
		args.itemValues.assignedTo = target;
		args.itemValues.tenantId = undefined;
		vi.spyOn(console, "warn").mockImplementation(() => {});

		expect(await buildNotifications(args)).toEqual([]);
		expect(model.find).not.toHaveBeenCalled();
	});

	it("deduplicationKey: included on every built notification when provided", async () => {
		const alice = new Types.ObjectId();
		const bob = new Types.ObjectId();
		const model = makeUserTenantsModel([
			{ _id: alice, display: { name: "A", email: "a@x.com" } },
			{ _id: bob, display: { name: "B", email: "b@x.com" } },
		]);

		const result = await buildNotifications(
			makeArgs({
				models: { userTenants: model },
				deduplicationKey: "aiDraft:ready:draft123",
			})
		);

		expect(result).toHaveLength(2);
		expect(result[0]!.deduplicationKey).toBe("aiDraft:ready:draft123");
		expect(result[1]!.deduplicationKey).toBe("aiDraft:ready:draft123");
	});

	it("deduplicationKey omitted: field is not set on records", async () => {
		const result = await buildNotifications(makeArgs());
		expect(result[0]!.deduplicationKey).toBeUndefined();
	});

	it("getUserDisplay is called in parallel (all findById calls kicked off before any resolve)", async () => {
		// Track the order: each findById resolves via a controlled deferred.
		// If calls are sequential, the second findById is NOT invoked until
		// the first resolves. If parallel, both are invoked before either
		// resolves.
		const alice = new Types.ObjectId();
		const bob = new Types.ObjectId();

		let resolveAlice!: () => void;
		let resolveBob!: () => void;
		const alicePromise = new Promise<UserDisplayDoc>((r) => {
			resolveAlice = () =>
				r({ display: { name: "Alice", email: "a@x.com" } });
		});
		const bobPromise = new Promise<UserDisplayDoc>((r) => {
			resolveBob = () =>
				r({ display: { name: "Bob", email: "b@x.com" } });
		});

		let aliceCallTime = 0;
		let bobCallTime = 0;
		let counter = 0;

		const model = {
			find: vi.fn().mockResolvedValue([{ _id: alice }, { _id: bob }]),
			findById: vi.fn((id: unknown) => ({
				select: () => {
					counter++;
					if (String(id) === String(alice)) {
						aliceCallTime = counter;
						return alicePromise;
					}
					bobCallTime = counter;
					return bobPromise;
				},
			})),
		};

		const buildPromise = buildNotifications(
			makeArgs({ models: { userTenants: model } })
		);

		// Yield microtasks so the parallel Promise.all kicks off both findById
		await Promise.resolve();
		await Promise.resolve();

		// Both calls should have been invoked before either has resolved
		expect(aliceCallTime).toBeGreaterThan(0);
		expect(bobCallTime).toBeGreaterThan(0);

		resolveAlice();
		resolveBob();
		await buildPromise;
	});

	it("linkTo.itemId resolves via getByPath from itemValues", async () => {
		const emailId = new Types.ObjectId();
		const args = makeArgs({
			notification: {
				title: "t",
				message: "m",
				linkTo: {
					category: "incomingEmails",
					itemId: "incomingEmailId",
				},
			},
		});
		args.itemValues.incomingEmailId = emailId;

		const result = await buildNotifications(args);
		expect(result[0]!.relatedItem.itemId).toBe(emailId);
		expect(result[0]!.relatedItem.category).toBe("incomingEmails");
	});
});
