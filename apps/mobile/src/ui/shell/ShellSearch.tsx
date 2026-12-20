// A screen's search field (the Search tab's, a room's), iOS: the native header's search bar, never
// hidden by scrolling. iOS 26.1 moves the tab's into the tab bar, where the tab's `search` role
// opens it.

import { type NativeStackNavigationProp, Stack, useNavigation } from 'expo-router';
import { type RefObject, useEffect, useImperativeHandle, useRef } from 'react';
import type { SearchBarCommands } from 'react-native-screens';

import { usePalette } from '../theme';

/** What a screen does to its search: empty it once a result was picked. */
export interface ShellSearchHandle {
  clear(): void;
}

export interface ShellSearchProps {
  /** The field is ready to type in as the screen opens. */
  autoFocus?: boolean;
  ref?: RefObject<ShellSearchHandle | null>;
  placeholder: string;
  onChange: (text: string) => void;
  /** The search key: opens a typed link. */
  onSubmit: (text: string) => void;
}

export function ShellSearch({
  ref,
  autoFocus = false,
  placeholder,
  onChange,
  onSubmit,
}: ShellSearchProps) {
  const palette = usePalette();
  const bar = useRef<SearchBarCommands>(null);
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, undefined>>>();
  // UIKit gives the field the keyboard only once its screen is there: once, not on coming back.
  useEffect(() => {
    if (!autoFocus) return;

    const stop = navigation.addListener('transitionEnd', ({ data }) => {
      if (data.closing) return;
      stop();
      bar.current?.focus();
    });

    return stop;
  }, [navigation, autoFocus]);
  useImperativeHandle(ref, () => ({
    clear: () => {
      bar.current?.cancelSearch();
      onChange('');
    },
  }));

  return (
    <Stack.SearchBar
      ref={bar}
      hideWhenScrolling={false}
      obscureBackground={false}
      autoCapitalize="none"
      placeholder={placeholder}
      onChangeText={(e) => onChange(e.nativeEvent.text)}
      onSearchButtonPress={(e) => onSubmit(e.nativeEvent.text)}
      onCancelButtonPress={() => onChange('')}
      textColor={palette.text}
      tintColor={palette.accent}
    />
  );
}
