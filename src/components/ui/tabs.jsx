import * as React from "react"
import * as TabsPrimitive from "@radix-ui/react-tabs"

import { cn } from "@/lib/utils"

const Tabs = TabsPrimitive.Root

const TabsList = React.forwardRef(({ className, ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    className={cn(
      "inline-flex w-full sm:w-auto max-w-full min-h-[46px] items-center justify-start sm:justify-center overflow-x-auto no-scrollbar rounded-2xl sm:rounded-full bg-[#efd5b6]/55 border border-[#efd5b6] p-1 text-[#51426e] gap-1",
      className
    )}
    {...props} />
))
TabsList.displayName = TabsPrimitive.List.displayName

const TabsTrigger = React.forwardRef(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      "inline-flex shrink-0 min-h-[38px] items-center justify-center whitespace-nowrap rounded-xl sm:rounded-full px-3.5 sm:px-4 py-2 text-sm font-semibold ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fab247] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 hover:text-[#51426e] hover:bg-white/60 data-[state=active]:bg-[#51426e] data-[state=active]:text-white data-[state=active]:font-bold data-[state=active]:shadow-sm",
      className
    )}
    {...props} />
))
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName

const TabsContent = React.forwardRef(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      "mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      className
    )}
    {...props} />
))
TabsContent.displayName = TabsPrimitive.Content.displayName

export { Tabs, TabsList, TabsTrigger, TabsContent }
