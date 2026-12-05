# AI Agent Guidelines

Use PNPM never NPM

## Communication & Output
- **Never** create summary files, documentation files, or markdown documents

## Accessibility
- Read `.github/ACCESSIBILITY.md` before changing the interface, and update its known limitations when behaviour changes

## Design system
- Style with the design tokens, never raw values: colours from `--shade-*` and `--hue-*` (`source/assets/styles/settings.scss`), type sizes from `--s0`…`--s8` (`base/typography.scss`) with the inherited app font, spacing from `--pad`, corners from `--curve`, borders from `--stroke`, motion from `--ease-*`
- Derive any extra shade with `color-mix()` from those tokens, and choose colours once in a block of local aliases at the top of a stylesheet so app themes still apply
- Match the look of existing panels (the Options drawers in `panel-engine.scss`) instead of copying hard-coded styles from older files such as `keyboard-guide.scss`
- `tests/design-tokens.test.js` fails on new raw colours or font stacks; lower `tests/data/design-token-baseline.json` when you remove some, never raise it
