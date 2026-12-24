// What the buyer's browser gets from www.paypal.com: the page to agree to a
// payment and the script behind PayPal's button.
import type { Choice, Order, PayPalRecords, Subscription } from "./records";

const CHOICES: Record<Choice, string> = { pay: "Agree and pay", "declined-card": "Pay with a card that is declined", cancel: "Cancel and return" };

const page = (content: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>PayPal (stand-in)</title></head><body><main>${content}</main></body></html>`;

export function showApprovalPage(id: string, records: PayPalRecords): string | undefined {
    const order = records.orders.get(id);
    const price = order?.amount ?? records.subscriptions.get(id)?.plan.firstPrice;
    if (!price) return undefined;
    const choices: Choice[] = order ? ["pay", "declined-card", "cancel"] : ["pay", "cancel"];
    const buttons = choices.map((choice) => `<button name="choice" value="${choice}">${CHOICES[choice]}</button>`).join(" ");
    return page(`<h1>PayPal (stand-in)</h1><p>${price.currency_code} ${price.value}</p><form method="post" action="/buyer/decide?id=${id}">${buttons}</form>`);
}

/** Records the choice and sends the buyer back: to the button that opened the window, else to the app's page. */
export function decide(record: Order | Subscription, choice: Choice): string {
    if ("amount" in record) {
        if (choice !== "cancel") record.status = "APPROVED";
        record.cardIsDeclined = choice === "declined-card";
    } else if (choice === "pay") record.status = "ACTIVE";

    const target = new URL(choice === "cancel" ? record.pages.cancel_url : record.pages.return_url);
    target.searchParams.set("amount" in record ? "token" : "subscription_id", record.id);
    const message = JSON.stringify({ paypalStandIn: record.id, approved: choice !== "cancel" });
    return page(`<script>if (window.opener) { window.opener.postMessage(${message}, "*"); window.close(); } else location.replace(${JSON.stringify(target)});</script>`);
}

/** `paypal.Buttons(...)`, the part of PayPal's JavaScript SDK the app uses (developer.paypal.com/sdk/js/reference). */
export const SDK_SCRIPT = `
window.paypal = {
    version: "stand-in",
    Buttons(options) {
        async function buy() {
            const isSubscription = Boolean(options.createSubscription);
            const id = await (isSubscription ? options.createSubscription({}, {}) : options.createOrder({}, {}));
            const path = isSubscription ? "/webapps/billing/subscriptions?ba_token=" : "/checkoutnow?token=";
            // PayPal only knows its own ids. The app's id is refused here, like by the real script.
            const known = await fetch("https://www.sandbox.paypal.com/buyer/known?id=" + encodeURIComponent(id));
            if (!known.ok) throw new Error("INVALID_RESOURCE_ID: PayPal does not know " + id);
            const approved = await new Promise((resolve) => {
                window.addEventListener("message", function hear({ data }) {
                    if (data?.paypalStandIn !== id) return;
                    window.removeEventListener("message", hear);
                    resolve(data.approved);
                });
                window.open("https://www.sandbox.paypal.com" + path + id, "_blank", "popup");
            });
            if (!approved) return options.onCancel?.({}, {});
            const actions = { restart: () => pay() };
            await options.onApprove(isSubscription ? { subscriptionID: id } : { orderID: id }, actions);
        }
        const pay = () => buy().catch((error) => options.onError?.(error));
        let button;
        return {
            isEligible: () => true,
            updateProps: (next) => { options = { ...options, ...next }; return Promise.resolve(); },
            close: () => { button?.remove(); return Promise.resolve(); },
            render(container) {
                const parent = typeof container === "string" ? document.querySelector(container) : container;
                button = document.createElement("button");
                button.type = "button";
                button.textContent = "PayPal";
                button.addEventListener("click", pay);
                parent.append(button);
                return Promise.resolve();
            },
        };
    },
};
`;
