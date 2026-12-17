import { Platform, StyleSheet, Text, TextInput } from 'react-native';
import { resolveGlobalMerriweatherOverride } from './fontResolver';

type RenderComponentWithPatch = {
  render?: (props: Record<string, unknown>, ref: unknown) => unknown;
  __snapnpayMerriweatherPatched?: boolean;
};

function patchTextComponent(component: unknown) {
  const target = component as RenderComponentWithPatch | undefined;
  if (!target || typeof target.render !== 'function' || target.__snapnpayMerriweatherPatched) {
    return;
  }

  const origRender = target.render;
  target.__snapnpayMerriweatherPatched = true;
  target.render = function patchedMerriweatherRender(
    this: unknown,
    props: Record<string, unknown>,
    ref: unknown,
  ) {
    const rawStyle = props?.style;
    const flatStyle = rawStyle ? (StyleSheet.flatten(rawStyle as never) as Record<string, unknown> | undefined) : undefined;
    const override = resolveGlobalMerriweatherOverride(flatStyle, Platform.OS);

    if (!override) {
      return origRender.call(this, props, ref);
    }

    const nextStyle = Platform.OS === 'android' ? [rawStyle, override] : [override, rawStyle];
    return origRender.call(this, { ...props, style: nextStyle }, ref);
  };
}

/**
 * Installs Merriweather as the default typeface for all React Native Text and TextInput
 * components without overriding vector icon fonts (e.g. Ionicons) or monospace blocks.
 */
export function installGlobalMerriweatherFonts() {
  patchTextComponent(Text);
  patchTextComponent(TextInput);
}
