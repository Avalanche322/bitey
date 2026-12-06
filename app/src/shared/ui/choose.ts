/** A native action sheet on iOS, an alert with buttons elsewhere. */
import { ActionSheetIOS, Alert, Platform } from 'react-native';
import { strings } from '@/shared/i18n';

export interface Choice {
  label: string;
  destructive?: boolean;
  run: () => void;
}

export function choose(title: string, options: Choice[]) {
  if (Platform.OS === 'ios') {
    const labels = [...options.map((o) => o.label), strings().common.cancel];
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        options: labels,
        cancelButtonIndex: labels.length - 1,
        destructiveButtonIndex: options.findIndex((o) => o.destructive),
      },
      (i) => options[i]?.run(),
    );
  } else {
    Alert.alert(title, undefined, [
      ...options.map((o) => ({ text: o.label, onPress: o.run, style: o.destructive ? ('destructive' as const) : undefined })),
      { text: strings().common.cancel, style: 'cancel' as const },
    ]);
  }
}
