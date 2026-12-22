import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, LayoutChangeEvent, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator, type BottomTabBarProps } from '@react-navigation/bottom-tabs';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, mobileApi, registerMobileSessionHandlers } from '../api/client';
import { mobileExtendedApi } from '../api/extendedClient';
import { GuardiansUmbrellaSvg, SnapNPayLogo } from '../components/BrandMark';
import { PrimaryButton, ProfileBadge } from '../components/UiComponents';
import { LoadingScreen } from '../components/LoadingScreen';
import { LoadingManager, type LoadingSnapshot } from '../services/loadingManager';
import { classifyLoadingError, type LoadingStage } from '../utils/loadingProgress';
import { APP_FONTS, applyMobileBranding, DEFAULT_MOBILE_THEME as T } from '../constants/theme';
import { IOS_MERRIWEATHER_FAMILY } from '../constants/fontResolver';
import { ForgotPasswordScreen } from '../screens/auth/ForgotPasswordScreen';
import { LoginScreen } from '../screens/auth/LoginScreen';
import { VerifyEmailScreen } from '../screens/auth/VerifyEmailScreen';
import { HomeScreen } from '../screens/employee/HomeScreen';
import { NewExpenseScreen } from '../screens/employee/NewExpenseScreen';
import { NotificationsScreen } from '../screens/employee/NotificationsScreen';
import { ProfileScreen } from '../screens/employee/ProfileScreen';
import { SubmissionDetailScreen } from '../screens/employee/SubmissionDetailScreen';
import { SubmissionsScreen } from '../screens/employee/SubmissionsScreen';
import { flushOfflineQueue, readLocalFileSafe } from '../screens/employee/syncHelpers';
import { getFreshFirebaseIdToken, signOutFirebaseAndGoogle, subscribeFirebaseAuthChanges } from '../services/firebaseAuth';
import { registerForFcmPushNotificationsAsync, subscribeRealtimeFcmEvents } from '../services/notifications';
import {
  cacheBootstrapConfig,
  isAutoSyncEnabled,
  loadCachedBootstrapConfig,
  startAutoSyncMonitor,
} from '../services/offlineQueue';
import { clearSessionToken, getSessionToken, saveSessionToken } from '../services/secureSession';
import type { MobileBranding, MobileDropdownOption, MobileUser } from '../types/models';
import type { AuthStackParamList, EmployeeTabParamList, MainStackParamList } from './types';

const AuthStackNav = createNativeStackNavigator<AuthStackParamList>();
const MainStackNav = createNativeStackNavigator<MainStackParamList>();
const TabNav = createBottomTabNavigator<EmployeeTabParamList>();

const HEADER_TITLE_STYLE =
  Platform.OS === 'ios'
    ? { fontFamily: IOS_MERRIWEATHER_FAMILY, fontWeight: '700' as const }
    : { fontFamily: APP_FONTS.bold };

const HEADER_BACK_TITLE_STYLE = {
  fontFamily: Platform.OS === 'ios' ? IOS_MERRIWEATHER_FAMILY : APP_FONTS.regular,
};

