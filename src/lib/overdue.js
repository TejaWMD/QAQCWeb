import { base44 } from "@/api/base44Client";
import { todayStr } from "@/lib/warehouse";

// Any item past its due date automatically becomes "Overdue" so it shows up on
// the Attention Dashboard. Best-effort: entities the caller cannot read are skipped.
const SWEEP_ENTITIES = ["Task", "CAPA", "HACCPCheck", "QualityDefect", "HalalVerification", "StaffingRecord"];
const SWEEP_COOLDOWN_MS = 30_000;
let lastSweepAt = 0;
let sweepInFlight = null;

export const sweepOverdue = async (force = false) => {
  const now = Date.now();
  if (!force && now - lastSweepAt < SWEEP_COOLDOWN_MS) return 0;
  if (sweepInFlight) return sweepInFlight;

  const today = todayStr();
  sweepInFlight = Promise.all(
    SWEEP_ENTITIES.map(async (name) => {
      try {
        const openStatuses = name === "Task" ? ["Open", "Pending", "In Progress"] : ["Open", "In Progress"];
        const page = await base44.entities[name].filter(
          { status: { $in: openStatuses }, due_date: { $lt: today } },
          { limit: 200 }
        );
        const ids = (page.items || []).filter((r) => !r.deleted).map((r) => r.id);
        let updated = 0;
        for (let i = 0; i < ids.length; i += 150) {
          const res = await base44.entities[name].updateMany({ id: { $in: ids.slice(i, i + 150) } }, { $set: { status: "Overdue" } });
          updated += res?.updated || 0;
        }
        return updated;
      } catch (err) {
        // Skip an entity the caller cannot read, while logging unexpected failures for diagnosis.
        console.warn(`[overdue] Skipped overdue sweep for ${name}:`, err?.message || err);
        return 0;
      }
    })
  )
    .then((counts) => counts.reduce((sum, n) => sum + (Number(n) || 0), 0))
    .finally(() => {
      lastSweepAt = Date.now();
      sweepInFlight = null;
    });

  return sweepInFlight;
};