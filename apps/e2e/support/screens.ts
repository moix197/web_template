import type { Locator, Page } from "@playwright/test";
import { uiStrings } from "@moix197/i18n";

/** The row of a list that shows `text`: the smallest part of the page with the text and an "Edit" or "View" button. */
export function rowOf(page: Page, text: string): Locator {
    const button = page.getByRole("button", { name: /^(Edit|View)$/ });
    return page.locator("main div").filter({ hasText: text }).filter({ has: button }).last();
}

/** Chooses an option of a select field. */
export async function choose(form: Page | Locator, field: string, option: string): Promise<void> {
    await form.getByRole("combobox", { name: field, exact: true }).click();
    const page = "page" in form ? form.page() : form;
    await page.getByRole("option", { name: option, exact: true }).click();
}

/** Agrees in the dialog that asks whether to go on. */
export async function confirm(page: Page, answer: string = uiStrings.confirmDialog.yesImSure.en): Promise<void> {
    await page.getByRole("dialog").getByRole("button", { name: answer }).click();
}
