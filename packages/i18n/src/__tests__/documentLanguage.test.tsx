// @vitest-environment jsdom
import { expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { useLocale } from "../context";
import { LocaleProvider } from "../LocaleProvider";
import { PreAuthLocaleProvider } from "../PreAuthLocaleProvider";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function ToEnglish() {
    const { setLocale } = useLocale();
    return <button onClick={() => setLocale("en")} />;
}

// Regression: the page always said it was English, so a screen reader read Spanish with an English voice.
it.each([["dashboard", LocaleProvider], ["sign-in page", PreAuthLocaleProvider]])("the %s names its language, also after a change", (_name, Provider) => {
    const root = createRoot(document.body.appendChild(document.createElement("div")));
    act(() => root.render(<Provider initialLocale="es"><ToEnglish /></Provider>));
    expect(document.documentElement.lang).toBe("es");
    act(() => [...document.querySelectorAll("button")].at(-1)?.click());
    expect(document.documentElement.lang).toBe("en");
    act(() => root.unmount());
});
