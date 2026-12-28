"use client";

import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Wrench,
} from "lucide-react";
import type { ToolActivity } from "@olsa/core";
import type { SurfacePlugin } from "./types";

export interface ToolTracePluginProps {
  tools: ToolActivity[];
}

function CollapsibleToolTrace({ tools }: ToolTracePluginProps) {
  const [expanded, setExpanded] = useState(false);

  if (tools.length === 0) return null;

  const running = tools.filter((t) => t.status === "running");
  const errors = tools.filter((t) => t.status === "error");
  const doneCount = tools.filter((t) => t.status === "done").length;
  const isRunning = running.length > 0;

  return (
    <div className="my-1">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
          isRunning
            ? "border-[#FF4D2A]/50 bg-[#FF4D2A]/10 text-zinc-100"
            : errors.length > 0
            ? "border-zinc-700 bg-zinc-900 text-zinc-300"
            : "border-zinc-800 bg-[#111114] text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
        }`}
      >
        {isRunning ? (
          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#FF4D2A]" />
        ) : errors.length > 0 ? (
          <AlertCircle className="h-3 w-3 shrink-0 text-[#FF4D2A]" />
        ) : (
          <Wrench className="h-3 w-3 shrink-0 text-zinc-400" />
        )}
        <span className="truncate">
          {isRunning
            ? `正在核验：${running[running.length - 1].label}（${doneCount}/${tools.length}）`
            : `已完成 ${tools.length} 次检索核验${
                errors.length > 0 ? `（${errors.length} 项降级）` : ""
              }`}
        </span>
        {expanded ? (
          <ChevronUp className="h-3 w-3 shrink-0" />
        ) : (
          <ChevronDown className="h-3 w-3 shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="mt-1.5 flex flex-wrap gap-1.5 rounded-xl border border-white/8 bg-black/25 p-2">
          {tools.map((t) => (
            <div
              key={t.id}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] ${
                t.status === "running"
                  ? "border-amber-400/35 bg-amber-500/10 text-amber-200"
                  : t.status === "error"
                  ? "border-red-400/35 bg-red-500/10 text-red-200"
                  : "border-emerald-400/20 bg-emerald-500/8 text-emerald-200"
              }`}
            >
              {t.status === "running" ? (
                <Loader2 className="h-2.5 w-2.5 animate-spin" />
              ) : t.status === "error" ? (
                <AlertCircle className="h-2.5 w-2.5" />
              ) : (
                <CheckCircle2 className="h-2.5 w-2.5" />
              )}
              <span>{t.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ExpandedToolTrace({ tools }: ToolTracePluginProps) {
  if (tools.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {tools.map((t) => (
        <div
          key={t.id}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${
            t.status === "running"
              ? "border-amber-400/35 bg-amber-500/10 text-amber-200"
              : t.status === "error"
              ? "border-red-400/35 bg-red-500/10 text-red-200"
              : "border-emerald-400/25 bg-emerald-500/10 text-emerald-200"
          }`}
        >
          {t.status === "running" ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : t.status === "error" ? (
            <AlertCircle className="h-3 w-3" />
          ) : (
            <CheckCircle2 className="h-3 w-3" />
          )}
          <span>{t.label}</span>
        </div>
      ))}
    </div>
  );
}

export const collapsibleToolTracePlugin: SurfacePlugin<ToolTracePluginProps> = {
  manifest: {
    id: "surface.trace.collapsible",
    slot: "ui.tool_trace",
    name: "克制折叠条（推荐）",
    shortName: "折叠过程条",
    version: "0.1.0",
    badge: "默认",
    description: "运行中显示实时检索进度，完成后自动收折为 1 行「已完成 N 次检索核验 ▾」，点击可随时展开明细。",
  },
  render: (props) => <CollapsibleToolTrace {...props} />,
};

export const expandedToolTracePlugin: SurfacePlugin<ToolTracePluginProps> = {
  manifest: {
    id: "surface.trace.expanded",
    slot: "ui.tool_trace",
    name: "平铺胶囊明细",
    shortName: "展开胶囊",
    version: "0.1.0",
    description: "将每一轮所有工具调用完整平铺展示在回复上方，适合深度观察检索路径。",
  },
  render: (props) => <ExpandedToolTrace {...props} />,
};
