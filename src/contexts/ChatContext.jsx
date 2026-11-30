import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import useAuth from "@/utils/auth/useAuth";
import { armutraApi, API_URL } from "@/utils/api";
import { subscribeChatRealtime } from "@/utils/presence";

const ChatContext = createContext(null);

function dedupeById(messages) {
  const map = new Map();
  for (const message of messages) map.set(String(message.id), message);
  return Array.from(map.values());
}

export function ChatProvider({ children }) {
  const { auth } = useAuth();
  const queryClient = useQueryClient();
  const token = auth?.accessToken;
  const myId = auth?.user?.id;
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessagesState] = useState([]);
  const [socketReconnectVersion, setSocketReconnectVersion] = useState(0);
  const socketRef = useRef(null);
  const reconnectRef = useRef(null);

  const setMessages = useCallback((updater) => {
    setMessagesState((previous) => {
      const next = typeof updater === "function" ? updater(previous) : updater;
      return dedupeById(next || []);
    });
  }, []);

  const refreshConversation = useCallback(async (conversationId) => {
    if (!conversationId || !token) return;
    try {
      const data = await armutraApi.getMessages(conversationId, token);
      setMessagesState(dedupeById(data?.messages || []));
    } catch {}
  }, [token]);

  useEffect(() => {
    if (!activeConversationId || !token) {
      setMessagesState([]);
      return;
    }

    refreshConversation(activeConversationId);

    if (typeof WebSocket === "undefined") return;
    if (socketRef.current) socketRef.current.close();

    const wsBase = String(API_URL || "").replace(/\/$/, "").replace(/^http:/i, "ws:").replace(/^https:/i, "wss:");
    const socket = new WebSocket(`${wsBase}/chat/ws/${activeConversationId}?token=${encodeURIComponent(token)}`);
    socketRef.current = socket;

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data?.type !== "message" || !data.message) return;
        const incoming = {
          id: data.message.id,
          sender_id: data.message.sender_id,
          conteudo: data.message.content || data.message.conteudo,
          created_at: data.message.created_at,
        };
        setMessagesState((previous) => {
          const withoutOwnPending = previous.filter(
            (message) => !(message._pending && message.sender_id === incoming.sender_id)
          );
          return dedupeById([...withoutOwnPending, incoming]);
        });
        queryClient.invalidateQueries({ queryKey: ["messages", "list"] });
        queryClient.invalidateQueries({ queryKey: ["messages", "thread", activeConversationId] });
      } catch {}
    };

    socket.onclose = () => {
      if (socketRef.current !== socket) return;
      if (reconnectRef.current) clearTimeout(reconnectRef.current);
      reconnectRef.current = setTimeout(() => {
        setSocketReconnectVersion((current) => current + 1);
      }, 3000);
    };

    return () => {
      if (reconnectRef.current) clearTimeout(reconnectRef.current);
      if (socketRef.current === socket) socketRef.current = null;
      socket.close();
    };
  }, [activeConversationId, token, refreshConversation, queryClient, socketReconnectVersion]);

  useEffect(() => subscribeChatRealtime((event) => {
    queryClient.invalidateQueries({ queryKey: ["messages", "list"] });
    if (event?.conversation_id) {
      queryClient.invalidateQueries({ queryKey: ["messages", "thread", event.conversation_id] });
      if (event.conversation_id === activeConversationId && event.message) {
        const incoming = {
          id: event.message.id,
          sender_id: event.message.sender_id,
          conteudo: event.message.content || event.message.conteudo,
          created_at: event.message.created_at,
        };
        setMessagesState((previous) => dedupeById([...previous, incoming]));
      }
    }
  }), [queryClient, activeConversationId]);

  const sendViaWs = useCallback((content) => {
    if (socketRef.current?.readyState === 1) {
      socketRef.current.send(JSON.stringify({ content }));
      return true;
    }
    return false;
  }, []);

  const value = {
    activeConversationId,
    setActiveConversationId,
    messages,
    setMessages,
    sendViaWs,
    refreshConversation,
    myId,
  };

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChatContext() {
  const context = useContext(ChatContext);
  if (!context) throw new Error("useChatContext deve ser usado dentro de ChatProvider");
  return context;
}
