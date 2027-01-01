import { Pressable, View, Text } from 'react-native';
import { useAppTheme } from '@/constants/ThemeContext';
import { lightTheme, darkTheme, tones } from '@/constants/colors';
import { Glyph } from './FieldKit';
import { scriptureFont } from './ScriptureLine';

export function AppearanceSwitch() {
  const { theme: t, toggleTheme } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: t.isDark }}
      accessibilityLabel="Switch appearance"
      accessibilityHint={t.isDark ? 'Use daylight colors' : 'Use OLED black'}
      onPress={toggleTheme}
      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
    >
      <Glyph name={t.isDark ? 'sun' : 'moon'} color={t.text} size={23} />
    </Pressable>
  );
}

export function AppearanceChoices() {
  const { theme: t, setThemeMode } = useAppTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      {[lightTheme, darkTheme].map((mode) => {
        const active = t.isDark === mode.isDark;
        const label = mode.isDark ? 'OLED black' : 'Daylight';
        return (
          <Pressable
            key={label}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ checked: active }}
            onPress={() => setThemeMode(mode.isDark ? 'dark' : 'light')}
            style={{ flex: 1 }}
          >
            <View
              style={{
                backgroundColor: mode.readingBackground,
                borderWidth: 2,
                borderColor: active ? t.primary : t.border,
                padding: 13,
                borderRadius: 20,
                gap: 8,
              }}
            >
              <View
                style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <Glyph
                  name={mode.isDark ? 'moon' : 'sun'}
                  size={20}
                  color={mode.isDark ? tones(true).violet : tones(false).gold}
                />
                {active && <Glyph name="check" active color={mode.primary} size={18} />}
              </View>
              <Text style={{ fontFamily: scriptureFont, fontSize: 24, color: mode.text }}>Selah</Text>
              <View
                style={{ height: 3, borderRadius: 3, backgroundColor: mode.primary, width: '62%' }}
              />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{ color: mode.text, fontSize: 14, fontWeight: '600' }}
              >
                {label}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
