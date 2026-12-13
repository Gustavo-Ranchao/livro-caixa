'use strict';

function cvCadastroEm(cliente){
  return new Date(cliente.criado_em).toLocaleDateString('pt-BR', {timeZone:'America/Sao_Paulo'});
}

// Usa a versão lida na abertura para não sobrescrever o cadastro alterado em outra janela.
async function cvGravar(loja, sessao, cliente, campos){
  gcConferirLoja(loja, sessao);
  if(cliente && cliente.loja !== loja){
    throw new Error('A loja foi alterada. Reabra o cadastro.');
  }
  const tabela = sb.from('clientes_vendas');
  const gravacao = cliente
    ? tabela.update({...campos, atualizado_em:new Date().toISOString()})
        .eq('loja', loja).eq('id', cliente.id).eq('atualizado_em', cliente.atualizado_em)
    : tabela.insert({...campos, loja});
  const {data, error} = await gravacao.select('*').single();
  gcConferirLoja(loja, sessao);
  if(error?.code === 'PGRST116') throw new Error('O cadastro mudou em outra janela. Atualize a lista e tente novamente.');
  if(error) throw error;
  return data;
}

// O mesmo formulário atende a ficha e o atalho em Cadastrar Venda.
function gcFormCliente(cliente = null, aoSalvar = null){
  const loja = lojaAtual, sessao = gcSessao;
  const c = cliente || {};
  const campo = (nome, rotulo, atributos = '', classe = '') => `
    <div class="fld ${classe}">
      <label for="cv_${nome}">${rotulo}</label>
      <input id="cv_${nome}" name="${nome}" value="${gcHtml(c[nome] || '')}" ${atributos}>
    </div>`;
  const titulo = cliente ? 'Editar cliente' : 'Novo cliente';
  const dialog = gcModal(titulo, `
    <form id="cvForm" autocomplete="off">
      <p class="gc-muted">${gcLoja(loja)} · Todos os campos são opcionais.</p>
      <div class="gc-grid">
        ${campo('nome', 'Nome ou razão social', 'autofocus', 'gc-double')}
        ${campo('nome_fantasia', 'Nome fantasia', '', 'gc-double')}
        ${campo('documento', 'CPF/CNPJ')}
        ${campo('telefone', 'Telefone/WhatsApp', 'type="tel"')}
        ${campo('email', 'E-mail', 'type="email" class="sem-maiuscula"', 'gc-double')}
      </div>
      <h3>Endereço</h3>
      <div class="gc-grid">
        ${campo('rua', 'Rua', '', 'gc-double')}
        ${campo('numero', 'Número')}
        ${campo('bairro', 'Bairro')}
        ${campo('cidade', 'Cidade')}
        ${campo('cep', 'CEP', 'inputmode="numeric"')}
        ${campo('complemento', 'Complemento', '', 'gc-double')}
      </div>
      <h3>Dados comerciais</h3>
      <div class="gc-grid">
        <div class="fld gc-double">
          <label for="cv_tabela_preco">Tabela de preços padrão</label>
          <select id="cv_tabela_preco" name="tabela_preco">${gcOpcoesTabelas(c.tabela_preco || 'padrao')}</select>
        </div>
        <div class="fld">
          <label for="cv_ativo">Situação</label>
          <select id="cv_ativo" name="ativo">
            <option value="true">Ativo</option>
            <option value="false" ${c.ativo === false ? 'selected' : ''}>Inativo</option>
          </select>
        </div>
        <div class="fld">
          <label for="cv_cadastro">Data de cadastro</label>
          <input id="cv_cadastro" readonly value="${cliente ? cvCadastroEm(cliente) : 'Automática ao salvar'}">
        </div>
        <div class="fld gc-wide">
          <label for="cv_observacoes">Observações</label>
          <textarea rows="2" id="cv_observacoes" name="observacoes">${gcHtml(c.observacoes || '')}</textarea>
        </div>
      </div>
      <div class="gc-actions">
        <button class="filter-btn" id="cvCancelar" type="button">Cancelar</button>
        <button class="filter-btn gc-primary" id="cvSalvar" type="submit">${cliente ? 'Salvar alterações' : 'Salvar cliente'}</button>
      </div>
    </form>`, {largo:true});
  const form = dialog.querySelector('#cvForm');
  const salvar = form.querySelector('#cvSalvar');
  const cancelar = form.querySelector('#cvCancelar');
  cancelar.onclick = () => dialog.close();
  dialog.addEventListener('cancel', e => { if(salvar.disabled) e.preventDefault(); });
  form.onkeydown = e => {
    if(e.key !== 'Enter' || e.isComposing || !e.target.matches('input, select')) return;
    e.preventDefault();
    const campos = [...form.querySelectorAll('input:not([readonly]), select, textarea')];
    campos[campos.indexOf(e.target) + 1]?.focus();
  };
  form.onsubmit = async e => {
    e.preventDefault();
    if(salvar.disabled) return;
    salvar.disabled = cancelar.disabled = true;
    dialog.querySelector('.gc-fechar').disabled = true;
    const dados = Object.fromEntries(new FormData(form));
    for(const nome of Object.keys(dados)) dados[nome] = dados[nome].trim() || null;
    dados.nome = dados.nome || '';
    dados.ativo = dados.ativo === 'true';
    try{
      const salvo = await cvGravar(loja, sessao, cliente, dados);
      dialog.close();
      if(loja === lojaAtual) await aoSalvar?.(salvo);
    }catch(error){
      if(loja === lojaAtual) gcErro(error);
    }finally{
      salvar.disabled = cancelar.disabled = false;
      dialog.querySelector('.gc-fechar').disabled = false;
    }
  };
  return dialog;
}

