'use strict';

// A página limita apenas a renderização. Os cartões e os relatórios consideram
// todo o resultado dos filtros, inclusive as páginas que não estão na tela.
const GV_POR_PAGINA = 50;
const GV_STATUS = ['cotacao','pendente','finalizada','cancelada','concluida'];
const GV_VENCIMENTOS = {vencido:'Vencidos', a_vencer:'A vencer (inclui hoje)', sem_data:'Sem vencimento'};
let gvConsulta = 0;

function gvBotao(acao, texto, classe='', dados=''){
  return `<button type="button" class="filter-btn ${classe}" data-gv="${acao}" ${dados}>${texto}</button>`;
}

function gvMontarLista(){
  return `<div class="rec-toolbar">
    <h2>Gerenciar Vendas</h2>
    <div class="gc-actions">
      ${gvBotao('atualizar','Atualizar')}
      ${gvBotao('pdf','Relatório PDF')}
      ${gvBotao('xlsx','Relatório Excel')}
    </div>
  </div>
  <form class="panel gv-filtros" id="gvFiltros" role="search" aria-label="Filtrar vendas" autocomplete="off">
    <div class="fld"><label for="gvCliente">Cliente</label><input id="gvCliente" type="search" placeholder="Nome ou CPF/CNPJ" title="Nome, documento ou telefone"></div>
    <div class="fld"><label for="gvNumero">Nº da venda</label><input id="gvNumero" type="search" placeholder="Ex. 01-000001"></div>
    <div class="fld"><label for="gvInicio">Venda de</label><input id="gvInicio" type="date"></div>
    <div class="fld"><label for="gvFim">Até</label><input id="gvFim" type="date"></div>
    <div class="fld"><label for="gvTabela">Tabela de preços</label><select id="gvTabela"><option value="">Todas</option>${gcOpcoesTabelas('')}</select></div>
    <div class="fld"><label for="gvStatus">Status</label><select id="gvStatus"><option value="">Todos</option>${GV_STATUS.map(s=>`<option value="${s}">${gcHtml(vpStatusLabel(s))}</option>`).join('')}</select></div>
    <div class="fld"><label for="gvVencimento">Pagamentos</label><select id="gvVencimento"><option value="">Todos</option>${Object.entries(GV_VENCIMENTOS).map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select></div>
    ${gvBotao('limpar','Limpar filtros')}
  </form>
  <div id="gvResumo"></div>
  <div class="panel">
    <div class="panel-head"><h2 id="gvContagem" aria-live="polite"></h2><div class="gc-actions" id="gvPaginas"></div></div>
    <div class="tablewrap"><table class="ledger gv-tabela gv-vendas">
      <thead><tr><th>Nº / Data</th><th>Cliente / Tabela</th><th>Status</th><th class="gc-money">Total</th>
      <th class="gc-money">Recebido</th><th class="gc-money">A receber</th><th>Vencimento</th><th>Ações</th></tr></thead>
      <tbody id="gvLista"></tbody>
    </table></div>
  </div>`;
}

function gvFiltrar(vendas, clientes, filtros){
  const {inicio, fim, tabela, status, vencimento} = filtros;
  const cliente = peNorm(filtros.cliente), numero = filtros.numero.trim();
  return vendas.filter(v=>{
    if(inicio && v.data_venda < inicio || fim && v.data_venda > fim) return false;
    if(tabela && tabela !== v.tabela_preco || status && status !== v.status) return false;
    if(numero && numero !== vpNumero(v.numero) && numero.replace(/^0+(?=\d)/,'') !== String(v.numero)) return false;
    if(vencimento && gcResumo(v).vencimento !== vencimento) return false;
    if(!cliente) return true;
    const c = clientes.get(v.cliente_id);
    return [v.cliente_nome || 'Consumidor não identificado', c && gcNome(c), c?.nome_fantasia, c?.documento, c?.telefone]
      .some(campo=>peNorm(campo).includes(cliente));
  });
}

