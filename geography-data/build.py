"""Build Newstrack's offline place table using only Python 3's standard library."""
import argparse
import json
import re
import struct
import tempfile
from collections import Counter
from pathlib import Path
from urllib.request import urlretrieve
from zipfile import ZipFile

NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/10m_cultural/ne_10m_'
GN = 'https://download.geonames.org/export/dump/'
SOURCES = {
    'admin0.dbf': NE + 'admin_0_countries.dbf',
    'admin1.dbf': NE + 'admin_1_states_provinces.dbf',
    'city.dbf': NE + 'populated_places.dbf',
    'geo.zip': GN + 'cities15000.zip',
    'adminCodes.txt': GN + 'admin1CodesASCII.txt',
}


def dbf(path):
    # Only the UTF-8 attribute tables are needed; do not download any polygons.
    with path.open('rb') as fp:
        count, offset, size = struct.unpack('<4xIHH20x', fp.read(32))
        fields = []
        while fp.tell() < offset - 1:
            header = fp.read(32)
            name = header[:11].split(b'\0')[0].decode().lower()
            fields.append((name, header[16]))
        fp.seek(offset)
        for _ in range(count):
            data = fp.read(size)
            if len(data) != size:
                raise ValueError(f'Truncated table: {path}')
            if data[0] == 42:
                continue
            row = {}
            i = 1
            for name, width in fields:
                row[name] = data[i:i+width].strip(b' \0').decode('utf-8')
                i += width
            yield row


def point(level, cc, en, zh, lon, lat, population=0, region=''):
    x, y = round(float(lon), 5), round(float(lat), 5)
    if not en or not re.fullmatch('[A-Z]{2}', cc) or not (-180 <= x <= 180 and -90 <= y <= 90):
        raise ValueError((cc, en, x, y))
    return [level, cc, en, zh, x, y, int(float(population)), region]


def places(root):
    # Some extra map features share a parent country's code. Use the main entry.
    for row in dbf(root / 'admin0.dbf'):
        cc = row['iso_a2']
        if row['name_en'] in ('France', 'Norway', 'Taiwan', 'Kosovo'):
            cc = row['iso_a2_eh']
        if not re.fullmatch('[A-Z]{2}', cc):
            continue
        en = {'CN': 'China', 'US': 'United States'}.get(cc, row['name_en'])
        zh = {'TW': '台湾', 'CN': '中国', 'KR': '韩国', 'KP': '朝鲜'}.get(cc, row['name_zh'])
        yield point('country', cc, en, zh,
                    row['label_x'], row['label_y'], row['pop_est'])

    admin_codes = {}
    for line in (root / 'adminCodes.txt').read_text(encoding='utf-8').splitlines():
        code, name, _, gid = line.split('\t')
        admin_codes[gid] = (code, name)
    # Assign a region to a city only when the two datasets agree on the parent.
    regions = {}
    names = set()
    for row in dbf(root / 'admin1.dbf'):
        cc = row['iso_a2']
        en = row['name_en'] or row['name']
        if not re.fullmatch('[A-Z]{2}', cc) or not en:
            continue
        if row['gn_a1_code'] == 'US.DC':
            en = 'District of Columbia'
        code, native = admin_codes.get(row['gn_id'], ('', ''))
        if code.startswith(cc + '.') and (code not in regions or en == native):
            regions[code] = en
        names.add((cc, en))
        yield point('region', cc, en, row['name_zh'], row['longitude'], row['latitude'])
    for code, native in admin_codes.values():
        if (code[:2], native) in names:
            regions[code] = native

    labels = {}
    for row in dbf(root / 'city.dbf'):
        gid = row['geonamesid']
        if gid.isdigit():
            labels[(row['iso_a2'], gid)] = row['name_en'], row['name_zh']
    labels.update({
        ('US', '4153471'): ('Doral', '多拉尔'),
        ('US', '5133273'): ('Queens', '皇后区'),
        ('US', '5110266'): ('The Bronx', '布朗克斯'),
        ('US', '5125771'): ('Manhattan', '曼哈顿'),
        ('US', '5139568'): ('Staten Island', '斯塔滕岛'),
    })
    with ZipFile(root / 'geo.zip') as archive, archive.open('cities15000.txt') as lines:
        for line in lines:
            fields = line.decode('utf-8').rstrip('\n').split('\t')
            gid, name, _, variants, lat, lon, _, feature, cc, _, admin = fields[:11]
            if feature != 'PPL' and not feature.startswith(('PPLA', 'PPLC')):
                continue
            en, zh = labels.get((cc, gid), (name, ''))
            if not zh:
                zh = next((v for v in variants.split(',') if re.fullmatch('[一-鿿]{2,15}', v)), '')
            parent = regions.get(f'{cc}.{admin}', '')
            yield point('city', cc, en, zh, lon, lat, fields[14], parent)


def build(root):
    root.mkdir(parents=True, exist_ok=True)
    for filename, url in SOURCES.items():
        if not (root / filename).exists():
            urlretrieve(url, root / filename)
    data = sorted(places(root), key=lambda p: (p[0], -p[6], p[2], p[1]))
    output = Path(__file__).with_name('places.json')
    rows = [json.dumps(p, separators=(',', ':'), ensure_ascii=False) for p in data]
    output.write_text('[\n' + ',\n'.join(rows) + '\n]\n', encoding='utf-8')
    print(Counter(p[0] for p in data), output.stat().st_size, 'bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--sources', type=Path, help='Reuse downloaded input files in this directory')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as directory:
        build(args.sources or Path(directory))
