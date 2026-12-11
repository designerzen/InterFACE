// Stops a commit whose package.json asks for a different pnpm than pnpm-lock.yaml
// records. CI installs exactly the `packageManager` version and runs
// `pnpm install --frozen-lockfile`, which refuses a lockfile that records another
// pnpm. A local pnpm of a different version only warns (pmOnFail: warn), so the
// mismatch stays invisible until the deploy fails.
// Run by the pre-commit git hook that actions/install-git-hooks.cjs installs.
const { execFileSync } = require('node:child_process')

const packageManagerVersion = packageJson => {
	const match = /^pnpm@([^+\s]+)/.exec(JSON.parse(packageJson).packageManager ?? '')
	return match?.[1] ?? null
}

const lockedPnpmVersion = lockfile => {
	const match = /packageManagerDependencies:\s*\r?\n\s+pnpm:\s*\r?\n\s+specifier:\s*['"]?([^'"\s]+)/.exec(lockfile)
	return match?.[1] ?? null
}

const checkPackageManager = (packageJson, lockfile) => {
	const wanted = packageManagerVersion(packageJson)
	const locked = lockedPnpmVersion(lockfile)
	// nothing to compare when either side does not pin pnpm
	return { ok: !wanted || !locked || wanted === locked, wanted, locked }
}

const fixCommand = version => `pnpm --package=pnpm@${version} dlx pnpm install --lockfile-only`

const explain = ({ wanted, locked }) => [
	'',
	`  package.json asks for pnpm ${wanted}, but pnpm-lock.yaml records pnpm ${locked}.`,
	'  CI installs with --frozen-lockfile and will fail with',
	'  ERR_PNPM_FROZEN_LOCKFILE_WITH_OUTDATED_LOCKFILE.',
	'',
	'  Update the lockfile with the same pnpm, then stage it and commit again:',
	`    ${fixCommand(wanted)}`,
	'    git add pnpm-lock.yaml',
	'',
].join('\n')

module.exports = { checkPackageManager, fixCommand }

if (require.main === module) {
	// compare what is about to be committed, not the working copy
	const staged = file => {
		try {
			return execFileSync('git', ['show', `:${file}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 })
		} catch {
			return null
		}
	}
	const packageJson = staged('package.json')
	const lockfile = staged('pnpm-lock.yaml')
	if (packageJson && lockfile) {
		const result = checkPackageManager(packageJson, lockfile)
		if (!result.ok) {
			console.error(explain(result))
			process.exit(1)
		}
	}
}
