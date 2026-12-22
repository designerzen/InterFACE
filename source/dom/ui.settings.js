import { SETTINGS_TABS } from '../settings/settings-screen.js'
import { registerAppHotkey } from '../hardware/keyboard/app-hotkeys.js'
import { describeControl } from './gadget-descriptions.js'
import { setAttribute, setHidden, setText } from './dom-write.js'

/**
 * Full-screen Settings dialog.
 *
 * The dialog owns no state. Mirrored rows forward each change to the original
 * control in the Options panel, which applies and saves it, then read the
 * result back. Hosted sections move an existing fieldset into the dialog
 * while it is open and put it back when it closes, so its own script keeps
 * running unchanged. Hosted fieldsets receive a `settings-panel-shown` event
 * whenever their tab becomes visible.
 */

const STORAGE_KEY = 'photosynth-settings-tab'
const SYNC_INTERVAL = 250
export const SETTINGS_PANEL_SHOWN = 'settings-panel-shown'

const normalise = text => String(text ?? '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const collapse = text => String(text ?? '').replace(/\s+/g, ' ').trim()

const kindOf = control => {
	if (!control) return null
	if (control.tagName === 'SELECT') return control.multiple ? null : 'select'
	if (control.tagName === 'BUTTON') return 'action'
	if (control.type === 'checkbox') return 'toggle'
	if (control.type === 'range') return 'range'
	return null
}

const readValue = (kind, control) => kind === 'toggle' ? control.checked : control.value

const optionText = option => collapse(option?.textContent)

const readStorage = () => { try { return globalThis.localStorage?.getItem(STORAGE_KEY) } catch { return null } }
const writeStorage = value => { try { globalThis.localStorage?.setItem(STORAGE_KEY, value) } catch {} }

export const setupSettingsScreen = ({ document = globalThis.document, tabs = SETTINGS_TABS } = {}) => {
	const dialog = document.getElementById('settings-dialog')
	if (!dialog || dialog.settingsScreen) return dialog?.settingsScreen ?? null
	const window = document.defaultView
	const tabList = dialog.querySelector('.settings-tabs')
	const panelsRoot = dialog.querySelector('.settings-panels')
	const search = dialog.querySelector('#settings-search')
	const empty = dialog.querySelector('.settings-empty')
	const status = dialog.querySelector('#settings-status')
	const searchSummary = dialog.querySelector('#settings-search-summary')
	const changesText = dialog.querySelector('#settings-changes')
	const undoAll = dialog.querySelector('[data-settings-undo-all]')
	const wide = window.matchMedia?.('(min-width: 52rem)')

	const rows = []
	const hosts = []
	const tabViews = []
	let currentTab = null
	let timer = null
	let statusTimer = null

	const describe = (item, control, kind) => {
		if (item.description) return item.description
		const text = describeControl(item.control, control)
		if (text) return text
		return collapse(control.getAttribute('aria-label'))
	}

	const valueText = (row) => {
		const { kind, control, item } = row
		if (kind === 'toggle') return control.checked ? 'On' : 'Off'
		if (kind === 'select') return optionText(control.options[control.selectedIndex]) || 'None'
		if (kind === 'range') {
			const output = control.id ? document.querySelector(`output[for~="${control.id}"]`) : null
			const shown = collapse(output?.value || output?.textContent)
			if (shown) return shown
			return item.format ? item.format(control.value) : control.value
		}
		return ''
	}

	const say = message => {
		if (!status) return
		status.textContent = message
		status.classList.remove('settings-status-flash')
		void status.offsetWidth
		status.classList.add('settings-status-flash')
		window.clearTimeout(statusTimer)
		statusTimer = window.setTimeout(() => status.classList.remove('settings-status-flash'), 1200)
	}

	// Copy the source options, keeping icons, thumbnails and groups, whenever they change.
	const syncOptions = row => {
		const signature = [...row.control.options].map(option => `${option.value}\u0000${optionText(option)}`).join('\u0001')
		if (signature === row.signature) return
		row.signature = signature
		const fragment = document.createDocumentFragment()
		const hasRich = Boolean(row.control.querySelector('.option-thumbnail, .option-icon, .option-swatch'))
		if (hasRich && !row.proxy.hasAttribute('data-native-select')) {
			const trigger = document.createElement('button')
			trigger.type = 'button'
			trigger.append(document.createElement('selectedcontent'))
			fragment.append(trigger)
		}
		for (const child of row.control.children) {
			if (child.matches('option, optgroup, hr')) fragment.append(child.cloneNode(true))
		}
		for (const option of fragment.querySelectorAll('option')) option.removeAttribute('selected')
		row.proxy.replaceChildren(fragment)
	}

	const applyToSource = (row, value, { commit = true } = {}) => {
		const { kind, control } = row
		if (kind === 'toggle') {
			if (control.checked !== value) control.click()
			return
		}
		if (control.value !== value) control.value = value
		control.dispatchEvent(new Event('input', { bubbles: true }))
		if (commit) control.dispatchEvent(new Event('change', { bubbles: true }))
	}

	const createRow = (item, section, tab) => {
		const control = document.getElementById(item.control)
		const kind = kindOf(control)
		if (!kind) return null
		const id = `setting-${item.control}`
		const row = document.createElement('div')
		row.className = `settings-row settings-row-${kind}`
		row.dataset.setting = item.control

		const text = document.createElement('div')
		text.className = 'settings-row-text'
		const help = document.createElement('p')
		help.className = 'settings-row-help'
		help.id = `${id}-help`
		const note = document.createElement('p')
		note.className = 'settings-row-note'
		note.id = `${id}-note`
		note.hidden = true

		const side = document.createElement('div')
		side.className = 'settings-row-control'
		let proxy
		let label
		if (kind === 'action') {
			label = document.createElement('span')
			label.className = 'settings-row-label'
			label.id = `${id}-label`
			label.textContent = item.label
			proxy = document.createElement('button')
			proxy.type = 'button'
			proxy.className = 'settings-action'
			proxy.id = id
			proxy.textContent = item.actionLabel ?? (control.getAttribute('aria-haspopup') === 'dialog' ? 'Open' : 'Run')
			proxy.setAttribute('aria-labelledby', `${id}-label ${id}`)
		} else {
			label = document.createElement('label')
			label.className = 'settings-row-label'
			label.htmlFor = id
			label.textContent = item.label
			if (kind === 'toggle') {
				proxy = document.createElement('input')
				proxy.type = 'checkbox'
				proxy.setAttribute('role', 'switch')
			} else if (kind === 'select') {
				proxy = document.createElement('select')
			} else {
				proxy = document.createElement('input')
				proxy.type = 'range'
			}
			proxy.id = id
			proxy.className = `settings-${kind}`
		}
		proxy.setAttribute('aria-describedby', `${help.id} ${note.id}`)
		text.append(label, help, note)

		const value = document.createElement('output')
		value.className = 'settings-row-value'
		value.htmlFor = id
		if (kind === 'action' || kind === 'select') value.hidden = true

		const badge = document.createElement('span')
		badge.className = 'settings-row-changed'
		badge.textContent = 'Changed'
		badge.hidden = true
		const undo = document.createElement('button')
		undo.type = 'button'
		undo.className = 'settings-row-undo'
		undo.textContent = 'Undo'
		undo.setAttribute('aria-label', `Undo change to ${item.label}`)
		undo.hidden = true

		side.append(proxy, value, badge, undo)
		row.append(text, side)

		const entry = { item, section, tab, control, kind, proxy, row, help, note, value, badge, undo, signature: null, initial: undefined, available: true, search: '' }
		entry.search = normalise([item.label, item.description, describe(item, control, kind), ...(item.keywords ?? []), section.title, tab.label].join(' '))

		if (kind === 'toggle') {
			proxy.addEventListener('change', () => {
				applyToSource(entry, proxy.checked)
				syncAll()
				say(`${item.label}: ${valueText(entry)}`)
			})
		} else if (kind === 'select') {
			proxy.addEventListener('change', () => {
				applyToSource(entry, proxy.value)
				syncAll()
				say(`${item.label}: ${valueText(entry)}`)
			})
		} else if (kind === 'range') {
			proxy.addEventListener('input', () => {
				applyToSource(entry, proxy.value, { commit: false })
				syncAll()
			})
			proxy.addEventListener('change', () => {
				applyToSource(entry, proxy.value)
				syncAll()
				say(`${item.label}: ${valueText(entry)}`)
			})
		} else {
			proxy.addEventListener('click', () => runAction(entry))
		}
		undo.addEventListener('click', () => {
			applyToSource(entry, entry.initial)
			syncAll()
			say(`${item.label} restored to ${valueText(entry)}`)
			proxy.focus()
		})
		return entry
	}

	const runAction = entry => {
		const { item, control, proxy } = entry
		if (item.confirm && !window.confirm(item.confirm)) return
		const before = new Set(document.querySelectorAll('dialog[open]'))
		control.click()
		// Another dialog (keyboard guide, accessibility) opened on top: return here after it.
		const opened = [...document.querySelectorAll('dialog[open]')].find(other => !before.has(other) && other !== dialog)
		if (opened) opened.addEventListener('close', () => window.setTimeout(() => proxy.focus(), 0), { once: true })
		else say(`${item.label} done`)
		syncAll()
	}

	const availability = entry => {
		const { item, control } = entry
		const container = item.container ? document.getElementById(item.container) : (control.closest('label') ?? control)
		if (!container) return { state: 'hidden' }
		if (!item.showHidden && container.closest('[hidden]')) return { state: 'hidden', text: item.unavailableText }
		if (container.closest('[data-advanced-mode-only]') && document.documentElement.classList.contains('beginner')) return { state: 'expert' }
		const required = item.requires ? document.getElementById(item.requires.control) : null
		const satisfied = required && (item.requires.when ? item.requires.when(required) : required.checked)
		if (required && !satisfied) return { state: 'blocked', text: item.requires.text }
		if (control?.disabled) return { state: 'blocked', text: 'Not available right now.' }
		if (entry.kind === 'select' && control.options.length === 0) return { state: 'blocked', text: item.emptyText ?? 'Nothing to choose from yet. The choices appear once PhotoSYNTH has finished starting.' }
		return { state: 'ready' }
	}

	const syncRow = (entry, { keepProxy = false } = {}) => {
		const { kind, control, proxy, help, note, value, badge, undo, row } = entry
		const { state, text } = availability(entry)
		entry.available = state !== 'hidden' && state !== 'expert'
		if (row.dataset.state !== state) row.dataset.state = state
		if (kind === 'select') syncOptions(entry)
		if (kind === 'range') {
			for (const attribute of ['min', 'max', 'step']) {
				const source = control.getAttribute(attribute)
				if (source !== null && proxy.getAttribute(attribute) !== source) proxy.setAttribute(attribute, source)
			}
		}
		// Leave a slider alone while it is being dragged.
		if (kind !== 'range' || !keepProxy || document.activeElement !== proxy) {
			if (kind === 'toggle' && proxy.checked !== control.checked) proxy.checked = control.checked
			if ((kind === 'select' || kind === 'range') && proxy.value !== control.value) proxy.value = control.value
		}
		const blocked = state === 'blocked'
		if (proxy.disabled !== blocked) proxy.disabled = blocked
		setHidden(note, !blocked || !text)
		if (!note.hidden) setText(note, text)
		const description = describe(entry.item, control, kind)
		setText(help, description)
		const shown = valueText(entry)
		if (!value.hidden) setText(value, shown)
		if (kind === 'range') setAttribute(proxy, 'aria-valuetext', shown)
		const changed = kind !== 'action' && entry.initial !== undefined && readValue(kind, control) !== entry.initial
		setHidden(badge, !changed)
		setHidden(undo, !changed)
		row.classList.toggle('is-changed', changed)
	}

	// Hosted sections ---------------------------------------------------------

	const createHost = (section, tab) => {
		const slot = document.createElement('div')
		slot.className = 'settings-host'
		const note = document.createElement('p')
		note.className = 'settings-row-note settings-host-note'
		note.hidden = true
		const host = { section, tab, slot, note, element: null, placeholder: null, folder: null, folderClass: null, available: true, search: '' }
		host.search = normalise([section.title, section.intro, ...(section.keywords ?? []), tab.label].join(' '))
		return host
	}

	const hostAvailability = host => {
		const container = host.section.container ? document.getElementById(host.section.container) : null
		const element = host.element ?? document.getElementById(host.section.host)
		if (!element) return { state: 'hidden' }
		if (container?.closest('[hidden]')) return { state: host.section.unavailableText ? 'blocked' : 'hidden', text: host.section.unavailableText }
		if (container?.closest('[data-advanced-mode-only]') && document.documentElement.classList.contains('beginner')) return { state: 'expert' }
		return { state: 'ready' }
	}

	const attachHost = host => {
		const element = document.getElementById(host.section.host)
		if (!element || dialog.contains(element)) return
		host.placeholder = document.createComment(`settings: ${host.section.host}`)
		element.before(host.placeholder)
		host.folder = host.placeholder.parentNode?.closest?.('.folder-menu') ?? null
		host.folderClass = host.folder?.className ?? null
		host.element = element
		host.slot.append(element)
		const extra = normalise(element.textContent).slice(0, 4000)
		host.search = normalise([host.section.title, host.section.intro, ...(host.section.keywords ?? []), host.tab.label, extra].join(' '))
	}

	const detachHost = host => {
		if (!host.element || !host.placeholder) return
		host.placeholder.replaceWith(host.element)
		// Panels open their drawer when touched; leave the Options drawer as it was.
		if (host.folder && host.folderClass !== null) host.folder.className = host.folderClass
		host.element = null
		host.placeholder = null
		host.folder = null
	}

	const syncHost = host => {
		const { state, text } = hostAvailability(host)
		host.available = state === 'ready' || state === 'blocked'
		setHidden(host.slot, state !== 'ready')
		setHidden(host.note, state !== 'blocked')
		if (state === 'blocked') setText(host.note, text)
		host.state = state
	}

	const announceShown = tabId => {
		for (const host of hosts) {
			if (host.tab.id === tabId && host.element && host.state === 'ready') {
				host.element.dispatchEvent(new window.CustomEvent(SETTINGS_PANEL_SHOWN, { bubbles: false }))
			}
		}
	}

	// Build -------------------------------------------------------------------

	for (const tab of tabs) {
		const tabButton = document.createElement('button')
		tabButton.type = 'button'
		tabButton.className = 'settings-tab'
		tabButton.id = `settings-tab-${tab.id}`
		tabButton.setAttribute('role', 'tab')
		tabButton.setAttribute('aria-controls', `settings-panel-${tab.id}`)
		tabButton.setAttribute('aria-selected', 'false')
		tabButton.tabIndex = -1
		tabButton.innerHTML = `<span class="settings-tab-icon">${tab.icon ?? ''}</span><span class="settings-tab-text"><span class="settings-tab-label"></span><span class="settings-tab-summary"></span></span><span class="settings-tab-count" hidden></span>`
		tabButton.querySelector('.settings-tab-label').textContent = tab.label
		tabButton.querySelector('.settings-tab-summary').textContent = tab.summary ?? ''
		tabList.append(tabButton)

		const panel = document.createElement('section')
		panel.className = 'settings-panel'
		panel.id = `settings-panel-${tab.id}`
		panel.setAttribute('role', 'tabpanel')
		panel.setAttribute('aria-labelledby', `${tabButton.id}`)
		panel.tabIndex = -1
		panel.hidden = true
		const heading = document.createElement('h3')
		heading.className = 'settings-panel-title'
		heading.textContent = tab.label
		const summary = document.createElement('p')
		summary.className = 'settings-panel-summary'
		summary.textContent = tab.summary ?? ''
		const expertNote = document.createElement('p')
		expertNote.className = 'settings-expert-note'
		expertNote.hidden = true
		expertNote.innerHTML = '<span></span> <button type="button" data-settings-expert>Turn on Expert mode</button>'
		expertNote.querySelector('button').addEventListener('click', () => {
			const expert = document.getElementById('button-toggle-advanced')
			if (expert && !expert.checked) expert.click()
			syncAll()
			say('Expert mode: On')
		})
		panel.append(heading, summary, expertNote)

		const view = { tab, tabButton, panel, expertNote, sections: [] }
		for (const section of tab.sections) {
			const element = document.createElement('section')
			element.className = 'settings-section'
			element.id = `settings-section-${section.id}`
			element.setAttribute('aria-labelledby', `${element.id}-title`)
			const title = document.createElement('h4')
			title.className = 'settings-section-title'
			title.id = `${element.id}-title`
			title.textContent = section.title
			element.append(title)
			if (section.intro) {
				const intro = document.createElement('p')
				intro.className = 'settings-section-intro'
				intro.textContent = section.intro
				element.append(intro)
			}
			const sectionView = { section, element, rows: [], host: null }
			if (section.host) {
				const host = createHost(section, tab)
				element.append(host.note, host.slot)
				hosts.push(host)
				sectionView.host = host
			} else {
				const list = document.createElement('div')
				list.className = 'settings-rows'
				for (const item of section.items ?? []) {
					const entry = createRow(item, section, tab)
					if (!entry) continue
					list.append(entry.row)
					rows.push(entry)
					sectionView.rows.push(entry)
				}
				element.append(list)
			}
			panel.append(element)
			view.sections.push(sectionView)
		}
		panelsRoot.append(panel)
		tabViews.push(view)

		tabButton.addEventListener('click', () => selectTab(tab.id))
	}

	tabList.addEventListener('keydown', event => {
		const index = tabViews.findIndex(view => view.tabButton === event.target)
		if (index === -1) return
		const forward = ['ArrowDown', 'ArrowRight'].includes(event.key)
		const back = ['ArrowUp', 'ArrowLeft'].includes(event.key)
		const next = forward ? (index + 1) % tabViews.length
			: back ? (index + tabViews.length - 1) % tabViews.length
			: event.key === 'Home' ? 0 : event.key === 'End' ? tabViews.length - 1 : null
		if (next === null) return
		event.preventDefault()
		event.stopPropagation()
		selectTab(tabViews[next].tab.id, { focusTab: true })
	})

	const syncOrientation = () => tabList.setAttribute('aria-orientation', wide?.matches === false ? 'horizontal' : 'vertical')
	syncOrientation()
	wide?.addEventListener?.('change', syncOrientation)

	// Views -------------------------------------------------------------------

	const query = () => normalise(search?.value)

	const render = () => {
		const words = query().split(' ').filter(Boolean)
		const searching = words.length > 0
		dialog.classList.toggle('is-searching', searching)
		const beginner = document.documentElement.classList.contains('beginner')
		let total = 0
		for (const view of tabViews) {
			let matches = 0
			let expertHidden = 0
			for (const sectionView of view.sections) {
				let visible = 0
				if (sectionView.host) {
					const host = sectionView.host
					if (host.state === 'expert') expertHidden++
					const match = !searching || words.every(word => host.search.includes(word))
					const show = host.available && match
					if (show) visible++
				} else {
					for (const entry of sectionView.rows) {
						if (!entry.available && entry.row.dataset.state === 'expert') expertHidden++
						const match = !searching || words.every(word => entry.search.includes(word))
						const show = entry.available && match
						setHidden(entry.row, !show)
						if (show) visible++
					}
				}
				setHidden(sectionView.element, visible === 0)
				matches += visible
			}
			total += matches
			const count = view.tabButton.querySelector('.settings-tab-count')
			setHidden(count, !searching || matches === 0)
			setText(count, searching ? matches : '')
			view.tabButton.classList.toggle('has-no-matches', searching && matches === 0)
			setAttribute(view.tabButton, 'aria-label', searching ? `${view.tab.label}, ${matches} ${matches === 1 ? 'match' : 'matches'}` : view.tab.label)
			setHidden(view.panel, searching ? matches === 0 : view.tab.id !== currentTab)
			setHidden(view.expertNote, searching || !beginner || expertHidden === 0)
			if (!view.expertNote.hidden) setText(view.expertNote.querySelector('span'), `${expertHidden} more ${expertHidden === 1 ? 'setting is' : 'settings are'} available in Expert mode.`)
		}
		if (empty) {
			setHidden(empty, !searching || total > 0)
			if (!empty.hidden) setText(empty, `No settings match “${search.value.trim()}”. Try a different word, such as tempo, camera or theme.`)
		}
		if (searchSummary) {
			const text = searching ? `${total} ${total === 1 ? 'setting matches' : 'settings match'}` : ''
			setText(searchSummary, text)
		}
	}

	const syncChanges = () => {
		const changed = rows.filter(entry => entry.row.classList.contains('is-changed'))
		if (changesText) setText(changesText, changed.length === 0 ? 'Changes apply straight away.' : `${changed.length} ${changed.length === 1 ? 'setting' : 'settings'} changed since you opened Settings.`)
		if (undoAll) setHidden(undoAll, changed.length === 0)
	}

	const syncAll = () => {
		for (const host of hosts) syncHost(host)
		for (const entry of rows) syncRow(entry, { keepProxy: true })
		render()
		syncChanges()
	}

	const selectTab = (id, { focusTab = false } = {}) => {
		const view = tabViews.find(candidate => candidate.tab.id === id) ?? tabViews[0]
		if (!view) return
		const changedTab = currentTab !== view.tab.id
		currentTab = view.tab.id
		writeStorage(currentTab)
		for (const other of tabViews) {
			const selected = other === view
			other.tabButton.setAttribute('aria-selected', String(selected))
			other.tabButton.tabIndex = selected ? 0 : -1
		}
		if (search?.value) search.value = ''
		render()
		if (changedTab) panelsRoot.scrollTop = 0
		// On narrow screens the tabs scroll sideways; keep the chosen one in view.
		view.tabButton.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
		if (focusTab) view.tabButton.focus()
		if (dialog.open) announceShown(currentTab)
	}

	undoAll?.addEventListener('click', () => {
		const changed = rows.filter(entry => entry.row.classList.contains('is-changed'))
		for (const entry of changed) applyToSource(entry, entry.initial)
		syncAll()
		say(`${changed.length} ${changed.length === 1 ? 'change' : 'changes'} undone`)
	})

	search?.addEventListener('input', () => {
		render()
		if (!query()) announceShown(currentTab)
	})
	search?.addEventListener('keydown', event => {
		if (event.key === 'Escape' && search.value) {
			event.preventDefault()
			event.stopPropagation()
			search.value = ''
			render()
		}
		if (event.key === 'Enter') event.preventDefault()
	})
	// Keep app shortcuts from firing while typing into the dialog.
	for (const type of ['keydown', 'keyup']) dialog.addEventListener(type, event => {
		if (event.target.matches?.('input, select, textarea') && !['Tab', 'Escape'].includes(event.key)) event.stopPropagation()
	})

	// Open and close ----------------------------------------------------------

	const open = ({ tab, focus } = {}) => {
		if (!dialog.open) {
			// Close any open control drawer before borrowing its panel into the dialog.
			const controlPanel = document.getElementById('control-panel')
			controlPanel?.controlsList?.closeFolder?.(false)
			for (const folder of controlPanel?.querySelectorAll('.folder-menu.open') ?? []) {
				folder.classList.remove('open')
				folder.querySelector('.folder-link')?.setAttribute('aria-expanded', 'false')
			}
			if (/^#folder-/.test(window?.location?.hash || '')) {
				window.history?.replaceState?.(null, '', window.location.pathname + window.location.search)
			}
			for (const host of hosts) attachHost(host)
			for (const entry of rows) entry.initial = readValue(entry.kind, entry.control)
			if (search) search.value = ''
			currentTab = null
			selectTab(tab ?? readStorage() ?? tabViews[0]?.tab.id)
			syncAll()
			dialog.removeAttribute('inert')
			if (dialog.showModal) dialog.showModal()
			else dialog.setAttribute('open', '')
			tabViews.find(view => view.tab.id === currentTab)?.tabButton.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
			timer = window.setInterval(syncAll, SYNC_INTERVAL)
			announceShown(currentTab)
		} else if (tab) selectTab(tab)
		const target = focus ? dialog.querySelector(`#setting-${focus}`) ?? document.getElementById(focus) : null
		const tabButton = tabViews.find(view => view.tab.id === currentTab)?.tabButton
		window.requestAnimationFrame?.(() => (target ?? tabButton)?.focus({ preventScroll: !target }))
		return true
	}

	const close = () => dialog.open && dialog.close('close')

	dialog.addEventListener('close', () => {
		window.clearInterval(timer)
		timer = null
		for (const host of hosts) detachHost(host)
		document.getElementById('button-open-settings')?.setAttribute('aria-expanded', 'false')
		document.getElementById('control-panel')?.controlsList?.refresh?.()
	})
	dialog.addEventListener('click', event => {
		if (event.target.closest('[data-settings-close]')) close()
	})

	for (const launcher of document.querySelectorAll('[data-open-settings]')) {
		launcher.addEventListener('click', event => {
			event.preventDefault()
			open({ tab: launcher.dataset.openSettings || undefined })
			launcher.setAttribute('aria-expanded', 'true')
		})
	}

	// Ctrl + , (or Cmd + , on a Mac) opens Settings, as in many desktop apps.
	const disposeHotkey = registerAppHotkey('Mod+,', () => {
		if (dialog.open) close()
		else open()
	}, { document, owner: dialog })

	const controller = { open, close, selectTab, disposeHotkey, refresh: syncAll, get isOpen() { return dialog.open } }
	dialog.settingsScreen = controller
	return controller
}

export const openSettingsScreen = (options, document = globalThis.document) =>
	document.getElementById('settings-dialog')?.settingsScreen?.open(options) ?? false
