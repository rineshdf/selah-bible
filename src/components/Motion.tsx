import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Reanimated, {
  FadeInRight,
  FadeIn,
  Easing,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import React, { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Pressable,
  View,
  Text,
  I18nManager,
  StyleSheet,
} from 'react-native';
import { useAppTheme } from '@/constants/ThemeContext';
export const follow = { stiffness: 510, damping: 42, mass: 0.86, overshootClamping: true };
const Motion = createContext(true);
export function MotionProvider({ children }: { children: React.ReactNode }) {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let live = true;
    const change = (reduced: boolean) => {
      if (live) setEnabled(!reduced);
    };
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', change);
    AccessibilityInfo.isReduceMotionEnabled()
      .then(change)
      .catch(() => {});
    return () => {
      live = false;
      listener.remove();
    };
  }, []);
  return <Motion.Provider value={enabled}>{children}</Motion.Provider>;
}
export function useMotion() {
  return useContext(Motion);
}
export function settle(value: Animated.Value, toValue: number, velocity = 0) {
  return Animated.spring(value, {
    toValue,
    velocity,
    mass: 1,
    stiffness: 570,
    damping: 46,
    overshootClamping: true,
    useNativeDriver: true,
    isInteraction: false,
  });
}
// Retarget the same spring on a second touch. The initial state is already in place.
export function usePosition(target: number) {
  const motion = useMotion();
  const [value] = useState(() => new Animated.Value(target));
  const previous = React.useRef(target);
  useLayoutEffect(() => {
    const changed = target !== previous.current;
    previous.current = target;
    if (!motion) {
      value.setValue(target);
      return;
    }
    if (changed) settle(value, target).start();
  }, [target, motion, value]);
  return value;
}
export function Segments({
  labels,
  index,
  onSelect,
  accent,
}: {
  labels: readonly string[];
  index: number;
  onSelect: (i: number) => void;
  accent?: string;
}) {
  const { theme: t } = useAppTheme();
  const [width, setWidth] = useState(0);
  const w = width / labels.length;
  const motion = useMotion(),
    rtl = I18nManager.isRTL;
  const last = labels.length - 1;
  const selected = rtl ? last - index : index;
  const x = useSharedValue(selected);
  // Start on touch before a new journal section builds. Don't restart a
  // running gesture spring when its selected index reaches React.
  const tap = React.useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!motion || tap.current !== selected) x.set(motion ? withSpring(selected, follow) : selected);
    tap.current = null;
  }, [x, selected, motion]);
  const position = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() * w }] }));
  // Drag previews the selection. Commit only once on release so draft saves
  // and screen changes cannot fire for every tab crossed along the way.
  const pan = usePanGesture({
    enabled: w > 0 && last > 0,
    activeOffsetX: [-8, 8],
    failOffsetY: [-9, 9],
    maxPointers: 1,
    onUpdate: (e) => {
      'worklet';
      if (motion) x.set(Math.max(0, Math.min(last, e.x / w - 0.5)));
    },
    onDeactivate: (e) => {
      'worklet';
      const next =
        e.canceled || Math.abs(e.translationY) > 60
          ? selected
          : Math.max(0, Math.min(last, Math.floor(e.x / w)));
      x.set(motion ? withSpring(next, follow) : next);
      if (next !== selected) scheduleOnRN(onSelect, rtl ? last - next : next);
    },
  });
  return (
    <View style={{ borderRadius: 22, backgroundColor: t.isDark ? '#1C1C1E' : '#E8E8ED', padding: 3 }}>
      <GestureDetector gesture={pan}>
        <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ flexDirection: 'row' }}>
          {width > 0 && (
            <Reanimated.View
              pointerEvents="none"
              style={[
                {
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  bottom: 0,
                  width: w,
                  borderRadius: 20,
                  backgroundColor: t.isDark ? '#3B3B3F' : 'white',
                  shadowColor: '#000',
                  shadowOpacity: 0.14,
                  shadowRadius: 3,
                  shadowOffset: { height: 1, width: 0 },
                },
                position,
              ]}
            />
          )}
          {labels.map((label, i) => (
            <Pressable
              accessibilityRole="tab"
              key={label}
              accessibilityState={{ selected: i === index }}
              onPress={() => {
                if (index === i) return;
                tap.current = rtl ? last - i : i;
                x.set(motion ? withSpring(tap.current, follow) : tap.current);
                onSelect(i);
              }}
              hitSlop={{ top: 4, bottom: 4 }}
              style={{
                flex: 1,
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: 38,
                paddingHorizontal: 3,
              }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{
                  fontSize: 14,
                  fontWeight: i === index ? '700' : '500',
                  color: i === index ? (accent ?? t.text) : t.textMuted,
                }}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      </GestureDetector>
    </View>
  );
}
export function SelectionLine({ value, color }: { value: number; color: string }) {
  const [width, setWidth] = useState(0);
  const x = usePosition(Math.max(0, Math.min(1, value)) - 1);
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height: 2, overflow: 'hidden', backgroundColor: color + '20' }}
    >
      {!!width && (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: color, transform: [{ translateX: Animated.multiply(x, width) }] },
          ]}
        />
      )}
    </View>
  );
}
const revealPalette = FadeIn.duration(125);
export function Palette({ children }: { children: React.ReactNode }) {
  const motion = useMotion();
  return (
    <Reanimated.View
      entering={motion ? revealPalette : undefined}
      style={{ width: '100%', maxWidth: 420 }}
    >
      {children}
    </Reanimated.View>
  );
}

// Short, interruptible transitions for the content beneath a fixed selector.
export const paneEntry = FadeInRight.duration(145)
  .withInitialValues({ opacity: 0.88, transform: [{ translateX: 4 }] })
  .easing(Easing.bezier(0.23, 1, 0.32, 1));
