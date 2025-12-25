const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

let game;

// Factions
const FACTIONS = {
    green: { name: 'Swarm', color: '#4CAF50', spawnRate: 1400, speed: 180, hp: 25, damage: 6, radius: 10 },
    black: { name: 'Tank', color: '#333333', spawnRate: 4500, speed: 60, hp: 120, damage: 25, radius: 16 },
    red: { name: 'Aggro', color: '#f44336', spawnRate: 2500, speed: 120, hp: 45, damage: 18, radius: 12 },
    blue: { name: 'Balanced', color: '#2196F3', spawnRate: 3000, speed: 100, hp: 55, damage: 12, radius: 13 },
    yellow: { name: 'GlassCannon', color: '#FFEB3B', spawnRate: 2800, speed: 150, hp: 15, damage: 45, radius: 11 },
    purple: { name: 'Vampire', color: '#9C27B0', spawnRate: 3500, speed: 90, hp: 70, damage: 12, radius: 14, lifesteal: true },
    orange: { name: 'Kamikaze', color: '#FF9800', spawnRate: 2200, speed: 230, hp: 10, damage: 90, radius: 9, suicide: true },
    cyan: { name: 'Sniper', color: '#00BCD4', spawnRate: 3800, speed: 85, hp: 35, damage: 55, radius: 12, rangeMult: 2.2 }
};

// Maps with Obstacles
const MAPS = {
    four_corners: {
        slots: 4,
        getPositions: (w, h) => [
            { x: 100, y: 100 }, { x: w - 100, y: 100 },
            { x: 100, y: h - 100 }, { x: w - 100, y: h - 100 }
        ],
        getObstacles: (w, h) => [
            { x: w / 2 - 50, y: h / 2 - 50, w: 100, h: 100 } // Center block
        ]
    },
    duel: {
        slots: 2,
        getPositions: (w, h) => [
            { x: w / 2, y: 100 }, { x: w / 2, y: h - 100 }
        ],
        getObstacles: (w, h) => [
            { x: w / 4, y: h / 2 - 10, w: w / 2, h: 20 } // Horizontal wall in middle
        ]
    },
    hexagon: {
        slots: 6,
        getPositions: (w, h) => {
            const positions = [];
            const r = Math.min(w, h) / 2 - 80;
            const cx = w / 2, cy = h / 2;
            for (let i = 0; i < 6; i++) {
                const ang = i * (Math.PI / 3);
                positions.push({ x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r });
            }
            return positions;
        },
        getObstacles: (w, h) => [] // Open field
    }
};

class Game {
    constructor() {
        this.resize();
        window.addEventListener('resize', () => this.resize());

        this.state = 'MENU'; // MENU, PLAYING, PAUSED, GAMEOVER, PLACING_OUTPOST
        this.bases = [];
        this.outposts = [];
        this.units = [];
        this.projectiles = [];
        this.obstacles = [];

        this.playerColor = null;
        this.selectedMap = 'four_corners';
        this.playerCommand = null;
        this.lastTime = 0;

        this.setupUI();
        this.setupInput();
    }

    resize() {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
    }

