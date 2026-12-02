// Lê um replay do pokeidle.io e transforma em estatísticas e num resumo em
// Markdown, pronto para colar numa IA (ChatGPT, Claude, Gemini…).
//
// Formato do replay (o mesmo que o jogo usa no player de replays):
//   atores:  [{ s: slot, g: lado (0|1), n: nome, nv, mhp, hp, dono, tr: 1 se for o treinador }]
//   golpes:  [{ n: nome, t: tipo, pw: força }]   (tabela; os ataques apontam para o índice)
//   quadros: [{ t: ms,
//               a: [de, para, golpe, dano, ef×100, stab] × N   (ataques)
//               h: [slot, hp] × N                              (HP depois do quadro)
//               m: [slots que desmaiaram]
//               e: [{ k: 'abate', a: nick, ap: pokémon, as: slot, p: vítima, v: nick da vítima }] }]
/* exported PKH_PROMPT_IA, pkhAnalisar, pkhMetaDoReplay, pkhResumoMarkdown, pkhTextoParaIA, pkhFmtTempo, pkhObservacoes */

const PKH_NOME_TIPO = {
  NORMAL: 'Normal', FIRE: 'Fogo', WATER: 'Água', GRASS: 'Planta', ELECTRIC: 'Elétrico',
  ICE: 'Gelo', FIGHTING: 'Lutador', POISON: 'Veneno', GROUND: 'Terra', FLYING: 'Voador',
  PSYCHIC: 'Psíquico', BUG: 'Inseto', ROCK: 'Pedra', GHOST: 'Fantasma', DRAGON: 'Dragão',
  DARK: 'Sombrio', STEEL: 'Aço', FAIRY: 'Fada',
};

const PKH_PROMPT_IA = `Você é um analista experiente de PvP do jogo pokeidle.io (um jogo idle de Pokémon em que as batalhas são automáticas: cada jogador monta o time e a formação, e os Pokémon lutam sozinhos).

Abaixo está o resumo de uma partida minha, gerado a partir do replay oficial do jogo. Analise e me responda em português:
1. Por que a partida terminou com esse resultado? Quais foram os momentos decisivos?
2. Quais Pokémon do meu time renderam bem e quais foram peso morto (pouco dano, morreram cedo, nível baixo demais)?
3. Como foram os matchups de tipo? Onde eu levei desvantagem?
4. O que eu deveria mudar no time ou na formação para a próxima partida contra um time parecido? Seja concreto (trocar X por algo do tipo Y, subir o nível de Z, etc.).

Se algum dado não for suficiente para concluir algo, diga isso em vez de inventar.`;

function pkhFmtTempo(ms) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const pkhNum = (n) => Number(n || 0).toLocaleString('pt-BR');
const pkhPct = (v) => `${Math.round(v * 100)}%`;

