import {firebaseConfig,mediaConfig,pushConfig} from "./firebase-config.js";
const demo=new URLSearchParams(location.search).get("demo")==="check-in";
const firebase=demo?await import("./check-in-demo.js"):Object.assign({},...await Promise.all([
  import("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js"),
  import("https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js"),
  import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js"),
]));
const {initializeApp,getAuth,GoogleAuthProvider,signInWithPopup,signInWithRedirect,onAuthStateChanged,signOut,
  getFirestore,collection,doc,getDoc,getDocs,setDoc,addDoc,updateDoc,deleteDoc,onSnapshot,query,orderBy,limit,serverTimestamp,runTransaction}=firebase;
if(demo)document.querySelector("#demo-notice").hidden=false;
const auth=getAuth(initializeApp(firebaseConfig)),db=getFirestore(auth.app);
const mediaReady=demo||!!(mediaConfig.cloud&&mediaConfig.preset);
const $=s=>document.querySelector(s),main=$("#main");
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let me=null,email="",unsubs=[],G=[],D={};
const off=()=>me&&["officer","admin"].includes(me.role),adm=()=>me?.role==="admin";
const ms=x=>x?.at?.toMillis?.()??Date.now(),dstr=x=>new Date(ms(x)).toLocaleDateString();
const fdt=s=>s?new Date(s).toLocaleString([],{dateStyle:"medium",timeStyle:"short"}):"";
const sum=a=>a.reduce((s,x)=>s+(+x.hours||0),0),cnames=()=>(D.committees||[]).map(c=>c.name);
const toast=m=>{const t=$("#toast");t.textContent=m;t.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>t.hidden=true,4500)};
const show=id=>{["login","deny","app"].forEach(x=>$("#"+x).hidden=x!==id)};

/* ---------- data helpers ---------- */
function watch(n,cb){const ex=n==="chat"?[orderBy("at","desc"),limit(150)]:[];
  return onSnapshot(query(collection(db,n),...ex),s=>{D[n]=s.docs.map(d=>({id:d.id,...d.data()}));cb()},e=>toast(e.message))}
function need(ns,paint,{checkInClock=false}={}){
  unsubs.forEach(u=>u());
  let next=Infinity;
  const draw=()=>{
    if(!ns.every(x=>D[x]))return;
    paint();
    if(checkInClock)next=(D.events||[]).reduce((soon,e)=>{
      const t=eventStart(e);return t>Date.now()?Math.min(soon,t):soon;
    },Infinity);
  };
  unsubs=ns.map(n=>watch(n,draw));
  if(checkInClock){const timer=setInterval(()=>{if(Date.now()>=next)draw()},1000);unsubs.push(()=>clearInterval(timer))}
}
const add=(c,o)=>addDoc(collection(db,c),{by:email,byName:me.name,at:serverTimestamp(),...o});

/* ---------- ui helpers ---------- */
const head=(t,s,act="")=>`<header class="ph"><div><h1>${t}</h1><p>${s}</p></div>${act}</header>`;
const card=h=>`<div class="card">${h}</div>`;
const stat=(l,v,s="")=>`<div class="stat"><small>${l}</small><b>${v}</b><span>${s}</span></div>`;
const empty=t=>`<p class="empty">${t}</p>`;
const btn=(a,l,c="ghost sm")=>`<button class="${c}" data-a="${a}">${l}</button>`;
const opts=(a,sel)=>a.map(o=>`<option${sel!==undefined&&String(o)===String(sel)?" selected":""}>${esc(o)}</option>`).join("");

function form(title,fields,save){
  const d=$("#dlg");
  d.innerHTML=`<form method="dialog"><h3>${title}</h3>${fields.map(f=>`<label>${f.l}${
    f.o?`<select name="${f.k}">${opts(f.o,f.v)}</select>`
    :f.t==="area"?`<textarea name="${f.k}" required></textarea>`
    :`<input name="${f.k}" type="${f.t||"text"}"${f.t==="number"?' step="0.25" min="0"':""}${f.max!==undefined?` max="${f.max}"`:""}${f.v!==undefined?` value="${esc(f.v)}"`:""}${f.r===false?"":" required"}>`}</label>`).join("")}
    <div class="row"><button value="x" formnovalidate class="ghost">Cancel</button><button value="ok" class="btn">Save</button></div></form>`;
  d.querySelector("form").onsubmit=async e=>{
    if(e.submitter?.value==="x")return;
    e.preventDefault();
    const button=d.querySelector('button[value="ok"]');
    if(button.disabled)return;
    button.disabled=true;
    try{await save(Object.fromEntries(new FormData(e.target)));d.close()}catch(x){toast(x.message)}
    finally{button.disabled=false}
  };
  d.showModal();
}

/* ---------- event check-in ---------- */
const eventStart=e=>e.startsAt?.toMillis?.()??Date.parse(e.start);
const eventHours=e=>typeof e.serviceHours==="number"&&e.serviceHours>0?e.serviceHours:0;
const checkInId=(id,memberEmail)=>`${id}_${memberEmail}`;
const canCheckIn=e=>eventStart(e)<=Date.now();
const hourLabel=n=>`${n} service hour${n===1?"":"s"}`;
const busyEvents=new Set();
function eventActions(e,{allowExcused=true}={}){
  const id=checkInId(e.id,email),record=(D.attendance||[]).find(a=>a.id===id),hours=eventHours(e);
  const credit=hours?`<small>${hourLabel(hours)} · Logged automatically at check-in</small>`:"";
  const actions=record?.status==="Present"?`<span class="pill">Checked in</span>`
    :busyEvents.has(id)?`<button class="ghost sm" disabled>Saving…</button>`
    :!D.attendance?`<small>Loading attendance…</small>`
    :!canCheckIn(e)?`<small>Check-in opens at the event start</small>`
    :`${record?.status==="Excused"?`<span class="pill">Excused</span>`:""}${btn(`checkin|${esc(e.id)}`,"Check in","btn sm-btn")}${allowExcused&&!record?btn(`excuse|${esc(e.id)}`,"Mark excused"):""}`;
  return `<div class="event-actions">${credit}<div class="event-controls">${actions}</div></div>`;
}
async function recordAttendance(eventId,status){
  const memberEmail=email,{name,committee}=me,id=checkInId(eventId,memberEmail);
  if(busyEvents.has(id))return;
  busyEvents.add(id);
  const refresh=()=>document.querySelectorAll("[data-event-actions]").forEach(el=>{
    if(el.dataset.eventActions!==eventId)return;
    const e=D.events?.find(e=>e.id===eventId);if(e)el.innerHTML=eventActions(e,{allowExcused:!el.hasAttribute("data-check-in-only")});
  });
  refresh();
  try{
    const result=await runTransaction(db,async tx=>{
      const attendance=doc(db,"attendance",id);
      const [eventSnap,attSnap]=await Promise.all([tx.get(doc(db,"events",eventId)),tx.get(attendance)]);
      if(!eventSnap.exists())throw new Error("This event is no longer available.");
      const e=eventSnap.data(),previous=attSnap.data();
      if(!canCheckIn(e))throw new Error("Check-in opens at the event start.");
      if(previous&&(previous.status==="Present"||status==="Excused"))return null;
      const hours=status==="Present"?eventHours(e):0;
      tx.set(attendance,{eventId,eventTitle:e.title,eventDate:e.start,email:memberEmail,name,status,by:memberEmail,at:serverTimestamp()});
      if(hours)tx.set(doc(db,"hours",`checkin_${id}`),{eventId,project:e.title,hours,committee:committee||"",email:memberEmail,by:memberEmail,byName:name,status:"Approved",at:serverTimestamp()});
      return {hours};
    });
    toast(!result?"Attendance was already recorded.":status==="Excused"?"Marked excused. No hours were logged."
      :result.hours?`Checked in. ${hourLabel(result.hours)} added to your total.`:"Checked in.");
  }catch(x){toast(x.code==="permission-denied"?"Check-in could not be saved. Ask an officer to check the event settings.":x.message)}
  finally{busyEvents.delete(id);refresh()}
}

