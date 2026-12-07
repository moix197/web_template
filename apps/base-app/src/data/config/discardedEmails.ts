import { FaTrashAlt } from "@react-icons/all-files/fa/FaTrashAlt";
import { defineCategoryConfig } from "@moix197/helpers";

const discardedEmails = defineCategoryConfig({
  data: {
    name: "incomingEmails",
    model: "incomingEmails",
    configName: "discardedEmails",
    singularName: { en: "Discarded Email", es: "Email Descartado" },
    pluralName: { en: "Discarded", es: "Descartados" },
    icon: FaTrashAlt,
    navParent: "emails",
    navOrder: 2,
  },
  defaultFilters: { mailboxFolder: "discarded" },
  itemsTable: {
    values: [
      { key: "from", label: { en: "From", es: "Remitente" }, value: "from.email" },
      { key: "subject", label: { en: "Subject", es: "Asunto" }, value: "subject" },
      { key: "account", label: { en: "Account", es: "Cuenta" }, value: "integrationEmail" },
      {
        key: "aiDraftStatus",
        label: { en: "AI Draft Status", es: "Estado del Borrador IA" },
        value: "aiDraftStatus",
        className: "sm:justify-center",
      },
      {
        key: "receivedAt",
        label: { en: "Received At", es: "Fecha de Recepción" },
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
          label: { en: "From (Email)", es: "Remitente (Email)" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "from.name",
          label: { en: "From (Name)", es: "Remitente (Nombre)" },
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
          label: { en: "Body", es: "Contenido" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "integrationEmail",
          label: { en: "Account", es: "Cuenta de Correo" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "mailboxFolder",
          label: { en: "Mailbox", es: "Carpeta" },
          type: "select",
          validation: "text",
          options: [
            { value: "inbox", name: { en: "Inbox", es: "Recibidos" } },
            { value: "discarded", name: { en: "Discarded", es: "Descartados" } },
          ],
        },
        {
          name: "aiDraftStatus",
          label: { en: "AI Draft Status", es: "Estado del Borrador IA" },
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
        {
          name: "receivedAt",
          label: { en: "Received At", es: "Fecha de Recepción" },
          type: "date",
          validation: "textAllowEmptyString",
        },
      ],
    },
  },
});

export default discardedEmails;
