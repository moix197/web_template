"use client";
import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import ReactQuill, { Quill } from "react-quill-new";
import BlotFormatter from "quill-blot-formatter";
import "react-quill-new/dist/quill.snow.css";
import { ModalFileExplorer } from "@moix197/file_explorer/client";

Quill.register("modules/blotFormatter", BlotFormatter);

interface TextEditorProps {
    value: string;
    setValue: (value: string) => void;
    imageCategory: string;
    useItemIdAsImageParent: boolean;
    className?: string;
    operationType?: "create" | "update";
    cb: (payload: Record<string, any>) => Promise<{ err?: any }>;
    name: string; // key to update in DB, e.g. "content"
    autosaveDelayMs?: number; // default 1000
}

function TextEditor({
    value,
    setValue,
    imageCategory,
    useItemIdAsImageParent,
    className = "",
    operationType = "create",
    cb,
    name,
    autosaveDelayMs = 1000,
}: TextEditorProps) {
    const [isOpenModal, setIsOpenModal] = useState(false);
    const [imageValue, setImageValue] = useState("");
    const [quillInstance, setQuillInstance] = useState<any>(null);
    const [isLoading, setIsLoading] = useState(false);

    // --- Debounce & “latest value” refs ---
    const latestHtmlRef = useRef<string>(value);
    const lastSavedRef = useRef<string>(value);
    const timeoutRef = useRef<number | null>(null);

    // Keep refs in sync if parent replaces the value (e.g., initial load)
    useEffect(() => {
        latestHtmlRef.current = value;
        // If `value` comes from DB and is authoritative, you might also do:
        // lastSavedRef.current = value;
    }, [value]);

    // Clear timer on unmount
    useEffect(() => {
        return () => {
            if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
        };
    }, []);

    const scheduleSave = useCallback(() => {
        if (timeoutRef.current) window.clearTimeout(timeoutRef.current);

        timeoutRef.current = window.setTimeout(async () => {
            if (operationType !== "update") return;

            const html = latestHtmlRef.current;
            if (html === lastSavedRef.current) return; // nothing changed since last save

            setIsLoading(true);
            const res = await cb({ [name]: html });
            setIsLoading(false);

            if (!res?.err) {
                lastSavedRef.current = html; // mark as saved
            }
        }, autosaveDelayMs);
    }, [autosaveDelayMs, cb, name, operationType]);

    // Insert selected image when user picks it
    useEffect(() => {
        if (!imageValue) return;
        const index = quillInstance?.getSelection?.()?.index ?? 0;
        quillInstance?.insertEmbed?.(index, "image", imageValue);
        quillInstance?.setSelection?.(index + 1, 0);
        setIsOpenModal(false);
        setImageValue("");
    }, [imageValue, quillInstance]);

    const modules = useMemo(
        () => ({
            clipboard: true,
            toolbar: {
                container: [
                    [{ header: [1, 2, 3, 4, 5, 6, false] }],
                    ["bold", "italic", "underline", "strike", "blockquote"],
                    [
                        { align: "left" },
                        { align: "center" },
                        { align: "right" },
                        { align: "justify" },
                    ],
                    [{ color: [] }, { background: [] }],
                    [{ list: "ordered" }, { list: "bullet" }],
                    ["link", "video", "image", "formula"],
                ],
                handlers: {
                    image: function () {
                        const that: any = this;
                        if (!quillInstance) setQuillInstance(that?.quill);
                        setIsOpenModal(true);
                    },
                },
            },
            blotFormatter: {
                overlay: { style: { border: "2px solid red" } },
            },
        }),
        [quillInstance]
    );

    return (
        <div>
            <div className="w-full flex">
                <ReactQuill
                    theme="snow"
                    value={value}
                    modules={modules}
                    onChange={(html: string) => {
                        setValue(html); // update parent state
                        latestHtmlRef.current = html; // ensure debounce reads the newest text
                        scheduleSave(); // debounce save
                    }}
                    className={`aspect-[3/4] w-[430px] max-w-full bg-white ${className} text-black`}
                />
            </div>

            {isLoading && (
                <div className="mt-2 text-xs text-gray-500">Saving…</div>
            )}

            <ModalFileExplorer
                isOpenModal={isOpenModal}
                setIsOpenModal={setIsOpenModal}
                setValue={setImageValue}
                imageCategory={imageCategory}
                useItemIdAsImageParent={useItemIdAsImageParent}
            />
        </div>
    );
}

export { TextEditor };
