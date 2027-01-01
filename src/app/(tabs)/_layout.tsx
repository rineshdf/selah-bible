import { Tabs, useIsFocused } from 'expo-router';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  Easing,
  withTiming,
} from 'react-native-reanimated';
import { type ComponentProps, useRef, useState, useCallback, useLayoutEffect, useEffect } from 'react';
import { I18nManager, Keyboard, Platform, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/constants/ThemeContext';
import { Glyph, type GlyphName } from '@/components/FieldKit';
import { useMotion } from '@/components/Motion';
import { ScalePressable } from '@/components/ScalePressable';
import { tones } from '@/constants/colors';

const routes: [string, string, GlyphName][] = [
  ['index', 'Read', 'book'],
  ['progress', 'Progress', 'progress'],
  ['daily-walk', 'Journal', 'walk'],
  ['messages', 'Notes', 'pencil'],
  ['bibles', 'Library', 'library'],
  ['highlights', 'Saved', 'mark'],
];
type Props = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];
function Dock({ state, emitter, navigateToTab, rail }: Props & { rail: boolean }) {
  const { theme: t } = useAppTheme(),
    safe = useSafeAreaInsets(),
    { width, height } = useWindowDimensions();
  const [hidden, setHidden] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setHidden(true),
    );
    const hide = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setHidden(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const current = state.routes[state.index].name;
  const index = routes.findIndex(([name]) => name === current);
  const available = Math.min(590, width - safe.left - safe.right - 12);
  const unit = rail ? Math.min(80, (height - safe.top - safe.bottom - 38) / 6) : (available - 10) / 6;
  const motion = useMotion();
  const target = (i: number) => unit * (!rail && I18nManager.isRTL ? 5 - i : i);
  const selected = target(index);
  const position = useSharedValue(selected);
  const move = useCallback(
    (to: number) => {
      position.set(motion ? withSpring(to, travel) : to);
    },
    [position, motion],
  );
  // Start the indicator on tap, before the next page builds its rows.
  const lastTap = useRef(-1);
  useLayoutEffect(() => {
    if (!motion || lastTap.current !== selected) move(selected);
    lastTap.current = -1;
  }, [move, selected, lastTap, motion]);
  const indicator = useAnimatedStyle(() => ({
    transform: rail ? [{ translateY: position.get() }] : [{ translateX: position.get() }],
  }));
  const colors = tones(t.isDark);
  const accent = [t.primary, colors.pink, colors.violet, colors.gold, colors.cyan, colors.red];

  if (hidden && !rail) return null;
  const item = ([name, label, icon]: (typeof routes)[number], i: number) => {
    const r = state.routes.find((x) => x.name === name);
    if (!r) return null;
    const focused = name === current;
    const ink = focused ? accent[i] : t.textMuted;
    return (
      <ScalePressable
        key={name}
        accessibilityRole="tab"
        accessibilityLabel={label}
        accessibilityState={{ selected: focused }}
        onLongPress={() => emitter.emit({ type: 'tabLongPress', target: r.key })}
        onPress={() => {
          const e = emitter.emit({ type: 'tabPress', target: r.key, canPreventDefault: true });
          if (!focused && !e.defaultPrevented) {
            lastTap.current = target(i);
            move(target(i));
            navigateToTab(r.key);
          }
        }}
        style={{
          width: rail ? 78 : unit,
          height: rail ? unit : 56,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 28,
          gap: 3,
        }}
      >
        <Glyph name={icon} color={ink} size={23} active={focused} />
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.18}
          adjustsFontSizeToFit
          style={{
            textAlign: 'center',
            includeFontPadding: false,
            fontSize: rail ? 12 : width < 368 ? 10 : 11,
            color: ink,
            fontWeight: '600',
          }}
        >
          {label}
        </Text>
      </ScalePressable>
    );
  };
  return (
    <View
      style={{
        backgroundColor: t.background,
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: rail ? safe.top + 8 : 5,
        paddingBottom: Math.max(7, safe.bottom),
        paddingHorizontal: rail ? 8 : 0,
      }}
    >
      <View
        style={{
          flexDirection: rail ? 'column' : 'row',
          backgroundColor: t.tabBarBackground,
          borderRadius: 34,
          padding: 4,
          borderWidth: 1,
          borderColor: t.isDark ? '#26262E' : '#E2E3E8',
        }}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              left: 4,
              top: 4,
              width: rail ? 78 : unit,
              height: rail ? unit : 56,
              borderRadius: 28,
              backgroundColor: t.isDark ? '#252531' : '#E9EEFC',
            },
            indicator,
          ]}
        />
        {routes.map(item)}
      </View>
    </View>
  );
}
// Keep inactive scenes detached. Only the incoming page moves, leaving the
// native scroll offset and keyboard focus of each mounted tab intact.
const travel = { duration: 340, dampingRatio: 1, overshootClamping: true };
const arrive = { duration: 175, easing: Easing.bezier(0.2, 0.76, 0.25, 1) };
function TabPage({ children }: { children: React.ReactNode }) {
  const focused = useIsFocused();
  const motion = useMotion();
  const lift = useSharedValue(motion ? 8 : 0);
  useLayoutEffect(() => {
    if (!motion) lift.set(0);
    else if (focused) lift.set(withTiming(0, arrive));
    else lift.set(8);
  }, [focused, motion, lift]);
  const frame = useAnimatedStyle(() => ({ transform: [{ translateY: lift.get() }] }));
  return <Animated.View style={[{ flex: 1 }, frame]}>{children}</Animated.View>;
}
const page = ({ children }: { children: React.ReactNode }) => <TabPage>{children}</TabPage>;

export default function TabsLayout() {
  const { theme: t } = useAppTheme(),
    safe = useSafeAreaInsets(),
    { width, height } = useWindowDimensions();
  const rail = width >= 820 && height >= 540;
  return (
    <View
      style={{
        flex: 1,
        paddingLeft: safe.left,
        paddingRight: safe.right,
        backgroundColor: t.background,
      }}
    >
      <Tabs
        screenLayout={page}
        tabBar={(props) => <Dock {...props} rail={rail} />}
        screenOptions={{
          headerShown: false,
          tabBarPosition: rail ? 'left' : 'bottom',
          animation: 'none',
          sceneStyle: { backgroundColor: t.background },
        }}
      >
        {routes.map(([name, title]) => (
          <Tabs.Screen key={name} name={name} options={{ title }} />
        ))}
      </Tabs>
    </View>
  );
}
