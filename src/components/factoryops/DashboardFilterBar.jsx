import React from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Filter, RotateCcw } from "lucide-react";
import { productionLines } from "@/lib/shiftLogConstants";

export default function DashboardFilterBar({ date, shift, line, status, onChange, onReset }) {
  return (
    <div className="bg-white rounded-3xl border-2 border-[#efd5b6] p-3.5 sm:px-5 sm:py-3.5 grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-3 shadow-sm">
      <div className="hidden lg:flex items-center justify-center w-9 h-9 rounded-2xl bg-[#f9ca76]/45 text-[#51426e] shrink-0">
        <Filter className="w-4 h-4" />
      </div>
      <Input
        type="date"
        value={date}
        onChange={(e) => onChange("date", e.target.value)}
        aria-label="Filter by date"
        className="w-full lg:w-[175px] rounded-full bg-[#fdf7ef] border-[#e6d6c3] text-[#51426e] text-sm font-medium h-10 px-4"
      />
      <Select value={shift} onValueChange={(v) => onChange("shift", v)}>
        <SelectTrigger className="w-full lg:w-[165px] rounded-full bg-[#fdf7ef] border-[#e6d6c3] text-[#51426e] text-sm font-medium h-10 px-4">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Shifts</SelectItem>
          <SelectItem value="Morning">Shift A (Day)</SelectItem>
          <SelectItem value="Night">Shift B (Night)</SelectItem>
        </SelectContent>
      </Select>
      <Select value={line} onValueChange={(v) => onChange("line", v)}>
        <SelectTrigger className="w-full lg:w-[255px] rounded-full bg-[#fdf7ef] border-[#e6d6c3] text-[#51426e] text-sm font-medium h-10 px-4">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Lines</SelectItem>
          {productionLines.map((l) => (
            <SelectItem key={l} value={l}>{l}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={status} onValueChange={(v) => onChange("status", v)}>
        <SelectTrigger className="w-full lg:w-[160px] rounded-full bg-[#fdf7ef] border-[#e6d6c3] text-[#51426e] text-sm font-medium h-10 px-4">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Statuses</SelectItem>
          <SelectItem value="Open">Open</SelectItem>
          <SelectItem value="Overdue">Overdue</SelectItem>
          <SelectItem value="Verified">Verified</SelectItem>
        </SelectContent>
      </Select>
      <Button
        variant="ghost"
        size="icon"
        onClick={onReset}
        title="Reset filters"
        aria-label="Reset filters"
        className="justify-self-end lg:ml-auto h-10 w-10 rounded-full text-[#6e5c52] hover:text-[#51426e] hover:bg-[#f6e7d3]"
      >
        <RotateCcw className="w-4 h-4" />
      </Button>
    </div>
  );
}
