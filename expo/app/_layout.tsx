import { Stack, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect } from "react";
import { StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { OfflineProvider } from "@/providers/OfflineProvider";
import { AuthProvider, useAuth } from "@/store/useAuthStore";
import { OnboardingProvider, useOnboarding } from "@/store/useOnboardingStore";
import { initializeDatabase } from "@/lib/firebase";

SplashScreen.preventAutoHideAsync();

/**
 * Central auth + onboarding gate.
 * - Onboarding not completed  -> /onboarding
 * - Completed but signed out   -> /(auth)/welcome
 * - Authenticated             -> /(tabs)
 */
function useProtectedRoute() {
  const { isAuthenticated, isLoading } = useAuth();
  const { isCompleted, isLoading: onboardingLoading } = useOnboarding();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (isLoading || onboardingLoading) return;

    const root = segments[0];
    const inAuthGroup = root === "(auth)";
    const inOnboarding = root === "onboarding";

    if (!isCompleted) {
      if (!inOnboarding) router.replace("/onboarding");
    } else if (!isAuthenticated) {
      if (!inAuthGroup) router.replace("/(auth)/welcome");
    } else if (inAuthGroup || inOnboarding) {
      router.replace("/(tabs)");
    }
  }, [isAuthenticated, isLoading, isCompleted, onboardingLoading, segments, router]);

  return isLoading || onboardingLoading;
}

function RootLayoutNav() {
  const booting = useProtectedRoute();

  useEffect(() => {
    if (!booting) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [booting]);

  return (
    <Stack screenOptions={{ headerBackTitle: "Back" }}>
      <Stack.Screen name="onboarding" options={{ headerShown: false }} />
      <Stack.Screen name="(auth)" options={{ headerShown: false }} />
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="add-bookmark" options={{ presentation: "modal" }} />
      <Stack.Screen name="add-project" options={{ presentation: "modal" }} />
      <Stack.Screen name="add-note" options={{ presentation: "modal" }} />
      <Stack.Screen name="add-todo" options={{ presentation: "modal", title: "Todo" }} />
      <Stack.Screen name="bookmark/[id]" />
      <Stack.Screen name="project/[id]" />
      <Stack.Screen name="note/[id]" />
      <Stack.Screen name="profile/[id]" />
      <Stack.Screen name="share-inbox" options={{ title: "Share Inbox" }} />
      <Stack.Screen name="people-search" options={{ presentation: "modal", title: "Find People" }} />
      <Stack.Screen name="discover-lists" options={{ title: "Discover Lists" }} />
      <Stack.Screen name="create-list" options={{ presentation: "modal", title: "Create List" }} />
      <Stack.Screen name="bookmark-list/[id]" options={{ title: "Bookmark List" }} />
    </Stack>
  );
}

export default function RootLayout() {
  useEffect(() => {
    const initApp = async () => {
      try {
        console.log("App initializing...");
        const dbInitialized = await initializeDatabase();
        if (dbInitialized) {
          console.log("Firebase connection established");
        } else {
          console.warn("Firebase not configured, continuing in offline mode");
        }
      } catch (error) {
        console.error("Failed to initialize app:", error);
      }
    };
    initApp();
  }, []);

  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={styles.container}>
        <AuthProvider>
          <OnboardingProvider>
            <OfflineProvider>
              <RootLayoutNav />
            </OfflineProvider>
          </OnboardingProvider>
        </AuthProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
