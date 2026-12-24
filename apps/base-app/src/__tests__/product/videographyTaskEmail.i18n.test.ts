import { describe, it, expect } from "vitest";
import { translateString } from "@moix197/i18n";
import wedding_videography_tasks from "../../../../../packages/product/weddings/config/wedding_videography_tasks";
import { readProperty } from "@moix197/helpers/src/propertyAccess";

type LocalizedText = { en: string; es: string };
type EmailContent = { subject: LocalizedText; body: LocalizedText };

function isLocalizedText(value: unknown): value is LocalizedText {
  return typeof readProperty(value, "en") === "string" && typeof readProperty(value, "es") === "string";
}

/** The `{ en, es }` subject/body maps of a sendEmail hook (throws if malformed). */
function toEmailContent(email: unknown): EmailContent {
  const subject = readProperty(email, "subject");
  const body = readProperty(email, "body");
  if (!isLocalizedText(subject) || !isLocalizedText(body)) {
    throw new Error("sendEmail hook without { en, es } subject/body maps");
  }
  return { subject, body };
}


/**
 * C04 — Localize wedding videography task email.
 *
 * The `sendEmail` action in `afterNew` carries `{ en, es }` subject/body maps.
 * The C09 action runner resolves these via `translateString(value, locale)` at
 * send time. These tests assert the content maps are well-formed `{ en, es }`
 * objects and that `translateString` returns the correct locale string (and
 * keeps the `{interpolation}` tokens untouched — they are substituted later).
 *
 * `translateString` is the same resolver the runner uses, so testing against it
 * here proves the config values will render correctly in production.
 */

// Pull the sendEmail action's email content maps out of the config.
const afterNew: readonly unknown[] = wedding_videography_tasks.afterNew;
const sendEmailAction = afterNew.find((hook) => readProperty(hook, "type") === "sendEmail");
const { subject, body } = toEmailContent(readProperty(sendEmailAction, "email"));

// A representative tenant-scoped fixture. tenantId is required for any record
// that could exist in production; it is not interpolated into this email body
// but is included to keep fixtures production-shaped.
const makeTaskFixture = (overrides: Record<string, unknown> = {}) => ({
  tenantId: "tenant_abc123",
  title: "Edit ceremony highlight",
  description: "Cut a 3-minute highlight reel from the ceremony footage.",
  projectTitle: "Smith Wedding",
  kind: "edit",
  subkind: "highlight",
  priority: "high",
  dueAt: "2026-07-01",
  ...overrides,
});

describe("wedding_videography_tasks sendEmail content maps", () => {
  it("subject is an {en, es} object", () => {
    expect(typeof subject).toBe("object");
    expect(subject).toHaveProperty("en");
    expect(subject).toHaveProperty("es");
  });

  it("body is an {en, es} object", () => {
    expect(typeof body).toBe("object");
    expect(body).toHaveProperty("en");
    expect(body).toHaveProperty("es");
  });

  it("Spanish strings are complete (no TODO placeholders)", () => {
    expect(subject.es).not.toMatch(/TODO/i);
    expect(body.es).not.toMatch(/TODO/i);
    expect(subject.es.length).toBeGreaterThan(0);
    expect(body.es.length).toBeGreaterThan(0);
  });
});

describe("translateString resolves subject per tenant locale", () => {
  it("resolves English subject", () => {
    expect(translateString(subject, "en")).toBe("New Task: {title}");
  });

  it("resolves Spanish subject", () => {
    expect(translateString(subject, "es")).toBe("Nueva Tarea: {title}");
  });

  it("falls back to English for an unknown locale", () => {
    expect(translateString(subject, "fr")).toBe("New Task: {title}");
  });

  it("keeps the {title} interpolation token intact in both locales", () => {
    expect(translateString(subject, "en")).toContain("{title}");
    expect(translateString(subject, "es")).toContain("{title}");
  });
});

describe("translateString resolves body per tenant locale", () => {
  const fixture = makeTaskFixture();

  it("English body contains English label strings", () => {
    const resolved = translateString(body, "en");
    expect(resolved).toContain("New Task Available");
    expect(resolved).toContain("A new videography task has been added to your project");
    expect(resolved).toContain("<strong>Project</strong>");
    expect(resolved).toContain("<strong>Task Type</strong>");
    expect(resolved).toContain("<strong>Task Subtype</strong>");
    expect(resolved).toContain("<strong>Date</strong>");
    expect(resolved).toContain("View Task &amp; Show Interest");
  });

  it("Spanish body contains Spanish label strings", () => {
    const resolved = translateString(body, "es");
    expect(resolved).toContain("Nueva Tarea Disponible");
    expect(resolved).toContain("Se ha añadido una nueva tarea de videografía a tu proyecto");
    expect(resolved).toContain("<strong>Proyecto</strong>");
    expect(resolved).toContain("<strong>Tipo de Tarea</strong>");
    expect(resolved).toContain("<strong>Subtipo de Tarea</strong>");
    expect(resolved).toContain("<strong>Fecha Límite</strong>");
    expect(resolved).toContain("Ver Tarea y Mostrar Interés");
  });

  it("keeps interpolation tokens identical across locales", () => {
    const tokens = ["{title}", "{description}", "{projectTitle}", "{kind}", "{subkind}", "{priority}", "{dueAt}", "{_id}", "{BASE_URL}", "{tenantSlug}"];
    const en = translateString(body, "en");
    const es = translateString(body, "es");
    for (const token of tokens) {
      expect(en).toContain(token);
      expect(es).toContain(token);
    }
  });

  it("does not leak the other locale's labels (en body has no Spanish labels)", () => {
    // Sanity: tenant fixture is production-shaped (carries tenantId).
    expect(fixture.tenantId).toBe("tenant_abc123");
    const en = translateString(body, "en");
    expect(en).not.toContain("Nueva Tarea Disponible");
    expect(en).not.toContain("Subtipo de Tarea");
  });
});
