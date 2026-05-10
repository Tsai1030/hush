"use client";

const QUICK_REACTIONS = ["❤️", "👍", "😂", "🔥", "🎉", "😢", "😮", "👎"];

interface ReactionPickerProps {
  onPick: (emoji: string) => void;
  align?: "left" | "right";
}

export function ReactionPicker({ onPick, align = "left" }: ReactionPickerProps) {
  return (
    <div
      className={`absolute z-20 flex gap-1 rounded-full border border-line bg-bubble-peer p-1 shadow-hush-md ${
        align === "right" ? "right-0" : "left-0"
      } -top-10`}
    >
      {QUICK_REACTIONS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => onPick(emoji)}
          className="flex h-8 w-8 items-center justify-center rounded-full text-base transition-transform hover:scale-125 hover:bg-hover"
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}