function BrandHeaderTitle({ title }: { title: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View
        style={{
          width: 28,
          height: 28,
          borderRadius: 8,
          backgroundColor: '#FFFFFF',
          borderWidth: 1,
          borderColor: T.border,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <GuardiansUmbrellaSvg size={20} />
      </View>
      <Text style={{ fontSize: 17, fontWeight: '800', color: T.deepGreen }}>{title}</Text>
    </View>
  );
}

function AnimatedCapsuleTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const [containerWidth, setContainerWidth] = useState(0);
  const activeIndex = state.index;
  const qc = useQueryClient();
  const dashData = qc.getQueryData<{ unreadNotifications?: number }>(['dashboard']);
  const notifData = qc.getQueryData<{ items?: Array<{ read?: boolean }> }>(['notifications']);
  const unreadAlerts =
    typeof dashData?.unreadNotifications === 'number'
      ? dashData.unreadNotifications
      : (notifData?.items || []).filter((n) => !n.read).length;

  // Dual-edge springs so leading edge stretches ahead and trailing edge follows cleanly like a chrome plate
  const plateLeft = useRef(new Animated.Value(6)).current;
  const plateRight = useRef(new Animated.Value(6)).current;
  const plateWidth = useRef(Animated.subtract(plateRight, plateLeft)).current;
  const pressScaleY = useRef(new Animated.Value(1)).current;
  const prevIdxRef = useRef<number | null>(null);

  const visibleRoutes = state.routes.filter((route) => {
    const { options } = descriptors[route.key];
    if (options.tabBarButton) {
      const btn = options.tabBarButton({} as any);
      if (btn === null) return false;
    }
    return true;
  });

  const numTabs = visibleRoutes.length || 1;
  const itemWidth = containerWidth > 0 ? (containerWidth - 12) / numTabs : 0;

  useEffect(() => {
    if (itemWidth <= 0) return;
    const activeRouteKey = state.routes[activeIndex]?.key;
    const targetIdx = visibleRoutes.findIndex((r) => r.key === activeRouteKey);
    const safeIdx = targetIdx >= 0 ? targetIdx : 0;
    const targetLeft = 6 + safeIdx * itemWidth;
    const targetRight = targetLeft + itemWidth;

    const prevIdx = prevIdxRef.current;
    prevIdxRef.current = safeIdx;
    if (prevIdx === null) {
      plateLeft.setValue(targetLeft);
      plateRight.setValue(targetRight);
      return;
    }

    const movingRight = safeIdx > prevIdx;
    Animated.parallel([
      Animated.spring(plateLeft, {
        toValue: targetLeft,
        stiffness: movingRight ? 150 : 280,
        damping: movingRight ? 22 : 20,
        mass: 0.9,
        useNativeDriver: false,
      }),
      Animated.spring(plateRight, {
        toValue: targetRight,
        stiffness: movingRight ? 280 : 150,
        damping: movingRight ? 20 : 22,
        mass: 0.9,
        useNativeDriver: false,
      }),
      Animated.sequence([
        Animated.timing(pressScaleY, { toValue: 0.89, duration: 95, useNativeDriver: false }),
        Animated.spring(pressScaleY, { toValue: 1, stiffness: 320, damping: 20, useNativeDriver: false }),
      ]),
    ]).start();
  }, [activeIndex, itemWidth, state.routes, visibleRoutes, plateLeft, plateRight, pressScaleY]);

  const onLayout = (e: LayoutChangeEvent) => {
    setContainerWidth(e.nativeEvent.layout.width);
  };

  return (
    <View style={[navStyles.bottomContainer, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      <View style={navStyles.capsuleNav} onLayout={onLayout}>
        {itemWidth > 0 ? (
          <Animated.View
            style={[
              navStyles.activePill,
              {
                left: plateLeft,
                width: plateWidth,
                transform: [{ scaleY: pressScaleY }],
              },
            ]}
          >
            <View style={navStyles.plateTopSheen} />
          </Animated.View>
        ) : null}

        {visibleRoutes.map((route) => {
          const isFocused = state.routes[state.index].key === route.key;
          const { options } = descriptors[route.key];
          const label = options.title || route.name;
          const showUnreadDot = route.name === 'Notifications' && unreadAlerts > 0;

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name);
            }
          };

          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              style={navStyles.tabItem}
              accessibilityRole="button"
              accessibilityState={isFocused ? { selected: true } : {}}
              accessibilityLabel={options.tabBarAccessibilityLabel}
            >
              <View style={{ position: 'relative', alignItems: 'center', justifyContent: 'center' }}>
                {options.tabBarIcon
                  ? options.tabBarIcon({
                      focused: isFocused,
                      color: isFocused ? '#FFFFFF' : 'rgba(255, 255, 255, 0.48)',
                      size: 21,
                    })
                  : null}
                {showUnreadDot ? <View style={navStyles.unreadDot} /> : null}
              </View>
              <Text
                style={[
                  navStyles.tabLabel,
                  {
                    color: isFocused ? '#FFFFFF' : 'rgba(255, 255, 255, 0.50)',
                    fontWeight: isFocused ? '800' : '600',
                  },
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const navStyles = StyleSheet.create({
  bottomContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  capsuleNav: {
    flexDirection: 'row',
    width: '100%',
    maxWidth: 520,
    height: 64,
    backgroundColor: '#0D0F13',
    borderRadius: 32,
    padding: 6,
    alignItems: 'center',
    elevation: 16,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  activePill: {
    position: 'absolute',
    top: 6,
    height: 50,
    backgroundColor: '#262A32',
    borderRadius: 26,
    borderWidth: 1.25,
    borderColor: 'rgba(232, 240, 252, 0.46)',
    shadowColor: '#8CB9FF',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 6,
    overflow: 'hidden',
  },
  plateTopSheen: {
    height: 2,
    width: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    height: 50,
    zIndex: 2,
  },
  unreadDot: {
    position: 'absolute',
    top: -1,
    right: -4,
    width: 7,
    height: 7,
    borderRadius: 999,
    backgroundColor: '#E9EDF2',
    borderWidth: 1.5,
    borderColor: '#0D0F13',
  },
  tabLabel: {
    fontSize: 10,
    marginTop: 2,
    textAlign: 'center',
  },
});

function EmployeeTabs({
  user,
  onSignedOut,
}: {
  user?: MobileUser;
  onSignedOut: () => Promise<void>;
}) {
  return (
    <TabNav.Navigator
      tabBar={(props) => <AnimatedCapsuleTabBar {...props} />}
      screenOptions={({ navigation }) => ({
        headerStyle: { backgroundColor: T.warmSurface },
        headerTintColor: T.deepGreen,
        headerTitleStyle: HEADER_TITLE_STYLE,
        headerRight: () =>
          user ? (
            <View style={{ marginRight: 12 }}>
              <Pressable
                onPress={() => navigation.navigate('Profile')}
                style={{ padding: 4 }}
              >
                <ProfileBadge
                  compact
                  hideName
                  size={32}
                  name={user.name}
                  email={user.email}
                  avatarUrl={user.avatarUrl}
                />
              </Pressable>
            </View>
          ) : null,
      })}
    >
      <TabNav.Screen
        name="Home"
        component={HomeScreen}
        options={{
          title: 'Home',
          headerTitle: () => <BrandHeaderTitle title="SnapNPay" />,
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'home' : 'home-outline'} size={size - 2} color={color} />
          ),
        }}
      />
      <TabNav.Screen
        name="NewExpense"
        component={NewExpenseScreen}
        options={{
          title: 'New',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'add-circle' : 'add-circle-outline'} size={size - 2} color={color} />
          ),
        }}
      />
      <TabNav.Screen
        name="Submissions"
        component={SubmissionsScreen}
        options={{
          title: 'Submissions',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'receipt' : 'receipt-outline'} size={size - 2} color={color} />
          ),
        }}
      />
      <TabNav.Screen
        name="Notifications"
        component={NotificationsScreen}
        options={{
          title: 'Alerts',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'notifications' : 'notifications-outline'} size={size} color={color} />
          ),
        }}
      />
      {/* Hide Profile from bottom tabs since it's now accessible via the top-right header avatar */}
      <TabNav.Screen
        name="Profile"
        options={{
          tabBarButton: () => null,
          title: 'Profile',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'person' : 'person-outline'} size={size} color={color} />
          ),
        }}
      >
        {() => <ProfileScreen onSignedOut={onSignedOut} />}
      </TabNav.Screen>
    </TabNav.Navigator>
  );
}

