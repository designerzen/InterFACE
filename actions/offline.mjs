import { createHash } from 'node:crypto'
import { copyFile, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, relative, resolve, sep } from 'node:path'
import { injectManifest } from 'workbox-build'
import { LOCALES } from '../source/locales/locale.js'
import './audiobus-typescript.mjs'
import { getHTMLResourceReferences } from './offline-html.mjs'
import { getRevision, injectValues, isOnDemand } from './offline-policy.mjs'

const { REVERB_SPACES } = await import('../source/audio/effects/reverb-spaces.js')

const projectRoot = resolve(import.meta.dirname, '..')
const outputRoot = resolve(projectRoot, 'releases', 'web')
const bundledWorker = resolve(outputRoot, 'service-worker.bundle.js')
const publishedWorker = resolve(outputRoot, 'service-worker.js')
const defaultInstrumentRoot = resolve(
	outputRoot,
	'assets',
	'audio',
	'OpenGM24',
	'acoustic_grand_piano-mp3',
)
const audioManifestPath = resolve(outputRoot, 'offline-audio.json')

const toOutputUrl = path => relative(outputRoot, path).split(sep).join('/')

const listFiles = async directory => {
	const files = []
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const path = resolve(directory, entry.name)
		if (entry.isDirectory()) files.push(...await listFiles(path))
		else if (entry.isFile()) files.push(path)
	}
	return files
}

const assertInsideOutput = path => {
	if (path !== outputRoot && !path.startsWith(`${outputRoot}${sep}`)) {
		throw new Error(`Refusing to operate outside ${outputRoot}: ${path}`)
	}
}

for (const path of [bundledWorker, publishedWorker, defaultInstrumentRoot, audioManifestPath]) {
	assertInsideOutput(path)
}

const audioFiles = []
for (const entry of await readdir(defaultInstrumentRoot, { withFileTypes: true })) {
	if (!entry.isFile() || !/\.(?:mp3|ogg|wav)$/i.test(entry.name)) continue

	const absolutePath = resolve(defaultInstrumentRoot, entry.name)
	const fileStats = await stat(absolutePath)
	audioFiles.push({
		url: toOutputUrl(absolutePath),
		bytes: fileStats.size,
	})
}

audioFiles.sort((a, b) => a.url.localeCompare(b.url))

if (audioFiles.length === 0) {
	throw new Error(`No default instrument audio found in ${defaultInstrumentRoot}`)
}

await writeFile(
	audioManifestPath,
	`${JSON.stringify({
		id: 'OpenGM24/acoustic_grand_piano-mp3',
		files: audioFiles,
		totalBytes: audioFiles.reduce((total, file) => total + file.bytes, 0),
	}, null, 2)}\n`,
	'utf8',
)

// Publish an unhashed changelog at /changelog.html so older installed clients
// can fetch the new release's notes when an update is waiting.
await copyFile(
	resolve(projectRoot, 'source', 'changelog.html'),
	resolve(outputRoot, 'changelog.html'),
)

// Parcel puts lazy bundle URLs in the entry page's import map and in generated
// JS strings. Walk those references so linked demo/test pages are not installed.
const allOutputFiles = await listFiles(outputRoot)
const outputByUrl = new Map(allOutputFiles.map(path => [toOutputUrl(path), path]))
const installUrls = new Set(['index.html', 'app.html', 'room/index.html', 'manifest.webmanifest', 'offline-audio.json'])
const pendingUrls = [...installUrls]
// Locale pages use a root base; their assets already belong to the shared graph.
// Guide URLs are constructed at runtime, so enumerate them explicitly.
for (const locale of LOCALES) {
	installUrls.add(`${locale.path.slice(1)}index.html`)
	installUrls.add(`${locale.path.slice(1)}manifest.webmanifest`)
	pendingUrls.push(`${locale.path.slice(1)}index.html`, `${locale.path.slice(1)}manifest.webmanifest`)
	for (const url of outputByUrl.keys()) {
		if (url.startsWith(`locales/${locale.code}/`) && url.endsWith('.json')) installUrls.add(url)
	}
}
const runtimeDirectoryPrefixes = [
	'magenta/',
	'@mediapipe/tasks-vision/wasm/',
	'@litertjs/',
	'zxing/',
]

