"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState } from "react";

import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { getStoredDeviceId, getStoredDeviceName, setStoredDeviceId } from "@/lib/device";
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

export default function LoginPage() {
  const router = useRouter();
  const setSession = useAuthStore((s) => s.setSession);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const tokens = await authApi.login({
        email,
        password,
        device_id: getStoredDeviceId() ?? undefined,
        device_name: getStoredDeviceName(),
      });
      setStoredDeviceId(tokens.device_id);
      setSession(tokens);
      router.replace(tokens.recovery_setup_complete ? "/" : "/recovery");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Login failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-serif italic">歡迎回來</CardTitle>
        <CardDescription>使用註冊時的 email 與密碼登入。</CardDescription>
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
            <Label htmlFor="password">密碼</Label>
            <Input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
              minLength={8}
            />
          </div>
          {error && <p className="text-sm text-danger">{error}</p>}
        </CardContent>
        <CardFooter className="flex flex-col gap-3">
          <Button type="submit" disabled={submitting} className="w-full">
            {submitting ? "登入中…" : "登入"}
          </Button>
          <p className="text-sm text-ink-muted">
            還沒有帳號？{" "}
            <Link
              href="/register"
              className="font-medium text-accent underline-offset-4 hover:underline"
            >
              建立帳號
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
