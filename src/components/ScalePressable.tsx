import { useMotion } from './Motion';
import { useMemo, type ReactNode } from 'react';
import Animated, { cubicBezier } from 'react-native-reanimated';
import {
  Pressable,
  StyleSheet,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

const easePress = cubicBezier(0.23, 1, 0.32, 1);
const pressRetention = { top: 12, bottom: 12, left: 10, right: 10 };

export interface ScalePressableProps extends Omit<
  PressableProps,
  'style' | 'children' | 'android_ripple'
> {
  /**
   * Layout & visual styles. Layout flex styles are automatically forwarded to
   * the outer Pressable, while visual styles apply to the inner animated view.
   */
  style?: StyleProp<ViewStyle>;
  /** Rendered inside the animated view. */
  children?: ReactNode;
}

const LAYOUT_PROPERTIES = new Set([
  'flex',
  'flexGrow',
  'flexShrink',
  'flexBasis',
  'width',
  'minWidth',
  'maxWidth',
  'margin',
  'marginTop',
  'marginBottom',
  'marginLeft',
  'marginRight',
  'marginHorizontal',
  'marginVertical',
  'marginStart',
  'marginEnd',
  'alignSelf',
  'position',
  'top',
  'bottom',
  'left',
  'right',
  'start',
  'end',
  'zIndex',
]);

export function ScalePressable({ style, children, ...rest }: ScalePressableProps) {
  const motion = useMotion();
  const { outerStyle, innerStyle, flatStyle } = useMemo(() => {
    const flat = (StyleSheet.flatten(style) || {}) as ViewStyle;
    const outer: Record<string, unknown> = {};
    const inner: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(flat)) {
      if (value === undefined) continue;
      if (LAYOUT_PROPERTIES.has(key)) {
        (outer as Record<string, unknown>)[key] = value;
      } else {
        (inner as Record<string, unknown>)[key] = value;
      }
    }

    // Ensure wrapping a flex: 1 button never collapses its width
    const innerRecord = inner as Record<string, unknown>;
    if (flat.flex !== undefined) {
      innerRecord.flex = flat.flex;
    }
    if (flat.width !== undefined) {
      innerRecord.width = '100%';
    }
    if (flat.height !== undefined) {
      outer.height = flat.height;
      innerRecord.height = '100%';
    }
    if (flat.minHeight !== undefined) innerRecord.minHeight = flat.minHeight;
    if (flat.borderRadius !== undefined) {
      outer.borderRadius = flat.borderRadius;
    }

    return { outerStyle: outer, innerStyle: inner, flatStyle: flat };
  }, [style]);

  // Keep the hit area fixed. Only compact controls need a physical press.
  const small = typeof flatStyle.width === 'number' && flatStyle.width <= 88;
  const button = small || (!!flatStyle.borderRadius && flatStyle.minHeight === 44);
  const size = typeof flatStyle.width === 'number' ? flatStyle.width : 0;
  const slop =
    size && size < 44 ? { top: (44 - size) / 2, bottom: (44 - size) / 2, left: 3, right: 3 } : undefined;
  return (
    <Pressable
      style={outerStyle}
      unstable_pressDelay={0}
      hitSlop={slop}
      pressRetentionOffset={pressRetention}
      {...rest}
    >
      {button && motion ? (
        ({ pressed }) => (
          <Animated.View
            style={[
              innerStyle,
              {
                transform: [{ scale: pressed ? 0.97 : 1 }],
                transitionProperty: 'transform',
                transitionDuration: 110,
                transitionTimingFunction: easePress,
              },
            ]}
          >
            {children}
          </Animated.View>
        )
      ) : (
        <View style={innerStyle}>{children}</View>
      )}
    </Pressable>
  );
}