// Ao voltar do editor a ficha permanece no DOM. Reaproveitamos só os filtros e
// o identificador. O cadastro, os indicadores e as notas são sempre relidos.
function cvRetomarFicha(){
  const ficha = gcEl('cvFicha');
  if(!ficha || ficha.hidden || ficha.dataset.loja !== lojaAtual || ficha.dataset.sessao !== String(gcSessao)) return null;
  return {
    id:ficha.dataset.cliente, busca:gcEl('cvBusca').value, situacao:gcEl('cvSituacao').value,
    de:gcEl('cvDe').value, ate:gcEl('cvAte').value
  };
}

async function abrirClientesVendas({restaurar = false} = {}){
  const view = gcEl('viewClientesVendas');
  const anteriorFicha = restaurar ? cvRetomarFicha() : null;
  const loja = lojaAtual, sessao = gcSessao;
  view.innerHTML = '<div class="gc-empty">Carregando clientes…</div>';
  const carregando = view.firstElementChild;
  let clientes;
  try{
    [clientes] = await Promise.all([gcListar('clientes_vendas'), gcCarregarTabelas()]);
  }catch(error){
    if(loja !== lojaAtual || !carregando.isConnected) return;
    carregando.innerHTML = 'Não foi possível carregar os clientes. <button class="filter-btn">Tentar novamente</button>';
    carregando.querySelector('button').onclick = abrirClientesVendas;
    gcErro(error);
    return;
  }
  if(loja !== lojaAtual || !carregando.isConnected) return;
  view.innerHTML = `
    <section id="cvLista">
      <div class="rec-toolbar">
        <div><h2>Clientes</h2><div class="gc-muted">${gcLoja(loja)}</div></div>
        <button class="filter-btn gc-primary" id="cvNovo">+ Novo cliente</button>
      </div>
      <div class="panel">
        <div class="gc-grid">
          <div class="fld gc-double">
            <label for="cvBusca">Pesquisar clientes</label>
            <input id="cvBusca" class="sem-maiuscula" type="search" placeholder="Nome, CPF/CNPJ, contato ou endereço" autocomplete="off">
          </div>
          <div class="fld">
            <label for="cvSituacao">Situação</label>
            <select id="cvSituacao">
              <option value="todos">Todos</option>
              <option value="ativos">Ativos</option>
              <option value="inativos">Inativos</option>
            </select>
          </div>
        </div>
        <div class="tablewrap">
          <table class="ledger cv-tabela">
            <thead><tr><th>Cliente</th><th>Contato</th><th>Cidade</th><th>Tabela</th><th>Situação</th><th>Ações</th></tr></thead>
            <tbody id="cvClientes"></tbody>
          </table>
        </div>
        <div id="cvRodape" class="gc-actions">
          <span class="gc-muted" id="cvContagem" aria-live="polite"></span>
          <button class="filter-btn" id="cvAnterior">Anterior</button>
          <button class="filter-btn" id="cvProxima">Próxima</button>
        </div>
      </div>
    </section>
    <section id="cvFicha" hidden></section>`;
  const lista = gcEl('cvLista'), ficha = gcEl('cvFicha'), corpo = gcEl('cvClientes');
  const busca = gcEl('cvBusca'), situacao = gcEl('cvSituacao');
  const anterior = gcEl('cvAnterior'), proxima = gcEl('cvProxima');
  const porPagina = 50;
  let pagina = 0;
  const ordem = new Intl.Collator('pt-BR', {sensitivity:'base', numeric:true});

  function ordenar(){
    clientes.sort((a,b) => ordem.compare(gcNome(a),gcNome(b)));
  }

  function render(destino){
    const q = peNorm(busca.value);
    const encontrados = clientes.filter(c => {
      if(situacao.value !== 'todos' && (situacao.value === 'ativos') !== c.ativo) return false;
      return !q || [gcNome(c), c.nome_fantasia, c.documento, c.telefone, c.email, c.rua,
        c.numero, c.bairro, c.cidade, c.cep, c.complemento].some(valor => peNorm(valor).includes(q));
    });
    if(destino) pagina = Math.max(0, Math.floor(encontrados.indexOf(destino) / porPagina));
    pagina = Math.min(pagina, Math.max(0, Math.ceil(encontrados.length / porPagina) - 1));
    const inicio = pagina * porPagina;
    const lote = encontrados.slice(inicio, inicio + porPagina);
    corpo.innerHTML = lote.map(c => `
      <tr data-cliente="${gcHtml(c.id)}">
        <td><button class="cv-link" data-acao="perfil" title="Ver ficha e histórico">${gcHtml(gcNome(c))}</button>
          ${c.nome && c.nome_fantasia ? `<div class="gc-muted">${gcHtml(c.nome_fantasia)}</div>` : ''}
          ${c.documento ? `<div class="gc-muted">${gcHtml(c.documento)}</div>` : ''}</td>
        <td data-label="Contato">${gcHtml(c.telefone || c.email || '—')}
          ${c.telefone && c.email ? `<div class="gc-muted">${gcHtml(c.email)}</div>` : ''}</td>
        <td data-label="Cidade">${gcHtml(c.cidade || '—')}</td>
        <td data-label="Tabela">${gcHtml(vpTabelaLabel(c.tabela_preco))}</td>
        <td data-label="Situação">${cvSituacaoBadge(c)}</td>
        <td><div class="gc-actions">
          <button class="filter-btn" data-acao="editar">Editar</button>
          <button class="filter-btn" data-acao="situacao">${c.ativo ? 'Inativar' : 'Ativar'}</button>
        </div></td>
      </tr>`).join('') || `<tr><td colspan="6" class="gc-empty">${clientes.length ? 'Nenhum cliente encontrado.' : 'Nenhum cliente cadastrado nesta loja.'}</td></tr>`;
    gcEl('cvContagem').textContent = encontrados.length
      ? `${inicio + 1}–${inicio + lote.length} de ${encontrados.length} · ${clientes.length} no cadastro`
      : `0 de ${clientes.length} no cadastro`;
    anterior.disabled = pagina === 0;
    proxima.disabled = inicio + lote.length >= encontrados.length;
  }

  function atualizar(salvo){
    if(loja !== lojaAtual || !lista.isConnected) return;
    const i = clientes.findIndex(c => c.id === salvo.id);
    if(i === -1){
      clientes.push(salvo);
      busca.value = '';
      situacao.value = 'todos';
    }else clientes[i] = salvo;
    ordenar();
    render(salvo);
  }

  busca.oninput = situacao.onchange = () => { pagina = 0; render(); };
  anterior.onclick = () => { pagina--; render(); };
  proxima.onclick = () => { pagina++; render(); };
  gcEl('cvNovo').onclick = () => gcFormCliente(null, atualizar);
  lista.onkeydown = e => {
    if(e.isComposing) return;
    const perfil = '[data-acao="perfil"]';
    if(e.target === busca && (e.key === 'Enter' || e.key === 'ArrowDown')){
      e.preventDefault();
      corpo.querySelector(perfil)?.focus();
    }else if(e.target.matches(perfil) && (e.key === 'ArrowUp' || e.key === 'ArrowDown')){
      e.preventDefault();
      const linha = e.target.closest('tr');
      if(e.key === 'ArrowDown') linha.nextElementSibling?.querySelector(perfil)?.focus();
      else (linha.previousElementSibling?.querySelector(perfil) || busca).focus();
    }
  };
  function abrirFicha(cliente, botao, periodo){
    lista.hidden = true;
    ficha.hidden = false;
    return cvAbrirFicha(ficha, cliente, atualizar, () => {
      ficha.hidden = true;
      ficha.replaceChildren();
      lista.hidden = false;
      if(botao?.isConnected) botao.focus();
      else busca.focus();
    }, periodo);
  }
  corpo.onclick = async e => {
    const botao = e.target.closest('[data-acao]');
    if(!botao || lojaAtual !== loja) return;
    const cliente = clientes.find(c => c.id === botao.closest('tr').dataset.cliente);
    if(!cliente) return;
    switch(botao.dataset.acao){
      case 'perfil':
        return abrirFicha(cliente, botao);
      case 'editar':
        gcFormCliente(cliente, atualizar);
        break;
      case 'situacao':
        if(!confirm(`${cliente.ativo ? 'Inativar' : 'Ativar'} ${gcNome(cliente)} nesta loja?`)) return;
        botao.disabled = true;
        try{
          atualizar(await cvGravar(loja, sessao, cliente, {ativo:!cliente.ativo}));
        }catch(error){
          if(loja === lojaAtual) gcErro(error);
        }finally{
          botao.disabled = false;
        }
    }
  };
  ordenar();
  const anteriorCliente = anteriorFicha && clientes.find(c => c.id === anteriorFicha.id);
  if(anteriorCliente){
    busca.value = anteriorFicha.busca;
    situacao.value = anteriorFicha.situacao;
    render(anteriorCliente);
    const linha = [...corpo.rows].find(tr => tr.dataset.cliente === anteriorCliente.id);
    return abrirFicha(anteriorCliente, linha?.querySelector('[data-acao="perfil"]'), anteriorFicha);
  }
  render();
}

