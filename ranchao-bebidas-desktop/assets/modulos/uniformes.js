'use strict';

/* ================= UNIFORMES (CAMISETAS) ================= */

const UN_MODELOS = {
  manga_longa: {nome: 'Blusa manga longa', valor: 65},
  gola_redonda: {nome: 'Gola redonda (manga curta)', valor: 55}
};
const UN_BAIXAS = {
  devolucao: 'Devolvida', sem_cobranca: 'Gasta ou perdida, sem cobrança', desconto: 'Descontada no acerto'
};
const UN_TAMANHOS = ['PP', 'P', 'M', 'G', 'GG', 'XG'];
const UN_CNPJ_CURVELO = '39.741.106/0001-81';

let unDados = {funcionarios: [], entregas: [], baixas: [], empresa: null};
let unBaixaAtual = null;
let unHistoricoId = null;
let unSequencia = 0;

const unEl = id => document.getElementById(id);
const unPlural = n => n + (n === 1 ? ' camiseta' : ' camisetas');
const unModelo = modelo => (UN_MODELOS[modelo] || {nome: modelo}).nome;
function unHoje() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Entregas com o que ainda não voltou, da mais antiga para a mais nova.
function unComPendencia(entregas, baixas) {
  const usadas = new Map();
  baixas.forEach(b => usadas.set(b.entrega_id, (usadas.get(b.entrega_id) || 0) + Number(b.quantidade)));
  return entregas.map(e => ({...e, pendente: Number(e.quantidade) - (usadas.get(e.id) || 0)}))
    .sort((a, b) => String(a.data_entrega).localeCompare(String(b.data_entrega)));
}

function unTotais(entregas) {
  const t = {quantidade: 0, manga_longa: 0, gola_redonda: 0, centavos: 0};
  entregas.forEach(e => {
    t.quantidade += e.pendente;
    t[e.modelo] += e.pendente;
    t.centavos += e.pendente * Math.round(Number(e.valor_unitario) * 100);
  });
  return {quantidade: t.quantidade, manga_longa: t.manga_longa, gola_redonda: t.gola_redonda, valor: t.centavos / 100};
}

function unResumoPorColaborador(funcionarios, entregas, baixas) {
  const lista = unComPendencia(entregas, baixas);
  return funcionarios.map(f => {
    const minhas = lista.filter(e => String(e.funcionario_id) === String(f.id));
    return {funcionario: f, entregas: minhas.length, ...unTotais(minhas)};
  });
}

function unDescreverItens(itens) {
  return itens.map(i => `${i.quantidade} ${unModelo(i.modelo)}${i.tamanho ? ' (' + i.tamanho + ')' : ''}`).join(', ');
}

/* ---------- Tela ---------- */

async function unBuscar(loja) {
  const [f, e, c] = await Promise.all([
    sb.from('bh_funcionarios').select('*').eq('loja', loja).order('nome'),
    sb.from('uniformes_entregas').select('*').eq('loja', loja),
    sb.from('recibos_configuracoes').select('*').eq('loja', loja).maybeSingle()
  ]);
  if (f.error || e.error) throw f.error || e.error;
  const b = await sb.from('uniformes_baixas').select('*').eq('loja', loja);
  if (b.error) throw b.error;
  return {funcionarios: f.data || [], entregas: e.data || [], baixas: b.data || [], empresa: c.data || null};
}

async function unAbrir() {
  const loja = lojaAtual, seq = ++unSequencia;
  const erro = unEl('unErroGeral');
  erro.style.display = 'none';
  let dados;
  try {
    dados = await unBuscar(loja);
  } catch (e) {
    if (seq !== unSequencia) return;
    console.error('Uniformes:', e);
    unDados = {funcionarios: [], entregas: [], baixas: [], empresa: null};
    erro.textContent = 'Não foi possível carregar os uniformes: ' + (e.message || e);
    erro.style.display = 'block';
    unPreencherColaboradores();
    unRender();
    return;
  }
  if (seq !== unSequencia) return;
  unDados = dados;
  unPreencherColaboradores();
  if (!unEl('unData').value) unEl('unData').value = unHoje();
  if (!unEl('unLinhas').children.length) unAdicionarLinha();
  if (!unEl('unResponsavel').value) {
    const ultima = [...dados.entregas].sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)))[0];
    unEl('unResponsavel').value = (ultima && ultima.responsavel) || '';
  }
  unRender();
  unAtualizarTermo();
}

