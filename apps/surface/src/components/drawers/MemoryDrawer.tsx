"use client";

import { useEffect, useState } from "react";
import { BrainCircuit, Check, PlugZap, X } from "lucide-react";
import { gatewayFetch } from "@/shell/gateway-client";

interface MemoryDrawerProps {
  open: boolean;
  onClose: () => void;
  onOpenSocialImport: () => void;
}

export default function MemoryDrawer({
  open,
  onClose,
  onOpenSocialImport,
}: MemoryDrawerProps) {
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!open) return;
    gatewayFetch("profile")
      .then((r) => r.json())
      .then((d: { content?: string }) => {
        if (typeof d.content === "string") setContent(d.content);
      })
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await gatewayFetch("profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });
      if (res.ok) {
        setSaved(true);
        setTimeout(() => setSaved(false), 1600);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-sm">
      <div className="animate-sheet-up flex max-h-[88vh] w-full max-w-md flex-col rounded-t-3xl border border-white/10 bg-[#14161b] px-4 pb-[calc(1rem+var(--safe-bottom))] pt-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/8 pb-3">
          <div className="flex items-center gap-2">
            <BrainCircuit className="h-4 w-4 text-violet-400" />
            <h2 className="text-[15px] font-semibold text-zinc-50">个人偏好记忆（Markdown）</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-white/8 p-1.5 text-zinc-300 active:bg-white/15"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2 text-[11px] text-zinc-400">
          由 <code className="text-zinc-300">olsa.context.taste-profile</code> 插件挂载。纯本地保存，写入你的会籍、忌口、预算线与步行节奏。
        </p>

        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenSocialImport();
          }}
          className="mt-2.5 flex items-center justify-between rounded-xl border border-indigo-400/25 bg-indigo-500/10 px-3 py-2 text-left text-[11px] text-indigo-200 hover:bg-indigo-500/15"
        >
          <span>想导入小红书 / 抖音 / TikTok 收藏清单？</span>
          <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-indigo-100">
            <PlugZap className="h-3 w-3" /> 去导入
          </span>
        </button>

        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          className="mt-3 min-h-[260px] flex-1 resize-none rounded-xl border border-white/10 bg-zinc-900 p-3 font-mono text-xs leading-relaxed text-zinc-100 outline-none focus:border-violet-400/60"
        />

        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-violet-500 py-2.5 text-sm font-semibold text-white active:bg-violet-400 disabled:opacity-60"
        >
          {saved ? (
            <>
              <Check className="h-4 w-4" /> 已保存记忆
            </>
          ) : saving ? (
            "正在保存…"
          ) : (
            "保存个人档案"
          )}
        </button>
      </div>
    </div>
  );
}
