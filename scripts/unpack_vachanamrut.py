# ખૂટતાં વચનામૃતની .md ફાઇલો shastra/વચનામૃત/ માં બનાવે છે.
# પહેલેથી હોય તે કથાવાળી ફાઇલને અડતી નથી; ફક્ત ખાલી (ફક્ત શીર્ષકવાળી) ફાઇલોમાં મૂળ વચનામૃત ભરે છે.
# ચલાવો:  python scripts/unpack_vachanamrut.py   (topic katha ફોલ્ડરમાંથી)
import json, os
here = os.path.dirname(os.path.abspath(__file__))
base = os.path.join(os.path.dirname(here), 'shastra', 'વચનામૃત')
with open(os.path.join(here, 'vachanamrut_bundle.json'), encoding='utf-8') as f:
    data = json.load(f)
stubs = set(data['stubs'])
made = filled = skipped = 0
for rel, text in data['files'].items():
    p = os.path.join(base, *rel.split('/'))
    os.makedirs(os.path.dirname(p), exist_ok=True)
    if os.path.exists(p):
        if rel in stubs and os.path.getsize(p) < 1000:
            filled += 1
        else:
            skipped += 1; print('છોડી (પહેલેથી છે):', rel); continue
    else:
        made += 1
    with open(p, 'w', encoding='utf-8', newline='\n') as g:
        g.write(text)
print(f'નવી {made} ફાઇલો બની, ખાલી {filled} ફાઇલોમાં મૂળ વચનામૃત ભર્યું, {skipped} છોડી.')
print('હવે scripts/vachanamrut_bundle.json ડિલીટ કરી શકો છો.')