// These loaders construct the selected WASM filename at runtime, so Parcel
// cannot expose the files as normal graph edges.
for (const url of outputByUrl.keys()) {
	if (!runtimeDirectoryPrefixes.some(prefix => url.startsWith(prefix))) continue
	// Magenta checkpoints include JSON manifests and extensionless weight shards.
	if (!url.startsWith('magenta/checkpoints/') && !/\.(?:js|wasm)$/i.test(url)) continue
	installUrls.add(url)
	pendingUrls.push(url)
}
// Reverb menus build these playlist URLs at runtime, and the curated spaces
// cover every default and instrument preset, so install those impulses too.
// The rest of the impulse library is cached on use.
const engineDefaultImpulses = (await readFile(resolve(projectRoot, 'source', 'settings', 'options.js'), 'utf8'))
	.matchAll(/["'`]\.\/(assets\/audio\/acoustics\/[^"'`]+\.wav)["'`]/g)
const reverbUrls = [
	...REVERB_SPACES.filter(space => space.url).map(space => space.url.replace(/^\.\//, '')),
	...[...engineDefaultImpulses].map(match => match[1]),
]
for (const url of reverbUrls) {
	if (!outputByUrl.has(url)) throw new Error(`Reverb impulse missing from the build: ${url}`)
	installUrls.add(url)
}
for (const url of outputByUrl.keys()) {
	if (/^assets\/audio\/acoustics\/[^/]+\/sampled\.instrument\.json$/.test(url)) installUrls.add(url)
}
const textExtensions = /\.(?:html|js|css|json|webmanifest)$/i
const installableExtensions = /\.(?:js|css|json|webmanifest|wasm|task|ttf|woff2?|png|jpe?g|webp|svg|ico|glb|fbx|obj|zip)$/i

const addReference = (fromUrl, value) => {
	if (!value || /^(?:[a-z]+:|#|\/\/)/i.test(value)) return
	let decodedValue
	try {
		decodedValue = decodeURIComponent(value.split(/[?#]/, 1)[0])
	} catch {
		return
	}
	if (!installableExtensions.test(decodedValue)) return
	// Optional trackers are cached by the service worker after first use.
	if (/(?:hand_landmarker|pose_landmarker_lite)(?:\.[\w-]+)?\.task$/i.test(decodedValue)) return

	const candidate = toOutputUrl(decodedValue.startsWith('/')
		? resolve(outputRoot, decodedValue.slice(1))
		: resolve(outputRoot, dirname(fromUrl), decodedValue))
	if (!outputByUrl.has(candidate) || installUrls.has(candidate)) return
	installUrls.add(candidate)
	pendingUrls.push(candidate)
}

while (pendingUrls.length) {
	const url = pendingUrls.shift()
	if (!textExtensions.test(url)) continue
	const contents = await readFile(outputByUrl.get(url), 'utf8')
	if (url.endsWith('.html')) {
		for (const resource of getHTMLResourceReferences(contents, url)) addReference(url, resource)
	}
	for (const match of contents.matchAll(/["'`]([^"'`\r\n]+)["'`]/g)) {
		addReference(url, match[1])
	}
	for (const match of contents.matchAll(/url\(\s*["']?([^"')\s]+)["']?\s*\)/g)) {
		addReference(url, match[1])
	}
}

const additionalManifestEntries = []
const onDemandEntries = []
let installSize = 0
let onDemandSize = 0
for (const url of [...installUrls].sort()) {
	const contents = await readFile(outputByUrl.get(url))
	const entry = { url, revision: getRevision(contents) }
	if (isOnDemand(url, contents.byteLength)) {
		onDemandSize += contents.byteLength
		onDemandEntries.push(entry)
	} else {
		installSize += contents.byteLength
		additionalManifestEntries.push(entry)
	}
}

// One name for every sound, so the audio caches are only replaced when one changes.
const audioHash = createHash('sha256')
for (const url of [...outputByUrl.keys()].filter(url => url.startsWith('assets/audio/')).sort()) {
	audioHash.update(url).update(await readFile(outputByUrl.get(url)))
}

const { count, size, warnings } = await injectManifest({
	swSrc: bundledWorker,
	swDest: publishedWorker,
	globDirectory: outputRoot,
	globPatterns: [],
	globIgnores: [
		'service-worker*.js',
		'**/*.map',
	],
	additionalManifestEntries,
	maximumFileSizeToCacheInBytes: 32 * 1024 * 1024,
})

await writeFile(publishedWorker, injectValues(await readFile(publishedWorker, 'utf8'), {
	'self.__ON_DEMAND_MANIFEST__': onDemandEntries,
	'self.__AUDIO_REVISION__': audioHash.digest('hex').slice(0, 16),
}), 'utf8')

await rm(bundledWorker)

for (const warning of warnings) console.warn(warning)
console.log(
	`Offline bundle ready: ${count} application files (${size || installSize} bytes), ${onDemandEntries.length} on demand (${onDemandSize} bytes) and ${audioFiles.length} default audio files.`,
)
