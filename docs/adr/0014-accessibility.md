# 0014. Accessibility

Status: Accepted
Date: 2026-12-21

## Context

- People use a chat app with a keyboard, a screen reader (Orca, VoiceOver, Narrator, NVDA,
  TalkBack), large text, more contrast or less motion. Chat is hard on all of them: most of a
  screen is one long list, its state shows in marks (bold names, dots, tints), and what matters
  arrives while the user does something else.
- Rune draws every pixel, so nothing is accessible for free, but it hands the system a real tree
  (AccessKit): roles, names, descriptions, landmarks, live regions and focus groups. It audits
  that tree in a headless test (`Runtime::a11y_audit_with`), measuring contrast from what it drew.
- React Native uses the system's own views and names a control by the words in it, but offers no
  audit, and a control inside another accessible view can't be reached on iOS.
- The bar is WCAG 2.2 AA where it applies to an app.

## Decision

Both apps:

- **A control is called what it shows.** Its name comes from the words in it, so speech control
  finds it by what the user reads. An explicit label is for a control without words (an icon
  button), or whose words don't say enough on their own.
- **Marks have words.** A mark that means something (unread, muted, a presence dot, a badge)
  says so in `a11y.*` catalog keys; one that repeats the words beside it, or decorates (initials
  on a picture, icons beside a title), is hidden.
- **One message is one stop.** It says who, when, what, whom it answers and its marks, and offers
  what its menu does as actions. A spoiler's words stay unsaid until shown.
- **News is announced, once and politely:** notices, a field's error, and a message arriving in
  the timeline on screen (a room, or one thread). Other timelines' messages are the
  notifications' business. What ignored people send isn't said, nor a backlog that arrives as the
  computer wakes or the app comes back.
- **Colour in words reads.** A signal colour (accent, danger, mention, success, warning) that
  words are written in has a `*_text` role, 4.5:1 on what they stand on, and one that white words
  stand on a `*_fill` role, 4.5:1 under white; both are worked out from the chosen colour by
  `legible`. `accent_text` also reads on the accent's tint; other words on a tint of their colour
  take `Palette::on_tint` on the desktop. The plain colour is for lines, tints and icons. It is worked out, not picked, so a user's own theme and the
  system's accent hold to it too. People's colours (`identity_color`, lightness 0.535 in both
  apps) carry white initials; a name in that colour is made legible where it stands.
- **The system's wishes are followed:** more contrast, larger text and less motion, which also
  holds animated pictures still.

Desktop:

- **Landmarks:** the top bar and its search, the rail, the sidebar, the conversation and the side
  panel. A screen reader jumps between them, and so does F6 (Shift+F6 back), which lands in the
  conversation's composer.
- **Tab goes from part to part, the arrow keys go through it.** The chats, the messages and the
  composer's tools are each one stop (Rune's focus groups). In the messages, Right steps into a
  message's controls and Left back out, Escape returns to the composer, and the menu key opens
  the menu of what has focus. What a message holds is in the Tab order only while stepped into
  (`State::stepped_into`), or Tab would stop at every name, link and reaction on the way. A menu
  starts on its first item and gives focus back.
- **Rune's own words** (its menus, fields and roles) come from the catalogs: `Language::apply`
  sets them (`rune::set_labels`, `rune.*` keys) with the locale.
- Shared builders in `ui/components.rs` (`opens_menu`, `meaning`, `described`, `heading`,
  `nav_tag`, `labelled_group`, `problem`) carry the semantics; views use them rather than set
  roles by hand.

Phones:

- **`src/ui/a11y.ts` holds the shared props:** `control` makes a plain view one control that both
  VoiceOver and TalkBack activate, `offers` lists actions, and `offersMore` gives a long press,
  which few find with a screen reader on, as the action "More". `components.tsx` sets roles,
  states and labels: a settings row with a switch is one switch, its title and subtitle the name.
  Its `Problem` is what went wrong in words, announced as it comes, as `TextField` does an error.
- **No control inside another.** A message whose words hold a link, a spoiler or code can't be
  one stop without hiding those (`holdsControls`), so its sender's picture (or a bubble's time)
  stands for it and the words are read on their own. A tile's or bar's buttons are laid over or
  beside it, not in it.
- **Android has its own rules for what is a stop and what it is called.** A view that takes focus
  is one even with `accessible={false}`, so one that isn't also has `focusable={false}`; and a
  control with a busy state needs a label, or it is called by the state alone. A view keeps its
  last label and actions once they are gone, so one that stops being a control, as a list's reused
  row does, takes `noControl`.
- **`paletteFor`** picks among dark and light, each with more contrast when iOS's Increase
  Contrast or Android's high contrast text is on.
- **`Picture`** draws every picture but the full-screen preview's, whose animation the user
  opened to see, and holds still under reduced motion.
- Text scales everywhere; only an emoji drawn as a picture keeps its size, badges stop at
  1.5×, and "+4" beside read receipts stays as large as the faces it counts. A box around words has a least height, never a fixed one, and from
  1.5× a list row wraps its title and puts its value under it. Icons keep their size: Android
  draws them as text, so `Icon` takes the system's scale back out, or they would be cut off.

Checked for every scene, so a new screen is checked once it has one:

- Desktop, `ui/a11y/tests.rs`: Rune's audit finds nothing on any demo scene (names, roles,
  contrast, target size, focus), and everything that takes a press is reachable by keyboard.
  Findings that are right as they are stand in `accepted`, each with its reason.
- Phones, `scenesAccessibility.test.tsx`: each scene's screens are rendered and `src/test/audit.ts`
  finds nothing: every control has a name and a role, none is inside another, no words keep
  their size. `palette.test.ts` holds both looks to the contrasts above.

## Consequences

- A new control without a name, or text in a plain signal colour, fails the tests with the scene
  that shows it. A screen without a scene goes unchecked.
- The phones' audit reads React's tree, not the system's. It can't measure contrast or target
  sizes on screen, nor whether large text is cut off, nor see what the native header, tabs, toolbars and `@expo/ui` controls say:
  those are the system's to name, given the titles the app passes. Order, wording and gestures
  need a pass with VoiceOver and TalkBack on a device before a release that changes them.
- The colours users see can differ slightly from the ones a theme names, where those didn't read.
- Jest renders whole screens with the app's router (`expo-router/testing-library`) and the real
  packages. What they lack there is their native half, which `src/test/native.ts` puts where React
  Native and Expo look for it; a package that calls more of its native module needs that added.
  `jest.resolver.js` has Worklets and Reanimated start without theirs.
