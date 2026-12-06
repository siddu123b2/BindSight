import gsap from 'gsap'
import {ScrollTrigger} from 'gsap/ScrollTrigger'
import {createScenes} from './scenes'
import {projectMarkup,mountWorkbench} from './workbench'
import {navMarkup} from './navigation'
import {home} from './content'
import {about} from './about'
import {mountAbout} from './about'
import {accountApi,loginMarkup,accountMarkup,mountLogin,mountAccount} from './accounts'
import './style.css'
import './upgrade.css'
import './immersive.css'
import './interaction.css'
import './home.css'
import './about-page.css'
import {installPointer} from './pointer'

gsap.registerPlugin(ScrollTrigger)
const page=document.querySelector('#page'),veil=document.querySelector('#veil'),menu=document.querySelector('#menu'),toggle=document.querySelector('#menu-toggle'),reduced=matchMedia('(prefers-reduced-motion: reduce)')
document.querySelectorAll('nav[data-navigation]').forEach(n=>n.innerHTML=navMarkup(!!n.closest('#menu')))
const backdrop=document.createElement('div');backdrop.id='menu-backdrop';backdrop.hidden=true;document.body.append(backdrop)
const scenes=createScenes(document.querySelector('#background'))
let current='',dispose=()=>{},timeline,menuTimeline,menuOpen=false,generation=0,workbenchDraft=null,account=null
try{workbenchDraft=JSON.parse(sessionStorage.getItem('bindsight-draft')||'null')}catch{}
const scrollPositions=new Map()
history.scrollRestoration='manual'
let entry=history.state?.bindSightEntry||crypto.randomUUID()
history.replaceState({...history.state,bindSightEntry:entry},'')
const headerLinks=document.querySelectorAll('header .brand,header nav')
const menuLinks=[...menu.querySelectorAll('a')]
gsap.set(menu,{xPercent:105})
function setMenu(open,restore=false){
 if(menuOpen===open)return
 menuOpen=open
 menuTimeline?.kill()
 const immediate=reduced.matches
 toggle.setAttribute('aria-expanded',String(open))
 toggle.textContent=open?'×':'•••'
 document.body.classList.toggle('menu-open',open)
 page.inert=open
 headerLinks.forEach(node=>node.inert=open)
 menu.inert=!open
 if(open){
   if(menu.hidden)gsap.set(menuLinks,{y:24,opacity:0})
   menu.hidden=false
   backdrop.hidden=false
   menuLinks[0].focus({preventScroll:true})
 }else if(restore)toggle.focus({preventScroll:true})
 menuTimeline=gsap.timeline({onComplete:()=>{
   if(!menuOpen){menu.hidden=true;backdrop.hidden=true}
 }})
 menuTimeline.to(backdrop,{opacity:open?1:0,duration:immediate?0:.32},0)
   .to(menu,{xPercent:open?0:105,duration:immediate?0:open?.58:.40,ease:'power3.inOut'},0)
   .to(menuLinks,{y:open?0:12,opacity:open?1:0,duration:immediate?0:open?.32:.14,
     stagger:immediate?0:open?.035:.012},open&&!immediate?.24:0)
}
const closeMenu=(restore=false)=>setMenu(false,restore)
toggle.textContent='•••'
toggle.onclick=()=>setMenu(!menuOpen,true)
backdrop.onclick=()=>closeMenu(true)
document.addEventListener('keydown',e=>{if(!menuOpen)return;if(e.key==='Escape')closeMenu(true);if(e.key==='Tab'){const nodes=[toggle,...menu.querySelectorAll('a')],i=nodes.indexOf(document.activeElement);e.preventDefault();nodes[(i+(e.shiftKey?-1:1)+nodes.length)%nodes.length].focus()}})
async function refreshAccount(){
 // Only the server actually saying "no session" signs you out. A failed request means the
 // backend hiccuped or went away, and throwing the user back to the login screen mid-session —
 // losing the workspace they had filled in — would be the wrong reading of a network error.
 try{const {user}=await accountApi('/auth/me');account=user||null}
 catch(error){if(error.status===401)account=null}
 document.body.classList.toggle('signed-in',!!account)
 // A session that ended while the tab was open must not leave a private page on screen.
 if(!account&&current&&current!=='/login')navigate('/login')
 return account
}
window.addEventListener('bindsight-account',refreshAccount)
// Keep whatever is typed on Project. A protein sequence is long enough that losing it to a
// stray reload is a real cost, so this runs when leaving the route and again when the page is
// hidden or closed, not only on in-app navigation.
function captureDraft(){
 if(current!=='/project')return
 try{
  const selected=page.querySelector('[data-dataset][aria-pressed="true"]')
  const read=id=>id==='dataset'?selected?.dataset.dataset:document.getElementById(id)?.value
  const draft=Object.fromEntries(['dataset','smiles','sequence','method'].map(id=>[id,read(id)]))
  if(draft.dataset===undefined)return
  workbenchDraft=draft
  sessionStorage.setItem('bindsight-draft',JSON.stringify(draft))
 }catch{}
}
addEventListener('pagehide',captureDraft)
addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')captureDraft()})
function render(path){
 captureDraft()
 dispose();ScrollTrigger.getAll().forEach(t=>t.kill());current=path;document.body.dataset.route=path;document.body.classList.remove('custom-pointer');document.querySelector('#cursor').hidden=true
 page.innerHTML=(path==='/'?home():path==='/project'?projectMarkup():path==='/login'?loginMarkup():path==='/account'?accountMarkup():about())+(path==='/'?'':`<footer><a href="/" data-route>BindSight</a><a href="/about" data-route>About</a><a href="/about#sources" data-route>Sources</a><span>Compound · Protein · Connection</span></footer>`)
 scenes.show(path==='/account'?'/project':path)
 dispose=path==='/project'?mountWorkbench():path==='/login'?mountLogin(async href=>{await refreshAccount();navigate(href)}):path==='/account'?mountAccount(row=>{workbenchDraft={dataset:row.dataset,smiles:row.smiles,sequence:row.sequence,method:row.method};navigate('/project#workspace')}):path==='/about'?mountAbout():()=>{}
 if(path==='/project'&&workbenchDraft){for(const [id,value] of Object.entries(workbenchDraft)){const input=document.getElementById(id);if(input)input.value=value}page.querySelector('[data-dataset="'+workbenchDraft.dataset+'"]')?.click()}
 document.querySelectorAll('nav [data-route]').forEach(a=>{if(a.pathname===path)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')})
 document.title=`${path==='/'?'Home':path==='/project'?'Project':path==='/login'?'Login':path==='/account'?'Account':'About'} · BindSight`
 page.focus({preventScroll:true})
 if(!reduced.matches){gsap.fromTo(page.querySelectorAll('h1'),{y:35,opacity:0},{y:0,opacity:1,duration:.85,delay:.15});page.querySelectorAll('.editorial h2,.work-title').forEach(el=>gsap.from(el,{y:35,opacity:0,duration:.8,scrollTrigger:{trigger:el,start:'top 93%'}}))}
 if(path==='/project'&&!reduced.matches){
   page.querySelectorAll('.card-orbit').forEach((orbit,index)=>{
     const settle=gsap.quickTo(orbit,'rotationX',{duration:.4})
     ScrollTrigger.create({trigger:orbit.closest('button'),start:'top bottom',end:'bottom top',onUpdate:self=>{
       const skew=Math.max(-20,Math.min(20,self.getVelocity()/(70+index*12)))
       gsap.set(orbit,{rotationX:skew,transformPerspective:350});settle(0)
     }})
   })
 }
 refreshAccount()
}
function settle(hash,restore){if(hash){const target=document.getElementById(hash.slice(1));target?.scrollIntoView({behavior:'instant'});target?.focus({preventScroll:true})}else scrollTo(0,restore||0)}
// /notebook, /history and /notepad are what this page used to be called. They still resolve,
// so a saved link or bookmark lands on the account page instead of silently going Home.
function route(path){path=path.replace(/\/+$/,'')||'/';return ['/history','/notepad','/notebook'].includes(path)?'/account':['/','/project','/about','/login','/account'].includes(path)?path:'/'}
// Every page is private: without a session the only reachable route is the login screen. The
// reverse holds too - once signed in there is nothing on that screen, so it hands over to the
// account page, which is where the session now lives.
function guard(path){
 if(!account)return path==='/login'?path:'/login'
 return path==='/login'?'/account':path
}
function navigate(href,push=true){
 const url=new URL(href,location.origin),wanted=route(url.pathname),path=guard(wanted),id=++generation
 const wantedHash=path===wanted?url.hash:''
 scrollPositions.set(entry,scrollY)
 closeMenu();timeline?.kill()
 entry=push?crypto.randomUUID():history.state?.bindSightEntry||crypto.randomUUID()
 if(push)history.pushState({bindSightEntry:entry},'',path+wantedHash)
 else history.replaceState({...history.state,bindSightEntry:entry},'')
 const restore=push?undefined:scrollPositions.get(entry)
 const hash=restore===undefined?wantedHash:''
 if(reduced.matches||path===current){if(path!==current)render(path);gsap.set(page,{clearProps:'transform,opacity'});gsap.set(veil,{scaleY:0});scenes.travel(0);settle(hash,restore);return}
 const rank={'/':0,'/project':1,'/about':2}
 const direction=(rank[path]??1)>=(rank[current]??0)?1:-1
 const world=path==='/about'||current==='/about'
 const axis=world?'scaleY':'scaleX'
 const origin=world?(direction>0?'bottom':'top'):(direction>0?'right':'left')
 const endOrigin=world?(direction>0?'top':'bottom'):(direction>0?'left':'right')
 gsap.set(veil,{scaleX:1,scaleY:1,backgroundColor:path==='/about'?'#18262b':path==='/'?'#f6c8c3':'#dce5dd'})
 const camera={value:0};timeline=gsap.timeline({onComplete:()=>{if(id===generation)scenes.travel(0)}})
 timeline.to(page,{opacity:0,y:world?-direction*35:0,x:world?0:-direction*45,duration:reduced.matches?0:.25},0).to(camera,{value:direction,duration:reduced.matches?0:.5,ease:'power2.in',onUpdate:()=>scenes.travel(camera.value)},0).fromTo(veil,{[axis]:0,transformOrigin:origin},{[axis]:1,duration:reduced.matches?0:.5,ease:'power4.inOut'},0).call(()=>{if(id!==generation)return;render(path);gsap.set(page,{opacity:1,x:0,y:0});settle(hash,restore);camera.value=-direction*.6}).to(veil,{[axis]:0,transformOrigin:endOrigin,duration:reduced.matches?0:.6,ease:'power4.inOut'}).to(camera,{value:0,duration:reduced.matches?0:.6,onUpdate:()=>scenes.travel(camera.value)},'<')
}
document.addEventListener('click',e=>{const a=e.target.closest('a[data-route],main a[href^="#"]');if(!a||e.button||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();navigate(a.href)})
window.addEventListener('popstate',()=>navigate(location.href,false))
installPointer(document.querySelector('#cursor'))
if(/^\/source\/?$/.test(location.pathname))history.replaceState(history.state,'','/about#sources')
// The session is settled before the first page is drawn, so a signed-out visitor never sees a
// private page flash past on the way to the login screen.
;(async()=>{
 await refreshAccount()
 const wanted=route(location.pathname),path=guard(wanted)
 // Tidy the address bar for a renamed or retired path (/notepad, /history, a trailing slash)
 // as well as for a redirect to the login screen.
 if(path!==location.pathname)history.replaceState({...history.state,bindSightEntry:entry},'',path+(path===wanted?location.hash:''))
 render(path);settle(path===wanted?location.hash:'',0)
 gsap.to('#loader',{yPercent:-110,delay:reduced.matches?0:.15,duration:reduced.matches?0:.7,ease:'power4.inOut',onComplete:()=>document.querySelector('#loader')?.remove()})
})()
window.addEventListener('pagehide',event=>{if(!event.persisted){dispose();scenes.dispose()}})
for(const link of document.querySelectorAll('header nav a')){
  function entrySide(event){
    const box=link.getBoundingClientRect()
    link.style.setProperty('--entry',event.clientX<box.left+box.width/2?'-13%':'13%')
  }
  link.addEventListener('pointerenter',entrySide)
  link.addEventListener('pointerleave',entrySide)
}
