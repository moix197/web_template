import { uiStrings } from "@moix197/i18n";
import { readCode, readLink, waitForMail } from "../../support/mail";
import { readAppName, type Person } from "../../support/people";
import { expect, test } from "../../support/test";

const { auth, forms, nav } = uiStrings;

// The app has no passwords: people sign in with a link or a code sent by email.
// So "wrong password" is a wrong link or code, and "password reset" a new link.

async function askForLink({ page, email }: Person): Promise<void> {
    await page.goto("/login");
    await page.getByRole("textbox", { name: forms.email.en }).fill(email);
    await page.getByRole("button", { name: auth.sendMagicLink.en }).click();
    await expect(page.getByRole("heading", { name: auth.checkYourEmail.en })).toBeVisible();
}

test("somebody new signs up with the mailed link and signs out again", async ({ newVisitor }) => {
    const visitor = await newVisitor();
    const { page, email } = visitor;
    await askForLink(visitor);
    const mail = await waitForMail(email);
    expect(mail.subject).toContain(await readAppName(visitor));

    await page.goto(readLink(mail, "/auth/verify"));
    await expect(page.getByText(nav.noWorkspaceWelcome.en)).toBeVisible();
    await expect(page).toHaveURL(/\/dashboard/);

    // The menu to sign out is on the pages of a workspace.
    const workspace = await visitor.createWorkspace();
    await page.goto(`/dashboard/${workspace.slug}`);
    await page.getByRole("button", { name: /^User menu for/ }).click();
    await page.getByText(auth.logOut.en, { exact: true }).click();
    await expect(page).toHaveURL(/\/login|\/$/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
});

test("a wrong, used or old link does not sign anybody in", async ({ newVisitor }) => {
    const visitor = await newVisitor();
    await askForLink(visitor);
    const link = readLink(await waitForMail(visitor.email), "/auth/verify");
    const failed = visitor.page.getByRole("heading", { name: auth.verificationFailed.en });

    await visitor.page.goto(link.replace(/token=[^&]+/, `token=${"0".repeat(64)}`));
    await expect(failed).toBeVisible();
    await visitor.page.getByRole("button", { name: auth.backToLogin.en }).click();
    await expect(visitor.page.getByRole("button", { name: auth.sendMagicLink.en })).toBeVisible();

    // The real link still works, once.
    await visitor.page.goto(link);
    await expect(visitor.page.getByText(nav.noWorkspaceWelcome.en)).toBeVisible();
    const other = await newVisitor();
    await other.page.goto(link);
    await expect(other.page.getByRole("heading", { name: auth.verificationFailed.en })).toBeVisible();
    await other.page.goto("/dashboard");
    await expect(other.page).toHaveURL(/\/login/);
});

test("somebody who lost the mail asks for a new one", async ({ newVisitor }) => {
    const visitor = await newVisitor();
    await askForLink(visitor);
    await waitForMail(visitor.email);
    await visitor.page.getByRole("button", { name: auth.tryDifferentEmail.en }).click();
    await visitor.page.getByRole("button", { name: auth.sendMagicLink.en }).click();
    await visitor.page.goto(readLink(await waitForMail(visitor.email, 2), "/auth/verify"));
    await expect(visitor.page.getByText(nav.noWorkspaceWelcome.en)).toBeVisible();
});

test("five wrong codes close the code, also for the right one", async ({ newVisitor }) => {
    const visitor = await newVisitor();
    await visitor.post("/api/auth/send-magic-link", { email: visitor.email });
    const code = readCode(await waitForMail(visitor.email));
    const wrong = code === "123456" ? "654321" : "123456";
    for (let attempt = 1; attempt <= 5; attempt++) {
        const answer = await visitor.post("/api/auth/verify-otp", { email: visitor.email, otpCode: wrong });
        expect(answer.body.ok, `attempt ${attempt}`).toBeFalsy();
        expect(answer.status).toBeGreaterThanOrEqual(400);
    }
    const right = await visitor.post("/api/auth/verify-otp", { email: visitor.email, otpCode: code });
    expect(right.body.ok).toBeFalsy();
    await visitor.page.goto("/dashboard");
    await expect(visitor.page).toHaveURL(/\/login/);
});
