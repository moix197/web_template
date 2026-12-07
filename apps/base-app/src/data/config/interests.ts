import { FaHandPaper } from "@react-icons/all-files/fa/FaHandPaper";
import { INTEREST_USER_TRANSITIONS, defineCategoryConfig } from "@moix197/helpers";

/**
 * Records who answered an application, and when. A forms.update.beforeUpdate
 * hook, so the values are part of the update write (afterUpdate addValue
 * output is not saved).
 */
function recordResponse(status: "accepted" | "declined") {
    return {
        type: "addValue",
        triggerFields: ["status"],
        condition: { path: "status", equals: status },
        modifiedValues: [{ name: "respondedAt", rule: "now" }],
        userValues: {
            respondedBy: "userTenant._id",
            "respondedByDisplay.name": "userTenant.display.name",
            "respondedByDisplay.email": "userTenant.display.email",
        },
    } as const;
}

const interests = defineCategoryConfig({
    data: {
        name: "interests",
        singularName: { en: "Interest", es: "Interés" },
        pluralName: { en: "Interests", es: "Intereses" },
        icon: FaHandPaper,
        hideFromNav: true,
    },

    // Use existing "addValue" hook
    beforeNew: [
        // FIRST: Add user context (must run first so userTenantId is available)
        {
            type: "addValue",
            userValues: {
                userTenantId: "userTenant._id",
                tenantId: "userTenant.tenantId._id",
                "userDisplay.name": "userTenant.display.name",
                "userDisplay.email": "userTenant.display.email",
            },
            staticValues: {
                status: "pending",
            },
            fromDbValues: [
                {
                    name: "{scope}", // Dynamic: uses scope field value
                    dynamicData: [
                        {
                            key: "_id",
                            value: "scopeId",
                        },
                    ],
                    skipNotFound: false, // Throws error if scopeId not found
                    valuesToUse: [], // Just validate, don't extract values
                },
            ],
        },
        // Prevent duplicate interest for same user+scope+scopeId
        {
            type: "preventDuplicateCreate",
            category: "interests",
            matchFields: {
                userTenantId: "userTenantId",
                scopeId: "scopeId",
                scope: "scope",
            },
            errorMessage: "You already have an interest for this item",
        },
        // Prevent interest if user already has membership (access) to this item
        {
            type: "preventDuplicateCreate",
            category: "memberships",
            matchFields: {
                userTenantId: "userTenantId",
                scopeId: "scopeId",
                scope: "scope",
            },
            errorMessage: "You already have access to this item",
        },
    ],

    afterNew: [
        // First: Fetch the owner/creator from the scoped item
        {
            type: "addValue",
            fromDbValues: [
                {
                    name: "{scope}", // Dynamic: uses scope field value (tasks, projects, etc.)
                    dynamicData: [
                        {
                            key: "_id",
                            value: "scopeId",
                        },
                    ],
                    valuesToUse: [
                        {
                            key: "_scopeItemCreatedBy", // Store owner ID with underscore prefix
                            value: "createdBy", // Get createdBy from scoped item
                        },
                    ],
                },
            ],
        },
        // Then: Send notification to the owner
        {
            type: "sendNotification",
            recipients: {
                type: "specificUsers",
                fields: ["_scopeItemCreatedBy"], // Now this field exists!
            },
            notification: {
                title: { en: "New Application Received", es: "Nueva solicitud recibida" },
                message: { en: "{userDisplay.name} applied for your task", es: "{userDisplay.name} aplicó a tu tarea" },
                type: "info",
                priority: "high",
                linkTo: {
                    category: "{scope}",
                    itemId: "scopeId",
                },
            },
        },
    ],

    // Use existing hooks: newItem + addValue
    forms: {
        read: {
            values: [
                { name: "status" },
                { name: "userDisplay" },
                { name: "scope" },
                { name: "scopeId" },
                { name: "userTenantId" },
            ],
        },
        create: {
            values: [
                /* { name: "scope", type: "hidden", validation: "text" },
            { name: "scopeId", type: "hidden", validation: "text" },
            {
                name: "note",
                label: "Why are you interested?",
                type: "textarea",
                validation: "textAllowEmptyString",
                placeholder: "Share your experience or availability...",
            },*/
                { name: "scopeId", type: "hidden", validation: "text" },
                { name: "scope", type: "hidden", validation: "text" },
            ],
        },
        update: {
            hideForm: true,
            // Trigger parent hooks when status changes to accepted
            triggerParentHooks: {
                when: {
                    field: "status",
                    equals: "accepted",
                },
                parentField: "scope", // Field containing parent category name
                parentIdField: "scopeId", // Field containing parent item ID
                hookName: "onAcceptance", // Which hook to run from parent config
            },
            beforeUpdate: [
                // An application is answered once (pending -> accepted | declined).
                // Must stay first so no other hook runs for an illegal change.
                {
                    type: "validateStatusTransition",
                    triggerFields: ["status"],
                    category: "interests",
                    field: "status",
                    lookupFilter: { _id: "_id", tenantId: "tenantId" },
                    allowedTransitions: INTEREST_USER_TRANSITIONS,
                    errorMessage: "This application status change is not allowed.",
                },
                recordResponse("accepted"),
                recordResponse("declined"),
            ],
            afterUpdate: [
                // Notify user when application is accepted
                {
                    type: "sendNotification",
                    triggerFields: ["status"],
                    condition: {
                        path: "status",
                        equals: "accepted",
                    },
                    recipients: {
                        type: "specificUsers",
                        fields: ["userTenantId"],
                    },
                    notification: {
                        title: { en: "Application Accepted!", es: "¡Solicitud aceptada!" },
                        message: { en: "Your application has been accepted", es: "Tu solicitud ha sido aceptada" },
                        type: "success",
                        priority: "high",
                        linkTo: {
                            category: "{scope}",
                            itemId: "scopeId",
                        },
                    },
                },
                // Notify user when application is declined
                {
                    type: "sendNotification",
                    triggerFields: ["status"],
                    condition: {
                        path: "status",
                        equals: "declined",
                    },
                    recipients: {
                        type: "specificUsers",
                        fields: ["userTenantId"],
                    },
                    notification: {
                        title: { en: "Application Update", es: "Actualización de solicitud" },
                        message: { en: "Your application was not accepted this time", es: "Tu solicitud no fue aceptada esta vez" },
                        type: "info",
                        priority: "normal",
                        linkTo: {
                            category: "{scope}",
                            itemId: "scopeId",
                        },
                    },
                },
                // Email user when application is accepted
                {
                    type: "sendEmail",
                    triggerFields: ["status"],
                    condition: {
                        path: "status",
                        equals: "accepted",
                    },
                    recipients: {
                        type: "specificUsers",
                        fields: ["userTenantId"],
                    },
                    email: {
                        subject: {
                            en: "Your application has been accepted!",
                            es: "¡Tu solicitud ha sido aceptada!",
                        },
                        body: {
                            en: `
                            <div style="font-family: sans-serif; padding: 20px; max-width: 600px;">
                                <h2 style="color: #10b981;">Application Accepted!</h2>
                                <p>Good news, {userDisplay.name}!</p>
                                <p>Your application has been <strong>accepted</strong>.</p>
                                <div style="margin: 20px 0;">
                                    <a href="${
                                        process.env.NEXT_PUBLIC_API_URL ||
                                        "http://localhost:3000"
                                    }/dashboard/{tenantId.slug}/{scope}/{scopeId}"
                                       style="display: inline-block; background: #3b82f6; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: 600;">
                                        View Details
                                    </a>
                                </div>
                                <p style="color: #6b7280; font-size: 14px;">
                                    You can now access all the features related to this application.
                                </p>
                            </div>
                        `,
                            es: `
                            <div style="font-family: sans-serif; padding: 20px; max-width: 600px;">
                                <h2 style="color: #10b981;">¡Solicitud Aceptada!</h2>
                                <p>¡Buenas noticias, {userDisplay.name}!</p>
                                <p>Tu solicitud ha sido <strong>aceptada</strong>.</p>
                                <div style="margin: 20px 0;">
                                    <a href="${
                                        process.env.NEXT_PUBLIC_API_URL ||
                                        "http://localhost:3000"
                                    }/dashboard/{tenantId.slug}/{scope}/{scopeId}"
                                       style="display: inline-block; background: #3b82f6; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: 600;">
                                        Ver Detalles
                                    </a>
                                </div>
                                <p style="color: #6b7280; font-size: 14px;">
                                    Ahora puedes acceder a todas las funciones relacionadas con esta solicitud.
                                </p>
                            </div>
                        `,
                        },
                    },
                },
                // Email user when application is declined
                {
                    type: "sendEmail",
                    triggerFields: ["status"],
                    condition: {
                        path: "status",
                        equals: "declined",
                    },
                    recipients: {
                        type: "specificUsers",
                        fields: ["userTenantId"],
                    },
                    email: {
                        subject: {
                            en: "Update on your application",
                            es: "Actualización sobre tu solicitud",
                        },
                        body: {
                            en: `
                            <div style="font-family: sans-serif; padding: 20px; max-width: 600px;">
                                <h2 style="color: #374151;">Application Update</h2>
                                <p>Hi {userDisplay.name},</p>
                                <p>Thank you for your interest. Unfortunately, your application was not accepted this time.</p>
                                <p style="color: #6b7280; font-size: 14px; margin-top: 20px;">
                                    We appreciate your interest and encourage you to apply again in the future.
                                </p>
                            </div>
                        `,
                            es: `
                            <div style="font-family: sans-serif; padding: 20px; max-width: 600px;">
                                <h2 style="color: #374151;">Actualización de Solicitud</h2>
                                <p>Hola {userDisplay.name},</p>
                                <p>Gracias por tu interés. Lamentablemente, tu solicitud no fue aceptada en esta ocasión.</p>
                                <p style="color: #6b7280; font-size: 14px; margin-top: 20px;">
                                    Apreciamos tu interés y te animamos a volver a postularte en el futuro.
                                </p>
                            </div>
                        `,
                        },
                    },
                },
            ],
            values: [
                {
                    name: "status",
                    type: "select",
                    validation: "text",
                    allowedTransitions: INTEREST_USER_TRANSITIONS,
                    options: [
                        { value: "accepted", name: { en: "Accepted", es: "Aceptada" } },
                        { value: "declined", name: { en: "Declined", es: "Rechazada" } },
                    ],
                },
            ],
        },
    },
});

export default interests;
