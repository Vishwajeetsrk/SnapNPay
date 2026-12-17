export const IOS_MERRIWEATHER_FAMILY = 'Merriweather 24pt';

export const ANDROID_MERRIWEATHER_FACES = {
  regular: 'Merriweather-Regular',
  medium: 'Merriweather-Medium',
  semiBold: 'Merriweather-SemiBold',
  bold: 'Merriweather-Bold',
  extraBold: 'Merriweather-ExtraBold',
  italic: 'Merriweather-Italic',
  boldItalic: 'Merriweather-BoldItalic',
} as const;

export const IOS_MERRIWEATHER_POSTSCRIPT = {
  regular: 'Merriweather24pt-Regular',
  medium: 'Merriweather24pt-Medium',
  semiBold: 'Merriweather24pt-SemiBold',
  bold: 'Merriweather24pt-Bold',
  extraBold: 'Merriweather24pt-ExtraBold',
  italic: 'Merriweather24pt-Italic',
  boldItalic: 'Merriweather24pt-BoldItalic',
} as const;

export interface ResolvedTextStyleOverride {
  fontFamily: string;
  fontWeight?: 'normal';
  fontStyle?: 'normal';
}

function parseNumericWeight(rawWeight: unknown): number {
  if (typeof rawWeight === 'number' && Number.isFinite(rawWeight)) {
    return rawWeight;
  }
  if (typeof rawWeight === 'string') {
    const trimmed = rawWeight.trim().toLowerCase();
    if (trimmed === 'bold') return 700;
    if (trimmed === 'normal' || trimmed === '') return 400;
    const parsed = Number.parseInt(trimmed, 10);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 400;
}

/**
 * Resolves the global Merriweather font override for RN Text/TextInput styles.
 * Returns null whenever an explicit fontFamily (such as 'Ionicons' or 'monospace') is already set.
 */
export function resolveGlobalMerriweatherOverride(
  flatStyle: Record<string, unknown> | undefined | null,
  platformOS: string,
): ResolvedTextStyleOverride | null {
  const existingFamily = typeof flatStyle?.fontFamily === 'string' ? flatStyle.fontFamily.trim() : '';
  if (existingFamily.length > 0) {
    return null;
  }

  if (platformOS === 'ios') {
    return { fontFamily: IOS_MERRIWEATHER_FAMILY };
  }

  if (platformOS !== 'android') {
    return { fontFamily: IOS_MERRIWEATHER_FAMILY };
  }

  const numericWeight = parseNumericWeight(flatStyle?.fontWeight);
  const isItalic = flatStyle?.fontStyle === 'italic';

  let fontFamily: string = ANDROID_MERRIWEATHER_FACES.regular;
  if (isItalic && numericWeight >= 650) {
    fontFamily = ANDROID_MERRIWEATHER_FACES.boldItalic;
  } else if (isItalic) {
    fontFamily = ANDROID_MERRIWEATHER_FACES.italic;
  } else if (numericWeight >= 800) {
    fontFamily = ANDROID_MERRIWEATHER_FACES.extraBold;
  } else if (numericWeight >= 650) {
    fontFamily = ANDROID_MERRIWEATHER_FACES.bold;
  } else if (numericWeight >= 550) {
    fontFamily = ANDROID_MERRIWEATHER_FACES.semiBold;
  } else if (numericWeight >= 450) {
    fontFamily = ANDROID_MERRIWEATHER_FACES.medium;
  }

  // Android ReactFontManager resolves asset filenames with weight suffixes unless weight/style are normalized.
  return {
    fontFamily,
    fontWeight: 'normal',
    fontStyle: 'normal',
  };
}
