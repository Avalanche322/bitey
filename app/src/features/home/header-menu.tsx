/**
 * Header of the main screen: only the logo on the left and ☰ on the right, which opens the
 * side menu and turns into ✕ while it is open. A badge on ☰ marks a sync problem.
 */
import { Stack } from 'expo-router';

import { Burger } from './burger';
import { Logo } from '@/shared/ui/logo';
import { useSyncProblem } from './menu-state';
import { useStrings } from '@/shared/i18n';

export function HeaderMenu({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const s = useStrings();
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
        {/* Our own button, not a system one, so ☰ can fold into ✕. */}
        <Stack.Toolbar.View hidesSharedBackground>
          <Burger
            open={open}
            problem={!!problem}
            onPress={onToggle}
            label={open ? s.common.closeMenu : problem ? s.home.menuProblem(problem) : s.home.menu}
          />
        </Stack.Toolbar.View>
      </Stack.Toolbar>
    </>
  );
}
