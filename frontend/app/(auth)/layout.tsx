import { Wordmark } from "@/components/brand/wordmark";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-app px-6 py-12">
      <Wordmark size="xl" showTag={false} className="mb-2" />
      <p className="mb-8 text-xs uppercase tracking-[0.24em] text-ink-subtle">
        End-to-end encrypted
      </p>
      <div className="w-full max-w-md">{children}</div>
    </main>
  );
}
