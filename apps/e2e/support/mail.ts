import { expect } from "@playwright/test";
import type { Mail } from "../standins/mailbox";
import { readSetting } from "./settings";

async function readMails(address: string): Promise<Mail[]> {
    const response = await fetch(`${readSetting("E2E_MAILBOX_URL")}/?to=${encodeURIComponent(address)}`);
    return (await response.json()) as Mail[];
}

/** Waits for the `count`th mail to this address and returns it. */
export async function waitForMail(address: string, count = 1): Promise<Mail> {
    let mail: Mail | undefined;
    await expect(async () => {
        mail = (await readMails(address))[count - 1];
        expect(mail, `mail ${count} to ${address}`).toBeDefined();
    }).toPass();
    if (!mail) throw new Error(`No mail to ${address}`);
    return mail;
}

/** The first link in the mail whose address contains `part`. */
export function readLink({ html, subject }: Mail, part: string): string {
    const links = [...html.matchAll(/href="([^"]+)"/g)].map(([, link = ""]) => link.replaceAll("&amp;", "&"));
    const link = links.find((candidate) => candidate.includes(part));
    if (!link) throw new Error(`The mail "${subject}" has no link with ${part}`);
    return link;
}

/** The 6-digit sign-in code. */
export function readCode({ html, subject }: Mail): string {
    const text = html.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ");
    const code = /(?<![\d#])\d{6}(?!\d)/.exec(text)?.[0];
    if (!code) throw new Error(`The mail "${subject}" has no code`);
    return code;
}
