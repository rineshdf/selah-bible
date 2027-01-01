import React, { useEffect, useRef } from 'react';
import { follow, useMotion, paneEntry } from './Motion';
import { ScalePressable } from './ScalePressable';
import { GestureHandlerRootView, GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useAppTheme } from '@/constants/ThemeContext';

const paths = {
  sparkle: 'M10 4Q10 12 2 12Q10 12 10 21Q10 12 18 12Q10 12 10 4ZM19 2v6m-3-3h6',
  prayer: 'M3 21l6-4 3-10V3Q9 2 8 7L6 12 2 15M21 21l-6-4-3-10V3q3-1 4 4l2 5 4 3M4 14l3 4m13-4-3 4',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  moon: 'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11ZM17 3v6m-3-3h6',
  cloud: 'M6 18a4 4 0 0 1-1-8 7 7 0 0 1 14-1 5 5 0 0 1 0 9m-7 2v-9l-3 3m3-3 3 3',
  verse: 'M12 8Q8 5 2 6v13q6-1 10 2l4-2M12 8v13M19 3v8m-4-4h8M22 13v6',
  list: 'M3 6l2 2 4-5M3 17l2 2 4-5M13 6h8m-8 11h8',

  book: 'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1Zm0 0v14',
  archive: 'M3 4h18v5H3zM5 9v11h14V9M10 13h4',
  trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
  restore: 'M3 4v6h6M3 10a9 9 0 1 1 2 8M12 7v5l3 2',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6',
  mark: 'M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4Z',
  notes: 'M5 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5ZM3 8h4m-4 8h4m3-8h5m-5 4h4',
  walk: 'M2 16h20M6 20h12M6 16a6 6 0 0 1 12 0M12 3v3M3 7l2 2m16-2-2 2',
  progress: 'M4 12a8 8 0 1 0 8-8M4 7l3-3M9 12l2 2 5-6',
  library: 'M3 4v16m4-16v16m5-16v16m3-15 5 15',
  close: 'M6 6l12 12M6 18 18 6',
  next: 'm9 6 6 6-6 6',
  back: 'm15 6-6 6 6 6',
  down: 'm6 9 6 6 6-6',
  check: 'm4 12 5 5L20 6',
  plus: 'M12 4v16M4 12h16',
  calendar: 'M4 6h16v15H4ZM8 3v5m8-5v5M4 11h16m-12 5h2',
  history: 'M4 11a8 8 0 1 1 2 7M3 6v5h5m4-3v5l3 2',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  pencil: 'm4 16 12-12q2-2 4 0t0 4L8 20l-5 1Zm10-10 4 4',
};
export type GlyphName = keyof typeof paths;
export function Glyph({
  name,
  size = 22,
  color,
  active = false,
}: {
  name: GlyphName;
  size?: number;
  color: string;
  active?: boolean;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      <Path
        d={paths[name]}
        stroke={color}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={active ? 2.35 : 1.8}
        fill="none"
      />
    </Svg>
  );
}
export function Action({
  label,
  onPress,
  icon,
  solid = false,
  small = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  icon?: GlyphName;
  solid?: boolean;
  small?: boolean;
  disabled?: boolean;
}) {
  const { theme: t } = useAppTheme();
  const color = solid ? t.primaryForeground : t.primary;
  return (
    <ScalePressable
      accessibilityRole="button"
      disabled={disabled}
      accessibilityState={{ disabled }}
      onPress={onPress}
      style={[
        kit.row,
        {
          borderWidth: 0,
          borderRadius: 26,
          backgroundColor: solid ? t.primary : t.primary + '1B',
          opacity: disabled ? 0.45 : 1,
          minHeight: 44,
          paddingHorizontal: small ? 10 : 15,
          justifyContent: 'center',
        },
      ]}
    >
      {icon && <Glyph name={icon} color={color} size={18} />}
      <Text style={{ fontSize: 14, color, fontWeight: '700', flexShrink: 1, textAlign: 'center' }}>
        {label}
      </Text>
    </ScalePressable>
  );
}
export function Sheet({
  title,
  onClose,
  children,
  footer,
  pinned,
  scrollKey,
  locked = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  pinned?: React.ReactNode;
  scrollKey?: string;
  locked?: boolean;
}) {
  const { theme: t } = useAppTheme(),
    insets = useSafeAreaInsets(),
    { width, height } = useWindowDimensions();
  const wide = width >= 700;
  const nativeSheet = Platform.OS === 'ios';
  const motion = useMotion();
  const drag = useSharedValue(motion && !nativeSheet ? 1 : 0);
  const distance = useSharedValue(height * 0.93);
  const closing = useRef(false);
  const exiting = useSharedValue(false);
  const latestClose = useRef(onClose);
  useEffect(() => {
    latestClose.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (!closing.current) drag.set(motion && !nativeSheet ? withSpring(0, follow) : 0);
  }, [drag, motion, nativeSheet]);
  function finish() {
    latestClose.current();
  }
  function dismiss() {
    if (locked || closing.current) return;
    closing.current = true;
    if (nativeSheet || !motion) {
      finish();
      return;
    }
    exiting.set(true);
    drag.set(
      withTiming(1, { duration: 175, easing: Easing.out(Easing.quad) }, (finished) => {
        'worklet';
        if (finished) scheduleOnRN(finish);
      }),
    );
  }
  const backdrop = useAnimatedStyle(() => ({ opacity: 1 - drag.get() }));
  const panel = useAnimatedStyle(() =>
    wide
      ? { transform: [{ scale: 1 - 0.04 * drag.get() }], opacity: 1 - drag.get() }
      : { transform: [{ translateY: drag.get() * distance.get() }], opacity: 1 },
  );
  const start = useSharedValue(0);
  const gesture = usePanGesture({
    enabled: !locked && !nativeSheet && !wide,
    activeOffsetY: 6,
    failOffsetX: [-16, 16],
    maxPointers: 1,
    onActivate: () => {
      'worklet';
      start.set(drag.get());
    },
    onUpdate: (e) => {
      'worklet';
      if (motion && !exiting.get())
        drag.set(Math.max(0, Math.min(1, start.get() + e.translationY / distance.get())));
    },
    onDeactivate: (e) => {
      'worklet';
      if (exiting.get()) return;
      if (
        !e.canceled &&
        e.velocityY > -160 &&
        (e.translationY > distance.get() * 0.27 || (e.translationY > 16 && e.velocityY > 720))
      )
        scheduleOnRN(dismiss);
      else drag.set(motion ? withSpring(0, follow) : 0);
    },
  });

  return (
    <Modal
      transparent={!nativeSheet}
      visible
      animationType={nativeSheet && motion ? 'slide' : 'none'}
      presentationStyle={nativeSheet ? (wide ? 'formSheet' : 'pageSheet') : 'overFullScreen'}
      allowSwipeDismissal={nativeSheet && !locked}
      onRequestClose={dismiss}
      statusBarTranslucent
    >
      <GestureHandlerRootView style={{ flex: 1 }}>
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: wide ? 'center' : 'flex-end',
            paddingHorizontal: Math.max(insets.left, insets.right),
            backgroundColor: nativeSheet ? t.card : undefined,
          }}
        >
          {!nativeSheet && (
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: '#0000009A',
                },
                backdrop,
              ]}
            >
              <Pressable
                style={StyleSheet.absoluteFill}
                accessibilityLabel="Dismiss"
                onPress={dismiss}
              />
            </Animated.View>
          )}
          <Animated.View
            onLayout={(e) => {
              distance.set(Math.max(1, e.nativeEvent.layout.height));
            }}
            style={[
              {
                backgroundColor: t.card,
                width: '100%',
                paddingBottom: wide ? 14 : Math.max(insets.bottom, 14),
                ...(nativeSheet
                  ? { flex: 1 }
                  : {
                      maxHeight: Math.min(height - insets.top - 12, height * 0.92),
                      height: pinned ? height * 0.87 : undefined,
                      maxWidth: wide ? 620 : undefined,
                      borderRadius: wide ? 28 : 0,
                      borderTopLeftRadius: 28,
                      borderTopRightRadius: 28,
                    }),
              },
              nativeSheet ? null : panel,
            ]}
          >
            <GestureDetector gesture={gesture}>
              <View>
                {!wide && (
                  <View
                    style={{
                      backgroundColor: t.textMuted,
                      opacity: 0.6,
                      width: 38,
                      height: 5,
                      borderRadius: 3,
                      alignSelf: 'center',
                      marginTop: 8,
                    }}
                  />
                )}
                <View style={[kit.row, { paddingLeft: 20, paddingRight: 10, paddingVertical: 6 }]}>
                  <Text style={[kit.title, { color: t.text, flex: 1 }]}>{title}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Close"
                    disabled={locked}
                    onPress={dismiss}
                    style={kit.tap}
                  >
                    <Glyph name="close" color={t.text} />
                  </Pressable>
                </View>
              </View>
            </GestureDetector>
            {pinned && <View style={{ paddingHorizontal: 18, paddingBottom: 12 }}>{pinned}</View>}
            <ScrollView
              automaticallyAdjustKeyboardInsets
              key={scrollKey}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 10, gap: 12 }}
            >
              {scrollKey && motion ? (
                <Animated.View entering={paneEntry} style={{ gap: 12 }}>
                  {children}
                </Animated.View>
              ) : (
                children
              )}
            </ScrollView>
            {footer && <View style={{ paddingHorizontal: 20, paddingTop: 8 }}>{footer}</View>}
          </Animated.View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}
