import { Chevron } from './Disclosure';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/constants/ThemeContext';

export default function AppHeader({
  title,
  left,
  right,
  compact = false,
  disclosure,
}: {
  title: string;
  left?: React.ReactNode;
  right?: React.ReactNode;
  compact?: boolean;
  disclosure?: { expanded: boolean; label: string; toggle: () => void };
}) {
  const { theme: t } = useAppTheme();
  const safe = useSafeAreaInsets(),
    { height, width } = useWindowDimensions();
  const small = !!left || compact || height < 540;
  const heading = (
    <Text
      accessibilityRole="header"
      adjustsFontSizeToFit
      numberOfLines={1}
      style={{
        flexShrink: 1,
        flexGrow: disclosure ? 0 : 1,
        fontWeight: small ? '600' : '700',
        fontSize: small ? 19 : width < 360 ? 30 : 35,
        letterSpacing: small ? -0.4 : -1.15,
        color: t.text,
      }}
    >
      {title}
    </Text>
  );
  return (
    <View
      style={{
        paddingTop: safe.top + (small ? 2 : 10),
        paddingHorizontal: 18,
        paddingBottom: small ? 4 : 10,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        backgroundColor: t.background,
      }}
    >
      {left}
      {disclosure ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: disclosure.expanded }}
          accessibilityLabel={disclosure.label}
          onPress={disclosure.toggle}
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 7,
            minHeight: 44,
          }}
        >
          {heading}
          <Chevron open={disclosure.expanded} />
        </Pressable>
      ) : (
        heading
      )}
      {right && (
        <View style={{ maxWidth: '49%', alignItems: 'center', justifyContent: 'center' }}>{right}</View>
      )}
    </View>
  );
}
