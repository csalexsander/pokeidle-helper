/* global PkhSim, importScripts */
// Mede o acerto do simulador fora da página (leva alguns segundos e não pode
// travar a tela): cada partida é prevista sem ela na calibração.
importScripts('sim-modelo.js');
self.onmessage = ({ data }) => {
  const { partidas, cat } = data;
  const r = PkhSim.medirAcerto(partidas, cat, { maximo: 130, vezes: 50 });
  self.postMessage({ partidas: r.partidas, certo: r.certo, acerto: r.acerto, pares: r.pares });
};
