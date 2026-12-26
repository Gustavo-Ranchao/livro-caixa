'use strict';

/* Tela do entregador: entra com CPF e senha e só conversa com a função "entregador-moto". */

const SERVICO = 'https://qgpkswienjhfkbipiwio.supabase.co/functions/v1/entregador-moto';
const SALTO_KM = 500; // acima disso, pede confirmação: costuma ser número digitado errado
const el = id => document.getElementById(id);
const numero = n => Number(n).toLocaleString('pt-BR');
const dataBr = d => d.split('-').reverse().join('/');

let token = '', criarSenha = false, painel = null, foto = null;

function textoSituacao(moto) {
  const falta = moto.falta_km;
  const proxima = `Trocar com ${numero(moto.proxima_troca)} km. A moto está com ${numero(moto.km_atual)} km.`;
  if (moto.situacao === 'sem_troca') return {titulo: 'Sem troca de óleo registrada', detalhe: 'Fale com a loja.'};
  if (moto.situacao === 'vencida') {
    return {titulo: 'O óleo venceu. Tem que trocar!', detalhe: falta < 0 ? `Já passou ${numero(-falta)} km. ${proxima}` : proxima};
  }
  return {titulo: `Faltam ${numero(falta)} km para trocar o óleo`, detalhe: proxima};
}

// Aceita "15.300" e "15300"; qualquer outra coisa é recusada.
function lerKm(texto) {
  const limpo = String(texto).replace(/[.\s]/g, '');
  return /^\d{1,6}$/.test(limpo) ? Number(limpo) : null;
}

const CHAVE_SESSAO = 'ranchao-moto';
let sessaoMemoria = ''; // usada quando o navegador não deixa guardar
function sessao() {
  try { return localStorage.getItem(CHAVE_SESSAO) || sessaoMemoria; } catch (e) { return sessaoMemoria; }
}
function guardarSessao(valor) {
  sessaoMemoria = valor;
  try {
    if (valor) localStorage.setItem(CHAVE_SESSAO, valor); else localStorage.removeItem(CHAVE_SESSAO);
  } catch (e) { /* pede a senha a cada abertura */ }
}

async function pedir(acao, dados = {}) {
  const form = new FormData();
  form.set('acao', acao);
  Object.entries(dados).forEach(([campo, valor]) => form.set(campo, valor));
  let resposta;
  try { resposta = await fetch(SERVICO, {method: 'POST', body: form}); }
  catch (e) { throw new Error('Sem internet. Confira a conexão e tente de novo.'); }
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw Object.assign(new Error(corpo.erro || 'Não foi possível concluir. Tente de novo.'), {status: resposta.status});
  return corpo;
}

function mostrar(tela) {
  document.querySelectorAll('main > section').forEach(s => { s.hidden = s.id !== tela; });
  avisar('', '');
  window.scrollTo(0, 0);
}
function avisar(tipo, texto) {
  ['erro', 'certo'].forEach(t => { el(t).hidden = t !== tipo; el(t).textContent = t === tipo ? texto : ''; });
  if (tipo) window.scrollTo(0, 0);
}
function mensagem(titulo, texto, tentar) {
  mostrar('telaMensagem');
  el('mensagemTitulo').textContent = titulo;
  el('mensagemTexto').textContent = texto;
  el('tentar').hidden = !tentar;
}

function mostrarPainel(dados) {
  painel = dados;
  el('nome').textContent = dados.nome;
  const moto = dados.moto;
  if (!moto) { mensagem('Nenhuma moto cadastrada', 'Peça para a loja cadastrar a sua moto no sistema.', true); return; }
  mostrar('telaPainel');
  el('moto').textContent = '🏍️ ' + moto.modelo + (moto.placa ? ' · ' + moto.placa : '');
  const t = textoSituacao(moto);
  el('situacao').className = 'situacao ' + moto.situacao;
  el('situacaoTitulo').textContent = t.titulo;
  el('situacaoDetalhe').textContent = t.detalhe;
  el('kmInformada').textContent = !moto.data_km ? '' : moto.km_hoje !== null
    ? `Hoje você já informou ${numero(moto.km_hoje)} km. Se errou, digite de novo.`
    : `A última foi ${numero(moto.km_atual)} km, em ${dataBr(moto.data_km)}${moto.quem_km ? ', por ' + moto.quem_km : ''}.`;
  el('km').value = '';
  el('ultima').textContent = moto.data_troca ? `Última troca de óleo: ${dataBr(moto.data_troca)}, com ${numero(moto.km_troca)} km.` : '';
}

function mostrarSenha(primeiroAcesso) {
  criarSenha = primeiroAcesso;
  mostrar('telaSenha');
  if (!criarSenha) el('nome').textContent = '';
  el('senhaTitulo').textContent = criarSenha ? 'Crie a sua senha' : 'Entrar';
  el('senhaTexto').textContent = criarSenha ? 'Use pelo menos 6 letras ou números. Depois, você entra com o CPF e essa senha.'
    : 'Use o seu CPF e a senha que você criou. Se esqueceu a senha, peça um novo link na loja.';
  el('repetirArea').hidden = !criarSenha;
  el('repetir').required = criarSenha;
  el('senha').autocomplete = criarSenha ? 'new-password' : 'current-password';
  el('senhaBotao').textContent = criarSenha ? 'Criar senha e entrar' : 'Entrar';
  el('formSenha').reset();
}

function formatarCpf(texto) {
  return String(texto).replace(/\D/g, '').slice(0, 11)
    .replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2').replace(/(\.\d{3})(\d{1,2})$/, '$1-$2');
}

