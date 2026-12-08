import { Image } from 'expo-image';

import { useAppIcon } from './app-icon';

const LOGOS = {
  default: require('../../../assets/images/logo.png'),
  NewYear: require('../../../assets/images/logo-newyear.png'),
};

/** The app mark: Bitey's icon, the same picture as on the home screen (New Year one included). */
export function Logo({ size = 38 }: { size?: number }) {
  const icon = useAppIcon();
  return (
    <Image
      source={LOGOS[icon ?? 'default']}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Bitey"
      contentFit="contain"
      style={{ width: size, height: size }}
    />
  );
}
