'use strict';

// As quatro chaves originais continuam vinculadas às colunas do estoque.
// O nome comercial pode mudar sem alterar a chave usada nas vendas antigas.
const gcpOriginais = new Map([
  ['padrao', 'Padrão'], ['atacado', 'Atacado'], ['revenda', 'Revenda'], ['especial', 'Especial']
]);
let gcpCatalogo;

function gcpDaLoja() {
  if (gcpCatalogo?.loja !== lojaAtual || gcpCatalogo.sessao !== gcSessao) {
    gcpCatalogo = {
      loja: lojaAtual,
      sessao: gcSessao,
      tabelas: [...gcpOriginais].map(([chave, nome]) => ({chave, nome, markup: null})),
      precos: new Map()
    };
  }
  return gcpCatalogo;
}

function gcpOrdenar(tabelas) {
  const ordem = [...gcpOriginais.keys()];
  const pos = chave => gcpOriginais.has(chave) ? ordem.indexOf(chave) : ordem.length;
  return tabelas.sort((a, b) => pos(a.chave) - pos(b.chave) || a.nome.localeCompare(b.nome, 'pt-BR'));
}

async function gcCarregarTabelas(comPrecos = false) {
  const catalogo = gcpDaLoja();
  const [tabelas, precos] = await Promise.all([
    gcListar('tabelas_vendas', 'id,loja,chave,nome,markup'),
    comPrecos ? gcListar('precos_vendas', 'loja,tabela_preco,produto_id,preco') : null
  ]);
  gcConferirLoja(catalogo.loja, catalogo.sessao);
  if ([...gcpOriginais.keys()].some(chave => !tabelas.some(t => t.chave === chave))) {
    throw new Error('As tabelas comerciais desta loja estão incompletas. Verifique o acesso e a migração SQL.');
  }
  catalogo.tabelas = gcpOrdenar(tabelas);
  if (precos) {
    catalogo.precos = new Map(precos.map(p => [p.tabela_preco + ':' + p.produto_id, Number(p.preco)]));
  }
  return catalogo.tabelas;
}

// Markup sobre o custo: preço = custo × (1 + markup/100), em duas casas decimais.
// Nulo indica tabela manual. A tabela Padrão guarda o preço importado.
function gcpMarkupTexto(markup) {
  return markup == null ? 'Manual' : Number(markup).toLocaleString('pt-BR', {maximumFractionDigits: 2}) + '%';
}

function gcpPrecoMarkup(custo, markup) {
  const base = Number(custo);
  if (markup == null || !(base > 0)) return null;
  return Math.round((base * (1 + Number(markup) / 100) + Number.EPSILON) * 100) / 100;
}

function gcpLerMarkup(texto) {
  const valor = String(texto ?? '').trim().replace(/%$/, '').trim();
  if (!valor) return null;
  if (!/^\d{1,4}(?:[,.]\d{1,2})?$/.test(valor) || peN(valor) > 1000) {
    throw new Error('Informe um markup entre 0 e 1000%, com até duas casas decimais, ou deixe vazio para preços manuais.');
  }
  return peN(valor);
}

// Recalcula no banco os preços das tabelas com markup da loja, a partir do custo.
// Mantém o preço padrão importado e os vínculos dos clientes.
async function gcRecalcularPrecos(loja = lojaAtual, chave = null) {
  const {data, error} = await sb.rpc('gc_recalcular_precos', {p_loja: loja, p_chave: chave});
  if (error) throw error;
  return Number(data) || 0;
}

function vpTabelaLabel(chave) {
  return gcpDaLoja().tabelas.find(t => t.chave === chave)?.nome || gcpOriginais.get(chave) || 'Tabela indisponível';
}

function gcOpcoesTabelas(selecionada = 'padrao') {
  return gcpDaLoja().tabelas.map(t =>
    `<option value="${gcHtml(t.chave)}"${t.chave === selecionada ? ' selected' : ''}>${gcHtml(t.nome)}</option>`
  ).join('');
}

function gcpPrecoEspecifico(produto, chave) {
  const valor = gcpOriginais.has(chave)
    ? produto['preco_' + chave]
    : gcpDaLoja().precos.get(chave + ':' + produto.id);
  return valor == null || valor === '' ? null : Number(valor);
}

