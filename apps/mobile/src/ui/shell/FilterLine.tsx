// One line above a filtered list: what it shows, and showing everything again.

import { StyleSheet, Text, View } from 'react-native';

import { t } from '../../i18n';
import { font } from '../../theme/palette';
import { Touchable } from '../components';
import { usePalette } from '../theme';
import { filterLabel, type HeaderFilterProps } from './filter';

/** Says which filter is on; nothing while the list shows everything. */
export function FilterLine<T extends string>({ filter }: { filter: HeaderFilterProps<T> }) {
  const palette = usePalette();

  if (filter.selected === filter.all) return null;

  return (
    <View style={styles.line}>
      <Text style={[font.section, styles.label, { color: palette.textMuted }]} numberOfLines={1}>
        {filterLabel(filter)}
      </Text>
      <Touchable
        testID="filter-clear"
        accessibilityRole="button"
        onPress={() => filter.onChange(filter.all)}
        style={styles.clear}
      >
        <Text style={[font.section, { color: palette.accentText }]}>
          {t('mobile.shell.show_all')}
        </Text>
      </Touchable>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', paddingLeft: 18, paddingRight: 8 },
  label: { flex: 1 },
  clear: { paddingHorizontal: 10, paddingVertical: 10, borderRadius: 8 },
});
