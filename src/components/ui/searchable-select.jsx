import * as React from "react";
import { Check, ChevronsUpDown, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

function normalizeOptions(options = []) {
  const seen = new Set();
  const list = [];
  for (const opt of options) {
    if (!opt) continue;
    const item =
      typeof opt === "string"
        ? { value: opt, label: opt }
        : {
            value: String(opt.value ?? ""),
            label: String(opt.label ?? opt.value ?? ""),
            sublabel: opt.sublabel ? String(opt.sublabel) : undefined,
          };
    if (!item.value || seen.has(item.value)) continue;
    seen.add(item.value);
    list.push(item);
  }
  return list;
}

/**
 * Searchable dropdown backed by Popover + Command.
 * - Preserves any existing `value` even if it isn't in `options` (legacy records).
 * - Set `allowCustom` only when ad-hoc values (like new vendor lot numbers) should also be allowed.
 */
export function SearchableSelect({
  options = [],
  value = "",
  onValueChange = undefined,
  placeholder = "Select...",
  searchPlaceholder = "Search...",
  emptyText = "No matches found.",
  allowCustom = false,
  clearable = false,
  disabled = false,
  className = "",
  popoverClassName = "",
  showFullOptions = false,
  id = undefined,
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");

  const normalized = React.useMemo(() => normalizeOptions(options), [options]);
  const selected = React.useMemo(
    () => normalized.find((o) => o.value === value),
    [normalized, value]
  );

  const trimmedQuery = query.trim();
  const hasExactMatch = normalized.some(
    (o) =>
      o.value.toLowerCase() === trimmedQuery.toLowerCase() ||
      o.label.toLowerCase() === trimmedQuery.toLowerCase()
  );

  const pick = (nextVal) => {
    onValueChange?.(nextVal);
    setOpen(false);
    setQuery("");
  };

  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          title={selected ? selected.label : value || undefined}
          className={cn(
            "w-full justify-between font-medium h-10 px-3.5 rounded-2xl bg-white border-[#efd5b6] text-[#51426e] hover:bg-[#fdf8f1] hover:text-[#51426e]",
            !value && "text-[#aa907a]",
            className
          )}
        >
          <span className="truncate text-left flex-1">
            {selected ? selected.label : value || placeholder}
          </span>
          <span className="flex items-center gap-1 ml-2 shrink-0">
            {clearable && value && !disabled && (
              <span
                role="button"
                tabIndex={-1}
                aria-label="Clear selection"
                onClick={(e) => {
                  e.stopPropagation();
                  onValueChange?.("");
                }}
                className="rounded-full p-0.5 text-[#aa907a] hover:text-[#51426e] hover:bg-[#efd5b6]/60"
              >
                <X className="h-3.5 w-3.5" />
              </span>
            )}
            <ChevronsUpDown className="h-4 w-4 opacity-50" />
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className={cn(
          popoverClassName || "w-[--radix-popover-trigger-width] min-w-[220px]",
          "max-w-[calc(100vw-1.5rem)] p-0 bg-white border-2 border-[#efd5b6] text-[#51426e] shadow-xl rounded-2xl overflow-hidden"
        )}
      >
        <Command shouldFilter>
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder={searchPlaceholder}
            className="text-[#51426e]"
          />
          <CommandList
            onWheel={(e) => e.stopPropagation()}
            className="max-h-60 overflow-y-auto"
          >
            <CommandEmpty className="py-4 text-center text-xs text-[#aa907a]">
              {emptyText}
            </CommandEmpty>
            <CommandGroup>
              {normalized.map((opt) => (
                <CommandItem
                  key={opt.value}
                  value={`${opt.label} ${opt.value} ${opt.sublabel || ""}`}
                  onSelect={() => pick(opt.value)}
                  className={cn(
                    "text-[#51426e] cursor-pointer aria-selected:bg-[#f9ca76]/45 aria-selected:text-[#51426e]",
                    showFullOptions && "items-start py-2"
                  )}
                >
                  <Check
                    className={cn(
                      "mr-1.5 h-3.5 w-3.5 shrink-0 text-[#c48044]",
                      showFullOptions && "mt-0.5 self-start",
                      value === opt.value ? "opacity-100" : "opacity-0"
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className={cn(
                        "text-sm",
                        showFullOptions ? "whitespace-normal break-words leading-snug" : "truncate"
                      )}
                    >
                      {opt.label}
                    </div>
                    {opt.sublabel && (
                      <div
                        className={cn(
                          "text-[11px] text-[#aa907a]",
                          showFullOptions ? "whitespace-normal break-words leading-snug mt-0.5" : "truncate"
                        )}
                      >
                        {opt.sublabel}
                      </div>
                    )}
                  </div>
                </CommandItem>
              ))}
              {allowCustom && trimmedQuery && !hasExactMatch && (
                <CommandItem
                  value={`__custom__${trimmedQuery}`}
                  onSelect={() => pick(trimmedQuery)}
                  className="text-[#c48044] font-semibold cursor-pointer aria-selected:bg-[#f9ca76]/45"
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                  <span className="truncate text-sm">Use "{trimmedQuery}"</span>
                </CommandItem>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
