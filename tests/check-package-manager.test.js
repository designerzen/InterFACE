import { readFileSync } from 'node:fs'
import { checkPackageManager, fixCommand } from '../actions/check-package-manager.cjs'

const lockfile = version => `---
lockfileVersion: '9.0'

importers:

  .:
    configDependencies: {}
    packageManagerDependencies:
      pnpm:
        specifier: ${version}
        version: ${version}
`
const manifest = packageManager => JSON.stringify({ name: 'app', packageManager })

describe('package manager lock check', () => {
	test('passes when package.json and the lockfile name the same pnpm', () => {
		expect(checkPackageManager(manifest('pnpm@12.29.0'), lockfile('12.29.0')).ok).toBe(true)
		// corepack may append a hash
		expect(checkPackageManager(manifest('pnpm@12.29.0+sha512.abc'), lockfile('12.29.0')).ok).toBe(true)
		expect(checkPackageManager(manifest('pnpm@12.29.0'), lockfile('12.29.0').replace(/\n/g, '\r\n')).ok).toBe(true)
	})

	test('fails on a bumped packageManager with a stale lockfile, as CI would', () => {
		expect(checkPackageManager(manifest('pnpm@12.29.0'), lockfile('12.26.0'))).toEqual({ ok: false, wanted: '12.29.0', locked: '12.26.0' })
		expect(fixCommand('12.29.0')).toBe('pnpm --package=pnpm@12.29.0 dlx pnpm install --lockfile-only')
	})

	test('ignores projects that do not pin pnpm on both sides', () => {
		expect(checkPackageManager(manifest(undefined), lockfile('12.26.0')).ok).toBe(true)
		expect(checkPackageManager(manifest('yarn@4.0.0'), lockfile('12.26.0')).ok).toBe(true)
		expect(checkPackageManager(manifest('pnpm@12.29.0'), "lockfileVersion: '9.0'\n").ok).toBe(true)
	})

	test('this repository is consistent', () => {
		expect(checkPackageManager(readFileSync('package.json', 'utf8'), readFileSync('pnpm-lock.yaml', 'utf8'))).toMatchObject({ ok: true })
	})
})
