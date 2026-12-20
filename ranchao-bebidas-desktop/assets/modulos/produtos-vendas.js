'use strict';

let peProdutos=[],peSelecionados=new Set(),peImportacao=null,peAcaoConfirmar=null;
let vpClientes=[],vpProdutos=[],vpProdutoAtual=null,vpItensVenda=[],vpItemEditando=-1,vpVendaEditandoId=null;
const peN=v=>{if(typeof v==='number')return Number.isFinite(v)?v:0;let s=String(v??'').trim();if(!s)return 0;s=s.replace(/R\$|\s/g,'');if(s.includes(',')&&s.includes('.'))s=s.replace(/\./g,'').replace(',','.');else if(s.includes(','))s=s.replace(',','.');const n=Number(s);return Number.isFinite(n)?n:0;};
const peNorm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const peNum=(v,d=2)=>Number(v||0).toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d});
const vpNumero=v=>`${lojaAtual==='loja2'?'02':'01'}-${String(v).padStart(6,'0')}`;

async function peBuscarProdutosPaginados({somenteAtivos=false,somentePresentes=false}={}){
  const todos=[];const tamanho=500,loja=lojaAtual;
  for(let inicio=0;;inicio+=tamanho){
    let consulta=sb.from('produtos_estoque').select('*').eq('loja',loja);
    if(somenteAtivos)consulta=consulta.eq('ativo',true);
    if(somentePresentes)consulta=consulta.eq('encontrado_ultima_importacao',true);
    const {data,error}=await consulta.order('descricao').order('id').range(inicio,inicio+tamanho-1);
    if(loja!==lojaAtual)return{data:null,error:new Error("Loja alterada.")};
    if(error)return{data:null,error};
    todos.push(...(data||[]));
    if(!data||data.length<tamanho)break;
  }
  const unicos=new Map();
  todos.forEach(p=>{const chave=`${p.loja||lojaAtual}|${String(p.codigo||'').trim()}`,anterior=unicos.get(chave);if(!anterior||String(p.atualizado_em||p.importado_em||'')>=String(anterior.atualizado_em||anterior.importado_em||''))unicos.set(chave,p);});
  return{data:[...unicos.values()].sort((a,b)=>String(a.descricao||'').localeCompare(String(b.descricao||''),'pt-BR')),error:null};
}

