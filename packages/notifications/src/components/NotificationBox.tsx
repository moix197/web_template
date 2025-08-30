import { Toast, ToastToggle } from "flowbite-react";
import { useEffect } from "react";
import { HiCheck, HiInformationCircle } from "react-icons/hi";

const theme = {
	root: {
		base: "flex w-full max-w-xs items-center rounded-lg bg-primary p-4 text-gray-500 shadow dark:bg-gray-900 dark:text-white",
		closed: "opacity-0 ease-out -translate-y-20",
	},
	toggle: {
		base: "cursor-pointer self-start -m-1.5 ml-auto h-8 w-8 rounded-lg p-1.5 text-gray-100 bg-gray-100 hover:bg-red-500 hover:text-gray-900  dark:bg-gray-600 dark:text-gray-100 dark:hover:bg-gray-800 dark:hover:text-white",
		icon: "h-5 w-5 shrink-0",
	},
};

interface NotificationBoxProps {
	notification: any;
	dismiss: (id: string) => void;
}

function NotificationBox({ notification, dismiss }: NotificationBoxProps) {
	function hideNotification(notificationObj) {
		setTimeout(function () {
			dismiss(notificationObj.id);
		}, 100);
	}

	return (
		<div
			key={notification.id}
			className={`z-50 transition-all duration-1000 ease-in-out transform ${
				notification.visible ? "translate-y-0 opacity-100" : "translate-y-60"
			}`}
		>
			<Toast
				theme={theme}
				className={`!shadow-black min-w-[350px] border ${
					notification.type == "error"
						? "border-error-strong"
						: "border-success"
				}  flex mb-2 `}
			>
				<div
					className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
						notification.type == "error"
							? "!bg-error-strong !text-error"
							: "!bg-success !text-successStrong"
					} mr-3`}
				>
					{notification.type === "error" && (
						<HiInformationCircle className="font-bold text-primary" />
					)}
					{notification.type === "success" && (
						<HiCheck className="font-bold text-primary" />
					)}
				</div>
				<div className="ml-3 text-md font-normal">
					{notification.title && (
						<div
							className={`text-sm font-bold uppercase ${
								notification.type == "error"
									? "text-error"
									: "!text-successStrong"
							}`}
						>
							<span>{notification.title}</span>
						</div>
					)}
					<div className="whitespace-pre-wrap text-md">
						{notification.message}
					</div>
				</div>
				<ToastToggle onClick={() => hideNotification(notification)} />
			</Toast>
		</div>
	);
}

export { NotificationBox };
