// The tab bar, the platform's own (UITabBar on iOS, Material's bottom navigation on Android):
// Home, Direct messages, Activity (with how much of it is new) and Search, which iOS sets apart
// beside the others (`role="search"`). The account is the avatar at the left of each tab's header
// (`ui/shell/TabHeader`); Home's title opens the switcher, on Android a drawer over the tabs.

import { NativeTabs } from 'expo-router/native-tabs';
import { t } from '../../i18n';
import { activityCount } from '../../state/activity';
import { useStore } from '../../state/react';
import { activeAccount } from '../../state/selectors';
import { SwitcherDrawer } from '../../ui/shell/SwitcherDrawer';
import { usePalette } from '../../ui/theme';

export default function TabsLayout() {
  const palette = usePalette();

  const activity = useStore((s) => {
    const account = activeAccount(s);

    return account ? activityCount(account) : 0;
  });

  return (
    <SwitcherDrawer>
      <NativeTabs
        backgroundColor={palette.bg}
        indicatorColor={palette.sidebarSelected}
        iconColor={{ default: palette.textMuted, selected: palette.accent }}
        labelStyle={{
          default: { color: palette.textMuted },
          selected: { color: palette.accentText },
        }}
        badgeBackgroundColor={palette.mentionFill}
        labelVisibilityMode="labeled"
      >
        <NativeTabs.Trigger name="(home)">
          <NativeTabs.Trigger.Label>{t('mobile.tabs.home')}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} md="home" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="dms">
          <NativeTabs.Trigger.Label>{t('mobile.tabs.dms')}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            sf={{
              default: 'bubble.left.and.bubble.right',
              selected: 'bubble.left.and.bubble.right.fill',
            }}
            md="forum"
          />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="activity">
          <NativeTabs.Trigger.Label>{t('activity.title')}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            sf={{ default: 'bell', selected: 'bell.fill' }}
            md="notifications"
          />
          {activity > 0 ? (
            <NativeTabs.Trigger.Badge>
              {activity > 99 ? '99+' : String(activity)}
            </NativeTabs.Trigger.Badge>
          ) : null}
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="search" role="search">
          <NativeTabs.Trigger.Label>{t('mobile.tabs.search')}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="magnifyingglass" md="search" />
        </NativeTabs.Trigger>
      </NativeTabs>
    </SwitcherDrawer>
  );
}
