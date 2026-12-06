// Sorting a pose's contacts into the groups a chemist actually reads a pocket by.
//
// When the docking service ran PLIP, its assignment is used: it is proper chemistry, with
// protonation and geometry taken into account. When it did not — an older job, a manually
// loaded PDB, or a server without PLIP installed — the same groups are derived from the
// coordinates here. That is the point of this file: the picture is grouped and explained for
// every pose, rather than richly annotated for some and a bare distance list for the rest.
//
// The geometric rules are the standard distance cut-offs. They are coarser than PLIP, and the
// interface says which of the two produced what you are looking at.

// Order matters: a residue is claimed by the most specific group it qualifies for, and the
// groups are presented in this order. `scheme` is one of 3Dmol's carbon-colour schemes and
// `color` its bright match for the dark viewer; `ink` is the darker variant the pale panels use.
export const GROUPS = [
  {
    type: 'salt bridge', ink: '#a8850a', scheme: 'yellowCarbon', color: '#ffe14d',
    note: 'An oppositely charged pair: a positive group on one side, a negative one on the other. Strong, and often what anchors the compound in place.',
  },
  {
    type: 'hydrogen bond', ink: '#b4660a', scheme: 'orangeCarbon', color: '#ffa32e',
    note: 'A nitrogen or oxygen on the compound sharing a hydrogen with one on the protein. Directional, and usually the strongest single contributors to a pose.',
  },
  {
    type: 'pi-stacking', ink: '#b5209a', scheme: 'magentaCarbon', color: '#ff57d4',
    note: 'Two flat aromatic rings resting against each other, face to face or edge to face.',
  },
  {
    type: 'pi-cation interaction', ink: '#a33b96', scheme: 'magentaCarbon', color: '#ff8ae0',
    note: 'A positive charge sitting over the face of an aromatic ring.',
  },
  {
    type: 'halogen bond', ink: '#6b3fb5', scheme: 'purpleCarbon', color: '#c08bff',
    note: 'A fluorine, chlorine, bromine or iodine on the compound pointing at an oxygen or nitrogen on the protein.',
  },
  {
    type: 'water bridge', ink: '#2b6fa8', scheme: 'blueCarbon', color: '#7fc4ff',
    note: 'The compound and the protein both hydrogen-bond to the same water molecule, which links the two.',
  },
  {
    type: 'hydrophobic contact', ink: '#6b7280', scheme: 'whiteCarbon', color: '#eceee8',
    note: 'Carbon surfaces resting against one another, away from water. Each one is weak; there are usually many, and together they decide how well the compound fits.',
  },
  {
    type: 'close contact', ink: '#2f7a44', scheme: 'greenCarbon', color: '#9fd8a8',
    note: 'Atoms within four ångströms that none of the chemical rules above claims. Proximity, not an identified interaction.',
  },
]
const ORDER = new Map(GROUPS.map((group, i) => [group.type, i]))

const ANION = {ASP: ['OD1', 'OD2'], GLU: ['OE1', 'OE2']}
const CATION = {LYS: ['NZ'], ARG: ['NE', 'NH1', 'NH2'], HIS: ['ND1', 'NE2']}
const HYDROPHOBIC = new Set(['ALA', 'VAL', 'LEU', 'ILE', 'MET', 'PHE', 'TRP', 'PRO', 'TYR', 'CYS'])
const BACKBONE = new Set(['N', 'CA', 'C', 'O', 'OXT'])
const HALOGEN = new Set(['F', 'CL', 'BR', 'I'])
const POLAR = new Set(['N', 'O'])

const point = a => ({x: a.x, y: a.y, z: a.z})
const charged = (table, resn, atom) => (table[resn] || []).includes(atom)

