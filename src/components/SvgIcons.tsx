import { Glyph, type GlyphName } from './FieldKit';
type Props = { size?: number; color?: string };
function makeIcon(name: GlyphName) {
  return function Icon({ size = 24, color = '#81959C' }: Props) {
    return <Glyph name={name} size={size} color={color} />;
  };
}
export function SunMoonSvg({ isDark, size = 22, color = '#81959C' }: Props & { isDark: boolean }) {
  return <Glyph name={isDark ? 'sun' : 'moon'} size={size} color={color} />;
}
export const BackupCloudSvg = makeIcon('cloud');
export const BibleBookSvg = makeIcon('book');
export const CalendarSvg = makeIcon('calendar');
export const ChecklistSvg = makeIcon('list');
export const ChevronLeftSvg = makeIcon('back');
export const ChevronRightSvg = makeIcon('next');
export const PlusVerseSvg = makeIcon('verse');
export const PrayerHandsSvg = makeIcon('prayer');
export const SparkleRhemaSvg = makeIcon('sparkle');
