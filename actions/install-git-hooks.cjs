// Installs the git hooks: commit-msg rejects commit messages that are not
// Conventional Commits, and pre-commit stops a package.json whose pnpm version
// the lockfile does not record (CI's frozen install would fail on it). Runs from
// the `prepare` script on every pnpm install, so it never fails the install:
// problems are reported and skipped.
const { execFileSync } = require('node:child_process')
const { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')

const HOOKS = [
	{ name: 'commit-msg', script: 'actions/commit-message.cjs', args: ' "$1"', purpose: 'rejects commit messages that are not Conventional Commits' },
	{ name: 'pre-commit', script: 'actions/check-package-manager.cjs', args: '', purpose: 'stops package.json naming a pnpm that pnpm-lock.yaml does not record' },
]

const hookFor = ({ name, script, args, purpose }) => `#!/bin/sh
# Installed by actions/install-git-hooks.cjs: ${purpose}.
# Reinstall with: node actions/install-git-hooks.cjs
root="$(git rev-parse --show-toplevel)"
check="$root/${script}"
[ -f "$check" ] || exit 0
if ! command -v node >/dev/null 2>&1; then
	echo "${name}: node is not on PATH, so its check was skipped" >&2
	exit 0
fi
exec node "$check"${args}
`

try {
	const hooks = resolve(execFileSync('git', ['rev-parse', '--git-path', 'hooks'], {
		cwd: join(__dirname, '..'),
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'ignore'],
	}).trim())
	mkdirSync(hooks, { recursive: true })
	for (const hook of HOOKS) {
		const target = join(hooks, hook.name)
		if (existsSync(target) && !readFileSync(target, 'utf8').includes(hook.script)) {
			console.warn(`Left ${target} alone: it is not ours. Add a call to ${hook.script} to it by hand.`)
			continue
		}
		writeFileSync(target, hookFor(hook))
		chmodSync(target, 0o755)
	}
} catch (error) {
	console.warn(`Skipped installing the git hooks: ${error.message}`)
}
