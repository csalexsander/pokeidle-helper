/* global PkhPre, importScripts */
// Cálculos pesados do simulador fora da tela (quando o segundo plano ainda
// não deixou pronto): calibração e medida de acerto.
importScripts('resumos.js', 'sim-modelo.js', 'sim-precalculo.js');
self.onmessage = async ({ data }) => {
  try {
    const { cal, partidas } = await PkhPre.calibrar(data.registros, data.cat);
    const resposta = {};
    if (data.calibrar) resposta.cal = await PkhPre.guardarCal(cal, { n: data.registros.length, catEm: data.catEm ?? null });
    if (data.medir) resposta.acerto = PkhPre.medir(partidas, data.cat);
    self.postMessage(resposta);
  } catch (err) {
    self.postMessage({ erro: String(err) });
  }
};
