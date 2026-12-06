import {createHomeScene} from './home-scene'
import {createBindingScene} from './binding-scene'
import {createWorldScene} from './world-scene'
import * as T from 'three'
import { Water } from './vendor/Water.js'

// Original procedural reconstruction of the environments observed at unseen.co.
// No reference geometry, textures, photographs, fonts or application code is copied.
export function createScenes(host) {
 let renderer
 try { renderer=new T.WebGLRenderer({antialias:true,alpha:true,powerPreference:'high-performance'}) } catch {host.dataset.fallback='true';return {show(){},travel(){},dispose(){}}}
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.outputEncoding=T.sRGBEncoding;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=.9
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;host.append(renderer.domElement)
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(48,1,.1,160),pointer=new T.Vector2(),aim=new T.Vector2()
 let reducedFrame=false,proteinScene,root,water,update=()=>{},route='/',frame,previous=0,time=0,paused=false,travel=0
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256
 const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(256,256)
 for(let i=0;i<pixels.data.length;i+=4){const x=(i/4)%256,y=Math.floor(i/1024);pixels.data[i]=128+Math.sin(x*.3+y*.12)*35;pixels.data[i+1]=128+Math.cos(y*.24-x*.1)*35;pixels.data[i+2]=245;pixels.data[i+3]=255}ctx.putImageData(pixels,0,0)
 const normals=new T.CanvasTexture(canvas);normals.wrapS=normals.wrapT=T.RepeatWrapping
 const plasterCanvas=document.createElement('canvas');plasterCanvas.width=256;plasterCanvas.height=256;const pc=plasterCanvas.getContext('2d'),px=pc.createImageData(256,256)
 let seed=54;for(let i=0;i<px.data.length;i+=4){seed=(seed*1664525+1013904223)>>>0;const c=180+seed/4294967295*60;px.data[i]=px.data[i+1]=px.data[i+2]=c;px.data[i+3]=255}pc.putImageData(px,0,0)
 const plaster=new T.CanvasTexture(plasterCanvas);plaster.wrapS=plaster.wrapT=T.RepeatWrapping;plaster.repeat.set(3,3)
 function mat(color){return new T.MeshStandardMaterial({color,roughness:.85,bumpMap:plaster,bumpScale:.012})}
 function mesh(g,m,x=0,y=0,z=0,parent=root){const o=new T.Mesh(g,m);o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;parent.add(o);return o}
 function box(w,h,d,m,x,y,z){return mesh(new T.BoxGeometry(w,h,d),m,x,y,z)}
 function arch(x,z,m,rotation=0){const group=new T.Group();group.position.set(x,0,z);group.rotation.y=rotation;root.add(group);const shape=new T.Shape();shape.moveTo(-1.8,0);shape.lineTo(-1.8,9);shape.lineTo(1.8,9);shape.lineTo(1.8,0);shape.lineTo(1.05,0);shape.lineTo(1.05,4.5);shape.absarc(0,4.5,1.05,0,Math.PI,false);shape.lineTo(-1.05,0);shape.closePath();mesh(new T.ExtrudeGeometry(shape,{depth:.5,bevelEnabled:true,bevelSegments:2,steps:1,bevelSize:.045,bevelThickness:.045,curveSegments:36}),m,0,0,0,group);return group}
 function cleanup(){proteinScene?.dispose();proteinScene=null;if(root){const materials=new Set(),geometries=new Set();root.traverse(o=>{if(o.geometry)geometries.add(o.geometry);o.shadow?.map?.dispose();o.userData.ownedTexture?.dispose();if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>materials.add(m))});geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());scene.remove(root);root=null}water?.getRenderTarget?.().dispose();water=null}
 function show(path){cleanup();route=path;reducedFrame=false;
 if(path==='/'||path==='/login'||path==='/about'){proteinScene=path==='/'?createHomeScene():path==='/about'?createWorldScene():createBindingScene();renderer.shadowMap.enabled=false;renderer.physicallyCorrectLights=false;renderer.toneMappingExposure=1;resize();tickScene();return}
 renderer.shadowMap.enabled=true;renderer.physicallyCorrectLights=false;renderer.toneMappingExposure=.9;root=new T.Group();scene.add(root);const project=path==='/project';scene.background=new T.Color(project?'#e9e9e7':'#e6c3c4');scene.fog=new T.Fog(scene.background,22,70)
 root.add(new T.HemisphereLight(0xffeeee,0x8b8196,.9))
 const sun=new T.DirectionalLight(0xffe9dd,1.65);sun.position.set(-4,13,8);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-18,right:18,top:18,bottom:-18,near:.5,far:70});sun.shadow.bias=-.001;root.add(sun)
 const pink=mat('#ece9e7')
 for(let i=0;i<6;i++){arch(-8,-i*4,pink,Math.PI/2);arch(8,-i*4,pink,Math.PI/2)}
 box(20,.35,35,pink,0,-.35,-8)
 water=new Water(new T.PlaneGeometry(120,120),{textureWidth:512,textureHeight:512,waterNormals:normals,sunDirection:sun.position.clone().normalize(),sunColor:0xffe5e1,waterColor:project?0xb8c5c9:0x9c91a5,distortionScale:1.15,fog:true});water.rotation.x=-Math.PI/2;water.position.y=project?-.28:.05;root.add(water)
 const dust=new T.BufferGeometry(),positions=[];for(let i=0;i<90;i++)positions.push(Math.sin(i*79)*17,1+(i%17)*.65,-20+(i*3.29)%32);dust.setAttribute('position',new T.Float32BufferAttribute(positions,3));const points=new T.Points(dust,new T.PointsMaterial({color:0xffffff,size:.035,transparent:true,opacity:.7}));root.add(points)
 update=t=>{water.material.uniforms.time.value=t*.2;points.rotation.y=Math.sin(t*.08)*.035}
 resize();tickScene();}
 function resize(){renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();reducedFrame=false}
 function tickScene(){if(proteinScene){proteinScene.render(renderer,innerWidth,innerHeight,time,travel,aim);return}const mobile=innerWidth<800;pointer.lerp(aim,.035);if(route==='/project'){camera.position.set(pointer.x*.3,3.5, mobile?15:11);camera.lookAt(0,3,-10)}else{camera.position.set(pointer.x*.4,2-pointer.y*.3,mobile?16:12);camera.lookAt(0,1,-2)}camera.position.z-=travel*3.5;camera.rotation.z+=travel*.05;update(time);renderer.render(scene,camera)}
 function loop(now){frame=requestAnimationFrame(loop);const dt=Math.min((now-previous)/1000,.05);previous=now;if(paused||document.hidden||(route==='/project'&&scrollY>innerHeight&&travel===0))return;if(reduced.matches&&travel===0&&reducedFrame)return;reducedFrame=reduced.matches&&travel===0;if(!reduced.matches)time+=dt;tickScene()}
 const move=e=>aim.set(e.clientX/innerWidth-.5,e.clientY/innerHeight-.5);window.addEventListener('pointermove',move);window.addEventListener('resize',resize);frame=requestAnimationFrame(loop)
 return {show,resize,pause(){paused=true},resume(){paused=false},travel(value){travel=value},dispose(){cancelAnimationFrame(frame);cleanup();normals.dispose();plaster.dispose();renderer.dispose();window.removeEventListener('resize',resize);window.removeEventListener('pointermove',move)}}
}
