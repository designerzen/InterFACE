import { createHash } from 'node:crypto'

// Files at least this big are only installed when the app cannot start without them.
export const ON_DEMAND_BYTES = 1024 * 1024

// Both face engines, so tracking still starts offline with the default settings.
const ESSENTIAL = [
	/^face_landmarker\.[^/]*task$/,
	/^@mediapipe\/tasks-vision\/wasm\/vision_wasm_internal\.wasm$/,
	/^@litertjs\/litert_wasm_internal\.wasm$/,
	// The reverb menu promises these without a connection
	/^assets\/audio\/acoustics\//,
	// Generated documents and entry bundles are never optional
	/\.(?:html|css|webmanifest)$/i,
	/^(?:app|index|source|service-worker)\.[^/]*js$/,
]

/** Should this file wait until something asks for it, rather than install up front? */
export const isOnDemand = (url, bytes) => bytes >= ON_DEMAND_BYTES && !ESSENTIAL.some(pattern => pattern.test(url))

export const getRevision = contents => createHash('sha256').update(contents).digest('hex').slice(0, 16)

/** Fill the placeholders that workbox knows nothing about. */
export const injectValues = (source, values) => {
	let output = source
	for (const [name, value] of Object.entries(values)) {
		const parts = output.split(name)
		if (parts.length !== 2) throw new Error(`Expected one ${name} in the service worker, found ${parts.length - 1}`)
		output = parts.join(JSON.stringify(value))
	}
	return output
}
