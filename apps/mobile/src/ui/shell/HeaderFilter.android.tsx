// The header's filter button on Android: Material's own menu, opened from an icon beside the
// account's picture. iOS's is a toolbar menu (`TabHeader`).

import { MenuView } from '@expo/ui/community/menu';
import { StyleSheet, View } from 'react-native';

import { t } from '../../i18n';
import { Icon } from '../icons';
import { usePalette } from '../theme';
import { filterLabel, type HeaderFilterProps } from './filter';

export function HeaderFilter<T extends string>({ filter }: { filter: HeaderFilterProps<T> }) {
  const palette = usePalette();
  const on = filter.selected !== filter.all;

  return (
    <MenuView
      testID="header-filter"
      colorScheme={palette.dark ? 'dark' : 'light'}
      actions={filter.options.map((option) => ({
        id: option.value,
        title: option.label,
        state: option.value === filter.selected ? 'on' : 'off',
      }))}
      onPressAction={({ nativeEvent }) => {
        const picked = filter.options.find((option) => option.value === nativeEvent.event);

        if (picked) filter.onChange(picked.value);
      }}
    >
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={t('mobile.shell.filter')}
        accessibilityValue={{ text: filterLabel(filter) }}
        style={[styles.button, on ? { backgroundColor: palette.sidebarSelected } : null]}
      >
        <Icon name="filter" size={24} color={on ? palette.sidebarSelectedText : palette.text} />
      </View>
    </MenuView>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
