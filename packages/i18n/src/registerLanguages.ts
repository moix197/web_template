import type { ProductLanguage } from "@moix197/helpers";
import { addSupportedLocale, isCoreLocale } from "./supportedLocales";
import { uiStrings } from "./uiStrings";

type Leaf = Record<string, string>;

function isLeaf(node: object): node is Leaf {
    return "en" in node && typeof node.en === "string";
}

/** Every text of `uiStrings` by its dotted path (`"common.save"`). Aliases share the same objects. */
function collectLeaves(node: object, prefix = "", leaves = new Map<string, Leaf>()): Map<string, Leaf> {
    for (const [key, value] of Object.entries(node) as [string, object][]) {
        if (isLeaf(value)) leaves.set(prefix + key, value);
        else collectLeaves(value, `${prefix}${key}.`, leaves);
    }
    return leaves;
}

function applyLanguage(code: string, { name, texts }: ProductLanguage, leaves: Map<string, Leaf>): void {
    const unknown = Object.keys(texts).filter((path) => !leaves.has(path));
    if (unknown.length > 0) throw new Error(`language "${code}" translates texts that do not exist: ${unknown.join(", ")}`);
    if (!isCoreLocale(code)) {
        if (!name) throw new Error(`language "${code}" needs a name, shown in the language menus`);
        addSupportedLocale(code);
        // Components read `text[locale]` directly, so a new language starts complete, in English
        for (const leaf of leaves.values()) leaf[code] = leaf.en ?? "";
    }
    for (const [path, text] of Object.entries(texts)) {
        const leaf = leaves.get(path);
        if (leaf) leaf[code] = text;
    }
}

/**
 * Adds languages and replaces single texts of the shared dictionary, for this
 * copy of the module. Call it when a module loads, before anything is shown.
 * Safe to repeat. Throws when a text does not exist, so a text core removed is noticed.
 */
export function registerLanguages(languages: Readonly<Record<string, ProductLanguage>>): void {
    const codes = Object.keys(languages);
    const invalid = codes.filter((code) => !/^[a-z]{2,3}$/.test(code));
    if (invalid.length > 0) throw new Error(`a language code has 2 or 3 lowercase letters, not: ${invalid.join(", ")}`);
    if (codes.length === 0) return;
    const leaves = collectLeaves(uiStrings);
    // English first: added languages start from it
    const ordered = [...codes].sort((a, b) => Number(isCoreLocale(b)) - Number(isCoreLocale(a)));
    for (const code of ordered) {
        const language = languages[code];
        if (language) applyLanguage(code, language, leaves);
    }
}
