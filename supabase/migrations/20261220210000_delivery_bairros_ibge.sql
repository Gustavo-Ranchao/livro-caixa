-- Ranchão Bebidas 1.2.86 | Tamanho dos bairros para o mapa de entregas.
-- Fonte: IBGE, Cadastro Nacional de Endereços para Fins Estatísticos (CNEFE), Censo 2022.
-- Um registro por localidade da sede de Curvelo e de Inimutaba, com o número de endereços
-- (casas, comércios e outros) e o ponto médio desses endereços. Fazendas e sítios ficam de fora.
-- Uma transação, reexecutável: os números do IBGE são substituídos a cada execução.
begin;
set local lock_timeout = '10s';
set local search_path = pg_catalog, public;

create table if not exists public.delivery_bairros_ibge (
  id uuid primary key default gen_random_uuid(),
  loja text not null check (loja in ('loja1','loja2')),
  cidade text not null,
  bairro text not null,
  bairro_chave text not null,
  enderecos integer not null check (enderecos >= 0),
  latitude double precision,
  longitude double precision,
  fonte text not null default 'IBGE CNEFE 2022',
  atualizado_em timestamptz not null default now(),
  unique (loja, bairro_chave)
);

-- Copia a regra de acesso de delivery_localizacoes, sem gravar o dono no SQL.
-- Interrompe com rollback se a proteção esperada não existir.
do $$
declare regra record;
begin
  select qual, with_check into regra from pg_policies
  where schemaname='public' and tablename='delivery_localizacoes' and policyname='erp_owner_only'
    and cmd='ALL' and roles=array['authenticated']::name[];
  if not found or regra.qual is null or regra.with_check is null then
    raise exception 'A política erp_owner_only de delivery_localizacoes não existe. Revise a segurança antes de migrar.';
  end if;
  alter table public.delivery_bairros_ibge enable row level security;
  revoke all on public.delivery_bairros_ibge from public, anon, authenticated;
  drop policy if exists erp_owner_only on public.delivery_bairros_ibge;
  execute format('create policy erp_owner_only on public.delivery_bairros_ibge for all to authenticated using (%s) with check (%s)',
                 regra.qual, regra.with_check);
end $$;
-- O aplicativo só lê. Os números vêm desta migração.
grant select on public.delivery_bairros_ibge to authenticated;

