// Configurações do assistente virtual, registro do que ele faz e envio de avisos
// (WhatsApp por gateway, Telegram para o dono / equipe de NOC).
import crypto from 'node:crypto';
import { get, run } from './db.js';

const PADROES = {
  nome_provedor: process.env.NOME_PROVEDOR || 'nosso provedor',
  avisar_clientes_auto: process.env.ASSISTENTE_AVISAR_CLIENTES || '0', // 1 = avisa clientes da região sozinho
  acoes_rb: process.env.MIKROTIK_PERMITIR_ACOES || '0', // 1 = pode reconectar PPPoE e mexer na address-list
  bloqueio_na_rb: process.env.MIKROTIK_BLOQUEIO || '0', // 1 = bloqueio/desbloqueio por inadimplência também na RB
  desbloqueio_confianca: process.env.ASSISTENTE_DESBLOQUEIO_CONFIANCA || '1',
  os_apos_min: process.env.ASSISTENTE_OS_APOS_MIN || '10', // abre OS se equipamento ficar fora este tempo
  telegram_token: process.env.TELEGRAM_BOT_TOKEN || '',
  telegram_chat: process.env.TELEGRAM_CHAT_ID || '',
  whatsapp_dono: process.env.NOC_WHATSAPP || '',
  whatsapp_url: process.env.WHATSAPP_WEBHOOK_URL || '',
  whatsapp_token: process.env.WHATSAPP_WEBHOOK_TOKEN || '',
  pix_chave: process.env.PIX_CHAVE || '',
  horario_atendimento: process.env.HORARIO_ATENDIMENTO || 'segunda a sábado, das 8h às 18h',
};
export const CHAVES_SECRETAS = ['telegram_token', 'whatsapp_token', 'webhook_token'];

export function cfg(chave) {
  const r = get('SELECT valor FROM configuracoes WHERE chave=?', chave);
  if (r && r.valor !== null && r.valor !== '') return r.valor;
  if (chave === 'webhook_token') { // gerado na primeira vez
    const t = crypto.randomBytes(18).toString('base64url');
    setCfg('webhook_token', t);
    return t;
  }
  return PADROES[chave] ?? '';
}
export const cfgLigado = (chave) => cfg(chave) === '1';
export function setCfg(chave, valor) {
  run('INSERT INTO configuracoes (chave, valor) VALUES (?,?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor', chave, valor == null ? '' : String(valor));
}
export function todasCfg({ mascarar = true } = {}) {
  const out = {};
  for (const k of [...Object.keys(PADROES), 'webhook_token']) {
    const v = cfg(k);
    out[k] = mascarar && CHAVES_SECRETAS.includes(k) && k !== 'webhook_token' ? (v ? '••••' + v.slice(-4) : '') : v;
  }
  return out;
}

export function registrarAcao(papel, acao, detalhe) {
  run('INSERT INTO assistente_acoes (papel, acao, detalhe) VALUES (?,?,?)', papel, acao, detalhe ? String(detalhe).slice(0, 2000) : null);
  run(`DELETE FROM assistente_acoes WHERE criado_em < datetime('now','-90 days','localtime')`);
}

export function soDigitosFone(t) {
  let d = String(t || '').replace(/\D/g, '');
  if (d && !d.startsWith('55') && d.length <= 11) d = '55' + d;
  return d;
}

// Envia pelo gateway de WhatsApp configurado (Evolution API, Z-API, WPPConnect... via webhook JSON {to, message}).
export async function enviarWhatsApp(destino, mensagem) {
  const url = cfg('whatsapp_url');
  if (!url || !destino) return { enviado: false, motivo: url ? 'sem destino' : 'gateway de WhatsApp não configurado' };
  try {
    const token = cfg('whatsapp_token');
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ to: soDigitosFone(destino), message: mensagem }),
      signal: AbortSignal.timeout(10_000),
    });
    return { enviado: r.ok, motivo: r.ok ? null : `gateway respondeu ${r.status}` };
  } catch (e) { return { enviado: false, motivo: e.message }; }
}

export async function enviarTelegram(texto) {
  const token = cfg('telegram_token'), chat = cfg('telegram_chat');
  if (!token || !chat) return { enviado: false, motivo: 'Telegram não configurado' };
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text: texto.slice(0, 4000) }),
      signal: AbortSignal.timeout(10_000),
    });
    return { enviado: r.ok, motivo: r.ok ? null : `Telegram respondeu ${r.status}` };
  } catch (e) { return { enviado: false, motivo: e.message }; }
}

// Avisa o dono/NOC por todos os canais configurados.
export async function notificarDono(texto) {
  const [tg, wa] = await Promise.all([enviarTelegram(texto), cfg('whatsapp_dono') ? enviarWhatsApp(cfg('whatsapp_dono'), texto) : { enviado: false }]);
  return { telegram: tg.enviado, whatsapp: wa.enviado };
}
