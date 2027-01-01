import { Path, Svg } from 'react-native-svg';
import type { ColorValue } from 'react-native';

export default function SelahAppIconSvg({
  size = 24,
  color = '#384F99',
}: {
  size?: number;
  color?: ColorValue;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M7 6A5.2 5.2 0 0 1 17 6Q14 6.5 12 8Q10 6.5 7 6" fill="#819CFF" />
      <Path
        d="M12 10Q7 6 1.5 7V18Q7 17 12 21Q17 17 22.5 18V7Q17 6 12 10Z"
        stroke={color}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
      <Path
        d="M12 10V21M4 11Q7 11 9 13M4 14Q7 14 9 16M20 11Q17 11 15 13M20 14Q17 14 15 16"
        stroke={color}
        strokeLinecap="round"
        strokeWidth={1.1}
      />
    </Svg>
  );
}
