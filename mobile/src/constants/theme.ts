import { Platform } from 'react-native';
import { ANDROID_MERRIWEATHER_FACES, IOS_MERRIWEATHER_FAMILY, IOS_MERRIWEATHER_POSTSCRIPT } from './fontResolver';

export const APP_FONTS = {
  family: Platform.OS === 'ios' ? IOS_MERRIWEATHER_FAMILY : ANDROID_MERRIWEATHER_FACES.regular,
  regular: Platform.OS === 'ios' ? IOS_MERRIWEATHER_POSTSCRIPT.regular : ANDROID_MERRIWEATHER_FACES.regular,
  medium: Platform.OS === 'ios' ? IOS_MERRIWEATHER_POSTSCRIPT.medium : ANDROID_MERRIWEATHER_FACES.medium,
  semiBold: Platform.OS === 'ios' ? IOS_MERRIWEATHER_POSTSCRIPT.semiBold : ANDROID_MERRIWEATHER_FACES.semiBold,
  bold: Platform.OS === 'ios' ? IOS_MERRIWEATHER_POSTSCRIPT.bold : ANDROID_MERRIWEATHER_FACES.bold,
  extraBold: Platform.OS === 'ios' ? IOS_MERRIWEATHER_POSTSCRIPT.extraBold : ANDROID_MERRIWEATHER_FACES.extraBold,
  italic: Platform.OS === 'ios' ? IOS_MERRIWEATHER_POSTSCRIPT.italic : ANDROID_MERRIWEATHER_FACES.italic,
  boldItalic: Platform.OS === 'ios' ? IOS_MERRIWEATHER_POSTSCRIPT.boldItalic : ANDROID_MERRIWEATHER_FACES.boldItalic,
} as const;

export interface AppTheme {
  primary: string;
  darkGreen: string;
  deepGreen: string;
  secondary: string;
  border: string;
  warmSurface: string;
  accentOrange: string;
  surface: string;
  text: string;
  muted: string;
  danger: string;
  warning: string;
  success: string;
}

export const DEFAULT_MOBILE_THEME: AppTheme = {
  primary: '#212EE4',
  darkGreen: '#1C3150',
  deepGreen: '#212EE4',
  secondary: '#F9B602',
  border: '#CDD8E9',
  warmSurface: '#FFFCF8',
  accentOrange: '#F9B602',
  surface: '#FFFFFF',
  text: '#142847',
  muted: '#575757',
  danger: '#DC2626',
  warning: '#D97706',
  success: '#16A34A',
};

function sanitizeNonGreenBrandColor(color?: string, fallback = '#212EE4'): string {
  const clean = String(color || '').trim();
  if (!clean || /^#?(347A3D|245F30|174422|2E7D32|166534|2E6A37|1E4624)/i.test(clean)) {
    return fallback;
  }
  return clean;
}

export function applyMobileBranding(primaryColor?: string, secondaryColor?: string) {
  const cleanP = sanitizeNonGreenBrandColor(primaryColor, '#212EE4');
  const cleanS = sanitizeNonGreenBrandColor(secondaryColor, '#F9B602');
  DEFAULT_MOBILE_THEME.primary = cleanP;
  DEFAULT_MOBILE_THEME.darkGreen = cleanP;
  DEFAULT_MOBILE_THEME.deepGreen = cleanP;
  if (secondaryColor && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(secondaryColor.trim())) {
    DEFAULT_MOBILE_THEME.secondary = cleanS;
  }
}
