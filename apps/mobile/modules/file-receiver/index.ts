// Files put into a text field (ADR 0010): pasted from the clipboard, dropped from another app,
// or inserted by the keyboard (a GIF). React Native's field takes text only, so `FileReceiver`
// wraps one and takes the files of any type, each copied into the app's cache under its own
// name; text still goes into the field. Missing (Expo Go, tests, web), `FileReceiver` is null
// and the field stands alone.

import { requireNativeView, requireOptionalNativeModule } from 'expo';
import type { ComponentType } from 'react';
import type { ViewProps } from 'react-native';

/** One file received: the app's own copy. */
export interface ReceivedFile {
  /** Its `file://` URI; the last part is its name. */
  uri: string;
  mime: string | null;
}

/** What one paste or drop brought. */
export interface ReceivedFiles {
  files: ReceivedFile[];
  /** Why a file could not be copied, if one couldn't. */
  error: string | null;
}

export interface FileReceiverProps extends ViewProps {
  /** iOS: leave the field’s standard text-only paste behaviour in place during an edit. */
  textOnly?: boolean;
  onFiles?: (event: { nativeEvent: ReceivedFiles }) => void;
}

/** Receives the files pasted or dropped into the text field inside it. */
export const FileReceiver: ComponentType<FileReceiverProps> | null = requireOptionalNativeModule(
  'FileReceiver',
)
  ? requireNativeView<FileReceiverProps>('FileReceiver')
  : null;
