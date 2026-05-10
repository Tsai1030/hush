import { cn } from "@/lib/utils/cn";

interface WordmarkProps {
  size?: "sm" | "md" | "lg" | "xl";
  showTag?: boolean;
  className?: string;
}

const SIZE_CLASS: Record<NonNullable<WordmarkProps["size"]>, string> = {
  sm: "h-10",
  md: "h-16",
  lg: "h-24",
  xl: "h-36",
};

export function Wordmark({ size = "md", showTag = true, className }: WordmarkProps) {
  return (
    <span
      className={cn("inline-flex select-none items-center gap-2", className)}
      title="hush — end-to-end encrypted"
    >
      <img
        src="/icons/logo-removebg-preview.png"
        alt="hush"
        className={cn(SIZE_CLASS[size], "w-auto")}
        style={{ filter: "var(--logo-filter)" }}
      />
      {showTag && (
        <span className="self-center pt-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-subtle">
          E2EE
        </span>
      )}
    </span>
  );
}
