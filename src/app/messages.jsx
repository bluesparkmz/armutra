import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image } from "expo-image";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ArrowLeft,
  MessageSquare,
  MessageSquarePlus,
  Image as ImageIcon,
  Plus,
  Search,
  Send,
  X,
} from "lucide-react-native";
import ArmutraAvatar from "@/components/ArmutraAvatar";
import { armutraApi, mediaUrl } from "@/utils/api";
import useAuth from "@/utils/auth/useAuth";
import { useChatContext } from "@/contexts/ChatContext";
import { logError } from "@/utils/logger";
import {
  ACCENT,
  ACCENT_DARK,
  ACCENT_LIGHT,
  BG,
  BG_SOFT,
  BORDER,
  CARD,
  PLACEHOLDER,
  TEXT_MAIN,
  TEXT_MUTED,
  TEXT_SUB,
  radius,
} from "@/theme";


const first = (value) => (Array.isArray(value) ? value[0] : value);

function parseAttachment(value) {
  try {
    const parsed = JSON.parse(value);
    return parsed?.type === "attachment" ? parsed : null;
  } catch {
    return null;
  }
}

function getAttachmentLabel(attachment) {
  if (!attachment) return null;
  const mime = String(attachment.mime || "").toLowerCase();
  if (mime.startsWith("image/")) return "Imagem";
  if (mime.startsWith("audio/")) return "Áudio";
  if (mime.includes("pdf") || mime.includes("word") || mime.includes("document")) return "Documento";
  return "Arquivo";
}

/** Deduplicate messages by id, keeping last occurrence */
function dedupeById(msgs) {
  const byId = new Map();

  for (const message of msgs) {
    const existing = byId.get(message.id);
    if (!existing || (existing._pending && !message._pending)) {
      byId.set(message.id, message);
    }

    if (!message._pending) {
      for (const [id, candidate] of byId) {
        if (candidate._pending && candidate.sender_id === message.sender_id) {
          let pendingContent = candidate.conteudo;
          let realContent = message.conteudo;
          try {
            const pendingParsed = JSON.parse(pendingContent);
            const realParsed = JSON.parse(realContent);
            if (pendingParsed?.type === "attachment" && realParsed?.type === "attachment") {
              pendingContent = `attachment:${pendingParsed.name || ""}`;
              realContent = `attachment:${realParsed.name || ""}`;
            }
          } catch {}

          if (pendingContent === realContent) byId.delete(id);
        }
      }
    }
  }

  return Array.from(byId.values());
}