/* ---------- attendance math ---------- */
function rate(emails){
  const past=D.events.filter(canCheckIn),ids=new Set(past.map(e=>e.id)),em=new Set(emails);
  const rec=D.attendance.filter(a=>em.has(a.email)&&ids.has(a.eventId));
  const ex=rec.filter(a=>a.status==="Excused").length,pr=rec.filter(a=>a.status==="Present").length;
  const den=past.length*emails.length-ex;return den>0?Math.round(100*pr/den):100;
}

/* ---------- views ---------- */
const V={};
const feed=(col,t,s,label,fields,row,can,pre=o=>o)=>()=>{
  main.innerHTML=head(t,s,can()?`<button class="btn" id="new">+ ${label}</button>`:"")+`<div id="l"></div>`;
  if(can())$("#new").onclick=()=>form(label,fields(),o=>add(col,pre(o)));
  need([col],()=>$("#l").innerHTML=D[col].sort((a,b)=>ms(b)-ms(a)).map(x=>card(row(x)+(off()||x.by===email?btn(`del|${col}|${x.id}`,"Delete"):""))).join("")||empty("Nothing here yet."));
};

V.dashboard=()=>{
  main.innerHTML=head("Chapter Dashboard",`Welcome back, ${esc(me.name.split(" ")[0])}.`,`<button class="ghost" id="rf">⟳ Refresh Dashboard</button>`)+`<div id="dashboard-checkins"></div><div class="stats" id="st"></div><div id="dg"></div>`;
  $("#rf").onclick=V.dashboard;
  need(["announcements","events","tasks","hours","attendance","polls","committees"],()=>{
    const mt=D.tasks.filter(t=>t.assignee===email&&t.status!=="Completed");
    const sec=(t,l,go,b)=>card(`<div class="split"><h3>${t}</h3><a href="#${go}">${l}</a></div><hr>${b}`);
    $("#st").innerHTML=stat("Service Hours",sum(D.hours.filter(h=>h.email===email&&h.status==="Approved")).toFixed(1),"Approved Total")
      +stat("Attendance Rate",rate([email])+"%","Chapter Standing")+stat("Open Tasks",mt.length,"Assigned to You")
      +stat("Active Votes",D.polls.filter(p=>p.status==="Open").length,"Ballots Open");
    const recorded=new Set(D.attendance.filter(a=>a.email===email).map(a=>a.eventId));
    const open=D.events.filter(e=>canCheckIn(e)&&!recorded.has(e.id)).sort((a,b)=>eventStart(b)-eventStart(a));
    $("#dashboard-checkins").innerHTML=open.length?`<section class="card dashboard-checkins" aria-labelledby="dashboard-checkins-title">
      <div class="split"><h2 id="dashboard-checkins-title">Ready to check in</h2><a href="#attendance">View attendance</a></div>
      <p>These events have started. Check in to record your attendance.</p>
      ${open.slice(0,5).map(e=>`<div class="ev"><b>${esc(e.title)}</b><small>${eventMeta(e)}</small>${eventActionPanel(e,{allowExcused:false})}</div>`).join("")}
      ${open.length>5?`<p><a href="#attendance">See ${open.length-5} more open check-ins</a></p>`:""}</section>`:"";
    const up=D.events.filter(e=>!canCheckIn(e)).sort((a,b)=>eventStart(a)-eventStart(b)).slice(0,5);
    $("#dg").innerHTML=
      sec("Announcements Feed","View All Announcements","announcements",D.announcements.sort((a,b)=>ms(b)-ms(a)).slice(0,3).map(a=>`<div class="mini"><b>${esc(a.title)}</b> <span class="pill">${esc(a.priority)}</span><p>${esc(a.body)}</p></div>`).join("")||empty("No announcements."))
      +sec("Upcoming Events (Next 5)","View Calendar","calendar",up.map(e=>`<div class="mini"><b>${esc(e.title)}</b><p>${fdt(e.start)} ${e.location?"• "+esc(e.location):""}</p></div>`).join("")||empty("No upcoming events."))
      +sec("My Tasks","View Tasks","tasks",mt.map(t=>`<div class="mini"><b>${esc(t.title)}</b><p>${esc(t.status)} • due ${esc(t.due||"—")}</p></div>`).join("")||empty("No pending tasks assigned."))
      +sec("Committee Updates","All Committees","committees",D.committees.map(c=>`<div class="mini"><b>${esc(c.name)}</b><p>Chair: ${esc(c.chair)}</p></div>`).join("")||empty("No committees yet."));
  },{checkInClock:true});
};

V.announcements=()=>{
  main.innerHTML=head("Announcements","Official chapter directives, pinned notices, and committee alerts.",off()?`<button class="btn" id="new">+ Post</button>`:"")
    +`<div class="bar"><input id="q" placeholder="Search announcements…"><select id="cf"><option value="">All Committees</option>${opts(cnames())}</select></div><div id="l"></div>`;
  const paint=()=>{const q=$("#q").value.toLowerCase(),c=$("#cf").value;
    $("#l").innerHTML=D.announcements.filter(a=>(!c||a.committee===c)&&(a.title+a.body).toLowerCase().includes(q)).sort((a,b)=>ms(b)-ms(a))
      .map(a=>card(`<div class="split"><div><h3>${esc(a.title)}</h3><small>By ${esc(a.byName)} • ${esc(a.committee||"All")} • ${dstr(a)}</small></div><span class="pill ${a.priority==="Urgent"?"hot":""}">${esc(a.priority)}</span></div><hr><p>${esc(a.body)}</p>${off()?btn(`del|announcements|${a.id}`,"Delete"):""}`)).join("")||empty("No announcements yet.")};
  $("#q").oninput=$("#cf").onchange=paint;
  if(off())$("#new").onclick=()=>form("New announcement",[{k:"title",l:"Title"},{k:"body",l:"Message",t:"area"},{k:"committee",l:"Audience",o:["All",...cnames()]},{k:"priority",l:"Priority",o:["Normal","Important","Urgent"]}],o=>add("announcements",o));
  need(["announcements"],paint);
};