function unPreencherColaboradores() {
  const sel = unEl('unColaborador'), atual = sel.value;
  sel.innerHTML = '<option value="">Selecione</option>' + unDados.funcionarios.filter(f => f.ativo !== false)
    .map(f => `<option value="${escapeHtml(f.id)}">${escapeHtml(f.nome)}</option>`).join('');
  sel.value = atual;
  if (sel.selectedIndex < 0) sel.value = '';
}

function unRender() {
  const resumo = unResumoPorColaborador(unDados.funcionarios, unDados.entregas, unDados.baixas);
  const inativo = r => r.funcionario.ativo === false;
  const soma = (lista, campo) => lista.reduce((t, r) => t + Math.round(r[campo] * 100), 0) / 100;
  const ativos = resumo.filter(r => !inativo(r)), saidas = resumo.filter(r => inativo(r) && r.quantidade > 0);
  unEl('unTotalAtivos').textContent = soma(ativos, 'quantidade');
  unEl('unTotalSaidas').textContent = soma(saidas, 'quantidade');
  unEl('unValorSaidas').textContent = brl(soma(saidas, 'valor'));

  const filtro = unEl('unFiltro').value;
  const lista = resumo.filter(r => filtro === 'todos' ? (r.entregas > 0 || !inativo(r))
    : filtro === 'saidas' ? (inativo(r) && r.quantidade > 0) : r.quantidade > 0)
    .sort((a, b) => (inativo(b) - inativo(a)) || a.funcionario.nome.localeCompare(b.funcionario.nome, 'pt-BR'));
  unEl('unVazio').style.display = lista.length ? 'none' : 'block';
  unEl('unBody').innerHTML = lista.map(r => {
    const f = r.funcionario, id = escapeHtml(f.id);
    const situacao = !inativo(r) ? '<span style="color:var(--green);font-weight:600;">Ativo</span>'
      : `<span style="color:var(--rust);font-weight:600;">Desligado${f.data_desligamento ? ' em ' + fmtData(f.data_desligamento) : ''}</span>`;
    return `<tr>
      <td class="contato" title="${escapeHtml(f.nome)}">${escapeHtml(f.nome)}</td>
      <td data-rotulo="Situação">${situacao}</td>
      <td data-rotulo="Manga longa" style="text-align:right;">${r.manga_longa}</td>
      <td data-rotulo="Gola redonda" style="text-align:right;">${r.gola_redonda}</td>
      <td data-rotulo="Falta devolver" style="text-align:right;font-weight:700;">${r.quantidade}</td>
      <td class="valor" data-rotulo="Valor">${brl(r.valor)}</td>
      <td style="text-align:right;">
        ${r.quantidade ? `<button type="button" class="filter-btn" onclick="unAbrirBaixa('${id}')">Dar baixa</button>` : ''}
        ${r.entregas ? `<button type="button" class="filter-btn" onclick="unAbrirHistorico('${id}')">Histórico</button>` : ''}
      </td>
    </tr>`;
  }).join('');
}

/* ---------- Nova entrega e termo ---------- */

function unAdicionarLinha() {
  const linha = document.createElement('div');
  linha.className = 'un-linha';
  linha.innerHTML = `
    <div class="fld"><label>Modelo</label><select data-un="modelo" onchange="unTrocarModelo(this)">${Object.entries(UN_MODELOS)
      .map(([k, m]) => `<option value="${k}">${m.nome}</option>`).join('')}</select></div>
    <div class="fld"><label>Tamanho</label><select data-un="tamanho" onchange="unAtualizarTermo()"><option value="">—</option>${UN_TAMANHOS
      .map(t => `<option>${t}</option>`).join('')}</select></div>
    <div class="fld"><label>Quantidade</label><input data-un="quantidade" type="number" min="1" step="1" value="1" oninput="unAtualizarTermo()"></div>
    <div class="fld"><label>Valor de cada (R$)</label><input data-un="valor" type="number" min="0" step="0.01" value="${UN_MODELOS.manga_longa.valor.toFixed(2)}"></div>
    <button type="button" class="iconbtn del" title="Remover linha" onclick="unRemoverLinha(this)">✕</button>`;
  unEl('unLinhas').appendChild(linha);
  unAtualizarTermo();
}

