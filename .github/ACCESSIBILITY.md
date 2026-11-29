# Accessibility in PhotoSYNTH

PhotoSYNTH is a musical instrument with camera, keyboard and MIDI input options.
Our priority is to make setup, playing and configuration usable with different
input methods and access needs. WCAG 2.2 Level AA is a development target for the
web interface, not a claim of conformance. A complete accessibility audit has not
been established for this version.

## Features and environments

- The instrument page provides a "Skip to instrument" link.
- Keyboard modes offer app shortcuts, notes, chords, percussion and samples.
  Choose a mode in the controls; function-key shortcuts can conflict with device
  or assistive-technology commands.
- The theme selector includes a High Contrast theme.
- Reduced-motion support exists in styles and visual components. Enable your
  operating system's reduced-motion preference; this is not a guarantee that all
  visual effects are safe for photosensitive users.
- MIDI controllers provide another input option where the browser or desktop
  environment supports the required hardware APIs.

PhotoSYNTH includes web and Electron desktop builds. Browser, operating-system,
device and permission differences can affect camera, audio and MIDI operation.
There is no verified screen-reader/browser compatibility matrix yet. In
particular, do not interpret automated component checks as evidence of complete
support for NVDA, JAWS, VoiceOver, TalkBack, switch access or voice control.

## Known limitations and validation gaps

- Camera performance depends on lighting, positioning and tracking. Keyboard and
  MIDI input offer alternatives, but equivalent access to every gesture-driven
  feature needs manual verification.
- Visual feedback and audio are central to the instrument. Equivalent nonvisual
  and non-audio feedback across the complete playing workflow needs assessment.
- Keyboard shortcuts may overlap assistive-technology commands. Full keyboard
  navigation, focus order and focus restoration need testing across the complete
  setup and performance workflow.
- Contrast across all themes and states, zoom/reflow, touch target sizes and
  flashing visualisations have not been comprehensively verified.
- Automated preference and component tests do not replace testing with disabled
  musicians and assistive technologies.

These are limitations or validation gaps, not a list of confirmed failures in
every environment. Reports that help establish their impact are welcome.

## Report an accessibility barrier

Use the [accessibility report form](https://github.com/designerzen/InterFACE/issues/new?template=accessibility.yml).
If the form itself is a barrier, use a
[blank issue](https://github.com/designerzen/InterFACE/issues/new) or email
[github@designerzen.com](mailto:github@designerzen.com), the project's listed
maintainer contact, with "PhotoSYNTH accessibility" in the subject.

Describe what you were trying to do, what prevented it, and what you expected.
Include the app version or URL, browser/desktop version, operating system and
input method or assistive technology if known. Screenshots and recordings are
optional; a text description is enough. Do not include medical information,
camera recordings of people, credentials or other sensitive details in public
issues.

Repository maintainers triage reports. Barriers that prevent setup, navigation
or playing should take priority over cosmetic issues. No response-time or fix-date
commitment is currently published. Follow-up questions and progress can be
recorded on the issue, with a workaround where one is available.

## Contributor expectations and maintenance

Use semantic HTML and labelled native controls. Keep controls keyboard reachable
with visible focus; preserve focus when opening and closing dialogs. Provide
text alternatives for meaningful visual information, avoid relying on colour
alone, and respect reduced-motion preferences.

For interface changes, manually check keyboard-only setup and playing, dialogs,
200% zoom and narrow-screen reflow, contrast, and reduced motion. Check affected
workflows with a screen reader and record the actual browser, operating system
and assistive-technology versions tested. Do not claim coverage that was not run.

Existing focused checks can be run with PNPM:

```sh
pnpm exec node --test tests/accessibility-preferences.node.mjs
pnpm exec node tests/accessibility-panel.node.mjs
```

The component check requires Playwright and an installed browser; it defaults to
Microsoft Edge and accepts `PLAYWRIGHT_CHANNEL` for another installed channel.
It exercises a component fixture, not the complete application.

Repository maintainers own this page. Revisit it when accessibility behaviour
changes, when reports establish new barriers, and before releases. Record tested
environments and remove limitations only after verification.
