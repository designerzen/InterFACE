import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { buildChangelogHTML, generateChangelogFile, groupCommits, parseCommit } from '../actions/changelog.mjs'

test('parses conventional commits and groups them in readable order', () => {
	const groups = groupCommits([
		{ hash: '11111111aaaa', subject: 'fix(ui): align footer items' },
		{ hash: '22222222bbbb', subject: 'feat(a11y): add accessibility page' },
		{ hash: '33333333cccc', subject: 'perf(display): cache sprites' },
		{ hash: '44444444dddd', subject: 'a11y: improve focus visibility' },
	])
	assert.deepEqual(groups.map(group => group.label), ['Features', 'Bug Fixes', 'Accessibility', 'Performance'])
	assert.equal(parseCommit({ hash: 'abcdef1234', subject: 'Plain commit <script>' }).summary, 'Plain commit <script>')
})

test('escapes HTML safely and stamps data-version on every section', () => {
	const html = buildChangelogHTML([{
		version: '0.61.59',
		date: '2026-12-13',
		commits: [{ hash: 'deadbeef1234', subject: 'fix(ui): avoid <script> injection & misalignment' }],
	}], 'https://github.com/designerzen/InterFACE.git')
	assert.match(html, /<section data-version="0\.61\.59">/)
	assert.match(html, /<h4>0\.61\.59 \(2026-12-13\)<\/h4>/)
	assert.match(html, /&lt;script&gt; injection &amp; misalignment/)
	assert.match(html, /https:\/\/github\.com\/designerzen\/InterFACE\/commit\/deadbeef1234/)
})

test('generateChangelogFile builds reverse-chronological releases and overwrites instead of appending duplicates', t => {
	const directory = mkdtempSync(join(tmpdir(), 'photosynth-changelog-'))
	t.after(() => rmSync(directory, { recursive: true, force: true }))
	const git = (...args) => execFileSync('git', args, { cwd: directory, encoding: 'utf8' }).trim()
	git('init', '--quiet')
	git('config', 'user.name', 'Changelog Test')
	git('config', 'user.email', 'changelog-test@example.invalid')
	mkdirSync(join(directory, 'source'))
	writeFileSync(join(directory, 'package.json'), JSON.stringify({
		name: 'PhotoSYNTH',
		version: '0.61.59',
		repository: 'https://github.com/designerzen/InterFACE.git',
	}, null, '\t'))
	git('add', '.')
	git('commit', '--quiet', '-m', 'feat(core): initial release')
	git('tag', '-a', 'v0.61.58', '-m', 'v0.61.58')

	git('commit', '--quiet', '--allow-empty', '-m', 'fix(footer): align footer links')
	git('commit', '--quiet', '--allow-empty', '-m', 'feat(pages): add accessibility and inclusion page')

	const first = generateChangelogFile({ version: '0.61.59', cwd: directory })
	const second = generateChangelogFile({ version: '0.61.59', cwd: directory })
	const written = readFileSync(join(directory, 'source/changelog.html'), 'utf8')

	assert.equal(first.html, second.html)
	assert.equal(written, second.html)
	assert.equal((written.match(/<section data-version="0\.61\.59">/g) || []).length, 1)
	assert.equal((written.match(/<section data-version="0\.61\.58">/g) || []).length, 1)
	assert.ok(written.indexOf('0.61.59') < written.indexOf('0.61.58'))
	assert.match(written, /add accessibility and inclusion page/)
	assert.match(written, /align footer links/)
})
