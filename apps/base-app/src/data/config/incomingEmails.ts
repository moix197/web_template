import { defineCategoryConfig } from "@moix197/helpers";
import { FaInbox } from "@react-icons/all-files/fa/FaInbox";
import { FaEnvelope } from "@react-icons/all-files/fa/FaEnvelope";
import { FaCog } from "@react-icons/all-files/fa/FaCog";

const incomingEmails = defineCategoryConfig({
  data: {
    name: "incomingEmails",
    singularName: { en: "Email", es: "Email" },
    pluralName: { en: "Inbox", es: "Bandeja de Entrada" },
    icon: FaInbox,
    navParent: "emails",
    navOrder: 1,
    navParentDef: {
      key: "emails",
      label: { en: "Emails", es: "Emails" },
      icon: FaEnvelope,
      navOrder: 10,
      actions: [{ icon: FaCog, href: "emailIntegrations" }],
    },
  },
  defaultFilters: { mailboxFolder: { $ne: "discarded" } },
  itemsTable: {
    values: [
      { key: "account", label: { en: "Account", es: "Cuenta" }, value: "integrationEmail" },
      { key: "from", label: { en: "From", es: "De" }, value: "from.email" },
      { key: "subject", label: { en: "Subject", es: "Asunto" }, value: "subject" },
      {
        key: "receivedAt",
        label: { en: "Received At", es: "Recibido el" },
        value: "receivedAt",
        className: "sm:justify-center",
      },
      {
        key: "actions",
        label: { en: "Actions", es: "Acciones" },
        value: "actions",
        type: "quickMenu",
        className: "sm:justify-center",
      },
    ],
  },
  forms: {
    read: {
      values: [
        {
          name: "from.email",
          label: { en: "From (Email)", es: "De (Email)" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "from.name",
          label: { en: "From (Name)", es: "De (Nombre)" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "subject",
          label: { en: "Subject", es: "Asunto" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "bodyText",
          label: { en: "Body", es: "Cuerpo" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "integrationEmail",
          label: { en: "Account", es: "Cuenta" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "mailboxStatus",
          label: { en: "Mailbox Status", es: "Estado del Buzón" },
          type: "select",
          validation: "text",
          options: [
            { value: "unread", name: { en: "Unread", es: "No Leído" } },
            { value: "read", name: { en: "Read", es: "Leído" } },
            { value: "archived", name: { en: "Archived", es: "Archivado" } },
          ],
        },
        {
          name: "mailboxFolder",
          label: { en: "Mailbox", es: "Buzón" },
          type: "select",
          validation: "text",
          options: [
            { value: "inbox", name: { en: "Inbox", es: "Bandeja de Entrada" } },
            { value: "discarded", name: { en: "Discarded", es: "Descartado" } },
          ],
        },
        {
          name: "ingestionStatus",
          label: { en: "Ingestion Status", es: "Estado de Ingesta" },
          type: "select",
          validation: "text",
          options: [
            { value: "pending", name: { en: "Pending", es: "Pendiente" } },
            { value: "processing", name: { en: "Processing", es: "Procesando" } },
            { value: "ingested", name: { en: "Ingested", es: "Ingresado" } },
            { value: "error", name: { en: "Error", es: "Error" } },
          ],
        },
        {
          name: "receivedAt",
          label: { en: "Received At", es: "Recibido el" },
          type: "date",
          validation: "textAllowEmptyString",
        },
        {
          name: "aiDraftStatus",
          label: { en: "AI Draft Status", es: "Estado del Borrador de IA" },
          type: "select",
          validation: "text",
          options: [
            { value: "pending", name: { en: "Pending", es: "Pendiente" } },
            { value: "classifying", name: { en: "Classifying", es: "Clasificando" } },
            { value: "classified", name: { en: "Classified", es: "Clasificado" } },
            { value: "building_context", name: { en: "Building Context", es: "Construyendo Contexto" } },
            { value: "generating", name: { en: "Generating", es: "Generando" } },
            { value: "validating", name: { en: "Validating", es: "Validando" } },
            { value: "ready", name: { en: "Ready", es: "Listo" } },
            { value: "approved", name: { en: "Approved", es: "Aprobado" } },
            { value: "sending", name: { en: "Sending", es: "Enviando" } },
            { value: "sent", name: { en: "Sent", es: "Enviado" } },
            { value: "rejected", name: { en: "Rejected", es: "Rechazado" } },
            { value: "regenerating", name: { en: "Regenerating", es: "Regenerando" } },
            { value: "failed", name: { en: "Failed", es: "Fallido" } },
            { value: "skipped", name: { en: "Skipped", es: "Omitido" } },
          ],
        },
      ],
    },
    update: {
      values: [
        {
          name: "from.email",
          label: { en: "From (Email)", es: "De (Email)" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "from.name",
          label: { en: "From (Name)", es: "De (Nombre)" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "subject",
          label: { en: "Subject", es: "Asunto" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "bodyText",
          label: { en: "Body", es: "Cuerpo" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "mailboxStatus",
          label: { en: "Mailbox Status", es: "Estado del Buzón" },
          type: "select",
          validation: "text",
          options: [
            { value: "unread", name: { en: "Unread", es: "No Leído" } },
            { value: "read", name: { en: "Read", es: "Leído" } },
            { value: "archived", name: { en: "Archived", es: "Archivado" } },
          ],
        },
        {
          name: "mailboxFolder",
          label: { en: "Mailbox", es: "Buzón" },
          type: "select",
          validation: "text",
          options: [
            { value: "inbox", name: { en: "Inbox", es: "Bandeja de Entrada" } },
            { value: "discarded", name: { en: "Discarded", es: "Descartado" } },
          ],
        },
        {
          name: "ingestionStatus",
          label: { en: "Ingestion Status", es: "Estado de Ingesta" },
          type: "select",
          validation: "text",
          options: [
            { value: "pending", name: { en: "Pending", es: "Pendiente" } },
            { value: "processing", name: { en: "Processing", es: "Procesando" } },
            { value: "ingested", name: { en: "Ingested", es: "Ingresado" } },
            { value: "error", name: { en: "Error", es: "Error" } },
          ],
        },
        {
          name: "receivedAt",
          label: { en: "Received At", es: "Recibido el" },
          type: "date",
          validation: "textAllowEmptyString",
        },
        {
          name: "aiDraftStatus",
          label: { en: "AI Draft Status", es: "Estado del Borrador de IA" },
          type: "select",
          validation: "text",
          options: [
            { value: "pending", name: { en: "Pending", es: "Pendiente" } },
            { value: "classifying", name: { en: "Classifying", es: "Clasificando" } },
            { value: "classified", name: { en: "Classified", es: "Clasificado" } },
            { value: "building_context", name: { en: "Building Context", es: "Construyendo Contexto" } },
            { value: "generating", name: { en: "Generating", es: "Generando" } },
            { value: "validating", name: { en: "Validating", es: "Validando" } },
            { value: "ready", name: { en: "Ready", es: "Listo" } },
            { value: "approved", name: { en: "Approved", es: "Aprobado" } },
            { value: "sending", name: { en: "Sending", es: "Enviando" } },
            { value: "sent", name: { en: "Sent", es: "Enviado" } },
            { value: "rejected", name: { en: "Rejected", es: "Rechazado" } },
            { value: "regenerating", name: { en: "Regenerating", es: "Regenerando" } },
            { value: "failed", name: { en: "Failed", es: "Fallido" } },
            { value: "skipped", name: { en: "Skipped", es: "Omitido" } },
          ],
        },
      ],
      related: [
        {
          name: "aiEmailDrafts",
          showAtMain: true,
          relatedValue: "incomingEmailId",
          passedValue: "_id",
          sectionTitle: { en: "AI Drafts", es: "Borradores de IA" },
          sectionTitleSingular: { en: "AI Draft", es: "Borrador de IA" },
          allowAddNew: false,
        },
      ],
    },
  },
  afterNew: [
    {
      type: "scheduleJob",
      queueName: "ai_pipeline",
      jobName: "AI_CLASSIFY",
      jobId: "ai_classify_{_id}",
      data: {
        staticValues: {
          type: "AI_CLASSIFY",
        },
        insertedItemValues: {
          incomingEmailId: "_id",
          tenantId: "tenantId",
          integrationId: "integrationId",
        },
      },
    },
    {
      type: "sendNotification",
      recipients: {
        type: "roles",
        roles: ["owner", "admin"],
      },
      notification: {
        title: { en: "New Email Received", es: "Nuevo correo recibido" },
        message: { en: "New email from {from.email}: {subject}", es: "Nuevo correo de {from.email}: {subject}" },
        type: "info",
        priority: "normal",
        linkTo: {
          category: "incomingEmails",
          itemId: "_id",
        },
      },
    },
  ],
});

export default incomingEmails;
