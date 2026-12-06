import gsap from 'gsap'

export function installPointer(cursor){
  const fine=matchMedia('(hover:hover) and (pointer:fine)')
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let words=[]
  function resetWords(){
    for(const word of words)gsap.to(word,{x:0,y:0,duration:.3,overwrite:true})
    words=[]
  }
  function hide(){
    cursor.hidden=true
    cursor.classList.remove('pressed')
    document.body.classList.remove('custom-pointer')
    if(words.length)resetWords()
  }
  function move(event){
    const target=event.target
    const route=document.body.dataset.route
    const world=route==='/about' && !location.hash.includes('sources')
    if(!fine.matches||reduced.matches||event.pointerType==='touch'||!(target instanceof Element)
      ||document.body.classList.contains('menu-open')||target.closest('#menu,#menu-toggle,input,textarea,select,[contenteditable=true]')
      ||(route!=='/' && !(world && target.closest('.world-hero') && !target.closest('h1,a')))){
      hide()
      return
    }
    cursor.dataset.shape=world?'world':'hand'
    cursor.dataset.state=target.closest('a,button')?'link':'idle'
    cursor.style.transform=`translate3d(${event.clientX}px,${event.clientY}px,0)`
    cursor.hidden=false
    document.body.classList.add('custom-pointer')
    const headline=target.closest('.fluid-headline')
    if(!headline){if(words.length)resetWords();return}
    words=[...headline.querySelectorAll('i')]
    for(const word of words){
      const rect=word.getBoundingClientRect(),dx=event.clientX-rect.left-rect.width/2,dy=event.clientY-rect.top-rect.height/2
      const strength=Math.max(0,1-Math.hypot(dx,dy)/220)
      gsap.to(word,{x:dx*.055*strength,y:dy*.13*strength,duration:.3,overwrite:true})
    }
  }
  hide()
  window.addEventListener('pointermove',move,{passive:true})
  window.addEventListener('pointerover',move,{passive:true})
  window.addEventListener('pointerdown',()=>cursor.classList.add('pressed'))
  window.addEventListener('pointerup',()=>cursor.classList.remove('pressed'))
  for(const type of ['blur','pointercancel','scroll'])window.addEventListener(type,hide,{passive:true})
  document.documentElement.addEventListener('pointerleave',hide)
  document.addEventListener('keydown',hide)
  reduced.addEventListener('change',hide)
  fine.addEventListener('change',hide)
}
