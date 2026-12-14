/* Private Control Center identity, directory, chat and audit feed.
   Data is stored only in the separate Fantzawya Control Firestore project. */
import {doc,getDoc,getDocs,collection,query,orderBy,limit,onSnapshot,runTransaction,serverTimestamp,addDoc} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";

const ALLOWED=["untiban59@gmail.com","kero1902cb4@gmail.com","7ooda0609@gmail.com","keroayman3166@gmail.com"];
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let ctx,profile={},stopProfiles=null,stopChat=null,stopActivity=null;
const timeLabel=value=>{const d=value?.toDate?.()|| (value?new Date(value):null);return d&&!Number.isNaN(d.getTime())?d.toLocaleString():"Just now";};
function setStatus(id,msg,kind=""){const n=$(id);if(n){n.textContent=msg;n.className="status "+kind;}}
function profileCard(p,uid,compact=false){const avatar=p.avatarUrl?'<img class="admin-profile-avatar" src="'+esc(p.avatarUrl)+'" alt="" referrerpolicy="no-referrer">':'<div class="admin-profile-avatar">'+esc((p.displayName||p.username||"?").slice(0,1).toUpperCase())+'</div>';return '<article class="admin-profile-card">'+avatar+'<div><strong>'+esc(p.displayName||p.username||"Admin")+'</strong><small>@'+esc(p.username||"admin")+' · '+esc(p.roleLabel||"Admin")+'</small>'+(p.bio&&!compact?'<small>'+esc(p.bio)+'</small>':"")+'</div></article>';}
async function saveProfile(){
 const username=$("adminProfileUsername").value.trim().replace(/^@/,"").toLowerCase();
 const displayName=$("adminProfileName").value.trim();
 const avatarUrl=$("adminProfileAvatar").value.trim();
 const bio=$("adminProfileBio").value.trim();
 if(!/^[a-z0-9_]{3,24}$/.test(username)){setStatus("adminProfileStatus","Username: 3–24 characters, letters, numbers or underscore.","error");return;}
 if(!displayName){setStatus("adminProfileStatus","Enter a display name.","error");return;}
 if(avatarUrl&&!/^https:\/\//i.test(avatarUrl)){setStatus("adminProfileStatus","Avatar URL must start with https://","error");return;}
 const uid=ctx.auth.currentUser.uid,ref=doc(ctx.controlDb,"adminProfiles",uid),index=doc(ctx.controlDb,"adminUsernameIndex",username);
 setStatus("adminProfileStatus","Saving profile…");
 try{
  await runTransaction(ctx.controlDb,async tx=>{
   const [oldSnap,indexSnap]=await Promise.all([tx.get(ref),tx.get(index)]);
   if(indexSnap.exists()&&indexSnap.data().uid!==uid)throw new Error("That username is already taken.");
   const old=oldSnap.exists()?oldSnap.data():{};
   if(old.username&&old.username!==username){const oldIndex=doc(ctx.controlDb,"adminUsernameIndex",old.username);const oldIndexSnap=await tx.get(oldIndex);if(oldIndexSnap.exists()&&oldIndexSnap.data().uid===uid)tx.delete(oldIndex);}
   tx.set(index,{uid,username,updatedAt:serverTimestamp()});
   tx.set(ref,{uid,email:ctx.auth.currentUser.email,username,displayName,avatarUrl,bio,roleLabel:ctx.role==="owner"?"Owner":ctx.role==="owner_wife"?"Owner's Wife":"Admin",createdAt:old.createdAt||serverTimestamp(),updatedAt:serverTimestamp()},{merge:true});
  });
  profile={uid,email:ctx.auth.currentUser.email,username,displayName,avatarUrl,bio,roleLabel:ctx.role==="owner"?"Owner":ctx.role==="owner_wife"?"Owner's Wife":"Admin"};
  window.FantzawyaAdminIdentity=profile;renderOwnProfile();setStatus("adminProfileStatus","Profile saved successfully.","ok");
 }catch(e){setStatus("adminProfileStatus",e.message||"Could not save profile.","error");}
}
function renderOwnProfile(){ $("myAdminProfilePreview").innerHTML=profileCard(profile,profile.uid); }
function renderDirectory(snapshot){const box=$("adminTeamProfiles");box.replaceChildren();snapshot.docs.forEach(d=>{const p=d.data();const wrap=document.createElement("div");wrap.innerHTML=profileCard(p,d.id,true);wrap.style.cursor="pointer";wrap.addEventListener("click",()=>openProfile(p,d.id));box.append(wrap);});if(!box.children.length)box.innerHTML='<p class="admin-empty">No profiles yet. Team members need to create their profile first.</p>';}
function openProfile(p,uid){const dialog=$("adminProfileDialog"),content=$("adminProfileDialogContent");content.innerHTML=profileCard(p,uid)+ (p.bio?'<p class="hint">'+esc(p.bio)+'</p>':"")+'<p class="hint">Team member · '+esc(p.roleLabel||"Admin")+'</p>';dialog.showModal();}
function renderChat(snapshot){const box=$("adminChatMessages");box.replaceChildren();snapshot.docs.forEach(d=>{const m=d.data(),el=document.createElement("article");el.className="admin-chat-message"+(m.senderUid===ctx.auth.currentUser.uid?" mine":"");el.innerHTML='<strong>'+esc(m.senderDisplayName||m.senderUsername||"Admin")+' · @'+esc(m.senderUsername||"admin")+'</strong><p>'+esc(m.text)+'</p><small>'+esc(timeLabel(m.createdAt))+'</small>';box.append(el);});if(!box.children.length)box.innerHTML='<p class="admin-empty">No messages yet. Start the conversation.</p>';box.scrollTop=box.scrollHeight;}
function renderActivity(snapshot){const box=$("controlActivityList");box.replaceChildren();snapshot.docs.forEach(d=>{const x=d.data(),el=document.createElement("article");el.className="admin-row";const who=x.actorUsername||x.senderUsername||"Admin";el.innerHTML='<div><strong>'+esc(String(x.action||"message").replaceAll("_"," "))+' · '+esc(who)+'</strong><small>'+esc(x.details||x.text||"Control Center activity")+' · '+esc(timeLabel(x.createdAt))+'</small></div>';box.append(el);});if(!box.children.length)box.innerHTML='<p class="admin-empty">No activity recorded yet.</p>';}
export async function initAdminCommunity(options){
 ctx=options;const user=ctx.auth.currentUser;if(!user||!ALLOWED.includes((user.email||"").toLowerCase()))throw new Error("This team space is restricted to the four authorized accounts.");
 const ref=doc(ctx.controlDb,"adminProfiles",user.uid),snap=await getDoc(ref);
 profile=snap.exists()?snap.data():{uid:user.uid,username:"",displayName:"",avatarUrl:"",bio:"",roleLabel:ctx.role==="owner"?"Owner":"Admin"};
 $("adminProfileUsername").value=profile.username||"";
 $("adminProfileName").value=profile.displayName||"";
 $("adminProfileAvatar").value=profile.avatarUrl||"";
 $("adminProfileBio").value=profile.bio||"";
 window.FantzawyaAdminIdentity=profile;
 $("saveAdminProfile").addEventListener("click",saveProfile);
 $("closeAdminProfile").addEventListener("click",()=>$("adminProfileDialog").close());
 $("adminChatForm").addEventListener("submit",async e=>{e.preventDefault();const input=$("adminChatInput"),value=input.value.trim();if(!value)return;const btn=e.submitter;btn.disabled=true;setStatus("adminChatStatus","Sending…");try{await addDoc(collection(ctx.controlDb,"adminChatMessages"),{senderUid:user.uid,senderUsername:profile.username||"admin",senderDisplayName:profile.displayName||"Admin",text:value,createdAt:serverTimestamp()});input.value="";setStatus("adminChatStatus","Message sent.","ok");}catch(err){setStatus("adminChatStatus",err.message,"error");}finally{btn.disabled=false;}});
 stopProfiles=onSnapshot(query(collection(ctx.controlDb,"adminProfiles"),orderBy("displayName")),renderDirectory,e=>setStatus("adminProfileStatus","Team directory: "+e.message,"error"));
 stopChat=onSnapshot(query(collection(ctx.controlDb,"adminChatMessages"),orderBy("createdAt"),limit(100)),renderChat,e=>setStatus("adminChatStatus",e.message,"error"));
 stopActivity=onSnapshot(query(collection(ctx.controlDb,"controlActivity"),orderBy("createdAt","desc"),limit(100)),renderActivity,e=>console.warn("Control activity:",e));
 renderOwnProfile();
}
