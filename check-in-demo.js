// Offline fixtures used only by the explicitly labeled check-in demo. No Firebase access.
const storageKey="kht-check-in-demo-v1";
const email="member@example.test";
const localTime=t=>new Date(t-new Date(t).getTimezoneOffset()*60000).toISOString().slice(0,16);
const stamp=t=>({millis:t});
const sampleEvent=(title,minutes,serviceHours,location)=>{
  const t=Date.now()+minutes*60000;
  return {title,start:localTime(t),startsAt:stamp(t),serviceHours,location,committee:"Service"};
};
const seed=()=>({
  roster:{[email]:{name:"Demo Member",status:"active",role:"officer",committee:"Service"}},
  committees:{service:{name:"Service"}},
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
export function runTransaction(_db,handler){
  const result=pending.then(async()=>{
    const draft=structuredClone(state);
    const result=await handler({get:async p=>snap(key(p),draft[bucket(p)]?.[key(p)]),set:(p,v)=>put(draft,p,v)});
    state=draft;publish();return result;
  });
  pending=result.catch(()=>{});
  return result;
}
