import {Quaternion, Vector3} from 'three'
import {interactionGroups} from './interactions'

// Colours follow the conventions of published structure figures, because they are what makes a
// pocket readable: an opaque, bright protein ribbon as the backdrop, the compound in a colour
// that appears nowhere else, and each interaction group in one flat carbon colour so a dash and
// the side chain it lands on are plainly the same thing.
const CARTOON = '#54ed34'          // the protein, bright enough to give everything else contrast
const BACKGROUND = '#393a37'       // neutral grey: it takes no side against any of the colours
const LIGAND = 'cyanCarbon'        // the compound, the one cyan thing in the scene
const QUIET = '#8fa0ab'            // side chains that are present but not part of the story

// Look into the site from a direction with few backbone atoms in front of the ligand.
// Among clear directions, prefer one that shows the ligand's spread across the screen.
function pocketOrientation(protein, ligand) {
  const atoms = ligand.selectedAtoms({})
  const center = atoms.reduce((sum, atom) => sum.add(atom), new Vector3()).divideScalar(atoms.length)
  const relative = atom => new Vector3().copy(atom).sub(center)
  const backbone = protein.selectedAtoms({atom:'CA'}).map(relative).filter(v => v.lengthSq() < 1600)
  const compound = atoms.map(relative)
  const spread = compound.reduce((sum, v) => sum + v.lengthSq(), 0) || 1
  let best = Infinity, direction = new Vector3(0, 0, 1)
  for (let i = 0; i < 96; i++) {
    const z = 1 - 2 * (i + .5) / 96, radius = Math.sqrt(1 - z*z), phi = i * 2.399963
    const axis = new Vector3(radius*Math.cos(phi), radius*Math.sin(phi), z)
    let cost = 5 * compound.reduce((sum,v) => sum + v.dot(axis)**2, 0) / spread
    for (const v of backbone) {
      const depth = v.dot(axis)
      if (depth > 0) cost += Math.exp(-(v.lengthSq()-depth*depth)/32)
    }
    if (cost < best) { best = cost; direction = axis }
  }
  const screenNormal = new Vector3(0,0,1)
  const facing = new Quaternion().setFromUnitVectors(direction, screenNormal)
  let diagonal = 0, cross = 0
  for (const atom of compound) {
    const {x,y} = atom.applyQuaternion(facing)
    diagonal += x*x - y*y
    cross += 2*x*y
  }
  const majorAngle = .5 * Math.atan2(cross, diagonal)
  const roll = new Quaternion().setFromAxisAngle(screenNormal, Math.PI/9 - majorAngle)
  return roll.multiply(facing).toArray()
}

