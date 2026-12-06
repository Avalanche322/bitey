import { Pressable, Text, View } from 'react-native';

import { newId } from '@/shared/db/ids';
import { Button, Field } from '@/shared/ui/kit';
import { TOUCH, useTheme } from '@/shared/ui/theme';
import { useStrings } from '@/shared/i18n';

export interface PortionForm {
  key: string;
  id?: string; // set for portions already stored
  name: string;
  grams: string;
}

export const newPortion = (): PortionForm => ({ key: newId(), name: '', grams: '' });

export function PortionsEditor({ value, onChange }: { value: PortionForm[]; onChange: (v: PortionForm[]) => void }) {
  const t = useTheme();
  const s = useStrings();
  const set = (key: string, patch: Partial<PortionForm>) => onChange(value.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  return (
    <View style={{ gap: 8 }}>
      {value.map((p) => (
        <View key={p.key} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <Field style={{ flex: 2 }} placeholder={s.product.portionName} value={p.name} onChangeText={(name) => set(p.key, { name })} />
          <Field style={{ flex: 1 }} placeholder={s.u.g} value={p.grams} onChangeText={(grams) => set(p.key, { grams })} keyboardType="decimal-pad" />
          <Pressable
            onPress={() => onChange(value.filter((x) => x.key !== p.key))}
            accessibilityRole="button"
            accessibilityLabel={s.product.removePortion}
            style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: t.danger, fontSize: 20 }}>✕</Text>
          </Pressable>
        </View>
      ))}
      <Button title={s.product.addPortion} kind="plain" onPress={() => onChange([...value, newPortion()])} />
    </View>
  );
}
