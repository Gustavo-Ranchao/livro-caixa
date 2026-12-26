'use strict';

/* ================= TROCA DE ÓLEO DAS MOTOS ================= */

// O aplicativo de computador abre de um arquivo local, por isso o endereço do site é fixo.
const OL_PAGINA = 'https://gustavo-ranchao.github.io/livro-caixa/entregador.html';
const OL_REGISTROS = {km: 'Quilometragem', troca: 'Troca de óleo'};

let olDados = {motos: [], entregadores: [], acessos: new Map()};
let olSequencia = 0;
let olMotoAtual = null;
let olRegistros = [];
let olTimerAvisos = null;

const OL_LOJAS = ['loja1']; // para ligar em Inimutaba, inclua 'loja2'
const OL_FREELANCER = 'freelancer';
const olEl = id => document.getElementById(id);
const olNumero = n => Number(n).toLocaleString('pt-BR');
const olMoto = m => m.modelo + (m.placa ? ' · ' + m.placa : '');
function olHoje() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function olTextoFalta(m) {
  if (m.situacao === 'sem_troca') return 'Sem troca registrada';
  if (m.falta_km < 0) return `Venceu há ${olNumero(-m.falta_km)} km`;
  if (m.falta_km === 0) return 'Trocar agora';
  return `Faltam ${olNumero(m.falta_km)} km`;
}

function olLerInteiro(texto) {
  const limpo = String(texto).replace(/[.\s]/g, '');
  return /^\d{1,6}$/.test(limpo) ? Number(limpo) : null;
}

// Avisos do sininho, das duas lojas: vencidas primeiro.
function olAvisos(motos, lojas) {
  return motos.filter(m => m.situacao === 'vencida' || m.situacao === 'proxima').map(m => ({
    tipo: 'trocaOleo', subtipo: m.loja, dias: m.situacao === 'vencida' ? -1 : 0,
    titulo: `${m.situacao === 'vencida' ? 'Óleo vencido' : 'Troca de óleo próxima'}: ${m.entregador}`,
    detalhe: `${olTextoFalta(m)} • ${olMoto(m)} • ${lojas[m.loja] || m.loja}`
  }));
}

async function olBuscarAvisos() {
  const {data, error} = await sb.from('motos_situacao').select('*').eq('ativa', true);
  if (error) { console.error('Troca de óleo:', error); return []; }
  return olAvisos(data || [], NOMES_LOJA);
}

// O sistema costuma ficar aberto o dia todo: atualiza o número do sininho sem abrir o painel.
function olIniciarAtualizacaoAvisos() {
  olPararAtualizacaoAvisos();
  olTimerAvisos = setInterval(() => { if (!document.hidden) carregarCentralNotificacoes(); }, 10 * 60 * 1000);
}
function olPararAtualizacaoAvisos() { clearInterval(olTimerAvisos); }

async function olAbrirDoAviso(loja) {
  if (loja && loja !== lojaAtual) trocarLoja(loja);
  await mudarViewPrincipal('trocaOleo');
}

function olMostrarErro(id, texto) { olEl(id).textContent = texto; olEl(id).style.display = texto ? 'block' : 'none'; }
function olMensagem(error) {
  if (error.code === '23505') return 'Este entregador já tem uma moto em uso. Desative a outra ou troque o entregador dela.';
  return error.message || String(error);
}

/* ---------- Tela ---------- */

async function olAbrir() {
  const loja = lojaAtual, seq = ++olSequencia;
  olMostrarErro('olErroGeral', '');
  const ligada = OL_LOJAS.includes(loja);
  olEl('olConteudo').style.display = ligada ? '' : 'none';
  olEl('olForaDaLoja').style.display = ligada ? 'none' : 'block';
  if (!ligada) return;
  const [m, f, a] = await Promise.all([
    sb.from('motos_situacao').select('*').eq('loja', loja).order('entregador'),
    sb.from('bh_funcionarios').select('id,nome,cargo,ativo,cpf').eq('loja', loja).order('nome'),
    sb.from('motos_acessos').select('funcionario_id,token,senha_criada_em')
  ]);
  if (seq !== olSequencia) return;
  const erro = m.error || f.error || a.error;
  if (erro) { console.error('Troca de óleo:', erro); olMostrarErro('olErroGeral', 'Não foi possível carregar as motos: ' + erro.message); }
  olDados = {
    motos: erro ? [] : m.data, entregadores: erro ? [] : f.data.filter(x => x.ativo !== false),
    acessos: new Map(erro ? [] : a.data.map(x => [x.funcionario_id, x]))
  };
  olRender();
}

