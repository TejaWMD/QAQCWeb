import React from 'react';
import { Loader2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog';

export default function EcomSkipPackerDialog({ open, busy, onOpenChange, onConfirm }) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <AlertDialogContent className="max-w-sm w-[calc(100%-2rem)] rounded-2xl bg-[#111827] border border-[#1e293b] text-slate-100">
        <AlertDialogHeader className="text-center sm:text-center">
          <AlertDialogTitle className="text-lg font-bold text-white">
            Skip packer assignment?
          </AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-slate-400">
            This order will be saved without a packer. You can still assign one later.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <AlertDialogFooter className="flex flex-col gap-2 sm:flex-row sm:gap-2 sm:space-x-0">
          <AlertDialogCancel
            disabled={busy}
            className="w-full h-12 mt-0 text-sm font-semibold rounded-xl bg-[#131926] border-[#1e293b] text-slate-200 hover:bg-[#1e2740] hover:text-white"
          >
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            onClick={(e) => {
              e.preventDefault();
              onConfirm();
            }}
            className="w-full h-12 text-sm font-semibold rounded-xl bg-amber-600 text-white hover:bg-amber-500"
          >
            {busy ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Saving...
              </>
            ) : (
              'Skip anyway'
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
