const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'..','lot-delete.js'),'utf8');
const owner='11111111-1111-4111-8111-111111111111', lot='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
function createClient() {
  const log=[];
  const objects={ 'lot-private':Array.from({length:101},(_,i)=>({id:`id-${i}`,name:`photo-${i}`})), 'verification-private':[{id:'doc-id',name:'document'}] };
  let failRemove=false;
  return {log,objects, fail(value){failRemove=value;}, client:{rpc:async(name,args)=>{log.push({name,args});return {error:null};},storage:{from:bucket=>({
    list:async(folder,options)=>{log.push({list:bucket,folder,options});return {data:objects[bucket].slice(0,options.limit),error:null};},
    remove:async(paths)=>{log.push({remove:bucket,paths});if(failRemove)return {error:new Error('Storage unavailable')};const names=paths.map(value=>value.split('/').pop());objects[bucket]=objects[bucket].filter(item=>!names.includes(item.name));return {error:null};}
  })}}};
}
function helper(){const window={};vm.runInNewContext(source,{window});return window.MillionLotDeletion;}

test('delete removes all private files in batches before finalizing the lot',async()=>{
  const state=createClient();await helper().removeLot(state.client,owner,lot);
  assert.equal(state.log[0].name,'begin_lot_deletion');
  assert.equal(state.log.at(-1).name,'finish_lot_deletion');
  assert.equal(state.objects['lot-private'].length,0);assert.equal(state.objects['verification-private'].length,0);
  const removes=state.log.filter(entry=>entry.remove);assert.equal(removes.length,3);
  for(const entry of removes)for(const objectPath of entry.paths)assert.ok(objectPath.startsWith(`${owner}/${lot}/`));
});

test('failed file deletion never finalizes and can be retried',async()=>{
  const state=createClient();state.fail(true);
  await assert.rejects(helper().removeLot(state.client,owner,lot),/Storage unavailable/);
  assert.ok(!state.log.some(entry=>entry.name==='finish_lot_deletion'));
  state.fail(false);await helper().removeLot(state.client,owner,lot);
  assert.equal(state.log.at(-1).name,'finish_lot_deletion');
});

test('unexpected folders stop cleanup instead of pretending deletion succeeded',async()=>{
  const state=createClient();state.objects['lot-private']=[{id:null,name:'unexpected'}];
  await assert.rejects(helper().removeLot(state.client,owner,lot),/unexpected folder/i);
  assert.ok(!state.log.some(entry=>entry.name==='finish_lot_deletion'));
});
