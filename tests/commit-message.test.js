import { checkCommitMessage } from '../actions/commit-message.cjs'

describe('commit message check', () => {
	test.each([
		'feat: add a tempo tap button',
		'fix(ci): split Pages upload and deploy into separate jobs',
		'chore(deps): remove all version pins',
		'a11y(phase-3): eye-gesture opt-out',
		'refactor!: drop the legacy engine',
		'feat(electron)!: new main process',
		'update: better magical synth adventure',
		'# Please enter the commit message\n\nfix: skip comment lines\n\nBody text',
		'fix: windows line endings\r\n\r\nBody',
		"Merge branch 'main' of https://github.com/designerzen/InterFACE",
		'Revert "feat: add a tempo tap button"',
		'fixup! feat: add a tempo tap button',
	])('accepts %j', message => {
		expect(checkCommitMessage(message).ok).toBe(true)
	})

	test.each([
		'Match midi-devices ajv specifier in pnpm-lock.yaml',
		'Update dependencies',
		'feat:missing space',
		'feat : space before colon',
		'Feat: capitalised type',
		'feet: not a known type',
		'fea: typo',
		'fix(): empty scope',
		'fix: ',
		'',
		'# only a comment\n',
	])('rejects %j', message => {
		expect(checkCommitMessage(message).ok).toBe(false)
	})
})
