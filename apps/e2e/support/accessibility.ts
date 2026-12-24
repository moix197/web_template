import type { Page } from "@playwright/test";
import axe from "axe-core";
import { expect } from "./test";

/**
 * KNOWN GAPS of the dashboard, found when this check was written. The check
 * covers every other rule of WCAG 2 A and AA. Mend one, then take it off here.
 */
const KNOWN_GAPS: Readonly<Record<string, string>> = {
    "color-contrast": "Grey and green small texts, and the tabs that are not open, are too pale",
    list: "The side menu has groups between the list and its items",
    listitem: "The same groups of the side menu",
    "nested-interactive": "The tabs of an item's page are links inside buttons",
};

/** Fails with what the page does wrong for people who use a screen reader or a keyboard. */
export async function expectAccessible(page: Page, name: string): Promise<void> {
    await page.evaluate(axe.source);
    const problems = await page.evaluate(async (gaps) => {
        const { violations } = await (window as unknown as { axe: typeof axe }).axe.run(document, {
            runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
            rules: Object.fromEntries(gaps.map((rule) => [rule, { enabled: false }])),
        });
        return violations.map(({ id, nodes }) => ({ rule: id, elements: nodes.map(({ html }) => html.slice(0, 200)) }));
    }, Object.keys(KNOWN_GAPS));
    expect(problems, `accessibility of ${name}`).toEqual([]);
}
