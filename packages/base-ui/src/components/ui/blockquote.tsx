import * as React from "react"
import { cn } from "../../lib/utils"

export interface BlockquoteProps extends React.BlockquoteHTMLAttributes<HTMLQuoteElement> {}

const Blockquote = React.forwardRef<HTMLQuoteElement, BlockquoteProps>(
  ({ className, ...props }, ref) => {
    return (
      <blockquote
        ref={ref}
        className={cn(
          "border-l-4 border-muted-foreground pl-4 italic text-muted-foreground",
          className
        )}
        {...props}
      />
    )
  }
)
Blockquote.displayName = "Blockquote"

export { Blockquote }
