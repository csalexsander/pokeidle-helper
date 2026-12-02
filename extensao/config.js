// Configuração padrão do PokeIdle Helper e utilitários compartilhados entre
// a ponte (content script isolado), o popup e a página de replays.
/* exported PKH_PADRAO, PKH_CATEGORIAS, pkhMesclarConfig, pkhCarregarConfig, pkhSalvarConfig, pkhRank, pkhRotuloElo, pkhEstimarElo */

const PKH_CATEGORIAS = {
  ranqueado: { nome: 'PvP ranqueado', pvp: true },
  amistoso: { nome: 'PvP amistoso (amigos)', pvp: true },
  guerra: { nome: 'Guerra de guild', pvp: true },
  ginasio: { nome: 'Desafio de ginásio', pvp: true },
  campeonato: { nome: 'Campeonato', pvp: true },
  showdown: { nome: 'Showdown', pvp: true },
  torneio: { nome: 'Torneio da comunidade', pvp: true },
  treino: { nome: 'Treino (bancada)', pvp: false },
  raid: { nome: 'Raid', pvp: false },
  outro: { nome: 'Outros', pvp: true },
};

const PKH_PADRAO = {
  painel: true,
  replays: {
    ativo: true,
    avisar: true,
    limite: 300,
    categorias: Object.fromEntries(Object.entries(PKH_CATEGORIAS).map(([k, v]) => [k, v.pvp])),
  },
};

function pkhMesclarConfig(salvo) {
  const s = salvo && typeof salvo === 'object' ? salvo : {};
  const r = s.replays && typeof s.replays === 'object' ? s.replays : {};
  return {
    painel: typeof s.painel === 'boolean' ? s.painel : PKH_PADRAO.painel,
    replays: {
      ativo: typeof r.ativo === 'boolean' ? r.ativo : PKH_PADRAO.replays.ativo,
      avisar: typeof r.avisar === 'boolean' ? r.avisar : PKH_PADRAO.replays.avisar,
      limite: Number.isFinite(Number(r.limite)) && Number(r.limite) > 0
        ? Math.min(5000, Math.round(Number(r.limite)))
        : PKH_PADRAO.replays.limite,
      categorias: { ...PKH_PADRAO.replays.categorias, ...(r.categorias ?? {}) },
    },
  };
}

// Onde a configuração fica. No Chrome/Edge é o storage.sync (acompanha a conta
// do navegador). Apps que embutem o Chromium (como o IdleDeck, feito em
// Electron) só têm o storage.local: aí usamos ele.
async function pkhAreaConfig() {
  if (pkhAreaConfig.area) return pkhAreaConfig.area;
  try {
    await chrome.storage.sync.get('pkhConfig');
    pkhAreaConfig.area = chrome.storage.sync;
  } catch {
    pkhAreaConfig.area = chrome.storage.local;
  }
  return pkhAreaConfig.area;
}

async function pkhCarregarConfig() {
  const { pkhConfig } = await (await pkhAreaConfig()).get('pkhConfig');
  return pkhMesclarConfig(pkhConfig);
}

async function pkhSalvarConfig(config) {
  await (await pkhAreaConfig()).set({ pkhConfig: pkhMesclarConfig(config) });
}

// Elo do PvP ranqueado: mesma regra de shared/pvp-rank.mjs do jogo.
// - abaixo de 1500 pontos: Bronze/Prata/Ouro/Platina/Diamante, 3 divisões
//   de 100 pontos cada (I, II, III; a III é a mais alta);
// - de 1500 para cima depende da posição no ranking: top 100 Challenger,
//   top 250 Grão-Mestre, top 500 Mestre; fora disso fica Diamante III
//   "aguardando vaga".
const PKH_TIERS = [
  { id: 'bronze', de: 0 },
  { id: 'prata', de: 300 },
  { id: 'ouro', de: 600 },
  { id: 'platina', de: 900 },
  { id: 'diamante', de: 1200 },
];
const PKH_NOME_TIER = {
  bronze: 'Bronze', prata: 'Prata', ouro: 'Ouro', platina: 'Platina', diamante: 'Diamante',
  mestre: 'Mestre', graomestre: 'Grão-Mestre', challenger: 'Challenger',
};
const PKH_DIVISOES = ['I', 'II', 'III'];

function pkhRank(pontosBruto, posicao = null) {
  const pontos = Math.max(0, Math.round(Number(pontosBruto) || 0));
  if (pontos < 1500) {
    const tier = [...PKH_TIERS].reverse().find((x) => pontos >= x.de) ?? PKH_TIERS[0];
    const dentro = Math.min(2, Math.floor((pontos - tier.de) / 100));
    return { pontos, tierId: tier.id, divisaoNum: PKH_DIVISOES[dentro], exato: true };
  }
  const pos = Number(posicao) || 0;
  if (!pos) return { pontos, tierId: 'diamante', divisaoNum: 'III', minimo: true, exato: false };
  if (pos <= 100) return { pontos, tierId: 'challenger', divisaoNum: '', posicao: pos, exato: true };
  if (pos <= 250) return { pontos, tierId: 'graomestre', divisaoNum: '', posicao: pos, exato: true };
  if (pos <= 500) return { pontos, tierId: 'mestre', divisaoNum: '', posicao: pos, exato: true };
  return { pontos, tierId: 'diamante', divisaoNum: 'III', posicao: pos, aguardandoVaga: true, faltam: pos - 500, exato: true };
}