function gvCartoes(vendas){
  const resumo = gcTotais(vendas);
  const totais = new Map(GV_STATUS.map(s=>[s, {numero:0, valor:0}]));
  for(const v of vendas){
    const grupo = totais.get(v.status);
    if(grupo){
      grupo.numero++;
      grupo.valor += gcCentavos(v.total);
    }
  }
  function cartao(status,titulo){
    const {numero,valor} = totais.get(status);
    const pendente = status === 'pendente';
    return `<div class="gc-card gv-${status}"><small>${titulo}</small>
      <strong>${brl(pendente ? resumo.saldo : valor/100)}</strong>
      <span>${numero} ${numero===1?'registro':'registros'}${pendente?' · Total de '+brl(valor/100).replace(' ','&nbsp;'):''}</span>
    </div>`;
  }
  return `<div class="gc-cards">
    ${cartao('cotacao','Cotações abertas')}
    ${cartao('pendente','Pagamentos pendentes')}
    ${cartao('finalizada','Vendas finalizadas')}
    ${cartao('cancelada','Canceladas')}
    </div>
    <div class="gv-totais">
      <span>Vendas confirmadas (${resumo.quantidade}) <b>${brl(resumo.total)}</b></span>
      <span>Recebido <b>${brl(resumo.recebido)}</b></span>
      <span>A receber <b>${brl(resumo.saldo)}</b></span>
    </div>
    ${resumo.legadas?`<p class="gc-muted">Concluídas no sistema anterior (${resumo.legadas}) · ${brl(totais.get('concluida').valor/100)}. Pagamento a conferir. Fora dos totais até a confirmação.</p>`:''}`;
}

function gvBadge(v){
  return `<span class="gc-badge ${gcHtml(v.status)}">${gcHtml(vpStatusLabel(v.status))}</span>`;
}

function gvPrazo(v, resumo){
  if(!v.vencimento) return '—';
  const data = fmtData(v.vencimento);
  return resumo.vencimento==='vencido' ? `<span class="gc-neg">${data}<small>Vencido</small></span>` : data;
}

function gvLinha(v){
  const r = gcResumo(v);
  return `<tr data-id="${gcHtml(v.id)}">
    <td><strong>${vpNumero(v.numero)}</strong><small>${fmtData(v.data_venda)}</small></td>
    <td class="gv-texto">${gcHtml(v.cliente_nome||'Consumidor não identificado')}<small>${gcHtml(vpTabelaLabel(v.tabela_preco))}</small></td>
    <td>${gvBadge(v)}${r.legado?'<small>A conferir</small>':''}</td>
    <td class="gc-money" data-label="Total">${brl(v.total)}</td>
    <td class="gc-money" data-label="Recebido">${r.comercial?brl(r.recebido):'—'}</td>
    <td class="gc-money" data-label="A receber">${r.comercial?brl(r.saldo):'—'}</td>
    <td data-label="Vencimento">${gvPrazo(v,r)}</td>
    <td><div class="gc-actions">
      ${gvBotao('abrir','Abrir','','aria-label="Abrir '+vpNumero(v.numero)+'"')}
      ${v.status==='pendente'?gvBotao('receber','Receber','gc-primary'):''}
      ${v.status==='cotacao'?gvBotao('pendente','Converter','gc-primary'):''}
      ${gvBotao('nota-pdf','Salvar PDF')}
      ${gvBotao('nota-imprimir','Imprimir')}
    </div></td>
  </tr>`;
}