function cvSituacaoBadge(c){
  return c.ativo
    ? '<span class="gc-badge finalizada">Ativo</span>'
    : '<span class="gc-badge">Inativo</span>';
}

function cvIndicadores(vendas){
  const t = gcTotais(vendas);
  const card = (nome, valor, cor = '', detalhe = '') => `<div class="gc-card">
    <small>${nome}</small><strong class="${cor}">${valor}</strong>
    ${detalhe ? `<span>${detalhe}</span>` : ''}
  </div>`;
  return `<div class="gc-cards">
      ${card('Total em compras', brl(t.total), '', 'Recebido · ' + brl(t.recebido))}
      ${card('Saldo a receber', brl(t.saldo), '', 'Pagamentos pendentes · ' + t.pendentes)}
      ${card('Cotações em aberto', t.cotacoes, '', 'Valor · ' + brl(t.valorCotacoes))}
      ${card('Quantidade de vendas', t.quantidade, '', 'Última compra · ' + (t.ultima ? fmtData(t.ultima) : '—'))}
      ${card('Ticket médio', brl(t.ticket))}
      ${card('Lucro bruto', brl(t.lucro), gcCor(t.lucro))}
      ${card('Markup', peNum(t.markup) + '%', gcCor(t.markup))}
      ${card('Margem bruta', peNum(t.margem) + '%', gcCor(t.margem))}
    </div>
    ${t.legadas ? `<p class="gc-muted">Registros antigos com pagamento a confirmar, fora dos totais · ${t.legadas}</p>` : ''}`;
}

