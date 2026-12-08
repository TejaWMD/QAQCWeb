"use client";
import { Toaster as Sonner } from "sonner"

const Toaster = ({
  ...props
}) => {
  return (
    (<Sonner
      theme="light"
      richColors
      position="top-right"
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-[#fffdf9] group-[.toaster]:text-[#51426e] group-[.toaster]:border-[#bfbcb4] group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-[#756256]",
          actionButton:
            "group-[.toast]:bg-[#51426e] group-[.toast]:text-[#fffdf9]",
          cancelButton:
            "group-[.toast]:bg-[#efd5b6] group-[.toast]:text-[#51426e]",
        },
      }}
      {...props} />)
  );
}

export { Toaster }
