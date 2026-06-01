import { FaMoneyCheckAlt } from "@react-icons/all-files/fa/FaMoneyCheckAlt";

const merchantAccount = {
    data: {
        name: "merchantAccounts",
        singularName: { en: "Payment Provider", es: "Proveedor de pago" },
        pluralName: { en: "Payment Providers", es: "Proveedores de pago" },
        hideFromNav: true,
        icon: FaMoneyCheckAlt,
    },
    beforeNew: [{ type: "validateProviderCurrencyConstraint" }],
    beforeUpdate: [{ type: "validateProviderCurrencyConstraint" }],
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
                    options: [
                        { value: "ARS", name: { en: "ARS", es: "ARS" } },
                        { value: "USD", name: { en: "USD", es: "USD" } },
                        { value: "EUR", name: { en: "EUR", es: "EUR" } },
                        { value: "GBP", name: { en: "GBP", es: "GBP" } },
                    ],
                },
                {
                    name: "defaultCurrency",
                    type: "searchableSelect",
                    label: { en: "Default Currency", es: "Moneda por defecto" },
                    validation: "text",
                    options: [
                        { value: "ARS", name: { en: "ARS", es: "ARS" } },
                        { value: "USD", name: { en: "USD", es: "USD" } },
                        { value: "EUR", name: { en: "EUR", es: "EUR" } },
                        { value: "GBP", name: { en: "GBP", es: "GBP" } },
                    ],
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
                },
                {
                    name: "supportedCurrencies",
                    type: "multiSearchableSelect",
                    label: { en: "Supported Currencies", es: "Monedas soportadas" },
                    validation: "text",
                    options: [
                        { value: "ARS", name: { en: "ARS", es: "ARS" } },
                        { value: "USD", name: { en: "USD", es: "USD" } },
                        { value: "EUR", name: { en: "EUR", es: "EUR" } },
                        { value: "GBP", name: { en: "GBP", es: "GBP" } },
                    ],
                },
                {
                    name: "defaultCurrency",
                    type: "searchableSelect",
                    label: { en: "Default Currency", es: "Moneda por defecto" },
                    validation: "text",
                    options: [
                        { value: "ARS", name: { en: "ARS", es: "ARS" } },
                        { value: "USD", name: { en: "USD", es: "USD" } },
                        { value: "EUR", name: { en: "EUR", es: "EUR" } },
                        { value: "GBP", name: { en: "GBP", es: "GBP" } },
                    ],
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
        },
    },
};

export default merchantAccount;
