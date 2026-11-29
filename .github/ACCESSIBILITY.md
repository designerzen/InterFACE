# Accessibility in PhotoSYNTH

PhotoSYNTH is a musical instrument you play with your face and head through a
camera. It can also be played from a computer keyboard, MIDI controllers and
game controllers. It is built for musicians who find traditional instruments
hard to play, so barriers in the app matter to us.

The project does not claim conformance with WCAG or any other standard. No
formal accessibility audit has been carried out.

## What is available now

These apply to the live web app (`interface.place`) and the Electron desktop
build.

- **Skip link.** The first Tab press on the instrument page shows "Skip to
  instrument", which moves focus to the main app area.
- **Ways to play other than the camera.** The keyboard has six modes: App
  shortcuts, Notes, Notes (high), Chords, Percussion and Samples. Switch modes
  with F1–F6 or Page Up / Page Down. Press Space to open a guide that shows what
  each key does. MIDI and game controllers can also play.
- **High Contrast theme.** Choose it from the Theme menu in the control panel.
- **Reduced motion.** When your operating system's "reduce motion" setting is
  on, PhotoSYNTH cuts back interface animation, hides the animated wallpaper
  and switches to photosensitive-safe mode (see below).
- **Photosensitive-safe mode.** This turns off beat-synced flashes, rainbow
  colour cycling and LED flashing on supported hardware. To turn it on, either
  enable reduced motion in your operating system or add `?photoSensitive=true`
  to the app URL.
- **Shortcuts pause in dialogs and text fields.** App keyboard shortcuts do not
  fire while a dialog is open or while you are typing in a text field.

## Known barriers

We found these problems by reading the code. They have not yet been confirmed
with disabled users.

- **The accessibility settings panel is switched off.** The code includes a
  "Display & accessibility" panel with text size, readable fonts, spacing,
  colour themes, larger targets, stronger focus outlines and on/off switches for
  shortcuts and eye gestures. It is hidden in every build because it is still
  being finished. While it is hidden, any settings saved in it are ignored.
- **Single-key shortcuts cannot be turned off.** The default keyboard mode maps
  letter keys to app controls, and the other modes play sounds from letter keys.
  If you use speech input or a switch device that sends keystrokes, you may
  trigger controls by accident. The panel's off switch for this is hidden, and
  even when the panel is shown it only covers the App shortcuts mode.
- **Holding your eyes closed changes the instrument.** This happens
  automatically, which can surprise anyone who closes their eyes while playing
  (for example from blinking difficulties, fatigue or concentration). The
  switch that disables it is in the hidden panel.
- **The app takes over most keys.** Outside text fields and dialogs, the app
  blocks the browser's normal response to every key except Tab. This includes
  arrow keys when a button has focus, so the page may not scroll from the
  keyboard.
- **No screen reader testing.** No screen reader, voice control or switch
  access setup has been tested. Feedback while playing is mainly visual and
  audio.
- **Camera play depends on conditions.** Face tracking needs good light and your
  face in view of the camera. It is built around head and mouth movement, so it
  may not suit everyone.
- **MIDI needs a supported browser.** MIDI relies on the browser's Web MIDI
  support. The app recommends Chrome or Edge; Safari does not support Web MIDI.
- **Not checked yet:** colour contrast across themes, zoom and reflow at 200%
  and above, touch target sizes, and keyboard focus order through the full
  setup and playing workflow.
- **Accessibility information is in English only.** This page and the
  accessibility panel's text have not been translated, although the app has
  pages in other languages.

## Report a barrier

Please use the
[accessibility report form](https://github.com/designerzen/InterFACE/issues/new?template=accessibility.yml).
You need a GitHub account to use it. If the form does not work for you, use the
contact options on [designerzen.com](https://designerzen.com), which is the
creator contact linked from inside the app.

It helps to know what you were trying to do, what stopped you, and your device,
browser, and any input method or assistive technology you use. A written
description is enough. Issues are public, so do not include health details,
camera recordings of people, or passwords.

PhotoSYNTH is maintained by one person. There is no promised response time, but
barriers that stop people from setting up or playing are handled before cosmetic
problems.

## For contributors

- Use native HTML controls with visible labels. Keep everything reachable by
  keyboard with a visible focus outline, and return focus to the control that
  opened a dialog when the dialog closes.
- Do not rely on colour alone. Respect `prefers-reduced-motion` and the
  photosensitive flag for anything that flashes or cycles colour.
- Describe what you tested in the pull request: browser, operating system and
  any assistive technology, with versions. Do not claim testing you did not do.

There are two automated checks for the accessibility panel:

```sh
pnpm exec node --test tests/accessibility-preferences.node.mjs
pnpm exec node tests/accessibility-panel.node.mjs
```

The first checks how preferences are validated and stored. The second runs the
panel in a stand-alone test page through Playwright, using Microsoft Edge by
default (set `PLAYWRIGHT_CHANNEL` to use another installed browser). It confirms
the panel stays hidden in production styles. Neither check tests the full app.

Update this page whenever accessibility behaviour changes. In particular, update
it when the accessibility panel is switched on.
