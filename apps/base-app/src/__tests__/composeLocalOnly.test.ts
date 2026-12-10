/**
 * Mailpit and the bundled Mongo are local-only: they may come only from
 * docker-compose.override.yml (auto-merged by a bare `docker compose up`),
 * never from the base or prod files that the deploy workflows ship.
 * Plain text checks, no YAML dependency.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(__dirname, "../../../..");

function readRepoFile(relativePath: string): string {
    return readFileSync(path.join(REPO_ROOT, relativePath), "utf8").replace(/\r\n/g, "\n");
}

/** Problems that make a base/prod compose file unsafe; empty = safe. */
function findLocalOnlyLeaks(text: string): string[] {
    const problems: string[] = [];
    if (/mailpit/i.test(text)) problems.push("mentions mailpit");
    if (/^ {2}mongo:\s*$/m.test(text)) problems.push("defines a mongo service");
    if (/image:\s*["']?mongo[:@\s]/.test(text)) problems.push("uses a mongo image");
    const smtpLines = text.split("\n").filter((line) => /^\s*SMTP_URL\s*:/.test(line));
    for (const line of smtpLines) {
        if (line.trim() !== "SMTP_URL: ${SMTP_URL:-}") problems.push(`SMTP_URL default: ${line.trim()}`);
    }
    return problems;
}

function countSmtpUrlLines(text: string): number {
    return text.split("\n").filter((line) => /^\s*SMTP_URL\s*:/.test(line)).length;
}

/** Lines of one top-level service block (`  name:` up to the next service). */
function getServiceBlock(text: string, service: string): string {
    const lines = text.split("\n");
    const start = lines.findIndex((line) => line === `  ${service}:`);
    if (start === -1) return "";
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((line) => /^ {0,2}\S/.test(line));
    return [lines[start], ...(end === -1 ? rest : rest.slice(0, end))].join("\n");
}

function getPortMappings(serviceBlock: string): string[] {
    return serviceBlock
        .split("\n")
        .filter((line) => /^\s+-\s+["']?[^"']*:\d+["']?\s*$/.test(line))
        .map((line) => line.replace(/^\s+-\s+/, "").replace(/["']/g, "").trim());
}

describe("findLocalOnlyLeaks (invariant cases)", () => {
    it.each([
        ["base text contains mailpit", "services:\n  mailpit:\n    image: axllent/mailpit\n", false],
        ["prod text contains a mongo service", "services:\n  mongo:\n    image: mongo:7\n", false],
        ["SMTP_URL pass-through without default", "    environment:\n      SMTP_URL: ${SMTP_URL:-}\n", true],
        ["SMTP_URL defaulting to mailpit", "    environment:\n      SMTP_URL: ${SMTP_URL:-smtp://mailpit:1025}\n", false],
        ["SMTP_URL defaulting to another host", "      SMTP_URL: ${SMTP_URL:-smtp://relay:25}\n", false],
        ["mongodb:// connection string is not a service", "      DB_CONN_STRING: ${DB_CONN_STRING:-mongodb://host.docker.internal:27017}\n", true],
    ])("%s → safe=%s", (_label, text, safe) => {
        expect(findLocalOnlyLeaks(text).length === 0).toBe(safe);
    });
});

describe("docker-compose.yml (base, shipped to servers)", () => {
    const base = readRepoFile("docker-compose.yml");

    it("has no mailpit, no mongo service and no SMTP default", () => {
        expect(findLocalOnlyLeaks(base)).toEqual([]);
    });

    it("passes SMTP_URL through to the app exactly once, without a default", () => {
        expect(countSmtpUrlLines(base)).toBe(1);
        expect(getServiceBlock(base, "app")).toContain("SMTP_URL: ${SMTP_URL:-}");
    });
});

describe("docker-compose.prod.yml", () => {
    const prod = readRepoFile("docker-compose.prod.yml");

    it("has no mailpit, no mongo service and no SMTP default", () => {
        expect(findLocalOnlyLeaks(prod)).toEqual([]);
    });

    it("still documents the explicit -f usage that skips the override", () => {
        expect(prod).toContain("docker compose -f docker-compose.yml -f docker-compose.prod.yml");
    });
});

describe("deploy workflows ship only base (+prod)", () => {
    it("production copies only docker-compose.yml and docker-compose.prod.yml", () => {
        const workflow = readRepoFile(".github/workflows/deploy-production.yml");
        const sources = workflow.split("\n").filter((line) => /^\s*source:/.test(line));
        expect(sources).toEqual(['          source: "docker-compose.yml,docker-compose.prod.yml"']);
    });
});

describe("docker-compose.override.yml (local only)", () => {
    const override = readRepoFile("docker-compose.override.yml");
    const mailpit = getServiceBlock(override, "mailpit");

    it("defaults SMTP_URL to the Mailpit container exactly once", () => {
        expect(override.split("smtp://mailpit:1025").length - 1).toBe(1);
        expect(getServiceBlock(override, "app")).toContain("SMTP_URL: ${SMTP_URL:-smtp://mailpit:1025}");
    });

    it("pins the Mailpit image by digest", () => {
        expect(mailpit).toMatch(/image:\s*axllent\/mailpit:v\d+\.\d+\.\d+@sha256:[0-9a-f]{64}\s*$/m);
    });

    it("binds the Mailpit UI to loopback only and never publishes SMTP", () => {
        const ports = getPortMappings(mailpit);
        expect(ports.length).toBeGreaterThan(0);
        for (const mapping of ports) {
            expect(mapping.startsWith("127.0.0.1:")).toBe(true);
            expect(mapping.endsWith(":1025")).toBe(false);
        }
        expect(mailpit).not.toContain("0.0.0.0");
        expect(mailpit).not.toMatch(/:1025["']?\s*$/m);
    });

    it("keeps the bundled Mongo unpublished", () => {
        expect(getServiceBlock(override, "mongo")).not.toMatch(/^\s+ports:/m);
    });
});
