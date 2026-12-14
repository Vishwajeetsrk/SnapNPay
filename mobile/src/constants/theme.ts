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
  primary: '#347A3D',
  darkGreen: '#245F30',
  deepGreen: '#174422',
  secondary: '#426448',
  border: '#DDE8DC',
  warmSurface: '#FFFCF8',
  accentOrange: '#FF8A45',
  surface: '#FFFFFF',
  text: '#174422',
  muted: '#5D7060',
  danger: '#DC2626',
  warning: '#D97706',
  success: '#16A34A',
};

export function applyMobileBranding(primaryColor?: string, secondaryColor?: string) {
  DEFAULT_MOBILE_THEME.primary = primaryColor || '#347A3D';
  DEFAULT_MOBILE_THEME.darkGreen = '#245F30';
  DEFAULT_MOBILE_THEME.deepGreen = '#174422';
  DEFAULT_MOBILE_THEME.secondary = secondaryColor || '#426448';
  DEFAULT_MOBILE_THEME.accentOrange = '#FF8A45';
  DEFAULT_MOBILE_THEME.border = '#DDE8DC';
  DEFAULT_MOBILE_THEME.warmSurface = '#FFFCF8';
}
