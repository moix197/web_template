import { SYSTEM_OWNER } from "../setup/app";
import { secretOf } from "../standins/paypal/api";
import { hasPayments } from "../support/appSettings";
import type { Person, Workspace } from "../support/people";
import { SESSION_FILE, savePlatform, type PlatformPlan } from "../support/platform";
import { expect, test } from "../support/test";

const CLIENT_ID = "platform-client";

async function connectPayPal(owner: Person, workspace: Workspace): Promise<string> {
    const { _id } = await owner.create("merchantAccounts", workspace, { provider: "paypal", supportedCurrencies: ["USD"], defaultCurrency: "USD" });
    const credentials = { pp_client_id: CLIENT_ID, pp_client_secret: secretOf(CLIENT_ID), pp_merchant_id: "MERCHANT" };
    const saved = await owner.update("merchantAccounts", workspace, _id, { credentials });
    expect(saved.body.err, String(saved.body.message)).toBeFalsy();
    const connected = await owner.get("/api/payments/merchant-accounts/connect", { id: _id });
    expect(connected.body, "connecting the PayPal account").toMatchObject({ err: false });
    return _id;
}

async function offerPlan(owner: Person, workspace: Workspace, name: string, price: number): Promise<PlatformPlan> {
    const { _id } = await owner.create("plans", workspace, { name, code: name, price, tax: 0, discount: 0, currency: "USD", interval: "month" });
    return { id: _id, name, price };
}

test("the owner of the platform connects PayPal and offers two plans", async ({ newPerson }) => {
    test.skip(!hasPayments, "This app switched billing or payments off");
    const owner = await newPerson({ email: SYSTEM_OWNER });
    const system = (await owner.list("tenants")).find(({ slug }) => slug === "system");
    if (!system) throw new Error("The owner of the platform does not see its workspace");
    const workspace = { id: system._id, slug: String(system.slug), name: String(system.name) };

    const merchantAccountId = await connectPayPal(owner, workspace);
    const basic = await offerPlan(owner, workspace, "Basic", 10);
    const pro = await offerPlan(owner, workspace, "Pro", 20);
    await owner.context.storageState({ path: SESSION_FILE });
    savePlatform({ workspace, merchantAccountId, basic, pro, session: SESSION_FILE });
});
