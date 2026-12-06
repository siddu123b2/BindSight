import * as T from 'three'

// A decorative molecular sculpture for the landing page.
export function createHomeScene() {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 40)
  camera.position.z = 16
  const sculpture = new T.Group()
  scene.add(sculpture)

  const light = new T.DirectionalLight(0xfff8f1, 1.35)
  light.position.set(-3, 7, 6)
  scene.add(light, new T.HemisphereLight(0xffede1, 0x835d61, .85))

  // A broad studio softbox and a darker floor reflected in the polished shells.
  const studio = document.createElement('canvas')
  studio.width = 512
  studio.height = 256
  const ctx = studio.getContext('2d')
  const wall = ctx.createLinearGradient(0, 0, 0, 256)
  for (const [at, color] of [[0,'#f9ebdf'],[.43,'#c9aca0'],[.55,'#6a5351'],[.7,'#9c7872'],[1,'#e9baa9']]) wall.addColorStop(at,color)
  ctx.fillStyle = wall
  ctx.fillRect(0,0,512,256)
  ctx.fillStyle = '#fffaf0'
  ctx.fillRect(22,27,124,58)
  ctx.fillRect(320,64,34,92)
  const reflection = new T.CanvasTexture(studio)
  reflection.mapping = T.EquirectangularReflectionMapping
  reflection.encoding = T.sRGBEncoding

  function lacquer(color, shininess, reflectivity) {
    return new T.MeshPhongMaterial({
      color:new T.Color(color).convertSRGBToLinear(), specular:0xfff5e6,
      shininess, envMap:reflection, combine:T.MixOperation, reflectivity
    })
  }
  const pearl = lacquer('#f8dcc4',48,.24)
  const rose = lacquer('#d78d8d',53,.20)
  const graphite = lacquer('#463b38',65,.14)
  const copper = lacquer('#bb8078',74,.27)
  const ink = new T.MeshBasicMaterial({color:0x24201f,toneMapped:false})
  const sphere = new T.SphereGeometry(1,40,28)
  const cylinder = new T.CylinderGeometry(.037,.037,1,12)
  const up = new T.Vector3(0,1,0)

  function bond(a,b) {
    const rod = new T.Mesh(cylinder,copper)
    const direction = new T.Vector3().subVectors(b,a)
    rod.position.copy(a).lerp(b,.5)
    rod.scale.y = direction.length()
    rod.quaternion.setFromUnitVectors(up,direction.normalize())
    sculpture.add(rod)
  }
  function atom(point,material,radius) {
    const bead = new T.Mesh(sphere,material)
    bead.position.copy(point)
    bead.scale.setScalar(radius)
    sculpture.add(bead)
  }

  // Offset the three six-membered rings so the silhouette stays open as it turns.
  const rings = []
  const finishes = [pearl,rose,graphite,pearl,graphite,rose]
  const radii = [.36,.29,.20,.31,.19,.37]
  for (let level=0; level<3; level++) {
    const ring = []
    for (let i=0; i<6; i++) {
      const angle = i*Math.PI/3 + level*.65
      const point = new T.Vector3(
        1.27*Math.cos(angle) + (level-1)*.26,
        (level-1)*1.13 + .40*Math.sin(angle) + .17*Math.cos(angle),
        .94*Math.sin(angle)
      )
      const index = (i+level*2)%6
      atom(point,finishes[index],radii[index])
      ring.push(point)
    }
    ring.forEach((p,i)=>bond(p, ring[(i+1)%6]))
    if (level) for (const i of [0,2,4]) bond(rings[level-1][i], ring[i])
    rings.push(ring)
  }
  for (const [anchor, coords, finish, size] of [
    [rings[2][1],[.37,2.11,-.28],rose,.32],
    [rings[0][4],[-.34,-2.05,.12],graphite,.23],
    [rings[2][3],[-1.48,1.26,.42],pearl,.22]
  ]) {
    const tip = new T.Vector3(...coords)
    atom(tip,finish,size)
    bond(anchor,tip)
    if (anchor===rings[2][1] || anchor===rings[0][4]) {
      const end = tip.clone().add(new T.Vector3(-.55,tip.y>0?.35:-.21,.08))
      atom(end,tip.y>0?graphite:rose,.22)
      bond(tip,end)
    }
  }

  const hoop = new T.TorusGeometry(1,.004,8,180)
  for (const [rx,ry,rz] of [[1.20,.17,-.42],[.99,-.4,.84],[1.08,.30,.14]]) {
    const orbit = new T.Mesh(hoop,ink)
    orbit.scale.set(2.42,2.05,2)
    orbit.rotation.set(rx,ry,rz,'ZXY')
    sculpture.add(orbit)
  }

  let yaw=0, pitch=0, previous=null
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  function render(renderer,width,height,time,travel,pointer) {
    const dt = previous===null?0:Math.min(.06,Math.max(0,time-previous))
    previous=time
    const ease = 1-Math.exp(-1.45*dt)
    yaw += (pointer.x*.80-yaw)*ease
    pitch += (pointer.y*.48-pitch)*ease
    const still = reduced.matches
    const t = still?0:time
    const mobile = width<=700
    const aspect = width/height
    camera.left=-aspect; camera.right=aspect
    camera.updateProjectionMatrix()
    const size = mobile ? Math.min(.145,aspect*.33) : Math.min(.264,aspect*.142)
    sculpture.scale.setScalar(size*(1+.09*travel))
    sculpture.position.set(mobile?0:aspect*.49,(mobile?-.31:.01)+size*.085*Math.sin(t*.64),0)
    sculpture.rotation.set(.09+(still?0:pitch),-.24+(still?0:yaw)+.055*Math.sin(t*.28),.09+.018*Math.sin(t*.49))
    renderer.render(scene,camera)
  }
  function dispose() {
    for (const item of [sphere,cylinder,hoop,pearl,rose,graphite,copper,ink,reflection]) item.dispose()
  }
  return {render,dispose}
}
