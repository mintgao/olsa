"use client";

import { BrainCircuit } from "lucide-react";
import type { MemoryUpdatedCard } from "@olsa/core";

export default function MemoryUpdatedPill({ card }: { card: MemoryUpdatedCard }) {
  return (
    <div className="my-2 flex items-center gap-2 rounded-xl border border-violet-400/25 bg-violet-500/10 px-3 py-2 text-xs text-violet-200">
      <BrainCircuit className="h-4 w-4 shrink-0 text-violet-300" />
      <div className="min-w-0">
        <span className="font-semibold text-violet-100">已记住（{card.section}）：</span>
        <span>{card.summary}</span>
      </div>
    </div>
  );
}