function pkhAnalisar(reg) {
  const rep = reg?.replay ?? {};
  const meta = reg?.meta ?? {};
  const meuNick = reg?.meuNick ?? null;
  const golpes = Array.isArray(rep.golpes) ? rep.golpes : [];
  const atores = Array.isArray(rep.atores) ? rep.atores : [];

  const pokemons = new Map(); // slot -> stats
  const treinadores = [];
  for (const a of atores) {
    if (a.tr) { treinadores.push({ nick: a.n, g: a.g }); continue; }
    pokemons.set(a.s, {
      slot: a.s,
      g: a.g,
      nome: a.n,
      nivel: a.nv,
      hpMax: a.mhp ?? a.hp ?? 0,
      hp: a.hp ?? a.mhp ?? 0,
      dono: a.dono ?? null,
      passiva: a.pas ?? null,
      danoCausado: 0,
      danoRecebido: 0,
      ataques: 0,
      superEfetivos: 0,
      resistidos: 0,
      imunes: 0,
      abates: 0,
      morreuEm: null,
      golpes: new Map(), // nome -> { usos, dano, tipo, efSoma }
      maiorGolpe: null,
    });
  }

  const eventos = [];
  const golpesGrandes = [];
  const quadros = (Array.isArray(rep.quadros) ? rep.quadros : []).slice().sort((x, y) => (x.t ?? 0) - (y.t ?? 0));
  for (const q of quadros) {
    const t = q.t ?? 0;
    for (let i = 0; Array.isArray(q.a) && i + 5 < q.a.length; i += 6) {
      const [de, para, gi, dano, ef100, stab] = q.a.slice(i, i + 6);
      const g = golpes[gi] ?? { n: `golpe #${gi}`, t: null, pw: null };
      const ef = (Number(ef100) || 0) / 100;
      const atk = pokemons.get(de);
      const alvo = pokemons.get(para);
      // dano que "conta": não passa do HP que o alvo ainda tinha (sem overkill)
      const util = alvo ? Math.min(dano || 0, Math.max(0, alvo.hp)) : (dano || 0);
      if (alvo) alvo.hp = Math.max(0, alvo.hp - util);
      if (atk) {
        atk.danoCausado += util;
        atk.ataques++;
        if (ef > 1) atk.superEfetivos++;
        else if (ef === 0) atk.imunes++;
        else if (ef < 1) atk.resistidos++;
        const reg2 = atk.golpes.get(g.n) ?? { usos: 0, dano: 0, tipo: g.t, efSoma: 0, pw: g.pw };
        reg2.usos++;
        reg2.dano += util;
        reg2.efSoma += ef;
        atk.golpes.set(g.n, reg2);
        if (!atk.maiorGolpe || dano > atk.maiorGolpe.dano) atk.maiorGolpe = { golpe: g.n, dano, ef, t };
      }
      if (alvo) alvo.danoRecebido += util;
      if (atk && alvo && dano > 0) golpesGrandes.push({ t, de: atk, para: alvo, golpe: g.n, tipo: g.t, dano, util, ef, stab: stab === 1 });
    }
    for (let i = 0; Array.isArray(q.h) && i + 1 < q.h.length; i += 2) {
      const p = pokemons.get(q.h[i]);
      if (p) p.hp = q.h[i + 1];
    }
    for (const s of Array.isArray(q.m) ? q.m : []) {
      const p = pokemons.get(s);
      if (p && p.morreuEm == null) { p.morreuEm = t; p.hp = 0; }
    }
    for (const e of Array.isArray(q.e) ? q.e : []) {
      if (e?.k === 'abate') {
        const p = pokemons.get(e.as);
        if (p) p.abates++;
        eventos.push({ t, tipo: 'abate', atacante: e.ap, nickAtacante: e.a, vitima: e.p, nickVitima: e.v, g: e.g });
      } else if (e?.k) {
        eventos.push({ t, tipo: e.k, dados: e });
      }
    }
  }

  // lados
  const lados = [0, 1].map((g) => {
    const lista = [...pokemons.values()].filter((p) => p.g === g);
    const nicks = new Set(treinadores.filter((x) => x.g === g).map((x) => x.nick));
    for (const p of lista) if (p.dono) nicks.add(p.dono);
    const vivos = lista.filter((p) => p.morreuEm == null && p.hp > 0);
    const hpMax = lista.reduce((s, p) => s + (p.hpMax || 0), 0) || 1;
    const hpFinal = vivos.reduce((s, p) => s + Math.max(0, p.hp), 0);
    return {
      g,
      nicks: [...nicks],
      pokemons: lista,
      vivos: vivos.length,
      hpRestante: hpFinal / hpMax,
      danoTotal: lista.reduce((s, p) => s + p.danoCausado, 0),
    };
  });

  let meuG = null;
  if (meuNick) {
    const daqui = [...pokemons.values()].find((p) => p.dono === meuNick) ?? treinadores.find((x) => x.nick === meuNick);
    if (daqui) meuG = daqui.g;
  }

  let vencedorG = null;
  if (typeof meta.venci === 'boolean' && meuG != null) vencedorG = meta.venci ? meuG : 1 - meuG;
  else if (typeof meta.venceuA === 'boolean') vencedorG = meta.venceuA ? 0 : 1;
  else if (lados[0].vivos > 0 && lados[1].vivos === 0) vencedorG = 0;
  else if (lados[1].vivos > 0 && lados[0].vivos === 0) vencedorG = 1;
  else if (lados[0].hpRestante !== lados[1].hpRestante) vencedorG = lados[0].hpRestante > lados[1].hpRestante ? 0 : 1;

  const resultado = meuG == null || vencedorG == null ? 'indefinido' : vencedorG === meuG ? 'vitoria' : 'derrota';
  golpesGrandes.sort((x, y) => y.dano - x.dano);

  return {
    lados,
    meuG,
    vencedorG,
    resultado,
    duracaoMs: rep.dur ?? meta.duracaoMs ?? (quadros.at(-1)?.t ?? 0),
    eventos,
    maioresGolpes: golpesGrandes.slice(0, 8),
    passivas: Array.isArray(rep.pas) ? rep.pas : [],
  };
}

