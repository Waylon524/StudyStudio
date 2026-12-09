import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { handleChemistry, checkChemistry } from '../server/chemistry.mjs';

const fixture = async name => JSON.parse(await readFile(new URL(`../public/examples/${name}.json`, import.meta.url), 'utf8'));
const run = async (kind, source) => {
  const req = Readable.from([Buffer.from(JSON.stringify({ kind, source }))]); req.method = 'POST';
  let payload;
  const res = { writeHead() {}, end(body) { payload = JSON.parse(body); } };
  await handleChemistry(req, res, new URL('http://127.0.0.1/api/chem/render'));
  return payload;
};

for (const [kind, source] of [['molecule', 'CCO'], ['reaction', await fixture('reaction')], ['reaction', 'CCO>>CC=O'], ['mechanism', await fixture('mechanism')]]) {
  const result = await run(kind, source);
  if (!result.svg?.includes('<svg') || result.status !== 'ok' || (kind === 'mechanism' && result.validation?.semantic_checks?.status !== 'valid')) {
    throw Error(`${kind}: ${JSON.stringify({ status: result.status, warnings: result.warnings, validation: result.validation?.semantic_checks })}`);
  }
  console.log(`${kind}: ${result.status}`);
}

const bad = await run('molecule', 'not a smiles');
if (bad.status !== 'error' || bad.svg) throw Error('Invalid molecule was not rejected');
console.log('invalid input: rejected');

// Spectator aromatic ring (benzyl bromide SN2)
const benzyl = await fixture('mechanism');
const aromatic = '[CH2:2]([Br:3])[c:4]1[cH:5][cH:6][cH:7][cH:8][cH:9]1';
const product = '[OH:1][CH2:2][c:4]1[cH:5][cH:6][cH:7][cH:8][cH:9]1';
const bp = benzyl.panels[0];
delete bp.starting_state.reaction_smiles;
delete bp.expected_state.reaction_smiles;
bp.molecules[1].smiles = aromatic;
bp.molecules[2].smiles = product;
const benzylResult = await run('mechanism', benzyl);
if (benzylResult.status !== 'ok' || !benzylResult.svg?.includes('<svg') || benzylResult.validation?.semantic_checks?.status !== 'valid') {
  throw Error(`spectator aromatic mechanism failed: ${JSON.stringify({ status: benzylResult.status, warnings: benzylResult.warnings })}`);
}
console.log('spectator aromatic mechanism: ok');

// Chiral SN2 + Benzoic acid 18O-esterification + Intermolecular alkene + HBr + EAS + Radical fishhooks
const advancedMechanisms = [
  ['chiral SN2', {
    spec_version: '2.1',
    panels: [{
      title: 'Chiral SN2',
      starting_state: { molecule_indices: [1, 2] },
      expected_state: { molecule_indices: [3, 4] },
      reaction_arrow_after: 2,
      molecules: [
        { smiles: '[OH-:1]' },
        { smiles: '[C@H:2]([CH3:4])([CH2:5][CH3:6])[Br:3]' },
        { smiles: '[C@@H:2]([CH3:4])([CH2:5][CH3:6])[OH:1]' },
        { smiles: '[Br-:3]' },
      ],
      arrows: [
        { from_lone_pair_atom_map: 1, to_atom_map: 2 },
        { from_bond: [2, 3], to_atom_map: 3 },
      ],
    }],
  }],
  ['18O benzoic esterification attack', {
    spec_version: '2.1',
    panels: [{
      title: 'Nucleophilic attack by 18O-MeOH',
      starting_state: { molecule_indices: [1, 2] },
      expected_state: { molecule_indices: [3] },
      reaction_arrow_after: 2,
      molecules: [
        { smiles: '[CH3:10][18OH:9]' },
        { smiles: '[c:1]1([C:7](=[OH+:8])[OH:11])[cH:2][cH:3][cH:4][cH:5][cH:6]1' },
        { smiles: '[c:1]1([C:7]([OH:8])([OH:11])[18OH+:9][CH3:10])[cH:2][cH:3][cH:4][cH:5][cH:6]1' },
      ],
      arrows: [
        { from_lone_pair_atom_map: 9, to_atom_map: 7 },
        { from_bond: [7, 8], to_atom_map: 8 },
      ],
    }],
  }],
  ['intermolecular alkene + HBr', {
    spec_version: '2.1',
    panels: [{
      title: 'Alkene + HBr',
      starting_state: { molecule_indices: [1, 2] },
      expected_state: { molecule_indices: [3, 4] },
      reaction_arrow_after: 2,
      molecules: [
        { smiles: '[CH3:4][CH:2]=[CH2:1]' },
        { smiles: '[H:3][Br:5]' },
        { smiles: '[CH3:4][CH+:2][CH2:1][H:3]' },
        { smiles: '[Br-:5]' },
      ],
      arrows: [
        { from_bond: [1, 2], to_atom_map: 3 },
        { from_bond: [3, 5], to_atom_map: 5 },
      ],
    }],
  }],
  ['EAS nitration step 1', {
    spec_version: '2.1',
    panels: [{
      title: 'EAS Nitration',
      starting_state: { molecule_indices: [1, 2] },
      expected_state: { molecule_indices: [3] },
      reaction_arrow_after: 2,
      molecules: [
        { smiles: '[cH:1]1[cH:2][cH:3][cH:4][cH:5][cH:6]1' },
        { smiles: '[O:8]=[N+:7]=[O:9]' },
        { smiles: '[CH:1]([N+:7](=[O:8])[O-:9])1[CH+:2][CH:3]=[CH:4][CH:5]=[CH:6]1' },
      ],
      arrows: [
        { from_bond: [1, 2], to_atom_map: 7 },
        { from_bond: [7, 9], to_atom_map: 9 },
      ],
    }],
  }],
  ['radical H-abstraction', {
    spec_version: '2.1',
    panels: [{
      title: 'H-abstraction',
      starting_state: { molecule_indices: [1, 2] },
      expected_state: { molecule_indices: [3, 4] },
      reaction_arrow_after: 2,
      molecules: [
        { smiles: '[Br:1]' },
        { smiles: '[H:2][CH3:3]' },
        { smiles: '[Br:1][H:2]' },
        { smiles: '[CH3:3]' },
      ],
      arrows: [
        { from_atom_map: 1, to_atom_map: 2, kind: 'single_electron', electron_count: 1 },
        { from_bond: [2, 3], to_atom_map: 2, kind: 'single_electron', electron_count: 1 },
        { from_bond: [2, 3], to_atom_map: 3, kind: 'single_electron', electron_count: 1 },
      ],
    }],
  }],
];

