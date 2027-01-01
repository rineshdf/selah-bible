import React, { memo, useState } from 'react';
import { View, Text, Pressable, type FlatListProps } from 'react-native';
import Animated, {
  Easing,
  LinearTransition,
  useAnimatedStyle,
  useDerivedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { useAppTheme } from '@/constants/ThemeContext';
import { useMotion, follow } from './Motion';

export const rowTransition = LinearTransition.duration(180).easing(Easing.bezier(0.22, 0.75, 0.2, 1));

export const Chevron = memo(function Chevron({ open }: { open: boolean }) {
  const { theme } = useAppTheme(),
    motion = useMotion();
  const rotation = useAnimatedStyle(
    () => ({
      transform: [
        { rotate: motion ? withSpring(open ? '90deg' : '0deg', follow) : open ? '90deg' : '0deg' },
      ],
    }),
    [open, motion],
  );
  return (
    <Animated.View pointerEvents="none" style={rotation}>
      <Svg width={18} height={18} viewBox="0 0 18 18" accessible={false}>
        <Path
          d="M6.5 4 11.5 9 6.5 14"
          fill="none"
          stroke={theme.textMuted}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
        />
      </Svg>
    </Animated.View>
  );
});

const foldTiming = { duration: 180, easing: Easing.bezier(0.22, 0.8, 0.24, 1) };
// For compact summaries only. Lists keep their own virtualization and animate cells.
export function Fold({ open, children }: { open: boolean; children: React.ReactNode }) {
  const motion = useMotion();
  const [height, measure] = useState(0);
  const progress = useDerivedValue(
    () => (motion ? withTiming(open ? 1 : 0, foldTiming) : open ? 1 : 0),
    [motion, open],
  );
  const style = useAnimatedStyle(
    () => ({ height: Math.max(0, progress.get() * height), opacity: Math.min(1, progress.get() * 1.7) }),
    [height],
  );
  return (
    <Animated.View
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
      pointerEvents={open ? 'auto' : 'none'}
      style={[{ overflow: 'hidden' }, height ? style : !open ? { height: 0 } : null]}
    >
      <View
        onLayout={(e) => measure(Math.ceil(e.nativeEvent.layout.height))}
        style={{ flexShrink: 0, width: '100%' }}
      >
        {children}
      </View>
    </Animated.View>
  );
}

export function MovingCell({
  children,
  onLayout,
  style,
  onFocusCapture,
}: React.ComponentProps<NonNullable<FlatListProps<unknown>['CellRendererComponent']>>) {
  const motion = useMotion();
  return (
    <Animated.View
      layout={motion ? rowTransition : undefined}
      style={style}
      onLayout={onLayout}
      onFocusCapture={onFocusCapture}
    >
      {children}
    </Animated.View>
  );
}

// A single contextual action, aligned with its heading. With just one group,
// the section's own chevron is enough.
export function GroupAction({
  open,
  noun,
  toggle,
}: {
  open: boolean;
  noun: 'versions' | 'entries';
  toggle: () => void;
}) {
  const { theme: t } = useAppTheme();
  return (
    <Pressable
      onPress={toggle}
      accessibilityRole="button"
      accessibilityLabel={`${open ? 'Collapse' : 'Expand'} all ${noun === 'versions' ? 'language groups' : 'past days'}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: 5,
        minHeight: 44,
        maxWidth: '58%',
      }}
    >
      <Text
        adjustsFontSizeToFit
        numberOfLines={1}
        style={{
          fontWeight: '500',
          fontSize: 15,
          flexShrink: 1,
          color: t.primary,
          includeFontPadding: false,
        }}
      >
        {open ? 'Hide' : 'Show'} {noun}
      </Text>
      <Svg width={16} height={16} viewBox="0 0 16 16" accessible={false}>
        <Path
          d={open ? 'M4 2 8 6 12 2M4 14 8 10 12 14' : 'M4 6 8 2 12 6M4 10 8 14 12 10'}
          fill="none"
          stroke={t.primary}
          strokeWidth={1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}
