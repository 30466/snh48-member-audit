"""Offline contact sheet for the independently captured snapshot."""
from collections import Counter
import json
from pathlib import Path
import sys

from .photos import store


def generate(folder):
    snapshot = json.loads((folder / 'photos.json').read_text(encoding='utf8'))
    rows = snapshot['rows']
    members = {}
    for row in rows:
        item = members.setdefault(row['sid'], dict(name=row['name'], sid=row['sid'], group=row['group'], photos=[]))
        item['photos'].append({k: row.get(k) for k in ('file', 'status', 'kind', 'position')})
    counts = Counter(r['kind'] for r in rows if r['status'] == 'ok')
    summary = dict(members=list(members.values()), day=snapshot['fetched'][:10], counts=counts)
    template = Path(__file__).with_name('gallery.html').read_text(encoding='utf8')
    output = template.replace('/*INDEX*/', json.dumps(summary, ensure_ascii=False).replace('<', r'\u003c'))
    store(folder / '相册.html', output.encode('utf8'))


if __name__ == '__main__':
    generate(Path(sys.argv[1]))
