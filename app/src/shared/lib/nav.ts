import { router, type Href } from 'expo-router';

/** Back if there is somewhere to go back to (a screen opened by a link may have no history). */
export function goBack(fallback: Href = '/') {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
