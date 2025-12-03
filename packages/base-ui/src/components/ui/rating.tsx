import * as React from "react"
import { Star } from "lucide-react"
import { cn } from "../../lib/utils"

export interface RatingProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: number
  max?: number
  size?: "sm" | "md" | "lg"
}

const sizeMap = {
  sm: "h-4 w-4",
  md: "h-5 w-5",
  lg: "h-6 w-6",
}

const Rating = React.forwardRef<HTMLDivElement, RatingProps>(
  ({ className, value = 5, max = 5, size = "md", ...props }, ref) => {
    return (
      <div ref={ref} className={cn("flex gap-1", className)} {...props}>
        {Array.from({ length: max }, (_, i) => (
          <Star
            key={i}
            className={cn(
              sizeMap[size],
              i < value
                ? "fill-yellow-400 text-yellow-400"
                : "fill-none text-gray-300"
            )}
          />
        ))}
      </div>
    )
  }
)
Rating.displayName = "Rating"

const RatingStar = () => {
  return <Star className="h-5 w-5 fill-yellow-400 text-yellow-400" />
}
RatingStar.displayName = "RatingStar"

export { Rating, RatingStar }
