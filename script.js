(() => {
    'use strict';

    // ---------- 圖案與規則 ----------
    // 243 路（243 Ways）：同一圖案從最左軸起、連續出現在相鄰的軸上，位置不限就算中獎。
    // 中獎 = 倍數 × 路數 × 押注單位（押注額 ÷ 50）。路數 = 每一軸出現該圖案（含 WILD）的格數相乘。
    // SCATTER 的 pay 是 × 押注額。權重與倍數經 20 萬次模擬調整：長期回報率約 87%（莊家優勢約 13%），
    // BIG WIN 約 95 轉一次，免費遊戲約 125 轉一次。
    const SYMBOLS = [
        { key: 'hamster', name: '手繪鼠鼠', tag: 'WILD',    weight: 2,  pay: [150, 720, 3600], wild: true },
        { key: 'bell',    name: '煙火城堡', tag: 'SCATTER', weight: 2,  pay: [2, 10, 50], scatter: true },
        { key: 'diamond', name: '夜景鼠鼠', weight: 3,  pay: [70, 270, 1300] },
        { key: 'star',    name: '好朋友',   weight: 4,  pay: [45, 170, 660] },
        { key: 'grape',   name: '烤串鼠鼠', weight: 5,  pay: [35, 130, 480] },
        { key: 'lemon',   name: '雪糕鼠鼠', weight: 6,  pay: [28, 95, 330] },
        { key: 'A',  rank: true, name: 'A',  weight: 8,  pay: [18, 65, 230] },
        { key: 'K',  rank: true, name: 'K',  weight: 9,  pay: [16, 57, 200] },
        { key: 'Q',  rank: true, name: 'Q',  weight: 10, pay: [14, 50, 165] },
        { key: 'J',  rank: true, name: 'J',  weight: 11, pay: [11, 40, 125] },
        { key: '10', rank: true, name: '10', weight: 12, pay: [9, 32, 100] }
    ];
    const WILD = 0, SCAT = 1;
    const FREE_SPINS = { 3: 10, 4: 15, 5: 20 };
    const FREE_MULT = 2;
    const BET_UNITS = 50;   // 押注單位 = 押注額 ÷ 50

    const REELS = 5, ROWS = 3;
    const START_BALANCE = 5000;
    const BETS = [20, 40, 100, 200, 400, 1000, 2000];
    const STORAGE_KEY = 'susu-slot-state-v7';
    // WILD 只出現在第 2–4 軸
    const BAGS = Array.from({ length: REELS }, (_, r) =>
        SYMBOLS.flatMap((s, i) => (s.wild && (r === 0 || r === REELS - 1)) ? [] : Array(s.weight).fill(i)));
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

    // ---------- 狀態 ----------
    const freshState = () => ({ balance: START_BALANCE, bet: BETS[0], freeSpins: 0, freeBet: 0, freeWin: 0, freeGames: 0, sinceBonus: 0, lastWin: 0, history: [], machineNo: 5000 + Math.floor(Math.random() * 900) });
    let state = freshState();
    let board = randomBoard();
    let spinning = false, soundOn = false;
    let autoRun = 0, autoOn = false;   // 每次啟動自動玩都換編號，舊的迴圈看到編號變了就停

    const $ = id => document.getElementById(id);
    const fmt = n => Math.round(n).toLocaleString('en-US');
    const ui = {
        balance: $('balance'), since: $('since-bonus'), freeBox: $('free-box'), freeSpins: $('free-spins'),
        bet: $('bet'), lastWin: $('last-win'), message: $('message'), machineNo: $('machine-no'),
        spin: $('spin-button'), auto: $('auto-button'), betBtn: $('bet-button'), maxBet: $('max-bet-button'),
        help: $('help-button'), record: $('record-button'), sound: $('sound-button'), reset: $('reset-button'),
        history: $('history-list'), overlay: $('payline-overlay'), reels: $('reels'), toast: $('toast'),
        numsL: $('nums-left'), numsR: $('nums-right')
    };

    // ---------- 存檔（無痕模式存不了也照常玩） ----------
    function loadState() {
        try {
            const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
            if (saved && Number.isFinite(saved.balance)) state = { ...freshState(), ...saved, lastWin: 0,
                bet: BETS.includes(saved.bet) ? saved.bet : BETS[0],
                freeBet: BETS.includes(saved.freeBet) ? saved.freeBet : BETS[0],
                history: Array.isArray(saved.history) ? saved.history.slice(0, 30) : [] };
        } catch (e) { /* 用預設值 */ }
    }
    function saveState() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* 忽略 */ } }

    // ---------- 轉輪 ----------
    for (let i = 0; i < REELS; i++) ui.reels.insertAdjacentHTML('beforeend', '<div class="reel"><div class="strip"></div></div>');
    const reels = [...ui.reels.children];
    const strips = reels.map(r => r.firstChild);
    SYMBOLS.forEach(s => { if (!s.rank) { const im = new Image(); im.src = `img/${s.key}.jpg`; } });

    const cellHTML = i => {
        const s = SYMBOLS[i];
        if (s.rank) return `<div class="sym"><span class="rank r-${s.key}">${s.name}</span></div>`;
        return `<div class="sym s-${s.key}"><div class="tile"><img src="img/${s.key}.jpg" alt="${s.name}" draggable="false">${s.tag ? `<span class="tag">${s.tag}</span>` : ''}</div></div>`;
    };
    function renderStatic() {
        strips.forEach((st, i) => { st.style.transition = 'none'; st.style.transform = 'translateY(0)'; st.innerHTML = board[i].map(cellHTML).join(''); });
    }

    // ---------- 兩側柱子：243 WAYS 字樣，中獎時亮起 ----------
    ui.numsL.innerHTML = [...'243'].map(c => `<span class="num ways">${c}</span>`).join('');
    ui.numsR.innerHTML = [...'WAYS'].map(c => `<span class="num ways">${c}</span>`).join('');

    // ---------- 遊戲說明 ----------
    $('paytable').innerHTML = SYMBOLS.map((s, i) => {
        let text = `<span>3連 ×${s.pay[0]}　4連 ×${s.pay[1]}　5連 ×${s.pay[2]}</span>`;
        if (s.scatter) text = `<span>3/4/5 個：押注額 ×${s.pay[0]} / ×${s.pay[1]} / ×${s.pay[2]}</span><em>任意位置即可，送 ${FREE_SPINS[3]} / ${FREE_SPINS[4]} / ${FREE_SPINS[5]} 次免費遊戲，獎金 ×${FREE_MULT}</em>`;
        else if (s.wild) text = '<span>百搭</span><em>只出現在第 2–4 軸，可替代 SCATTER 以外所有圖案</em>';
        return `<div class="pt-row">${cellHTML(i)}<div><b>${s.rank ? '撲克 ' + s.name : s.name}</b>${text}</div></div>`;
    }).join('');

    // ---------- 介面同步 ----------
    function sync() {
        ui.balance.textContent = state.balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        ui.since.textContent = state.sinceBonus;
        ui.freeBox.hidden = state.freeSpins === 0;
        ui.freeSpins.textContent = state.freeSpins;
        ui.bet.textContent = fmt(state.freeSpins > 0 ? state.freeBet : state.bet);
        ui.lastWin.textContent = fmt(state.lastWin);
        ui.machineNo.textContent = state.machineNo;
        const lockBet = spinning || autoOn || state.freeSpins > 0;
        ui.betBtn.disabled = lockBet;
        ui.maxBet.disabled = lockBet || state.bet === BETS[BETS.length - 1];
        ui.spin.disabled = spinning || (state.freeSpins === 0 && state.balance < state.bet);
        ui.reset.disabled = spinning || autoOn;
        ui.auto.setAttribute('aria-pressed', String(autoOn));
        ui.auto.textContent = autoOn ? '停止' : '自動玩';
        ui.history.innerHTML = state.history.length ? state.history.map(h => `<li>${h}</li>`).join('') : '<li>尚無紀錄</li>';
        saveState();
    }
    const say = t => { ui.message.textContent = t; };

    // ---------- 轉動 ----------
    async function spin() {
        if (spinning) return false;
        if (celebrateOpen()) { if (celOnTap) celOnTap(); return false; }   // 慶祝畫面開著時，按啟動 = 跳過
        const isFree = state.freeSpins > 0;
        const bet = isFree ? state.freeBet : state.bet;   // 本局下注開始就鎖定
        if (!isFree && state.balance < bet) { say('金幣不足，請降低押注，或在「遊戲說明」裡重置金幣'); return false; }

        spinning = true;
        if (isFree) { state.freeSpins -= 1; state.freeGames += 1; } else { state.balance -= bet; state.sinceBonus += 1; }
        state.lastWin = 0;
        clearWins(); sync();
        say(isFree ? `免費遊戲中，剩 ${state.freeSpins} 次（獎金 ×${FREE_MULT}）` : '祝您好運！');

        const next = randomBoard();
        await animate(next);
        board = next;
        renderStatic();

        const res = evaluate(board, bet, isFree ? FREE_MULT : 1);
        state.lastWin = res.total;
        state.balance += res.total;
        if (isFree) state.freeWin += res.total;
        if (res.freeAward) {
            if (state.freeSpins === 0 && !isFree) { state.freeBet = bet; state.freeWin = 0; state.freeGames = 0; }
            state.freeSpins = Math.min(99, state.freeSpins + res.freeAward);
            state.sinceBonus = 0;
        }
        showWins(res);
        addHistory(res, bet, isFree);
        spinning = false;
        sync();
        await announce(res, bet, isFree, isFree && res.freeAward > 0);
        if (isFree && state.freeSpins === 0) {
            fanfare(); rain(80);
            await showPanel({ title: 'TOTAL WIN', sub: '免費遊戲結束', amount: fmt(state.freeWin), note: `共玩了 ${state.freeGames} 局`, button: '收下', auto: 5000, cls: 't-total' });
            say(`免費遊戲共贏得 ${fmt(state.freeWin)}`);
        }
        return true;
    }

    function animate(next) {
        return new Promise(resolve => {
            const H = reels[0].clientHeight / ROWS;
            let landed = 0, scatSoFar = 0, extra = 0;
            strips.forEach((st, i) => {
                const tease = scatSoFar >= 2 && !reduced;
                if (tease) extra += 0.9;
                const dur = reduced ? 0.25 : 0.7 + i * 0.2 + extra;
                scatSoFar += next[i].filter(x => x === SCAT).length;
                const filler = Array.from({ length: Math.max(6, Math.round(dur * 18)) }, () => randomSymbol(i));
                const seq = [...next[i], ...filler, ...board[i]];
                st.innerHTML = seq.map(cellHTML).join('');
                st.style.transition = 'none';
                st.style.transform = `translateY(${-(seq.length - ROWS) * H}px)`;
                st.classList.add('blur');
                void st.offsetHeight;
                st.style.transition = `transform ${dur}s cubic-bezier(.3,.05,.25,1.04)`;
                st.style.transform = 'translateY(0)';
                if (tease) setTimeout(() => reels[i].classList.add('tease'), (dur - 0.9) * 1000);
                let finished = false;
                const finish = () => {
                    if (finished) return; finished = true;
                    reels[i].classList.remove('tease'); st.classList.remove('blur');
                    next[i].includes(SCAT) ? tone(700 + i * 160, .2, 'sine', .1) : tone(150, .1, 'triangle', .12);
                    if (++landed === REELS) resolve();
                };
                st.addEventListener('transitionend', function h(e) { if (e.target !== st) return; st.removeEventListener('transitionend', h); finish(); });
                setTimeout(finish, dur * 1000 + 300);   // 分頁在背景時的保底
            });
        });
    }

    // ---------- 判定（243 路：最左軸起，相鄰軸都有同圖案即可，位置不限；WILD 可替代） ----------
    function evaluate(b, bet, mult = 1) {
        const unit = bet / BET_UNITS;
        const lineWins = [];
        SYMBOLS.forEach((s, idx) => {
            if (s.scatter || s.wild) return;
            let ways = 1, n = 0;
            const cells = [];
            for (let c = 0; c < REELS; c++) {
                const rows = [];
                b[c].forEach((x, r) => { if (x === idx || x === WILD) rows.push(r); });
                if (!rows.length) break;
                ways *= rows.length; n++;
                rows.forEach(r => cells.push([c, r]));
            }
            if (n >= 3) lineWins.push({ symbol: s, n, ways, cells: cells.filter(([c]) => c < n), amount: s.pay[n - 3] * ways * unit });
        });
        const scatCells = [];
        b.forEach((col, c) => col.forEach((x, r) => { if (x === SCAT) scatCells.push([c, r]); }));
        const nScat = Math.min(5, scatCells.length);
        const scatWin = nScat >= 3 ? SYMBOLS[SCAT].pay[nScat - 3] * bet : 0;
        const lineWin = lineWins.reduce((a, w) => a + w.amount, 0);
        return {
            lineWins, mult, scatWin: Math.round(scatWin * mult),
            freeAward: nScat >= 3 ? FREE_SPINS[nScat] : 0,
            scatCells: nScat >= 3 ? scatCells : [],
            total: Math.round((lineWin + scatWin) * mult)
        };
    }

    // ---------- 中獎呈現 ----------
    function showWins(res) {
        const hit = new Set();
        res.lineWins.forEach(w => w.cells.forEach(([c, r]) => hit.add(`${c},${r}`)));
        if (res.lineWins.length) document.querySelectorAll('.num.ways').forEach(el => el.classList.add('hit'));
        res.scatCells.forEach(([c, r]) => hit.add(`${c},${r}`));
        if (!hit.size) return;
        strips.forEach((st, c) => [...st.children].forEach((el, r) => el.classList.add(hit.has(`${c},${r}`) ? 'win' : 'dim')));
    }
    function clearWins() { ui.overlay.innerHTML = ''; document.querySelectorAll('.num.hit').forEach(el => el.classList.remove('hit')); }

    async function announce(res, bet, isFree, retrigger) {
        if (res.total > 0) {
            const wins = res.lineWins.map(w => `${w.symbol.name}×${w.n}軸${w.ways > 1 ? `×${w.ways}路` : ''}`).join('、');
            say(`得分 ${fmt(res.total)}` + (wins ? `　${wins}` : '') + (res.scatWin ? `　SCATTER +${fmt(res.scatWin)}` : '') + (isFree ? `　（×${FREE_MULT}）` : ''));
            const x = res.total / bet;
            if (x >= TIERS[0].x) await showBigWin(res.total, bet);
            else { chime(); burst(Math.min(28, 6 + x * 4)); if (x >= NICE_X) niceWin(); }
        } else if (!res.freeAward) {
            say(isFree ? `免費遊戲中，剩 ${state.freeSpins} 次` : '再接再厲！');
        }
        if (res.freeAward) {
            fanfare();
            await showPanel(retrigger
                ? { title: 'RETRIGGER', sub: '再加免費遊戲', amount: `+${res.freeAward} 次`, note: `剩餘 ${state.freeSpins} 次`, button: '繼續', auto: 2600 }
                : { title: 'FREE GAMES', sub: '恭喜獲得免費遊戲', amount: `${res.freeAward} 次`, note: `所有獎金 ×${FREE_MULT}`, button: '開始', auto: 3500 });
        }
    }
    function addHistory(res, bet, isFree) {
        const t = new Date();
        const time = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
        let line = `${time}　${isFree ? '免費遊戲' : '押注 ' + fmt(bet)}　${res.total > 0 ? `<span class="plus">+${fmt(res.total)}</span>` : '未中獎'}`;
        if (res.freeAward) line += `　送免費 ${res.freeAward} 次`;
        state.history.unshift(line);
        state.history = state.history.slice(0, 30);
    }

    // ---------- 自動玩（按一下開始，再按一下停止；免費遊戲也會自動轉完） ----------
    async function toggleAuto() {
        if (autoOn) { autoOn = false; autoRun++; sync(); return; }
        autoOn = true;
        const run = ++autoRun;
        sync();
        while (autoOn && run === autoRun) {
            if (!spinning) {
                const ok = await spin();
                if (!ok || run !== autoRun) break;
            }
            await sleep(600);
        }
        if (run === autoRun) { autoOn = false; sync(); }
    }
    async function runFreeSpins() {
        while (state.freeSpins > 0 && !autoOn) {
            await sleep(700);
            if (spinning || autoOn || state.freeSpins === 0) break;
            await spin();
        }
    }
    async function manualSpin() {
        if (spinning) return;
        await spin();
        if (state.freeSpins > 0 && !autoOn) runFreeSpins();
    }

    // ---------- 押注 ----------
    function cycleBet() {   // 押注鍵：一直按會循環 20 → 40 → … → 2000 → 20
        if (spinning || autoOn || state.freeSpins > 0) return;
        state.bet = BETS[(BETS.indexOf(state.bet) + 1) % BETS.length];
        tone(600, .05); sync();
    }
    function maxBet() {
        if (spinning || autoOn || state.freeSpins > 0) return;
        state.bet = BETS[BETS.length - 1]; tone(800, .08); sync();
    }

    // ---------- 重置（在遊戲說明裡，按兩次確認） ----------
    let resetArmed = false, resetTimer;
    function onReset() {
        if (spinning || autoOn) return;
        if (!resetArmed) {
            resetArmed = true; ui.reset.textContent = '再按一次確認';
            clearTimeout(resetTimer); resetTimer = setTimeout(() => { resetArmed = false; ui.reset.textContent = '重置金幣'; }, 3000);
            return;
        }
        resetArmed = false; ui.reset.textContent = '重置金幣';
        const no = state.machineNo;
        state = { ...freshState(), machineNo: no };
        board = randomBoard(); clearWins(); renderStatic(); sync();
        $('help-dialog').close();
        say(`已重置為 ${fmt(START_BALANCE)} 金幣`);
    }

    // ---------- 大獎分級：分數往上跑，跨過門檻就升級 ----------
    // x = 贏分 ÷ 押注額。NICE WIN 只在轉輪上閃一下；BIG 以上開全螢幕慶祝。
    const NICE_X = 3;
    const TIERS = [
        { x: 10,  en: 'BIG WIN',   zh: '大獎',     cls: 't-big' },
        { x: 25,  en: 'MEGA WIN',  zh: '巨獎',     cls: 't-mega' },
        { x: 50,  en: 'SUPER WIN', zh: '超級大獎', cls: 't-super' },
        { x: 100, en: 'ULTRA WIN', zh: '傳奇大獎', cls: 't-ultra' }
    ];
    const tierOf = x => { let t = -1; TIERS.forEach((T, i) => { if (x >= T.x) t = i; }); return t; };
    const cel = { el: $('celebrate'), title: $('cel-title'), sub: $('cel-sub'), amt: $('cel-amt'), note: $('cel-note'), btn: $('cel-btn'), meter: [...$('cel-meter').children] };
    let celOnTap = null;     // 點畫面 / 按啟動時要做的事
    const celebrateOpen = () => !cel.el.hidden;

    function setTier(i, slam) {
        const T = TIERS[i];
        cel.title.textContent = T.en; cel.sub.textContent = T.zh;
        cel.el.className = 'celebrate ' + T.cls;
        cel.meter.forEach((m, k) => m.classList.toggle('on', k <= i));
        if (slam) {
            cel.title.classList.remove('slam'); void cel.title.offsetWidth; cel.title.classList.add('slam');
            [523, 784, 1047, 1568].slice(0, 2 + i).forEach((f, k) => tone(f, .2, 'square', .07, k * .09));
            rain(30 + i * 30);
        }
    }

    // 回傳 Promise：慶祝畫面關掉後才繼續（自動玩、免費遊戲會等它）
    function showBigWin(total, bet) {
        return new Promise(resolve => {
            const finalTier = tierOf(total / bet);
            const dur = reduced ? 60 : 2400 + finalTier * 1600;
            let shown = 0, raf, closeTimer, done = false, t0 = performance.now(), coinTimer;
            cel.note.textContent = ''; cel.btn.hidden = true;
            cel.amt.textContent = '0';
            setTier(0, true);
            cel.el.hidden = false;
            coinTimer = setInterval(() => { rain(6 + shown * 5); tone(2000 + Math.random() * 800, .05, 'triangle', .03); }, 260);

            const finishCount = () => {
                if (done) return; done = true;
                cancelAnimationFrame(raf); clearInterval(coinTimer);
                if (shown !== finalTier) setTier(finalTier, true);
                cel.amt.textContent = fmt(total);
                cel.note.textContent = '點擊畫面繼續';
                celOnTap = close;
                closeTimer = setTimeout(close, 2600);
            };
            const close = () => { clearTimeout(closeTimer); clearInterval(coinTimer); cancelAnimationFrame(raf); cel.el.hidden = true; celOnTap = null; resolve(); };
            celOnTap = finishCount;   // 第一次點：直接跳到最後分數；第二次點：關閉

            (function frame(t) {
                const p = Math.min(1, (t - t0) / dur);
                const v = total * (1 - Math.pow(1 - p, 1.7));
                cel.amt.textContent = fmt(v);
                // 每一級停留一樣久：BIG → MEGA → SUPER → ULTRA 依序出現，不會一下就跳到最後
                const ti = Math.min(finalTier, Math.floor(p * (finalTier + 1)));
                if (ti > shown) { shown = ti; setTier(ti, true); }
                if (p < 1) raf = requestAnimationFrame(frame); else finishCount();
            })(t0);
        });
    }

    // 免費遊戲開場 / 結算用的面板
    function showPanel({ title, sub, amount, note, button, auto = 4000, cls = 't-free' }) {
        return new Promise(resolve => {
            cel.el.className = 'celebrate ' + cls;
            cel.title.textContent = title; cel.sub.textContent = sub;
            cel.amt.textContent = amount; cel.note.textContent = note;
            cel.meter.forEach(m => m.classList.remove('on'));
            cel.btn.textContent = button; cel.btn.hidden = false;
            cel.title.classList.remove('slam'); void cel.title.offsetWidth; cel.title.classList.add('slam');
            cel.el.hidden = false;
            const close = () => { clearTimeout(timer); cel.el.hidden = true; celOnTap = null; resolve(); };
            const timer = setTimeout(close, auto);
            celOnTap = close;
        });
    }
    cel.el.addEventListener('click', () => { if (celOnTap) celOnTap(); });

    let niceTimer;
    function niceWin() {
        const n = $('nicewin');
        n.hidden = false; n.classList.remove('pop'); void n.offsetWidth; n.classList.add('pop');
        clearTimeout(niceTimer); niceTimer = setTimeout(() => { n.hidden = true; }, 1300);
    }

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
            g.addColorStop(0, '#fff3c4'); g.addColorStop(.5, '#f2c443'); g.addColorStop(1, '#a8640f');
            cx.fillStyle = g; cx.beginPath(); cx.ellipse(c.x, c.y, w, c.s, 0, 0, Math.PI * 2); cx.fill();
            cx.strokeStyle = '#6b3a00'; cx.lineWidth = 1.4; cx.stroke();
        }
        coins = coins.filter(c => c.y < innerHeight + 40);
        raf = coins.length ? requestAnimationFrame(drawCoins) : (cx.clearRect(0, 0, innerWidth, innerHeight), null);
    }

    // ---------- 音效 ----------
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
    function toast(m) { ui.toast.innerText = m; ui.toast.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { ui.toast.hidden = true; }, 2400); }
    function randomSymbol(r) { const bag = BAGS[r]; return bag[Math.floor(Math.random() * bag.length)]; }
    function randomBoard() { return Array.from({ length: REELS }, (_, r) => Array.from({ length: ROWS }, () => randomSymbol(r))); }
    function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
    function openDialog(d) { try { d.showModal(); } catch (e) { d.setAttribute('open', ''); } }

    // ---------- 事件 ----------
    ui.spin.addEventListener('click', manualSpin);
    ui.auto.addEventListener('click', toggleAuto);
    ui.betBtn.addEventListener('click', cycleBet);
    ui.maxBet.addEventListener('click', maxBet);
    ui.help.addEventListener('click', () => openDialog($('help-dialog')));
    ui.record.addEventListener('click', () => openDialog($('record-dialog')));
    ui.reset.addEventListener('click', onReset);
    ui.sound.addEventListener('click', () => { soundOn = !soundOn; ui.sound.setAttribute('aria-pressed', String(soundOn)); ui.sound.textContent = soundOn ? '音效 開' : '音效 關'; tone(880, .08); });
    document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
    addEventListener('keydown', e => {
        if (e.code === 'Space' && e.target.tagName !== 'BUTTON' && !document.querySelector('dialog[open]')) { e.preventDefault(); manualSpin(); }
    });
    addEventListener('resize', sizeCanvas);

    // ---------- 開始 ----------
    loadState();
    renderStatic();
    sizeCanvas();
    sync();
    if (state.freeSpins > 0) say(`你還有 ${state.freeSpins} 次免費遊戲，按「啟動」繼續`);
})();
