// 1.2.86: cálculos do mapa de entregas, sem acesso a tela ou banco. 1.2.88: visão Áreas.
// Junta partes do mesmo bairro (I, II...), compara pedidos com o tamanho do
// bairro no IBGE e monta as listas de oportunidades.
(function(){
  const PALAVRAS_MINUSCULAS=['de','da','do','das','dos','e'];
  const SIGLAS=['jk','bh','br'];
  // Grafias encontradas nos cadastros que significam o mesmo bairro.
  const APELIDOS_BAIRRO={'VILA LOURDES':'VILA DE LOURDES','CETNRO':'CENTRO'};
  const NIVEIS={
    forte:{rotulo:'Bem atendido',cor:'#15803d'},
    medio:{rotulo:'Atendimento médio',cor:'#d97706'},
    fraco:{rotulo:'Pouco atendido',cor:'#dc2626'},
    sem_base:{rotulo:'Sem tamanho no IBGE',cor:'#2563eb'},
    sem_pedidos:{rotulo:'Sem pedidos',cor:'#94a3b8'}
  };

  function chaveTextoMapa(valor){
    return String(valor||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase().replace(/\s+/g,' ');
  }
  // Chave do bairro sem o número da parte: "Bandeirante II" e "Bandeirante" ficam juntos.
  function chaveBairroBaseMapa(nome){
    let chave=chaveTextoMapa(nome).replace(/\s+(I{1,3}|IV|V|VI|\d{1,2})$/,'').trim();
    return APELIDOS_BAIRRO[chave]||chave;
  }
  function nomeBairroBaseMapa(nome){
    const semParte=String(nome||'').trim().replace(/\s+(I{1,3}|IV|V|VI|\d{1,2})$/i,'');
    const apelido=APELIDOS_BAIRRO[chaveTextoMapa(semParte)];
    const texto=apelido||semParte;
    return texto.replace(/\s+/g,' ').toLocaleLowerCase('pt-BR').split(' ').filter(Boolean)
      .map((p,i)=>SIGLAS.includes(p)?p.toUpperCase():i&&PALAVRAS_MINUSCULAS.includes(p)?p:p.charAt(0).toLocaleUpperCase('pt-BR')+p.slice(1)).join(' ');
  }
  // Prefere a grafia com acento quando o mesmo bairro aparece de dois jeitos.
  function melhorNomeMapa(atual,novo){
    if(!atual)return novo;if(!novo)return atual;
    return novo.normalize('NFD').length>atual.normalize('NFD').length?novo:atual;
  }

  // Soma as partes de cada bairro do IBGE. Coordenada ponderada pelo número de endereços.
  function agruparBairrosIbgeMapa(linhas){
    const mapa=new Map();
    for(const l of linhas||[]){
      const chave=chaveBairroBaseMapa(l.bairro);if(!chave)continue;
      const n=Math.max(0,Number(l.enderecos)||0);
      const g=mapa.get(chave)||{chave,nome:'',enderecos:0,peso:0,lat:0,lon:0};
      g.nome=melhorNomeMapa(g.nome,nomeBairroBaseMapa(l.bairro));g.enderecos+=n;
      const lat=Number(l.latitude),lon=Number(l.longitude);
      if(l.latitude!=null&&l.longitude!=null&&Number.isFinite(lat)&&Number.isFinite(lon)&&n>0){g.lat+=lat*n;g.lon+=lon*n;g.peso+=n;}
      mapa.set(chave,g);
    }
    for(const g of mapa.values()){
      if(g.peso){g.lat/=g.peso;g.lon/=g.peso;}else{g.lat=null;g.lon=null;}
      delete g.peso;
    }
    return mapa;
  }

  // Classifica pela taxa de pedidos por endereço, comparada com a média da cidade
  // no mesmo período. Assim funciona para qualquer intervalo de datas escolhido.
  function classificarBairrosMapa(grupos,ibge,opcoes={}){
    const minimoEnderecos=opcoes.minimoEnderecos??30;
    const lista=grupos.map(g=>{
      const base=ibge.get(g.chave);
      return {...g,enderecos:base?base.enderecos:null,
        lat:Number.isFinite(g.lat)?g.lat:(base?base.lat:null),lon:Number.isFinite(g.lon)?g.lon:(base?base.lon:null)};
    });
    const comBase=lista.filter(g=>g.enderecos>=minimoEnderecos);
    const totalPedidos=comBase.reduce((s,g)=>s+g.pedidos,0),totalEnderecos=comBase.reduce((s,g)=>s+g.enderecos,0);
    const media=totalEnderecos?totalPedidos/totalEnderecos:0;
    for(const g of lista){
      if(!(g.enderecos>=minimoEnderecos)||!media){g.nivel=g.pedidos?'sem_base':'sem_pedidos';g.porCem=null;continue;}
      const taxa=g.pedidos/g.enderecos,relativo=taxa/media;
      g.porCem=taxa*100;
      g.nivel=!g.pedidos?'sem_pedidos':relativo>=1?'forte':relativo>=.4?'medio':'fraco';
      g.potencial=Math.max(0,Math.round(g.enderecos*media-g.pedidos));
    }
    // Bairros do IBGE sem nenhum pedido no período aparecem como pontos cinza.
    const presentes=new Set(lista.map(g=>g.chave));
    for(const b of ibge.values()){
      if(presentes.has(b.chave)||b.enderecos<minimoEnderecos)continue;
      lista.push({chave:b.chave,bairro:b.nome,pedidos:0,total:0,clientesTotal:0,enderecos:b.enderecos,lat:b.lat,lon:b.lon,
        nivel:'sem_pedidos',porCem:0,potencial:media?Math.round(b.enderecos*media):0});
    }
    return {bairros:lista,mediaPorCem:media*100};
  }

  // Listas do quadro de oportunidades.
  // historico: [{chave, nome, data}] de todas as entregas da loja (não só do período).
  function oportunidadesMapa(classificados,historico,ibge,opcoes={}){
    const minimoGrande=opcoes.minimoGrande??200,minimoNunca=opcoes.minimoNunca??30,diasParado=opcoes.diasParado??60;
    const crescer=classificados.filter(g=>g.nivel==='fraco'&&g.enderecos>=minimoGrande)
      .sort((a,b)=>b.potencial-a.potencial||b.enderecos-a.enderecos);
    const ultimo=new Map();let dataMax='';
    for(const h of historico||[]){
      if(!h.chave||!h.data)continue;const d=String(h.data).slice(0,10);
      if(d>dataMax)dataMax=d;
      const atual=ultimo.get(h.chave);
      if(!atual||d>atual.data)ultimo.set(h.chave,{chave:h.chave,nome:melhorNomeMapa(atual?.nome,h.nome),data:d,pedidos:(atual?.pedidos||0)+1});
      else{atual.pedidos++;atual.nome=melhorNomeMapa(atual.nome,h.nome);}
    }
    let parados=[];
    if(dataMax){
      const limite=new Date(dataMax+'T12:00:00');limite.setDate(limite.getDate()-diasParado);
      const corte=limite.toISOString().slice(0,10);
      parados=[...ultimo.values()].filter(u=>u.data<corte).sort((a,b)=>b.pedidos-a.pedidos||b.data.localeCompare(a.data));
    }
    const nunca=[...ibge.values()].filter(b=>b.enderecos>=minimoNunca&&!ultimo.has(b.chave))
      .sort((a,b)=>b.enderecos-a.enderecos);
    return {crescer,parados,nunca,dataReferencia:dataMax};
  }

  // 1.2.88: liga o contorno de cada bairro (visão Áreas) aos números do mapa.
  // Bairros sem contorno (como Progresso) continuam como bolha.
  function juntarAreasMapa(dadosLoja,pontos){
    const porChave=new Map((pontos||[]).map(p=>[p.chave,p]));
    const areas=[],usados=new Set();
    for(const a of dadosLoja?.bairros||[]){
      const chave=chaveBairroBaseMapa(a.bairro);if(!chave||!a.aneis?.length)continue;
      const ponto=porChave.get(chave)||null;if(ponto)usados.add(chave);
      areas.push({chave,bairro:ponto?.bairro||nomeBairroBaseMapa(a.bairro),nivel:ponto?.nivel||'sem_pedidos',
        pedidos:ponto?.pedidos||0,ponto,aneis:a.aneis,rotulo:a.rotulo});
    }
    return {areas,semArea:(pontos||[]).filter(p=>!usados.has(p.chave))};
  }

  const api={NIVEIS_MAPA:NIVEIS,chaveTextoMapa,chaveBairroBaseMapa,nomeBairroBaseMapa,melhorNomeMapa,
    agruparBairrosIbgeMapa,classificarBairrosMapa,oportunidadesMapa,juntarAreasMapa};
  Object.assign(globalThis,api);
})();