function unRemoverLinha(botao) {
  if (unEl('unLinhas').children.length > 1) botao.closest('.un-linha').remove();
  unAtualizarTermo();
}

function unTrocarModelo(select) {
  select.closest('.un-linha').querySelector('[data-un="valor"]').value = UN_MODELOS[select.value].valor.toFixed(2);
  unAtualizarTermo();
}

function unFormulario() {
  return {
    funcionario: unDados.funcionarios.find(f => String(f.id) === unEl('unColaborador').value) || null,
    data: unEl('unData').value,
    responsavel: unEl('unResponsavel').value.trim(),
    observacao: unEl('unObservacao').value.trim(),
    itens: [...unEl('unLinhas').children].map(l => {
      const campo = nome => l.querySelector(`[data-un="${nome}"]`).value;
      return {modelo: campo('modelo'), tamanho: campo('tamanho') || null,
        quantidade: Number(campo('quantidade')), valor_unitario: campo('valor') === '' ? NaN : Number(campo('valor'))};
    })
  };
}

function unValidarEntrega(d) {
  if (!d.funcionario) return 'Selecione o colaborador.';
  if (!d.data) return 'Informe a data da entrega.';
  if (!d.itens.length || d.itens.some(i => !Number.isInteger(i.quantidade) || i.quantidade < 1)) return 'Informe uma quantidade inteira, a partir de 1.';
  if (d.itens.some(i => !Number.isFinite(i.valor_unitario) || i.valor_unitario < 0)) return 'Informe o valor de cada camiseta.';
  return '';
}

// Curvelo usa os dizeres da folha original; a outra loja usa o cadastro em Empresa.
function unEmpresaTermo(cfg) {
  if (!cfg || !cfg.empresa_cnpj || cfg.empresa_cnpj === UN_CNPJ_CURVELO) {
    return {nome: 'Ranchão Distribuidora Ltda.', cnpj: UN_CNPJ_CURVELO,
      endereco: 'Avenida Bias Fortes, nº 1125, Vila de Lourdes — Curvelo/MG', local: 'Curvelo/MG'};
  }
  const cidade = String(cfg.cidade || '').toLowerCase().replace(/(^|\s)\S/g, l => l.toUpperCase());
  const local = [cidade, cfg.estado || 'MG'].filter(Boolean).join('/');
  return {nome: cfg.empresa_razao_social || cfg.empresa_nome_fantasia || '', cnpj: cfg.empresa_cnpj,
    endereco: [cfg.empresa_endereco, local].filter(Boolean).join(' — '), local};
}

