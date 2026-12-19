import assert from 'node:assert/strict'
import test, {mock} from 'node:test'
const jest={fn:implementation=>{const fn=mock.fn(implementation);fn.mockImplementation=next=>fn.mock.mockImplementation(next);return fn}}
import {readFileSync} from 'node:fs'
import * as protocol from '../source/audio/fetch.audio.protocol.js'

const source = readFileSync('source/audio/sound-font-instruments.js','utf8')
const pcm = source.slice(source.indexOf('const createAudioBufferFromPCM'),source.indexOf('/**',source.indexOf('const createAudioBufferFromPCM')))
const loader = source.slice(source.indexOf('export const loadInstrumentFromSoundFontSamplesViaWorker = async( offlineAudioContext'),source.indexOf('/**',source.indexOf('export const loadInstrumentFromSoundFontSamplesViaWorker = async( offlineAudioContext')))
const setup = (options={decodeInWorker:true}, environment={location:{href:'https://example.test/app.html'}}, path='samples') => {
 let worker
 class Worker {
  constructor(){worker=this;this.terminate=jest.fn();this.postMessage=jest.fn()}
 }
 const convert=jest.fn(async()=>({decoded:true}))
 const load=new Function('Worker','convertArrayToBuffer','globalThis',...Object.keys(protocol),pcm+loader.replace('export const','const').replace('import.meta.url',JSON.stringify('file:///audio/source.js'))+';return loadInstrumentFromSoundFontSamplesViaWorker')(Worker,convert,environment,...Object.values(protocol))
 const context={createBuffer:jest.fn(()=>({copyToChannel:jest.fn()}))}
 const promise=load(context,path,options)
 return {worker,promise,context,convert,send:data=>worker.onmessage({data})}
}
const part={event:protocol.EVENT_DECODED_PART,part:'C4',progress:1,audio:{channelData:[new Float32Array(4)],sampleRate:44100}}

test('sample workers resolve locale and room paths against the document base URL',async()=>{
 for (const page of ['/en/gb/','/en/us/','/room/shared']) {
  for (const preset of ['dulcimer','electric_bass_pick']) {
   const s=setup({}, {location:{href:`https://example.test${page}`},document:{baseURI:'https://example.test/'}},`./assets/audio/OpenGM24/${preset}-mp3/`)
   assert.equal(s.worker.postMessage.mock.calls[0].arguments[0].path,`https://example.test/assets/audio/OpenGM24/${preset}-mp3`)
   s.send({event:protocol.EVENT_DECODED})
   await s.promise
  }
 }
})

test('sample workers preserve external URLs, deployment bases and location fallback',async()=>{
 const cases=[
  [{location:{href:'https://example.test/en/gb/'},document:{baseURI:'https://example.test/app/'}},'./samples/','https://example.test/app/samples'],
  [{location:{href:'https://example.test/app.html'}},'samples','https://example.test/samples'],
  [{location:{href:'https://example.test/en/gb/'},document:{baseURI:'https://example.test/'}},'https://samples.test/piano/','https://samples.test/piano']
 ]
 for (const [environment,path,expected] of cases) {
  const s=setup({},environment,path)
  assert.equal(s.worker.postMessage.mock.calls[0].arguments[0].path,expected)
  s.send({event:protocol.EVENT_DECODED})
  await s.promise
 }
})

test('AudioBuffer allocation failures reject loading and terminate its worker',async()=>{
 const s=setup()
 s.context.createBuffer.mockImplementation(()=>{throw new RangeError('allocation failed')})
 s.send(part)
 await assert.rejects(s.promise,/allocation failed/)
 assert.equal(s.worker.terminate.mock.callCount(),1)
})

test('worker decode errors reject loading and terminate its worker',async()=>{
 const s=setup()
 s.send({event:protocol.EVENT_DECODE_ERROR,error:'Out of memory'})
 await assert.rejects(s.promise,/Out of memory/)
 assert.equal(s.worker.terminate.mock.callCount(),1)
})

test('native decoding happens once per note and completes before loading resolves',async()=>{
 const s=setup({decodeInWorker:false})
 let finish
 s.convert.mockImplementation(()=>new Promise(resolve=>{finish=resolve}))
 s.send(part)
 s.send({event:protocol.EVENT_DECODED,audio:{C4:new ArrayBuffer(4)}})
 const audio={decoded:true};finish(audio)
 assert.deepEqual(await s.promise,{C4:audio})
 assert.equal(s.convert.mock.callCount(),1)
 assert.equal(s.worker.terminate.mock.callCount(),1)
})

