import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GuardiansUmbrellaSvg } from './BrandMark';
import { LoadingProgress } from './LoadingProgress';
import { PrimaryButton } from './UiComponents';
import {
  clampLoadingProgress,
  STAGE_LABELS,
  STAGE_SUBTITLES,
  type LoadingStage,
} from '../utils/loadingProgress';

interface LoadingScreenProps {
  stage: LoadingStage;
  targetProgress: number;
  subtitle?: string;
  errorMessage?: string;
  errorCode?: string;
  onRetry?: () => void;
  onSignOut?: () => void;
}

export function LoadingScreen({
  stage,
  targetProgress,
  subtitle,
  errorMessage,
  errorCode,
  onRetry,
  onSignOut,
}: LoadingScreenProps) {
  const { width } = useWindowDimensions();
  const logoSize = width >= 640 ? 92 : 76;
  const safeTarget = clampLoadingProgress(targetProgress);
  const [elapsedSec, setElapsedSec] = useState(0);

  const fadeScale = useRef(new Animated.Value(0.96)).current;
  const fadeOpacity = useRef(new Animated.Value(0)).current;
  const floatY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let floatLoop: Animated.CompositeAnimation | null = null;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduceMotion) => {
      if (reduceMotion) {
        fadeScale.setValue(1);
        fadeOpacity.setValue(1);
        floatY.setValue(0);
        return;
      }
      Animated.parallel([
        Animated.timing(fadeOpacity, {
          toValue: 1,
          duration: 320,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(fadeScale, {
          toValue: 1,
          duration: 360,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();

      floatLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(floatY, {
            toValue: -3,
            duration: 1800,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(floatY, {
            toValue: 0,
            duration: 1800,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ])
      );
      floatLoop.start();
    });
    return () => {
      floatLoop?.stop();
    };
  }, [fadeOpacity, fadeScale, floatY]);

  useEffect(() => {
    if (stage === 'READY' || stage === 'ERROR') {
      setElapsedSec(0);
      return;
    }
    const t = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [stage]);

  const isError = stage === 'ERROR';
  const label = STAGE_LABELS[stage] || 'LOADING...';
  const resolvedSubtitle = subtitle || STAGE_SUBTITLES[stage];

  return (
    <SafeAreaView style={styles.safeRoot}>
      <View style={styles.center}>
        <Animated.View
          style={{
            opacity: fadeOpacity,
            transform: [{ scale: fadeScale }, { translateY: isError ? 0 : floatY }],
          }}
        >
          <GuardiansUmbrellaSvg size={logoSize} />
        </Animated.View>

        {isError ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorHeading}>Unable to load</Text>
            <Text style={styles.errorMsg}>
              {errorMessage || 'SnapNPay could not finish connecting to the workspace.'}
            </Text>
            {errorCode ? <Text style={styles.errorRef}>Ref: {errorCode}</Text> : null}
            <View style={styles.errorActions}>
              {onRetry ? <PrimaryButton label="Try Again" iconName="refresh-outline" onPress={onRetry} /> : null}
              {onSignOut ? (
                <PrimaryButton label="Sign Out" iconName="log-out-outline" variant="secondary" onPress={onSignOut} />
              ) : null}
            </View>
          </View>
        ) : (
          <LoadingProgress
            progress={safeTarget}
            label={label}
            subtitle={resolvedSubtitle}
            isSlow={elapsedSec >= 6}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeRoot: {
    flex: 1,
    backgroundColor: '#FFFCF8',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  errorBox: {
    width: '100%',
    maxWidth: 300,
    alignItems: 'center',
    marginTop: 22,
  },
  errorHeading: {
    fontSize: 17,
    fontWeight: '800',
    color: '#142847',
    marginBottom: 8,
    textAlign: 'center',
  },
  errorMsg: {
    fontSize: 13.5,
    color: '#575757',
    textAlign: 'center',
    lineHeight: 20,
  },
  errorRef: {
    fontSize: 11.5,
    color: '#6B7280',
    marginTop: 8,
  },
  errorActions: {
    width: '100%',
    gap: 10,
    marginTop: 18,
  },
});
