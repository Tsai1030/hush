"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { authApi } from "@/lib/api/auth";
import { setRecoveryKey } from "@/lib/chat/recovery-key";
import { bytesToBase64 } from "@/lib/crypto/encoding";
import {
  RECOVERY_KDF_PARAMS,
  deriveRecoveryKey,
  encryptVerifier,
  generateRecoveryPhrase,
  generateRecoverySalt,
  uuidToBytes,
} from "@/lib/crypto/recovery";
import { useAuthStore } from "@/stores/auth-store";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const CONFIRMATION_POSITIONS = 3;

export default function RecoveryPage() {
  const router = useRouter();
  const accessToken = useAuthStore((s) => s.accessToken);
  const userId = useAuthStore((s) => s.userId);
  const recoverySetupComplete = useAuthStore((s) => s.recoverySetupComplete);
  const markRecoveryComplete = useAuthStore((s) => s.markRecoveryComplete);

  useEffect(() => {
    if (!accessToken || !userId) {
      router.replace("/login");
    } else if (recoverySetupComplete) {
      router.replace("/");
    }
  }, [accessToken, userId, recoverySetupComplete, router]);

  const phrase = useMemo(() => generateRecoveryPhrase(), []);
  const words = useMemo(() => phrase.split(" "), [phrase]);
  const challenges = useMemo(() => pickChallengePositions(words.length), [words.length]);

  const [stage, setStage] = useState<"display" | "confirm" | "submitting">("display");
  const [acknowledged, setAcknowledged] = useState(false);
  const [answers, setAnswers] = useState<string[]>(() =>
    Array(CONFIRMATION_POSITIONS).fill(""),
  );
  const [error, setError] = useState<string | null>(null);

  if (!accessToken || !userId) return null;

  const allAnswersCorrect = challenges.every((position, idx) => {
    const expected = words[position - 1];
    return answers[idx]?.trim().toLowerCase() === expected;
  });

  async function handleConfirm() {
    if (!allAnswersCorrect) {
      setError("輸入的單字不正確，請對照上一步重新輸入。");
      return;
    }

    setStage("submitting");
    setError(null);
    try {
      const salt = generateRecoverySalt();
      const recoveryKey = await deriveRecoveryKey(phrase, salt, RECOVERY_KDF_PARAMS);
      const verifierBlob = await encryptVerifier(recoveryKey, uuidToBytes(userId!));

      await authApi.setupRecovery(
        {
          kdf_salt: bytesToBase64(salt),
          kdf_params: { ...RECOVERY_KDF_PARAMS },
          verifier: bytesToBase64(verifierBlob),
        },
        accessToken!,
      );
      // Hold the derived key in memory so periodic backups can run without
      // forcing the user to re-enter the phrase.
      setRecoveryKey(recoveryKey);
      markRecoveryComplete();
      router.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "備份設定失敗，請重試。");
      setStage("confirm");
    }
  }

  if (stage === "display") {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="font-serif italic">抄寫你的恢復短語</CardTitle>
          <CardDescription>
            這 24 個英文單字是你訊息歷史的唯一鑰匙。請抄寫到紙上或密碼管理器中，
            <strong className="text-danger"> 弄丟就無法在新裝置還原訊息歷史</strong>。
            不要截圖、不要存雲端筆記。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-card border border-line bg-input p-4 sm:grid-cols-3">
            {words.map((word, idx) => (
              <div
                key={`${idx}-${word}`}
                className="flex items-baseline gap-2 font-mono text-sm tabular-nums"
              >
                <span className="w-6 text-right text-ink-subtle">{idx + 1}.</span>
                <span className="text-ink">{word}</span>
              </div>
            ))}
          </div>
          <label className="flex items-start gap-3 text-sm text-ink-muted">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
            />
            <span>我已將以上 24 個單字抄寫保存，理解弄丟後將無法還原訊息。</span>
          </label>
        </CardContent>
        <CardFooter>
          <Button
            type="button"
            disabled={!acknowledged}
            onClick={() => setStage("confirm")}
            className="w-full"
          >
            下一步：確認
          </Button>
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-serif italic">確認你抄寫正確</CardTitle>
        <CardDescription>
          請從剛才那 24 個單字中，輸入指定位置的單字以確認你已正確抄寫。
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {challenges.map((position, idx) => (
          <div key={position} className="flex flex-col gap-2">
            <Label htmlFor={`word-${position}`}>第 {position} 個單字</Label>
            <Input
              id={`word-${position}`}
              value={answers[idx] ?? ""}
              onChange={(e) =>
                setAnswers((current) => current.map((value, i) => (i === idx ? e.target.value : value)))
              }
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </div>
        ))}
        {error && <p className="text-sm text-danger">{error}</p>}
      </CardContent>
      <CardFooter className="flex gap-3">
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            setStage("display");
            setError(null);
          }}
          className="flex-1"
        >
          上一步
        </Button>
        <Button
          type="button"
          onClick={handleConfirm}
          disabled={!allAnswersCorrect || stage === "submitting"}
          className="flex-1"
        >
          {stage === "submitting" ? "處理中…" : "完成備份"}
        </Button>
      </CardFooter>
    </Card>
  );
}

function pickChallengePositions(total: number): number[] {
  const positions = new Set<number>();
  while (positions.size < CONFIRMATION_POSITIONS) {
    positions.add(1 + Math.floor(Math.random() * total));
  }
  return [...positions].sort((a, b) => a - b);
}
