"use client";

import { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  PlugZap,
  Radar,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import type { CapabilityUpgradeCard, PluginStatusView } from "@olsa/core";

interface CapabilityUpgradeCardProps {
  card: CapabilityUpgradeCard;
  plugins: PluginStatusView[];
  sourcePrompt?: string;
  onConfigurePlugin: (pluginId: string) => void;
  onOpenWishlist?: () => void;
  onRerunWithNewCapability?: (prompt: string) => void;
  onDismissGap: (gapId: string) => void;
}

export default function CapabilityUpgradeCardView({
  card,
  plugins,
  sourcePrompt,
  onConfigurePlugin,
  onOpenWishlist,
  onRerunWithNewCapability,
  onDismissGap,
}: CapabilityUpgradeCardProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [hiddenGapIds, setHiddenGapIds] = useState<string[]>([]);

  const visibleSuggestions = card.suggestions.filter(
    (s) => !hiddenGapIds.includes(s.gapId)
  );
  if (visibleSuggestions.length === 0) return null;

  const isPluginNowReady = (pluginId: string) =>
    plugins.some((p) => p.manifest.id === pluginId && p.ready);

  return (
    <div className="mt-2 overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-lg">
      {/* Subtle Header */}
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#FF4D2A]/15 text-[#FF4D2A]">
            <Radar className="h-3 w-3" />
          </span>
          <span className="truncate text-[11.5px] font-medium text-zinc-200">
            OLSA 能力自省 · 补齐 {visibleSuggestions.length} 项能力可让这类回答显著跃迁
          </span>
          <span className="shrink-0 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[9.5px] font-medium text-zinc-300">
            {card.mode === "hybrid_semantic" ? "语义复盘" : "规则诊断"}
          </span>
        </div>
        <span className="shrink-0 text-zinc-500">
          {collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
        </span>
      </button>

      {!collapsed && (
        <div className="space-y-2 border-t border-zinc-800/80 px-3.5 pb-3 pt-2.5">
          {card.turnReflection && (
            <p className="rounded-lg border border-zinc-800 bg-[#09090B] px-2.5 py-1.5 text-[11px] leading-relaxed text-zinc-300">
              {card.turnReflection}
            </p>
          )}
          {visibleSuggestions.map((s) => {
            const nowReady =
              s.installKind === "builtin_configure" && isPluginNowReady(s.targetPluginId);

            return (
              <div
                key={s.gapId}
                className="rounded-xl border border-zinc-800 bg-[#09090B] p-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md border border-[#FF4D2A]/35 bg-[#FF4D2A]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#FF866B]">
                      {s.pillarLabel}
                    </span>
                    <span className="text-[12px] font-semibold text-zinc-100">
                      {s.targetPluginName}
                    </span>
                  </div>
                  <button
                    type="button"
                    title="以后不再针对此类缺口提醒"
                    onClick={() => {
                      setHiddenGapIds((prev) => [...prev, s.gapId]);
                      onDismissGap(s.gapId);
                    }}
                    className="shrink-0 rounded p-0.5 text-zinc-500 hover:bg-white/6 hover:text-zinc-300"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
                  <span className="font-medium text-zinc-300">本轮短板：</span>
                  {s.gapSummary}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-emerald-300/90">
                  <span className="font-medium text-emerald-200">补齐后：</span>
                  {s.upgradeBenefit}
                </p>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {s.installKind === "builtin_configure" ? (
                    nowReady ? (
                      <>
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-1 text-[10.5px] font-medium text-emerald-300">
                          <Sparkles className="h-3 w-3" />
                          已接入生效
                        </span>
                        {sourcePrompt && onRerunWithNewCapability && (
                          <button
                            type="button"
                            onClick={() => onRerunWithNewCapability(sourcePrompt)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#FF4D2A] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#ff5e3d]"
                          >
                            <RefreshCw className="h-3 w-3" />
                            用新能力重跑这一题
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onConfigurePlugin(s.targetPluginId)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#FAFAFA] px-2.5 py-1 text-[11px] font-semibold text-[#09090B] hover:bg-zinc-200 active:scale-95"
                      >
                        <PlugZap className="h-3 w-3" />
                        立即接入 · {s.targetPluginName}
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenWishlist?.()}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[10.5px] font-medium text-zinc-200 hover:border-zinc-500"
                    >
                      <Sparkles className="h-3 w-3 text-[#FF4D2A]" />
                      已记入进化清单 · 社区待建插件
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setHiddenGapIds((prev) => [...prev, s.gapId]);
                      onDismissGap(s.gapId);
                    }}
                    className="ml-auto text-[10.5px] text-zinc-500 hover:text-zinc-300"
                  >
                    暂不提醒
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
