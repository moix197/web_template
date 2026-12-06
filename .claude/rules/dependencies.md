# Dependencies

- **Use a dependency when it saves real time.** Don't rebuild what a well-maintained package already does well.
- **Reuse first.** Before adding one, confirm nothing in our own packages or existing dependencies already covers it.
- **Check it before adding.** Tell me why it's worth it, whether it's actively maintained, and how many transitive dependencies it brings. Prefer packages with few. Confirm the exact package name, because typosquats are common.
- **Copy small things in.** If we only need a small piece, or the package is small with no dependencies of its own, copy that code into the repo with a comment naming its source and license instead of installing it.
- **Fork only as a last resort:** when a package we need is abandoned, or we have to patch it. A fork stops receiving security fixes unless we merge them ourselves.
- **Never weaken the install protections on your own.** Don't weaken supply-chain protections (e.g. `.npmrc` settings, `--ignore-scripts` choices, lockfile integrity) unless I ask. If an install fails because of them, tell me and stop.