    setupUI() {
        document.querySelectorAll('.map-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.map-btn').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
                this.selectedMap = btn.dataset.map;
            });
        });

        document.querySelectorAll('.card').forEach(card => {
            card.addEventListener('click', () => {
                const color = card.dataset.color;
                this.startGame(color);
            });
        });

        document.getElementById('pause-btn').addEventListener('click', () => this.togglePause());
        document.getElementById('resume-btn').addEventListener('click', () => this.togglePause());
        document.getElementById('restart-pause-btn').addEventListener('click', () => this.resetGame());

        const quit = () => {
            document.getElementById('game-over-screen').classList.add('hidden');
            document.getElementById('pause-menu').classList.add('hidden');
            document.getElementById('hud').classList.add('hidden');
            document.getElementById('selection-screen').classList.remove('hidden');
            document.getElementById('pause-btn').classList.add('hidden');
            this.state = 'MENU';
        };
        document.getElementById('quit-btn').addEventListener('click', quit);
        document.getElementById('restart-btn').addEventListener('click', () => this.resetGame());

        document.getElementById('buy-unit-btn').addEventListener('click', () => this.playerShopAction('BUY_UNIT'));
        document.getElementById('upg-speed-btn').addEventListener('click', () => this.playerShopAction('UPG_SPEED'));
        document.getElementById('upg-power-btn').addEventListener('click', () => this.playerShopAction('UPG_POWER'));
        document.getElementById('build-outpost-btn').addEventListener('click', () => this.startOutpostPlacement());
    }

    startOutpostPlacement() {
        if (this.state !== 'PLAYING') return;
        const playerBase = this.bases.find(b => b.isPlayer);
        if (!playerBase || playerBase.gold < 500) return;

        this.state = 'PLACING_OUTPOST';
        canvas.style.cursor = 'crosshair';
    }

    playerShopAction(action) {
        if (this.state !== 'PLAYING') return;
        const playerBase = this.bases.find(b => b.isPlayer);
        if (!playerBase) return;
        playerBase.tryShopAction(action, this.units);
        this.updateHUD();
    }

    resetGame() {
        document.getElementById('game-over-screen').classList.add('hidden');
        document.getElementById('pause-menu').classList.add('hidden');
        this.startGame(this.playerColor);
    }

    togglePause() {
        if (this.state === 'PLAYING' || this.state === 'PLACING_OUTPOST') {
            this.savedState = this.state;
            this.state = 'PAUSED';
            document.getElementById('pause-menu').classList.remove('hidden');
        } else if (this.state === 'PAUSED') {
            this.state = this.savedState || 'PLAYING';
            document.getElementById('pause-menu').classList.add('hidden');
            this.lastTime = performance.now();
            requestAnimationFrame((ts) => this.loop(ts));
        }
    }

    setupInput() {
        const handleInput = (e) => {
            if (this.state !== 'PLAYING' && this.state !== 'PLACING_OUTPOST') return;
            if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;
            e.preventDefault();

            let x, y;
            if (e.changedTouches) {
                x = e.changedTouches[0].clientX;
                y = e.changedTouches[0].clientY;
            } else {
                x = e.clientX;
                y = e.clientY;
            }

            if (this.state === 'PLACING_OUTPOST') {
                this.placeOutpost(x, y);
            } else {
                this.handleCommand(x, y);
            }
        };

        canvas.addEventListener('mousedown', handleInput);
        canvas.addEventListener('touchstart', handleInput, { passive: false });
    }

    placeOutpost(x, y) {
        const playerBase = this.bases.find(b => b.isPlayer);
        if (playerBase && playerBase.gold >= 500) {
            playerBase.gold -= 500;
            this.outposts.push(new Outpost(x, y, playerBase.colorKey, true, playerBase));
        }
        this.state = 'PLAYING';
        canvas.style.cursor = 'default';
        this.updateHUD();
    }

    handleCommand(x, y) {
        let clickedTarget = null;

        // Check bases
        for (let b of this.bases) {
            if (b.isPlayer) continue;
            const dx = x - b.x; const dy = y - b.y;
            if (dx * dx + dy * dy < b.radius * b.radius + 100) { clickedTarget = b; break; }
        }
        // Check outposts
        if (!clickedTarget) {
            for (let o of this.outposts) {
                if (o.isPlayer) continue;
                const dx = x - o.x; const dy = y - o.y;
                if (dx * dx + dy * dy < o.radius * o.radius + 100) { clickedTarget = o; break; }
            }
        }
        // Check units
        if (!clickedTarget) {
            for (let u of this.units) {
                if (u.colorKey === this.playerColor) continue;
                const dx = x - u.x; const dy = y - u.y;
                if (dx * dx + dy * dy < (u.radius + 15) ** 2) { clickedTarget = u; break; }
            }
        }

        if (clickedTarget) {
            this.playerCommand = { type: 'ATTACK', target: clickedTarget, x: clickedTarget.x, y: clickedTarget.y };
        } else {
            this.playerCommand = { type: 'MOVE', x: x, y: y };
        }

        // Emit to server
        if (socket && this.matchPlayers) {
            // We strip target object ref, just send coords/type
            const cmd = {
                type: this.playerCommand.type,
                x: this.playerCommand.x,
                y: this.playerCommand.y
            };
            socket.emit('game_command', cmd);
        }
    }

    startGame(playerColor) {
        this.playerColor = playerColor;
        this.state = 'PLAYING';
        this.playerCommand = null;

        document.getElementById('selection-screen').classList.add('hidden');
        document.getElementById('hud').classList.remove('hidden');
        document.getElementById('pause-btn').classList.remove('hidden');

        this.initWorld();
        this.lastTime = performance.now();
        requestAnimationFrame((ts) => this.loop(ts));
    }

    initWorld() {
        this.bases = [];
        this.outposts = [];
        this.units = [];
        this.projectiles = [];
        this.obstacles = [];

        const mapConfig = MAPS[this.selectedMap];
        const positions = mapConfig.getPositions(canvas.width, canvas.height);

        if (mapConfig.getObstacles) {
            mapConfig.getObstacles(canvas.width, canvas.height).forEach(o => {
                this.obstacles.push(new Obstacle(o.x, o.y, o.w, o.h));
            });
        }

        const otherFactions = Object.keys(FACTIONS).filter(k => k !== this.playerColor);
        otherFactions.sort(() => Math.random() - 0.5);

        const activeFactions = [this.playerColor, ...otherFactions.slice(0, mapConfig.slots - 1)];

        for (let i = 0; i < positions.length; i++) {
            const pos = positions[i];
            const colorKey = activeFactions[i];
            const isPlayer = (colorKey === this.playerColor);
            this.bases.push(new Base(pos.x, pos.y, colorKey, isPlayer));
        }
    }

    loop(timestamp) {
        if (this.state !== 'PLAYING' && this.state !== 'PLACING_OUTPOST') return;

        const dt = (timestamp - this.lastTime) / 1000;
        this.lastTime = timestamp;
        const safeDt = Math.min(dt, 0.1);

        if (this.state === 'PLAYING') {
            this.update(safeDt);
        }
        this.draw();

        requestAnimationFrame((ts) => this.loop(ts));
    }

    update(dt) {
        this.bases.forEach(base => base.update(dt, this.units, this.projectiles, this.outposts, this.bases));

        this.outposts.forEach(op => op.update(dt, this.units, this.projectiles));
        this.outposts = this.outposts.filter(op => op.hp > 0);

        this.units.forEach(unit => unit.update(dt, this.bases, this.outposts, this.units, this.obstacles));
        this.units = this.units.filter(u => u.hp > 0);

        this.projectiles.forEach(p => p.update(dt, this.obstacles));
        this.projectiles = this.projectiles.filter(p => p.active);

        this.bases = this.bases.filter(b => b.hp > 0);

        const playerBase = this.bases.find(b => b.isPlayer);
        if (!playerBase) {
            this.gameOver(false);
        } else {
            const enemies = this.bases.filter(b => !b.isPlayer);
            if (enemies.length === 0) {
                this.gameOver(true);
            }
        }

        this.updateHUD();
    }

    draw() {
        ctx.fillStyle = '#222';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        this.obstacles.forEach(o => o.draw(ctx));
        this.outposts.forEach(o => o.draw(ctx));
        this.bases.forEach(base => base.draw(ctx));
        this.units.forEach(unit => unit.draw(ctx));
        this.projectiles.forEach(p => p.draw(ctx));

        if (this.playerCommand && this.state === 'PLAYING') {
            // ... (Draw command logic same as before)
            ctx.strokeStyle = (this.playerCommand.type === 'ATTACK') ? 'red' : '#0f0';
            ctx.lineWidth = 2;
            ctx.beginPath();
            let tx, ty;
            if (this.playerCommand.type === 'ATTACK' && this.playerCommand.target) {
                tx = this.playerCommand.target.x;
                ty = this.playerCommand.target.y;
                if (this.playerCommand.target.hp <= 0) this.playerCommand = null;
            } else {
                tx = this.playerCommand.x;
                ty = this.playerCommand.y;
            }
            if (tx) {
                ctx.moveTo(tx - 10, ty); ctx.lineTo(tx + 10, ty);
                ctx.moveTo(tx, ty - 10); ctx.lineTo(tx, ty + 10);
                ctx.stroke();
                if (this.playerCommand && this.playerCommand.type === 'MOVE') { ctx.beginPath(); ctx.arc(tx, ty, 15, 0, Math.PI * 2); ctx.stroke(); }
            }
        }

        if (this.state === 'PLACING_OUTPOST') {
            ctx.fillStyle = 'white';
            ctx.font = '20px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText("Click to Place Outpost", canvas.width / 2, 50);
        }
    }

    updateHUD() {
        const playerBase = this.bases.find(b => b.isPlayer);
        if (playerBase) {
            document.getElementById('player-hp').innerText = Math.floor(playerBase.hp);
            document.getElementById('player-gold').innerText = Math.floor(playerBase.gold);

            this.setBtnState('buy-unit-btn', playerBase.gold >= 50);
            this.setBtnState('upg-speed-btn', playerBase.gold >= 200);
            this.setBtnState('upg-power-btn', playerBase.gold >= 300);
            this.setBtnState('build-outpost-btn', playerBase.gold >= 500);
        }
        const enemyCount = this.bases.filter(b => !b.isPlayer).length;
        document.getElementById('enemy-count').innerText = enemyCount;
    }

    setBtnState(id, enabled) {
        const btn = document.getElementById(id);
        if (btn) {
            btn.disabled = !enabled;
            btn.style.opacity = enabled ? 1 : 0.5;
        }
    }

    gameOver(won) {
        this.state = 'GAMEOVER';
        const modal = document.getElementById('game-over-screen');
        const title = document.getElementById('game-result-title');
        modal.classList.remove('hidden');
        document.getElementById('hud').classList.add('hidden');
        document.getElementById('pause-btn').classList.add('hidden');
        title.innerText = won ? 'VICTORY' : 'DEFEAT';
        title.style.color = won ? '#4CAF50' : '#f44336';
    }
}

