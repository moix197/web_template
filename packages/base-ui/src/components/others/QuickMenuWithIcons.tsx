import { SolidButton } from "../buttons/GeneralButtons";
import { useState } from "react";
import { IoChevronUpOutline } from "@react-icons/all-files/io5/IoChevronUpOutline";
import { IoChevronDownOutline } from "@react-icons/all-files/io5/IoChevronDownOutline";
import { AiOutlineDelete } from "@react-icons/all-files/ai/AiOutlineDelete";

function QuickMenuWithIcons({
    item,
    deleteItemCb,
    moveItemCb,
    itemsLength = 0,
    itemIndex = 0,
}) {
    const [delLoading, setdelLoading] = useState(false);
    const [moveLoading, setMoveLoading] = useState(false);
    console.log("itemIndex", itemIndex);
    return (
        <div className="flex gap-2">
            {moveItemCb && itemsLength > 1 && itemIndex > 0 && (
                <SolidButton
                    className="py-2 px-2 h-[auto] bg-gray-900 hover:bg-gray-700 hover:animate-wiggle"
                    spinner={{
                        className: `!bg-gray-900 `,
                        color: "info",
                    }}
                    isLoading={moveLoading}
                    onClick={async (e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        setMoveLoading(true);
                        moveItemCb && (await moveItemCb(item, "up"));
                        setMoveLoading(false);
                    }}
                >
                    <IoChevronUpOutline className="h-4 w-4"></IoChevronUpOutline>
                </SolidButton>
            )}
            {moveItemCb && itemsLength > 1 && itemsLength - 1 !== itemIndex && (
                <SolidButton
                    className="py-2 px-2 h-[auto] min-h-2 min-w-2  bg-gray-900 hover:bg-gray-700 group hover:animate-wiggle"
                    spinner={{
                        className: `!bg-gray-900 `,
                        color: "info",
                    }}
                    isLoading={moveLoading}
                    onClick={async (e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        setMoveLoading(true);
                        moveItemCb && (await moveItemCb(item, "down"));
                        setMoveLoading(false);
                    }}
                >
                    <IoChevronDownOutline className="h-4 w-4"></IoChevronDownOutline>
                </SolidButton>
            )}
            {deleteItemCb && (
                <SolidButton
                    spinner={{
                        className: `bg-gray-900`,
                        color: "info",
                    }}
                    checkConfirmation={true}
                    isLoading={delLoading}
                    onClick={async (e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        setdelLoading(true);
                        deleteItemCb && (await deleteItemCb(item));
                        setdelLoading(false);
                    }}
                    className="py-2 px-2 h-[auto] bg-gray-900 hover:bg-gray-700 hover:animate-wiggle"
                >
                    <AiOutlineDelete className="h-4 w-4 " />
                </SolidButton>
            )}
        </div>
    );
}

export { QuickMenuWithIcons };
