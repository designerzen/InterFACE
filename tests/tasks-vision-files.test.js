jest.mock('@mediapipe/tasks-vision', () => ({
	FilesetResolver:{
		forVisionTasks:jest.fn(async (basePath, useModule) => ({
			wasmLoaderPath:`${basePath}/vision_wasm${useModule ? '_module' : ''}_internal.js`,
			wasmBinaryPath:`${basePath}/vision_wasm${useModule ? '_module' : ''}_internal.wasm`
		}))
	}
}))

import tasksVisionPackage from '../node_modules/@mediapipe/tasks-vision/package.json'
import { TASKS_VISION_VERSION, resolveVisionTasksFileset, withFilesetVersion } from '../source/models/tasks-vision-files.js'
import { readFileSync } from 'fs'
import sdkPackageInfo from '../packages/photosynth/package.json'

test('tags the MediaPipe loader and binary with the installed version', async () => {
	expect(TASKS_VISION_VERSION).toBe(tasksVisionPackage.version)
	const fileset = await resolveVisionTasksFileset('./@mediapipe/tasks-vision/wasm')
	expect(fileset).toEqual({
		wasmLoaderPath:`./@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?v=${TASKS_VISION_VERSION}`,
		wasmBinaryPath:`./@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?v=${TASKS_VISION_VERSION}`
	})
})

test('keeps existing queries and leaves missing asset paths alone', () => {
	expect(withFilesetVersion({ wasmLoaderPath:'a.js?x=1', wasmBinaryPath:'a.wasm' }, '9.9.9')).toEqual({
		wasmLoaderPath:'a.js?x=1&v=9.9.9',
		wasmBinaryPath:'a.wasm?v=9.9.9'
	})
	const fileset = { wasmLoaderPath:'a.js', wasmBinaryPath:'a.wasm' }
	expect(withFilesetVersion(fileset, '')).toBe(fileset)
})

test('the photosynth package depends on and loads the same MediaPipe version', () => {
	expect(sdkPackageInfo.dependencies['@mediapipe/tasks-vision'].startsWith(`^${TASKS_VISION_VERSION.split('.')[0]}.`)).toBe(true)
	const tracking = readFileSync(new URL('../packages/photosynth/src/tracking.js', `file://${__filename}`), 'utf8')
	expect(tracking).toContain(`@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`)
})
