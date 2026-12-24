# @moix197/product

This folder belongs to the app: change anything here. The template never edits it once apps exist.

It now holds a small example, "Example App", for businesses that take orders and book visits. Replace it with your own product.

What goes where, and the rules: "Product folder" in the root `README.md`.

- `brand`: name, texts and browser colours (`brand.ts`)
- `signInPanel`: the text next to the sign-in form (`signInPanel.ts`)
- `settings`: industries, what plans, expenses and add-ons are sold on, changes to core categories, API route features, languages (`settings.ts`); can reach the browser
- `./server`: data models, roles, payments, AI email drafts, jobs, migrations, plans, sitemap, environment rules (`server.ts`); never reaches the browser
- `./headers`: extra response headers (`headers.mjs`)
- `theme.css`: page colours, light and dark
- `./navigation` and `./landing`: texts in both languages, used only by the app's own pages in `apps/base-app/src/app/(product)/`
- `services/`: the example industry

## The example industry

| File | Shows |
|---|---|
| `services/industry.ts` | name, categories, menu, standard roles |
| `services/config/orders.ts` | a category that plans, expenses and add-ons are sold on |
| `services/config/visits.ts` | a category linked to another one |
| `services/extras.ts` | what is sold on an order |
| `services/home.ts` | the home page of the workspace |
| `services/roles.ts` | an extra role, `assistant`, next to owner, member and viewer |
| `services/models.ts` | data models |
| `services/aiEmail.ts` | what AI email drafts know about an order |

One API route: `apps/base-app/src/app/api/product/visits/count/`.

## Replacing it

1. Write your own industry next to `services/` and name it in `settings.ts` and `server.ts`, then delete `services/`.
2. Change `brand.ts`, `theme.css`, `landing.ts`, `navigation.ts` and `signInPanel.ts`.
3. Redraw `apps/base-app/public/product/icons/source.svg` and save the other icons from it under the same names.
4. Replace the route above, its entry in `settings.ts`, and the example tests in `apps/base-app/src/__tests__/product/` and `apps/base-app/src/__tests__/integration/product/`.