export function createViewer(el, onStructure = () => {}) {
  let viewer, protein, pocket, ligand, metadata, revision = 0, initializationError = ''
  let groups = [], source = '', selected = -1
  let orientation, mesh
  const molecule = el('molecule'), status = el('viewer-status')
  try {
    if(!window.$3Dmol?.createViewer)throw Error('The 3Dmol library failed to load from /vendor/3Dmol-min.js.')
    viewer=window.$3Dmol.createViewer(molecule,{backgroundColor:BACKGROUND,antialias:true})
    if(!viewer||viewer.getRenderer().isLost()){
      viewer?.destroy()
      viewer=null
      molecule.replaceChildren()
      throw Error('WebGL context unavailable')
    }
  } catch {
    viewer=null
    molecule.replaceChildren()
    initializationError=window.$3Dmol?.createViewer?'WebGL is unavailable on this device.':'The 3D viewer library could not load.'
    status.textContent=initializationError+' Structure downloads remain available.'
  }
  function clear() {
    revision++
    mesh=null;orientation=null
    metadata=protein=pocket=ligand=null
    groups=[];source='';selected=-1
    viewer?.removeAllModels()
    viewer?.removeAllSurfaces()
    viewer?.removeAllShapes()
    viewer?.removeAllLabels()
    viewer?.render()
    el('contact-list').replaceChildren()
    el('assigned-list').replaceChildren()
    el('counts').textContent=el('complex-detail').textContent=''
    el('complex-title').textContent='No structure selected'
    status.textContent=viewer?'Load a structure or run a prediction.':initializationError+' Structure downloads remain available.'
    onStructure(null)
  }
  // This build of 3Dmol has no dashed line or cylinder: `dashed` is accepted and ignored, and
  // addLine draws a one-pixel hairline that disappears against the sticks behind it. Each contact
  // is drawn instead as a row of short capped cylinders — real geometry, with real depth.
  function dash(from,to,color,radius){
    const dx=to.x-from.x,dy=to.y-from.y,dz=to.z-from.z,span=Math.hypot(dx,dy,dz)
    if(!span)return
    const clear=Math.min(.55,span*.22),visible=span-clear*2
    if(visible<=0)return
    const stride=.48,solid=.20
    for(let travelled=0;travelled+solid<=visible;travelled+=stride){
      const a=(clear+travelled)/span,b=(clear+travelled+solid)/span
      viewer.addCylinder({start:{x:from.x+dx*a,y:from.y+dy*a,z:from.z+dz*a},
        end:{x:from.x+dx*b,y:from.y+dy*b,z:from.z+dz*b},radius,color,fromCap:2,toCap:2})
    }
  }
  const pick = residue => residue.chain ? {chain:residue.chain,resi:residue.resi} : {resi:residue.resi}
  const shown = index => selected < 0 || selected === index

  function draw(){
    if(!viewer||!ligand||!pocket)return
    viewer.removeAllShapes();viewer.removeAllLabels()

    protein?.setStyle({},{})
    if(el('full').checked)protein?.setStyle({hetflag:false},
      {cartoon:{color:CARTOON,arrows:true,thickness:.34}})
    ligand.setStyle({},{stick:{radius:.24,colorscheme:LIGAND}})

    // Side chains start hidden. Only residues that take part in an interaction are drawn, each
    // in its group's colour — showing all two dozen is what buried the pocket before.
    pocket.setStyle({},{})
    if(el('context').checked)pocket.setStyle({},{line:{color:QUIET}})

    const drawing=el('contacts').checked
    groups.forEach((group,index)=>{
      if(!drawing)return
      const style={stick:{radius:shown(index)?.19:.12,colorscheme:group.scheme}}
      for(const residue of group.residues)pocket.setStyle(pick(residue),style)
    })
    if(!drawing)pocket.setStyle({},{stick:{radius:.11,colorscheme:'whiteCarbon'}})

    if(el('surface').checked && mesh == null){
      const surface = viewer.addSurface(window.$3Dmol.SurfaceType.VDW,
        {opacity:.42,colorscheme:'greenCarbon',wireframe:true},{model:pocket})
      mesh = surface.surfid
      surface.catch(()=>{
        if(mesh!==surface.surfid)return
        viewer.removeSurface(mesh)
        mesh=null
        el('surface').checked=false
        status.textContent='The pocket mesh could not be rendered. The pose is still available.'
      })
    }else if(!el('surface').checked && mesh != null){
      viewer.removeSurface(mesh)
      mesh=null
    }

    if(drawing)groups.forEach((group,index)=>{
      if(!shown(index))return
      for(const link of group.links){
        dash(link.from,link.to,'#ffd54d',.075)
        if(el('distance-labels').checked)viewer.addLabel(link.text,
          {position:{x:(link.from.x+link.to.x)/2,y:(link.from.y+link.to.y)/2,z:(link.from.z+link.to.z)/2},
           fontSize:10,fontColor:'#f2f6f8',backgroundColor:'#1b2127',backgroundOpacity:.85,
           borderThickness:.8,borderColor:group.color,inFront:true})
      }
      // One numbered marker per group, on its shortest link, so the picture and the list below
      // it refer to each other by number.
      const anchor=group.links[0]
      if(anchor)viewer.addLabel(String(index+1),
        {position:{x:(anchor.from.x+anchor.to.x)/2,y:(anchor.from.y+anchor.to.y)/2,z:(anchor.from.z+anchor.to.z)/2},
         fontSize:12,fontColor:'#ffffff',backgroundColor:'#19211d',backgroundOpacity:.82,
         borderThickness:1,borderColor:group.color,inFront:true})
    })
    viewer.render()
  }

  function frame(selection,reset=false){
    viewer.zoomTo(selection)
    viewer.zoom(1.04)
    if(reset && orientation)viewer.setView([...viewer.getView().slice(0,4),...orientation])
    viewer.render()
  }
  // Show one interaction group on its own and move the camera to it; -1 shows them all again.
  function select(index){
    if(!viewer||!pocket)return
    selected=index>=0&&index<groups.length?index:-1
    draw()
    // Keep ligand, residues and ribbon in the same frame throughout the tour.
    // Preserve a user's rotation when switching groups.

  }

  function finish(description){
    if(!viewer){status.textContent='Coordinates available. '+initializationError;return}
    for(const [name,model] of [['receptor',protein],['pocket',pocket],['ligand',ligand]]){
      const atoms=model?.selectedAtoms({})||[]
      if(!atoms.length||atoms.some(a=>![a.x,a.y,a.z].every(Number.isFinite)))throw Error('The '+name+' file contains no usable finite 3D coordinates.')
    }
    const atoms=pocket.selectedAtoms({}),targets=ligand.selectedAtoms({})
    const position=a=>[a.x,a.y,a.z].map(n=>n.toFixed(2)).join(',')
    const receptorPositions=new Set(protein.selectedAtoms({}).map(position))
    if(!atoms.every(a=>receptorPositions.has(position(a))) ||
       !atoms.some(a=>targets.some(b=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=6))){
      throw Error('The pocket and ligand could not be verified in the receptor coordinate frame.')
    }
    // PLIP's assignment where the service produced one, the geometric rules otherwise, so the
    // picture is grouped either way rather than annotated only for some poses.
    ;({groups,source}=interactionGroups(metadata,targets,atoms))
    selected=-1

    const seen=new Set()
    for(const c of [...(metadata.contacts||[])].sort((a,b)=>a.distance-b.distance)){
      if(c.distance>4||seen.has(c.residue))continue
      seen.add(c.residue)
      const button=document.createElement('button')
      button.textContent=`${c.residue} · ${c.distance.toFixed(2)} Å`
      button.onclick=()=>{const atom=atoms[c.pocket_atom];if(!atom)return;draw();const selection={model:pocket,chain:atom.chain,resi:atom.resi};viewer.addStyle(selection,{sphere:{radius:.34,color:'#ff79b8'}});frame(selection)}
      el('contact-list').append(button)
    }
    for(const group of groups)for(const link of group.links){
      const item=document.createElement('div');item.className='interaction';item.dataset.type=group.type
      item.textContent=[group.type,link.residue,link.distance?link.distance.toFixed(2)+' Å':''].filter(Boolean).join(' · ')
      el('assigned-list').append(item)
    }
    if(!groups.length)el('assigned-list').textContent='No interactions were found within four ångströms of this pose.'

    pocket.setHoverable({},true,(a,v)=>{a.label=v.addLabel(`${a.chain}:${a.resn}${a.resi} · ${a.atom}`,{position:a,fontSize:12,fontColor:'#f2f6f8',backgroundColor:'#1b2127',backgroundOpacity:.85,inFront:true})},(a,v)=>{if(a.label){v.removeLabel(a.label);delete a.label}})
    orientation=pocketOrientation(protein,ligand)
    draw();viewer.resize();frame({model:[pocket,ligand]},true)
    status.textContent=description
    onStructure({groups,source})
  }
  async function read(url,signal,json=false){
    const response=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(60000)])})
    if(!response.ok)throw Error(`Coordinate file ${url.split('/').pop()} unavailable (HTTP ${response.status}).`)
    const text=await response.text()
    if(json){try{return JSON.parse(text)}catch{throw Error('The pose metadata is not valid JSON. Check the artifact URL and backend proxy.')}}
    if(url.endsWith('.pdb')&&!/^(ATOM  |HETATM)/m.test(text))throw Error('The server did not return PDB coordinates for '+url.split('/').pop()+'.')
    if(url.endsWith('.sdf')&&!/M  END/.test(text))throw Error('The server did not return a valid ligand SDF file.')
    return text
  }
  async function load(base,signal){
    clear();const active=revision
    status.textContent='Loading docked coordinates…'
    const [meta,pdb,sdf,full]=await Promise.all([read(base+'/metadata.json',signal,true),read(base+'/pocket.pdb',signal),read(base+'/ligand.sdf',signal),read(base+'/protein.pdb',signal)])
    if(active!==revision)return false
    metadata=meta
    el('complex-title').textContent=meta.display_name||'Docked structure'
    el('complex-detail').textContent=meta.pose_source||'Computed pose'
    el('counts').textContent=`${meta.ligand_atoms} ligand atoms · ${meta.pocket_residues} pocket residues`
    if(viewer){pocket=viewer.addModel(pdb,'pdb');ligand=viewer.addModel(sdf,'sdf');protein=viewer.addModel(full,'pdb')}
    finish('Docked pose loaded. Distances describe the displayed coordinates.')
    return true
  }
  async function loadSolved(id,signal,site){
    clear();const active=revision
    status.textContent='Loading experimental coordinates…'
    const text=await read('/api/structures/'+encodeURIComponent(id)+'.pdb',signal)
    if(active!==revision)return false
    el('complex-title').textContent=id.toUpperCase()
    metadata={pdb_id:id,pose_source:site?'Experimental complex, matched ligand '+site.ligand_code:'Manually selected experimental structure',contacts:[]}
    if(!viewer){status.textContent='Coordinates available. WebGL is unavailable on this device.';return true}
    const lines=text.split(/\r?\nENDMDL/)[0].split(/\r?\n/).filter(l=>!/^ATOM  |^HETATM/.test(l)||[' ','A'].includes(l[16]))
    const groupsByKey=new Map()
    for(const l of lines){
      if(!l.startsWith('HETATM')||['H','D'].includes(l.slice(76,78).trim()))continue
      const key=l.slice(17,27).trim()
      if(site&&key!==site.ligand_instance)continue
      if(!groupsByKey.has(key))groupsByKey.set(key,[])
      groupsByKey.get(key).push(l)
    }
    const instance=[...groupsByKey.values()].filter(g=>g.length>=6&&g.some(a=>a.slice(76,78).trim()==='C')).sort((a,b)=>b.length-a.length)[0]
    if(!instance)throw Error('No eligible bound ligand was found in these coordinates.')
    const selectedLines=new Set(instance),code=instance[0].slice(17,20).trim()
    const model=viewer.addModel(lines.join('\n'),'pdb')
    const serials=instance.map(l=>Number(l.slice(6,11))),ligandAtoms=model.selectedAtoms({serial:serials})
    const bindingResidues=new Set(),residue=a=>[a.chain,a.resi,a.icode||''].join('|')
    const receptor=model.selectedAtoms({hetflag:false,...(site?{chain:site.chain}:{})})
    for(const a of receptor)if(ligandAtoms.some(b=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=5))bindingResidues.add(residue(a))
    const nearby=receptor.filter(a=>bindingResidues.has(residue(a)))
    if(!nearby.length){clear();throw Error('No contacting protein residues in the selected structure.')}
    ligand=viewer.addModel();ligand.addAtoms(ligandAtoms)
    pocket=viewer.addModel();pocket.addAtoms(nearby)
    viewer.removeModel(model)
    protein=viewer.addModel(lines.filter(l=>!selectedLines.has(l)).join('\n'),'pdb')
    metadata={pdb_id:id,pose_source:site?'Experimental complex, matched ligand '+code:'Manually selected experimental structure',contacts:[]}
    const targets=ligand.selectedAtoms({})
    for(const [i,a] of pocket.selectedAtoms({}).entries()){
      let distance=Infinity,index=0
      targets.forEach((b,j)=>{const d=Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);if(d<distance){distance=d;index=j}})
      if(distance<=4)metadata.contacts.push({pocket_atom:i,ligand_atom:index,distance,residue:a.chain+':'+a.resn+a.resi})
    }
    el('complex-detail').textContent=`RCSB · ${site?'matched':'manually selected'} ligand ${code} · ${site?'target chain '+site.chain:'identity unverified'}`
    el('counts').textContent=`${targets.length} ligand atoms · ${bindingResidues.size} pocket residues`
    finish('Experimental complex loaded. '+(site?'Protein chain and ligand code matched.':'Manual PDB selection.'))
    return true
  }
  for(const id of ['context','full','surface','contacts','distance-labels'])el(id).onchange=draw
  el('focus').onclick=()=>{if(pocket)frame({model:[pocket,ligand]},true)}
  const resize = new ResizeObserver(()=>{viewer?.resize();viewer?.render()})
  resize.observe(molecule)
  return {clear,load,loadSolved,select,
    get groups(){return groups},
    get source(){return source},
    get selected(){return selected},
    get rendered(){return !!viewer && !viewer.getRenderer().isLost() && !!ligand},
    get metadata(){return metadata},
    snapshot(){if(!viewer||!metadata)return null;viewer.render();return viewer.pngURI()},
    dispose(){resize.disconnect();clear();viewer?.destroy();molecule.replaceChildren()}}
}
