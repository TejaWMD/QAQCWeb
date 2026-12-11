"use client";
import { Toaster as Sonner } from "sonner"

const Toaster = ({
  ...props
}) => {
  return (
    (<Sonner
      theme="light"
      position="top-right"
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-white group-[.toaster]:text-[#51426e] group-[.toaster]:border-2 group-[.toaster]:border-[#efd5b6] group-[.toaster]:rounded-2xl group-[.toaster]:shadow-xl",
          description: "group-[.toast]:text-[#aa907a]",
          actionButton:
            "group-[.toast]:bg-[#51426e] group-[.toast]:text-white group-[.toast]:rounded-full",
          cancelButton:
            "group-[.toast]:bg-[#efd5b6] group-[.toast]:text-[#51426e] group-[.toast]:rounded-full",
        },
      }}
      {...props} />)
  );
}

export { Toaster }