function olRender() {
  const emUso = olDados.motos.filter(m => m.ativa), quantas = s => emUso.filter(m => m.situacao === s).length;
  olEl('olTotal').textContent = emUso.length;
  olEl('olProximas').textContent = quantas('proxima');
  olEl('olVencidas').textContent = quantas('vencida');
  const ordem = {vencida: 0, proxima: 1, sem_troca: 2, ok: 3};
  const lista = (olEl('olMostrarParadas').checked ? olDados.motos : emUso).slice()
    .sort((a, b) => (b.ativa - a.ativa) || (ordem[a.situacao] - ordem[b.situacao]) || a.entregador.localeCompare(b.entregador, 'pt-BR'));
  olEl('olVazio').style.display = lista.length ? 'none' : 'block';
  olEl('olBody').innerHTML = lista.map(m => {
    const id = escapeHtml(m.id), acesso = olDados.acessos.get(m.funcionario_id);
    const estadoAcesso = !m.funcionario_id ? 'A loja lança a quilometragem' : !m.entregador_ativo ? 'Desligado: sem acesso' : !acesso ? 'Link ainda não criado'
      : acesso.senha_criada_em ? 'Já criou a senha' : 'Ainda não criou a senha';
    return `<tr class="${m.ativa ? '' : 'ol-parada'}">
      <td>${escapeHtml(m.entregador)}<small>${estadoAcesso}</small></td>
      <td>${escapeHtml(m.modelo)}<small>${escapeHtml(m.placa || 'Sem placa')}</small></td>
      <td>${m.km_atual === null ? '—' : `${olNumero(m.km_atual)} km<small>em ${fmtData(m.data_km)}</small>`}</td>
      <td>${m.km_troca === null ? '—' : `${olNumero(m.km_troca)} km<small>em ${fmtData(m.data_troca)}</small>`}</td>
      <td>${m.proxima_troca === null ? '—' : olNumero(m.proxima_troca) + ' km'}</td>
      <td>${m.ativa ? `<span class="ol-situacao ${m.situacao}">${olTextoFalta(m)}</span>` : 'Fora de uso'}</td>
      <td style="text-align:right;">
        ${m.ativa && m.funcionario_id && m.entregador_ativo ? `<button type="button" class="filter-btn" onclick="olAbrirLink('${id}')">Link</button>` : ''}
        ${m.ativa ? `<button type="button" class="filter-btn" onclick="olAbrirRegistro('${id}')">Registrar</button>` : ''}
        <button type="button" class="filter-btn" onclick="olAbrirHistorico('${id}')">Histórico</button>
        <button type="button" class="filter-btn" onclick="olAbrirCadastro('${id}')">Editar</button>
      </td>
    </tr>`;
  }).join('');
}

const olAchar = id => olDados.motos.find(m => m.id === id) || null;

/* ---------- Cadastro da moto ---------- */

function olAbrirCadastro(id) {
  const m = olMotoAtual = id ? olAchar(id) : null;
  olEl('olCadTitulo').textContent = m ? 'Editar moto' : 'Cadastrar moto';
  const opcoes = olDados.entregadores.slice();
  if (m && m.funcionario_id && !opcoes.some(f => f.id === m.funcionario_id)) opcoes.push({id: m.funcionario_id, nome: m.entregador + ' (desligado)'});
  // Quem tem cargo de entregador aparece primeiro.
  const entrega = f => /entreg|moto/i.test(f.cargo || '');
  opcoes.sort((a, b) => entrega(b) - entrega(a));
  olEl('olCadEntregador').innerHTML = `<option value="">Selecione</option><option value="${OL_FREELANCER}">Freelancer (sem cadastro)</option>` + opcoes
    .map(f => `<option value="${escapeHtml(f.id)}">${escapeHtml(f.nome)}${f.cargo ? ' — ' + escapeHtml(f.cargo) : ''}</option>`).join('');
  olEl('olCadEntregador').value = m ? m.funcionario_id || OL_FREELANCER : '';
  olEl('olCadModelo').value = m ? m.modelo : '';
  olEl('olCadPlaca').value = m ? m.placa || '' : '';
  olEl('olCadIntervalo').value = m ? m.intervalo_km : 1000;
  olEl('olCadAvisar').value = m ? m.avisar_km : 200;
  olEl('olCadAtiva').checked = m ? m.ativa : true;
  olEl('olCadAtivaLinha').style.display = m ? 'flex' : 'none';
  olEl('olCadInicio').style.display = m ? 'none' : 'block';
  ['olCadKmTroca', 'olCadKmAtual', 'olCadDataTroca'].forEach(c => { olEl(c).value = ''; });
  olEl('olCadDataTroca').max = olHoje();
  olMostrarErro('olCadErro', '');
  olEl('olCadModal').style.display = 'flex';
}
function olFechar(modal) { olEl(modal).style.display = 'none'; }