// Dados curtos para a lista de replays salvos.
function pkhMetaDoReplay(reg) {
  const a = pkhAnalisar(reg);
  const outro = a.meuG == null ? null : a.lados[1 - a.meuG];
  return {
    id: reg.id,
    categoria: reg.categoria,
    salvoEm: reg.salvoEm,
    criadoEm: reg.meta?.criadoEm ?? null,
    resultado: a.resultado,
    duracaoMs: a.duracaoMs,
    delta: typeof reg.meta?.delta === 'number' ? reg.meta.delta : null,
    pontos: reg.meta?.pontos ?? null,
    posicao: reg.meta?.posicao ?? null,
    meuNick: reg.meuNick ?? null,
    oponente: reg.meta?.oponente?.nick ?? outro?.nicks.join(', ') ?? null,
    lados: a.lados.map((l) => ({ nicks: l.nicks, pokemons: l.pokemons.map((p) => `${p.nome} Nv ${p.nivel}`) })),
    meuG: a.meuG,
  };
}

function pkhResumoMarkdown(reg, nomeCategoria) {
  const a = pkhAnalisar(reg);
  const meta = reg.meta ?? {};
  const quando = new Date(meta.criadoEm ?? reg.salvoEm ?? Date.now());
  const rotuloLado = (g) => {
    const l = a.lados[g];
    const quem = l.nicks.join(', ') || `Lado ${g === 0 ? 'A' : 'B'}`;
    return `${quem}${a.meuG === g ? ' (você)' : ''}`;
  };
  const nomeDe = (p) => `${p.nome} (${rotuloLado(p.g).replace(' (você)', '')})`;
  const linhas = [];

  linhas.push(`# Replay de PvP: ${nomeCategoria ?? reg.categoria}`);
  linhas.push('');
  linhas.push(`- **Data:** ${quando.toLocaleString('pt-BR')}`);
  if (a.meuG != null) {
    const res = a.resultado === 'vitoria' ? 'Vitória' : a.resultado === 'derrota' ? 'Derrota' : 'Indefinido';
    let pts = '';
    if (typeof meta.delta === 'number') {
      pts = ` (${meta.delta >= 0 ? '+' : ''}${meta.delta} pontos`;
      if (meta.antes != null && meta.pontos != null) pts += `, ${pkhNum(meta.antes)} → ${pkhNum(meta.pontos)}`;
      pts += ')';
    }
    linhas.push(`- **Resultado:** ${res}${pts}`);
  } else if (a.vencedorG != null) {
    linhas.push(`- **Vencedor:** ${rotuloLado(a.vencedorG)}`);
  }
  linhas.push(`- **Duração:** ${pkhFmtTempo(a.duracaoMs)}`);
  if (meta.motivo) linhas.push(`- **Fim da partida:** ${meta.motivo === 'wipe' ? 'um time foi todo derrotado' : meta.motivo}`);
  linhas.push(`- **Confronto:** ${rotuloLado(0)} contra ${rotuloLado(1)}`);
  if (a.passivas.length) linhas.push(`- **Passivas em jogo:** ${a.passivas.map((p) => `${p.n} (${PKH_NOME_TIPO[p.t] ?? p.t})`).join(', ')}`);
  linhas.push('');

  linhas.push('## Times');
  for (const l of a.lados) {
    linhas.push('');
    const total = l.danoTotal || 1;
    linhas.push(`### ${l.g === 0 ? 'Lado A' : 'Lado B'}: ${rotuloLado(l.g)}${a.vencedorG === l.g ? ' 🏆' : ''}`);
    linhas.push('');
    linhas.push('| Pokémon | Nv | HP inicial | Dano causado* | % do time | Dano recebido* | Abates | Situação |');
    linhas.push('|---|---|---|---|---|---|---|---|');
    for (const p of l.pokemons) {
      const situacao = p.morreuEm != null ? `derrotado em ${pkhFmtTempo(p.morreuEm)}` : `vivo (${pkhPct(p.hpMax ? p.hp / p.hpMax : 0)} de HP)`;
      linhas.push(`| ${p.nome}${p.passiva ? ` (passiva: ${p.passiva})` : ''} | ${pkhNum(p.nivel)} | ${pkhNum(p.hpMax)} | ${pkhNum(p.danoCausado)} | ${pkhPct(p.danoCausado / total)} | ${pkhNum(p.danoRecebido)} | ${p.abates} | ${situacao} |`);
    }
  }
  linhas.push('');
  linhas.push('\\* Dano efetivo: não conta o que passou do HP que o alvo ainda tinha.');
  linhas.push('');

  const abates = a.eventos.filter((e) => e.tipo === 'abate');
  if (abates.length) {
    linhas.push('## Linha do tempo dos abates');
    linhas.push('');
    for (const e of abates) linhas.push(`- **${pkhFmtTempo(e.t)}**: ${e.atacante} (${e.nickAtacante}) derrotou ${e.vitima} (${e.nickVitima})`);
    linhas.push('');
  }

  linhas.push('## Golpes por Pokémon');
  linhas.push('');
  for (const p of [...a.lados[0].pokemons, ...a.lados[1].pokemons]) {
    if (!p.ataques) {
      linhas.push(`- **${nomeDe(p)}:** não atacou`);
      continue;
    }
    const top = [...p.golpes.entries()].sort((x, y) => y[1].dano - x[1].dano).slice(0, 4)
      .map(([n, g]) => `${n}${g.tipo ? ` [${PKH_NOME_TIPO[g.tipo] ?? g.tipo}]` : ''} ×${g.usos} (${pkhNum(g.dano)} de dano, efetividade média ${(g.efSoma / g.usos).toFixed(2)}×)`);
    linhas.push(`- **${nomeDe(p)}:** ${p.ataques} ataques; ${p.superEfetivos} super efetivos, ${p.resistidos} pouco efetivos, ${p.imunes} sem efeito. ${top.join('; ')}`);
  }
  linhas.push('');

  if (a.maioresGolpes.length) {
    linhas.push('## Maiores golpes da partida');
    linhas.push('');
    a.maioresGolpes.forEach((x, i) => {
      const sobra = x.dano > x.util ? ` (o alvo só tinha ${pkhNum(x.util)} de HP)` : '';
      linhas.push(`${i + 1}. ${pkhFmtTempo(x.t)}: ${nomeDe(x.de)} usou ${x.golpe}${x.tipo ? ` [${PKH_NOME_TIPO[x.tipo] ?? x.tipo}]` : ''} em ${nomeDe(x.para)}: ${pkhNum(x.dano)} de dano${sobra} (efetividade ${x.ef}×${x.stab ? ', STAB' : ''})`);
    });
    linhas.push('');
  }

  const obs = pkhObservacoes(a);
  if (obs.length) {
    linhas.push('## Observações automáticas');
    linhas.push('');
    for (const o of obs) linhas.push(`- ${o.txt}`);
    linhas.push('');
  }

  linhas.push('---');
  linhas.push('*Gerado pelo PokeIdle Helper a partir do replay do jogo. O replay completo (quadro a quadro) está no arquivo .json.*');
  return linhas.join('\n');
}

