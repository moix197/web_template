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
import { debounce } from "@moix197/base-ui";

Quill.register("modules/blotFormatter", BlotFormatter);

interface TextEditorProps {
	value: string;
	setValue: (value: string) => void;
	imageCategory: string;
	useItemIdAsImageParent: boolean;
	className?: string;
	operationType?: "create" | "update";
	cb: (payload: Record<string, any>) => Promise<{ err?: any }>;
	name: string; // <— key to update in DB, e.g. "content"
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
	const [latestValue, setLatestValue] = useState(value);

	// debounce state/refs
	const valueWhenChecked = useRef<string>(value);
	const debounceCtx = useRef<{ timeoutId: any }>({ timeoutId: null });

	// keep latest external value in sync (e.g., when parent loads content)
	useEffect(() => {
		setLatestValue(value);
	}, [value]);

	// insert selected image
	useEffect(() => {
		if (!imageValue) return;
		const index = quillInstance?.getSelection?.()?.index ?? 0;
		quillInstance?.insertEmbed(index, "image", imageValue);
		quillInstance?.setSelection?.(index + 1, 0);
		setIsOpenModal(false);
	}, [imageValue, quillInstance]);

	// clear timer on unmount
	useEffect(() => {
		return () => {
			if (debounceCtx.current.timeoutId) {
				clearTimeout(debounceCtx.current.timeoutId);
			}
		};
	}, []);

	const updateAfterDebounce = useCallback(async () => {
		// only on "update" mode and only if content actually changed
		if (operationType !== "update") return;
		if (latestValue === value) return;

		setIsLoading(true);
		const payload: Record<string, any> = { [name]: value };
		const response = await cb(payload);
		setIsLoading(false);

		if (!response?.err) setLatestValue(value);
	}, [operationType, latestValue, value, cb, name]);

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
						setValue(html);
						debounce(
							valueWhenChecked,
							html,
							autosaveDelayMs,
							updateAfterDebounce,
							debounceCtx.current
						);
					}}
					className={`aspect-[3/4] w-[430px] max-w-full bg-white ${className} text-black`}
				/>
			</div>

			{/* tiny loading hint; optional */}
			{isLoading && <div className="mt-2 text-xs text-gray-500">Saving…</div>}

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
