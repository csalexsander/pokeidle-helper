// Configuração padrão do PokeIdle Helper e utilitários compartilhados entre
// a ponte (content script isolado), o popup e a página de replays.
/* exported PKH_PADRAO, PKH_CATEGORIAS, pkhMesclarConfig, pkhCarregarConfig, pkhSalvarConfig */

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
