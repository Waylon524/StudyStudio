"""Educational curved-arrow mechanism normalization, bookkeeping, and rendering.

Extends codex_organic_chem's compact mechanism renderer to support standard
university organic chemistry mechanisms:
- Chiral (@/@@), E/Z stereochemistry, and isotope labels (e.g. [18OH])
- Spectator aromatic rings and Kekulized aromatic reactions (e.g. EAS)
- Intermolecular pi/sigma bond attacks (from_bond -> to_atom_map)
- Single-electron fishhook steps (homolysis, H-abstraction, radical addition, coupling)
- Helpful normalization (auto-inferring molecule indices and visible lone pairs)
- Separating fatal bookkeeping/structure errors from non-fatal layout/scope advisories
"""

from __future__ import annotations

from collections import Counter, defaultdict
from copy import deepcopy
from itertools import product
from typing import Any

from codex_organic_chem import mechanism_canvas, mechanism_scene
from codex_organic_chem.mechanism_semantics import (
    _changes,
    _pair,
    _signature,
    parse_molecule,
    resolve_states,
    state_selection,
)
from rdkit import Chem

from chem_style import mechanism_style

MAIN_GROUP_ELEMENTS = {'H', 'B', 'C', 'N', 'O', 'F', 'Si', 'P', 'S', 'Cl', 'Br', 'I'}


def _available_lone_pairs(atom: Any) -> float:
    if atom.GetSymbol() not in MAIN_GROUP_ELEMENTS:
        return 0.0
    outer = Chem.GetPeriodicTable().GetNOuterElecs(atom.GetAtomicNum())
    return (
        outer
        - atom.GetFormalCharge()
        - atom.GetTotalValence()
        - atom.GetNumRadicalElectrons()
    ) / 2.0


def _state_atom_index(entries: list[tuple[int, dict[str, Any]]]) -> tuple[dict[int, int], dict[int, float]]:
    map_to_mol: dict[int, int] = {}
    map_to_lp: dict[int, float] = {}
    for mol_index, mol_spec in entries:
        mol = parse_molecule(mol_spec)
        if mol is None:
            continue
        for atom in mol.GetAtoms():
            amap = atom.GetAtomMapNum()
            if amap:
                map_to_mol[amap] = mol_index
                map_to_lp[amap] = _available_lone_pairs(atom)
    return map_to_mol, map_to_lp


