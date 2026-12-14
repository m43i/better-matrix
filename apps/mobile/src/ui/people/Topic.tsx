// A room's topic in room info. Written in Markdown, it shows formatted as the desktop shows it
// (`markdownHtml`), its links and mentions acting for the account in the room while the screen is
// on show; plain words show as they are, centred under the room's name.

import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { htmlBlocks } from '../../state/html';
import { markdownHtml } from '../../state/markdown';
import { roomKey } from '../../state/timeline';
import { font } from '../../theme/palette';
import { usePalette } from '../theme';
import { useShown } from '../useShown';
import {
  SpoilerContext,
  TimelineContext,
  type TimelineContextValue,
  useSpoilers,
} from '../timeline/context';
import { RichText } from '../timeline/RichText';

export function Topic({
  account,
  roomId,
  topic,
  testID,
}: {
  account: string;
  roomId: string;
  topic: string;
  testID?: string;
}) {
  const palette = usePalette();
  const shown = useShown();
  const spoilers = useSpoilers();

  const blocks = useMemo(() => {
    const html = markdownHtml(topic);

    return html === null ? null : htmlBlocks(html);
  }, [topic]);

  const context = useMemo<TimelineContextValue>(
    () => ({
      account,
      timelineKey: roomKey(roomId),
      thread: null,
      unnamed: new Set<string>(),
      scrollTo: () => undefined,
      openActions: () => undefined,
      shown: () => shown.current,
    }),
    [account, roomId, shown],
  );

  if (!blocks) {
    return (
      <Text
        testID={testID}
        style={[font.body, styles.center, { color: palette.textMuted }]}
        selectable
      >
        {topic}
      </Text>
    );
  }

  return (
    <View testID={testID} style={styles.rich}>
      <TimelineContext.Provider value={context}>
        <SpoilerContext.Provider value={spoilers}>
          <RichText blocks={blocks} owner={roomId} muted />
        </SpoilerContext.Provider>
      </TimelineContext.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  rich: { alignSelf: 'stretch' },
});
