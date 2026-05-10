"use client";

import { STICKER_PACK } from "@/lib/stickers";

interface StickerPickerProps {
  onPick: (stickerId: string) => void;
  onClose: () => void;
}

export function StickerPicker({ onPick, onClose }: StickerPickerProps) {
  return (
    <div className="absolute bottom-16 left-2 z-10 flex w-72 flex-col gap-2 rounded-card border border-line bg-bubble-peer p-3 shadow-hush-md">
      <div className="flex items-center justify-between text-xs text-ink-muted">
        <span>選擇貼圖</span>
        <button type="button" onClick={onClose} className="hover:text-ink">
          關閉
        </button>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {STICKER_PACK.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => {
              onPick(s.id);
              onClose();
            }}
            className="flex aspect-square items-center justify-center rounded-lg p-2 transition-colors hover:bg-hover"
            title={s.label}
          >
            <img src={s.url} alt={s.label} className="h-full w-full" />
          </button>
        ))}
      </div>
    </div>
  );
}
