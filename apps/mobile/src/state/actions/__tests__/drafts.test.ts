import { detachedEngine } from '@better-matrix/matrix-native/client';
import type { Draft } from '@better-matrix/matrix-native/types';

import { composer, startEdit, updateComposer } from '../../composer';
import { KEEP_EVERY_MS } from '../../drafts';
import { Store } from '../../store';
import { roomKey } from '../../timeline';
import { cancelEdit, completeDraft, sendComposer, setDraft } from '../composer';
import { discardDraft, flushDraft, followDraft, listDrafts } from '../drafts';
import { pillAt, userPill } from '../../pills';
import { ADA, message, summary } from '../../../test/fixtures';

const KEY = roomKey('!r:x');

function setup() {
  const { engine, sent } = detachedEngine();
  const store = new Store(engine);
  engine.emit({ type: 'AccountAdded', data: summary(ADA) });

  return { engine, store, sent };
}

/** Lets the store tell its listeners about the changes made so far. */
const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));

/** Answers the composer's read of its kept draft (the latest one asked). */
function answer(
  { engine, sent }: Pick<ReturnType<typeof setup>, 'engine' | 'sent'>,
  draft: Draft | null,
) {
  const asked = sent.filter(({ command }) => command.type === 'LoadDraft').pop();

  if (!asked) throw new Error('no draft read asked');
  engine.emit({
    type: 'DraftLoaded',
    data: { request: asked.request, account: ADA, key: KEY, draft },
  });
}

const saves = (sent: ReturnType<typeof setup>['sent']) =>
  sent.flatMap(({ command }) => (command.type === 'SaveDraft' ? [command.data.draft] : []));

// The store tells its listeners in a microtask: only timers are faked.
beforeEach(() => jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'setImmediate'] }));

afterEach(() => jest.useRealTimers());

it('should ask for a composer’s kept draft the first time it shows', () => {
  const { store, sent } = setup();
  followDraft(store, ADA, KEY);
  followDraft(store, ADA, KEY);

  expect(sent.filter(({ command }) => command.type === 'LoadDraft')).toHaveLength(1);
});

it('should bring the kept draft back into the composer', () => {
  const { engine, store, sent } = setup();
  followDraft(store, ADA, KEY);
  answer({ engine, sent }, { body: 'hi', html: null });

  expect(composer(store.getState(), ADA, KEY).draft).toBe('hi');
});

it('should write a draft being typed once it has waited', async () => {
  const { store, sent } = setup();
  followDraft(store, ADA, KEY);
  setDraft(store, ADA, KEY, 'half a thought');
  await settle();
  expect(saves(sent)).toEqual([]);

  jest.advanceTimersByTime(KEEP_EVERY_MS);

  expect(saves(sent)).toEqual([{ body: 'half a thought', html: null }]);
});

it('should forget the kept draft at once when the composer empties', async () => {
  const { engine, store, sent } = setup();
  followDraft(store, ADA, KEY);
  const kept: Draft = { body: 'hi', html: null };
  answer({ engine, sent }, kept);
  await settle();
  setDraft(store, ADA, KEY, '');
  await settle();

  expect(saves(sent)).toEqual([null]);
});

it('should not write a kept draft back as it comes in', async () => {
  const { engine, store, sent } = setup();
  followDraft(store, ADA, KEY);
  answer({ engine, sent }, { body: 'hi', html: null });
  await settle();
  jest.advanceTimersByTime(KEEP_EVERY_MS);

  expect(saves(sent)).toEqual([]);
});

it('should write what the user left over a kept draft that came too late', async () => {
  const { engine, store, sent } = setup();
  followDraft(store, ADA, KEY);
  setDraft(store, ADA, KEY, 'new words');
  setDraft(store, ADA, KEY, '');
  await settle();
  answer({ engine, sent }, { body: 'from last time', html: null });

  expect(composer(store.getState(), ADA, KEY).draft).toBe('');
  expect(saves(sent)).toEqual([null]);
});

it('should write a changed draft at once when its conversation is left', async () => {
  const { store, sent } = setup();
  followDraft(store, ADA, KEY);
  setDraft(store, ADA, KEY, 'leaving now');
  await settle();
  flushDraft(store, ADA, KEY);

  expect(saves(sent)).toEqual([{ body: 'leaving now', html: null }]);
});

