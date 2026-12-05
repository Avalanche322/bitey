import { Image } from 'expo-image';

/** The app mark: Bitey's icon, the same picture as on the home screen. */
export function Logo({ size = 38 }: { size?: number }) {
  return (
    <Image
      source={require('../../../assets/images/logo.png')}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Bitey"
      contentFit="contain"
      style={{ width: size, height: size }}
    />
  );
}