export default function MessagesScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams();
  const queryClient = useQueryClient();
  const { auth } = useAuth();
  const token = auth?.accessToken;
  const myId = auth?.user?.id;

  const presetUserId = first(params.userId);
  const presetName = first(params.nome) || "Conversa";
  const presetConversationId = first(params.conversationId);

  const [active, setActive] = useState(
    presetUserId ? { outro_user_id: presetUserId, outro_nome: presetName, id: null } : null
  );
  const [draft, setDraft] = useState("");
  const [attachment, setAttachment] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [userSearchText, setUserSearchText] = useState("");
  const flatListRef = useRef(null);
  const {
    activeConversationId,
    setActiveConversationId,
    messages,
    setMessages,
    sendViaWs,
  } = useChatContext();

  // ─── Conversations list ───────────────────────────────────────────────────
  const conversations = useQuery({
    queryKey: ["messages", "list", token, myId],
    enabled: !!token,
    queryFn: () => armutraApi.getConversations(token, myId),
    refetchInterval: 15000, // gentle background refresh for unread counts
  });

  const threadId = active?.id;

  // ─── Initial HTTP load of messages ───────────────────────────────────────
  const thread = useQuery({
    queryKey: ["messages", "thread", threadId],
    enabled: !!token && !!threadId,
    queryFn: () => armutraApi.getMessages(threadId, token),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  const initialMessages = thread.data?.messages || [];

  // ─── WebSocket hook ───────────────────────────────────────────────────────
  const handleConversationUpdate = useCallback((incoming) => {
    let preview = incoming?.conteudo || "";
    const attachment = parseAttachment(preview);
    if (attachment) preview = getAttachmentLabel(attachment);

    setActive((current) =>
      current ? { ...current, ultima_mensagem: preview, updated_at: incoming?.created_at } : current
    );

    queryClient.setQueryData(["messages", "list", token, myId], (previous) => {
      if (!Array.isArray(previous) || !threadId) return previous;
      return previous.map((conversation) =>
        String(conversation.id) === String(threadId)
          ? { ...conversation, ultima_mensagem: preview, updated_at: incoming?.created_at }
          : conversation
      );
    });

    queryClient.invalidateQueries({ queryKey: ["messages", "list"] });
  }, [queryClient, token, myId, threadId]);

  useEffect(() => {
    if (threadId !== activeConversationId) {
      setActiveConversationId(threadId || null);
    }
  }, [threadId, activeConversationId, setActiveConversationId]);

  // ─── Users search for new chat ────────────────────────────────────────────
  const usersQuery = useQuery({
    queryKey: ["users", "search", userSearchText],
    enabled: !!token && newChatOpen,
    queryFn: () => armutraApi.searchUsers({ search: userSearchText.trim(), limit: 25 }),
  });

  // ─── Resolve conversation from preset params ──────────────────────────────
  useEffect(() => {
    if (!presetConversationId || active?.id) return;
    const found = (conversations.data || []).find((item) => item.id === presetConversationId);
    if (found) setActive(found);
  }, [presetConversationId, conversations.data, active?.id]);

  useEffect(() => {
    if (!presetUserId || active?.id) return;
    const existing = (conversations.data || []).find(
      (c) => String(c.outro_user_id) === String(presetUserId)
    );
    if (existing) setActive(existing);
  }, [presetUserId, conversations.data, active?.id]);

  // ─── Auto-scroll ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }, [messages.length]);

  const pickAttachment = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "image/*", "video/*", "text/plain"],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      setAttachment({
        ...asset,
        name: asset.name || `anexo-${Date.now()}`,
        mimeType: asset.mimeType || "application/octet-stream",
      });
    } catch (error) {
      logError("chat-pick-attachment", error);
    }
  }, []);

  const pickImage = useCallback(async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.85 });
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    setAttachment({ ...asset, name: asset.fileName || `imagem-${Date.now()}.jpg`, mimeType: asset.mimeType || "image/jpeg" });
  }, []);

  // ─── Send ─────────────────────────────────────────────────────────────────
  const send = useMutation({
    mutationFn: async () => {
      let content = draft.trim();

      if (attachment) {
        const formData = new FormData();
        formData.append("file", {
          uri: attachment.uri,
          name: attachment.name,
          type: attachment.mimeType || "application/octet-stream",
        });
        const uploaded = await armutraApi.uploadChatAttachment(formData, token);
        content = JSON.stringify({
          type: "attachment",
          name: attachment.name,
          url: uploaded?.attachment_url || uploaded?.url || null,
          preview_url: uploaded?.preview_url || null,
          mime: attachment.mimeType || "application/octet-stream",
          caption: content,
        });
      }
      // 1. Try WebSocket first (instant, no duplication)
      if (threadId && sendViaWs(content)) {
        // WS broadcast will come back and append via onmessage → no extra fetch needed
        return { via: "ws" };
      }
      // 2. Fallback: HTTP (first message, no conversation yet)
      const result = await armutraApi.sendMessage(
        {
          destinatario_user_id: active?.outro_user_id,
          conversation_id: active?.id,
          conteudo: content,
        },
        token
      );
      return result;
    },
    onMutate: () => {
      // Optimistic bubble (temp id)
      const tempMsg = {
        id: `temp-${Date.now()}`,
        sender_id: myId,
        conteudo: attachment
          ? JSON.stringify({ type: "attachment", name: attachment.name, caption: draft.trim(), mime: attachment.mimeType })
          : draft.trim(),
        created_at: new Date().toISOString(),
        _pending: true,
      };
      setMessages((prev) => dedupeById([...prev, tempMsg]));
      setDraft("");
      setAttachment(null);
    },
    onSuccess: (result) => {
      const convId = result?.conversation_id || active?.id;
      if (convId && convId !== active?.id) {
        setActive((current) => ({ ...current, id: convId }));
      }
      if (result?.via === "ws") {
        setMessages((prev) => prev.filter((message) => !message._pending));
        return;
      }
      // HTTP fallback: replace temp bubble with real message from server
      const serverMsg = result?.message;
      if (serverMsg) {
        setMessages((prev) => {
          const withoutTemp = prev.filter((m) => !m._pending);
          const real = {
            id: serverMsg.id,
            sender_id: serverMsg.sender_id,
            conteudo: serverMsg.content || serverMsg.conteudo,
            created_at: serverMsg.created_at,
          };
          return dedupeById([...withoutTemp, real]);
        });
        handleConversationUpdate(real);
      } else {
        // Remove pending bubbles and reload
        setMessages((prev) => prev.filter((m) => !m._pending));
        if (convId) {
          queryClient.invalidateQueries({ queryKey: ["messages", "thread", convId] });
        }
      }
      queryClient.invalidateQueries({ queryKey: ["messages", "list"] });
    },
    onError: (error) => {
      logError("send-message", error);
      // Remove failed pending bubble
      setMessages((prev) => prev.filter((m) => !m._pending));
    },
  });

  const list = useMemo(() => {
    const raw = conversations.data || [];
    if (!searchQuery.trim()) return raw;
    const q = searchQuery.toLowerCase();
    return raw.filter(
      (item) =>
        item.outro_nome?.toLowerCase().includes(q) ||
        item.ultima_mensagem?.toLowerCase().includes(q)
    );
  }, [conversations.data, searchQuery]);

  const startChatWith = (user) => {
    setNewChatOpen(false);
    setUserSearchText("");
    const existing = (conversations.data || []).find(
      (c) => String(c.outro_user_id) === String(user.id)
    );
    if (existing) {
      setActive(existing);
    } else {
      setActive({
        id: null,
        outro_user_id: user.id,
        outro_nome: user.name || "Conversa",
        outro_foto: user.avatar_url,
      });
    }
  };

  const headerName = active?.outro_nome || "Mensagens";

  const renderMessage = useCallback(
    ({ item }) => {
      const mine = item.sender_id === myId;
      const attachmentPayload = parseAttachment(item.conteudo);

      return (
        <View
          style={{
            alignSelf: mine ? "flex-end" : "flex-start",
            maxWidth: "80%",
            backgroundColor: mine ? ACCENT : CARD,
            borderRadius: 16,
            paddingHorizontal: 14,
            paddingVertical: 10,
            borderWidth: mine ? 0 : 1,
            borderColor: BORDER,
            opacity: item._pending ? 0.6 : 1,
            marginVertical: 4,
          }}
        >
          {attachmentPayload ? (
            <>
              {(attachmentPayload.preview_url || (attachmentPayload.mime || "").startsWith("image/") && attachmentPayload.url) && (
                <TouchableOpacity
                  onPress={() => attachmentPayload.url && Linking.openURL(attachmentPayload.url)}
                  activeOpacity={0.85}
                  style={{ marginBottom: 6, borderRadius: 12, overflow: "hidden" }}
                >
                  <Image
                    source={{ uri: attachmentPayload.preview_url || attachmentPayload.url }}
                    style={{ width: 220, height: 140, backgroundColor: BG_SOFT }}
                    contentFit="cover"
                  />
                </TouchableOpacity>
              )}
              <TouchableOpacity
                disabled={!attachmentPayload.url}
                onPress={() => attachmentPayload.url && Linking.openURL(attachmentPayload.url)}
                activeOpacity={0.7}
              >
                <Text style={{ color: mine ? "#fff" : TEXT_MAIN, fontSize: 14, lineHeight: 20, fontWeight: "800" }}>
                  {getAttachmentLabel(attachmentPayload)}: {attachmentPayload.name || "Arquivo"}
                </Text>
              </TouchableOpacity>
              {!!attachmentPayload.caption && (
                <Text style={{ color: mine ? "#fff" : TEXT_MAIN, fontSize: 14, lineHeight: 20, marginTop: 4 }}>
                  {attachmentPayload.caption}
                </Text>
              )}
            </>
          ) : (
            <Text
              style={{
                color: mine ? "#fff" : TEXT_MAIN,
                fontSize: 14,
                lineHeight: 20,
              }}
            >
              {item.conteudo}
            </Text>
          )}
        </View>
      );
    },
    [myId]
  );

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: BG_SOFT, paddingTop: insets.top }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 0}
    >
      {/* Barra superior */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingHorizontal: 16,
          paddingVertical: 12,
          backgroundColor: CARD,
          borderBottomWidth: 1,
          borderBottomColor: BORDER,
        }}
      >
        <TouchableOpacity
          onPress={() => (active && !presetUserId ? setActive(null) : router.back())}
          activeOpacity={0.8}
        >
          <ArrowLeft size={22} color={TEXT_MAIN} />
        </TouchableOpacity>

        {active ? (
          <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10 }}>
            <ArmutraAvatar uri={mediaUrl(active.outro_foto)} name={active.outro_nome} size={36} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: "800", color: TEXT_MAIN }} numberOfLines={1}>
                {headerName}
              </Text>
            </View>
          </View>
        ) : (
          <>
            <Text style={{ flex: 1, fontSize: 18, fontWeight: "800", color: TEXT_MAIN }}>
              Mensagens
            </Text>
            <TouchableOpacity
              onPress={() => setNewChatOpen(true)}
              style={{
                backgroundColor: ACCENT,
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 16,
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
              }}
            >
              <MessageSquarePlus size={16} color="#fff" />
              <Text style={{ color: "#fff", fontWeight: "700", fontSize: 13 }}>Nova</Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      {!token ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
          <Text style={{ color: TEXT_SUB, textAlign: "center", lineHeight: 20 }}>
            Entre na sua conta para ver e enviar mensagens.
          </Text>
          <TouchableOpacity
            onPress={() => router.push("/(tabs)/perfil")}
            style={{
              marginTop: 16,
              backgroundColor: ACCENT,
              borderRadius: 12,
              paddingHorizontal: 20,
              paddingVertical: 10,
            }}
          >
            <Text style={{ color: "#fff", fontWeight: "700" }}>Entrar</Text>
          </TouchableOpacity>
        </View>
      ) : !active ? (
        /* Lista de conversas */
        <View style={{ flex: 1 }}>
          <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6, backgroundColor: CARD }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                backgroundColor: "#F2F4F7",
                borderRadius: 24,
                paddingHorizontal: 12,
                height: 44,
                gap: 8,
              }}
            >
              <Search size={18} color={TEXT_MUTED} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Pesquisar conversas..."
                placeholderTextColor={PLACEHOLDER}
                style={{ flex: 1, color: TEXT_MAIN, fontSize: 14 }}
              />
              {!!searchQuery && (
                <TouchableOpacity onPress={() => setSearchQuery("")}>
                  <X size={16} color={TEXT_MUTED} />
                </TouchableOpacity>
              )}
            </View>
          </View>

          <ScrollView
            contentContainerStyle={{ paddingBottom: insets.bottom + 90 }}
            showsVerticalScrollIndicator={false}
          >
            {conversations.isLoading ? (
              <ActivityIndicator color={ACCENT} style={{ marginTop: 32 }} />
            ) : list.length === 0 ? (
              <View style={{ alignItems: "center", paddingVertical: 48, gap: 12, paddingHorizontal: 24 }}>
                <View
                  style={{
                    width: 64,
                    height: 64,
                    borderRadius: 32,
                    backgroundColor: ACCENT_LIGHT,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <MessageSquare size={30} color={ACCENT_DARK} />
                </View>
                <Text style={{ color: TEXT_MAIN, fontWeight: "700", fontSize: 16 }}>
                  Ainda não tem conversas
                </Text>
                <Text style={{ color: TEXT_SUB, textAlign: "center", fontSize: 13, maxWidth: 260 }}>
                  Inicie uma nova conversa para falar com empresas, freelancers ou clientes.
                </Text>
                <TouchableOpacity
                  onPress={() => setNewChatOpen(true)}
                  style={{
                    marginTop: 8,
                    backgroundColor: ACCENT,
                    borderRadius: 12,
                    paddingHorizontal: 18,
                    paddingVertical: 10,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <MessageSquarePlus size={16} color="#fff" />
                  <Text style={{ color: "#fff", fontWeight: "700" }}>Nova conversa</Text>
                </TouchableOpacity>
              </View>
            ) : (
              list.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  onPress={() => setActive(item)}
                  activeOpacity={0.6}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    paddingHorizontal: 16,
                    paddingVertical: 12,
                    backgroundColor: CARD,
                  }}
                >
                  <ArmutraAvatar
                    uri={mediaUrl(item.outro_foto)}
                    name={item.outro_nome}
                    size={50}
                    borderRadius={25}
                  />
                  <View style={{ flex: 1, marginLeft: 14 }}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                      <Text
                        style={{ fontWeight: "700", color: TEXT_MAIN, fontSize: 16, flex: 1 }}
                        numberOfLines={1}
                      >
                        {item.outro_nome}
                      </Text>
                    </View>
                    <Text numberOfLines={1} style={{ color: TEXT_SUB, marginTop: 2, fontSize: 14 }}>
                      {(() => {
                        const attachment = parseAttachment(item.ultima_mensagem);
                        return attachment ? getAttachmentLabel(attachment) : (item.ultima_mensagem || "Conversa iniciada");
                      })()}
                    </Text>
                  </View>
                  {Number(item.unread_count) > 0 && (
                    <View
                      style={{
                        backgroundColor: ACCENT,
                        minWidth: 22,
                        height: 22,
                        borderRadius: 11,
                        alignItems: "center",
                        justifyContent: "center",
                        paddingHorizontal: 6,
                        marginLeft: 10,
                      }}
                    >
                      <Text style={{ color: "#fff", fontSize: 12, fontWeight: "800" }}>
                        {item.unread_count}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              ))
            )}
          </ScrollView>

          {/* FAB */}
          <TouchableOpacity
            onPress={() => setNewChatOpen(true)}
            activeOpacity={0.85}
            style={{
              position: "absolute",
              bottom: insets.bottom + 24,
              right: 20,
              width: 56,
              height: 56,
              borderRadius: 28,
              backgroundColor: ACCENT,
              alignItems: "center",
              justifyContent: "center",
              elevation: 6,
              shadowColor: "#000",
              shadowOffset: { width: 0, height: 3 },
              shadowOpacity: 0.25,
              shadowRadius: 5,
            }}
          >
            <MessageSquarePlus size={24} color="#fff" strokeWidth={2.5} />
          </TouchableOpacity>
        </View>
      ) : (
        /* Janela da Conversa Ativa */
        <>
          {thread.isLoading && threadId ? (
            <ActivityIndicator color={ACCENT} style={{ marginTop: 24 }} />
          ) : null}

          <FlatList
            ref={flatListRef}
            data={messages}
            keyExtractor={(item) => String(item.id)}
            renderItem={renderMessage}
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: 16, paddingBottom: 16 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: false })}
            onLayout={() => flatListRef.current?.scrollToEnd({ animated: false })}
            ListEmptyComponent={
              <View style={{ alignItems: "center", paddingVertical: 32, gap: 8 }}>
                <Text style={{ color: TEXT_MUTED, fontSize: 13, textAlign: "center" }}>
                  Envie uma mensagem para iniciar o contacto com {active.outro_nome}.
                </Text>
              </View>
            }
          />

          {/* Barra inferior */}
          {attachment && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                marginHorizontal: 16,
                marginBottom: 8,
                borderRadius: 8,
                backgroundColor: BG_SOFT,
                paddingHorizontal: 12,
                height: 40,
              }}
            >
              <Text numberOfLines={1} style={{ flex: 1, color: TEXT_MAIN, fontSize: 13, fontWeight: "700" }}>
                {attachment.name}
              </Text>
              <TouchableOpacity onPress={() => setAttachment(null)} hitSlop={8}>
                <X size={16} color={TEXT_MUTED} />
              </TouchableOpacity>
            </View>
          )}
          <View
            style={{
              flexDirection: "row",
              gap: 8,
              alignItems: "center",
              paddingHorizontal: 16,
              paddingTop: 10,
              paddingBottom: Math.max(insets.bottom, 12),
              borderTopWidth: 1,
              borderTopColor: BORDER,
              backgroundColor: CARD,
            }}
          >
            <View style={{ flex: 1, minHeight: 44, maxHeight: 110, flexDirection: "row", alignItems: "center", borderRadius: 24, paddingLeft: 6, paddingRight: 8, backgroundColor: "#F2F4F7" }}>
              <TouchableOpacity onPress={pickAttachment} disabled={send.isPending} style={{ width: 34, height: 34, alignItems: "center", justifyContent: "center" }}>
                <Plus size={20} color={TEXT_MAIN} strokeWidth={2.5} />
              </TouchableOpacity>
              <TextInput value={draft} onChangeText={setDraft} placeholder="Escreva uma mensagem..." placeholderTextColor={PLACEHOLDER} multiline style={{ flex: 1, maxHeight: 100, paddingHorizontal: 6, paddingVertical: 10, color: TEXT_MAIN, fontSize: 14 }} />
              <TouchableOpacity onPress={pickImage} disabled={send.isPending} style={{ width: 34, height: 34, alignItems: "center", justifyContent: "center" }}>
                <ImageIcon size={19} color={TEXT_MAIN} />
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              onPress={() => (draft.trim() || attachment) && send.mutate()}
              disabled={send.isPending || (!draft.trim() && !attachment)}
              activeOpacity={0.85}
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: draft.trim() || attachment ? ACCENT : BORDER,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Send size={18} color="#fff" />
            </TouchableOpacity>
          </View>
        </>
      )}

      {/* Modal - Novo Chat */}
      <Modal
        visible={newChatOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setNewChatOpen(false)}
      >
        <KeyboardAvoidingView
          style={{ flex: 1, backgroundColor: BG_SOFT }}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={0}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: 16,
              paddingVertical: 14,
              backgroundColor: CARD,
              borderBottomWidth: 1,
              borderBottomColor: BORDER,
            }}
          >
            <Text style={{ fontSize: 18, fontWeight: "800", color: TEXT_MAIN }}>
              Nova mensagem
            </Text>
            <TouchableOpacity
              onPress={() => setNewChatOpen(false)}
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: BG_SOFT,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <X size={18} color={TEXT_MAIN} />
            </TouchableOpacity>
          </View>

          <View style={{ padding: 16 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                backgroundColor: CARD,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: BORDER,
                paddingHorizontal: 12,
                height: 46,
                gap: 8,
              }}
            >
              <Search size={18} color={TEXT_MUTED} />
              <TextInput
                value={userSearchText}
                onChangeText={setUserSearchText}
                placeholder="Pesquisar utilizador ou empresa..."
                placeholderTextColor={PLACEHOLDER}
                style={{ flex: 1, color: TEXT_MAIN, fontSize: 14 }}
              />
              {!!userSearchText && (
                <TouchableOpacity onPress={() => setUserSearchText("")}>
                  <X size={16} color={TEXT_MUTED} />
                </TouchableOpacity>
              )}
            </View>
          </View>

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingBottom: 32 }}
            showsVerticalScrollIndicator={false}
          >
            {usersQuery.isLoading ? (
              <ActivityIndicator color={ACCENT} style={{ marginTop: 24 }} />
            ) : (usersQuery.data || []).length === 0 ? (
              <Text style={{ color: TEXT_SUB, textAlign: "center", marginTop: 32 }}>
                {userSearchText.trim()
                  ? "Nenhum utilizador encontrado."
                  : "Digite o nome para pesquisar contatos."}
              </Text>
            ) : (
              (usersQuery.data || [])
                .filter((u) => u.id !== myId)
                .map((u) => (
                  <TouchableOpacity
                    key={u.id}
                    onPress={() => startChatWith(u)}
                    activeOpacity={0.75}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 12,
                      backgroundColor: CARD,
                      padding: 12,
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor: BORDER,
                    }}
                  >
                    <ArmutraAvatar
                      uri={mediaUrl(u.avatar_url || u.foto_perfil)}
                      name={u.name || u.nome}
                      size={42}
                      borderRadius={21}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: "700", color: TEXT_MAIN, fontSize: 15 }}>
                        {u.name || u.nome}
                      </Text>
                      <Text style={{ color: TEXT_SUB, fontSize: 12, marginTop: 2 }}>
                        {[u.profession, u.city || u.province, u.user_type]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </KeyboardAvoidingView>
  );
}
