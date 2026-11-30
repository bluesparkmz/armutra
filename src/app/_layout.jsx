import { useAuth } from "@/utils/auth/useAuth";
import { subscribeChatRealtime, usePresenceConnection } from "@/utils/presence";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { ChatProvider } from "@/contexts/ChatContext";
SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      cacheTime: 1000 * 60 * 30, // 30 minutes
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function PresenceConnection() {
  const { auth } = useAuth();
  const queryClient = useQueryClient();
  usePresenceConnection(auth?.accessToken || null);

  useEffect(() => subscribeChatRealtime((event) => {
    queryClient.invalidateQueries({ queryKey: ["messages", "list"] });
    if (event?.conversation_id) {
      queryClient.invalidateQueries({ queryKey: ["messages", "thread", event.conversation_id] });
    }
  }), [queryClient]);

  return null;
}

export default function RootLayout() {
  const { initiate, isReady } = useAuth();

  useEffect(() => {
    initiate();
  }, [initiate]);

  useEffect(() => {
    if (isReady) {
      SplashScreen.hideAsync();
    }
  }, [isReady]);

  if (!isReady) {
    return null;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <ChatProvider>
        <PresenceConnection />
        <GestureHandlerRootView style={{ flex: 1 }}>
        <Stack screenOptions={{ headerShown: false }} initialRouteName="index">
          <Stack.Screen name="index" />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="create-post" options={{ headerShown: false }} />
          <Stack.Screen name="create-service" options={{ headerShown: false }} />
          <Stack.Screen name="create-job" options={{ headerShown: false }} />
          <Stack.Screen name="content-detail" options={{ headerShown: false }} />
          <Stack.Screen name="become-company" options={{ headerShown: false }} />
          <Stack.Screen name="become-freelancer" options={{ headerShown: false }} />
          <Stack.Screen name="public-profile" options={{ headerShown: false }} />
          <Stack.Screen name="connections" options={{ headerShown: false }} />
          <Stack.Screen name="payments" options={{ headerShown: false }} />
          <Stack.Screen name="ads" options={{ headerShown: false }} />
          <Stack.Screen name="boost" options={{ headerShown: false }} />
          <Stack.Screen name="notifications" options={{ headerShown: false }} />
          <Stack.Screen name="messages" options={{ headerShown: false }} />
          <Stack.Screen name="minhas-vagas" options={{ headerShown: false }} />
          <Stack.Screen name="meus-servicos" options={{ headerShown: false }} />
          <Stack.Screen name="privacy-policy" options={{ headerShown: false }} />
          <Stack.Screen name="settings" options={{ headerShown: false }} />
          <Stack.Screen name="edit-profile" options={{ headerShown: false }} />
          <Stack.Screen name="change-password" options={{ headerShown: false }} />
        </Stack>
        </GestureHandlerRootView>
      </ChatProvider>
    </QueryClientProvider>
  );
}
