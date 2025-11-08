import React from "react";
import { Spinner } from "flowbite-react";

//prettier-ignore
const theme = {
  "base": "inline animate-spin text-gray-200",
  "color": {
    "default": "fill-primary-600",
    "failure": "fill-red-600",
    "gray": "fill-gray-600",
    "third": "fill-third",
    "info": "fill-cyan-600",
    "pink": "fill-pink-600",
    "purple": "fill-purple-600",
    "success": "fill-green-500",
    "warning": "fill-yellow-400"
  },
  "light": {
    "off": {
      "base": "dark:text-gray-600",
      "color": {
        "default": "",
        "failure": "",
        "gray": "dark:fill-gray-300",
        "info": "",
        "pink": "",
        "purple": "",
        "success": "",
        "warning": ""
      }
    },
    "on": {
      "base": "",
      "color": {
        "default": "",
        "failure": "",
        "gray": "",
        "info": "",
        "pink": "",
        "purple": "",
        "success": "",
        "warning": ""
      }
    }
  },
  "size": {
    "xs": "h-3 w-3",
    "sm": "h-4 w-4",
    "md": "h-6 w-6",
    "lg": "h-8 w-8",
    "xl": "h-10 w-10"
  }
}
interface LoadingContProps {
    className?: string;
    children?: React.ReactNode;
    isLoading: boolean;
    size?: "xs" | "sm" | "md" | "lg" | "xl";
    color?: "info" | "success" | "failure" | "warning" | "pink" | "purple";
}

function LoadingCont({
    className,
    children,
    isLoading = false,
    size = "md",
    color,
}: LoadingContProps) {
    return (
        <>
            {isLoading ? (
                <div className={className}>
                    <Spinner
                        aria-label="Loading Button"
                        size={size}
                        theme={theme}
                        color={color || undefined}
                    ></Spinner>
                </div>
            ) : (
                children && children
            )}
        </>
    );
}

export { LoadingCont };
