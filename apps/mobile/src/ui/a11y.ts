// What the app asks and tells the system's accessibility services (ADR 0014): what they switched
// on, what a screen reader should say now, and the props views share for them.

import { useEffect, useState } from 'react';
import {
  type AccessibilityActionEvent,
  AccessibilityInfo,
  type AccessibilityRole,
  Platform,
} from 'react-native';

import { t } from '../i18n';

/** Has a screen reader say `text`, after what it is saying now. Silent without one. */
export function announce(text: string): void {
  if (text) AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });
}

/** A switch in the system's accessibility settings, followed as it changes. */
function useSetting(
  ask: () => Promise<boolean>,
  change:
    | 'screenReaderChanged'
    | 'darkerSystemColorsChanged'
    | 'highTextContrastChanged'
    | 'reduceTransparencyChanged',
): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    ask()
      .then((enabled) => {
        if (live) setOn(enabled);
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener(change, setOn);

    return () => {
      live = false;
      subscription.remove();
    };
  }, [ask, change]);

  return on;
}

const screenReader = () => AccessibilityInfo.isScreenReaderEnabled();

/** Whether a screen reader runs. */
export function useScreenReader(): boolean {
  return useSetting(screenReader, 'screenReaderChanged');
}

const IOS = Platform.OS === 'ios';

const reduceTransparency = () => AccessibilityInfo.isReduceTransparencyEnabled();

/** Whether iOS asks for opaque backgrounds in place of glass. */
export function useReduceTransparency(): boolean {
  return useSetting(reduceTransparency, 'reduceTransparencyChanged');
}

const contrast = () =>
  IOS
    ? AccessibilityInfo.isDarkerSystemColorsEnabled()
    : AccessibilityInfo.isHighTextContrastEnabled();

/** Whether the system asks for more contrast: iOS's Increase Contrast, Android's high contrast text. */
export function useMoreContrast(): boolean {
  return useSetting(contrast, IOS ? 'darkerSystemColorsChanged' : 'highTextContrastChanged');
}

/** What a view offers a screen reader besides activating it, by the action's stable name. */
export type Actions = Record<string, { label: string; run: () => void }>;

/** Props that offer `actions` in the screen reader's actions menu. */
export function offers(actions: Actions) {
  return {
    accessibilityActions: Object.entries(actions).map(([name, { label }]) => ({ name, label })),
    onAccessibilityAction: (event: AccessibilityActionEvent) =>
      actions[event.nativeEvent.actionName]?.run(),
  };
}

/** A long press's choices as an action: a gesture few find with a screen reader on. */
export function offersMore(run: () => void) {
  return offers({ longpress: { label: t('actions.more'), run } });
}

/**
 * Props for a view that is a `control` at some times and not at others. Android keeps a view's
 * last label and actions once they are gone, so a reused one must be passed by; views in it stay
 * reachable.
 */
export const noControl = { importantForAccessibility: 'no' } as const;

/**
 * Props that make a plain view one control for a screen reader, which `run` activates; views in
 * it are read as its words and can't be reached themselves. VoiceOver activates with a tap event,
 * TalkBack with an action.
 */
export function control(role: AccessibilityRole, run: () => void, actions: Actions = {}) {
  const { accessibilityActions, onAccessibilityAction } = offers(actions);

  return {
    accessible: true,
    accessibilityRole: role,
    accessibilityActions: IOS
      ? accessibilityActions
      : [{ name: 'activate' }, ...accessibilityActions],
    onAccessibilityAction: (event: AccessibilityActionEvent) => {
      if (event.nativeEvent.actionName === 'activate') run();
      else onAccessibilityAction(event);
    },
    onAccessibilityTap: run,
  };
}
