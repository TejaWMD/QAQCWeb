import React, { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Check, Pencil, X } from "lucide-react";
import { inputClass } from "@/components/planning/styles";

// A table cell that can be edited in place. Saves on Enter or blur.
export default function InlineCell({ value, display, type = "text", step, onSave, canEdit, placeholder = "—" }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => { setDraft(value ?? ""); }, [value]);

  const commit = async () => {
    if (!editing) return;
    setEditing(false);
    const next = type === "number" ? Number(draft || 0) : draft;
    if (String(next) === String(value ?? "")) return;
    setSaving(true);
    try {
      await onSave?.(next);
    } finally {
      setSaving(false);
    }
  };

  if (!canEdit) return <span>{display ?? (value || placeholder)}</span>;

  if (editing) {
    return (
      <div className="flex items-center gap-1">
        <Input
          autoFocus
          type={type}
          step={type === "number" ? (step ?? "any") : undefined}
          min={type === "number" ? "0" : undefined}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") { setDraft(value ?? ""); setEditing(false); }
          }}
          className={`${inputClass} min-h-[38px] sm:min-h-[32px] min-w-[96px] text-xs`}
        />
        <button
          type="button"
          aria-label="Save"
          onMouseDown={(e) => e.preventDefault()}
          onClick={commit}
          className="h-9 w-9 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md text-emerald-700 hover:text-[#0F294A] hover:bg-emerald-50 shrink-0"
        >
          <Check className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
        </button>
        <button
          type="button"
          aria-label="Cancel"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { setDraft(value ?? ""); setEditing(false); }}
          className="h-9 w-9 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md text-[#64748B] hover:text-[#0F294A] hover:bg-slate-100 shrink-0"
        >
          <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      disabled={saving}
      className="inline-flex items-center gap-1.5 min-h-[36px] py-1 text-left whitespace-nowrap hover:text-[#1D4ED8] group"
      title="Click to edit"
    >
      <span>{display ?? (value || placeholder)}</span>
      <Pencil className="w-3 h-3 opacity-40 sm:opacity-0 sm:group-hover:opacity-60 shrink-0" />
    </button>
  );
}