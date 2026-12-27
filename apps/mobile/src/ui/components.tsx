// Shared building blocks, the mobile counterpart of the desktop's `ui/components.rs`. Screens
// compose these and read colours from the palette; platform conventions (ripple on Android,
// highlight on iOS, grouped lists) live here so screens don't branch on the platform.

import { type ReactNode, useEffect } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  type PressableProps,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  type TextStyle,
  View,
  type ViewStyle,
  useWindowDimensions,
} from 'react-native';

import { tp } from '../i18n';
import { font } from '../theme/palette';
import { announce, control, offersMore } from './a11y';
import { Icon, type IconName } from './icons';
import { usePalette } from './theme';
import { Toggle } from './Toggle';

/** Android draws Material's forms where iOS draws its own (list sections, choices). */
const ANDROID = Platform.OS === 'android';

/** The least a control's tap area measures a side: Material's 48 dp, over iOS's 44 pt. */
const MIN_TARGET = 48;

/**
 * A pressable surface with the platform's press feedback. A long press's choices are an action
 * for screen readers too. Its words name it: `accessibilityLabel` only where they don't.
 */
export function Touchable({
  style,
  children,
  onLongPress,
  ...props
}: Omit<PressableProps, 'onLongPress'> & {
  style?: ViewStyle;
  children: ReactNode;
  onLongPress?: () => void;
}) {
  const palette = usePalette();

  return (
    <Pressable
      android_ripple={{ color: palette.hover, foreground: true }}
      style={({ pressed }) => [
        style,
        Platform.OS === 'ios' && pressed ? { backgroundColor: palette.hover } : null,
      ]}
      {...(onLongPress ? offersMore(() => onLongPress()) : null)}
      onLongPress={onLongPress}
      {...props}
    >
      {children}
    </Pressable>
  );
}

export type ButtonKind = 'primary' | 'secondary' | 'danger' | 'plain';

export function Button({
  title,
  label,
  onPress,
  kind = 'primary',
  busy = false,
  disabled = false,
  icon,
  small = false,
  testID,
}: {
  title: string;
  /** What a screen reader says instead of the title, where the same button repeats in a list. */
  label?: string;
  onPress: () => void;
  kind?: ButtonKind;
  busy?: boolean;
  disabled?: boolean;
  icon?: IconName;
  /** A compact button, for inside a list row. */
  small?: boolean;
  testID?: string;
}) {
  const palette = usePalette();

  const bg =
    kind === 'primary'
      ? palette.accentFill
      : kind === 'danger'
        ? palette.dangerFill
        : kind === 'secondary'
          ? palette.surface
          : 'transparent';

  const fg =
    kind === 'primary' || kind === 'danger'
      ? palette.onAccent
      : kind === 'plain'
        ? palette.accentText
        : palette.text;

  const inactive = disabled || busy;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      // Always one: with a state and no label, Android would call it by the state alone ("busy").
      accessibilityLabel={label ?? title}
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      onPress={onPress}
      android_ripple={{ color: '#ffffff33' }}
      style={({ pressed }) => [
        styles.button,
        small ? styles.buttonSmall : null,
        {
          backgroundColor: bg,
          borderColor: kind === 'secondary' ? palette.divider : 'transparent',
          opacity: inactive ? 0.55 : pressed && Platform.OS === 'ios' ? 0.8 : 1,
        },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.buttonContent}>
          {icon ? <Icon name={icon} size={18} color={fg} /> : null}
          <Text style={[font.bodyStrong, styles.buttonTitle, { color: fg }]}>{title}</Text>
        </View>
      )}
    </Pressable>
  );
}

// iOS places a single line below its caret when given a paragraph line height. Keep the
// control's height and let the native field centre its text, including the placeholder.
export const singleLine =
  Platform.OS === 'ios' ? { ...font.body, lineHeight: undefined } : font.body;

export const compactInput = { ...singleLine, flex: 1, paddingVertical: 8, minHeight: 38 };

/**
 * What went wrong, in words where it did, `small` among small text. A screen reader says it as it
 * comes.
 */
export function Problem({
  text,
  small = false,
  style,
  testID,
}: {
  text: string | null | undefined;
  small?: boolean;
  style?: StyleProp<TextStyle>;
  testID?: string;
}) {
  const palette = usePalette();
  useEffect(() => {
    if (text) announce(text);
  }, [text]);

  return text ? (
    <Text
      testID={testID}
      style={[small ? font.meta : font.body, { color: palette.dangerText }, style]}
    >
      {text}
    </Text>
  ) : null;
}

/**
 * A labelled text field with an optional hint or error below it. A screen reader hears all three
 * on the field, so it doesn't meet them again beside it, and an error as it comes.
 */