class Obstacle {
    constructor(x, y, w, h) {
        this.x = x; this.y = y; this.w = w; this.h = h;
    }
    draw(ctx) {
        ctx.fillStyle = '#666'; ctx.fillRect(this.x, this.y, this.w, this.h);
        ctx.strokeStyle = '#888'; ctx.strokeRect(this.x, this.y, this.w, this.h);
    }
}

class Base {
    constructor(x, y, colorKey, isPlayer) {
        this.x = x; this.y = y;
        this.colorKey = colorKey; this.isPlayer = isPlayer;
        this.stats = { ...FACTIONS[colorKey] }; // mutable copy of stats
        this.hp = 100; this.maxHp = 100;
        this.radius = 35;
        this.spawnTimer = 0;
        this.gold = 0;
        this.goldTimer = 0;
        this.shootTimer = 0;
        this.shootCooldown = 1.2; // Nerfed from 1.0 (Balance)
        this.shootRange = 250;
    }

    update(dt, units, projectiles, outposts, bases) {
        this.spawnTimer += dt * 1000;
        if (this.spawnTimer >= this.stats.spawnRate) {
            this.spawnTimer = 0;
            this.spawnUnit(units);
        }
        this.goldTimer += dt;
        if (this.goldTimer >= 1.0) {
            this.goldTimer = 0;
            this.gold += 10;
            if (!this.isPlayer) this.aiShop(units, outposts, bases);
        }
        this.shootTimer += dt;
        if (this.shootTimer >= this.shootCooldown) {
            this.shootTimer = 0;
            this.shoot(units, projectiles);
        }
    }

