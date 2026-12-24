# Changelog

What each template version brings to the apps built on it. Newest first. The version rules and how to make a release: [docs/template-updates.md](docs/template-updates.md).

An entry has the heading `## 1.2.3 (date)` and says what is new, then, where they apply: **Your app must** (major versions), **New settings** and **Migrations**.

## Unreleased

### New

- **Unfinished payments are looked up by themselves.** When the app stops in the middle of a payment, or the provider's message never arrives, a job asks PayPal what became of it and records the answer. It covers workspaces with their own PayPal app, which get no messages. It never charges, refunds or cancels anything.

### Repaired

- **A price, currency or payment provider that changes** while an invoice is unpaid no longer breaks the checkout: the invoice follows. An order started at the old price is not charged any more; the payer is asked to start again.
- **Several customers of a workspace can buy the same one-time plan.** Before, the first one kept everybody else from buying it. The same customer can still buy it once.
- **Several payments on hold for one invoice** are all looked up before anything new is charged, not only the newest.
- **A payment that was recorded just before the app stopped** settles its invoice, instead of leaving it open to be paid again. A new customer who opens the checkout twice at the same moment gets one contact and one invoice, not two.
- **Changing to another PayPal app** no longer hides a payment that was not finished.
- **Scheduled downgrades:** an app that stops while one is scheduled or cancelled leaves no plan that ends with nothing after it. A scheduled plan waits while the workspace still has another plan, for example a free one you gave it, instead of making the workspace read-only. A plan renewed by hand gets its own end back when a downgrade is cancelled.
- **MercadoPago:** a partial refund of an upgrade payment is recorded.

**New settings**

- `ENABLE_UNFINISHED_PAYMENTS_CHECK` (default `true`) and `SCHEDULED_JOBS_UNFINISHED_PAYMENTS_CRON` (default every 15 minutes): the new job.

**Migrations**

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
