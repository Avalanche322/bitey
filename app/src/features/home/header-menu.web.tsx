/** Web preview: plain header views instead of native toolbar items. */
import { Stack } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Icon } from '@/shared/ui/icon';
import { TOUCH, useTheme } from '@/shared/ui/theme';

import { Logo } from '@/shared/ui/logo';
import { useSyncProblem } from './menu-state';
import { useStrings } from '@/shared/i18n';

export function HeaderMenu({ onOpen }: { onOpen: () => void }) {
  const t = useTheme();
  const s = useStrings();
  const problem = useSyncProblem();
  return (
    <Stack.Screen
      options={{
        title: '',
        headerLeft: () => <Logo />,
        headerRight: () => (
          <Pressable
            onPress={onOpen}
            accessibilityRole="button"
            accessibilityLabel={problem ? s.home.menuProblem(problem) : s.home.menu}
            style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="line.3.horizontal" glyph="☰" color={t.accent} size={22} />
            {problem ? (
              <View style={{ position: 'absolute', top: 8, right: 8, width: 9, height: 9, borderRadius: 5, backgroundColor: t.danger }} />
            ) : null}
          </Pressable>
        ),
      }}
    />
  );
}