function unMontarTermo(d, cfg) {
  const empresa = unEmpresaTermo(cfg), f = d.funcionario || {}, branco = '___________________________';
  const quantidade = d.itens.reduce((t, i) => t + (Number(i.quantidade) || 0), 0);
  return {
    empresa,
    titulo: 'TERMO DE ENTREGA E RESPONSABILIDADE DE USO DE UNIFORME',
    paragrafos: [
      `Pelo presente termo, declaro, na qualidade de colaborador(a) da ${empresa.nome}, ter recebido da empresa os uniformes descritos abaixo, destinados exclusivamente ao uso durante o desempenho de minhas atividades profissionais na empresa.`,
      'Declaro estar ciente de que sou responsável pela guarda e conservação dos uniformes recebidos e que, em caso de desligamento da empresa, comprometo-me a devolver todas as peças entregues, em bom estado de conservação, salvo os desgastes naturais decorrentes do uso normal.',
      'Estou ciente de que, caso não devolva os uniformes no momento da rescisão, a empresa poderá realizar o desconto proporcional no acerto rescisório, conforme previsto na legislação trabalhista vigente.'
    ],
    colaborador: [
      ['Nome completo', f.nome || branco], ['CPF', f.cpf || branco], ['Cargo', f.cargo || branco],
      ['Data de admissão', f.data_admissao ? fmtData(f.data_admissao) : '____/____/________']
    ],
    uniformes: [
      ['Data da Entrega', d.data ? fmtData(d.data) : branco], ['Quantidade', quantidade ? String(quantidade) : branco],
      ['Tipo de Uniforme', d.itens.length ? unDescreverItens(d.itens) : branco],
      ['Responsável pela Entrega', d.responsavel || branco]
    ],
    observacao: d.observacao || '',
    localData: empresa.local + ', ' + (d.data ? dataPorExtensoRecibo(d.data) : '____ de ___________________ de _______')
  };
}

function unAtualizarTermo() {
  const d = unFormulario(), t = unMontarTermo(d, unDados.empresa), f = d.funcionario;
  const faltam = f ? [['CPF', f.cpf], ['cargo', f.cargo], ['data de admissão', f.data_admissao]].filter(x => !x[1]).map(x => x[0]) : [];
  unEl('unAvisoCadastro').textContent = faltam.length
    ? `Falta no cadastro: ${faltam.join(', ')}. Preencha em Colaboradores ou o termo sai em branco nesses campos.` : '';
  const campos = lista => lista.map(([r, v]) => `<div><strong>${r}:</strong> ${escapeHtml(v)}</div>`).join('');
  unEl('unPrevia').innerHTML = `
    <div style="text-align:center;"><strong>${escapeHtml(t.empresa.nome.toUpperCase())}</strong><br>CNPJ: ${escapeHtml(t.empresa.cnpj)}<br>${escapeHtml(t.empresa.endereco)}</div>
    <p style="text-align:center;"><strong>${t.titulo}</strong></p>
    ${t.paragrafos.map(p => `<p>${escapeHtml(p)}</p>`).join('')}
    <p><strong>Dados do Colaborador</strong></p>${campos(t.colaborador)}
    <p><strong>Uniformes Recebidos</strong></p>${campos(t.uniformes)}
    <p><strong>Observações:</strong> ${escapeHtml(t.observacao)}</p>
    <p>${escapeHtml(t.localData)}</p>`;
}

function unGerarTermoPdf(d) {
  if (!window.jspdf || !window.jspdf.jsPDF) { alert('Não foi possível carregar o recurso de PDF.'); return; }
  const t = unMontarTermo(d, unDados.empresa), doc = new window.jspdf.jsPDF({unit: 'mm', format: 'a4'});
  const x = 22, largura = 166;
  let y = 22;
  const texto = (conteudo, negrito, alinhar) => {
    doc.setFont('helvetica', negrito ? 'bold' : 'normal');
    const linhas = doc.splitTextToSize(conteudo, largura);
    doc.text(linhas, alinhar === 'center' ? 105 : x, y, {align: alinhar || 'left', lineHeightFactor: 1.4});
    y += linhas.length * doc.getFontSize() * 0.3528 * 1.4;
  };
  const campos = lista => lista.forEach(([rotulo, valor]) => {
    doc.setFont('helvetica', 'bold');
    doc.text(rotulo + ':', x, y);
    const recuo = doc.getTextWidth(rotulo + ': ') + 1;
    doc.setFont('helvetica', 'normal');
    const linhas = doc.splitTextToSize(String(valor), largura - recuo);
    doc.text(linhas, x + recuo, y, {lineHeightFactor: 1.4});
    y += Math.max(1, linhas.length) * 5.4 + 1;
  });
  doc.setFontSize(12); texto(t.empresa.nome.toUpperCase(), true, 'center');
  doc.setFontSize(10); texto('CNPJ: ' + t.empresa.cnpj, false, 'center'); texto(t.empresa.endereco, false, 'center');
  y += 8; doc.setFontSize(13); texto(t.titulo, true, 'center');
  y += 5; doc.setFontSize(10.5);
  t.paragrafos.forEach(p => { texto(p); y += 3; });
  y += 3; texto('Dados do Colaborador', true); y += 2; campos(t.colaborador);
  y += 4; texto('Uniformes Recebidos', true); y += 2; campos(t.uniformes);
  y += 4; campos([['Observações', t.observacao || ' ']]);
  y = Math.max(y + 12, 215);
  texto(t.localData, false);
  y += 20;
  doc.setDrawColor(80); doc.line(x, y, 98, y); doc.line(112, y, 188, y);
  doc.setFontSize(9.5);
  doc.text('Assinatura do Colaborador', 60, y + 5, {align: 'center'});
  doc.text('Assinatura do Responsável (RH/Setor)', 150, y + 5, {align: 'center'});
  const nome = String((d.funcionario && d.funcionario.nome) || 'colaborador').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  doc.save(`termo-uniforme-${nome}-${d.data || unHoje()}.pdf`);
}