def normalize_mechanism_spec(raw_spec: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    """Fill benign omissions and normalize interoperable arrow forms without altering chemistry."""
    spec = deepcopy(raw_spec)
    warnings: list[str] = []
    layout = spec.setdefault('layout', {})
    layout.setdefault('renderer', 'compact')
    layout.setdefault('show_atom_maps', False)
    layout.setdefault('show_title', bool(spec.get('title')))
    panels = spec.get('panels')
    if not isinstance(panels, list):
        return spec, warnings
    layout.setdefault('show_panel_titles', any(isinstance(p, dict) and bool(p.get('title')) for p in panels))

    for panel in panels:
        if not isinstance(panel, dict):
            continue
        molecules = panel.get('molecules')
        if not isinstance(molecules, list) or not molecules:
            continue
        total_mols = len(molecules)

        # Harmonize reaction_arrow_after <-> starting_state/expected_state.molecule_indices.
        start_sel = panel.get('starting_state', {}).get('molecule_indices')
        end_sel = panel.get('expected_state', {}).get('molecule_indices')
        split = panel.get('reaction_arrow_after')
        if start_sel is None and end_sel is None and isinstance(split, int) and 1 <= split < total_mols:
            panel.setdefault('starting_state', {})['molecule_indices'] = list(range(1, split + 1))
            panel.setdefault('expected_state', {})['molecule_indices'] = list(range(split + 1, total_mols + 1))
            start_sel = panel['starting_state']['molecule_indices']
            end_sel = panel['expected_state']['molecule_indices']
        elif split is None and isinstance(start_sel, list) and isinstance(end_sel, list):
            if start_sel == list(range(1, len(start_sel) + 1)) and end_sel == list(range(len(start_sel) + 1, total_mols + 1)):
                panel['reaction_arrow_after'] = len(start_sel)

        start_indices = state_selection(panel, 'starting_state') or list(range(1, total_mols + 1))
        start_entries = [
            (idx, molecules[idx - 1])
            for idx in start_indices
            if isinstance(idx, int) and 1 <= idx <= total_mols
        ]
        map_to_mol, map_to_lp = _state_atom_index(start_entries)

        arrows = panel.get('arrows')
        if not isinstance(arrows, list):
            continue
        lone_pairs = panel.setdefault('lone_pairs', [])
        if not isinstance(lone_pairs, list):
            lone_pairs = []
            panel['lone_pairs'] = lone_pairs

        for arrow in arrows:
            if not isinstance(arrow, dict):
                continue

            # Normalize kind / electron_count defaults.
            if 'kind' not in arrow:
                arrow['kind'] = 'single_electron' if arrow.get('electron_count') == 1 else 'electron_pair'
            if 'electron_count' not in arrow:
                arrow['electron_count'] = 1 if arrow.get('kind') == 'single_electron' else 2

            # Normalize intermolecular to_bond (spanning two starting molecules) to to_atom_map + via_atom_map.
            if 'to_bond' in arrow and isinstance(arrow['to_bond'], (list, tuple)) and len(arrow['to_bond']) == 2:
                u, v = arrow['to_bond'][0], arrow['to_bond'][1]
                mu, mv = map_to_mol.get(u), map_to_mol.get(v)
                if mu is not None and mv is not None and mu != mv:
                    if 'from_bond' in arrow and isinstance(arrow['from_bond'], (list, tuple)) and len(arrow['from_bond']) == 2:
                        fb = set(arrow['from_bond'])
                        if u in fb and v not in fb:
                            arrow.pop('to_bond')
                            arrow['to_atom_map'] = v
                            arrow['to_molecule_index'] = mv
                            arrow.setdefault('via_atom_map', u)
                        elif v in fb and u not in fb:
                            arrow.pop('to_bond')
                            arrow['to_atom_map'] = u
                            arrow['to_molecule_index'] = mu
                            arrow.setdefault('via_atom_map', v)
                    else:
                        donor = arrow.get('from_lone_pair_atom_map', arrow.get('from_atom_map'))
                        if donor == u:
                            arrow.pop('to_bond')
                            arrow['to_atom_map'] = v
                            arrow['to_molecule_index'] = mv
                        elif donor == v:
                            arrow.pop('to_bond')
                            arrow['to_atom_map'] = u
                            arrow['to_molecule_index'] = mu

            # Convert electron_pair from_atom_map to from_lone_pair_atom_map when the atom has lone pairs.
            if (
                arrow.get('kind') == 'electron_pair'
                and 'from_atom_map' in arrow
                and 'from_lone_pair_atom_map' not in arrow
                and 'from_bond' not in arrow
            ):
                src_map = arrow['from_atom_map']
                if isinstance(src_map, int) and map_to_lp.get(src_map, 0) >= 1:
                    arrow['from_lone_pair_atom_map'] = arrow.pop('from_atom_map')

            # Infer missing from_molecule_index / to_molecule_index when unambiguous.
            if 'from_molecule_index' not in arrow:
                if 'from_bond' in arrow and isinstance(arrow['from_bond'], (list, tuple)) and len(arrow['from_bond']) == 2:
                    m0, m1 = map_to_mol.get(arrow['from_bond'][0]), map_to_mol.get(arrow['from_bond'][1])
                    if m0 is not None and m0 == m1:
                        arrow['from_molecule_index'] = m0
                else:
                    src_map = arrow.get('from_lone_pair_atom_map', arrow.get('from_atom_map'))
                    if isinstance(src_map, int) and src_map in map_to_mol:
                        arrow['from_molecule_index'] = map_to_mol[src_map]

            if 'to_molecule_index' not in arrow:
                if 'to_bond' in arrow and isinstance(arrow['to_bond'], (list, tuple)) and len(arrow['to_bond']) == 2:
                    m0, m1 = map_to_mol.get(arrow['to_bond'][0]), map_to_mol.get(arrow['to_bond'][1])
                    if m0 is not None and m0 == m1:
                        arrow['to_molecule_index'] = m0
                elif isinstance(arrow.get('to_atom_map'), int) and arrow['to_atom_map'] in map_to_mol:
                    arrow['to_molecule_index'] = map_to_mol[arrow['to_atom_map']]

            # Auto-synthesize missing visible lone-pair entries for valid lone-pair donors.
            if 'from_lone_pair_atom_map' in arrow and isinstance(arrow['from_lone_pair_atom_map'], int):
                donor = arrow['from_lone_pair_atom_map']
                mol_idx = arrow.get('from_molecule_index') or map_to_mol.get(donor)
                avail = map_to_lp.get(donor, 0)
                if mol_idx is not None and avail >= 1:
                    existing = next(
                        (
                            lp for lp in lone_pairs
                            if isinstance(lp, dict)
                            and lp.get('atom_map') == donor
                            and lp.get('molecule_index', mol_idx) == mol_idx
                        ),
                        None,
                    )
                    if existing is None:
                        lone_pairs.append({
                            'molecule_index': mol_idx,
                            'atom_map': donor,
                            'count': int(avail),
                            'visible_count': 1,
                        })
                    elif existing.get('visible_count', 0) < 1:
                        existing['visible_count'] = 1
                        if existing.get('count', 0) < 1:
                            existing['count'] = int(avail)

    return spec, warnings


def _extract_state(
    entries: list[tuple[int, dict[str, Any]]],
    errors: list[str],
    kekulize_bond_sets: set[tuple[int, int]] | None = None,
) -> dict[str, Any]:
    atoms: dict[int, dict[str, Any]] = {}
    bonds: dict[tuple[int, int], float] = {}
    aromatic_rings: list[set[tuple[int, int]]] = []
    inventory: Counter = Counter()
    unsupported: list[str] = []

    for mol_index, mol_spec in entries:
        mol = parse_molecule(mol_spec)
        if mol is None:
            errors.append(f'molecule {mol_index}: structure cannot be parsed/sanitized')
            continue

        # Identify connected components of aromatic bonds in this molecule.
        arom_adj: dict[int, set[tuple[int, int]]] = defaultdict(set)
        arom_bonds_in_mol: set[tuple[int, int]] = set()
        for bond in mol.GetBonds():
            if bond.GetIsAromatic():
                key = tuple(sorted((bond.GetBeginAtom().GetAtomMapNum(), bond.GetEndAtom().GetAtomMapNum())))
                arom_bonds_in_mol.add(key)
                arom_adj[key[0]].add(key)
                arom_adj[key[1]].add(key)

        visited_bonds: set[tuple[int, int]] = set()
        mol_arom_components: list[set[tuple[int, int]]] = []
        for bkey in arom_bonds_in_mol:
            if bkey in visited_bonds:
                continue
            comp: set[tuple[int, int]] = set()
            stack = [bkey]
            while stack:
                cur = stack.pop()
                if cur in comp:
                    continue
                comp.add(cur)
                visited_bonds.add(cur)
                for node in cur:
                    for nxt in arom_adj[node]:
                        if nxt not in comp:
                            stack.append(nxt)
            mol_arom_components.append(comp)
            aromatic_rings.append(comp)

        should_kekulize = bool(
            kekulize_bond_sets
            and arom_bonds_in_mol
            and (arom_bonds_in_mol & kekulize_bond_sets)
        )
        work_mol = Chem.Mol(mol)
        if should_kekulize:
            try:
                Chem.Kekulize(work_mol, clearAromaticFlags=True)
            except Exception:
                unsupported.append('aromatic ring could not be kekulized cleanly')

        for atom in work_mol.GetAtoms():
            n = atom.GetAtomMapNum()
            if not n or n in atoms:
                errors.append(f'molecule {mol_index}: missing or duplicate atom map {n} within state')
            h = atom.GetTotalNumHs()
            inventory[(atom.GetSymbol(), atom.GetIsotope())] += 1
            inventory[('H', 0)] += h
            atoms[n] = {
                'symbol': atom.GetSymbol(),
                'isotope': atom.GetIsotope(),
                'charge': atom.GetFormalCharge(),
                'hydrogens': h,
                'radicals': atom.GetNumRadicalElectrons(),
                'molecule_index': mol_index,
                'lone_pairs': _available_lone_pairs(atom),
            }
            if atom.GetSymbol() not in MAIN_GROUP_ELEMENTS:
                unsupported.append('metal/non-main-group element electron bookkeeping')

        for bond in work_mol.GetBonds():
            key = tuple(sorted((bond.GetBeginAtom().GetAtomMapNum(), bond.GetEndAtom().GetAtomMapNum())))
            bonds[key] = bond.GetBondTypeAsDouble()

    return {
        'atoms': atoms,
        'bonds': bonds,
        'aromatic_components': aromatic_rings,
        'inventory': +inventory,
        'unsupported': sorted(set(unsupported)),
    }


def _flip_simple_kekule_ring(bonds: dict[tuple[int, int], float], comp: set[tuple[int, int]]) -> dict[tuple[int, int], float] | None:
    """For a simple even-membered conjugated ring (e.g. benzene), return the alternate Kekule bond assignment."""
    if len(comp) < 4 or len(comp) % 2 != 0:
        return None
    degree: Counter = Counter()
    for u, v in comp:
        degree[u] += 1
        degree[v] += 1
    if any(d != 2 for d in degree.values()):
        return None
    orders = [bonds.get(k) for k in comp]
    if any(o not in (1.0, 2.0) for o in orders):
        return None
    flipped = dict(bonds)
    for k in comp:
        flipped[k] = 1.0 if bonds[k] == 2.0 else 2.0
    return flipped


def _align_kekule_phases(
    panel: dict[str, Any],
    before: dict[str, Any],
    after: dict[str, Any],
    kekulize_bonds: set[tuple[int, int]],
) -> None:
    """Choose Kekule phase on kekulized rings to match arrow donors and partner-state double bonds."""
    if not kekulize_bonds:
        return
    arrow_from_bonds = {
        _pair(a['from_bond'])
        for a in panel.get('arrows', [])
        if isinstance(a, dict) and 'from_bond' in a and isinstance(a['from_bond'], (list, tuple)) and len(a['from_bond']) == 2
    }

    def score_before(cand_bonds: dict[tuple[int, int], float], comp: set[tuple[int, int]]) -> tuple[int, int]:
        # Prefer phase where arrow from_bond inside the ring is a double bond, then maximize matches with after.
        donor_hits = sum(1 for bk in comp if bk in arrow_from_bonds and cand_bonds.get(bk) == 2.0)
        partner_matches = sum(1 for bk in comp if cand_bonds.get(bk) == after['bonds'].get(bk))
        return (donor_hits, partner_matches)

    for comp in before.get('aromatic_components', []):
        if not (comp & kekulize_bonds):
            continue
        flipped = _flip_simple_kekule_ring(before['bonds'], comp)
        if flipped and score_before(flipped, comp) > score_before(before['bonds'], comp):
            before['bonds'] = flipped

    for comp in after.get('aromatic_components', []):
        if not (comp & kekulize_bonds):
            continue
        flipped = _flip_simple_kekule_ring(after['bonds'], comp)
        if not flipped:
            continue
        cur_matches = sum(1 for bk in comp if after['bonds'].get(bk) == before['bonds'].get(bk))
        flip_matches = sum(1 for bk in comp if flipped.get(bk) == before['bonds'].get(bk))
        if flip_matches > cur_matches:
            after['bonds'] = flipped


def _collect_kekulize_bonds(
    panel: dict[str, Any],
    raw_before: dict[str, Any],
    raw_after: dict[str, Any],
) -> set[tuple[int, int]]:
    """Return aromatic bonds that must be Kekulized because they participate in the reaction."""
    arrow_bonds: set[tuple[int, int]] = set()
    for arrow in panel.get('arrows', []):
        if not isinstance(arrow, dict):
            continue
        for key in ('from_bond', 'to_bond'):
            val = arrow.get(key)
            if isinstance(val, (list, tuple)) and len(val) == 2:
                try:
                    arrow_bonds.add(_pair(val))
                except ValueError:
                    pass
    for edit in panel.get('graph_edits', []) or []:
        if isinstance(edit, dict) and 'atom_maps' in edit:
            try:
                arrow_bonds.add(_pair(edit['atom_maps']))
            except ValueError:
                pass

    before_comps = raw_before.get('aromatic_components', [])
    after_comps = raw_after.get('aromatic_components', [])
    before_comp_set = {frozenset(c) for c in before_comps}
    after_comp_set = {frozenset(c) for c in after_comps}

    kekulize: set[tuple[int, int]] = set()
    for comp in [*before_comps, *after_comps]:
        fcomp = frozenset(comp)
        comp_atoms = {n for pair in comp for n in pair}
        atoms_changed = any(
            n not in raw_before['atoms']
            or n not in raw_after['atoms']
            or raw_before['atoms'][n]['charge'] != raw_after['atoms'][n]['charge']
            or raw_before['atoms'][n]['hydrogens'] != raw_after['atoms'][n]['hydrogens']
            or raw_before['atoms'][n]['radicals'] != raw_after['atoms'][n]['radicals']
            for n in comp_atoms
        )
        # If the aromatic ring is unchanged in both states and no arrow/edit touches its bonds, keep it spectator (1.5).
        if fcomp in before_comp_set and fcomp in after_comp_set and not (comp & arrow_bonds) and not atoms_changed:
            continue
        kekulize.update(comp)
    return kekulize


def _replay_once(
    panel: dict[str, Any],
    before: dict[str, Any],
    via_choices: dict[int, int],
    errors: list[str],
    unsupported: list[str],
) -> dict[str, Any]:
    atoms, bonds = before['atoms'], before['bonds']
    bond_delta: Counter = Counter()
    charge_delta: Counter = Counter()
    radical_delta: Counter = Counter()
    bond_spent: Counter = Counter()
    lp_spent: Counter = Counter()
    half_bonds: list[tuple[int, int]] = []

    for number, arrow in enumerate(panel.get('arrows', []), 1):
        label = f'arrow {number}'
        try:
            sources = [
                k for k in ('from_lone_pair_atom_map', 'from_bond', 'from_atom_map', 'from_xy')
                if k in arrow
            ]
            sinks = [k for k in ('to_atom_map', 'to_bond', 'to_xy') if k in arrow]
            if len(sources) != 1 or len(sinks) != 1:
                raise ValueError('requires exactly one source and one sink')
            kind = arrow.get('kind')
            electrons = arrow.get('electron_count', 1 if kind == 'single_electron' else 2)
            if kind not in {'electron_pair', 'single_electron'} or type(electrons) is not int or electrons != (1 if kind == 'single_electron' else 2):
                raise ValueError('arrow kind and electron_count disagree')
            if sources[0] == 'from_xy' or sinks[0] == 'to_xy':
                unsupported.append('free-coordinate electron anchors')
                continue
            src = _pair(arrow['from_bond']) if sources[0] == 'from_bond' else (arrow[sources[0]],)
            dst = _pair(arrow['to_bond']) if sinks[0] == 'to_bond' else (arrow['to_atom_map'],)
            if any(type(n) is not int or n not in atoms for n in (*src, *dst)):
                raise ValueError('anchor atom map absent from starting state')
            if len(src) == 2 and src not in bonds:
                raise ValueError(f'source bond {src} does not exist in starting state')
            for ns, hint in ((src, 'from_molecule_index'), (dst, 'to_molecule_index')):
                if hint in arrow and any(atoms[n]['molecule_index'] != arrow[hint] for n in ns):
                    raise ValueError(f'{hint} does not refer to the starting-state anchor')
            if len(src) == 2:
                bond_spent[src] += electrons

            if electrons == 1:
                if len(src) == 2 and len(dst) == 1:
                    if dst[0] in src:
                        bond_delta[src] -= 0.5
                        radical_delta[dst[0]] += 1
                    else:
                        via = via_choices.get(number)
                        if via not in src:
                            raise ValueError('intermolecular single-electron bond arrow needs a valid bonding endpoint')
                        bond_delta[src] -= 0.5
                        formed = _pair([via, dst[0]])
                        bond_delta[formed] += 0.5
                        half_bonds.append(formed)
                elif len(src) == 2 and len(dst) == 2:
                    shared = set(src) & set(dst)
                    if len(shared) != 1:
                        raise ValueError('single-electron bond-to-bond arrow must share one atom')
                    bond_delta[src] -= 0.5
                    bond_delta[dst] += 0.5
                    half_bonds.append(dst)
                elif len(src) == 1 and len(dst) == 1:
                    donor, acceptor = src[0], dst[0]
                    if donor == acceptor:
                        raise ValueError('single-electron arrow cannot start and end on the same atom')
                    radical_delta[donor] -= 1
                    formed = _pair([donor, acceptor])
                    bond_delta[formed] += 0.5
                    half_bonds.append(formed)
                elif len(src) == 1 and len(dst) == 2 and src[0] in dst:
                    donor = src[0]
                    radical_delta[donor] -= 1
                    bond_delta[dst] += 0.5
                    half_bonds.append(dst)
                else:
                    unsupported.append('unsupported single-electron arrow topology')
                continue

            # Two-electron (electron_pair) arrow.
            if sources[0] == 'from_atom_map':
                unsupported.append('electron-pair source at atom center without lone pair')
                continue
            if len(src) == 1:
                donor = src[0]
                lp_spent[donor] += 1
                if len(dst) == 2 and donor not in dst:
                    raise ValueError('lone-pair to_bond must contain the donating atom')
                acceptor = dst[0] if len(dst) == 1 else next(n for n in dst if n != donor)
                if acceptor == donor:
                    raise ValueError('lone pair cannot attack its own atom')
                bond_delta[_pair([donor, acceptor])] += 1
                charge_delta[donor] += 1
                charge_delta[acceptor] -= 1
            elif len(dst) == 1:
                if dst[0] in src:
                    acceptor = dst[0]
                    donor = next(n for n in src if n != acceptor)
                    bond_delta[src] -= 1
                    charge_delta[donor] += 1
                    charge_delta[acceptor] -= 1
                else:
                    # Intermolecular / remote bond-to-atom attack (e.g., alkene pi -> HBr, hydride shift, EAS).
                    acceptor = dst[0]
                    via = via_choices.get(number)
                    if via not in src:
                        raise ValueError(
                            f'bond-to-atom attack from {src} to atom {acceptor} could not identify which bond endpoint forms the new bond'
                        )
                    other = next(n for n in src if n != via)
                    bond_delta[src] -= 1
                    bond_delta[_pair([via, acceptor])] += 1
                    charge_delta[other] += 1
                    charge_delta[acceptor] -= 1
            else:
                shared = set(src) & set(dst)
                if len(shared) != 1:
                    raise ValueError('bond-to-bond pair transfer must share exactly one atom')
                donor = next(n for n in src if n not in shared)
                acceptor = next(n for n in dst if n not in shared)
                bond_delta[src] -= 1
                bond_delta[dst] += 1
                charge_delta[donor] += 1
                charge_delta[acceptor] -= 1
        except (ValueError, TypeError, KeyError) as exc:
            errors.append(f'{label}: {exc}')

    # Close half-bonds formed when a radical arrow (u -> v) meets a bond-to-v fishhook (v-w -> v).
    for formed in half_bonds:
        cur_order = bonds.get(formed, 0) + bond_delta[formed]
        if abs((cur_order % 1) - 0.5) < 1e-6:
            u, v = formed
            if atoms[v]['radicals'] + radical_delta[v] >= 1:
                bond_delta[formed] += 0.5
                radical_delta[v] -= 1
            elif atoms[u]['radicals'] + radical_delta[u] >= 1:
                bond_delta[formed] += 0.5
                radical_delta[u] -= 1

    for k, count in bond_spent.items():
        if count > 2 * bonds[k]:
            errors.append(f'source bond {k}: arrows spend more electrons than are present')
    for k, count in lp_spent.items():
        if count > atoms[k]['lone_pairs']:
            errors.append(f'atom {k}: arrows spend more lone pairs than are present')

    predicted_bonds = {
        k: bonds.get(k, 0) + bond_delta[k]
        for k in bonds.keys() | bond_delta.keys()
    }
    if any(order < 0 or (order != int(order) and order != 1.5) for order in predicted_bonds.values()):
        errors.append('electron moves leave a negative/fractional bond order; check arrow electron counts')

    predicted_atoms = {
        k: {
            **a,
            'charge': a['charge'] + charge_delta[k],
            'radicals': a['radicals'] + radical_delta[k],
        }
        for k, a in atoms.items()
    }
    if any(a['radicals'] < 0 for a in predicted_atoms.values()):
        errors.append('single-electron arrows spend more radical electrons than are present')

    return {
        'atoms': predicted_atoms,
        'bonds': {k: v for k, v in predicted_bonds.items() if v},
    }


def _resolve_intermolecular_via_options(
    panel: dict[str, Any],
    before: dict[str, Any],
    after: dict[str, Any],
) -> list[dict[int, int]]:
    """Determine candidate 'via' endpoints for intermolecular from_bond -> to_atom_map arrows."""
    graph_edits = panel.get('graph_edits') or []
    edit_by_arrow: dict[int, list[tuple[int, int]]] = defaultdict(list)
    for edit in graph_edits:
        if isinstance(edit, dict) and edit.get('type', edit.get('operation')) in {'form_bond', 'change_bond'}:
            sa = edit.get('source_arrow')
            if isinstance(sa, int) and 'atom_maps' in edit:
                try:
                    edit_by_arrow[sa].append(_pair(edit['atom_maps']))
                except ValueError:
                    pass

    options_per_arrow: list[tuple[int, list[int]]] = []
    for number, arrow in enumerate(panel.get('arrows', []), 1):
        if not isinstance(arrow, dict):
            continue
        if 'from_bond' not in arrow or 'to_atom_map' not in arrow:
            continue
        try:
            src = _pair(arrow['from_bond'])
            dst = arrow['to_atom_map']
        except ValueError:
            continue
        if type(dst) is not int or dst in src:
            continue
        explicit = arrow.get('via_atom_map')
        if explicit in src:
            options_per_arrow.append((number, [explicit]))
            continue
        # Check graph_edits source_arrow hint.
        hinted = [ep for ep in src if _pair([ep, dst]) in edit_by_arrow.get(number, [])]
        if len(hinted) == 1:
            options_per_arrow.append((number, hinted))
            continue
        # Check which endpoint actually gained bond order with dst in after.
        increased = [
            ep for ep in src
            if after['bonds'].get(_pair([ep, dst]), 0) > before['bonds'].get(_pair([ep, dst]), 0)
        ]
        if increased:
            options_per_arrow.append((number, increased))
        else:
            options_per_arrow.append((number, list(src)))

    if not options_per_arrow:
        return [{}]

    keys = [k for k, _ in options_per_arrow]
    combos = list(product(*(opts for _, opts in options_per_arrow)))[:16]
    return [dict(zip(keys, combo)) for combo in combos]


def _replay_with_matching(
    panel: dict[str, Any],
    before: dict[str, Any],
    after: dict[str, Any],
) -> tuple[dict[str, Any], list[str], list[str]]:
    candidates = _resolve_intermolecular_via_options(panel, before, after)
    expected_changes = _changes(before, after)
    best: tuple[dict[str, Any], list[str], list[str]] | None = None
    for via_map in candidates:
        errs: list[str] = []
        unsup: list[str] = []
        predicted = _replay_once(panel, before, via_map, errs, unsup)
        if not errs and not unsup and _changes(before, predicted) == expected_changes:
            return predicted, [], []
        if best is None or len(errs) < len(best[1]):
            best = (predicted, errs, unsup)
    assert best is not None
    return best


def validate_mechanism_educational(spec: dict[str, Any]) -> dict[str, Any]:
    """Validate structure parsing, anchors, and electron bookkeeping for educational mechanisms."""
    blocking_issues: list[str] = []
    warnings: list[str] = []
    step_checks: list[dict[str, Any]] = []
    all_semantic_errors: list[str] = []
    all_unsupported: list[str] = []

    panels = spec.get('panels', [])
    spec_version = str(spec.get('spec_version', ''))
    if spec_version != '2.1':
        blocking_issues.append(f'Unsupported mechanism spec_version {spec_version!r}; expected 2.1.')
    if not isinstance(panels, list) or not panels:
        blocking_issues.append('Mechanism spec has no panels.')

    previous_after: dict[str, Any] | None = None
    for index, panel in enumerate(panels if isinstance(panels, list) else [], 1):
        panel_label = panel.get('title', f'Panel {index}')
        molecules = panel.get('molecules', [])
        arrows = panel.get('arrows', [])
        if not molecules:
            blocking_issues.append(f'{panel_label}: missing molecules.')
            continue

        # Validate per-molecule parseability and lone-pair / charge sanity (allowing stereo & isotopes!).
        panel_atom_maps: set[int] = set()
        for mol_index, mol_spec in enumerate(molecules, 1):
            if not (mol_spec.get('smiles') or mol_spec.get('molfile')):
                blocking_issues.append(f'{panel_label}, molecule {mol_index}: provide mapped SMILES or Molfile.')
                continue
            mol = parse_molecule(mol_spec)
            if mol is None:
                blocking_issues.append(f'{panel_label}, molecule {mol_index}: structure could not be parsed/sanitized.')
                continue
            for atom in mol.GetAtoms():
                n = atom.GetAtomMapNum()
                if n:
                    panel_atom_maps.add(n)
                if atom.GetSymbol() in MAIN_GROUP_ELEMENTS:
                    avail = _available_lone_pairs(atom)
                    for lp in panel.get('lone_pairs', []):
                        if lp.get('atom_map') != n or lp.get('molecule_index', mol_index) != mol_index:
                            continue
                        if lp.get('count', 1) > avail + 1e-6 or lp.get('count', 1) < 0 or lp.get('visible_count', 0) > lp.get('count', 1):
                            blocking_issues.append(
                                f'{panel_label}, molecule {mol_index}: lone-pair annotation for atom {n} exceeds available lone pairs ({avail:g}).'
                            )

        if not arrows:
            error = 'MechanismSpec 2.1 requires electron arrows in every step panel.'
            step_checks.append({'panel': index, 'status': 'invalid', 'errors': [error], 'unsupported': []})
            all_semantic_errors.append(f'Panel {index}: {error}')
            continue

        errors: list[str] = []
        unsupported: list[str] = []
        step_result: dict[str, Any] = {'panel': index, 'status': 'incomplete', 'errors': errors, 'unsupported': unsupported}

        try:
            start, end = resolve_states(panel, panels[index] if index < len(panels) else None)
            raw_before = _extract_state(start, errors)
            if end is None:
                unsupported.append('explicit expected state is missing; electron moves cannot be checked against a product')
                previous_after = None
            else:
                raw_after = _extract_state(end, errors)
                kekulize_bonds = _collect_kekulize_bonds(panel, raw_before, raw_after)
                if kekulize_bonds:
                    before = _extract_state(start, errors, kekulize_bond_sets=kekulize_bonds)
                    after = _extract_state(end, errors, kekulize_bond_sets=kekulize_bonds)
                    _align_kekule_phases(panel, before, after, kekulize_bonds)
                else:
                    before, after = raw_before, raw_after

                if previous_after is not None and _signature(previous_after) != _signature(before):
                    # Compare ignoring Kekule bond phase if both are aromatic-equivalent.
                    warnings.append(f'Panel {index}: starting state differs from previous expected state (check spectator/intermediate consistency).')
                previous_after = after

                unsupported.extend(before['unsupported'] + after['unsupported'])
                left, right = before['atoms'], after['atoms']
                if left.keys() != right.keys():
                    missing_in_after = sorted(left.keys() - right.keys())
                    extra_in_after = sorted(right.keys() - left.keys())
                    errors.append(
                        f'atom maps are not conserved between states (missing in product: {missing_in_after}, extra in product: {extra_in_after})'
                    )
                for n in left.keys() & right.keys():
                    if (left[n]['symbol'], left[n]['isotope']) != (right[n]['symbol'], right[n]['isotope']):
                        errors.append(f'atom {n}: element/isotope identity changed')
                    if left[n]['hydrogens'] != right[n]['hydrogens']:
                        errors.append(
                            f'atom {n}: implicit/bracket H count changed ({left[n]["hydrogens"]} -> {right[n]["hydrogens"]}); transfer an explicit mapped [H:k] atom'
                        )
                if before['inventory'] != after['inventory']:
                    errors.append('element/isotope inventory (including hydrogens) is not conserved')
                if sum(a['charge'] for a in left.values()) != sum(a['charge'] for a in right.values()):
                    errors.append('total formal charge is not conserved between starting_state and expected_state')

                step_result['observed_changes'] = _changes(before, after)
                if not errors and not unsupported:
                    predicted, replay_errors, replay_unsupported = _replay_with_matching(panel, before, after)
                    errors.extend(replay_errors)
                    unsupported.extend(replay_unsupported)
                    step_result['arrow_predicted_changes'] = _changes(before, predicted)
                    if not errors and not unsupported and _changes(before, predicted) != _changes(before, after):
                        errors.append(
                            'electron moves do not generate the expected state bonds/charges/radicals '
                            f'(predicted={step_result["arrow_predicted_changes"]}, observed={step_result["observed_changes"]})'
                        )
                step_result['status'] = 'invalid' if errors else 'unsupported' if unsupported else 'valid'
        except (ValueError, TypeError, KeyError, IndexError, AttributeError) as exc:
            errors.append(f'malformed state/arrow data: {exc}')

        if errors:
            step_result['status'] = 'invalid'
        step_result['unsupported'] = sorted(set(unsupported))
        step_checks.append(step_result)
        all_semantic_errors.extend(f'Panel {index}: {e}' for e in errors)
        all_unsupported.extend(f'Panel {index}: {e}' for e in step_result['unsupported'])

    blocking_issues.extend(all_semantic_errors)
    warnings.extend(all_unsupported)
    semantic_status = (
        'invalid' if all_semantic_errors
        else 'incomplete' if not step_checks or any(c['status'] == 'incomplete' for c in step_checks)
        else 'unsupported' if all_unsupported
        else 'valid'
    )
    return {
        'publication_ready': False,
        'ready_for_human_review': not blocking_issues,
        'blocking_issues': list(dict.fromkeys(blocking_issues)),
        'warnings': list(dict.fromkeys(warnings)),
        'state_transition_checks': step_checks,
        'semantic_checks': {
            'status': semantic_status,
            'scope': 'educational electron-pair and fishhook graph bookkeeping (including stereo, isotopes, spectator/Kekule aromatics, and intermolecular bond attacks); not kinetic, energetic or experimental proof',
            'steps': step_checks,
            'errors': all_semantic_errors,
            'unsupported': all_unsupported,
        },
    }


def _compose_with_wider_routing(spec: dict[str, Any], display: dict[str, Any]) -> dict[str, Any]:
    """Compose mechanism SVG with expanded arc-lift candidates and Kekule donor-bond alignment."""
    orig_candidates = mechanism_scene._candidates
    orig_kekulize = Chem.Kekulize

    arrow_from_bonds: set[tuple[int, int]] = set()
    for panel in spec.get('panels', []):
        if not isinstance(panel, dict):
            continue
        for arrow in panel.get('arrows', []):
            if isinstance(arrow, dict) and isinstance(arrow.get('from_bond'), (list, tuple)) and len(arrow['from_bond']) == 2:
                try:
                    arrow_from_bonds.add(_pair(arrow['from_bond']))
                except ValueError:
                    pass

    def aligned_kekulize(mol, clearAromaticFlags=False):
        orig_kekulize(mol, clearAromaticFlags=clearAromaticFlags)
        if not arrow_from_bonds:
            return
        ring_info = mol.GetRingInfo()
        for ring_bonds in ring_info.BondRings():
            if len(ring_bonds) < 4 or len(ring_bonds) % 2 != 0:
                continue
            bonds = [mol.GetBondWithIdx(bi) for bi in ring_bonds]
            if any(b.GetBondType() not in (Chem.BondType.SINGLE, Chem.BondType.DOUBLE) for b in bonds):
                continue
            double_count = sum(1 for b in bonds if b.GetBondType() == Chem.BondType.DOUBLE)
            if double_count * 2 != len(bonds):
                continue
            ring_pairs = {
                tuple(sorted((b.GetBeginAtom().GetAtomMapNum(), b.GetEndAtom().GetAtomMapNum()))): b
                for b in bonds
            }
            if any(pair in arrow_from_bonds and b.GetBondType() == Chem.BondType.SINGLE for pair, b in ring_pairs.items()):
                for b in bonds:
                    b.SetBondType(Chem.BondType.DOUBLE if b.GetBondType() == Chem.BondType.SINGLE else Chem.BondType.SINGLE)

    def enhanced_candidates(arrow, index, source, target, bond, obstacles):
        controls = arrow.get('routing', {})
        if 'lift_bonds' in controls:
            return orig_candidates(arrow, index, source, target, bond, obstacles)
        # Try standard lifts plus a slightly tighter and a slightly wider vault lift.
        best_by_key = {}
        for lift_k in (0.45, 0.70, 0.95, 1.25, 1.60):
            patched = {**arrow, 'routing': {**controls, 'lift_bonds': lift_k}}
            for curve in orig_candidates(patched, index, source, target, bond, obstacles):
                key = (round(curve.lift, 2), round(curve.length, 1))
                if key not in best_by_key or curve.cost < best_by_key[key].cost:
                    best_by_key[key] = curve
        return sorted(best_by_key.values(), key=lambda c: c.cost)

    mechanism_scene._candidates = enhanced_candidates
    Chem.Kekulize = aligned_kekulize
    try:
        return mechanism_scene.compose_mechanism(spec, display)
    finally:
        mechanism_scene._candidates = orig_candidates
        Chem.Kekulize = orig_kekulize


def _is_fatal_render_issue(issue: str) -> bool:
    lower = issue.lower()
    return (
        'anchor is missing' in lower
        or 'anchor is ambiguous' in lower
        or 'endpoints coincide' in lower
        or 'requires chemical atom/bond anchors' in lower
        or 'could not be drawn' in lower
    )


def process_mechanism(raw_spec: dict[str, Any]) -> dict[str, Any]:
    """Normalize, validate, and render a MechanismSpec 2.1 object for Study Studio."""
    if not isinstance(raw_spec, dict) or raw_spec.get('spec_version') != '2.1':
        raise ValueError('Mechanism requires a MechanismSpec 2.1 object.')

    spec, norm_warnings = normalize_mechanism_spec(raw_spec)
    validation = validate_mechanism_educational(spec)
    semantic = validation['semantic_checks']['status']

    display = mechanism_canvas._display_options(spec)
    composed = None
    render_error = None
    try:
        composed = _compose_with_wider_routing(spec, display)
    except Exception as exc:
        render_error = str(exc)

    raw_svg = composed.get('svg') if composed else None
    styled_svg = mechanism_style(raw_svg) if raw_svg else None
    audit = composed.get('figure_audit') if composed else None
    audit_issues = list(audit.get('blocking_issues', [])) if audit else []
    audit_warnings = list(audit.get('warnings', [])) if audit else []
    arrow_metrics = list(audit.get('electron_arrows', [])) if audit else []

    fatal_render_issues = [iss for iss in audit_issues if _is_fatal_render_issue(iss)]
    layout_advisories = [iss for iss in audit_issues if not _is_fatal_render_issue(iss)]
    expected_arrows = sum(len(p.get('arrows', [])) for p in spec.get('panels', []) if isinstance(p, dict))

    if render_error or not styled_svg or (expected_arrows > 0 and len(arrow_metrics) == 0):
        status = 'blocked_for_publication'
    elif semantic == 'invalid' or validation.get('blocking_issues') or fatal_render_issues:
        status = 'blocked_for_publication'
    elif semantic == 'unsupported':
        # Structures and anchors are valid and SVG rendered cleanly, but contains out-of-scope atoms (e.g. metals).
        status = 'ok_with_warnings'
    else:
        status = 'ok'

    all_warnings = list(dict.fromkeys([
        *norm_warnings,
        *validation.get('warnings', []),
        *validation.get('blocking_issues', []),
        *fatal_render_issues,
        *([] if status == 'ok' else layout_advisories),
        *audit_warnings,
        *([render_error] if render_error else []),
    ]))

    return {
        'status': status,
        'svg': styled_svg if status in ('ok', 'ok_with_warnings') else None,
        'warnings': all_warnings,
        'layout_notes': layout_advisories,
        'validation': validation,
        'audit': audit,
    }
