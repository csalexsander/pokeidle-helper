// Configuração padrão do PokeIdle Helper e utilitários compartilhados entre
// a ponte (content script isolado), o popup e a página de replays.
/* exported PKH_PADRAO, PKH_CATEGORIAS, pkhMesclarConfig, pkhCarregarConfig, pkhSalvarConfig, pkhRank, pkhRotuloElo */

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

async function pkhCarregarConfig() {
  const { pkhConfig } = await chrome.storage.sync.get('pkhConfig');
  return pkhMesclarConfig(pkhConfig);
}

async function pkhSalvarConfig(config) {
  await chrome.storage.sync.set({ pkhConfig: pkhMesclarConfig(config) });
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
