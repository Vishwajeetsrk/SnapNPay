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
  primary: '#142847',
  darkGreen: '#1C3150',
  deepGreen: '#142847',
  secondary: '#314D7C',
  border: '#CDD8E9',
  warmSurface: '#F4F7FA',
  accentOrange: '#FDBF08',
  surface: '#FFFFFF',
  text: '#142847',
  muted: '#575757',
  danger: '#DC2626',
  warning: '#D97706',
  success: '#16A34A',
};

function isBrightBrandColor(hex?: string): boolean {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.42;
}

export function applyMobileBranding(primaryColor?: string, secondaryColor?: string) {
  const brightPrimary = isBrightBrandColor(primaryColor);
  DEFAULT_MOBILE_THEME.primary = brightPrimary ? '#142847' : (primaryColor || '#142847');
  DEFAULT_MOBILE_THEME.darkGreen = '#1C3150';
  DEFAULT_MOBILE_THEME.deepGreen = '#142847';
  DEFAULT_MOBILE_THEME.secondary = secondaryColor || '#314D7C';
  DEFAULT_MOBILE_THEME.accentOrange = brightPrimary && primaryColor ? primaryColor : '#FDBF08';
  DEFAULT_MOBILE_THEME.border = '#CDD8E9';
  DEFAULT_MOBILE_THEME.warmSurface = '#F4F7FA';
  DEFAULT_MOBILE_THEME.success = '#16A34A';
}
