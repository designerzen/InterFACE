const path = require('node:path')
const packageMetadata = require('./package.json')

const iconBase = path.resolve(__dirname, 'static/icons')
const previousWindowsReleases = process.env.PHOTOSYNTH_WINDOWS_UPDATE_URL

module.exports = {
	outDir: path.resolve(__dirname, 'releases'),
	packagerConfig: {
		name: 'PhotoSYNTH',
		executableName: 'PhotoSYNTH',
		appBundleId: 'com.designerzen.photosynth',
		appCategoryType: 'public.app-category.music',
		extendInfo: {
			NSCameraUsageDescription: 'PhotoSYNTH uses your camera to turn movement into music.',
			NSMicrophoneUsageDescription: 'PhotoSYNTH uses your microphone for audio input and recording.',
		},
		appCopyright: `Copyright ${new Date().getFullYear()} designerzen`,
		appVersion: packageMetadata.version,
		buildVersion: packageMetadata.version,
		asar: true,
		extraResource: [path.join(iconBase, 'png/512x512.png')],
		icon: process.platform === 'win32'
			? path.join(iconBase, 'win/icon.ico')
			: process.platform === 'darwin'
				? path.join(iconBase, 'mac/icon.icns')
				: path.join(iconBase, 'png/512x512.png'),
		ignore: pathName => {
			if (!pathName) return false
			return !/^\/(dist-electron(?:\/|$)|package\.json$|LICENSE(?:S)?\.md$)/.test(pathName)
		},
	},
	rebuildConfig: {
		force: true,
	},
	plugins: [
		{
			name: '@electron-forge/plugin-auto-unpack-natives',
			config: {},
		},
	],
	makers: [
		{
			name: '@electron-forge/maker-squirrel',
			config: {
				name: 'photosynth',
				setupExe: `PhotoSYNTH-${packageMetadata.version}-Windows-Setup.exe`,
				setupIcon: path.join(iconBase, 'win/icon.ico'),
				// Looping PhotoSYNTH (camera + note) logo shown while Squirrel installs.
				loadingGif: path.resolve(__dirname, 'source/assets/splash/photosynth-preloader.gif'),
				iconUrl: 'https://raw.githubusercontent.com/designerzen/InterFACE/main/static/icons/win/icon.ico',
				...(previousWindowsReleases ? { remoteReleases: previousWindowsReleases } : {}),
			},
		},
		{
			name: '@electron-forge/maker-zip',
			platforms: ['darwin'],
		},
		{
			name: '@electron-forge/maker-deb',
			config: {
				options: {
					name: 'photosynth',
					productName: 'PhotoSYNTH',
					genericName: 'Accessible musical instrument',
					icon: path.join(iconBase, 'png/512x512.png'),
					categories: ['Audio', 'Music'],
				},
			},
		},
	],
	publishers: [
		{
			name: '@electron-forge/publisher-github',
			config: {
				repository: { owner: 'designerzen', name: 'InterFACE' },
				draft: true,
				prerelease: false,
				generateReleaseNotes: true,
			},
		},
	],
}