function buildMobileSyncSignature(branding?: MobileBranding): string {
  if (!branding) return '';
  const ver = branding.configVersion || '1';
  const ssId = branding.workspaceSpreadsheetId || '';
  const drvId = branding.workspaceDriveFolderId || '';
  return `${ver}:${ssId}:${drvId}`;
}

export function RootNavigator() {
  const qc = useQueryClient();
  const [booting, setBooting] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const forceBootstrapRefreshRef = useRef(false);
  const managerRef = useState(() => new LoadingManager('cold'))[0];
  const [loadState, setLoadState] = useState<LoadingSnapshot>(() => managerRef.getState());

  useEffect(() => {
    return managerRef.subscribe(setLoadState);
  }, [managerRef]);

  const bootQuery = useQuery({
    queryKey: ['bootstrap'],
    queryFn: async () => {
      const mgr = managerRef;
      let activeStage: LoadingStage = 'AUTHENTICATING';
      try {
        mgr.startStage('AUTHENTICATING');
        mgr.completeStage('AUTHENTICATING');

        activeStage = 'LOADING_CONFIG';
        mgr.startStage('LOADING_CONFIG');
        const forceRefresh = forceBootstrapRefreshRef.current;
        forceBootstrapRefreshRef.current = false;
        let fresh;
        try {
          fresh = await mobileApi.getBootstrap(35000, forceRefresh);
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            const fbTok = await getFreshFirebaseIdToken(true).catch(() => null);
            if (fbTok) {
              const refreshed = await mobileApi.login({ firebaseIdToken: fbTok });
              await saveSessionToken(refreshed.token);
              fresh = await mobileApi.getBootstrap(35000, forceRefresh);
            } else {
              await clearSessionToken();
              setAuthenticated(false);
              throw err;
            }
          } else {
            throw err;
          }
        }
        if (!fresh?.branding) {
          throw new Error('Organization configuration payload is incomplete.');
        }
        mgr.completeStage('LOADING_CONFIG');

        activeStage = 'LOADING_PROFILE';
        mgr.startStage('LOADING_PROFILE');
        if (!fresh.user?.email) {
          throw new Error('User profile mapping could not be verified.');
        }
        mgr.completeStage('LOADING_PROFILE');

        activeStage = 'LOADING_DROPDOWNS';
        mgr.startStage('LOADING_DROPDOWNS');
        if (!Array.isArray(fresh.lists)) {
          throw new Error('Dropdown configuration failed to load.');
        }
        mgr.completeStage('LOADING_DROPDOWNS');

        activeStage = 'LOADING_SUBMISSIONS';
        mgr.startStage('LOADING_SUBMISSIONS');
        if (!qc.getQueryData(['records', '', ''])) {
          try {
            const rec = await mobileApi.listRecords({ page: 1, pageSize: 10 });
            qc.setQueryData(['records', '', ''], rec);
          } catch {
            // Non-blocking: Submissions screen fetches on mount
          }
        }
        mgr.completeStage('LOADING_SUBMISSIONS');

        activeStage = 'SYNCING_WORKSPACE';
        mgr.startStage('SYNCING_WORKSPACE');
        await cacheBootstrapConfig(fresh, buildMobileSyncSignature(fresh.branding));
        mgr.completeStage('SYNCING_WORKSPACE');

        activeStage = 'VERIFYING';
        mgr.startStage('VERIFYING');
        mgr.completeStage('VERIFYING');
        mgr.completeStage('READY');
        if (__DEV__ && mgr.getState().totalDurationMs !== undefined) {
          console.info(
            `[SnapNPay Mobile Startup] mode=${mgr.getState().startupMode} totalMs=${mgr.getState().totalDurationMs}`
          );
        }
        return fresh;
      } catch (err) {
        mgr.failStage(activeStage, err);
        throw err;
      }
    },
    enabled: authenticated,
    retry: 1,
  });

  useEffect(() => {
    const branding = bootQuery.data?.branding;
    if (branding) {
      applyMobileBranding(branding.primaryColor, branding.secondaryColor);
    }
  }, [bootQuery.data?.branding?.primaryColor, bootQuery.data?.branding?.secondaryColor]);

  const handleSignOut = useCallback(async () => {
    await signOutFirebaseAndGoogle();
    await clearSessionToken();
    qc.clear();
    setAuthenticated(false);
  }, [qc]);

  useEffect(() => {
    return registerMobileSessionHandlers({
      onRefreshSession: async () => {
        const fbTok = await getFreshFirebaseIdToken(true).catch(() => null);
        if (!fbTok) return null;
        const refreshed = await mobileApi.login({ firebaseIdToken: fbTok }).catch(() => null);
        if (!refreshed?.token) return null;
        await saveSessionToken(refreshed.token);
        return refreshed.token;
      },
      onSessionExpired: async () => {
        await clearSessionToken();
        qc.clear();
        setAuthenticated(false);
      },
    });
  }, [qc]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const mgr = managerRef;
      mgr.reset('cold');
      mgr.completeStage('INITIALIZING');
      try {
        mgr.startStage('RESTORING_SESSION');
        const token = await getSessionToken().catch(() => null);
        mgr.completeStage('RESTORING_SESSION');

        mgr.startStage('RESTORING_CACHE');
        const cached = await loadCachedBootstrapConfig<{
          user: MobileUser;
          branding: MobileBranding;
          lists: MobileDropdownOption[];
        }>().catch(() => null);

        if (cached?.value?.user && cached?.value?.branding) {
          qc.setQueryData(['bootstrap'], cached.value);
          mgr.reset('cached');
          mgr.completeStage('INITIALIZING');
          mgr.completeStage('RESTORING_SESSION');
          mgr.completeStage('RESTORING_CACHE');
          mgr.completeStage('READY');
        } else {
          mgr.completeStage('RESTORING_CACHE');
        }
        if (mounted) {
          setAuthenticated(Boolean(token));
          setBooting(false);
        }
      } catch (err) {
        mgr.failStage('RESTORING_SESSION', err);
        if (mounted) {
          setAuthenticated(false);
          setBooting(false);
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [qc, managerRef]);

  // Keep Firebase ID token synced & refresh server-driven config version on foreground
  useEffect(() => {
    if (!authenticated) return;

    let unsubToken = () => {};
    let unsubFcm = () => {};
    let unsubNet = () => {};

    try {
      unsubToken = subscribeFirebaseAuthChanges(async (fbUser) => {
        if (fbUser) {
          const existing = await getSessionToken().catch(() => null);
          if (!existing) {
            const freshIdTok = await getFreshFirebaseIdToken(false).catch(() => null);
            if (freshIdTok) {
              try {
                const exchanged = await mobileApi.login({ firebaseIdToken: freshIdTok });
                await saveSessionToken(exchanged.token);
              } catch {
                // Keep manual login surface cleanly if backend denies access
              }
            }
          }
        }
      });
    } catch {
      // Safe fallback
    }

    try {
      void registerForFcmPushNotificationsAsync().then((fcmToken) => {
        if (fcmToken) {
          void mobileApi.registerPushToken({ fcmToken }).catch(() => {});
        }
      }).catch(() => {});
    } catch {
      // Safe fallback
    }

    try {
      unsubFcm = subscribeRealtimeFcmEvents({
        onConfigUpdated: () => {
          qc.invalidateQueries({ queryKey: ['bootstrap'] });
        },
        onReimbursementUpdated: (rid) => {
          if (rid) qc.invalidateQueries({ queryKey: ['record', rid] });
          qc.invalidateQueries({ queryKey: ['records'] });
          qc.invalidateQueries({ queryKey: ['dashboard'] });
        },
        onTokenRefresh: (fcmToken) => {
          void mobileApi.registerPushToken({ fcmToken }).catch(() => {});
        },
      });
    } catch {
      // Safe fallback
    }

    const triggerAutoQueueFlush = async () => {
      if (!(await isAutoSyncEnabled())) return;
      const res = await flushOfflineQueue(
        async (att, clientRequestId) => {
          if (att.driveFileId && att.driveUrl) {
            return { driveFileId: att.driveFileId, driveUrl: att.driveUrl };
          }
          const base64 = att.base64Content || (await readLocalFileSafe(att.localUri));
          const up = await mobileExtendedApi.uploadDocument({
            filename: att.filename,
            mimeType: att.mimeType,
            base64Content: base64,
            kind: att.kind,
            recordId: clientRequestId,
          });
          return { driveFileId: up.document.driveFileId, driveUrl: up.document.driveUrl };
        },
        (payload) => mobileApi.createRecord(payload)
      );
      if (res.synced > 0) {
        qc.invalidateQueries({ queryKey: ['records'] });
        qc.invalidateQueries({ queryKey: ['dashboard'] });
      }
    };

    try {
      unsubNet = startAutoSyncMonitor(triggerAutoQueueFlush);
    } catch {
      // Safe fallback
    }

    const performRealtimeRefresh = async (includeLists = false) => {
      try {
        const ver = await mobileApi.getConfigVersion();
        const cached = await loadCachedBootstrapConfig<{ branding: MobileBranding }>();
        const remoteSig = ver.syncSignature || `${ver.version || '1'}:${ver.spreadsheetId || ''}:${ver.driveFolderId || ''}`;
        const localSig = cached?.version || buildMobileSyncSignature(cached?.value?.branding);
        if (!localSig || (remoteSig && localSig !== remoteSig)) {
          forceBootstrapRefreshRef.current = true;
          void qc.invalidateQueries({ queryKey: ['bootstrap'] });
          void qc.invalidateQueries({ queryKey: ['records'] });
          void qc.invalidateQueries({ queryKey: ['dashboard'] });
          void qc.invalidateQueries({ queryKey: ['reports'] });
        }
        if (includeLists) {
          void qc.invalidateQueries({ queryKey: ['records'] });
          void qc.invalidateQueries({ queryKey: ['dashboard'] });
          void qc.invalidateQueries({ queryKey: ['notifications'] });
        }
      } catch {
        // Offline or transient network pause
      }
    };

    // Check immediately when session becomes active so new Sheets/Rules/Dropdowns apply right away.
    void performRealtimeRefresh(true);

    const fgTimer = setInterval(() => {
      if (AppState.currentState === 'active') {
        void performRealtimeRefresh(false);
      }
    }, 90_000);

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void performRealtimeRefresh(true);
        void triggerAutoQueueFlush();
      }
    });

    return () => {
      clearInterval(fgTimer);
      unsubToken();
      unsubFcm();
      unsubNet();
      appStateSub.remove();
    };
  }, [authenticated, qc]);

  if (booting) {
    return (
      <LoadingScreen
        stage={loadState.stage}
        targetProgress={loadState.progress}
        subtitle={loadState.subtitle}
      />
    );
  }

  if (authenticated && bootQuery.isLoading && !bootQuery.data) {
    return (
      <LoadingScreen
        stage={loadState.stage === 'ERROR' ? 'LOADING_CONFIG' : loadState.stage}
        targetProgress={loadState.progress}
        subtitle={loadState.subtitle}
      />
    );
  }

  if (authenticated && bootQuery.isError && !bootQuery.data) {
    const info = classifyLoadingError(bootQuery.error);
    return (
      <LoadingScreen
        stage="ERROR"
        targetProgress={0}
        errorCode={loadState.errorCode || info.code}
        errorMessage={loadState.errorMessage || info.message}
        onRetry={() => {
          managerRef.reset('cold');
          managerRef.completeStage('INITIALIZING');
          managerRef.completeStage('RESTORING_SESSION');
          managerRef.completeStage('RESTORING_CACHE');
          void bootQuery.refetch();
        }}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  return (
    <NavigationContainer>
      {!authenticated ? (
        <AuthStackNav.Navigator
          screenOptions={{
            headerStyle: { backgroundColor: T.warmSurface },
            headerTintColor: T.deepGreen,
            headerTitleStyle: HEADER_TITLE_STYLE,
            headerBackTitleStyle: HEADER_BACK_TITLE_STYLE,
            contentStyle: { backgroundColor: T.warmSurface },
          }}
        >
          <AuthStackNav.Screen name="Login" options={{ headerShown: false }}>
            {(props) => (
              <LoginScreen
                {...props}
                onAuthenticated={() => {
                  setAuthenticated(true);
                  void qc.invalidateQueries({ queryKey: ['bootstrap'] });
                  void qc.invalidateQueries({ queryKey: ['dashboard'] });
                }}
              />
            )}
          </AuthStackNav.Screen>
          <AuthStackNav.Screen name="ForgotPassword" component={ForgotPasswordScreen} options={{ title: 'Reset Password' }} />
          <AuthStackNav.Screen name="VerifyEmail" options={{ title: 'Verify Email' }}>
            {(props) => (
              <VerifyEmailScreen
                {...props}
                onAuthenticated={() => {
                  setAuthenticated(true);
                  void qc.invalidateQueries({ queryKey: ['bootstrap'] });
                  void qc.invalidateQueries({ queryKey: ['dashboard'] });
                }}
              />
            )}
          </AuthStackNav.Screen>
        </AuthStackNav.Navigator>
      ) : (
        <MainStackNav.Navigator
          screenOptions={{
            headerStyle: { backgroundColor: T.warmSurface },
            headerTintColor: T.deepGreen,
            headerTitleStyle: HEADER_TITLE_STYLE,
            headerBackTitleStyle: HEADER_BACK_TITLE_STYLE,
            contentStyle: { backgroundColor: T.warmSurface },
          }}
        >
          <MainStackNav.Screen name="EmployeeTabs" options={{ headerShown: false }}>
            {() => (
              <EmployeeTabs
                user={bootQuery.data?.user}
                onSignedOut={handleSignOut}
              />
            )}
          </MainStackNav.Screen>
          <MainStackNav.Screen name="SubmissionDetail" component={SubmissionDetailScreen} options={{ title: 'Expense Details' }} />
        </MainStackNav.Navigator>
      )}
    </NavigationContainer>
  );
}
