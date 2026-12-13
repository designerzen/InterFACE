const { Transformer } = require('@parcel/plugin')
const { build } = require('esbuild')
const { resolve } = require('node:path')

// Both vision runtimes use importScripts for their WASM loader. They need a
// self-contained classic worker, including dependencies shared with the page.
module.exports = new Transformer({
	async transform({asset, options}) {
		const result = await build({
			entryPoints:[asset.filePath], absWorkingDir:options.projectRoot,
			bundle:true, format:'iife', platform:'browser', target:'es2022',
			write:false, metafile:true, minify:asset.env.shouldOptimize,
		})
		for (const file of Object.keys(result.metafile.inputs)) {
			asset.invalidateOnFileChange(resolve(options.projectRoot, file))
		}
		asset.setCode(result.outputFiles[0].text)
		return [asset]
	}
})
