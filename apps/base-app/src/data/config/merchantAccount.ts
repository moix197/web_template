import { FaMoneyCheckAlt } from "@react-icons/all-files/fa/FaMoneyCheckAlt";

const merchantAccount = {
    data: {
        name: "merchantAccounts",
        singularName: "Payment Provider",
        pluralName: "Payment Providers",
        hideFromNav: true,
        icon: FaMoneyCheckAlt,
    },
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
                    label: "Select the payment provider",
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
                    name: "provider",
                    type: "radio",
                    label: "Payment Provider Configuration",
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
                                    label: "Mercadopago id de usuario",
                                    validation: "apiCredential",
                                },
                                {
                                    parentName: "credentials",
                                    name: "mp_access_token",
                                    label: "Mercadopago access token",
                                    validation: "apiCredential",
                                },
                                {
                                    // Verifies webhook x-signature (MercadoPago > Your integrations > Webhooks)
                                    parentName: "credentials",
                                    name: "mp_webhook_secret",
                                    label: "Mercadopago webhook secret",
                                    validation: "apiCredential",
                                    // Without it every webhook for this account is rejected (401)
                                    required: true,
                                },
                            ],
                        },
                        {
                            launchValue: "paypal",
                            values: [
                                {
                                    parentName: "credentials",
                                    name: "pp_client_id",
                                    label: "Paypal client id",
                                    validation: "apiCredential",
                                },
                                {
                                    parentName: "credentials",
                                    name: "pp_client_secret",
                                    label: "Paypal client secret",
                                    validation: "apiCredential",
                                },
                                {
                                    parentName: "credentials",
                                    name: "pp_merchant_id",
                                    label: "Paypal merchant id",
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
