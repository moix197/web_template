import { FaRobot } from "@react-icons/all-files/fa/FaRobot";
import { AI_DRAFT_USER_TRANSITIONS, defineCategoryConfig } from "@moix197/helpers";

const intentOptions = [
  { value: "inquiry", name: { en: "Inquiry", es: "Consulta" } },
  { value: "booking_request", name: { en: "Booking Request", es: "Solicitud de Reserva" } },
  { value: "cancellation", name: { en: "Cancellation", es: "Cancelación" } },
  { value: "complaint", name: { en: "Complaint", es: "Queja" } },
  { value: "payment_question", name: { en: "Payment Question", es: "Consulta de Pago" } },
  { value: "rescheduling", name: { en: "Rescheduling", es: "Reprogramación" } },
  { value: "feedback", name: { en: "Feedback", es: "Comentarios" } },
  { value: "follow_up", name: { en: "Follow Up", es: "Seguimiento" } },
  { value: "vendor_outreach", name: { en: "Vendor Outreach", es: "Contacto con Proveedor" } },
  { value: "spam", name: { en: "Spam", es: "Spam" } },
  { value: "calendar_invite", name: { en: "Calendar Invite", es: "Invitación de Calendario" } },
  { value: "newsletter", name: { en: "Newsletter", es: "Boletín" } },
  { value: "unrelated", name: { en: "Unrelated", es: "No Relacionado" } },
  { value: "unknown", name: { en: "Unknown", es: "Desconocido" } },
];

const statusOptions = [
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
];

