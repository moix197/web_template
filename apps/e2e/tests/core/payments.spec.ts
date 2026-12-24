import { isRecord } from "../../setup/isRecord";
import { secretOf } from "../../standins/paypal/api";
import { connectAccountByHand } from "../../support/connectAccountByHand";
import { readSetting } from "../../support/settings";
import { unique, type Item, type Person, type Workspace } from "../../support/people";
import { readPlatform, type PlatformPlan } from "../../support/platform";
import { confirm } from "../../support/screens";
import { expect, test } from "../../support/test";

const CURRENT = "Current Plan";

/** What the stand-in for PayPal remembers. */
async function askPayPal(path: string): Promise<unknown> {
    return (await fetch(`${readSetting("E2E_PAYPAL_URL")}${path}`)).json();
}

interface Message {
    id: string;
    type: string;
    answers: number[];
}

/** The messages PayPal sent about an order or subscription that the app took. */
async function listTakenMessages(about: string): Promise<Message[]> {
    const messages = (await askPayPal(`/tests/messages?about=${about}`)) as Message[];
    return messages.filter(({ answers }) => answers.at(-1) === 200);
}

/** An app can switch billing off for an industry; its workspaces then have no plan. */
async function openPlans(owner: Person, workspace: Workspace): Promise<void> {
    await owner.open(workspace, "/manage");
    await expect(owner.page.getByRole("tab", { name: "General" })).toBeVisible();
    const tab = owner.page.getByRole("tab", { name: "Subscriptions" });
    test.skip((await tab.count()) === 0, "The workspaces of this app have no plans");
    await tab.click();
    await expect(owner.page.getByRole("button", { name: CURRENT })).toBeVisible();
}

/** The part of the plan picker with this plan's name, price and button. */
const cardOf = (person: Person, plan: PlatformPlan) =>
    person.page.locator("main div").filter({ has: person.page.getByRole("heading", { name: plan.name, exact: true }) }).filter({ has: person.page.getByRole("button") }).last();

/** The plans a workspace has or had. The platform keeps them, so the app shows them only as part of the workspace. */
async function listPlans(person: Person, { id }: Workspace, status: string): Promise<Item[]> {
    const parent = { parentCategory: "tenants", parentItemId: id, filters: JSON.stringify({ parent_id: id }) };
    return (await person.list("subscriptions", { id }, parent)).filter((row) => row.status === status);
}

/** Buys a plan the way a customer does: the button, PayPal's window, its messages. Returns PayPal's id. */
async function subscribe(owner: Person, workspace: Workspace, plan: PlatformPlan): Promise<string> {
    await openPlans(owner, workspace);
    await cardOf(owner, plan).getByRole("button").click();
    const window = owner.page.waitForEvent("popup");
    await owner.page.getByRole("dialog").getByRole("button", { name: "PayPal", exact: true }).click();
    const paypal = await window;
    await expect(paypal.getByText(`USD ${plan.price}.00`)).toBeVisible();
    const id = new URL(paypal.url()).searchParams.get("ba_token") ?? "";
    await paypal.getByRole("button", { name: "Agree and pay" }).click();
    await expect.poll(async () => (await listTakenMessages(id)).length, "messages the app took").toBe(2);
    return id;
}

test("subscribing to a plan with PayPal", async ({ newPerson }) => {
    const { pro } = readPlatform();
    const owner = await newPerson();
    const workspace = await owner.createWorkspace();
    const id = await subscribe(owner, workspace, pro);

    expect(await listPlans(owner, workspace, "active")).toEqual([expect.objectContaining({ price: pro.price })]);
    await openPlans(owner, workspace);
    await expect(cardOf(owner, pro).getByRole("button")).toHaveText(CURRENT);
    expect(await askPayPal(`/tests/subscription?id=${id}`)).toMatchObject({ status: "ACTIVE" });
});

test("scheduling a cheaper plan and taking it back", async ({ newPerson }) => {
    const { basic, pro } = readPlatform();
    const owner = await newPerson();
    const workspace = await owner.createWorkspace();
    const id = await subscribe(owner, workspace, pro);
    const { page } = owner;

    await openPlans(owner, workspace);
    await cardOf(owner, basic).getByRole("button", { name: "Downgrade" }).click();
    await confirm(page, "Confirm Downgrade");
    await expect(page.getByText("Scheduled Subscription Change")).toBeVisible();
    expect(await listPlans(owner, workspace, "scheduled")).toEqual([expect.objectContaining({ price: basic.price })]);
    // The paid month stays: the change waits for its end.
    const [paid] = await listPlans(owner, workspace, "active");
    expect(paid).toMatchObject({ price: pro.price });
    expect(new Date(String(paid?.cancelAt)).getTime()).toBeGreaterThan(Date.now() + 27 * 24 * 60 * 60 * 1000);

    await cardOf(owner, basic).getByRole("button", { name: "Cancel Scheduled Change" }).click();
    await confirm(page, "Cancel Scheduled Change");
    await expect(page.getByText("Scheduled Subscription Change")).toHaveCount(0);
    expect(await listPlans(owner, workspace, "scheduled")).toEqual([]);
    const [kept] = await listPlans(owner, workspace, "active");
    expect(kept).toMatchObject({ price: pro.price });
    expect(kept?.cancelAt ?? null).toBeNull();
    expect(await askPayPal(`/tests/subscription?id=${id}`)).toMatchObject({ status: "ACTIVE" });
});

