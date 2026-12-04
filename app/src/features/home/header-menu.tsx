/**
 * Header of the main screen: only the logo on the left and ☰ on the right, which opens the
 * side menu. A badge on ☰ marks a sync problem.
 */
import { Stack } from 'expo-router';

import { useTheme } from '@/ui/theme';

import { Logo } from './logo';
import { useSyncProblem } from './menu-state';

export function HeaderMenu({ onOpen }: { onOpen: () => void }) {
  const t = useTheme();
  const problem = useSyncProblem();
  return (
    <>
      <Stack.Screen options={{ title: '' }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.View hidesSharedBackground>
          <Logo />
        </Stack.Toolbar.View>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon="line.3.horizontal"
          tintColor={t.accent}
          accessibilityLabel={problem ? `Меню. ${problem}` : 'Меню'}
          onPress={onOpen}>
          {problem ? <Stack.Toolbar.Badge> </Stack.Toolbar.Badge> : null}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );
}