    shoot(units, projectiles) {
        let nearest = null;
        let minD = this.shootRange * this.shootRange;
        for (let u of units) {
            if (u.colorKey !== this.colorKey) {
                const d = (u.x - this.x) ** 2 + (u.y - this.y) ** 2;
                if (d < minD) { minD = d; nearest = u; }
            }
        }
        if (nearest) {
            projectiles.push(new Projectile(this.x, this.y, nearest, this.colorKey, 15));
        }
    }

    tryShopAction(action, units, outposts) {
        if (action === 'BUY_UNIT' && this.gold >= 50) {
            this.gold -= 50; this.spawnUnit(units);
        }
        else if (action === 'UPG_SPEED' && this.gold >= 200) {
            this.gold -= 200; this.stats.spawnRate *= 0.9;
        }
        else if (action === 'UPG_POWER' && this.gold >= 300) {
            this.gold -= 300; this.stats.damage = Math.ceil(this.stats.damage * 1.1); this.stats.hp = Math.ceil(this.stats.hp * 1.1);
        }
    }

    buildOutpost(outposts) {
        if (this.gold >= 500) {
            this.gold -= 500;
            // Build in direction of enemy?
            const angle = Math.random() * Math.PI * 2;
            const dist = 100 + Math.random() * 100;
            const ox = Math.max(50, Math.min(canvas.width - 50, this.x + Math.cos(angle) * dist));
            const oy = Math.max(50, Math.min(canvas.height - 50, this.y + Math.sin(angle) * dist));

            outposts.push(new Outpost(ox, oy, this.colorKey, this.isPlayer, this));
        }
    }