async function abrirGerenciarVendas(){
  const tela = gcEl('viewGerenciarVendas'), loja = lojaAtual, consulta = ++gvConsulta, sessao = gcSessao;
  const atual = ()=>consulta===gvConsulta && lojaAtual===loja && sessao===gcSessao;
  const campos = ['Cliente','Numero','Inicio','Fim','Tabela','Status','Vencimento'];
  const manter = tela.dataset.loja===loja && gcEl('gvFiltros');
  const anteriores = manter ? campos.map(k=>gcEl('gv'+k).value) : [];
  let pagina = manter ? Number(tela.dataset.pagina)||0 : 0;
  tela.dataset.loja = loja;
  tela.innerHTML = '<p class="gc-empty">Carregando vendas…</p>';
  try{
    const [vendas, cadastros] = await Promise.all([
      gcVendas(), gcListar('clientes_vendas','id,nome,nome_fantasia,documento,telefone'), gcCarregarTabelas()
    ]);
    if(!atual()) return;
    const clientes = new Map(cadastros.map(c=>[c.id,c]));
    tela.innerHTML = gvMontarLista();
    campos.forEach((k,i)=>gcEl('gv'+k).value=anteriores[i]||'');
    let filtradas, descricao;
    function render(){
      const filtros = {}, termos = [];
      campos.forEach(k=>{
        const el = gcEl('gv'+k), valor = el.value.trim();
        filtros[k.toLowerCase()] = valor;
        if(valor) termos.push(el.labels[0].textContent+' '+(el.selectedOptions?.[0]?.textContent || (el.type==='date'?fmtData(valor):valor)));
      });
      descricao = termos.join(' · ') || 'Todos os registros';
      const invalido = filtros.inicio && filtros.fim && filtros.inicio>filtros.fim;
      filtradas = invalido ? [] : gvFiltrar(vendas,clientes,filtros);
      const total = filtradas.length, paginas = Math.ceil(total/GV_POR_PAGINA);
      pagina = Math.max(0,Math.min(pagina,paginas-1));
      tela.dataset.pagina = pagina;
      const inicio = pagina*GV_POR_PAGINA;
      gcEl('gvContagem').textContent = total+' '+(total===1?'registro':'registros');
      gcEl('gvPaginas').innerHTML = paginas>1 ? `
        ${gvBotao('anterior','Anterior','',pagina?'':'disabled')}
        <span class="gc-muted">${pagina+1} de ${paginas}</span>
        ${gvBotao('proxima','Próxima','',pagina+1<paginas?'':'disabled')}` : '';
      gcEl('gvResumo').innerHTML = gvCartoes(filtradas);
      gcEl('gvLista').innerHTML = filtradas.slice(inicio,inicio+GV_POR_PAGINA).map(gvLinha).join('')
        || `<tr><td class="gc-empty" colspan="8">${invalido?'A data inicial deve ser anterior ou igual à final.':'Nenhuma venda encontrada.'}</td></tr>`;
      tela.querySelectorAll('[data-gv="pdf"],[data-gv="xlsx"]').forEach(b=>b.disabled=!total);
    }
    const form = gcEl('gvFiltros');
    form.oninput = ()=>{ pagina=0; render(); };
    form.onsubmit = e=>{ e.preventDefault(); render(); };
    tela.onclick = async e=>{
      const botao = e.target.closest('[data-gv]');
      if(!botao || !atual()) return;
      const acao = botao.dataset.gv;
      if(acao==='atualizar') return abrirGerenciarVendas();
      if(acao==='limpar'){
        campos.forEach(k=>gcEl('gv'+k).value='');
        pagina=0;
        return render();
      }
      if(acao==='anterior' || acao==='proxima'){
        pagina += acao==='anterior'?-1:1;
        return render();
      }
      if(acao==='pdf' || acao==='xlsx') return gcRelatorio(filtradas,acao,{filtros:descricao});
      if(acao==='nota-pdf' || acao==='nota-imprimir') {
        const id = botao.closest('tr')?.dataset.id;
        if(!id) return;
        return gvExecutar(tela,()=>acao==='nota-pdf'?vpExportarPdf(id):vpImprimirVenda(id));
      }
      const atualizar = ()=>lojaAtual===loja && sessao===gcSessao && abrirGerenciarVendas();
      await gvExecutar(tela,()=>gcDetalheVenda(botao.closest('tr').dataset.id,atualizar,acao));
    };
    render();
  }catch(erro){
    if(!atual()) return;
    tela.innerHTML = '<p class="gc-empty">Não foi possível carregar as vendas. '+gvBotao('atualizar','Tentar novamente')+'</p>';
    tela.querySelector('button').onclick = abrirGerenciarVendas;
    gcErro(erro);
  }
}

// Não aceitar um segundo clique/Enter até o retorno do banco.
async function gvExecutar(elemento, tarefa){
  if(elemento.hasAttribute('aria-busy')) return;
  const botoes = elemento.querySelectorAll('button:not(:disabled)');
  elemento.setAttribute('aria-busy','true');
  botoes.forEach(b=>b.disabled=true);
  try{ await tarefa(); }
  catch(erro){ gcErro(erro); }
  finally{
    elemento.removeAttribute('aria-busy');
    botoes.forEach(b=>b.disabled=false);
  }
}

