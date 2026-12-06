"""Does the app answer for ANY input, or only the built-in example?

Sends compound/protein pairs the app has never been handed before - different chemistry, different
protein families, different lengths - plus deliberately bad input, and reports what comes back.
"""
import json, sys, time
import urllib.request, urllib.error

BASE = 'http://127.0.0.1:5175'

# Real protein sequences, none of them the Erlotinib-EGFR example.
ABL1 = ('MLEICLKLVGCKSKKGLSSSSSCYLEEALQRPVASDFEPQGLSEAARWNSKENLLAGPSENDPNLFVALYDFVASGDNTLSITKGEKLRVLGYNHNGEWCEA'
        'QTKNGQGWVPSNYITPVNSLEKHSWYHGPVSRNAAEYLLSSGINGSFLVRESESSPGQRSISLRYEGRVYHYRINTASDGKLYVSSESRFNTLAELVHHHSTV'
        'ADGLITTLHYPAPKRNKPTVYGVSPNYDKWEMERTDITMKHKLGGGQYGEVYEGVWKKYSLTVAVKTLKEDTMEVEEFLKEAAVMKEIKHPNLVQLLGVCTRE'
        'PPFYIITEFMTYGNLLDYLRECNRQEVNAVVLLYMATQISSAMEYLEKKNFIHRDLAARNCLVGENHLVKVADFGLSRLMTGDTYTAHAGAKFPIKWTAPESL'
        'AYNKFSIKSDVWAFGVLLWEIATYGMSPYPGIDLSQVYELLEKDYRMERPEGCPEKVYELMRACWQWNPSDRPSFAEIHQAFETMFQESSISDEVEKELGK')
CDK2 = ('MENFQKVEKIGEGTYGVVYKARNKLTGEVVALKKIRLDTETEGVPSTAIREISLLKELNHPNIVKLLDVIHTENKLYLVFEFLHQDLKKFMDASALTGIPLPL'
        'IKSYLFQLLQGLAFCHSHRVLHRDLKPQNLLINTEGAIKLADFGLARAFGVPVRTYTHEVVTLWYRAPEILLGCKYYSTAVDIWSLGCIFAEMVTRRALFPGD'
        'SEIDQLFRIFRTLGTPDEVVWPGVTSMPDYKPSFPKWARQDFSKVVPPLDEDGRSLLSQMLHYDPNKRISAKAALAHPFFQDVTKPVPHLRL')
CARBONIC = ('MSHHWGYGKHNGPEHWHKDFPIAKGERQSPVDIDTHTAKYDPSLKPLSVSYDQATSLRILNNGHAFNVEFDDSQDKAVLKGGPLDGTYRLIQFHFHWGSLD'
            'GQGSEHTVDKKKYAAELHLVHWNTKYGDFGKAVQQPDGLAVLGIFLKVGSANPGLQKVVDVLDSIKTKGKSAPFTNFDPRGLLPESLDYWTYPGSLTTPP'
            'LLECVTWIVLKEPISVSSEQVLKFRKLNFNGEGEPEELMVDNWRPAQPLKNRQIKASFK')
SHORT = 'MKKFFDSRREQGGSGLGSGSSGGGGSTSGLGSGYIGRVFGIGRQQVTVDEVLAEGGFAIVFLVRTSNGMKCALKRMFVNNEHDLQVCKREIQIMRDLSGHKNIVGY'

CASES = [
    ('aspirin + ABL1 kinase',        'CC(=O)Oc1ccccc1C(=O)O', ABL1, 'davis'),
    ('imatinib + ABL1 kinase',       'Cc1ccc(NC(=O)c2ccc(CN3CCN(C)CC3)cc2)cc1Nc1nccc(-c2cccnc2)n1', ABL1, 'davis'),
    ('staurosporine + CDK2',         'C[C@@]12[C@@H]([C@@H](C[C@@H](O1)N3C4=CC=CC=C4C5=C6C(=C7C8=CC=CC=C8N2C7=C53)CNC6=O)NC)OC', CDK2, 'kiba'),
    ('caffeine + CDK2',              'Cn1cnc2c1c(=O)n(C)c(=O)n2C', CDK2, 'metz'),
    ('gefitinib + CDK2',             'COc1cc2ncnc(Nc3ccc(F)c(Cl)c3)c2cc1OCCCN1CCOCC1', CDK2, 'kiba'),
    ('ibuprofen + carbonic anhydr.', 'CC(C)Cc1ccc(C(C)C(=O)O)cc1', CARBONIC, 'metz'),
    ('dasatinib + short kinase',     'Cc1nc(Nc2ncc(C(=O)Nc3c(C)cccc3Cl)s2)cc(N2CCN(CCO)CC2)n1', SHORT, 'davis'),
    ('ethanol (tiny) + CDK2',        'CCO', CDK2, 'davis'),
]
BAD = [
    ('invalid SMILES',    'this-is-not-a-molecule', CDK2, 'davis'),
    ('digits in protein', 'CCO', 'MKK123FFDSRREQ', 'davis'),
    ('empty compound',    '', CDK2, 'davis'),
]


def post(path, body, timeout=240):
    data = json.dumps(body).encode()
    request = urllib.request.Request(BASE + path, data=data, headers={'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read() or b'{}')


print(f'{"case":32} {"model":6} {"score":>9}  {"band":16} spread  seconds')
print('-' * 86)
scores = {}
for label, smiles, sequence, dataset in CASES:
    started = time.perf_counter()
    status, body = post('/api/predict', {'dataset': dataset, 'smiles': smiles,
                                         'sequence': sequence, 'method': 'lookup'})
    took = time.perf_counter() - started
    if status != 200:
        print(f'{label:32} {dataset:6} HTTP {status}: {str(body.get("detail"))[:40]}')
        continue
    scores[label] = body['score']
    print(f'{label:32} {dataset:6} {body["score"]:9.3f}  {body["band"]:16} '
          f'{body["confidence"]:.3f}   {took:5.1f}')

print()
print('distinct scores:', len(set(round(v, 3) for v in scores.values())), 'of', len(scores))
print()
print('Rejected input (these SHOULD fail):')
for label, smiles, sequence, dataset in BAD:
    status, body = post('/api/predict', {'dataset': dataset, 'smiles': smiles,
                                         'sequence': sequence, 'method': 'lookup'})
    detail = body.get('detail')
    if isinstance(detail, list):
        detail = '; '.join(d.get('msg', '') for d in detail)
    print(f'  {label:22} HTTP {status}  {str(detail)[:90]}')

print()
print('Determinism (same input twice):')
_, first = post('/api/predict', {'dataset': 'davis', 'smiles': 'CC(=O)Oc1ccccc1C(=O)O',
                                 'sequence': ABL1, 'method': 'lookup'})
_, again = post('/api/predict', {'dataset': 'davis', 'smiles': 'CC(=O)Oc1ccccc1C(=O)O',
                                 'sequence': ABL1, 'method': 'lookup'})
print(f'  {first["score"]} then {again["score"]} -> identical: {first["score"] == again["score"]}')

print()
print('Scope warnings on an out-of-family protein (carbonic anhydrase + ibuprofen):')
_, out = post('/api/predict', {'dataset': 'metz', 'smiles': 'CC(C)Cc1ccc(C(C)C(=O)O)cc1',
                               'sequence': CARBONIC, 'method': 'lookup'})
for warning in out.get('warnings', []):
    print('  -', warning[:120])
print('  similarity_to_training:', out.get('similarity_to_training'))
