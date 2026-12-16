import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { DEFAULT_MOBILE_THEME as T } from '../constants/theme';

/**
 * Pure vector SVG of the official Guardians of Dreams umbrella logo
 * (pixel-verified against brand mark, #000000 outlines + #F9B602 amber quarter).
 */
export function GuardiansUmbrellaSvg({ size = 40 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 512 512" fill="none">
      <Path
        d="M 183.0 136.4 A 139.0 139.0 0 0 1 380.7 151.6 L 274.6 247.3 Z"
        stroke="#000000"
        strokeWidth={24}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <Path
        d="M 112.6 277.9 A 43.6 43.6 0 1 0 160.5 349.5 L 396.1 138.0"
        stroke="#000000"
        strokeWidth={24}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <Path
        d="M 297.7 271.6 L 400.4 182.0 A 149.1 149.1 0 0 1 369.7 357.9 Z"
        fill="#F9B602"
        stroke="#000000"
        strokeWidth={24}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function SnapNPayLogo({
  size = 56,
  variant = 'badge',
}: {
  size?: number;
  variant?: 'badge' | 'dark';
}) {
  const radius = Math.round(size * 0.25);
  const inner = Math.round(size * 0.78);
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel="SnapNPay Guardians of Dreams Logo"
      style={[
        styles.frame,
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: variant === 'dark' ? '#FFFFFF' : T.warmSurface,
        },
      ]}
    >
      <GuardiansUmbrellaSvg size={inner} />
    </View>
  );
}

/**
 * Official 4-color Google "G" SVG asset for standard Google Sign-In branding.
 */
export function GoogleGLogo({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <Path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <Path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
        fill="#FBBC05"
      />
      <Path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </Svg>
  );
}

export function AiProviderBrandSvg({
  provider,
  size = 24,
}: {
  provider: 'CLAUDE' | 'GEMINI' | 'OPENAI' | 'OPENROUTER';
  size?: number;
}) {
  if (provider === 'CLAUDE') {
    return (
      <Svg width={size} height={size} viewBox="0 0 28 28" fill="none">
        <Rect width={28} height={28} rx={8} fill="#FFF3EE" />
        <Line x1={14} y1={5} x2={14} y2={23} stroke="#D97757" strokeWidth={2.1} strokeLinecap="round" />
        <Line x1={6.2} y1={9.5} x2={21.8} y2={18.5} stroke="#D97757" strokeWidth={2.1} strokeLinecap="round" />
        <Line x1={21.8} y1={9.5} x2={6.2} y2={18.5} stroke="#D97757" strokeWidth={2.1} strokeLinecap="round" />
        <Line x1={9.5} y1={6.2} x2={18.5} y2={21.8} stroke="#D97757" strokeWidth={2.1} strokeLinecap="round" />
        <Line x1={18.5} y1={6.2} x2={9.5} y2={21.8} stroke="#D97757" strokeWidth={2.1} strokeLinecap="round" />
        <Circle cx={14} cy={14} r={3.2} fill="#D97757" />
      </Svg>
    );
  }
  if (provider === 'GEMINI') {
    return (
      <Svg width={size} height={size} viewBox="0 0 28 28" fill="none">
        <Rect width={28} height={28} rx={8} fill="#EEF4FF" />
        <Defs>
          <LinearGradient id="mobGemGrad" x1="5" y1="5" x2="23" y2="23" gradientUnits="userSpaceOnUse">
            <Stop offset="0%" stopColor="#1C7ED6" />
            <Stop offset="55%" stopColor="#5C7CFA" />
            <Stop offset="100%" stopColor="#9775FA" />
          </LinearGradient>
        </Defs>
        <Path
          d="M14 4.5C14.7 10 18 13.3 23.5 14C18 14.7 14.7 18 14 23.5C13.3 18 10 14.7 4.5 14C10 13.3 13.3 10 14 4.5Z"
          fill="url(#mobGemGrad)"
        />
      </Svg>
    );
  }
  if (provider === 'OPENAI') {
    return (
      <Svg width={size} height={size} viewBox="0 0 28 28" fill="none">
        <Rect width={28} height={28} rx={8} fill="#FEF9C3" />
        <Path
          d="M19.8 11.4a3.9 3.9 0 0 0-.34-3.2 3.95 3.95 0 0 0-4.26-1.89 3.95 3.95 0 0 0-7.03.52 3.95 3.95 0 0 0-2.64 5.91 3.95 3.95 0 0 0 .34 3.2 3.95 3.95 0 0 0 4.26 1.89 3.95 3.95 0 0 0 7.03-.52 3.95 3.95 0 0 0 2.64-5.91ZM14 16.4l-2.1-1.21v-2.42L14 11.56l2.1 1.21v2.42L14 16.4Z"
          stroke="#142847"
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
        <Circle cx={14} cy={14} r={1.4} fill="#142847" />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28" fill="none">
      <Rect width={28} height={28} rx={8} fill="#EEF2FF" />
      <Path d="M6.5 14H12.5M12.5 14L19 8.5M12.5 14L19 19.5" stroke="#1C3150" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={6.5} cy={14} r={2.3} fill="#4F46E5" />
      <Circle cx={20.2} cy={8.5} r={2.3} fill="#1C3150" />
      <Circle cx={20.2} cy={19.5} r={2.3} fill="#FDBF08" stroke="#1C3150" strokeWidth={1} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  frame: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: T.border,
    shadowColor: '#142847',
    shadowOpacity: 0.09,
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 8,
    elevation: 2,
  },
});
