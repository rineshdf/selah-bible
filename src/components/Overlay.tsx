import { memo, useState, useLayoutEffect, type ReactNode } from 'react';
import { Modal, View, StyleSheet } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, Easing, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useMotion } from './Motion';
import { useAppTheme } from '@/constants/ThemeContext';

// Retain the last visible frame through dismissal even if the parent clears
// the selected item. Closed overlays mount no picker, grid or history rows.
const Content = memo(
  function Content({ children }: { visible: boolean; children: ReactNode }) {
    return <>{children}</>;
  },
  (_, next) => !next.visible,
);

export default function Overlay({
  visible,
  onClose,
  children,
  panel = false,
}: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  panel?: boolean;
}) {
  const { theme } = useAppTheme();
  const motion = useMotion();
  const [presented, setPresented] = useState(false);
  const p = useSharedValue(0);
  useLayoutEffect(() => {
    if (visible) {
      p.set(motion ? withTiming(1, { duration: 185, easing: Easing.bezier(0.22, 0.85, 0.25, 1) }) : 1);
    }
  }, [visible, motion, p]);
  useLayoutEffect(() => {
    if (presented && !visible)
      p.set(
        withTiming(
          0,
          { duration: motion ? 140 : 0, easing: Easing.bezier(0.23, 1, 0.32, 1) },
          (finished) => {
            'worklet';
            if (finished) scheduleOnRN(setPresented, false);
          },
        ),
      );
  }, [presented, visible, motion, p]);
  const fade = useAnimatedStyle(() => ({ opacity: motion ? p.get() : 1 }));
  const shift = useAnimatedStyle(() => ({
    transform: [{ translateY: motion ? (1 - p.get()) * (panel ? 8 : 14) : 0 }],
  }));
  if (!visible && !presented) return null;
  return (
    <Modal
      transparent
      visible
      statusBarTranslucent
      animationType="none"
      onShow={() => setPresented(true)}
      onRequestClose={onClose}
    >
      <Animated.View pointerEvents={visible ? 'auto' : 'none'} style={[{ flex: 1 }, fade]}>
        {!panel && <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.background }]} />}
        <Animated.View style={[{ flex: 1 }, shift]}>
          <Content visible={visible}>{children}</Content>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}