function gvItens(v){
  const endereco = v.endereco_entrega || {};
  const entrega = v.modalidade==='entrega' || (!v.modalidade && Number(v.taxa_entrega)>0);
  const local = [endereco.rua,endereco.numero,endereco.complemento,endereco.bairro,endereco.cidade,endereco.cep].filter(Boolean).join(', ');
  return `<section class="panel"><div class="panel-head"><h2>Produtos</h2></div>
    <div class="tablewrap"><table class="ledger gv-tabela"><thead><tr>
      <th>Código</th><th>Produto</th><th class="gc-money">Qtd.</th><th class="gc-money">Preço unit.</th><th class="gc-money">Total</th>
    </tr></thead><tbody>${v.itens.map(i=>`<tr>
      <td data-label="Código">${gcHtml(i.codigo)}</td><td class="gv-texto" data-label="Produto">${gcHtml(i.descricao)}</td>
      <td class="gc-money" data-label="Qtd.">${peNum(i.quantidade,3)} ${gcHtml(i.unidade_comercial)}</td>
      <td class="gc-money" data-label="Preço unit.">${brl(i.preco_unitario)}</td><td class="gc-money" data-label="Total">${brl(i.total)}</td>
    </tr>`).join('')}</tbody></table></div>
    <div class="gv-totais">
      <span>Subtotal <b>${brl(v.subtotal)}</b></span>
      <span>Desconto <b>${brl(v.desconto)}</b></span>
      <span>Entrega <b>${brl(v.taxa_entrega||0)}</b></span>
      <span>Total <b>${brl(v.total)}</b></span>
    </div>
  </section>
  <section class="gv-info">
    ${entrega?`
      <p><strong>Entrega</strong> · ${gcHtml(local||'Endereço não informado')}</p>
      ${endereco.referencia?`<p>Referência · ${gcHtml(endereco.referencia)}</p>`:''}
      ${endereco.observacoes?`<p>Instruções de entrega · ${gcHtml(endereco.observacoes)}</p>`:''}
    `:v.modalidade==='retirada'?'<p><strong>Retirada na loja</strong></p>':'<p>Modalidade não informada</p>'}
    ${v.observacoes?`<p>Observações · ${gcHtml(v.observacoes)}</p>`:''}
  </section>`;
}

function gvHistoricoPagamentos(v){
  if(!v.pagamentos.length) return '<div class="gc-empty">Nenhum pagamento registrado.</div>';
  return `<div class="tablewrap"><table class="ledger gv-tabela">
    <thead><tr><th>Data</th><th>Forma</th><th class="gc-money">Valor</th><th>Observação</th><th>Ações</th></tr></thead>
    <tbody>${v.pagamentos.map((p,i)=>`<tr>
      <td data-label="Data">${fmtData(p.data)}</td><td data-label="Forma">${gcHtml(p.forma)}</td>
      <td class="gc-money" data-label="Valor">${brl(p.valor)}</td><td class="gv-texto" data-label="Observação">${gcHtml(p.observacao||'—')}</td>
      <td><div class="gc-actions">
        ${gvBotao('corrigir','Corrigir','',`data-indice="${i}"`)}
        ${gvBotao('estornar','Remover','gv-perigo',`data-indice="${i}"`)}
      </div></td>
    </tr>`).join('')}</tbody>
  </table></div>`;
}

function gvNota(v){
  const r = gcResumo(v), podeMudar = !v.pagamentos.length;
  return `<div class="gv-info">
    <p>${gvBadge(v)} <strong>${gcHtml(v.cliente_nome||'Consumidor não identificado')}</strong></p>
    <p class="gc-muted">${fmtData(v.data_venda)} · Tabela ${gcHtml(vpTabelaLabel(v.tabela_preco))}
      ${v.vencimento?' · Vencimento '+gvPrazo(v,r):''}</p>
    ${r.legado?'<p class="gv-alerta">Esta venda antiga não tem confirmação de pagamento. Confirme a venda para conferir os recebimentos e registrá-los.</p>':''}
  </div>
  <div class="gc-cards">
    <div class="gc-card"><small>Total</small><strong>${brl(v.total)}</strong></div>
    <div class="gc-card"><small>Total recebido</small><strong>${r.comercial?brl(r.recebido):'—'}</strong></div>
    <div class="gc-card"><small>Saldo a receber</small><strong>${r.comercial?brl(r.saldo):'—'}</strong></div>
  </div>
  <div class="gc-actions">
    ${v.status==='cotacao'?gvBotao('pendente','Converter em venda','gc-primary'):''}
    ${v.status==='cancelada'?gvBotao('pendente','Reabrir venda','gc-primary'):''}
    ${r.legado?gvBotao('pendente','Confirmar venda','gc-primary'):''}
    ${gvBotao('editar','Editar')} ${gvBotao('duplicar','Duplicar')}
    ${gvBotao('imprimir','Imprimir')} ${gvBotao('pdf','PDF')} ${gvBotao('xlsx','Excel')}
  </div>
  ${r.comercial?`<section class="panel">
    <div class="panel-head"><h2>Pagamentos da venda</h2>
      ${r.saldo>0?gvBotao('receber','Registrar pagamento','gc-primary'):''}
    </div>
    ${gvHistoricoPagamentos(v)}
    <p class="gc-muted">Controle exclusivamente comercial. A quitação do saldo finaliza a venda.</p>
  </section>`:''}
  ${gvItens(v)}
  <div class="gc-actions">
    ${podeMudar && v.status!=='cotacao'?gvBotao('cotacao','Marcar como cotação'):''}
    ${podeMudar && v.status!=='cancelada'?gvBotao('cancelada',v.status==='cotacao'?'Cancelar cotação':'Cancelar venda','gv-perigo'):''}
    ${gvBotao('excluir',v.status==='cotacao'?'Excluir cotação':'Excluir venda','gv-perigo')}
  </div>
  ${podeMudar?'':'<p class="gc-muted">Para cancelar ou transformar em cotação, primeiro confira e remova os pagamentos registrados.</p>'}`;
}