async function unSalvarEntrega() {
  const d = unFormulario(), erro = unEl('unErro'), falha = unValidarEntrega(d);
  erro.textContent = falha;
  erro.style.display = falha ? 'block' : 'none';
  if (falha) return;
  const btn = unEl('unSalvar'), termo = crypto.randomUUID();
  btn.disabled = true; btn.textContent = 'Salvando…';
  const {error} = await sb.from('uniformes_entregas').insert(d.itens.map(i => ({
    ...i, termo_id: termo, loja: d.funcionario.loja, funcionario_id: d.funcionario.id, data_entrega: d.data,
    responsavel: d.responsavel || null, observacao: d.observacao || null
  })));
  btn.disabled = false; btn.textContent = 'Salvar e gerar termo';
  if (error) { erro.textContent = 'Erro ao salvar: ' + error.message; erro.style.display = 'block'; return; }
  unGerarTermoPdf(d);
  unEl('unColaborador').value = '';
  unEl('unObservacao').value = '';
  unEl('unLinhas').innerHTML = '';
  await unAbrir();
}

/* ---------- Baixa: devolução, perda ou desconto ---------- */

async function unBuscarDoColaborador(id) {
  const f = await sb.from('bh_funcionarios').select('*').eq('id', id).single();
  if (f.error) throw f.error;
  const e = await sb.from('uniformes_entregas').select('*').eq('funcionario_id', id);
  if (e.error) throw e.error;
  let baixas = [];
  if (e.data.length) {
    const b = await sb.from('uniformes_baixas').select('*').in('entrega_id', e.data.map(x => x.id));
    if (b.error) throw b.error;
    baixas = b.data;
  }
  return {funcionario: f.data, pendentes: unComPendencia(e.data, baixas).filter(x => x.pendente > 0)};
}

async function unAbrirBaixa(id, aoSalvar) {
  let dados;
  try { dados = await unBuscarDoColaborador(id); } catch (e) { alert('Não foi possível carregar as camisetas: ' + (e.message || e)); return; }
  if (!dados.pendentes.length) { alert('Não há camisetas pendentes para este colaborador.'); return; }
  unBaixaAtual = {...dados, aoSalvar};
  unEl('unBaixaNome').textContent = dados.funcionario.nome;
  // O desconto no acerto só existe depois do desligamento.
  unEl('unBaixaTipo').innerHTML = Object.entries(UN_BAIXAS).filter(([k]) => k !== 'desconto' || dados.funcionario.ativo === false)
    .map(([k, nome]) => `<option value="${k}">${nome}</option>`).join('');
  unEl('unBaixaData').value = unHoje();
  unEl('unBaixaObs').value = '';
  unEl('unBaixaErro').style.display = 'none';
  unEl('unBaixaLinhas').innerHTML = dados.pendentes.map(e => `
    <div class="un-baixa-linha"><span>${escapeHtml(unModelo(e.modelo))}${e.tamanho ? ' (' + escapeHtml(e.tamanho) + ')' : ''}<small>Entregue em ${fmtData(e.data_entrega)} · ${brl(e.valor_unitario)} cada</small></span>
      <label><input type="number" min="0" max="${e.pendente}" step="1" value="${e.pendente}" data-entrega="${escapeHtml(e.id)}" oninput="unTotalBaixa()"> de ${e.pendente}</label></div>`).join('');
  unTotalBaixa();
  unEl('unBaixaModal').style.display = 'flex';
}

