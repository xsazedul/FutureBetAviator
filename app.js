/**
 * Aviator — Main Game Controller & State Machine
 */
(function () {
  const STORAGE_KEY = 'aviator_game_state_v2';
  const WAIT_DURATION_MS = 5000;
  const CRASH_DURATION_MS = 2600;
  const GROWTH_RATE = 0.095; // exp(0.095 * t) -> ~4.08x around 14.8s

  const audio = new window.AviatorAudio();
  const Fair = window.AviatorFair;

  // ================= DOM REFS =================
  const el = {
    balanceDisplay: document.getElementById('balanceDisplay'),
    soundToggleBtn: document.getElementById('soundToggleBtn'),
    soundOnIcon: document.getElementById('soundOnIcon'),
    soundOffIcon: document.getElementById('soundOffIcon'),
    menuToggleBtn: document.getElementById('menuToggleBtn'),
    gameMenu: document.getElementById('gameMenu'),
    menuSoundToggle: document.getElementById('menuSoundToggle'),
    menuEngineToggle: document.getElementById('menuEngineToggle'),
    menuAnimToggle: document.getElementById('menuAnimToggle'),
    resetBalanceBtn: document.getElementById('resetBalanceBtn'),
    openFairModalBtn: document.getElementById('openFairModalBtn'),
    openRulesModalBtn: document.getElementById('openRulesModalBtn'),

    historyStrip: document.getElementById('historyStrip'),
    historyExpandBtn: document.getElementById('historyExpandBtn'),
    historyPopover: document.getElementById('historyPopover'),
    historyPopoverGrid: document.getElementById('historyPopoverGrid'),
    closeHistoryBtn: document.getElementById('closeHistoryBtn'),

    tabBtns: Array.from(document.querySelectorAll('.tab-btn')),
    allBetsSubbar: document.getElementById('allBetsSubbar'),
    topWinsSubbar: document.getElementById('topWinsSubbar'),
    topWinFilterChips: Array.from(document.querySelectorAll('.filter-chip')),
    totalBetsCount: document.getElementById('totalBetsCount'),
    prevRoundToggleBtn: document.getElementById('prevRoundToggleBtn'),
    prevRoundBtnLabel: document.getElementById('prevRoundBtnLabel'),
    prevRoundBanner: document.getElementById('prevRoundBanner'),
    prevRoundResultBadge: document.getElementById('prevRoundResultBadge'),
    betsTableHead: document.getElementById('betsTableHead'),
    betsList: document.getElementById('betsList'),
    versionClock: document.getElementById('versionClock'),

    canvas: document.getElementById('aviatorCanvas'),
    toastStack: document.getElementById('toastStack'),
    roundNumberBadge: document.getElementById('roundNumberBadge'),
    bottomBetsRatio: document.getElementById('bottomBetsRatio'),
    bottomTotalWin: document.getElementById('bottomTotalWin'),

    // Modals
    autoplayModal: document.getElementById('autoplayModal'),
    autoplayPanelBadge: document.getElementById('autoplayPanelBadge'),
    autoplayRoundsGrid: document.getElementById('autoplayRoundsGrid'),
    stopDecreaseCheck: document.getElementById('stopDecreaseCheck'),
    stopDecreaseVal: document.getElementById('stopDecreaseVal'),
    stopIncreaseCheck: document.getElementById('stopIncreaseCheck'),
    stopIncreaseVal: document.getElementById('stopIncreaseVal'),
    stopSingleWinCheck: document.getElementById('stopSingleWinCheck'),
    stopSingleWinVal: document.getElementById('stopSingleWinVal'),
    startAutoplayBtn: document.getElementById('startAutoplayBtn'),
    resetAutoplayModal: document.getElementById('resetAutoplayModal'),
    closeAutoplayModal: document.getElementById('closeAutoplayModal'),

    fairModal: document.getElementById('fairModal'),
    footerFairBtn: document.getElementById('footerFairBtn'),
    stageFairBtn: document.getElementById('stageFairBtn'),
    closeFairModal: document.getElementById('closeFairModal'),
    closeFairModalBtn: document.getElementById('closeFairModalBtn'),
    clientSeedInput: document.getElementById('clientSeedInput'),
    randomizeSeedBtn: document.getElementById('randomizeSeedBtn'),
    nextServerHashBox: document.getElementById('nextServerHashBox'),
    lastFairResult: document.getElementById('lastFairResult'),
    lastFairServerSeed: document.getElementById('lastFairServerSeed'),
    lastFairCombined: document.getElementById('lastFairCombined'),
    lastFairHash: document.getElementById('lastFairHash'),
    copyFairHashBtn: document.getElementById('copyFairHashBtn'),

    rulesModal: document.getElementById('rulesModal'),
    closeRulesModal: document.getElementById('closeRulesModal'),

    // Site Header Controls
    siteAccountBtn: document.getElementById('siteAccountBtn'),
    siteHeaderBalance: document.getElementById('siteHeaderBalance'),
    siteDepositBtn: document.getElementById('siteDepositBtn'),
    siteGiftBtn: document.getElementById('siteGiftBtn'),
    giftBadgeCount: document.getElementById('giftBadgeCount'),
    siteMailBtn: document.getElementById('siteMailBtn'),
    siteProfileBtn: document.getElementById('siteProfileBtn'),
    siteExitBtn: document.getElementById('siteExitBtn'),
    sitePhoneBtn: document.getElementById('sitePhoneBtn'),
    menuAvatarText: document.getElementById('menuAvatarText'),
    menuUserName: document.getElementById('menuUserName'),
    siteSettingsBtn: document.getElementById('siteSettingsBtn'),
    siteHeaderClock: document.getElementById('siteHeaderClock'),
    siteLangBtn: document.getElementById('siteLangBtn')
  };

  const renderer = new window.AviatorRenderer(el.canvas);

  // ================= STATE =================
  const state = {
    users: [
      {
        id: 'default-user',
        name: 'Player',
        avatarColor: '#e50914',
        balance: 250.0,
        myBets: []
      }
    ],
    activeUserId: 'default-user',
    giftClaimed: false,

    balance: 250.0,
    roundNumber: 1042,
    phase: 'WAITING', // 'WAITING' | 'FLYING' | 'CRASHED'
    launching: false,
    phaseStartMs: performance.now(),
    currentMultiplier: 1.0,
    targetCrashMultiplier: 2.0,
    elapsedFlightSec: 0,
    crashElapsedSec: 0,

    history: Fair.generateInitialHistory(),
    myBets: [],
    topWins: Fair.generateSeedTopWins(),
    currentRoundBets: [],
    previousRoundSnapshot: {
      multiplier: 1.01,
      bets: []
    },

    activeTab: 'all', // 'all' | 'my' | 'top'
    topWinsFilter: 'huge', // 'huge' | 'biggest' | 'multipliers'
    viewingPrevRound: false,

    // Provably Fair
    clientSeed: Fair.randomSeedText(16),
    nextServerSeed: Fair.randomHex(24),
    nextServerHash: '',
    lastFairRecord: null,

    // Dual Bet Panels
    panels: [
      createPanelState(0),
      createPanelState(1)
    ],

    editingAutoplayPanel: 0,
    selectedAutoplayRounds: 10
  };

  function createPanelState(index) {
    return {
      index,
      stake: 1.0,
      status: 'idle', // 'idle' | 'queued' | 'active'
      betRecordId: null,
      autoCashoutEnabled: false,
      autoCashoutMult: 2.0,
      autoplay: {
        active: false,
        remaining: 0,
        startBalance: 0,
        stopOnDecrease: false,
        decreaseLimit: 50,
        stopOnIncrease: false,
        increaseLimit: 100,
        stopOnSingleWin: false,
        singleWinLimit: 200
      }
    };
  }

  // ================= PERSISTENCE & USER PROFILES =================
  function getActiveUser() {
    return state.users.find((u) => u.id === state.activeUserId) || state.users[0];
  }

  function syncActiveUserSnapshot() {
    const u = getActiveUser();
    if (!u) return;
    u.balance = state.balance;
    u.myBets = state.myBets.slice(0, 60);
  }

  function updateUserHeaderUI() {
    const u = getActiveUser();
    if (!u) return;
    const initial = (u.name.trim()[0] || 'P').toUpperCase();
    if (el.menuAvatarText) {
      el.menuAvatarText.textContent = initial;
      el.menuAvatarText.style.background = u.avatarColor;
    }
    if (el.menuUserName) {
      el.menuUserName.textContent = u.name;
    }
  }

  function loadSavedState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);

      if (Array.isArray(parsed.users) && parsed.users.length > 0) {
        state.users = parsed.users;
        state.activeUserId = parsed.activeUserId || parsed.users[0].id;
        const active = getActiveUser();
        state.balance = typeof active.balance === 'number' ? Math.round(active.balance * 100) / 100 : 250.0;
        state.myBets = Array.isArray(active.myBets) ? active.myBets.slice(0, 60) : [];
      } else {
        if (typeof parsed.balance === 'number' && parsed.balance >= 0) {
          state.balance = Math.round(parsed.balance * 100) / 100;
          state.users[0].balance = state.balance;
        }
        if (Array.isArray(parsed.myBets)) {
          state.myBets = parsed.myBets.slice(0, 60);
          state.users[0].myBets = state.myBets;
        }
      }

      if (typeof parsed.clientSeed === 'string' && parsed.clientSeed.length >= 4) {
        state.clientSeed = parsed.clientSeed;
      }
    } catch (_) {
      // Ignore corrupted localStorage
    }
  }

  function saveState() {
    try {
      syncActiveUserSnapshot();
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          users: state.users,
          activeUserId: state.activeUserId,
          balance: state.balance,
          myBets: state.myBets.slice(0, 60),
          clientSeed: state.clientSeed
        })
      );
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  // ================= FORMATTING =================
  function formatMoney(num) {
    return Number(num).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function getMultClass(mult) {
    if (mult >= 50) return 'mult-green';
    if (mult >= 10) return 'mult-pink';
    if (mult >= 2) return 'mult-purple';
    return 'mult-blue';
  }

  function formatTimeNow() {
    const d = new Date();
    return d.toTimeString().slice(0, 5);
  }

  // ================= UI UPDATES =================
  function updateBalanceUI() {
    const formatted = formatMoney(state.balance);
    if (el.balanceDisplay) {
      el.balanceDisplay.textContent = formatted;
    }
    if (el.siteHeaderBalance) {
      el.siteHeaderBalance.textContent = formatted;
    }
  }

  function updateClock() {
    const t = formatTimeNow();
    el.versionClock.textContent = `Version 1.0.1  ${t}`;
    if (el.siteHeaderClock) {
      el.siteHeaderClock.innerHTML = `${t} <span class="nav-caret">&#9662;</span>`;
    }
  }

  function renderHistory(animateNewest = false) {
    el.historyStrip.innerHTML = '';
    const visible = state.history.slice(0, 28);
    visible.forEach((m, idx) => {
      const span = document.createElement('button');
      span.className = `hist-item ${getMultClass(m)}${animateNewest && idx === 0 ? ' is-new' : ''}`;
      span.textContent = m.toFixed(2);
      span.title = `Round crashed at ${m.toFixed(2)}x — Click to view & copy SHA-256 Digest`;
      span.addEventListener('click', openFairModal);
      el.historyStrip.appendChild(span);
    });

    el.historyPopoverGrid.innerHTML = '';
    state.history.slice(0, 60).forEach((m) => {
      const pill = document.createElement('span');
      pill.className = `hist-item ${getMultClass(m)}`;
      pill.textContent = `${m.toFixed(2)}x`;
      el.historyPopoverGrid.appendChild(pill);
    });
  }

  function showToast(message, winText = '', isError = false) {
    const div = document.createElement('div');
    div.className = `cashout-toast${isError ? ' is-error' : ''}`;
    if (winText) {
      div.innerHTML = `<span>${message}</span><span class="cashout-toast-win">${winText}</span>`;
    } else {
      div.textContent = message;
    }
    el.toastStack.appendChild(div);
    setTimeout(() => {
      div.style.transition = 'opacity 0.25s, transform 0.25s';
      div.style.opacity = '0';
      div.style.transform = 'translateY(-6px)';
      setTimeout(() => div.remove(), 260);
    }, 2600);
  }

  function updatePanelUI(idx) {
    const p = state.panels[idx];
    const card = document.getElementById(`betCard${idx}`);
    const input = document.getElementById(`betInput${idx}`);
    const btn = document.getElementById(`actionBtn${idx}`);
    const autoBtn = document.getElementById(`autoplayOpenBtn${idx}`);
    const autoLabel = document.getElementById(`autoplayLabel${idx}`);

    const isLocked = p.status !== 'idle';
    if (input.disabled !== isLocked) {
      input.disabled = isLocked;
      card.querySelectorAll('.step-btn, .quick-chip').forEach((b) => {
        b.disabled = isLocked;
      });
    }

    let targetMode = 'bet';
    if (p.status === 'idle') {
      targetMode = state.phase === 'FLYING' ? 'bet-next' : 'bet';
    } else if (p.status === 'queued') {
      targetMode = 'queued';
    } else if (p.status === 'active') {
      targetMode = state.phase === 'WAITING' ? 'cancel-wait' : 'cashout';
    }

    if (btn.dataset.uiMode !== targetMode) {
      btn.dataset.uiMode = targetMode;
      card.classList.remove('has-active-bet', 'has-queued-bet');
      btn.classList.remove('state-bet', 'state-cancel', 'state-cashout');

      if (targetMode === 'bet' || targetMode === 'bet-next') {
        btn.classList.add('state-bet');
        const hint = targetMode === 'bet-next' ? '<span class="btn-hint">Next round</span>' : '';
        btn.innerHTML = `
          <span class="btn-title">BET</span>
          <span class="btn-sub">${formatMoney(p.stake)} USD</span>
          ${hint}
        `;
      } else if (targetMode === 'queued') {
        card.classList.add('has-queued-bet');
        btn.classList.add('state-cancel');
        btn.innerHTML = `
          <span class="btn-title">CANCEL</span>
          <span class="btn-hint">Waiting for next round</span>
        `;
      } else if (targetMode === 'cancel-wait') {
        card.classList.add('has-queued-bet');
        btn.classList.add('state-cancel');
        btn.innerHTML = `
          <span class="btn-title">CANCEL</span>
          <span class="btn-sub">${formatMoney(p.stake)} USD</span>
        `;
      } else if (targetMode === 'cashout') {
        card.classList.add('has-active-bet');
        btn.classList.add('state-cashout');
        const liveWin = p.stake * state.currentMultiplier;
        btn.innerHTML = `
          <span class="btn-title">CASH OUT</span>
          <span class="btn-sub">${formatMoney(liveWin)} USD</span>
        `;
      }
    } else {
      // Update only the text node in place so mouse/touch presses are never dropped
      const subEl = btn.querySelector('.btn-sub');
      if (subEl) {
        const nextText =
          targetMode === 'cashout'
            ? `${formatMoney(p.stake * state.currentMultiplier)} USD`
            : `${formatMoney(p.stake)} USD`;
        if (subEl.textContent !== nextText) {
          subEl.textContent = nextText;
        }
      }
    }

    const wantAutoActive = Boolean(p.autoplay.active);
    if (autoBtn.classList.contains('active') !== wantAutoActive) {
      autoBtn.classList.toggle('active', wantAutoActive);
    }
    const nextAutoText = wantAutoActive ? `Stop (${p.autoplay.remaining})` : 'Autoplay';
    if (autoLabel.textContent !== nextAutoText) {
      autoLabel.textContent = nextAutoText;
    }
  }

  function updateAllPanelsUI() {
    updatePanelUI(0);
    updatePanelUI(1);
  }

  function updateRoundSummaryStats() {
    const list = state.viewingPrevRound
      ? state.previousRoundSnapshot.bets
      : state.currentRoundBets;

    const total = list.length;
    let cashedCount = 0;
    let totalWin = 0;

    for (const b of list) {
      if (b.cashedOutAt !== null) {
        cashedCount++;
        totalWin += b.winAmount;
      }
    }

    el.totalBetsCount.textContent = String(total);
    el.bottomBetsRatio.textContent = `${cashedCount}/${total}`;
    el.bottomTotalWin.textContent = formatMoney(totalWin);
  }

  function renderSidebar() {
    const tab = state.activeTab;

    el.allBetsSubbar.classList.toggle('hidden', tab !== 'all');
    el.topWinsSubbar.classList.toggle('hidden', tab !== 'top');
    el.prevRoundBanner.classList.toggle('hidden', !(tab === 'all' && state.viewingPrevRound));
    el.betsTableHead.classList.toggle('hidden', tab === 'top');

    if (tab === 'all') {
      renderAllBetsList();
    } else if (tab === 'my') {
      renderMyBetsList();
    } else {
      renderTopWinsList();
    }
  }

  function createBetRowElement(bet) {
    const row = document.createElement('div');
    const cashed = bet.cashedOutAt !== null;
    row.className = `bet-row${bet.isUser ? ' is-user' : ''}${cashed ? ' cashed-out' : ''}`;
    row.dataset.betId = bet.id;

    const badgeHtml = cashed
      ? `<span class="cashout-badge">${bet.cashedOutAt.toFixed(2)}x</span>`
      : '';
    const winHtml = cashed ? formatMoney(bet.winAmount) : '';

    row.innerHTML = `
      <div class="bet-row-player">
        <div class="player-avatar" style="background:${bet.avatarColor}"></div>
        <span class="player-name"></span>
      </div>
      <div class="bet-row-mid">
        <span class="bet-stake">${formatMoney(bet.stake)}</span>
        ${badgeHtml}
      </div>
      <div class="bet-win">${winHtml}</div>
    `;
    row.querySelector('.player-avatar').textContent = bet.initials;
    row.querySelector('.player-name').textContent = bet.name;
    return row;
  }

  function renderAllBetsList() {
    const source = state.viewingPrevRound
      ? state.previousRoundSnapshot.bets
      : state.currentRoundBets;

    if (state.viewingPrevRound) {
      const m = state.previousRoundSnapshot.multiplier;
      el.prevRoundResultBadge.textContent = `${m.toFixed(2)}x`;
      el.prevRoundResultBadge.className = `mult-pill ${getMultClass(m)}`;
    }

    const sorted = [...source].sort((a, b) => {
      if (a.isUser !== b.isUser) return a.isUser ? -1 : 1;
      return b.stake - a.stake;
    });

    el.betsList.innerHTML = '';
    if (sorted.length === 0) {
      el.betsList.innerHTML = '<div class="empty-list-state">Waiting for bets in this round...</div>';
    } else {
      const frag = document.createDocumentFragment();
      sorted.forEach((b) => frag.appendChild(createBetRowElement(b)));
      el.betsList.appendChild(frag);
    }

    updateRoundSummaryStats();
  }

  function updateSingleBetRowInPlace(bet) {
    if (state.activeTab !== 'all' || state.viewingPrevRound) {
      updateRoundSummaryStats();
      return;
    }
    const row = el.betsList.querySelector(`[data-bet-id="${bet.id}"]`);
    if (!row) {
      renderAllBetsList();
      return;
    }
    row.classList.add('cashed-out');
    row.querySelector('.bet-row-mid').innerHTML = `
      <span class="bet-stake">${formatMoney(bet.stake)}</span>
      <span class="cashout-badge">${bet.cashedOutAt.toFixed(2)}x</span>
    `;
    row.querySelector('.bet-win').textContent = formatMoney(bet.winAmount);
    updateRoundSummaryStats();
  }

  function renderMyBetsList() {
    el.betsList.innerHTML = '';
    if (state.myBets.length === 0) {
      el.betsList.innerHTML =
        '<div class="empty-list-state">No personal bets yet.<br/>Place a bet using the green BET button!</div>';
      return;
    }

    const frag = document.createDocumentFragment();
    const u = getActiveUser();
    const uInitial = (u.name.trim()[0] || 'Y').toUpperCase();
    state.myBets.forEach((b) => {
      const row = document.createElement('div');
      const cashed = b.cashedOutAt !== null;
      row.className = `bet-row is-user${cashed ? ' cashed-out' : ''}`;
      row.innerHTML = `
        <div class="bet-row-player">
          <div class="player-avatar" style="background:${u.avatarColor}"></div>
          <span class="player-name">${b.time}</span>
        </div>
        <div class="bet-row-mid">
          <span class="bet-stake">${formatMoney(b.stake)}</span>
          ${cashed ? `<span class="cashout-badge">${b.cashedOutAt.toFixed(2)}x</span>` : ''}
        </div>
        <div class="bet-win">${cashed ? formatMoney(b.winAmount) : '0.00'}</div>
      `;
      row.querySelector('.player-avatar').textContent = uInitial;
      frag.appendChild(row);
    });
    el.betsList.appendChild(frag);
  }

  function renderTopWinsList() {
    el.betsList.innerHTML = '';
    const items = [...state.topWins];
    if (state.topWinsFilter === 'huge') {
      items.sort((a, b) => b.win - a.win);
    } else if (state.topWinsFilter === 'biggest') {
      items.sort((a, b) => b.stake - a.stake);
    } else {
      items.sort((a, b) => b.mult - a.mult);
    }

    const frag = document.createDocumentFragment();
    items.slice(0, 20).forEach((item) => {
      const card = document.createElement('div');
      card.className = 'top-win-card';
      card.innerHTML = `
        <div class="top-win-top">
          <div class="bet-row-player">
            <div class="player-avatar" style="background:${item.avatarColor}"></div>
            <span class="player-name"></span>
          </div>
          <span class="mult-pill ${getMultClass(item.roundMult)}">Round: ${item.roundMult.toFixed(2)}x</span>
        </div>
        <div class="top-win-stats">
          <span>Bet: <strong>${formatMoney(item.stake)}</strong></span>
          <span>Cashed: <span class="cashout-badge">${item.mult.toFixed(2)}x</span></span>
          <span>Win: <strong>${formatMoney(item.win)}</strong></span>
        </div>
      `;
      card.querySelector('.player-avatar').textContent = (item.name[0] || 'U').toUpperCase();
      card.querySelector('.player-name').textContent = item.name;
      frag.appendChild(card);
    });
    el.betsList.appendChild(frag);
  }

  // ================= ROUND LIFECYCLE =================
  async function prepareNextRoundOutcome() {
    state.nextServerSeed = Fair.randomHex(24);
    state.nextServerHash = await Fair.sha256Hex(state.nextServerSeed);
    el.nextServerHashBox.textContent = state.nextServerHash;
  }

  async function enterWaitingPhase() {
    state.phase = 'WAITING';
    state.phaseStartMs = performance.now();
    state.currentMultiplier = 1.0;
    state.elapsedFlightSec = 0;
    state.crashElapsedSec = 0;
    state.roundNumber += 1;
    el.roundNumberBadge.textContent = `Round #${state.roundNumber}`;

    // Generate bot bets for this round
    const botCount = 16 + Math.floor(Math.random() * 14);
    state.currentRoundBets = Fair.generateBotBets(botCount);

    // Promote any queued bets from previous flight into active bets for this round
    state.panels.forEach((p) => {
      if (p.status === 'queued') {
        p.status = 'active';
        addUserBetToCurrentRound(p);
      } else if (p.autoplay.active) {
        tryAutoplayPlaceBet(p);
      }
    });

    // Compute Provably Fair outcome for this round using current committed Server Seed
    const botSeeds = state.currentRoundBets.slice(0, 2).map((b) => b.name).join('-');
    const combinedClient = `${state.clientSeed}:${botSeeds}:${state.roundNumber}`;
    const currentServerSeed = state.nextServerSeed;
    const outcome = await Fair.computeRoundOutcome(currentServerSeed, combinedClient);

    state.targetCrashMultiplier = outcome.multiplier;
    state._pendingFairRecord = {
      round: state.roundNumber,
      serverSeed: currentServerSeed,
      combined: outcome.combined,
      hash: outcome.hash,
      multiplier: outcome.multiplier
    };

    // Prepare commitment for the *following* round
    prepareNextRoundOutcome();

    if (state.activeTab === 'all' && !state.viewingPrevRound) {
      renderAllBetsList();
    } else {
      updateRoundSummaryStats();
    }
    updateAllPanelsUI();
  }

  async function enterFlyingPhase() {
    if (state.launching) return;
    state.launching = true;

    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 450);
      const res = await fetch('/api/round/next', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roundId: state.roundNumber }),
        signal: ctrl.signal
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        if (typeof data.crashX === 'number' && data.crashX >= 1.0) {
          state.targetCrashMultiplier = Math.round(data.crashX * 100) / 100;
          if (state._pendingFairRecord) {
            state._pendingFairRecord.multiplier = state.targetCrashMultiplier;
          }
        }
      }
    } catch (_) {
      // Fallback to Provably Fair multiplier if server endpoint unavailable
    } finally {
      state.launching = false;
    }

    state.phase = 'FLYING';
    state.phaseStartMs = performance.now();
    state.currentMultiplier = 1.0;
    state.elapsedFlightSec = 0;
    audio.playTakeoff();

    // Handle instant 1.00x crash edge
    if (state.targetCrashMultiplier <= 1.0) {
      enterCrashedPhase();
      return;
    }

    updateAllPanelsUI();
  }

  function enterCrashedPhase() {
    state.phase = 'CRASHED';
    state.phaseStartMs = performance.now();
    state.currentMultiplier = state.targetCrashMultiplier;
    state.crashElapsedSec = 0;

    audio.playFlyAway();

    // Resolve any uncashed active user bets as lost
    state.panels.forEach((p) => {
      if (p.status === 'active') {
        finalizeUserMyBet(p, null, 0);
        p.status = 'idle';
        p.betRecordId = null;
        evaluateAutoplayAfterRound(p, 0);
      }
    });

    // Record history
    state.history.unshift(state.targetCrashMultiplier);
    if (state.history.length > 80) state.history.pop();
    renderHistory(true);

    // Save snapshot for Previous Round view
    state.previousRoundSnapshot = {
      multiplier: state.targetCrashMultiplier,
      bets: state.currentRoundBets.map((b) => ({ ...b }))
    };

    // Reveal Provably Fair record
    if (state._pendingFairRecord) {
      state.lastFairRecord = state._pendingFairRecord;
      updateFairModalDetails();
    }

    // Report actual crash outcome to backend (no internal config or predictions returned)
    fetch('/api/round', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId: state.roundNumber,
        actualX: state.targetCrashMultiplier
      })
    }).catch(() => {});

    if (state.activeTab === 'my') renderMyBetsList();
    updateAllPanelsUI();
  }

  // ================= BETTING ACTIONS =================
  function addUserBetToCurrentRound(panel) {
    const u = getActiveUser();
    const betId = `user-${state.roundNumber}-p${panel.index}-${Date.now()}`;
    panel.betRecordId = betId;
    const betObj = {
      id: betId,
      isUser: true,
      name: u.name,
      initials: (u.name.trim()[0] || 'Y').toUpperCase(),
      avatarColor: u.avatarColor,
      stake: panel.stake,
      targetCashout: null,
      cashedOutAt: null,
      winAmount: 0
    };
    state.currentRoundBets.unshift(betObj);
  }

  function placeBet(panelIndex) {
    const p = state.panels[panelIndex];
    if (p.status !== 'idle') return;

    if (p.stake <= 0 || isNaN(p.stake)) {
      showToast('Enter a valid bet amount', '', true);
      return;
    }
    if (p.stake > state.balance) {
      showToast('Insufficient balance — reset in menu!', '', true);
      if (p.autoplay.active) stopAutoplay(p);
      return;
    }

    audio.playClick();
    state.balance = Math.round((state.balance - p.stake) * 100) / 100;
    updateBalanceUI();
    saveState();

    if (state.phase === 'WAITING') {
      p.status = 'active';
      addUserBetToCurrentRound(p);
      if (state.activeTab === 'all' && !state.viewingPrevRound) {
        renderAllBetsList();
      } else {
        updateRoundSummaryStats();
      }
    } else {
      // Queued during FLYING or CRASHED
      p.status = 'queued';
    }
    updatePanelUI(panelIndex);
  }

  function cancelBet(panelIndex) {
    const p = state.panels[panelIndex];
    if (p.status === 'idle') return;
    if (p.status === 'active' && state.phase !== 'WAITING') return;

    audio.playClick();
    state.balance = Math.round((state.balance + p.stake) * 100) / 100;
    updateBalanceUI();
    saveState();

    if (p.betRecordId) {
      state.currentRoundBets = state.currentRoundBets.filter((b) => b.id !== p.betRecordId);
      p.betRecordId = null;
    }
    p.status = 'idle';

    if (state.activeTab === 'all' && !state.viewingPrevRound) {
      renderAllBetsList();
    } else {
      updateRoundSummaryStats();
    }
    updatePanelUI(panelIndex);
  }

  function cashOut(panelIndex, exactMultiplier = null) {
    const p = state.panels[panelIndex];
    if (p.status !== 'active' || state.phase !== 'FLYING') return;

    const cashMult = exactMultiplier !== null
      ? Math.min(exactMultiplier, state.targetCrashMultiplier)
      : state.currentMultiplier;

    const roundedMult = Math.floor(cashMult * 100) / 100;
    const winAmount = Math.round(p.stake * roundedMult * 100) / 100;

    state.balance = Math.round((state.balance + winAmount) * 100) / 100;
    updateBalanceUI();
    audio.playCashout();

    // Update currentRoundBets row
    const betEntry = state.currentRoundBets.find((b) => b.id === p.betRecordId);
    if (betEntry) {
      betEntry.cashedOutAt = roundedMult;
      betEntry.winAmount = winAmount;
      updateSingleBetRowInPlace(betEntry);
    }

    finalizeUserMyBet(p, roundedMult, winAmount);

    // Check if worthy of Top Wins board
    if (winAmount >= 250 || roundedMult >= 8) {
      const u = getActiveUser();
      state.topWins.push({
        name: u.name,
        avatarColor: u.avatarColor,
        stake: p.stake,
        mult: roundedMult,
        win: winAmount,
        roundMult: state.targetCrashMultiplier,
        time: formatTimeNow()
      });
    }

    showToast(`You cashed out at ${roundedMult.toFixed(2)}x!`, `+${formatMoney(winAmount)} USD`);

    p.status = 'idle';
    p.betRecordId = null;
    evaluateAutoplayAfterRound(p, winAmount);
    updatePanelUI(panelIndex);
    saveState();

    if (state.activeTab === 'my') renderMyBetsList();
    if (state.activeTab === 'top') renderTopWinsList();
  }

  function finalizeUserMyBet(panel, cashedMult, winAmount) {
    state.myBets.unshift({
      time: formatTimeNow(),
      stake: panel.stake,
      cashedOutAt: cashedMult,
      winAmount
    });
    if (state.myBets.length > 60) state.myBets.pop();
    saveState();
  }

  function handleActionButtonClick(panelIndex) {
    const p = state.panels[panelIndex];
    if (p.status === 'idle') {
      placeBet(panelIndex);
    } else if (p.status === 'queued') {
      cancelBet(panelIndex);
    } else if (p.status === 'active') {
      if (state.phase === 'WAITING') {
        cancelBet(panelIndex);
      } else if (state.phase === 'FLYING') {
        cashOut(panelIndex);
      }
    }
  }

  // ================= AUTOPLAY LOGIC =================
  function tryAutoplayPlaceBet(panel) {
    if (!panel.autoplay.active || panel.autoplay.remaining <= 0) {
      stopAutoplay(panel);
      return;
    }
    if (panel.stake > state.balance) {
      stopAutoplay(panel);
      showToast(`Panel ${panel.index + 1} Autoplay stopped: low balance`, '', true);
      return;
    }
    panel.autoplay.remaining -= 1;
    placeBet(panel.index);
  }

  function evaluateAutoplayAfterRound(panel, singleWin) {
    const ap = panel.autoplay;
    if (!ap.active) return;

    if (ap.stopOnSingleWin && singleWin >= ap.singleWinLimit) {
      stopAutoplay(panel);
      showToast(`Panel ${panel.index + 1} Autoplay stopped: single win target reached`);
      return;
    }

    const delta = state.balance - ap.startBalance;
    if (ap.stopOnDecrease && -delta >= ap.decreaseLimit) {
      stopAutoplay(panel);
      showToast(`Panel ${panel.index + 1} Autoplay stopped: loss limit reached`, '', true);
      return;
    }
    if (ap.stopOnIncrease && delta >= ap.increaseLimit) {
      stopAutoplay(panel);
      showToast(`Panel ${panel.index + 1} Autoplay stopped: profit target reached`);
      return;
    }

    if (ap.remaining <= 0) {
      stopAutoplay(panel);
    }
  }

  function stopAutoplay(panel) {
    panel.autoplay.active = false;
    panel.autoplay.remaining = 0;
    updatePanelUI(panel.index);
  }

  // ================= MAIN ANIMATION LOOP =================
  function tick(nowMs) {
    const nowSec = nowMs / 1000;

    if (state.phase === 'WAITING') {
      const elapsed = Math.max(0, nowMs - state.phaseStartMs);
      const waitProgress = Math.max(0, 1 - elapsed / WAIT_DURATION_MS);

      renderer.draw({
        phase: 'WAITING',
        multiplier: 1.0,
        elapsedFlight: 0,
        waitProgress,
        crashElapsed: 0,
        nowSec
      });

      if (elapsed >= WAIT_DURATION_MS && !state.launching) {
        enterFlyingPhase();
      }
    } else if (state.phase === 'FLYING') {
      const elapsedSec = Math.max(0, (nowMs - state.phaseStartMs) / 1000);
      state.elapsedFlightSec = elapsedSec;

      const rawMult = Math.exp(GROWTH_RATE * elapsedSec);
      const floored = Math.floor(rawMult * 100) / 100;

      if (rawMult >= state.targetCrashMultiplier) {
        // Trigger any auto-cashout that was <= crash point before crashing!
        state.panels.forEach((p, idx) => {
          if (
            p.status === 'active' &&
            p.autoCashoutEnabled &&
            p.autoCashoutMult <= state.targetCrashMultiplier
          ) {
            cashOut(idx, p.autoCashoutMult);
          }
        });
        enterCrashedPhase();
      } else {
        state.currentMultiplier = floored;
        audio.updateEnginePitch(state.currentMultiplier);

        // Process live bot cashouts
        for (const b of state.currentRoundBets) {
          if (!b.isUser && b.cashedOutAt === null && state.currentMultiplier >= b.targetCashout) {
            b.cashedOutAt = b.targetCashout;
            b.winAmount = Math.round(b.stake * b.targetCashout * 100) / 100;
            updateSingleBetRowInPlace(b);
          }
        }

        // Process user auto-cashout & live cashout button text
        state.panels.forEach((p, idx) => {
          if (p.status === 'active') {
            if (p.autoCashoutEnabled && state.currentMultiplier >= p.autoCashoutMult) {
              cashOut(idx, p.autoCashoutMult);
            } else {
              updatePanelUI(idx);
            }
          }
        });

        renderer.draw({
          phase: 'FLYING',
          multiplier: state.currentMultiplier,
          elapsedFlight: elapsedSec,
          waitProgress: 0,
          crashElapsed: 0,
          nowSec
        });
      }
    } else if (state.phase === 'CRASHED') {
      const elapsed = Math.max(0, nowMs - state.phaseStartMs);
      state.crashElapsedSec = elapsed / 1000;

      renderer.draw({
        phase: 'CRASHED',
        multiplier: state.currentMultiplier,
        elapsedFlight: state.elapsedFlightSec,
        waitProgress: 0,
        crashElapsed: state.crashElapsedSec,
        nowSec
      });

      if (elapsed >= CRASH_DURATION_MS) {
        enterWaitingPhase();
      }
    }

    requestAnimationFrame(tick);
  }

  // ================= FAIR MODAL DETAILS =================
  function updateFairModalDetails() {
    el.clientSeedInput.value = state.clientSeed;
    el.nextServerHashBox.textContent = state.nextServerHash || 'Computing...';
    if (!state.lastFairRecord) return;

    const r = state.lastFairRecord;
    el.lastFairResult.textContent = `Round #${r.round} -> ${r.multiplier.toFixed(2)}x`;
    el.lastFairServerSeed.textContent = r.serverSeed;
    el.lastFairCombined.textContent = r.combined;
    el.lastFairHash.textContent = r.hash;
  }

  function openFairModal() {
    updateFairModalDetails();
    el.fairModal.classList.remove('hidden');
    el.gameMenu.classList.add('hidden');
  }

  // ================= INPUT & EVENT BINDINGS =================
  function setPanelStake(panelIdx, value) {
    const p = state.panels[panelIdx];
    const clamped = Math.max(0.1, Math.min(10000, Math.round(value * 100) / 100));
    p.stake = clamped;
    const input = document.getElementById(`betInput${panelIdx}`);
    if (document.activeElement !== input) {
      input.value = clamped.toFixed(2);
    }
    updatePanelUI(panelIdx);
  }

  function bindEvents() {
    window.addEventListener('resize', () => renderer.resize());

    // Sound toggles
    const syncSoundUI = (enabled) => {
      audio.setSoundEnabled(enabled);
      el.menuSoundToggle.checked = enabled;
      el.soundOnIcon.classList.toggle('hidden', !enabled);
      el.soundOffIcon.classList.toggle('hidden', enabled);
    };

    el.soundToggleBtn.addEventListener('click', () => {
      syncSoundUI(!audio.soundEnabled);
    });

    el.menuSoundToggle.addEventListener('change', (e) => {
      syncSoundUI(e.target.checked);
    });

    el.menuEngineToggle.addEventListener('change', (e) => {
      audio.setEngineEnabled(e.target.checked);
    });

    el.menuAnimToggle.addEventListener('change', (e) => {
      renderer.setAnimationsEnabled(e.target.checked);
    });

    // Menu dropdown
    el.menuToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      el.gameMenu.classList.toggle('hidden');
      el.historyPopover.classList.add('hidden');
    });

    // History popover
    el.historyExpandBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      el.historyPopover.classList.toggle('hidden');
      el.gameMenu.classList.add('hidden');
    });
    el.closeHistoryBtn.addEventListener('click', () => {
      el.historyPopover.classList.add('hidden');
    });

    document.addEventListener('click', (e) => {
      if (!el.gameMenu.contains(e.target) && e.target !== el.menuToggleBtn) {
        el.gameMenu.classList.add('hidden');
      }
      if (!el.historyPopover.contains(e.target) && e.target !== el.historyExpandBtn) {
        el.historyPopover.classList.add('hidden');
      }
    });

    el.siteAccountBtn.addEventListener('click', () => {
      updateBalanceUI();
      audio.playClick();
      showToast('Main account (USD)', `${formatMoney(state.balance)} USD`);
    });

    el.siteDepositBtn.addEventListener('click', () => {
      state.balance = Math.round((state.balance + 250) * 100) / 100;
      updateBalanceUI();
      saveState();
      audio.playClick();
      showToast('Deposit added!', '+250.00 USD');
    });

    el.siteGiftBtn.addEventListener('click', () => {
      if (state.giftClaimed) {
        showToast('Daily bonus already claimed!');
        return;
      }
      state.giftClaimed = true;
      el.giftBadgeCount.classList.add('hidden');
      state.balance = Math.round((state.balance + 500) * 100) / 100;
      updateBalanceUI();
      saveState();
      audio.playCashout();
      showToast('Welcome Bonus claimed!', '+500.00 USD');
    });

    el.siteMailBtn.addEventListener('click', () => {
      showToast('Messages: Inbox is up to date');
    });
    el.siteProfileBtn.addEventListener('click', () => {
      showToast('Account: Player (Main account USD)');
    });
    el.siteExitBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      el.gameMenu.classList.toggle('hidden');
    });
    el.sitePhoneBtn.addEventListener('click', () => {
      showToast('Support: 24/7 Live Assistance');
    });

    el.siteSettingsBtn.addEventListener('click', openFairModal);
    el.siteLangBtn.addEventListener('click', () => {
      showToast('Language: English (EN)');
    });

    // Reset Balance
    el.resetBalanceBtn.addEventListener('click', () => {
      state.balance = 250.0;
      updateBalanceUI();
      saveState();
      el.gameMenu.classList.add('hidden');
      showToast('Balance reset!', '250.00 USD');
    });

    // Sidebar Tabs
    el.tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        el.tabBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.activeTab = btn.dataset.tab;
        renderSidebar();
      });
    });

    el.prevRoundToggleBtn.addEventListener('click', () => {
      state.viewingPrevRound = !state.viewingPrevRound;
      el.prevRoundToggleBtn.classList.toggle('active', state.viewingPrevRound);
      el.prevRoundBtnLabel.textContent = state.viewingPrevRound ? 'Current Round' : 'Previous Round';
      renderSidebar();
    });

    el.topWinFilterChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        el.topWinFilterChips.forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        state.topWinsFilter = chip.dataset.topfilter;
        renderTopWinsList();
      });
    });

    // Dual Bet Panel Bindings
    [0, 1].forEach((idx) => {
      const card = document.getElementById(`betCard${idx}`);
      const input = document.getElementById(`betInput${idx}`);
      const actionBtn = document.getElementById(`actionBtn${idx}`);
      const autoCheck = document.getElementById(`autoCashoutCheck${idx}`);
      const autoVal = document.getElementById(`autoCashoutVal${idx}`);
      const autoplayBtn = document.getElementById(`autoplayOpenBtn${idx}`);

      let lastPointerHandledAt = 0;
      actionBtn.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        lastPointerHandledAt = performance.now();
        handleActionButtonClick(idx);
      });
      actionBtn.addEventListener('click', () => {
        if (performance.now() - lastPointerHandledAt < 450) return;
        handleActionButtonClick(idx);
      });

      card.querySelectorAll('.step-btn').forEach((sb) => {
        sb.addEventListener('click', () => {
          const p = state.panels[idx];
          if (p.status !== 'idle') return;
          const dir = sb.dataset.action === 'inc' ? 1 : -1;
          const step = p.stake >= 100 ? 10 : p.stake >= 20 ? 5 : 1;
          setPanelStake(idx, p.stake + dir * step);
          audio.playClick();
        });
      });

      card.querySelectorAll('.quick-chip').forEach((qc) => {
        qc.addEventListener('click', () => {
          if (state.panels[idx].status !== 'idle') return;
          const val = parseFloat(qc.dataset.val);
          setPanelStake(idx, val);
          audio.playClick();
        });
      });

      input.addEventListener('input', () => {
        const cleaned = input.value.replace(/[^0-9.]/g, '');
        if (cleaned !== input.value) input.value = cleaned;
        const parsed = parseFloat(cleaned);
        if (!isNaN(parsed) && parsed > 0) {
          state.panels[idx].stake = Math.min(10000, Math.round(parsed * 100) / 100);
          updatePanelUI(idx);
        }
      });

      input.addEventListener('blur', () => {
        const parsed = parseFloat(input.value);
        setPanelStake(idx, isNaN(parsed) || parsed < 0.1 ? 1.0 : parsed);
      });

      autoCheck.addEventListener('change', () => {
        state.panels[idx].autoCashoutEnabled = autoCheck.checked;
        autoVal.disabled = !autoCheck.checked;
      });

      autoVal.addEventListener('blur', () => {
        const parsed = parseFloat(autoVal.value);
        const clamped = isNaN(parsed) ? 2.0 : Math.max(1.01, Math.min(1000, Math.round(parsed * 100) / 100));
        state.panels[idx].autoCashoutMult = clamped;
        autoVal.value = clamped.toFixed(2);
      });

      autoplayBtn.addEventListener('click', () => {
        const p = state.panels[idx];
        if (p.autoplay.active) {
          stopAutoplay(p);
          return;
        }
        state.editingAutoplayPanel = idx;
        el.autoplayPanelBadge.textContent = `Panel ${idx + 1}`;
        el.autoplayModal.classList.remove('hidden');
      });
    });

    // Autoplay Modal
    el.autoplayRoundsGrid.querySelectorAll('.round-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        el.autoplayRoundsGrid.querySelectorAll('.round-opt').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.selectedAutoplayRounds = parseInt(btn.dataset.rounds, 10);
      });
    });

    const closeAutoplay = () => el.autoplayModal.classList.add('hidden');
    el.closeAutoplayModal.addEventListener('click', closeAutoplay);
    el.resetAutoplayModal.addEventListener('click', () => {
      el.stopDecreaseCheck.checked = false;
      el.stopIncreaseCheck.checked = false;
      el.stopSingleWinCheck.checked = false;
    });

    el.startAutoplayBtn.addEventListener('click', () => {
      const idx = state.editingAutoplayPanel;
      const p = state.panels[idx];
      p.autoplay = {
        active: true,
        remaining: state.selectedAutoplayRounds,
        startBalance: state.balance,
        stopOnDecrease: el.stopDecreaseCheck.checked,
        decreaseLimit: parseFloat(el.stopDecreaseVal.value) || 50,
        stopOnIncrease: el.stopIncreaseCheck.checked,
        increaseLimit: parseFloat(el.stopIncreaseVal.value) || 100,
        stopOnSingleWin: el.stopSingleWinCheck.checked,
        singleWinLimit: parseFloat(el.stopSingleWinVal.value) || 200
      };
      closeAutoplay();
      if (state.phase === 'WAITING' && p.status === 'idle') {
        tryAutoplayPlaceBet(p);
      }
      updatePanelUI(idx);
    });

    // Fair Modal
    el.openFairModalBtn.addEventListener('click', openFairModal);
    el.footerFairBtn.addEventListener('click', openFairModal);
    el.stageFairBtn.addEventListener('click', openFairModal);
    const closeFair = () => el.fairModal.classList.add('hidden');
    el.closeFairModal.addEventListener('click', closeFair);
    el.closeFairModalBtn.addEventListener('click', closeFair);

    el.randomizeSeedBtn.addEventListener('click', () => {
      state.clientSeed = Fair.randomSeedText(16);
      el.clientSeedInput.value = state.clientSeed;
      saveState();
    });

    el.clientSeedInput.addEventListener('change', () => {
      const val = el.clientSeedInput.value.trim();
      if (val.length >= 4) {
        state.clientSeed = val;
        saveState();
      }
    });

    if (el.copyFairHashBtn) {
      el.copyFairHashBtn.addEventListener('click', () => {
        const digest = state.lastFairRecord && state.lastFairRecord.hash;
        if (!digest) {
          showToast('Wait for one round to complete first', '', true);
          return;
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(digest).then(() => {
            showToast('SHA-256 Digest copied!');
          }).catch(() => {
            showToast('Copy failed — select hash manually', '', true);
          });
        }
      });
    }

    // Rules Modal
    el.openRulesModalBtn.addEventListener('click', () => {
      el.rulesModal.classList.remove('hidden');
      el.gameMenu.classList.add('hidden');
    });
    el.closeRulesModal.addEventListener('click', () => {
      el.rulesModal.classList.add('hidden');
    });

    // Close modals on backdrop click
    [el.autoplayModal, el.fairModal, el.rulesModal].forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      });
    });

    // Keyboard shortcut: Spacebar cashes out active bet(s) or places Panel 1 bet during waiting!
    document.addEventListener('keydown', (e) => {
      if (e.code !== 'Space') return;
      if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
      e.preventDefault();
      if (state.phase === 'FLYING') {
        if (state.panels[0].status === 'active') cashOut(0);
        if (state.panels[1].status === 'active') cashOut(1);
      } else if (state.phase === 'WAITING' && state.panels[0].status === 'idle') {
        placeBet(0);
      }
    });
  }

  // ================= INIT =================
  async function init() {
    loadSavedState();
    updateBalanceUI();
    updateUserHeaderUI();
    updateClock();
    setInterval(updateClock, 15000);

    renderHistory(false);
    bindEvents();
    renderer.resize();

    await prepareNextRoundOutcome();
    await enterWaitingPhase();

    requestAnimationFrame(tick);
  }

  init();
})();