function olValidarCadastro(d, nova) {
  if (!d.funcionario_id) return 'Selecione o entregador ou Freelancer.';
  if (!d.modelo) return 'Informe o modelo da moto.';
  if (d.intervalo_km === null || d.intervalo_km < 100 || d.intervalo_km > 20000) return 'A troca deve ser entre 100 e 20.000 km.';
  if (d.avisar_km === null || d.avisar_km >= d.intervalo_km) return 'O aviso deve ser menor que o intervalo da troca.';
  if (!nova) return '';
  if (d.km_troca === null || !d.data_troca) return 'Informe a quilometragem e a data da última troca de óleo.';
  if (d.km_atual === null) return 'Informe a quilometragem atual.';
  if (d.km_atual < d.km_troca) return 'A quilometragem atual não pode ser menor que a da última troca.';
  return '';
}

async function olSalvarCadastro() {
  const m = olMotoAtual, valor = id => olEl(id).value.trim();
  const d = {
    funcionario_id: valor('olCadEntregador'), modelo: valor('olCadModelo'), placa: valor('olCadPlaca').toUpperCase() || null,
    intervalo_km: olLerInteiro(valor('olCadIntervalo')), avisar_km: olLerInteiro(valor('olCadAvisar')),
    km_troca: olLerInteiro(valor('olCadKmTroca')), data_troca: valor('olCadDataTroca'), km_atual: olLerInteiro(valor('olCadKmAtual'))
  };
  const falha = olValidarCadastro(d, !m);
  olMostrarErro('olCadErro', falha);
  if (falha) return;
  const btn = olEl('olCadSalvar'), quem = d.funcionario_id === OL_FREELANCER ? null : d.funcionario_id;
  btn.disabled = true;
  const {error} = m
    ? await sb.from('motos').update({funcionario_id: quem, modelo: d.modelo, placa: d.placa,
      intervalo_km: d.intervalo_km, avisar_km: d.avisar_km, ativa: olEl('olCadAtiva').checked}).eq('id', m.id)
    : await sb.rpc('motos_cadastrar', {p_loja: lojaAtual, p_funcionario: quem, p_modelo: d.modelo, p_placa: d.placa,
      p_intervalo: d.intervalo_km, p_avisar: d.avisar_km, p_km_troca: d.km_troca, p_data_troca: d.data_troca, p_km_atual: d.km_atual});
  btn.disabled = false;
  if (error) { olMostrarErro('olCadErro', olMensagem(error)); return; }
  olFechar('olCadModal');
  await olAtualizar();
}

async function olAtualizar() { await olAbrir(); carregarCentralNotificacoes(); }

/* ---------- Link do entregador ---------- */

// Com a senha criada, o link pessoal já cumpriu o papel: vale o endereço comum.
const olEndereco = acesso => OL_PAGINA + (acesso.senha_criada_em ? '' : '#' + acesso.token);

async function olAbrirLink(id) {
  const m = olMotoAtual = olAchar(id);
  if (!m) return;
  const pessoa = olDados.entregadores.find(f => f.id === m.funcionario_id);
  if (!pessoa || String(pessoa.cpf || '').replace(/\D/g, '').length !== 11) {
    alert(`O entregador entra com o CPF. Preencha o CPF de ${m.entregador} em Equipe > Colaboradores e tente de novo.`);
    return;
  }
  if (!olDados.acessos.has(m.funcionario_id) && !await olCriarAcesso(m)) return;
  olRenderLink();
  olEl('olLinkModal').style.display = 'flex';
}

