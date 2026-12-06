"""Assist: a conversation about the result on screen, and about this project.

It is grounded in three separate layers, and the distinction between them is the whole design:

1. THIS RESULT - values this app actually computed for the pair on screen. Numbers about this
   pair may come from here and nowhere else. Asked about pockets or energies we have not
   measured, an unconstrained model invents residue numbers and distances very convincingly, and
   in a tool that reports scientific results a confident invention is worse than a refusal.
2. ABOUT BINDSIGHT - a fixed briefing on what this project is, how it was built, how accurate it
   is and where it is weak. Every figure in it is taken from docs/ and research/ in this
   repository, so the assistant describes the real project rather than guessing at it.
3. General science - ordinary background knowledge, such as what a kinase is. This is allowed,
   because refusing "what is EGFR?" and then reciting the score again is useless to a student.
   It must be labelled as general knowledge, never dressed up as something this app measured.

The conversation is multi-turn: earlier questions and answers are replayed, so follow-ups like
"why?" or "explain that more simply" work the way they do in a normal chat.

Set the key in the environment; it is never written to a file:

    PowerShell:  $env:GEMINI_API_KEY = "..."
    bash:        export GEMINI_API_KEY=...
"""
import json
import os

import httpx

# Tried in order. Model names change and popular ones get overloaded (503), so the first that
# answers wins rather than the app failing because one name went stale or busy.
MODELS = ['gemini-3.1-flash-lite', 'gemini-flash-lite-latest']
MODEL = MODELS[0]
BASE = 'https://generativelanguage.googleapis.com/v1beta/models'
TIMEOUT = 45.0

PROJECT = """BindSight predicts how strongly a small molecule binds a protein, and shows where
on the protein it binds. The user supplies a compound as SMILES and a protein as an amino-acid
sequence; the app returns a score, a confidence label, a plain-language band, and where possible
a three-dimensional pose with its contacts.

THE AFFINITY HALF (machine learning)
- The model is Perceiver CPI (Nguyen, Jang, Kim and Kang, Bioinformatics 2023), retrained here.
- The compound is read two ways, as a Morgan fingerprint and as a molecular graph, and the two
  are fused by cross-attention. The protein is tokenised with the TAPE vocabulary, padded or
  truncated to 500 tokens, and passed through 1-D convolution blocks.
- Important architectural detail: in the published code the protein is flattened to a single
  vector before the cross-attention, so the model does NOT attend to individual residues. It
  forms one global descriptor of the protein rather than locating a binding site.
- Three separate models, one per dataset. There is no label scaling.

THE THREE DATASETS (all kinase inhibitors against kinases, which bounds what any of them can be
trusted to say)
- Davis: measures Kd, unit pKd, range 5.0-10.8, 30,056 rows, 68 compounds, 379 sequences.
  A label of exactly 5.0 means no binding was detected, not weak binding.
- KIBA: a blend of Ki, Kd and IC50 into one dimensionless KIBA score, range 0.0-17.2,
  117,657 rows, 2,068 compounds, 229 sequences.
- Metz: measures Ki, unit pKi, range 4.0-11.1, 35,259 rows, 1,423 compounds, 170 sequences.
- Higher always means stronger binding. The three scales are unrelated and must never be
  compared with each other.

MEASURED ACCURACY on the novel-pair test split (a compound and a protein never seen together)
- Davis: test MSE 0.716, RMSE 0.846, concordance index 0.622. Paper 0.463. Predicting the
  training average would give 0.751, so it beats that baseline only narrowly.
- KIBA: test MSE 0.575, RMSE 0.758, CI 0.565. Paper 0.522. Training average 0.553 - so KIBA
  does NOT beat its baseline. Say so if asked.
- Metz: test MSE 0.762, RMSE 0.873, CI 0.634. Paper 0.658. Training average 0.910.
- The paper trained five folds and ensembled three, with hyperparameters it never published.
  This project trained a single fold per dataset, which is most of the gap.

KNOWN WEAKNESSES, measured by this project and documented in research/03-improvements
- The models mostly answer according to WHICH COMPOUND it is. Protein identity drives about
  9-13 per cent of the variation in our predictions but 11-18 per cent of the truth. Hold the
  compound fixed and the ranking of proteins is close to random (rank correlation about 0.00
  for Davis, -0.07 KIBA, +0.10 Metz).
- Most of the error sits on the real binders. For Davis, 34 per cent of rows are real binders
  and they carry 89 per cent of the total error. The models are near-perfect on the crowded
  "no binding" rows and badly wrong where a user actually cares.
- Only the first 499 residues are read. This was tested and is NOT the main cause of the
  protein weakness: proteins that get truncated are not consistently worse (Davis is actually
  better on them). It is still a real conceptual flaw - for EGFR, which is 1210 residues, the
  drug binds the kinase domain around residues 694-830, so the score is computed without the
  model ever seeing the site the compound binds to.

THE CONFIDENCE LABEL
The model is run 30 times with dropout left on, and the spread of those runs is reported as a
relative label. It is NOT a confidence interval: measured coverage is 33-63 per cent, not 95.

THE STRUCTURE HALF (no machine learning is trained here)
- First the app looks for a real deposited complex, matching by InChIKey and sequence against a
  BindingDB-derived index of 6,482 compound-in-protein pairs over 1,474 compounds.
- If none exists, AutoDock Vina docks the compound into a pocket. Vina is physics plus search,
  nothing learned. In a redocking benchmark 3 of 5 top poses landed within 2 A.
- The pocket comes from a compatible experimental receptor, or from ESMFold plus P2Rank where
  those tools are installed. Both are pretrained and used as they ship.
- Contacts are geometry. PLIP applies proper chemical rules to name interaction types
  (hydrogen bond, hydrophobic contact, salt bridge, pi-stacking and so on). Where PLIP has not
  run, the app derives the same types from the coordinates with standard distance cut-offs.

THE INTERFACE
Accounts are local to this server. Every prediction made while signed in is saved to a private
notebook, which can be exported as a PDF and from which single entries or the whole history can
be deleted. The Project page runs predictions and shows the 3D pose; About documents the
datasets, the model and the measured results."""

