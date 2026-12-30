import { jest } from '@jest/globals'
import { measureMovement, learnMovement, assignMovements, mapRange } from '../source/models/movement-signals.js'
import { defaultRoute, validRoute, createMovementPlayer } from '../source/people/movement-player.js'
import { decodeLocationState, encodeState } from '../source/utils/state-encoding.js'
import { createFallbackPredictor } from '../source/models/face-runtime-fallback.js'
import { setupMovementControls } from '../source/dom/ui.movement.js'

test('old share links do not activate the dormant hand demo, new links and explicit opt-ins work',()=>{
	const read = data=>decodeLocationState({},new URLSearchParams({s:encodeState(Object.entries(data))}))
	expect(read({trackHands:true}).trackHands).toBe(false)
	expect(read({trackHands:true,handCount:1}).trackHands).toBe(true)
	expect(decodeLocationState({},new URLSearchParams('trackHands=true')).trackHands).toBe(true)
})

test('hand measures are scale and aspect independent and crop positions use the mirrored camera',()=>{
	const points = Array.from({length:21},()=>({x:.3,y:.5,visibility:0}))
	points[9] = {x:.3,y:.25}
	points[8] = {x:.35,y:.5}
	const a = measureMovement('hands',points,600,400)
	const b = measureMovement('hands',points,1200,800,{size:.5,x:.5,y:.25})
	expect(a.values.pinch).toBeCloseTo(.7)
	expect(b.values.pinch).toBeCloseTo(.7)
	expect(b.x).toBeCloseTo(.35)
	expect(measureMovement('hands',points.slice(1),600,400)).toBeNull()
})

test('unseen joints are not interpreted as movement',()=>{
	const points = Array.from({length:33},()=>({x:.3,y:.5,visibility:1}))
	points[12].x = .6
	points[15].visibility = .3
	expect(measureMovement('body',points,640,480).values.leftLift).toBeUndefined()
	points[11].visibility = .1
	expect(measureMovement('body',points,640,480)).toBeNull()
})

test('learning can detect a small reversed articulation and rejects resting noise',()=>{
	const rest = Array.from({length:8},(_,i)=>({index:.49+i*.001,pinch:.5}))
	const active = rest.map(s=>({...s,index:s.index-.04}))
	const learned = learnMovement(rest,active)
	expect(learned.signal).toBe('index')
	expect(mapRange(learned.to,{...defaultRoute('hands'),...learned})).toBe(1)
	expect(learnMovement(rest,rest)).toBeNull()
	expect(validRoute({...defaultRoute('hands'),from:1,to:1})).toBe(false)
})

test('body wrists take priority over mirrored player lanes for crossing hands',()=>{
	const a = {x:.25,y:.4,side:'left'}, b = {x:.8,y:.4,side:'right'}
	expect(assignMovements([a,b],2,[],'hands').get(0)).toEqual([a])
	expect(assignMovements([a,b],2,[{wrists:[b]},{wrists:[a]}],'hands').get(0)).toEqual([b])
	expect(assignMovements([a,b],1,[],'hands').get(0)).toEqual([a,b])
})

const harness = (...routes)=>{
	const instrument = {noteOn:jest.fn(),noteOff:jest.fn()}
	const port = {sendControlChange:jest.fn()}
	const person = {activeInstrument:instrument,data:{},getFaceNote:()=>({noteNumberForMIDI:67}),
		getMIDIOutputsForPlayback:()=>[port],getMIDIPortOptionsForPlayback:()=>({channels:1})}
	const player = createMovementPlayer(person,routes,{midi:()=>routes[0].target==='cc',audio:()=>true,muted:()=>false,feedback:jest.fn()})
	const move = (pinch,time,face=false,side='left')=>player.update('hands',[{values:{pinch},side}],time,face)
	return {instrument,port,player,move}
}

test('hysteresis, head pitch and release work without waiting on a render',()=>{
	const {instrument,move,player} = harness(defaultRoute('hands'))
	move(.2,10); move(.8,25,true); move(.68,40); move(.8,60)
	expect(instrument.noteOn).toHaveBeenCalledTimes(1)
	expect(instrument.noteOn.mock.calls[0][0]).toBe(67)
	move(.45,80)
	expect(instrument.noteOff).toHaveBeenCalledWith(67,0,0)
	move(.8,100)
	expect(instrument.noteOn.mock.calls[1][0]).toBe(60)
	player.expire(300)
	player.dispose()
	expect(instrument.noteOff).toHaveBeenCalledTimes(2)
})

