// The account menu's rows and headings, as the desktop's account menu draws them
// (`components::menu_row`): flat, a narrow column for the mark, a bold title, a muted line under
// it, and what stands at the end.

import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { font } from '../../theme/palette';
import { Touchable } from '../components';
import { Icon, type IconName } from '../icons';
import { usePalette } from '../theme';

/** The column the rows' marks are centred in. */
const MARK = 28;

export function MenuRow({
  icon,
  mark,
  title,
  subtitle,
  trailing,
  danger = false,
  checked,
  label,
  onPress,
  testID,
}: {
  icon?: IconName;
  /** What is drawn in the icon's place. */
  mark?: ReactNode;
  title: string;
  subtitle?: string | null;
  trailing?: ReactNode;
  danger?: boolean;
  /** One choice of several: the chosen one has the check at its end. */
  checked?: boolean;
  /** What a screen reader says, where it isn't the title and subtitle. */
  label?: string;
  onPress: () => void;
  testID: string;
}) {
  const palette = usePalette();

  return (
    <Touchable
      testID={testID}
      accessibilityRole={checked === undefined ? 'button' : 'radio'}
      accessibilityState={checked === undefined ? undefined : { checked }}
      accessibilityLabel={label ?? [title, subtitle].filter(Boolean).join(', ')}
      onPress={onPress}
    >
      <View style={styles.row}>
        <View style={styles.mark}>
          {icon ? (
            <Icon name={icon} size={20} color={danger ? palette.danger : palette.textMuted} />
          ) : (
            mark
          )}
        </View>
        <View style={styles.words}>
          <Text style={[font.bodyStrong, { color: danger ? palette.dangerText : palette.text }]}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={[font.meta, { color: palette.textMuted }]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {checked ? <Icon name="check" size={18} color={palette.accent} /> : trailing}
      </View>
    </Touchable>
  );
}

export function MenuHeading({ title }: { title: string }) {
  const palette = usePalette();

  return (
    <Text
      accessibilityRole="header"
      style={[font.section, styles.heading, { color: palette.textMuted }]}
    >
      {title}
    </Text>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  mark: { width: MARK, alignItems: 'center' },
  words: { flex: 1 },
  heading: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4 },
});
