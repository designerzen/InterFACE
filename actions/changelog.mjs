import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const STABLE_TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const CONVENTIONAL_COMMIT = /^([a-zA-Z0-9]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/
const DEFAULT_LIMIT = 20

const GROUP_ORDER = [
	['features', 'Features'],
	['fixes', 'Bug Fixes'],
	['accessibility', 'Accessibility'],
	['performance', 'Performance'],
	['improvements', 'Improvements'],
	['other', 'Other Changes'],
]

const TYPE_TO_GROUP = {
	feat: 'features',
	feature: 'features',
	fix: 'fixes',
	revert: 'fixes',
	a11y: 'accessibility',
	perf: 'performance',
	refactor: 'improvements',
	style: 'improvements',
	update: 'improvements',
	upgrade: 'improvements',
	docs: 'other',
	chore: 'other',
	build: 'other',
	ci: 'other',
	test: 'other',
	release: 'other',
}

const escapeHTML = value => String(value)
	.replaceAll('&', '&amp;')
	.replaceAll('<', '&lt;')
	.replaceAll('>', '&gt;')
	.replaceAll('"', '&quot;')
	.replaceAll("'", '&#39;')

const compareSemverDesc = (a, b) => {
	for (let i = 0; i < 3; i++) {
		if (a[i] !== b[i]) return b[i] - a[i]
	}
	return 0
}

export const parseCommit = ({ hash, subject }) => {
	const match = subject.trim().match(CONVENTIONAL_COMMIT)
	if (!match) {
		return {
			hash,
			shortHash: hash.slice(0, 8),
			type: 'other',
			group: 'other',
			scope: '',
			summary: subject.trim(),
		}
	}
	const [, rawType, scope = '', , summary] = match
	const type = rawType.toLowerCase()
	return {
		hash,
		shortHash: hash.slice(0, 8),
		type,
		group: TYPE_TO_GROUP[type] || 'other',
		scope: scope.trim(),
		summary: summary.trim(),
	}
}

export const groupCommits = commits => {
	const parsed = commits.map(parseCommit).filter(commit => commit.summary)
	const buckets = new Map(GROUP_ORDER.map(([key]) => [key, []]))
	for (const commit of parsed) {
		buckets.get(commit.group)?.push(commit)
	}
	return GROUP_ORDER
		.map(([key, label]) => ({ key, label, commits: buckets.get(key) || [] }))
		.filter(group => group.commits.length > 0)
}

export const normalizeRepoUrl = repository => {
	const raw = typeof repository === 'string' ? repository : repository?.url || ''
	return raw.replace(/^git\+/, '').replace(/\.git$/, '').replace(/\/$/, '')
		|| 'https://github.com/designerzen/InterFACE'
}

export const buildChangelogHTML = (releases, repoUrl = 'https://github.com/designerzen/InterFACE') => {
	const base = normalizeRepoUrl(repoUrl)
	const sections = []
	for (const release of releases) {
		const groups = groupCommits(release.commits)
		if (groups.length === 0) continue
		const lines = [
			`<section data-version="${escapeHTML(release.version)}">`,
			`<h4>${escapeHTML(release.version)}${release.date ? ` (${escapeHTML(release.date)})` : ''}</h4>`,
		]
		for (const group of groups) {
			lines.push(`<h5>${escapeHTML(group.label)}</h5>`)
			lines.push('<ul>')
			for (const commit of group.commits) {
				const scope = commit.scope ? `<strong>${escapeHTML(commit.scope)}:</strong> ` : ''
				const link = `<a href="${escapeHTML(`${base}/commit/${commit.hash}`)}" rel="noopener noreferrer" target="_blank">${escapeHTML(commit.shortHash)}</a>`
				lines.push(`<li>${scope}${escapeHTML(commit.summary)} (${link})</li>`)
			}
			lines.push('</ul>')
		}
		lines.push('</section>')
		sections.push(lines.join('\n'))
	}
	return sections.length ? `${sections.join('\n')}\n` : ''
}

const git = (args, cwd = '.') => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

const readCommits = (range, cwd = '.') => {
	const args = ['log', '--no-merges', '--format=%H%x1f%s']
	if (range) args.push(range)
	else args.push('-n', '50')
	const output = git(args, cwd)
	if (!output) return []
	return output.split('\n').filter(Boolean).map(line => {
		const [hash, ...rest] = line.split('\x1f')
		return { hash, subject: rest.join('\x1f') }
	})
}

export const collectReleases = ({ version, limit = DEFAULT_LIMIT, cwd = '.' }) => {
	const head = git(['rev-parse', 'HEAD'], cwd)
	const headDate = git(['show', '-s', '--format=%cs', 'HEAD'], cwd)
	const tagLines = git(['for-each-ref', '--format=%(refname:strip=2)\t%(objectname)\t%(*objectname)\t%(creatordate:short)', 'refs/tags'], cwd)
		.split('\n')
		.filter(Boolean)

	const tags = []
	for (const line of tagLines) {
		const [tag, object, peeled, date] = line.split('\t')
		const match = tag.match(STABLE_TAG)
		if (!match) continue
		const commit = peeled || object
		const commitDate = date || git(['show', '-s', '--format=%cs', commit], cwd)
		tags.push({
			tag,
			version: tag.slice(1),
			parts: match.slice(1).map(Number),
			commit,
			date: commitDate,
		})
	}
	tags.sort((a, b) => compareSemverDesc(a.parts, b.parts))

	const releases = []
	if (tags.length === 0) {
		releases.push({ version, date: headDate, commits: readCommits('', cwd) })
		return releases
	}

	const latestTag = tags[0]
	if (latestTag.commit !== head) {
		const unreleased = readCommits(`${latestTag.tag}..HEAD`, cwd)
		if (unreleased.length > 0) {
			releases.push({ version, date: headDate, commits: unreleased })
		}
	}

	for (let i = 0; i < tags.length && releases.length < limit; i++) {
		const current = tags[i]
		const previous = tags[i + 1]
		const range = previous ? `${previous.tag}..${current.tag}` : current.tag
		const commits = readCommits(range, cwd)
		if (commits.length === 0) continue
		const releaseVersion = i === 0 && current.commit === head && version ? version : current.version
		releases.push({ version: releaseVersion, date: current.date, commits })
	}

	return releases
}

export const generateChangelogFile = ({ version, limit = DEFAULT_LIMIT, cwd = '.', outputPath = 'source/changelog.html' } = {}) => {
	const pkg = JSON.parse(readFileSync(resolve(cwd, 'package.json'), 'utf8'))
	const resolvedVersion = version || pkg.version
	const releases = collectReleases({ version: resolvedVersion, limit, cwd })
	const html = buildChangelogHTML(releases, pkg.repository)
	const destination = resolve(cwd, outputPath)
	writeFileSync(destination, html, 'utf8')
	return { version: resolvedVersion, releases, html, destination }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	const args = process.argv.slice(2)
	let version
	let limit = DEFAULT_LIMIT
	for (let i = 0; i < args.length; i++) {
		if (args[i] === '--version' && args[i + 1]) version = args[++i]
		else if (args[i] === '--limit' && args[i + 1]) limit = Number(args[++i]) || DEFAULT_LIMIT
	}
	const result = generateChangelogFile({ version, limit })
	console.log(`Generated ${result.destination} for v${result.version} (${result.releases.length} releases)`)
}
