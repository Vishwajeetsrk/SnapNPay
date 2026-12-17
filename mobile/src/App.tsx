import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SnapNPayLogo } from './components/BrandMark';
import { PrimaryButton } from './components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from './constants/theme';
import { installGlobalMerriweatherFonts } from './constants/fonts';
import { RootNavigator } from './navigation/RootNavigator';

installGlobalMerriweatherFonts();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      gcTime: 15 * 60_000,
      retry: 1,
      refetchOnWindowFocus: true,
    },
  },
});

interface BoundaryState {
  hasError: boolean;
  error: Error | null;
}

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, BoundaryState> {
  state: BoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[AppErrorBoundary Caught Error]', error, errorInfo);
  }

  handleReset = () => {
    try {
      queryClient.clear();
    } catch {
      // Ignore
    }
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      const msg = this.state.error?.message || String(this.state.error || 'SnapNPay display interruption.');
      return (
        <View style={errStyles.root}>
          <SnapNPayLogo size={64} />
          <Text style={errStyles.title}>Notice</Text>
          <Text style={errStyles.body}>{msg}</Text>
          <View style={{ width: '100%', maxWidth: 260, marginTop: 16 }}>
            <PrimaryButton label="Reload App" iconName="refresh-outline" onPress={this.handleReset} />
          </View>
        </View>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AppErrorBoundary>
          <RootNavigator />
        </AppErrorBoundary>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const errStyles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: T.warmSurface,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: { fontSize: 20, fontWeight: '800', color: T.deepGreen, marginTop: 14 },
  body: { fontSize: 13.5, color: T.muted, textAlign: 'center', marginTop: 8, lineHeight: 20 },
});
