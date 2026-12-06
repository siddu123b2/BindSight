import * as T from 'three'
import site from './binding-scene.json'

// The About page background: BindSight World.
//
// Form follows the reference studio's World experience, inspected live at unseen.co/world/ on
// 2026-12-06: a near-black room, one large wireframe globe built from clean latitude and
// longitude lines (not a triangulated mesh), flat unlit plates floating around it, and
// drag-to-rotate as the only navigation. Lighting is irrelevant there and here - nothing in
// this scene is shaded; it is all lines and emissive planes.
//
// What is drawn, though, is this project's own material. The trace at the centre is the real
// EGFR kinase pocket and the real docked erlotinib pose from binding-scene.json, the same run
// the Home page shows. The plates carry the measured test figures from the model registry.
// Nothing here is invented scenery.

const RADIUS = 7.4           // globe radius in world units
const LATITUDES = 15         // horizontal rings, excluding the poles
const MERIDIANS = 24         // vertical lines
const SITE_FIT = 3.1         // world units the binding site occupies at the globe's centre

const tone = hex => new T.Color(hex).convertSRGBToLinear()

// The measured figures the plates carry. Kept beside the page that quotes them so the two
// cannot drift apart; both come from backend/weights/registry.json.
export const PLATES = [
  {name: 'DAVIS', unit: 'pKd', mse: '0.716', ci: '0.622'},
  {name: 'KIBA', unit: 'KIBA score', mse: '0.575', ci: '0.565'},
  {name: 'METZ', unit: 'pKi', mse: '0.762', ci: '0.634'},
]

function platePaint({name, unit, mse, ci}) {
  const canvas = document.createElement('canvas')
  canvas.width = 640; canvas.height = 400
  const d = canvas.getContext('2d')
  d.fillStyle = '#0d1416'; d.fillRect(0, 0, 640, 400)
  d.strokeStyle = '#4e6d72'; d.lineWidth = 3; d.strokeRect(1.5, 1.5, 637, 397)
  d.fillStyle = '#7f9ba0'
  d.font = '500 26px "DM Sans", Arial, sans-serif'
  d.fillText('HELD-OUT TEST', 44, 74)
  d.fillStyle = '#f2f6f3'
  d.font = '400 92px "DM Sans", Arial, sans-serif'
  d.fillText(name, 40, 178)
  d.fillStyle = '#8fb3a6'
  d.font = '400 26px "DM Sans", Arial, sans-serif'
  d.fillText(unit, 44, 224)
  d.strokeStyle = '#2d4347'; d.lineWidth = 2
  d.beginPath(); d.moveTo(44, 262); d.lineTo(596, 262); d.stroke()
  d.fillStyle = '#7f9ba0'; d.font = '400 24px "DM Sans", Arial, sans-serif'
  d.fillText('MSE', 44, 312); d.fillText('CI', 330, 312)
  d.fillStyle = '#e8efe9'; d.font = '400 54px "DM Sans", Arial, sans-serif'
  d.fillText(mse, 44, 364); d.fillText(ci, 330, 364)
  return canvas
}

