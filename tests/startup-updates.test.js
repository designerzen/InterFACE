const { readFileSync } = require('fs')

const indexSource = readFileSync('source/index.js', 'utf8')
const installationSource = readFileSync('source/pwa/installation.js', 'utf8')

const getFunction = (source, name) => source.match(new RegExp(`(?:export )?const ${name} = ([\\s\\S]*?\\n\\})`))[1]

const makeWaitingCheck = navigator => new Function('navigator', 'MessageChannel', `
	const VERSION = '1.2.3';
	return (${getFunction(installationSource, 'getWaitingUpdate')});
`)(navigator, class {
	constructor() {
		this.port1 = { close: jest.fn() }
		this.port2 = { close: jest.fn(), reply: data => this.port1.onmessage({ data }) }
	}
})

test.each(['1.2.3', '1.2.4'])('checks the waiting release %s against the running page', async version => {
	const worker = { postMessage: jest.fn((message, ports) => {
		if (message.type === 'GET_VERSION') ports[0].reply({ version })
	}) }
	const check = makeWaitingCheck({ serviceWorker: { controller: {} } })
	await expect(check({ waiting: worker })).resolves.toBe(version === '1.2.3' ? null : worker)
	expect(worker.postMessage.mock.calls.some(([message]) => message.type === 'SKIP_WAITING')).toBe(version === '1.2.3')
})

test('keeps older workers upgradeable when they do not answer the version request', async () => {
	jest.useFakeTimers()
	try {
		const worker = { postMessage: jest.fn() }
		const result = makeWaitingCheck({ serviceWorker: { controller: {} } })({ waiting: worker })
		await jest.advanceTimersByTimeAsync(1000)
		await expect(result).resolves.toBe(worker)
	} finally {
		jest.useRealTimers()
	}
})

test('ignores a waiting worker that disappears during the version check', async () => {
	let reply
	const worker = { postMessage: jest.fn((message, ports) => { reply = ports[0].reply }) }
	const registration = { waiting: worker }
	const result = makeWaitingCheck({ serviceWorker: { controller: {} } })(registration)
	registration.waiting = null
	reply({ version: '1.2.4' })
	await expect(result).resolves.toBeNull()
})

test.each(['success', 'timeout'])('upgrade activation: %s', async outcome => {
	jest.useFakeTimers()
	try {
		const serviceWorker = new EventTarget()
		serviceWorker.controller = {}
		const worker = { postMessage: jest.fn() }
		const registration = { waiting: worker }
		const reload = jest.fn()
		const activate = new Function('navigator', 'window', `
			const CONTROLLER_CHANGE_TIMEOUT = 4000;
			let activeRegistration;
			return (${getFunction(installationSource, 'activateWaitingWorker')});
		`)({ serviceWorker }, { location: { reload } })
		const result = activate(registration)
		const assertion = outcome === 'success'
			? expect(result).resolves.toBe(true)
			: expect(result).rejects.toThrow('not taken control')
		serviceWorker.dispatchEvent(new Event('controllerchange'))
		expect(reload).not.toHaveBeenCalled()
		if (outcome === 'success') {
			serviceWorker.controller = worker
			serviceWorker.dispatchEvent(new Event('controllerchange'))
		} else {
			await jest.advanceTimersByTimeAsync(4000)
		}
		await assertion
		expect(reload).toHaveBeenCalledTimes(outcome === 'success' ? 1 : 0)
		expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
	} finally {
		jest.useRealTimers()
	}
})

test('dismissing the automatic prompt lasts for the visit, with explicit reopening available', () => {
	const dialog = { showModal: jest.fn(), open: false }
	const show = new Function('document', 'showChangelog', `
		let installWaitingUpdate = null, upgradePromptShown = false;
		return (${getFunction(indexSource, 'showUpgradeDialog')});
	`)({ getElementById: id => id === 'pwa-updates' ? dialog : null }, () => Promise.resolve(null))
	const update = jest.fn()
	show(update)
	show(update)
	expect(dialog.showModal).toHaveBeenCalledTimes(1)
	show()
	expect(dialog.showModal).toHaveBeenCalledTimes(2)
})

test('a failed upgrade closes the spinner and restores the upgrade controls', async () => {
	const dialogs = { 'pwa-updates': { close: jest.fn() }, 'pwa-installing': { close: jest.fn(), showModal: jest.fn() } }
	const button = document.createElement('button')
	const toast = jest.fn()
	const activate = jest.fn(() => Promise.reject(new Error('Activation timed out')))
	const upgrade = new Function('document', 'activateWaitingWorker', 'setToast', 'console', `
		let installWaitingUpdate = null;
		return (${getFunction(indexSource, 'runUpgrade')});
	`)({ getElementById: id => dialogs[id] }, activate, toast, { warn: jest.fn() })
	await upgrade([button])
	expect(dialogs['pwa-installing'].close).toHaveBeenCalledTimes(1)
	expect(button.disabled).toBe(false)
	expect(button.hasAttribute('aria-busy')).toBe(false)
	expect(toast).toHaveBeenCalledWith(expect.stringContaining('keep playing'))
})

test.each(['pwa', 'pwaPossible'])('starts the app while %s updates are pending', async capability => {
	const pending = new Promise(() => {})
	const checkPWAUpdates = jest.fn(() => pending)
	const start = jest.fn(() => Promise.resolve('ready'))
	const handler = indexSource.match(/const checkPlatformUpdates = (async \(query\) => \{[\s\S]*?\n\})/)[1]
	const bootstrap = new Function('capabilities', 'checkPWAUpdates', 'start', `return (${handler})`)(
		{ [capability]: true }, checkPWAUpdates, start,
	)

	const started = bootstrap()
	expect(start).toHaveBeenCalledTimes(1)
	expect(checkPWAUpdates).toHaveBeenCalledTimes(1)
	await expect(started).resolves.toBe('ready')
})

test.each(['pending', 'failed'])('returns registration when its update check is %s', async state => {
	const error = new Error('Network unavailable')
	const registration = {
		update: jest.fn(() => state === 'pending' ? new Promise(() => {}) : Promise.reject(error)),
	}
	const register = jest.fn(() => Promise.resolve(registration))
	const watchForUpdate = jest.fn()
	const warn = jest.fn()
	const handler = installationSource.match(/const registerServiceWorker = (async \(\) => \{[\s\S]*?\n\})/)[1]
	const registerServiceWorker = new Function('navigator', 'watchForUpdate', 'console', `
		const isSupportingBrowser = true;
		const SERVICE_WORKER_ENABLED = true;
		const SERVICE_WORKER_URL = '/service-worker.js';
		let activeRegistration;
		return (${handler});
	` )({ serviceWorker: { register } }, watchForUpdate, { warn })

	await expect(registerServiceWorker()).resolves.toBe(registration)
	expect(watchForUpdate).toHaveBeenCalledWith(registration)
	expect(registration.update).toHaveBeenCalledTimes(1)
	if (state === 'failed') expect(warn).toHaveBeenCalledWith(expect.any(String), error)
})
