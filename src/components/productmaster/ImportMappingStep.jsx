import React from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { ArrowRight, Sparkles } from "lucide-react";
import { CUSTOM_TARGET, MAPPING_TARGETS, REQUIRED_TARGETS, mappedTargets } from "@/lib/productImportFlow";
import { selectClass, subtleButton, panelClass, labelClass } from "@/components/planning/styles";

const TARGETS = [...MAPPING_TARGETS, { key: CUSTOM_TARGET, label: "Keep as custom field" }];

// Column mapping: the target list holds every datasheet field.
export default function ImportMappingStep({ columns = [], mapping = {}, setMapping, onReset, saveMapping, setSaveMapping }) {
  const used = mappedTargets(mapping);
  const missingRequired = REQUIRED_TARGETS.filter((key) => !used.has(key));

  const setColumn = (index, value) => {
    const next = { ...mapping };
    if (!value || value === "ignore") delete next[index];
    else next[index] = value;
    setMapping(next);
  };

  return (
    <div className="space-y-3.5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <p className="text-sm text-[#64748B]">Match file columns to fields.</p>
        <Button type="button" variant="outline" onClick={onReset} className={`${subtleButton} min-h-[44px] sm:min-h-[40px] w-full sm:w-auto`}>
          <Sparkles className="w-4 h-4 mr-1.5" /> Auto-map
        </Button>
      </div>

      {missingRequired.length > 0 && (
        <p className="text-xs text-amber-700">
          Required: {missingRequired.map((key) => MAPPING_TARGETS.find((t) => t.key === key)?.label).join(", ")}
        </p>
      )}

      <div className={`${panelClass} divide-y divide-[#E2E8F0] max-h-[46vh] overflow-y-auto`}>
        {columns.map((column) => (
          <div key={column.index} className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-2.5 px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-sm text-[#0F294A] break-words">{column.label}</p>
              <p className="text-[11px] text-[#64748B]">Col {column.index + 1}</p>
            </div>
            <ArrowRight className="w-4 h-4 text-[#64748B] hidden sm:block shrink-0" />
            <Select value={mapping[column.index] || "ignore"} onValueChange={(v) => setColumn(column.index, v)}>
              <SelectTrigger className={`${selectClass} min-h-[44px] sm:min-h-[40px] w-full`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ignore">Ignore column</SelectItem>
                {TARGETS.map((target) => (
                  <SelectItem key={target.key} value={target.key}>{target.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ))}
      </div>

      <label className="flex items-center gap-2.5 text-xs text-[#64748B] min-h-[36px] cursor-pointer">
        <Checkbox checked={saveMapping} onCheckedChange={(v) => setSaveMapping(!!v)} />
        Remember mapping for matching files
      </label>
      <p className={labelClass}>Net filling and cartons/batch are auto-calculated.</p>
    </div>
  );
}