async function abrirProdutosEstoque(){
  const {data,error}=await peBuscarProdutosPaginados();
  if(error){document.getElementById('peBody').innerHTML=`<tr><td colspan="13" style="color:#b4233a">Execute o SQL da versão 1.2.52. ${escapeHtml(error.message)}</td></tr>`;return;}
  peProdutos=data||[];peSelecionados.clear();peRender();
  const {data:imp}=await sb.from('produtos_importacoes').select('*').eq('loja',lojaAtual).order('criado_em',{ascending:false}).limit(1);
  document.getElementById('peUltima').textContent=imp?.[0]?new Date(imp[0].criado_em).toLocaleString('pt-BR'):'—';
}
function peFiltrados(){const q=peNorm(document.getElementById('peBusca').value),f=document.getElementById('peSaldo').value;return peProdutos.filter(p=>(!q||peNorm(p.codigo+' '+p.descricao).includes(q))&&(f==='todos'||(f==='positivo'&&+p.saldo>0)||(f==='zero'&&Math.abs(+p.saldo)<.005)||(f==='negativo'&&+p.saldo<0)||(f==='ausente'&&!p.encontrado_ultima_importacao)));}
function peRender(){
  const lista=peFiltrados(),body=document.getElementById('peBody');
  body.innerHTML=lista.map(p=>`<tr style="${p.encontrado_ultima_importacao?'':'opacity:.58'};border-bottom:0"><td><input type="checkbox" ${peSelecionados.has(p.id)?'checked':''} onchange="peMarcar('${p.id}',this.checked)"></td><td style="overflow-wrap:anywhere">${escapeHtml(p.codigo)}</td><td title="${escapeHtml(p.descricao)}" style="white-space:normal;overflow-wrap:anywhere;line-height:1.35;font-weight:600">${escapeHtml(p.descricao)}${p.encontrado_ultima_importacao?'':' <small>(ausente)</small>'}</td><td>${escapeHtml(p.unidade_comercial)}</td><td style="text-align:right;color:${+p.saldo<0?'#b4233a':'inherit'}">${peNum(p.saldo,3)}</td><td style="text-align:right">${peNum(p.fator_embalagem,3)}</td><td style="text-align:right">${peNum(p.embalagens,3)}</td><td style="text-align:right">${brl(p.custo_unitario)}</td><td style="text-align:right;font-weight:700">${brl(p.custo_total)}</td></tr><tr style="${p.encontrado_ultima_importacao?'':'opacity:.58'}"><td></td><td colspan="8" style="padding:9px 12px 13px;background:#f7f9fc"><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:9px"><div style="border:1px solid var(--paper3);border-radius:8px;padding:8px 10px;background:#fff"><div style="font-size:10px;font-weight:700;text-transform:uppercase;color:var(--muted);margin-bottom:5px">Preço padrão</div><input aria-label="Preço padrão temporário" type="text" inputmode="decimal" value="${brl(p.preco_padrao||0)}" style="display:block;width:100%;box-sizing:border-box;text-align:right;padding:7px 9px;border:1px solid var(--paper3);border-radius:6px;background:#fff;color:var(--ink);font-weight:700" onfocus="this.select()" onchange="peSalvarPrecoPadrao('${p.id}',this)"><small style="display:block;color:var(--muted);margin-top:4px">até a próxima importação</small></div><div style="border:1px solid var(--paper3);border-radius:8px;padding:8px 10px;background:#fff"><div style="font-size:10px;font-weight:700;text-transform:uppercase;color:var(--muted);margin-bottom:8px">Atacado</div><div style="text-align:right;font-weight:700">${p.preco_atacado==null?'—':brl(p.preco_atacado)}</div></div><div style="border:1px solid var(--paper3);border-radius:8px;padding:8px 10px;background:#fff"><div style="font-size:10px;font-weight:700;text-transform:uppercase;color:var(--muted);margin-bottom:8px">Revenda</div><div style="text-align:right;font-weight:700">${p.preco_revenda==null?'—':brl(p.preco_revenda)}</div></div><div style="border:1px solid var(--paper3);border-radius:8px;padding:8px 10px;background:#fff"><div style="font-size:10px;font-weight:700;text-transform:uppercase;color:var(--muted);margin-bottom:8px">Especial</div><div style="text-align:right;font-weight:700">${p.preco_especial==null?'—':brl(p.preco_especial)}</div></div></div></td></tr>`).join('');
  document.getElementById('peEmpty').style.display=lista.length?'none':'block';document.getElementById('peQtd').textContent=peProdutos.length.toLocaleString('pt-BR');document.getElementById('peCustoTotal').textContent=brl(peProdutos.reduce((s,p)=>s+Number(p.custo_total||0),0));document.getElementById('peVendaTotal').textContent=brl(peProdutos.reduce((s,p)=>s+Number(p.saldo||0)*Number(p.preco_padrao||0),0));
}
function peMarcar(id,on){on?peSelecionados.add(id):peSelecionados.delete(id);}
function peSelecionarTodos(on){peFiltrados().forEach(p=>on?peSelecionados.add(p.id):peSelecionados.delete(p.id));peRender();}
async function peSalvarPrecoPadrao(id,input){const p=peProdutos.find(x=>String(x.id)===String(id));if(!p)return;const anterior=Number(p.preco_padrao||0),valor=peN(input.value);if(valor<0){input.value=brl(anterior);return;}input.disabled=true;const {error}=await sb.from('produtos_estoque').update({preco_padrao:valor,atualizado_em:new Date().toISOString()}).eq('id',id).eq('loja',lojaAtual);input.disabled=false;if(error){input.value=brl(anterior);alert('Não foi possível alterar o preço padrão.');return;}p.preco_padrao=valor;input.value=brl(valor);peRender();}
function peAbrirModal(titulo,html,acao,botao='Confirmar'){document.getElementById('peConfirmTitulo').textContent=titulo;document.getElementById('peConfirmTexto').innerHTML=html;document.getElementById('peConfirmBtn').textContent=botao;peAcaoConfirmar=acao;document.getElementById('peConfirmModal').classList.add('open');}
function peFecharConfirmacao(){document.getElementById('peConfirmModal').classList.remove('open');peAcaoConfirmar=null;}
async function peConfirmarAcao(){const fn=peAcaoConfirmar;peFecharConfirmacao();if(fn)await fn();}

