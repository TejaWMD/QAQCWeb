import React, { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import CsvImportPanel from "@/components/import/CsvImportPanel";
import { DAILY_PACKAGING_IMPORT_ENTITIES, IMPORT_ENTITY_CONFIGS } from "@/lib/importEntityConfigs";

export default function DailyPackagingImportDialog({
  open,
  onOpenChange,
  defaultEntity = "ShiftLog",
  onImported,
}) {
  const configs = useMemo(
    () => IMPORT_ENTITY_CONFIGS.filter((c) => DAILY_PACKAGING_IMPORT_ENTITIES.includes(c.entity)),
    []
  );
  const [destination, setDestination] = useState(defaultEntity);

  useEffect(() => {
    if (open && defaultEntity) {
      setDestination(defaultEntity);
    }
  }, [open, defaultEntity]);

  const activeConfig = configs.find((c) => c.entity === destination) || configs[0];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] max-w-2xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-[#0F294A]">Import CSV — Daily Packaging Data</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#0F294A]">Destination *</label>
            <Select value={destination} onValueChange={setDestination}>
              <SelectTrigger className="bg-white border-[#E2E8F0] text-[#0F294A]">
                <SelectValue placeholder="Select destination..." />
              </SelectTrigger>
              <SelectContent>
                {configs.map((c) => (
                  <SelectItem key={c.entity} value={c.entity}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {activeConfig && (
            <CsvImportPanel
              key={activeConfig.entity}
              config={activeConfig}
              onImported={onImported}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