export function createWorldScene() {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(42, 1, .1, 200)
  const geometries = new Set(), materials = new Set(), textures = new Set()
  scene.background = tone('#07090a')
  scene.fog = new T.FogExp2(tone('#07090a'), .034)

  const globe = new T.Group()          // the wireframe sphere and everything pinned to it
  const inner = new T.Group()          // the binding site, which turns with the globe
  scene.add(globe); globe.add(inner)

  const keep = item => {
    if (item.geometry) geometries.add(item.geometry)
    if (item.material) materials.add(item.material)
    return item
  }

  // ------------------------------------------------------------------ the globe
  // Latitude rings and meridians as separate line loops, which is what the reference draws.
  // A WireframeGeometry over a sphere would add the triangle diagonals, and the grid would
  // read as a mesh rather than a globe.
  const grid = []
  for (let i = 1; i <= LATITUDES; i++) {
    const phi = Math.PI * i / (LATITUDES + 1), y = Math.cos(phi) * RADIUS, r = Math.sin(phi) * RADIUS
    for (let s = 0; s <= 96; s++) {
      const a = s / 96 * Math.PI * 2
      grid.push(Math.cos(a) * r, y, Math.sin(a) * r)
      if (s && s < 96) grid.push(Math.cos(a) * r, y, Math.sin(a) * r)
    }
  }
  for (let m = 0; m < MERIDIANS; m++) {
    const a = m / MERIDIANS * Math.PI * 2
    for (let s = 0; s <= 64; s++) {
      const phi = s / 64 * Math.PI, r = Math.sin(phi) * RADIUS
      grid.push(Math.cos(a) * r, Math.cos(phi) * RADIUS, Math.sin(a) * r)
      if (s && s < 64) grid.push(Math.cos(a) * r, Math.cos(phi) * RADIUS, Math.sin(a) * r)
    }
  }
  const gridGeometry = new T.BufferGeometry()
  gridGeometry.setAttribute('position', new T.Float32BufferAttribute(grid, 3))
  globe.add(keep(new T.LineSegments(gridGeometry, new T.LineBasicMaterial({
    color: tone('#3d565c'), transparent: true, opacity: .5, fog: true,
  }))))

  // ------------------------------------------------------------- the real binding site
  // Scaled into the middle of the globe. Coordinates are angstroms from the project's own
  // docking run, so the shape is the measured one; only the overall size is chosen.
  const bounds = new T.Box3()
  for (const strand of site.strands) for (const p of strand.points) bounds.expandByPoint(new T.Vector3(...p))
  for (const atom of site.atoms) bounds.expandByPoint(new T.Vector3(...atom.p))
  const centre = bounds.getCenter(new T.Vector3())
  const fit = SITE_FIT / (bounds.getSize(new T.Vector3()).length() / 2 || 1)
  const place = p => new T.Vector3(...p).sub(centre).multiplyScalar(fit)

  for (const strand of site.strands) {
    if (strand.points.length < 2) continue
    const curve = new T.CatmullRomCurve3(strand.points.map(place))
    globe.add(keep(new T.Line(
      new T.BufferGeometry().setFromPoints(curve.getPoints(strand.points.length * 8)),
      new T.LineBasicMaterial({color: tone('#63d2ad'), transparent: true, opacity: .85}))))
  }
  const ligand = []
  for (const atom of site.atoms) ligand.push(...place(atom.p).toArray())
  const ligandGeometry = new T.BufferGeometry()
  ligandGeometry.setAttribute('position', new T.Float32BufferAttribute(ligand, 3))
  globe.add(keep(new T.Points(ligandGeometry, new T.PointsMaterial({
    color: tone('#ffb86b'), size: .17, transparent: true, opacity: .95, sizeAttenuation: true,
  }))))
  // The PLIP-assigned contacts for this pose, as the lines they are.
  const contacts = []
  for (const link of site.links) contacts.push(...place(link.from).toArray(), ...place(link.to).toArray())
  const contactGeometry = new T.BufferGeometry()
  contactGeometry.setAttribute('position', new T.Float32BufferAttribute(contacts, 3))
  globe.add(keep(new T.LineSegments(contactGeometry, new T.LineBasicMaterial({
    color: tone('#7fe4ff'), transparent: true, opacity: .6,
  }))))

  // ------------------------------------------------------------------ floating plates
  // Positioned on the globe's shell and billboarded, which is how the reference's media cards
  // behave: they orbit with the sphere but stay square to the camera.
  const plates = []
  function plate(texture, ratio, scale, lat, lon) {
    const mesh = keep(new T.Mesh(
      new T.PlaneGeometry(scale * ratio, scale),
      new T.MeshBasicMaterial({map: texture, transparent: true, opacity: 0, fog: true, depthWrite: false})))
    const phi = (90 - lat) * Math.PI / 180, theta = lon * Math.PI / 180
    mesh.userData.home = new T.Vector3(
      Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta)
    ).multiplyScalar(RADIUS * 1.02)
    mesh.userData.bob = Math.random() * Math.PI * 2
    globe.add(mesh); plates.push(mesh)
    return mesh
  }

  for (const [index, figures] of PLATES.entries()) {
    const texture = new T.CanvasTexture(platePaint(figures))
    texture.encoding = T.sRGBEncoding
    textures.add(texture)
    plate(texture, 1.6, 2.4, [34, -33, 30][index], [40, 155, 268][index])
  }
  // The one photographic plate is a render of a real deposited complex, not an illustration.
  const loader = new T.TextureLoader()
  loader.load('/images/egfr-erlotinib.png', texture => {
    texture.encoding = T.sRGBEncoding
    textures.add(texture)
    plate(texture, 1920 / 1560, 3.2, -31, 330)
  }, undefined, () => {})

  // ------------------------------------------------------------------ pointer control
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const held = {x: 0, y: 0}
  let drag = false, lastX = 0, lastY = 0, momentum = 0, previous = 0, reveal = 0
  // Dragging the page chrome should still select text and press buttons; only the open scene
  // steers the globe.
  const steerable = target => !target.closest('a,button,input,textarea,select,summary,header,#menu,[role=tablist]')

  function down(event) {
    if (event.button !== 0 || !(event.target instanceof Element) || !steerable(event.target)) return
    drag = true; lastX = event.clientX; lastY = event.clientY; momentum = 0
    document.body.classList.add('world-dragging')
  }
  function move(event) {
    if (!drag) return
    held.x += (event.clientX - lastX) * .006
    held.y = Math.max(-.7, Math.min(.7, held.y + (event.clientY - lastY) * .004))
    momentum = (event.clientX - lastX) * .001
    lastX = event.clientX; lastY = event.clientY
  }
  const release = () => { drag = false; document.body.classList.remove('world-dragging') }
  window.addEventListener('pointerdown', down)
  window.addEventListener('pointermove', move, {passive: true})
  window.addEventListener('pointerup', release)
  window.addEventListener('pointercancel', release)
  window.addEventListener('blur', release)

  function render(renderer, width, height, time, travel, aim) {
    const dt = Math.max(0, Math.min(time - previous, .05)); previous = time
    const still = reduced.matches
    const mobile = width < 760

    // The entrance fades the world up rather than holding the page behind a loading screen.
    reveal = Math.min(1, reveal + dt * (still ? 4 : 1.1))
    const eased = reveal * reveal * (3 - 2 * reveal)

    if (!still && !drag) { held.x += momentum; momentum *= .95 }
    const spin = still ? .6 : time * .035 + held.x
    globe.rotation.y += (spin - globe.rotation.y) * Math.min(1, dt * 4)
    globe.rotation.x += ((still ? .08 : held.y + (aim?.y || 0) * .12) - globe.rotation.x) * Math.min(1, dt * 4)
    globe.rotation.z = still ? 0 : Math.sin(time * .07) * .03
    inner.rotation.y = still ? 0 : -time * .12

    for (const mesh of plates) {
      mesh.position.copy(mesh.userData.home)
      if (!still) mesh.position.multiplyScalar(1 + Math.sin(time * .5 + mesh.userData.bob) * .012)
      // Square to the camera, and faded out while facing away so the globe reads as solid depth.
      mesh.quaternion.copy(camera.quaternion).premultiply(globe.quaternion.clone().invert())
      const facing = mesh.getWorldPosition(new T.Vector3()).normalize().z
      mesh.material.opacity = eased * Math.max(0, Math.min(1, (facing + .25) * 1.6)) * .92
    }

    camera.aspect = width / height
    const room = Math.min(width / 1512, height / 900, 1)
    camera.position.set(
      (aim?.x || 0) * -.9,
      (aim?.y || 0) * -.5,
      (mobile ? 31 : 21.5 + (1 - room) * 8) - travel * 4 + (1 - eased) * 6)
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
  }

  function dispose() {
    window.removeEventListener('pointerdown', down)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', release)
    window.removeEventListener('pointercancel', release)
    window.removeEventListener('blur', release)
    document.body.classList.remove('world-dragging')
    scene.traverse(item => {
      if (item.geometry) geometries.add(item.geometry)
      if (item.material) (Array.isArray(item.material) ? item.material : [item.material]).forEach(m => materials.add(m))
    })
    geometries.forEach(g => g.dispose())
    materials.forEach(m => m.dispose())
    textures.forEach(t => t.dispose())
  }

  return {render, dispose}
}
