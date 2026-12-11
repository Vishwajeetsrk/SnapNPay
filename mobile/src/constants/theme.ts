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
  primary: '#143266',
  darkGreen: '#0f254c',
  deepGreen: '#143266',
  secondary: '#314d7c',
  border: '#cdd8e9',
  warmSurface: '#f4f7fa',
  accentOrange: '#fdbf08',
  surface: '#ffffff',
  text: '#143266',
  muted: '#575757',
  danger: '#f50',
  warning: '#f59e0b',
  success: '#22c55e',
};

export function applyMobileBranding(primaryColor?: string, secondaryColor?: string) {
  DEFAULT_MOBILE_THEME.primary = primaryColor || '#143266';
  DEFAULT_MOBILE_THEME.secondary = secondaryColor || '#314d7c';
  DEFAULT_MOBILE_THEME.accentOrange = primaryColor || '#fdbf08';
  DEFAULT_MOBILE_THEME.border = secondaryColor ? `${secondaryColor}55` : '#cdd8e9';
  DEFAULT_MOBILE_THEME.warmSurface = '#f4f7fa';
}
