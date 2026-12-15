# પુષ્પમાળાની 285 .md ફાઇલો ગુચ્છ પ્રમાણે ફોલ્ડરમાં (વચનામૃતની જેમ) બનાવે છે,
# અને પહેલાં બનેલી સીધી (ફોલ્ડર વગરની) જૂની ફાઇલો કાઢી નાખે છે.
# ચલાવો:  python scripts/unpack_pushpamala.py   (topic katha ફોલ્ડરમાંથી)
import json, os
here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(here)
base = os.path.join(root, 'shastra', 'પુષ્પમાળા - પાર્ષદ વાઘજી ભક્ત')
with open(os.path.join(here, 'pushpamala_bundle.json'), encoding='utf-8') as f:
    data = json.load(f)
n = 0
for rel, text in data['files'].items():
    p = os.path.join(base, *rel.split('/'))
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w', encoding='utf-8', newline='\n') as g:
        g.write(text)
    n += 1
removed = 0
for name in data['old_flat']:
    p = os.path.join(base, name)
    if os.path.isfile(p):
        os.remove(p); removed += 1
print(f'{n} ફાઇલો ગુચ્છ ફોલ્ડરમાં બની; જૂની {removed} સીધી ફાઇલો કાઢી.')
print('હવે scripts/pushpamala_bundle.json ડિલીટ કરી શકો છો.')