function cvAbrirFicha(ficha, cliente, atualizar, voltar, periodo = {}){
  const loja = cliente.loja;
  Object.assign(ficha.dataset, {loja, cliente:cliente.id, sessao:gcSessao});
  ficha.innerHTML = `
    <div class="rec-toolbar">
      <button class="filter-btn" id="cvVoltar">← Clientes</button>
      <button class="filter-btn" id="cvEditar">Editar cliente</button>
    </div>
    <div class="panel" id="cvDados"></div>
    <div class="gc-grid" id="cvPeriodo">
      <div class="fld"><label for="cvDe">Venda de</label><input id="cvDe" type="date"></div>
      <div class="fld"><label for="cvAte">Até</label><input id="cvAte" type="date"></div>
      <div class="gc-actions">
        <button class="filter-btn" id="cvTudo">Todo o período</button>
        <button class="filter-btn" id="cvPdf">PDF</button>
        <button class="filter-btn" id="cvExcel">Excel</button>
      </div>
    </div>
    <div id="cvHistorico"></div>`;
  const dados = gcEl('cvDados'), historico = gcEl('cvHistorico');
  const de = gcEl('cvDe'), ate = gcEl('cvAte');
  const pdf = gcEl('cvPdf'), excel = gcEl('cvExcel');
  de.value = periodo.de || '';
  ate.value = periodo.ate || '';
  let vendas = null, filtradas = [];
  let versao = 0;
  const vigente = () => loja === lojaAtual && historico.isConnected;
  function renderDados(){
    const c = cliente;
    const campo = (rotulo, valor) => `<div><dt>${rotulo}</dt><dd>${gcHtml(valor || '—')}</dd></div>`;
    const endereco = [c.rua, c.numero, c.complemento, c.bairro, c.cidade, c.cep].filter(Boolean).join(', ');
    dados.innerHTML = `
      <div class="panel-head"><h2>${gcHtml(gcNome(c))}</h2>${cvSituacaoBadge(c)}</div>
      <dl class="gc-grid">
        ${campo('Nome fantasia', c.nome_fantasia)}
        ${campo('CPF/CNPJ', c.documento)}
        ${campo('Telefone/WhatsApp', c.telefone)}
        ${campo('E-mail', c.email)}
        ${campo('Tabela de preços', vpTabelaLabel(c.tabela_preco))}
        ${campo('Cadastro', cvCadastroEm(c))}
        ${campo('Loja', gcLoja(loja))}
        ${campo('Endereço', endereco)}
        ${c.observacoes ? campo('Observações', c.observacoes) : ''}
      </dl>`;
  }
  function renderHistorico(){
    if(!vendas || !vigente()) return;
    const invalido = de.value && ate.value && de.value > ate.value;
    pdf.disabled = excel.disabled = !!invalido;
    if(invalido){
      historico.innerHTML = '<p class="gc-empty" role="alert">A data inicial deve ser anterior ou igual à data final.</p>';
      return;
    }
    filtradas = vendas.filter(v => (!de.value || v.data_venda >= de.value) && (!ate.value || v.data_venda <= ate.value));
    historico.innerHTML = `
      ${cvIndicadores(filtradas)}
      <div class="panel">
        <div class="panel-head"><h2>Histórico de notas</h2><span class="gc-muted">${filtradas.length} registros</span></div>
        <div class="tablewrap">
          <table class="ledger cv-tabela">
            <thead><tr>
              <th>Número</th><th>Data</th><th>Tabela</th><th>Status</th>
              <th class="gc-money">Total</th><th class="gc-money">Recebido</th><th class="gc-money">Saldo</th><th>Vencimento</th>
            </tr></thead>
            <tbody id="cvNotas">${filtradas.map(v => {
              const r = gcResumo(v);
              return `<tr>
                <td><button type="button" class="cv-link" data-venda="${gcHtml(v.id)}" aria-label="Abrir nota ${vpNumero(v.numero)}">${vpNumero(v.numero)}</button></td>
                <td data-label="Data">${fmtData(v.data_venda)}</td>
                <td data-label="Tabela">${gcHtml(vpTabelaLabel(v.tabela_preco))}</td>
                <td data-label="Status"><span class="gc-badge ${gcHtml(v.status)}">${gcHtml(vpStatusLabel(v.status))}</span></td>
                <td data-label="Total" class="gc-money">${brl(v.total)}</td>
                <td data-label="Recebido" class="gc-money">${r.comercial ? brl(r.recebido) : '—'}</td>
                <td data-label="Saldo" class="gc-money">${r.comercial ? brl(r.saldo) : '—'}</td>
                <td data-label="Vencimento" class="${r.vencimento === 'vencido' ? 'gc-neg' : ''}">${v.vencimento ? fmtData(v.vencimento) : '—'}</td>
              </tr>`;
            }).join('') || '<tr><td colspan="8" class="gc-empty">Nenhuma nota neste período.</td></tr>'}</tbody>
          </table>
        </div>
      </div>`;
  }
  async function carregar(){
    if(!vigente()) return;
    const atual = ++versao;
    vendas = null;
    pdf.disabled = excel.disabled = true;
    historico.innerHTML = '<div class="gc-empty">Carregando histórico…</div>';
    try{
      const resultado = await gcVendas(cliente.id);
      if(!vigente() || versao !== atual) return;
      vendas = resultado;
      renderHistorico();
    }catch(error){
      if(!vigente() || versao !== atual) return;
      historico.innerHTML = '<div class="gc-empty">Erro ao carregar o histórico. <button class="filter-btn">Tentar novamente</button></div>';
      historico.querySelector('button').onclick = carregar;
      gcErro(error);
    }
  }
  function exportar(formato){
    if(!vigente() || pdf.disabled || !vendas) return;
    const filtros = de.value || ate.value
      ? `${de.value ? 'De ' + fmtData(de.value) : 'Do início'} até ${ate.value ? fmtData(ate.value) : 'o último registro'}`
      : 'Todo o período';
    gcRelatorio(filtradas, formato, {cliente, filtros});
  }
  historico.onclick = e => {
    const id = e.target.closest('button[data-venda]')?.dataset.venda;
    if(id && vigente()) gcDetalheVenda(id, carregar);
  };
  pdf.onclick = () => exportar('pdf');
  excel.onclick = () => exportar('xlsx');
  de.onchange = ate.onchange = renderHistorico;
  gcEl('cvTudo').onclick = () => { de.value = ate.value = ''; renderHistorico(); };
  gcEl('cvVoltar').onclick = voltar;
  gcEl('cvEditar').onclick = () => gcFormCliente(cliente, salvo => {
    atualizar(salvo);
    if(!vigente()) return;
    cliente = salvo;
    renderDados();
  });
  renderDados();
  gcEl('cvVoltar').focus();
  return carregar();
}