SYSTEM = """You are the assistant inside BindSight, talking with a student who is using it.
You are in a continuing conversation: read the earlier turns and answer the latest message in
that context. Follow-ups like "why?" or "say that more simply" refer to what you just said.

WHERE YOUR FACTS MAY COME FROM, in order of importance:
1. THIS RESULT - any number about the pair on screen comes from there and nowhere else. Never
   state a residue, distance, interaction energy, pocket or binding mechanism for this pair that
   is not in it. If it is not there, say the app did not measure it and what would be needed.
2. ABOUT BINDSIGHT - use it freely for questions about this project, how it works, how accurate
   it is and where it is weak. Be straight about the weaknesses; they are measured, not secret.
3. General scientific knowledge - you MAY answer background questions such as what a kinase is,
   what EGFR does, or what a hydrogen bond is. Say plainly that this is general background
   rather than something this app measured. Never give an experimental value for this specific
   pair from memory, and never invent a citation or a PDB entry.

OTHER RULES:
- The score is a prediction from a model less accurate than the published one. Never present it
  as established fact. If the inputs are unlike the training set, call it an extrapolation.
- The confidence label is relative, from dropout sampling. It is NOT a statistical confidence
  interval and must never be described as one.
- Scores from different datasets are on different scales and must never be compared.
- Answer the question that was asked. Do not recite the score again unless it is relevant.

STYLE: plain English, short paragraphs, no preamble, no bullet lists unless comparing options.
Plain text only - no markdown, no LaTeX, no $pK_d$ notation; write pKd. Around 120 words unless
asked for more, and shorter for a simple question. Explain terms a student might not know."""


def available():
    return bool(os.environ.get('GEMINI_API_KEY'))


