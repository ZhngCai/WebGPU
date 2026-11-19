import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const input = process.argv[2]
if (!input) throw new Error('Pass the directory containing the source SDF, PDB, and CCD files.')
const read = name => readFileSync(join(input, name), 'utf8')
const descriptors = [
  [962, 'Water', 'H₂O', 'Bent geometry from two oxygen–hydrogen bonds.'],
  [280, 'Carbon dioxide', 'CO₂', 'Linear molecule with two carbon–oxygen double bonds.'],
  [297, 'Methane', 'CH₄', 'Four tetrahedrally arranged hydrogen atoms.'],
  [222, 'Ammonia', 'NH₃', 'Trigonal pyramidal arrangement around nitrogen.'],
  [241, 'Benzene', 'C₆H₆', 'Planar aromatic ring with delocalized carbon–carbon bonding.'],
  [2519, 'Caffeine', 'C₈H₁₀N₄O₂', 'A methylated purine alkaloid with two fused rings.'],
  [5793, 'Glucose', 'C₆H₁₂O₆', 'PubChem 3D conformer of D-glucose.'],
]

const molecules = descriptors.map(([cid, name, formula, description]) => {
  const sdf = read(`${cid}.sdf`).split('\n')
  if (!sdf[1].includes('3D')) throw new Error(`Expected a PubChem 3D conformer for ${cid}`)
  const atoms = Number(sdf[3].slice(0, 3))
  const bonds = Number(sdf[3].slice(3, 6))
  const site = sdf.slice(4, 4 + atoms).map(line => {
    const [x, y, z, el] = line.trim().split(/\s+/)
    return [el, +x, +y, +z]
  })
  return {
    name, formula, description, source: `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}`,
    atoms: site,
    bonds: sdf.slice(4 + atoms, 4 + atoms + bonds).map(line => {
      const a = Number(line.slice(0, 3)) - 1
      const b = Number(line.slice(3, 6)) - 1
      const aromatic = cid === 241 && site[a][0] === 'C' && site[b][0] === 'C'
      return [a, b, aromatic ? 1.5 : Number(line.slice(6, 9))]
    }),
    ribbons: [],
  }
})

const dictionary = new Map()
function componentBonds(component) {
  if (!dictionary.has(component)) {
    const text = read(`${component}.cif`)
    const block = text.split('_chem_comp_bond.pdbx_ordinal')[1].split('\n#')[0]
    dictionary.set(component, block.trim().split('\n').map(line => {
      const cells = line.match(/"[^"]*"|'[^']*'|\S+/g).map(value => value.replace(/^"|"$/g, ''))
      return [cells[1], cells[2], cells[4] === 'Y' ? 1.5 : ({ SING: 1, DOUB: 2, TRIP: 3 })[cells[3]] ?? 1]
    }))
  }
  return dictionary.get(component)
}

for (const [pdb, name, formula, description] of [
  ['1BNA', 'DNA Double Helix', 'd(CGCGAATTCGCG)₂', 'The Drew–Dickerson B-DNA dodecamer. Shown without solvent or unobserved hydrogens.'],
  ['1CRN', 'Protein Structure', 'Crambin · 46 residues', 'X-ray structure of crambin with native helices, beta strands, and disulfide bridges. Shown without unobserved hydrogens.'],
]) {
  const dna = pdb === '1BNA'
  const lines = read(`${pdb}.pdb`).split('\n')
  const atoms = []
  const residues = new Map()
  const serial = new Map()
  const connections = new Map()
  function bond(a, b, order = 1) {
    if (a === undefined || b === undefined || a === b) return
    const x = Math.min(a, b)
    const y = Math.max(a, b)
    const key = `${x}:${y}`
    if (!connections.has(key)) connections.set(key, [x, y, order])
  }
  for (const line of lines) {
    if (!line.startsWith('ATOM  ') || ![' ', 'A'].includes(line[16])) continue
    const key = line.slice(21, 27)
    if (!residues.has(key)) residues.set(key, { name: line.slice(17, 20).trim(), chain: line[21], number: +line.slice(22, 26), sites: new Map() })
    const residue = residues.get(key)
    const atom = line.slice(12, 16).trim()
    serial.set(+line.slice(6, 11), atoms.length)
    residue.sites.set(atom, atoms.length)
    atoms.push([line.slice(76, 78).trim(), +line.slice(30, 38), +line.slice(38, 46), +line.slice(46, 54)])
  }
  const backbone = new Map()
  let last
  for (const residue of residues.values()) {
    for (const [a, b, order] of componentBonds(residue.name)) bond(residue.sites.get(a), residue.sites.get(b), order)
    if (last?.chain === residue.chain && residue.number === last.number + 1) {
      bond(last.sites.get(dna ? "O3'" : 'C'), residue.sites.get(dna ? 'P' : 'N'))
    }
    const point = residue.sites.get(dna ? "C4'" : 'CA')
    if (point !== undefined) {
      if (!backbone.has(residue.chain)) backbone.set(residue.chain, [])
      const helix = lines.some(line => line.startsWith('HELIX ') && line[19] === residue.chain && residue.number >= +line.slice(21, 25) && residue.number <= +line.slice(33, 37))
      const sheet = lines.some(line => line.startsWith('SHEET ') && line[21] === residue.chain && residue.number >= +line.slice(22, 26) && residue.number <= +line.slice(33, 37))
      backbone.get(residue.chain).push([point, dna ? 3 : helix ? 1 : sheet ? 2 : 0])
    }
    last = residue
  }
  for (const line of lines.filter(line => line.startsWith('CONECT'))) {
    const first = serial.get(+line.slice(6, 11))
    for (let i = 11; i + 5 <= line.length; i += 5) bond(first, serial.get(+line.slice(i, i + 5)))
  }
  molecules.push({ name, formula, description, source: `https://www.rcsb.org/structure/${pdb}`, atoms, bonds: [...connections.values()], ribbons: [...backbone.values()] })
}

const output = new URL('../src/experiments/molecular/molecules.json', import.meta.url)
writeFileSync(output, `[\n${molecules.map(molecule => JSON.stringify(molecule)).join(',\n')}\n]\n`)
console.log(molecules.map(({ name, atoms, bonds }) => `${name}: ${atoms.length} atoms, ${bonds.length} bonds`).join('\n'))
