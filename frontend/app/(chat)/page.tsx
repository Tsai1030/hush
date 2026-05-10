import { Wordmark } from "@/components/brand/wordmark";

export default function ChatHomePage() {
  return (
    <main className="flex h-full flex-col items-center justify-center gap-3 bg-chat px-6 py-12 text-center">
      <Wordmark size="xl" showTag={false} />
      <p className="font-serif text-base italic text-ink-muted">
        Pick a quiet conversation to begin.
      </p>
      <p className="text-xs text-ink-subtle">
        從左邊選一個對話，或從下方建立新對話 / 群組。
      </p>
    </main>
  );
}
