import type { Page } from "@playwright/test";
import axe from "axe-core";
import { testSettings } from "./appSettings";
import { expect } from "./test";

/**
 * KNOWN GAPS of core: rules its pages break today, with what is wrong. The check
 * covers every other rule of WCAG 2 A and AA. Mend one, then take it off here.
 * An app names its own in `tests/product/settings.ts`.
 */
const KNOWN_GAPS: Readonly<Record<string, string>> = {};

/** Fails with what the page does wrong for people who use a screen reader or a keyboard. */
export async function expectAccessible(page: Page, name: string): Promise<void> {
    // A button in the middle of changing its colour would count as too pale. Endless animations never finish.
    await page.evaluate(async () => {
        const changes = document.getAnimations().filter(({ effect }) => effect?.getComputedTiming().iterations !== Infinity);
        await Promise.allSettled(changes.map(({ finished }) => finished));
    });
    await page.evaluate(axe.source);
    const problems = await page.evaluate(async (gaps) => {
        const { violations } = await (window as unknown as { axe: typeof axe }).axe.run(document, {
            runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
            rules: Object.fromEntries(gaps.map((rule) => [rule, { enabled: false }])),
        });
        return violations.map(({ id, nodes }) => ({ rule: id, elements: nodes.map(({ html }) => html.slice(0, 200)) }));
    }, Object.keys({ ...KNOWN_GAPS, ...testSettings.accessibilityGaps }));
    expect(problems, `accessibility of ${name}`).toEqual([]);
}
