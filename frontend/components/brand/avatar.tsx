import { cn } from "@/lib/utils/cn";

interface AvatarProps {
  id: string;
  name: string;
  size?: "xs" | "sm" | "md" | "lg";
  online?: boolean;
  className?: string;
}

const SIZE_CLASS: Record<NonNullable<AvatarProps["size"]>, string> = {
  xs: "h-7 w-7 text-[11px]",
  sm: "h-9 w-9 text-xs",
  md: "h-11 w-11 text-sm",
  lg: "h-14 w-14 text-base",
};

const AVATAR_COLORS = [
  "oklch(64% 0.14 30)", // coral
  "oklch(60% 0.10 130)", // sage
  "oklch(64% 0.13 70)", // gold
  "oklch(58% 0.14 0)", // rose
  "oklch(48% 0.10 245)", // dusk
  "oklch(55% 0.14 315)", // plum
  "oklch(60% 0.12 200)", // teal
  "oklch(58% 0.13 50)", // terracotta
];

function colorForId(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function Avatar({ id, name, size = "md", online, className }: AvatarProps) {
  const initial = (name?.slice(0, 1) ?? "?").toUpperCase();
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-full font-semibold leading-none text-white select-none",
        SIZE_CLASS[size],
        className,
      )}
      style={{ background: colorForId(id) }}
    >
      {initial}
      {online && (
        <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-sidebar bg-presence" />
      )}
    </span>
  );
}
