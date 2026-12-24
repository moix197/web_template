import {
  CircleCheck,
  Info,
  LoaderCircle,
  OctagonX,
  TriangleAlert,
} from "lucide-react"
import { useTheme } from "next-themes"
import { Toaster as Sonner, toast } from "sonner"

type ToasterProps = React.ComponentProps<typeof Sonner>

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      // Unchecked: next-themes types `theme` as string; it only holds light/dark/system.
      theme={theme as ToasterProps["theme"]}
      className="toaster group pointer-events-auto [&_[data-sonner-toast]]:pointer-events-auto"
      closeButton
      icons={{
        success: <CircleCheck className="h-4 w-4" />,
        info: <Info className="h-4 w-4" />,
        warning: <TriangleAlert className="h-4 w-4" />,
        error: <OctagonX className="h-4 w-4" />,
        loading: <LoaderCircle className="h-4 w-4 animate-spin" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-primary group-[.toaster]:text-secondary group-[.toaster]:border-fourth group-[.toaster]:shadow-lg",
          description: "group-[.toast]:opacity-80",
          actionButton:
            "group-[.toast]:bg-third group-[.toast]:text-third-text",
          cancelButton:
            "group-[.toast]:bg-fourth group-[.toast]:text-secondary",
          // Important: sonner's own stylesheet is not in a cascade layer, so it beats plain utilities.
          // White needs the strong green; dark mode's light green needs dark text (primary).
          success:
            "!bg-success-strong !text-white !border-success-strong dark:!bg-success dark:!text-primary [&_[data-description]]:!text-inherit [&_[data-description]]:!opacity-100 [&_[data-cancel]]:!bg-transparent [&_[data-cancel]]:!text-inherit [&_[data-cancel]]:!border [&_[data-cancel]]:!border-current",
          error:
            "!bg-error !text-white !border-error-strong [&_[data-description]]:!text-white [&_[data-description]]:!opacity-100",
          closeButton:
            "!left-auto !right-0 !translate-x-1/3 !-translate-y-1/3 group-[.toast]:bg-primary group-[.toast]:border-fourth group-[.toast]:text-secondary hover:group-[.toast]:bg-fourth",
        },
      }}
      {...props}
    />
  )
}

// Exported with the toaster: a `toast` from another installed copy of sonner reaches no toaster
export { Toaster, toast }
