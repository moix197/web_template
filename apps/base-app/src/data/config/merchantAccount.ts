import { FaMoneyCheckAlt } from "@react-icons/all-files/fa/FaMoneyCheckAlt";
import { defineCategoryConfig } from "@moix197/helpers";

const CURRENCY_OPTIONS = [
    { value: "ARS", name: { en: "ARS", es: "ARS" } },
    { value: "USD", name: { en: "USD", es: "USD" } },
    { value: "EUR", name: { en: "EUR", es: "EUR" } },
    { value: "GBP", name: { en: "GBP", es: "GBP" } },
];

const merchantAccount = defineCategoryConfig({
    data: {
        name: "merchantAccounts",
        singularName: { en: "Payment Provider", es: "Proveedor de pago" },
        pluralName: { en: "Payment Providers", es: "Proveedores de pago" },
        hideFromNav: true,
        icon: FaMoneyCheckAlt,
    },
    beforeNew: [{ type: "validateProviderCurrencyConstraint" }],
    itemsTable: {
        values: [
            {
                key: "provider",
                value: "provider",
                className: "sm:justify-center",
            },
            {
                key: "mode",
                value: "mode",
                className: "sm:justify-center",
            },
            {
                key: "status",
                value: "status",
                className: "sm:justify-center",
            },
        ],
        customActions: [
            {
                label: { en: "Connect", es: "Conectar" },
                title: { en: "Connect merchant account", es: "Conectar cuenta de cobro" },
                popoverText: { en: "Connect", es: "Conectar" },
                icon: "FaPlug",
                color: "green",
                actionType: "backendAction",
                endpoint: "/api/payments/merchant-accounts/connect",
                params: [{ name: "id", fromField: "_id" }],
                showWhen: { field: "status", equals: "disconnected" },
                confirmModal: {
                    active: true,
                    titleText: { en: "Connect this account?", es: "¿Conectar esta cuenta?" },
                    bodyText: {
                        en: "This will validate your credentials with the payment provider. Ensure they are correct before connecting.",
                        es: "Esto validará tus credenciales con el proveedor de pagos. Asegúrate de que sean correctas antes de conectar.",
                    },
                    confirmText: { en: "Connect", es: "Conectar" },
                    closeText: { en: "Cancel", es: "Cancelar" },
                },
            },
            {
                label: { en: "Disconnect", es: "Desconectar" },
                title: { en: "Disconnect merchant account", es: "Desconectar cuenta de cobro" },
                popoverText: { en: "Disconnect", es: "Desconectar" },
                icon: "FaUnlink",
                color: "red",
                actionType: "updateField",
                field: "status",
                value: "disconnected",
                showWhen: { field: "status", equals: "connected" },
                confirmModal: {
                    active: true,
                    titleText: { en: "Disconnect this account?", es: "¿Desconectar esta cuenta?" },
                    bodyText: {
                        en: "This will mark the account as disconnected. Existing subscriptions using this account will not be affected, but new payments will fail until reconnected.",
                        es: "Esto marcará la cuenta como desconectada. Las suscripciones existentes no se verán afectadas, pero los nuevos pagos fallarán hasta que se reconecte.",
                    },
                    confirmText: { en: "Disconnect", es: "Desconectar" },
                    closeText: { en: "Cancel", es: "Cancelar" },
                },
            },
        ],
    },
    forms: {
        read: {
            values: [
                //TODO ADD THE ENTITLEMENTS AND LIMITS
                //TO THE UPDATE FORM
                { name: "provider" },
                { name: "mode" },
                { name: "status" },
                { name: "tenantId" },
                { name: "credentials" },
                // Without these, the update drawer cannot hydrate the currency
                // fields (read.values gates which fields are returned for edit).
                { name: "supportedCurrencies" },
                { name: "defaultCurrency" },
            ],
        },
        create: {
            values: [
                {
                    name: "provider",
                    type: "select",
                    label: {
                        en: "Select the payment provider",
                        es: "Selecciona el proveedor de pago",
                    },
                    defaultValue: "mercadopago",
                    validation: "text",
                    options: [
                        {
                            value: "mercadopago",
                            name: "mercadopago",
                        },
                        {
                            value: "paypal",
                            name: "paypal",
                        },
                    ],
                },
                {
                    name: "supportedCurrencies",
                    type: "multiSearchableSelect",
                    label: { en: "Supported Currencies", es: "Monedas soportadas" },
                    validation: "text",
                    options: CURRENCY_OPTIONS,
                    keyToUseAsValue: "value",
                    keyToDisplay: "name",
                },
                {
                    name: "defaultCurrency",
                    type: "searchableSelect",
                    label: { en: "Default Currency", es: "Moneda por defecto" },
                    validation: "text",
                    options: CURRENCY_OPTIONS,
                    keyToUseAsValue: "value",
                    keyToDisplay: "name",
                },
            ],
        },
        update: {
            values: [
                //TODO THE FIRST VALUE HERE
                //ARE JUST A HACK, I NEED THEM TO
                //SET THE STATES AUTOMATICALLY
                //LATER WE NEED TO FIX THE RADIO CHILDREN TO BE ABLE
                //TO CREATE THEIR OWN STATES AND AVOID APPLYING THIS HACK
                //BUT THERE'S NO TIME NOW, WE'RE PRIORITIZING LAUNCH
                //AND WE PROBABLY NEED TO CHANGE A LOT IN THE FORMS
                //PACKAGE SO NOT WORRYING ABOUT THIS NOW
                /*{
                    name: "mp_user_id",
                    type: "setFromExistingField",
                    validation: "text",
                },
                {
                    name: "mp_access_token",
                    type: "setFromExistingField",
                    validation: "text",
                },
                {
                    name: "mp_access_token",
                    type: "setFromExistingField",
                    validation: "text",
                },*/
                {
                    name: "credentials",
                    type: "setFromExistingField",
                    validation: "content",
                    // Decrypted by the model on every read: never send them to the browser.
                    writeOnly: true,
                },
                {
                    name: "supportedCurrencies",
                    type: "multiSearchableSelect",
                    label: { en: "Supported Currencies", es: "Monedas soportadas" },
                    validation: "text",
                    options: CURRENCY_OPTIONS,
                    keyToUseAsValue: "value",
                    keyToDisplay: "name",
                },
                {
                    name: "defaultCurrency",
                    type: "searchableSelect",
                    label: { en: "Default Currency", es: "Moneda por defecto" },
                    validation: "text",
                    options: CURRENCY_OPTIONS,
                    keyToUseAsValue: "value",
                    keyToDisplay: "name",
                },
                {
                    name: "provider",
                    type: "radio",
                    label: {
                        en: "Payment Provider Configuration",
                        es: "Configuración del proveedor de pago",
                    },
                    disabled: true,
                    options: [
                        { value: "mercadopago", name: "mercadopago" },
                        { value: "paypal", name: "paypal" },
                    ],
                    children: [
                        {
                            launchValue: "mercadopago",
                            values: [
                                {
                                    parentName: "credentials",
                                    name: "mp_user_id",
                                    label: {
                                        en: "Mercadopago user id",
                                        es: "ID de usuario de Mercadopago",
                                    },
                                    validation: "apiCredential",
                                },
                                {
                                    parentName: "credentials",
                                    name: "mp_access_token",
                                    label: {
                                        en: "Mercadopago access token",
                                        es: "Token de acceso de Mercadopago",
                                    },
                                    validation: "apiCredential",
                                },
                                {
                                    parentName: "credentials",
                                    name: "mp_webhook_secret",
                                    label: "Mercadopago webhook secret",
                                    validation: "apiCredential",
                                },
                            ],
                        },
                        {
                            launchValue: "paypal",
                            values: [
                                {
                                    parentName: "credentials",
                                    name: "pp_client_id",
                                    label: {
                                        en: "Paypal client id",
                                        es: "ID de cliente de Paypal",
                                    },
                                    validation: "apiCredential",
                                },
                                {
                                    parentName: "credentials",
                                    name: "pp_client_secret",
                                    label: {
                                        en: "Paypal client secret",
                                        es: "Secreto de cliente de Paypal",
                                    },
                                    validation: "apiCredential",
                                },
                                {
                                    parentName: "credentials",
                                    name: "pp_merchant_id",
                                    label: {
                                        en: "Paypal merchant id",
                                        es: "ID de comerciante de Paypal",
                                    },
                                    validation: "apiCredential",
                                },
                            ],
                        },
                    ],
                },
            ],
            beforeUpdate: [
                // provider is disabled in the update form: when the payload
                // omits it, check the currencies against the stored provider.
                {
                    type: "addValue",
                    condition: { path: "provider", exists: false },
                    fromDbValues: [
                        {
                            name: "merchantAccounts",
                            dynamicData: [{ key: "_id", value: "_id" }],
                            valuesToUse: [{ key: "provider", value: "provider" }],
                        },
                    ],
                },
                { type: "validateProviderCurrencyConstraint" },
            ],
        },
    },
});

export default merchantAccount;
