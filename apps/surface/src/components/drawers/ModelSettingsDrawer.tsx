"use client";

import { useEffect, useState } from "react";
import { Check, KeyRound, X } from "lucide-react";
import type { LLMProvider, MaskedLLMConfig } from "@olsa/core";
import { gatewayFetch } from "@/shell/gateway-client";
import ModelPicker from "../ModelPicker";

const PRESETS: Array<{
  id: string;
  name: string;
  provider: LLMProvider;
  baseUrl: string;
}> = [
  { id: "openrouter", name: "OpenRouter", provider: "openai-compatible", baseUrl: "https://openrouter.ai/api/v1" },
  { id: "deepseek", name: "DeepSeek", provider: "openai-compatible", baseUrl: "https://api.deepseek.com/v1" },
  { id: "ark", name: "火山方舟 Ark", provider: "openai-compatible", baseUrl: "https://ark.cn-beijing.volces.com/api/v3" },
  { id: "openai", name: "OpenAI", provider: "openai-compatible", baseUrl: "https://api.openai.com/v1" },
  { id: "gemini", name: "Gemini", provider: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai" },
  { id: "anthropic", name: "Claude 原生", provider: "anthropic", baseUrl: "https://api.anthropic.com" },
];

interface ModelSettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  onSaved: (llm: MaskedLLMConfig) => void;
}

export default function ModelSettingsDrawer({
  open,
  onClose,
  onSaved,
}: ModelSettingsDrawerProps) {
  const [provider, setProvider] = useState<LLMProvider>("openai-compatible");
  const [baseUrl, setBaseUrl] = useState("https://openrouter.ai/api/v1");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [existingPreview, setExistingPreview] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    gatewayFetch("config")
      .then((r) => r.json())
      .then((d: { llm?: MaskedLLMConfig }) => {
        if (!d.llm) return;
        setProvider(d.llm.provider);
        setBaseUrl(d.llm.baseUrl);
        setModel(d.llm.model);
        setExistingPreview(d.llm.apiKeyPreview);
      })
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await gatewayFetch("config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          llm: {
            provider,
            baseUrl,
            model,
            ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          },
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        llm?: MaskedLLMConfig;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.llm) {
        setError(data.error || "保存失败");
      } else {
        setApiKey("");
        setExistingPreview(data.llm.apiKeyPreview);
        onSaved(data.llm);
        setSavedNotice(true);
        setTimeout(() => setSavedNotice(false), 1600);
      }
    } catch {
      setError("网络请求失败");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-sm">
      <div className="animate-sheet-up max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-white/10 bg-[#14161b] px-4 pb-[calc(1rem+var(--safe-bottom))] pt-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/8 pb-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-amber-400" />
            <h2 className="text-[15px] font-semibold text-zinc-50">大脑模型配置（LLM）</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-white/8 p-1.5 text-zinc-300 active:bg-white/15"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2.5 text-[11px] leading-relaxed text-zinc-400">
          OLSA 不绑死任何一家大模型；密钥仅保存在本机 <code className="text-zinc-300">.data/olsa-config.json</code>（权限 600）。地图、口碑、酒店与个人兴趣插件请点击顶部「能力插槽」管理。
        </p>

        <div className="mt-3">
          <div className="text-[11px] font-medium text-zinc-300">模型提供商预设</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setProvider(p.provider);
                  setBaseUrl(p.baseUrl);
                  setModel("");
                }}
                className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
                  baseUrl === p.baseUrl && provider === p.provider
                    ? "border-amber-400/70 bg-amber-400/15 text-amber-200"
                    : "border-white/10 bg-white/5 text-zinc-300"
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3.5 space-y-2.5">
          <div>
            <label className="text-[11px] text-zinc-400">Base URL</label>
            <input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="mt-1 w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-amber-400/60"
            />
          </div>
          <ModelPicker
            provider={provider}
            baseUrl={baseUrl}
            apiKey={apiKey}
            value={model}
            onChange={setModel}
          />
          <div>
            <label className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>API Key</span>
              {existingPreview && (
                <span className="text-emerald-400">已配置：{existingPreview}</span>
              )}
            </label>
            <input
              type="password"
              placeholder={existingPreview ? "留空则保留现有 Key" : "sk-..."}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              className="mt-1 w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-amber-400/60"
            />
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            {error}
          </div>
        )}

        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-400 py-2.5 text-sm font-semibold text-zinc-950 active:bg-amber-300 disabled:opacity-60"
        >
          {savedNotice ? (
            <>
              <Check className="h-4 w-4" /> 已保存并生效
            </>
          ) : saving ? (
            "保存中…"
          ) : (
            "保存模型配置"
          )}
        </button>
      </div>
    </div>
  );
}
