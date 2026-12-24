import type { Page } from "@playwright/test";
import { expectRefused, expectRefusedLikeCrash, makeContact, type Answer, type Item, type Person, type Workspace } from "../../support/people";
import { expect, test } from "../../support/test";

const contact = makeContact("Secret Customer");

/** Everything the app sends to this page from now on, whether it is shown or not. */
async function listenTo(page: Page): Promise<() => Promise<string>> {
    const texts: Promise<string>[] = [];
    await page.route("**/api/**", async (route) => {
        // Read before the page gets it: a page that is left loses the answers it did not read yet.
        const answer = route.fetch();
        texts.push(answer.then((response) => response.text()));
        // The page that asked may be gone by now.
        await route.fulfill({ response: await answer }).catch(() => {});
    });
    return async () => (await Promise.all(texts)).join("\n");
}

/** Every way to ask for contacts by the workspace's id. */
const readContacts = (person: Person, { id }: Workspace): Record<string, () => Promise<Answer>> => ({
    getData: () => person.get("/api/getData", { category: "contacts", activeTenantId: id }),
    getBulkData: () => person.post("/api/getBulkData", { activeTenantId: id, requests: [{ category: "contacts" }] }),
    getAssignedItems: () => person.get("/api/getAssignedItems", { category: "contacts", activeTenantId: id }),
});

const renameContact = (person: Person, workspace: Workspace, { _id }: Item, displayName: string): Record<string, () => Promise<Answer>> => ({
    update: () => person.update("contacts", workspace, _id, { displayName }),
    bulkUpdate: () => person.post("/api/bulkUpdate", { category: "contacts", activeTenant: { _id: workspace.id }, ids: [_id], data: { displayName } }),
});

test("the owner of one workspace cannot open another's by its address", async ({ newPerson, expectPageError }) => {
    const [ann, bob] = [await newPerson(), await newPerson()];
    const [annas, bobs] = [await ann.createWorkspace(), await bob.createWorkspace()];
    const { _id } = await ann.create("contacts", annas, contact);
    const { page } = bob;
    const readAnswers = await listenTo(page);

    expectPageError(/status of (401|403|404)/);
    for (const address of ["", "/contacts", `/contacts/${_id}`]) {
        await bob.open(annas, address);
        await expect(page, "Bob is sent to his own workspace").toHaveURL(new RegExp(`/dashboard/${bobs.slug}$`));
        await expect(page.getByText(annas.name)).toHaveCount(0);
    }
    // Her customer, inside his own workspace.
    const asked = page.waitForResponse((response) => response.url().includes("category=contacts"));
    await bob.open(bobs, `/contacts/${_id}`);
    expect(await (await asked).json()).toMatchObject({ result: { value: [] } });
    await expect(page.getByText(contact.displayName)).toHaveCount(0);

    const answers = await readAnswers();
    expect(answers, "the app answered this page").toContain(bobs.id);
    expect(answers).not.toContain(contact.displayName);
    expect(answers).not.toContain(annas.name);
});

test("the owner of one workspace cannot read, change or delete another's data without the screens", async ({ newPerson }) => {
    const [ann, bob] = [await newPerson(), await newPerson()];
    const [annas, bobs] = [await ann.createWorkspace(), await bob.createWorkspace()];
    const secret = await ann.create("contacts", annas, contact);

    for (const [route, ask] of Object.entries(readContacts(bob, annas))) expectRefusedLikeCrash(await ask(), `reading her contacts with ${route}`);
    expectRefusedLikeCrash(await bob.get("/api/getFilteredConfigs", { tenantSlug: annas.slug }), "opening her workspace");
    expectRefusedLikeCrash(await bob.post("/api/create", { category: "contacts", activeTenant: { _id: annas.id }, data: contact }), "adding a contact to her workspace");
    for (const workspace of [annas, bobs]) {
        for (const [route, ask] of Object.entries(renameContact(bob, workspace, secret, "Changed"))) expectRefusedLikeCrash(await ask(), `changing her contact with ${route}`);
        expectRefusedLikeCrash(await bob.remove("contacts", workspace, secret._id), "deleting her contact");
    }
    const byFilter = { activeTenantId: bobs.id, requests: [{ category: "contacts", filters: JSON.stringify({ _id: secret._id }) }] };
    expect((await bob.post("/api/getBulkData", byFilter)).body).toMatchObject({ result: { results: { contacts: { value: [] } } } });
    expect(await bob.list("contacts", bobs)).toEqual([]);
    expect(await ann.list("contacts", annas)).toEqual([expect.objectContaining({ _id: secret._id, displayName: contact.displayName })]);

    // The same requests work for Ann, so they were refused because of who asked.
    for (const [route, ask] of Object.entries({ ...readContacts(ann, annas), ...renameContact(ann, annas, secret, "By Ann") })) {
        expect(await ask(), `Ann with ${route}`).toMatchObject({ status: 200, body: { err: false } });
    }
    expect((await ann.remove("contacts", annas, secret._id)).body.err).toBeFalsy();
});

test("a visitor who is not signed in sees no workspace", async ({ newPerson, newVisitor }) => {
    const ann = await newPerson();
    const workspace = await ann.createWorkspace();
    const visitor = await newVisitor();
    await visitor.open(workspace);
    await expect(visitor.page).toHaveURL(/\/login/);
    expectRefused(await visitor.get("/api/getData", { category: "contacts", activeTenantId: workspace.id }), "reading contacts");
});