test('two hands can independently sustain the same pitch',()=>{
	const route = defaultRoute('hands')
	const {instrument,move,player} = harness({...route,side:'left'},{...route,side:'right'})
	move(.9,10); move(.9,20,false,'right'); move(.1,30)
	expect(instrument.noteOff).not.toHaveBeenCalled()
	player.dispose()
	expect(instrument.noteOff).toHaveBeenCalledTimes(1)
})

test('short quantised taps reach the next tick, tracking loss cancels pending notes',()=>{
	const {instrument,move,player} = harness({...defaultRoute('hands'),quantise:true})
	move(.9,10); move(.1,30)
	expect(instrument.noteOn).not.toHaveBeenCalled()
	player.tick()
	expect(instrument.noteOn).toHaveBeenCalledTimes(1)
	player.tick()
	expect(instrument.noteOff).toHaveBeenCalledTimes(1)
	move(.9,70); player.reset(); player.tick()
	expect(instrument.noteOn).toHaveBeenCalledTimes(1)
})

test('continuous MIDI modulation deduplicates identical messages and resets',()=>{
	const {port,move,player} = harness({...defaultRoute('hands'),target:'cc'})
	move(.5,12); move(.5,32)
	expect(port.sendControlChange).toHaveBeenCalledTimes(1)
	expect(port.sendControlChange).toHaveBeenCalledWith(74,64,{channels:1})
	player.dispose()
	expect(port.sendControlChange).toHaveBeenLastCalledWith(74,0,{channels:1})
})

test('disabling a face worker disposes it without triggering fallback',()=>{
	const worker = Object.assign(jest.fn(),{dispose:jest.fn()})
	const fallback = jest.fn()
	createFallbackPredictor(worker,fallback).dispose()
	expect(worker.dispose).toHaveBeenCalledTimes(1)
	expect(fallback).not.toHaveBeenCalled()
})

test('body-only chords and finger velocity share a player with no face',()=>{
	const {player,instrument} = harness({...defaultRoute('body'),target:'chord'}, {...defaultRoute('hands'),target:'velocity'})
	player.update('hands',[{side:'left',values:{pinch:.33}}],12,false)
	player.update('body',[{values:{rightElbow:.8}}],22,false)
	expect(instrument.noteOn.mock.calls).toEqual([[60,.33,0],[64,.33,1],[67,.33,2]])
	player.expire(450)
	expect(instrument.noteOff).toHaveBeenCalledTimes(3)
})

test('learn, save and edit an articulation from the camera controls',()=>{
	document.body.innerHTML = '<fieldset id="movement-settings"><div id="movement-controls"><details open><select id="movement-player"></select><div id="movement-list"></div><button data-add="hands"></button><button data-add="body"></button><p data-movement-status="learn"></p></details></div></fieldset>'
	let routes = [defaultRoute('hands')]
	const ui = setupMovementControls({state:{get:key=>key==='trackHands'},people:()=>[{}],routes:()=>routes,
		silence:jest.fn(),save:(i,next)=>{routes=next}})
	ui.refresh()
	const button = document.querySelector('.movement-row button')
	const sample = (value,swap=false)=>{
		const hands = [{side:'right',values:{pinch:.55,ring:value}},{side:'left',values:{pinch:.95,ring:.3}}]
		return new Map([[0,swap ? hands.reverse() : hands]])
	}
	button.click()
	expect(ui.learning(0)).toBe(true)
	for (let i=0;i<10;i++) ui.observe('hands',sample(.3),i*10)
	button.click()
	// Exchanging the detection order must not calibrate against the other hand.
	for (let i=0;i<10;i++) ui.observe('hands',sample(.37,true),200+i*10)
	button.click()
	expect(ui.learning(0)).toBe(false)
	expect(routes[0]).toMatchObject({signal:'ring',from:.3,to:.37})
	const target = document.querySelector('[data-field="0-target"]')
	target.value = 'cc'
	target.dispatchEvent(new Event('change'))
	expect(routes[0].target).toBe('cc')
	expect(document.querySelector('[data-field="0-cc"]').value).toBe('74')
	document.querySelector('.movement-row button').click()
	expect(ui.learning(0)).toBe(true)
	document.querySelector('.movement-row button:nth-of-type(2)').click()
	expect(ui.learning(0)).toBe(false)
	document.body.replaceChildren()
})
