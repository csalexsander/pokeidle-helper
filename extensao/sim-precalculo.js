/* global PkhSim, PkhResumos */
/* exported PkhPre */
// Pré-cálculo do simulador. Roda em segundo plano (fundo.js) sempre que
// chega um replay novo, e guarda pronto:
//  - pkhSimCal: a calibração (força de cada Pokémon, golpes, ritmo…), comprimida
//  - pkhSimAcerto: quanto o simulador acerta nas suas partidas + a correção da chance
// Assim a página do simulador abre com tudo carregado. Se o segundo plano não
// existir (alguns apps não rodam o service worker), a própria página calcula.
const PkhPre = (() => {
  'use strict';
  // catálogo no formato do simulador
  function catalogo(pkhCatalogo) {
    const cat = { porId: pkhCatalogo?.porId ?? {}, porNome: {}, passivas: pkhCatalogo?.passivas ?? null };
    for (const [id, c] of Object.entries(cat.porId)) cat.porNome[String(c.n).toLowerCase()] ??= id;
    return cat;
  }
  async function calibrar(registros, cat) {
    const partidas = await PkhResumos.abrirTodos(registros);
    return { cal: PkhSim.calibrar(partidas, { cat }), partidas };
  }
  async function guardarCal(cal, info) {
    return { versao: PkhSim.VERSAO, em: Date.now(), ...info, ...(await PkhResumos.comprimir(PkhSim.paraGuardar(cal))) };
  }
  async function abrirCal(obj) {
    return PkhSim.deGuardado(await PkhResumos.descomprimir(obj));
  }
  function medir(partidas, cat) {
    // com milhares de partidas a medida fica pesada: mede nas 400 mais recentes, em 5 grupos
    const grande = partidas.length > 800;
    const r = PkhSim.medirAcerto(partidas, cat, { vezes: grande ? 60 : 100, grupos: grande ? 5 : 10, maximo: grande ? 400 : Infinity });
    const c = PkhSim.ajustarCorrecao(r.pares);
    return { modelo: PkhSim.VERSAO, partidas: r.partidas, certo: r.certo, acerto: r.acerto, k: c.k, a: c.a, base: partidas.length, em: Date.now() };
  }
  // a calibração guardada ainda vale?
  const calValida = (c, n, catEm) => !!c && c.versao === PkhSim.VERSAO && c.n === n && c.catEm === (catEm ?? null);
  // a medida de acerto precisa ser refeita? (a cada 5 partidas novas; 1% quando já são muitas)
  const acertoVelho = (a, n) => !a || a.modelo !== PkhSim.VERSAO || Math.abs(a.base - n) >= Math.max(5, Math.round(n / 100));

  // tudo, a partir do armazenamento (segundo plano)
  async function atualizar() {
    const { pkhSimCal, pkhSimAcerto, pkhCatalogo } = await chrome.storage.local.get(['pkhSimCal', 'pkhSimAcerto', 'pkhCatalogo']);
    const registros = await PkhResumos.carregar();
    if (!registros.length) return;
    const n = registros.length;
    const catEm = pkhCatalogo?.em ?? null;
    const precisaCal = !calValida(pkhSimCal, n, catEm);
    const precisaAcerto = acertoVelho(pkhSimAcerto, n);
    if (!precisaCal && !precisaAcerto) return;
    const cat = catalogo(pkhCatalogo);
    const { cal, partidas } = await calibrar(registros, cat);
    if (precisaCal) await chrome.storage.local.set({ pkhSimCal: await guardarCal(cal, { n, catEm }) });
    if (precisaAcerto) await chrome.storage.local.set({ pkhSimAcerto: medir(partidas, cat) });
  }
  return { catalogo, calibrar, guardarCal, abrirCal, medir, calValida, acertoVelho, atualizar };
})();
if (typeof module !== 'undefined') module.exports = PkhPre;
