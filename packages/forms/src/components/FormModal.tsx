"use client";

import { Modal, ModalHeader, ModalBody } from "flowbite-react";
import { useState } from "react";
import { SolidButton } from "@moix197/base-ui";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { GeneralTab } from "@moix197/dashboard";

//prettier-ignore
const theme = {
    "root": {
      "base": "fixed inset-x-0 top-0 z-40 h-screen overflow-y-auto overflow-x-hidden md:inset-0 md:h-full",
      "show": {
        "on": "flex bg-primary/80 cursor",
        "off": "hidden"
      },
      "sizes": {
        "sm": "max-w-sm",
        "md": "max-w-md",
        "lg": "max-w-lg",
        "xl": "max-w-xl",
        "2xl": "max-w-2xl",
        "3xl": "max-w-3xl",
        "4xl": "max-w-4xl",
        "5xl": "max-w-5xl",
        "6xl": "max-w-6xl",
        "7xl": "max-w-7xl"
      },
      "positions": {
        "top-left": "items-start justify-start",
        "top-center": "items-start justify-center",
        "top-right": "items-start justify-end",
        "center-left": "items-center justify-start",
        "center": "items-center justify-center",
        "center-right": "items-center justify-end",
        "bottom-right": "items-end justify-end",
        "bottom-center": "items-end justify-center",
        "bottom-left": "items-end justify-start"
      }
    },
    "content": {
      "base": "rounded-lg  bg-primary shadow-black-xs dark:shadow-black-xs relative h-full w-full  md:h-auto",
      "inner": "relative flex max-h-[90dvh] flex-col rounded-lg bg-primary shadow dark:bg-gray-700"
    },
    "body": {
      "base": "flex-1 bg-primary overflow-auto p-6",
      "popup": "pt-0"
    },
    "header": {
      "base": "flex items-start  bg-primary justify-between rounded-t border-b p-5 dark:border-gray-600",
      "popup": "border-b-0 p-2",
      "title": "text-xl font-medium text-secondary dark:text-secondary",
      "close": {
        "base": "!cursor-pointer ml-auto inline-flex items-center rounded-lg bg-transparent p-1.5 text-sm text-gray-400 hover:bg-gray-200 hover:text-secondary dark:hover:bg-gray-600 dark:hover:text-secondary",
        "icon": "h-5 w-5"
      }
    },
    "footer": {
      "base": "flex items-center space-x-2 rounded-b border-gray-200 p-6 dark:border-gray-600",
      "popup": "border-t"
    }
  }

interface FormModalProps {
    itemValues: any;
    category?: string;
    sectionTitle?: string;
    cb?: (newItem: any) => void;
    itemName?: string;
}

function FormModal({
    itemValues,
    category,
    cb,
    itemName,
    sectionTitle,
}: FormModalProps) {
    const [openModal, setOpenModal] = useState(false);

    return (
        <div className="w-full">
            <div className="w-full flex justify-between items-center mb-4">
                <h4 className="text-md font-medium text-secondary uppercase">
                    {sectionTitle}{" "}
                </h4>
                <SolidButton
                    className="md:w-auto group bg-third-dark hover:bg-third"
                    onClick={() => setOpenModal(true)}
                    popoverText={`Add New ${itemName && itemName}`}
                >
                    <span className="flex justify-center items-center">
                        <FaPlus className="w-4 h-4 inline-block group-hover:animate-wiggle" />
                    </span>
                </SolidButton>
            </div>
            <Modal
                theme={theme}
                show={openModal}
                dismissible
                onClose={() => setOpenModal(false)}
            >
                <ModalHeader className="uppercase">
                    New {itemName} form
                </ModalHeader>
                <ModalBody>
                    {itemValues && (
                        <GeneralTab
                            formValues={itemValues}
                            resetFormOnSubmit={true}
                            activationToggle={
                                itemValues?.hasSepareteActivationToggle
                            }
                            activationList={itemValues?.activationList}
                            category={category}
                            btnText="ADD"
                            operationType={"create"}
                            updateCb={async (newItem: any) => {
                                cb && (await cb(newItem));
                            }}
                        ></GeneralTab>
                    )}
                </ModalBody>
                {/*<Modal.Footer>
					<Button onClick={() => setOpenModal(false)}>I accept</Button>
					<Button color="gray" onClick={() => setOpenModal(false)}>
						Decline
					</Button>
				</Modal.Footer>*/}
            </Modal>
        </div>
    );
}

export default FormModal;
