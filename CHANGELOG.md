# Changelog

What each template version brings to the apps built on it. Newest first. The version rules and how to make a release: [docs/template-updates.md](docs/template-updates.md).

An entry has the heading `## 1.2.3 (date)` and says what is new, then, where they apply: **Your app must** (major versions), **Check in your app**, **New settings** and **Migrations**.

## 1.2.0 (24 December 2026)

### New

- **Everybody sees their own notifications.** The bell now works for every role, not only for the owner: each person reads their own notifications and marks them as read. Nobody reads or changes another person's, and no role can create one. It counts for the standard roles and for every role an app wrote itself, also in a role set; there is nothing to add to a role. A role without any right stays without. Only the owner, and a role that has `notifications:delete` (also through `notifications:*` or an inherited role), can still delete their own; the others do not see that button.
- **The daily summary email reaches these people too**, because it goes to everyone who may read notifications: members, viewers and the app's own roles, when they have unread ones. The first one can cover up to the last 7 days (24 hours if the app never sent a summary before). Each person can switch it off in their settings or with the link in the email.
- **Browser tests.** `npm run test:e2e` builds the app and uses it in a real browser: signing in, workspaces, roles, payments with a stand-in for PayPal, English and Spanish, a phone and basic accessibility. It uses a throwaway database and made-up settings, never your own. CI runs it in a job of its own. Your app adds tests of its own pages in `apps/e2e/tests/product/`; if it requires environment variables or contact fields of its own, name made-up values in `settings.ts` there. See "Browser tests" in the README.

### Repaired

- **The home page no longer logs refused requests** (403) for members, viewers and other roles without the right to notifications.
- **The bell is right at once after "mark read"**, also without the live-updates server (for example on Vercel), where it kept the old count until the page was reloaded. If saving fails, the count goes back to what is stored. A deleted notification leaves the list at once too.
- **`npm run template:update` is clearer.** It names the branch it merges into before it starts, and says at the end to read "Check in your app" in this file. The commit no longer lists conflicts in files the command settled itself; only those left to you are named. The command runs your app's own copy, so this shows from the update after this one.
- **Who may not do something is told so.** Somebody who does not belong to a workspace, or does not any more, gets "You don't have access to this workspace" (status 403) instead of the answer of a crash (500). The answer is the same whether the workspace or the record exists or not. Removing or demoting the last owner, or somebody of a higher rank, says why it is refused.
- **Two people who change the same record at the same moment** no longer get an error. Changes of different fields are both kept. If both change the same field, one is saved and the other is told that somebody else changed it (status 409); before, that could also go unnoticed. The same goes for deletions. One person's own quick changes do not clash: the changes of a page are saved one after the other, also those of the rows inside a record, and the browser warns if the page is left while one still waits.
- **Signing out without a workspace.** The welcome for somebody without one, the page of an invitation and the form for a new workspace now offer it; before, only the pages of a workspace did.
- **Subscribing with PayPal works again.** The PayPal button gave PayPal the app's own number of the subscription instead of PayPal's, so PayPal could not open it.
- **A new plan shows by itself.** After the approval at PayPal, the choice of plans looks again until the new plan is active, for up to 3 minutes; before, the page had to be opened again. All its texts are now in English and Spanish, and "Your Item will expire on…" names the plan.
- **"Payment Transactions" of an invoice is filled.** It was always empty. Whoever may read transactions (with the standard roles, the owner) sees number, amount, currency, status, provider and date; nothing else the provider sent.
- **Lists inside a record show what you added, changed or deleted at once,** also in an app without live updates (such as on Vercel). A changed row shows when its form is closed. (Lists of your own with `showListInput` or `renderGroup` still need live updates to show a row changed in place.) The choice of plans is read again after a plan is added or changed.
- **Names instead of ids.** A read-only choice, such as the customer of an order, shows the name (each name of a multiple choice), or "Not visible to you" for somebody who may not read that record. It showed the raw id. Rows of lists inside a record no longer link to an address with `//`, their tabs are real links, and page titles are headings that name what they show: "Members" instead of "userTenants".
- **The home page of the platform's owner** no longer asks for books, which that role may not read.
- **Screen readers can name** form fields, switches, the icon buttons of lists and of the side menu, and the button that removes a chosen option. The page also says which language it is in; before, it always said English. The groups of the side menu count as entries of its list.
- **Pale texts are a little darker** (lighter in dark mode): small grey texts, closed tabs, the open group of the side menu, the badges of the plans and the texts beside the sign-in form. All now reach the contrast of WCAG AA on the main pages.

