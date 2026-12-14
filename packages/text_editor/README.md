# @moix197/text-editor

Tiptap-based mention textarea.

Built on Tiptap 3 (`@tiptap/core`, `@tiptap/pm`, `@tiptap/react`, `@tiptap/starter-kit`, `@tiptap/extension-mention`, `@tiptap/suggestion`, all pinned to the same 3.x). `@tiptap/core` and `@tiptap/pm` are declared because Tiptap 3 requires them as exact-version peers. The suggestion dropdown is rendered by React/CSS (no Tippy).

## API / Available Methods & Components

- `MentionTextarea` (props: `value`, `onChange(html, mentions)`, `usersForMentions`, `placeholder`, `className`, `rows`, `autoFocus`)
- `extractMentionsFromEditor(editor)` (id + name only; mention HTML carries no email), `attachMentionEmails(mentions, users)` (adds emails by id from the in-memory user list, drops unknown users), `extractMentionIds(editor)`, `validateMentions(mentions, validIds)`
- Deprecated: `parseMentionsFromHTML(html)`, `htmlToPlainText(html)`

Output HTML must still be rendered through `sanitizeRichTextHtml`.

Tests: `npx vitest run packages/text_editor`.