const aiEmailDrafts = defineCategoryConfig({
  data: {
    name: "aiEmailDrafts",
    singularName: { en: "AI Draft", es: "Borrador de IA" },
    pluralName: { en: "AI Drafts", es: "Borradores de IA" },
    icon: FaRobot,
    hideFromNav: true,
  },
  itemsTable: {
    values: [
      { key: "intent", label: { en: "Intent", es: "Intención" }, value: "intent" },
      {
        key: "intentConfidence",
        label: { en: "Intent Confidence", es: "Confianza de Intención" },
        value: "intentConfidence",
        className: "sm:justify-center",
      },
      {
        key: "detectedLanguage",
        label: { en: "Detected Language", es: "Idioma Detectado" },
        value: "detectedLanguage",
        className: "sm:justify-center",
      },
      {
        key: "summary",
        label: { en: "Summary", es: "Resumen" },
        value: "summary",
      },
      {
        key: "confidenceScore",
        label: { en: "Confidence Score", es: "Puntuación de Confianza" },
        value: "confidenceScore",
        className: "sm:justify-center",
      },
      {
        key: "status",
        label: { en: "Status", es: "Estado" },
        value: "status",
        className: "sm:justify-center",
      },
    ],
  },
  forms: {
    read: {
      values: [
        {
          name: "intent",
          label: { en: "Intent", es: "Intención" },
          type: "select",
          validation: "text",
          options: intentOptions,
        },
        {
          name: "intentConfidence",
          label: { en: "Intent Confidence", es: "Confianza de Intención" },
          type: "number",
          validation: "number",
        },
        {
          name: "detectedLanguage",
          label: { en: "Detected Language", es: "Idioma Detectado" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "draftReply",
          label: { en: "Draft Reply", es: "Borrador de Respuesta" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "summary",
          label: { en: "Summary", es: "Resumen" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "suggestedActions",
          label: { en: "Suggested Actions", es: "Acciones Sugeridas" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "confidenceScore",
          label: { en: "Confidence Score", es: "Puntuación de Confianza" },
          type: "number",
          validation: "number",
        },
        {
          name: "policyViolations",
          label: { en: "Policy Violations", es: "Violaciones de Política" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "editedReply",
          label: { en: "Edited Reply", es: "Respuesta Editada" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "status",
          label: { en: "Status", es: "Estado" },
          type: "select",
          validation: "text",
          options: statusOptions,
        },
      ],
    },
    update: {
      values: [
        {
          name: "intent",
          label: { en: "Intent", es: "Intención" },
          type: "select",
          validation: "text",
          options: intentOptions,
        },
        {
          name: "intentConfidence",
          label: { en: "Intent Confidence", es: "Confianza de Intención" },
          type: "number",
          validation: "number",
        },
        {
          name: "detectedLanguage",
          label: { en: "Detected Language", es: "Idioma Detectado" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "draftReply",
          label: { en: "Draft Reply", es: "Borrador de Respuesta" },
          type: "textarea",
          validation: "textAllowEmptyString",
          disabled: true,
        },
        {
          name: "summary",
          label: { en: "Summary", es: "Resumen" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "suggestedActions",
          label: { en: "Suggested Actions", es: "Acciones Sugeridas" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "confidenceScore",
          label: { en: "Confidence Score", es: "Puntuación de Confianza" },
          type: "number",
          validation: "number",
        },
        {
          name: "policyViolations",
          label: { en: "Policy Violations", es: "Violaciones de Política" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "editedReply",
          label: { en: "Edited Reply", es: "Respuesta Editada" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "status",
          label: { en: "Status", es: "Estado" },
          type: "select",
          validation: "text",
          options: statusOptions,
          disabled: true,
        },
        // status is read-only here — changed only via action buttons.
        // The server enforces AI_DRAFT_USER_TRANSITIONS in beforeUpdate.
      ],
      headerActions: [
        {
          label: { en: "Approve draft", es: "Aprobar borrador" },
          title: { en: "Approve draft", es: "Aprobar borrador" },
          popoverText: { en: "Approve", es: "Aprobar" },
          icon: "FaCheck",
          color: "green",
          actionType: "updateField",
          field: "status",
          value: "approved",
          showWhen: { field: "status", in: ["ready", "rejected"] },
          confirmModal: {
            active: true,
            titleText: { en: "Approve this draft?", es: "¿Aprobar este borrador?" },
            bodyText: {
              en: "This will mark the draft as approved. You can still edit the reply before sending.",
              es: "Esto marcará el borrador como aprobado. Aún podrás editar la respuesta antes de enviarla.",
            },
            confirmText: { en: "Approve", es: "Aprobar" },
            closeText: { en: "Cancel", es: "Cancelar" },
          },
        },
        {
          label: { en: "Send reply", es: "Enviar respuesta" },
          title: { en: "Send reply", es: "Enviar respuesta" },
          popoverText: { en: "Send", es: "Enviar" },
          icon: "FaPaperPlane",
          color: "green",
          actionType: "updateField",
          field: "status",
          value: "sending",
          showWhen: { field: "status", equals: "approved" },
          confirmModal: {
            active: true,
            titleText: { en: "Send this reply via Gmail?", es: "¿Enviar esta respuesta a través de Gmail?" },
            bodyText: {
              en: "This will send the reply to the original sender. This action cannot be undone.",
              es: "Esto enviará la respuesta al remitente original. Esta acción no se puede deshacer.",
            },
            confirmText: { en: "Send", es: "Enviar" },
            closeText: { en: "Cancel", es: "Cancelar" },
          },
        },
        {
          label: { en: "Reject draft", es: "Rechazar borrador" },
          title: { en: "Reject draft", es: "Rechazar borrador" },
          popoverText: { en: "Reject", es: "Rechazar" },
          icon: "FaTimes",
          color: "red",
          actionType: "updateField",
          field: "status",
          value: "rejected",
          showWhen: { field: "status", in: ["ready", "approved"] },
          confirmModal: {
            active: true,
            titleText: { en: "Reject this draft?", es: "¿Rechazar este borrador?" },
            bodyText: {
              en: "This will mark the draft as rejected. No reply will be sent.",
              es: "Esto marcará el borrador como rechazado. No se enviará ninguna respuesta.",
            },
            confirmText: { en: "Reject", es: "Rechazar" },
            closeText: { en: "Cancel", es: "Cancelar" },
          },
        },
        {
          label: { en: "Regenerate draft", es: "Regenerar borrador" },
          title: { en: "Regenerate draft", es: "Regenerar borrador" },
          popoverText: { en: "Regenerate", es: "Regenerar" },
          icon: "FaRedo",
          color: "blue",
          actionType: "updateField",
          field: "status",
          value: "regenerating",
          showWhen: { field: "status", in: ["ready", "failed"] },
          confirmModal: {
            active: true,
            titleText: { en: "Regenerate this draft?", es: "¿Regenerar este borrador?" },
            bodyText: {
              en: "This will discard the current draft and re-run the AI pipeline to generate a new one.",
              es: "Esto descartará el borrador actual y volverá a ejecutar el pipeline de IA para generar uno nuevo.",
            },
            confirmText: { en: "Regenerate", es: "Regenerar" },
            closeText: { en: "Cancel", es: "Cancelar" },
          },
        },
      ],
      related: [
        {
          name: "incomingEmails",
          hideWhenNestedRelated: true,
          sectionTitle: { en: "Original Email", es: "Email Original" },
          relatedValue: "_id",
          passedValue: "incomingEmailId",
        },
      ],
      beforeUpdate: [
        // Approval gate: reject any status change outside the user transition
        // table (e.g. ready -> sending, failed -> sending, sending -> sending).
        // Must stay first so no other hook runs for an illegal transition.
        {
          type: "validateStatusTransition",
          triggerFields: ["status"],
          category: "aiEmailDrafts",
          field: "status",
          lookupFilter: { _id: "_id", tenantId: "tenantId" },
          allowedTransitions: AI_DRAFT_USER_TRANSITIONS,
          errorMessage: "This draft status change is not allowed.",
        },
        // Each regeneration is a paid LLM call: cap it per member (429 when exceeded).
        {
          type: "rateLimit",
          triggerFields: ["status"],
          condition: { path: "status", equals: "regenerating" },
          keyFrom: "userTenant._id",
          prefix: "ai-draft-regenerate",
          limit: 10,
          windowMs: 60 * 60 * 1000,
        },
        // On approve: set approvedBy + approvedAt
        {
          type: "addValue",
          triggerFields: ["status"],
          condition: { path: "status", equals: "approved" },
          userValues: { approvedBy: "userTenant._id" },
          modifiedValues: [{ name: "approvedAt", rule: "now" }],
        },
        // On regenerate: clear draft fields
        {
          type: "addValue",
          triggerFields: ["status"],
          condition: { path: "status", equals: "regenerating" },
          staticValues: {
            draftReply: null,
            summary: null,
            confidenceScore: null,
            suggestedActions: null,
            policyViolations: null,
            editedReply: null,
            approvedBy: null,
            approvedAt: null,
            errorMessage: null,
            // Re-arms the one-shot send claim for the regenerated draft
            sendClaimedAt: null,
            // A user regenerate starts a fresh stalled-retry budget
            totalRetryCount: 0,
          },
        },
      ],
      afterUpdate: [
        // On sending: enqueue AI_SEND_REPLY
        {
          type: "scheduleJob",
          triggerFields: ["status"],
          condition: { path: "status", equals: "sending" },
          queueName: "ai_pipeline",
          jobName: "AI_SEND_REPLY",
          data: {
            staticValues: {
              type: "AI_SEND_REPLY",
            },
            insertedItemValues: {
              draftId: "_id",
              tenantId: "tenantId",
              incomingEmailId: "incomingEmailId",
              integrationId: "integrationId",
            },
          },
        },
        // On regenerating: enqueue AI_GENERATE_DRAFT directly (context snapshot already exists on the draft)
        {
          type: "scheduleJob",
          triggerFields: ["status"],
          condition: { path: "status", equals: "regenerating" },
          queueName: "ai_pipeline",
          jobName: "AI_GENERATE_DRAFT",
          data: {
            staticValues: {
              type: "AI_GENERATE_DRAFT",
            },
            insertedItemValues: {
              incomingEmailId: "incomingEmailId",
              tenantId: "tenantId",
              integrationId: "integrationId",
              draftId: "_id",
            },
          },
        },
        // On any status change: sync incomingEmail.aiDraftStatus
        {
          type: "updateItem",
          triggerFields: ["status"],
          category: "incomingEmails",
          filter: { _id: "incomingEmailId" },
          insertedItemValues: { aiDraftStatus: "status" },
        },
        // On any status change: broadcast refetch for aiEmailDrafts
        {
          type: "broadcastRefetch",
          triggerFields: ["status"],
          category: "aiEmailDrafts",
        },
        // On any status change: broadcast refetch for incomingEmails
        {
          type: "broadcastRefetch",
          triggerFields: ["status"],
          category: "incomingEmails",
        },
      ],
    },
    // Admin-only detail view — includes contextSnapshot
    readFull: {
      values: [
        {
          name: "intent",
          label: { en: "Intent", es: "Intención" },
          type: "select",
          validation: "text",
          options: intentOptions,
        },
        {
          name: "intentConfidence",
          label: { en: "Intent Confidence", es: "Confianza de Intención" },
          type: "number",
          validation: "number",
        },
        {
          name: "detectedLanguage",
          label: { en: "Detected Language", es: "Idioma Detectado" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "status",
          label: { en: "Status", es: "Estado" },
          type: "select",
          validation: "text",
          options: statusOptions,
        },
        {
          name: "contextSnapshot",
          label: { en: "Context Snapshot", es: "Instantánea de Contexto" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "errorMessage",
          label: { en: "Error Message", es: "Mensaje de Error" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "retryCount",
          label: { en: "Retry Count", es: "Conteo de Reintentos" },
          type: "number",
          validation: "number",
        },
        {
          name: "retryStage",
          label: { en: "Retry Stage", es: "Etapa de Reintentos" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "totalRetryCount",
          label: { en: "Total Retry Count", es: "Total de Reintentos" },
          type: "number",
          validation: "number",
        },
        {
          name: "preClassified",
          label: { en: "Pre-Classified", es: "Pre-Clasificado" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "preClassifyRule",
          label: { en: "Pre-Classify Rule", es: "Regla de Pre-Clasificación" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "llmProvider",
          label: { en: "LLM Provider", es: "Proveedor de LLM" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "llmModel",
          label: { en: "LLM Model", es: "Modelo de LLM" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "llmTokensUsed",
          label: { en: "LLM Tokens Used", es: "Tokens de LLM Usados" },
          type: "number",
          validation: "number",
        },
        {
          name: "llmClassificationTokens",
          label: { en: "Classification Tokens", es: "Tokens de Clasificación" },
          type: "number",
          validation: "number",
        },
        {
          name: "llmDraftTokens",
          label: { en: "Draft Tokens", es: "Tokens de Borrador" },
          type: "number",
          validation: "number",
        },
      ],
    },
  },
});

export default aiEmailDrafts;