### Updated

- `cron-parser` 5.11. Schedules work as before.
- `fitty` is gone: nothing in the template used it.
- The GitHub actions behind the checks and both deploy workflows: `checkout` 7, `setup-node` 7, `docker/login-action` 4, `docker/metadata-action` 6, `appleboy/ssh-action` 1.2.

**Check in your app**

- **Do you deploy with these workflows?** Deploy to staging first and look at the log. The actions need a GitHub runner of version 2.327.1 or newer (GitHub's own are; one you host yourself may not be), and the deploy step now downloads its ssh program from GitHub.
- **Should the daily summary not go to members, viewers or your own roles?** `ENABLE_NOTIFICATION_DIGEST=false` switches it off for everybody. There is no switch per role. If you deploy with the workflows, set it as a variable of the GitHub repository: they write it on the server at every deploy, and until now always as `true`.
- **Does your own code import `fitty`?** Add it to your app: `npm install fitty -w web_template`.
- **Do you show `TopBar` or `NotificationCenter` in a layout of your own?** Pass `onNotificationsReadChange` (`onReadChange`) and `onNotificationDeleted` (`onDeleted`), as `app/dashboard/[tenantSlug]/layout.tsx` does with `useOwnNotifications`. Without them the bell works as before.
- **Do your notifications say something a member may not know?** They were stored for that person before, but the bell did not show them. Look at whom your `sendNotification` hooks name as `recipients`.
- **Do you have a role with `fieldPermissions` for `notifications`?** The limit stays in the app, but the summary email always shows title and message. To mark as read it needs `read` and `readAt` under `update`.
- The list in `__tests__/product/` of what each role can read gains `notifications` for every role that did not have it, and `transactions` for the owner of the standard roles. Look at the difference, then accept it with `npx vitest run --root apps/base-app src/__tests__/product -u`. A test of your own that expects a role to be refused its notifications has to change too.
- Does your own code or a test expect status 500 when somebody from outside the workspace is refused? It is 403 now, with `code: "forbidden"`.
- Do your own tests or screens use the names of the categories contacts, expenses, workspaces, users or members? They now start with a capital letter ("Contacts").
- **Does your app have colours or a landing page of its own?** The browser tests now also check the contrast of texts. If they name one of yours, such as `text-secondary/50` on the landing page, make it darker or lighter, or accept it for now with `accessibilityGaps` in `apps/e2e/tests/product/settings.ts`.
- Do your own tests look for a form field or an icon button by its name? They now find it by its label.
- Does your code call `POST /api/payments/subscription` for PayPal itself? The answer has a new field, `paypalSubscriptionId`: that is the one to give to PayPal's button.

## 1.1.0 (24 December 2026)

### New

- **Unfinished payments are looked up by themselves.** When the app stops in the middle of a payment, or the provider's message never arrives, a job asks PayPal what became of it and records the answer. It covers workspaces with their own PayPal app, which get no messages. It never charges, refunds or cancels anything.
- **A sold plan keeps what it included.** Each sale of a plan now stores a copy of the plan's contents: its features, the lists your app adds to plans, and fields you added. Changing the plan later no longer changes what was sold. Email drafts use the copy. No screen of the template shows a sold plan's contents; one of your own should read `planContents` of the sale, not the plan. It can be missing (the plan was deleted before the update, or an old copy of the app sold it while the update ran): then show the plan as it is today, or say that the contents are unknown. Whoever may read sold plans also sees this copy, with the fields your app added to plans.
- **One-time plan checkouts and subscriptions keep such a copy too**, on the invoice and on the subscription (`planContents`). For a subscription it is what the plan included when the customer chose it, or scheduled the change to it; renewals keep it. No screen shows it and no read returns it: your app's server code can read it. Invoices and subscriptions from before this version have no copy, except an unpaid one-time invoice whose customer opens the checkout again. If a scheduled change of plan is altered in an old copy of the app that still runs during the update, its `planContents` can be those of the plan chosen before.
- **You can name the fields an email draft gets** of your app's own records: `fields` in the `aiEmail` rules, now for every kind of rule.
- **`planFields` in `aiEmail`** names what a draft may say of the plans on offer besides core's fields, such as `"includedSessions.label"`. What you already name in the `details` of sold plans counts too.
- **Members can pick a customer.** With the standard roles, a member now sees all contacts of their workspace: name, email, phones, type, roles, currency, status and the fields the app added. They cannot add, change or delete one. It counts for every member as soon as the app runs this version, also in existing workspaces. Viewers stay as they were, and so do roles an app wrote itself, unless they inherit from `member`.

### Repaired

- **A price, currency or payment provider that changes** while an invoice is unpaid no longer breaks the checkout: the invoice follows. An order started at the old price is not charged any more; the payer is asked to start again.
- **Several customers of a workspace can buy the same one-time plan.** Before, the first one kept everybody else from buying it. The same customer can still buy it once.
- **Several payments on hold for one invoice** are all looked up before anything new is charged, not only the newest.
- **A payment that was recorded just before the app stopped** settles its invoice, instead of leaving it open to be paid again. A new customer who opens the checkout twice at the same moment gets one contact and one invoice, not two.
- **Changing to another PayPal app** no longer hides a payment that was not finished.
- **Scheduled downgrades:** an app that stops while one is scheduled or cancelled leaves no plan that ends with nothing after it. A scheduled plan waits while the workspace still has another plan, for example a free one you gave it, instead of making the workspace read-only. A plan renewed by hand gets its own end back when a downgrade is cancelled.
- **MercadoPago:** a partial refund of an upgrade payment is recorded.
- **Internal notes no longer reach the AI provider.** Email drafts sent the sender's whole contact record, with notes, tax number, addresses and ids. Now they send only the names, the kind of contact, the email address and the phone numbers. Invoices, plans and add-ons have such a list too. A field that is added later stays out. Drafts written again from an older stored context are limited in the same way; only a list your rules had already turned into one text keeps the values they named then.
- **Your app's own records** are sent without notes, ids, write-only fields and the workspace when their rule names no `fields`. Notes and ids are known by their name (ids also by their form, 24 hexadecimal characters): a field called `remarks` is still sent, and so is everything else, such as names of colleagues. Naming `fields` is safer. If a draft needs a note, name it there.
- Fields your app added to contacts, invoices or add-ons no longer reach the drafts. Fields and lists it added to plans only do when it names them (`planFields`).
- `details` of sold plans can only name what the sale keeps: `desc`, `features`, `interval`, your lists and added fields. For the name and the price, name the sale's own `planName` and `totalPrice` in `fields`. Any other name is left out, with a warning at startup.
- A long list in a draft's context is cut between two entries where possible, and ends in `…`.
- **Stored contact fields that no form shows cannot be guessed.** Reads never returned a contact's tax id, notes, addresses or bank details; now filters on them are ignored too, for every role and also in `readWorkspaceItems`. A category can name such fields in `data.privateFields`.
- "Create New" inside a choice of records only shows to people who may create one, and the status switch in a record's form cannot be clicked by someone who may only read it.

What was already sent to the AI provider cannot be taken back. Contexts stored with older drafts still hold the full contact in your own database; they are not sent any more.

### Removed

- **Old pictures are gone** (38 MB): the sample book pages in `public/images/book/`, `public/images/bg/leather_bg.png` with the Tailwind class `bg-leatherBg`, and the test files in `public/uploads/`. Nothing in the template used them.

**Check in your app**

- **Did you add a field to contacts that members should not see?** Members now read it. Give the industry its own role set, without `contacts:read` for members, before you take this version.
- **Do you have a role with `inherits: ["member"]`?** It gets the contacts too. List its permissions yourself if it should not.
- **Does your code filter contacts** by one of the fields named in `privateFields` in `data/config/contacts.ts` (such as `taxId`, `companyName`, `tags` or `seqId`)? That filter no longer counts, so it answers with all contacts. Look the contact up on the server with `getDataFromDb` and the workspace's `tenantId` instead.
- If the industry uses the standard roles, the list in `__tests__/product/` of what each role can read gains `contacts` for `member`. Look at the difference, then accept it with `npx vitest run --root apps/base-app src/__tests__/product -u`.
- **Do your own tests compare `applied_plans` or `tenants` with a stored copy?** Both now also copy the plan's contents (`planContents`), with the lists your app adds to plans. Update the stored copy.
- If your pages, or book pages and links stored in your database, use one of the old pictures, copy it to `public/product/` first and change the address.

**New settings**

- `ENABLE_UNFINISHED_PAYMENTS_CHECK` (default `true`) and `SCHEDULED_JOBS_UNFINISHED_PAYMENTS_CRON` (default every 15 minutes): the new job.

**Migrations**

- `2026-12-24-save-sold-plan-contents`: plans sold before this version have no copy. **What they really included at the time is unknown.** They get what the plan includes at the moment of the update, marked with `originalUnknown`, so that later changes do not reach them. If a plan was changed after a sale, that copy is wrong; correct it by hand where it matters. A sale whose plan was deleted gets no copy.
- `2026-12-25-plan-invoice-per-customer`: replaces one index of the invoices. It changes no invoice.

## 1.0.0 (December 2026)

The first version that apps can start from and be updated from.

### Templates and apps

- **A place for the app.** Brand, colours, landing page, menus, icons, industries, roles, data models, payments, jobs, migrations, plans, languages, headers and own API routes live in the product folder. From this version on the template does not change it.
- **A neutral example.** The product folder holds a small example app, "Services", with orders and visits. The wedding product and the gyms industry are no longer part of the template.
- **A boundary check.** `npm run check:template` and CI say when an app changed core without recording it.
- **Updates as pull requests.** New versions arrive by themselves with their changelog, new settings and migrations.
- **A script for a new startup**, `npm run new:startup`.
- **The secret scan** covers every new commit of every push, also those that arrive through a merge, a force push or a new branch, and once a week the whole history.

### New for the people who use the app

- **Daily summary email** of unread notifications, in the reader's language. Each person can switch it off, in their settings or from the email. It is on when `ENABLE_NOTIFICATION_DIGEST` is not set or `true`.
- After signing in, people reach the dashboard page they had asked for.
- A workspace that cannot be opened says why, and offers the other workspaces and a way to log out.
- Button texts can be read on any brand colour, in light and dark. They turn white or black by themselves.
- The titles of the home boxes and the texts next to the sign-in form can be in English and Spanish.

### Repaired

- **MercadoPago renewals are recorded.** Before, every renewal failed. **Test it in MercadoPago's sandbox before you sell subscriptions with it.**
- **Payments:** an invoice is charged once, also when two tabs pay at the same moment or the app stops halfway. After a declined card it can be paid again. PayPal charges a plan at its own price and period.
- **Plan changes:** scheduling and cancelling a downgrade no longer get in each other's way, and a plan that nobody bills any more ends on its date.
- **Forms:** expenses can be created again. The add-on, plan and book page forms only offer choices the database accepts. An optional "pick a record" field may stay empty.
- The examples in the add-on form fit any business: "Extra Hour, Home Delivery, Gift Wrapping". They were about weddings.
- A plan sold twice at the same instant creates its items once.
- Viewers and other limited roles can open the dashboard.
- Links in task emails and notifications open the task.
- Writing to a category that does not exist answers "not found".

### An app that is older than this version must

Follow "An app that is older than version 1" in `docs/template-updates.md`, and then:

- **Decide whether it still needs gyms.** Its industry, roles and home page left core. An app with gym workspaces moves them into its product folder first. Without them such a workspace cannot be opened; its data stays. Its email draft settings (`aiEmail`) left too, and so did `gymMemberships` as something a payment can be for: an app with such payments needs a category of that name in its own industry, listed in `payments.recordParents`.
- **Bring its own tests in line:** those that expect gyms, and those that compare a core form with a stored copy.
- **Look at its buttons.** Their text may have turned from white to black, or the other way round.
- **Expect plans per day and per week to be gone from the plan form.** They could never be saved.
- **Tell the owner of a workspace whose address was `workspaces`, `acceptinvite`, `settings` or `profile`** that it moved to, for example, `settings-1`. The app's log names each one.
- **Add `PAYMENT.CAPTURE.DECLINED`** to its PayPal webhook, and "Plans and subscriptions" as well as "Payments" to its MercadoPago webhook.
- **Allow the MCP server again** on each developer's computer: it is now called `web-template`.

**New settings**

- `TEMPLATE_UPDATE_CLIENT_ID`, `TEMPLATE_UPDATE_PRIVATE_KEY` and optionally `TEMPLATE_UPDATE_BRANCH`, in the app's GitHub settings: switch the updates on.
- `CODEQL_ENABLED`, in GitHub, optional: only for a private app whose GitHub plan includes code scanning.
- `ENABLE_NOTIFICATION_DIGEST` (default `true`) and `SCHEDULED_JOBS_NOTIFICATION_DIGEST_CRON` (default every 15 minutes from 9:00 to 11:45 UTC): the daily summary. The schedule was ignored before and counts now. An app that still sets the old `*/15 * * * *` sends the summary just after midnight UTC, so set the new one.

**Migrations**

They run by themselves, once, when the app starts. A new database has nothing to change.

- `2026-12-14-unset-comment-emails`, `2026-12-23-notification-dedup-index` and `2026-12-23-store-provider-subscription-ids`: an app may have run these already.
- `2026-12-24-move-reserved-workspace-addresses`: gives a workspace a new address when its old one belongs to a page of the app.