test("a payment message PayPal sends twice counts once", async ({ newPerson, newVisitor }) => {
    const { pro, session, workspace: platform } = readPlatform();
    const owner = await newPerson();
    const workspace = await owner.createWorkspace();
    const id = await subscribe(owner, workspace, pro);
    const paid = (await listTakenMessages(id)).find(({ type }) => type === "PAYMENT.SALE.COMPLETED");

    // The platform's bills: this workspace pays them.
    const platformOwner = await newVisitor({ storageState: session });
    const listBills = async () => (await platformOwner.list("invoices", platform)).filter(({ billToEmail }) => billToEmail === owner.email);
    const [before, plans] = [await listBills(), await listPlans(owner, workspace, "active")];
    expect(before).toEqual([expect.objectContaining({ status: "paid" })]);
    expect(plans).toHaveLength(1);

    expect(await askPayPal(`/tests/repeat?id=${paid?.id}`)).toEqual({ status: 200 });
    expect(await listBills()).toEqual(before);
    expect(await listPlans(owner, workspace, "active")).toEqual(plans);
});

test("a message that is not signed by PayPal is refused", async ({ newVisitor }) => {
    const visitor = await newVisitor();
    const answer = await visitor.post("/api/webhooks/paypal", { id: "WH-FALSE", event_type: "PAYMENT.SALE.COMPLETED", resource: { id: "SALE" } });
    expect(answer.status).toBe(401);
});

/** The PayPal account of a workspace, for the payments of its own customers. */
async function addPayPalAccount(owner: Person, workspace: Workspace): Promise<string> {
    const { _id } = await owner.create("merchantAccounts", workspace, { provider: "paypal", supportedCurrencies: ["USD"], defaultCurrency: "USD" });
    const clientId = unique("client").replace(" ", "-");
    const credentials = { pp_client_id: clientId, pp_client_secret: secretOf(clientId), pp_merchant_id: "MERCHANT" };
    const saved = await owner.update("merchantAccounts", workspace, _id, { credentials });
    expect(saved.body.err, String(saved.body.message)).toBeFalsy();
    return _id;
}

test("an owner connects the PayPal account of their workspace", async ({ newPerson }) => {
    test.fail(true, "KNOWN FAILURE: only the owner of the platform can connect an account, and only one of the platform. So no workspace can take a one-time payment.");
    const owner = await newPerson();
    const id = await addPayPalAccount(owner, await owner.createWorkspace());
    expect((await owner.get("/api/payments/merchant-accounts/connect", { id })).body).toMatchObject({ err: false });
});

// No screen of core offers a one-time payment; an app adds its own with `PayPalButton`.
// So this drives the two routes behind that button, and PayPal's page in the browser.
test("a one-time payment that is declined, then paid", async ({ newPerson }) => {
    const seller = await newPerson();
    const workspace = await seller.createWorkspace();
    const merchantAccountId = await addPayPalAccount(seller, workspace);
    // Because of the known failure above. Delete with it.
    await connectAccountByHand(merchantAccountId);
    const name = unique("Pack");
    const plan = await seller.create("plans", workspace, { name, code: name, price: 45, tax: 0, discount: 0, currency: "USD", interval: "once" });
    const activeTenant = { _id: workspace.id };
    const checkout = await seller.post("/api/payments/checkout", { planId: plan._id, merchantAccountId, activeTenant });
    expect(checkout.body.err, String(checkout.body.message)).toBeFalsy();
    const { orderId, approvalUrl } = isRecord(checkout.body.data) ? checkout.body.data : {};

    const pay = async (choice: string) => {
        await seller.page.goto(String(approvalUrl));
        await expect(seller.page.getByText("USD 45.00")).toBeVisible();
        await seller.page.getByRole("button", { name: choice }).click();
        await seller.page.waitForURL(/\/payments\/success/);
        return seller.post("/api/payments/capture", { orderId, activeTenant });
    };

    expect((await pay("Pay with a card that is declined")).body).toMatchObject({ err: true, data: { retry: "same_order" } });
    expect(await seller.list("invoices", workspace)).toEqual([expect.objectContaining({ status: "pending" })]);

    expect((await pay("Agree and pay")).body).toMatchObject({ data: { invoiceStatus: "paid" } });
    const bills = await seller.list("invoices", workspace);
    expect(bills).toEqual([expect.objectContaining({ status: "paid", amountDue: 45 })]);
    // Asked again, the app neither charges nor records a second time.
    await seller.post("/api/payments/capture", { orderId, activeTenant });
    expect(await seller.list("invoices", workspace)).toEqual(bills);
});
