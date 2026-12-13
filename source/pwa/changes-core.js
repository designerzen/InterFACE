const LIVE_CHANGELOG_URL = './changelog.html'
const SEMVER_PATTERN = /\b(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\b/

export const parseChangelogSections = html => {
	if (!html || typeof html !== 'string') return ''
	const doc = new DOMParser().parseFromString(html, 'text/html')
	const sections = Array.from(doc.querySelectorAll('section')).filter(section => section.querySelector('h4'))
	if (sections.length) return sections.map(section => section.outerHTML).join('')
	const main = doc.querySelector('#changes')
	return main ? main.innerHTML : ''
}

export const extractLatestVersion = html => {
	if (!html || typeof html !== 'string') return null
	const doc = new DOMParser().parseFromString(html, 'text/html')
	const firstSection = doc.querySelector('section[data-version]')
	const dataVersion = firstSection?.getAttribute('data-version')?.trim()
	if (dataVersion && SEMVER_PATTERN.test(dataVersion)) return dataVersion
	const heading = doc.querySelector('section h4, h4')?.textContent || ''
	const match = heading.match(SEMVER_PATTERN)
	return match ? match[0] : null
}

const fetchSectionsFrom = async (url, fetchImpl, options = {}) => {
	const response = await fetchImpl(url, options)
	if (!response.ok) return ''
	return parseChangelogSections(await response.text())
}

export const fetchChangelogText = async ({
	liveUrl = LIVE_CHANGELOG_URL,
	fallbackUrl,
	fetchImpl = fetch,
} = {}) => {
	// Fetch the live unhashed changelog first so an older installed client
	// displays the newly deployed release notes instead of its own bundled copy.
	try {
		const live = await fetchSectionsFrom(liveUrl, fetchImpl, { cache: 'no-cache' })
		if (live) return live
	} catch {
		// Offline or unavailable: fall back to the bundled changelog below.
	}
	return fallbackUrl ? fetchSectionsFrom(fallbackUrl, fetchImpl) : ''
}