insert into public.delivery_bairros_ibge (loja, cidade, bairro, bairro_chave, enderecos, latitude, longitude) values
  ('loja1','Curvelo','Centro','CENTRO',5590,-18.75466,-44.43058),
  ('loja1','Curvelo','Bela Vista','BELA VISTA',4190,-18.76658,-44.43874),
  ('loja1','Curvelo','Santa Rita','SANTA RITA',2033,-18.74587,-44.45458),
  ('loja1','Curvelo','Tibira','TIBIRA',1837,-18.76214,-44.42543),
  ('loja1','Curvelo','Passaginha','PASSAGINHA',1563,-18.75032,-44.41676),
  ('loja1','Curvelo','Vila de Lourdes','VILA DE LOURDES',1481,-18.77188,-44.43586),
  ('loja1','Curvelo','Boa Esperança','BOA ESPERANCA',1410,-18.78583,-44.45023),
  ('loja1','Curvelo','Ponte Nova','PONTE NOVA',1380,-18.78337,-44.42004),
  ('loja1','Curvelo','Vila Nova','VILA NOVA',1229,-18.7537,-44.42084),
  ('loja1','Curvelo','Maria Amália','MARIA AMALIA',1107,-18.75691,-44.43928),
  ('loja1','Curvelo','Residencial Lourdes','RESIDENCIAL LOURDES',990,-18.77853,-44.43633),
  ('loja1','Curvelo','Santa Filomena','SANTA FILOMENA',933,-18.773,-44.42852),
  ('loja1','Curvelo','Ipiranga','IPIRANGA',916,-18.78662,-44.42953),
  ('loja1','Curvelo','Bom Jesus','BOM JESUS',876,-18.73953,-44.43111),
  ('loja1','Curvelo','Santa Cruz','SANTA CRUZ',846,-18.74177,-44.42546),
  ('loja1','Curvelo','Esperança','ESPERANCA',806,-18.78549,-44.45273),
  ('loja1','Curvelo','Alto Bom Jesus','ALTO BOM JESUS',699,-18.73284,-44.43853),
  ('loja1','Curvelo','Jardim Paraíso','JARDIM PARAISO',671,-18.76807,-44.42268),
  ('loja1','Curvelo','São Geraldo','SAO GERALDO',663,-18.72835,-44.42989),
  ('loja1','Curvelo','Jardim América','JARDIM AMERICA',586,-18.76201,-44.41919),
  ('loja1','Curvelo','Guimarães Rosa','GUIMARAES ROSA',560,-18.73187,-44.43007),
  ('loja1','Curvelo','Bandeirante','BANDEIRANTE',499,-18.73731,-44.42974),
  ('loja1','Curvelo','Santa Maria','SANTA MARIA',453,-18.74334,-44.43686),
  ('loja1','Curvelo','Lúcio Cardoso','LUCIO CARDOSO',431,-18.72363,-44.43544),
  ('loja1','Curvelo','Bela Vista II','BELA VISTA II',427,-18.76446,-44.44546),
  ('loja1','Curvelo','Bandeirante II','BANDEIRANTE II',426,-18.73558,-44.4283),
  ('loja1','Curvelo','Residencial Campestre','RESIDENCIAL CAMPESTRE',303,-18.78568,-44.44874),
  ('loja1','Curvelo','Curiango','CURIANGO',286,-18.7481,-44.4323),
  ('loja1','Curvelo','Vila São José','VILA SAO JOSE',285,-18.75712,-44.41846),
  ('loja1','Curvelo','Vale dos Pinheiros','VALE DOS PINHEIROS',245,-18.74205,-44.41054),
  ('loja1','Curvelo','Palmeiras','PALMEIRAS',216,-18.76138,-44.43745),
  ('loja1','Curvelo','Solar dos Ventos','SOLAR DOS VENTOS',213,-18.74974,-44.39478),
  ('loja1','Curvelo','Ponte Nova II','PONTE NOVA II',204,-18.78995,-44.42802),
  ('loja1','Curvelo','Angicos','ANGICOS',171,-18.87279,-44.47001),
  ('loja1','Curvelo','São Pedro','SAO PEDRO',156,-18.77326,-44.44229),
  ('loja1','Curvelo','Jockey Club','JOCKEY CLUB',141,-18.74587,-44.41805),
  ('loja1','Curvelo','Jardim Paraíso II','JARDIM PARAISO II',122,-18.77136,-44.4236),
  ('loja1','Curvelo','Mato do Engenho','MATO DO ENGENHO',97,-18.76779,-44.45401),
  ('loja1','Curvelo','Canabrava','CANABRAVA',95,-18.88052,-44.60546),
  ('loja1','Curvelo','Cobra Dagua','COBRA DAGUA',92,-18.75026,-44.43279),
  ('loja1','Curvelo','Meleiros','MELEIROS',79,-18.81405,-44.64929),
  ('loja1','Curvelo','Léo Batista','LEO BATISTA',67,-18.77296,-44.43961),
  ('loja1','Curvelo','Vale das Aroeiras','VALE DAS AROEIRAS',65,-18.74138,-44.38767),
  ('loja1','Curvelo','Falcão','FALCAO',65,-18.78805,-44.48419),
  ('loja1','Curvelo','Residencial Morada Real','RESIDENCIAL MORADA REAL',54,-18.7688,-44.45142),
  ('loja1','Curvelo','São Pedro II','SAO PEDRO II',52,-18.77491,-44.44244),
  ('loja1','Curvelo','Bandeirante I','BANDEIRANTE I',47,-18.73845,-44.42623),
  ('loja1','Curvelo','Cobu','COBU',40,-18.86352,-44.62593),
  ('loja1','Curvelo','Fazenda Olhos Dagua','FAZENDA OLHOS DAGUA',35,-18.99539,-44.45967),
  ('loja1','Curvelo','Moura','MOURA',33,-18.8237,-44.40863),
  ('loja1','Curvelo','Serra Verde','SERRA VERDE',29,-18.74272,-44.42935),
  ('loja1','Curvelo','Gustavo da Silveira','GUSTAVO DA SILVEIRA',27,-18.82334,-44.46104),
  ('loja1','Curvelo','Tizil','TIZIL',24,-18.88035,-44.50018),
  ('loja1','Curvelo','Paiol de Baixo','PAIOL DE BAIXO',23,-18.86804,-44.72143),
  ('loja1','Curvelo','Olhos Dagua','OLHOS DAGUA',23,-18.74012,-44.61947),
  ('loja1','Curvelo','Paiol de Cima','PAIOL DE CIMA',19,-18.84664,-44.65942),
  ('loja1','Curvelo','Eldorado','ELDORADO',18,-18.73525,-44.44042),
  ('loja1','Curvelo','Mascarenhas','MASCARENHAS',12,-18.96478,-44.39965),
  ('loja1','Curvelo','Br 135','BR 135',11,-18.85194,-44.49301),
  ('loja1','Curvelo','Sumidouro','SUMIDOURO',9,-18.73495,-44.58552),
  ('loja1','Curvelo','Saco Redondo','SACO REDONDO',9,-18.8143,-44.5056),
  ('loja1','Curvelo','Beira do Maquine','BEIRA DO MAQUINE',9,-18.9723,-44.35843),
  ('loja1','Curvelo','Varzea do Falcao','VARZEA DO FALCAO',8,-18.77567,-44.5366),
  ('loja1','Curvelo','Retiro dos Bravos','RETIRO DOS BRAVOS',7,-18.86438,-44.67251),
  ('loja1','Curvelo','Bebedouro','BEBEDOURO',7,-18.81039,-44.39028),
  ('loja1','Curvelo','Paiol','PAIOL',7,-18.86716,-44.7188),
  ('loja1','Curvelo','Rancho Nossa Senhora de Fatima','RANCHO NOSSA SENHORA DE FATIMA',7,-18.79542,-44.44893),
  ('loja1','Curvelo','Lagoa do Capim','LAGOA DO CAPIM',5,-18.79674,-44.58919),
  ('loja1','Curvelo','Pedreira','PEDREIRA',5,-18.70071,-44.40205),
  ('loja1','Curvelo','Vale do Maquine','VALE DO MAQUINE',5,-18.96334,-44.34895),
  ('loja1','Curvelo','Fundo do Saco','FUNDO DO SACO',4,-18.88574,-44.59676),
  ('loja1','Curvelo','Quinta Antonia Maria','QUINTA ANTONIA MARIA',4,-18.79097,-44.44165),
  ('loja1','Curvelo','Fazenda Santa Felicidade','FAZENDA SANTA FELICIDADE',4,-18.80251,-44.39386),
  ('loja1','Curvelo','Ipiranga III','IPIRANGA III',3,-18.79041,-44.42822),
  ('loja1','Curvelo','Chale da Prata','CHALE DA PRATA',3,-18.91901,-44.49606),
  ('loja1','Curvelo','Saco Preto','SACO PRETO',3,-18.66885,-44.49641),
  ('loja1','Curvelo','Estrada','ESTRADA',3,-18.81868,-44.45662),
  ('loja1','Curvelo','Retiro da Lagoa','RETIRO DA LAGOA',2,-18.82879,-44.41304),
  ('loja1','Curvelo','Sucuruiu','SUCURUIU',2,-18.85497,-44.49536),
  ('loja1','Curvelo','Jardim do Cerrado','JARDIM DO CERRADO',2,-18.77846,-44.44866),
  ('loja1','Curvelo','Santa Rita do Cedro','SANTA RITA DO CEDRO',2,-18.90397,-44.68776),
  ('loja1','Curvelo','Sitio do Ze','SITIO DO ZE',1,-18.91895,-44.58577),
  ('loja1','Curvelo','Sitio Forneas Lima','SITIO FORNEAS LIMA',1,-18.91764,-44.58369),
  ('loja1','Curvelo','Barreiro das Pedras','BARREIRO DAS PEDRAS',1,-18.7032,-44.58445),
  ('loja1','Curvelo','Regiao dos Eucaliptos','REGIAO DOS EUCALIPTOS',1,-19.01479,-44.41949),
  ('loja1','Curvelo','Serra do Cristal','SERRA DO CRISTAL',1,-18.71207,-44.38025),
  ('loja1','Curvelo','Cossisa','COSSISA',1,-18.68382,-44.5621),
  ('loja1','Curvelo','Sitio Itamar','SITIO ITAMAR',1,-18.8531,-44.50682),
  ('loja1','Curvelo','Poco Azul','POCO AZUL',1,-18.73752,-44.40364),
  ('loja1','Curvelo','Beira do Rio Canoas','BEIRA DO RIO CANOAS',1,-18.89659,-44.33254),
  ('loja1','Curvelo','Campo Alegre','CAMPO ALEGRE',1,-18.76709,-44.45352),
  ('loja1','Curvelo','Gomes','GOMES',1,-18.93984,-44.6481),
  ('loja1','Curvelo','Comunidade Filhos de Joao Batista','COMUNIDADE FILHOS DE JOAO BATISTA',1,-18.89274,-44.50808),
  ('loja1','Curvelo','Motel','MOTEL',1,-18.81867,-44.4795),
  ('loja1','Curvelo','Fazenda Santa Rita','FAZENDA SANTA RITA',1,-18.68614,-44.37464),
  ('loja1','Curvelo','Sitio Sao Luiz','SITIO SAO LUIZ',1,-18.78573,-44.39526),
  ('loja2','Inimutaba','Jardim São Geraldo','JARDIM SAO GERALDO',990,-18.73512,-44.35723),
  ('loja2','Inimutaba','Centro','CENTRO',707,-18.72977,-44.36105),
  ('loja2','Inimutaba','Sao Judas Tadeu','SAO JUDAS TADEU',583,-18.73975,-44.36801),
  ('loja2','Inimutaba','Nossa Senhora das Gracas','NOSSA SENHORA DAS GRACAS',415,-18.71784,-44.36079),
  ('loja2','Inimutaba','Açude','ACUDE',257,-18.72688,-44.20075),
  ('loja2','Inimutaba','Gentil de Matos','GENTIL DE MATOS',240,-18.61678,-44.29037),
  ('loja2','Inimutaba','Mascarenhas','MASCARENHAS',192,-18.94329,-44.39762),
  ('loja2','Inimutaba','Portal do Cerrado','PORTAL DO CERRADO',157,-18.73057,-44.36448),
  ('loja2','Inimutaba','Corrego do Retiro','CORREGO DO RETIRO',148,-18.64333,-44.33791),
  ('loja2','Inimutaba','Barra do Santo Antonio','BARRA DO SANTO ANTONIO',126,-18.70571,-44.23278),
  ('loja2','Inimutaba','Landinho','LANDINHO',122,-18.66663,-44.20216),
  ('loja2','Inimutaba','Conjunto Habitacional Santo Antonio','CONJUNTO HABITACIONAL SANTO ANTONIO',110,-18.73397,-44.37051),
  ('loja2','Inimutaba','Aracas','ARACAS',93,-18.62861,-44.20211),
  ('loja2','Inimutaba','Ipiranga','IPIRANGA',90,-18.71653,-44.29706),
  ('loja2','Inimutaba','Jabuticabas','JABUTICABAS',81,-18.78447,-44.3751),
  ('loja2','Inimutaba','Saco da Manga','SACO DA MANGA',69,-18.59737,-44.20094),
  ('loja2','Inimutaba','Corrego da Fazenda','CORREGO DA FAZENDA',64,-18.65492,-44.2736),
  ('loja2','Inimutaba','Arino Dias de Carvalho','ARINO DIAS DE CARVALHO',48,-18.7091,-44.36066),
  ('loja2','Inimutaba','Fundo do Saco','FUNDO DO SACO',20,-18.64859,-44.18779),
  ('loja2','Inimutaba','Pedra Branca','PEDRA BRANCA',19,-18.69534,-44.34099),
  ('loja2','Inimutaba','Porteiras','PORTEIRAS',19,-18.74919,-44.17547),
  ('loja2','Inimutaba','Condominio Jabuticabas','CONDOMINIO JABUTICABAS',18,-18.76192,-44.3892),
  ('loja2','Inimutaba','Landim','LANDIM',14,-18.6441,-44.21306),
  ('loja2','Inimutaba','Corrego Brejinho','CORREGO BREJINHO',14,-18.83717,-44.29698),
  ('loja2','Inimutaba','Barra do Picao','BARRA DO PICAO',13,-18.59614,-44.22589),
  ('loja2','Inimutaba','Inimutaba','INIMUTABA',13,-18.72774,-44.33121),
  ('loja2','Inimutaba','Brejo Grande','BREJO GRANDE',9,-18.73519,-44.24214),
  ('loja2','Inimutaba','Novo Loteamento','NOVO LOTEAMENTO',8,-18.70595,-44.36113),
  ('loja2','Inimutaba','Cupim','CUPIM',8,-18.70763,-44.24909),
  ('loja2','Inimutaba','Furquilha','FURQUILHA',8,-18.7523,-44.22688),
  ('loja2','Inimutaba','Barra do Maquine','BARRA DO MAQUINE',7,-18.76361,-44.16215),
  ('loja2','Inimutaba','Amendoim','AMENDOIM',6,-18.71855,-44.34089),
  ('loja2','Inimutaba','Morro Preto','MORRO PRETO',6,-18.83007,-44.31196),
  ('loja2','Inimutaba','Vargem Grande','VARGEM GRANDE',6,-18.61167,-44.23825),
  ('loja2','Inimutaba','Jabuticaba','JABUTICABA',5,-18.76742,-44.37554),
  ('loja2','Inimutaba','Corrego do Amendoim','CORREGO DO AMENDOIM',5,-18.71826,-44.34739),
  ('loja2','Inimutaba','Vale das Aroeiras','VALE DAS AROEIRAS',4,-18.74642,-44.38682),
  ('loja2','Inimutaba','Palhares de Cima','PALHARES DE CIMA',3,-18.75808,-44.37825),
  ('loja2','Inimutaba','Mato Grosso','MATO GROSSO',3,-18.75025,-44.34549),
  ('loja2','Inimutaba','Rodovia','RODOVIA',2,-18.66985,-44.19881),
  ('loja2','Inimutaba','Taquara','TAQUARA',1,-18.77842,-44.36945),
  ('loja2','Inimutaba','Maquine','MAQUINE',1,-18.9001,-44.36661),
  ('loja2','Inimutaba','Sitio Santo Antonio','SITIO SANTO ANTONIO',1,-18.91403,-44.37055),
  ('loja2','Inimutaba','Ribeirao Santo Antonio','RIBEIRAO SANTO ANTONIO',1,-18.71825,-44.3419),
  ('loja2','Inimutaba','Fazenda Forquilha','FAZENDA FORQUILHA',1,-18.62413,-44.20396),
  ('loja2','Inimutaba','Areias','AREIAS',1,-18.77826,-44.3323),
  ('loja2','Inimutaba','Corrego Mato Grosso','CORREGO MATO GROSSO',1,-18.76454,-44.32667)
on conflict (loja, bairro_chave) do update set
  cidade = excluded.cidade, bairro = excluded.bairro, enderecos = excluded.enderecos,
  latitude = excluded.latitude, longitude = excluded.longitude, fonte = excluded.fonte, atualizado_em = now();

commit;
