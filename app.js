'use strict';

// ============================================================================
//  Новогодняя веб-открытка
//  - APNG как центр композиции
//  - Снегопад ПОЗАДИ (виден в полях за пределами APNG)
//  - Объёмные многослойные сугробы ПОВЕРХ нижнего края APNG
// ============================================================================

const FONT = '"JetBrains Mono", "Fira Code", "Consolas", monospace';
const BG = '#0a1628';

const clamp = (v, lo = 0, hi = 1) => v < lo ? lo : (v > hi ? hi : v);

// Детерминированный хеш (как в исходном Python)
function hash(seed, a, b = 0, salt = 0) {
    let n = (seed * 374761393 + a * 668265263 + b * 2147483647 + salt * 1597334677) >>> 0;
    n = (((n ^ (n >>> 13)) * 1274126177) >>> 0);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------------------
//  УТИЛИТА: настройка canvas с учётом devicePixelRatio
// ---------------------------------------------------------------------------
function resizeCanvas(canvas, cssW, cssH) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(cssW));
    const h = Math.max(1, Math.round(cssH));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h, dpr };
}

// ---------------------------------------------------------------------------
//  СНЕГОПАД (слой позади APNG)
//  Два параллакс-слоя. Снежинки пролетают ЗА открыткой — видны в полях.
//  Внутри APNG снег уже есть, поэтому двойного снега не будет.
// ---------------------------------------------------------------------------
class SnowSystem {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = null;
        this.W = 0;
        this.H = 0;
        this.layers = [];
        this.t = 0;
        this.last = 0;
    }

    resize() {
        const { ctx, w, h } = resizeCanvas(this.canvas, window.innerWidth, window.innerHeight);
        this.ctx = ctx;
        this.W = w;
        this.H = h;
        this._spawn();
    }

    _spawn() {
        const area = this.W * this.H;

        // ── Задний слой: тусклый, медленный, мелкий
        const backCount = clamp(Math.round(area / 28000), 18, 80);
        const back = [];
        for (let i = 0; i < backCount; i++) {
            back.push({
                x: Math.random() * this.W,
                y: Math.random() * this.H,
                vy: 26 + Math.random() * 18,     // px/сек
                swayAmp: 6 + Math.random() * 10,
                swayFreq: 0.5 + Math.random() * 0.6,
                swayPhase: Math.random() * Math.PI * 2,
                char: Math.random() < 0.55 ? '·' : '.',
                size: 13 + Math.random() * 2,
                opacity: 0.45 + Math.random() * 0.25,
            });
        }

        // ── Передний слой: яркий, быстрее, крупнее
        const frontCount = clamp(Math.round(area / 42000), 12, 48);
        const front = [];
        for (let i = 0; i < frontCount; i++) {
            front.push({
                x: Math.random() * this.W,
                y: Math.random() * this.H,
                vy: 55 + Math.random() * 35,
                swayAmp: 10 + Math.random() * 18,
                swayFreq: 0.4 + Math.random() * 0.7,
                swayPhase: Math.random() * Math.PI * 2,
                char: Math.random() < 0.5 ? '*' : (Math.random() < 0.5 ? 'o' : '·'),
                size: 15 + Math.random() * 4,
                opacity: 0.75 + Math.random() * 0.25,
            });
        }

        this.layers = [
            { particles: back,  color: '#5a6b7d' }, // приглушённый серо-синий
            { particles: front, color: '#eaf2ff' }, // почти белый
        ];
    }

    update(dt) {
        this.t += dt;
        for (const layer of this.layers) {
            for (const p of layer.particles) {
                p.y += p.vy * dt;
                if (p.y > this.H + 12) {
                    p.y = -12;
                    p.x = Math.random() * this.W;
                }
            }
        }
    }

    draw() {
        const ctx = this.ctx;
        if (!ctx) return;
        ctx.clearRect(0, 0, this.W, this.H);

        for (const layer of this.layers) {
            ctx.fillStyle = layer.color;
            for (const p of layer.particles) {
                const sway = Math.sin(this.t * p.swayFreq + p.swayPhase) * p.swayAmp;
                ctx.globalAlpha = p.opacity;
                ctx.font = `500 ${p.size}px ${FONT}`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(p.char, p.x + sway, p.y);
            }
        }
        ctx.globalAlpha = 1;
    }
}