export function NumberGrid({
  numbers,
  selected = [],
  done = [],
  partial = [],
  onPick,
  label,
}: {
  numbers: number[];
  selected?: number[];
  done?: number[];
  partial?: number[];
  onPick: (n: number) => void;
  label: string;
}) {
  const { theme: t } = useAppTheme();
  const motion = useMotion();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {numbers.map((n) => {
        const chosen = selected.includes(n),
          read = done.includes(n),
          some = partial.includes(n);
        return (
          <Pressable
            key={n}
            accessibilityRole="button"
            accessibilityState={{ selected: chosen }}
            accessibilityLabel={`${label} ${n}${read ? ', read' : some ? ', partly read' : ''}`}
            onPress={() => onPick(n)}
            style={({ pressed }) => [
              kit.tap,
              {
                backgroundColor: chosen ? t.primary : read ? t.primary + '1F' : 'transparent',
                borderColor: read ? t.primary : t.border,
                borderWidth: 0,
                borderRadius: 24,
                transform: [{ scale: pressed && motion ? 0.97 : 1 }],
              },
            ]}
          >
            <Text
              adjustsFontSizeToFit
              numberOfLines={1}
              style={{
                fontSize: 16,
                fontWeight: chosen || read ? '800' : '500',
                color: chosen ? t.primaryForeground : read ? t.primary : t.text,
              }}
            >
              {n}
            </Text>
            {(some || read) && (
              <View
                style={{
                  position: 'absolute',
                  bottom: 4,
                  width: some ? 10 : 5,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: chosen ? t.primaryForeground : read ? t.primary : '#DA962E',
                }}
              />
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
export const kit = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tap: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 21, letterSpacing: -0.65, fontWeight: '500' },
  body: { fontSize: 15, lineHeight: 22 },
});
