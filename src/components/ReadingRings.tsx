import { useAppTheme } from '@/constants/ThemeContext';
import { tones } from '@/constants/colors';
import { View, Animated, Text } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { usePosition } from './Motion';
function Marker({ fraction, color, radius }: { fraction: number; color: string; radius: number }) {
  const rotation = usePosition(fraction);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        width: 160,
        height: 160,
        alignItems: 'center',
        transform: [
          { rotate: rotation.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) },
        ],
      }}
    >
      <View
        style={{
          top: 80 - radius - 5,
          width: 10,
          height: 10,
          borderRadius: 5,
          backgroundColor: color,
          borderWidth: 1.6,
          borderColor: '#FFFFFFA0',
        }}
      />
    </Animated.View>
  );
}
export default function ReadingRings({ fractions, label }: { fractions: number[]; label: string }) {
  const { theme: t } = useAppTheme();
  const palette = tones(t.isDark),
    colors = [palette.pink, palette.lime, palette.cyan];
  return (
    <View
      pointerEvents="none"
      style={{ width: 160, height: 160, alignItems: 'center', justifyContent: 'center' }}
    >
      <Svg width={160} height={160} viewBox="0 0 160 160">
        {fractions.map((f, i) => {
          const r = 69 - i * 15,
            length = 2 * Math.PI * r;
          return (
            <G key={i} transform="rotate(-90 80 80)">
              <Circle
                cx={80}
                cy={80}
                r={r}
                fill="none"
                stroke={colors[i]}
                strokeOpacity={0.2}
                strokeWidth={12}
              />
              {f > 0 && (
                <Circle
                  cx={80}
                  cy={80}
                  r={r}
                  fill="none"
                  stroke={colors[i]}
                  strokeWidth={12}
                  strokeLinecap="round"
                  strokeDasharray={[length * f, length + 1]}
                />
              )}
            </G>
          );
        })}
      </Svg>
      {fractions.map((v, i) => (
        <Marker key={i} fraction={v} radius={69 - i * 15} color={colors[i]} />
      ))}
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={{
          position: 'absolute',
          maxWidth: 60,
          color: t.text,
          fontSize: 21,
          letterSpacing: -0.7,
          fontVariant: ['tabular-nums'],
          fontWeight: '700',
        }}
      >
        {label}
      </Text>
    </View>
  );
}