    aiShop(units, outposts, bases) {
        // Advanced AI
        const enemyCount = units.filter(u => u.colorKey !== this.colorKey).length;
        const myCount = units.filter(u => u.colorKey === this.colorKey).length;

        let desireOutpost = (this.gold >= 500 && Math.random() < 0.3); // 30% chance if rich

        if (desireOutpost) {
            this.buildOutpost(outposts);
        } else {
            if (this.gold >= 300 && Math.random() < 0.4) this.tryShopAction('UPG_POWER', units);
            else if (this.gold >= 200 && Math.random() < 0.4) this.tryShopAction('UPG_SPEED', units);
            else if (this.gold >= 50) this.tryShopAction('BUY_UNIT', units);
        }
    }

    spawnUnit(units) {
        // Performance Cap: Limit total units to 300 to prevent freeze
        if (units.length > 300) return;

        const angle = Math.random() * Math.PI * 2;
        const dist = this.radius + 15;
        const sx = this.x + Math.cos(angle) * dist;
        const sy = this.y + Math.sin(angle) * dist;
        units.push(new Unit(sx, sy, this.colorKey, this.stats, this.isPlayer, this));
    }

    takeDamage(amount) {
        this.hp -= amount;
        if (this.hp <= 0 && this.killerRef) {
            // Reward killer base
            this.killerRef.addGold(500);
        }
    }

    addGold(amount) { this.gold += amount; }

    draw(ctx) {
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.fillStyle = this.stats.color; ctx.fill();
        ctx.lineWidth = 4; ctx.strokeStyle = this.isPlayer ? '#FFD700' : '#fff'; ctx.stroke();

        const hpPct = Math.max(0, this.hp / this.maxHp);
        ctx.fillStyle = 'red'; ctx.fillRect(this.x - 40, this.y - 50, 80, 8);
        ctx.fillStyle = '#0f0'; ctx.fillRect(this.x - 40, this.y - 50, 80 * hpPct, 8);

        ctx.fillStyle = '#fff'; ctx.font = '14px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(this.isPlayer ? "YOU" : "", this.x, this.y + 5);
    }
}

class Outpost {
    constructor(x, y, colorKey, isPlayer, ownerBase) {
        this.x = x; this.y = y; this.colorKey = colorKey; this.isPlayer = isPlayer;
        this.ownerBase = ownerBase;
        this.hp = 50; this.maxHp = 50;
        this.radius = 20;
        this.shootTimer = 0;
        this.shootCooldown = 1.5;
        this.shootRange = 200;
        this.color = FACTIONS[colorKey].color;
    }

    update(dt, units, projectiles) {
        this.shootTimer += dt;
        if (this.shootTimer >= this.shootCooldown) {
            this.shootTimer = 0;
            let nearest = null; let minD = this.shootRange ** 2;
            for (let u of units) {
                if (u.colorKey !== this.colorKey) {
                    const d = (u.x - this.x) ** 2 + (u.y - this.y) ** 2;
                    if (d < minD) { minD = d; nearest = u; }
                }
            }
            if (nearest) projectiles.push(new Projectile(this.x, this.y, nearest, this.colorKey, 8)); // Less damage
        }
    }

