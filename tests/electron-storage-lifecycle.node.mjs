import '../actions/audiobus-typescript.mjs'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

// Exercise the real worker dispatcher and filesystem, with two renderer ports.
test('closing a reader leaves the recording open; closing its owner releases it',async()=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'photosynth-storage-lifecycle-'))
 const previous=process.env.PHOTOSYNTH_STORAGE_DIR
 process.env.PHOTOSYNTH_STORAGE_DIR=directory
 try {
  const {attachPort}=await import('../source/electron/services/storage-worker.ts')
  class Port extends EventEmitter {
   start(){}
   postMessage(message){this.emit('reply',message)}
   send(type,payload={}) {
    return new Promise((resolve,reject)=>{
     this.once('reply',message=>message.ok?resolve(message.result):reject(new Error(message.error)))
     this.emit('message',{data:{id:1,type,payload}})
    })
   }
  }
  const owner=new Port(),reader=new Port()
  attachPort(owner);attachPort(reader)
  const manifest={sessionId:'lifecycle',eventFile:'lifecycle.events',mediaIndexFile:'lifecycle.media-index.jsonl',status:'recording',tracks:{},takes:[],tempoMap:[]}
  await owner.send('session:begin',{manifest})
  assert.equal((await reader.send('session:list')).length,1)
  reader.emit('close')
  await owner.send('session:checkpoint',{durationMs:100})
  const reader2=new Port();attachPort(reader2)
  owner.emit('close')
  await assert.rejects(reader2.send('session:checkpoint',{}),/No recording session/)
  // The serial close handler must finish before a new recording starts.
  await reader2.send('session:begin',{manifest:{...manifest,sessionId:'second',eventFile:'second.events',mediaIndexFile:'second.media-index.jsonl'}})
  await reader2.send('session:finish',{status:'stopped'})
  reader2.emit('close')
 } finally {
  if(previous===undefined)delete process.env.PHOTOSYNTH_STORAGE_DIR
  else process.env.PHOTOSYNTH_STORAGE_DIR=previous
  await fs.rm(directory,{recursive:true,force:true})
 }
})
