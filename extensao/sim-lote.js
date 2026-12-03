/* global PkhSim, importScripts */
// Roda pedaços de simulação fora da tela, para a página não travar.
importScripts('sim-modelo.js');
let cal = null;
let cat = null;
self.onmessage = ({ data }) => {
  if (data.tipo === 'iniciar') {
    cal = PkhSim.deGuardado(data.cal);
    cat = data.cat;
    return;
  }
  if (data.tipo === 'simular') {
    try {
      const r = PkhSim.simular(data.meu, data.deles, cal, cat, { vezes: data.vezes, semente: data.semente });
      self.postMessage({ id: data.id, r });
    } catch (err) {
      self.postMessage({ id: data.id, erro: String(err) });
    }
  }
};