async function peSelecionarArquivo(files){
  const arq=files?.[0];if(!arq)return;document.getElementById('peArquivo').value='';
  try{const wb=XLSX.read(await arq.arrayBuffer(),{type:'array'}),matriz=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:''});if(!matriz.length)throw new Error('A planilha está vazia.');
    const aliases={codigo:['codigo','cod','codproduto','codigoproduto'],descricao:['descricao','produto','descricaoproduto'],unidade:['unidadecomercial','uc','unidade'],saldo:['saldo','estoque','estoqueatual'],fator:['fe','fatorembalagem'],embalagens:['embalagens','embalagem'],custo:['custounitario','custo','precocusto','valorcusto'],preco:['valorvenda','valorvendaunitario','precovenda','precovendaunitario','precopadrao','vendaunitaria']};
    const indiceCabecalho=matriz.findIndex(linha=>{const h=linha.map(peNorm);return aliases.codigo.some(x=>h.includes(x))&&aliases.descricao.some(x=>h.includes(x));});if(indiceCabecalho<0)throw new Error('Não encontrei as colunas de código e produto.');const cabecalho=matriz[indiceCabecalho].map(peNorm),indice=chaves=>{for(const chave of chaves){const i=cabecalho.indexOf(chave);if(i>=0)return i;}return-1;},idx={};Object.keys(aliases).forEach(k=>idx[k]=indice(aliases[k]));const ler=(linha,k)=>idx[k]>=0?linha[idx[k]]:'';
    const dados=matriz.slice(indiceCabecalho+1).map((linha,i)=>{const codigo=String(ler(linha,'codigo')??'').trim(),descricao=String(ler(linha,'descricao')??'').trim();if(!codigo||!descricao)return null;let saldo=peN(ler(linha,'saldo'));if(Math.abs(saldo)<.005)saldo=0;const custo=peN(ler(linha,'custo')),precoBruto=ler(linha,'preco'),precoInformado=precoBruto!==''&&precoBruto!=null,preco=peN(precoBruto),fe=peN(ler(linha,'fator'))||1;return{loja:lojaAtual,codigo,descricao,unidade_comercial:String(ler(linha,'unidade')||'UN').trim().toUpperCase(),saldo,fator_embalagem:fe,embalagens:peN(ler(linha,'embalagens')),custo_unitario:custo,custo_total:saldo*custo,preco_padrao:preco,encontrado_ultima_importacao:true,ativo:true,importado_em:new Date().toISOString(),atualizado_em:new Date().toISOString(),_linha:indiceCabecalho+i+2,_precoInformado:precoInformado,_alerta:precoInformado&&preco>0&&preco<custo};}).filter(Boolean);if(!dados.length)throw new Error('Nenhum produto válido foi encontrado na planilha.');
    const duplicados=dados.filter((p,i,a)=>a.findIndex(x=>x.codigo===p.codigo)!==i);if(duplicados.length)throw new Error(`Há ${duplicados.length} código(s) duplicado(s) na planilha.`);
    const atuais=new Map(peProdutos.map(p=>[String(p.codigo),p])),idsAtuais=peProdutos.map(p=>String(p.id??'')).filter(Boolean),idsNumericos=idsAtuais.length>0&&idsAtuais.every(id=>/^\d+$/.test(id));let proximoIdNumerico=idsNumericos?idsAtuais.reduce((maior,id)=>BigInt(id)>maior?BigInt(id):maior,0n)+1n:null;
    dados.forEach(p=>{const a=atuais.get(p.codigo);if(a){p.id=a.id;if(!p._precoInformado)p.preco_padrao=Number(a.preco_padrao||0);}else if(idsNumericos){p.id=String(proximoIdNumerico++);}else{p.id=(globalThis.crypto&&typeof globalThis.crypto.randomUUID==='function')?globalThis.crypto.randomUUID():('pe-'+Date.now()+'-'+Math.random().toString(36).slice(2));}});
    peImportacao={arq,dados,novos:dados.filter(p=>!atuais.has(p.codigo)).length,atualizados:dados.filter(p=>atuais.has(p.codigo)).length,ausentes:peProdutos.filter(p=>!dados.some(x=>x.codigo===String(p.codigo))).length,alertas:dados.filter(p=>p._alerta).length,semPreco:dados.filter(p=>!p._precoInformado).length};
    peAbrirModal('Conferir importação',`<p><strong>${dados.length.toLocaleString('pt-BR')}</strong> produtos encontrados.</p><p>${peImportacao.novos} novos · ${peImportacao.atualizados} atualizados · ${peImportacao.ausentes} ausentes · ${peImportacao.alertas} preço(s) abaixo do custo.</p><p>${peImportacao.semPreco} linha(s) sem preço de venda. Nelas, o preço padrão já cadastrado será preservado; produtos novos ficarão em R$ 0,00 até você aplicar uma margem ou editar o preço.</p><p>Depois da importação, as tabelas com markup (por padrão Especial 8%, Atacado 25% e Revenda 14%) serão recalculadas a partir do novo custo, com duas casas decimais. O preço padrão importado, as tabelas manuais e as tabelas dos clientes serão preservados.</p>`,peExecutarImportacao,'Importar agora');
  }catch(e){peAbrirModal('Não foi possível ler a planilha',`<p>${escapeHtml(e.message)}</p>`,null,'Fechar');}
}
async function peExecutarImportacao(){
  const imp=peImportacao;if(!imp)return;peMostrarCarregamento('Preparando importação…',0);
  try{
    let r=await sb.from('produtos_estoque').update({encontrado_ultima_importacao:false}).eq('loja',lojaAtual);if(r.error)throw r.error;
    // Não sobrescrever preços editados em outra janela durante a importação.
    // O PostgREST considera a união das chaves de cada lote no upsert.
    let feitos=0;
    for(const informado of [true,false]){
      const linhas=imp.dados.filter(p=>p._precoInformado===informado);
      for(let i=0;i<linhas.length;i+=250){
        const lote=linhas.slice(i,i+250).map(({_linha,_alerta,_precoInformado,...p})=>{
          if(!informado)delete p.preco_padrao;
          return p;
        });
        r=await sb.from('produtos_estoque').upsert(lote,{onConflict:'loja,codigo'});
        if(r.error)throw r.error;
        feitos+=lote.length;
        peMostrarCarregamento(`Importando ${feitos.toLocaleString('pt-BR')} de ${imp.dados.length.toLocaleString('pt-BR')} produtos…`,Math.round(feitos/imp.dados.length*90));
      }
    }
    // 1.2.85: recalcula as tabelas com markup a partir do custo importado.
    peMostrarCarregamento('Recalculando as tabelas pelo markup…',92);const loja=lojaAtual;let recalculados=0,falhaMarkup='';try{recalculados=await gcRecalcularPrecos(loja);}catch(e){falhaMarkup=e.message||String(e);}
    peMostrarCarregamento('Finalizando e atualizando o catálogo…',95);const h=await sb.from('produtos_importacoes').insert({loja:lojaAtual,arquivo_nome:imp.arq.name,total_linhas:imp.dados.length,novos:imp.novos,atualizados:imp.atualizados,ausentes:imp.ausentes,alertas:imp.alertas});if(h.error)throw h.error;peImportacao=null;await abrirProdutosEstoque();if(falhaMarkup){peFecharCarregamento();peAbrirModal('Importação concluída sem recálculo',`<p>Os produtos foram importados, mas o recálculo pelo markup falhou: ${escapeHtml(falhaMarkup)}</p><p>Abra Tabelas de preços e use Recalcular pelo markup.</p>`,null,'Fechar');return;}peMostrarCarregamento(`Importação concluída. ${recalculados.toLocaleString('pt-BR')} preço(s) recalculado(s) pelo markup.`,100);setTimeout(peFecharCarregamento,1200);
  }catch(e){peFecharCarregamento();peAbrirModal('Falha na importação',`<p>${escapeHtml(e.message||String(e))}</p>`,null,'Fechar');}
}
function peMostrarCarregamento(texto,percentual){const modal=document.getElementById('peCarregamentoModal'),txt=document.getElementById('peCarregamentoTexto'),barra=document.getElementById('peCarregamentoBarra');if(txt)txt.textContent=texto;if(barra)barra.style.width=Math.max(0,Math.min(100,Number(percentual)||0))+'%';if(modal)modal.classList.add('open');}
function peFecharCarregamento(){document.getElementById('peCarregamentoModal')?.classList.remove('open');}
function peAbrirMargem(){const tabela=document.getElementById('peTabela').value,margem=peN(document.getElementById('peMargem').value),escopo=document.getElementById('peEscopo').value;let lista=escopo==='todos'?peProdutos:escopo==='filtrados'?peFiltrados():peProdutos.filter(p=>peSelecionados.has(p.id));if(!lista.length){alert('Nenhum produto no escopo escolhido.');return;}peAbrirModal('Aplicar margem',`<p>Aplicar <strong>${peNum(margem)}%</strong> sobre o custo em <strong>${lista.length}</strong> produto(s), na tabela <strong>${gcHtml(vpTabelaLabel(tabela))}</strong>?</p><p>Exemplo: custo R$ 100,00 → preço ${brl(100*(1+margem/100))}.</p>`,()=>peAplicarMargem(lista,tabela,margem),'Aplicar');}
async function peAplicarMargem(lista,tabela,margem){const campo='preco_'+tabela,agora=new Date().toISOString();for(let i=0;i<lista.length;i+=250){const lote=lista.slice(i,i+250).map(p=>({...p,[campo]:Math.round((Number(p.custo_unitario||0)*(1+margem/100)+Number.EPSILON)*100)/100,atualizado_em:agora}));const {error}=await sb.from('produtos_estoque').upsert(lote,{onConflict:'loja,codigo'});if(error){alert(error.message);return;}}await abrirProdutosEstoque();}

