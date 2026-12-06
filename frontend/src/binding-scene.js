import * as T from 'three'
import site from './binding-scene.json'

// Home and login scene: the binding site itself, which is the thing this project produces.
//
// Everything here is measured, not decorative. The ribbon is the alpha-carbon trace of the EGFR
// kinase pocket, the compound is where AutoDock Vina placed it, and the dashes are the hydrogen
// bonds and hydrophobic contacts PLIP assigned to that pose. All of it comes from one real run
// of this project's own pipeline, written to binding-scene.json.
//
// It shows the pocket rather than the whole kinase on purpose: at whole-protein scale the ribbon
// becomes a tangle and the compound shrinks to a speck, which hides the one thing worth seeing.

const ELEMENTS = {
  C: {color: '#e8870f', radius: .40},
  N: {color: '#5b93ff', radius: .39},
  O: {color: '#ff6a52', radius: .37},
  S: {color: '#edb81e', radius: .45},
  F: {color: '#5fe0a0', radius: .32},
  Cl: {color: '#58cc63', radius: .44},
  default: {color: '#b9c3c9', radius: .40},
}
const LINKS = {
  'hydrogen bond': '#6fe4ff',
  'water bridge': '#9beeff',
  'salt bridge': '#ff86aa',
  'hydrophobic contact': '#ffc46b',
  'pi-stacking': '#c6a3ff',
  'pi-cation interaction': '#ff9fe0',
  'halogen bond': '#5ff0cf',
  default: '#c3d2de',
}
// The ribbon, in angstroms. Helices and strands are wide and flat; loops are thin and round.
const RIBBON = {H: 2.00, E: 1.75, C: .36}
const ARROW_WIDTH = 2.85, ARROW_TIP = .18, FLAT = .40, SUBDIVISIONS = 7
const FIT_RADIUS = 6.8         // world units the binding site is scaled to occupy
const ATOM_GAIN = 2.2          // the compound, drawn above true atomic scale so it reads

const element = symbol => ELEMENTS[symbol] || ELEMENTS.default
// This build of three predates colour management: a hex is taken as a linear value and comes out
// washed once the frame is encoded to sRGB. Convert, so the colours arrive as they were chosen.
const tone = hex => new T.Color(hex).convertSRGBToLinear()
const vec = p => new T.Vector3(p[0], p[1], p[2])

