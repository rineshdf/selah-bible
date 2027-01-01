import { memo } from 'react';
import { View, Pressable, Text, Platform } from 'react-native';
import { getHighlightStyle, tones } from '@/constants/colors';
import { useAppTheme } from '@/constants/ThemeContext';
import { Glyph } from './FieldKit';

export const scriptureFont = Platform.OS === 'ios' ? 'Georgia' : 'serif';

interface VerseProps {
  verseNumber: number;
  verseText: string;
  fontSize: number;
  rtl: boolean;
  highlightColor?: string | null;
  isRead?: boolean;
  isSelected?: boolean;
  target?: boolean;
  onPress?: (n: number) => void;
}

// The gutter never changes width when a verse is saved, read or selected.
export const VerseRow = memo(function VerseRow({
  verseNumber,
  verseText,
  fontSize,
  rtl,
  highlightColor,
  isSelected,
  isRead,
  target,
  onPress,
}: VerseProps) {
  const { theme: t } = useAppTheme();
  const mark = highlightColor ? getHighlightStyle(highlightColor, t.isDark) : null;
  const accent = mark?.borderColor ?? t.primary;
  const lineHeight = Math.ceil(fontSize * 1.64);
  const body = (
    <View
      style={{
        paddingVertical: 9,
        paddingHorizontal: 5,
        flexDirection: rtl ? 'row-reverse' : 'row',
        gap: 6,
        borderRadius: 10,
        backgroundColor: mark?.backgroundColor,
      }}
    >
      {mark && (
        <View
          style={{
            position: 'absolute',
            top: 8,
            bottom: 8,
            [rtl ? 'right' : 'left']: 0,
            width: target ? 4 : 2,
            borderRadius: 2,
            backgroundColor: accent,
          }}
        />
      )}
      <View style={{ width: 30, alignItems: 'center' }}>
        <View style={{ height: lineHeight, justifyContent: 'center' }}>
          <View
            style={{
              width: 28,
              height: 28,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 14,
              backgroundColor: isSelected ? t.primary : undefined,
            }}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{
                fontVariant: ['tabular-nums'],
                fontSize: 13,
                fontWeight: '700',
                color: isSelected ? t.primaryForeground : mark ? accent : t.textMuted,
                textAlign: 'center',
              }}
            >
              {verseNumber}
            </Text>
          </View>
        </View>
        {isRead ? (
          <Glyph name="check" size={14} active color={tones(t.isDark).lime} />
        ) : target ? (
          <Glyph name="mark" size={14} active color={accent} />
        ) : null}
      </View>
      <Text
        selectable={!onPress}
        style={{
          flex: 1,
          color: mark?.textColor ?? t.text,
          fontFamily: scriptureFont,
          fontSize,
          lineHeight,
          textAlign: rtl ? 'right' : 'left',
          writingDirection: rtl ? 'rtl' : 'ltr',
        }}
      >
        {verseText}
      </Text>
    </View>
  );
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={`Verse ${verseNumber}${mark ? ', highlighted' : ''}${isRead ? ', read' : ''}. ${verseText}`}
      onPress={() => onPress(verseNumber)}
    >
      {body}
    </Pressable>
  ) : (
    body
  );
});
