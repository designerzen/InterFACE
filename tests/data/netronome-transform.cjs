const babel = require('@babel/core')

// Jest runs CommonJS, where import.meta is a syntax error. netronome only uses
// it to locate worker files, which these tests never load.
const replaceImportMeta = () => ({
	visitor: { MetaProperty: path => path.replaceWithSourceString('({ url:"file:///netronome/index.js" })') },
})

module.exports = {
	process: (source, filename) => babel.transformSync(source, {
		filename,
		babelrc: false,
		configFile: false,
		sourceMaps: 'inline',
		presets: [['@babel/preset-env', { targets: { node: 'current' }, modules: 'commonjs' }]],
		plugins: [replaceImportMeta],
	}),
}
