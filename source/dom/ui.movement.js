import { signals, learnMovement, mapRange } from '../models/movement-signals.js'
import { targets, defaultRoute, isTrigger } from '../people/movement-player.js'

const element = (tag,className,text) => {
	const node = document.createElement(tag)
	if (className) node.className = className
	if (text) node.textContent = text
	return node
}
const choices = (start,end,suffix='')=>Object.fromEntries(Array.from({length:end-start+1},(_,i)=>[i+start,(i+start)+suffix]))
export function setupMovementControls({state,people,routes,save,silence}) {
	const panel = document.getElementById('movement-settings')
	const select = panel?.querySelector('#movement-player')
	const list = panel?.querySelector('#movement-list')
	const editor = panel?.querySelector('details')
	const instructions = panel?.querySelector('[data-movement-status="learn"]')
	const current = ()=>Number(select.value)
	const meters = []
	let learning
	const status = (kind,message)=>{
		const node = panel?.querySelector('[data-movement-status="'+kind+'"]')
		if (!node) return
		node.hidden = !message
		node.textContent = message
	}
	function cancelLearn() {
		if (!learning) return
		learning.button.textContent = 'Learn movement'
		learning.cancel.hidden = true
		learning = null
		status('learn','Learning cancelled.')
	}
	function refresh(focus) {
		if (!panel) return
		cancelLearn()
		const hands = state.get('trackHands'), body = state.get('trackBody')
		for (const control of panel.querySelectorAll('[data-tracker]')) {
			const key = control.dataset.tracker
			if (control.type==='checkbox') control.checked = Boolean(state.get(key))
			else {
				control.disabled = !hands
				control.value = String(state.get(key))
			}
		}
		panel.querySelector('#movement-controls').hidden = !(hands || body)
		for (const type of ['hands','body']) {
			const enabled = type==='hands'?hands:body
			panel.querySelector('[data-add="'+type+'"]').hidden = !enabled
			if (!enabled) status(type,'')
		}
		const roster = people()
		const player = Math.min(current(),roster.length-1)
		if (player<0) return
		select.replaceChildren(...roster.map((p,i)=>new Option('Player '+(i+1),i)))
		select.value = String(player)
		if (instructions) editor.append(instructions)
		list.replaceChildren()
		meters.length = 0
		const mappings = routes(player)
		mappings.forEach((route,index)=>{
			if (route.type==='hands'?!hands:!body) return
			const row = element('div','movement-row')
			row.setAttribute('role','group')
			row.setAttribute('aria-label','Mapping '+(index+1))
			const grid = element('div','camera-options-grid')
			const change = (patch,key)=>{
				const next = mappings.slice()
				if (patch) next[index] = {...route,...patch}
				else next.splice(index,1)
				save(player,next)
				refresh(key ? '[data-field="'+index+'-'+key+'"]' : '#movement-player')
			}
			function field(key,title,values,wide=false) {
				const label = element('label','control-settings-field'+(wide?' camera-option-wide':''))
				const control = element('select')
				control.dataset.nativeSelect = ''
				control.dataset.field = index+'-'+key
				for (const [value,name] of Object.entries(values)) control.add(new Option(name,value))
				control.value = String(route[key])
				control.onchange = ()=>{
					const value = control.value
					const patch = {[key]:typeof route[key]==='number'?Number(value):value}
					if (key==='signal' || key==='side') Object.assign(patch,{from:0,to:1})
					if (key==='on') patch.off = Math.max(0,Number(value)-.12)
					if (key==='quantise') patch.quantise = value==='true'
					change(patch,key)
				}
				label.append(element('span','',title),control)
				grid.append(label)
			}
			field('signal','Movement',signals[route.type],true)
			if (route.type==='hands') field('side','Hand',{either:'Either',left:'Left',right:'Right'})
			field('target','Controls',targets,true)
			if (isTrigger(route)) {
				field('note','MIDI note',choices(0,127))
				field('quantise','Timing',{false:'Immediate',true:'Next tick'})
				field('on','Trigger',{0.3:'30%', 0.5:'50%', 0.7:'70%', 0.9:'90%'})
			} else if (route.target==='cc') field('cc','Controller',choices(0,119))
			field('dead','Dead zone',{0:'None',0.05:'5%',0.1:'10%',0.2:'20%'})
			field('curve','Response',{0.5:'Sensitive',1:'Linear',2:'Gradual'})
			const meter = element('meter')
			meter.setAttribute('aria-label',signals[route.type][route.signal])
			meters.push({route,meter})
			const actions = element('div','camera-source-actions')
			function button(text,action) {
				const b = element('button','camera-action-button',text)
				b.type = 'button'
				b.onclick = action
				actions.append(b)
				return b
			}
			const learn = button('Learn movement',()=>{
				if (learning?.button!==learn) {
					cancelLearn()
					silence(player)
					learning = {player,route,button:learn,cancel,rest:[],active:[],phase:'rest'}
					// Keep instructions beside the active mapping even in a long list.
					if (instructions) row.append(instructions)
					cancel.hidden = false
					learn.textContent = 'Record movement'
					status('learn','Rest comfortably in view. Press Record movement before moving. Learning looks for the clearest movement on this hand or body.')
					return
				}
				const {phase,rest,active} = learning
				if (learning[phase].length<5) return status('learn','Waiting for tracking. Stay in view briefly and try again.')
				if (phase==='rest') {
					learning.phase = 'active'
					learn.textContent = 'Save movement'
					status('learn','Make and hold your comfortable movement, then press Save movement.')
					return
				}
				const result = learnMovement(rest,active)
				if (!result) return status('learn','Movement too close to resting variation. Hold the movement again or improve the framing.')
				const {signal,from,to} = result
				change({signal,from,to},'signal')
				status('learn','Learned '+signals[route.type][signal]+'. Your comfortable range now covers the full control.')
			})
			const cancel = button('Cancel learning',()=>{ cancelLearn(); learn.focus() })
			cancel.hidden = true
			button('Reset range',()=>change({from:0,to:1},'signal'))
			button('Remove',()=>change(null))
			row.append(grid,meter,actions)
			if (route.from!==0 || route.to!==1) row.append(element('span','camera-help-note','Using learned range'))
			list.append(row)
		})
		if (focus) panel.querySelector(focus)?.focus()
	}
	panel?.querySelectorAll('[data-tracker]').forEach(control=>{
		control.onchange = ()=>state.set(control.dataset.tracker,control.type==='checkbox'?control.checked:
			control.dataset.tracker==='handCount'?Number(control.value):control.value)
	})
	panel?.querySelectorAll('[data-add]').forEach(button=>{
		button.onclick = ()=>{
			const next = [...routes(current()),defaultRoute(button.dataset.add)]
			save(current(),next)
			refresh('[data-field="'+(next.length-1)+'-signal"]')
		}
	})
	if (select) select.onchange = ()=>refresh('#movement-player')
	editor?.addEventListener('toggle',()=>{ if (!editor.open) cancelLearn() })
	panel?.closest('.folder-menu')?.querySelectorAll('.folder-return,.button-close').forEach(el=>el.addEventListener('click',cancelLearn))
	document.getElementById('settings-dialog')?.addEventListener('close',cancelLearn)
	// Reading layout from the inference callback can stall musical input.
	let visible = typeof IntersectionObserver!=='function'
	if (list && !visible) new IntersectionObserver(([entry])=>{ visible = entry.isIntersecting }).observe(list)
	const lastMeter = {hands:0,body:0}
	return {
		refresh,status,cancelLearn,learning:i=>learning?.player===i,
		observe(type,groups,time) {
			if (!editor?.open) return
			const samples = groups.get(current()) ?? []
			const find = (route,side=route.side)=>samples.find(s=>side==='either'||side===s.side)
			if (learning?.route.type===type) {
				const sample = find(learning.route,learning.side)
				if (sample) {
					// Do not compare two different hands if detection order changes.
					learning.side ??= sample.side
					const frames = learning[learning.phase]
					frames.push(sample.values)
					if (frames.length>24) frames.shift()
				}
			}
			if (time-lastMeter[type]<80 || !visible) return
			lastMeter[type] = time
			for (const {route,meter} of meters) {
				if (route.type!==type) continue
				const raw = find(route)?.values[route.signal]
				meter.value = Number.isFinite(raw)?mapRange(raw,route):0
			}
		}
	}
}