it('should forget an account’s drafts when it signs out', async () => {
  const { engine, store, sent } = setup();
  followDraft(store, ADA, KEY);
  setDraft(store, ADA, KEY, 'half a thought');
  await settle();
  engine.emit({ type: 'AccountRemoved', data: ADA });
  jest.advanceTimersByTime(KEEP_EVERY_MS);

  expect(store.getState().composers).toEqual({});
  expect(saves(sent)).toEqual([]);

  engine.emit({ type: 'AccountAdded', data: summary(ADA) });
  followDraft(store, ADA, KEY);

  expect(sent.filter(({ command }) => command.type === 'LoadDraft')).toHaveLength(2);
});

it('should keep a late draft under an edit started meanwhile, and not erase it', async () => {
  const { engine, store, sent } = setup();
  followDraft(store, ADA, KEY);
  startEdit(store, ADA, KEY, message('$mine'), 'old text');
  setDraft(store, ADA, KEY, 'old text!');
  await settle();
  answer({ engine, sent }, { body: 'from last time', html: null });
  await settle();
  jest.advanceTimersByTime(KEEP_EVERY_MS);

  expect(saves(sent)).toEqual([]);
  cancelEdit(store, ADA, KEY);
  expect(composer(store.getState(), ADA, KEY).draft).toBe('from last time');
});

it('should not bring a late draft back after a message was sent', async () => {
  const { engine, store, sent } = setup();
  followDraft(store, ADA, KEY);
  setDraft(store, ADA, KEY, 'sent already');
  sendComposer(store, ADA, KEY);
  await settle();
  answer({ engine, sent }, { body: 'from last time', html: null });

  expect(composer(store.getState(), ADA, KEY).draft).toBe('');
  expect(saves(sent)).toContainEqual(null);
});

it('should ignore a draft read answered after its account signed out', async () => {
  const { engine, store, sent } = setup();
  followDraft(store, ADA, KEY);
  engine.emit({ type: 'AccountRemoved', data: ADA });
  answer({ engine, sent }, { body: 'from the old session', html: null });

  expect(store.getState().composers).toEqual({});
});

it('should leave a read answered after a write unheeded', async () => {
  const { engine, store, sent } = setup();
  followDraft(store, ADA, KEY);
  setDraft(store, ADA, KEY, 'replacement');
  await settle();
  flushDraft(store, ADA, KEY);
  setDraft(store, ADA, KEY, 'original');
  await settle();
  answer({ engine, sent }, { body: 'original', html: null });
  flushDraft(store, ADA, KEY);

  expect(saves(sent)).toEqual([
    { body: 'replacement', html: null },
    { body: 'original', html: null },
  ]);
});

it('should send a mention picked before a restart as a mention after it', async () => {
  const before = setup();
  followDraft(before.store, ADA, KEY);
  const ada = pillAt(userPill('@ada:x.org', 'Ada'), 3);
  completeDraft(before.store, ADA, KEY, 'hi @Ada ', { start: 8, end: 8 }, ada);
  await settle();
  flushDraft(before.store, ADA, KEY);
  const [kept] = saves(before.sent);

  const after = setup();
  followDraft(after.store, ADA, KEY);
  answer(after, kept ?? null);
  sendComposer(after.store, ADA, KEY);
  const send = after.sent.find(({ command }) => command.type === 'Send')?.command;

  expect(send?.type === 'Send' && send.data.message).toMatchObject({
    type: 'Text',
    data: { mentions: { user_ids: ['@ada:x.org'], room: false } },
  });
});

