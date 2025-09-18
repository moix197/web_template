import books from "./books";
import plans from "./plans";
//import paymentMethods from "./paymentMethods";
import payments from "./payments";
import subscriptions from "./subscriptions";
import transactions from "./transactions";
import users from "./users";
import tenants from "./tenants";
import userTenants from "./userTenants";
import invites from "./invites";
import merchantAccounts from "./merchantAccount";

const basicConfigs = {
    books,
    plans,
    //paymentMethods,
    merchantAccounts,
    payments,
    transactions,
    users,
    tenants,
    userTenants,
    subscriptions,
    invites,
};

const dashboardConfig = {
    common: {
        users,
        tenants,
        userTenants,
        invites,
        payments,
        //paymentMethods,
        merchantAccounts,
        subscriptions,
        transactions,
        plans,
    },
    weddings: { books },
    system: { books },
    gyms: { transactions },
};

function getConfigByCategory(tenantIndustry: string) {
    return {
        ...dashboardConfig.common,
        ...(tenantIndustry ? dashboardConfig[tenantIndustry] : {}),
    };
}

export { basicConfigs, getConfigByCategory };
