// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { usePwaInstallPrompt } from "@/hooks/usePwaInstallPrompt";

const KEY = "pwa_install_dismissed:u1:acme";

beforeEach(() => {
    localStorage.clear();
});

describe("usePwaInstallPrompt", () => {
    it("starts not dismissed when nothing is stored", () => {
        const { result } = renderHook(() => usePwaInstallPrompt("acme", "u1"));
        expect(result.current.dismissed).toBe(false);
        expect(result.current.canInstall).toBe(false);
    });

    it("reads a stored dismissal for the user-scoped key", () => {
        localStorage.setItem(KEY, "1");
        const { result } = renderHook(() => usePwaInstallPrompt("acme", "u1"));
        expect(result.current.dismissed).toBe(true);
    });

    it("does not leak a dismissal to another user on the same device", () => {
        localStorage.setItem(KEY, "1");
        const { result } = renderHook(() => usePwaInstallPrompt("acme", "u2"));
        expect(result.current.dismissed).toBe(false);
    });

    it("dismiss() persists and flips dismissed", () => {
        const { result } = renderHook(() => usePwaInstallPrompt("acme", "u1"));
        act(() => result.current.dismiss());
        expect(result.current.dismissed).toBe(true);
        expect(localStorage.getItem(KEY)).toBe("1");
    });

    it("re-reads the stored flag when the scope changes", () => {
        localStorage.setItem(KEY, "1");
        const { result, rerender } = renderHook(
            ({ tenant }) => usePwaInstallPrompt(tenant, "u1"),
            { initialProps: { tenant: "acme" } },
        );
        expect(result.current.dismissed).toBe(true);
        rerender({ tenant: "other" });
        expect(result.current.dismissed).toBe(false);
    });

    it("captures beforeinstallprompt and marks standalone on appinstalled", () => {
        const { result } = renderHook(() => usePwaInstallPrompt("acme", "u1"));
        act(() => {
            window.dispatchEvent(new Event("beforeinstallprompt"));
        });
        expect(result.current.canInstall).toBe(true);

        act(() => {
            window.dispatchEvent(new Event("appinstalled"));
        });
        expect(result.current.canInstall).toBe(false);
        expect(result.current.isStandalone).toBe(true);
    });
});
