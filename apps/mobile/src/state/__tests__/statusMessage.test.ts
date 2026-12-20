import { ADA } from '../../test/fixtures';
import { DEFAULT_SETTINGS, type Settings } from '../settings';
import {
  clearStatusAt,
  joinStatus,
  liveStatusMessage,
  rememberStatus,
  splitStatus,
  STATUS_DURATIONS,
  statusMessageDeadline,
} from '../statusMessage';

describe('status message expiry', () => {
  it('should drop a deadline that passed while the editor was open', () => {
    expect(clearStatusAt({ at: 120_000 }, 120_001)).toBeNull();
  });

  it('should clear an hour after the status is saved', () => {
    expect(clearStatusAt(STATUS_DURATIONS[1], 120_000)).toBe(3_720_000);
  });

  it('should clear today at the next local midnight', () => {
    const friday = new Date(2026, 10, 27, 14, 0).getTime();

    expect(clearStatusAt(STATUS_DURATIONS[2], friday)).toBe(new Date(2026, 10, 28).getTime());
  });

  it('should clear this week when Sunday ends', () => {
    const friday = new Date(2026, 10, 27, 14, 0).getTime();

    expect(clearStatusAt(STATUS_DURATIONS[3], friday)).toBe(new Date(2026, 10, 30).getTime());
  });

  it('should clear this week at midnight when set on a Sunday', () => {
    const sunday = new Date(2026, 10, 29, 23, 0).getTime();

    expect(clearStatusAt(STATUS_DURATIONS[3], sunday)).toBe(new Date(2026, 10, 30).getTime());
  });

  it('should keep this week for seven days when set on a Monday', () => {
    const monday = new Date(2026, 10, 30, 0, 0).getTime();

    expect(clearStatusAt(STATUS_DURATIONS[3], monday)).toBe(new Date(2026, 11, 7).getTime());
  });

  it('should hide the saved deadline when the message changed on another client', () => {
    const account = {
      statusMessage: 'Away for lunch',
      statusMessageExpiry: { message: 'In a meeting', clear_at_ms: 180_000 },
    };

    expect(statusMessageDeadline(account, 120_000)).toBeNull();
  });
});

describe('splitStatus', () => {
  it('should part the emoji a message starts with from its words', () => {
    const parts = ['🌴 On vacation', '👩🏽‍💻Coding', '🇩🇪 Berlin', 'In a meeting 📅', '5 minutes', ''];

    expect(parts.map(splitStatus)).toEqual([
      { emoji: '🌴', words: 'On vacation' },
      { emoji: '👩🏽‍💻', words: 'Coding' },
      { emoji: '🇩🇪', words: 'Berlin' },
      { emoji: null, words: 'In a meeting 📅' },
      { emoji: null, words: '5 minutes' },
      { emoji: null, words: '' },
    ]);
  });

  it('should join again to the message it came from', () => {
    const messages = ['🌴 On vacation', '🌴', 'In a meeting', ''];

    expect(messages.map((message) => joinStatus(splitStatus(message)))).toEqual(messages);
  });
});

describe('liveStatusMessage', () => {
  it('should end at its own deadline alone', () => {
    const at = (message: string, clear_at_ms: number) =>
      liveStatusMessage(
        { statusMessage: 'Lunch', statusMessageExpiry: { message, clear_at_ms } },
        10,
      );

    expect([at('Lunch', 11), at('Lunch', 10), at('Earlier', 5)]).toEqual(['Lunch', null, 'Lunch']);
  });
});

describe('rememberStatus', () => {
  const [never, hour] = STATUS_DURATIONS;
  const recent = (settings: Settings) => settings.recentStatuses[ADA];

  it('should keep the last five, the latest first and each once', () => {
    const saved = ['a', 'b', 'c', 'd', 'e', 'f', 'c'].reduce(
      (settings, message) => rememberStatus(settings, ADA, message, never),
      DEFAULT_SETTINGS,
    );

    expect(recent(saved)?.map((r) => r.message)).toEqual(['c', 'f', 'e', 'd', 'b']);
  });

  it('should keep how long a message lasted when it is saved again with its deadline', () => {
    const lunch = rememberStatus(DEFAULT_SETTINGS, ADA, 'Lunch', hour);

    expect(recent(rememberStatus(lunch, ADA, 'Lunch', { at: 5 }))).toEqual([
      { message: 'Lunch', lasts: 'hour' },
    ]);
  });
});
