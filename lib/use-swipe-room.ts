import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { getWsUrl, readRoomMessage, type WsMessage } from "./websocket";
import { RECIPES } from "./food-data";
import { clearRoomIdentity } from "./member-id";
import { recipeJoinOptions } from "./recipe-safety";
import { flushPendingLeaves, queuePendingLeave } from "./pending-leaves";
import { forgetSwipes, ownVotesFor, type OwnVotes } from "./swipe-review";
import { isTemporaryRoomError } from "./swipe-deck-reducer";
import { forgetTabRoom } from "./tab-storage";

type Status = "connecting" | "connected" | "reconnecting" | "offline";
const DELAYS = [1000, 2000, 4000, 8000, 8000];
const PING_MS = 20000;

export function useSwipeRoom(
  code: string | undefined,
  userId: string,
  reconnectToken: string,
  getJoin: () => { votes?: OwnVotes },
  receive: (message: WsMessage, sent?: OwnVotes) => void
) {
  const handlers = useRef({ getJoin, receive });
  useLayoutEffect(() => {
    handlers.current = { getJoin, receive };
  }, [getJoin, receive]);
  const [status, setStatus] = useState<Status>("connecting");
  const socket = useRef<WebSocket | null>(null);
  const stop = useRef<() => void>(() => {});
  const retry = useRef<() => void>(() => {});
  // The server said this room is gone, so there is no seat left to give up.
  const ended = useRef(false);

  useEffect(() => {
    if (!code || !userId || !reconnectToken) return;
    ended.current = false;
    let closed = false,
      connecting = false,
      attempts = 0,
      lastHeard = Date.now();
    let heartbeat: ReturnType<typeof setInterval>, timer: ReturnType<typeof setTimeout>;
    function dropped() {
      clearInterval(heartbeat);
      if (closed) return;
      if (attempts >= DELAYS.length) {
        setStatus("offline");
        return;
      }
      setStatus("reconnecting");
      timer = setTimeout(connect, DELAYS[attempts++]);
    }
    async function connect() {
      if (closed || connecting || !code) return;
      const old = socket.current?.readyState;
      if (old === WebSocket.OPEN || old === WebSocket.CONNECTING) return;
      clearTimeout(timer);
      connecting = true;
      const saved = handlers.current.getJoin().votes ?? (await ownVotesFor(code, userId));
      const safety = await recipeJoinOptions(code);
      connecting = false;
      if (closed) return;
      // A socket that was closing when this reconnect began never reaches
      // dropped(), so stop its heartbeat here before it can touch the new one.
      clearInterval(heartbeat);
      let ws: WebSocket;
      try {
        ws = new WebSocket(getWsUrl());
      } catch {
        dropped();
        return;
      }
      socket.current = ws;
      let sent: OwnVotes | undefined;
      ws.onopen = () => {
        if (closed || socket.current !== ws) return;
        void flushPendingLeaves({ resetBackoff: true });
        const join = handlers.current.getJoin();
        sent = join.votes ?? saved;
        ws.send(
          JSON.stringify({
            type: "join",
            code,
            userId,
            reconnectToken,
            supportsSwipeCounts: true,
            supportsMenuDeck: true,
            supportsGathering: true,
            recipeCount: RECIPES.length,
            // Omit the old personal-recipe flag so a rolled-back server that
            // cannot check blocks refuses this deck before sending any text.
            ...safety,
            ...sent,
          })
        );
        lastHeard = Date.now();
        let lastTick = lastHeard;
        const beat = setInterval(() => {
          if (socket.current !== ws) {
            clearInterval(beat);
            return;
          }
          const now = Date.now();
          if (now - lastTick > PING_MS * 1.5) lastHeard = now;
          lastTick = now;
          if (now - lastHeard > 45000) {
            ws.onclose = null;
            socket.current = null;
            ws.close();
            dropped();
          } else if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "ping" }));
        }, PING_MS);
        heartbeat = beat;
      };
      ws.onmessage = (event) => {
        if (closed || socket.current !== ws) return;
        lastHeard = Date.now();
        let msg: WsMessage;
        try {
          msg = readRoomMessage(event.data);
        } catch {
          return;
        }
        if (msg.type === "joined") {
          attempts = 0;
          setStatus("connected");
        }
        if (msg.type === "error" && isTemporaryRoomError(msg.message)) {
          // Keep the seat and votes. This socket may never have joined, so
          // drop it and let the usual backoff and retry button take over.
          ws.onclose = null;
          socket.current = null;
          ws.close();
          handlers.current.receive(msg, sent);
          dropped();
          return;
        }
        if (msg.type === "error" && msg.message === "Session not found") {
          ended.current = true;
          clearRoomIdentity(code);
          forgetTabRoom(code);
          forgetSwipes(code);
        }
        if (msg.type === "match" || msg.type === "error") disconnect();
        handlers.current.receive(msg, sent);
      };
      ws.onclose = () => {
        if (socket.current === ws) {
          socket.current = null;
          dropped();
        }
      };
    }
    function reconnect() {
      if (closed) return;
      if (socket.current?.readyState === WebSocket.OPEN) {
        lastHeard = Date.now();
        socket.current.send(JSON.stringify({ type: "ping" }));
      } else {
        attempts = 0;
        void connect();
      }
    }
    function disconnect() {
      closed = true;
      clearInterval(heartbeat);
      clearTimeout(timer);
      const ws = socket.current;
      socket.current = null;
      ws?.close();
    }
    stop.current = disconnect;
    retry.current = reconnect;
    // Reset here, not during render: it must run after the previous room's
    // cleanup has closed its socket, so a late "joined" from that socket can't
    // overwrite the new room's status.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStatus("connecting");
    void connect();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") reconnect();
    });
    // A browser tab left open through an outage runs out of retries without
    // ever leaving the foreground.
    const web = Platform.OS === "web" && typeof window !== "undefined" ? window : undefined;
    web?.addEventListener("online", reconnect);
    return () => {
      sub.remove();
      web?.removeEventListener("online", reconnect);
      disconnect();
      stop.current = () => {};
      retry.current = () => {};
    };
  }, [code, userId, reconnectToken]);

  const send = useCallback((message: object) => {
    const ws = socket.current;
    if (ws?.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(message));
    return true;
  }, []);
  const leave = useCallback(() => {
    // A socket can look open on a dead connection and lose the message, so
    // leave over HTTP, which confirms it. Sending both would make the second
    // one a failed lookup once the last member's room is deleted.
    if (code && userId && reconnectToken && !ended.current) {
      void queuePendingLeave({ code, memberId: userId, reconnectToken });
    }
    clearRoomIdentity(code);
    forgetTabRoom(code);
    if (code) forgetSwipes(code);
    stop.current();
  }, [code, reconnectToken, userId]);
  return { status, send, leave, retry: () => retry.current() };
}