/* ---------- chat attachments ---------- */
const MAX_IMG=5*1024*1024,MAX_VID=25*1024*1024;
const loadImg=file=>new Promise((res,rej)=>{
  const img=new Image(),u=URL.createObjectURL(file);
  img.onload=()=>{URL.revokeObjectURL(u);res(img)};
  img.onerror=()=>{URL.revokeObjectURL(u);rej(new Error("That image could not be read."))};
  img.src=u;
});
async function shrinkImage(file,max=1600,quality=.82){
  if(file.type==="image/gif")return file;
  const img=await loadImg(file),w=img.naturalWidth,h=img.naturalHeight,scale=Math.min(1,max/Math.max(w,h));
  if(scale===1&&file.size<=1.5*1024*1024)return file;
  const c=document.createElement("canvas");
  c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));
  c.getContext("2d").drawImage(img,0,0,c.width,c.height);
  const blob=await new Promise(r=>c.toBlob(r,"image/jpeg",quality));
  return blob?new File([blob],file.name.replace(/\.[^.]+$/,"")+".jpg",{type:"image/jpeg"}):file;
}
async function uploadChatMedia(file,onProgress){
  const kind=file.type.startsWith("video/")?"video":"image";
  if(demo){
    for(const pct of [30,70,100]){await new Promise(r=>setTimeout(r,140));onProgress(pct)}
    const url=kind==="video"||file.size>900000?URL.createObjectURL(file):await new Promise(res=>{
      const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>res(URL.createObjectURL(file));r.readAsDataURL(file)});
    return {url,kind,name:file.name,size:file.size,provider:"cloudinary",id:`demo/${Date.now()}`};
  }
  const body=new FormData();
  body.append("file",file);
  body.append("upload_preset",mediaConfig.preset);
  const json=await new Promise((res,rej)=>{
    const xhr=new XMLHttpRequest();
    xhr.open("POST",`https://api.cloudinary.com/v1_1/${encodeURIComponent(mediaConfig.cloud)}/auto/upload`);
    xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress(Math.round(100*e.loaded/e.total))};
    xhr.onload=()=>{
      let data={};
      try{data=JSON.parse(xhr.responseText)}catch{}
      if(xhr.status>=200&&xhr.status<300&&data.secure_url)res(data);
      else rej(new Error(data.error?.message||`Upload failed (${xhr.status}). Check the upload preset.`));
    };
    xhr.onerror=()=>rej(new Error("Upload failed. Check your connection and the Cloudinary settings in firebase-config.js."));
    xhr.send(body);
  });
  const out=json.resource_type==="video"?"video":"image";
  const url=out==="image"?json.secure_url.replace("/upload/","/upload/f_auto,q_auto,w_1600,c_limit/"):json.secure_url;
  return {url,kind:out,name:(json.original_filename||file.name).slice(0,120),size:json.bytes||file.size,provider:"cloudinary",id:json.public_id};
}
// Unsigned browser uploads cannot be deleted from Cloudinary, so removing a
// message removes the record only; the file stays until pruned in the console.
const removeDoc=(col,id)=>deleteDoc(doc(db,col,id));
let chatFile=null,chatBusy=false;
V.chat=()=>{
  main.innerHTML=head("General Chat","Chapter-wide brotherhood communication.",`<input id="q" placeholder="Search messages…" style="width:220px">`)
    +`<div class="chat"><div id="msgs"></div><div id="stage" class="stage" hidden></div><form id="f"><button type="button" class="ghost att" id="att"${mediaReady?"":" disabled"} title="${mediaReady?"Add a photo or video":"Add a free Cloudinary cloud name and preset to enable photos and videos"}">📎</button><input type="file" id="af" accept="image/*,video/*" hidden><input id="m" placeholder="Message the chapter…" autocomplete="off"><button class="btn" id="send">Send</button></form></div>`
    +(mediaReady?"":`<p class="note">Photos and videos are off until a free Cloudinary cloud name and unsigned upload preset are added to <code>firebase-config.js</code> — see the readme.</p>`);
  const media=m=>!m?"":m.kind==="video"
    ?`<video class="att-vid" src="${esc(m.url)}" controls preload="metadata" playsinline></video>`
    :`<a href="${esc(m.url)}" target="_blank" rel="noopener"><img class="att-img" src="${esc(m.url)}" alt="${esc(m.name||"Photo")}" loading="lazy"></a>`;
  const paint=()=>{const q=$("#q").value.toLowerCase(),el=$("#msgs");
    el.innerHTML=D.chat.filter(m=>(m.text||"").toLowerCase().includes(q)).sort((a,b)=>ms(a)-ms(b))
      .map(m=>`<div class="msg ${m.by===email?"me":""}"><small>${esc(m.byName)} • ${new Date(ms(m)).toLocaleTimeString([],{timeStyle:"short"})}${off()?btn(`del|chat|${m.id}`,"×","x"):""}</small>${m.text?`<p>${esc(m.text)}</p>`:""}${media(m.media)}</div>`).join("")||empty("No messages yet. Say hello.");
    el.scrollTop=el.scrollHeight};
  const stage=()=>{
    const el=$("#stage");
    if(!chatFile){el.hidden=true;el.innerHTML="";return}
    const vid=chatFile.type.startsWith("video/");
    el.hidden=false;
    el.innerHTML=`<span class="chip-file">${vid?"🎬":"🖼"}<b>${esc(chatFile.name)}</b><small>${(chatFile.size/1048576).toFixed(1)} MB</small></span><button type="button" class="x" id="unstage" aria-label="Remove attachment">×</button><span class="note" id="prog"></span>`;
    $("#unstage").onclick=()=>{chatFile=null;stage()};
  };
  stage();
  if(mediaReady){
    $("#att").onclick=()=>$("#af").click();
    $("#af").onchange=e=>{
      const f=e.target.files?.[0];e.target.value="";
      if(!f)return;
      if(!/^(image|video)\//.test(f.type))return toast("Choose a photo or video.");
      if(f.type.startsWith("video/")&&f.size>MAX_VID)return toast("That video is larger than 25 MB.");
      if(f.type.startsWith("image/")&&f.size>25*1024*1024)return toast("That photo is larger than 25 MB.");
      chatFile=f;stage();
    };
  }
  $("#q").oninput=paint;
  $("#f").onsubmit=async e=>{
    e.preventDefault();
    if(chatBusy)return;
    const text=$("#m").value.trim();
    if(!text&&!chatFile)return;
    chatBusy=true;$("#send").disabled=true;
    try{
      let m=null;
      if(chatFile){
        let f=chatFile,prog=$("#prog");
        if(f.type.startsWith("image/")){if(prog)prog.textContent="Preparing…";f=await shrinkImage(f)}
        if(f.type.startsWith("image/")&&f.size>MAX_IMG)throw new Error("That photo is still over 5 MB after resizing. Try a smaller image.");
        if(prog)prog.textContent="Uploading 0%…";
        m=await uploadChatMedia(f,pct=>{const p=$("#prog");if(p)p.textContent=`Uploading ${pct}%…`});
      }
      await add("chat",{text,...(m?{media:m}:{})});
      $("#m").value="";chatFile=null;stage();
    }catch(x){
      toast(x.message);
    }finally{chatBusy=false;$("#send").disabled=false}
  };
  need(["chat"],paint);
};

const eventMeta=e=>`${fdt(e.start)}${e.location?" • "+esc(e.location):""}${e.committee&&e.committee!=="All"?" • "+esc(e.committee):""}`;
const eventActionPanel=(e,{allowExcused=true}={})=>`<div data-event-actions="${esc(e.id)}"${allowExcused?"":" data-check-in-only"}>${eventActions(e,{allowExcused})}</div>`;
function eventDetails(id){
  const e=D.events?.find(e=>e.id===id);if(!e)return toast("This event is no longer available.");
  const d=$("#dlg");
  d.innerHTML=`<h2 id="event-title">${esc(e.title)}</h2><p><small>${eventMeta(e)}</small></p>${eventActionPanel(e)}<form method="dialog" class="row"><button class="ghost">Close</button></form>`;
  d.setAttribute("aria-labelledby","event-title");
  d.addEventListener("close",()=>d.removeAttribute("aria-labelledby"),{once:true});
  d.showModal();
}
let cm=new Date(),cmode="month";
V.calendar=()=>{
  main.innerHTML=head("Chapter Calendar","Meetings, service projects, deadlines, and brotherhood events.",`<div class="seg">${["month","week","agenda"].map(m=>`<button class="${m===cmode?"on":""}" data-m="${m}">${m[0].toUpperCase()+m.slice(1)}</button>`).join("")}</div>`)
    +(off()?`<p><button class="btn" id="new">+ Add event</button></p>`:"")
    +`<div class="card"><div class="split nav"><button class="ghost" id="pv" aria-label="Previous">‹</button><h2 id="ml"></h2><button class="ghost" id="nx" aria-label="Next">›</button></div><div id="cal"></div></div>`;
  document.querySelectorAll("[data-m]").forEach(b=>b.onclick=()=>{cmode=b.dataset.m;V.calendar()});
  const step=n=>{cmode==="week"?cm.setDate(cm.getDate()+7*n):cm.setMonth(cm.getMonth()+n,1);V.calendar()};
  $("#pv").onclick=()=>step(-1);$("#nx").onclick=()=>step(1);
  if(off())$("#new").onclick=()=>form("Add event",[{k:"title",l:"Title"},{k:"start",l:"Starts",t:"datetime-local"},{k:"location",l:"Location",r:false},{k:"committee",l:"Committee",o:["All",...cnames()]},{k:"serviceHours",l:"Service hours per check-in (0 for non-service events)",t:"number",max:24,v:0}],
    o=>add("events",{...o,startsAt:new Date(o.start),serviceHours:Number(o.serviceHours)}));
  const line=e=>`<div class="ev"><b>${esc(e.title)}</b><small>${eventMeta(e)}</small>${eventActionPanel(e)}${off()?btn(`del|events|${esc(e.id)}`,"Delete"):""}</div>`;
  need(["events","attendance"],()=>{
    const ev=D.events.slice().sort((a,b)=>eventStart(a)-eventStart(b)),y=cm.getFullYear(),m=cm.getMonth(),today=new Date().toLocaleDateString("sv");
    const modal=$("#dlg[open] [data-event-actions]");
    if(modal){const e=ev.find(e=>e.id===modal.dataset.eventActions);modal.innerHTML=e?eventActions(e):"<small>This event is no longer available.</small>"}
    if(cmode==="month"){
      $("#ml").textContent=cm.toLocaleString([],{month:"long",year:"numeric"});
      let h=`<div class="grid">${[..."SMTWTFS"].map(d=>`<b>${d}</b>`).join("")}`+"<i></i>".repeat(new Date(y,m,1).getDay());
      for(let d=1;d<=new Date(y,m+1,0).getDate();d++){
        const k=`${y}-${String(m+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
        h+=`<div class="day${k===today?" today":""}"><span>${d}</span>${ev.filter(e=>e.start?.startsWith(k)).map(e=>`<button class="day-event" data-a="event|${esc(e.id)}" title="${esc(e.title)}">${esc(e.title)}</button>`).join("")}</div>`}
      $("#cal").innerHTML=h+"</div>";
    }else{
      let list=ev;
      if(cmode==="week"){const s=new Date(cm);s.setDate(s.getDate()-s.getDay());const e=new Date(s);e.setDate(e.getDate()+7);
        const a=s.toLocaleDateString("sv"),b=e.toLocaleDateString("sv");list=ev.filter(x=>x.start.slice(0,10)>=a&&x.start.slice(0,10)<b);
        $("#ml").textContent="Week of "+s.toLocaleDateString([],{month:"short",day:"numeric"})}
      else{list=[...ev.filter(e=>!canCheckIn(e)),...ev.filter(canCheckIn).reverse()];$("#ml").textContent="Event Agenda";$("#pv").style.visibility=$("#nx").style.visibility="hidden"}
      $("#cal").innerHTML=list.map(line).join("")||empty("No events.");
    }
  },{checkInClock:true});
};

let tf="All";
V.tasks=()=>{
  const S=["Not Started","In Progress","Blocked","Completed"];
  main.innerHTML=head("Tasks & Action Items","Track chapter assignments, committee deliverables, and due dates.",off()?`<button class="btn" id="new">+ New task</button>`:"")
    +`<div class="chips">${["All",...S].map(s=>`<button class="${s===tf?"on":""}" data-f="${s}">${s}</button>`).join("")}</div><div id="l"></div>`;
  document.querySelectorAll("[data-f]").forEach(b=>b.onclick=()=>{tf=b.dataset.f;V.tasks()});
  if(off())$("#new").onclick=()=>form("New task",[{k:"title",l:"Task"},{k:"assignee",l:"Assignee email",t:"email"},{k:"due",l:"Due date",t:"date"},{k:"status",l:"Status",o:S}],o=>add("tasks",{...o,assignee:o.assignee.toLowerCase()}));
  need(["tasks"],()=>$("#l").innerHTML=D.tasks.filter(t=>tf==="All"||t.status===tf).sort((a,b)=>(a.due||"9")>(b.due||"9")?1:-1)
    .map(t=>card(`<div class="split"><div><h3>${esc(t.title)}</h3><small>${esc(t.assignee)} • due ${esc(t.due||"—")}</small></div>${off()||t.assignee===email?`<select style="width:auto" data-a="set|tasks|${t.id}|status">${S.map(s=>`<option${s===t.status?" selected":""}>${s}</option>`).join("")}</select>`:`<span class="pill">${esc(t.status)}</span>`}</div>${off()?btn(`del|tasks|${t.id}`,"Delete"):""}`)).join("")||empty("No tasks here."));
};

V.committees=feed("committees","Committees","Service, Social, Recruitment, and operational committees.","Add Committee",
  ()=>[{k:"name",l:"Name"},{k:"chair",l:"Chair (email)",t:"email"},{k:"desc",l:"Description",t:"area"}],
  x=>`<h3>${esc(x.name)}</h3><small>Chair: ${esc(x.chair)}</small><p>${esc(x.desc)}</p>`,off);

V.prayers=feed("prayers","Prayer Requests","Lift up brothers, families, and intentions in faith.","Submit Request",
  ()=>[{k:"text",l:"Request",t:"area"},{k:"who",l:"Share as",o:["My name","Anonymous"]}],
  x=>`<p>${esc(x.text)}</p><small>${esc(x.byName)} • ${dstr(x)}</small>`,()=>true,
  o=>({text:o.text,byName:o.who==="Anonymous"?"Anonymous":me.name}));

V.hours=()=>{
  main.innerHTML=head("Service Hours","Log community service and verify chapter impact.",`<button class="btn" id="new">+ Log Hours</button>`)
    +`<div class="stats" id="st"></div><div class="card tw"><table><thead><tr><th>Date</th><th>Member</th><th>Project</th><th>Hours</th><th>Status</th><th></th></tr></thead><tbody id="tb"></tbody></table></div>`;
  $("#new").onclick=()=>form("Log hours",[{k:"project",l:"Project"},{k:"hours",l:"Hours",t:"number"}],o=>add("hours",{project:o.project,hours:+o.hours,committee:me.committee||"",email,status:"Pending"}));
  need(["hours"],()=>{
    const a=D.hours.filter(h=>h.status==="Approved");
    $("#st").innerHTML=stat("Personal Hours",sum(a.filter(h=>h.email===email)).toFixed(1))+stat("Committee Hours",sum(a.filter(h=>me.committee&&h.committee===me.committee)).toFixed(1))+stat("Organization Total",sum(a).toFixed(1));
    $("#tb").innerHTML=D.hours.sort((x,y)=>ms(y)-ms(x)).map(h=>`<tr><td>${dstr(h)}</td><td>${esc(h.byName)}</td><td>${esc(h.project)}</td><td>${esc(h.hours)}</td><td><span class="pill">${esc(h.status)}</span></td><td>${off()&&h.status==="Pending"?btn(`set|hours|${h.id}|status|Approved`,"Approve")+btn(`set|hours|${h.id}|status|Rejected`,"Reject"):""}</td></tr>`).join("")||`<tr><td colspan="6">${empty("No hours logged yet.")}</td></tr>`;
  });
};

V.attendance=()=>{
  main.innerHTML=head("Attendance","Check in to events and view your chapter’s attendance.",`<a class="ghost" href="#calendar">View calendar</a>`)
    +`<div class="stats" id="st"></div><section class="card" aria-labelledby="checkins-title"><h2 id="checkins-title">Event check-in</h2><div id="checkins"><p class="empty">Loading events…</p></div></section><div class="card tw"><table><thead><tr><th>Event</th><th>Date</th><th>Member</th><th>Status</th></tr></thead><tbody id="tb"></tbody></table></div>`;
  need(["attendance","events","roster"],()=>{
    const act=D.roster.filter(r=>r.status==="active");
    $("#st").innerHTML=stat("Personal %",rate([email])+"%")+stat("Committee %",rate(act.filter(r=>me.committee&&r.committee===me.committee).map(r=>r.id))+"%")+stat("Chapter %",rate(act.map(r=>r.id))+"%");
    $("#checkins").innerHTML=D.events.filter(canCheckIn).sort((a,b)=>eventStart(b)-eventStart(a))
      .map(e=>`<div class="ev"><b>${esc(e.title)}</b><small>${eventMeta(e)}</small>${eventActionPanel(e)}</div>`).join("")||empty("No events are open for check-in. Check the calendar for upcoming events.");
    $("#tb").innerHTML=D.attendance.sort((a,b)=>a.eventDate<b.eventDate?1:-1).map(a=>`<tr><td>${esc(a.eventTitle)}</td><td>${esc((a.eventDate||"").slice(0,10))}</td><td>${esc(a.name)}</td><td><span class="pill">${esc(a.status)}</span></td></tr>`).join("")||`<tr><td colspan="4">${empty("No check-ins yet.")}</td></tr>`;
  },{checkInClock:true});
};

async function fill(p){
  const el=$("#p-"+p?.id);if(!p||!el)return;
  let all=[],mine=null;
  try{
    if(off()){all=(await getDocs(collection(db,"polls",p.id,"ballots"))).docs.map(d=>d.data());mine=all.find(b=>b.email===email)}
    else{const s=await getDoc(doc(db,"polls",p.id,"ballots",email));mine=s.exists()?s.data():null}
  }catch(x){toast(x.message)}
  el.innerHTML=p.options.map((o,i)=>{const n=all.filter(b=>b.choice===i).length;
    return `<div class="opt">${p.status==="Open"&&!mine?btn(`vote|${p.id}|${i}`,esc(o),"ghost"):`<span>${esc(o)}${mine?.choice===i?" ✓":""}</span>`}${off()?`<small>${n} vote${n===1?"":"s"}</small>`:""}</div>`}).join("")
    +(mine?`<small>Your vote is recorded.</small>`:"");
}
V.voting=()=>{
  main.innerHTML=head("Voting Center","Officer elections, constitutional amendments, and chapter polls.",off()?`<button class="btn" id="new">+ New poll</button>`:"")+`<div id="l"></div>`;
  if(off())$("#new").onclick=()=>form("New poll",[{k:"question",l:"Question"},{k:"options",l:"Options (comma separated)"}],o=>add("polls",{question:o.question,options:o.options.split(",").map(s=>s.trim()).filter(Boolean),status:"Open"}));
  need(["polls"],()=>{
    const ps=D.polls.sort((a,b)=>ms(b)-ms(a));
    $("#l").innerHTML=ps.map(p=>card(`<div class="split"><h3>${esc(p.question)}</h3><span class="pill">${esc(p.status)}</span></div><hr><div id="p-${p.id}"></div>${off()?(p.status==="Open"?btn(`set|polls|${p.id}|status|Closed`,"Close poll"):"")+btn(`del|polls|${p.id}`,"Delete"):""}`)).join("")||empty("No ballots yet.");
    ps.forEach(fill);
  });
};

V.recognition=feed("recognition","Recognition Wall","Celebrating Brother of the Month, service milestones, and leadership.","Add Recognition",
  ()=>[{k:"title",l:"Award"},{k:"name",l:"Brother"},{k:"note",l:"Why",t:"area"}],
  x=>`<h3>${esc(x.title)}</h3><b>${esc(x.name)}</b><p>${esc(x.note)}</p>`,off);

V.directory=()=>{
  main.innerHTML=head("Member Directory","Searchable roster of active brothers, officers, and committees.",adm()?`<button class="btn" id="new">+ Add member</button>`:"")
    +`<div class="bar"><input id="q" placeholder="Search by name…"><select id="cf"><option value="">All Committees</option>${opts(cnames())}</select><select id="rf"><option value="">All Roles</option>${opts(["member","officer","admin"])}</select><input id="gy" placeholder="Grad Year" inputmode="numeric"><select id="sf">${opts(["active","inactive"])}</select></div><div id="l"></div><div id="rq"></div>`;
  const paint=()=>{const q=$("#q").value.toLowerCase(),c=$("#cf").value,r=$("#rf").value,g=$("#gy").value.trim(),s=$("#sf").value;
    $("#l").innerHTML=D.roster.filter(m=>(m.name||"").toLowerCase().includes(q)&&(!c||m.committee===c)&&(!r||m.role===r)&&(!g||String(m.gradYear)===g)&&m.status===s)
      .sort((a,b)=>(a.name||"")>(b.name||"")?1:-1)
      .map(m=>card(`<div class="split"><div><h3>${esc(m.name)}</h3><small>${esc(m.id)}${m.committee?" • "+esc(m.committee):""}${m.phone?" • "+esc(m.phone):""}${m.gradYear?" • Class of "+esc(m.gradYear):""}</small></div><span class="pill">${esc(m.role)}</span></div>`)).join("")||empty("No members match.");
    if(adm())$("#rq").innerHTML=(D.accessRequests||[]).length?`<h2>Access requests</h2>`+D.accessRequests.map(q=>card(`<div class="split"><div><h3>${esc(q.name)}</h3><small>${esc(q.id)}</small></div>${btn(`approve|${q.id}|`,"Approve","btn sm-btn")}${btn(`del|accessRequests|${q.id}`,"Deny")}</div>`)).join(""):""};
  ["#q","#gy"].forEach(s=>$(s).oninput=paint);["#cf","#rf","#sf"].forEach(s=>$(s).onchange=paint);
  if(adm())$("#new").onclick=()=>form("Add or update member",[{k:"email",l:"Google email",t:"email"},{k:"name",l:"Name"},{k:"role",l:"Role",o:["member","officer","admin"]},{k:"committee",l:"Committee",o:["",...cnames()]},{k:"gradYear",l:"Grad year",r:false},{k:"status",l:"Status",o:["active","inactive"]}],
    o=>setDoc(doc(db,"roster",o.email.toLowerCase()),{name:o.name,role:o.role,committee:o.committee,gradYear:o.gradYear,status:o.status}));
  need(adm()?["roster","accessRequests"]:["roster"],paint);
};

/* ---------- settings ---------- */
const THEME_KEY="kht-theme",THEMES=[["system","System"],["light","Light"],["dark","Dark"]],THEME_VALUES=THEMES.map(t=>t[0]);
// The roster document is the source of truth; localStorage only caches the last
// choice so the page can paint the right theme before Firestore answers.
const cachedTheme=()=>{try{const p=localStorage.getItem(THEME_KEY);return THEME_VALUES.includes(p)?p:"system"}catch{return "system"}};
const paintTheme=p=>{document.documentElement.dataset.theme=p==="dark"||(p==="system"&&matchMedia("(prefers-color-scheme: dark)").matches)?"dark":"light"};
let themeChoice=cachedTheme();
const setTheme=p=>{
  themeChoice=THEME_VALUES.includes(p)?p:"system";
  paintTheme(themeChoice);
  try{localStorage.setItem(THEME_KEY,themeChoice)}catch{}
};
setTheme(themeChoice);

/* ---------- free push (Firebase Cloud Messaging) ---------- */
const PUSH_KEY="kht-push";
const pushOn=()=>{try{return !!localStorage.getItem(PUSH_KEY)}catch{return false}};
const pushSupported=()=>!!pushConfig.vapidKey&&"Notification" in window&&"serviceWorker" in navigator
  &&(location.protocol==="https:"||["localhost","127.0.0.1"].includes(location.hostname));
async function messagingClient(){
  const m=await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js");
  return {m,msg:m.getMessaging(auth.app)};
}
async function enablePush(){
  if(!pushSupported())throw new Error("Web push is not set up yet — add a free Firebase VAPID key to firebase-config.js.");
  if((await Notification.requestPermission())!=="granted")throw new Error("Notifications were not allowed for this site.");
  const reg=await navigator.serviceWorker.register("./firebase-messaging-sw.js",{scope:"./"});
  await navigator.serviceWorker.ready;
  const {m,msg}=await messagingClient();
  const token=await m.getToken(msg,{vapidKey:pushConfig.vapidKey,serviceWorkerRegistration:reg});
  if(!token)throw new Error("This browser did not return a push token.");
  await setDoc(doc(db,"pushSubs",token),{email,name:me.name,at:serverTimestamp()});
  try{localStorage.setItem(PUSH_KEY,token)}catch{}
  m.onMessage(msg,payload=>{const n=payload.notification;if(n?.title)toast(n.title)});
}
async function disablePush(){
  const token=pushOn();
  if(token)try{await deleteDoc(doc(db,"pushSubs",token))}catch{}
  try{const {m,msg}=await messagingClient();await m.deleteToken(msg)}catch{}
  try{localStorage.removeItem(PUSH_KEY)}catch{}
}
// Signing out also drops this device's subscription so alerts stop arriving.
const logout=async()=>{if(pushOn())await disablePush();signOut(auth)};

V.settings=()=>{
  const pref=themeChoice;
  const perm=(()=>{try{return Notification.permission}catch{return "denied"}})();
  const pushState=pushOn();
  main.innerHTML=head("Settings","Appearance, notifications, and account options.")
    +card(`<h3>Appearance</h3><p class="note">Saved to your account, so it follows you to any device. System follows your device's light or dark setting.</p><div class="seg" id="thm" role="group" aria-label="Theme">${THEMES.map(([v,l])=>`<button class="${pref===v?"on":""}" data-thm="${v}" aria-pressed="${pref===v}">${l}</button>`).join("")}</div>`)
    +card(`  <h3>Push notifications</h3><p class="note">Free alerts in this browser for new chat messages, announcements, and events starting soon.</p>`
      +(!pushConfig.vapidKey?`<p class="note">Not configured yet — add a free Firebase web push key (<code>vapidKey</code>) to <code>firebase-config.js</code> and reload. See the readme.</p>`
        :!pushSupported()?`<p class="note">This browser cannot receive web push; it needs HTTPS, service workers, and notifications.</p>`
        :perm==="denied"?`<p class="note">Notifications are blocked for this site. Allow them in your browser's site settings, then reload this page.</p>`
        :`<div class="acts"><button class="ghost" id="pu">${pushState?"Turn off on this device":"Enable on this device"}</button><span class="pill">${pushState?"On":"Off"}</span></div><p class="note">On iPhone, add the portal to your home screen first: Safari only delivers web push to installed apps.</p>`))
    +card(`<h3>Email notifications</h3><label class="chk"><input type="checkbox" id="nt"${me.notify!==false?" checked":""}> Email me announcements and event reminders</label><p class="note">Sent by the chapter's notification job, so no member sees another's address.</p>`)
    +card(`<h3>Help &amp; feedback</h3><p class="note">Something broken, or an idea for the portal? Send a report to whoever maintains it — it goes to a private form, not to the chapter chat.</p><div class="acts"><a class="ghost" href="https://forms.gle/pCiqfvAxJLsv77m17" target="_blank" rel="noopener noreferrer">Report a bug</a></div>`)
    +card(`<h3>Account</h3><p><b>${esc(me.name)}</b><br><small>${esc(email)} • ${esc(me.role||"member")}</small></p><div class="acts"><a class="ghost" href="#profile">Edit profile</a><button class="ghost" id="so2">Sign out</button></div>`);
  $("#thm").querySelectorAll("[data-thm]").forEach(b=>b.onclick=async()=>{
    const p=b.dataset.thm,text=b.textContent;
    setTheme(p);V.settings();
    try{await updateDoc(doc(db,"roster",email),{theme:p});me.theme=p;toast(p==="system"?"Theme follows your system setting.":`${text} theme saved to your account.`)}
    catch(x){toast(x.code==="permission-denied"?"Applied in this browser only. Publish the updated Firestore rules to save it to your account.":x.message)}
  });
  $("#nt").onchange=async e=>{const v=e.target.checked;try{await updateDoc(doc(db,"roster",email),{notify:v});me.notify=v;toast(v?"Email notifications on.":"Email notifications off.")}catch(x){toast(x.message);e.target.checked=!v}};
  const pu=$("#pu");
  if(pu)pu.onclick=async()=>{
    pu.disabled=true;
    try{
      if(pushOn()){await disablePush();toast("Push notifications are off on this device.")}
      else{await enablePush();toast("Push notifications are on for this device.")}
      V.settings();
    }catch(x){toast(x.message);pu.disabled=false}
  };
  $("#so2").onclick=logout;
};
matchMedia("(prefers-color-scheme: dark)").addEventListener("change",()=>{if(themeChoice==="system")paintTheme("system")});

/* ---------- admin panel ---------- */
let ap={q:"",sel:""};
const byName=(a,b)=>(a.name||a.id||"").localeCompare(b.name||b.id||"");
const hoursFor=id=>(D.hours||[]).filter(h=>h.email===id).sort((a,b)=>ms(b)-ms(a));
const attFor=id=>(D.attendance||[]).filter(a=>a.email===id).sort((a,b)=>ms(b)-ms(a));
const linkHours=a=>(D.hours||[]).find(h=>h.id===`checkin_${a.id}`);
const entr=(n,w)=>`${n} ${w}${n===1?"":"ies"}`;
async function delHours(h){
  if(!h)return toast("That service-hour entry is no longer available.");
  if(!confirm(`Remove ${h.hours} hour${+h.hours===1?"":"s"} logged for “${h.project||"this entry"}”?`))return;
  try{await deleteDoc(doc(db,"hours",h.id));toast("Service hours removed.")}catch(x){toast(x.message)}
}
async function delAttendance(a){
  if(!a)return toast("That attendance record is no longer available.");
  const linked=linkHours(a),what=a.status==="Present"?"check-in":"excused mark";
  if(!confirm(`Remove ${a.name||a.email}’s ${what} for “${a.eventTitle}”${linked?` and the ${hourLabel(+linked.hours)} it logged`:``}?`))return;
  try{
    if(linked)await deleteDoc(doc(db,"hours",linked.id));
    await deleteDoc(doc(db,"attendance",a.id));
    toast(linked?"Check-in and its service hours were removed.":"Attendance removed.")
  }catch(x){toast(x.message)}
}
async function delAllHours(id){
  const rows=hoursFor(id);
  if(!rows.length)return toast("No service hours to remove.");
  if(!confirm(`Remove all ${entr(rows.length,"service-hour entry")} for ${id}?`))return;
  try{await Promise.all(rows.map(r=>deleteDoc(doc(db,"hours",r.id))));toast(`Removed ${entr(rows.length,"service-hour entry")}.`)}catch(x){toast(x.message)}
}
async function delAllAttendance(id){
  const rows=attFor(id);
  if(!rows.length)return toast("No attendance to remove.");
  const linked=rows.map(linkHours).filter(Boolean);
  if(!confirm(`Remove all ${entr(rows.length,"attendance record")} for ${id}${linked.length?` and ${entr(linked.length,"linked service-hour entry")}`:``}?`))return;
  try{
    await Promise.all([...linked.map(h=>deleteDoc(doc(db,"hours",h.id))),...rows.map(a=>deleteDoc(doc(db,"attendance",a.id)))]);
    toast(`Removed ${entr(rows.length,"attendance record")}.`)
  }catch(x){toast(x.message)}
}
V.admin=()=>{
  if(!adm())return;
  main.innerHTML=head("Admin Panel","Change roles and access, edit member profiles, and remove service hours or attendance.",`<span class="pill">Administrator</span>`)
    +`<div class="admin"><aside class="card admin-list"><h3>Members</h3><input id="aq" type="search" placeholder="Search name or email…" aria-label="Search members"><div id="al"></div></aside><div id="ap"></div></div>`;
  const search=$("#aq");search.value=ap.q;
  search.oninput=()=>{ap.q=search.value;paint()};
  need(["roster","hours","attendance"],()=>{
    if(!D.roster.some(m=>m.id===ap.sel))ap.sel=(D.roster.slice().sort(byName)[0]||{}).id||"";
    paint();
  });
  function paint(){
    const term=ap.q.trim().toLowerCase();
    const list=D.roster.filter(m=>(m.name||"").toLowerCase().includes(term)||m.id.toLowerCase().includes(term)).sort(byName);
    $("#al").innerHTML=list.map(m=>`<button type="button" class="a-row${m.id===ap.sel?" on":""}" data-m="${esc(m.id)}"><span>${esc(m.name||m.id)}</span><small>${esc(m.role||"member")} • ${esc(m.status||"active")}</small></button>`).join("")||empty("No members match.");
    $("#al").querySelectorAll("[data-m]").forEach(b=>b.onclick=()=>{ap.sel=b.dataset.m;paint()});
    const m=D.roster.find(x=>x.id===ap.sel),panel=$("#ap");
    if(!m){panel.innerHTML=card(empty("Select a member to manage."));return}
    const self=m.id===email,h=hoursFor(m.id),att=attFor(m.id),approved=sum(h.filter(x=>x.status==="Approved")),role=m.role||"member",st=m.status||"active";
    const hourRows=h.map(x=>`<tr><td>${dstr(x)}</td><td>${esc(x.project)}</td><td>${esc(x.hours)}</td><td><span class="pill">${esc(x.status)}</span></td><td>${btn(`adh|${esc(x.id)}`,"Remove")}</td></tr>`).join("");
    const attRows=att.map(a=>`<tr><td>${esc(a.eventTitle)}</td><td>${esc((a.eventDate||"").slice(0,10))}</td><td><span class="pill">${esc(a.status)}</span></td><td>${btn(`ada|${esc(a.id)}`,"Remove")}</td></tr>`).join("");
    panel.innerHTML=card(`<div class="split"><div><h2>${esc(m.name||m.id)}</h2><small>${esc(m.id)}${m.committee?" • "+esc(m.committee):""}${m.gradYear?" • Class of "+esc(m.gradYear):""}</small></div><span class="pill">${esc(role)}</span></div><div class="acts"><button class="ghost sm" id="aedit">✎ Edit profile</button></div>`)
      +card(`<h3>Role &amp; access</h3>${self?`<p class="note">This is your own account. Another administrator must change your role or access.</p>`:""}
        <div class="frow"><label class="fl"><span>Role</span><select data-a="set|roster|${esc(m.id)}|role"${self?" disabled":""}>${["member","officer","admin"].map(r=>`<option${r===role?" selected":""}>${r}</option>`).join("")}</select></label>
        <label class="fl"><span>Access</span><select data-a="set|roster|${esc(m.id)}|status"${self?" disabled":""}>${["active","inactive"].map(s=>`<option${s===st?" selected":""}>${s}</option>`).join("")}</select></label></div>
        <small>Changes apply immediately. Inactive members cannot sign in to the portal.</small>`)
      +card(`<div class="split"><h3>Service hours</h3><span class="pill">${approved.toFixed(1)} approved</span></div><div class="tw"><table><thead><tr><th>Date</th><th>Project</th><th>Hours</th><th>Status</th><th></th></tr></thead><tbody>${hourRows||`<tr><td colspan="5">${empty("No service hours logged.")}</td></tr>`}</tbody></table></div>${h.length?`<div class="acts">${btn(`adhh|${esc(m.id)}`,"Remove all hours")}</div>`:""}`)
      +card(`<div class="split"><h3>Attendance</h3><span class="pill">${att.length} record${att.length===1?"":"s"}</span></div><div class="tw"><table><thead><tr><th>Event</th><th>Date</th><th>Status</th><th></th></tr></thead><tbody>${attRows||`<tr><td colspan="4">${empty("No attendance recorded.")}</td></tr>`}</tbody></table></div>${att.length?`<div class="acts">${btn(`adaa|${esc(m.id)}`,"Remove all attendance")}</div>`:""}<p class="note">Removing a check-in also removes the service hours it logged.</p>`);
    $("#aedit").onclick=()=>form(`Edit ${m.name||m.id}`, [
      {k:"name",l:"Name",v:m.name||""},{k:"phone",l:"Phone number",t:"tel",r:false,v:m.phone||""},
      {k:"committee",l:"Committee",o:["",...cnames()],v:m.committee||""},{k:"gradYear",l:"Grad year",r:false,v:m.gradYear||""}],
      o=>updateDoc(doc(db,"roster",m.id),{name:o.name.trim(),phone:o.phone.trim(),committee:o.committee,gradYear:o.gradYear.trim()}));
  }
};

/* ---------- profile ---------- */
const avatar=(big="")=>me.photo?`<img class="av ${big}" src="${esc(me.photo)}" alt="">`:`<span class="av ${big}">${esc(me.name[0])}</span>`;
function resize(file,px=160){
  return new Promise((res,rej)=>{
    const img=new Image(),u=URL.createObjectURL(file);
    img.onload=()=>{const side=Math.min(img.width,img.height),c=document.createElement("canvas");
      c.width=c.height=px;c.getContext("2d").drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,px,px);
      URL.revokeObjectURL(u);res(c.toDataURL("image/jpeg",.8))};
    img.onerror=()=>rej(new Error("Could not read that image."));img.src=u})}
V.profile=()=>{
  main.innerHTML=head("Member Profile","Personal record, committee memberships, and notification settings.",`<button class="ghost" id="ed">✎ Edit Profile</button>`)
    +`<div class="prof"><div class="card pc">${avatar("big")}<h2>${esc(me.name)}</h2><span class="pill">${esc(me.role)}</span><p>${esc(email)}</p><p>${me.phone?esc(me.phone):"No phone listed"}</p><button class="ghost" id="up">📷 Upload Photo</button><input type="file" id="ph" accept="image/*" hidden></div>`
    +`<div class="card"><h2>Brotherhood Metrics &amp; Committees</h2><div class="stk" id="st"></div><h3>Assigned Committees:</h3><p>${me.committee?`<span class="pill">${esc(me.committee)}</span>`:"None"}</p><h3>Notification Preferences:</h3><label class="chk"><input type="checkbox" id="nt"${me.notify!==false?" checked":""}> Receive Email Notifications for Announcements &amp; Events</label></div></div>`;
  const save=async p=>{await updateDoc(doc(db,"roster",email),p);Object.assign(me,p);shell();V.profile()};
  $("#ed").onclick=()=>form("Edit profile",[{k:"name",l:"Name",v:me.name},{k:"phone",l:"Phone number",t:"tel",r:false,v:me.phone||""}],o=>save({name:o.name.trim(),phone:o.phone.trim()}));
  $("#up").onclick=()=>$("#ph").click();
  $("#ph").onchange=async e=>{const f=e.target.files[0];if(!f)return;try{await save({photo:await resize(f)})}catch(x){toast(x.message)}};
  $("#nt").onchange=async e=>{const v=e.target.checked;try{await updateDoc(doc(db,"roster",email),{notify:v});me.notify=v}catch(x){toast(x.message);e.target.checked=!v}};
  need(["attendance","events","hours","tasks"],()=>{
    $("#st").innerHTML=stat("Attendance",rate([email])+"%")+stat("Service Hours",sum(D.hours.filter(h=>h.email===email&&h.status==="Approved")).toFixed(1))+stat("Tasks Completed",D.tasks.filter(t=>t.assignee===email&&t.status==="Completed").length)});
};

/* ---------- actions (delegated) ---------- */
async function act(b){
  const [a,c,i,f,v]=b.dataset.a.split("|"),val=b.tagName==="SELECT"?b.value:v;
  try{
    if(a==="event")eventDetails(c);
    else if(a==="checkin"||a==="excuse")await recordAttendance(c,a==="checkin"?"Present":"Excused");
    else if(a==="del"){if(confirm("Delete this item?"))await removeDoc(c,i)}
    else if(a==="set")await updateDoc(doc(db,c,i),{[f]:val});
    else if(a==="adh")await delHours((D.hours||[]).find(h=>h.id===c));
    else if(a==="ada")await delAttendance((D.attendance||[]).find(x=>x.id===c));
    else if(a==="adhh")await delAllHours(c);
    else if(a==="adaa")await delAllAttendance(c);
    else if(a==="vote"){await setDoc(doc(db,"polls",c,"ballots",email),{choice:+i,email,at:serverTimestamp()});fill(D.polls.find(p=>p.id===c))}
    else if(a==="approve"){const q=D.accessRequests.find(x=>x.id===c);
      await setDoc(doc(db,"roster",c),{name:q.name||c,role:"member",status:"active",committee:"",gradYear:""});
      await deleteDoc(doc(db,"accessRequests",c))}
  }catch(x){toast(x.message)}
}
document.addEventListener("click",e=>{const b=e.target.closest("button[data-a]");if(b)act(b)});
document.addEventListener("change",e=>{if(e.target.matches("select[data-a]"))act(e.target)});

/* ---------- shell, routing, auth ---------- */
const NAV=[["Core",[["dashboard","Dashboard","▦"],["announcements","Announcements","✦"],["chat","General Chat","✉"],["calendar","Calendar","▤"],["tasks","Tasks","✓"]]],
 [ "Brotherhood",[["committees","Committees","⚑"],["prayers","Prayer Requests","✚"],["hours","Service Hours","♡"],["attendance","Attendance","☑"],["voting","Voting Center","⚖"],["recognition","Recognition Wall","★"],["directory","Member Directory","☰"]]],
 ["Preferences",[["settings","Settings","⚙"]]]];

function go(v){
  if(!V[v]||(v==="admin"&&!adm()))v="dashboard";
  document.querySelectorAll("#nav a").forEach(a=>a.classList.toggle("on",a.dataset.v===v));
  $("#nav").classList.remove("open");V[v]();window.scrollTo(0,0);
}
window.onhashchange=()=>me&&go(location.hash.slice(1));
$("#burger").onclick=()=>$("#nav").classList.toggle("open");

function shell(){
  const groups=adm()?[...NAV,["Administration",[["admin","Admin Panel","⚔"]]]]:NAV;
  $("#nav").innerHTML=`<div class="brand"><span class="cross">✠</span><div><b>KHT Portal</b><i>${esc(me.role)}</i></div></div>`
    +groups.map(([g,it])=>`<h4>${g}</h4>`+it.map(([id,l,ic])=>`<a href="#${id}" data-v="${id}"><span>${ic}</span>${l}</a>`).join("")).join("")
    +`<div class="who"><a href="#profile" class="pl">${avatar()}<div><b>${esc(me.name)}</b><small>${esc(email)}</small></div></a><button id="out" title="Sign out" aria-label="Sign out">⎋</button></div>`;
  $("#out").onclick=logout;
}

async function deny(u){
  show("deny");
  let pending=false;
  try{pending=(await getDoc(doc(db,"accessRequests",email))).exists()}catch(x){}
  $("#denybox").innerHTML=`<div class="cross">✠</div><h1>Access required</h1><p>${esc(email)} is not on the chapter roster.</p>`
    +(pending?`<p><b>Your request is pending.</b> An administrator will approve it.</p>`:`<button class="btn wide" id="req">Request access</button>`)
    +`<button class="ghost wide" id="so" style="margin-top:.6rem">Sign out</button>`;
  $("#so").onclick=logout;
  if(!pending)$("#req").onclick=async()=>{try{await setDoc(doc(db,"accessRequests",email),{name:u.displayName||email,at:serverTimestamp()});deny(u)}catch(x){toast(x.message)}};
}

const notSet=!demo&&firebaseConfig.apiKey.startsWith("PASTE");
$("#gsign").onclick=async()=>{
  if(notSet)return toast("Add your Firebase settings to firebase-config.js first.");
  if(location.protocol==="file:")return toast("Open the GitHub Pages link, not the file. Google sign-in needs https.");
  const p=new GoogleAuthProvider();
  try{await signInWithPopup(auth,p)}
  catch(e){
    if(e.code==="auth/popup-blocked")return signInWithRedirect(auth,p);
    if(e.code==="auth/popup-closed-by-user"||e.code==="auth/cancelled-popup-request")return;
    toast(e.code==="auth/unauthorized-domain"?"Add this site's domain under Firebase > Authentication > Settings > Authorized domains.":e.code+": "+e.message)}
};
if(notSet)toast("Add your Firebase settings to firebase-config.js first.");

onAuthStateChanged(auth,async u=>{
  unsubs.forEach(x=>x());G.forEach(x=>x());unsubs=[];G=[];D={};me=null;
  if(!u)return show("login");
  email=u.email.toLowerCase();
  let r;try{r=await getDoc(doc(db,"roster",email))}catch(e){toast(e.message);return deny(u)}
  if(!r.exists()||r.data().status!=="active")return deny(u);
  me={...r.data(),name:r.data().name||u.displayName||email};
  setTheme(THEME_VALUES.includes(me.theme)?me.theme:"system");
  G.push(onSnapshot(collection(db,"committees"),s=>{D.committees=s.docs.map(d=>({id:d.id,...d.data()}))}));
  shell();show("app");go(location.hash.slice(1));
});
