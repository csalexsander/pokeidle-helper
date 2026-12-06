/* global PkhSim */
// Página do simulador: seu time (formação, coleção ou ficha colada) contra o
// time de um jogador que você já enfrentou. A previsão é do modelo em
// sim-modelo.js, calibrado com os seus replays.
(async () => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(Math.round(n)).toLocaleString('pt-BR');
  const params = new URLSearchParams(location.search);
  const embutido = params.has('embutido') || window.top !== window;
  if (embutido) {
    $('voltar').href = 'perfil.html?embutido=1';
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) window.parent.postMessage({ pkh: 'replays', tipo: 'fechar' }, '*');
    }, true);
  }

  // ---------- sprites
  const URL_SPRITES = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';
  const iniciais = (n) => String(n ?? '?').split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();
  const spritePorNome = new Map();
  const img = (nome, sp) => {
    const url = sp ?? spritePorNome.get(String(nome).toLowerCase()) ?? pkhUrlSprite({ n: nome });
    return url ? `<img src="${esc(url)}" alt="" loading="lazy" data-ini="${esc(iniciais(nome))}">` : `<span class="ini">${esc(iniciais(nome))}</span>`;
  };
  document.addEventListener('error', (e) => {
    const el = e.target;
    if (el.tagName !== 'IMG' || !el.dataset.ini) return;
    const s = document.createElement('span');
    s.className = 'ini';
    s.textContent = el.dataset.ini;
    el.replaceWith(s);
  }, true);

  // ---------- dados
  // resumos de todas as partidas (sem limite) — aqui só os Pokémon de cada
  // lado; os golpes ficam comprimidos e só a calibração abre
  const { pkhCatalogo, pkhMeusPokemons, pkhSimCal } = await chrome.storage.local.get(['pkhCatalogo', 'pkhMeusPokemons', 'pkhSimCal']);
  const indice = await pkhLerIndice();
  const partidas = (await PkhResumos.carregar()).filter((p) => p.units?.length);
  for (const m of indice) for (const l of m.lados ?? []) for (const p of l.pks ?? []) if (p.sp) spritePorNome.set(String(p.n).toLowerCase(), p.sp);
  const cat = PkhPre.catalogo(pkhCatalogo);
  pkhDefinirCatalogo(pkhCatalogo?.porId);
  const catEm = pkhCatalogo?.em ?? null;
  const colecao = Object.values(pkhMeusPokemons?.porId ?? {});
  const urlSprite = (u) => spritePorNome.get(String(u.n).toLowerCase()) ?? pkhUrlSprite({ n: u.n, sh: u.sh }) ?? null;
  // a sua conta: a do replay mais recente que não veio de importação
  const contaPrincipal = [...partidas].reverse().find((p) => p.origem !== 'importado' && p.conta)?.conta ?? null;
  const daConta = (p) => !contaPrincipal || !p.conta || p.conta === contaPrincipal;
  const importadas = partidas.filter((p) => p.origem === 'importado').length;

  if (!partidas.length) {
    $('sobre').innerHTML = 'Ainda não há replays com os dados de combate. Abra o jogo com a extensão ligada (ela prepara os replays que você já tem) e volte aqui.';
    return;
  }

  // calibração: a pronta (feita em segundo plano) ou calculada agora, fora da tela
  let cal = null;
  let acerto = (await chrome.storage.local.get('pkhSimAcerto')).pkhSimAcerto ?? null;
  let medindo = false;
  const trabalho = (pedido) => new Promise((ok, erro) => {
    const trab = new Worker('sim-worker.js');
    trab.onmessage = ({ data }) => { trab.terminate(); if (data?.erro) erro(new Error(data.erro)); else ok(data); };
    trab.onerror = (e) => { trab.terminate(); erro(e); };
    trab.postMessage({ registros: partidas, cat, catEm, ...pedido });
  });
  let aoNovaCal = () => {};
  let poolVelho = false;
  // calibração de poucas partidas atrás: abre já com ela e refaz em segundo plano
  // (o catálogo do jogo é relido a cada 2 dias: isso também só pede refazer, não esperar)
  const calQuase = !!pkhSimCal && pkhSimCal.versao === PkhSim.VERSAO;
  if (calQuase) {
    try { cal = await PkhPre.abrirCal(pkhSimCal); } catch (err) { console.warn('[Oak’s Lab] calibração guardada', err); cal = null; }
  }
  if (cal && !PkhPre.calValida(pkhSimCal, partidas.length, catEm)) {
    trabalho({ calibrar: true, medir: false }).then(async (r) => {
      const nova = await PkhPre.abrirCal(r.cal);
      Object.assign(cal, nova); // mesmo objeto: quem já tem a referência passa a usar a nova
      aoNovaCal();
      chrome.storage.local.set({ pkhSimCal: r.cal }).catch(() => {});
    }).catch(() => {});
  }
  if (!cal) {
    $('sobre').textContent = `Preparando o simulador com as suas ${fmt(partidas.length)} partidas…`;
    const precisaMedir = PkhPre.acertoVelho(acerto, partidas.length);
    try {
      const r = await trabalho({ calibrar: true, medir: false });
      cal = await PkhPre.abrirCal(r.cal);
      chrome.storage.local.set({ pkhSimCal: r.cal }).catch(() => {});
    } catch {
      // sem worker: calcula aqui mesmo
      cal = (await PkhPre.calibrar(partidas, cat)).cal;
    }
    if (precisaMedir) medirAcerto();
  } else if (PkhPre.acertoVelho(acerto, partidas.length)) medirAcerto();
  // escala dos stats reais (coleção) com os seus Pokémon que aparecem nos replays
  const minhasUnidades = partidas.filter(daConta).flatMap((p) => p.units.filter((u) => u.g === p.meuG));
  const porPid = new Map(colecao.map((c) => [c.id, c]));
  // o PvP luta num nível reduzido (shared/ginasios.mjs → nivelNoGinasio):
  // até 150 igual; acima, 150·(nível/150)^0,45. Os stats seguem o nível.
  const nvArena = (l) => { const n = Math.max(1, Math.floor(Number(l) || 1)); return n <= 150 ? n : Math.max(150, Math.round(150 * (n / 150) ** 0.45)); };
  const statsNaArena = (st, l) => {
    if (!st || !(l > 0)) return st;
    const k = nvArena(l) / l;
    return k === 1 ? st : Object.fromEntries(Object.entries(st).map(([c, v]) => [c, typeof v === 'number' ? v * k : v]));
  };
  const mesmoNivel = (c, nv) => c?.level != null && Math.abs(nvArena(c.level) - nv) <= 2;
  const paresEscala = minhasUnidades.filter((u) => u.pid != null && porPid.get(u.pid)?.stats && mesmoNivel(porPid.get(u.pid), u.nv))
    .map((u) => ({ n: u.n, nv: u.nv, stats: statsNaArena(porPid.get(u.pid).stats, porPid.get(u.pid).level) }));
  PkhSim.definirEscalaReal(cal, paresEscala);
  // a calibração nova chegou do segundo plano: a próxima simulação já usa
  aoNovaCal = () => { PkhSim.definirEscalaReal(cal, paresEscala); poolVelho = true; };

  // a coleção e a ficha mostram os stats numa escala; o replay, o HP de batalha.
  // Mede a diferença com os seus Pokémon que aparecem nos dois (mesmo nível)
  const fatorStats = (() => {
    const r = minhasUnidades
      .filter((u) => u.pid != null && u.mhp && porPid.get(u.pid)?.stats?.hp && mesmoNivel(porPid.get(u.pid), u.nv))
      .map((u) => u.mhp / 12 / statsNaArena(porPid.get(u.pid).stats, porPid.get(u.pid).level).hp)
      .sort((a, b) => a - b);
    return r.length ? r[Math.floor(r.length / 2)] : 1;
  })();
  const escalarStats = (st) => (st && fatorStats !== 1 ? Object.fromEntries(Object.entries(st).map(([k, v]) => [k, k === 'speed' ? v : v * fatorStats])) : st);
  // o último jeito que esse Pokémon (pelo id) apareceu nos seus replays
  const ultimaVez = new Map();
  for (const p of [...partidas].filter(daConta).sort((a, b) => (Date.parse(a.quando) || 0) - (Date.parse(b.quando) || 0))) {
    for (const u of p.units) if (u.g === p.meuG && u.pid != null) ultimaVez.set(String(u.pid), u);
  }

  const encolher = (p) => {
    // a chance bruta passa por uma correção aprendida nas suas partidas:
    // k encolhe o excesso de certeza e "a" tira o otimismo/pessimismo médio
    const k = acerto?.k ?? 0.8;
    const a = acerto?.a ?? 0;
    const q = Math.min(0.98, Math.max(0.02, p));
    return 1 / (1 + Math.exp(-(a + k * Math.log(q / (1 - q)))));
  };
  function textoSobre() {
    const n = partidas.length;
    const a = acerto && acerto.partidas >= 10 ? `Acerta o vencedor em <b>${Math.round(acerto.acerto * 100)}%</b> das suas partidas (${acerto.certo} de ${acerto.partidas}).` : medindo ? 'Medindo o acerto…' : '';
    const imp = importadas ? `, ${fmt(importadas)} importadas de outras contas` : '';
    $('sobre').innerHTML = `Previsão feita com <b>${fmt(n)}</b> partidas${imp} (${fmt(cal.nObs)} golpes). ${a}`;
  }
  function medirAcerto() {
    if (medindo) return;
    medindo = true;
    trabalho({ calibrar: false, medir: true }).then((r) => {
      acerto = r.acerto;
      chrome.storage.local.set({ pkhSimAcerto: acerto }).catch(() => {});
    }).catch(() => {}).finally(() => { medindo = false; textoSobre(); pintar(); });
  }
  textoSobre();
  // o segundo plano terminou uma medida nova: usa
  chrome.storage.onChanged.addListener((mud, area) => {
    if (area === 'local' && mud.pkhSimAcerto?.newValue) { acerto = mud.pkhSimAcerto.newValue; textoSobre(); pintar(); }
  });

  // ---------- oponentes e os times deles
  const chaveTime = (us) => us.map((u) => `${u.cs}:${u.n}`).sort().join('|');
  const oponentes = new Map(); // nick -> { partidas: [], times: Map(chave -> { units, n, ultimo, v, d }) }
  for (const p of partidas) {
    if (p.meuG == null) continue;
    const nick = p.op ?? '?';
    const o = oponentes.get(nick) ?? { nick, partidas: [], times: new Map() };
    o.partidas.push(p);
    const us = p.units.filter((u) => u.g !== p.meuG);
    const k = chaveTime(us);
    const t = o.times.get(k) ?? { chave: k, units: us, n: 0, v: 0, d: 0, ultimo: 0 };
    t.n++;
    if (p.resultado === 'vitoria') t.v++;
    if (p.resultado === 'derrota') t.d++;
    const q = Date.parse(p.quando) || 0;
    if (q >= t.ultimo) { t.ultimo = q; t.units = us; }
    o.times.set(k, t);
    oponentes.set(nick, o);
  }
  const listaOp = [...oponentes.values()].sort((a, b) => (b.partidas.length - a.partidas.length) || a.nick.localeCompare(b.nick, 'pt-BR', { sensitivity: 'base' }));

  // ---------- seus times (formações) e o time em edição
  const minhasFormacoes = new Map();
  for (const p of [...partidas].filter(daConta).sort((a, b) => (Date.parse(b.quando) || 0) - (Date.parse(a.quando) || 0))) {
    if (p.meuG == null) continue;
    const us = p.units.filter((u) => u.g === p.meuG);
    const k = chaveTime(us);
    if (!minhasFormacoes.has(k)) minhasFormacoes.set(k, { chave: k, units: us, n: 0 });
    minhasFormacoes.get(k).n++;
  }
  const formsLista = [...minhasFormacoes.values()];
  // resultado real de cada posição (mesmos Pokémon nas mesmas casas, qualquer nível)
  const chavePos = (us) => us.map((u) => `${u.n}@${u.cs}`).sort().join('|');
  const realPorPos = new Map();
  for (const p of partidas) {
    if (p.meuG == null || !daConta(p)) continue;
    const k = chavePos(p.units.filter((u) => u.g === p.meuG));
    const r = realPorPos.get(k) ?? realPorPos.set(k, { v: 0, d: 0 }).get(k);
    if (p.resultado === 'vitoria') r.v++;
    if (p.resultado === 'derrota') r.d++;
  }
  let formSel = params.get('f') && minhasFormacoes.has(params.get('f')) ? params.get('f') : formsLista[0]?.chave;
  const fonteDe = (u) => ({ n: u.n, nv: u.nv, cs: u.cs, mhp: u.mhp, alc: u.alc, pid: u.pid, sh: u.sh ? 1 : 0, pas: u.pas ?? null, sp: urlSprite(u) });
  let base = [];
  let meuTime = [];
  function usarFormacao(k) {
    formSel = k;
    // o Z-move que a coleção do jogo mostra vale mesmo antes de aparecer num replay
    base = (minhasFormacoes.get(k)?.units ?? []).map((u) => {
      const f = fonteDe(u);
      const c = u.pid != null ? porPid.get(u.pid) ?? porPid.get(String(u.pid)) : null;
      // a coleção diz o Z de hoje (inclusive se ele foi tirado)
      if (c && 'tmElemental' in c) { f.tmElemental = c.tmElemental ?? null; f.tmFisico = c.tmFisico; }
      return f;
    });
    meuTime = base.map((f) => ({ ...f }));
  }
  usarFormacao(formSel);

  let opSel = params.get('oponente') && oponentes.has(params.get('oponente')) ? params.get('oponente') : null;
  let timeOpSel = null;
  function escolherOponente(nick) {
    opSel = nick;
    const o = oponentes.get(nick);
    timeOpSel = o ? [...o.times.values()].sort((a, b) => b.ultimo - a.ultimo)[0].chave : null;
  }
  if (opSel) escolherOponente(opSel);

  let editando = null; // índice do slot em troca (ou 'novo')
  let editPk = null; // índice do Pokémon em edição
  let selPk = null; // Pokémon escolhido para mudar de casa
  let abaTroca = colecao.length ? 'colecao' : 'ficha';
  // modo: um adversário ou todos; quantas partidas simular
  const lerNum = (k, pad) => { try { return Number(localStorage.getItem(k)) || pad; } catch { return pad; } };
  const gravarNum = (k, v) => { try { localStorage.setItem(k, String(v)); } catch { /* sem storage */ } };
  let modo = params.get('modo') === 'todos' ? 'todos' : 'um';
  let vezes = Math.min(5000, Math.max(50, lerNum('pkhSimVezes', 300)));
  let maxTreinadores = Math.max(1, lerNum('pkhSimMaxTr', 20));
  let todos = null; // { linhas, feitos, total, rodando, vezes }

  // ---------- ficha do "Copiar para ChatGPT" do jogo
  function lerFicha(texto) {
    const t = String(texto ?? '');
    const num = (s) => Number(String(s ?? '').replace(/[^\d.]/g, '').replace(/\.(?=.*\.)/g, '')) || null;
    const linha = (re) => t.split('\n').find((l) => re.test(l)) ?? '';
    const esp = linha(/^\s*-\s*(Espécie|Species|Especie)\s*:/i).replace(/^\s*-\s*[^:]+:\s*/, '');
    if (!esp) return null;
    const m = esp.match(/^(.*?)(?:\s*\(#(\d+)\))?(?:\s*—\s*(.*))?$/);
    const nome = (m?.[1] ?? esp).trim();
    const tipos = (m?.[3] ?? '').split('/').map((x) => x.trim().toUpperCase()).filter(Boolean);
    const nv = num(linha(/^\s*-\s*(Nível|Level|Nivel)\s*:/i).replace(/^\s*-\s*[^:]+:\s*/, ''));
    const shiny = /^\s*-\s*Shiny\s*:\s*(sim|yes|sí|si)\b/im.test(t);
    // tabela de stats: a última coluna é o stat atual (quando a ficha traz)
    const stats = {};
    const temAtual = /(Stat atual|Current stat|Stat actual)/i.test(t);
    const nomes = { HP: 'hp', ATK: 'atk', DEF: 'def', 'SP.ATK': 'spAtk', 'SP.DEF': 'spDef', SPD: 'speed' };
    // coluna de IV (para o ritmo de ataque e a Investida, que dependem do IV de SPD)
    const cab = t.split('\n').find((l) => /\|\s*IV\s*\|/.test(l));
    const colIv = cab ? cab.split('|').map((x) => x.trim()).filter((x, i, a) => i > 0 && i < a.length - 1).indexOf('IV') : -1;
    const ivs = {};
    for (const l of t.split('\n')) {
      const c = l.split('|').map((x) => x.trim()).filter((x, i, a) => i > 0 && i < a.length - 1);
      if (c.length >= 2 && nomes[c[0]]) {
        stats[nomes[c[0]]] = temAtual ? num(c.at(-1)) : null;
        if (colIv > 0 && num(c[colIv]) != null) ivs[nomes[c[0]]] = num(c[colIv]);
      }
    }
    const zl = linha(/^\s*-\s*Z-Move\s*:/i);
    const z = /(nenhum|none|ninguno)/i.test(zl) ? null : (zl.match(/Z-Move\s+([A-Z]+)/g)?.pop()?.split(/\s+/)[1] ?? null);
    const fisico = /(Físico|Physical|Físico)\s*[—-]/i.test(linha(/^\s*-\s*(Categoria|Category|Categoría)\s*:/i));
    const aoe = /^\s*-\s*(TM AoE|AoE TM)\s*:\s*(sim|yes|sí|si)\b/im.test(t);
    const ok = Object.values(stats).every((v) => v > 0) && Object.keys(stats).length === 6;
    return { n: nome, nv: nv ?? 1, tipos, shiny, stats: ok ? stats : null, ivs: Object.keys(ivs).length ? ivs : null, tmElemental: z, tmFisico: fisico, aoe, speciesId: m?.[2] ? Number(m[2]) : null };
  }

  // ---------- passivas e alcance
  const PAS = PkhSim.passivasDe(cat);
  const pct = (v) => `${Math.round(Math.abs(v) * 1000) / 10}%`.replace('.', ',');
  const seg = (ms) => `${Math.round(ms / 100) / 10} s`.replace('.', ',');
  function textoPassiva(p) {
    const d = {
      rocky_helmet: () => `Devolve ${pct(p.devolve)} do dano de cada golpe a quem bate nele.`,
      rain_dance: () => `+${pct(p.dano)} de dano e recarga ${pct(p.recarga)} mais rápida para ele e os aliados de BST até ${PAS.bstMax}.`,
      swarm: () => `+${pct(p.dano)} de dano, mais ${pct(p.porInseto)} por outro Inseto no time, até +${pct(p.teto)}.`,
      intimidate: () => `O time toma ${pct(p.dano)} menos dano, se ele for o único Dragão do time.`,
      iron_defense: () => `+${pct(p.defesa)} de DEF e SP.DEF.`,
      burn: () => `O alvo perde ${pct(p.porSeg)} do HP máximo por segundo por ${seg(p.durMs)}.`,
      poison: () => `O alvo perde ${pct(p.porSeg)} do HP máximo por segundo por ${seg(p.durMs)}.`,
      freeze: () => `O alvo fica ${seg(p.durMs)} parado e toma ${pct(p.danoRecebido)} a mais de dano de golpe.`,
      paralyze: () => `Recargas do alvo atrasam ${seg(p.atrasoMs)}; por ${seg(p.durMs)} ficam ${pct(p.recarga)} mais lentas e ${pct(p.falha)} dos ataques falham.`,
      leech_seed: () => `Drena ${pct(p.porSeg)} do HP máximo do alvo por segundo por ${seg(p.durMs)} e cura quem plantou (até ${pct(p.curaMax)}).`,
      dig: () => 'Desvia do próximo golpe de 600 de poder (o Z-Move não).',
      confusion: () => 'O próximo golpe do alvo (até 600) acerta um aliado dele.',
      fear: () => `Por ${seg(p.durMs)} o alvo recua sem atacar, e as recargas param.`,
      rock_smash: () => `O alvo perde ${pct(p.defesa)} da DEF e SP.DEF por ${seg(p.durMs)}.`,
      whirlwind: () => `Empurra o alvo para o fundo e tira ${pct(p.dano)} do HP máximo.`,
      assurance: () => `Tira ${pct(p.dano)} do HP máximo do alvo mais ${pct(p.faltando)} do que falta a ele.`,
      charm: () => `Puxa o inimigo mais longe para a frente e tira ${pct(p.dano)} do HP máximo.`,
      recover: () => `Quando alguém do time (BST até ${PAS.bstMax}) cai a ${pct(p.gatilhoHp)} do HP, cura o mais ferido em ${pct(p.cura)}.`,
    }[p.id];
    const quando = p.gatilho === 'inicio' ? 'A luta toda' : p.gatilho === 'ciclo' ? 'No começo e a cada ciclo' : 'Cura';
    return `${p.nome} (${quando}): ${d ? d() : ''}`;
  }
  function alcanceCat(f) {
    const id = f.speciesId ?? cat.porNome[String(f.n).toLowerCase()];
    const b = cat.porId[id]?.b;
    if (!b) return null;
    const folga = b[3] - Math.max(b[1], b[0]);
    return folga <= 0 ? 1 : folga < 25 ? 2 : folga < 50 ? 3 : 4;
  }

  // ---------- edição de um Pokémon: nível, Z-move, mega e refino
  // stat do jogo = (base + refino + 2 × IV) × nível/100 × qualidade…: refino e
  // mega mudam a base; o resto do Pokémon (o que os replays mostram) fica
  const assinatura = (time) => JSON.stringify(time.map((f) => [f.n, f.nv, f.cs, f.tmElemental ?? null, f.tmFisico ?? null, f.aj ?? null]).sort());
  const CHAVES_B = ['hp', 'atk', 'def', 'spAtk', 'spDef'];
  const REFINO_ROTULO = { hp: 'HP', atk: 'ATK', def: 'DEF', spAtk: 'SP.ATK', spDef: 'SP.DEF' };
  const TIPOS = Object.keys(NOMES_TIPO_SIM());
  function NOMES_TIPO_SIM() { return { NORMAL: 1, FIRE: 1, WATER: 1, GRASS: 1, ELECTRIC: 1, ICE: 1, FIGHTING: 1, POISON: 1, GROUND: 1, FLYING: 1, PSYCHIC: 1, BUG: 1, ROCK: 1, GHOST: 1, DRAGON: 1, DARK: 1, STEEL: 1, FAIRY: 1 }; }
  const especieDe = (f) => {
    const id = f.speciesId ?? cat.porNome[String(f.n).toLowerCase()];
    return id != null && cat.porId[id] ? { id, ...cat.porId[id] } : null;
  };
  const megasDe = (nome) => {
    const n = String(nome).toLowerCase();
    return Object.entries(cat.porNome)
      .filter(([k]) => k.startsWith('mega ') && k.slice(5).replace(/ [xyz]$/, '') === n)
      .map(([, id]) => ({ id, n: cat.porId[id].n }));
  };
  const lerRefino = (r) => {
    let o = r;
    if (typeof o === 'string') { try { o = JSON.parse(o); } catch { o = null; } }
    return Object.fromEntries(CHAVES_B.map((k) => [k, Math.max(0, Math.floor(Number(o?.[k]) || 0))]));
  };
  const ivDe = (ivs, k) => {
    if (Array.isArray(ivs)) return Number(ivs[['hp', 'atk', 'def', 'spAtk', 'spDef', 'speed'].indexOf(k)]) || 16;
    return Number(ivs?.[k]) || 16;
  };
  const infoDe = (f) => (f.pid != null ? porPid.get(f.pid) ?? porPid.get(String(f.pid)) : null) ?? null;
  const zDe = (f) => ('tmElemental' in f ? f.tmElemental : cal.unidades.get(PkhSim.chaveUnidade(f.n, f.nv))?.z) ?? null;
  function edicaoInicial(o) {
    const info = infoDe(o);
    const ce = especieDe(o);
    return {
      nv: o.nv,
      z: zDe(o),
      zFis: o.tmFisico ?? info?.tmFisico ?? (ce?.b ? ce.b[1] >= ce.b[3] : true),
      mega: null,
      refino: lerRefino(o.refino ?? info?.refino),
    };
  }
  function aplicarEdicao(o, ed) {
    const info = infoDe(o);
    const ce = especieDe(o);
    const ref0 = lerRefino(o.refino ?? info?.refino);
    const ivs = o.ivs ?? info?.ivs;
    const megaCe = ed.mega ? { id: ed.mega, ...cat.porId[ed.mega] } : null;
    const ceN = megaCe ?? ce;
    const f = { ...o, orig: o, ed, editado: true };
    const nv = Math.max(1, Math.min(9999, Math.round(Number(ed.nv) || o.nv)));
    const r = nv / o.nv;
    f.nv = nv;
    if (o.stats) f.stats = Object.fromEntries(Object.entries(o.stats).map(([k, v]) => [k, v * r]));
    if (o.mhp) f.mhp = o.mhp * r;
    if (ce?.b && ceN?.b) {
      f.aj = Object.fromEntries(CHAVES_B.map((k, i) => {
        const iv2 = 2 * ivDe(ivs, k);
        return [k, (ceN.b[i] + (ed.refino[k] ?? 0) + iv2) / (ce.b[i] + ref0[k] + iv2)];
      }));
      if (CHAVES_B.every((k) => Math.abs(f.aj[k] - 1) < 1e-9)) delete f.aj;
    }
    if (megaCe) {
      f.n = megaCe.n;
      f.speciesId = megaCe.id;
      f.tipos = megaCe.t ?? f.tipos;
      f.sp = spritePorNome.get(megaCe.n.toLowerCase()) ?? (typeof pkhUrlSprite === 'function' ? pkhUrlSprite({ n: megaCe.n }) : null);
      f.alc = alcanceCat({ n: megaCe.n, speciesId: megaCe.id }) ?? f.alc;
    }
    f.tmElemental = ed.z || null;
    f.tmFisico = !!ed.zFis;
    return f;
  }

  // ---------- simulação
  // só roda quando você clica em Simular; o trabalho vai para workers em
  // pedaços, com barra de progresso, e a página não trava
  const PEDACO = 100;
  const N_TRAB = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  let pool = null;
  let lote = null; // { feitos, total, inicio, parar }
  let ultimo = null;
  const chaveMeuTime = () => JSON.stringify(meuTime.map(({ sp, orig, ed, novo, editado, ...f }) => f));
  const chaveMeu = () => JSON.stringify([vezes, chaveMeuTime()]);
  const chaveSim = () => JSON.stringify([opSel, timeOpSel]) + chaveMeu();
  function abrirPool() {
    if (pool && poolVelho) fecharPool(); // entre uma rodada e outra (executar é sequencial)
    if (pool) return pool;
    poolVelho = false;
    try {
      const calPlano = PkhSim.paraGuardar(cal);
      pool = Array.from({ length: N_TRAB }, () => {
        const w = new Worker('sim-lote.js');
        w.postMessage({ tipo: 'iniciar', cal: calPlano, cat });
        return w;
      });
    } catch { pool = []; }
    return pool;
  }
  function fecharPool() { pool?.forEach((w) => w.terminate()); pool = null; }
  // roda a lista de pedaços; aoTerminar(job, resultado) a cada um
  function executar(jobs, aoTerminar, l) {
    return new Promise((ok) => {
      const ws = abrirPool();
      let prox = 0;
      let rodando = 0;
      let acabou = false;
      const fim = (v) => { if (!acabou) { acabou = true; ok(v); } };
      const conta = (j, r) => { l.feitos += j.vezes; aoTerminar(j, r); atualizarProg(); };
      if (!ws.length) {
        // sem worker: na própria página, um pedaço por vez
        (async () => {
          for (const j of jobs) {
            if (l.parar) return fim(false);
            conta(j, PkhSim.simular(j.meu, j.deles, cal, cat, { vezes: j.vezes, semente: j.semente }));
            await new Promise((r) => setTimeout(r, 0));
          }
          fim(true);
        })();
        return;
      }
      l.cancelar = () => { fecharPool(); fim(false); };
      const mandar = (w) => {
        if (l.parar) { l.cancelar(); return; }
        if (prox >= jobs.length) { if (!rodando) fim(true); return; }
        const id = prox++;
        rodando++;
        w.onmessage = ({ data }) => {
          rodando--;
          if (data.erro) { console.warn('[simulador]', data.erro); fecharPool(); fim(false); return; }
          conta(jobs[id], data.r);
          mandar(w);
        };
        w.onerror = (e) => { console.warn('[simulador]', e.message); fecharPool(); fim(false); };
        const j = jobs[id];
        w.postMessage({ tipo: 'simular', id, meu: j.meu, deles: j.deles, vezes: j.vezes, semente: j.semente });
      };
      ws.forEach(mandar);
    });
  }
  const limpo = (time) => time.map(({ orig, ed, ...f }) => f);
  const pedacos = (meu, deles, n, extra) => Array.from({ length: Math.ceil(n / PEDACO) }, (_, k) => ({ meu, deles, vezes: Math.min(PEDACO, n - k * PEDACO), semente: 5 + k, ...extra }));
  // junta os pedaços como se fosse uma simulação só
  function juntar(partes) {
    const n = partes.reduce((s, [v]) => s + v, 0);
    const [, r0] = partes[0];
    const med = (f) => partes.reduce((s, [v, r]) => s + f(r) * v, 0) / n;
    const unidades = r0.unidades.map((u, j) => ({
      ...u,
      danoMedio: med((r) => r.unidades[j].danoMedio), vivoPct: med((r) => r.unidades[j].vivoPct), recebidoMedio: med((r) => r.unidades[j].recebidoMedio),
      danoPasMedio: med((r) => r.unidades[j].danoPasMedio), curaMedia: med((r) => r.unidades[j].curaMedia),
    }));
    return { chance: med((r) => r.chance), tempoMedio: med((r) => r.tempoMedio), unidades, meu: unidades.filter((u) => u.lado === 0), deles: unidades.filter((u) => u.lado === 1) };
  }
  function novoLote(total) { pararLote(); lote = { feitos: 0, total, inicio: performance.now(), parar: false }; return lote; }
  function pararLote() { if (lote) { lote.parar = true; lote.cancelar?.(); } lote = null; }
  const tempoTxt = (ms) => { const s = Math.ceil(ms / 1000); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}min ${String(s % 60).padStart(2, '0')}s`; };
  function htmlProg() {
    if (!lote) return '';
    const f = lote.feitos / Math.max(1, lote.total);
    const gasto = performance.now() - lote.inicio;
    const resta = lote.feitos ? (gasto / lote.feitos) * (lote.total - lote.feitos) : null;
    return `<div class="lote">
      <div class="lote-l"><b>${Math.round(f * 100)}%</b><span>${fmt(lote.feitos)} de ${fmt(lote.total)} partidas simuladas</span><span class="lote-t">${resta != null && gasto > 800 ? `falta ~${tempoTxt(resta)}` : 'calculando o tempo…'}</span><button class="mini x" id="pararLote">Parar</button></div>
      <div class="prog"><i style="width:${(f * 100).toFixed(1)}%"></i></div>
    </div>`;
  }
  let ultimoProg = 0;
  function atualizarProg() {
    const agora = performance.now();
    if (agora - ultimoProg < 150 && lote && lote.feitos < lote.total) return;
    ultimoProg = agora;
    const h = htmlProg();
    for (const el of document.querySelectorAll('.lote')) el.outerHTML = h;
    if (todos?.rodando && agora - (todos.pintadoEm ?? 0) > 2000) { todos.pintadoEm = agora; pintarLista(); }
  }
  async function rodar() {
    if (!opSel || !timeOpSel || !meuTime.length) return;
    const deles = oponentes.get(opSel).times.get(timeOpSel).units.map(fonteDe);
    const mudou = assinatura(meuTime) !== assinatura(base);
    const jobs = [...pedacos(limpo(meuTime), deles, vezes, { g: 'atual' }), ...(mudou && base.length ? pedacos(limpo(base), deles, vezes, { g: 'antes' }) : [])];
    const l = novoLote(jobs.reduce((s, j) => s + j.vezes, 0));
    const chave = chaveSim();
    const partes = { atual: [], antes: [] };
    pintar();
    const ok = await executar(jobs, (j, r) => partes[j.g].push([j.vezes, r]), l);
    if (!ok || lote !== l) return;
    lote = null;
    ultimo = { atual: juntar(partes.atual), antes: partes.antes.length ? juntar(partes.antes) : null, vezes, chave };
    pintar();
  }

  // ---------- melhor formação
  // Busca local: começa da formação atual e de algumas sorteadas, testa mover
  // cada Pokémon para as casas vizinhas e trocar dois de lugar, fica com o que
  // melhora e repete. Cada formação joga o número de simulações escolhido
  // contra cada treinador escolhido, sempre com as mesmas sementes, então a
  // comparação entre elas não depende da sorte.
  let busca = null;
  const AMOSTRA_TRIAGEM = 60;
  const VEZES_TRIAGEM = 20;
  const CONFIRMAR = 10;
  const vizinhasDe = (k) => PKH_CASAS.map((c, i) => i).filter((i) => i !== k && Math.abs(PKH_CASAS[i].fileira - PKH_CASAS[k].fileira) <= 1 && Math.abs(PKH_CASAS[i].col - PKH_CASAS[k].col) <= 1);
  const chaveCs = (cs) => cs.join(',');
  function formacoesVizinhas(cs) {
    const ocup = new Set(cs);
    const out = [];
    cs.forEach((k, i) => {
      for (const v of vizinhasDe(k)) if (!ocup.has(v)) { const n = [...cs]; n[i] = v; out.push(n); }
    });
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      // trocar dois de lugar só muda algo se eles forem diferentes
      if (meuTime[i].n === meuTime[j].n && meuTime[i].nv === meuTime[j].nv) continue;
      const n = [...cs]; [n[i], n[j]] = [n[j], n[i]]; out.push(n);
    }
    return out;
  }
  function formacaoSorteada(rnd) {
    const livres = PKH_CASAS.map((c, i) => i);
    const out = [];
    for (let i = 0; i < meuTime.length; i++) out.push(livres.splice(Math.floor(rnd() * livres.length), 1)[0]);
    return out;
  }
  function adversariosDaBusca() {
    if (modo === 'um') {
      const t = opSel && timeOpSel ? oponentes.get(opSel)?.times.get(timeOpSel) : null;
      return t ? [{ nick: opSel, deles: t.units.map(fonteDe), t }] : [];
    }
    return listaOp.filter((o) => o.nick !== '?').slice(0, maxTreinadores)
      .map((o) => ({ nick: o.nick, forte: timeMaisForte(o) }))
      .filter((x) => x.forte)
      .map((x) => ({ nick: x.nick, deles: x.forte.units.map(fonteDe), t: x.forte.t }));
  }
  // chance média de cada formação contra os adversários, na mesma conta da
  // simulação contra todos: a do modelo, puxada pelo seu histórico com cada time
  async function avaliar(lista, ops, vz, l) {
    const meu0 = limpo(meuTime);
    const soma = lista.map(() => ops.map(() => 0));
    const jobs = [];
    lista.forEach((cs, c) => {
      const meu = meu0.map((f, i) => ({ ...f, cs: cs[i] }));
      ops.forEach((o, oi) => jobs.push(...pedacos(meu, o.deles, vz, { c, oi })));
    });
    const ok = await executar(jobs, (j, r) => { soma[j.c][j.oi] += r.chance * j.vezes; }, l);
    return ok ? soma.map((porOp) => porOp.reduce((s, x, oi) => s + chanceFinal(x / vz, ops[oi].t), 0) / ops.length) : null;
  }
  async function buscarFormacao() {
    if (busca?.rodando) { pararLote(); busca.rodando = false; busca.parou = true; pintar(); return; }
    const ops = adversariosDaBusca();
    if (!ops.length || !meuTime.length) return;
    // duas etapas:
    //  1) triagem: muitas formações contra uma amostra de treinadores, poucas simulações
    //  2) confirmação: só as melhores da triagem (e a atual) na conta completa,
    //     com os treinadores e o número de simulações escolhidos
    const rnd = PkhSim._rngSemente(11);
    const amostra = [...ops];
    for (let i = amostra.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [amostra[i], amostra[j]] = [amostra[j], amostra[i]]; }
    const opsT = amostra.slice(0, AMOSTRA_TRIAGEM);
    const vzT = Math.min(VEZES_TRIAGEM, Math.max(2, Math.round(vezes / 2) * 2));
    const vz = Math.max(2, Math.round(vezes / 2) * 2);
    const atualCs = meuTime.map((f) => f.cs);
    const visto = new Map(); // chave → chance na triagem
    const b = { rodando: true, fase: 'Triagem: formações sorteadas', testadas: 0, vz, vezes, atual: null, melhores: [], chave: chaveMeuTime(), alvo: modo === 'um' ? opSel : `${ops.length} treinador${ops.length === 1 ? '' : 'es'}`, nTriagem: opsT.length, vzT };
    busca = b;
    const PASSOS = 6;
    const INICIOS = 4;
    const SORTEADAS = 40;
    const porFormT = vzT * opsT.length;
    const porFormC = vz * ops.length;
    const fimConf = (CONFIRMAR + 1) * porFormC;
    const l = novoLote((SORTEADAS + 1) * porFormT + INICIOS * 3 * 45 * porFormT + fimConf);
    pintar();
    const testar = async (lista) => {
      const novas = [];
      for (const cs of lista) if (!visto.has(chaveCs(cs)) && !novas.some((x) => chaveCs(x) === chaveCs(cs))) novas.push(cs);
      if (!novas.length) return true;
      const ch = await avaliar(novas, opsT, vzT, l);
      if (!ch || busca !== b || !b.rodando) return false;
      novas.forEach((cs, i) => visto.set(chaveCs(cs), ch[i]));
      b.testadas = visto.size;
      b.melhorBusca = Math.max(...visto.values());
      return true;
    };
    // 1a) a atual e várias sorteadas
    if (!(await testar([atualCs, ...Array.from({ length: SORTEADAS }, () => formacaoSorteada(rnd))]))) return fimBusca(b, l, false);
    // 1b) melhora a partir das melhores
    const inicios = [...visto.entries()].sort((x, y) => y[1] - x[1]).slice(0, INICIOS).map(([k]) => k.split(',').map(Number));
    for (const [n, ini] of inicios.entries()) {
      let cur = ini;
      for (let passo = 0; passo < PASSOS; passo++) {
        b.fase = `Triagem: ajustando a ${n + 1}ª melhor · passo ${passo + 1}`;
        const viz = formacoesVizinhas(cur);
        const faltaAqui = viz.filter((cs) => !visto.has(chaveCs(cs))).length * porFormT;
        l.total = Math.max(l.total, l.feitos + faltaAqui + fimConf);
        atualizarProg();
        if (!(await testar(viz))) return fimBusca(b, l, false);
        const melhor = viz.reduce((a, cs) => (visto.get(chaveCs(cs)) > visto.get(chaveCs(a)) ? cs : a), cur);
        if (melhor === cur || visto.get(chaveCs(melhor)) <= visto.get(chaveCs(cur)) + 0.002) break;
        cur = melhor;
      }
    }
    // 2) confirmação: a atual e as melhores da triagem, na conta completa
    b.fase = `Confirmando as ${CONFIRMAR} melhores contra todos`;
    const finalistas = [atualCs, ...[...visto.entries()].filter(([k]) => k !== chaveCs(atualCs)).sort((x, y) => y[1] - x[1]).slice(0, CONFIRMAR).map(([k]) => k.split(',').map(Number))];
    l.total = l.feitos + finalistas.length * porFormC;
    atualizarProg();
    pintar();
    const conf = await avaliar(finalistas, ops, vz, l);
    if (!conf || busca !== b || !b.rodando) return fimBusca(b, l, false);
    b.atual = { cs: atualCs, chance: conf[0] };
    b.melhores = finalistas.slice(1).map((cs, i) => ({ cs, chance: conf[i + 1] })).sort((x, y) => y.chance - x.chance).slice(0, 3);
    b.confirma = vz;
    return fimBusca(b, l, true);
  }
  function fimBusca(b, l, ok) {
    if (busca !== b) return;
    b.rodando = false;
    b.parou = !ok;
    if (lote === l) lote = null;
    pintar();
  }
  function htmlBusca() {
    if (!busca) return '';
    const b = busca;
    if (b.rodando) {
      return `<div class="cartao busca-f">
        <h2>Melhor formação <em>contra ${esc(b.alvo)}</em></h2>
        <div class="frase">${esc(b.fase)}…</div>
        <div class="mudo pq">${b.testadas ? `${fmt(b.testadas)} formações na triagem (${fmt(b.nTriagem)} treinadores · ${fmt(b.vzT)} simulações)${b.melhorBusca != null ? ` · a melhor até agora ~${Math.round(b.melhorBusca * 100)}%` : ''}` : 'Começa pela sua formação e mais 40 sorteadas.'}</div>
        ${htmlProg()}
      </div>`;
    }
    if (b.parou || !b.atual) {
      return `<div class="cartao busca-f"><h2>Melhor formação<span class="dir"><button class="mini x" data-fecharbusca title="Fechar">✕</button></span></h2><div class="pedir"><span>A busca parou antes do fim.</span><button class="bt-sim" data-buscar>Buscar de novo</button></div></div>`;
    }
    const pct = (x) => `${Math.round(x * 100)}%`;
    const time = (cs) => meuTime.map((f, i) => ({ ...f, cs: cs[i] }));
    const velho = b.chave !== chaveMeuTime() ? 'O time mudou depois dessa busca.' : b.vezes !== vezes ? `A busca usou ${fmt(b.vezes)} simulações e agora estão ${fmt(vezes)}: os números podem diferir um pouco.` : '';
    const igual = (cs) => cs.every((k, i) => k === meuTime[i]?.cs);
    // só mostra as que não perdem para a atual
    const lista = b.melhores.filter((x) => x.chance >= b.atual.chance - 0.005);
    const melhor = lista[0];
    const ganho = melhor ? melhor.chance - b.atual.chance : 0;
    const real = (cs) => {
      const r = realPorPos.get(chavePos(time(cs)));
      const n = r ? r.v + r.d : 0;
      return n ? `<span class="mudo pq">real: ${r.v}V ${r.d}D${n >= 5 ? ` · ${Math.round((r.v / n) * 100)}%` : ''}</span>` : '<span class="mudo pq">nunca jogada</span>';
    };
    const cartao = (x, i) => {
      const d = x.chance - b.atual.chance;
      return `<div class="form-c${i === 0 && d > 0.005 ? ' top' : ''}">
        ${pkhTabuleiroHtml(time(x.cs), 'medio', img, esc)}
        <div class="form-n"><b>${pct(x.chance)}</b><span class="${d > 0.005 ? 'verde' : d < -0.005 ? 'verm' : 'mudo'}">${d >= 0 ? '+' : ''}${Math.round(d * 100)} pts</span></div>
        ${real(x.cs)}
        ${igual(x.cs) ? '<span class="mudo pq">em uso</span>' : `<button data-usarcs="${x.cs.join(',')}">Usar essa</button>`}
      </div>`;
    };
    return `<div class="cartao busca-f">
      <h2>Melhor formação <em>${fmt(b.testadas)} formações na triagem · as ${CONFIRMAR} melhores confirmadas contra ${esc(b.alvo)} · ${fmt(b.confirma)} simulações cada</em><span class="dir"><button class="mini x" data-fecharbusca title="Fechar">✕</button></span></h2>
      ${velho ? `<div class="aviso-v"><span>${velho}</span><button class="bt-sim" data-buscar>Buscar de novo</button></div>` : ''}
      <div class="frase">${ganho >= 0.05 ? `Dá para ganhar <b>+${Math.round(ganho * 100)} pts</b> só mudando as casas` : 'Nenhuma mudança de casa faz diferença clara'}</div>
      ${ganho > 0.005 && ganho < 0.05 ? '<div class="mudo pq">As outras ganham por menos de 5 pts. Isso está dentro da margem do simulador: não vale trocar uma formação que já vai bem por isso.</div>' : ''}
      <div class="forms">
        <div class="form-c atual">${pkhTabuleiroHtml(time(b.atual.cs), 'medio', img, esc)}<div class="form-n"><b>${pct(b.atual.chance)}</b><span class="mudo">atual</span></div>${real(b.atual.cs)}${igual(b.atual.cs) ? '<span class="mudo pq">em uso</span>' : `<button data-usarcs="${b.atual.cs.join(',')}">Voltar</button>`}</div>
        ${lista.map(cartao).join('')}
      </div>
      <div class="nota">${modo === 'um' ? 'Chance contra esse time' : 'Média da chance contra cada treinador'}, na mesma conta da simulação: o modelo puxado pelo seu histórico com cada time. A triagem testa a sua formação, 40 sorteadas e as vizinhas das melhores (mover cada Pokémon uma casa, trocar dois de lugar) contra uma amostra de treinadores; as melhores da triagem jogam a conta completa.</div>
    </div>`;
  }

  // ---------- todos os treinadores
  // o time mais recente de cada um, com cada Pokémon no nível mais alto já visto
  function timeMaisForte(o) {
    const t = [...o.times.values()].sort((a, b) => b.ultimo - a.ultimo)[0];
    if (!t) return null;
    const melhor = new Map();
    for (const p of o.partidas) {
      for (const u of p.units) {
        if (u.g === p.meuG) continue;
        const k = u.pid != null ? `#${u.pid}` : u.n;
        if (!melhor.has(k) || u.nv > melhor.get(k).nv) melhor.set(k, u);
      }
    }
    const units = t.units.map((u) => ({ ...(melhor.get(u.pid != null ? `#${u.pid}` : u.n) ?? u), cs: u.cs }));
    return { t, units, subiu: units.some((u, i) => u.nv > t.units[i].nv) };
  }
  const chanceFinal = (bruta, t) => {
    const p = encolher(bruta);
    const n = (t?.v ?? 0) + (t?.d ?? 0);
    return n ? (p * 4 + t.v) / (4 + n) : p;
  };
  async function simularTodos() {
    if (todos?.rodando) { pararLote(); todos.rodando = false; pintar(); return; }
    const alvo = listaOp.filter((o) => o.nick !== '?').slice(0, maxTreinadores);
    const meu = limpo(meuTime);
    const jobs = [];
    const fortes = new Map();
    for (const o of alvo) {
      const forte = timeMaisForte(o);
      if (!forte) continue;
      fortes.set(o.nick, { o, forte, partes: [], falta: 0 });
      for (const j of pedacos(meu, forte.units.map(fonteDe), vezes, { nick: o.nick })) { jobs.push(j); fortes.get(o.nick).falta++; }
    }
    const run = { linhas: [], feitos: 0, total: fortes.size, rodando: true, vezes, chave: chaveMeu() };
    todos = run;
    const l = novoLote(jobs.reduce((s, j) => s + j.vezes, 0));
    pintar();
    const ok = await executar(jobs, (j, r) => {
      const x = fortes.get(j.nick);
      x.partes.push([j.vezes, r]);
      if (--x.falta === 0) {
        const chance = x.partes.reduce((s, [v, rr]) => s + rr.chance * v, 0) / vezes;
        run.linhas.push({ o: x.o, forte: x.forte, bruta: chance, chance: chanceFinal(chance, x.forte.t), vit: Math.round(chance * vezes) });
        x.partes = null;
        run.feitos++;
      }
    }, l);
    if (todos !== run) return;
    run.rodando = false;
    run.parou = !ok;
    if (lote === l) lote = null;
    pintar();
  }
  function htmlTodos() {
    if (!todos) return `<div class="cartao resultado todos-r"><div class="vazio">Escolha quantos treinadores e clique em <b>Simular todos</b>.</div></div>`;
    const ls = [...todos.linhas].sort((a, b) => a.chance - b.chance);
    const ganha = ls.filter((l) => l.chance >= 0.5).length;
    const media = ls.length ? ls.reduce((s, l) => s + l.chance, 0) / ls.length : 0;
    const pct = Math.round(media * 100);
    const linha = (l) => {
      const c = Math.round(l.chance * 100);
      const h = l.forte.t;
      return `<div class="tr-l" data-irop="${esc(l.o.nick)}" title="Abrir só esse treinador">
        <b class="tr-n">${esc(l.o.nick)}</b>
        <span class="tr-t">${l.forte.units.map((u) => img(u.n, urlSprite(u))).join('')}</span>
        <small class="tr-h">${h.v}V ${h.d}D${l.forte.subiu ? ' · nível novo' : ''}</small>
        <span class="tr-b"><i style="width:${c}%" class="${c >= 50 ? 'verde' : 'verm'}"></i></span>
        <b class="tr-p ${c >= 50 ? 'verde' : 'verm'}">${c}%</b>
      </div>`;
    };
    return `<div class="cartao resultado todos-r">
      <div class="placar">
        <div class="chance" style="--p:${pct}"><div><span><b>${pct}%</b><br><small>chance média</small></span></div></div>
        <div>
          <div class="frase">${todos.rodando ? `Simulando ${todos.feitos} de ${todos.total} treinadores…` : `Você ganha de ${ganha} de ${ls.length} treinador${ls.length === 1 ? '' : 'es'}${todos.parou ? ' <small class="mudo">(parou antes do fim)</small>' : ''}`}</div>
          <div class="fatos">
            <div><b>${fmt(todos.vezes)}</b><small>simulações por treinador</small></div>
            <div><b>${fmt(ls.reduce((s, l) => s + l.vit, 0))} de ${fmt(ls.length * todos.vezes)}</b><small>vitórias simuladas</small></div>
            <div><b>${ls.reduce((s, l) => s + l.forte.t.v, 0)}V ${ls.reduce((s, l) => s + l.forte.t.d, 0)}D</b><small>seu histórico contra esses times</small></div>
          </div>
          ${todos.rodando ? htmlProg() : ''}
        </div>
      </div>
      <h2 style="margin-top:16px">Mais difíceis primeiro <em>clique para abrir só ele</em></h2>
      ${desatualizadoTodos() ? '<div class="aviso-v">O seu time mudou depois dessa simulação. Clique em <b>Simular todos</b> para atualizar.</div>' : ''}
      <div class="tr-lista" id="trLista">${ls.map(linha).join('')}</div>
    </div>`;
  }
  const desatualizadoTodos = () => todos && !todos.rodando && todos.chave !== chaveMeu();
  // durante a simulação só a lista é redesenhada, e no máximo a cada 2 s
  function pintarLista() {
    const el = document.querySelector('.todos-r');
    if (!el) return;
    el.outerHTML = htmlTodos();
  }

  // ---------- desenho
  const NOMES_TIPO = { NORMAL: 'Normal', FIRE: 'Fogo', WATER: 'Água', GRASS: 'Planta', ELECTRIC: 'Elétrico', ICE: 'Gelo', FIGHTING: 'Lutador', POISON: 'Veneno', GROUND: 'Terra', FLYING: 'Voador', PSYCHIC: 'Psíquico', BUG: 'Inseto', ROCK: 'Pedra', GHOST: 'Fantasma', DRAGON: 'Dragão', DARK: 'Sombrio', STEEL: 'Aço', FAIRY: 'Fada' };
  const nomeTipo = (t) => NOMES_TIPO[t] ?? t;
  function htmlSlot(f, i, op) {
    const origem = f.novo ? '<span class="tag novo">testando</span>' : f.editado ? '<span class="tag novo">editado</span>' : '';
    const pas = PkhSim.passivaDe(f, cal, cat);
    const alc = f.alc ?? alcanceCat(f);
    const zz = op ? f.tmElemental : zDe(f);
    const sub = [`Nv ${fmt(f.nv)}`, f.shiny ? '✨' : '', zz ? `Z ${nomeTipo(zz)}` : '', alc != null ? (alc <= 1 ? 'corpo a corpo' : `alcance ${alc}`) : ''].filter(Boolean).join(' · ');
    const selo = pas ? `<span class="tag pas" title="${esc(textoPassiva(pas))}">${esc(pas.icone ?? '')} ${esc(pas.nome)}</span>` : '';
    return `<div class="slot${f.novo || f.editado ? ' novo' : ''}${!op && editPk === i ? ' ativo' : ''}">
      <div class="foto">${img(f.n, f.sp)}</div>
      <div><b>${esc(f.n)}${origem}</b><small>${esc(sub)}${selo}</small></div>
      ${op ? '' : `<div class="acoes"><button class="mini" data-editar="${i}">Editar</button><button class="mini" data-trocar="${i}">Trocar</button>${meuTime.length > 1 ? `<button class="mini x" data-tirar="${i}" title="Tirar do time">✕</button>` : ''}</div>`}
    </div>`;
  }

  function htmlTroca() {
    if (editando == null) return '';
    const alvo = editando === 'novo' ? 'Adicionar ao time' : `Trocar ${esc(meuTime[editando]?.n ?? '')}`;
    const lista = colecao
      .filter((c) => c.nome)
      .sort((a, b) => (b.poder ?? 0) - (a.poder ?? 0));
    return `<div class="troca">
      <div class="abas"><button data-aba="colecao" class="${abaTroca === 'colecao' ? 'on' : ''}">Sua coleção</button><button data-aba="ficha" class="${abaTroca === 'ficha' ? 'on' : ''}">Colar ficha</button></div>
      <b style="font-size:12px;margin-left:8px">${alvo}</b>
      ${abaTroca === 'colecao' ? (lista.length ? `
        <input class="campo" id="buscaCol" placeholder="Procurar na coleção…" style="width:100%" autocomplete="off">
        <div class="lista-col" id="listaCol">${lista.slice(0, 200).map((c) => `<div data-col="${c.id}" data-nome="${esc(String(c.nome).toLowerCase())}">${img(c.nome)}<span>${esc(c.nome)} ${c.shiny ? '✨' : ''}<small> · Nv ${fmt(nvArena(c.level ?? 0))}${c.tmElemental ? ` · Z ${esc(nomeTipo(c.tmElemental))}` : ''}</small></span><small>${c.poder ? `⚔ ${fmt(c.poder)}` : ''}</small></div>`).join('')}</div>`
        : '<div class="dica">A coleção aparece aqui depois que você abrir o jogo com a extensão atualizada. Enquanto isso, dá para colar a ficha.</div>')
      : `<div class="dica">No jogo, abra o Pokémon e use <b>Copiar para ChatGPT</b>. Cole aqui o texto inteiro: a extensão lê nível, stats, tipos, Z-move e AoE.</div>
        <textarea id="ficha" placeholder="# Charizard — ficha do PokeIdle …"></textarea>
        <div style="display:flex;gap:8px;margin-top:8px"><button class="mini" id="usarFicha">Usar esse Pokémon</button><span class="dica" id="fichaErro"></span></div>`}
      <div style="margin-top:8px"><button class="mini x" id="cancelarTroca">Cancelar</button></div>
    </div>`;
  }

  function htmlEdicao() {
    if (editPk == null || !meuTime[editPk]) return '';
    const f = meuTime[editPk];
    const o = f.orig ?? f;
    const ed = f.ed ?? edicaoInicial(o);
    const megas = megasDe(o.n);
    const ce = especieDe(o);
    return `<div class="troca edicao">
      <div class="ed-cab"><b>Editar ${esc(o.n)}</b>${f.editado ? '<button class="mini x" id="edDesfazer">Voltar ao original</button>' : ''}<button class="mini" id="edFechar">Pronto</button></div>
      <div class="ed-grade">
        <label>Nível<input class="campo" type="number" id="edNv" min="1" max="9999" value="${ed.nv}"></label>
        <label>Z-move<select id="edZ"><option value="">Nenhum</option>${TIPOS.map((t) => `<option value="${t}"${ed.z === t ? ' selected' : ''}>${esc(nomeTipo(t))}</option>`).join('')}</select></label>
        <label>Categoria do Z<select id="edZFis"${ed.z ? '' : ' disabled'}><option value="1"${ed.zFis ? ' selected' : ''}>Físico</option><option value="0"${ed.zFis ? '' : ' selected'}>Especial</option></select></label>
        ${megas.length ? `<label>Forma<select id="edMega"><option value="">${esc(o.n)}</option>${megas.map((m) => `<option value="${esc(m.id)}"${String(ed.mega) === String(m.id) ? ' selected' : ''}>${esc(m.n)}</option>`).join('')}</select></label>` : ''}
      </div>
      ${ce?.b ? `<div class="ed-sub">Refino <span>pontos somados na base de cada stat</span></div>
      <div class="ed-refino">${CHAVES_B.map((k) => `<label>${REFINO_ROTULO[k]}<input class="campo" type="number" min="0" max="9999" data-refino="${k}" value="${ed.refino[k] ?? 0}"></label>`).join('')}</div>` : ''}
    </div>`;
  }

  // campo: o time dele em cima (girado) e o seu embaixo; mova os seus pelas casas
  function htmlCampo() {
    const timeOp = modo === 'um' && opSel && timeOpSel ? oponentes.get(opSel).times.get(timeOpSel).units : [];
    const lado = (time, meu) => {
      const porCasa = new Map(time.map((u, i) => [u.cs, { u, i }]));
      const fileiras = meu ? [0, 1, 2, 3, 4] : [4, 3, 2, 1, 0];
      return fileiras.map((fil) => `<div class="fil">${Array.from({ length: 8 }, (_, c) => {
        const col = meu ? c : 7 - c;
        const k = PKH_CASAS.findIndex((x) => x.fileira === fil && x.col === col);
        if (k < 0) return '<span class="cs fora"></span>';
        const pk = porCasa.get(k);
        const sel = meu && pk && selPk === pk.i;
        const attrs = meu ? ` data-casa="${k}"${pk ? ` data-pk="${pk.i}"` : ''}` : '';
        return `<span class="cs${pk ? ' tem' : ''}${sel ? ' sel' : ''}${meu ? ' minha' : ''}"${attrs} title="${pk ? `${esc(pk.u.n)} · Nv ${fmt(pk.u.nv)}` : ''}">${pk ? img(pk.u.n, pk.u.sp ?? urlSprite(pk.u)) : ''}</span>`;
      }).join('')}</div>`).join('');
    };
    return `<div class="cartao campo-c">
      <h2>Campo <em>${selPk != null ? `escolha a casa do ${esc(meuTime[selPk]?.n ?? '')}` : 'arraste um Pokémon seu ou toque nele e depois na casa nova'}</em></h2>
      <div class="campo-g">
        <div class="arena">
          <div class="lado-t op">${lado(timeOp, false)}</div>
          <div class="meio"></div>
          <div class="lado-t eu">${lado(meuTime, true)}</div>
        </div>
        ${modo === 'um' ? `<div class="assistir">
          <button class="bt-sim" data-sim${opSel && meuTime.length ? '' : ' disabled'}>${lote ? 'Parar' : '▶ Simular com esse campo'}</button>
          <button id="assistir" class="sec"${opSel ? '' : ' disabled'}>Assistir uma partida</button>
          <p>Arraste ou toque para mudar as casas. Nada é simulado até você clicar. Assistir abre uma partida no player: quem anda, quem bate em quem e quem cai primeiro.</p>
        </div>` : `<div class="assistir"><button class="bt-sim" data-sim${meuTime.length ? '' : ' disabled'}>${todos?.rodando ? 'Parar' : '▶ Simular todos com esse campo'}</button><p>Arraste ou toque para mudar as casas. Nada é simulado até você clicar.</p></div>`}
      </div>
    </div>`;
  }

  function htmlResultado() {
    if (!opSel) return '<div class="cartao resultado"><div class="vazio">Escolha um adversário para ver a previsão.</div></div>';
    if (lote) return `<div class="cartao resultado"><div class="frase" style="margin-bottom:6px">Simulando contra ${esc(opSel)}…</div>${htmlProg()}</div>`;
    const outroOp = ultimo && !ultimo.chave.startsWith(JSON.stringify([opSel, timeOpSel]));
    if (!ultimo || outroOp) return `<div class="cartao resultado"><div class="pedir"><span>Monte o time e clique para ver a chance contra <b>${esc(opSel)}</b>.</span><button class="bt-sim" data-sim>▶ Simular</button></div></div>`;
    const velho = ultimo.chave !== chaveSim();
    const { atual, antes } = ultimo;
    // o que já aconteceu contra esse mesmo time pesa: a simulação vale como 4
    // partidas e cada partida real conta 1
    const tOp = oponentes.get(opSel).times.get(timeOpSel);
    const nHist = (tOp?.v ?? 0) + (tOp?.d ?? 0);
    const lgt = (x) => { const q = Math.min(0.99, Math.max(0.01, x)); return Math.log(q / (1 - q)); };
    const PESO_SIM = 4; // a simulação vale 4 partidas (melhor erro médio nos testes)
    const comHist = (x) => (nHist ? (x * PESO_SIM + (tOp.v ?? 0)) / (PESO_SIM + nHist) : x);
    const pBase = encolher((antes ?? atual).chance);
    const desvio = lgt(comHist(pBase)) - lgt(pBase);
    const ajustar = (x) => (nHist ? 1 / (1 + Math.exp(-(lgt(x) + desvio))) : x);
    const p = ajustar(encolher(atual.chance));
    const pct = Math.round(p * 100);
    const frase = pct >= 65 ? 'Você é favorito' : pct >= 55 ? 'Leve vantagem sua' : pct > 45 ? 'Jogo parelho' : pct > 35 ? 'Leve vantagem dele' : 'Ele é favorito';
    let comp = '';
    if (antes) {
      const pa = Math.round(ajustar(encolher(antes.chance)) * 100);
      const dif = pct - pa;
      comp = `<div class="comp">Com o time original: ${pa}% → com a mudança: <b class="${dif >= 0 ? 'verde' : 'verm'}">${pct}% (${dif >= 0 ? '+' : ''}${dif})</b>${Math.abs(dif) <= 2 ? ' · praticamente igual' : dif > 0 ? ' · ajuda' : ' · atrapalha'}</div>`;
    }
    const o = oponentes.get(opSel);
    const real = o.partidas.reduce((s, x) => { s[x.resultado === 'vitoria' ? 0 : 1]++; return s; }, [0, 0]);
    const maisDano = [...atual.deles].sort((a, b) => b.danoMedio - a.danoMedio)[0];
    const mvp = [...atual.meu].sort((a, b) => b.danoMedio - a.danoMedio)[0];
    const extra = (u) => [u.danoPasMedio >= 1 ? `${fmt(u.danoPasMedio)} da passiva` : '', u.curaMedia >= 1 ? `curou ${fmt(u.curaMedia)}` : ''].filter(Boolean).join(' · ');
    const linhaUn = (u) => `<div class="un">${img(u.n, urlSprite(u))}<b>${esc(u.n)}${u.passiva ? ` <span class="pas-ic" title="${esc(textoPassiva(u.passiva))}">${esc(u.passiva.icone ?? '')}</span>` : ''}${extra(u) ? `<small class="pas-x">${esc(extra(u))}</small>` : ''}</b><span class="n">${fmt(u.danoMedio)}<small>dano</small></span><span class="n ${u.vivoPct >= 0.5 ? 'verde' : 'verm'}">${Math.round(u.vivoPct * 100)}%<small>vivo</small></span></div>`;
    // confrontos: quanto tempo cada um leva para derrubar o outro sozinho
    const mat = atual.meu.map((a) => atual.deles.map((b) => {
      const ida = PkhSim.confronto(a, b, cat);
      const volta = PkhSim.confronto(b, a, cat);
      return { ida, volta };
    }));
    const seg = (x) => (x.segundos == null ? '90s+' : x.segundos < 1 ? '<1s' : `${x.segundos < 10 ? x.segundos.toFixed(1) : Math.round(x.segundos)}s`);
    return `
      ${velho ? '<div class="aviso-v"><span>O time mudou depois dessa simulação.</span><button class="bt-sim" data-sim>▶ Simular de novo</button></div>' : ''}
      <div class="cartao resultado${velho ? ' velho' : ''}">
        <div class="placar">
          <div class="chance" style="--p:${pct}"><div><span><b>${pct}%</b><br><small>chance de vitória</small></span></div></div>
          <div>
            <div class="frase">${frase} contra ${esc(opSel)}</div>
            ${nHist ? `<div class="hist">Simulação: ${Math.round(encolher(atual.chance) * 100)}% · com ${tOp.v}V ${tOp.d}D contra esse time: ${pct}%</div>` : ''}
            ${comp}
            <div class="fatos">
              <div><b>${Math.round(atual.tempoMedio / 1000)}s</b><small>duração prevista</small></div>
              <div><b>${esc(mvp?.n ?? '–')}</b><small>seu destaque</small></div>
              <div><b>${esc(maisDano?.n ?? '–')}</b><small>maior ameaça dele</small></div>
              <div><b>${fmt(Math.round(atual.chance * ultimo.vezes))} de ${fmt(ultimo.vezes)}</b><small>vitórias simuladas</small></div>
              <div><b>${real[0]}V ${real[1]}D</b><small>seu histórico contra ele</small></div>
            </div>
          </div>
        </div>
      </div>
      <div class="duas">
        <div class="cartao"><h2>Seu time <em>dano médio e % que termina vivo</em></h2><div class="cab-un"><span></span><span></span><span>dano</span><span>vivo</span></div>${atual.meu.map(linhaUn).join('')}</div>
        <div class="cartao"><h2>Time dele</h2><div class="cab-un"><span></span><span></span><span>dano</span><span>vivo</span></div>${atual.deles.map(linhaUn).join('')}</div>
      </div>
      <div class="cartao" style="margin-top:14px">
        <h2>Confrontos <em>quanto tempo cada um leva para derrubar o outro, sozinho</em></h2>
        <div class="tabela-rol"><table class="mat">
          <tr><th class="l">Seu ↓ / dele →</th>${atual.deles.map((b) => `<th>${esc(b.n)}</th>`).join('')}</tr>
          ${atual.meu.map((a, i) => `<tr><th class="l">${esc(a.n)}</th>${atual.deles.map((b, j) => {
            const { ida, volta } = mat[i][j];
            const ti = ida.segundos ?? 99;
            const tv = volta.segundos ?? 99;
            const cls = ti < tv * 0.8 ? 'bom' : tv < ti * 0.8 ? 'ruim' : '';
            return `<td class="${cls}" title="Você derruba em ${seg(ida)}; ele derruba você em ${seg(volta)}">${seg(ida)}<small>ele: ${seg(volta)}</small></td>`;
          }).join('')}</tr>`).join('')}
        </table></div>
        <div class="nota">Verde: o seu derruba antes de cair. Vermelho: o dele derruba primeiro.</div>
      </div>
      <div class="nota">É uma previsão: ${fmt(ultimo.vezes)} partidas simuladas com o que os seus replays mostram e as regras do jogo.</div>`;
  }

  function pintar() {
    const o = opSel ? oponentes.get(opSel) : null;
    const timesOp = o ? [...o.times.values()].sort((a, b) => b.ultimo - a.ultimo) : [];
    const timeOp = o && timeOpSel ? o.times.get(timeOpSel) : null;
    const nOps = listaOp.filter((x) => x.nick !== '?').length;
    const ladoDir = modo === 'todos' ? `
        <div class="cartao lado-op">
          <h2>Todos os treinadores <em>o último time de cada um, no nível mais alto já visto</em></h2>
          <div class="todos-ctl">
            <label>Até <input class="campo" type="number" id="maxTr" min="1" max="${nOps}" value="${Math.min(maxTreinadores, nOps)}"> de ${nOps} treinadores</label>
            <button id="simTodos" class="bt-sim" data-sim${meuTime.length ? '' : ' disabled'}>${todos?.rodando ? 'Parar' : '▶ Simular todos'}</button>
          </div>
          ${todos?.rodando ? htmlProg() : '<p class="dica">Quem você mais enfrentou entra primeiro.</p>'}
        </div>` : '';
    $('conteudo').innerHTML = `
      <div class="barra-modo">
        <div class="seg"><button data-modo="um" class="${modo === 'um' ? 'on' : ''}">Um adversário</button><button data-modo="todos" class="${modo === 'todos' ? 'on' : ''}">Todos</button></div>
        <label>Simulações <input class="campo" type="number" id="vezes" min="50" max="5000" step="50" value="${vezes}"></label>
        <span class="acoes">
          <button class="sec" title="Testa várias posições do time com os treinadores e o número de simulações escolhidos" data-buscar${(modo === 'todos' || opSel) && meuTime.length ? '' : ' disabled'}>${busca?.rodando ? 'Parar a busca' : '🔍 Melhor formação'}</button>
          ${modo === 'um' ? `<button class="bt-sim" data-sim${opSel && meuTime.length ? '' : ' disabled'}>${lote && !busca?.rodando ? 'Parar' : '▶ Simular'}</button>` : ''}
        </span>
      </div>
      <div class="lados">
        <div class="cartao">
          <h2>Seu time <em>${meuTime.some((f) => f.novo) ? 'com mudanças' : 'formação salva'}</em>
            <span class="dir"><select id="formSel" title="Formação">${formsLista.map((f, i) => `<option value="${esc(f.chave)}"${f.chave === formSel ? ' selected' : ''}>${i === 0 ? 'Atual' : `Formação ${i + 1}`} · ${esc(f.units.map((u) => u.n).join(', ')).slice(0, 60)}</option>`).join('')}</select></span></h2>
          <div class="slots">${meuTime.map((f, i) => htmlSlot(f, i, false)).join('')}</div>
          ${meuTime.length < 5 ? '<button class="add" id="addPk">+ Adicionar Pokémon</button>' : ''}
          ${htmlTroca()}
          ${htmlEdicao()}
        </div>
        <div class="vs">VS</div>
        ${modo === 'todos' ? ladoDir : `<div class="cartao lado-op">
          <h2>Adversário <em>quem você já enfrentou</em></h2>
          <div class="busca"><input class="campo" id="buscaOp" placeholder="Nome do jogador…" value="${esc(opSel ?? '')}" autocomplete="off" spellcheck="false"><div class="sug" id="sugOp" hidden></div></div>
          ${timesOp.length > 1 ? `<div class="times">${timesOp.map((t, i) => `<button data-time="${esc(t.chave)}" class="${t.chave === timeOpSel ? 'on' : ''}">${i === 0 ? 'Último time' : `Time ${i + 1}`} · ${t.n} partida${t.n > 1 ? 's' : ''}</button>`).join('')}</div>` : ''}
          ${timeOp ? `<div class="slots">${timeOp.units.map((u) => htmlSlot(fonteDe(u), 0, true)).join('')}</div>` : '<div class="vazio">Escreva parte do nome e escolha na lista.</div>'}
        </div>`}
      </div>
      ${busca?.rodando ? htmlBusca() : `${htmlBusca()}${htmlCampo()}${modo === 'todos' ? htmlTodos() : htmlResultado()}`}`;
  }

  // ---------- eventos
  $('conteudo').addEventListener('change', (e) => {
    if (e.target.id === 'vezes') {
      vezes = Math.min(5000, Math.max(50, Math.round(Number(e.target.value) || 300)));
      gravarNum('pkhSimVezes', vezes);
      pintar();
      return;
    }
    if (e.target.id === 'maxTr') {
      maxTreinadores = Math.max(1, Math.round(Number(e.target.value) || 20));
      gravarNum('pkhSimMaxTr', maxTreinadores);
      return;
    }
    if (e.target.id === 'formSel') { usarFormacao(e.target.value); editando = null; editPk = null; selPk = null; pintar(); return; }
    if (editPk != null && e.target.closest('.edicao')) {
      const f = meuTime[editPk];
      const o = f.orig ?? f;
      const ed = { ...(f.ed ?? edicaoInicial(o)), refino: { ...(f.ed ?? edicaoInicial(o)).refino } };
      if (e.target.id === 'edNv') ed.nv = Number(e.target.value) || o.nv;
      if (e.target.id === 'edZ') ed.z = e.target.value || null;
      if (e.target.id === 'edZFis') ed.zFis = e.target.value === '1';
      if (e.target.id === 'edMega') ed.mega = e.target.value || null;
      if (e.target.dataset.refino) ed.refino[e.target.dataset.refino] = Math.max(0, Math.floor(Number(e.target.value) || 0));
      meuTime[editPk] = { ...aplicarEdicao(o, ed), cs: f.cs };
      pintar();
    }
  });
  $('conteudo').addEventListener('input', (e) => {
    if (e.target.id === 'buscaOp') mostrarSug();
    if (e.target.id === 'buscaCol') {
      const q = e.target.value.trim().toLowerCase();
      for (const el of document.querySelectorAll('#listaCol [data-col]')) el.hidden = q && !el.dataset.nome.includes(q);
    }
  });
  $('conteudo').addEventListener('focusin', (e) => { if (e.target.id === 'buscaOp') { e.target.select(); mostrarSug(); } });
  $('conteudo').addEventListener('focusout', (e) => { if (e.target.id === 'buscaOp') setTimeout(() => { const s = $('sugOp'); if (s) s.hidden = true; }, 150); });
  $('conteudo').addEventListener('keydown', (e) => {
    if (e.target.id !== 'buscaOp') return;
    const itens = [...document.querySelectorAll('#sugOp [data-op]')];
    if (!itens.length) return;
    let i = itens.findIndex((x) => x.classList.contains('ativa'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      i = (i + (e.key === 'ArrowDown' ? 1 : -1) + itens.length) % itens.length;
      itens.forEach((x, j) => x.classList.toggle('ativa', j === i));
      itens[i].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      (itens[i] ?? itens[0]).dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    }
  });
  function mostrarSug() {
    const s = $('sugOp');
    const q = $('buscaOp').value.trim().toLowerCase();
    const achados = listaOp.filter((o) => !q || o.nick.toLowerCase().includes(q)).slice(0, 80);
    const marca = (n) => { const i = n.toLowerCase().indexOf(q); return !q || i < 0 ? esc(n) : `${esc(n.slice(0, i))}<mark>${esc(n.slice(i, i + q.length))}</mark>${esc(n.slice(i + q.length))}`; };
    s.innerHTML = achados.map((o, i) => `<div data-op="${esc(o.nick)}" class="${i === 0 && q ? 'ativa' : ''}">${marca(o.nick)}<small>${o.partidas.length} partida${o.partidas.length > 1 ? 's' : ''}</small></div>`).join('') || '<div class="mudo">Ninguém com esse nome</div>';
    s.hidden = false;
  }
  $('conteudo').addEventListener('mousedown', (e) => {
    const op = e.target.closest('[data-op]');
    if (!op) return;
    e.preventDefault();
    escolherOponente(op.dataset.op);
    pintar();
  });
  $('conteudo').addEventListener('click', (e) => {
    const b = (sel) => e.target.closest(sel);
    if (b('[data-time]')) { timeOpSel = b('[data-time]').dataset.time; pintar(); return; }
    if (b('[data-modo]')) {
      const m = b('[data-modo]').dataset.modo;
      if (m !== modo) { pararLote(); modo = m; todos = null; pintar(); }
      return;
    }
    if (b('[data-buscar]')) { buscarFormacao(); return; }
    if (b('[data-fecharbusca]')) { busca = null; pintar(); return; }
    if (b('[data-usarcs]')) {
      const cs = b('[data-usarcs]').dataset.usarcs.split(',').map(Number);
      meuTime = meuTime.map((f, i) => ({ ...f, cs: cs[i] }));
      meuTime.forEach((f, i) => { if (f.cs !== base[i]?.cs) f.novo = true; });
      pintar();
      return;
    }
    if (b('[data-sim]')) { if (busca?.rodando) { pararLote(); busca.rodando = false; busca.parou = true; } if (modo === 'todos') simularTodos(); else if (lote) { pararLote(); pintar(); } else rodar(); return; }
    if (b('#pararLote')) { pararLote(); if (todos?.rodando) { todos.rodando = false; todos.parou = true; } pintar(); return; }
    if (b('[data-irop]')) { const n = b('[data-irop]').dataset.irop; pararLote(); modo = 'um'; todos = null; escolherOponente(n); pintar(); rodar(); scrollTo({ top: 0, behavior: 'smooth' }); return; }
    if (b('[data-trocar]')) { editando = Number(b('[data-trocar]').dataset.trocar); editPk = null; pintar(); return; }
    if (b('[data-editar]')) { const i = Number(b('[data-editar]').dataset.editar); editPk = editPk === i ? null : i; editando = null; pintar(); return; }
    if (b('#edFechar')) { editPk = null; pintar(); return; }
    if (b('#edDesfazer')) { const f = meuTime[editPk]; meuTime[editPk] = { ...(f.orig ?? f), cs: f.cs }; pintar(); return; }
    if (b('#assistir')) { assistir(); return; }
    if (b('.cs.minha')) {
      const el = b('.cs.minha');
      const casa = Number(el.dataset.casa);
      if (selPk == null) { if (el.dataset.pk != null) { selPk = Number(el.dataset.pk); pintar(); } return; }
      if (Number(el.dataset.pk) === selPk) { selPk = null; pintar(); return; }
      mover(selPk, casa);
      return;
    }
    if (b('[data-tirar]')) { editPk = null; selPk = null; meuTime.splice(Number(b('[data-tirar]').dataset.tirar), 1); meuTime.forEach((f) => { f.novo = f.novo || false; }); editando = null; pintar(); return; }
    if (b('#addPk')) { editando = 'novo'; pintar(); return; }
    if (b('#cancelarTroca')) { editando = null; pintar(); return; }
    if (b('.troca .abas [data-aba]')) { abaTroca = b('[data-aba]').dataset.aba; pintar(); return; }
    if (b('[data-col]')) {
      const c = porPid.get(Number(b('[data-col]').dataset.col)) ?? porPid.get(b('[data-col]').dataset.col);
      if (c) colocar(fonteDaColecao(c));
      return;
    }
    if (b('#usarFicha')) {
      const f = lerFicha($('ficha').value);
      if (!f) { $('fichaErro').textContent = 'Não reconheci a ficha. Copie de novo pelo jogo e cole o texto inteiro.'; return; }
      colocar({ ...f, nv: nvArena(f.nv), stats: escalarStats(statsNaArena(f.stats, f.nv)), sp: spritePorNome.get(f.n.toLowerCase()) ?? pkhUrlSprite({ n: f.n, e: f.speciesId, sh: f.shiny }) ?? null });
    }
  });
  // mudar de casa (troca com quem estiver lá)
  function mover(i, casa) {
    const f = meuTime[i];
    if (!f) return;
    const outro = meuTime.findIndex((x) => x.cs === casa);
    if (outro >= 0 && outro !== i) meuTime[outro] = { ...meuTime[outro], cs: f.cs };
    meuTime[i] = { ...f, cs: casa };
    selPk = null;
    pintar();
  }
  // arrastar no campo (mouse e toque): solta na casa mais perto do ponteiro,
  // não precisa acertar o quadrado exato
  let arrasto = null;
  let suprimirClique = false;
  function casaMaisPerto(x, y) {
    let melhor = null;
    let dm = Infinity;
    let tam = 40;
    for (const el of document.querySelectorAll('.lado-t.eu .cs.minha')) {
      const r = el.getBoundingClientRect();
      tam = r.width;
      const d = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2));
      if (d < dm) { dm = d; melhor = el; }
    }
    return dm <= tam * 1.6 ? melhor : null;
  }
  $('conteudo').addEventListener('pointerdown', (e) => {
    const el = e.target.closest?.('.lado-t.eu .cs.minha[data-pk]');
    if (!el || e.button > 0) return;
    arrasto = { i: Number(el.dataset.pk), x0: e.clientX, y0: e.clientY, el, fantasma: null, alvo: null, id: e.pointerId };
  });
  window.addEventListener('pointermove', (e) => {
    if (!arrasto || e.pointerId !== arrasto.id) return;
    if (!arrasto.fantasma) {
      if (Math.hypot(e.clientX - arrasto.x0, e.clientY - arrasto.y0) < 6) return;
      const f = document.createElement('div');
      f.className = 'fantasma';
      f.innerHTML = arrasto.el.innerHTML;
      document.body.appendChild(f);
      arrasto.fantasma = f;
      arrasto.el.classList.add('saindo');
      document.body.classList.add('arrastando');
    }
    e.preventDefault();
    arrasto.fantasma.style.transform = `translate(${e.clientX - 25}px, ${e.clientY - 25}px)`;
    const alvo = casaMaisPerto(e.clientX, e.clientY);
    if (alvo !== arrasto.alvo) {
      arrasto.alvo?.classList.remove('alvo');
      alvo?.classList.add('alvo');
      arrasto.alvo = alvo;
    }
  }, { passive: false });
  const soltar = (e) => {
    if (!arrasto || e.pointerId !== arrasto.id) return;
    const a = arrasto;
    arrasto = null;
    document.body.classList.remove('arrastando');
    if (!a.fantasma) return; // foi só um toque: o clique cuida
    a.fantasma.remove();
    a.el.classList.remove('saindo');
    a.alvo?.classList.remove('alvo');
    suprimirClique = true;
    setTimeout(() => { suprimirClique = false; }, 0);
    if (e.type === 'pointerup' && a.alvo && Number(a.alvo.dataset.casa) !== meuTime[a.i]?.cs) mover(a.i, Number(a.alvo.dataset.casa));
  };
  window.addEventListener('pointerup', soltar);
  window.addEventListener('pointercancel', soltar);
  $('conteudo').addEventListener('click', (e) => { if (suprimirClique) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);

  // ---------- assistir uma partida simulada no player
  const dlg = document.createElement('dialog');
  dlg.className = 'ao-vivo';
  dlg.innerHTML = '<div class="av-cab"><b>Partida simulada</b><button class="mini" id="avOutra">↻ Outra</button><button class="mini x" id="avFechar">✕</button></div><iframe id="avQuadro" title="Partida simulada"></iframe>';
  document.body.appendChild(dlg);
  dlg.addEventListener('click', (e) => {
    if (e.target.id === 'avFechar' || e.target === dlg) dlg.close();
    if (e.target.id === 'avOutra') assistir();
  });
  dlg.addEventListener('close', () => { $('avQuadro').src = 'about:blank'; });
  async function assistir() {
    if (!opSel || !timeOpSel || !meuTime.length) return;
    const deles = oponentes.get(opSel).times.get(timeOpSel).units.map(fonteDe);
    const eu = contaPrincipal ?? 'Você';
    const nomes = [eu, opSel === eu ? `${opSel} ` : opSel];
    const r = PkhSim.gravarPartida(meuTime, deles, cal, cat, { semente: Math.floor(Math.random() * 1e9), nomes });
    const reg = { id: 'sim', categoria: 'simulacao', meuNick: nomes[0], meta: { venci: r.venci === 1 }, replay: r.replay, salvoEm: new Date().toISOString() };
    try { await chrome.storage.session.set({ pkhSimRp: reg }); } catch { await chrome.storage.local.set({ pkhSimRp: reg }); }
    $('avQuadro').src = `player.html?sim=1&embutido=1&n=${Date.now()}`;
    if (!dlg.open) dlg.showModal();
  }

  // casas livres, da frente para o fundo
  function casaLivre() {
    const usadas = new Set(meuTime.map((f) => f.cs));
    for (let c = 0; c < 30; c++) if (!usadas.has(c)) return c;
    return 0;
  }
  // Pokémon da coleção: se ele já lutou nos seus replays, entra como lá (a força
  // medida nas partidas vale mais que os stats); senão, pelos stats da coleção
  function fonteDaColecao(c) {
    const visto = ultimaVez.get(String(c.id));
    if (visto) {
      let f = fonteDe(visto);
      if (c.level && !mesmoNivel(c, visto.nv)) f = { ...aplicarEdicao(f, { ...edicaoInicial(f), nv: nvArena(c.level) }), editado: false, orig: undefined, ed: undefined };
      if (c.tmElemental) { f.tmElemental = c.tmElemental; f.tmFisico = c.tmFisico; }
      return f;
    }
    return { n: c.nome, nv: nvArena(c.level ?? 1), tipos: c.tipos ?? [], stats: escalarStats(statsNaArena(c.stats ?? null, c.level)), ivs: c.ivs ?? null, shiny: c.shiny, tmElemental: c.tmElemental, tmFisico: c.tmFisico, speciesId: c.speciesId, pid: c.id, refino: c.refino, sp: spritePorNome.get(String(c.nome).toLowerCase()) ?? pkhUrlSprite({ n: c.nome, e: c.speciesId, sh: c.shiny }) ?? null };
  }
  function colocar(f) {
    // alcance: o da espécie nos replays (senão corpo a corpo)
    const visto = partidas.flatMap((p) => p.units).find((u) => u.n === f.n);
    const novo = { ...f, alc: f.alc ?? visto?.alc ?? alcanceCat(f) ?? 1, novo: true, mhp: f.stats ? undefined : f.mhp, forcarStats: !!f.stats };
    // o mesmo Pokémon que já estava no time não conta como mudança
    if (!f.stats && base.some((b) => b.pid != null && String(b.pid) === String(f.pid) && b.nv === f.nv)) novo.novo = false;
    if (editando === 'novo') meuTime.push({ ...novo, cs: casaLivre() });
    else if (editando != null) meuTime[editando] = { ...novo, cs: meuTime[editando].cs };
    editando = null;
    pintar();
  }

  pintar();
})();
