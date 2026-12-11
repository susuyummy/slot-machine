(() => {
    'use strict';

    // ---------- 圖案與規則 ----------
    // weight：出現機率權重。pay：3 / 4 / 5 連的倍數（× 下注）。
    // 權重與倍數經 30 萬次模擬調整，長期回報率約 95%，免費轉與 Bonus 各約 120 轉觸發一次。
    const SYMBOLS = [
        { key: 'diamond', name: '夜景鼠鼠', tag: 'TOP',   weight: 3,  pay: [1, 4, 20] },
        { key: 'star',    name: '好朋友',   tag: 'BONUS', weight: 1,  scatter: 'bonus' },
        { key: 'bell',    name: '煙火城堡', tag: 'FREE',  weight: 1,  scatter: 'free' },
        { key: 'grape',   name: '烤串鼠鼠', tag: '',      weight: 9,  pay: [0.3, 1, 4] },
        { key: 'lemon',   name: '雪糕鼠鼠', tag: '',      weight: 10, pay: [0.25, 0.8, 3] },
        { key: 'hamster', name: '手繪鼠鼠', tag: '',      weight: 11, pay: [0.2, 0.6, 2.5] }
    ];
    const BONUS_PAY = { 3: 5, 4: 20, 5: 100 };   // × 下注
    const FREE_SPINS = { 3: 8, 4: 12, 5: 20 };
    const LINE_COLORS = { diamond: '#ffcf4a', grape: '#ff9a5a', lemon: '#4dc3ff', hamster: '#e9e3ff' };

    const REELS = 5, ROWS = 3;
    const START_BALANCE = 1000, MIN_BET = 10, MAX_BET = 200, BET_STEP = 10;
    const STORAGE_KEY = 'susu-slot-state-v4';
    const BAG = SYMBOLS.flatMap((s, i) => Array(s.weight).fill(i));
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

    // ---------- 狀態 ----------
    let state = { balance: START_BALANCE, bet: MIN_BET, freeSpins: 0, freeBet: 0, lastWin: 0, history: [] };
    let board = randomBoard();
    let spinning = false, turbo = false, soundOn = false;
    let autoRun = 0;          // 每次啟動自動轉都會換一個編號，舊的迴圈看到編號變了就會停止
    let autoLeft = 0;
    let resetArmed = false, resetTimer;

    const $ = id => document.getElementById(id);
    const fmt = n => Math.round(n).toLocaleString('en-US');
    const ui = {
        balance: $('balance'), balanceTop: $('balance-top'), bet: $('bet'), lastWin: $('last-win'),
        freeSpins: $('free-spins'), freeBadge: $('free-badge'), message: $('message'),
        spin: $('spin-button'), auto: $('auto-button'), turbo: $('turbo-button'), sound: $('sound-button'),
        maxBet: $('max-bet-button'), minus: $('bet-minus'), plus: $('bet-plus'), reset: $('reset-button'),
        history: $('history-list'), overlay: $('payline-overlay'), reels: $('reels'), toast: $('toast')
    };

    // ---------- 存檔（無痕模式或被封鎖時不會讓遊戲壞掉） ----------
    function loadState() {
        try {
            const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
            if (saved && Number.isFinite(saved.balance)) {
                state = {
                    balance: clamp(saved.balance, 0, 99999999),
                    bet: clampBet(saved.bet),
                    freeSpins: clamp(saved.freeSpins, 0, 99),
                    freeBet: clampBet(saved.freeBet || saved.bet),
                    lastWin: 0,
                    history: Array.isArray(saved.history) ? saved.history.slice(0, 8) : []
                };
            }
        } catch (e) { /* 讀不到就用預設值 */ }
    }
    function saveState() {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* 存不了也繼續玩 */ }
    }

    // ---------- 轉輪 DOM ----------
    for (let i = 0; i < REELS; i++) ui.reels.insertAdjacentHTML('beforeend', '<div class="reel"><div class="strip"></div></div>');
    const reels = [...ui.reels.children];
    const strips = reels.map(r => r.firstChild);
    SYMBOLS.forEach(s => { const im = new Image(); im.src = `img/${s.key}.jpg`; });   // 預先載入，轉動時不閃爍

    const cellHTML = i => {
        const s = SYMBOLS[i];
        return `<div class="sym s-${s.key}"><div class="tile"><img src="img/${s.key}.jpg" alt="${s.name}" draggable="false">${s.tag ? `<span class="tag">${s.tag}</span>` : ''}</div></div>`;
    };
    function renderStatic() {
        strips.forEach((st, i) => {
            st.style.transition = 'none';
            st.style.transform = 'translateY(0)';
            st.innerHTML = board[i].map(cellHTML).join('');
        });
    }

    // ---------- 賠率表 ----------
    $('paytable').innerHTML = SYMBOLS.map((s, i) => {
        let text;
        if (s.scatter === 'bonus') text = `<span>3/4/5 個 ×${BONUS_PAY[3]} / ×${BONUS_PAY[4]} / ×${BONUS_PAY[5]}</span><em>任意位置出現即可，不需連線</em>`;
        else if (s.scatter === 'free') text = `<span>3/4/5 個 ${FREE_SPINS[3]} / ${FREE_SPINS[4]} / ${FREE_SPINS[5]} 次免費轉</span><em>任意位置出現即可；免費轉以觸發時的下注計算</em>`;
        else text = `<span>3連 ×${s.pay[0]}　4連 ×${s.pay[1]}　5連 ×${s.pay[2]}</span>`;
        return `<div class="pt-row">${cellHTML(i)}<div class="desc"><b>${s.name}</b>${text}</div></div>`;
    }).join('');

    // ---------- 介面同步 ----------
    function sync() {
        ui.balance.textContent = fmt(state.balance);
        ui.balanceTop.textContent = fmt(state.balance);
        ui.bet.textContent = state.freeSpins > 0 ? `${fmt(state.freeBet)}（免費）` : fmt(state.bet);
        ui.lastWin.textContent = fmt(state.lastWin);
        ui.freeSpins.textContent = state.freeSpins;
        ui.freeBadge.hidden = state.freeSpins === 0;
        const lockBet = spinning || state.freeSpins > 0 || autoLeft > 0;
        ui.minus.disabled = lockBet || state.bet <= MIN_BET;
        ui.plus.disabled = lockBet || state.bet >= MAX_BET;
        ui.maxBet.disabled = lockBet || state.bet >= MAX_BET;
        ui.spin.disabled = spinning || (state.freeSpins === 0 && state.balance < state.bet);
        ui.reset.disabled = spinning || autoLeft > 0;
        ui.auto.setAttribute('aria-pressed', String(autoLeft > 0));
        ui.auto.textContent = autoLeft > 0 ? autoLeft : 'AUTO';
        ui.history.innerHTML = state.history.length
            ? state.history.map(h => `<li>${h}</li>`).join('')
            : '<li>尚未開始</li>';
        saveState();
    }
    function setBet(v) { if (spinning || state.freeSpins > 0) return; state.bet = clampBet(v); tone(600, .05); sync(); }
    function say(text, tone = '') { ui.message.textContent = text; ui.message.className = 'message' + (tone ? ' ' + tone : ''); }

    // ---------- 轉動 ----------
    async function spin() {
        if (spinning) return false;
        const isFree = state.freeSpins > 0;
        const bet = isFree ? state.freeBet : state.bet;     // 本局下注在開始時就鎖定
        if (!isFree && state.balance < bet) { say('餘額不足，請降低下注或按右上角重置。', 'danger'); return false; }

        hideBigwin();
        spinning = true;
        if (isFree) state.freeSpins -= 1; else state.balance -= bet;
        state.lastWin = 0;
        clearWins();
        sync();
        ui.spin.classList.add('go');
        say(isFree ? `免費轉中，剩 ${state.freeSpins} 次` : '轉動中…');

        const next = randomBoard();
        await animate(next);
        board = next;
        renderStatic();

        const result = evaluate(board, bet);
        state.lastWin = result.total;
        state.balance += result.total;
        if (result.freeAward) {
            if (state.freeSpins === 0) state.freeBet = bet;
            state.freeSpins = Math.min(99, state.freeSpins + result.freeAward);
        }
        showWins(result);
        addHistory(result, bet, isFree);
        spinning = false;
        ui.spin.classList.remove('go');
        sync();
        announce(result, bet);
        return true;
    }

    function animate(next) {
        return new Promise(resolve => {
            const H = reels[0].clientHeight / ROWS;
            let landed = 0, scatterSoFar = 0, extra = 0;
            strips.forEach((st, i) => {
                const tease = scatterSoFar >= 2 && !turbo && !reduced;
                if (tease) extra += 0.9;
                const dur = reduced ? 0.25 : (turbo ? 0.4 + i * 0.08 : 0.8 + i * 0.22) + extra;
                scatterSoFar += next[i].filter(x => SYMBOLS[x].scatter).length;
                const filler = Array.from({ length: Math.max(6, Math.round(dur * 18)) }, randomSymbol);
                const seq = [...next[i], ...filler, ...board[i]];
                st.innerHTML = seq.map(cellHTML).join('');
                st.style.transition = 'none';
                st.style.transform = `translateY(${-(seq.length - ROWS) * H}px)`;
                st.classList.add('blur');
                void st.offsetHeight;
                st.style.transition = `transform ${dur}s cubic-bezier(.3,.05,.25,1.04)`;
                st.style.transform = 'translateY(0)';
                if (tease) setTimeout(() => reels[i].classList.add('tease'), (dur - 0.9) * 1000);
                const done = () => {
                    reels[i].classList.remove('tease');
                    st.classList.remove('blur');
                    next[i].some(x => SYMBOLS[x].scatter) ? tone(700 + i * 160, .2, 'sine', .1) : tone(150, .1, 'triangle', .12);
                    if (++landed === REELS) resolve();
                };
                // 用計時器保底，避免分頁在背景時 transitionend 沒觸發而卡住
                let finished = false;
                const finish = () => { if (!finished) { finished = true; done(); } };
                st.addEventListener('transitionend', function h(e) { if (e.target !== st) return; st.removeEventListener('transitionend', h); finish(); });
                setTimeout(finish, dur * 1000 + 300);
            });
        });
    }

    // ---------- 判定 ----------
    function evaluate(b, bet) {
        const lineWins = [];
        SYMBOLS.forEach((s, idx) => {
            if (s.scatter) return;
            const path = bestPath(b, idx);
            if (path.length >= 3) lineWins.push({ symbol: s, rows: path, amount: round1(s.pay[path.length - 3] * bet) });
        });
        const cells = { bonus: [], free: [] };
        b.forEach((col, c) => col.forEach((x, r) => { const sc = SYMBOLS[x].scatter; if (sc) cells[sc].push([c, r]); }));
        const nBonus = Math.min(5, cells.bonus.length), nFree = Math.min(5, cells.free.length);
        const bonusWin = nBonus >= 3 ? BONUS_PAY[nBonus] * bet : 0;
        const freeAward = nFree >= 3 ? FREE_SPINS[nFree] : 0;
        const lineWin = lineWins.reduce((a, w) => a + w.amount, 0);
        return {
            lineWins, bonusWin, freeAward,
            bonusCells: nBonus >= 3 ? cells.bonus : [], freeCells: nFree >= 3 ? cells.free : [],
            total: Math.round(lineWin + bonusWin)
        };
    }

    // 從最左軸開始，往右只能接同排或上下相鄰一格，回傳最長的那一條路徑（每列的 row）
    function bestPath(b, idx) {
        let paths = [];
        for (let r = 0; r < ROWS; r++) if (b[0][r] === idx) paths.push([r]);
        let best = paths[0] || [];
        for (let c = 1; c < REELS && paths.length; c++) {
            const nextPaths = [];
            paths.forEach(p => {
                const prev = p[p.length - 1];
                for (let r = 0; r < ROWS; r++) if (Math.abs(r - prev) <= 1 && b[c][r] === idx) nextPaths.push([...p, r]);
            });
            paths = nextPaths;
            if (paths.length) best = paths[0];
        }
        return best;
    }

    // ---------- 中獎呈現 ----------
    function showWins(res) {
        const hit = new Set();
        res.lineWins.forEach(w => {
            const color = LINE_COLORS[w.symbol.key] || '#ffcf4a';
            const pts = w.rows.map((r, c) => `${c * 100 + 50},${r * 100 + 50}`).join(' ');
            ui.overlay.insertAdjacentHTML('beforeend', `<polyline points="${pts}" stroke="${color}" style="filter:drop-shadow(0 0 5px ${color})"/>`);
            w.rows.forEach((r, c) => hit.add(`${c},${r}`));
        });
        [...res.bonusCells, ...res.freeCells].forEach(([c, r]) => hit.add(`${c},${r}`));
        if (!hit.size) return;
        strips.forEach((st, c) => [...st.children].forEach((el, r) => el.classList.add(hit.has(`${c},${r}`) ? 'win' : 'dim')));
    }
    function clearWins() { ui.overlay.innerHTML = ''; }

    function announce(res, bet) {
        const parts = res.lineWins.map(w => `${w.symbol.name} ${w.rows.length}連`);
        if (res.bonusWin) parts.push(`BONUS +${fmt(res.bonusWin)}`);
        if (res.freeAward) { parts.push(`免費轉 +${res.freeAward}`); toast(`獲得 ${res.freeAward} 次免費轉！`); }
        if (res.total > 0) {
            say(`贏得 ${fmt(res.total)}　${parts.join('、')}`, 'success');
            const x = res.total / bet;
            if (x >= 10) bigWin(res.total, x);
            else { chime(); burst(Math.min(28, 6 + x * 4)); }
        } else if (res.freeAward) {
            say(`觸發免費轉！${parts.join('、')}`, 'success'); chime();
        } else {
            say('差一點點，下一轉說不定就回來了。', 'danger');
        }
    }

    function addHistory(res, bet, isFree) {
        const head = isFree ? '免費轉' : `下注 ${fmt(bet)}`;
        let tail = res.total > 0 ? `<span class="plus">+${fmt(res.total)}</span>` : '未中獎';
        if (res.freeAward) tail += `、免費轉 +${res.freeAward}`;
        state.history.unshift(`${head}：${tail}`);
        state.history = state.history.slice(0, 8);
    }

    // ---------- 自動轉（可隨時停止，不會重複啟動） ----------
    async function toggleAuto() {
        if (autoLeft > 0) { autoLeft = 0; autoRun++; sync(); return; }
        const run = ++autoRun;
        autoLeft = 10;
        sync();
        while (autoLeft > 0 && run === autoRun) {
            if (!spinning) {
                const ok = await spin();
                if (run !== autoRun) break;
                if (!ok) break;
                autoLeft -= 1;
                sync();
            }
            await sleep(bigwinOpen() ? 3200 : 650);
        }
        if (run === autoRun) { autoLeft = 0; sync(); }
        if (state.freeSpins > 0 && autoLeft === 0) runFreeSpins();
    }

    // 免費轉：自動轉完，不用一直按
    async function runFreeSpins() {
        while (state.freeSpins > 0 && autoLeft === 0) {
            await sleep(bigwinOpen() ? 3200 : 900);
            if (spinning || autoLeft > 0 || state.freeSpins === 0) break;
            await spin();
        }
    }

    // ---------- 重置（按兩次確認，轉動中不能按） ----------
    function onReset() {
        if (spinning || autoLeft > 0) return;
        if (!resetArmed) {
            resetArmed = true;
            ui.reset.textContent = '再按一次確認';
            ui.reset.classList.add('confirm');
            clearTimeout(resetTimer);
            resetTimer = setTimeout(disarmReset, 3000);
            return;
        }
        disarmReset();
        state = { balance: START_BALANCE, bet: MIN_BET, freeSpins: 0, freeBet: 0, lastWin: 0, history: [] };
        board = randomBoard();
        clearWins(); renderStatic(); sync();
        say('已重置為 1,000 金幣，新的運氣從這一局開始。');
    }
    function disarmReset() { resetArmed = false; ui.reset.textContent = '重置 1,000'; ui.reset.classList.remove('confirm'); }

    // ---------- 大獎 ----------
    let bwTimer, bwRaf;
    const bigwinOpen = () => !$('bigwin').hidden;
    function bigWin(total, x) {
        const [tier, zh] = x >= 50 ? ['EPIC WIN', '超級巨獎'] : x >= 25 ? ['MEGA WIN', '超級大獎'] : ['BIG WIN', '大獎'];
        $('bw-tier').textContent = tier; $('bw-zh').textContent = zh; $('bigwin').hidden = false;
        fanfare(); rain(x >= 25 ? 140 : 70);
        const t0 = performance.now(), d = reduced ? 50 : 2000;
        cancelAnimationFrame(bwRaf);
        (function f(t) { const p = Math.min(1, (t - t0) / d); $('bw-amt').textContent = fmt(total * (1 - Math.pow(1 - p, 3))); if (p < 1) bwRaf = requestAnimationFrame(f); })(t0);
        clearTimeout(bwTimer); bwTimer = setTimeout(hideBigwin, 3000);
    }
    function hideBigwin() { clearTimeout(bwTimer); cancelAnimationFrame(bwRaf); $('bigwin').hidden = true; }
    $('bigwin').addEventListener('click', hideBigwin);

    // ---------- 金幣特效 ----------
    const cv = $('coins'), cx = cv.getContext('2d');
    let coins = [], raf = null;
    function sizeCanvas() { cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio; }
    function burst(n) {
        if (reduced) return;
        const r = ui.reels.getBoundingClientRect();
        for (let i = 0; i < n; i++) coins.push({ x: r.left + r.width / 2, y: r.top + r.height / 2, vx: (Math.random() - .5) * 16, vy: -Math.random() * 15 - 4, a: Math.random() * 6, va: (Math.random() - .5) * .4, s: 9 + Math.random() * 8 });
        if (!raf) raf = requestAnimationFrame(drawCoins);
    }
    function rain(n) {
        if (reduced) return;
        for (let i = 0; i < n; i++) coins.push({ x: Math.random() * innerWidth, y: -Math.random() * innerHeight * 1.2, vx: (Math.random() - .5) * 2, vy: Math.random() * 3 + 2, a: Math.random() * 6, va: (Math.random() - .5) * .4, s: 10 + Math.random() * 10 });
        if (!raf) raf = requestAnimationFrame(drawCoins);
    }
    function drawCoins() {
        const d = devicePixelRatio;
        cx.setTransform(d, 0, 0, d, 0, 0); cx.clearRect(0, 0, innerWidth, innerHeight);
        for (const c of coins) {
            c.vy += .42; c.x += c.vx; c.y += c.vy; c.a += c.va;
            const w = Math.max(1, Math.abs(Math.cos(c.a)) * c.s);
            const g = cx.createLinearGradient(c.x - w, c.y - c.s, c.x + w, c.y + c.s);
            g.addColorStop(0, '#fff3c4'); g.addColorStop(.5, '#ffcf4a'); g.addColorStop(1, '#a8640f');
            cx.fillStyle = g; cx.beginPath(); cx.ellipse(c.x, c.y, w, c.s, 0, 0, Math.PI * 2); cx.fill();
            cx.strokeStyle = '#6b3a00'; cx.lineWidth = 1.4; cx.stroke();
        }
        coins = coins.filter(c => c.y < innerHeight + 40);
        raf = coins.length ? requestAnimationFrame(drawCoins) : (cx.clearRect(0, 0, innerWidth, innerHeight), null);
    }

    // ---------- 音效（按喇叭才會開） ----------
    let ac;
    function tone(f, d = .08, type = 'square', v = .05, when = 0) {
        if (!soundOn) return;
        try {
            ac = ac || new (window.AudioContext || window.webkitAudioContext)();
            const t = ac.currentTime + when, o = ac.createOscillator(), g = ac.createGain();
            o.type = type; o.frequency.setValueAtTime(f, t);
            g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
            o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d + .02);
        } catch (e) { /* 不支援就安靜 */ }
    }
    const chime = () => [784, 988, 1175].forEach((f, i) => tone(f, .12, 'square', .05, i * .07));
    const fanfare = () => [523, 659, 784, 1047, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, .18, 'square', .06, i * .11));

    // ---------- 小工具 ----------
    let toastTimer;
    function toast(m) { ui.toast.textContent = m; ui.toast.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { ui.toast.hidden = true; }, 2600); }
    function randomSymbol() { return BAG[Math.floor(Math.random() * BAG.length)]; }
    function randomBoard() { return Array.from({ length: REELS }, () => Array.from({ length: ROWS }, randomSymbol)); }
    function clamp(v, min, max) { const n = Number(v); return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : min; }
    function clampBet(v) { return Math.round(clamp(v, MIN_BET, MAX_BET) / BET_STEP) * BET_STEP; }
    function round1(n) { return Math.round(n * 10) / 10; }
    function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

    // ---------- 事件 ----------
    async function manualSpin() {
        if (spinning) return;
        await spin();
        if (state.freeSpins > 0 && autoLeft === 0) runFreeSpins();
    }
    ui.spin.addEventListener('click', manualSpin);
    ui.minus.addEventListener('click', () => setBet(state.bet - BET_STEP));
    ui.plus.addEventListener('click', () => setBet(state.bet + BET_STEP));
    ui.maxBet.addEventListener('click', () => setBet(MAX_BET));
    ui.auto.addEventListener('click', toggleAuto);
    ui.reset.addEventListener('click', onReset);
    ui.turbo.addEventListener('click', () => { turbo = !turbo; ui.turbo.setAttribute('aria-pressed', String(turbo)); toast(turbo ? '極速模式已開啟' : '極速模式已關閉'); });
    ui.sound.addEventListener('click', () => { soundOn = !soundOn; ui.sound.setAttribute('aria-pressed', String(soundOn)); tone(880, .08); });
    addEventListener('keydown', e => {
        if (e.code === 'Space' && e.target.tagName !== 'BUTTON') { e.preventDefault(); manualSpin(); }
    });
    addEventListener('resize', sizeCanvas);

    // ---------- 開始 ----------
    loadState();
    renderStatic();
    sizeCanvas();
    sync();
    if (state.freeSpins > 0) say(`你還有 ${state.freeSpins} 次免費轉，按轉動繼續。`, 'success');
})();
