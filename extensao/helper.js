// PokeIdle Helper — roda no "mundo" da página (MAIN) em pokeidle.io/app.
// Só ESCUTA as mensagens do WebSocket do jogo e mostra um painel com:
//  - o Pokémon da sua party RECOMENDADO para a zona (em destaque, no topo)
//  - as espécies da zona de farm (lidas assim que você entra), agrupadas por tipagem
//  - o Pokémon em combate (fica fixo até trocar de alvo ou passar 1 minuto)
//  - tipagem, fraquezas, resistências e contra quem cada um bate forte
// E grava os replays de PvP que o servidor manda (ranqueado, amistoso, guerra…)
// para a página "Replays salvos" da extensão.
//
// A recomendação não olha só tipo: ela estima quantos golpes cada Pokémon da
// party leva para derrubar o adversário e quantos golpes aguenta, usando os
// stats e o nível dos dois lados. As estimativas se calibram sozinhas com o
// dano real que aparece nos eventos de batalha.
(() => {
  'use strict';
  if (window.__pkHelper) return;

  const MANTER_COMBATE_MS = 60_000;
  const MARGEM_SEGURA = 1.5; // aguenta 50% mais golpes do que precisa para vencer = folgado

  // ---------------------------------------------------------------- tipos
  const TIPOS = [
    'NORMAL', 'FIRE', 'WATER', 'GRASS', 'ELECTRIC', 'ICE', 'FIGHTING', 'POISON', 'GROUND',
    'FLYING', 'PSYCHIC', 'BUG', 'ROCK', 'GHOST', 'DRAGON', 'DARK', 'STEEL', 'FAIRY',
  ];
  const NOME_PT = {
    NORMAL: 'Normal', FIRE: 'Fogo', WATER: 'Água', GRASS: 'Planta', ELECTRIC: 'Elétrico',
    ICE: 'Gelo', FIGHTING: 'Lutador', POISON: 'Veneno', GROUND: 'Terra', FLYING: 'Voador',
    PSYCHIC: 'Psíquico', BUG: 'Inseto', ROCK: 'Pedra', GHOST: 'Fantasma', DRAGON: 'Dragão',
    DARK: 'Sombrio', STEEL: 'Aço', FAIRY: 'Fada',
  };
  const COR = {
    NORMAL: '#9fa19f', FIRE: '#e62829', WATER: '#2980ef', GRASS: '#3fa129', ELECTRIC: '#d9a600',
    ICE: '#2fb8dc', FIGHTING: '#ff8000', POISON: '#9141cb', GROUND: '#915121', FLYING: '#6f9fd8',
    PSYCHIC: '#ef4179', BUG: '#91a119', ROCK: '#9a9370', GHOST: '#704170', DRAGON: '#5060e1',
    DARK: '#624d4e', STEEL: '#60a1b8', FAIRY: '#e060e0',
  };

  // Tabela padrão (igual à que o servidor manda hoje). Se o servidor mandar
  // outra no "welcome", a dele é usada.
  const TABELA_PADRAO = {
    NORMAL: { ROCK: 0.5, GHOST: 0, STEEL: 0.5 },
    FIRE: { WATER: 0.5, GRASS: 2, ICE: 2, BUG: 2, ROCK: 0.5, DRAGON: 0.5, STEEL: 2 },
    WATER: { FIRE: 2, GRASS: 0.5, GROUND: 2, ROCK: 2, DRAGON: 0.5 },
    ELECTRIC: { WATER: 2, GRASS: 0.5, GROUND: 0, FLYING: 2, DRAGON: 0.5 },
    GRASS: { FIRE: 0.5, WATER: 2, POISON: 0.5, GROUND: 2, FLYING: 0.5, BUG: 0.5, ROCK: 2, DRAGON: 0.5, STEEL: 0.5 },
    ICE: { FIRE: 0.5, WATER: 0.5, GRASS: 2, GROUND: 2, FLYING: 2, DRAGON: 2, STEEL: 0.5 },
    FIGHTING: { NORMAL: 2, ICE: 2, POISON: 0.5, FLYING: 0.5, PSYCHIC: 0.5, BUG: 0.5, ROCK: 2, GHOST: 0, DARK: 2, STEEL: 2, FAIRY: 0.5 },
    POISON: { GRASS: 2, GROUND: 0.5, ROCK: 0.5, GHOST: 0.5, STEEL: 0, FAIRY: 2 },
    GROUND: { FIRE: 2, ELECTRIC: 2, GRASS: 0.5, POISON: 2, FLYING: 0, BUG: 0.5, ROCK: 2, STEEL: 2 },
    FLYING: { ELECTRIC: 0.5, GRASS: 2, FIGHTING: 2, BUG: 2, ROCK: 0.5, STEEL: 0.5 },
    PSYCHIC: { FIGHTING: 2, POISON: 2, DARK: 0, STEEL: 0.5 },
    BUG: { FIRE: 0.5, GRASS: 2, FIGHTING: 0.5, POISON: 0.5, FLYING: 0.5, PSYCHIC: 2, GHOST: 0.5, DARK: 2, STEEL: 0.5, FAIRY: 0.5 },
    ROCK: { FIRE: 2, ICE: 2, FIGHTING: 0.5, GROUND: 0.5, FLYING: 2, BUG: 2, STEEL: 0.5 },
    GHOST: { NORMAL: 0, PSYCHIC: 2, DARK: 0.5 },
    DRAGON: { STEEL: 0.5, FAIRY: 0 },
    DARK: { FIGHTING: 0.5, PSYCHIC: 2, GHOST: 2, FAIRY: 0.5 },
    STEEL: { FIRE: 0.5, WATER: 0.5, ELECTRIC: 0.5, ICE: 2, ROCK: 2, FAIRY: 2 },
    FAIRY: { FIRE: 0.5, FIGHTING: 2, POISON: 0.5, DRAGON: 2, DARK: 2, STEEL: 0.5 },
  };
  // Mesma regra do jogo (shared/tipo-efetividade.mjs): tipo contra ele mesmo.
  const DIAGONAL = {
    FIRE: 0.5, WATER: 0.5, ELECTRIC: 0.5, GRASS: 0.5, ICE: 0.5, POISON: 0.5, PSYCHIC: 0.5,
    DARK: 0.5, STEEL: 0.5, GHOST: 2, DRAGON: 2,
  };

  const up = (s) => String(s ?? '').toUpperCase();
  const chaveNome = (s) => String(s ?? '').trim().toLowerCase();

  function multContra(atq, def, linha) {
    const a = up(atq);
    const d = up(def);
    if (a === d) return DIAGONAL[a] ?? 1;
    return linha[d] ?? 1;
  }
  function efetividade(atq, def1, def2) {
    const linha = estado.tabela[up(atq)] ?? {};
    let v = multContra(atq, def1, linha);
    if (def2 && up(def2) !== up(def1)) v *= multContra(atq, def2, linha);
    return v;
  }
  const melhorAtaque = (tiposAtq, tiposDef) =>
    tiposAtq.reduce((m, a) => Math.max(m, efetividade(a, tiposDef[0], tiposDef[1])), 0);

  // ---------------------------------------------------------------- estado
  let raiz = null; // .painel dentro do Shadow DOM
  let corpo = null;
  let menu = null; // menu da engrenagem
  let ultimoHtml = '';
  let focoSelect = 0; // quando o select de Pokémon ganhou o foco
  const estado = {
    tabela: TABELA_PADRAO,
    multDanoSelvagem: 1.8,
    eu: null, // estado do jogador, mesclado igual ao jogo faz
    hunts: new Map(), // slug -> hunt (do welcome)
    zona: null, // { slug, nome, especies: Map(chave -> especie da zona), semFarm }
    mobs: new Map(), // slot -> campos que importam de cada mob do campo
    combate: null, // { nome, chave, tipos, level, hp, maxHp, vistoEm }
  };

  // Calibração: razão (dano real ÷ dano estimado), média móvel, por lado.
  // Também guarda a força média dos golpes vista nos eventos.
  const calib = { jog: 1, sel: 1, nJog: 0, nSel: 0, pwJog: 40, pwSel: 60, pwPor: {} };
  // pwPor: força média dos golpes por espécie ("meu:Blastoise", "sel:Camerupt")
  try {
    Object.assign(calib, JSON.parse(localStorage.getItem('pkHelper.calib') || '{}'));
  } catch { /* sem storage */ }

  // Catálogo de espécies (os mesmos arquivos públicos que o jogo baixa).
  const catalogo = { porId: new Map(), porNome: new Map(), pronto: false };
  const aprendidos = new Map(); // nome -> tipos vistos em "selvagem" (vale mais que o catálogo)
  try {
    for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem('pkHelper.tipos') || '{}'))) aprendidos.set(k, v);
  } catch { /* sem storage */ }

  async function carregarCatalogo() {
    const arquivos = [
      '/assets/creatures.json',
      '/assets/creatures-novos.json',
      '/assets/creatures-outland-novos.json',
      '/assets/creatures-formas.json',
    ];
    await Promise.all(arquivos.map(async (url) => {
      try {
        const r = await fetch(url);
        if (!r.ok) return;
        const j = await r.json();
        const lista = j?.creatures ?? (Array.isArray(j) ? j : []);
        for (const c of lista) {
          if (!c?.name || !c.type1) continue;
          const info = {
            pokeId: c.pokeId,
            nome: c.name,
            tipos: [c.type1, c.type2].filter(Boolean).map(up),
            base: {
              hp: c.baseHp, atk: c.baseAtk, def: c.baseDef, spAtk: c.baseSpAtk, spDef: c.baseSpDef,
            },
          };
          if (c.pokeId != null) catalogo.porId.set(Number(c.pokeId), info);
          if (!catalogo.porNome.has(chaveNome(c.name))) catalogo.porNome.set(chaveNome(c.name), info);
        }
      } catch (err) {
        console.warn('[PokeIdle Helper] catálogo', url, err);
      }
    }));
    catalogo.pronto = true;
    if (estado.zona) for (const e of estado.zona.especies.values()) if (!e.tipos.length) e.tipos = tiposDe(e.nome, e.pokeId);
    agendar();
  }

  const infoCatalogo = (nome, pokeId) =>
    (pokeId != null && catalogo.porId.get(Number(pokeId))) || catalogo.porNome.get(chaveNome(nome)) || null;

  function tiposDe(nome, pokeId) {
    const k = chaveNome(nome);
    if (aprendidos.has(k)) return aprendidos.get(k);
    return infoCatalogo(nome, pokeId)?.tipos ?? [];
  }

  function aprender(nome, tipos) {
    const k = chaveNome(nome);
    const t = tipos.map(up);
    const antes = aprendidos.get(k);
    if (antes && antes.join() === t.join()) return;
    aprendidos.set(k, t);
    try { localStorage.setItem('pkHelper.tipos', JSON.stringify(Object.fromEntries(aprendidos))); } catch { /* ok */ }
  }

  // Réplica de shared/estado-delta.mjs: "estado" chega em pedaços.
  const mesclarEstado = (() => {
    let campos = null;
    let pokemons = new Map();
    return (parcial) => {
      if (!parcial) return campos ? montar() : null;
      const { cheio, pokemons: lista, pkMud, pkFora, dexMud, dexFora, ...resto } = parcial;
      if (cheio || !campos) {
        campos = resto;
        pokemons = new Map((lista ?? []).map((k) => [k.id, k]));
        return montar();
      }
      Object.assign(campos, resto);
      if (lista) pokemons = new Map(lista.map((k) => [k.id, k]));
      for (const k of pkMud ?? []) pokemons.set(k.id, k);
      for (const id of pkFora ?? []) pokemons.delete(id);
      if (dexMud || dexFora) {
        campos.pokedex = { ...(campos.pokedex ?? {}), ...(dexMud ?? {}) };
        for (const chave of dexFora ?? []) delete campos.pokedex[chave];
      }
      return montar();
    };
    function montar() {
      return { ...campos, pokemons: [...pokemons.values()] };
    }
  })();

  // ---------------------------------------------------------------- força (stats → dano)
  // Fórmula de stat do jogo (shared/ginasios.mjs → statsNoNivel), com IV médio
  // e qualidade 1 para os selvagens, que o servidor não manda.
  const statSelvagem = (base, nivel) => Math.max(1, ((Number(base) || 70) + 2 * 16) * (nivel / 100));

  function statsDoAdversario(alvo) {
    const info = infoCatalogo(alvo.nomes?.[0] ?? alvo.nome, alvo.pokeId);
    const b = info?.base ?? {};
    const nivel = Math.max(1, Number(alvo.level) || 1);
    return {
      nivel,
      atk: Math.max(statSelvagem(b.atk, nivel), statSelvagem(b.spAtk, nivel)),
      def: (statSelvagem(b.def, nivel) + statSelvagem(b.spDef, nivel)) / 2,
    };
  }

  function statsDoMeu(pk) {
    const s = pk.stats;
    if (s && (s.atk || s.spAtk)) {
      return { nivel: Number(pk.level) || 1, atk: Math.max(s.atk || 0, s.spAtk || 0), def: ((s.def || 0) + (s.spDef || 0)) / 2 || 1 };
    }
    // sem stats: usa o nível como aproximação
    const nivel = Number(pk.level) || 1;
    return { nivel, atk: statSelvagem(80, nivel), def: statSelvagem(80, nivel) };
  }

  // Dano de um golpe (fórmula do jogo, notaGolpeGinasio), sem tipo/STAB.
  const danoBase = (nivel, pw, atk, def) => (((2 * nivel) / 5 + 2) * pw * atk) / Math.max(1, def) / 50 + 2;

  function aprenderCalib(lado, real, estimado) {
    if (!(real > 0) || !(estimado > 0)) return;
    const r = real / estimado;
    if (!Number.isFinite(r)) return;
    const n = lado === 'jog' ? calib.nJog++ : calib.nSel++;
    const a = n < 5 ? 0.5 : 0.15; // aprende rápido no começo, depois suaviza
    calib[lado] = calib[lado] * (1 - a) + r * a;
    salvarCalib();
  }

  // Força dos golpes de cada espécie, aprendida dos eventos (1ª observação vale direto).
  function aprenderPw(chave, pw) {
    if (!(pw > 0)) return;
    calib.pwPor ??= {};
    const antes = calib.pwPor[chave];
    calib.pwPor[chave] = antes == null ? pw : antes * 0.8 + pw * 0.2;
    salvarCalib();
  }
  const pwDe = (chave, padrao) => calib.pwPor?.[chave] ?? padrao;

  let salvarPendente = false;
  function salvarCalib() {
    if (salvarPendente) return;
    salvarPendente = true;
    setTimeout(() => {
      salvarPendente = false;
      try { localStorage.setItem('pkHelper.calib', JSON.stringify(calib)); } catch { /* ok */ }
    }, 2000);
  }

  // Usa os eventos de ataque reais para ajustar as estimativas.
  function aoBatalha(lista) {
    const eu = estado.eu;
    const ativo = eu?.pokemons?.find((p) => p.id === eu.activeId);
    if (!ativo) return;
    for (const e of lista ?? []) {
      if (e?.k !== 'ataque' || !(e.dano > 0)) continue;
      const mob = estado.mobs.get(e.slot);
      const nomeMob = mob?.n ?? (estado.combate?.nome);
      if (!nomeMob) continue;
      const tiposMob = tiposDe(nomeMob, null);
      if (!tiposMob.length) continue;
      const adv = statsDoAdversario({ nome: nomeMob, level: mob?.nv ?? estado.combate?.level });
      const meu = statsDoMeu(ativo);
      if (e.por === 'jogador') {
        const ef = efetividade(e.tipo, tiposMob[0], tiposMob[1]);
        if (!ef) continue;
        const est = danoBase(meu.nivel, e.pw || calib.pwJog, meu.atk, adv.def) * (e.stab ? 1.5 : 1) * ef;
        aprenderCalib('jog', e.dano, est);
        aprenderPw(`meu:${chaveNome(ativo.nome)}`, e.pw);
      } else if (e.por === 'selvagem') {
        const meusTipos = (ativo.tipos ?? []).map(up);
        const ef = efetividade(e.tipo, meusTipos[0], meusTipos[1]);
        if (!ef) continue;
        const stab = tiposMob.includes(up(e.tipo)) ? 1.5 : 1;
        const est = danoBase(adv.nivel, e.pw || calib.pwSel, adv.atk, meu.def) * stab * ef * estado.multDanoSelvagem;
        aprenderCalib('sel', e.dano, est);
        aprenderPw(`sel:${chaveNome(nomeMob)}`, e.pw);
      }
    }
  }

  // ---------------------------------------------------------------- zona e combate
  function novaZona(m) {
    const hunt = estado.hunts.get(m.slug);
    const andarTorre = /^torre_0*(\d+)/.exec(String(m.slug ?? ''))?.[1];
    let nome = hunt?.nome ?? null;
    if (!nome && andarTorre) nome = `Torre · andar ${andarTorre}`;
    if (!nome) nome = String(m.slug ?? '').replace(/[_-]+/g, ' ');
    estado.zona = { slug: m.slug, nome, especies: new Map(), semFarm: !!(m.centro || m.casa), torre: !!andarTorre };
    estado.mobs.clear();
    // espécies da hunt: já dá para mostrar antes de qualquer mob aparecer
    for (const e of hunt?.especies ?? []) {
      adicionarEspecie(e.nome, { pokeId: e.pokeId, pontos: e.pontos, nivel: hunt.nivel });
    }
    if (estado.combate && !estado.zona.especies.has(estado.combate.chave)) estado.combate = null;
  }

  function adicionarEspecie(nome, { pokeId = null, pontos = null, nivel = null, maxHp = null } = {}) {
    if (!estado.zona || !nome) return;
    const k = chaveNome(nome);
    let e = estado.zona.especies.get(k);
    if (!e) {
      e = { chave: k, nome, pokeId, pontos, nvMin: null, nvMax: null, hpMax: null, vistos: 0, tipos: tiposDe(nome, pokeId) };
      estado.zona.especies.set(k, e);
      agendar();
    }
    if (pontos != null && e.pontos == null) e.pontos = pontos;
    if (nivel != null) {
      if (e.nvMin == null || nivel < e.nvMin) { e.nvMin = nivel; agendar(); }
      if (e.nvMax == null || nivel > e.nvMax) { e.nvMax = nivel; agendar(); }
    }
    if (maxHp != null && (e.hpMax == null || maxHp > e.hpMax)) { e.hpMax = maxHp; agendar(); }
    if (!e.tipos.length) e.tipos = tiposDe(nome, e.pokeId);
    return e;
  }

  // No modo economia (cena desligada) o jogo não manda o campo nem os mobs,
  // mas o estado traz a hunt em que você está (huntSlug). Com ela já dá para
  // montar a zona com as espécies e o nível da hunt.
  function zonaDoEstado() {
    const e = estado.eu;
    const slug = e?.huntSlug;
    if (!slug || e.noCentro || e.casa?.dentro || e.boss?.arena || e.mistico || e.safari?.dentro || e.torre) return;
    if (estado.zona?.slug === slug || !estado.hunts.has(slug)) return;
    novaZona({ slug });
  }

  const ehSelvagem = (m) => m.n && !m.tr && m.dn == null && m.eq == null && !m.bn && m.ti == null
    && !m.cura && !m.tm && !m.depot;

  function aplicarMobs(lista, fora) {
    for (const b of lista ?? []) {
      if (b?.s == null) continue;
      let e = estado.mobs.get(b.s);
      if (!e) estado.mobs.set(b.s, (e = {}));
      for (const campo of ['n', 'nv', 'mhp', 'tr', 'dn', 'eq', 'bn', 'ti', 'cura', 'tm', 'depot']) {
        if (b[campo] !== undefined) e[campo] = b[campo];
      }
      if (ehSelvagem(e)) {
        if (b.mhp !== undefined && catCaca.pronto) anotarHpMob(e);
        const esp = adicionarEspecie(e.n, { nivel: e.nv, maxHp: e.mhp });
        if (esp && !e.contado) { esp.vistos++; e.contado = true; }
      }
    }
    for (const slot of fora ?? []) estado.mobs.delete(slot);
  }

  function atualizarCombate() {
    const s = estado.eu?.selvagem;
    if (!s || !s.nome) return;
    const tipos = Array.isArray(s.tipos) && s.tipos.length ? s.tipos.map(up) : tiposDe(s.nome, s.speciesId);
    if (Array.isArray(s.tipos) && s.tipos.length) aprender(s.nome, s.tipos);
    const chave = chaveNome(s.nome);
    estado.combate = {
      nome: s.nome, chave, tipos, level: s.level, hp: s.hp, maxHp: s.maxHp, pokeId: s.speciesId, vistoEm: Date.now(),
    };
    const esp = adicionarEspecie(s.nome, { pokeId: s.speciesId, nivel: s.level, maxHp: s.maxHp });
    if (esp && tipos.length) esp.tipos = tipos;
  }

  // Foto da sua coleção (tipos, TM elemental/Z-move, AoE, shiny…) para as
  // páginas da extensão mostrarem detalhes dos seus Pokémon nas formações.
  // Manda no máximo a cada 30 s e só quando algo mudou.
  let ultimaColecao = '';
  let envioColecao = null;
  function agendarColecao() {
    if (envioColecao) return;
    envioColecao = setTimeout(() => {
      envioColecao = null;
      const lista = (estado.eu?.pokemons ?? []).filter((p) => p?.id != null).map((p) => ({
        id: p.id, nome: p.nome ?? null, level: p.level ?? null, shiny: !!p.shiny, tipos: p.tipos ?? null,
        tmElemental: p.tmElemental ?? p.tm_elemental ?? null, tmAoe: !!(p.tmAoe ?? p.tm_aoe), tmFisico: p.tmFisico ?? null,
        poder: p.poder ?? null, nota: p.nota ?? null, refino: p.refino ?? null, passiva: p.passiva ?? null,
        speciesId: p.speciesId ?? null, ivs: p.ivs ?? null, potencia: p.potencia ?? null,
        qualidade: p.quality ?? p.qualidade ?? null, stats: p.stats ?? null, maxHp: p.maxHp ?? null, looktype: p.looktype ?? null,
      }));
      if (!lista.length) return;
      const txt = JSON.stringify(lista);
      if (txt === ultimaColecao) return;
      ultimaColecao = txt;
      window.postMessage({ pkh: 'main', tipo: 'colecao', lista }, location.origin);
    }, ultimaColecao ? 30000 : 3000);
  }

  function processar(m) {
    if (!m || typeof m !== 'object') return;
    switch (m.t) {
      case 'welcome':
        if (m.tabelaTipos && Object.keys(m.tabelaTipos).length) estado.tabela = m.tabelaTipos;
        if (Number(m.multDanoSelvagem) > 0) estado.multDanoSelvagem = Number(m.multDanoSelvagem);
        if (Number(m.multHpSelvagem) > 0) estado.multHpSelvagem = Number(m.multHpSelvagem);
        if (Number(m.ampliacaoHunt) > 0) estado.ampliacaoHunt = Number(m.ampliacaoHunt);
        if (Array.isArray(m.hunts)) estado.hunts = new Map(m.hunts.map((h) => [h.slug, h]));
        estado.eu = mesclarEstado({ ...(m.estado ?? {}), cheio: true });
        carregarCatalogoCaca();
        zonaDoEstado();
        agendarColecao();
        atualizarCombate();
        agendar();
        break;
      case 'estado':
        estado.eu = mesclarEstado(m.estado);
        zonaDoEstado();
        if (m.estado?.pokemons || m.estado?.pkMud || m.estado?.pkFora) agendarColecao();
        if (m.estado && 'selvagem' in m.estado) atualizarCombate();
        agendar();
        break;
      case 'campo.init':
        novaZona(m);
        aplicarMobs(m.mobs, m.fora);
        anotarPasso(m.heroi);
        agendar();
        break;
      case 'campo':
        if (!estado.zona) break;
        if (m.slug && m.slug !== estado.zona.slug) break;
        aplicarMobs(m.mobs, m.fora);
        anotarPasso(m.heroi);
        break;
      case 'preyRoletou':
      case 'preyEscolheu':
        aoMudarPrey(m);
        break;
      case 'batalha':
        aoBatalha(m.ev);
        for (const e of m.ev ?? []) {
          if (e?.k === 'morte' && e.quem === 'selvagem') aoAbate(Date.now(), Number(e.xp) || 0);
          else if (e?.k === 'ataque') aoAtaqueCaca(e);
        }
        break;
      default:
        break;
    }
  }

  // ---------------------------------------------------------------- onde caçar
  // Estima XP/h e ouro/h de cada hunt liberada para o Pokémon escolhido
  // (caca-modelo.js) e mede, ao vivo, o que você está fazendo na hunt atual.
  // O XP medido é o BASE (o XP do nível da hunt por abate), sem nenhum bônus.
  const BIKE_VEL = { comum: 1, incomum: 1.2, rara: 1.6, mitica: 2, lendaria: 2.5 };
  const PASSO_PE_MS = 520; // passo a pé (o mesmo dos selvagens), antes de medir o seu
  const PAUSA_MAX_MS = 30_000; // mais que isso sem abate = parado (não conta)
  const caca = {
    aba: (() => { try { return localStorage.getItem('pkHelper.aba') || 'caca'; } catch { return 'caca'; } })(),
    ordem: (() => { try { return localStorage.getItem('pkHelper.cacaOrdem') || 'xp'; } catch { return 'xp'; } })(),
    pkId: null, // Pokémon escolhido na aba (null = o que está em campo)
    passos: [], // durações de passo do herói vistas no campo
    sessao: null, // { chave, slug, abates, ativoMs, ultimo, inicio }
    cache: null, // { chave, linhas, em }
    dados: { mapas: {}, medicoes: {}, hp: {}, calib: { r: 1, n: 0 } },
  };
  try { Object.assign(caca.dados, JSON.parse(localStorage.getItem('pkHelper.caca') || '{}')); } catch { /* ok */ }
  // v2: a calibração de dano passou a descontar Prey, dia sazonal e Bestiário
  if (caca.dados.v !== 2) { caca.dados.calib = { r: 1, n: 0 }; caca.dados.v = 2; }
  let salvarCacaT = null;
  const salvarCaca = () => {
    clearTimeout(salvarCacaT);
    salvarCacaT = setTimeout(() => { try { localStorage.setItem('pkHelper.caca', JSON.stringify(caca.dados)); } catch { /* ok */ } }, 2000);
  };

  // Catálogo com os golpes, montado com os módulos do próprio jogo
  const catCaca = { porId: new Map(), porNome: new Map(), carregando: null, cooldown: null, prey: null, dia: null, bst: null, dex: null, ovo: null, pronto: false };
  function carregarCatalogoCaca() {
    catCaca.carregando ??= (async () => {
      // deixa o jogo terminar de carregar antes
      await new Promise((r) => setTimeout(r, 1500));
      const imp = (f) => import(`${location.origin}/shared/${f}.mjs`).catch(() => null);
      const [pl, es, mg, ou, cdm, pr, ds, bs, dx] = await Promise.all(['golpes-planilhas', 'golpes-especiais', 'megas', 'outland', 'cooldown-golpes', 'prey', 'dia-sazonal', 'bestiario', 'pokedex'].map(imp));
      catCaca.bst = bs;
      catCaca.dex = dx;
      catCaca.cooldown = cdm;
      catCaca.prey = pr;
      catCaca.dia = ds;
      const lista = [];
      for (const url of ['/assets/creatures.json', '/assets/creatures-novos.json', '/assets/creatures-outland-novos.json', '/assets/creatures-formas.json']) {
        try { const r = await fetch(url); if (r.ok) lista.push(...((await r.json())?.creatures ?? [])); } catch { /* ok */ }
      }
      try { ou?.aplicarRemapOutlandLista?.(lista); } catch { /* ok */ }
      const porIdLista = new Map();
      for (const c of lista) { const a = porIdLista.get(c.pokeId); if (a) a.push(c); else porIdLista.set(c.pokeId, [c]); }
      try { pl?.aplicarGolpesDasPlanilhas?.((id) => porIdLista.get(id) ?? []); } catch { /* ok */ }
      for (const c of lista) { try { es?.injetarGolpesEspeciais?.(c); } catch { /* ok */ } }
      try { for (const m of mg?.criarEspeciesMega?.(lista) ?? []) lista.push(m); } catch { /* ok */ }
      for (const c of lista) {
        if (c?.pokeId == null || !c.type1) continue;
        const reg = {
          nome: c.name,
          tipos: [c.type1, c.type2].filter(Boolean).map(up),
          base: { hp: c.baseHp, atk: c.baseAtk, def: c.baseDef, spAtk: c.baseSpAtk, spDef: c.baseSpDef, speed: c.baseSpeed },
          golpes: (c.attacks ?? []).map((a) => ({ nome: a.name, tipo: up(a.type), cat: a.category === 'PHYSICAL' ? 'PHYSICAL' : 'SPECIAL', pw: Number(a.power) || 0, cdMs: Number(a.cooldownMs) || 0, nv: Number(a.learnLevel) || 1 })),
          id: Number(c.pokeId),
        };
        catCaca.porId.set(reg.id, reg);
        if (!catCaca.porNome.has(chaveNome(c.name))) catCaca.porNome.set(chaveNome(c.name), reg);
      }
      catCaca.pronto = true;
      caca.cache = null;
      agendar();
    })();
    return catCaca.carregando;
  }

  const fatorBike = () => {
    const b = estado.eu?.bicicleta;
    const rar = b?.equipada ? b.equipadaRar : null;
    return 1 + (BIKE_VEL[rar] ?? 0);
  };
  const nomeBike = () => {
    const b = estado.eu?.bicicleta;
    return b?.equipada && b.equipadaRar ? b.equipadaRar : null;
  };
  const NOME_BIKE = { comum: 'comum', incomum: 'incomum', rara: 'rara', mitica: 'mítica', lendaria: 'lendária' };
  // passo do herói: o medido no campo (já com a bicicleta), ou o padrão
  function passoHeroi() {
    const p = caca.passos;
    if (p.length >= 5) { const s = [...p].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; }
    return PASSO_PE_MS / fatorBike();
  }
  let ultimoPassoEm = null;
  function anotarPasso(heroi) {
    const ms = Number(heroi?.ms);
    if (!(ms > 40 && ms < 3000) || heroi.em == null || heroi.em === ultimoPassoEm) return;
    ultimoPassoEm = heroi.em;
    caca.passos.push(ms);
    if (caca.passos.length > 40) caca.passos.shift();
  }

  const pkDoId = (id) => estado.eu?.pokemons?.find((p) => p.id === id) ?? null;
  const pkDaAba = () => pkDoId(caca.pkId) ?? pkDoId(estado.eu?.activeId) ?? null;

  // o Pokémon no formato do modelo (guardado até mudar algo que pese na conta)
  const memoPk = new Map();
  function pkParaModelo(p) {
    if (!p) return null;
    const k = [p.id, p.level, p.tmAoe, p.tmElemental, p.tmFisico, p.ivs?.speed, p.stats?.atk, p.stats?.spAtk, Math.round(passoHeroi() / 10)].join('|');
    if (memoPk.has(k)) return memoPk.get(k);
    const r = montarPkModelo(p);
    if (memoPk.size > 30) memoPk.clear();
    memoPk.set(k, r);
    return r;
  }
  function montarPkModelo(p) {
    const esp = catCaca.porId.get(Number(p?.speciesId));
    if (!esp || !p?.stats) return null;
    const nivel = Number(p.level) || 1;
    const ivSpd = Math.min(32, Math.max(1, Math.round(Number(p.ivs?.speed ?? p.ivs?.spd) || 1)));
    const comSpeed = (ms) => {
      try { return catCaca.cooldown?.cooldownGolpeComSpeed?.(ms, esp.base.speed, ivSpd) ?? ms; } catch { return ms; }
    };
    const golpes = esp.golpes.filter((g) => g.nv <= nivel && g.pw > 0).map((g) => ({ ...g, cdMs: comSpeed(g.cdMs) }));
    const tm = p.tmElemental ?? p.tm_elemental ?? null;
    const aoe = p.tmAoe === true || p.tmAoe === 'true' || p.tmAoe === 1 || p.tm_aoe === true;
    return {
      id: p.id,
      nome: p.nome ?? esp.nome,
      nivel,
      tipos: (p.tipos?.length ? p.tipos : esp.tipos).map(up),
      stats: { hp: Number(p.stats.hp) || 0, atk: Number(p.stats.atk) || 0, def: Number(p.stats.def) || 0, spAtk: Number(p.stats.spAtk) || 0, spDef: Number(p.stats.spDef) || 0 },
      golpes,
      aoe,
      z: tm ? { tipo: up(tm), fisico: p.tmFisico === true, cdMs: comSpeed(60000) } : null,
      gapMs: Math.max(400, 900 - ivSpd * 10),
      investidaCdMs: Math.max(400, 2000 - ivSpd * 10),
      passoMs: passoHeroi(),
    };
  }

  // Prey ativas (as cartelas completas do dia), com as regras do próprio jogo
  let memoPrey = { k: null, mapa: new Map() };
  function preyAtivo() {
    const au = estado.eu?.automation;
    const f = catCaca.prey?.efeitosDoPrey;
    if (!au?.prey || typeof f !== 'function') {
      if (memoPrey.k !== null) memoPrey = { k: null, mapa: new Map() };
      return memoPrey.mapa;
    }
    let dia = null;
    try { dia = catCaca.dia?.chaveDoDiaSazonal?.(Date.now()) ?? null; } catch { /* ok */ }
    const k = JSON.stringify([au.prey, au.preyCartela2 ?? 0, dia]);
    if (memoPrey.k === k) return memoPrey.mapa;
    const mapa = new Map();
    let efs = [];
    try { efs = f(au, dia) ?? []; } catch { efs = []; }
    for (const e of efs) {
      const id = idAtual(e?.pk);
      const v = Number(e?.valor) || 0;
      if (!Number.isFinite(id) || !v) continue;
      const m = mapa.get(id) ?? {};
      if (e.bonus === 'dano') m.dano = (m.dano ?? 1) * (1 + v / 100);
      else if (e.bonus === 'spawn') m.spawn = (m.spawn ?? 0) + v;
      else if (e.bonus === 'defesa') m.defesa = v;
      else continue;
      mapa.set(id, m);
    }
    memoPrey = { k, mapa };
    return mapa;
  }
  // a cartela nova chega no próprio evento; o estado pode vir só depois
  function aoMudarPrey(m) {
    const au = estado.eu?.automation;
    const i = Number(m?.cartela);
    if (!au || !m?.c || typeof m.c !== 'object' || !Number.isInteger(i) || i < 0 || i > 1) return;
    let dia = null;
    try { dia = catCaca.dia?.chaveDoDiaSazonal?.(Date.now()) ?? null; } catch { /* ok */ }
    const atual = au.prey && au.prey.dia === dia ? au.prey : { dia, cartelas: [] };
    const cartelas = [...(atual.cartelas ?? [])];
    cartelas[i] = m.c;
    au.prey = { ...atual, dia, cartelas };
    caca.cache = null;
    agendar();
  }
  const idAtual = (id) => { const n = Number(id); return n >= 13000 && n < 14000 ? n - 13000 : n; }; // números antigos de Hoenn

  // as Prey que valem numa hunt (para chave de medição e selo do ranking)
  function preyDaHunt(h) {
    const mapa = preyAtivo();
    if (!mapa.size || !h?.especies) return null;
    let dano = 1;
    let spawn = 0;
    const ids = [];
    for (const e of h.especies) {
      const m = mapa.get(idAtual(e.pokeId));
      if (!m || (!m.dano && !m.spawn)) continue;
      ids.push(`${e.pokeId}:${m.dano ? Math.round((m.dano - 1) * 100) : 0}:${m.spawn ?? 0}`);
      dano = Math.max(dano, m.dano ?? 1);
      spawn += Math.min(5, m.spawn ?? 0);
    }
    return ids.length ? { sig: ids.join(','), dano, spawn } : null;
  }
  const preyComo = (mapa) => (id) => mapa?.get?.(idAtual(id)) ?? null;

  // Dia sazonal: o Pokémon do tipo do dia bate 2×; o selvagem do tipo do dia
  // recebe ¼ do dano (a não ser com o Shield do Novato). Só nas hunts do Mapa.
  function diaSazonal() {
    const tipo = estado.eu?.diaSazonal?.tipo;
    if (!tipo || (estado.eu.diaSazonal.fim && Number(estado.eu.diaSazonal.fim) < Date.now())) return null;
    const med = Number(estado.eu?.loja?.medianaServidor);
    const escudo = Number.isFinite(med) && med > 1 && (Number(estado.eu.level) || 0) < med;
    return { tipo: up(tipo), escudo };
  }
  // Bestiário: dano a mais contra cada tipagem, pelos abates de cada espécie
  let memoBst = { k: null, bp: null };
  function bpBestiario() {
    const bs = catCaca.bst;
    const dex = estado.eu?.pokedex;
    if (!bs?.especiesDoBestiario || !bs.bonusPorTipo || !dex) return null;
    const k = `${estado.hunts.size}|${catCaca.porId.size}|${Math.floor(Date.now() / 60_000)}`;
    if (memoBst.k === k && memoBst.dex === dex) return memoBst.bp;
    let bp = null;
    try {
      const lista = bs.especiesDoBestiario([...estado.hunts.values()], (id) => { const r = catCaca.porId.get(Number(id)); return r ? { type1: r.tipos[0], type2: r.tipos[1] } : null; });
      const chave = catCaca.dex?.chavePokedex ?? ((id) => id);
      const porChave = new Map(lista.map((e) => [e.chave, Number(dex[chave(e.pokeId)]?.k ?? dex[e.chave]?.k) || 0]));
      bp = bs.bonusPorTipo(lista, (c) => porChave.get(c));
    } catch { bp = null; }
    memoBst = { k, dex, bp };
    return bp;
  }
  function multDanoExtra(tiposAlvo, tiposPk, dia) {
    let m = 1;
    const d = dia === undefined ? diaSazonal() : dia;
    if (d) {
      if (tiposPk?.includes(d.tipo)) m *= 2;
      if (!d.escudo && tiposAlvo?.includes(d.tipo)) m /= 4;
    }
    const bp = bpBestiario();
    if (bp && catCaca.bst?.multBestiario) m *= catCaca.bst.multBestiario(bp, [...new Set(tiposAlvo ?? [])]);
    return m;
  }
  // o tipo do dia mexe nesta hunt (selvagem do tipo) ou no seu Pokémon?
  function diaPesa(h, pk, d = diaSazonal()) {
    if (!d) return false;
    if (pk?.tipos?.includes(d.tipo)) return true;
    if (d.escudo) return false;
    return (h?.especies ?? []).some((e) => catCaca.porId.get(Number(e.pokeId))?.tipos.includes(d.tipo));
  }
  const assinaturaDano = () => { const d = diaSazonal(); const bp = bpBestiario(); return `${d ? `${d.tipo}${d.escudo ? 'e' : ''}` : ''}|${bp ? Object.values(bp).join('.') : ''}`; };

  const ctxCaca = () => ({
    tabela: estado.tabela,
    diag: DIAGONAL,
    ampliacao: estado.ampliacaoHunt ?? 1.5,
    multHp: estado.multHpSelvagem ?? 5,
    calib: caca.dados.calib.n >= 5 ? caca.dados.calib.r : 1,
    especie: (id) => catCaca.porId.get(Number(id)) ?? null,
    hpVisto: (id, nivel) => caca.dados.hp[`${id}:${nivel}`]?.m ?? null,
    padrao: padraoAprendido(),
    prey: preyComo(preyAtivo()),
    multDano: (info, pk) => multDanoExtra(info.tipos, pk.tipos),
  });

  // ritmo padrão dos mapas: a mediana dos mapas já medidos
  function padraoAprendido() {
    const med = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
    const ms = Object.values(caca.dados.mapas);
    const aoe = med(ms.filter((m) => m.aoe).map((m) => m.aoe.casas));
    const solo = med(ms.filter((m) => m.solo).map((m) => m.solo.casas));
    return { ...(aoe ? { casasPorGrupo: aoe } : {}), ...(solo ? { casasPorAlvo: solo } : {}) };
  }

  const huntDoSlug = (slug) => estado.hunts.get(slug) ?? null;
  const ehHuntDeFarm = (h) => h && Array.isArray(h.especies) && h.especies.length && !/^torre_/.test(h.slug ?? '');

  // acha as casas andadas que fazem o modelo bater com o medido
  function ajustarMapa(slug, med) {
    const h = huntDoSlug(slug);
    if (!h || !med?.pk || !window.PkhCaca) return;
    const kph = med.abates / (med.ativoMs / 3_600_000);
    const ctx = { ...ctxCaca(), prey: preyComo(new Map(Object.entries(med.prey ?? {}).map(([k, v]) => [Number(k), v]))), multDano: (info, p) => multDanoExtra(info.tipos, p.tipos, med.dia ?? null) };
    const campo = med.pk.aoe ? 'casasPorGrupo' : 'casasPorAlvo';
    const pk = { ...med.pk, passoMs: med.passoMs ?? med.pk.passoMs };
    const prever = (casas) => PkhCaca.estimarHunt(h, pk, ctx, { [campo]: casas })?.kph ?? 0;
    let lo = 0.2;
    let hi = 40;
    if (prever(lo) < kph) { lo = hi = 0.2; } else if (prever(hi) > kph) { lo = hi = 40; } else {
      for (let i = 0; i < 25; i++) { const m = (lo + hi) / 2; if (prever(m) > kph) lo = m; else hi = m; }
    }
    const casas = (lo + hi) / 2;
    const mapa = (caca.dados.mapas[slug] ??= {});
    mapa[med.pk.aoe ? 'aoe' : 'solo'] = { casas: +casas.toFixed(2), abates: med.abates };
    salvarCaca();
  }

  // ---- medição ao vivo
  function chaveDaSessao(p) {
    const z = estado.zona;
    if (!z?.slug || z.semFarm || z.torre || !p) return null;
    const aoe = p.tmAoe === true || p.tmAoe === 'true' || p.tmAoe === 1;
    return `${z.slug}|${p.id}|${aoe ? 1 : 0}|${nomeBike() ?? 'pe'}|${Math.round(Math.log(Number(p.level) || 1) * 20)}|${preyDaHunt(huntDoSlug(z.slug))?.sig ?? ''}|${(() => { const d = diaSazonal(); return d ? `${d.tipo}${d.escudo ? 'e' : ''}` : ''; })()}`;
  }
  function aoAbate(agora, xpBase) {
    const p = pkDoId(estado.eu?.activeId);
    const chave = chaveDaSessao(p);
    if (!chave) return;
    const h = huntDoSlug(estado.zona.slug);
    if (!ehHuntDeFarm(h)) return;
    let s = caca.sessao;
    let dt = 0;
    if (!s || s.chave !== chave) {
      s = caca.sessao = { chave, slug: estado.zona.slug, abates: 0, xp: 0, ativoMs: 0, ultimo: agora, inicio: agora };
    } else {
      dt = agora - s.ultimo < PAUSA_MAX_MS ? agora - s.ultimo : 0;
      s.ativoMs += dt;
      s.ultimo = agora;
    }
    s.abates++;
    s.xp += xpBase || PkhCaca.xpDoNivel(h.nivel);
    // acumula por configuração (entre sessões) e reajusta o ritmo do mapa de tempos em tempos
    const med = (caca.dados.medicoes[chave] ??= { slug: s.slug, abates: 0, ativoMs: 0 });
    med.abates++;
    med.ativoMs += dt;
    med.em = agora;
    const pk = catCaca.pronto ? pkParaModelo(p) : null;
    if (pk) { med.pk = pk; med.passoMs = pk.passoMs; }
    if (med.dia === undefined) med.dia = diaSazonal();
    if (!med.prey) {
      const mapa = preyAtivo();
      const pr = {};
      for (const e of h.especies) { const m = mapa.get(idAtual(e.pokeId)); if (m) pr[idAtual(e.pokeId)] = m; }
      med.prey = pr;
    }
    if (med.ativoMs > 120_000 && med.abates % 20 === 0) ajustarMapa(s.slug, med);
    salvarCaca();
    agendar();
  }

  // calibra o dano do modelo com o dano real dos seus golpes
  const memoGolpes = new Map();
  function aoAtaqueCaca(e) {
    if (!catCaca.pronto || !window.PkhCaca || !(e.dano > 0) || e.por !== 'jogador') return;
    const p = pkDoId(estado.eu?.activeId);
    const pk = p ? pkParaModelo(p) : null;
    const mob = estado.mobs.get(e.slot);
    if (!pk || !mob?.n || !mob.nv) return;
    const info = catCaca.porNome.get(chaveNome(mob.n));
    if (!info) return;
    const km = `${pk.id}|${pk.nivel}|${info.id}|${mob.nv}`;
    let gc = memoGolpes.get(km);
    if (!gc) {
      const alvo = { tipos: info.tipos, def: PkhCaca.statSelvagem(info.base.def, mob.nv), spDef: PkhCaca.statSelvagem(info.base.spDef, mob.nv) };
      gc = PkhCaca.golpesContra(pk, alvo, { tabela: estado.tabela, diag: DIAGONAL, ampliacao: estado.ampliacaoHunt ?? 1.5, calib: 1 });
      if (memoGolpes.size > 50) memoGolpes.clear();
      memoGolpes.set(km, gc);
    }
    const { golpes, inv } = gc;
    const nome = /^Z-Move/i.test(e.golpe ?? '') ? 'Z-Move' : e.golpe;
    const g = nome === 'Investida' || /investida|tackle/i.test(nome ?? '') ? inv : golpes.find((x) => x.nome === nome);
    if (!g?.d) return;
    const r = e.dano / g.d / (preyAtivo().get(idAtual(info.id))?.dano ?? 1) / multDanoExtra(info.tipos, pk.tipos);
    if (!(r > 0.2 && r < 5)) return; // bônus fora do modelo (Prey, Bestiário, tipo do dia): ignora
    const c = caca.dados.calib;
    const a = c.n < 10 ? 0.3 : 0.05;
    c.r = c.r * (1 - a) + r * a;
    c.n++;
    salvarCaca();
  }
  function anotarHpMob(b) {
    if (!b?.n || !b.nv || !(b.mhp > 0) || !ehSelvagem(b)) return;
    const info = catCaca.porNome.get(chaveNome(b.n));
    if (!info) return;
    const d = diaSazonal();
    if (d && !d.escudo && info.tipos.includes(d.tipo)) return;
    const k = `${info.id}:${b.nv}`;
    const reg = (caca.dados.hp[k] ??= { m: 0, n: 0 });
    if (reg.n >= 40) return;
    reg.m = (reg.m * reg.n + b.mhp) / (reg.n + 1);
    reg.n++;
    salvarCaca();
  }

  // ---- ranking: calculado em pedaços, só quando algo que pesa na conta muda
  let calculo = null; // { chave, fila, linhas }
  function linhasCaca() {
    const p = pkDaAba();
    if (!p || !catCaca.pronto || !window.PkhCaca) return null;
    const pk = pkParaModelo(p);
    if (!pk) return null;
    const chave = JSON.stringify([pk.id, Math.round(Math.log(pk.nivel) * 50), pk.aoe, pk.z?.tipo, Math.round(pk.passoMs / 20), caca.dados.calib.n >= 5 ? caca.dados.calib.r.toFixed(2) : 1, JSON.stringify(caca.dados.mapas).length, Object.values(caca.dados.medicoes).reduce((t, m) => t + Math.floor(m.abates / 50), 0), estado.eu?.level, estado.hunts.size, (preyAtivo(), memoPrey.k), assinaturaDano()]);
    if (caca.cache?.chave === chave) return caca.cache;
    if (calculo?.chave !== chave) {
      const nivelTr = Number(estado.eu?.level) || 0;
      calculo = { chave, pk, ctx: ctxCaca(), fila: [...estado.hunts.values()].filter((h) => ehHuntDeFarm(h) && h.nivel <= nivelTr), linhas: [] };
      setTimeout(calcularPedaco, 0);
    }
    // enquanto calcula, mostra o ranking anterior do mesmo Pokémon
    return caca.cache?.pk?.id === pk.id ? caca.cache : null;
  }
  function calcularPedaco() {
    const c = calculo;
    if (!c) return;
    const fim = performance.now() + 8; // no máximo ~8 ms por vez
    while (c.fila.length && performance.now() < fim) {
      const h = c.fila.shift();
      const mapa = caca.dados.mapas[h.slug];
      const doMapa = mapa ? (c.pk.aoe ? (mapa.aoe ? { casasPorGrupo: mapa.aoe.casas } : null) : (mapa.solo ? { casasPorAlvo: mapa.solo.casas } : null)) : null;
      let r;
      try { r = PkhCaca.estimarHunt(h, c.pk, c.ctx, doMapa); } catch { r = null; }
      if (!r || r.inviavel) continue;
      // medido com esta mesma configuração? vale o medido
      const pr = preyDaHunt(h);
      const sig = pr?.sig ?? '';
      const dd = diaSazonal();
      const diaAgora = dd ? `${dd.tipo}${dd.escudo ? 'e' : ''}` : '';
      const med = Object.entries(caca.dados.medicoes).find(([k, m]) => { const q = k.split('|'); return m.slug === h.slug && q[1] === String(c.pk.id) && q[2] === (c.pk.aoe ? '1' : '0') && (q[5] ?? '') === sig && ((q[6] ?? '') === diaAgora || (!diaPesa(h, c.pk, dd) && !diaPesa(h, c.pk, m.dia ?? null))) && m.ativoMs >= 120_000; })?.[1];
      const kphMed = med ? med.abates / (med.ativoMs / 3_600_000) : null;
      const kph = kphMed ?? r.kph;
      c.linhas.push({ h, r, kph, prey: pr, medido: kphMed != null, mapa: !!doMapa, xpH: kph * r.xpAbate, ouroH: kph * r.ouroAbate });
    }
    if (c.fila.length) { setTimeout(calcularPedaco, 30); return; }
    if (calculo !== c) return;
    caca.cache = { chave: c.chave, pk: c.pk, linhas: c.linhas, em: Date.now() };
    calculo = null;
    agendar();
  }

  const fmtCurto = (n) => {
    const v = Number(n) || 0;
    if (v >= 1e9) return `${(v / 1e9).toFixed(v >= 1e10 ? 0 : 1).replace('.', ',')}B`;
    if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace('.', ',')}M`;
    if (v >= 1e3) return `${Math.round(v / 1e3)}k`;
    return String(Math.round(v));
  };

  function htmlAgora(c) {
    const s = caca.sessao;
    const z = estado.zona;
    if (!s || !z || s.slug !== z.slug || Date.now() - s.ultimo > 5 * 60_000) return '';
    const h = huntDoSlug(s.slug);
    if (!h) return '';
    const horas = s.ativoMs / 3_600_000;
    if (s.abates < 5 || horas <= 0) return `<div class="agora"><div class="rot">Medindo ${esc(h.nome)}</div><div class="mudo">${s.abates} abate${s.abates === 1 ? '' : 's'} até agora…</div></div>`;
    const kph = s.abates / horas;
    const lin = c?.linhas.find((l) => l.h.slug === s.slug);
    const meu = s.xp / horas;
    // compara com o mesmo número da linha do ranking (medido ✓ ou estimado ≈)
    const ref = lin?.xpH > 0 ? lin.xpH : null;
    const pct = ref ? Math.round((meu / ref - 1) * 100) : null;
    // só sugere trocar com folga maior que a incerteza da estimativa
    // (medido 8% · mapa medido com outro Pokémon 15% · mapa nunca medido 30%), e só depois de 3 min aqui
    const folga = (l) => (l.medido ? 1.08 : l.mapa ? 1.15 : 1.3);
    const outra = s.ativoMs < 180_000 ? null : c?.linhas.filter((l) => l.h.slug !== s.slug && l.xpH > meu * folga(l)).sort((a, b) => b.xpH - a.xpH)[0] ?? null;
    return `<div class="agora${outra ? ' alerta' : ''}">
      <div class="rot">Agora · ${esc(h.nome)} · ${Math.round(s.ativoMs / 60_000)} min</div>
      <div class="val"><b>${fmtCurto(meu)}</b><span>XP/h base · ${num(Math.round(kph))} abates/h</span></div>
      ${pct != null ? `<div class="mudo">${pct >= -3 && pct <= 3 ? 'igual' : pct > 0 ? `${pct}% acima` : `${-pct}% abaixo`} ${lin.medido ? 'da sua média aqui' : 'da estimativa'} (${fmtCurto(ref)})</div>` : '<div class="mudo">aprendendo o ritmo deste mapa…</div>'}
      ${outra ? `<div class="acao">↗ ${esc(outra.h.nome)} ${outra.medido ? 'rendeu' : 'deve render'} ~${fmtCurto(outra.xpH)} (+${Math.round((outra.xpH / meu - 1) * 100)}%)${outra.medido ? '' : '<small> · estimado</small>'}</div>` : ''}
    </div>`;
  }

  function htmlPreyAtiva() {
    const mapa = preyAtivo();
    if (!mapa.size) return '';
    const itens = [];
    for (const [id, m] of mapa) {
      const nome = catCaca.porId.get(id)?.nome ?? `#${id}`;
      const ef = [m.spawn ? `+${m.spawn} spawn` : '', m.dano ? `+${Math.round((m.dano - 1) * 100)}% dano` : '', m.defesa ? `−${m.defesa}% dano sofrido` : ''].filter(Boolean).join(', ');
      itens.push(`${esc(nome)} <span class="prey">${ef}</span>`);
    }
    return `<div class="mudo pq">Prey: ${itens.join(' · ')}</div>`;
  }

  function htmlCaca() {
    if (!estado.eu) return '<div class="vazio">Esperando o jogo conectar…</div>';
    carregarCatalogoCaca();
    if (!catCaca.pronto) return '<div class="vazio">Carregando as hunts…</div>';
    if (!window.PkhCaca) return '<div class="vazio">Modelo de caça indisponível.</div>';
    const p = pkDaAba();
    if (!p) return '<div class="vazio">Escolha um Pokémon.</div>';
    const c = linhasCaca();
    const agora = htmlAgora(c);
    if (minimizado) return agora || '<div class="vazio">Cace um pouco para medir o ritmo.</div>';
    const ordem = caca.ordem === 'ouro' ? 'ouroH' : 'xpH';
    const opcoes = (estado.eu.pokemons ?? []).filter((x) => x.slot != null).sort((a, b) => a.slot - b.slot);
    if (!opcoes.some((x) => x.id === p.id)) opcoes.unshift(p);
    const pk = c?.pk ?? pkParaModelo(p);
    const bike = nomeBike();
    const cab = `
      ${agora}
      <div class="cfg-caca">
        <select data-cacapk>${opcoes.map((x) => `<option value="${esc(x.id)}"${x.id === p.id ? ' selected' : ''}>${esc(x.nome)} · Nv ${num(x.level)}</option>`).join('')}</select>
        <span class="seg"><button data-cacaordem="xp" class="${ordem === 'xpH' ? 'on' : ''}">XP</button><button data-cacaordem="ouro" class="${ordem === 'ouroH' ? 'on' : ''}">Ouro</button></span>
      </div>
      <div class="mudo pq">${pk?.aoe ? 'AoE · ' : ''}${pk?.z ? `Z ${esc(NOME_PT[pk.z.tipo] ?? pk.z.tipo)} · ` : ''}${bike ? `bicicleta ${esc(NOME_BIKE[bike] ?? bike)}` : 'a pé'} · treinador Nv ${num(estado.eu.level)}${(() => { const d = diaSazonal(); return d ? ` · dia ${esc(NOME_PT[d.tipo] ?? d.tipo)}${d.escudo ? ' (Shield)' : ''}` : ''; })()} · XP sem bônus</div>${htmlPreyAtiva()}`;
    if (!c) return `${cab}<div class="vazio">${calculo ? 'Calculando as hunts…' : `Sem dados para ${esc(p.nome ?? 'este Pokémon')}.`}</div>`;
    const top = c.linhas.slice().sort((a, b) => b[ordem] - a[ordem]).slice(0, 12);
    return `${cab}
      <div class="ranking">${top.map((l, i) => `
        <div class="hl${estado.zona?.slug === l.h.slug ? ' aqui' : ''}" title="${num(Math.round(l.kph))} abates/h · ${l.medido ? 'medido por você com este Pokémon' : l.mapa ? 'estimado com o ritmo medido deste mapa' : 'estimado (mapa ainda não medido)'}">
          <span class="i">${i + 1}</span>
          <span class="n">${esc(l.h.nome)} <small>Nv ${num(l.h.nivel)}</small>${l.prey ? `<em class="prey" title="Prey ativa nesta hunt">${l.prey.spawn ? `+${l.prey.spawn}` : ''}${l.prey.spawn && l.prey.dano > 1 ? ' · ' : ''}${l.prey.dano > 1 ? `${Math.round((l.prey.dano - 1) * 100)}%` : ''}</em>` : ''}</span>
          <span class="v"><b>${fmtCurto(l[ordem])}</b>${l.medido ? '<i class="ok">✓</i>' : l.mapa ? '' : '<i>≈</i>'}</span>
        </div>`).join('')}
      </div>
      <div class="mudo pq">✓ medido por você · ≈ mapa ainda não medido${c.linhas.some((l) => l.prey) ? ' · <em class="prey">Prey</em> já na conta' : ''}</div>`;
  }

  // ---------------------------------------------------------------- configuração (vem da ponte.js)
  let config = { painel: true, replays: { ativo: false, avisar: true, categorias: {} } };

  let qtdReplays = null;
  function aplicarConfig(c, qtd) {
    if (!c || typeof c !== 'object') return;
    if (!c.painel) caca.pkId = null;
    config = c;
    if (qtd != null) qtdReplays = qtd;
    if (raiz) raiz.getRootNode().host.style.display = config.painel ? '' : 'none';
    pintarMenu();
    ultimoHtml = '';
    agendar();
  }
  // muda a configuração a partir do próprio jogo (a ponte salva e devolve)
  const salvarConfig = (parcial) => window.postMessage({ pkh: 'main', tipo: 'salvarConfig', config: parcial }, location.origin);

  // Alt+Shift+P mostra/esconde o painel
  window.addEventListener('keydown', (e) => {
    if (!(e.altKey && e.shiftKey && e.code === 'KeyP')) return;
    e.preventDefault();
    const painel = !config.painel;
    aplicarConfig({ ...config, painel });
    salvarConfig({ painel });
    avisar(painel ? 'Painel ligado' : 'Painel escondido · Alt+Shift+P traz de volta');
  }, true);

  window.addEventListener('message', (ev) => {
    if (ev.source !== window || ev.origin !== location.origin) return;
    const d = ev.data;
    if (!d || d.pkh !== 'ponte') return;
    if (d.tipo === 'config') aplicarConfig(d.config, d.qtd);
    else if (d.tipo === 'pedirFita') pedirFita(d.pedido ?? {});
    else if (d.tipo === 'replaySalvo') avisar(`🎞️ Replay salvo${d.meta?.oponente ? ` · contra ${d.meta.oponente}` : ''}`);
  });
  window.postMessage({ pkh: 'main', tipo: 'pedirConfig' }, location.origin);

  // ---------------------------------------------------------------- replays de PvP
  // Qualquer mensagem que traga um objeto com "atores" + "quadros" é um replay
  // (é o formato que o player de replays do jogo usa).
  const CATEGORIA_POR_MENSAGEM = {
    pvp: 'ranqueado', amigos: 'amistoso', guild: 'guerra', ginasio: 'ginasio', campeonato: 'campeonato',
    showdown: 'showdown', comunidade: 'torneio', treino: 'treino', raid: 'raid',
  };
  const replaysVistos = new Set();

  function hashTexto(txt) {
    let h = 2166136261;
    for (let i = 0; i < txt.length; i++) { h ^= txt.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }

  function acharReplays(obj, pai, prof, achados) {
    if (!obj || typeof obj !== 'object' || prof > 6) return;
    if (Array.isArray(obj.atores) && Array.isArray(obj.quadros)) { achados.push({ replay: obj, pai }); return; }
    if (Array.isArray(obj)) { for (const x of obj) acharReplays(x, obj, prof + 1, achados); return; }
    for (const k of Object.keys(obj)) acharReplays(obj[k], obj, prof + 1, achados);
  }

  // ---------------------------------------------------------------- torneios
  // Quando você abre a tela de um torneio (campeonato, showdown ou torneio da
  // comunidade), o jogo manda o pacote dele: nome, inscritos, sua seed e, no
  // fim, o pódio e a classificação. Guardamos os torneios em que você se
  // inscreveu para a página de perfil.
  const MODO_TORNEIO = { campeonato: 'campeonato', showdown: 'showdown', comunidade: 'torneio' };
  let torneioAberto = null; // { modo, id, nome } do último torneio visto (para marcar os replays)

  function capturarTorneio(m) {
    const modo = MODO_TORNEIO[m.t];
    const c = m.campeonato;
    if (!modo || m.recusa || m.fita || m.andou || !c?.id) return;
    torneioAberto = { modo, id: c.id, nome: c.nome ?? null, numero: c.numero ?? null };
    const eu = m.eu ?? {};
    if (!eu.inscrito) return;
    const ch = m.chave ?? null;
    const podio = ch?.podio ?? null;
    const nickDaSeed = (seed) => (Array.isArray(m.inscritos) ? m.inscritos.find((i) => i.seed === seed)?.nick : null) ?? null;
    const lugarPodio = podio && eu.seed != null ? [podio.campeao, podio.vice, podio.terceiro].indexOf(eu.seed) + 1 : 0;
    const minha = eu.seed != null && Array.isArray(ch?.classificacao) ? ch.classificacao.find((x) => x?.seed === eu.seed) ?? null : null;
    const pos = Number(minha?.posicao ?? minha?.colocacao ?? minha?.lugar ?? minha?.pos) || null;
    // chave completa: o jogo monta a chave (dupla eliminação) só com o número de
    // participantes; os resultados vêm em "partidas" e os nomes em "inscritos".
    const detalhes = {
      participantes: Number(ch?.participantes) || null,
      podio: podio ?? null,
      inscritos: Array.isArray(m.inscritos) && m.inscritos.length ? m.inscritos.filter((i) => i?.seed != null).map((i) => [i.seed, i.nick ?? null]) : null,
      partidas: Array.isArray(m.partidas) ? m.partidas.filter((x) => x?.id).map((x) => ({
        id: x.id, v: x.vencedor ?? null, p: x.perdedor ?? null, a: x.a ?? null, b: x.b ?? null,
        pa: x.placar?.a ?? null, pb: x.placar?.b ?? null, wo: x.estado === 'wo' || undefined, rep: x.temReplay || undefined,
      })) : null,
      replaysAbertos: c.replaysAbertos ?? null,
    };
    window.postMessage({
      pkh: 'main',
      tipo: 'torneio',
      detalhes,
      registro: {
        chave: `${modo}:${c.id}`,
        modo,
        id: c.id,
        nome: c.nome ?? null,
        numero: c.numero ?? null,
        participantes: Number(ch?.participantes) || (Array.isArray(m.inscritos) ? m.inscritos.length : null),
        seed: eu.seed ?? null,
        meuNick: estado.eu?.nick ?? null,
        concluido: !!ch?.concluidaEm,
        concluidaEm: ch?.concluidaEm ?? null,
        lugar: lugarPodio || pos || null,
        campeao: podio ? nickDaSeed(podio.campeao) : null,
        vistoEm: new Date().toISOString(),
      },
    }, location.origin);
  }

  // A página do torneio (extensão) pede o replay de uma partida. É o mesmo
  // pedido que o jogo faz quando você clica em "Assistir" na chave.
  const TIPO_FITA = { campeonato: 'campeonato.fita', showdown: 'showdown.fita', torneio: 'comunidade.fita' };
  function pedirFita({ modo, id, partida, nome, numero }) {
    if (!TIPO_FITA[modo] || !id || !partida || socketDoJogo?.readyState !== 1) return false;
    torneioAberto = { modo, id, nome: nome ?? null, numero: numero ?? null };
    socketDoJogo.send(JSON.stringify({ t: TIPO_FITA[modo], id, partida }));
    return true;
  }

  function capturarReplays(m) {
    if (!config.replays?.ativo) return;
    const categoria = CATEGORIA_POR_MENSAGEM[m.t] ?? 'outro';
    if (config.replays.categorias?.[categoria] === false) return;
    const achados = [];
    acharReplays(m, null, 0, achados);
    for (const { replay, pai } of achados) {
      const meta = {};
      if (pai && !Array.isArray(pai)) {
        for (const [k, v] of Object.entries(pai)) {
          if (v === replay || k === 'replay') continue;
          if (v == null || typeof v !== 'object' || JSON.stringify(v).length < 2000) meta[k] = v;
        }
      }
      const base = meta.id ?? meta.partida ?? hashTexto(JSON.stringify([
        replay.slug, replay.dur, replay.quadros.length, replay.atores.map((a) => a.pid ?? a.n), replay.quadros[0],
      ]));
      // replays de torneio: o id da partida só é único dentro do torneio
      const torneio = torneioAberto && MODO_TORNEIO[m.t] === torneioAberto.modo ? torneioAberto : null;
      const id = torneio ? `${categoria}-${torneio.id}-${base}` : `${categoria}-${base}`;
      if (replaysVistos.has(id)) continue;
      replaysVistos.add(id);
      window.postMessage({
        pkh: 'main',
        tipo: 'replay',
        registro: {
          id,
          categoria,
          mensagem: m.t,
          salvoEm: new Date().toISOString(),
          meuNick: estado.eu?.nick ?? null,
          meta,
          torneio,
          replay,
        },
      }, location.origin);
    }
  }

  // ---------------------------------------------------------------- WebSocket (só escuta)
  const WSOriginal = window.WebSocket;
  let socketDoJogo = null;
  function aoMensagem(ev) {
    if (typeof ev.data !== 'string' || ev.data.length < 8) return;
    const doHelper = /"t":"(welcome|estado|campo|batalha)/.test(ev.data.slice(0, 40));
    const temReplay = config.replays?.ativo && ev.data.length > 500 && ev.data.includes('"atores"');
    const doTorneio = /"t":"(campeonato|showdown|comunidade)"/.test(ev.data.slice(0, 60));
    if (!doHelper && !temReplay && !doTorneio) return;
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (doTorneio) { try { capturarTorneio(m); } catch (err) { console.warn('[PokeIdle Helper] torneio', err); } }
    if (temReplay) { try { capturarReplays(m); } catch (err) { console.warn('[PokeIdle Helper] replay', err); } }
    if (doHelper) { try { processar(m); } catch (err) { console.warn('[PokeIdle Helper]', err); } }
  }
  function WebSocketEspiao(url, protocolos) {
    const ws = protocolos === undefined ? new WSOriginal(url) : new WSOriginal(url, protocolos);
    try {
      if (new URL(url, location.href).host === location.host) {
        ws.addEventListener('message', aoMensagem);
        socketDoJogo = ws;
      }
    } catch { /* url estranha: ignora */ }
    return ws;
  }
  WebSocketEspiao.prototype = WSOriginal.prototype;
  Object.setPrototypeOf(WebSocketEspiao, WSOriginal);
  window.WebSocket = WebSocketEspiao;

  // ---------------------------------------------------------------- análise de tipo
  function analisarDefesa(tipos) {
    const fraco = [];
    const resiste = [];
    for (const atq of TIPOS) {
      const v = efetividade(atq, tipos[0], tipos[1]);
      if (v >= 2) fraco.push({ tipo: atq, v });
      else if (v < 1) resiste.push({ tipo: atq, v });
    }
    fraco.sort((a, b) => b.v - a.v);
    resiste.sort((a, b) => a.v - b.v);
    return { fraco, resiste };
  }

  function analisarAtaque(tipos) {
    const forte = [];
    for (const def of TIPOS) if (melhorAtaque(tipos, [def]) >= 2) forte.push({ tipo: def, v: 2 });
    return forte;
  }

  function tiposDeAtaqueDo(pk) {
    const t = (pk.tipos ?? []).map(up);
    const tm = pk.tmElemental;
    const tmTipo = typeof tm === 'string' ? tm : (tm && (tm.tipo || tm.type));
    if (tmTipo && TIPOS.includes(up(tmTipo)) && !t.includes(up(tmTipo))) t.push(up(tmTipo));
    return t;
  }

  // ---------------------------------------------------------------- grupos da zona
  // Espécies agrupadas por tipagem (linhas evolutivas costumam ter a mesma).
  function gruposDaZona() {
    const especies = estado.zona ? [...estado.zona.especies.values()] : [];
    const c = estado.combate;
    const chaveLuta = c?.chave ?? null;
    if (chaveLuta && !especies.some((e) => e.chave === chaveLuta)) {
      especies.push({ chave: chaveLuta, nome: c.nome, pokeId: c.pokeId, tipos: c.tipos, nvMin: c.level, nvMax: c.level, hpMax: c.maxHp });
    }
    const grupos = new Map();
    for (const e of especies) {
      const k = e.tipos.length ? e.tipos.join('/') : `?${e.chave}`;
      let g = grupos.get(k);
      if (!g) grupos.set(k, (g = { chave: k, nomes: [], especies: [], tipos: e.tipos, nvMin: null, nvMax: null, peso: 0, luta: false }));
      const luta = e.chave === chaveLuta;
      if (luta) { g.luta = true; g.nomes.unshift(e.nome); g.especies.unshift(e); } else { g.nomes.push(e.nome); g.especies.push(e); }
      g.peso += e.pontos || e.vistos || 1;
      for (const nv of [e.nvMin, e.nvMax]) {
        if (nv == null) continue;
        if (g.nvMin == null || nv < g.nvMin) g.nvMin = nv;
        if (g.nvMax == null || nv > g.nvMax) g.nvMax = nv;
      }
    }
    const lista = [...grupos.values()];
    for (const g of lista) g.nome = g.nomes.join(' · ');
    return lista.sort((a, b) => b.luta - a.luta || b.peso - a.peso);
  }

  // O adversário "pior caso" de um grupo: o de maior nível / maior HP.
  function adversarioDoGrupo(g) {
    const c = estado.combate;
    if (g.luta && c) {
      return { nome: c.nome, pokeId: c.pokeId, tipos: c.tipos, level: Math.max(c.level ?? 0, g.nvMax ?? 0) || c.level, hpMax: Math.max(c.maxHp ?? 0, ...g.especies.map((e) => e.hpMax ?? 0)) || null };
    }
    const e = [...g.especies].sort((a, b) => (b.nvMax ?? 0) - (a.nvMax ?? 0))[0];
    return { nome: e.nome, pokeId: e.pokeId, tipos: g.tipos, level: g.nvMax ?? e.nvMax ?? 1, hpMax: Math.max(...g.especies.map((x) => x.hpMax ?? 0)) || null };
  }

  // ---------------------------------------------------------------- avaliação de duelo
  // Quantos golpes para derrubar o adversário e quantos golpes aguenta.
  function duelo(pk, adv) {
    const meus = (pk.tipos ?? []).map(up);
    const ofensivo = melhorAtaque(tiposDeAtaqueDo(pk), adv.tipos);
    const recebe = meus.length ? adv.tipos.reduce((m, a) => Math.max(m, efetividade(a, meus[0], meus[1])), 0) : 1;
    // o selvagem usa golpes dos dois tipos; para o duelo vale a média, não o pior caso
    const recebeMedio = meus.length ? adv.tipos.reduce((s, a) => s + efetividade(a, meus[0], meus[1]), 0) / adv.tipos.length : 1;
    const eu = statsDoMeu(pk);
    const ele = statsDoAdversario(adv);
    const hpAdv = adv.hpMax || statSelvagem(infoCatalogo(adv.nome, adv.pokeId)?.base?.hp, ele.nivel) * 5;
    const meuHp = Number(pk.maxHp) || Number(pk.hp) || 1;

    const danoMeu = danoBase(eu.nivel, pwDe(`meu:${chaveNome(pk.nome)}`, calib.pwJog), eu.atk, ele.def) * 1.5 * ofensivo * calib.jog;
    const danoDele = danoBase(ele.nivel, pwDe(`sel:${chaveNome(adv.nome)}`, calib.pwSel), ele.atk, eu.def) * 1.5 * recebeMedio * estado.multDanoSelvagem * calib.sel;

    const golpesPraMatar = danoMeu > 0 ? Math.max(1, Math.ceil(hpAdv / danoMeu)) : Infinity;
    if (estado.zona?.torre) {
      // Torre: sem poção. Conta o HP de agora, e o que sobra passa para o próximo.
      // Enquanto você dá os seus golpes (um a cada 0,9 s), ele bate a cada 1,4 s.
      const hpAgora = pk.hp != null ? Math.max(0, Number(pk.hp)) : meuHp;
      const golpesQueAguenta = danoDele > 0 ? Math.max(0, Math.floor(hpAgora / danoDele)) : Infinity;
      const levaPorLuta = Number.isFinite(golpesPraMatar) ? Math.max(1, Math.ceil((golpesPraMatar * 0.9) / 1.4)) : Infinity;
      const custo = levaPorLuta * danoDele;
      const inimigos = !Number.isFinite(golpesPraMatar) ? 0 : custo > 0 ? Math.floor(hpAgora / custo) : Infinity;
      const margem = Number.isFinite(levaPorLuta) ? golpesQueAguenta / levaPorLuta : 0;
      return { ofensivo, recebe, golpesPraMatar, golpesQueAguenta, margem, inimigos, torre: true, hpPct: meuHp ? hpAgora / meuHp : null, vence: inimigos >= 1, folgado: inimigos >= 3 };
    }
    const golpesQueAguenta = danoDele > 0 ? Math.max(0, Math.floor(meuHp / danoDele)) : Infinity;
    const margem = golpesQueAguenta / golpesPraMatar;
    return { ofensivo, recebe, golpesPraMatar, golpesQueAguenta, margem, vence: margem >= 1, folgado: margem >= MARGEM_SEGURA };
  }

  function avaliar(pk, alvos) {
    const vivo = !(pk.hp != null && pk.hp <= 0);
    const porAlvo = alvos.map((a) => ({ ...duelo(pk, adversarioDoGrupo(a)), alvo: a }));
    const principal = porAlvo[0];
    const vence = porAlvo.every((x) => x.vence);
    // vence todos → mais rápido é melhor; senão, quem aguenta mais
    const somaPeso = alvos.reduce((s, a) => s + a.peso, 0) || 1;
    const velocidade = porAlvo.reduce((s, x) => s + (x.alvo.peso / somaPeso) / x.golpesPraMatar, 0);
    const piorMargem = Math.min(...porAlvo.map((x) => x.margem));
    const inimigos = principal?.torre ? Math.min(...porAlvo.map((x) => x.inimigos)) : null;
    return { pk, vivo, porAlvo, principal, vence: vivo && vence, velocidade, piorMargem, inimigos };
  }

  const ordenar = (a, b) =>
    (b.vivo - a.vivo) || (b.vence - a.vence)
    // na torre: quem dá conta de mais adversários seguidos sem poção (até 5 já basta)
    || (a.inimigos != null && b.inimigos != null ? Math.min(5, b.inimigos) - Math.min(5, a.inimigos) : 0)
    || (a.vence ? b.velocidade - a.velocidade : (b.piorMargem - a.piorMargem) || (b.velocidade - a.velocidade))
    || ((Number(b.pk.level) || 0) - (Number(a.pk.level) || 0));

  function sugestoes(alvos) {
    const todos = estado.eu?.pokemons ?? [];
    const party = todos.filter((p) => p.slot != null).map((p) => avaliar(p, alvos)).sort(ordenar);
    const caixa = todos.filter((p) => p.slot == null).map((p) => avaliar(p, alvos)).sort(ordenar);
    return { party, melhorCaixa: caixa[0] ?? null };
  }

  // ---------------------------------------------------------------- UI
  let minimizado = false;
  try { minimizado = localStorage.getItem('pkHelper.min') === '1'; } catch { /* sem storage */ }

  const CSS = `
    :host { all: initial; }
    .painel { position: fixed; top: 64px; right: 12px; width: 270px; z-index: 2147483000;
      font: 12px/1.4 system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #ece6f7;
      background: rgba(24, 18, 36, .94); border: 1px solid #4a3a6e; border-radius: 10px;
      box-shadow: 0 6px 20px rgba(0,0,0,.4); user-select: none; overflow: hidden; }
    .topo { display: flex; align-items: center; gap: 6px; padding: 5px 8px; cursor: move;
      border-bottom: 1px solid #3a2d55; font-weight: 600; font-size: 11px; color: #b8a9d9; }
    .topo span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .topo button { all: unset; cursor: pointer; padding: 0 4px; font-size: 13px; color: #b8a9d9; }
    .topo button:hover { color: #fff; }
    .menu { padding: 4px; border-bottom: 1px solid #3a2d55; background: #1d1530; }
    .menu[hidden] { display: none; }
    .menu button { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 8px; border-radius: 6px; cursor: pointer; font-size: 12px; color: #ece6f7; }
    .menu button:hover { background: #ffffff10; }
    .menu button span { flex: 1; }
    .menu small, .menu b { color: #8f80b3; font-size: 10px; font-weight: 600; }
    .menu .sw { width: 26px; height: 14px; border-radius: 7px; background: #3a2d55; position: relative; }
    .menu .sw::after { content: ''; position: absolute; top: 2px; left: 2px; width: 10px; height: 10px; border-radius: 50%; background: #cfc4ea; transition: .15s; }
    .menu .sw.on { background: #5ad16b; }
    .menu .sw.on::after { transform: translateX(12px); background: #fff; }
    .compacto .corpo { padding-bottom: 6px; }
    .compacto .rec { margin-top: 6px; }
    .corpo { padding: 0 10px 8px; max-height: 75vh; overflow: auto; user-select: text; }

    .rec { margin: 8px -2px 4px; padding: 8px 10px; border-radius: 8px;
      background: linear-gradient(135deg, #1f4a2c, #173822); border: 1px solid #3f9a5a; }
    .rec.alerta { background: linear-gradient(135deg, #4a2a1f, #38201a); border-color: #b0623f; }
    .rec .rot { font-size: 9px; letter-spacing: .08em; text-transform: uppercase; color: #9fe0b0; }
    .rec.alerta .rot { color: #ffb48f; }
    .rec .quem { display: flex; align-items: baseline; gap: 6px; margin-top: 2px; }
    .rec .quem b { font-size: 16px; font-weight: 800; color: #fff; }
    .rec .quem span { font-size: 11px; color: #c4e8cf; }
    .rec.alerta .quem span { color: #f0cbb8; }
    .rec .porque { font-size: 11px; color: #d6f0dd; margin-top: 2px; }
    .rec.alerta .porque { color: #f3d9cc; }
    .rec .acao { margin-top: 5px; font-size: 11px; font-weight: 700; color: #fff; }
    .rec .acao.ok { color: #9fe0b0; font-weight: 600; }

    .esp { padding: 7px 0; border-bottom: 1px solid #2e2445; }
    .cab { display: flex; align-items: baseline; gap: 6px; }
    .nome { font-size: 13px; font-weight: 700; flex: 1; min-width: 0; }
    .luta .nome::before { content: ''; display: inline-block; width: 7px; height: 7px; border-radius: 50%;
      background: #ff7a4d; margin-right: 6px; vertical-align: 1px; box-shadow: 0 0 6px #ff7a4d; }
    .nv { color: #8f80b3; font-size: 11px; white-space: nowrap; }
    .tipos { display: flex; gap: 3px; margin-top: 3px; }
    .chip { padding: 0 6px; border-radius: 8px; color: #fff; font-size: 10px; font-weight: 600; line-height: 16px; }
    .hp { height: 2px; background: #2e2445; border-radius: 1px; margin-top: 5px; overflow: hidden; }
    .hp i { display: block; height: 100%; background: #5ad16b; transition: width .2s; }
    .lin { display: flex; gap: 6px; margin-top: 4px; font-size: 11px; }
    .lin .r { flex: 0 0 44px; color: #8f80b3; }
    .lista { flex: 1; }
    .t { white-space: nowrap; margin-right: 7px; }
    .t i { display: inline-block; width: 6px; height: 6px; border-radius: 50%; margin-right: 3px; vertical-align: 1px; }
    .t b { font-size: 10px; color: #ffcf5c; margin-left: 2px; }
    .mudo { color: #8f80b3; }
    .vazio { color: #8f80b3; font-style: italic; padding: 8px 0; }
    .titulo { margin-top: 8px; font-size: 10px; color: #8f80b3; }
    .pk { display: flex; align-items: baseline; gap: 6px; padding: 2px 0; font-size: 11px; }
    .pk .n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pk .n small { color: #8f80b3; }
    .pk.morto { opacity: .4; }
    .pk .det { white-space: nowrap; }
    .bom { color: #7ee08a; } .ruim { color: #ff8a7a; }
    .aviso { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%) translateY(10px); z-index: 2147483001;
      background: rgba(24, 18, 36, .96); color: #ece6f7; border: 1px solid #3f9a5a; border-radius: 8px; padding: 7px 12px;
      font: 12px/1.3 system-ui, sans-serif; opacity: 0; transition: opacity .2s, transform .2s; pointer-events: none; }
    .aviso.on { opacity: 1; transform: translateX(-50%) translateY(0); }
    .ativo { font-size: 9px; color: #b8a9d9; border: 1px solid #4a3a6e; border-radius: 3px; padding: 0 3px; margin-left: 4px; }
    .abas { display: flex; gap: 2px; margin: 6px -2px 2px; padding: 2px; background: #1d1530; border-radius: 7px; }
    .abas button { all: unset; flex: 1; text-align: center; padding: 3px 0; border-radius: 5px; cursor: pointer; font-size: 11px; font-weight: 600; color: #b8a9d9; }
    .abas button.on { background: #4a3a6e; color: #fff; }
    .agora { margin: 6px -2px 4px; padding: 7px 9px; border-radius: 8px; background: #1f2a4a; border: 1px solid #3f5a9a; }
    .agora.alerta { background: #3a2a14; border-color: #b0843f; }
    .agora .rot { font-size: 9px; letter-spacing: .08em; text-transform: uppercase; color: #a9bdf0; }
    .agora.alerta .rot { color: #f0cf8f; }
    .agora .val { display: flex; align-items: baseline; gap: 6px; margin-top: 2px; }
    .agora .val b { font-size: 17px; font-weight: 800; color: #fff; }
    .agora .val span { font-size: 10px; color: #c9d3f0; }
    .agora .acao { margin-top: 4px; font-size: 11px; font-weight: 700; color: #ffe3a6; }
    .agora .acao small { font-weight: 400; color: #c9b98f; }
    .cfg-caca { display: flex; gap: 6px; align-items: center; margin-top: 6px; }
    .cfg-caca select { flex: 1; min-width: 0; background: #1d1530; color: #ece6f7; border: 1px solid #4a3a6e; border-radius: 6px; font: inherit; font-size: 11px; padding: 3px 4px; }
    .seg { display: flex; border: 1px solid #4a3a6e; border-radius: 6px; overflow: hidden; }
    .seg button { all: unset; cursor: pointer; padding: 2px 7px; font-size: 11px; color: #b8a9d9; }
    .seg button.on { background: #4a3a6e; color: #fff; }
    .pq { font-size: 10px; margin-top: 4px; }
    .ranking { margin-top: 4px; }
    .hl { display: flex; align-items: baseline; gap: 6px; padding: 3px 0; border-bottom: 1px solid #2e2445; font-size: 11px; }
    .hl .i { flex: 0 0 14px; color: #8f80b3; font-size: 10px; text-align: right; }
    .hl .n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .hl .n small { color: #8f80b3; }
    .prey { font-style: normal; font-size: 10px; font-weight: 700; color: #ffd36e; background: #ffd36e1f; border-radius: 4px; padding: 0 4px; margin-left: 4px; }
    .hl .v { white-space: nowrap; font-variant-numeric: tabular-nums; }
    .hl .v i { font-style: normal; color: #8f80b3; margin-left: 3px; font-size: 10px; }
    .hl .v i.ok { color: #7ee08a; }
    .hl.aqui .n { color: #a9bdf0; font-weight: 700; }
  `;

  // Aviso rápido no canto de baixo (aparece mesmo com o painel desligado).
  let avisoEl = null;
  function avisar(txt) {
    if (!avisoEl) {
      const host = document.createElement('div');
      host.id = 'pokeidle-helper-aviso';
      const sombra = host.attachShadow({ mode: 'open' });
      sombra.innerHTML = `<style>${CSS}</style><div class="aviso"></div>`;
      (document.body ?? document.documentElement).appendChild(host);
      avisoEl = sombra.querySelector('.aviso');
    }
    avisoEl.textContent = txt;
    avisoEl.classList.add('on');
    clearTimeout(avisar.timer);
    avisar.timer = setTimeout(() => avisoEl.classList.remove('on'), 2500);
  }

  function montarUI() {
    if (raiz || !document.documentElement) return;
    // Se sobrou um painel de uma versão anterior da extensão (atualizada sem
    // recarregar a página, ou instalada duas vezes), tira ele da tela.
    for (const velho of document.querySelectorAll('#pokeidle-helper')) velho.remove();
    const host = document.createElement('div');
    host.id = 'pokeidle-helper';
    const sombra = host.attachShadow({ mode: 'open' });
    sombra.innerHTML = `<style>${CSS}</style>
      <div class="painel${minimizado ? ' compacto' : ''}">
        <div class="topo"><span class="tit">⚔️ PokeIdle Helper</span><button class="cfg" title="Opções">⚙</button><button class="min" title="${minimizado ? 'Mostrar tudo' : 'Só o recomendado'}">${minimizado ? '▣' : '◧'}</button><button class="fechar" title="Fechar painel (Alt+Shift+P abre de novo)">✕</button></div>
        <div class="menu" hidden></div>
        <div class="corpo"></div>
      </div>`;
    (document.body ?? document.documentElement).appendChild(host);
    host.style.display = config.painel ? '' : 'none';
    raiz = sombra.querySelector('.painel');
    corpo = sombra.querySelector('.corpo');

    menu = sombra.querySelector('.menu');
    sombra.querySelector('.cfg').addEventListener('click', () => {
      menu.hidden = !menu.hidden;
      pintarMenu();
    });
    menu.addEventListener('click', (e) => {
      const b = e.target.closest('[data-op]');
      if (!b) return;
      if (b.dataset.op === 'replays') {
        const ativo = !config.replays?.ativo;
        aplicarConfig({ ...config, replays: { ...config.replays, ativo } });
        salvarConfig({ replays: { ativo } });
      } else if (b.dataset.op === 'perfil') {
        menu.hidden = true;
        window.postMessage({ pkh: 'main', tipo: 'abrirReplays', pagina: 'perfil' }, location.origin);
      } else if (b.dataset.op === 'simulador') {
        menu.hidden = true;
        window.postMessage({ pkh: 'main', tipo: 'abrirReplays', pagina: 'simulador' }, location.origin);
      } else if (b.dataset.op === 'ver') {
        menu.hidden = true;
        window.postMessage({ pkh: 'main', tipo: 'abrirReplays' }, location.origin);
      } else if (b.dataset.op === 'caca') {
        menu.hidden = true;
        const txt = JSON.stringify({ versao: 1, em: new Date().toISOString(), ...caca.dados });
        navigator.clipboard?.writeText(txt).then(() => avisar('Medições copiadas'), () => avisar('Não deu para copiar'));
      } else if (b.dataset.op === 'esconder') {
        menu.hidden = true;
        aplicarConfig({ ...config, painel: false });
        salvarConfig({ painel: false });
        avisar('Painel escondido · Alt+Shift+P traz de volta');
      }
    });
    const btn = sombra.querySelector('.min');
    // ◧ compacto: deixa só o Pokémon recomendado
    btn.addEventListener('click', () => {
      minimizado = !minimizado;
      caca.pkId = null;
      raiz.classList.toggle('compacto', minimizado);
      btn.textContent = minimizado ? '▣' : '◧';
      btn.title = minimizado ? 'Mostrar tudo' : 'Só o recomendado';
      try { localStorage.setItem('pkHelper.min', minimizado ? '1' : '0'); } catch { /* ok */ }
      ultimoHtml = '';
      render();
    });
    // ✕ fecha: o mesmo que desligar o painel na configuração
    sombra.querySelector('.fechar').addEventListener('click', () => {
      menu.hidden = true;
      aplicarConfig({ ...config, painel: false });
      salvarConfig({ painel: false });
      avisar('Painel fechado · Alt+Shift+P abre de novo');
    });

    corpo.addEventListener('click', (e) => {
      const aba = e.target.closest('[data-aba]');
      if (aba) {
        if (estado.zona?.torre) abaNaTorre = aba.dataset.aba;
        else {
          caca.aba = aba.dataset.aba;
          try { localStorage.setItem('pkHelper.aba', caca.aba); } catch { /* ok */ }
        }
        ultimoHtml = '';
        render();
        return;
      }
      const ord = e.target.closest('[data-cacaordem]');
      if (ord) {
        caca.ordem = ord.dataset.cacaordem;
        try { localStorage.setItem('pkHelper.cacaOrdem', caca.ordem); } catch { /* ok */ }
        ultimoHtml = '';
        render();
      }
    });
    corpo.addEventListener('focusin', (e) => { if (e.target?.tagName === 'SELECT') focoSelect = Date.now(); });
    corpo.addEventListener('change', (e) => {
      const sel = e.target.closest('[data-cacapk]');
      if (!sel) return;
      const id = sel.value;
      caca.pkId = (estado.eu?.pokemons ?? []).find((p) => String(p.id) === id)?.id ?? null;
      caca.cache = null;
      sel.blur();
      ultimoHtml = '';
      render();
    });

    try {
      const pos = JSON.parse(localStorage.getItem('pkHelper.pos') || 'null');
      if (pos) Object.assign(raiz.style, { left: `${pos.x}px`, top: `${pos.y}px`, right: 'auto' });
    } catch { /* ok */ }
    const topo = sombra.querySelector('.topo');
    topo.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const r = raiz.getBoundingClientRect();
      const dx = e.clientX - r.left;
      const dy = e.clientY - r.top;
      topo.setPointerCapture(e.pointerId);
      const mover = (ev) => {
        const x = Math.max(0, Math.min(innerWidth - 60, ev.clientX - dx));
        const y = Math.max(0, Math.min(innerHeight - 30, ev.clientY - dy));
        Object.assign(raiz.style, { left: `${x}px`, top: `${y}px`, right: 'auto' });
      };
      const soltar = () => {
        topo.removeEventListener('pointermove', mover);
        topo.removeEventListener('pointerup', soltar);
        const r2 = raiz.getBoundingClientRect();
        try { localStorage.setItem('pkHelper.pos', JSON.stringify({ x: r2.left, y: r2.top })); } catch { /* ok */ }
      };
      topo.addEventListener('pointermove', mover);
      topo.addEventListener('pointerup', soltar);
    });
    render();
  }

  function pintarMenu() {
    if (!menu || menu.hidden) return;
    const gravando = !!config.replays?.ativo;
    menu.innerHTML = `
      <button data-op="replays"><span>Gravar replays de PvP</span><i class="sw${gravando ? ' on' : ''}"></i></button>
      <button data-op="perfil"><span>Perfil de PvP</span></button>
      <button data-op="simulador"><span>Simulador de PvP</span></button>
      <button data-op="ver"><span>Ver replays salvos</span><b>${qtdReplays ?? ''}</b></button>
      <button data-op="caca"><span>Copiar medições de caça</span><b>${Object.keys(caca.dados.medicoes).length || ''}</b></button>`;
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtMult = (v) => (v === 0 ? '0×' : v === 0.25 ? '¼×' : v === 0.5 ? '½×' : `${+v.toFixed(2)}×`);
  const num = (n) => Number(n || 0).toLocaleString('pt-BR');
  const golpes = (n) => (!Number.isFinite(n) ? '∞' : n > 99 ? '99+' : String(n));
  const chip = (tipo) => `<span class="chip" style="background:${COR[tipo] ?? '#777'}">${esc(NOME_PT[tipo] ?? tipo)}</span>`;
  const listaTipos = (lista) => (lista.length
    ? lista.map((x) => {
      const extremo = x.v >= 4 || x.v <= 0.25;
      return `<span class="t"><i style="background:${COR[x.tipo] ?? '#777'}"></i>${esc(NOME_PT[x.tipo] ?? x.tipo)}${extremo ? `<b>${fmtMult(x.v)}</b>` : ''}</span>`;
    }).join('')
    : '<span class="mudo">—</span>');

  function htmlGrupo(g) {
    const c = g.luta ? estado.combate : null;
    const pct = c?.maxHp ? Math.max(0, Math.min(100, (c.hp / c.maxHp) * 100)) : null;
    const nv = g.luta && c?.level != null
      ? `Nv ${num(c.level)}`
      : g.nvMin == null ? '' : g.nvMin === g.nvMax ? `Nv ${num(g.nvMin)}` : `Nv ${num(g.nvMin)}–${num(g.nvMax)}`;
    const cab = `<div class="cab"><span class="nome">${esc(g.nome)}</span><span class="nv">${nv}</span></div>`;
    if (!g.tipos.length) {
      return `<div class="esp${g.luta ? ' luta' : ''}">${cab}<div class="mudo">${catalogo.pronto ? 'tipos desconhecidos' : 'carregando tipos…'}</div></div>`;
    }
    const def = analisarDefesa(g.tipos);
    const forte = analisarAtaque(g.tipos);
    return `<div class="esp${g.luta ? ' luta' : ''}">
      ${cab}
      <div class="tipos">${g.tipos.map(chip).join('')}</div>
      ${pct != null ? `<div class="hp"><i style="width:${pct.toFixed(1)}%"></i></div>` : ''}
      <div class="lin"><span class="r">Fraco</span><span class="lista">${listaTipos(def.fraco)}</span></div>
      <div class="lin"><span class="r">Forte</span><span class="lista">${listaTipos(forte)}</span></div>
      <div class="lin mudo"><span class="r">Resiste</span><span class="lista">${def.resiste.map((x) => `${esc(NOME_PT[x.tipo])}${x.v <= 0.25 ? ` ${fmtMult(x.v)}` : ''}`).join(', ') || '—'}</span></div>
    </div>`;
  }

  const qtdInimigos = (n) => (!Number.isFinite(n) ? 'todos' : n > 99 ? '99+' : String(n));
  const resumoDuelo = (x) => {
    if (!Number.isFinite(x.golpesPraMatar)) return `não causa dano · aguenta ~${golpes(x.golpesQueAguenta)}`;
    const base = `derruba em ~${golpes(x.golpesPraMatar)} golpe${x.golpesPraMatar === 1 ? '' : 's'}`;
    if (x.torre) {
      const hp = x.hpPct != null ? ` (HP ${Math.round(x.hpPct * 100)}%)` : '';
      return `${base} · sem poção, dá conta de ~${qtdInimigos(x.inimigos)} assim${hp}`;
    }
    return `${base} · aguenta ~${golpes(x.golpesQueAguenta)}`;
  };

  function htmlRecomendado(melhor, ativo, alvoNome) {
    if (!melhor) return '';
    const x = melhor.principal;
    const emCampo = ativo && melhor.pk.id === ativo.pk.id;
    const alerta = !melhor.vence;
    let acao;
    if (alerta) acao = x.torre
      ? '<div class="acao">⚠️ Ninguém da party vence esse adversário com o HP de agora. Na Torre não tem poção: quem cai não volta.</div>'
      : '<div class="acao">⚠️ Ninguém da party aguenta esse adversário. Considere outra zona ou treinar mais.</div>';
    else if (!x.folgado) acao = emCampo ? `<div class="acao ok">✓ Já está em campo · luta apertada${x.torre ? ', e na Torre não tem poção' : ', de olho nas poções'}</div>` : `<div class="acao">↻ Troque o ${esc(ativo?.pk.nome ?? 'atual')} por ele · luta apertada</div>`;
    else if (emCampo) acao = '<div class="acao ok">✓ Já está em campo</div>';
    else acao = `<div class="acao">↻ Troque o ${esc(ativo?.pk.nome ?? 'atual')} por ele</div>`;
    const tipoTxt = x.ofensivo > 1 ? `vantagem de tipo ${fmtMult(x.ofensivo)}` : x.ofensivo < 1 ? `tipo desfavorável ${fmtMult(x.ofensivo)}` : 'tipo neutro';
    return `<div class="rec${alerta ? ' alerta' : ''}">
      <div class="rot">${alerta ? 'Melhor chance (não aguenta)' : 'Recomendado'}${alvoNome ? ` contra ${esc(alvoNome)}` : ''}</div>
      <div class="quem"><b>${esc(melhor.pk.nome)}</b><span>Nv ${num(melhor.pk.level)}</span></div>
      <div class="porque">${resumoDuelo(x)} · ${tipoTxt}</div>
      ${acao}
    </div>`;
  }

  function htmlPk(a) {
    const ativo = a.pk.id === estado.eu?.activeId;
    const x = a.principal;
    let det;
    if (!a.vivo) det = '<span class="mudo">desmaiado</span>';
    else if (!a.vence) det = '<span class="ruim">✗ não aguenta</span>';
    else if (x.torre) det = `<span class="${x.folgado ? 'bom' : 'mudo'}">${x.folgado ? '✓' : 'apertado'}</span> ~${qtdInimigos(x.inimigos)} sem poção`;
    else if (x.folgado) det = `<span class="bom">✓</span> ~${golpes(x.golpesPraMatar)} golpes`;
    else det = `<span class="mudo">apertado</span> ~${golpes(x.golpesPraMatar)} golpes`;
    return `<div class="pk${a.vivo ? '' : ' morto'}" title="bate ${fmtMult(x.ofensivo)} · leva ${fmtMult(x.recebe)} · derruba em ~${golpes(x.golpesPraMatar)} · aguenta ~${golpes(x.golpesQueAguenta)}">
      <span class="n">${esc(a.pk.nome)} <small>Nv ${num(a.pk.level)}</small>${ativo ? '<span class="ativo">em campo</span>' : ''}</span>
      <span class="det">${det}</span>
    </div>`;
  }

  // A aba escolhida fica salva. Na Torre o painel abre na Zona (o melhor
  // Pokémon para o andar), sem mexer na escolha salva; se você trocar de aba
  // dentro da Torre, vale a sua troca até sair dela.
  let abaNaTorre = null;
  function abaAtual() {
    if (estado.zona?.torre) return abaNaTorre ?? 'zona';
    abaNaTorre = null;
    return caca.aba;
  }
  let abaAnterior = null;
  function montarHtml() {
    const aba = abaAtual();
    // saiu da aba Onde caçar: o Pokémon escolhido volta a ser o que está em campo
    if (abaAnterior === 'caca' && aba !== 'caca') caca.pkId = null;
    abaAnterior = aba;
    const abas = `<div class="abas"><button data-aba="caca" class="${aba === 'caca' ? 'on' : ''}">Onde caçar</button><button data-aba="zona" class="${aba === 'zona' ? 'on' : ''}">Zona</button></div>`;
    return (minimizado ? '' : abas) + (aba === 'caca' ? htmlCaca() : htmlZona());
  }

  function htmlZona() {
    if (!estado.eu) return '<div class="vazio">Esperando o jogo conectar… Se você já estava logado antes de instalar, recarregue a página.</div>';
    const z = estado.zona;
    if (z?.semFarm) return '<div class="vazio">Fora de uma zona de farm.</div>';
    const grupos = gruposDaZona();
    if (!grupos.length) return '<div class="vazio">Entre numa zona de farm para ver os Pokémon dela.</div>';
    if (minimizado && !grupos.some((g) => g.tipos.length)) return '<div class="vazio">Descobrindo os tipos da zona…</div>';

    let topo = '';
    let resto = '';
    const alvos = grupos.filter((g) => g.tipos.length);
    if (alvos.length) {
      const { party, melhorCaixa } = sugestoes(alvos);
      const melhor = party.find((a) => a.vivo) ?? null;
      const ativo = party.find((a) => a.pk.id === estado.eu.activeId) ?? null;
      topo = htmlRecomendado(melhor, ativo, alvos.length > 1 ? alvos[0].nomes[0] : null);
      if (minimizado) return topo || '<div class="vazio">Nenhum Pokémon da party para recomendar.</div>';
      const outros = party.filter((a) => a !== melhor);
      if (outros.length) resto += `<div class="titulo">Resto da party</div>${outros.map(htmlPk).join('')}`;
      if (melhorCaixa && melhorCaixa.vivo && melhor
        && ((melhorCaixa.vence && !melhor.vence) || (melhorCaixa.vence && melhorCaixa.velocidade > melhor.velocidade * 1.3))) {
        resto += `<div class="titulo">📦 Fora da party, ${esc(melhorCaixa.pk.nome)} (Nv ${num(melhorCaixa.pk.level)}) ${melhor.vence ? 'seria mais rápido' : 'venceria'} aqui</div>`;
      }
    }
    return topo + grupos.map(htmlGrupo).join('') + resto;
  }

  function render() {
    if (!corpo || !config.painel) return;
    if (estado.combate && Date.now() - estado.combate.vistoEm > MANTER_COMBATE_MS) estado.combate = null;
    const tit = raiz?.querySelector('.tit');
    if (tit) tit.textContent = estado.zona?.nome && !estado.zona.semFarm ? `⚔️ ${estado.zona.nome}` : '⚔️ PokeIdle Helper';
    // não fecha o menu aberto (mas não trava o painel se o foco ficar no select)
    if (corpo.getRootNode().activeElement?.tagName === 'SELECT' && Date.now() - focoSelect < 15_000) return;
    const html = montarHtml();
    if (html === ultimoHtml) return; // não redesenha à toa (evita piscar)
    ultimoHtml = html;
    const scroll = corpo.scrollTop;
    corpo.innerHTML = html;
    corpo.scrollTop = scroll;
  }

  let pendente = false;
  function agendar() {
    if (pendente) return;
    pendente = true;
    setTimeout(() => {
      pendente = false;
      if (!raiz) montarUI();
      else render();
    }, 200);
  }
  setInterval(() => { if (raiz) render(); }, 5000); // checa a expiração do combate

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montarUI, { once: true });
  else montarUI();
  carregarCatalogo();

  // gancho para depurar pelo console
  window.__pkHelper = {
    processar,
    get estado() { return estado; },
    get calib() { return calib; },
    efetividade,
  };
})();
