// The example product (`packages/product/services`): orders, their visits and the plans sold on them.
// An app that replaced it skips these; its own tests go in `tests/product`.
import type { Locator } from "@playwright/test";
import { expectRefused, unique, type Item, type Person, type Workspace } from "../../support/people";
import { choose, rowOf } from "../../support/screens";
import { expect, test } from "../../support/test";

const EXAMPLE = "services";

test.beforeEach(async ({ newPerson }) => {
    const industries = await (await newPerson()).listIndustries();
    test.skip(!industries.includes(EXAMPLE), "This app replaced the example product");
});

const customer = (displayName: string) => ({ displayName, email: "grace@example.com", kind: "person", defaultCurrency: "USD", roles: ["customer"] });

/** An order's visits belong to it by `scopeId`. */
const addVisit = (owner: Person, workspace: Workspace, order: Item, title: string) => owner.create("visits", workspace, { title, scopeId: order._id, status: "pending" });

/** Opens the form a section of the order's page adds with. */
async function openForm({ page }: Person, button: string): Promise<Locator> {
    await page.getByRole("button", { name: button, exact: true }).click();
    const form = page.getByRole("dialog");
    await expect(form).toBeVisible();
    return form;
}

/** Adds what the form says and closes it: it stays open for the next one. */
async function submit({ page }: Person, form: Locator, added: string): Promise<void> {
    await form.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.locator("main").getByText(added).first()).toBeVisible();
    await form.getByRole("button", { name: "Close" }).click();
    await expect(form).toHaveCount(0);
}

test("from a new contact to an order, a visit and a sold plan", async ({ newPerson }) => {
    const owner = await newPerson();
    const workspace = await owner.createWorkspace(EXAMPLE);
    const { page } = owner;
    const [name, title, planName] = [unique("Grace"), unique("Repair"), unique("Yearly")];
    await owner.create("plans", workspace, {
        name: planName, code: planName, price: 100, tax: 10, discount: 0, totalPrice: 110, currency: "USD", interval: "once",
        includedVisits: [{ title: "Check-up", times: 2 }],
    });

    await owner.open(workspace, "/contacts/new");
    await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    await page.getByRole("textbox", { name: "Email", exact: true }).fill("grace@example.com");
    await choose(page, "Roles", "customer");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page).toHaveURL(/\/contacts\/(?!new)/);

    await owner.open(workspace, "/orders/new");
    await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
    await choose(page, "Customer", name);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page).toHaveURL(/\/orders\/\d+$/);

    const visitForm = await openForm(owner, "Add Visit");
    await visitForm.getByRole("textbox", { name: "Title", exact: true }).fill("First look");
    await submit(owner, visitForm, "First look");
    await expect(rowOf(page, "First look")).toContainText(/pending/i);

    const planForm = await openForm(owner, "Add Plan");
    await choose(planForm, "Select Plan", planName);
    await submit(owner, planForm, planName);
    await expect(rowOf(page, planName)).toContainText("110");

    // The plan brought its two visits along, and the list of orders names the customer.
    await page.reload();
    await expect(page.getByText("Check-up")).toHaveCount(2);
    await owner.open(workspace, "/orders");
    await expect(rowOf(page, title)).toContainText(name);
    expect(await owner.list("visits", workspace)).toHaveLength(3);
});

test("a visit is done: the change stays", async ({ newPerson }) => {
    const owner = await newPerson();
    const workspace = await owner.createWorkspace(EXAMPLE);
    const order = await owner.create("orders", workspace, { title: unique("Repair"), status: "active" });
    await addVisit(owner, workspace, order, "First look");
    const { page } = owner;

    await owner.open(workspace, `/orders/${order._id}`);
    await rowOf(page, "First look").getByRole("button", { name: "Edit" }).click();
    const form = page.getByRole("dialog");
    await form.getByRole("combobox", { name: "Status" }).click();
    await page.getByRole("option", { name: "Completed" }).click();
    await expect.poll(async () => (await owner.list("visits", workspace))[0]?.status).toBe("completed");
    await form.getByRole("button", { name: "Close" }).click();
    await expect(rowOf(page, "First look")).toContainText(/completed/i);
});

test("a member works on orders, a viewer only reads them, an assistant only reports on visits", async ({ newPerson }) => {
    const [owner, member, viewer, assistant] = [await newPerson(), await newPerson(), await newPerson(), await newPerson()];
    const workspace = await owner.createWorkspace(EXAMPLE);
    const contact = await owner.create("contacts", workspace, customer("Grace"));
    const order = await owner.create("orders", workspace, { title: "Repair", customer: contact._id, status: "active" });
    const visit = await addVisit(owner, workspace, order, "First look");
    await owner.addMember(member, workspace, "member");
    await owner.addMember(viewer, workspace, "viewer");
    await owner.addMember(assistant, workspace, "assistant");
    const newOrder = { category: "orders", activeTenant: { _id: workspace.id }, data: { title: "Another", status: "active" } };

    const own = await member.create("orders", workspace, { title: "By the member", status: "active" });
    expect((await member.update("orders", workspace, order._id, { status: "on_hold" })).body.err).toBeFalsy();
    expectRefused(await member.remove("orders", workspace, own._id), "a member deleting an order");

    expect(await viewer.list("orders", workspace)).toHaveLength(2);
    expectRefused(await viewer.post("/api/create", newOrder), "a viewer adding an order");
    expectRefused(await viewer.update("orders", workspace, order._id, { title: "Changed" }), "a viewer changing an order");
    await viewer.open(workspace, "/orders");
    await expect(rowOf(viewer.page, "Repair")).toBeVisible();
    await expect(viewer.page.getByRole("link", { name: /^(Create new|New) Order/i })).toHaveCount(0);

    expectRefused(await assistant.get("/api/getData", { category: "orders", activeTenantId: workspace.id }), "an assistant reading orders");
    expectRefused(await assistant.remove("visits", workspace, visit._id), "an assistant deleting a visit");
    await assistant.update("visits", workspace, visit._id, { status: "completed", title: "Changed" });
    expect(await owner.list("visits", workspace)).toEqual([expect.objectContaining({ status: "completed", title: "First look" })]);
    await assistant.open(workspace);
    await expect(assistant.page.getByRole("link", { name: "Visits", exact: true })).toBeVisible();
    await expect(assistant.page.getByRole("link", { name: "Orders", exact: true })).toHaveCount(0);
});