// "Diamante III", "Mestre", "Diamante III+" (sem posição, a partir de 1500)
function pkhRotuloElo(pontos, posicao = null) {
  if (pontos == null || !Number.isFinite(Number(pontos))) return null;
  const r = pkhRank(pontos, posicao);
  const nome = `${PKH_NOME_TIER[r.tierId] ?? r.tierId}${r.divisaoNum ? ` ${r.divisaoNum}` : ''}`;
  return r.minimo ? `${nome}+` : nome;
}

// Estima o elo de quem não teve a colocação informada (o oponente), usando
// as SUAS partidas como referência: quem tem mais pontos está na sua frente
// no ranking, quem tem menos está atrás. Com várias partidas suas de pontos
// diferentes dá para interpolar a posição.
//   refs: [{ pontos, posicao }] (suas partidas, de preferência recentes)
// Devolve { rotulo, certo, posicaoEstimada, faixa: [melhor, pior] }.
function pkhEstimarElo(pontosOp, refs) {
  const pts = Math.round(Number(pontosOp));
  if (!Number.isFinite(pts)) return null;
  if (pts < 1500) return { rotulo: pkhRotuloElo(pts), certo: true };

  const validas = (refs ?? []).filter((r) => Number(r?.posicao) > 0 && Number.isFinite(Number(r?.pontos)))
    .map((r) => ({ pontos: Number(r.pontos), posicao: Number(r.posicao) }));
  if (!validas.length) return { rotulo: pkhRotuloElo(pts), certo: false };

  const comMais = validas.filter((r) => r.pontos >= pts); // estão na frente dele (ou empatados)
  const comMenos = validas.filter((r) => r.pontos <= pts); // estão atrás dele (ou empatados)
  // o oponente está entre essas posições
  const piorPossivel = comMenos.length ? Math.min(...comMenos.map((r) => r.posicao)) : null;
  const melhorPossivel = comMais.length ? Math.max(...comMais.map((r) => r.posicao)) : null;

  let est;
  if (melhorPossivel != null && piorPossivel != null) {
    const a = comMais.reduce((x, r) => (r.pontos < x.pontos ? r : x));
    const b = comMenos.reduce((x, r) => (r.pontos > x.pontos ? r : x));
    est = a.pontos === b.pontos ? a.posicao : b.posicao + ((a.posicao - b.posicao) * (pts - b.pontos)) / (a.pontos - b.pontos);
  } else if (piorPossivel != null) {
    // mais pontos que todas as referências: usa a inclinação das duas maiores, se houver
    const top = [...validas].sort((x, y) => y.pontos - x.pontos);
    const [r1, r2] = top;
    const inclinacao = r2 && r1.pontos !== r2.pontos ? (r2.posicao - r1.posicao) / (r1.pontos - r2.pontos) : 0;
    est = Math.max(1, r1.posicao - inclinacao * (pts - r1.pontos));
  } else {
    const fundo = [...validas].sort((x, y) => x.pontos - y.pontos);
    const [r1, r2] = fundo;
    const inclinacao = r2 && r1.pontos !== r2.pontos ? (r1.posicao - r2.posicao) / (r2.pontos - r1.pontos) : 0;
    est = r1.posicao + inclinacao * (r1.pontos - pts);
  }
  est = Math.max(1, Math.round(est));

  const tierEm = (pos) => pkhRank(pts, pos).tierId;
  // certo quando todas as posições possíveis caem no mesmo elo
  const melhor = melhorPossivel ?? 1;
  const pior = piorPossivel ?? Infinity;
  const certo = tierEm(melhor) === tierEm(Number.isFinite(pior) ? pior : 1e9);
  const faixa = [melhorPossivel, piorPossivel];
  if (certo) return { rotulo: pkhRotuloElo(pts, est), certo, posicaoEstimada: est, faixa };

  // longe demais das suas referências (mais de 100 pontos fora delas): não chuta
  const maxRef = Math.max(...validas.map((r) => r.pontos));
  const minRef = Math.min(...validas.map((r) => r.pontos));
  if (pts - maxRef > 100) return { rotulo: `${pkhRotuloElo(pts, piorPossivel)}+`, certo: false, posicaoEstimada: null, faixa };
  if (minRef - pts > 100) return { rotulo: `até ${pkhRotuloElo(pts, melhorPossivel)}`, certo: false, posicaoEstimada: null, faixa };
  return { rotulo: pkhRotuloElo(pts, est), certo, posicaoEstimada: est, faixa };
}