function vpPrecoProduto(produto, chave = 'padrao') {
  if (produto.loja && produto.loja !== lojaAtual) return 0;
  return gcpPrecoEspecifico(produto, chave) ?? Number(produto.preco_padrao || 0);
}

function gcpEditarTabela(catalogo, tabela, aoSalvar) {
  const padrao = tabela?.chave === 'padrao';
  const markupAtual = tabela ? tabela.markup : null;
  const dialogo = gcModal(tabela ? 'Editar tabela' : 'Nova tabela de preços', `
    <form>
      <div class="fld">
        <label for="gcpNome">Nome da tabela</label>
        <input id="gcpNome" required maxlength="100" autocomplete="off" value="${gcHtml(tabela?.nome || '')}">
      </div>
      ${padrao ? '' : `<div class="fld">
        <label for="gcpMarkup">Markup sobre o custo (%)</label>
        <input id="gcpMarkup" inputmode="decimal" autocomplete="off" placeholder="Vazio: preços manuais"
          value="${markupAtual == null ? '' : gcHtml(String(markupAtual).replace('.', ','))}">
      </div>`}
      <p class="gc-muted">${padrao
        ? 'A tabela Padrão usa o preço importado do estoque e não tem markup.'
        : 'Com markup, os preços desta tabela são recalculados a partir do custo ao salvar e após cada importação do estoque, com duas casas decimais. ' +
          (tabela ? 'Os vínculos com clientes e as vendas já registradas serão mantidos.' : 'Sem markup, cada produto usa o preço padrão até você definir um valor próprio.')}</p>
      <div class="gc-actions">
        <button type="submit" class="filter-btn gc-primary">Salvar tabela</button>
        <button type="button" class="filter-btn">Cancelar</button>
      </div>
    </form>`);
  const nomeInput = dialogo.querySelector('#gcpNome');
  const markupInput = dialogo.querySelector('#gcpMarkup');
  if (markupInput) markupInput.oninput = () => markupInput.setCustomValidity('');
  const form = nomeInput.form;
  const salvar = form.querySelector('[type=submit]');
  form.querySelector('[type=button]').onclick = () => dialogo.close();
  nomeInput.focus();
  nomeInput.select();
  nomeInput.oninput = () => nomeInput.setCustomValidity('');
  form.onsubmit = async evento => {
    evento.preventDefault();
    if (salvar.disabled || catalogo !== gcpDaLoja()) return;
    const nome = nomeInput.value.trim();
    const duplicada = catalogo.tabelas.some(t => t.id !== tabela?.id &&
      nome.localeCompare(t.nome, 'pt-BR', {sensitivity: 'accent'}) === 0);
    if (!nome || duplicada) {
      nomeInput.setCustomValidity(duplicada ? 'Já existe uma tabela com esse nome na loja.' : 'Informe um nome.');
      nomeInput.reportValidity();
      return;
    }
    let markup = null;
    try {
      markup = markupInput ? gcpLerMarkup(markupInput.value) : null;
    } catch (erro) {
      markupInput.setCustomValidity(erro.message);
      markupInput.reportValidity();
      return;
    }
    salvar.disabled = true;
    try {
      const banco = sb.from('tabelas_vendas');
      const dados = padrao ? {nome} : {nome, markup};
      let comando = tabela
        ? banco.update(dados).eq('loja', catalogo.loja).eq('id', tabela.id).eq('nome', tabela.nome)
        : banco.insert({...dados, loja: catalogo.loja});
      // A condição no markup anterior evita sobrescrever a alteração de outra janela.
      if (tabela && !padrao) comando = markupAtual == null ? comando.is('markup', null) : comando.eq('markup', markupAtual);
      const {data, error} = await comando.select('id,loja,chave,nome,markup').maybeSingle();
      if (catalogo !== gcpDaLoja()) return;
      if (error?.code === '23505') throw new Error('Já existe uma tabela com esse nome na loja.');
      if (error) throw error;
      if (!data) throw new Error('A tabela mudou ou está indisponível. Atualize a lista.');
      catalogo.tabelas = gcpOrdenar([...catalogo.tabelas.filter(t => t.id !== data.id), data]);
      dialogo.close();
      const recalculou = data.markup != null && (!tabela || Number(data.markup) !== Number(markupAtual));
      aoSalvar(data.chave, recalculou);
    } catch (erro) {
      if (catalogo === gcpDaLoja()) gcErro(erro);
    } finally {
      salvar.disabled = false;
    }
  };
}

