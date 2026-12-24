import { uiStrings } from "@moix197/i18n";
import { readLink, waitForMail } from "../../support/mail";
import { hasStandardRoles } from "../../support/appSettings";
import { expectRefused, expectRefusedLikeCrash, unique, type Person, type Workspace } from "../../support/people";
import { confirm, rowOf } from "../../support/screens";
import { expect, test } from "../../support/test";

const { nav } = uiStrings;

/** Roles besides the owner's. Of an app with a set of its own that has fewer than `needed`, there is nothing to test. */
async function listOtherRoles(owner: Person, workspace: Workspace, needed: number): Promise<string[]> {
    const [, ...others] = await owner.listRoles(workspace);
    test.skip(!hasStandardRoles && others.length < needed, "The app's own set has too few roles");
    expect(others.length).toBeGreaterThanOrEqual(needed);
    return others;
}

test("somebody makes a workspace", async ({ newPerson }) => {
    const { page } = await newPerson();
    const name = unique("Garden");
    await page.goto("/dashboard");
    await page.getByRole("button", { name: nav.createWorkspaceConfirm.en }).click();
    await page.getByRole("textbox", { name: "Workspace name" }).fill(name);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("button", { name: `${nav.workspace.en} ${name}` })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/dashboard/${name.toLowerCase().replace(" ", "-")}`));
});

test("the owner invites somebody, changes their role and removes them", async ({ newPerson, expectPageError }) => {
    const [owner, guest] = [await newPerson(), await newPerson()];
    const workspace = await owner.createWorkspace();
    const [firstRole = "", newRole = ""] = await listOtherRoles(owner, workspace, 2);
    const { page } = owner;

    await owner.open(workspace, "/manage");
    await page.getByRole("tab", { name: "Invites" }).click();
    await page.getByRole("button", { name: "Add Invite" }).click();
    const form = page.getByRole("dialog");
    await form.getByRole("textbox", { name: "Invitee Email" }).fill(guest.email);
    await form.getByRole("combobox", { name: "Role" }).click();
    await page.getByRole("option").nth(1).click();
    await form.getByRole("button", { name: "Add", exact: true }).click();

    // The first mail was the sign-in code.
    const mail = await waitForMail(guest.email, 2);
    await guest.page.goto(readLink(mail, "/dashboard/acceptinvite"));
    await guest.page.getByRole("button", { name: nav.acceptInviteConfirm.en }).click();
    await expect(guest.page).toHaveURL(new RegExp(`/dashboard/${workspace.slug}`));
    await expect(guest.page.getByRole("button", { name: `${nav.workspace.en} ${workspace.name}` })).toBeVisible();

    const readRole = async () => (await owner.list("userTenants", workspace)).find(({ display }) => JSON.stringify(display).includes(guest.email))?.role;
    expect(await readRole()).toBe(firstRole);

    await owner.open(workspace, "/manage");
    await page.getByRole("tab", { name: "Members" }).click();
    await rowOf(page, guest.email).getByRole("button", { name: "Edit" }).click();
    await page.getByRole("dialog").getByRole("combobox", { name: "Role" }).click();
    await page.getByRole("option").nth(2).click();
    await expect.poll(readRole).toBe(newRole);
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

    await rowOf(page, guest.email).getByRole("button", { name: "Delete" }).click();
    await confirm(page);
    await expect(page.getByText(guest.email)).toHaveCount(0);
    expectRefusedLikeCrash(await guest.get("/api/getFilteredConfigs", { tenantSlug: workspace.slug }), "opening the workspace after the removal");
    // Their open page asks the server again and is told no.
    expectPageError(/status of (401|403)/);
    await guest.open(workspace);
    await expect(guest.page.getByText(nav.noWorkspaceWelcome.en)).toBeVisible();
});

test("an invitation works only for the invited address, and once", async ({ newPerson }) => {
    const [owner, guest, stranger] = [await newPerson(), await newPerson(), await newPerson()];
    const workspace = await owner.createWorkspace();
    const [role = ""] = await listOtherRoles(owner, workspace, 1);
    const invited = await owner.post("/api/generateWorkspaceInvite", { activeTenant: { _id: workspace.id }, data: { account: guest.email, role } });
    expect(invited.body.err, String(invited.body.message)).toBeFalsy();
    const { searchParams } = new URL(readLink(await waitForMail(guest.email, 2), "/dashboard/acceptinvite"));
    const invitation = { token: searchParams.get("token"), tenantId: searchParams.get("tenantId") };

    expectRefused(await stranger.post("/api/acceptinvite", invitation), "accepting somebody else's invitation");
    expect((await guest.post("/api/acceptinvite", invitation)).body.err).toBeFalsy();
    expectRefused(await guest.post("/api/acceptinvite", invitation), "accepting twice");
    expect(await owner.list("userTenants", workspace)).toHaveLength(2);
});
