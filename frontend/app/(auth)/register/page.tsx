"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState } from "react";

import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { getStoredDeviceName, setStoredDeviceId } from "@/lib/device";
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

export default function RegisterPage() {
  const router = useRouter();
  const setSession = useAuthStore((s) => s.setSession);

  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError("兩次輸入的密碼不一致");
      return;
    }

    setSubmitting(true);
    try {
      const tokens = await authApi.register({
        email,
        password,
        display_name: displayName,
        device_name: getStoredDeviceName(),
      });
      setStoredDeviceId(tokens.device_id);
      setSession(tokens);
      router.replace("/recovery");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Register failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-serif italic">建立帳號</CardTitle>
        <CardDescription>所有訊息都會以你的裝置端對端加密。</CardDescription>
      </CardHeader>
      <form onSubmit={onSubmit}>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="displayName">顯示名稱</Label>
            <Input
              id="displayName"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={64}
              required
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="password">密碼（至少 8 字元）</Label>
            <Input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              required
              minLength={8}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="confirmPassword">確認密碼</Label>
            <Input
              id="confirmPassword"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              required
              minLength={8}
            />
          </div>
          {error && <p className="text-sm text-danger">{error}</p>}
        </CardContent>
        <CardFooter className="flex flex-col gap-3">
          <Button type="submit" disabled={submitting} className="w-full">
            {submitting ? "建立中…" : "建立帳號"}
          </Button>
          <p className="text-sm text-ink-muted">
            已有帳號？{" "}
            <Link
              href="/login"
              className="font-medium text-accent underline-offset-4 hover:underline"
            >
              直接登入
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
