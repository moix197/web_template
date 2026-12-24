import { hasPayments, hasStandardRoles } from "../../support/appSettings";
import { expectRefused, expectRefusedLikeCrash, makeContact, type Person, type Workspace } from "../../support/people";
import { expect, test } from "../../support/test";

test.skip(!hasStandardRoles, "This app has roles of its own; it tests them in tests/product");

const contact = makeContact("Grace");
const ownerTabs = ["Invites", ...(hasPayments ? ["Payment Providers"] : [])];

/** What only the owner may do, whoever asks. */
async function expectNoOwnerRights(person: Person, workspace: Workspace, ownerMembershipId: string, colleagueId: string): Promise<void> {
    const invite = { activeTenant: { _id: workspace.id }, data: { account: "friend@example.com", role: "viewer" } };
    expectRefused(await person.post("/api/generateWorkspaceInvite", invite), "inviting");
    expectRefused(await person.update("userTenants", workspace, ownerMembershipId, { role: "viewer" }), "changing the owner's role");
    expectRefused(await person.remove("userTenants", workspace, ownerMembershipId), "removing the owner");
    // Nobody protects a colleague but the missing right: not the last owner, not a higher rank.
    expectRefused(await person.update("userTenants", workspace, colleagueId, { role: "member" }), "changing a colleague's role");
    expectRefused(await person.remove("userTenants", workspace, colleagueId), "removing a colleague");
    expectRefused(await person.update("tenants", workspace, workspace.id, { language: "es" }), "changing the workspace");
    expectRefused(await person.post("/api/create", { category: "contacts", activeTenant: { _id: workspace.id }, data: contact }), "adding a contact");
    if (hasPayments) expectRefused(await person.get("/api/getData", { category: "plans", activeTenantId: workspace.id }), "reading the plans");

    await person.open(workspace, "/manage");
    await expect(person.page.getByRole("tab", { name: "General" })).toBeVisible();
    await expect(person.page.getByRole("combobox")).toHaveCount(0);
    for (const tab of ownerTabs) await expect(person.page.getByRole("tab", { name: tab })).toHaveCount(0);
}

test("the owner sees and manages everything", async ({ newPerson }) => {
    const owner = await newPerson();
    const workspace = await owner.createWorkspace();
    await owner.open(workspace, "/manage");
    for (const tab of ["General", "Members", ...ownerTabs]) await expect(owner.page.getByRole("tab", { name: tab })).toBeVisible();
    const { _id } = await owner.create("contacts", workspace, contact);
    expect((await owner.remove("contacts", workspace, _id)).body.err).toBeFalsy();
    // Not even the owner can leave the workspace without one.
    const [own] = await owner.list("userTenants", workspace);
    expectRefusedLikeCrash(await owner.remove("userTenants", workspace, own?._id ?? ""), "removing the last owner");
    expectRefusedLikeCrash(await owner.update("userTenants", workspace, own?._id ?? "", { role: "viewer" }), "taking the last owner's role");
    expect(await owner.list("userTenants", workspace)).toEqual([own]);
});

test("a member reads contacts and members, and manages neither", async ({ newPerson }) => {
    const [owner, member, colleague] = [await newPerson(), await newPerson(), await newPerson()];
    const workspace = await owner.createWorkspace();
    const [ownerMembership] = await owner.list("userTenants", workspace);
    await owner.create("contacts", workspace, contact);
    await owner.addMember(member, workspace, "member");
    const colleagueId = await owner.addMember(colleague, workspace, "viewer");
    const before = await owner.list("userTenants", workspace);

    expect(await member.list("contacts", workspace)).toHaveLength(1);
    expect(await member.list("userTenants", workspace)).toHaveLength(3);
    await expectNoOwnerRights(member, workspace, ownerMembership?._id ?? "", colleagueId);
    expect(await owner.list("userTenants", workspace)).toEqual(before);
});

test("a viewer sees neither contacts nor the other members", async ({ newPerson }) => {
    const [owner, viewer, colleague] = [await newPerson(), await newPerson(), await newPerson()];
    const workspace = await owner.createWorkspace();
    const [ownerMembership] = await owner.list("userTenants", workspace);
    await owner.create("contacts", workspace, contact);
    await owner.addMember(viewer, workspace, "viewer");
    const colleagueId = await owner.addMember(colleague, workspace, "viewer");
    const before = await owner.list("userTenants", workspace);

    expectRefused(await viewer.get("/api/getData", { category: "contacts", activeTenantId: workspace.id }), "reading contacts");
    expect(await viewer.list("userTenants", workspace)).toEqual([expect.objectContaining({ role: "viewer" })]);
    await expectNoOwnerRights(viewer, workspace, ownerMembership?._id ?? "", colleagueId);
    expect(await owner.list("userTenants", workspace)).toEqual(before);
    await expect(viewer.page.getByRole("tab", { name: "Members" })).toHaveCount(0);
});
