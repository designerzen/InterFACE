// Installs the commit-msg hook that rejects commit messages which are not
// Conventional Commits. Runs from the `prepare` script on every pnpm install,
// so it never fails the install: problems are reported and skipped.
const { execFileSync } = require('node:child_process')
const { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')

const MARKER = 'actions/commit-message.cjs'

const HOOK = `#!/bin/sh
# Installed by actions/install-git-hooks.cjs: rejects commit messages that are
# not Conventional Commits. Reinstall with: node actions/install-git-hooks.cjs
root="$(git rev-parse --show-toplevel)"
check="$root/${MARKER}"
[ -f "$check" ] || exit 0
if ! command -v node >/dev/null 2>&1; then
	echo "commit-msg: node is not on PATH, so the Conventional Commits check was skipped" >&2
	exit 0
fi
exec node "$check" "$1"
`

try {
	const hooks = resolve(execFileSync('git', ['rev-parse', '--git-path', 'hooks'], {
		cwd: join(__dirname, '..'),
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'ignore'],
	}).trim())
	const target = join(hooks, 'commit-msg')
	if (existsSync(target) && !readFileSync(target, 'utf8').includes(MARKER)) {
		console.warn(`Left ${target} alone: it is not ours. Add a call to ${MARKER} to it by hand.`)
	} else {
		mkdirSync(hooks, { recursive: true })
		writeFileSync(target, HOOK)
		chmodSync(target, 0o755)
	}
} catch (error) {
	console.warn(`Skipped installing the commit-msg hook: ${error.message}`)
}
