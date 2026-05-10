"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

interface VoiceRecorderProps {
  onRecorded: (file: File) => void;
  onCancel: () => void;
}

export function VoiceRecorder({ onRecorded, onCancel }: VoiceRecorderProps) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      stopStream();
      if (tickRef.current) clearInterval(tickRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function stopStream() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }

  async function start() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = pickAudioMime();
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stopStream();
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType });
        if (blob.size === 0) {
          setError("沒有錄到聲音，請確認麥克風權限與輸入裝置後再試一次。");
          chunksRef.current = [];
          return;
        }
        const blobMime = blob.type || "audio/webm";
        const ext = blobMime.includes("ogg") ? "ogg" : blobMime.includes("mp4") ? "m4a" : "webm";
        const file = new File([blob], `voice-${Date.now()}.${ext}`, { type: blobMime });
        onRecorded(file);
      };
      // timeslice forces periodic dataavailable events so we still capture audio
      // even when the user stops recording quickly.
      recorder.start(1000);
      setRecording(true);
      setSeconds(0);
      tickRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "麥克風存取失敗");
    }
  }

  function stop() {
    recorderRef.current?.stop();
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
    setRecording(false);
  }

  function cancel() {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.onstop = () => stopStream();
      recorderRef.current.stop();
    } else {
      stopStream();
    }
    if (tickRef.current) clearInterval(tickRef.current);
    onCancel();
  }

  return (
    <div className="absolute bottom-16 left-2 right-2 z-10 flex items-center gap-3 rounded-card border border-line bg-bubble-peer p-3 shadow-hush-md">
      <span
        className={`h-3 w-3 rounded-full ${recording ? "bg-danger animate-pulse" : "bg-line"}`}
      />
      <span className="text-sm tabular-nums text-ink">
        {recording ? `錄音中 ${seconds}s` : "按開始錄音"}
      </span>
      {error && <span className="text-sm text-danger">{error}</span>}
      <div className="flex-1" />
      {!recording ? (
        <>
          <Button type="button" variant="secondary" size="sm" onClick={cancel}>
            取消
          </Button>
          <Button type="button" size="sm" onClick={() => void start()}>
            開始錄音
          </Button>
        </>
      ) : (
        <>
          <Button type="button" variant="secondary" size="sm" onClick={cancel}>
            放棄
          </Button>
          <Button type="button" size="sm" onClick={stop}>
            送出
          </Button>
        </>
      )}
    </div>
  );
}

function pickAudioMime(): string | null {
  const candidates = ["audio/webm", "audio/ogg", "audio/mp4"];
  for (const m of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) return m;
  }
  return null;
}