function peAbrirExportacao(){
  const letras=document.getElementById('peExportLetras');
  if(!letras.children.length)letras.innerHTML='ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(l=>`<label style="display:flex;align-items:center;justify-content:center;gap:5px;border:1px solid var(--paper3);border-radius:7px;padding:7px 5px;background:#fff;cursor:pointer;"><input type="checkbox" value="${l}" onchange="peAtualizarResumoExportacao()">${l}</label>`).join('');
  document.getElementById('peExportTabela').value='atacado';document.getElementById('peExportEstoque').value='todos';document.getElementById('peExportEscopo').value='todos';document.querySelectorAll('#peExportLetras input').forEach(x=>x.checked=false);document.getElementById('peExportErro').style.display='none';peAlternarEscopoExportacao();document.getElementById('peExportModal').style.display='flex';
}
function peFecharExportacao(){document.getElementById('peExportModal').style.display='none';}
function peAlternarEscopoExportacao(){document.getElementById('peExportLetrasWrap').style.display=document.getElementById('peExportEscopo').value==='letras'?'block':'none';peAtualizarResumoExportacao();}
function peLetrasExportacao(){return new Set([...document.querySelectorAll('#peExportLetras input:checked')].map(x=>x.value));}
function peProdutosExportacao(){
  let ativos=peProdutos.filter(p=>p.ativo!==false&&p.encontrado_ultima_importacao!==false);const escopo=document.getElementById('peExportEscopo').value,estoque=document.getElementById('peExportEstoque')?.value||'todos';
  if(estoque==='com_estoque')ativos=ativos.filter(p=>Number(p.saldo||0)>=1);
  if(escopo==='todos')return ativos.sort((a,b)=>String(a.descricao).localeCompare(String(b.descricao),'pt-BR'));
  const letras=peLetrasExportacao();return ativos.filter(p=>letras.has((peNorm(p.descricao).charAt(0)||'').toUpperCase())).sort((a,b)=>String(a.descricao).localeCompare(String(b.descricao),'pt-BR'));
}
function peAtualizarResumoExportacao(){const el=document.getElementById('peExportResumo');if(!el)return;const escopo=document.getElementById('peExportEscopo').value,letras=peLetrasExportacao(),lista=peProdutosExportacao();el.textContent=escopo==='letras'&&!letras.size?'Selecione ao menos uma letra.':lista.length.toLocaleString('pt-BR')+' produto(s) serão exportados.';}
function peDadosExportacao(){
  const tabela=document.getElementById('peExportTabela').value,lista=peProdutosExportacao(),erro=document.getElementById('peExportErro');erro.style.display='none';
  if(document.getElementById('peExportEscopo').value==='letras'&&!peLetrasExportacao().size){erro.textContent='Selecione ao menos uma letra.';erro.style.display='block';return null;}
  if(!lista.length){erro.textContent='Nenhum produto ativo foi encontrado para esta seleção.';erro.style.display='block';return null;}
  const campo='preco_'+tabela,rotulo=vpTabelaLabel(tabela),dados=lista.map(p=>{const padrao=Number(p.preco_padrao||0),valorTabela=p[campo]==null||p[campo]===''?padrao:Number(p[campo]),diferenca=padrao-valorTabela,economia=padrao>0?(diferenca/padrao)*100:0;return{codigo:String(p.codigo||''),descricao:String(p.descricao||''),unidade:String(p.unidade_comercial||''),fator:Number(p.fator_embalagem||1),padrao,valorTabela,diferenca,economia};});return{tabela,rotulo,dados};
}
function peNomeArquivoExportacao(ext,tabela){const escopo=document.getElementById('peExportEscopo').value,letras=escopo==='todos'?'todos':([...peLetrasExportacao()].sort().join('-')||'letras'),estoque=document.getElementById('peExportEstoque')?.value==='com_estoque'?'-estoque-positivo':'';return `produtos-${lojaAtual}-${tabela}-${letras}${estoque}.${ext}`;}
function peExportarExcel(){
  const pacote=peDadosExportacao();if(!pacote)return;const linhas=[['RANCHÃO BEBIDAS — PRODUTOS E PREÇOS'],['Loja',NOMES_LOJA[lojaAtual]||lojaAtual],['Tabela',pacote.rotulo],['Produtos',pacote.dados.length],[],['Código','Descrição','Unidade','Fator embalagem','Preço padrão','Preço '+pacote.rotulo,'Diferença','Economia (%)'],...pacote.dados.map(x=>[x.codigo,x.descricao,x.unidade,x.fator,x.padrao,x.valorTabela,x.diferenca,x.economia/100])],ws=XLSX.utils.aoa_to_sheet(linhas);ws['!cols']=[{wch:14},{wch:48},{wch:12},{wch:17},{wch:17},{wch:18},{wch:16},{wch:15}];for(let r=7;r<7+pacote.dados.length;r++){['E','F','G'].forEach(c=>{if(ws[c+r])ws[c+r].z='R$ #,##0.00';});if(ws['H'+r])ws['H'+r].z='0.00%';}const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Produtos');XLSX.writeFile(wb,peNomeArquivoExportacao('xlsx',pacote.tabela));
}
function peExportarPdf(){
  const pacote=peDadosExportacao();if(!pacote)return;const doc=new window.jspdf.jsPDF({orientation:'landscape',unit:'mm',format:'a4'});doc.setFillColor(30,53,91);doc.rect(0,0,297,28,'F');doc.setTextColor(255);doc.setFont('helvetica','bold');doc.setFontSize(17);doc.text('Ranchão Bebidas — Produtos e preços',14,12);doc.setFont('helvetica','normal');doc.setFontSize(9);doc.text((NOMES_LOJA[lojaAtual]||lojaAtual)+'  •  Tabela '+pacote.rotulo+'  •  '+pacote.dados.length+' produtos',14,20);doc.setTextColor(30);doc.autoTable({startY:34,margin:{left:12,right:12,bottom:12},head:[['Código','Produto','Un.','Padrão',pacote.rotulo,'Diferença','Economia']],body:pacote.dados.map(x=>[x.codigo,x.descricao,x.unidade,brl(x.padrao),brl(x.valorTabela),brl(x.diferenca),x.economia.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})+'%']),styles:{fontSize:7.5,cellPadding:{top:2.6,right:2.2,bottom:2.6,left:2.2},overflow:'linebreak',valign:'middle',lineColor:[222,228,238],lineWidth:.15},headStyles:{fillColor:[30,53,91],textColor:[255,255,255],fontStyle:'bold',halign:'center',valign:'middle',cellPadding:{top:3,right:2,bottom:3,left:2}},alternateRowStyles:{fillColor:[246,248,252]},columnStyles:{0:{cellWidth:25,halign:'center'},1:{cellWidth:103,halign:'left'},2:{cellWidth:17,halign:'center'},3:{cellWidth:31,halign:'center'},4:{cellWidth:31,halign:'center'},5:{cellWidth:31,halign:'center'},6:{cellWidth:28,halign:'center'}}});doc.save(peNomeArquivoExportacao('pdf',pacote.tabela));
}