export function TextField({
  label,
  hint,
  error,
  ...input
}: TextInputProps & { label?: string; hint?: string; error?: string | null }) {
  const palette = usePalette();
  const below = error || hint;
  useEffect(() => {
    if (error) announce(error);
  }, [error]);

  return (
    <View style={styles.field}>
      {label ? (
        <Text aria-hidden style={[font.section, { color: palette.text }]}>
          {label}
        </Text>
      ) : null}
      <TextInput
        accessibilityLabel={label ?? input.placeholder}
        accessibilityHint={below || undefined}
        placeholderTextColor={palette.textMuted}
        selectionColor={palette.accent}
        {...input}
        style={[
          styles.input,
          input.multiline ? font.body : singleLine,
          {
            color: palette.text,
            backgroundColor: palette.surface,
            borderColor: error ? palette.danger : palette.divider,
          },
          input.style,
        ]}
      />
      {below ? (
        <Text
          aria-hidden
          style={[font.meta, { color: error ? palette.dangerText : palette.textMuted }]}
        >
          {below}
        </Text>
      ) : null}
    </View>
  );
}

/** A count, red for mentions. Supply a label for counts other than unread messages. */
export function Badge({
  count,
  mention = false,
  label,
}: {
  count: number;
  mention?: boolean;
  label?: string;
}) {
  const palette = usePalette();

  if (count <= 0) return null;

  return (
    <View
      accessibilityLabel={
        label ?? (mention ? tp('a11y.mentions', count) : tp('mobile.shell.unread_count', count))
      }
      style={[
        styles.badge,
        { backgroundColor: mention ? palette.mentionFill : palette.accentFill },
      ]}
    >
      <Text
        aria-hidden
        style={[font.badge, { color: palette.onAccent }]}
        maxFontSizeMultiplier={1.5}
      >
        {count > 99 ? '99+' : count}
      </Text>
    </View>
  );
}

/**
 * A group of rows: iOS's inset grouped list (an upper-case caption over a rounded card), or
 * Material's list section on Android (a caption in the accent colour over flat, full-width rows).
 */
