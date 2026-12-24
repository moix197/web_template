/**
 * What only core's server reads from this app. A test proves no browser file can
 * reach this one, so import it from server code only. Scripts load it too:
 * nothing it imports may contain JSX.
 */
import type { ProductServerSettings } from "@moix197/helpers";
import { servicesAiEmail } from "./services/aiEmail";
import { servicesModels, servicesPlanFields } from "./services/models";
import { servicesRoles } from "./services/roles";

export const serverSettings: ProductServerSettings = {
    models: servicesModels,
    planFields: servicesPlanFields,
    roles: { services: servicesRoles },
    // Names stored on payments and invoices: never rename one.
    payments: { checkoutParents: { Order: "orders" }, recordParents: ["orders"] },
    aiEmail: { services: servicesAiEmail },
};
