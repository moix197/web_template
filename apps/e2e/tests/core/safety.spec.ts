import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { openOwnDatabase, type DatabaseAddress } from "../../setup/database";
import { readSetting } from "../../support/settings";
import { expect, test } from "../../support/test";

// These tests check the tests: they must never touch anything real.

const address = () => JSON.parse(readSetting("E2E_DATABASE")) as DatabaseAddress;

test("the tests refuse a database this run did not make", async () => {
    await (await openOwnDatabase(address())).close();
    for (const other of [{ runId: randomUUID() }, { name: "another" }]) {
        await expect(openOwnDatabase({ ...address(), ...other })).rejects.toThrow(/did not create the database/);
    }
    await expect(openOwnDatabase({ ...address(), uri: "mongodb://db.example.com:27017" })).rejects.toThrow(/on this computer/);
});

test("the app under test cannot reach anything outside this computer", async () => {
    const guard = path.join(import.meta.dirname, "../../setup/networkGuard.cjs");
    const ask = async (target: string) => {
        const script = `fetch(${JSON.stringify(target)}).then(() => "reached", (error) => String(error.cause ?? error)).then((text) => process.stdout.write(text, () => process.exit()))`;
        const { stdout } = await promisify(execFile)(process.execPath, ["-r", guard, "-e", script], {
            env: { ...process.env, E2E_ALLOWED_PORTS: new URL(readSetting("E2E_APP_URL")).port, E2E_PAYPAL_PORT: new URL(readSetting("E2E_PAYPAL_URL")).port },
        });
        return stdout;
    };
    expect(await ask(`${readSetting("E2E_APP_URL")}/api/health`)).toBe("reached");
    // Blocked by the guard itself, not by a missing connection.
    for (const outside of ["https://example.com/", "http://192.0.2.1/", readSetting("E2E_MAILBOX_URL")]) expect(await ask(outside), outside).toContain("The browser tests refuse connections");
});
