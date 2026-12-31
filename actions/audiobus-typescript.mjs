/**
 * Lets plain Node scripts import source modules that re-export audiobus.
 *
 * The audiobus packages ship TypeScript, and Node refuses to strip types from
 * files under node_modules. Import this first, then load the source module with
 * a dynamic import(): static imports are linked before the hook can register.
 */
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import { transformSync } from 'esbuild'

const AUDIOBUS_TYPESCRIPT = /\/node_modules\/audiobus[^/]*\/(?!.*\/node_modules\/).+\.ts$/

registerHooks({
	// Relative imports between their files often leave the extension to the bundler
	resolve(specifier, context, nextResolve) {
		const isBare = AUDIOBUS_TYPESCRIPT.test(context.parentURL ?? '') && /^\.\.?\//.test(specifier) && !/\.(ts|js|json)$/.test(specifier)
		return nextResolve(isBare ? `${specifier}.ts` : specifier, context)
	},
	load(url, context, nextLoad) {
		if (!AUDIOBUS_TYPESCRIPT.test(url)) return nextLoad(url, context)
		const { code } = transformSync(readFileSync(fileURLToPath(url), 'utf8'), { loader: 'ts', format: 'esm', target: 'node22' })
		return { format: 'module', source: code, shortCircuit: true }
	},
})