describe('the list of drafts', () => {
  const OTHER = roomKey('!other:x');

  const kept = (key: typeof KEY, body: string, updated_ms = 1) => ({
    key,
    draft: { body, html: null },
    updated_ms,
  });

  /** Answers the latest read of the account's drafts. */
  function list({ engine, sent }: ReturnType<typeof setup>, drafts: ReturnType<typeof kept>[]) {
    const asked = sent.filter(({ command }) => command.type === 'ListDrafts').pop();

    if (!asked) throw new Error('no list asked');
    engine.emit({ type: 'Drafts', data: { account: ADA, drafts } });
    engine.emit({ type: 'Finished', data: { request: asked.request, result: { Ok: null } } });
  }

  const bodies = (store: Store) =>
    store.getState().accounts[0]?.drafts?.kept.map((draft) => draft.draft.body);

  const asks = (sent: ReturnType<typeof setup>['sent']) =>
    sent.filter(({ command }) => command.type === 'ListDrafts').length;

  it('should be read once', () => {
    const app = setup();
    listDrafts(app.store, ADA);
    list(app, [kept(OTHER, 'before')]);
    listDrafts(app.store, ADA);

    expect([asks(app.sent), bodies(app.store)]).toEqual([1, ['before']]);
  });

  it('should put a draft just written first', async () => {
    const app = setup();
    listDrafts(app.store, ADA);
    list(app, [kept(OTHER, 'before')]);
    followDraft(app.store, ADA, KEY);
    setDraft(app.store, ADA, KEY, 'now');
    await settle();
    flushDraft(app.store, ADA, KEY);

    expect(bodies(app.store)).toEqual(['now', 'before']);
  });

  it('a draft written or thrown away before it came should win over it', async () => {
    const app = setup();
    listDrafts(app.store, ADA);
    followDraft(app.store, ADA, KEY);
    setDraft(app.store, ADA, KEY, 'now');
    await settle();
    flushDraft(app.store, ADA, KEY);
    discardDraft(app.store, ADA, OTHER);
    list(app, [kept(KEY, 'older'), kept(OTHER, 'thrown away'), kept(roomKey('!third:x'), 'third')]);

    expect([asks(app.sent), bodies(app.store)]).toEqual([1, ['now', 'third']]);
  });

  it('should be read again after a failure, keeping what was written since', async () => {
    const app = setup();
    listDrafts(app.store, ADA);
    followDraft(app.store, ADA, KEY);
    setDraft(app.store, ADA, KEY, 'now');
    await settle();
    flushDraft(app.store, ADA, KEY);
    const asked = app.sent.find(({ command }) => command.type === 'ListDrafts')!;
    app.engine.emit({
      type: 'Finished',
      data: { request: asked.request, result: { Err: 'disk' } },
    });
    await new Promise<void>((resolve) => setImmediate(() => resolve()));
    const failed = app.store.getState().accounts[0]?.drafts?.status;
    listDrafts(app.store, ADA);
    list(app, [kept(OTHER, 'before')]);

    expect([failed, asks(app.sent), bodies(app.store)]).toEqual(['failed', 2, ['now', 'before']]);
  });

  it('a listed draft should be in its composer at once, with no read to wait for', () => {
    const app = setup();
    listDrafts(app.store, ADA);
    list(app, [kept(KEY, 'half a thought')]);
    followDraft(app.store, ADA, KEY);

    expect([
      composer(app.store.getState(), ADA, KEY).draft,
      app.sent.some(({ command }) => command.type === 'LoadDraft'),
    ]).toEqual(['half a thought', false]);
  });

  it('throwing a draft away should leave an edit under way in its composer', () => {
    const app = setup();
    listDrafts(app.store, ADA);
    list(app, [kept(KEY, 'half a thought')]);
    followDraft(app.store, ADA, KEY);
    startEdit(app.store, ADA, KEY, message('$mine'), 'old text');
    setDraft(app.store, ADA, KEY, 'old text, better');
    discardDraft(app.store, ADA, KEY);
    const edit = composer(app.store.getState(), ADA, KEY).draft;
    cancelEdit(app.store, ADA, KEY);

    expect([edit, composer(app.store.getState(), ADA, KEY).draft]).toEqual([
      'old text, better',
      '',
    ]);
  });

  it('throwing a draft away should bring back the message that waited for its place', () => {
    const app = setup();
    followDraft(app.store, ADA, KEY);
    setDraft(app.store, ADA, KEY, 'typed since');
    const refused = { draft: 'for tomorrow', pills: [], replyTo: message('$asked') };
    updateComposer(app.store, ADA, KEY, (c) => ({ ...c, refused: [refused] }));
    discardDraft(app.store, ADA, KEY);

    expect(composer(app.store.getState(), ADA, KEY)).toMatchObject({ ...refused, refused: [] });
  });

  it('a draft found by opening its conversation should join the list', () => {
    const app = setup();
    listDrafts(app.store, ADA);
    list(app, [kept(OTHER, 'before')]);
    followDraft(app.store, ADA, KEY);
    answer(app, { body: 'from an older version', html: null });

    expect(bodies(app.store)).toEqual(['from an older version', 'before']);
  });

  it('a draft thrown away before its composer showed should not outlive its account', () => {
    const app = setup();
    discardDraft(app.store, ADA, KEY);
    app.engine.emit({ type: 'AccountRemoved', data: ADA });
    app.engine.emit({ type: 'AccountAdded', data: summary(ADA) });
    followDraft(app.store, ADA, KEY);
    answer(app, { body: 'of the new session', html: null });

    expect(composer(app.store.getState(), ADA, KEY).draft).toBe('of the new session');
  });

  it('a listing an earlier sign-in asked should not replace the new one’s drafts', () => {
    const app = setup();
    listDrafts(app.store, ADA);
    app.engine.emit({ type: 'AccountRemoved', data: ADA });
    app.engine.emit({ type: 'AccountAdded', data: summary(ADA) });
    app.engine.emit({ type: 'Drafts', data: { account: ADA, drafts: [kept(KEY, 'old')] } });
    const late = bodies(app.store);
    listDrafts(app.store, ADA);
    list(app, [kept(KEY, 'new')]);
    app.engine.emit({ type: 'Drafts', data: { account: ADA, drafts: [kept(KEY, 'old')] } });

    expect([late, bodies(app.store)]).toEqual([undefined, ['new']]);
  });

  describe('that the store fails to throw away', () => {
    /** Two listed drafts, the one of `KEY` in its composer too, then thrown away. */
    function discarded() {
      const app = setup();
      listDrafts(app.store, ADA);
      list(app, [kept(KEY, 'half a thought', 2), kept(OTHER, 'before', 1)]);
      followDraft(app.store, ADA, KEY);
      discardDraft(app.store, ADA, KEY);

      return app;
    }

    /** The store's answer to the discard: it failed. */
    async function fail({ engine, sent }: ReturnType<typeof setup>) {
      const asked = sent.find(
        ({ command }) => command.type === 'SaveDraft' && command.data.draft === null,
      )!;

      engine.emit({
        type: 'Finished',
        data: { request: asked.request, result: { Err: 'disk' } },
      });
      await new Promise<void>((resolve) => setImmediate(() => resolve()));
    }

    const draftIn = (store: Store) => composer(store.getState(), ADA, KEY).draft;

    it('should come back to the list and its composer, saying why', async () => {
      const app = discarded();
      await fail(app);

      expect([
        bodies(app.store),
        draftIn(app.store),
        app.store.getState().notices.map((notice) => notice.message),
      ]).toEqual([['half a thought', 'before'], 'half a thought', ['disk']]);
    });

    it('should be thrown away by emptying its composer afterwards', async () => {
      const app = discarded();
      await fail(app);
      setDraft(app.store, ADA, KEY, '');
      await settle();

      expect([saves(app.sent), bodies(app.store)]).toEqual([[null, null], ['before']]);
    });

    it('should come back to a composer opened before the answer', async () => {
      const app = setup();
      listDrafts(app.store, ADA);
      list(app, [kept(KEY, 'half a thought')]);
      discardDraft(app.store, ADA, KEY);
      followDraft(app.store, ADA, KEY);

      const [save, load] = ['SaveDraft', 'LoadDraft'].map(
        (type) => app.sent.find(({ command }) => command.type === type)!.request,
      );

      const draft = { body: 'half a thought', html: null };
      app.engine.emitAll([
        { type: 'Finished', data: { request: save!, result: { Err: 'disk' } } },
        { type: 'DraftLoaded', data: { request: load!, account: ADA, key: KEY, draft } },
        { type: 'Finished', data: { request: load!, result: { Ok: null } } },
      ]);
      await new Promise<void>((resolve) => setImmediate(() => resolve()));
      flushDraft(app.store, ADA, KEY);

      expect([draftIn(app.store), bodies(app.store), saves(app.sent)]).toEqual([
        'half a thought',
        ['half a thought'],
        [null],
      ]);
    });

    it('should not replace what was written since', async () => {
      const app = discarded();
      setDraft(app.store, ADA, KEY, 'a new one');
      await settle();
      flushDraft(app.store, ADA, KEY);
      await fail(app);

      expect([bodies(app.store), draftIn(app.store)]).toEqual([
        ['a new one', 'before'],
        'a new one',
      ]);
    });

    it('should not replace what is being typed, which is written over it', async () => {
      const app = discarded();
      setDraft(app.store, ADA, KEY, 'a new one');
      await settle();
      await fail(app);
      const typed = draftIn(app.store);
      flushDraft(app.store, ADA, KEY);

      expect([typed, bodies(app.store)]).toEqual(['a new one', ['a new one', 'before']]);
    });
  });

  it('a discarded draft should leave the store, the list and its composer', async () => {
    const app = setup();
    listDrafts(app.store, ADA);
    list(app, [kept(KEY, 'half a thought'), kept(OTHER, 'before')]);
    followDraft(app.store, ADA, KEY);
    discardDraft(app.store, ADA, KEY);
    await settle();

    expect([
      saves(app.sent),
      bodies(app.store),
      composer(app.store.getState(), ADA, KEY).draft,
    ]).toEqual([[null], ['before'], '']);
  });
});
