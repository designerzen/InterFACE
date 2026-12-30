import { createMovementCamera } from '../models/movement-camera.js'
import { assignMovements } from '../models/movement-signals.js'
import { createMovementPlayer, defaultRoute, validRoute, isTrigger } from './movement-player.js'
import { setupMovementControls } from '../dom/ui.movement.js'

const slotKey = i=>'photosynth.movements.v1.'+i
const read = i => {
	try { return JSON.parse(localStorage.getItem(slotKey(i))) } catch { return null }
}
const readRoutes = (person,i,hands) => {
	const saved = person.options.movementRoutes ?? read(i)
	return Array.isArray(saved) ? saved.filter(validRoute) : [
		defaultRoute('hands'),hands ? {...defaultRoute('body','shoulders'),target:'pan'} : defaultRoute('body')
	]
}

export function createMovementSession({video,state,people,face,playing,quality,metrics,...output}) {
	const players = new Map()
	let anchors = [], hands, body, handCount, region, watchdog
	const enabled = type=>type==='hands' ? hands : body
	const routes = i=>readRoutes(people()[i],i,hands)
	function bind(person,i) {
		const previous = players.get(person)
		previous?.player.dispose()
		const mappings = routes(i).filter(r=>enabled(r.type))
		const player = createMovementPlayer(person,mappings,{...output,muted:()=>output.muted() || person.options.muted})
		players.set(person,{player,mappings,config:person.options.movementRoutes,seen:-Infinity,index:i,instrument:person.activeInstrument})
	}
	function reset() {
		camera.invalidate()
		anchors = []
		for (const slot of players.values()) {
			slot.seen = -Infinity
			slot.player.reset()
		}
		ui.cancelLearn()
	}
	const camera = createMovementCamera(video,{
		playing,quality,metrics,
		status:(type,message,unavailable)=>{
			if (unavailable) {
				// A missing optional model must not leave the mouth gate disabled.
				queueMicrotask(()=>{
					state.set(type==='hands'?'trackHands':'trackBody',false)
					ui.status(type,message)
				})
			} else ui.status(type,message)
		},
		triggers:type=>{
			for (const {mappings} of players.values()) if (mappings.some(r=>r.type===type && isTrigger(r))) return true
			return false
		},
		receive(type,samples,time,failed) {
			if (failed) return reset()
			const roster = people()
			const locations = roster.map((person,i)=>{
				const anchor = anchors[i]
				return {x:person.alive && person.data?.box ? (person.data.box.xMin+person.data.box.xMax)/2 : undefined,
					wrists:anchor && time-anchor.time<300 ? anchor.wrists : null}
			})
			const groups = assignMovements(samples,roster.length,locations,type)
			for (const [i,group] of groups) {
				const person = roster[i]
				const slot = players.get(person)
				if (!slot) continue
				slot.seen = time
				if (type==='body') anchors[i] = {...group[0],time}
				if (!ui.learning(i)) slot.player.update(type,group,time,person.alive && state.get('trackFace'))
			}
			ui.observe(type,groups,time)
		}
	})
	function refresh() {
		camera.checkStream()
		const roster = people()
		for (const [person,slot] of players) {
			if (person!==roster[slot.index]) {
				slot.player.dispose()
				players.delete(person)
			}
		}
		roster.forEach((person,i)=>{
			const slot = players.get(person)
			if (!slot || slot.config!==person.options.movementRoutes || slot.instrument!==person.activeInstrument) {
				bind(person,i)
				ui.refresh()
			} else if (!playing()) slot.player.reset()
			else slot.player.expire(performance.now())
		})
	}
	function configure() {
		reset()
		clearInterval(watchdog)
		const nextHands = Boolean(state.get('trackHands')), nextBody = Boolean(state.get('trackBody'))
		const count = Number(state.get('handCount'))===2 ? 2 : 1
		const area = ['left','right','centre'].includes(state.get('handRegion')) ? state.get('handRegion') : 'full'
		if (hands!==nextHands || handCount!==count || region!==area) camera.start('hands',nextHands ? count : 0,area)
		if (body!==nextBody) camera.start('body',nextBody ? Math.max(1,people().length) : 0)
		hands = nextHands
		body = nextBody
		handCount = count
		region = area
		for (const slot of players.values()) slot.player.dispose()
		players.clear()
		if (hands || body) {
			refresh()
			// Expire held notes even if the camera or display callback stalls.
			watchdog = setInterval(refresh,50)
		}
		ui.refresh()
	}
	const ui = setupMovementControls({
		state,people,routes,
		save(i,next) {
			const person = people()[i]
			person.setOptions({movementRoutes:next})
			try { localStorage.setItem(slotKey(i),JSON.stringify(next)) } catch { ui.status('learn','Could not save on this device.') }
			if (hands || body) bind(person,i)
		},
		silence:i=>players.get(people()[i])?.player.reset()
	})
	state.addEventListener((key,value)=>{
		if (['trackHands','trackBody','handRegion','handCount'].includes(key)) configure()
		if (key==='trackFace') { ui.refresh(); void face(Boolean(value)) }
		if (key===undefined) { configure(); void face(Boolean(state.get('trackFace'))) }
		if (key==='muted' || key==='midiOnly' || key==='midiControl') reset()
	})
	document.addEventListener('visibilitychange',reset)
	window.addEventListener('pagehide',reset)
	configure()
	return {
		reset, status:ui.status,
		get enabled(){ return Boolean(hands || body) },
		ownsGate:person=>players.get(person)?.player.ownsGate,
		count(faces) {
			if (!players.size) return faces
			const now = performance.now()
			let active = faces
			for (const [person,slot] of players) if (!person.alive && now-slot.seen<350) active++
			return Math.min(people().length,active)
		},
		tick(){ for (const slot of players.values()) slot.player.tick() }
	}
}
