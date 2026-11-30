// Offline fixtures used only by the explicitly labeled check-in demo. No Firebase access.
const storageKey="kht-check-in-demo-v2";
const email="member@example.test";
const localTime=t=>new Date(t-new Date(t).getTimezoneOffset()*60000).toISOString().slice(0,16);
const stamp=t=>({millis:t});
const sampleEvent=(title,minutes,serviceHours,location)=>{
  const t=Date.now()+minutes*60000;
  return {title,start:localTime(t),startsAt:stamp(t),serviceHours,location,committee:"Service"};
};
const seed=()=>({
  roster:{
    [email]:{name:"Demo Member",status:"active",role:"admin",committee:"Service"},
    "alex@example.test":{name:"Alex Rivera",status:"active",role:"officer",committee:"Social",gradYear:"2027",phone:"(555) 010-0134"},
    "jordan@example.test":{name:"Jordan Lee",status:"inactive",role:"member",committee:"Service",gradYear:"2026"},
  },
  committees:{service:{name:"Service"},social:{name:"Social"}},
  hours:{
    manual_alex:{project:"Chapter Cleanup",hours:3,committee:"Service",email:"alex@example.test",by:"alex@example.test",byName:"Alex Rivera",status:"Approved",at:stamp(Date.now()-172800000)},
    manual_jordan:{project:"Food Drive",hours:2,committee:"Service",email:"jordan@example.test",by:"jordan@example.test",byName:"Jordan Lee",status:"Approved",at:stamp(Date.now()-259200000)},
  },
  attendance:{
    ["pantry_alex@example.test"]:{eventId:"pantry",eventTitle:"Food Pantry Shift",eventDate:localTime(Date.now()-1800000),email:"alex@example.test",name:"Alex Rivera",status:"Present",by:"alex@example.test",at:stamp(Date.now()-1800000)},
    ["meeting_jordan@example.test"]:{eventId:"meeting",eventTitle:"Chapter Meeting",eventDate:localTime(Date.now()-3600000),email:"jordan@example.test",name:"Jordan Lee",status:"Excused",by:"jordan@example.test",at:stamp(Date.now()-3600000)},
  },
  events:{
    pantry:sampleEvent("Food Pantry Shift",-30,2,"Community Food Pantry"),
    meeting:sampleEvent("Chapter Meeting",-60,0,"Chapter Hall"),
    cleanup:sampleEvent("Park Cleanup",120,1.5,"Riverside Park"),
  },
});
let state;
try{state=JSON.parse(localStorage.getItem(storageKey))||seed()}catch{state=seed()}
const watches=new Set();
const dates=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k, v&&typeof v.millis==="number"?{...v,toMillis:()=>v.millis}:v]));
const snap=(id,value)=>({id,exists:()=>value!==undefined,data:()=>value===undefined?undefined:dates(value)});
const bucket=p=>p.parts.slice(0,-1).join("/");
const key=p=>p.parts.at(-1);
const publish=()=>{
  try{localStorage.setItem(storageKey,JSON.stringify(state))}catch{}
  watches.forEach(w=>w());
};
const put=(data,p,v)=>{
  data[bucket(p)]??={};
  data[bucket(p)][key(p)]=Object.fromEntries(Object.entries(v).map(([k,x])=>[k,x instanceof Date?stamp(x.getTime()):x]));
};
export const initializeApp=()=>({}),getAuth=app=>({app}),getFirestore=()=>({});
export const onAuthStateChanged=(_auth,cb)=>queueMicrotask(()=>cb({email,displayName:"Demo Member"}));
export const signOut=()=>{location.href="./"};
export const collection=(_db,...parts)=>({parts}),doc=collection;
export const query=p=>p,orderBy=()=>null,limit=()=>null;
export const serverTimestamp=()=>stamp(Date.now());
export const getDoc=async p=>snap(key(p),state[bucket(p)]?.[key(p)]);
const all=p=>({docs:Object.entries(state[p.parts.join("/")]||{}).map(([id,v])=>snap(id,v))});
export const getDocs=async p=>all(p);
export function onSnapshot(p,cb){
  const w=()=>cb(all(p));watches.add(w);queueMicrotask(()=>{if(watches.has(w))w()});
  return ()=>watches.delete(w);
}
export const setDoc=async(p,v)=>{put(state,p,v);publish()};
export const addDoc=async(p,v)=>setDoc(doc(null,...p.parts,crypto.randomUUID()),v);
export const updateDoc=async(p,v)=>setDoc(p,{...state[bucket(p)]?.[key(p)],...v});
export const deleteDoc=async p=>{delete state[bucket(p)]?.[key(p)];publish()};
let pending=Promise.resolve();
/* chat media: in-memory stand-in so the demo can show photos and videos */
export const getStorage=()=>({}),ref=(_s,path)=>({path}),deleteObject=async()=>{};
const dataURL=blob=>new Promise(res=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>res(URL.createObjectURL(blob));r.readAsDataURL(blob)});
export function uploadBytesResumable(r,blob){
  r.blob=blob;
  const listeners=[];
  const p=(async()=>{
    for(const pct of [35,75,100]){await new Promise(done=>setTimeout(done,140));listeners.forEach(cb=>cb({bytesTransferred:blob.size*pct/100,totalBytes:blob.size}))}
    return {ref:r};
  })();
  const task={on:(_e,cb)=>{listeners.push(cb);return task},then:(a,b)=>p.then(a,b),catch:b=>p.catch(b)};
  return task;
}
export const getDownloadURL=async r=>{
  if(!r.url){const b=r.blob;r.url=(!b||b.type.startsWith("video/")||b.size>700000)?URL.createObjectURL(b):await dataURL(b)}
  return r.url;
};

export function runTransaction(_db,handler){
  const result=pending.then(async()=>{
    const draft=structuredClone(state);
    const result=await handler({get:async p=>snap(key(p),draft[bucket(p)]?.[key(p)]),set:(p,v)=>put(draft,p,v)});
    state=draft;publish();return result;
  });
  pending=result.catch(()=>{});
  return result;
}