// Observações automáticas: só fatos tirados dos números do replay.
// Recebe o resultado de pkhAnalisar. Devolve [{ t?, txt }].
function pkhObservacoes(a) {
  const rotuloLado = (g) => {
    const l = a.lados[g];
    return `${l.nicks.join(', ') || (g === 0 ? 'Lado A' : 'Lado B')}${a.meuG === g ? ' (você)' : ''}`;
  };
  const dono = (p) => a.lados[p.g].nicks.join(', ') || (p.g === 0 ? 'Lado A' : 'Lado B');
  const nomeDe = (p) => `${p.nome} (${dono(p)})`;
  const obs = [];
  const abates = a.eventos.filter((e) => e.tipo === 'abate');

  // começo da luta
  const inicio = abates.filter((e) => e.t <= 5000);
  if (inicio.length) {
    const porLado = [0, 1].map((g) => inicio.filter((e) => e.g === g).length);
    if (porLado[0] !== porLado[1]) {
      const g = porLado[0] > porLado[1] ? 0 : 1;
      obs.push({ t: inicio[0].t, txt: `${rotuloLado(g)} ganhou a abertura: ${porLado[g]} abate(s) contra ${porLado[1 - g]} nos primeiros 5 segundos.` });
    }
  }
  if (abates[0]) obs.push({ t: abates[0].t, txt: `Primeiro abate em ${pkhFmtTempo(abates[0].t)}: ${abates[0].atacante} (${abates[0].nickAtacante}) derrotou ${abates[0].vitima}.` });

  // quem carregou / quem não rendeu
  const todos = [...a.lados[0].pokemons, ...a.lados[1].pokemons];
  const mvp = todos.reduce((x, p) => (!x || p.danoCausado > x.danoCausado ? p : x), null);
  if (mvp?.danoCausado) obs.push({ txt: `Quem mais causou dano na partida: ${nomeDe(mvp)}, com ${pkhNum(mvp.danoCausado)} e ${mvp.abates} abate(s).` });
  for (const l of a.lados) {
    const total = l.danoTotal || 1;
    for (const p of l.pokemons.filter((x) => x.danoCausado / total >= 0.6)) {
      obs.push({ txt: `${nomeDe(p)} causou ${pkhPct(p.danoCausado / total)} de todo o dano do time: o time dependeu dele.` });
    }
    const nivelMax = Math.max(0, ...l.pokemons.map((p) => p.nivel || 0));
    for (const p of l.pokemons) {
      if (nivelMax >= 50 && (p.nivel || 0) <= nivelMax * 0.15 && p.danoCausado / total < 0.05) {
        obs.push({ t: p.morreuEm ?? undefined, txt: `${nomeDe(p)} entrou com Nv ${p.nivel} (o mais forte do time é Nv ${nivelMax}) e quase não causou dano.` });
      }
    }
    const ataques = l.pokemons.reduce((s, p) => s + p.ataques, 0);
    const ruins = l.pokemons.reduce((s, p) => s + p.resistidos + p.imunes, 0);
    if (ataques >= 10 && ruins / ataques >= 0.5) obs.push({ txt: `${pkhPct(ruins / ataques)} dos ataques de ${rotuloLado(l.g)} foram pouco efetivos ou sem efeito.` });
  }

  // fim
  if (a.vencedorG != null) {
    const vivos = a.lados[a.vencedorG].pokemons.filter((p) => p.morreuEm == null && p.hp > 0);
    if (vivos.length) {
      obs.push({ txt: `Terminaram de pé (${rotuloLado(a.vencedorG)}): ${vivos.map((p) => `${p.nome} com ${pkhPct(p.hpMax ? p.hp / p.hpMax : 0)} de HP`).join(', ')}.` });
    }
  }
  return obs;
}

function pkhTextoParaIA(reg, nomeCategoria) {
  return `${PKH_PROMPT_IA}\n\n---\n\n${pkhResumoMarkdown(reg, nomeCategoria)}`;
}