def _facts(context):
    """Flatten the app's own output into the only thing the model is allowed to use."""
    lines = []
    if context.get('score') is not None:
        lines.append(f"Predicted affinity: {context['score']} {context.get('score_label', '')}")
        lines.append(f"Band: {context.get('band')} "
                     f"(this dataset calls >= {context.get('bands', {}).get('strong')} strong, "
                     f">= {context.get('bands', {}).get('moderate')} moderate)")
        lines.append(f"Model used: {context.get('dataset')}")
        lines.append(f"Confidence label (relative, not an interval): {context.get('confidence_label')}")
    sim = context.get('similarity_to_training') or {}
    if sim:
        lines.append(f"Compound similarity to this model's training compounds: {sim.get('compound')}"
                     f" (below {sim.get('in_scope_floor', {}).get('compound')} counts as unfamiliar)")
        lines.append(f"Protein similarity to this model's training proteins: {sim.get('protein')}"
                     f" (below {sim.get('in_scope_floor', {}).get('protein')} counts as unfamiliar)")
    measured = context.get('source_measurements') or []
    lines.append(f"Measured laboratory value for this exact pair: "
                 f"{', '.join(str(m.get('original_score')) for m in measured) if measured else 'none on record'}")
    if context.get('truncated'):
        lines.append(f"The model read only the first {context.get('sequence_limit')} residues of "
                     f"{context.get('sequence_tokens')}.")
    advice = context.get('advice') or {}
    if advice:
        lines.append(f"Model recommendation from measured similarity: {advice.get('recommended')} "
                     f"({advice.get('confidence')}). {advice.get('summary')}")
        for option in advice.get('options', []):
            lines.append(f"  - {option['model']}: fit {option['fit_score']}, "
                         f"compound {option['compound_similarity']}, protein {option['protein_similarity']}")
    structure = context.get('structure') or {}
    if structure:
        lines.append(f"Structure lookup: {structure.get('level')} - {structure.get('detail')}")
        if structure.get('pdb_ids'):
            lines.append(f"  PDB entries: {', '.join(structure['pdb_ids'][:4])}; "
                         f"ligand code {structure.get('ligand_code') or 'not named'}")
    # PLIP's assignment when the docking service ran it, otherwise the viewer's geometric one.
    # Without this the briefing says interaction types exist while the result says they do not.
    named = (structure.get('interaction_analysis') or {}).get('contacts') or []
    if named:
        lines.append('Interaction types identified for this pose '
                     f"({(structure.get('interaction_analysis') or {}).get('source') or 'PLIP'}):")
        for c in named[:12]:
            lines.append(f"  - {c.get('type')} with {c.get('residue')}"
                         f"{' at ' + str(round(c['distance'], 2)) + ' A' if c.get('distance') else ''}")
    contacts = context.get('contacts') or []
    if contacts:
        lines.append('Contacts measured in the structure (distance only, not full interaction '
                     'analysis):')
        for c in contacts[:10]:
            lines.append(f"  - {c.get('residue')} at {c.get('distance')} A")
    else:
        lines.append('No interaction contacts were measured for this pair.')

    lines.append('NOT AVAILABLE in this app: binding free energies, docking scores, kinetics, '
                 'selectivity across other targets, toxicity, and any residue or pocket not '
                 'listed above. Interaction types are available only where they are listed above; '
                 'if none are listed, the pose analysis did not run for this pair.')
    return '\n'.join(lines)


# Enough turns for a real exchange without letting one tab grow the prompt without limit.
TURNS = 12
OPENING = ('Explain this result to me: what the number means, how much to trust it, and whether '
           'this was the right model to use.')


def _turns(history, question):
    """The conversation, in the shape Gemini wants. Anything that is not a well-formed turn is
    dropped rather than trusted: this arrives from the browser and shapes the next answer."""
    turns = []
    for entry in (history or [])[-TURNS:]:
        if not isinstance(entry, dict):
            continue
        text = str(entry.get('text') or '').strip()[:4000]
        if not text:
            continue
        role = 'model' if entry.get('role') in ('model', 'assistant') else 'user'
        turns.append({'role': role, 'parts': [{'text': text}]})
    # The first turn must be the user's, so drop anything that would leave it malformed.
    while turns and turns[0]['role'] != 'user':
        turns.pop(0)
    turns.append({'role': 'user', 'parts': [{'text': question}]})
    return turns


def ask(context, question=None, history=None):
    key = os.environ.get('GEMINI_API_KEY')
    if not key:
        return {'ok': False,
                'answer': 'The assistant is not configured. Set GEMINI_API_KEY in the environment '
                          'where the server runs, then restart it.'}

    task = question.strip() if question and question.strip() else OPENING
    briefing = (SYSTEM + '\n\nABOUT BINDSIGHT:\n' + PROJECT +
                '\n\nTHIS RESULT (the only source for numbers about the pair on screen):\n' +
                _facts(context))

    payload = {'systemInstruction': {'parts': [{'text': briefing}]},
               'contents': _turns(history, task),
               'generationConfig': {'temperature': 0.3, 'maxOutputTokens': 2048}}
    response = None
    last = 'no model answered'
    for name in MODELS:
        try:
            response = httpx.post(f'{BASE}/{name}:generateContent',
                                  headers={'x-goog-api-key': key}, timeout=TIMEOUT, json=payload)
        except httpx.HTTPError as error:
            last = f'could not reach the service ({error})'
            continue
        if response.status_code == 200:
            break
        if response.status_code in (404, 429, 503):
            # stale name, rate limited, or busy - try the next one
            last = f'{name} returned {response.status_code}'
            response = None
            continue
        detail = ('the API key was rejected; check it is valid and the Generative Language API is '
                  'enabled') if response.status_code == 403 else response.text[:200]
        return {'ok': False, 'answer': f'The assistant returned an error '
                                       f'({response.status_code}): {detail}'}

    if response is None:
        return {'ok': False,
                'answer': f'The assistant is busy or unavailable right now ({last}). '
                          f'The prediction and structure above are unaffected - try Assist again '
                          f'in a moment.'}

    try:
        body = response.json()
        text = body['candidates'][0]['content']['parts'][0]['text'].strip()
    except (KeyError, IndexError, json.JSONDecodeError):
        return {'ok': False, 'answer': 'The assistant returned an unexpected response.'}
    return {'ok': True, 'answer': text, 'model': str(response.url).split('/')[-1].split(':')[0]}