function gcpLerValor(texto, chave) {
  if (!texto.trim() && chave !== 'padrao') return null;
  const valor = texto.trim().replace(/^R\$\s*/i, '');
  const decimal = /^\d{1,3}(?:\.\d{3})+,\d{1,4}$/.test(valor) ? valor.replace(/\./g, '') : valor;
  if (!/^\d{1,14}(?:[,.]\d{1,4})?$/.test(decimal) || peN(decimal) <= 0) {
    throw new Error('Informe um preço positivo com até quatro casas decimais.');
  }
  return peN(decimal);
}

async function gcpGravarPreco(catalogo, produto, chave, valor) {
  const loja = catalogo.loja;
  if (catalogo !== gcpDaLoja() || produto.loja !== loja) throw new Error('A loja foi alterada.');
  const anterior = gcpPrecoEspecifico(produto, chave);
  if (anterior === valor) return;
  // A condição no valor anterior evita sobrescrever o trabalho de outra janela.
  let comando;
  if (gcpOriginais.has(chave)) {
    const coluna = 'preco_' + chave;
    comando = sb.from('produtos_estoque').update({[coluna]: valor, atualizado_em: new Date().toISOString()})
      .eq('loja', loja).eq('id', produto.id);
    comando = anterior === null ? comando.is(coluna, null) : comando.eq(coluna, anterior);
  } else {
    const banco = sb.from('precos_vendas');
    if (anterior === null) {
      comando = banco.insert({loja, tabela_preco: chave, produto_id: produto.id, preco: valor});
    } else {
      comando = (valor === null ? banco.delete() : banco.update({preco: valor}))
        .eq('loja', loja).eq('tabela_preco', chave).eq('produto_id', produto.id).eq('preco', anterior);
    }
  }
  const {data, error} = await comando.select('id').maybeSingle();
  if (error && error.code !== '23505') throw error;
  if (!data) throw new Error('O preço mudou ou está indisponível. Atualize a lista e confira o valor.');
  if (gcpOriginais.has(chave)) produto['preco_' + chave] = valor;
  else if (valor === null) catalogo.precos.delete(chave + ':' + produto.id);
  else catalogo.precos.set(chave + ':' + produto.id, valor);
}

let gcpAbertura = 0;

async function abrirPrecosVendas() {
  const view = gcEl('viewPrecosVendas');
  const numero = ++gcpAbertura;
  const catalogo = gcpDaLoja();
  const vigente = () => numero === gcpAbertura && catalogo === gcpDaLoja();
  view.innerHTML = '<div class="gc-empty">Carregando preços da loja…</div>';
  try {
    const [produtos] = await Promise.all([
      gcListar('produtos_estoque',
        'id,loja,codigo,descricao,unidade_comercial,ativo,encontrado_ultima_importacao,custo_unitario,preco_padrao,preco_atacado,preco_revenda,preco_especial',
        q => q.order('descricao')),
      gcCarregarTabelas(true)
    ]);
    if (vigente()) gcpMostrar(view, catalogo, produtos, vigente);
  } catch (erro) {
    if (!vigente()) return;
    view.innerHTML = '<div class="gc-empty">Não foi possível carregar os preços. <button class="filter-btn">Tentar novamente</button></div>';
    view.querySelector('button').onclick = abrirPrecosVendas;
    gcErro(erro);
  }
}