// O link pessoal só serve para criar a senha. Depois disso, a entrada é por CPF e senha.
async function iniciar() {
  token = location.hash.slice(1);
  mostrar('telaCarregando');
  let aviso = '';
  try {
    if (token) {
      try {
        const dados = await pedir('link', {token});
        if (!dados.tem_senha) { mostrarSenha(true); el('nome').textContent = dados.nome; return; }
      } catch (e) { if (e.status !== 404) throw e; aviso = e.message; }
    }
    if (sessao()) {
      try { mostrarPainel(await pedir('painel', {sessao: sessao()})); return; }
      catch (e) { if (e.status !== 401) throw e; guardarSessao(''); }
    }
    mostrarSenha(false);
    if (aviso) avisar('erro', aviso);
  } catch (e) { mensagem('Não foi possível abrir', e.message, true); }
}

// Trava o botão durante o envio e volta para a senha se o acesso expirou.
async function enviar(form, tarefa) {
  const botao = form.querySelector('[type=submit]'), texto = botao.textContent;
  if (botao.disabled) return;
  avisar('', '');
  botao.disabled = true; botao.textContent = 'Salvando…';
  try { await tarefa(); }
  catch (e) {
    if (e.status === 401) { guardarSessao(''); mostrarSenha(false); }
    avisar('erro', e.message);
  } finally {
    botao.disabled = false;
    if (botao.textContent === 'Salvando…') botao.textContent = texto;
  }
}

function kmConferida(campo) {
  const km = lerKm(el(campo).value);
  if (km === null) throw new Error('Informe a quilometragem só com números, sem a casa depois da vírgula.');
  const atual = painel.moto.km_atual;
  if (atual !== null && km - atual > SALTO_KM
    && !confirm(`São ${numero(km - atual)} km a mais que a última informada (${numero(atual)} km). A quilometragem ${numero(km)} está certa?`)) return null;
  return km;
}

async function reduzirFoto(arquivo) {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const escala = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const tela = document.createElement('canvas');
    tela.width = Math.round(img.naturalWidth * escala);
    tela.height = Math.round(img.naturalHeight * escala);
    tela.getContext('2d').drawImage(img, 0, 0, tela.width, tela.height);
    const blob = await new Promise(ok => tela.toBlob(ok, 'image/jpeg', .82));
    if (!blob) throw new Error('vazia');
    return blob;
  } catch (e) { throw new Error('A foto não pôde ser lida. Tire outra.'); }
  finally { URL.revokeObjectURL(url); }
}

function limparFoto() {
  foto = null;
  el('foto').value = '';
  if (el('fotoPrevia').src) URL.revokeObjectURL(el('fotoPrevia').src);
  el('fotoPrevia').removeAttribute('src');
  el('fotoPrevia').hidden = true;
  el('fotoTexto').textContent = '📷 Tirar foto do painel';
}

function ligar() {
  el('tentar').addEventListener('click', iniciar);
  window.addEventListener('hashchange', iniciar);
  // Reabrir a página no dia seguinte precisa mostrar a situação do dia.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !el('telaPainel').hidden && !el('km').value) {
      pedir('painel', {sessao: sessao()}).then(d => { if (!el('telaPainel').hidden && !el('km').value) mostrarPainel(d); }).catch(() => {});
    }
  });
  el('formSenha').addEventListener('submit', ev => {
    ev.preventDefault();
    enviar(ev.target, async () => {
      const senha = el('senha').value;
      if (criarSenha && senha !== el('repetir').value) throw new Error('As duas senhas estão diferentes.');
      const cpf = el('cpf').value;
      const r = criarSenha ? await pedir('criar', {token, cpf, senha}) : await pedir('entrar', {cpf, senha});
      guardarSessao(r.sessao);
      token = '';
      history.replaceState(null, '', location.pathname); // tira o link já usado do endereço
      mostrarPainel(r.painel);
    });
  });
  el('cpf').addEventListener('input', () => { el('cpf').value = formatarCpf(el('cpf').value); });
  el('sair').addEventListener('click', () => { guardarSessao(''); mostrarSenha(false); });
  el('formKm').addEventListener('submit', ev => {
    ev.preventDefault();
    enviar(ev.target, async () => {
      const km = kmConferida('km');
      if (km === null) return;
      mostrarPainel(await pedir('km', {sessao: sessao(), km}));
      avisar('certo', 'Quilometragem salva.');
    });
  });
  el('abrirTroca').addEventListener('click', () => {
    mostrar('telaTroca');
    limparFoto();
    el('trocaData').value = painel.hoje;
    el('trocaData').max = painel.hoje;
    el('trocaKm').value = lerKm(el('km').value) ?? '';
  });
  el('voltar').addEventListener('click', () => mostrarPainel(painel));
  el('foto').addEventListener('change', async () => {
    const arquivo = el('foto').files[0];
    if (!arquivo) return;
    limparFoto();
    el('fotoTexto').textContent = 'Preparando a foto…';
    try {
      foto = await reduzirFoto(arquivo);
      el('fotoPrevia').src = URL.createObjectURL(foto);
      el('fotoPrevia').hidden = false;
      el('fotoTexto').textContent = 'Toque para tirar outra';
      avisar('', '');
    } catch (e) { limparFoto(); avisar('erro', e.message); }
  });
  el('formTroca').addEventListener('submit', ev => {
    ev.preventDefault();
    enviar(ev.target, async () => {
      if (!foto) throw new Error('Tire a foto do painel da moto.');
      const km = kmConferida('trocaKm');
      if (km === null) return;
      mostrarPainel(await pedir('troca', {sessao: sessao(), km, data: el('trocaData').value, foto}));
      limparFoto();
      avisar('certo', 'Troca de óleo registrada.');
    });
  });
  iniciar();
}

if (typeof document !== 'undefined') ligar();
