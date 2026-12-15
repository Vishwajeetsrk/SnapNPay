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

export function applyMobileBranding(primaryColor?: string, secondaryColor?: string) {
  DEFAULT_MOBILE_THEME.primary = primaryColor || '#142847';
  DEFAULT_MOBILE_THEME.darkGreen = '#1C3150';
  DEFAULT_MOBILE_THEME.deepGreen = '#142847';
  DEFAULT_MOBILE_THEME.secondary = secondaryColor || '#314D7C';
  DEFAULT_MOBILE_THEME.accentOrange = '#FDBF08';
  DEFAULT_MOBILE_THEME.border = '#CDD8E9';
  DEFAULT_MOBILE_THEME.warmSurface = '#F4F7FA';
}
