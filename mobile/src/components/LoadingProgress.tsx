import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { clampLoadingProgress } from '../utils/loadingProgress';

interface LoadingProgressProps {
  progress: number;
  label?: string;
  subtitle?: string;
  isSlow?: boolean;
  compact?: boolean;
}

export function LoadingProgress({
  progress,
  label = 'LOADING...',
  subtitle,
  isSlow = false,
  compact = false,
}: LoadingProgressProps) {
  const { width } = useWindowDimensions();
  const safeProgress = clampLoadingProgress(progress);
  const trackWidth = Math.min(280, Math.max(200, Math.round(width * 0.56)));
  const animWidth = useRef(new Animated.Value(safeProgress)).current;
  const reduceMotionRef = useRef(false);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      reduceMotionRef.current = Boolean(enabled);
    });
  }, []);

  useEffect(() => {
    Animated.timing(animWidth, {
      toValue: safeProgress,
      duration: reduceMotionRef.current ? 80 : 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [safeProgress, animWidth]);

  const fillWidthInterpolated = animWidth.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
    extrapolate: 'clamp',
  });

  return (
    <View style={[styles.wrap, compact ? { width: '100%', marginTop: 6, alignItems: 'stretch' } : { width: trackWidth }]}>
      {label ? (
        <Text
          style={[
            styles.label,
            compact ? { fontSize: 11.5, letterSpacing: 1.2, marginBottom: 8, textAlign: 'left' } : undefined,
          ]}
        >
          {label}
        </Text>
      ) : null}
      <View
        style={styles.track}
        accessible
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 1, max: 100, now: safeProgress }}
        accessibilityLabel={subtitle || label}
      >
        <Animated.View style={[styles.fill, { width: fillWidthInterpolated }]} />
      </View>
      <View style={styles.metaRow}>
        <Text style={styles.subtitle} numberOfLines={1}>
          {(isSlow || compact) && subtitle ? subtitle : ''}
        </Text>
        <Text style={styles.pct}>{safeProgress}%</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    marginTop: 22,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 1.8,
    color: '#1F2937',
    marginBottom: 12,
    textAlign: 'center',
  },
  track: {
    width: '100%',
    height: 6,
    borderRadius: 999,
    backgroundColor: '#ECE7DF',
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: '#F9B602',
  },
  metaRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 7,
  },
  subtitle: {
    flex: 1,
    fontSize: 11.5,
    color: '#6B7280',
    marginRight: 8,
  },
  pct: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
  },
});