async function olCriarAcesso(m) {
  const {data, error} = await sb.from('motos_acessos').insert({funcionario_id: m.funcionario_id})
    .select('funcionario_id,token,senha_criada_em').single();
  if (error) { alert('Não foi possível criar o link: ' + error.message); return false; }
  olDados.acessos.set(m.funcionario_id, data);
  olRender();
  return true;
}

function olRenderLink() {
  const acesso = olDados.acessos.get(olMotoAtual.funcionario_id);
  olEl('olLinkNome').textContent = olMotoAtual.entregador;
  olEl('olLinkEndereco').value = olEndereco(acesso);
  olEl('olLinkEstado').textContent = acesso.senha_criada_em
    ? 'A senha já foi criada. Agora é só entrar com CPF e senha neste endereço.'
    : 'Este link é pessoal: com ele, o entregador confirma o CPF e cria a senha. Depois, entra com CPF e senha.';
  olEl('olLinkCopiar').textContent = 'Copiar link';
}

async function olCopiarLink() {
  const campo = olEl('olLinkEndereco');
  try { await navigator.clipboard.writeText(campo.value); }
  catch (e) { campo.select(); document.execCommand('copy'); }
  olEl('olLinkCopiar').textContent = 'Link copiado';
}

function olEnviarWhatsapp() {
  const criou = olDados.acessos.get(olMotoAtual.funcionario_id).senha_criada_em;
  const texto = `Olá! Informe aqui a quilometragem da moto e a troca de óleo: ${olEl('olLinkEndereco').value}\n`
    + (criou ? 'Entre com o seu CPF e a sua senha.' : 'No primeiro acesso, confirme o seu CPF e crie a sua senha. Não repasse este link.');
  window.open('https://wa.me/?text=' + encodeURIComponent(texto), '_blank', 'noopener');
}

async function olNovoLink() {
  const m = olMotoAtual;
  if (!confirm(`Criar um novo link para ${m.entregador}? O link e a senha atuais param de funcionar.`)) return;
  const {error} = await sb.from('motos_acessos').delete().eq('funcionario_id', m.funcionario_id);
  if (error) { alert('Não foi possível trocar o link: ' + error.message); return; }
  olDados.acessos.delete(m.funcionario_id);
  if (await olCriarAcesso(m)) olRenderLink(); else { olFechar('olLinkModal'); olRender(); }
}

/* ---------- Registro feito pela loja ---------- */

function olAbrirRegistro(id) {
  const m = olMotoAtual = olAchar(id);
  if (!m) return;
  olEl('olRegNome').textContent = `${m.entregador} · ${olMoto(m)}`;
  olEl('olRegTipo').value = 'km';
  olEl('olRegQuem').innerHTML = (m.funcionario_id ? `<option value="">${escapeHtml(m.entregador)}</option>` : '')
    + `<option value="${OL_FREELANCER}">Freelancer</option>`;
  olEl('olRegFreelancer').value = '';
  olEl('olRegFoto').value = '';
  olAjustarRegistro();
  olEl('olRegData').value = olEl('olRegData').max = olHoje();
  olEl('olRegKm').value = '';
  olMostrarErro('olRegErro', '');
  olEl('olRegModal').style.display = 'flex';
}

function olAjustarRegistro() {
  olEl('olRegNomeLinha').style.display = olEl('olRegQuem').value === OL_FREELANCER ? '' : 'none';
  olEl('olRegFotoLinha').style.display = olEl('olRegTipo').value === 'troca' ? '' : 'none';
}

async function olEnviarFoto(moto, data, arquivo) {
  const foto = await compactarFotoProduto(arquivo);
  if (foto.tipo !== 'image/jpeg') throw new Error('a imagem não pôde ser lida. Escolha outra.');
  const caminho = `${moto.id}/${data}_${crypto.randomUUID()}.jpg`;
  const {error} = await sb.storage.from('motos-painel').upload(caminho, foto.blob, {contentType: foto.tipo, upsert: false});
  if (error) throw error;
  return caminho;
}