function gcpMostrar(view, catalogo, produtos, vigente) {
  view.innerHTML = `
    <div class="rec-toolbar">
      <div>
        <h2>Tabelas de preços</h2>
        <div class="gc-muted">${gcLoja(catalogo.loja)} · Preços para vendas e cotações</div>
      </div>
      <div class="gc-actions">
        <button id="gcpRecalcular" class="filter-btn">Recalcular pelo markup</button>
        <button id="gcpRenomear" class="filter-btn">Editar tabela</button>
        <button id="gcpNova" class="filter-btn gc-primary">+ Nova tabela</button>
      </div>
    </div>
    <section class="panel">
      <div class="gc-grid">
        <div class="fld">
          <label for="gcpTabela">Tabela comercial</label>
          <select id="gcpTabela">${gcOpcoesTabelas()}</select>
          <small id="gcpMarkupInfo" class="gc-muted"></small>
        </div>
        <div class="fld gc-double">
          <label for="gcpBusca">Pesquisar produto</label>
          <input type="search" id="gcpBusca" placeholder="Código ou descrição" autocomplete="off">
        </div>
        <div class="fld">
          <label for="gcpOrigem">Origem do preço</label>
          <select id="gcpOrigem">
            <option value="">Todos os preços</option>
            <option value="proprio">Definido nesta tabela</option>
            <option value="base">Usa o preço padrão</option>
          </select>
        </div>
      </div>
      <div class="panel-head">
        <div>
          <h2 id="gcpQuantidade"></h2>
          <div id="gcpDica" class="gc-muted"></div>
        </div>
        <span id="gcpAviso" role="status" class="gc-pos"></span>
      </div>
      <div class="tablewrap">
        <table class="ledger" aria-label="Preços por produto">
          <thead>
            <tr><th>Código</th><th>Produto</th><th>Preço em vigor</th><th>Preço da tabela (R$)</th></tr>
          </thead>
          <tbody id="gcpCorpo"></tbody>
        </table>
      </div>
      <div id="gcpRodape" class="gc-actions">
        <button id="gcpAnterior" class="filter-btn">Anterior</button>
        <span class="gc-muted" id="gcpPagina"></span>
        <button id="gcpProxima" class="filter-btn">Próxima</button>
      </div>
    </section>`;

  const tabela = gcEl('gcpTabela'), busca = gcEl('gcpBusca'), origem = gcEl('gcpOrigem');
  const corpo = gcEl('gcpCorpo'), aviso = gcEl('gcpAviso');
  const tamanho = 40;
  const rascunhos = new Map();
  const porId = new Map(produtos.map(p => [p.id, p]));
  const buscas = produtos.map(p => peNorm(p.codigo + ' ' + p.descricao));
  const moeda = new Intl.NumberFormat('pt-BR', {style: 'currency', currency: 'BRL', maximumFractionDigits: 4});
  const numero = new Intl.NumberFormat('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 4, useGrouping: false});
  let pagina = 0, gravando = false;

  function linha(produto) {
    const proprio = gcpPrecoEspecifico(produto, tabela.value);
    const valor = proprio === null ? '' : numero.format(proprio);
    const digitado = rascunhos.get(tabela.value + ':' + produto.id) ?? valor;
    const status = !produto.ativo ? ' · Inativo' : !produto.encontrado_ultima_importacao ? ' · Ausente na última importação' : '';
    return `<tr>
      <td>${gcHtml(produto.codigo)}</td>
      <td><strong>${gcHtml(produto.descricao)}</strong> <span class="gc-muted">${gcHtml(produto.unidade_comercial)}${status}</span></td>
      <td>
        <strong>${moeda.format(vpPrecoProduto(produto, tabela.value))}</strong>
        ${proprio === null ? '<small class="gc-muted">Preço padrão</small>' : ''}
      </td>
      <td>
        <div class="fld gcp-edicao">
          <input type="text" inputmode="decimal" autocomplete="off" data-preco="${gcHtml(produto.id)}"
            aria-label="Preço de ${gcHtml(produto.descricao)}" value="${gcHtml(digitado)}"
            placeholder="${numero.format(Number(produto.preco_padrao))}">
          <button class="filter-btn gc-primary"${digitado === valor ? ' disabled' : ''}>Salvar</button>
        </div>
      </td>
    </tr>`;
  }

  function infoMarkup() {
    const atual = catalogo.tabelas.find(t => t.chave === tabela.value);
    const padrao = tabela.value === 'padrao';
    gcEl('gcpMarkupInfo').textContent = padrao ? 'Preço importado do estoque'
      : atual?.markup == null ? 'Markup: manual' : 'Markup: ' + gcpMarkupTexto(atual.markup) + ' sobre o custo';
    gcEl('gcpRecalcular').disabled = padrao || atual?.markup == null;
  }

  function renderizar(indice = 0) {
    const padrao = tabela.value === 'padrao';
    infoMarkup();
    origem.disabled = padrao;
    if (padrao) origem.value = '';
    const termo = peNorm(busca.value);
    const lista = produtos.filter((p, i) => {
      if (termo && !buscas[i].includes(termo)) return false;
      if (!origem.value) return true;
      return (gcpPrecoEspecifico(p, tabela.value) === null) === (origem.value === 'base');
    });
    const paginas = Math.ceil(lista.length / tamanho);
    pagina = Math.max(0, Math.min(indice, paginas - 1));
    const inicio = pagina * tamanho;
    corpo.innerHTML = lista.slice(inicio, inicio + tamanho).map(linha).join('') ||
      '<tr><td class="gc-empty" colspan="4">Nenhum produto encontrado nesta seleção.</td></tr>';
    gcEl('gcpQuantidade').textContent = lista.length.toLocaleString('pt-BR') + (lista.length === 1 ? ' produto' : ' produtos');
    const comMarkup = catalogo.tabelas.find(t => t.chave === tabela.value)?.markup != null;
    gcEl('gcpDica').textContent = 'Enter salva e avança. ' + (padrao
      ? 'A próxima importação de estoque poderá atualizar estes valores.'
      : 'Para voltar ao preço padrão, apague o valor e salve.' +
        (comMarkup ? ' Valores editados aqui serão substituídos pelo markup na próxima importação. Negociações pontuais podem ser feitas no preço de cada venda.' : ''));
    gcEl('gcpRodape').hidden = paginas <= 1;
    gcEl('gcpAnterior').disabled = pagina === 0;
    gcEl('gcpProxima').disabled = pagina >= paginas - 1;
    gcEl('gcpPagina').textContent = `Página ${pagina + 1} de ${paginas}`;
    aviso.textContent = '';
  }

  function focar(indice) {
    const campos = corpo.querySelectorAll('input');
    if (!campos.length) return;
    if (indice >= campos.length && !gcEl('gcpProxima').disabled) {
      renderizar(pagina + 1);
      indice = 0;
    } else if (indice < 0 && pagina > 0) {
      renderizar(pagina - 1);
      indice = tamanho - 1;
    }
    const campo = corpo.querySelectorAll('input')[Math.max(0, indice)];
    campo?.focus();
    campo?.select();
  }

  async function salvar(input, avancar) {
    if (gravando || !vigente()) return;
    const chave = tabela.value;
    const produto = porId.get(input.dataset.preco);
    const indice = input.closest('tr').sectionRowIndex;
    const id = chave + ':' + produto.id;
    if (!rascunhos.has(id)) {
      if (avancar) focar(indice + 1);
      return;
    }
    try {
      const valor = gcpLerValor(input.value, chave);
      gravando = true;
      view.querySelector('section').inert = true;
      aviso.textContent = 'Salvando…';
      await gcpGravarPreco(catalogo, produto, chave, valor);
      if (!vigente()) return;
      rascunhos.delete(id);
      view.querySelector('section').inert = false;
      renderizar(pagina);
      const saiuDoFiltro = origem.value === 'base' && valor !== null || origem.value === 'proprio' && valor === null;
      if (avancar) focar(indice + (saiuDoFiltro ? 0 : 1));
      aviso.textContent = `Preço salvo · ${produto.codigo}`;
    } catch (erro) {
      if (!vigente()) return;
      aviso.textContent = '';
      view.querySelector('section').inert = false;
      gcErro(erro);
      input.focus();
      input.select();
    } finally {
      gravando = false;
    }
  }

  function formulario(editar) {
    if (gravando || !vigente()) return;
    const atual = editar ? catalogo.tabelas.find(t => t.chave === tabela.value) : null;
    gcpEditarTabela(catalogo, atual, (chave, recalculou) => {
      if (!vigente()) return;
      if (recalculou) {
        recarregar(chave, 'Tabela salva e preços recalculados pelo markup.');
        return;
      }
      tabela.innerHTML = gcOpcoesTabelas(chave);
      origem.value = '';
      renderizar();
      aviso.textContent = editar ? 'Tabela atualizada.' : 'Tabela cadastrada.';
    });
  }

  async function recarregar(chave, mensagem) {
    view.querySelector('section').inert = true;
    aviso.textContent = 'Atualizando preços…';
    try {
      const [lista] = await Promise.all([
        gcListar('produtos_estoque',
          'id,loja,codigo,descricao,unidade_comercial,ativo,encontrado_ultima_importacao,custo_unitario,preco_padrao,preco_atacado,preco_revenda,preco_especial',
          q => q.order('descricao')),
        gcCarregarTabelas(true)
      ]);
      if (!vigente()) return;
      produtos.forEach(p => porId.delete(p.id));
      produtos.splice(0, produtos.length, ...lista);
      buscas.splice(0, buscas.length, ...lista.map(p => peNorm(p.codigo + ' ' + p.descricao)));
      lista.forEach(p => porId.set(p.id, p));
      rascunhos.clear();
      tabela.innerHTML = gcOpcoesTabelas(chave);
      renderizar(pagina);
      aviso.textContent = mensagem;
    } catch (erro) {
      if (vigente()) gcErro(erro);
    } finally {
      if (vigente()) view.querySelector('section').inert = false;
    }
  }

  async function recalcular() {
    if (gravando || !vigente()) return;
    const chave = tabela.value;
    const atual = catalogo.tabelas.find(t => t.chave === chave);
    if (chave === 'padrao' || atual?.markup == null) return;
    if (rascunhos.size && !confirm('Há preços digitados e não salvos. Descartar e recalcular?')) return;
    gravando = true;
    try {
      const n = await gcRecalcularPrecos(catalogo.loja, chave);
      if (!vigente()) return;
      await recarregar(chave, n ? `${n.toLocaleString('pt-BR')} preço(s) recalculado(s) com ${gcpMarkupTexto(atual.markup)}.`
        : 'Os preços já correspondem ao markup.');
    } catch (erro) {
      if (vigente()) gcErro(erro);
    } finally {
      gravando = false;
    }
  }

  gcEl('gcpRecalcular').onclick = recalcular;
  gcEl('gcpNova').onclick = () => formulario(false);
  gcEl('gcpRenomear').onclick = () => formulario(true);
  gcEl('gcpAnterior').onclick = () => { renderizar(pagina - 1); focar(0); };
  gcEl('gcpProxima').onclick = () => { renderizar(pagina + 1); focar(0); };
  tabela.onchange = () => { origem.value = ''; renderizar(); };
  origem.onchange = busca.oninput = () => renderizar();
  busca.onkeydown = evento => {
    if (['Enter', 'ArrowDown'].includes(evento.key)) {
      evento.preventDefault();
      focar(0);
    }
  };
  corpo.onclick = evento => {
    if (evento.target.matches('button')) salvar(evento.target.previousElementSibling, false);
  };
  corpo.onfocusin = evento => { if (evento.target.matches('input')) evento.target.select(); };
  corpo.oninput = evento => {
    const input = evento.target, produto = porId.get(input.dataset.preco);
    const id = tabela.value + ':' + produto.id;
    const anterior = gcpPrecoEspecifico(produto, tabela.value);
    const igual = input.value === (anterior === null ? '' : numero.format(anterior));
    if (igual) rascunhos.delete(id);
    else rascunhos.set(id, input.value);
    input.nextElementSibling.disabled = igual;
    aviso.textContent = '';
  };
  corpo.onkeydown = evento => {
    const input = evento.target;
    if (!input.matches('input') || !['Enter', 'ArrowUp', 'ArrowDown'].includes(evento.key)) return;
    evento.preventDefault();
    if (evento.key === 'Enter') salvar(input, true);
    else focar(input.closest('tr').sectionRowIndex + (evento.key === 'ArrowUp' ? -1 : 1));
  };
  renderizar();
}