    takeDamage(amount) {
        this.hp -= amount;
        if (this.hp <= 0 && this.ownerBase && arguments[1]) {
            // if passed killer ref, reward? For now simplified.
        }
    }

    draw(ctx) {
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.fillStyle = this.color; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();

        // HP mini
        const hpPct = Math.max(0, this.hp / this.maxHp);
        ctx.fillStyle = 'red'; ctx.fillRect(this.x - 15, this.y - 30, 30, 4);
        ctx.fillStyle = '#0f0'; ctx.fillRect(this.x - 15, this.y - 30, 30 * hpPct, 4);
    }
}

class Unit {
    processCommand(cmd) {
        if (cmd.type === 'ATTACK' && cmd.target && cmd.target.hp > 0) this.target = cmd.target;
        else if (cmd.type === 'MOVE') {
            const dist = Math.hypot(cmd.x - this.x, cmd.y - this.y);
            if (dist < 30) this.target = null;
            else this.target = { x: cmd.x, y: cmd.y, radius: 0, hp: 999 };
        }
    }

    update(dt, bases, outposts, units, obstacles) {
        // Player Command Logic (Local)
        if (this.isPlayerOwned && game.playerCommand) {
            const cmd = game.playerCommand;
            this.processCommand(cmd);
        }
        // Remote Command Logic
        else if (!this.isPlayerOwned && game.factionCommands && game.factionCommands[this.colorKey]) {
            const cmd = game.factionCommands[this.colorKey];
            this.processCommand(cmd);
        }

        const isForceMove = ((this.isPlayerOwned || (game.matchPlayers && game.factionCommands && game.factionCommands[this.colorKey])) && this.target && this.target.hp === 999);
        if (!isForceMove) {
            if (!this.target || this.target.hp <= 0 || this.target.hp === 999) {
                this.findTarget(bases, outposts, units);
            }
        }

        if (this.target) {
            const dx = this.target.x - this.x;
            const dy = this.target.y - this.y;
            const dist = Math.hypot(dx, dy);

            if (dist > 0) {
                // Obstacle Collision Check 
                // Simplified: if wall between, maybe get stuck or slide. 
                // Real pathfinding is hard, let's just do "bounce off walls" during move.

                const moveDist = this.speed * dt;
                let rangeMult = this.stats.rangeMult || 1.0;
                let attackRange = (this.radius + (this.target.radius || 10) + 5) * rangeMult;

                if (dist <= attackRange && this.target.hp !== 999) {
                    if (this.attackCooldown <= 0) {
                        if (typeof this.target.takeDamage === 'function') {
                            if (this.stats.suicide) { this.target.takeDamage(this.damage, this.ownerBase); this.hp = 0; return; }

                            this.target.takeDamage(this.damage, this.ownerBase);

                            // Kill Reward Check
                            if (this.target.hp <= 0) {
                                let reward = 50;
                                if (this.target instanceof Base) reward = 500;
                                else if (this.target instanceof Outpost) reward = 200;

                                if (this.ownerBase) this.ownerBase.addGold(reward);
                            }

                            if (this.stats.lifesteal) this.hp = Math.min(this.hp + 5, this.stats.hp);
                            this.attackCooldown = 0.5;
                        }
                    }
                } else {
                    let nx = this.x + (dx / dist) * moveDist;
                    let ny = this.y + (dy / dist) * moveDist;

                    // Check Wall Collision
                    let collided = false;
                    for (let o of obstacles) {
                        if (nx + this.radius > o.x && nx - this.radius < o.x + o.w &&
                            ny + this.radius > o.y && ny - this.radius < o.y + o.h) {
                            collided = true;
                            // Simple slide: try X only, then Y only
                            if (this.y + this.radius <= o.y || this.y - this.radius >= o.y + o.h) {
                                // Y is safe, move X blocked? No, this logic is tricky. 
                                // Let's just block movement.
                            }
                            break;
                        }
                    }

                    if (!collided) {
                        this.x = nx; this.y = ny;
                    }
                }
            }
        }

        if (this.attackCooldown > 0) this.attackCooldown -= dt;
        this.applySeparation(units);
    }

