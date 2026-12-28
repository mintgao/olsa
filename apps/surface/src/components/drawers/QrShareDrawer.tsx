"use client";

import { useEffect, useState } from "react";
import { Check, Copy, QrCode, Smartphone, X } from "lucide-react";
import { gatewayFetch } from "@/shell/gateway-client";

interface QrShareDrawerProps {
  open: boolean;
  onClose: () => void;
}

export default function QrShareDrawer({ open, onClose }: QrShareDrawerProps) {
  const [info, setInfo] = useState<{
    url: string | null;
    gatewayUrl?: string | null;
    qrSvg: string | null;
  }>({
    url: null,
    gatewayUrl: null,
    qrSvg: null,
  });
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    gatewayFetch("mobile-access")
      .then((r) => r.json())
      .then((d: { url: string | null; gatewayUrl?: string | null; qrSvg: string | null }) =>
        setInfo(d)
      )
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  const copyLink = () => {
    if (!info.url) return;
    navigator.clipboard?.writeText(info.url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-sm">
      <div className="animate-sheet-up w-full max-w-md rounded-t-3xl border border-white/10 bg-[#14161b] px-4 pb-[calc(1rem+var(--safe-bottom))] pt-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/8 pb-3">
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-amber-400" />
            <h2 className="text-[15px] font-semibold text-zinc-50">手机扫码体验 OLSA Surface</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-white/8 p-1.5 text-zinc-300 active:bg-white/15"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex flex-col items-center text-center">
          {info.qrSvg ? (
            <div
              className="h-52 w-52 overflow-hidden rounded-2xl bg-white p-2 shadow-xl [&>svg]:h-full [&>svg]:w-full"
              dangerouslySetInnerHTML={{ __html: info.qrSvg }}
            />
          ) : (
            <div className="flex h-44 w-44 items-center justify-center rounded-2xl border border-dashed border-white/15 bg-zinc-900 p-4 text-xs text-zinc-400">
              正在生成二维码…
            </div>
          )}

          {info.url && (
            <>
              <p className="mt-3 break-all rounded-xl bg-black/30 px-3 py-2 font-mono text-[10.5px] text-zinc-300">
                {info.url}
              </p>
              <button
                type="button"
                onClick={copyLink}
                className="mt-2.5 flex items-center gap-1.5 rounded-full border border-white/12 bg-white/6 px-4 py-1.5 text-xs text-zinc-100 active:bg-white/15"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "已复制链接" : "复制专属访问链接"}
              </button>
            </>
          )}

          <div className="mt-4 flex items-start gap-2 rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2.5 text-left text-[11px] text-zinc-400">
            <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>
              同一局域网下手机扫码即开（自动写入 30 天安全令牌）；iOS Safari 点「分享 → 添加到主屏幕」即可变成全屏独立 App。
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