export function ListSection({
  title,
  footer,
  children,
}: {
  title?: string;
  footer?: string;
  children: ReactNode;
}) {
  const palette = usePalette();

  return (
    <View style={styles.section}>
      {title ? (
        <Text
          accessibilityRole="header"
          // Said as written: some screen readers spell capitals out.
          accessibilityLabel={title}
          style={[
            styles.sectionTitle,
            font.section,
            { color: ANDROID ? palette.accentText : palette.textMuted },
          ]}
        >
          {ANDROID ? title : title.toUpperCase()}
        </Text>
      ) : null}
      <View
        style={
          ANDROID
            ? null
            : [
                styles.sectionBody,
                { backgroundColor: palette.surface, borderColor: palette.divider },
              ]
        }
      >
        {children}
      </View>
      {footer ? (
        <Text style={[styles.sectionFooter, font.meta, { color: palette.textMuted }]}>
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

/** The text size, in times the usual, from which rows stack what stands side by side. */
const LARGE_TEXT = 1.5;

/**
 * One row of a list: an icon or avatar, a title and subtitle, and a value, switch or chevron. The
 * chevron is iOS's disclosure indicator; Material lists have none, so Android never draws it. A
 * row of a single choice (`selected` given) shows iOS's checkmark when chosen, or Material's
 * radio button on Android; a row of a multiple choice (`checked` given) the checkmark, or
 * Material's checkbox. For screen readers a row is one control saying all of it: a button, a
 * radio button, a checkbox or a switch, or just its words when it does nothing.
 */
export function ListRow({
  title,
  titleContent,
  subtitleContent,
  subtitle,
  icon,
  leading,
  value,
  onPress,
  onLongPress,
  chevron = onPress !== undefined && Platform.OS === 'ios',
  toggle,
  danger = false,
  selected,
  checked,
  titleLines = 1,
  testID,
}: {
  title: string;
  titleContent?: ReactNode;
  subtitle?: string;
  subtitleContent?: ReactNode;
  icon?: IconName;
  leading?: ReactNode;
  value?: string;
  onPress?: () => void;
  onLongPress?: () => void;
  chevron?: boolean;
  toggle?: { value: boolean; onChange: (value: boolean) => void };
  danger?: boolean;
  selected?: boolean;
  checked?: boolean;
  /** How many lines the title may take before it is cut short; 0 for as many as it needs. */
  titleLines?: number;
  testID?: string;
}) {
  const palette = usePalette();
  const color = danger ? palette.dangerText : palette.text;
  // Large letters leave no room beside the title: it wraps, and the value goes under it.
  const large = useWindowDimensions().fontScale >= LARGE_TEXT;
  const beside = <Text style={[font.body, { color: palette.textMuted }]}>{value}</Text>;

  const body = (
    <View style={styles.row}>
      {leading ??
        (icon ? (
          <Icon name={icon} size={22} color={danger ? palette.danger : palette.textMuted} />
        ) : null)}
      <View style={styles.rowText}>
        <Text style={[font.body, { color }]} numberOfLines={large ? 0 : titleLines}>
          {titleContent ?? title}
        </Text>
        {subtitle || subtitleContent ? (
          <Text style={[font.meta, { color: palette.textMuted }]} numberOfLines={large ? 0 : 2}>
            {subtitleContent ?? subtitle}
          </Text>
        ) : null}
        {value && large ? beside : null}
      </View>
      {value && !large ? beside : null}
      {ANDROID && selected !== undefined ? (
        <Icon
          name={selected ? 'choiceOn' : 'choice'}
          size={22}
          color={selected ? palette.accent : palette.textMuted}
        />
      ) : selected ? (
        <Icon name="check" size={20} color={palette.accent} />
      ) : null}
      {ANDROID && checked !== undefined ? (
        <Icon
          name={checked ? 'checkboxOn' : 'checkbox'}
          size={22}
          color={checked ? palette.accent : palette.textMuted}
        />
      ) : checked ? (
        <Icon name="check" size={20} color={palette.accent} />
      ) : null}
      {toggle ? <Toggle value={toggle.value} onChange={toggle.onChange} label={title} /> : null}
      {chevron && !toggle && Platform.OS === 'ios' ? (
        <Icon name="chevronRight" size={16} color={palette.textMuted} />
      ) : null}
    </View>
  );

  if (toggle && !onPress)
    return (
      <View
        testID={testID}
        {...control('switch', () => toggle.onChange(!toggle.value))}
        accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
        accessibilityState={{ checked: toggle.value }}
      >
        {/* The switch itself is the pointer's: Android would offer it a second time. */}
        <View importantForAccessibility="no-hide-descendants">{body}</View>
      </View>
    );

  if (!onPress) {
    // What else stands in it may be a control of its own.
    const words = !titleContent && !subtitleContent && !leading && !toggle;

    return (
      <View testID={testID} accessible={words}>
        {body}
      </View>
    );
  }

  const chosen = checked ?? selected;

  return (
    <Touchable
      testID={testID}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole={
        checked !== undefined ? 'checkbox' : selected !== undefined ? 'radio' : 'button'
      }
      accessibilityState={chosen === undefined ? undefined : { checked: chosen }}
    >
      {body}
    </Touchable>
  );
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const palette = usePalette();

  return (
    <View
      style={{
        height: StyleSheet.hairlineWidth,
        marginLeft: inset,
        backgroundColor: palette.divider,
      }}
    />
  );
}

/** What a screen shows when it has nothing to list, or while it loads. */
export function EmptyState({
  icon,
  title,
  body,
  loading = false,
}: {
  icon?: IconName;
  title: string;
  body?: string;
  loading?: boolean;
}) {
  const palette = usePalette();

  return (
    <View style={styles.empty}>
      {loading ? (
        <ActivityIndicator color={palette.textMuted} aria-hidden />
      ) : icon ? (
        <Icon name={icon} size={40} color={palette.textMuted} />
      ) : null}
      <Text
        accessibilityRole="header"
        style={[font.header, { color: palette.text, textAlign: 'center' }]}
      >
        {title}
      </Text>
      {body ? (
        <Text style={[font.body, { color: palette.textMuted, textAlign: 'center' }]}>{body}</Text>
      ) : null}
    </View>
  );
}

/** A round icon button, as headers and the call controls use. */
export function IconButton({
  icon,
  onPress,
  onLongPress,
  label,
  hint,
  color,
  background,
  size = 40,
  testID,
  expanded,
}: {
  icon: IconName;
  onPress: () => void;
  /** More choices, as a long press offers them (an action sheet). */
  onLongPress?: () => void;
  label: string;
  /** What else it does, for screen readers (a long press's choices). */
  hint?: string;
  color?: string;
  background?: string;
  size?: number;
  testID?: string;
  expanded?: boolean;
}) {
  const palette = usePalette();

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      {...(onLongPress ? offersMore(onLongPress) : null)}
      // A small button still takes presses as large as a finger.
      hitSlop={Math.max(8, (MIN_TARGET - size) / 2)}
      android_ripple={{ color: palette.hover, borderless: true, radius: size / 2 }}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: background ?? 'transparent',
        opacity: pressed && Platform.OS === 'ios' ? 0.6 : 1,
      })}
    >
      <Icon name={icon} size={size * 0.55} color={color ?? palette.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    borderRadius: 10,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  buttonSmall: { minHeight: 34, paddingHorizontal: 12, borderRadius: 8 },
  // A long title wraps in a narrow button.
  buttonTitle: { flexShrink: 1 },
  buttonContent: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  field: { gap: 6 },
  input: {
    minHeight: Platform.OS === 'ios' ? 50 : undefined,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 13 : 10,
  },
  badge: {
    minWidth: 20,
    minHeight: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: { marginTop: 22, marginHorizontal: ANDROID ? 0 : 16 },
  sectionTitle: { marginLeft: ANDROID ? 18 : 16, marginBottom: ANDROID ? 2 : 6 },
  sectionBody: { borderRadius: 12, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  sectionFooter: { marginHorizontal: ANDROID ? 18 : 16, marginTop: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 52,
  },
  rowText: { flex: 1, gap: 2 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32 },
});
