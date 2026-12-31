const esbuild = require('esbuild')
const { pathToFileURL } = require('node:url')

// Jest runs CommonJS, while audiobus and audiobus-output-percussion ship ESM TypeScript.
// Transform on the fly with esbuild (already a devDependency) and rewrite import.meta.url.
module.exports = {
	process(source, filename) {
		const isTS = /\.tsx?$/.test(filename)
		const fileUrl = JSON.stringify(pathToFileURL(filename).href)
		const result = esbuild.transformSync(source, {
			loader: isTS ? 'ts' : 'js',
			format: 'cjs',
			target: 'node22',
			sourcemap: 'inline',
			sourcefile: filename,
			define: {
				'import.meta.url': fileUrl,
			},
		})
		return { code: result.code }
	},
}
