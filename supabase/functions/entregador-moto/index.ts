// Única porta de entrada da tela do entregador (entregador.html).
// O entregador não é usuário do sistema: aqui ele só consulta e registra a própria moto.
// Publicar com verify_jwt desligado: o acesso é conferido pelo link e pela sessão, no banco.
const URL_BASE = Deno.env.get('SUPABASE_URL') || '';
const CHAVE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const BALDE = 'motos-painel';
const FOTO_MAXIMA = 5 * 1024 * 1024;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class Aviso extends Error {
  constructor(mensagem: string, public status = 400) { super(mensagem); }
}

function responder(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), {
    status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function banco(funcao: string, parametros: Record<string, unknown>) {
  const r = await fetch(`${URL_BASE}/rest/v1/rpc/${funcao}`, {
    method: 'POST',
    headers: { apikey: CHAVE, Authorization: `Bearer ${CHAVE}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(parametros),
  });
  const dados = await r.json().catch(() => null);
  if (r.ok) return dados;
  // P0001 são as mensagens escritas para o entregador; o resto fica só no registro interno.
  if (dados?.code === 'P0001') throw new Aviso(dados.message);
  throw new Error(`${funcao}: ${JSON.stringify(dados)}`);
}

function arquivo(metodo: string, caminho: string, corpo?: Uint8Array) {
  return fetch(`${URL_BASE}/storage/v1/object/${BALDE}/${caminho}`, {
    method: metodo,
    headers: { apikey: CHAVE, Authorization: `Bearer ${CHAVE}`, ...(corpo ? { 'Content-Type': 'image/jpeg' } : {}) },
    body: corpo,
  });
}

async function painelDaSessao(sessao: string) {
  const painel = sessao ? await banco('motos_acesso_painel', { p_sessao: sessao }) : null;
  if (!painel) throw new Aviso('Entre de novo com o seu CPF e a sua senha.', 401);
  return painel;
}

async function atender(form: FormData) {
  const texto = (campo: string) => String(form.get(campo) ?? '').trim();
  const acao = texto('acao'), sessao = texto('sessao');

  if (acao === 'entrar' || acao === 'criar') {
    const cpf = texto('cpf').replace(/\D/g, ''), senha = String(form.get('senha') ?? '');
    if (cpf.length !== 11) throw new Aviso('Informe os 11 números do CPF.');
    if (acao === 'criar' && !UUID.test(texto('token'))) throw new Aviso('Este link não vale mais. Peça um novo na loja.');
    const r = acao === 'criar'
      ? await banco('motos_acesso_criar', { p_token: texto('token'), p_cpf: cpf, p_senha: senha })
      : await banco('motos_acesso_entrar', { p_cpf: cpf, p_senha: senha });
    if (r.erro) throw new Aviso(r.erro);
    return { sessao: r.sessao, painel: await painelDaSessao(r.sessao) };
  }
  if (acao === 'link') {
    const token = texto('token');
    const invalido = new Aviso('Este link não vale mais. Peça um novo na loja.', 404);
    if (!UUID.test(token)) throw invalido;
    const dados = await banco('motos_acesso_link', { p_token: token });
    if (!dados) throw invalido;
    return dados;
  }

  const painel = await painelDaSessao(sessao);
  if (acao === 'painel') return painel;
  if (acao !== 'km' && acao !== 'troca') throw new Aviso('Pedido inválido.');
  if (!painel.moto) throw new Aviso('Nenhuma moto está cadastrada para você. Fale com a loja.');
  if (!/^\d{1,6}$/.test(texto('km'))) throw new Aviso('Informe a quilometragem só com números.');
  const registro = { p_sessao: sessao, p_tipo: acao, p_km: Number(texto('km')) };
  if (acao === 'km') return await banco('motos_acesso_registrar', registro);

  const data = texto('data');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || Number.isNaN(Date.parse(data))) throw new Aviso('Informe a data da troca.');
  const foto = form.get('foto');
  if (!(foto instanceof File) || !foto.size) throw new Aviso('Tire a foto do painel da moto.');
  if (foto.size > FOTO_MAXIMA) throw new Aviso('A foto ficou grande demais. Tire outra.');
  const bytes = new Uint8Array(await foto.arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new Aviso('A foto não pôde ser lida. Tire outra.');
  const caminho = `${painel.moto.id}/${data}_${crypto.randomUUID()}.jpg`;
  const envio = await arquivo('POST', caminho, bytes);
  if (!envio.ok) throw new Error('Foto não enviada: ' + await envio.text());
  try {
    return await banco('motos_acesso_registrar', { ...registro, p_data: data, p_foto: caminho });
  } catch (erro) {
    await arquivo('DELETE', caminho).catch(() => null);
    throw erro;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder({ erro: 'Método não permitido.' }, 405);
  if (Number(req.headers.get('content-length') || 0) > FOTO_MAXIMA + 65536) {
    return responder({ erro: 'A foto ficou grande demais. Tire outra.' }, 413);
  }
  try {
    return responder(await atender(await req.formData()));
  } catch (erro) {
    if (erro instanceof Aviso) return responder({ erro: erro.message }, erro.status);
    console.error('entregador-moto:', erro);
    return responder({ erro: 'Não foi possível concluir agora. Tente de novo.' }, 500);
  }
});