function unFecharBaixa() { unEl('unBaixaModal').style.display = 'none'; unBaixaAtual = null; }

function unItensBaixa() {
  return [...unEl('unBaixaLinhas').querySelectorAll('input')].map(i => ({
    entrega: unBaixaAtual.pendentes.find(e => String(e.id) === i.dataset.entrega), quantidade: Number(i.value)
  }));
}

function unTotalBaixa() {
  const itens = unItensBaixa().filter(i => i.quantidade > 0);
  const t = unTotais(itens.map(i => ({...i.entrega, pendente: i.quantidade})));
  unEl('unBaixaTotal').textContent = `${unPlural(t.quantidade)} · ${brl(t.valor)}`;
}

async function unSalvarBaixa() {
  const atual = unBaixaAtual, erro = unEl('unBaixaErro'), data = unEl('unBaixaData').value;
  if (!atual) return;
  const itens = unItensBaixa(), escolhidos = itens.filter(i => i.quantidade !== 0);
  let falha = '';
  if (itens.some(i => !Number.isInteger(i.quantidade) || i.quantidade < 0 || i.quantidade > i.entrega.pendente)) falha = 'Confira as quantidades: não podem passar do que está pendente.';
  else if (!escolhidos.length) falha = 'Informe a quantidade de pelo menos uma camiseta.';
  else if (!data) falha = 'Informe a data.';
  else if (escolhidos.some(i => data < i.entrega.data_entrega)) falha = 'A data não pode ser anterior à entrega.';
  erro.textContent = falha;
  erro.style.display = falha ? 'block' : 'none';
  if (falha) return;
  const btn = unEl('unBaixaSalvar');
  btn.disabled = true;
  const {error} = await sb.from('uniformes_baixas').insert(escolhidos.map(i => ({
    entrega_id: i.entrega.id, tipo: unEl('unBaixaTipo').value, quantidade: i.quantidade,
    data_baixa: data, observacao: unEl('unBaixaObs').value.trim() || null
  })));
  btn.disabled = false;
  if (error) { erro.textContent = 'Erro ao salvar: ' + error.message; erro.style.display = 'block'; return; }
  unFecharBaixa();
  if (atual.aoSalvar) atual.aoSalvar();
  if (viewAtual === 'uniformes') await unAbrir();
}

/* ---------- Histórico ---------- */

function unAbrirHistorico(id) {
  unHistoricoId = id;
  unRenderHistorico();
  unEl('unHistoricoModal').style.display = 'flex';
}

function unFecharHistorico() { unEl('unHistoricoModal').style.display = 'none'; unHistoricoId = null; }

