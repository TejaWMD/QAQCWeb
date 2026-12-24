import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Plus, Trash2 } from "lucide-react";
import { deleteWarehouseRackSafely } from "@/lib/deleteIntegrity";

const FIELD = "bg-white border-[#E2E8F0] text-[#0F294A] min-h-[44px] sm:min-h-[40px]";

// Rack locations used by the receiving form. Inactive racks are kept for history
// but no longer offered when keying in goods.
export default function RackSettingsCard() {
  const [racks, setRacks] = useState([]);
  const [code, setCode] = useState("");
  const [zone, setZone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    try {
      const page = await base44.entities.WarehouseRack.filter({}, { sort: "rack_code", limit: 500, throwOnError: true });
      setRacks(page.items || []);
    } catch (e) {
      setError(e?.message || "Could not load racks.");
    }
  };

  useEffect(() => {
    load();
    let timer = null;
    const unsub = base44.entities.WarehouseRack.subscribe(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => load(), 300);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsub?.();
    };
  }, []);

  const add = async () => {
    if (busy) return;
    const cleanCode = code.trim();
    if (!cleanCode) return setError("Rack code is required.");
    const exists = racks.some((r) => String(r.rack_code || "").trim().toLowerCase() === cleanCode.toLowerCase());
    if (exists) return setError(`Rack "${cleanCode}" already exists.`);
    setBusy(true);
    setError("");
    try {
      await base44.entities.WarehouseRack.create({ rack_code: cleanCode, zone: zone.trim(), status: "Active" });
      setCode("");
      setZone("");
      toast.success(`Rack "${cleanCode}" added.`);
      await load();
    } catch (e) {
      const msg = e?.message || "Could not add the rack.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (rack) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const nextStatus = rack.status === "Active" ? "Inactive" : "Active";
      await base44.entities.WarehouseRack.update(rack.id, { status: nextStatus });
      toast.success(`Rack "${rack.rack_code}" set to ${nextStatus}.`);
      await load();
    } catch (e) {
      const msg = e?.message || "Could not update rack status.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (rack) => {
    if (busy) return;
    if (!window.confirm(`Remove rack "${rack.rack_code}"?`)) return;
    setBusy(true);
    setError("");
    try {
      const res = await deleteWarehouseRackSafely(rack);
      if (res.action === "deactivated") {
        const msg = `Rack "${rack.rack_code}" is used by ${res.refCount} item(s) — set Inactive instead.`;
        setError(msg);
        toast.info(msg);
      } else {
        toast.success(`Rack "${rack.rack_code}" removed.`);
      }
      await load();
    } catch (e) {
      const msg = e?.message || "Could not remove the rack.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row gap-2.5">
        <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Rack code (e.g. A-01-1)" className={FIELD} />
        <Input value={zone} onChange={(e) => setZone(e.target.value)} placeholder="Zone (e.g. Dry Store)" className={FIELD} />
        <Button onClick={add} disabled={busy} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-[#0F294A] hover:bg-[#193B68] text-white shrink-0">
          <Plus className="w-4 h-4 mr-1" /> Add rack
        </Button>
      </div>
      {error && <p className="text-xs text-rose-600">{error}</p>}

      <div className="divide-y divide-[#E2E8F0] rounded-lg border border-[#E2E8F0]">
        {racks.length === 0 && <p className="px-3 py-6 text-center text-sm text-[#64748B]">No racks yet.</p>}
        {racks.map((rack) => (
          <div key={rack.id} className="flex items-center justify-between gap-2.5 px-3.5 py-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-3 flex-1 min-w-0">
              <span className="text-sm font-medium text-[#0F294A] sm:w-28 shrink-0 break-words">{rack.rack_code}</span>
              <span className="text-xs sm:text-sm text-[#64748B] flex-1 min-w-0 truncate">{rack.zone || "—"}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => toggle(rack)}
                disabled={busy}
                className={`min-h-[36px] text-xs font-medium px-2.5 py-1 rounded-md border ${rack.status === "Active" ? "border-emerald-300 text-emerald-700" : "border-[#E2E8F0] text-[#64748B]"}`}
              >
                {rack.status || "Active"}
              </button>
              <button
                type="button"
                onClick={() => remove(rack)}
                disabled={busy}
                aria-label={`Remove rack ${rack.rack_code}`}
                className="min-w-[40px] min-h-[40px] text-rose-600 hover:bg-[#F1F5F9] rounded-md flex items-center justify-center"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}