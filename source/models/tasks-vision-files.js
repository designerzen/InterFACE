import { FilesetResolver } from "@mediapipe/tasks-vision"
// A relative path reads the installed release; the package's exports hide it
import tasksVisionPackage from "../../node_modules/@mediapipe/tasks-vision/package.json"

// The small WASM loader script stays in HTTP caches for hours while the large
// .wasm beside it is fetched again, so after a MediaPipe upgrade an old loader
// meets a new binary and instantiation fails with a LinkError. Tagging both
// URLs with the installed version makes every cache treat them as a pair.
export const TASKS_VISION_VERSION = tasksVisionPackage?.version ?? ""

const FILESET_PATHS = ["wasmLoaderPath", "wasmBinaryPath", "assetLoaderPath", "assetBinaryPath"]

export const withFilesetVersion = (fileset, version = TASKS_VISION_VERSION) => {
	if (!version) return fileset
	const tag = `v=${encodeURIComponent(version)}`
	const versioned = { ...fileset }
	for (const key of FILESET_PATHS)
	{
		const path = versioned[key]
		if (typeof path === "string" && path) versioned[key] = `${path}${path.includes("?") ? "&" : "?"}${tag}`
	}
	return versioned
}

export const resolveVisionTasksFileset = async (basePath, useModule) =>
	withFilesetVersion(await FilesetResolver.forVisionTasks(basePath, useModule))
