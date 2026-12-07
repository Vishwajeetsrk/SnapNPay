import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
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

const styles = StyleSheet.create({
  frame: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: T.border,
    shadowColor: '#174422',
    shadowOpacity: 0.09,
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 8,
    elevation: 2,
  },
});
