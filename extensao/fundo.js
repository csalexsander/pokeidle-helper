/* global PkhPre, importScripts */
// Segundo plano da extensão: quando chega um replay novo (ou o catálogo do
// jogo muda), recalcula o simulador e deixa tudo pronto para abrir na hora.
// Roda fora da página do jogo, então não pesa no jogo.
importScripts('resumos.js', 'sim-modelo.js', 'sim-precalculo.js');

let timer = null;
let rodando = false;
let deNovo = false;
function agendar(ms = 8000) {
  clearTimeout(timer);
  timer = setTimeout(rodar, ms);
}
async function rodar() {
  if (rodando) { deNovo = true; return; }
  rodando = true;
  try { await PkhPre.atualizar(); } catch (err) { console.warn('[PokeIdle Helper] pré-cálculo', err); }
  rodando = false;
  if (deNovo) { deNovo = false; agendar(2000); }
}
chrome.storage.onChanged.addListener((mud, area) => {
  if (area === 'local' && (mud.pkhResIds || mud.pkhCatalogo)) agendar();
});
chrome.runtime.onStartup?.addListener(() => agendar(3000));
chrome.runtime.onInstalled?.addListener(() => agendar(3000));
