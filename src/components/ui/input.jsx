import * as React from "react"

import { cn } from "@/lib/utils"

const Input = React.forwardRef(({ className, type, ...props }, ref) => {
  return (
    (<input
      type={type}
      className={cn(
        "flex min-h-[44px] sm:min-h-[40px] h-11 sm:h-10 w-full rounded-2xl border border-[#e6d6c3] bg-white px-4 py-2 text-base md:text-sm font-medium text-[#33274a] shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-semibold file:text-[#41335c] placeholder:text-[#7a665a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fab247]/50 disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      ref={ref}
      {...props} />)
  );
})
Input.displayName = "Input"

export { Input }