for (const [label, spec] of advancedMechanisms) {
  const res = await run('mechanism', spec);
  if (res.status !== 'ok' || !res.svg?.includes('<svg') || res.validation?.semantic_checks?.status !== 'valid') {
    throw Error(`${label} failed: ${JSON.stringify({ status: res.status, warnings: res.warnings })}`);
  }
  const check = await checkChemistry({ kind: 'mechanism', source: spec });
  if (!check.ok || !check.svgRendered || check.arrowCount < 2) {
    throw Error(`${label} checkChemistry failed: ${JSON.stringify(check)}`);
  }
  console.log(`${label}: ok (${check.arrowCount} arrows)`);
}

// Organometallic mechanism renders with ok_with_warnings (schematic diagram)
const grignard = await run('mechanism', {
  spec_version: '2.1',
  panels: [{
    title: 'Grignard attack',
    starting_state: { molecule_indices: [1, 2] },
    expected_state: { molecule_indices: [3, 4] },
    reaction_arrow_after: 2,
    molecules: [
      { smiles: '[CH3:1][Mg:2][Br:3]' },
      { smiles: '[CH2:4]=[O:5]' },
      { smiles: '[CH3:1][CH2:4][O-:5]' },
      { smiles: '[Mg+:2][Br:3]' },
    ],
    arrows: [
      { from_bond: [1, 2], to_atom_map: 4 },
      { from_bond: [4, 5], to_atom_map: 5 },
    ],
  }],
});
if (grignard.status !== 'ok_with_warnings' || !grignard.svg?.includes('<svg') || grignard.validation?.semantic_checks?.status !== 'unsupported') {
  throw Error(`organometallic mechanism unexpected result: ${JSON.stringify({ status: grignard.status, warnings: grignard.warnings })}`);
}
console.log('organometallic schematic mechanism: ok_with_warnings');

// Genuinely invalid unbalanced mechanism must still be blocked
const unbalanced = await run('mechanism', {
  spec_version: '2.1',
  panels: [{
    title: 'Unbalanced charge',
    starting_state: { molecule_indices: [1, 2] },
    expected_state: { molecule_indices: [3, 4] },
    reaction_arrow_after: 2,
    molecules: [
      { smiles: '[OH-:1]' },
      { smiles: '[CH3:2][Br:3]' },
      { smiles: '[OH:1][CH3:2]' },
      { smiles: '[Br+:3]' },
    ],
    arrows: [
      { from_lone_pair_atom_map: 1, to_atom_map: 2 },
      { from_bond: [2, 3], to_atom_map: 3 },
    ],
  }],
});
if (unbalanced.status !== 'blocked_for_publication' || unbalanced.svg || unbalanced.validation?.semantic_checks?.status !== 'invalid') {
  throw Error(`unbalanced mechanism was not blocked: ${JSON.stringify({ status: unbalanced.status, warnings: unbalanced.warnings })}`);
}
console.log('unbalanced mechanism: blocked');
