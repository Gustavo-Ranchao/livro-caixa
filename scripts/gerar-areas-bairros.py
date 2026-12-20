"""Gera assets/modulos/areas-bairros-mapa.js (visão "Áreas" do mapa de entregas).

Uso: python3 scripts/gerar-areas-bairros.py CNEFE.csv SETORES.shp > assets/modulos/areas-bairros-mapa.js
  CNEFE.csv   : 3120904_CURVELO.csv do Cadastro Nacional de Endereços (IBGE, Censo 2022)
  SETORES.shp : MG_setores_CD2022.shp da malha de setores censitários (IBGE, Censo 2022)
Requer pyshp e shapely 2.

Como funciona: cada endereço da sede (distrito 312090405) traz o bairro e a posição. O mapa é dividido
pelo endereço mais próximo (Voronoi), cada pedaço fica com o bairro desse endereço e as partes de um
mesmo bairro (I, II...) são juntadas. O resultado é recortado pelos setores urbanos e pela área a até
~120 m de algum imóvel, suavizado e simplificado. Bairros com menos de 10 imóveis ficam de fora.
"""
import collections, csv, json, re, sys, unicodedata
import shapefile
from shapely import STRtree, voronoi_polygons
from shapely.geometry import MultiPoint, Point, Polygon, shape
from shapely.ops import unary_union
from shapely.prepared import prep

MUNICIPIO, DISTRITO = '3120904', '312090405'

def chave(texto):
    t = unicodedata.normalize('NFD', texto).encode('ascii', 'ignore').decode().upper()
    t = re.sub(r'\s+', ' ', re.sub(r'[^A-Z0-9 ]', ' ', t)).strip()
    t = re.sub(r'\s+(I|II|III|IV|V|VI|\d+)$', '', t)
    return {'VILA LOURDES': 'VILA DE LOURDES', 'CETNRO': 'CENTRO'}.get(t, t)

def gerar(cnefe, setores_shp):
    r = shapefile.Reader(setores_shp)
    setores = [shape(sr.shape.__geo_interface__) for sr in r.iterShapeRecords()
               if sr.record['CD_MUN'] == MUNICIPIO and sr.record['CD_DIST'] == DISTRITO and sr.record['SITUACAO'] == 'Urbana']
    cidade = unary_union(setores)
    dentro = prep(cidade.buffer(0.0005))
    pontos, total = {}, collections.Counter()
    with open(cnefe, encoding='utf8') as f:
        for row in csv.DictReader(f, delimiter=';'):
            if row['COD_DISTRITO'] != DISTRITO:
                continue
            try:
                lat, lon = float(row['LATITUDE']), float(row['LONGITUDE'])
            except ValueError:
                continue
            bairro = chave(row['DSC_LOCALIDADE'])
            if not bairro or not dentro.contains(Point(lon, lat)):
                continue
            pontos.setdefault((round(lon, 5), round(lat, 5)), collections.Counter())[bairro] += 1
            total[bairro] += 1
    validos = {k for k, v in total.items() if v >= 10}
    chaves = [k for k in pontos if pontos[k].most_common(1)[0][0] in validos]
    rotulos = [pontos[k].most_common(1)[0][0] for k in chaves]
    ocupado = unary_union([Point(k).buffer(0.0011, quad_segs=4) for k in chaves]).intersection(cidade.buffer(0.0005))
    celulas = list(voronoi_polygons(MultiPoint([Point(k) for k in chaves]), extend_to=cidade.buffer(0.02)).geoms)
    arvore = STRtree(celulas)
    por_bairro = collections.defaultdict(list)
    for i, k in enumerate(chaves):
        for j in arvore.query(Point(k), predicate='intersects'):
            por_bairro[rotulos[i]].append(celulas[j])
            break
    r5 = lambda c: [round(c[0], 5), round(c[1], 5)]
    saida = []
    for bairro in sorted(por_bairro):
        g = unary_union(por_bairro[bairro]).intersection(ocupado).buffer(0.0003).buffer(-0.0003)
        partes = [p for p in getattr(g, 'geoms', [g]) if isinstance(p, Polygon) and not p.is_empty]
        if not partes:
            continue
        maior = max(p.area for p in partes)
        partes = [Polygon(p.exterior, [h for h in p.interiors if Polygon(h).area > 2e-6])
                  for p in partes if p.area >= min(maior, max(3e-6, maior * 0.04))]
        g = unary_union(partes).simplify(0.00012, preserve_topology=True)
        partes = [p for p in getattr(g, 'geoms', [g]) if isinstance(p, Polygon) and not p.is_empty]
        aneis = []
        for p in partes:
            aneis.append([r5(c) for c in p.exterior.coords][:-1])
            aneis.extend([r5(c) for c in h.coords][:-1] for h in p.interiors)
        rotulo = max(partes, key=lambda p: p.area).representative_point()
        saida.append({'bairro': bairro, 'rotulo': r5((rotulo.x, rotulo.y)), 'aneis': aneis})
    return saida

if __name__ == '__main__':
    bairros = gerar(sys.argv[1], sys.argv[2])
    linhas = ',\n'.join('    ' + json.dumps(b, separators=(',', ':'), ensure_ascii=False) for b in bairros)
    sys.stdout.write(f"""// 1.2.88: contorno aproximado dos bairros da sede de Curvelo, para a visão "Áreas" do mapa de entregas.
// Gerado por scripts/gerar-areas-bairros.py a partir do IBGE, Censo 2022: endereços do Cadastro Nacional
// de Endereços (bairro e posição de cada um) recortados pelos setores urbanos da malha de setores.
// Cada ponto do mapa fica com o bairro do endereço mais próximo, só onde há imóveis. É uma aproximação,
// não o limite oficial da prefeitura. Coordenadas em [longitude, latitude].
(function(){{
  const areas={{
  loja1:{{fonte:'IBGE, Censo 2022 (CNEFE e setores censitários)',bairros:[
{linhas}
  ]}}
  }};
  globalThis.AREAS_BAIRROS_MAPA=areas;
}})();
""")
