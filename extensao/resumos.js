/* global pkhGolpesDoReplay, pkhMetaDoReplay */
/* exported PkhResumos */
// Resumos de partida usados pelo simulador.
//
// O replay completo (para assistir) é grande e tem limite escolhido por você.
// O resumo guarda só o que a calibração precisa (os Pokémon de cada lado e os
// golpes: quem bateu em quem, com qual golpe, quanto e quando) e fica sem
// limite. Os golpes vão comprimidos (gzip) para pesar pouco: cerca de 4–5 KB
// por partida, contra ~30 KB do replay completo.
//
// Formato de um resumo (chave pkhRes:<id>):
//   { v, id, quando, categoria, meuG, resultado, dur, op, conta, origem, units, z | j }
//   z = golpes comprimidos (base64 de gzip); j = os mesmos golpes em texto,
//   quando o navegador não tem compressão.
// A lista de ids fica em pkhResIds (do mais antigo para o mais novo).
//
// As funções de conversão funcionam também em workers (sem chrome.*).
const PkhResumos = (() => {
  'use strict';
  const VERSAO = 4;
  const temZip = typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

  function paraBase64(buf) {
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function deBase64(txt) {
    const bin = atob(txt);
    const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return buf;
  }
  async function comprimir(obj) {
    const txt = JSON.stringify(obj);
    if (!temZip) return { j: txt };
    const fluxo = new Blob([txt]).stream().pipeThrough(new CompressionStream('gzip'));
    return { z: paraBase64(new Uint8Array(await new Response(fluxo).arrayBuffer())) };
  }
  async function descomprimir(r) {
    if (r?.j) return JSON.parse(r.j);
    if (!r?.z) return null;
    const fluxo = new Blob([deBase64(r.z)]).stream().pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(fluxo).text());
  }

  // resumo a partir de um replay completo
  async function deReplay(reg, origem = 'proprio') {
    const h = pkhGolpesDoReplay(reg);
    let meta = null;
    try { meta = pkhMetaDoReplay(reg); } catch { /* sem meta */ }
    return deGolpes(h, { op: meta?.oponente ?? reg.meta?.oponente?.nick ?? null, conta: reg.meuNick ?? meta?.meuNick ?? null, origem });
  }
  // resumo a partir do formato antigo (pkhHits, sem compressão)
  async function deGolpes(h, { op = null, conta = null, origem = 'proprio' } = {}) {
    const { hits, golpes, v, ...resto } = h;
    return { ...resto, v: VERSAO, op, conta, origem, ...(await comprimir({ hits: hits ?? [], golpes: golpes ?? [] })) };
  }
  // resumo com os golpes abertos, no formato que o simulador usa
  async function abrir(r) {
    const d = await descomprimir(r);
    if (!d) return null;
    const { z, j, ...resto } = r;
    return { ...resto, hits: d.hits, golpes: d.golpes };
  }
  async function abrirTodos(lista) {
    const out = [];
    for (const r of lista) {
      try { const a = await abrir(r); if (a?.units?.length) out.push(a); } catch { /* resumo estragado: pula */ }
    }
    return out;
  }

  // ------------------------------------------------ armazenamento (chrome.storage)
  const chave = (id) => `pkhRes:${id}`;
  async function ids() {
    return (await chrome.storage.local.get('pkhResIds')).pkhResIds ?? [];
  }
  // guarda resumos novos (os que já existem ficam como estão); devolve quantos entraram
  async function salvar(lista) {
    const atuais = await ids();
    const tem = new Set(atuais);
    const novos = [];
    for (const r of lista) if (r?.id && !tem.has(r.id)) { tem.add(r.id); novos.push(r); }
    if (!novos.length) return 0;
    const quando = (r) => Date.parse(r.quando) || 0;
    novos.sort((a, b) => quando(a) - quando(b));
    await chrome.storage.local.set({ ...Object.fromEntries(novos.map((r) => [chave(r.id), r])), pkhResIds: [...atuais, ...novos.map((r) => r.id)] });
    return novos.length;
  }
  async function carregar() {
    const lista = await ids();
    if (!lista.length) return [];
    const obj = await chrome.storage.local.get(lista.map(chave));
    return lista.map((id) => obj[chave(id)]).filter(Boolean);
  }
  async function apagarTudo() {
    const lista = await ids();
    await chrome.storage.local.remove([...lista.map(chave), 'pkhResIds', 'pkhSimCal', 'pkhSimAcerto']);
  }

  return { VERSAO, comprimir, descomprimir, deReplay, deGolpes, abrir, abrirTodos, ids, salvar, carregar, apagarTudo, chave };
})();
if (typeof module !== 'undefined') module.exports = PkhResumos;
