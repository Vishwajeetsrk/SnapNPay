import React from 'react';
import { Stack } from 'expo-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DEFAULT_MOBILE_THEME as T } from '../src/constants/theme';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 60_000, retry: 1 },
  },
});

export default function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: T.warmSurface },
          headerTintColor: T.deepGreen,
          headerTitleStyle: { fontWeight: '700' },
        }}
      >
        <Stack.Screen name="(auth)/splash" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)/onboarding" options={{ title: 'Welcome', headerShown: false }} />
        <Stack.Screen name="(auth)/login" options={{ title: 'SnapNPay Sign In', headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="records/[id]" options={{ title: 'Expense Details' }} />
        <Stack.Screen name="notifications/index" options={{ title: 'Notifications' }} />
        <Stack.Screen name="settings/index" options={{ title: 'Profile & Settings' }} />
        <Stack.Screen name="admin/users" options={{ title: 'Admin: Users & Mappings' }} />
        <Stack.Screen name="admin/dropdowns" options={{ title: 'Admin: Dropdown Options' }} />
        <Stack.Screen name="dev-diagnostics" options={{ title: 'DEV Network Diagnostics' }} />
      </Stack>
    </QueryClientProvider>
  );
}