    applySeparation(units) {
        const spread = 0.5;
        // Optimization: Don't check every unit against every unit every frame.
        // Check a random subset or use spatial partition (too complex for now).
        // Simple stochastic: check 10 random units + ones close in array?
        // Or just skip 80% of checks?

        let checked = 0;
        const limit = 20; // Only react to max 20 neighbors per frame to save CPU

        for (let i = 0; i < units.length; i++) {
            // Random skip to distribute checks over frames
            if (Math.random() > 0.2) continue;

            const u = units[i];
            if (u === this) continue;

            const dx = this.x - u.x;
            const dy = this.y - u.y;

            // Fast bounding box check
            if (Math.abs(dx) > 30 || Math.abs(dy) > 30) continue;

            const distSq = dx * dx + dy * dy;
            const minDist = this.radius + u.radius;

            if (distSq < minDist * minDist && distSq > 0.001) { // 0.001 to avoid div by zero
                const dist = Math.sqrt(distSq);
                const push = (minDist - dist) * spread;

                // Cap push to avoid explosion
                const pushX = (dx / dist) * push;
                const pushY = (dy / dist) * push;

                this.x += pushX;
                this.y += pushY;

                checked++;
                if (checked > limit) break;
            }
        }
    }

    findTarget(bases, outposts, units) {
        let closest = null; let closestDist = Infinity;
        let cx = this.x; let cy = this.y;

        for (let i = 0; i < bases.length; i++) {
            const t = bases[i];
            if (t.colorKey === this.colorKey) continue;
            const d = (t.x - cx) ** 2 + (t.y - cy) ** 2;
            if (d < closestDist) { closestDist = d; closest = t; }
        }
        for (let i = 0; i < outposts.length; i++) {
            const t = outposts[i];
            if (t.colorKey === this.colorKey) continue;
            const d = (t.x - cx) ** 2 + (t.y - cy) ** 2;
            if (d < closestDist) { closestDist = d; closest = t; }
        }
        for (let i = 0; i < units.length; i++) {
            const t = units[i];
            if (t.colorKey === this.colorKey) continue;
            const d = (t.x - cx) ** 2 + (t.y - cy) ** 2;
            if (d < closestDist) { closestDist = d; closest = t; }
        }
        this.target = closest;
    }

    takeDamage(amount, attackerBase) {
        this.hp -= amount;
        // Kill credit ref? 
        if (this.hp <= 0 && attackerBase) {
            // Handled in attacker logic for simplicity or passed here
        }
    }

    draw(ctx) {
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.fillStyle = this.color; ctx.fill();
        const hpPct = Math.max(0, this.hp / this.stats.hp);
        ctx.fillStyle = 'red'; ctx.fillRect(this.x - 10, this.y - this.radius - 8, 20, 4);
        ctx.fillStyle = '#0f0'; ctx.fillRect(this.x - 10, this.y - this.radius - 8, 20 * hpPct, 4);
    }
}

class Projectile {
    constructor(x, y, target, colorKey, damage) {
        this.x = x; this.y = y; this.target = target;
        this.colorKey = colorKey; this.speed = 400; this.damage = damage; this.active = true;
    }

    update(dt, obstacles) {
        if (!this.target || this.target.hp <= 0) { this.active = false; return; }
        const dx = this.target.x - this.x;
        const dy = this.target.y - this.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist < 10) {
            this.target.takeDamage(this.damage);
            this.active = false;
        } else {
            const move = this.speed * dt;
            const nx = this.x + (dx / dist) * move;
            const ny = this.y + (dy / dist) * move;

            // Wall collision for projectile?
            for (let o of obstacles) {
                if (nx > o.x && nx < o.x + o.w && ny > o.y && ny < o.y + o.h) {
                    this.active = false; // hit wall
                    return;
                }
            }

            this.x = nx; this.y = ny;
        }
    }

    draw(ctx) {
        ctx.beginPath(); ctx.arc(this.x, this.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = 'white'; ctx.fill();
    }
}

game = new Game();
