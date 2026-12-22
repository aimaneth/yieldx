"use client";

import { useEffect, useRef, useState } from "react";

const HL_WS_URL = "wss://api.hyperliquid.xyz/ws";
const FLUSH_INTERVAL_MS = 1000;
const BACKOFF_STEPS_MS = [2000, 4000, 8000, 15000];

export function useLiveHyperliquidWs(enabled = true): {
  mids: Record<string, number>;
  connected: boolean;
} {
  const [mids, setMids] = useState<Record<string, number>>({});
  const [connected, setConnected] = useState(false);
  const bufferRef = useRef<Record<string, number>>({});
  const dirtyRef = useRef(false);

  useEffect(() => {
    if (!enabled || typeof window === "undefined" || typeof WebSocket === "undefined") {
      return;
    }

    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let flushTimer: ReturnType<typeof setInterval> | null = null;
    let attempt = 0;
    let disposed = false;

    const cleanupSocket = () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        try {
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            ws.close();
          }
        } catch {
          // ignore close errors
        }
        ws = null;
      }
      setConnected(false);
    };

    const scheduleReconnect = () => {
      if (disposed || document.hidden || reconnectTimer) return;
      const delay = BACKOFF_STEPS_MS[Math.min(attempt, BACKOFF_STEPS_MS.length - 1)];
      attempt += 1;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delay);
    };

    const connect = () => {
      if (disposed || document.hidden || ws) return;
      try {
        ws = new WebSocket(HL_WS_URL);
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        if (disposed || !ws) return;
        attempt = 0;
        setConnected(true);
        try {
          ws.send(
            JSON.stringify({
              method: "subscribe",
              subscription: { type: "allMids" },
            })
          );
        } catch {
          // ignore send errors
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            channel?: string;
            data?: { mids?: Record<string, string> };
          };
          if (msg.channel !== "allMids" || !msg.data?.mids) return;
          const incoming = msg.data.mids;
          const buf = bufferRef.current;
          let changed = false;
          for (const key in incoming) {
            const val = Number(incoming[key]);
            if (Number.isFinite(val) && val > 0 && buf[key] !== val) {
              buf[key] = val;
              changed = true;
            }
          }
          if (changed) dirtyRef.current = true;
        } catch {
          // ignore malformed frames
        }
      };

      ws.onerror = () => {
        // close handler will schedule reconnect
      };

      ws.onclose = () => {
        ws = null;
        if (!disposed) {
          setConnected(false);
          scheduleReconnect();
        }
      };
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        cleanupSocket();
      } else {
        attempt = 0;
        connect();
      }
    };

    flushTimer = setInterval(() => {
      if (!dirtyRef.current || document.hidden) return;
      dirtyRef.current = false;
      setMids({ ...bufferRef.current });
    }, FLUSH_INTERVAL_MS);

    document.addEventListener("visibilitychange", onVisibilityChange);
    connect();

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (flushTimer) clearInterval(flushTimer);
      cleanupSocket();
    };
  }, [enabled]);

  return { mids, connected };
}