async function gcDetalheVenda(id, aoAtualizar=null, inicial='abrir'){
  const loja = lojaAtual, sessao = gcSessao;
  const atual = ()=>lojaAtual===loja && gcSessao===sessao;
  try{
    let {venda:v} = await vpVendaCompleta(id);
    if(!atual()) return;
    const numero = vpNumero(v.numero);
    const dialogo = gcModal('Registro '+numero, '<div id="gvDetalhe"></div>', {largo:true});
    const detalhe = dialogo.querySelector('#gvDetalhe');
    detalhe.innerHTML = gvNota(v);
    async function atualizar(excluida=false){
      if(!atual()) return;
      if(excluida) dialogo.close();
      try{
        if(dialogo.open){
          v = (await vpVendaCompleta(id)).venda;
          detalhe.innerHTML = gvNota(v);
        }
      }catch(erro){
        dialogo.close();
        gcErro(erro);
      }
      if(atual()) await aoAtualizar?.();
    }
    async function agir(acao, indice){
      if(!atual() || !dialogo.open) return;
      const pagamento = v.pagamentos[indice];
      switch(acao){
        case 'pdf': return vpExportarPdf(id);
        case 'xlsx': return vpExportarExcel(id);
        case 'imprimir': return vpImprimirVenda(id);
        case 'editar':
        case 'duplicar':
          dialogo.close();
          return vpEditarVendaSalva(id,acao==='duplicar');
        case 'receber':
        case 'corrigir':
          return gvFormPagamento(v,pagamento,atualizar);
        case 'estornar':
          if(!confirm(`Remover o pagamento de ${brl(pagamento.valor)} de ${fmtData(pagamento.data)}? O saldo e o status serão recalculados.`)) return;
          await gcPagamento(v,pagamento,true);
          return atualizar();
        case 'excluir': {
          const aviso = v.pagamentos.length ? `Atenção! Há ${v.pagamentos.length} pagamento(s) registrado(s), no total de ${brl(gcResumo(v).recebido)}. Eles também serão excluídos.\n\n` : '';
          if(!confirm(aviso+`Excluir definitivamente o registro ${numero} e seus itens? Esta ação não pode ser desfeita.`)) return;
          await gcExcluir(v);
          return atualizar(true);
        }
        case 'pendente':
        case 'cancelada':
        case 'cotacao': {
          const mensagem = {
            pendente:`Confirmar a venda ${numero} de ${brl(v.total)}? ${Number(v.total)>0?'O valor ficará a receber.':'A venda será finalizada sem saldo.'}`,
            cancelada:`Cancelar o registro ${numero}? Ele continuará no histórico.`,
            cotacao:`Marcar ${numero} como cotação? O valor não será contado nas vendas confirmadas.`
          };
          if(!confirm(mensagem[acao])) return;
          await gcStatus(v,acao);
          return atualizar();
        }
      }
    }
    detalhe.onclick = e=>{
      const b = e.target.closest('[data-gv]');
      if(b) gvExecutar(detalhe,()=>agir(b.dataset.gv,b.dataset.indice));
    };
    // A ação rápida só vale se a venda ainda estiver no status visto na lista.
    if(inicial==='receber' && v.status==='pendente' || inicial==='pendente' && v.status==='cotacao'){
      await gvExecutar(detalhe,()=>agir(inicial));
    }
  }catch(erro){ gcErro(erro); }
}

function gvRepetido(pagamentos, novo){
  const normalizar = s=>String(s||'').trim().toLocaleLowerCase('pt-BR');
  return pagamentos.some(p=>p.id!==novo.id && p.data===novo.data
    && gcCentavos(p.valor)===gcCentavos(novo.valor)
    && normalizar(p.forma)===normalizar(novo.forma)
    && normalizar(p.observacao)===normalizar(novo.observacao));
}

