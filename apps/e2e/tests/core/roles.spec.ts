import { expectRefused, type Person, type Workspace } from "../../support/people";
import { expect, test } from "../../support/test";

const contact = { displayName: "Grace", email: "grace@example.com", kind: "person", defaultCurrency: "USD", roles: ["customer"] };

/** An app can replace the standard roles (`roles: "custom"`). It then tests its own in `tests/product`. */
async function skipWithoutStandardRoles(owner: Person, workspace: Workspace): Promise<void> {
    const roles = await owner.listRoles(workspace);
    test.skip(!["owner", "member", "viewer"].every((role) => roles.includes(role)), `This app has roles of its own: ${roles.join(", ")}`);
}

/** What only the owner may do, whoever asks. */
async function expectNoOwnerRights(person: Person, workspace: Workspace, ownerMembershipId: string): Promise<void> {
    const invite = { activeTenant: { _id: workspace.id }, data: { account: "friend@example.com", role: "viewer" } };
    expectRefused(await person.post("/api/generateWorkspaceInvite", invite), "inviting");
    expectRefused(await person.update("userTenants", workspace, ownerMembershipId, { role: "viewer" }), "changing the owner's role");
    expectRefused(await person.remove("userTenants", workspace, ownerMembershipId), "removing the owner");
    expectRefused(await person.update("tenants", workspace, workspace.id, { language: "es" }), "changing the workspace");
    expectRefused(await person.post("/api/create", { category: "contacts", activeTenant: { _id: workspace.id }, data: contact }), "adding a contact");
    expectRefused(await person.get("/api/getData", { category: "plans", activeTenantId: workspace.id }), "reading the plans");

    await person.open(workspace, "/manage");
    await expect(person.page.getByRole("tab", { name: "General" })).toBeVisible();
    await expect(person.page.getByRole("combobox")).toHaveCount(0);
    for (const tab of ["Invites", "Payment Providers"]) await expect(person.page.getByRole("tab", { name: tab })).toHaveCount(0);
}

test("the owner sees and manages everything", async ({ newPerson }) => {
    const owner = await newPerson();
    const workspace = await owner.createWorkspace();
    await skipWithoutStandardRoles(owner, workspace);
    await owner.open(workspace, "/manage");
    for (const tab of ["General", "Members", "Invites", "Payment Providers"]) await expect(owner.page.getByRole("tab", { name: tab })).toBeVisible();
    const { _id } = await owner.create("contacts", workspace, contact);
    expect((await owner.remove("contacts", workspace, _id)).body.err).toBeFalsy();
    // Not even the owner can leave the workspace without one.
    const [own] = await owner.list("userTenants", workspace);
    expectRefused(await owner.remove("userTenants", workspace, own?._id ?? ""), "removing the last owner");
    expectRefused(await owner.update("userTenants", workspace, own?._id ?? "", { role: "viewer" }), "taking the last owner's role");
});

test("a member reads contacts and members, and manages neither", async ({ newPerson }) => {
    const [owner, member] = [await newPerson(), await newPerson()];
    const workspace = await owner.createWorkspace();
    await skipWithoutStandardRoles(owner, workspace);
    const [ownerMembership] = await owner.list("userTenants", workspace);
    await owner.create("contacts", workspace, contact);
    await owner.addMember(member, workspace, "member");

    expect(await member.list("contacts", workspace)).toHaveLength(1);
    expect(await member.list("userTenants", workspace)).toHaveLength(2);
    await expectNoOwnerRights(member, workspace, ownerMembership?._id ?? "");
});

test("a viewer sees neither contacts nor the other members", async ({ newPerson }) => {
    const [owner, viewer] = [await newPerson(), await newPerson()];
    const workspace = await owner.createWorkspace();
    await skipWithoutStandardRoles(owner, workspace);
    const [ownerMembership] = await owner.list("userTenants", workspace);
    await owner.create("contacts", workspace, contact);
    await owner.addMember(viewer, workspace, "viewer");

    expectRefused(await viewer.get("/api/getData", { category: "contacts", activeTenantId: workspace.id }), "reading contacts");
    expect(await viewer.list("userTenants", workspace)).toEqual([expect.objectContaining({ role: "viewer" })]);
    await expectNoOwnerRights(viewer, workspace, ownerMembership?._id ?? "");
    await expect(viewer.page.getByRole("tab", { name: "Members" })).toHaveCount(0);
});
