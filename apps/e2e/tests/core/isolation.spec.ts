import { uiStrings } from "@moix197/i18n";
import { expectRefused } from "../../support/people";
import { expect, test } from "../../support/test";

const contact = { displayName: "Secret Customer", email: "customer@example.com", kind: "person", defaultCurrency: "USD", roles: ["customer"] };

test("the owner of one workspace cannot open, change or delete another's data by its address", async ({ newPerson, expectPageError }) => {
    const [ann, bob] = [await newPerson(), await newPerson()];
    const [annas, bobs] = [await ann.createWorkspace(), await bob.createWorkspace()];
    const secret = await ann.create("contacts", annas, contact);

    // On the screens: Ann's workspace, her customer in it, and her customer inside Bob's own workspace.
    expectPageError(/status of (401|403|404)/);
    for (const address of [`/${annas.slug}`, `/${annas.slug}/contacts`, `/${annas.slug}/contacts/${secret._id}`, `/${bobs.slug}/contacts/${secret._id}`]) {
        await bob.page.goto(`/dashboard${address}`);
        await expect(bob.page.getByRole("button", { name: `${uiStrings.nav.workspace.en} ${bobs.name}` })).toBeVisible();
        await expect(bob.page.getByRole("link", { name: uiStrings.nav.home.en })).toBeVisible();
        await expect(bob.page.getByText(contact.displayName)).toHaveCount(0);
        await expect(bob.page.getByText(annas.name)).toHaveCount(0);
    }

    // Without the screens: every way to read or write, naming her workspace or his own.
    expectRefused(await bob.get("/api/getData", { category: "contacts", activeTenantId: annas.id }), "reading her contacts");
    expectRefused(await bob.get("/api/getFilteredConfigs", { tenantSlug: annas.slug }), "opening her workspace");
    for (const workspace of [annas, bobs]) {
        expectRefused(await bob.update("contacts", workspace, secret._id, { displayName: "Changed" }), "changing her contact");
        expectRefused(await bob.remove("contacts", workspace, secret._id), "deleting her contact");
    }
    expectRefused(await bob.post("/api/create", { category: "contacts", activeTenant: { _id: annas.id }, data: contact }), "adding a contact to her workspace");

    expect(await bob.list("contacts", bobs)).toEqual([]);
    expect(await ann.list("contacts", annas)).toEqual([expect.objectContaining({ _id: secret._id, displayName: contact.displayName })]);
});

test("a visitor who is not signed in sees no workspace", async ({ newPerson, newVisitor }) => {
    const ann = await newPerson();
    const workspace = await ann.createWorkspace();
    const visitor = await newVisitor();
    await visitor.open(workspace);
    await expect(visitor.page).toHaveURL(/\/login/);
    expectRefused(await visitor.get("/api/getData", { category: "contacts", activeTenantId: workspace.id }), "reading contacts");
});