function gvFormPagamento(v, anterior, atualizar){
  const limite = gcCentavos(gcResumo(v).saldo) + gcCentavos(anterior?.valor||0);
  const formas = ['Pix','Dinheiro','Cartão de crédito','Cartão de débito','Transferência','Boleto','Outra'];
  if(anterior && !formas.includes(anterior.forma)) formas.push(anterior.forma);
  const titulo = anterior?'Corrigir pagamento':'Registrar pagamento';
  const dialogo = gcModal(titulo, `
    <form id="gvPagamento" autocomplete="off">
      <p class="gc-muted">Venda ${vpNumero(v.numero)} · Valor máximo ${brl(limite/100)}</p>
      ${anterior?`<p class="gv-alerta">A correção substituirá o pagamento de ${brl(anterior.valor)} de ${fmtData(anterior.data)} e recalculará o saldo.</p>`:''}
      <div class="gc-grid">
        <div class="fld"><label for="gvData">Data</label>
          <input type="date" id="gvData" required max="${gcHoje()}" value="${anterior?.data||gcHoje()}">
        </div>
        <div class="fld"><label for="gvValor">Valor (R$)</label>
          <input id="gvValor" type="text" inputmode="decimal" required value="${Number(anterior?.valor??limite/100).toFixed(2).replace('.',',')}">
        </div>
        <div class="fld gc-wide"><label for="gvForma">Forma de pagamento</label>
          <select id="gvForma" required><option value="">Selecione</option>
            ${formas.map(f=>`<option ${anterior?.forma===f?'selected':''}>${gcHtml(f)}</option>`).join('')}
          </select>
        </div>
        <div class="fld gc-wide"><label for="gvObservacao">Observação (opcional)</label>
          <textarea id="gvObservacao" rows="2">${gcHtml(anterior?.observacao||'')}</textarea>
        </div>
      </div>
      <p aria-live="polite" id="gvPrevisao"></p>
      <div class="gc-actions"><button class="filter-btn gc-primary" type="submit">Salvar pagamento</button>
        ${gvBotao('voltar','Voltar')}</div>
    </form>`);
  const form = dialogo.querySelector('form'), campo = form.querySelector('#gvValor');
  const aviso = form.querySelector('#gvPrevisao');
  function ler(){
    const texto = campo.value.trim();
    const valor = /^\d+([,.]\d{1,2})?$/.test(texto) ? gcCentavos(peN(texto)) : 0;
    const p = {
      data:form.querySelector('#gvData').value,
      valor:valor/100,
      forma:form.querySelector('#gvForma').value,
      observacao:form.querySelector('#gvObservacao').value.trim() || null
    };
    if(anterior) p.id=anterior.id;
    aviso.className = 'gc-neg';
    if(!Number.isSafeInteger(valor) || valor<=0 || valor>limite){
      aviso.textContent = 'Informe um valor de R$ 0,01 a '+brl(limite/100)+', com até duas casas decimais.';
    }else if(p.data>gcHoje()){
      aviso.textContent = 'A data de pagamento não pode ser futura.';
    }else if(gvRepetido(v.pagamentos,p)){
      aviso.textContent = 'Pagamento já registrado. Se for outro recebimento de mesmo valor e forma no mesmo dia, diferencie-o na observação.';
    }else{
      aviso.className = valor===limite?'gc-pos':'gc-muted';
      aviso.textContent = valor===limite?'Este pagamento quitará o saldo e a venda ficará finalizada.':'Saldo após salvar · '+brl((limite-valor)/100)+' · Pendente';
      return p;
    }
    return null;
  }
  form.querySelector('[data-gv="voltar"]').onclick = ()=>dialogo.close();
  form.oninput = ler;
  form.onkeydown = e=>{
    if(e.key!=='Enter' || e.isComposing || !e.target.matches('input,select')) return;
    e.preventDefault();
    const campos = [...form.querySelectorAll('input,select,textarea')];
    campos[campos.indexOf(e.target)+1]?.focus();
  };
  form.onsubmit = e=>{
    e.preventDefault();
    const p = ler();
    if(!p || !p.data || !p.forma) return;
    gvExecutar(form,async()=>{
      await gcPagamento(v,p);
      dialogo.close();
      await atualizar();
    });
  };
  ler();
  campo.focus();
  campo.select();
}
