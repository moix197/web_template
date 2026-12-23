// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { InputHTMLAttributes, ReactNode } from "react";

// The base-ui barrel pulls host-app modules; the inputs and the real auto-save are enough.
vi.mock("@moix197/base-ui", async () => ({
    Label: ({ children: content }: { children: ReactNode }) => <span>{content}</span>,
    RadioGroup: ({ children: content }: { children: ReactNode }) => <div>{content}</div>,
    RadioGroupItem: () => null,
    LoadingCont: () => null,
    SaveStatusIndicator: () => null,
    Input: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
    useAutoSave: (await import("@moix197/base-ui/src/hooks/useAutoSave")).useAutoSave,
}));

import RadioButton from "../components/RadioButon";

// A write-only field (merchant credentials) arrives as `{}` plus "is set" flags.
const children = [
    {
        launchValue: "mercadopago",
        values: [
            { parentName: "credentials", name: "mp_access_token", label: "Token", validation: "apiCredential" as const },
            { parentName: "credentials", name: "mp_webhook_secret", label: "Webhook", validation: "apiCredential" as const },
        ],
    },
];

function renderForm(setCredentials = vi.fn(), cb = vi.fn(async () => ({ err: false }))) {
    render(
        <RadioButton
            value="mercadopago"
            setValue={vi.fn()}
            label="Provider"
            name="provider"
            options={[{ value: "mercadopago", name: "mercadopago" }]}
            children={children}
            operationType="update"
            setters={{ credentials: setCredentials }}
            state={{ credentials: {} }}
            existingValues={{ _id: "1", credentials: {}, credentialsSet: { mp_access_token: true } }}
            hasReceivedData
            cb={cb}
        />,
    );
    return { setCredentials, cb };
}

afterEach(cleanup);

describe("RadioButton write-only children", () => {
    it("shows an empty input that says a value is saved, only where one is", () => {
        renderForm();
        const [token, webhook] = screen.getAllByRole("textbox") as HTMLInputElement[];
        expect(token!.value).toBe("");
        expect(token!.placeholder).toMatch(/saved/i);
        expect(webhook!.placeholder).not.toMatch(/saved/i);
    });

    it("lets the user type a new value and does not save an untouched one", () => {
        const { setCredentials, cb } = renderForm();
        const [token] = screen.getAllByRole("textbox");
        fireEvent.blur(token!);
        expect(cb).not.toHaveBeenCalled();
        fireEvent.change(token!, { target: { value: "new-token" } });
        expect(setCredentials).toHaveBeenCalledWith({ mp_access_token: "new-token" });
    });
});
