import { MdDeleteOutline } from "react-icons/md";
import { SolidButton } from "../buttons/GeneralButtons";
import { useState } from "react";
import { ButtonGroup } from "flowbite-react";
import { IoChevronUpOutline, IoChevronDownOutline } from "react-icons/io5";

function QuickMenuWithIcons({ item, deleteItemCb, moveItemCb }) {
	const [delLoading, setdelLoading] = useState(false);
	const [moveLoading, setMoveLoading] = useState(false);
	return (
		<div className="flex gap-3">
			{moveItemCb && (
				<SolidButton
					className="py-0 px-2 !bg-gray-800 hover:!bg-gray-700"
					spinnerSize="md"
					isLoading={moveLoading}
					onClick={async (e) => {
						e.stopPropagation();
						e.preventDefault();
						setMoveLoading(true);
						moveItemCb && (await moveItemCb(item, "up"));
						setMoveLoading(false);
					}}
				>
					<IoChevronUpOutline className="h-6 w-6"></IoChevronUpOutline>
				</SolidButton>
			)}
			{moveItemCb && (
				<SolidButton
					className="py-0 px-2 !bg-gray-800 hover:!bg-gray-700"
					spinnerSize="md"
					isLoading={moveLoading}
					onClick={async (e) => {
						e.stopPropagation();
						e.preventDefault();
						setMoveLoading(true);
						moveItemCb && (await moveItemCb(item, "down"));
						setMoveLoading(false);
					}}
				>
					<IoChevronDownOutline className="h-6 w-6"></IoChevronDownOutline>
				</SolidButton>
			)}
			{deleteItemCb && (
				<SolidButton
					spinnerColor="primary"
					checkConfirmation={true}
					isLoading={delLoading}
					onClick={async (e) => {
						e.stopPropagation();
						e.preventDefault();
						setdelLoading(true);
						deleteItemCb && (await deleteItemCb(item));
						setdelLoading(false);
					}}
					className="py-0 px-2 !bg-gray-800 hover:!bg-gray-700"
				>
					<MdDeleteOutline className="h-6 w-6" />
				</SolidButton>
			)}
		</div>
	);
}

export { QuickMenuWithIcons };
