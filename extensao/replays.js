/* global PKH_CATEGORIAS, pkhResumoMarkdown, pkhTextoParaIA, pkhFmtTempo, pkhMetaDoReplay, pkhRotuloElo */
(async () => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nomeCat = (c) => PKH_CATEGORIAS[c]?.nome ?? c;
  const fmtNum = (n) => Number(n).toLocaleString('pt-BR');

  let indice = [];
  let resultado = '';
  let jogadorSel = '';
  let listaJogadores = []; // [nome, partidas]
  let listaPokemons = []; // [nome, partidas]

  for (const [k, v] of Object.entries(PKH_CATEGORIAS)) {
    const o = document.createElement('option');
    o.value = k;
    o.textContent = v.nome;
    $('fCategoria').appendChild(o);
  }

  function toast(txt) {
    const t = $('toast');
    t.textContent = txt;
    t.classList.add('on');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove('on'), 1600);
  }

  const registro = async (id) => (await chrome.storage.local.get(`pkhRp:${id}`))[`pkhRp:${id}`];

  // Replays salvos por versões antigas não têm sprites no índice: refaz o
  // resumo deles uma vez, a partir do replay guardado.
  async function atualizarIndiceAntigo() {
    const velhos = indice.filter((m) => (m.versao ?? 0) < 6);
    if (!velhos.length) return;
    const regs = await chrome.storage.local.get(velhos.map((m) => `pkhRp:${m.id}`));
    let mudou = false;
    indice = indice.map((m) => {
      const reg = (m.versao ?? 0) < 6 && regs[`pkhRp:${m.id}`];
      if (!reg) return m;
      try { mudou = true; return pkhMetaDoReplay(reg); } catch { return m; }
    });
    if (mudou) await chrome.storage.local.set({ pkhIndice: indice });
  }

  async function carregar() {
    ({ pkhIndice: indice = [] } = await chrome.storage.local.get('pkhIndice'));
    await atualizarIndiceAntigo();
    opcoesDosFiltros();
    pintar();
  }

  function baixar(nome, conteudo, tipo) {
    const blob = new Blob(Array.isArray(conteudo) ? conteudo : [conteudo], { type: tipo });
    const url = URL.createObjectURL(blob);
    // pela API de downloads: abre o "Salvar como" e funciona também por cima do jogo
    if (chrome.downloads?.download) {
      chrome.downloads.download({ url, filename: nome.replace(/[\\/:*?"<>|]/g, '_'), saveAs: true })
        .catch((err) => { console.warn('[Oak’s Lab] download', err); toast('O download foi cancelado ou bloqueado'); })
        .finally(() => setTimeout(() => URL.revokeObjectURL(url), 120_000));
      return;
    }
    if (window.top !== window) { window.parent.postMessage({ pkh: 'replays', tipo: 'baixar', nome, blob }, '*'); return; }
    const a = document.createElement('a');
    a.href = url;
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  const nomeArquivo = (m, ext) => {
    const d = new Date(m.criadoEm ?? m.salvoEm);
    const data = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
    const op = String(m.oponente ?? 'partida').replace(/[^\w-]+/g, '_').slice(0, 30);
    return `pokeidle_${m.categoria}_${data}_vs_${op}.${ext}`;
  };

  // ---- Pokémon de um lado (formato novo com sprite, ou o texto antigo)
  const nomeDoPokemon = (txt) => String(txt).replace(/\s+Nv\s+[\d.,]+$/i, '').trim();
  const chave = (s) => String(s ?? '').trim().toLowerCase();
  const pksDoLado = (l) => l.pks ?? (l.pokemons ?? []).map((t) => ({ n: nomeDoPokemon(t), nv: Number(String(t).match(/Nv\s+([\d.]+)/i)?.[1]) || null }));
  const spritePorNome = new Map();

  const iniciais = (n) => String(n ?? '?').split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();
  function imgPk(p) {
    const sp = p.sp ?? spritePorNome.get(chave(p.n));
    return sp ? `<img src="${esc(sp)}" alt="" loading="lazy" data-ini="${esc(iniciais(p.n))}">` : `<span class="ini">${esc(iniciais(p.n))}</span>`;
  }
  // sprite que não carregou vira as iniciais
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName !== 'IMG' || !img.dataset.ini) return;
    const s = document.createElement('span');
    s.className = 'ini';
    s.textContent = img.dataset.ini;
    img.replaceWith(s);
  }, true);

  // ---- filtros
  const MAX_PK = 5;
  const pkSelecionados = [];

  function opcoesDosFiltros() {
    const jogadores = new Map();
    const pokemons = new Map();
    for (const m of indice) {
      const vistos = new Set();
      for (const l of m.lados ?? []) {
        for (const n of l.nicks ?? []) if (n && n !== m.meuNick) jogadores.set(n, (jogadores.get(n) ?? 0) + 1);
        for (const p of pksDoLado(l)) {
          if (!vistos.has(p.n)) { vistos.add(p.n); pokemons.set(p.n, (pokemons.get(p.n) ?? 0) + 1); }
          if (p.sp && !spritePorNome.has(chave(p.n))) spritePorNome.set(chave(p.n), p.sp);
        }
      }
    }
    const ordem = (a, b) => a[0].localeCompare(b[0], 'pt-BR', { sensitivity: 'base' }); // ordem alfabética, sem ligar para maiúsculas
    listaJogadores = [...jogadores].sort(ordem);
    listaPokemons = [...pokemons].sort(ordem);
    if (jogadorSel && !jogadores.has(jogadorSel)) escolherJogador('');
  }

  // ---- caixinha de sugestões (escura, filtra por parte do nome)
  const caixa = document.createElement('div');
  caixa.className = 'sugestoes';
  caixa.hidden = true;
  document.body.appendChild(caixa);
  let sugestaoAtiva = null; // { input, itens, i, escolher }

  function marcar(nome, termo) {
    if (!termo) return esc(nome);
    const i = nome.toLowerCase().indexOf(termo.toLowerCase());
    if (i < 0) return esc(nome);
    return `${esc(nome.slice(0, i))}<mark>${esc(nome.slice(i, i + termo.length))}</mark>${esc(nome.slice(i + termo.length))}`;
  }
  function mostrarSugestoes(input, lista, { comSprite = false, ignorar = [] } = {}, escolher) {
    const termo = input.value.trim();
    const fora = new Set(ignorar.map(chave));
    const itens = lista.filter(([n]) => !fora.has(chave(n)) && (!termo || n.toLowerCase().includes(termo.toLowerCase()))).slice(0, 60);
    sugestaoAtiva = { input, itens, i: termo && itens.length ? 0 : -1, escolher };
    caixa.innerHTML = itens.length
      ? itens.map(([n, qtd], i) => `<div data-i="${i}">${comSprite ? imgPk({ n }) : ''}<span>${marcar(n, termo)}</span><small>${qtd} partida${qtd > 1 ? 's' : ''}</small></div>`).join('')
      : `<div class="nada">${termo ? 'Ninguém com esse nome' : 'Nada salvo ainda'}</div>`;
    const r = input.closest('.busca, .pkbusca').getBoundingClientRect();
    Object.assign(caixa.style, { left: `${r.left + window.scrollX}px`, top: `${r.bottom + window.scrollY + 6}px`, minWidth: `${Math.max(r.width, 220)}px` });
    caixa.hidden = false;
    destacar();
  }
  function destacar() {
    const a = sugestaoAtiva;
    [...caixa.children].forEach((el, i) => el.classList.toggle('ativa', a && i === a.i));
    caixa.children[a?.i]?.scrollIntoView({ block: 'nearest' });
  }
  function esconderSugestoes() { caixa.hidden = true; sugestaoAtiva = null; }
  caixa.addEventListener('mousedown', (e) => {
    e.preventDefault(); // não tira o foco do campo
    const el = e.target.closest('[data-i]');
    if (el && sugestaoAtiva) sugestaoAtiva.escolher(sugestaoAtiva.itens[Number(el.dataset.i)][0]);
  });
  function teclasDeSugestao(e) {
    const a = sugestaoAtiva;
    if (!a || a.input !== e.target) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = a.itens.length;
      if (n) a.i = (a.i + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      destacar();
      return true;
    }
    if (e.key === 'Enter' && a.i >= 0 && a.itens[a.i]) {
      e.preventDefault();
      a.escolher(a.itens[a.i][0]);
      return true;
    }
    if (e.key === 'Escape') { esconderSugestoes(); e.target.blur(); return true; }
    return false;
  }

  // ---- oponente: escreve parte do nome e escolhe
  function escolherJogador(nome) {
    jogadorSel = nome;
    $('fJogador').value = nome;
    $('bJogador').classList.toggle('on', !!nome);
    $('fJogadorX').hidden = !nome;
    esconderSugestoes();
    $('fJogador').blur();
    pintar();
  }
  const sugerirJogadores = () => mostrarSugestoes($('fJogador'), listaJogadores, {}, escolherJogador);
  $('fJogador').addEventListener('focus', () => { $('fJogador').select(); sugerirJogadores(); });
  $('fJogador').addEventListener('input', () => {
    $('bJogador').classList.remove('on');
    if (!$('fJogador').value.trim() && jogadorSel) { jogadorSel = ''; $('fJogadorX').hidden = true; pintar(); }
    sugerirJogadores();
  });
  $('fJogador').addEventListener('keydown', (e) => { teclasDeSugestao(e); });
  $('fJogador').addEventListener('blur', () => {
    esconderSugestoes();
    $('fJogador').value = jogadorSel; // o que não foi escolhido volta ao que estava
    $('bJogador').classList.toggle('on', !!jogadorSel);
  });
  $('fJogadorX').addEventListener('mousedown', (e) => { e.preventDefault(); escolherJogador(''); });

  function pintarChips() {
    $('pkChips').innerHTML = pkSelecionados.map((n, i) => `<span class="chip">${imgPk({ n })}${esc(n)}<button data-i="${i}" title="Remover">×</button></span>`).join('');
    const cheio = pkSelecionados.length >= MAX_PK;
    $('pkEntrada').disabled = cheio;
    $('pkEntrada').hidden = cheio; // com 5 escolhidos o campo some (não fica por cima dos chips)
    $('pkEntrada').placeholder = cheio ? 'Máximo de 5' : pkSelecionados.length ? 'Mais um…' : 'Filtrar por Pokémon…';
    $('pkExtras').classList.toggle('on', pkSelecionados.length > 0);
  }

  function adicionarPokemon(nome) {
    const v = String(nome ?? $('pkEntrada').value).trim();
    if (!v || pkSelecionados.length >= MAX_PK) return;
    const conhecido = listaPokemons.map(([n]) => n).find((n) => chave(n) === chave(v)) ?? v;
    if (!pkSelecionados.some((n) => chave(n) === chave(conhecido))) pkSelecionados.push(conhecido);
    $('pkEntrada').value = '';
    pintarChips();
    pintar();
    if (pkSelecionados.length < MAX_PK) sugerirPokemons(); else esconderSugestoes();
  }
  const sugerirPokemons = () => mostrarSugestoes($('pkEntrada'), listaPokemons, { comSprite: true, ignorar: pkSelecionados }, adicionarPokemon);
  $('pkEntrada').addEventListener('focus', sugerirPokemons);
  $('pkEntrada').addEventListener('input', sugerirPokemons);
  $('pkEntrada').addEventListener('blur', esconderSugestoes);
  $('pkEntrada').addEventListener('keydown', (e) => {
    if (teclasDeSugestao(e)) return;
    if (e.key === 'Enter') { e.preventDefault(); adicionarPokemon(); }
    if (e.key === 'Backspace' && !e.target.value && pkSelecionados.length) { pkSelecionados.pop(); pintarChips(); pintar(); sugerirPokemons(); }
  });
  $('pkBusca').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (b) {
      pkSelecionados.splice(Number(b.dataset.i), 1);
      pintarChips();
      pintar();
    }
    $('pkEntrada').focus();
    sugerirPokemons();
  });
  $('fResultado').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-r]');
    if (!b) return;
    resultado = b.dataset.r;
    for (const x of $('fResultado').children) x.classList.toggle('on', x === b);
    pintar();
  });
  $('limparFiltros').addEventListener('click', () => {
    for (const id of ['fCategoria', 'pkLado']) $(id).value = '';
    jogadorSel = '';
    $('fJogador').value = '';
    $('bJogador').classList.remove('on');
    $('fJogadorX').hidden = true;
    $('pkFechado').checked = false;
    resultado = '';
    for (const x of $('fResultado').children) x.classList.toggle('on', x.dataset.r === '');
    pkSelecionados.length = 0;
    pintarChips();
    pintar();
  });

  function ladosPermitidos(m) {
    const quais = $('pkLado').value;
    return (m.lados ?? []).filter((_, g) => {
      if (!quais || m.meuG == null) return true;
      return quais === 'meu' ? g === m.meuG : g !== m.meuG;
    });
  }

  function passaPokemon(m) {
    if (!pkSelecionados.length) return true;
    const alvos = pkSelecionados.map(chave);
    const fechado = $('pkFechado').checked;
    return ladosPermitidos(m).some((l) => {
      const time = new Set(pksDoLado(l).map((p) => chave(p.n)));
      // time fechado: o mesmo time tem TODOS os escolhidos; senão, basta um
      return fechado ? alvos.every((n) => time.has(n)) : alvos.some((n) => time.has(n));
    });
  }

  const temFiltroDeModo = () => !!($('fCategoria').value || jogadorSel);
  function filtrados(semResultado = false) {
    const cat = $('fCategoria').value;
    const jogador = jogadorSel;
    return indice.filter((m) => (!cat || m.categoria === cat)
      && (semResultado || !resultado || m.resultado === resultado)
      && (!jogador || (m.lados ?? []).some((l) => (l.nicks ?? []).includes(jogador)))
      && passaPokemon(m));
  }

  // ---- números do topo (seguem os filtros, menos o de vitória/derrota)
  function pintarNumeros() {
    // os números são da sua conta: replays importados de outras contas ficam de fora
    const base = filtrados(true).filter((m) => !m.importado);
    const decididas = base.filter((m) => m.resultado === 'vitoria' || m.resultado === 'derrota');
    const vit = decididas.filter((m) => m.resultado === 'vitoria').length;
    const wr = decididas.length ? Math.round((vit / decididas.length) * 100) : null;
    const saldo = base.reduce((s, m) => s + (typeof m.delta === 'number' ? m.delta : 0), 0);
    const temPts = base.some((m) => typeof m.delta === 'number');
    const ultimoRank = indice.find((m) => !m.importado && m.categoria === 'ranqueado' && m.pontos != null);
    const elo = ultimoRank ? pkhRotuloElo(ultimoRank.pontos, ultimoRank.posicao) : null;
    const partes = [`<div class="num"><b>${base.length}</b><span>partidas</span></div>`];
    if (wr != null) partes.push(`<div class="num"><b>${wr}%</b><span>vitórias</span><div class="barra-wr"><i style="width:${wr}%"></i></div></div>`);
    if (temPts) partes.push(`<div class="num"><b class="${saldo >= 0 ? 'vitoria' : 'derrota'}">${saldo > 0 ? '+' : ''}${fmtNum(saldo)}</b><span>pontos</span></div>`);
    if (elo && !temFiltroDeModo() && !pkSelecionados.length) partes.push(`<div class="num"><b>${esc(elo)}</b><span>${fmtNum(ultimoRank.pontos)} pts${ultimoRank.posicao ? ` · #${ultimoRank.posicao}` : ''}</span></div>`);
    $('numeros').innerHTML = indice.length ? partes.join('') : '';
  }

  // ---- lista agrupada por dia
  const hoje0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  function rotuloDia(d) {
    const dias = Math.round((hoje0() - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
    if (dias === 0) return 'Hoje';
    if (dias === 1) return 'Ontem';
    return d.toLocaleDateString('pt-BR', { weekday: dias < 7 ? 'long' : undefined, day: '2-digit', month: 'short' }).replace('.', '');
  }

  function cartao(m, sel) {
    const d = new Date(m.criadoEm ?? m.salvoEm);
    const classe = m.resultado === 'vitoria' ? 'r-vit' : m.resultado === 'derrota' ? 'r-der' : 'r-neu';
    const titulo = classe === 'r-vit' ? 'Vitória' : classe === 'r-der' ? 'Derrota' : 'Partida';
    const delta = typeof m.delta === 'number'
      ? `<span class="${m.delta >= 0 ? 'mais' : 'menos'}">${m.delta > 0 ? '+' : ''}${m.delta}</span>` : '';
    const eu = m.meuG ?? 0;
    const lados = m.lados ?? [];
    const lado = (l, g, op) => {
      if (!l) return '<div></div>';
      const nome = l.nicks?.join(', ') || (g === 0 ? 'Lado A' : 'Lado B');
      const pks = pksDoLado(l).map((p) => `<div class="pk${p.caiu ? ' caiu' : ''}${sel.has(chave(p.n)) ? ' marcado' : ''}" title="${esc(p.n)} · Nv ${esc(p.nv ?? '?')}${p.caiu ? ' · caiu' : ''}">
          ${imgPk(p)}<span class="nv">${p.nv ?? ''}</span></div>`).join('');
      const vivos = pksDoLado(l).filter((p) => p.caiu === false).length;
      const extra = l.pks ? `<small>${vivos}/${l.pks.length} de pé</small>` : '';
      return `<div class="lado${op ? ' op' : ''}"><div class="quem">${op ? `${extra}${esc(nome)}` : `${esc(nome)}${extra}`}</div><div class="time">${pks}</div></div>`;
    };
    return `<div class="rp ${classe}" data-id="${esc(m.id)}">
      <div class="res"><b>${titulo}</b>${delta}<small>${esc(nomeCat(m.categoria))}</small></div>
      ${lado(lados[eu], eu, false)}
      <div class="vs">VS</div>
      ${lado(lados[1 - eu], 1 - eu, true)}
      <div class="acoes">
        <div class="meta">${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}<br>${pkhFmtTempo(m.duracaoMs)}</div>
        <button class="play" data-acao="assistir" title="Assistir"><svg width="14" height="14" viewBox="0 0 24 24" fill="#fff"><path d="M6 4l15 8-15 8z"/></svg></button>
        <button class="ico" data-acao="menu" title="Mais opções">⋯</button>
      </div>
    </div>`;
  }

  const BLOCO_LISTA = 60;
  let observadorLista = null;
  function pintar() {
    pintarNumeros();
    const lista = filtrados();
    const host = $('lista');
    $('limparFiltros').hidden = !(resultado || temFiltroDeModo() || pkSelecionados.length);
    if (!indice.length) {
      host.innerHTML = '<div class="vazio"><b>Nenhum replay ainda</b>Jogue uma partida de PvP com a gravação ligada e ela aparece aqui.</div>';
      return;
    }
    if (!lista.length) {
      host.innerHTML = '<div class="vazio"><b>Nada por aqui</b>Nenhuma partida com esses filtros.</div>';
      return;
    }
    // muitas partidas: pinta em blocos conforme a rolagem, em vez de tudo de uma vez
    const sel = new Set(pkSelecionados.map(chave));
    const diaDe = (m) => rotuloDia(new Date(m.criadoEm ?? m.salvoEm));
    const dias = lista.map(diaDe);
    const placarDia = new Map();
    lista.forEach((m, i) => {
      const p = placarDia.get(dias[i]) ?? { v: 0, d: 0 };
      if (m.resultado === 'vitoria') p.v++; else if (m.resultado === 'derrota') p.d++;
      placarDia.set(dias[i], p);
    });
    observadorLista?.disconnect();
    host.innerHTML = '';
    let feitos = 0;
    const bloco = () => {
      const fim = Math.min(lista.length, feitos + BLOCO_LISTA);
      let html = '';
      for (let i = feitos; i < fim; i++) {
        if (i === 0 || dias[i] !== dias[i - 1]) {
          const p = placarDia.get(dias[i]);
          html += `<div class="dia">${esc(dias[i])}<em>${p.v}V · ${p.d}D</em></div>`;
        }
        html += cartao(lista[i], sel);
      }
      feitos = fim;
      host.querySelector('.mais-lista')?.remove();
      host.insertAdjacentHTML('beforeend', html + (feitos < lista.length ? `<div class="mais-lista">${fmtNum(lista.length - feitos)} partidas a mais…</div>` : ''));
      const sentinela = host.querySelector('.mais-lista');
      if (sentinela) observadorLista.observe(sentinela);
    };
    observadorLista = new IntersectionObserver((ents) => { if (ents.some((e) => e.isIntersecting)) bloco(); }, { rootMargin: '800px' });
    bloco();
  }

  // ---- menus
  let menuAberto = null;
  function fecharMenu() { menuAberto?.remove(); menuAberto = null; }
  function abrirMenu(ancora, itens) {
    fecharMenu();
    const el = document.createElement('div');
    el.className = 'menu';
    el.innerHTML = itens.map((i) => (i === '-' ? '<hr>' : `<button data-m="${i.id}" class="${i.ruim ? 'ruim' : ''}">${i.txt}${i.dica ? `<small>${i.dica}</small>` : ''}</button>`)).join('');
    document.body.appendChild(el);
    const r = ancora.getBoundingClientRect();
    el.style.top = `${r.bottom + window.scrollY + 6}px`;
    el.style.left = `${Math.max(8, r.right + window.scrollX - el.offsetWidth)}px`;
    menuAberto = el;
    return new Promise((ok) => {
      el.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-m]');
        if (b) { fecharMenu(); ok(b.dataset.m); }
      });
    });
  }
  document.addEventListener('click', (e) => {
    if (menuAberto && !menuAberto.contains(e.target) && !e.target.closest('[data-acao=menu],#menuGeral')) fecharMenu();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharMenu(); });

  const embutido = window.top !== window || !chrome.tabs?.create;
  const abrirPlayer = (id) => {
    const url = `player.html?id=${encodeURIComponent(id)}${embutido ? '&embutido=1' : ''}`;
    if (embutido) location.href = url; // dentro do jogo (iframe) ou sem abas: abre aqui mesmo
    else chrome.tabs.create({ url: chrome.runtime.getURL(url) });
  };

  async function acao(qual, id) {
    const m = indice.find((x) => x.id === id);
    const reg = await registro(id);
    if (!m || !reg) return toast('Replay não encontrado');
    const cat = nomeCat(reg.categoria);
    switch (qual) {
      case 'ia':
        await navigator.clipboard.writeText(pkhTextoParaIA(reg, cat));
        toast('Copiado — cole no ChatGPT, Claude ou Gemini');
        break;
      case 'ver':
        $('dlgTitulo').textContent = `${cat} contra ${m.oponente ?? '?'}`;
        $('dlgTexto').textContent = pkhResumoMarkdown(reg, cat);
        $('dlg').dataset.id = id;
        $('dlg').showModal();
        break;
      case 'md':
        baixar(nomeArquivo(m, 'md'), pkhResumoMarkdown(reg, cat), 'text/markdown');
        break;
      case 'json':
        baixar(nomeArquivo(m, 'json'), JSON.stringify(reg, null, 2), 'application/json');
        break;
      case 'apagar':
        if (!confirm('Apagar este replay?')) return;
        indice = indice.filter((x) => x.id !== id);
        await chrome.storage.local.remove(`pkhRp:${id}`);
        await chrome.storage.local.set({ pkhIndice: indice });
        opcoesDosFiltros();
        pintar();
        break;
      default:
        break;
    }
  }

  $('lista').addEventListener('click', async (e) => {
    const card = e.target.closest('.rp');
    if (!card) return;
    const id = card.dataset.id;
    const btn = e.target.closest('button[data-acao]');
    if (btn?.dataset.acao === 'menu') {
      const q = await abrirMenu(btn, [
        { id: 'ia', txt: '✨ Copiar para IA', dica: 'resumo + pedido' },
        { id: 'ver', txt: '📄 Ver resumo' },
        '-',
        { id: 'md', txt: '⬇ Baixar .md' },
        { id: 'json', txt: '⬇ Baixar .json', dica: 'quadro a quadro' },
        '-',
        { id: 'apagar', txt: '🗑 Apagar', ruim: true },
      ]);
      acao(q, id);
      return;
    }
    abrirPlayer(id); // clicar no cartão ou no ▶
  });

  // importar replays (de qualquer conta): sempre viram resumo para o simulador;
  // no histórico, só se você escolher
  async function importar(lista) {
    const jaRes = new Set(await PkhResumos.ids());
    const jaHist = new Set(indice.map((m) => m.id));
    const contaPrincipal = indice.find((m) => !m.importado)?.meuNick ?? null;
    const porConta = new Map();
    for (const r of lista) porConta.set(r.meuNick ?? '?', (porConta.get(r.meuNick ?? '?') ?? 0) + 1);
    const novosSim = lista.filter((r) => !jaRes.has(r.id)).length;
    const novosHist = lista.filter((r) => !jaHist.has(r.id)).length;
    const contas = [...porConta].map(([c, n]) => `${esc(c)} (${n})`).join(', ');
    $('impTitulo').textContent = `Importar ${lista.length} partida${lista.length > 1 ? 's' : ''}`;
    $('impResumo').innerHTML = `Contas: ${contas}.<br>Novas para o simulador: <b>${novosSim}</b> · novas para o histórico: <b>${novosHist}</b>.`;
    $('impProg').textContent = '';
    const dlg = $('dlgImp');
    const escolha = await new Promise((ok) => {
      const fim = (v) => { dlg.close(); ok(v); };
      $('impSim').onclick = () => fim('sim');
      $('impHist').onclick = () => fim('hist');
      $('impCancelar').onclick = () => fim(null);
      dlg.oncancel = () => ok(null);
      dlg.showModal();
    });
    if (!escolha) return;
    // resumos (comprimidos), em lotes para não travar a tela
    const resumos = [];
    let i = 0;
    for (const r of lista) {
      i++;
      if (jaRes.has(r.id)) continue;
      const origem = contaPrincipal && r.meuNick && r.meuNick !== contaPrincipal ? 'importado' : 'proprio';
      try { resumos.push(await PkhResumos.deReplay(r, origem)); } catch { /* replay estranho */ }
      if (i % 25 === 0) { toast(`Preparando ${i} de ${lista.length}…`); await new Promise((ok) => setTimeout(ok, 0)); }
    }
    const entraram = await PkhResumos.salvar(resumos);
    let noHist = 0;
    if (escolha === 'hist') {
      const cfg = await pkhCarregarConfig();
      const novos = lista.filter((r) => !jaHist.has(r.id));
      const quando = (m) => Date.parse(m.criadoEm ?? m.salvoEm) || 0;
      // replay de outra conta fica marcado: aparece na lista, mas não no seu perfil
      for (const r of novos) if (contaPrincipal && r.meuNick && r.meuNick !== contaPrincipal) r.importado = true;
      const metas = novos.map(pkhMetaDoReplay);
      const novoIndice = [...indice, ...metas].sort((a, b) => quando(b) - quando(a));
      const sobra = novoIndice.splice(cfg.replays.limite);
      const saem = new Set(sobra.map((m) => m.id));
      // em lotes: um set gigante passa do limite de mensagem do Chrome
      const entram = novos.filter((r) => !saem.has(r.id));
      for (let i = 0; i < entram.length; i += 100) {
        toast(`Importando… ${fmtNum(Math.min(entram.length, i + 100))} de ${fmtNum(entram.length)}`);
        await chrome.storage.local.set(Object.fromEntries(entram.slice(i, i + 100).map((r) => [`pkhRp:${r.id}`, r])));
      }
      await chrome.storage.local.set({ pkhIndice: novoIndice });
      const antigosQueSaem = sobra.filter((m) => jaHist.has(m.id)).map((m) => `pkhRp:${m.id}`);
      if (antigosQueSaem.length) await chrome.storage.local.remove(antigosQueSaem);
      noHist = novos.filter((r) => !saem.has(r.id)).length;
      indice = novoIndice;
      opcoesDosFiltros();
      pintar();
    }
    toast(`${entraram} partida${entraram === 1 ? '' : 's'} para o simulador${escolha === 'hist' ? ` · ${noHist} no histórico` : ''}`);
  }

  $('menuGeral').addEventListener('click', async (e) => {
    const q = await abrirMenu(e.currentTarget, [
      { id: 'exportar', txt: '⬇ Exportar tudo', dica: '.json' },
      { id: 'importar', txt: '⬆ Importar', dica: '.json, de qualquer conta' },
      { id: 'apagarTudo', txt: '🗑 Apagar todos os replays', ruim: true },
      { id: 'apagarSim', txt: '🧹 Apagar dados do simulador', ruim: true },
    ]);
    if (q === 'exportar') {
      if (!indice.length) return toast('Nada para exportar');
      // em blocos: com milhares de replays, um texto único estoura a memória
      try {
        const partes = ['['];
        let n = 0;
        for (let i = 0; i < indice.length; i += 150) {
          toast(`Exportando… ${fmtNum(Math.min(indice.length, i + 150))} de ${fmtNum(indice.length)}`);
          const ids = indice.slice(i, i + 150).map((m) => `pkhRp:${m.id}`);
          const regs = await chrome.storage.local.get(ids);
          for (const k of ids) {
            if (!regs[k]) continue;
            partes.push(n++ ? ',' : '', JSON.stringify(regs[k]));
          }
          await new Promise((r) => setTimeout(r, 0));
        }
        partes.push(']');
        baixar(`oakslab_replays_${new Date().toISOString().slice(0, 10)}.json`, partes, 'application/json');
        toast(`${fmtNum(n)} replays prontos: escolha onde salvar`);
      } catch (err) {
        console.warn('[Oak’s Lab] exportar', err);
        toast('Não deu para exportar. Tente de novo com menos replays filtrados.');
      }
    } else if (q === 'importar') {
      const ent = document.createElement('input');
      ent.type = 'file';
      ent.accept = '.json,application/json';
      ent.addEventListener('change', async () => {
        let lista;
        try {
          const dados = JSON.parse(await ent.files[0].text());
          lista = (Array.isArray(dados) ? dados : [dados]).filter((r) => typeof r?.id === 'string' && Array.isArray(r.replay?.atores));
        } catch { return toast('Arquivo inválido'); }
        if (!lista.length) return toast('Nenhum replay nesse arquivo');
        importar(lista);
      });
      ent.click();
    } else if (q === 'apagarTudo') {
      if (!indice.length) return;
      if (!confirm(`Apagar os ${indice.length} replays salvos? Não dá para desfazer.\n\nO simulador continua com o que já aprendeu (os resumos das partidas ficam).`)) return;
      await chrome.storage.local.remove([...indice.map((m) => `pkhRp:${m.id}`), 'pkhIndice']);
      indice = [];
      pintar();
    } else if (q === 'apagarSim') {
      const n = (await PkhResumos.ids()).length;
      if (!n) return toast('O simulador ainda não tem dados');
      if (!confirm(`Apagar os resumos de ${n} partidas que o simulador usa? Ele volta a aprender só com as próximas. Os replays desta lista continuam.`)) return;
      await PkhResumos.apagarTudo();
      toast('Dados do simulador apagados');
    }
  });

  $('dlgFechar').addEventListener('click', () => $('dlg').close());
  $('dlgCopiar').addEventListener('click', async () => {
    const reg = await registro($('dlg').dataset.id);
    if (!reg) return;
    await navigator.clipboard.writeText(pkhTextoParaIA(reg, nomeCat(reg.categoria)));
    toast('Copiado — cole no ChatGPT, Claude ou Gemini');
  });

  for (const id of ['fCategoria', 'pkLado', 'pkFechado']) $(id).addEventListener('input', pintar);
  chrome.storage.onChanged.addListener((mud, area) => { if (area === 'local' && mud.pkhIndice) carregar(); });


  // dentro do jogo (iframe): Esc fecha a janela de replays
  if (window.top !== window) {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open], .menu') && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) window.parent.postMessage({ pkh: 'replays', tipo: 'fechar' }, '*');
    }, true);
  }
  // vindo do perfil: replays.html?oponente=Nick já filtra
  const params = new URLSearchParams(location.search);
  if (params.get('embutido')) $('linkPerfil').href = 'perfil.html?embutido=1';
  carregar().then(() => {
    if (params.get('oponente')) escolherJogador(params.get('oponente'));
    // vindo das formações do perfil: ?pk=A,B,C&fechado=1&lado=meu
    const pks = (params.get('pk') ?? '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, MAX_PK);
    if (pks.length) {
      pkSelecionados.push(...pks);
      if (params.get('fechado')) $('pkFechado').checked = true;
      if (params.get('lado')) $('pkLado').value = params.get('lado');
      pintarChips();
      pintar();
    }
  });
})();
