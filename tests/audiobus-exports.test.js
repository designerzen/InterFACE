/**
 * @jest-environment jsdom
 */
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { TextEncoder } from 'node:util'

// jsdom has none, and the Picade modules create one as they load
globalThis.TextEncoder ??= TextEncoder

const SOURCE = path.join(__dirname, '../source')
const REEXPORT = /^export \{([^}]*)\} from ['"](audiobus[^'"]*)['"]/gm

const delegated = ['audio', 'hardware', 'timing']
	.flatMap(folder => readdirSync(path.join(SOURCE, folder), { recursive: true }).map(file => path.join(folder, file)))
	// audiobus.js gathers whole instruments and their worklets, which Jest cannot load
	.filter(file => file.endsWith('.js') && path.basename(file) !== 'audiobus.js')
	.flatMap(file => [...readFileSync(path.join(SOURCE, file), 'utf8').matchAll(REEXPORT)]
		.map(([, names, target]) => [file, target, names.split(',').map(name => name.trim().split(/\s+as\s+/)[0]).filter(Boolean)]))

test('modules are delegated to audiobus', () => expect(delegated.length).toBeGreaterThan(40))

// Jest runs these modules as CommonJS, where re-exporting a name audiobus lacks passes unnoticed
test.each(delegated)('%s only takes names that %s exports', (file, target, names) => {
	const exported = require(target)
	expect(names.filter(name => !(name in exported))).toEqual([])
})
