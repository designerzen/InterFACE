// Checks that a commit message follows the Conventional Commits form used
// throughout this repository's history: `type(optional scope)!: summary`.
// Run by the commit-msg git hook that actions/install-git-hooks.cjs installs.
const { readFileSync } = require('node:fs')

// Standard Conventional Commits types, plus the ones this project has always used
const TYPES = [
	'feat', 'fix', 'chore', 'docs', 'style', 'refactor', 'perf', 'test',
	'build', 'ci', 'revert', 'a11y', 'update', 'upgrade', 'feature', 'release',
]

// Messages git writes itself, and autosquash markers that vanish on rebase
const GENERATED = /^(Merge |Revert "|fixup! |squash! |amend! )/

const PATTERN = /^(?<type>[a-z0-9]+)(?:\((?<scope>[^()\s][^()]*)\))?!?: \S/

const subjectOf = message => message
	.split(/\r?\n/)
	.find(line => line.trim() && !line.startsWith('#')) ?? ''

const checkCommitMessage = message => {
	const subject = subjectOf(message)
	if (!subject) return { ok: false, subject, reason: 'The commit message is empty.' }
	if (GENERATED.test(subject)) return { ok: true, subject }
	const match = subject.match(PATTERN)
	if (!match) return { ok: false, subject, reason: 'The subject does not start with `type: ` or `type(scope): `.' }
	if (!TYPES.includes(match.groups.type)) return { ok: false, subject, reason: `\`${match.groups.type}\` is not a known commit type.` }
	return { ok: true, subject }
}

const explain = ({ subject, reason }) => [
	'',
	'✖ Commit rejected: the message is not a Conventional Commit.',
	'',
	`  Subject: ${subject || '(empty)'}`,
	`  Problem: ${reason}`,
	'',
	'  Write the subject as  type(optional scope): summary',
	`  Types: ${TYPES.join(', ')}`,
	'  Examples:',
	'    feat: add a tempo tap button',
	'    fix(midi): keep the default channel when a device reconnects',
	'    chore(deps): upgrade Parcel',
	'',
	'  Reword the message and commit again. Do not bypass this check with --no-verify.',
	'',
].join('\n')

module.exports = { TYPES, checkCommitMessage }

if (require.main === module) {
	const file = process.argv[2]
	if (!file) {
		console.error('Usage: node actions/commit-message.cjs <commit message file>')
		process.exit(2)
	}
	const result = checkCommitMessage(readFileSync(file, 'utf8'))
	if (!result.ok) {
		console.error(explain(result))
		process.exit(1)
	}
}