export function createBindingScene() {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(42, 1, .1, 200)
  const geometries = new Set(), materials = new Set(), textures = new Set()
  const own = item => {
    if (item.geometry) geometries.add(item.geometry)
    if (item.material) materials.add(item.material)
    return item
  }

  // Warm vertical wash, so the page colour continues behind the structure.
  const sky = document.createElement('canvas'); sky.width = 4; sky.height = 256
  const paint = sky.getContext('2d'), wash = paint.createLinearGradient(0, 0, 0, 256)
  wash.addColorStop(0, '#f1cbc7'); wash.addColorStop(.5, '#ebc6c4'); wash.addColorStop(1, '#e2d2cc')
  paint.fillStyle = wash; paint.fillRect(0, 0, 4, 256)
  const backdrop = new T.CanvasTexture(sky); backdrop.encoding = T.sRGBEncoding
  textures.add(backdrop); scene.background = backdrop

  const complex = new T.Group(); scene.add(complex)
  const spin = new T.Group(); complex.add(spin)

  // ---------------------------------------------------------------- lighting
  // Against a pale page the structure reads through saturation and crisp highlights, so the key
  // light is strong and the ambient stays low enough to keep the deep colours deep.
  scene.add(new T.HemisphereLight('#ffeede', '#2d4a4e', .58))
  const key = new T.DirectionalLight('#fffaf2', 1.75); key.position.set(-7, 10, 9); scene.add(key)
  const rim = new T.DirectionalLight('#7fe8d4', 1.0); rim.position.set(8, -2, -8); scene.add(rim)
  const warm = new T.DirectionalLight('#ffd2a0', .75); warm.position.set(9, 5, 5); scene.add(warm)
  // Sits at the compound, so the pocket is the brightest place in the frame.
  const pocketLight = new T.PointLight('#ffbe63', 9, 13, 2); spin.add(pocketLight)

  // ---------------------------------------------------------------- the cartoon ribbon
  const colours = {H: tone('#0d8f74'), E: tone('#17689e'), C: tone('#4a7f7a')}
  const ribbonMaterial = new T.MeshStandardMaterial({
    vertexColors: true, roughness: .44, metalness: .08,
    side: T.DoubleSide, flatShading: false})
  materials.add(ribbonMaterial)

  for (const strand of site.strands) {
    const points = strand.points.map(vec), ss = strand.ss
    if (points.length < 4) continue

    // Width per residue, with an arrowhead on the last two residues of every strand run.
    const widths = [...ss].map(code => RIBBON[code] ?? RIBBON.C)
    for (let i = 0; i < ss.length; i++) {
      if (ss[i] !== 'E' || (i + 1 < ss.length && ss[i + 1] === 'E')) continue
      if (i >= 1 && ss[i - 1] === 'E') widths[i - 1] = ARROW_WIDTH
      widths[i] = ARROW_TIP
    }

    // Ribbon orientation. The face of a protein ribbon lies in the plane of the local turn, so
    // the side vector comes from the curvature of the trace; each one is flipped to agree with
    // the last, otherwise the ribbon tears itself in half at every bend.
    const sides = points.map((p, i) => {
      const before = points[i - 1] || points[i], after = points[i + 1] || points[i]
      const side = new T.Vector3().crossVectors(
        new T.Vector3().subVectors(after, p), new T.Vector3().subVectors(before, p))
      return side.lengthSq() < 1e-6 ? null : side.normalize()
    })
    let last = new T.Vector3(0, 0, 1)
    for (let i = 0; i < sides.length; i++) {
      if (!sides[i]) sides[i] = last.clone()
      if (sides[i].dot(last) < 0) sides[i].negate()
      last = sides[i]
    }

    const curve = new T.CatmullRomCurve3(points, false, 'centripetal', .5)
    const steps = (points.length - 1) * SUBDIVISIONS
    const ring = 10, position = [], normal = [], colour = [], index = []
    const tangent = new T.Vector3(), face = new T.Vector3(), up = new T.Vector3()
    const point = new T.Vector3(), shade = new T.Color()

    for (let s = 0; s <= steps; s++) {
      const t = s / steps, slot = t * (points.length - 1)
      const i = Math.min(points.length - 2, Math.floor(slot)), f = slot - i
      curve.getPointAt(t, point)
      curve.getTangentAt(t, tangent).normalize()
      face.copy(sides[i]).lerp(sides[i + 1], f)
      // Keep the face square to the path, then rebuild a clean frame from it.
      face.addScaledVector(tangent, -face.dot(tangent))
      if (face.lengthSq() < 1e-6) face.set(0, 0, 1).addScaledVector(tangent, -tangent.z)
      face.normalize()
      up.crossVectors(tangent, face).normalize()

      const wide = widths[i] + (widths[i + 1] - widths[i]) * f
      const thick = Math.min(FLAT, wide)
      shade.copy(colours[ss[i]] || colours.C).lerp(colours[ss[i + 1]] || colours.C, f)

      for (let j = 0; j < ring; j++) {
        const a = j / ring * Math.PI * 2, cos = Math.cos(a), sin = Math.sin(a)
        position.push(point.x + face.x * wide * cos + up.x * thick * sin,
                      point.y + face.y * wide * cos + up.y * thick * sin,
                      point.z + face.z * wide * cos + up.z * thick * sin)
        const nx = face.x * cos / wide + up.x * sin / thick
        const ny = face.y * cos / wide + up.y * sin / thick
        const nz = face.z * cos / wide + up.z * sin / thick
        const len = Math.hypot(nx, ny, nz) || 1
        normal.push(nx / len, ny / len, nz / len)
        colour.push(shade.r, shade.g, shade.b)
      }
    }
    for (let s = 0; s < steps; s++) {
      for (let j = 0; j < ring; j++) {
        const a = s * ring + j, b = s * ring + (j + 1) % ring
        index.push(a, b, a + ring, b, b + ring, a + ring)
      }
    }
    // Close both ends so a cut strand is not a hollow pipe.
    for (const [base, flip] of [[0, false], [steps * ring, true]]) {
      for (let j = 1; j < ring - 1; j++) {
        const tri = [base, base + j, base + j + 1]
        index.push(...(flip ? tri : tri.reverse()))
      }
    }
    const shape = new T.BufferGeometry()
    shape.setAttribute('position', new T.Float32BufferAttribute(position, 3))
    shape.setAttribute('normal', new T.Float32BufferAttribute(normal, 3))
    shape.setAttribute('color', new T.Float32BufferAttribute(colour, 3))
    shape.setIndex(index)
    geometries.add(shape)
    spin.add(new T.Mesh(shape, ribbonMaterial))
  }

  // ---------------------------------------------------------------- the compound
  const ligand = new T.Group(); spin.add(ligand)
  const ball = new T.SphereGeometry(1, 32, 22); geometries.add(ball)
  const shells = new Map()
  function shell(symbol) {
    if (!shells.has(symbol)) {
      const base = element(symbol)
      shells.set(symbol, own({material: new T.MeshStandardMaterial({
        color: tone(base.color), metalness: .22, roughness: .30,
        emissive: tone(base.color).multiplyScalar(.14)})}).material)
    }
    return shells.get(symbol)
  }
  const places = site.atoms.map(a => vec(a.p))
  const atoms = site.atoms.map((atom, i) => {
    const sphere = new T.Mesh(ball, shell(atom.e))
    sphere.position.copy(places[i])
    sphere.userData.rest = element(atom.e).radius * ATOM_GAIN
    sphere.scale.setScalar(sphere.userData.rest)
    ligand.add(sphere)
    return sphere
  })

  const stick = new T.CylinderGeometry(1, 1, 1, 14); geometries.add(stick)
  const axis = new T.Vector3(0, 1, 0), aside = new T.Vector3()
  for (const bond of site.bonds) {
    const from = places[bond.a], to = places[bond.b], length = from.distanceTo(to)
    if (!length) continue
    const along = new T.Vector3().subVectors(to, from).normalize()
    const lanes = bond.o === 3 ? [-.17, 0, .17] : bond.o === 2 ? [-.12, .12] : [0]
    const radius = (bond.o === 1 ? .15 : .095) * ATOM_GAIN
    aside.set(0, 1, 0)
    if (Math.abs(along.dot(aside)) > .9) aside.set(1, 0, 0)
    const sideways = new T.Vector3().crossVectors(along, aside).normalize()
    for (const lane of lanes) for (const half of [0, 1]) {
      const tube = new T.Mesh(stick, shell(site.atoms[half ? bond.b : bond.a].e))
      tube.scale.set(radius, length / 2, radius)
      tube.position.copy(from).addScaledVector(along, length * (half ? .75 : .25))
        .addScaledVector(sideways, lane * ATOM_GAIN)
      tube.quaternion.setFromUnitVectors(axis, along)
      ligand.add(tube)
    }
  }

  // ---------------------------------------------------------------- the measured interactions
  const dash = new T.CylinderGeometry(1, 1, 1, 8); geometries.add(dash)
  const dashShells = new Map()
  for (const link of site.links || []) {
    const colour = LINKS[link.type] || LINKS.default
    if (!dashShells.has(colour)) dashShells.set(colour, own({material: new T.MeshStandardMaterial({
      color: tone(colour), emissive: tone(colour).multiplyScalar(.75), roughness: .35})}).material)
    const from = vec(link.from), to = vec(link.to)
    const along = new T.Vector3().subVectors(to, from), span = along.length()
    if (!span) continue
    along.normalize()
    const stride = .62, solid = .36
    for (let travelled = 0; travelled + solid <= span; travelled += stride) {
      const piece = new T.Mesh(dash, dashShells.get(colour))
      piece.scale.set(.11, solid, .11)
      piece.position.copy(from).addScaledVector(along, travelled + solid / 2)
      piece.quaternion.setFromUnitVectors(axis, along)
      spin.add(piece)
    }
  }

  // A tight warm halo, only as wide as the compound, so the eye lands in the pocket.
  const halo = document.createElement('canvas'); halo.width = halo.height = 128
  const glow = halo.getContext('2d'), bloom = glow.createRadialGradient(64, 64, 0, 64, 64, 64)
  bloom.addColorStop(0, 'rgba(255,208,146,.34)'); bloom.addColorStop(.38, 'rgba(255,184,104,.12)')
  bloom.addColorStop(1, 'rgba(255,170,90,0)')
  glow.fillStyle = bloom; glow.fillRect(0, 0, 128, 128)
  const haloTexture = new T.CanvasTexture(halo); haloTexture.encoding = T.sRGBEncoding
  textures.add(haloTexture)
  const flare = own(new T.Sprite(new T.SpriteMaterial({map: haloTexture, transparent: true,
    depthWrite: false, depthTest: false, blending: T.AdditiveBlending})))
  flare.renderOrder = 2
  complex.add(flare)

  // Scale the whole site to a fixed on-screen size. The coordinates were centred on the
  // compound, so the pocket stays at the origin however the structure turns.
  const reach = site.strands.reduce((most, strand) =>
    strand.points.reduce((m, p) => Math.max(m, Math.hypot(...p)), most), 1)
  spin.scale.setScalar(FIT_RADIUS / reach)
  flare.scale.setScalar(FIT_RADIUS * .34)

  // ---------------------------------------------------------------- pointer control
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const raycaster = new T.Raycaster(), ndc = new T.Vector2()
  const aim = {x: 0, y: 0}, held = {x: 0, y: 0}
  let drift = 0, drag = false, lastX = 0, lastY = 0, momentum = 0, hovered = null, previous = 0
  const steerable = target => !target.closest('a,button,input,textarea,select,header,#menu,.account-panel,.hero-copy')

  function move(event) {
    if (event.pointerType === 'touch') return
    aim.x = event.clientX / innerWidth - .5
    aim.y = event.clientY / innerHeight - .5
    if (drag) {
      held.x += (event.clientX - lastX) * .0075
      held.y = Math.max(-.9, Math.min(.9, held.y + (event.clientY - lastY) * .005))
      momentum = (event.clientX - lastX) * .0012
    }
    lastX = event.clientX; lastY = event.clientY
    if (!steerable(event.target instanceof Element ? event.target : document.body)) { setHover(null); return }
    ndc.set(event.clientX / innerWidth * 2 - 1, 1 - event.clientY / innerHeight * 2)
    raycaster.setFromCamera(ndc, camera)
    setHover(raycaster.intersectObjects(atoms, false)[0]?.object || null)
  }
  function setHover(object) {
    if (hovered === object) return
    hovered = object
    document.body.classList.toggle('atom-hover', !!object)
  }
  function down(event) {
    if (event.button !== 0 || !(event.target instanceof Element) || !steerable(event.target)) return
    drag = true; lastX = event.clientX; lastY = event.clientY; momentum = 0
  }
  const release = () => { drag = false }
  const leave = () => { drag = false; setHover(null) }
  window.addEventListener('pointermove', move, {passive: true})
  window.addEventListener('pointerdown', down)
  window.addEventListener('pointerup', release)
  window.addEventListener('pointercancel', leave)
  window.addEventListener('blur', leave)

  function render(renderer, width, height, time, travel) {
    const dt = Math.max(0, Math.min(time - previous, .05)); previous = time
    const still = reduced.matches
    const mobile = width < 760

    if (!still) {
      if (!drag) { held.x += momentum; momentum *= .94 }
      drift = time * .06
    }
    spin.rotation.y += ((still ? .5 : drift + held.x + aim.x * .7) - spin.rotation.y) * Math.min(1, dt * 3.4)
    spin.rotation.x += ((still ? .1 : held.y + aim.y * .38) - spin.rotation.x) * Math.min(1, dt * 3.4)

    const beside = document.body.dataset.route === '/login' ? -2.0 : 3.2
    complex.position.set(mobile ? 0 : beside, mobile ? -3.4 : .1, still ? 0 : Math.sin(time * .35) * .08)
    complex.scale.setScalar(mobile ? .62 : 1)
    flare.position.set(0, 0, 0)

    for (const atom of atoms) {
      const wanted = atom.userData.rest * (atom === hovered ? 1.28 : 1)
      atom.scale.setScalar(atom.scale.x + (wanted - atom.scale.x) * Math.min(1, dt * 9))
    }

    camera.aspect = width / height
    const room = Math.min(width / 1440, height / 900, 1)
    camera.position.set(aim.x * -1.1, .6 + aim.y * -.7, (mobile ? 32 : 24 + (1 - room) * 9) - travel * 3)
    camera.lookAt(mobile ? 0 : beside * .55, mobile ? 0 : .05, 0)
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
  }

  function dispose() {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerdown', down)
    window.removeEventListener('pointerup', release)
    window.removeEventListener('pointercancel', leave)
    window.removeEventListener('blur', leave)
    document.body.classList.remove('atom-hover')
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