async function olSalvarRegistro() {
  const m = olMotoAtual, tipo = olEl('olRegTipo').value, data = olEl('olRegData').value, km = olLerInteiro(olEl('olRegKm').value);
  const falha = !data ? 'Informe a data.' : km === null ? 'Informe a quilometragem só com números.'
    : tipo === 'troca' && !olEl('olRegFoto').files[0] ? 'Escolha a foto do painel da moto.' : '';
  olMostrarErro('olRegErro', falha);
  if (falha) return;
  const btn = olEl('olRegSalvar');
  btn.disabled = true;
  const freelancer = olEl('olRegQuem').value === OL_FREELANCER ? olEl('olRegFreelancer').value.trim() || 'Freelancer' : null;
  const arquivo = tipo === 'troca' ? olEl('olRegFoto').files[0] : null;
  let foto = null;
  try {
    if (arquivo) foto = await olEnviarFoto(m, data, arquivo);
    const {error} = await sb.from('motos_leituras').insert({moto_id: m.id, freelancer, tipo, data, km, foto_caminho: foto});
    if (error) throw error;
  } catch (e) {
    if (foto) await sb.storage.from('motos-painel').remove([foto]);
    olMostrarErro('olRegErro', 'Não foi possível salvar: ' + (e.message || e));
    return;
  } finally { btn.disabled = false; }
  olFechar('olRegModal');
  await olAtualizar();
}

/* ---------- Histórico ---------- */

async function olAbrirHistorico(id) {
  const m = olMotoAtual = olAchar(id);
  if (!m) return;
  olEl('olHistNome').textContent = olMoto(m);
  olEl('olHistLista').textContent = 'Carregando…';
  olEl('olHistModal').style.display = 'flex';
  await olCarregarHistorico();
}

function olQuemRodou(r) {
  const nome = r.freelancer ? (r.freelancer === 'Freelancer' ? r.freelancer : 'Freelancer: ' + r.freelancer)
    : (r.bh_funcionarios || {}).nome || 'Freelancer';
  return r.origem === 'entregador' ? nome : nome + ' (lançado pela loja)';
}

async function olCarregarHistorico() {
  const m = olMotoAtual;
  const {data, error} = await sb.from('motos_leituras').select('*, bh_funcionarios(nome)').eq('moto_id', m.id)
    .order('data', {ascending: false}).order('km', {ascending: false}).limit(200);
  if (m !== olMotoAtual) return;
  if (error) { olEl('olHistLista').textContent = 'Não foi possível carregar: ' + error.message; return; }
  olRegistros = data;
  olEl('olHistLista').innerHTML = data.map(r => {
    const id = escapeHtml(r.id), quem = olQuemRodou(r);
    return `<div class="ol-registro"><div><strong>${r.tipo === 'troca' ? '🛢️ ' : ''}${OL_REGISTROS[r.tipo]}: ${olNumero(r.km)} km</strong>
      <small>${fmtData(r.data)} · ${escapeHtml(quem)}</small></div><div>
      ${r.foto_caminho ? `<button type="button" class="filter-btn" onclick="olVerFoto('${id}')">Ver foto</button>` : ''}
      <button type="button" class="iconbtn del" title="Excluir registro" aria-label="Excluir registro" onclick="olExcluirRegistro('${id}')">✕</button></div></div>`;
  }).join('') || 'Nenhum registro.';
}

async function olVerFoto(id) {
  const r = olRegistros.find(x => x.id === id);
  const {data, error} = await sb.storage.from('motos-painel').createSignedUrl(r.foto_caminho, 600);
  if (error || !data) { alert('Não foi possível abrir a foto.'); return; }
  window.open(data.signedUrl, '_blank', 'noopener');
}

async function olExcluirRegistro(id) {
  const r = olRegistros.find(x => x.id === id);
  if (!confirm(`Excluir ${OL_REGISTROS[r.tipo].toLowerCase()} de ${olNumero(r.km)} km, em ${fmtData(r.data)}?${r.foto_caminho ? ' A foto também será apagada.' : ''}`)) return;
  const {error} = await sb.from('motos_leituras').delete().eq('id', id);
  if (error) { alert('Não foi possível excluir: ' + error.message); return; }
  if (r.foto_caminho) await sb.storage.from('motos-painel').remove([r.foto_caminho]);
  await olCarregarHistorico();
  await olAtualizar();
}
