const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname,'..',f),'utf8');
class Element {
  constructor(tag='div'){this.tagName=tag;this.children=[];this.listeners={};this.textContent='';this.hidden=false;}
  append(...items){for(const item of items){item.parent=this;this.children.push(item);}}
  replaceChildren(...items){this.children=[];this.append(...items);}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(item=>item!==this);}
  querySelector(selector){if(selector==='div')return this.content;if(selector==='.verification-upload')return this.content ? this.content.querySelector(selector) : this.children.find(child=>child.className==='verification-upload')||null;return null;}
  setAttribute(){}
  addEventListener(name,fn){this.listeners[name]=fn;}
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('each checklist item receives a private uploader and uploads to its own requirement',async()=>{
  const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const owner='11111111-1111-4111-8111-111111111111';
  const fileId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const kinds=['government_id','title','tax_declaration','tax_clearance','survey_plan','classification_certificate','zoning_certificate'];
  const articles=Object.fromEntries(kinds.map(kind=>{const article=new Element('article');article.content=new Element();return [kind,article];}));
  const status=new Element(),actions=new Element(),complete=new Element();
  const docs=[];const calls=[];let state='not_started',listener;
  const client={auth:{getUser:async()=>({data:{user:{id:owner}},error:null}),onAuthStateChange(fn){listener=fn;}},
    from(name){
      if(name==='lot_registrations')return {select:()=>({eq:()=>({eq:()=>({maybeSingle:async()=>({data:{id,claim_type:'unsure',verification_status:state},error:null})})})})};
      if(name==='verification_documents')return {select:()=>({eq:async()=>({data:docs.slice(),error:null})})};throw Error(name);
    },storage:{from(bucket){assert.equal(bucket,'verification-private');return {upload:async(objectPath,file)=>{calls.push({objectPath,file});return {error:null};},remove:async()=>({error:null})};}},
    rpc:async(name,args)=>{calls.push({name,args});if(name==='save_verification_document'){docs.push({kind:args.p_kind,object_path:`${owner}/${id}/${fileId}`,original_name:args.p_original_name});state='in_progress';}return {error:null};}};
  const document={getElementById:key=>({'verification-status':status,'verification-actions':actions,'preview-complete':complete}[key]),querySelector:selector=>articles[selector.match(/"([^"]+)"/)[1]],querySelectorAll:()=>Object.values(articles),createElement:tag=>new Element(tag)};
  const window={location:{search:`?id=${id}`},MILLION_SUPABASE:{url:'test',publishableKey:'test'},supabase:{createClient:()=>client}};
  const context={window,document,URLSearchParams,crypto:{randomUUID:()=>fileId}};
  vm.runInNewContext(read('verification-checklist.js'),context);vm.runInNewContext(read('verification.js'),context);
  await tick();await tick();
  for(const kind of kinds)assert.ok(articles[kind].content.querySelector('.verification-upload'));
  assert.match(articles.title.content.children[0].children[0].textContent,/Optional/);
  const wrapper=articles.government_id.content.children[0], form=wrapper.children[1], input=form.children[0];
  input.files=[{name:'id.pdf',type:'application/pdf',size:100}];
  await form.listeners.submit({preventDefault(){}});await tick();
  assert.equal(calls[0].objectPath,`${owner}/${id}/${fileId}`);
  assert.equal(calls[1].name,'save_verification_document');assert.equal(calls[1].args.p_kind,'government_id');
  assert.match(articles.government_id.content.children[0].children[0].textContent,/Uploaded: id.pdf/);
  listener('SIGNED_OUT');assert.match(status.textContent,/Sign in/);assert.equal(articles.government_id.content.children.length,0);
});
