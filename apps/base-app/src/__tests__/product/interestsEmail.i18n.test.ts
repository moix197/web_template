import { describe, it, expect } from "vitest";
import { translateString } from "@moix197/i18n";
import interests from "../../../../../packages/product/weddings/config/interests";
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
 * C03 — Localize interests accepted/declined emails.
 *
 * The two `sendEmail` actions in `forms.update.afterUpdate` carry `{ en, es }`
 * subject/body maps (one for status === "accepted", one for "declined"). The
 * C09 action runner resolves these via `translateString(value, locale)` at send
 * time, using the tenant's configured language. These tests assert the content
 * maps are well-formed `{ en, es }` objects and that `translateString` returns
 * the correct locale string while keeping `{interpolation}` tokens untouched
 * (they are substituted later by the runner).
 *
 * `translateString` is the same resolver the runner uses, so testing against it
 * here proves the config values render correctly in production.
 */

// Pull the two sendEmail actions' email content maps out of the config.
const afterUpdate: readonly unknown[] = interests.forms.update.afterUpdate;

const findEmail = (statusEquals: string) => {
  const action = afterUpdate.find(
    (hook) =>
      readProperty(hook, "type") === "sendEmail" &&
      readProperty(readProperty(hook, "condition"), "equals") === statusEquals,
  );
  if (!action) throw new Error(`No sendEmail action for status=${statusEquals}`);
  return toEmailContent(readProperty(action, "email"));
};

const accepted = findEmail("accepted");
const declined = findEmail("declined");

// A representative tenant-scoped fixture. tenantId is required for any record
// that could exist in production; it is not interpolated into the assertions
// below but is included to keep fixtures production-shaped.
const makeInterestFixture = (overrides: Record<string, unknown> = {}) => ({
  tenantId: "tenant_abc123",
  userTenantId: "ut_def456",
  scope: "tasks",
  scopeId: "task_789",
  status: "pending",
  userDisplay: { name: "Ada Lovelace", email: "ada@example.com" },
  ...overrides,
});

describe("interests accepted sendEmail content maps", () => {
  it("subject is an {en, es} object", () => {
    expect(typeof accepted.subject).toBe("object");
    expect(accepted.subject).toHaveProperty("en");
    expect(accepted.subject).toHaveProperty("es");
  });

  it("body is an {en, es} object", () => {
    expect(typeof accepted.body).toBe("object");
    expect(accepted.body).toHaveProperty("en");
    expect(accepted.body).toHaveProperty("es");
  });

  it("Spanish strings are complete (no TODO placeholders)", () => {
    expect(accepted.subject.es).not.toMatch(/TODO/i);
    expect(accepted.body.es).not.toMatch(/TODO/i);
    expect(accepted.subject.es.length).toBeGreaterThan(0);
    expect(accepted.body.es.length).toBeGreaterThan(0);
  });
});

describe("interests declined sendEmail content maps", () => {
  it("subject is an {en, es} object", () => {
    expect(typeof declined.subject).toBe("object");
    expect(declined.subject).toHaveProperty("en");
    expect(declined.subject).toHaveProperty("es");
  });

  it("body is an {en, es} object", () => {
    expect(typeof declined.body).toBe("object");
    expect(declined.body).toHaveProperty("en");
    expect(declined.body).toHaveProperty("es");
  });

  it("Spanish strings are complete (no TODO placeholders)", () => {
    expect(declined.subject.es).not.toMatch(/TODO/i);
    expect(declined.body.es).not.toMatch(/TODO/i);
    expect(declined.subject.es.length).toBeGreaterThan(0);
    expect(declined.body.es.length).toBeGreaterThan(0);
  });
});

describe("translateString resolves accepted email per tenant locale", () => {
  it("resolves English subject", () => {
    expect(translateString(accepted.subject, "en")).toBe(
      "Your application has been accepted!",
    );
  });

  it("resolves Spanish subject", () => {
    expect(translateString(accepted.subject, "es")).toBe(
      "¡Tu solicitud ha sido aceptada!",
    );
  });

  it("falls back to English for an unknown locale", () => {
    expect(translateString(accepted.subject, "fr")).toBe(
      "Your application has been accepted!",
    );
  });

  it("English body contains English label strings", () => {
    const resolved = translateString(accepted.body, "en");
    expect(resolved).toContain("Application Accepted!");
    expect(resolved).toContain("Good news, {userDisplay.name}!");
    expect(resolved).toContain("<strong>accepted</strong>");
    expect(resolved).toContain("View Details");
  });

  it("Spanish body contains Spanish label strings", () => {
    const resolved = translateString(accepted.body, "es");
    expect(resolved).toContain("¡Solicitud Aceptada!");
    expect(resolved).toContain("¡Buenas noticias, {userDisplay.name}!");
    expect(resolved).toContain("<strong>aceptada</strong>");
    expect(resolved).toContain("Ver Detalles");
  });

  it("does not leak the other locale's labels", () => {
    const fixture = makeInterestFixture({ status: "accepted" });
    expect(fixture.tenantId).toBe("tenant_abc123");
    const en = translateString(accepted.body, "en");
    expect(en).not.toContain("¡Solicitud Aceptada!");
    expect(en).not.toContain("Ver Detalles");
  });
});

describe("translateString resolves declined email per tenant locale", () => {
  it("resolves English subject", () => {
    expect(translateString(declined.subject, "en")).toBe(
      "Update on your application",
    );
  });

  it("resolves Spanish subject", () => {
    expect(translateString(declined.subject, "es")).toBe(
      "Actualización sobre tu solicitud",
    );
  });

  it("falls back to English for an unknown locale", () => {
    expect(translateString(declined.subject, "fr")).toBe(
      "Update on your application",
    );
  });

  it("English body contains English label strings", () => {
    const resolved = translateString(declined.body, "en");
    expect(resolved).toContain("Application Update");
    expect(resolved).toContain("Hi {userDisplay.name},");
    expect(resolved).toContain("your application was not accepted this time");
  });

  it("Spanish body contains Spanish label strings", () => {
    const resolved = translateString(declined.body, "es");
    expect(resolved).toContain("Actualización de Solicitud");
    expect(resolved).toContain("Hola {userDisplay.name},");
    expect(resolved).toContain("tu solicitud no fue aceptada en esta ocasión");
  });

  it("does not leak the other locale's labels", () => {
    const en = translateString(declined.body, "en");
    expect(en).not.toContain("Actualización de Solicitud");
    expect(en).not.toContain("Hola {userDisplay.name},");
  });
});

describe("interpolation tokens preserved across locales", () => {
  it("accepted body keeps {userDisplay.name}, {BASE_URL}/dashboard/{tenantSlug}, {scope}, {scopeId} in both locales", () => {
    const tokens = [
      "{userDisplay.name}",
      "{BASE_URL}/dashboard/{tenantSlug}",
      "{scope}",
      "{scopeId}",
    ];
    const en = translateString(accepted.body, "en");
    const es = translateString(accepted.body, "es");
    for (const token of tokens) {
      expect(en).toContain(token);
      expect(es).toContain(token);
    }
  });

  it("declined body keeps {userDisplay.name} in both locales", () => {
    expect(translateString(declined.body, "en")).toContain(
      "{userDisplay.name}",
    );
    expect(translateString(declined.body, "es")).toContain(
      "{userDisplay.name}",
    );
  });
});