const fontSource=readFileSync('source/audio/sound-font.js','utf8').replace(/import[\s\S]*?from\s*["'][^"']+["']/g,'').replace('export default class SoundFont','return class SoundFont')
const loadInstrumentFromSoundFont=jest.fn()
const SoundFont=new Function('INSTRUMENT_PACKS','loadInstrumentFromSoundFont','NOTE_NAMES_POPULAR_FIRST',fontSource)(['test'],loadInstrumentFromSoundFont,[])
test('preset switching does not retain evicted buffers in an instance cache',async()=>{
 SoundFont.audioBuffers.clear()
 const font=Object.create(SoundFont.prototype)
 font.audioBuffers=new Map()
 font.getInstrumentData=name=>({name,location:name})
 loadInstrumentFromSoundFont.mockImplementation(async()=>({C4:{length:4,numberOfChannels:1}}))
 for(let i=0;i<12;i++)await font.loadPreset('preset-'+i,{})
 assert.equal(SoundFont.audioBuffers.size,SoundFont.maxInactivePresets)
 assert.equal(font.audioBuffers.size,0)
})

test('failed preset loads propagate the error and reset loading state',async()=>{
 const font=Object.create(SoundFont.prototype)
 font.getInstrumentData=name=>({name,location:name})
 loadInstrumentFromSoundFont.mockImplementation(async()=>{throw new Error('decode failed')})
 await assert.rejects(font.loadPreset('broken',{}),/decode failed/)
 assert.equal(font.loading,false)
})

test('concurrent preset loads for the same instrument share one in-flight fetch',async()=>{
 SoundFont.audioBuffers.clear()
 SoundFont.pendingLoads.clear()
 let finish
 const callsBefore=loadInstrumentFromSoundFont.mock.callCount()
 loadInstrumentFromSoundFont.mockImplementation(()=>new Promise(resolve=>{finish=resolve}))
 const fonts=Array.from({length:5},()=>{
  const font=Object.create(SoundFont.prototype)
  font.audioBuffers=new Map()
  font.getInstrumentData=name=>({name,location:name})
  return font
 })
 const loads=fonts.map(font=>font.loadPreset('shared-piano',{soundfont:'OpenGM24'}))
 await Promise.resolve()
 const buffers={C4:{length:4,numberOfChannels:1}}
 finish(buffers)
 const results=await Promise.all(loads)
 assert.equal(loadInstrumentFromSoundFont.mock.callCount()-callsBefore,1)
 for (const result of results) assert.equal(result,buffers)
 assert.equal(SoundFont.pendingLoads.size,0)
})

test('background preloads load the pack descriptor once before resolving the preset',async()=>{
 SoundFont.audioBuffers.clear()
 SoundFont.pendingLoads.clear()
 SoundFont.preloaderDescriptors.clear()
 const previousContext=globalThis.OfflineAudioContext
 globalThis.OfflineAudioContext=class{}
 const font=Object.create(SoundFont.prototype)
 font.audioBuffers=new Map()
 // without a descriptor no preset can be resolved
 font.getInstrumentData=()=>undefined
 font.load=jest.fn(async({descriptor})=>{font.getInstrumentData=name=>({name,location:`${descriptor}/${name}`})})
 SoundFont.preloaderFont=font
 const buffers={C4:{length:4,numberOfChannels:1}}
 loadInstrumentFromSoundFont.mockImplementation(async()=>buffers)
 try{
  const results=await Promise.all([SoundFont.preloadPreset('piano','OpenGM24'),SoundFont.preloadPreset('choir','OpenGM24')])
  for (const result of results) assert.equal(result,buffers)
  assert.equal(font.load.mock.callCount(),1)
  assert.equal(font.load.mock.calls[0].arguments[0].descriptor,'OpenGM24')
  assert.equal(SoundFont.getCachedBuffers('choir'),buffers)
 }finally{
  SoundFont.preloaderFont=null
  globalThis.OfflineAudioContext=previousContext
 }
})

const workerSource=readFileSync('source/audio/fetch.audio.worker.js','utf8').replace(/import[\s\S]*?from\s*["'][^"']+["']/g,'').replace('export const','const')
const workerSetup=decode=>{
 const self={},messages=[]
 new Function('self','postMessage','fetch','decode',...Object.keys(protocol),workerSource)(self,message=>messages.push(message),async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(4)}),decode,...Object.values(protocol))
 return {self,messages}
}
test('worker reports decode failure through the protocol instead of an unhandled rejection',async()=>{
 const {self,messages}=workerSetup(async()=>{throw new RangeError('allocation failed')})
 await self.onmessage({data:{command:protocol.CMD_LOAD_SOUNDFONT_AUDIO_DATA,path:'samples',options:{}}})
 assert.deepEqual(messages,[{event:protocol.EVENT_DECODE_ERROR,error:'allocation failed'}])
})
test('worker bounds simultaneous decoders and transfers all notes',async()=>{
 let active=0,peak=0
 const {self,messages}=workerSetup(async()=>{
  active++;peak=Math.max(peak,active)
  await new Promise(resolve=>setImmediate(resolve))
  active--
  return {channelData:[new Float32Array(4)],sampleRate:44100}
 })
 await self.onmessage({data:{command:protocol.CMD_LOAD_SOUNDFONT_AUDIO_DATA,path:'samples',options:{}}})
 assert.equal(peak,2)
 assert.equal(messages.filter(message=>message.event===protocol.EVENT_DECODED_PART).length,87)
 assert.equal(messages.at(-1).event,protocol.EVENT_DECODED)
})

