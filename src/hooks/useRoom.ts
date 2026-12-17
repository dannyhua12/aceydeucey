"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { clearSession, loadSession, saveSession } from "@/lib/session";
import { getSocket, request } from "@/lib/socket";
import type { PublicRoomState, SessionInfo } from "@/shared/types";

export type RoomStatus = "connecting" | "need-name" | "joined" | "error" | "kicked" | "left";

export interface UseRoom {
  status: RoomStatus;
  state: PublicRoomState | null;
  me: SessionInfo | null;
  connected: boolean;
  error: string | null;
  /** serverTime - Date.now(); add to Date.now() to approximate server time. */
  clockOffset: number;
  joinWithName: (name: string) => Promise<void>;
  leave: () => Promise<void>;
}

export function useRoom(code: string): UseRoom {
  const [status, setStatus] = useState<RoomStatus>("connecting");
  const [state, setState] = useState<PublicRoomState | null>(null);
  const [me, setMe] = useState<SessionInfo | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const statusRef = useRef(status);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const rejoin = useCallback(async () => {
    const session = loadSession(code);
    if (!session) {
      setStatus("need-name");
      return;
    }
    const res = await request("room:join", { code, playerId: session.playerId, token: session.token });
    if (res.ok) {
      setMe(res.data);
      saveSession(res.data);
      setStatus("joined");
      setError(null);
    } else if (/not found/i.test(res.error)) {
      setError(res.error);
      setStatus("error");
    } else if (/didn't respond/i.test(res.error)) {
      setError(res.error);
    } else {
      // Seat is gone (e.g. removed) — let them join fresh.
      clearSession(code);
      setMe(null);
      setError(res.error === "Please enter a name to join." ? null : res.error);
      setStatus(/private practice/i.test(res.error) ? "error" : "need-name");
    }
  }, [code]);

  useEffect(() => {
    const socket = getSocket();

    const onState = (s: PublicRoomState) => {
      if (s.code !== code.toUpperCase()) return;
      setClockOffset(s.serverTime - Date.now());
      setState(s);
    };
    const onConnect = () => {
      setConnected(true);
      if (statusRef.current !== "left" && statusRef.current !== "kicked") void rejoin();
    };
    const onDisconnect = () => setConnected(false);
    const onKicked = (reason: string) => {
      setError(reason);
      setStatus("kicked");
    };

    socket.on("room:state", onState);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("room:kicked", onKicked);
    if (socket.connected) onConnect();
    else socket.connect();

    return () => {
      socket.off("room:state", onState);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("room:kicked", onKicked);
    };
  }, [code, rejoin]);

  const joinWithName = useCallback(
    async (name: string) => {
      setError(null);
      const res = await request("room:join", { code, name });
      if (!res.ok) {
        setError(res.error);
        if (/not found|private practice/i.test(res.error)) setStatus("error");
        return;
      }
      saveSession(res.data);
      setMe(res.data);
      setStatus("joined");
    },
    [code],
  );

  const leave = useCallback(async () => {
    await request("room:leave");
    clearSession(code);
    setStatus("left");
  }, [code]);

  return { status, state, me, connected, error, clockOffset, joinWithName, leave };
}