function unRenderHistorico() {
  const f = unDados.funcionarios.find(x => String(x.id) === String(unHistoricoId));
  if (!f) { unFecharHistorico(); return; }
  unEl('unHistoricoNome').textContent = f.nome;
  const entregas = unComPendencia(unDados.entregas.filter(e => String(e.funcionario_id) === String(f.id)), unDados.baixas);
  const termos = new Map();
  entregas.forEach(e => termos.set(e.termo_id, [...(termos.get(e.termo_id) || []), e]));
  unEl('unHistoricoLista').innerHTML = [...termos.values()].reverse().map(itens => {
    const p = itens[0], ids = new Set(itens.map(i => i.id)), termo = escapeHtml(p.termo_id);
    const baixas = unDados.baixas.filter(b => ids.has(b.entrega_id)).sort((a, b) => String(a.data_baixa).localeCompare(String(b.data_baixa)));
    return `<div class="un-termo">
      <div class="un-termo-topo"><strong>Entrega de ${fmtData(p.data_entrega)}</strong><span>
        <button type="button" class="filter-btn" onclick="unReimprimir('${termo}')">Termo em PDF</button>
        ${baixas.length ? '' : `<button type="button" class="filter-btn" onclick="unExcluirTermo('${termo}')">Excluir</button>`}</span></div>
      <div>${escapeHtml(unDescreverItens(itens))}</div>
      <small>${p.responsavel ? 'Entregue por ' + escapeHtml(p.responsavel) + '. ' : ''}Falta devolver: ${unTotais(itens).quantidade}.</small>
      ${baixas.map(b => `<div class="un-termo-baixa"><span>${fmtData(b.data_baixa)} · ${b.quantidade} ${escapeHtml(unModelo(itens.find(i => i.id === b.entrega_id).modelo))} · ${UN_BAIXAS[b.tipo]}${b.observacao ? ' · ' + escapeHtml(b.observacao) : ''}</span>
        <button type="button" class="filter-btn" onclick="unDesfazerBaixa('${escapeHtml(b.id)}')">Desfazer</button></div>`).join('')}
    </div>`;
  }).join('') || '<div class="empty">Nenhuma entrega registrada.</div>';
}

function unReimprimir(termoId) {
  const itens = unDados.entregas.filter(e => e.termo_id === termoId), p = itens[0];
  if (!p) return;
  unGerarTermoPdf({funcionario: unDados.funcionarios.find(f => String(f.id) === String(p.funcionario_id)),
    data: p.data_entrega, responsavel: p.responsavel, observacao: p.observacao, itens});
}

async function unExcluirTermo(termoId) {
  if (!confirm('Excluir esta entrega? Use só se ela foi lançada por engano.')) return;
  const {error} = await sb.from('uniformes_entregas').delete().eq('termo_id', termoId);
  if (error) { alert('Não foi possível excluir: ' + error.message); return; }
  await unAbrir();
  unRenderHistorico();
}

async function unDesfazerBaixa(id) {
  if (!confirm('Desfazer esta baixa? As camisetas voltam a constar como pendentes.')) return;
  const {error} = await sb.from('uniformes_baixas').delete().eq('id', id);
  if (error) { alert('Não foi possível desfazer: ' + error.message); return; }
  await unAbrir();
  unRenderHistorico();
}

/* ---------- Aviso no desligamento (só mostra, não lança desconto) ---------- */

async function unAvisarDesligamento(id) {
  const caixa = unEl('inativarFuncUniformes');
  const mesmo = () => String(alterarSituacaoColabId) === String(id) && !alterarSituacaoColabAtivar;
  caixa.style.display = 'block';
  caixa.textContent = 'Conferindo camisetas…';
  let pendentes;
  try {
    pendentes = (await unBuscarDoColaborador(id)).pendentes;
  } catch (e) {
    console.error('Uniformes no desligamento:', e);
    if (mesmo()) caixa.textContent = 'Não foi possível conferir as camisetas. Veja em Equipe > Uniformes.';
    return;
  }
  if (!mesmo()) return;
  if (!pendentes.length) { caixa.textContent = 'Nenhuma camiseta pendente de devolução.'; return; }
  const t = unTotais(pendentes);
  caixa.innerHTML = `<strong>Falta devolver ${unPlural(t.quantidade)}</strong>
    ${pendentes.map(e => `<div>${e.pendente} × ${escapeHtml(unModelo(e.modelo))}${e.tamanho ? ' (' + escapeHtml(e.tamanho) + ')' : ''} · ${brl(e.pendente * Number(e.valor_unitario))}</div>`).join('')}
    <div style="margin-top:6px;">Desconto se não devolver: <strong>${brl(t.valor)}</strong></div>
    <small>O sistema só mostra o valor. Nada é lançado na folha.</small><br>
    <button type="button" class="filter-btn" style="margin-top:8px;">Registrar devolução</button>`;
  caixa.querySelector('button').addEventListener('click', () => unAbrirBaixa(id, () => { if (mesmo()) unAvisarDesligamento(id); }));
}