// ---------------------------------------------------------------------------
//  ОБЪЁМНЫЕ СУГРОБЫ
//  Ключевые приёмы (те же, что давали объём в APNG):
//   1) Каждый столбец — 10-20 строк высотой
//   2) Градиент символов:  · ' . *  →  ░  →  ▒  →  ▓  →  #  →  @
//   3) Градиент цвета:     #ffffff → #e4f0ff → #b8d0ee → #88a6ce → #5878a0
//   4) Профиль высоты: сумма 3 синусов + шум + бугор в центре (прячет ствол)
//   5) Два слоя: задний (дальняя гряда, тусклее) + передний (ближний, ярче)
//   6) Шум цвета (±10 по RGB) — «текстура» свежего снега
//   7) Блики-искры (`*`, `·`) на верхней кромке
// ---------------------------------------------------------------------------
function drawSnowdrifts(canvas) {
    const vh = window.innerHeight;
    const cssH = Math.round(clamp(vh * 0.16, 100, 200));

    const { ctx, w: W, h: H } = resizeCanvas(canvas, window.innerWidth, cssH);

    // Размер ячейки: ~100-140 столбцов в ширину (плотность достаточная для градиента)
    const cell = clamp(W / 130, 8, 14);
    const cols = Math.floor(W / cell);
    const rows = Math.floor(H / cell);
    if (cols < 8 || rows < 5) return;

    const offsetX = (W - cols * cell) / 2;

    ctx.clearRect(0, 0, W, H);

    // ───── СЛОЙ 1: дальняя гряда (тусклая, начинается выше) ─────
    drawDriftLayer(ctx, {
        cols, rows, cell, offsetX,
        startFrac: 0.25,        // начинается с 25% высоты канваса
        brightness: 0.62,       // приглушённая — «далёкая»
        seed: 700,
        profilePhase: 0.4,
        centerBump: 0.18,
    });

    // ───── СЛОЙ 2: ближний сугроб (яркий, наезжает на нижний край APNG) ─────
    drawDriftLayer(ctx, {
        cols, rows, cell, offsetX,
        startFrac: 0.50,        // начинается с середины канваса — повыше «холм»
        brightness: 1.00,
        seed: 900,
        profilePhase: 2.1,
        centerBump: 0.28,       // сильнее приподнят в центре — прячет ствол
    });
}

function drawDriftLayer(ctx, opts) {
    const { cols, rows, cell, offsetX, startFrac, brightness, seed, profilePhase, centerBump } = opts;
    const startRow = Math.floor(rows * startFrac);
    const availRows = rows - startRow;

    // Профиль высоты по столбцам (одинаковый для всей колонки)
    const heights = new Float32Array(cols);
    for (let c = 0; c < cols; c++) {
        const u = c / (cols - 1);
        let h = 0.55;
        h += Math.sin(u * Math.PI * 1.7 + profilePhase) * 0.28;
        h += Math.sin(u * Math.PI * 4.3 + profilePhase * 2) * 0.18;
        h += Math.sin(u * Math.PI * 9.2 + profilePhase * 3) * 0.09;
        h += (hash(seed, c, 1) - 0.5) * 0.22;
        // Бугор в центре — ёлка «укутана» снегом
        const dc = Math.abs(u - 0.5) * 2;
        h += Math.exp(-dc * dc * 4.5) * centerBump;
        heights[c] = clamp(h, 0.20, 1.0);
    }

    // Отрисовка
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let c = 0; c < cols; c++) {
        const colHeightRows = Math.max(3, Math.round(availRows * heights[c]));
        const colTopRow = rows - colHeightRows;
        const cx = offsetX + c * cell + cell / 2;

        for (let r = colTopRow; r < rows; r++) {
            const depthRow = r - colTopRow;          // 0 — верхушка этой колонки
            const u = clamp(depthRow / 12, 0, 1);     // 0..1 — насколько глубоко

            const { ch, color } = driftCell(depthRow, u, r, c, seed, brightness);
            ctx.fillStyle = `rgb(${color[0]},${color[1]},${color[2]})`;
            ctx.font = `500 ${Math.round(cell * 0.95)}px ${FONT}`;
            ctx.fillText(ch, cx, r * cell + cell / 2);
        }
    }
}

