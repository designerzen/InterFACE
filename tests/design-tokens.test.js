/**
 * Keeps styles on the design tokens.
 *
 * Colours, type and other design values must come from the tokens in
 * source/assets/styles/settings.scss (--shade-*, --hue-*, --pad, --curve,
 * --stroke, --ease-*) and base/typography.scss (--s0…--s8, --font-size).
 * This test counts raw colour values and font stacks in every stylesheet:
 *
 * - token files (the palette, settings.scss and the themes) may define them;
 * - older files are allowed the count recorded in
 *   tests/data/design-token-baseline.json and must not add more;
 * - every other file, including new ones, must have none.
 *
 * When you remove raw values from an older file, lower its count by running
 *   UPDATE_DESIGN_TOKEN_BASELINE=1 pnpm exec jest tests/design-tokens.test.js
 * Never raise a count to make this test pass; use a token instead.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const ROOT = join(__dirname, '..')
const SOURCE = join(ROOT, 'source')
const BASELINE = join(__dirname, 'data', 'design-token-baseline.json')

// Files that define the tokens themselves
const TOKEN_FILES = [
	/^source\/assets\/styles\/_palette\.scss$/,
	/^source\/assets\/styles\/settings\.scss$/,
	/^source\/assets\/styles\/themes\//,
]

const RAW_VALUES = [
	/#[0-9a-f]{3,8}(?![\w-])/gi,
	/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(\s*[\d.]/gi,
	/(?<![\w$.-])(?:white|black|red|pink|blue|green|yellow|orange|purple|grey|gray|silver|gold|navy|teal)\b(?![\w-])/gi,
	/(?<![\w$.-])(?:system-ui|sans-serif|serif|monospace|ui-monospace|ui-sans-serif|Arial|Helvetica)\b(?![\w-])/gi,
]

const listStylesheets = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
	const path = join(dir, entry.name)
	if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : listStylesheets(path)
	return /\.s?css$/.test(entry.name) ? [path] : []
})

const stripComments = text => text
	.replace(/\/\*[\s\S]*?\*\//g, '')
	.replace(/(^|[^:\w])\/\/.*$/gm, '$1')

/** Count raw design values in declaration values (not selectors, names or urls). */
export const countRawValues = text => {
	let count = 0
	for (const line of stripComments(text).split(/\r?\n/)) {
		// A line can hold selectors and several declarations: `.a:hover { color: x; }`
		for (const [, segment, end] of line.matchAll(/([^{};]*)([{};]|$)/g)) {
			if (!segment.trim() || end === '{' || (!end && /,\s*$/.test(segment))) continue
			const declaration = segment.match(/^\s*(--[\w-]+|[a-z-]+)\s*:\s*(.+)$/i)
			if (!declaration) continue
			const value = declaration[2].replace(/url\([^)]*\)/gi, '').replace(/(["'])(?:(?!\1).)*\1/g, '')
			for (const pattern of RAW_VALUES) count += value.match(pattern)?.length ?? 0
		}
	}
	return count
}

const measure = () => Object.fromEntries(listStylesheets(SOURCE)
	.map(path => [relative(ROOT, path).split(sep).join('/'), path])
	.filter(([name]) => !TOKEN_FILES.some(pattern => pattern.test(name)))
	.map(([name, path]) => [name, countRawValues(readFileSync(path, 'utf8'))])
	.filter(([, count]) => count > 0)
	.sort(([a], [b]) => a.localeCompare(b)))

describe('design tokens', () => {
	test('the counter ignores tokens, selectors and comments', () => {
		expect(countRawValues(`
			#face-buttons:hover { color: var(--shade-white); } // #fff
			/* background: #000; */
			.a { background: hsl(var(--hue-dark), 8%, 20%); border-color: color-mix(in srgb, var(--shade-white) 20%, transparent); }
			.b { --bg: url(/icons/red.svg); }
		`)).toBe(0)
		expect(countRawValues(`
			.c { color: #ffc76a; }
			.d { background: rgb(0 0 0 / .5); }
			.e { font: 400 1rem/1.5 system-ui, sans-serif; }
			.f { color: var(--shade-brand, red); }
		`)).toBe(5)
	})

	test('stylesheets add no raw colours or font stacks', () => {
		const current = measure()
		if (process.env.UPDATE_DESIGN_TOKEN_BASELINE) {
			// Only ever lowers counts; files without an entry stay at zero.
			const previous = JSON.parse(readFileSync(BASELINE, 'utf8'))
			const lowered = Object.fromEntries(Object.entries(previous)
				.map(([name, allowed]) => [name, Math.min(allowed, current[name] ?? 0)])
				.filter(([, count]) => count > 0))
			writeFileSync(BASELINE, `${JSON.stringify(lowered, null, '\t')}\n`)
			return
		}
		const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'))
		const problems = Object.entries(current)
			.filter(([name, count]) => count > (baseline[name] ?? 0))
			.map(([name, count]) => `${name}: ${count} raw values, ${baseline[name] ?? 0} allowed`)
		expect(problems).toEqual([])
	})
})
