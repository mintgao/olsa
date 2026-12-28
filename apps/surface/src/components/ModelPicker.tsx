"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronUp, Loader2, RefreshCw, Search } from "lucide-react";
import type { LLMProvider } from "@olsa/core";
import type { LiveModelOption } from "@olsa/gateway";
import { gatewayFetch } from "@/shell/gateway-client";

interface ModelPickerProps {
  provider: LLMProvider;
  baseUrl: string;
  apiKey: string;
  value: string;
  onChange: (modelId: string) => void;
}

function fmtContext(len?: number): string {
  if (!len) return "";
  return `${Math.round(len / 1000)}K`;
}

export default function ModelPicker({
  provider,
  baseUrl,
  apiKey,
  value,
  onChange,
}: ModelPickerProps) {
  const [models, setModels] = useState<LiveModelOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [healedNote, setHealedNote] = useState<string | null>(null);

  const loadModels = useCallback(async () => {
    const cleanUrl = baseUrl.trim();
    if (!cleanUrl && provider !== "anthropic") return;

    setLoading(true);
    setError(null);
    setHealedNote(null);

    try {
      const res = await gatewayFetch("models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          baseUrl: cleanUrl,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        models?: LiveModelOption[];
        recommendedId?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "拉取失败");
      }
      const nextModels = data.models || [];
      const recommendedId = data.recommendedId || "";
      setModels(nextModels);

      if (nextModels.length > 0 && recommendedId) {
        const exists = nextModels.some((m) => m.id === value.trim());
        if (!value.trim() || !exists) {
          const prev = value.trim();
          onChange(recommendedId);
          if (prev && prev !== recommendedId) {
            setHealedNote(`原模型 ${prev} 已不可用，已自动切至：${recommendedId}`);
          }
        }
      }
    } catch (err) {
      setModels([]);
      setError(err instanceof Error ? err.message : "暂无法拉取实时列表，可手动填写 Model ID");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, baseUrl, apiKey]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadModels();
    }, 350);
    return () => clearTimeout(timer);
  }, [loadModels]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const pool = q
      ? models.filter(
          (m) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)
        )
      : models;
    return pool.slice(0, 35);
  }, [models, search]);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
        <span className="flex items-center gap-1">
          模型 ID（实时拉取）
          {loading && <Loader2 className="h-3 w-3 animate-spin text-amber-400" />}
          {!loading && models.length > 0 && (
            <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] text-emerald-300">
              {models.length} 个可用
            </span>
          )}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadModels}
            disabled={loading}
            className="inline-flex items-center gap-1 text-[10.5px] text-amber-300/90 hover:text-amber-200 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            刷新列表
          </button>
          {models.length > 0 && (
            <button
              type="button"
              onClick={() => setListOpen((v) => !v)}
              className="inline-flex items-center gap-0.5 text-[10.5px] text-zinc-300"
            >
              {listOpen ? "收起" : "选模型"}
              {listOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            </button>
          )}
        </div>
      </div>

      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="自动拉取最新模型，或手填 Model / Endpoint ID"
        className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-amber-400/60"
      />

      {healedNote && (
        <p className="text-[10.5px] text-emerald-300">{healedNote}</p>
      )}
      {error && <p className="text-[10.5px] text-amber-300/80">{error}</p>}

      {listOpen && models.length > 0 && (
        <div className="rounded-xl border border-white/10 bg-zinc-950/90 p-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索模型名，例如 sonnet / gemini / gpt / deepseek…"
              className="w-full rounded-lg border border-white/8 bg-zinc-900 py-1.5 pl-8 pr-2.5 text-[11px] text-zinc-100 outline-none focus:border-amber-400/50"
            />
          </div>
          <div className="mt-2 max-h-44 space-y-1 overflow-y-auto">
            {filtered.map((m) => {
              const selected = m.id === value;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onChange(m.id);
                    setListOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                    selected
                      ? "bg-amber-400/20 text-amber-200"
                      : "text-zinc-300 hover:bg-white/6"
                  }`}
                >
                  <span className="truncate font-mono">{m.id}</span>
                  <span className="flex shrink-0 items-center gap-1 text-[10px] text-zinc-500">
                    {fmtContext(m.contextLength)}
                    {selected && <Check className="h-3 w-3 text-amber-400" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