// The chemical rule a single atom pair satisfies, or null when the pair is too far apart to
// matter. Checked most specific first, so a charged pair is never filed as a plain contact.
function rule(ligandElement, atom, distance) {
  const resn = (atom.resn || '').toUpperCase(), name = (atom.atom || '').toUpperCase()
  const element = (atom.elem || '').toUpperCase()
  if (distance > 4) return null
  if (ligandElement === 'N' && charged(ANION, resn, name)) return 'salt bridge'
  if (ligandElement === 'O' && charged(CATION, resn, name)) return 'salt bridge'
  if (distance <= 3.5 && POLAR.has(ligandElement) && POLAR.has(element)) return 'hydrogen bond'
  if (distance <= 3.5 && HALOGEN.has(ligandElement) && POLAR.has(element)) return 'halogen bond'
  if (ligandElement === 'C' && element === 'C' && HYDROPHOBIC.has(resn) && !BACKBONE.has(name))
    return 'hydrophobic contact'
  return 'close contact'
}

const key = atom => `${atom.chain || 'A'}:${atom.resi}`
const name = atom => `${atom.chain || 'A'}:${(atom.resn || '').toUpperCase()}${atom.resi}`

// One link per residue per type — the shortest. Without this a single leucine resting along the
// compound contributes a dozen overlapping dashes and the pocket disappears under them.
function shortest(found, type, residue, link) {
  const slot = `${type}|${residue}`
  const held = found.get(slot)
  if (!held || link.distance < held.distance) found.set(slot, {...link, type})
}

function fromCoordinates(ligandAtoms, pocketAtoms) {
  const found = new Map()
  for (const source of ligandAtoms) {
    const element = (source.elem || '').toUpperCase()
    if (element === 'H') continue
    for (const atom of pocketAtoms) {
      if ((atom.elem || '').toUpperCase() === 'H') continue
      const distance = Math.hypot(source.x - atom.x, source.y - atom.y, source.z - atom.z)
      const type = rule(element, atom, distance)
      if (!type) continue
      shortest(found, type, key(atom), {
        from: point(source), to: point(atom), distance, resi: atom.resi,
        chain: atom.chain, residue: name(atom),
        text: `${name(atom)}/${atom.atom} · ${source.atom || element} · ${distance.toFixed(2)} Å`,
      })
    }
  }
  // A residue already explained by a chemical rule should not also appear as bare proximity.
  const explained = new Set()
  for (const link of found.values()) if (link.type !== 'close contact') explained.add(key(link))
  return [...found.values()].filter(link => link.type !== 'close contact' || !explained.has(key(link)))
}

function fromPlip(contacts) {
  const found = new Map()
  for (const contact of contacts) {
    if (!contact.ligand_position || !contact.protein_position) continue
    const type = ORDER.has(contact.type) ? contact.type : 'close contact'
    const distance = Number.isFinite(contact.distance) ? contact.distance : 0
    shortest(found, type, contact.residue, {
      from: {x: contact.ligand_position[0], y: contact.ligand_position[1], z: contact.ligand_position[2]},
      to: {x: contact.protein_position[0], y: contact.protein_position[1], z: contact.protein_position[2]},
      distance, resi: contact.residue_number, chain: contact.chain, residue: contact.residue,
      text: [contact.type, contact.residue, distance ? distance.toFixed(2) + ' Å' : ''].filter(Boolean).join(' · '),
    })
  }
  return [...found.values()]
}

/**
 * Group a pose's interactions for display.
 * Returns {source, groups}, where each group carries its colour, its links and its residues.
 */
export function interactionGroups(metadata, ligandAtoms, pocketAtoms) {
  const assigned = metadata?.interaction_analysis?.contacts
  const usePlip = Array.isArray(assigned) && assigned.length > 0
  const links = usePlip ? fromPlip(assigned) : fromCoordinates(ligandAtoms || [], pocketAtoms || [])

  const groups = []
  for (const definition of GROUPS) {
    const mine = links.filter(link => link.type === definition.type)
      .sort((a, b) => a.distance - b.distance)
    if (!mine.length) continue
    const residues = []
    const seen = new Set()
    for (const link of mine) {
      if (seen.has(link.residue)) continue
      seen.add(link.residue)
      residues.push({residue: link.residue, resi: link.resi, chain: link.chain, distance: link.distance})
    }
    groups.push({...definition, links: mine, residues})
  }
  return {
    source: usePlip ? 'plip' : 'geometry',
    groups,
  }
}
