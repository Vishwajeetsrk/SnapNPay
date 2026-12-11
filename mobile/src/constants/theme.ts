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
  primary: '#FDBF08',
  darkGreen: '#142847',
  deepGreen: '#142847',
  secondary: '#1C3150',
  border: '#CDD8E9',
  warmSurface: '#F4F7FA',
  accentOrange: '#FDBF08',
  surface: '#FFFFFF',
  text: '#142847',
  muted: '#575757',
  danger: '#FF5500',
  warning: '#F59E0B',
  success: '#22C55E',
};

export function applyMobileBranding(primaryColor?: string, secondaryColor?: string) {
  DEFAULT_MOBILE_THEME.primary = primaryColor || '#143266';
  DEFAULT_MOBILE_THEME.secondary = secondaryColor || '#314d7c';
  DEFAULT_MOBILE_THEME.accentOrange = primaryColor || '#fdbf08';
  DEFAULT_MOBILE_THEME.border = secondaryColor ? `${secondaryColor}55` : '#cdd8e9';
  DEFAULT_MOBILE_THEME.warmSurface = '#f4f7fa';
}
