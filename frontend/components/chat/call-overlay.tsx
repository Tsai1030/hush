"use client";

import {
  ExternalE2EEKeyProvider,
  type LocalTrackPublication,
  type RemoteParticipant,
  Room,
  RoomEvent,
  Track,
} from "livekit-client";
import { useEffect, useRef, useState } from "react";

import { callsApi } from "@/lib/api/calls";
import { getChatWebSocket } from "@/lib/ws/instance";
import { useAuthStore } from "@/stores/auth-store";
import { useCallStore } from "@/stores/call-store";
import { useChatStore } from "@/stores/chat-store";
import { Button } from "@/components/ui/button";

interface RemoteTile {
  identity: string;
  display_name: string;
  videoEl: HTMLVideoElement | null;
}

export function CallOverlay() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const profiles = useChatStore((s) => s.userProfiles);
  const active = useCallStore((s) => s.active);
  const setActiveToken = useCallStore((s) => s.setActiveToken);
  const endCall = useCallStore((s) => s.endCall);

  const roomRef = useRef<Room | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteContainerRef = useRef<HTMLDivElement>(null);
  const [remotes, setRemotes] = useState<RemoteParticipant[]>([]);
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(true);
  const [e2eeActive, setE2eeActive] = useState(false);

  useEffect(() => {
    if (!active || !accessToken) return;

    let cancelled = false;
    let room: Room | null = null;

    async function start() {
      try {
        const ticket = await callsApi.requestToken(accessToken!, active!.conversation_id);
        if (cancelled) return;
        setActiveToken(ticket.url, ticket.token);

        const e2eeConfig = active!.media_key
          ? await tryBuildE2EEConfig(active!.media_key)
          : null;

        room = new Room({
          adaptiveStream: true,
          dynacast: true,
          e2ee: e2eeConfig
            ? { keyProvider: e2eeConfig.keyProvider, worker: e2eeConfig.worker }
            : undefined,
        });
        roomRef.current = room;

        if (e2eeConfig) {
          try {
            await room.setE2EEEnabled(true);
            setE2eeActive(true);
          } catch (err) {
            console.warn("Failed to enable E2EE; continuing without:", err);
          }
        }

        room.on(RoomEvent.ParticipantConnected, () => {
          setRemotes(Array.from(room!.remoteParticipants.values()));
        });
        room.on(RoomEvent.ParticipantDisconnected, () => {
          setRemotes(Array.from(room!.remoteParticipants.values()));
        });
        room.on(RoomEvent.TrackSubscribed, (track, _pub, participant) => {
          attachRemoteTrack(participant, track);
          setRemotes(Array.from(room!.remoteParticipants.values()));
        });
        room.on(RoomEvent.TrackUnsubscribed, (track) => {
          track.detach().forEach((el) => el.remove());
        });
        room.on(RoomEvent.Disconnected, () => {
          if (!cancelled) endCall();
        });

        await room.connect(ticket.url, ticket.token);

        await room.localParticipant.setMicrophoneEnabled(true);
        if (active!.mode === "video") {
          await room.localParticipant.setCameraEnabled(true);
          attachLocalVideo(room);
        }

        if (!cancelled) {
          setRemotes(Array.from(room.remoteParticipants.values()));
          setConnecting(false);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "通話連線失敗");
          setConnecting(false);
        }
      }
    }

    void start();

    return () => {
      cancelled = true;
      room?.disconnect().catch(() => {
        /* ignore */
      });
      roomRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.conversation_id]);

  function attachLocalVideo(room: Room) {
    const pub = Array.from(room.localParticipant.videoTrackPublications.values()).find(
      (p) => p.track && p.track.source === Track.Source.Camera,
    ) as LocalTrackPublication | undefined;
    if (pub?.track && localVideoRef.current) {
      pub.track.attach(localVideoRef.current);
    }
  }

  function attachRemoteTrack(participant: RemoteParticipant, track: Track) {
    if (track.kind !== Track.Kind.Video && track.kind !== Track.Kind.Audio) return;
    if (!remoteContainerRef.current) return;

    const existing = remoteContainerRef.current.querySelector<HTMLElement>(
      `[data-identity="${participant.identity}"]`,
    );
    let tileEl = existing;
    if (!tileEl) {
      tileEl = document.createElement("div");
      tileEl.dataset.identity = participant.identity;
      tileEl.className =
        "relative aspect-video w-full overflow-hidden rounded-xl bg-zinc-900 text-white";
      const label = document.createElement("span");
      label.className = "absolute bottom-2 left-2 rounded bg-zinc-900/70 px-2 py-0.5 text-xs";
      const profile = profiles[participant.identity];
      label.textContent = profile?.display_name ?? participant.identity.slice(0, 8);
      tileEl.appendChild(label);
      remoteContainerRef.current.appendChild(tileEl);
    }
    const mediaEl = track.attach() as HTMLMediaElement;
    if (track.kind === Track.Kind.Video) {
      mediaEl.classList.add("h-full", "w-full", "object-cover");
      tileEl.insertBefore(mediaEl, tileEl.firstChild);
    } else {
      mediaEl.classList.add("hidden");
      tileEl.appendChild(mediaEl);
    }
  }

  async function toggleMute() {
    const room = roomRef.current;
    if (!room) return;
    const next = !muted;
    setMuted(next);
    await room.localParticipant.setMicrophoneEnabled(!next);
  }

  async function toggleVideo() {
    const room = roomRef.current;
    if (!room) return;
    const next = !videoOff;
    setVideoOff(next);
    await room.localParticipant.setCameraEnabled(!next);
    if (!next) attachLocalVideo(room);
  }

  function hangup() {
    if (active) {
      getChatWebSocket().send({
        type: "call_cancel",
        conversation_id: active.conversation_id,
      });
    }
    endCall();
  }

  if (!active) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-zinc-950 text-white">
      <header className="flex items-center justify-between px-6 py-3">
        <div>
          <p className="text-sm uppercase tracking-wide text-zinc-400">
            {active.mode === "video" ? "視訊通話" : "語音通話"}
          </p>
          <p className="text-xs text-zinc-500">{active.room_name}</p>
        </div>
        <div className="flex flex-col items-end text-xs text-zinc-400">
          <span>
            {connecting
              ? "連線中…"
              : remotes.length === 0
                ? "等待對方加入…"
                : `${remotes.length + 1} 位通話中`}
          </span>
          {!connecting && (
            <span className={e2eeActive ? "text-[oklch(72%_0.13_60)]" : "text-[oklch(75%_0.14_30)]"}>
              {e2eeActive ? "🔒 媒體端對端加密" : "⚠ 媒體未加密"}
            </span>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-6 py-3">
        <div
          ref={remoteContainerRef}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
        />
        {remotes.length === 0 && !connecting && (
          <div className="flex h-32 items-center justify-center text-sm text-zinc-500">
            還沒有人加入。
          </div>
        )}
      </div>

      {active.mode === "video" && (
        <div className="absolute bottom-24 right-6 h-32 w-48 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
          <video ref={localVideoRef} autoPlay muted playsInline className="h-full w-full object-cover" />
        </div>
      )}

      {error && (
        <div className="mx-6 mb-2 rounded bg-red-500/20 px-4 py-2 text-sm text-red-300">
          {error}
        </div>
      )}

      <footer className="flex items-center justify-center gap-3 border-t border-zinc-800 bg-zinc-900 px-6 py-4">
        <Button
          type="button"
          variant={muted ? "destructive" : "secondary"}
          onClick={() => void toggleMute()}
        >
          {muted ? "🔇 取消靜音" : "🎙️ 靜音"}
        </Button>
        {active.mode === "video" && (
          <Button
            type="button"
            variant={videoOff ? "destructive" : "secondary"}
            onClick={() => void toggleVideo()}
          >
            {videoOff ? "📹 開啟鏡頭" : "🚫 關閉鏡頭"}
          </Button>
        )}
        <Button type="button" variant="destructive" onClick={hangup}>
          📞 掛斷
        </Button>
      </footer>
    </div>
  );
}

async function tryBuildE2EEConfig(
  mediaKey: Uint8Array,
): Promise<{ worker: Worker; keyProvider: ExternalE2EEKeyProvider } | null> {
  try {
    const worker = new Worker(
      new URL("livekit-client/e2ee-worker", import.meta.url),
      { type: "module" },
    );
    const keyProvider = new ExternalE2EEKeyProvider();
    const keyBuffer = mediaKey.buffer.slice(
      mediaKey.byteOffset,
      mediaKey.byteOffset + mediaKey.byteLength,
    ) as ArrayBuffer;
    await keyProvider.setKey(keyBuffer);
    return { worker, keyProvider };
  } catch (err) {
    console.warn("E2EE worker unavailable", err);
    return null;
  }
}