// Ключевая функция объёма: выбор символа + цвета по глубине
function driftCell(depthRow, u, row, col, seed, brightness) {
    const n1 = hash(seed + 11, row, col, 1);
    const n2 = hash(seed + 22, row, col, 2);

    let ch, base;

    // Символы: плавная лестница от разреженных бликов к плотным блокам
    if (depthRow === 0) {
        // Самая кромка: искры и точки (свежий снег)
        if (n1 < 0.35) ch = '·';
        else if (n1 < 0.65) ch = "'";
        else if (n1 < 0.85) ch = '.';
        else ch = '*';
        base = [255, 255, 255];
    } else if (depthRow === 1) {
        if (n1 < 0.35) ch = '*';
        else if (n1 < 0.7) ch = '·';
        else if (n1 < 0.9) ch = "'";
        else ch = '.';
        base = [248, 252, 255];
    } else if (u < 0.12) {
        if (n1 < 0.55) ch = '░';
        else if (n1 < 0.85) ch = '·';
        else ch = '*';
        base = [238, 246, 255];
    } else if (u < 0.25) {
        ch = n1 < 0.7 ? '░' : '▒';
        base = [226, 238, 253];
    } else if (u < 0.40) {
        if (n1 < 0.55) ch = '▒';
        else if (n1 < 0.85) ch = '░';
        else ch = '*';
        base = [210, 226, 248];
    } else if (u < 0.55) {
        ch = n1 < 0.6 ? '▒' : '▓';
        base = [190, 210, 242];
    } else if (u < 0.70) {
        if (n1 < 0.5) ch = '▓';
        else if (n1 < 0.82) ch = '▒';
        else ch = '#';
        base = [168, 192, 230];
    } else if (u < 0.85) {
        if (n1 < 0.5) ch = '▓';
        else if (n1 < 0.85) ch = '#';
        else ch = '▒';
        base = [142, 170, 214];
    } else {
        if (n1 < 0.45) ch = '#';
        else if (n1 < 0.85) ch = '@';
        else ch = '▓';
        base = [118, 146, 192];
    }

    // Модуляция яркости слоя (задний слой тусклее)
    const b = 0.50 + 0.50 * brightness; // 0.62 → 0.81, 1.00 → 1.00
    let color = [
        Math.round(base[0] * b),
        Math.round(base[1] * b),
        Math.round(base[2] * b),
    ];

    // Лёгкий шум цвета — «текстура»
    const jitter = Math.round((n2 - 0.5) * 10);
    color = color.map(v => clamp(v + jitter, 0, 255));

    return { ch, color };
}

// ---------------------------------------------------------------------------
//  UI: тост и «Поделиться»
// ---------------------------------------------------------------------------
function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('visible');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove('visible'), 2200);
}

async function copyToClipboard(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch {}
        document.body.removeChild(ta);
        return ok;
    }
}

function setupShare() {
    const btn = document.getElementById('share');
    if (!btn) return;
    btn.addEventListener('click', async () => {
        const url = window.location.href;
        if (navigator.share) {
            try {
                await navigator.share({ title: 'С Новым Годом!', url });
                return;
            } catch (e) {
                if (e.name === 'AbortError') return;
            }
        }
        const ok = await copyToClipboard(url);
        showToast(ok ? 'Ссылка скопирована!' : 'Не удалось скопировать');
    });
}

// ---------------------------------------------------------------------------
//  Загрузка APNG
// ---------------------------------------------------------------------------
function setupCard() {
    const img = document.getElementById('card');
    if (!img) return;
    if (img.complete && img.naturalWidth > 0) {
        img.classList.add('loaded');
    } else {
        img.addEventListener('load', () => img.classList.add('loaded'), { once: true });
        img.addEventListener('error', () => {
            img.classList.add('loaded');
            img.alt = 'Не удалось загрузить newyear.apng — проверь, что файл лежит рядом с index.html';
        }, { once: true });
    }
}

// ---------------------------------------------------------------------------
//  Главный цикл
// ---------------------------------------------------------------------------
const snow = { system: null, rafId: null, lastTs: 0 };

function loop(ts) {
    if (!snow.lastTs) snow.lastTs = ts;
    let dt = (ts - snow.lastTs) / 1000;
    snow.lastTs = ts;
    if (dt > 0.1) dt = 0.1;      // защита от «прыжков» после сворачивания таба

    snow.system.update(dt);
    snow.system.draw();
    snow.rafId = requestAnimationFrame(loop);
}

function init() {
    const snowCanvas = document.getElementById('snow');
    const driftsCanvas = document.getElementById('drifts');

    snow.system = new SnowSystem(snowCanvas);
    snow.system.resize();
    drawSnowdrifts(driftsCanvas);

    setupCard();
    setupShare();

    // Дебаунс ресайза
    let resizeTimer = null;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            snow.system.resize();
            drawSnowdrifts(driftsCanvas);
        }, 150);
    });

    // Перерисовка при смене ориентации
    window.addEventListener('orientationchange', () => {
        setTimeout(() => {
            snow.system.resize();
            drawSnowdrifts(driftsCanvas);
        }, 250);
    });

    // Уважаем reduced-motion
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!prefersReduced) {
        snow.rafId = requestAnimationFrame(loop);
    } else {
        // Статичная картинка: только рисуем начальный кадр снега
        snow.system.update(0);
        snow.system.draw();
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}