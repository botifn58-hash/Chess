const { Chess } = await import('https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm');

const STORE = 'chessBotFriends.v1';
const defaults = {
  elo: 1000, coins: 500, xp: 0, mode: 'bot', color: 'w', bot: 4,
  equippedSet: 'classic', ownedSets: ['classic'], theme: 'dark', language: 'de',
  sound: true, music: false, showCoins: true, inventory: {}, active: {},
  devLog: [], stats: { wins: 0, losses: 0, draws: 0, history: [] }
};
function loadState() {
  try {
    const old = JSON.parse(localStorage.getItem(STORE) || '{}');
    const owned = Array.isArray(old.ownedSets) ? old.ownedSets : ['classic'];
    // Migrate old board/piece inventory into complete matched sets; old purchases aren't lost.
    for (const id of (old.ownedBoards || [])) if ((old.ownedPieces || []).includes(id) && !owned.includes(id)) owned.push(id);
    const equipped = old.equippedSet || ((old.board && old.board === old.pieces) ? old.board : 'classic');
    if (!owned.includes(equipped)) owned.push(equipped);
    return { ...defaults, ...old, equippedSet: equipped, ownedSets: owned,
      inventory: old.inventory || {}, active: old.active || {}, devLog: old.devLog || [],
      stats: { ...defaults.stats, ...(old.stats || {}), history: old.stats?.history || [] } };
  } catch { return structuredClone(defaults); }
}
const state = loadState();
const $ = selector => document.querySelector(selector);
const main = $('#main');
const bots = [
  ['Easy',200,'Einsteigerstufe; übersieht gelegentlich einfache Taktiken.'],
  ['Beginner',400,'Grundlegende Züge und einfache Angriffe.'],
  ['Rookie',600,'Sucht Figurenangriffe und schützt Material.'],
  ['Amateur',800,'Solide Grundkenntnisse mit gelegentlichen Fehlern.'],
  ['Intermediate',1000,'Berechnet kurze Varianten und entwickelt Figuren.'],
  ['Advanced',1200,'Achtet auf Taktik und Königssicherheit.'],
  ['Expert',1400,'Starke Kandidatenzüge und solide Verteidigung.'],
  ['Master',1600,'Starkes Positions- und Taktikspiel.'],
  ['International Master',1800,'Sehr starke Berechnung und Spielverständnis.'],
  ['Grandmaster',2000,'Schwierigste lokale Stufe, prüft mehrere Varianten.']
];
// Each listing is one indivisible board + white-piece + black-piece visual set.
const sets = [
  ['classic','Klassisch',0,'#ead7b3','#956b47','#f8fafc','#101827'],
  ['ocean','Ozean',150,'#d7f4f4','#167d91','#f1fdff','#17313c'],
  ['forest','Wald',200,'#e5f0d7','#557746','#f7fff0','#183522'],
  ['rose','Rosé',250,'#ffe0e8','#bb6478','#fff5f6','#4c202b'],
  ['night','Mitternacht',300,'#bfc9e3','#424267','#edf2ff','#12142a'],
  ['gold','Gold',400,'#fff0bd','#bd8738','#fff4ba','#6f3f11'],
  ['marble','Marmor',450,'#f1f3f4','#53616d','#ffffff','#242c34'],
  ['carbon','Carbon',500,'#d6d8d9','#3c4248','#f8fafc','#111318'],
  ['sunset','Sonnenuntergang',550,'#ffe2b7','#9e4264','#fff0d6','#441d39'],
  ['ice','Eis',550,'#eafaff','#588aaa','#ffffff','#1b3954'],
  ['emerald','Smaragd',600,'#e3f3d9','#247353','#f2fff5','#12392d']
];
const potions = [{minutes:5,bonus:10,price:100},{minutes:15,bonus:15,price:250},{minutes:30,bonus:20,price:450},{minutes:60,bonus:30,price:800}];
const glyph = {w:{k:'♔',q:'♕',r:'♖',b:'♗',n:'♘',p:'♙'},b:{k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟'}};
const xpLevel = xp => Math.floor(Math.max(0,xp)/500)+1;
let game = new Chess(), selected = null, promoting = null, ended = false, botBusy = false;
let history = [], viewPly = 0, clocks = {w:900,b:900}, clockInterval = null, toastTimeout = null;

function persist() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); }
  catch (error) { console.error(error); toast('Speichern fehlgeschlagen: Gerätespeicher nicht verfügbar.'); }
  updateHeader();
}
function updateHeader() {
  $('#eloValue').textContent = Number(state.elo).toLocaleString('de-DE');
  $('#coinValue').textContent = Number(state.coins).toLocaleString('de-DE');
  $('#xpValue') && ($('#xpValue').textContent = Number(state.xp || 0).toLocaleString('de-DE'));
  $('#levelValue') && ($('#levelValue').textContent = xpLevel(state.xp || 0));
  if ($('#coinBalance')) $('#coinBalance').hidden = !state.showCoins;
  document.body.classList.toggle('light-theme', state.theme === 'light');
  renderTimers();
}
function toast(message) {
  const el = $('#toast'); if (!el) return;
  el.textContent = message; el.classList.add('show'); clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => el.classList.remove('show'), 2400);
}
function safe(text) { return String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function render(html) { main.innerHTML = html; window.scrollTo({top:0,behavior:'smooth'}); }
function setMode(mode) { state.mode=mode; persist(); menu(); }
function setBot(value) { state.bot=Math.max(0,Math.min(9,Number(value)||0)); persist(); menu(); }
function setColor(color) { state.color=color; persist(); }
function currentSet() { return sets.find(x=>x[0]===state.equippedSet) || sets[0]; }

function menu() {
  render(`<div class="hero"><h1>Chess Bot and Friends</h1><p>Spiele gegen den Bot oder einen Freund</p></div>
  <section class="panel setup"><h2 class="panel-title">Spiel einstellen</h2>
    <div class="mode-row"><button class="btn ${state.mode==='bot'?'gold':'selected'}" onclick="app.mode('bot')">Gegen den Bot</button><button class="btn ${state.mode==='friend'?'gold':'selected'}" onclick="app.mode('friend')">Mit einem Freund</button></div>
    ${state.mode==='bot'?`<div class="setup-row"><label for="botChoice">Schwierigkeit</label><select class="select" id="botChoice" onchange="app.bot(this.value)">${bots.map((b,i)=>`<option value="${i}" ${Number(state.bot)===i?'selected':''}>${b[0]} · ${b[1]} Elo</option>`).join('')}</select></div><p class="muted" style="text-align:center">${bots[state.bot][2]}</p>`:'<p class="muted" style="text-align:center">Zwei Personen spielen abwechselnd; das Brett dreht sich für den nächsten Spieler.</p>'}
    <div class="setup-row"><label for="colorChoice">Deine Farbe</label><select id="colorChoice" class="select" onchange="app.color(this.value)"><option value="w" ${state.color==='w'?'selected':''}>Weiß</option><option value="b" ${state.color==='b'?'selected':''}>Schwarz</option></select></div>
    <div class="setup-row"><label>Aktives Set</label><strong class="gold-text">${safe(currentSet()[1])}</strong><button class="btn" onclick="app.shop()">Im Shop ändern</button></div>
    <div class="setup-row"><label for="themeChoice">Design</label><select id="themeChoice" class="select" onchange="app.theme(this.value)"><option value="dark" ${state.theme==='dark'?'selected':''}>Dunkel</option><option value="light" ${state.theme==='light'?'selected':''}>Hell</option></select></div>
    <div class="actions"><button class="btn gold" onclick="app.start()">Spiel starten</button><button class="btn" onclick="app.inventory()">Inventar</button><button class="btn" onclick="app.profile()">Profil</button></div>
  </section>`);
}
function start() {
  game = new Chess(); history=[]; viewPly=0; selected=null; promoting=null; ended=false; botBusy=false;
  clocks={w:900,b:900};
  render(`<section class="game-screen"><div class="game-top"><div class="turn-banner" id="turnBanner"></div><div class="chess-clocks"><div class="clock-card" id="clockW"><span>Weiß</span><strong id="timeW">15:00</strong></div><div class="clock-card" id="clockB"><span>Schwarz</span><strong id="timeB">15:00</strong></div></div></div>
    <div class="board" id="board" aria-label="Schachbrett"></div><div class="game-controls"><button class="btn" onclick="app.menu()">Menü</button><button class="btn" id="previousMove" onclick="app.navigate(-1)">◀ Zurück</button><button class="btn" id="nextMove" onclick="app.navigate(1)">Weiter ▶</button></div><div id="moveList" class="move-list"></div></section>`);
  drawBoard(); clearInterval(clockInterval); clockInterval=setInterval(tickClock,1000);
  if (state.mode==='bot' && state.color==='b') setTimeout(botMove,350);
}
function positionAt(ply) {
  const pos=new Chess();
  for (const move of history.slice(0,ply)) pos.move({from:move.from,to:move.to,promotion:move.promotion||'q'});
  return pos;
}
function drawBoard() {
  const el=$('#board'); if(!el)return;
  const pos=viewPly===history.length?game:positionAt(viewPly);
  const set=currentSet(), turn=pos.turn();
  const rotated=(state.mode==='friend'&&turn==='b')||(state.mode==='bot'&&state.color==='b');
  el.replaceChildren(); el.className='board'+(rotated?' rotated':'');
  const matrix=pos.board(), last=history[viewPly-1], kingInCheck=pos.isCheck();
  for(let dr=0;dr<8;dr++) for(let dc=0;dc<8;dc++) {
    const r=rotated?7-dr:dr,c=rotated?7-dc:dc,square='abcdefgh'[c]+(8-r),piece=matrix[r][c];
    const cell=document.createElement('button'); cell.type='button'; cell.className='cell '+((r+c)%2?'dark':'light'); cell.setAttribute('aria-label',`${square}${piece?`, ${piece.color==='w'?'weiße':'schwarze'} Figur`:''}`);
    if(square===selected)cell.classList.add('selected');
    if(last&&(square===last.from||square===last.to))cell.classList.add('last-move');
    if(selected && viewPly===history.length) {
      const valid=game.moves({square:selected,verbose:true}).find(m=>m.to===square);
      if(valid){cell.classList.add('legal');if(piece||valid.flags.includes('e'))cell.classList.add('capture');}
    }
    if(piece) {
      const span=document.createElement('span');span.className='piece';span.textContent=glyph[piece.color][piece.type];span.style.color=piece.color==='w'?set[5]:set[6];
      if(piece.type==='k'&&piece.color===turn&&kingInCheck)span.classList.add('king-check');
      if(piece.type==='k'&&piece.color===turn&&pos.isCheckmate())span.classList.add('king-mate');
      cell.append(span);
      if(piece.type==='k'&&piece.color===turn&&kingInCheck)cell.classList.add('check-square');
    }
    cell.addEventListener('click',()=>clickSquare(square));el.append(cell);
  }
  document.documentElement.style.setProperty('--sq-light',set[3]);document.documentElement.style.setProperty('--sq-dark',set[4]);
  updateTurn(pos);updateCaptured(pos);updateNavigation();updateMoveList();
}
function clickSquare(square) {
  if(ended||botBusy||viewPly!==history.length||game.isGameOver()||(state.mode==='bot'&&game.turn()!==state.color))return;
  if(selected) {
    const move=game.moves({square:selected,verbose:true}).find(m=>m.to===square);
    if(move){if(move.promotion){promoting={from:selected,to:square};promotionDialog();return;}makeMove({from:selected,to:square});return;}
  }
  const piece=game.get(square);selected=piece&&piece.color===game.turn()?square:null;drawBoard();
}
function makeMove(move) {
  try {
    const played=game.move({...move,promotion:move.promotion||'q'});
    history=game.history({verbose:true});viewPly=history.length;selected=null;closeModal();drawBoard();
    if(game.isGameOver())finish();else if(state.mode==='bot')setTimeout(botMove,250);
  } catch(error) { console.warn(error);toast('Dieser Zug ist nicht erlaubt.'); }
}
function promotionDialog() {
  const white=game.turn()==='w',entries=white?[['q','♕','Dame'],['r','♖','Turm'],['b','♗','Läufer'],['n','♘','Springer']]:[['q','♛','Dame'],['r','♜','Turm'],['b','♝','Läufer'],['n','♞','Springer']];
  $('#modal').classList.add('open');$('#modal').innerHTML=`<div class="modal-box"><h2>Bauernumwandlung</h2><div class="promotion-grid">${entries.map(([id,g,name])=>`<button class="btn" onclick="app.promote('${id}')">${g} ${name}</button>`).join('')}</div></div>`;
}
function promote(piece){if(promoting)makeMove({...promoting,promotion:piece});promoting=null;}
function closeModal(){const modal=$('#modal');modal.classList.remove('open');modal.replaceChildren();}
function updateTurn(pos=game) {
  const banner=$('#turnBanner');if(!banner)return;
  const color=pos.turn()==='w'?'Weiß':'Schwarz';
  banner.textContent=pos.isCheckmate()?`Schachmatt · ${pos.turn()==='w'?'Schwarz':'Weiß'} gewinnt`:pos.isStalemate()?'Patt':pos.isDraw()?'Remis':`Am Zug: ${color}${pos.isCheck()?' · Schach':''}`;
  banner.classList.toggle('in-check',pos.isCheck());banner.classList.toggle('is-mate',pos.isCheckmate());
  $('#clockW').classList.toggle('clock-active',!pos.isGameOver()&&pos.turn()==='w');$('#clockB').classList.toggle('clock-active',!pos.isGameOver()&&pos.turn()==='b');
}
function updateCaptured(pos) {
  const el=$('#moveList');if(!el)return;
  const last=history[Math.max(0,viewPly-1)];
  el.textContent=last?`Letzter Zug: ${last.san} · ${last.from} → ${last.to}`:'Partie beginnt';
}
function updateMoveList(){const back=$('#previousMove'),next=$('#nextMove');if(back)back.disabled=viewPly<=0;if(next)next.disabled=viewPly>=history.length;}
function navigate(direction){if(!history.length)return;viewPly=Math.max(0,Math.min(history.length,viewPly+direction));selected=null;drawBoard();}
function tickClock(){if(!game||ended||viewPly!==history.length||botBusy)return;const color=game.turn();clocks[color]=Math.max(0,clocks[color]-1);$('#timeW').textContent=formatClock(clocks.w);$('#timeB').textContent=formatClock(clocks.b);if(clocks[color]===0){ended=true;clearInterval(clockInterval);$('#turnBanner').textContent=`Zeit abgelaufen · ${color==='w'?'Schwarz':'Weiß'} gewinnt`;return;}}
function formatClock(seconds){return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;}
const pieceValue={p:100,n:320,b:330,r:500,q:900,k:20000};
function chooseBotMove(chess,index){
  const legal=chess.moves({verbose:true});if(!legal.length)return null;
  const ranked=legal.map(move=>{
    let score=(move.captured?pieceValue[move.captured]*1.3:0)+(move.promotion?pieceValue[move.promotion]:0)+(move.san.includes('#')?50000:move.san.includes('+')?45:0);
    const file=move.to.charCodeAt(0)-97,rank=Number(move.to[1])-1;score+=(7-Math.abs(3.5-file)-Math.abs(3.5-rank))*(index+1);
    const next=new Chess(chess.fen());next.move({from:move.from,to:move.to,promotion:move.promotion||'q'});
    const replies=next.moves({verbose:true});if(replies.some(reply=>reply.to===move.to&&reply.captured))score-=Math.max(0,190-index*15);
    if(index>=4&&replies.length)score-=Math.max(...replies.map(reply=>reply.captured?pieceValue[reply.captured]:0))*.55;
    score+=(Math.random()-.5)*(10-index)*28;return{move,score};
  }).sort((a,b)=>b.score-a.score);
  const mistake=[.4,.33,.28,.22,.17,.13,.09,.06,.03,.01][index];
  if(Math.random()<mistake)return ranked[Math.floor(Math.random()*Math.min(ranked.length,Math.max(2,10-index)))].move;
  return ranked[0].move;
}
function botMove(){
  if(ended||game.isGameOver()||game.turn()===state.color)return;
  botBusy=true;updateTurn();
  setTimeout(()=>{if(ended||game.isGameOver()){botBusy=false;return;}const move=chooseBotMove(game,Number(state.bot));botBusy=false;if(move)makeMove(move);},300);
}
function undo(){if(!history.length||ended)return;game.undo();if(state.mode==='bot'&&game.history().length&&game.turn()!==state.color)game.undo();history=game.history({verbose:true});viewPly=history.length;selected=null;drawBoard();}
function activeBonus(type){let result=null;const now=Date.now();for(const [id,p] of Object.entries(state.active)){if(!p||p.endsAt<=now){delete state.active[id];continue;}if(p.type===type)result=p;}return result;}
function finish(){
  if(ended)return;ended=true;clearInterval(clockInterval);
  const draw= !game.isCheckmate(),winner=draw?null:(game.turn()==='w'?'b':'w');
  const result=draw?'draw':(state.mode==='friend'?(winner==='w'?'white':'black'):(winner===state.color?'win':'loss'));
  let delta=0,coins=0,xp=0,previous=state.elo,eloBonus=activeBonus('elo'),moneyBonus=activeBonus('money');
  if(state.mode==='bot'){
    const opponent=bots[state.bot][1];
    if(result==='win'){
      const base=Math.max(5,Math.min(35,Math.round(20+(opponent-state.elo)*.04)));
      const cap=Math.max(0,opponent+200-state.elo);
      delta=Math.min(cap,Math.round(base*(1+(eloBonus?eloBonus.bonus:0)/100)));
    } else if(result==='loss') delta=-Math.max(4,Math.min(30,Math.round(18+(state.elo-opponent)*.015)));
    state.elo=Math.max(100,state.elo+delta);
    const baseCoins=result==='win'?30+Math.floor(opponent/100):result==='draw'?12:5;
    coins=Math.round(baseCoins*(1+(moneyBonus?moneyBonus.bonus:0)/100));state.coins+=coins;
    xp=result==='win'?100:result==='draw'?50:25;state.xp=(state.xp||0)+xp;
    state.stats[result==='win'?'wins':result==='loss'?'losses':'draws']++;
    state.stats.history.unshift({bot:bots[state.bot][0],result,previous,delta,coins,xp,at:Date.now()});state.stats.history=state.stats.history.slice(0,100);persist();
  }
  const title=result==='win'?'Du hast gewonnen!':result==='loss'?'Der Bot gewinnt':result==='white'?'Weiß gewinnt!':result==='black'?'Schwarz gewinnt!':'Remis';
  $('#modal').classList.add('open');$('#modal').innerHTML=`<div class="modal-box result-box"><h2>${title}</h2>${state.mode==='bot'?`<p>Elo ${previous} → ${state.elo} (${delta>=0?'+':''}${delta})</p><p>+${coins} Münzen · +${xp} XP</p><p>Trankbonus: Elo ${eloBonus?eloBonus.bonus:0}% · Münzen ${moneyBonus?moneyBonus.bonus:0}%</p>`:''}<button class="btn gold" onclick="app.start()">Nochmal spielen</button> <button class="btn" onclick="app.menu();app.closeModal()">Hauptmenü</button></div>`;
}
function renderTimers(){const el=$('#timers');if(!el)return;const now=Date.now();for(const [id,p] of Object.entries(state.active))if(!p||p.endsAt<=now)delete state.active[id];const items=Object.values(state.active);el.innerHTML=items.map(p=>{const sec=Math.max(0,Math.ceil((p.endsAt-now)/1000));return `<span class="timer-pill">${p.type==='elo'?'Elo':'Geld'}-Trank +${p.bonus}% · ${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')}</span>`}).join('')||'<span class="muted" style="font-size:12px">Keine aktiven Tränke</span>';if(window.timerTick)clearTimeout(window.timerTick);window.timerTick=setTimeout(renderTimers,1000);}

function shop(){render(`<section class="panel"><div class="page-head"><button class="back" onclick="app.menu()">← Zurück</button><h2>Shop</h2><b class="gold-text">🪙 ${state.coins}</b></div><div class="tabs"><button class="tab active" onclick="app.shopTab('sets')">Schachbrett-Sets</button><button class="tab" onclick="app.shopTab('elo')">Elo-Tränke</button><button class="tab" onclick="app.shopTab('money')">Geld-Tränke</button><button class="tab" onclick="app.shopTab('inventory')">Inventar</button></div><div id="shopItems"></div></section>`);shopTab('sets');}
function setPreviewMarkup(set,large=false){let squares='';for(let r=0;r<8;r++)for(let c=0;c<8;c++){let char='';if(r===0||r===7)char=['♜','♞','♝','♛','♚','♝','♞','♜'][c];else if(r===1||r===6)char='♟';const white=r>=6; squares+=`<span class="preview-square ${(r+c)%2?'dark':'light'}" style="--a:${set[3]};--b:${set[4]};--pw:${set[5]};--pb:${set[6]}">${char?`<i style="color:${white?set[5]:set[6]}">${white?({♟:'♙',♜:'♖',♞:'♘',♝:'♗',♛:'♕',♚:'♔'}[char]):char}</i>`:''}</span>`;}return `<div class="set-preview ${large?'large':''}">${squares}</div>`;}
function shopTab(tab){document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active',b.getAttribute('onclick')===`app.shopTab('${tab}')`));const el=$('#shopItems');if(!el)return;if(tab==='sets'){el.innerHTML=`<div class="shop-grid">${sets.map(set=>{const owned=state.ownedSets.includes(set[0]),equipped=state.equippedSet===set[0];return `<article class="shop-card">${setPreviewMarkup(set)}<h3>${safe(set[1])} Set</h3><p>Schachbrett und passende weiße & schwarze Figuren.</p><b class="gold-text">${set[2]===0?'Kostenlos':set[2]+' 🪙'}</b><div class="card-actions">${owned?`<button class="btn" disabled>Gekauft</button><button class="btn ${equipped?'':'gold'}" ${equipped?'disabled':''} onclick="app.equipSet('${set[0]}')">${equipped?'Ausgerüstet':'Ausrüsten'}</button>`:`<button class="btn gold" onclick="app.buySet('${set[0]}')">Kaufen · ${set[2]} 🪙</button>`}</div><button class="btn" style="width:100%;margin-top:8px" onclick="app.previewSet('${set[0]}')">Große Vorschau</button></article>`;}).join('')}</div>`;return;}if(tab==='inventory'){el.innerHTML=inventoryPage();return;}const type=tab==='money'?'money':'elo';el.innerHTML=`<div class="shop-grid">${potions.map(p=>{const id=`${type}-${p.minutes}-${p.bonus}`,item=state.inventory[id],active=state.active[id],left=active?Math.max(0,Math.ceil((active.endsAt-Date.now())/1000)):0;return `<article class="shop-card"><div class="potion-icon">${type==='elo'?'🧪':'🪙'}</div><h3>${type==='elo'?'Elo':'Geld'}-Trank · ${p.minutes} Min.</h3><p>+${p.bonus}% Bonus auf ${type==='elo'?'Elo-Gewinne':'Münzbelohnungen'}.</p><b class="gold-text">${p.price} Münzen</b><div class="card-actions"><button class="btn gold" onclick="app.buyPotion('${type}',${p.minutes},1)">1 Stück</button><button class="btn gold" onclick="app.buyPotion('${type}',${p.minutes},10)">10 Stück</button></div><div class="quantity-row"><input id="qty-${id}" type="number" min="1" max="999" placeholder="Anzahl"><button class="btn" onclick="app.buyCustom('${type}',${p.minutes})">Eigene Anzahl</button></div><p>Im Inventar: ${item?.count||0}</p>${left?`<p class="gold-text">Aktiv ${Math.floor(left/60)}:${String(left%60).padStart(2,'0')}</p><button class="btn" onclick="app.deactivate('${id}')">Deaktivieren</button>`:item?.count?`<button class="btn" onclick="app.activate('${id}')">Aktivieren</button>`:''}</article>`;}).join('')}</div>`;}
function inventoryPage(){return `<h2>Elo-Tränke</h2><div class="inventory-list">${potionInventory('elo')}</div><h2>Geld-Tränke</h2><div class="inventory-list">${potionInventory('money')}</div><h2>Gekaufte Schachbrett-Sets</h2><div class="shop-grid">${sets.filter(x=>state.ownedSets.includes(x[0])).map(set=>`<article class="shop-card">${setPreviewMarkup(set)}<h3>${safe(set[1])} Set</h3><p>${state.equippedSet===set[0]?'Aktuell ausgerüstet':'Gekauft'}</p><button class="btn gold" ${state.equippedSet===set[0]?'disabled':''} onclick="app.equipSet('${set[0]}')">${state.equippedSet===set[0]?'Ausgerüstet':'Ausrüsten'}</button></article>`).join('')}</div>`;}
function potionInventory(type){const entries=Object.entries(state.inventory).filter(([,p])=>p.type===type&&p.count>0);if(!entries.length)return'<p class="muted">Keine Tränke im Inventar.</p>';return entries.map(([id,p])=>{const active=state.active[id],sec=active?Math.max(0,Math.ceil((active.endsAt-Date.now())/1000)):0;return `<article class="potion"><b>${type==='elo'?'Elo':'Geld'}-Trank · ${p.minutes} Min.</b><div>Anzahl: ${p.count}</div><div>Kaufstatus: Gekauft</div>${sec?`<p class="gold-text">Aktiv ${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')} · +${p.bonus}%</p><button class="btn" onclick="app.deactivate('${id}')">Deaktivieren</button>`:`<button class="btn gold" onclick="app.activate('${id}')">Aktivieren</button>`}</article>`;}).join('');}
function buySet(id){const set=sets.find(x=>x[0]===id);if(!set||state.ownedSets.includes(id))return;if(state.coins<set[2]){toast('Nicht genug Münzen.');return;}state.coins-=set[2];state.ownedSets.push(id);persist();shopTab('sets');toast('Set gekauft. Du kannst es jetzt ausrüsten.');}
function equipSet(id){if(!state.ownedSets.includes(id)){toast('Kaufe das Set zuerst.');return;}state.equippedSet=id;persist();shopTab('sets');toast(`${sets.find(x=>x[0]===id)?.[1]||'Set'} ausgerüstet.`);}
function buyPotion(type,minutes,count){const offer=potions.find(x=>x.minutes===minutes);if(!offer||!Number.isInteger(count)||count<1||count>999)return;if(state.coins<offer.price*count){toast('Nicht genug Münzen.');return;}const id=`${type}-${offer.minutes}-${offer.bonus}`;state.coins-=offer.price*count;state.inventory[id]||={type,minutes:offer.minutes,bonus:offer.bonus,count:0};state.inventory[id].count+=count;persist();shopTab(type);toast(`${count} Trank/Tränke gekauft.`);}
function buyCustom(type,minutes){const id=`${type}-${minutes}-${potions.find(x=>x.minutes===minutes)?.bonus}`,input=$(`#qty-${id}`),count=Math.floor(Number(input?.value));if(!Number.isFinite(count)||count<1||count>999){toast('Bitte eine Anzahl von 1 bis 999 angeben.');return;}buyPotion(type,minutes,count);}
function activate(id){const item=state.inventory[id];if(!item||item.count<1)return;if(Object.values(state.active).some(x=>x.type===item.type&&x.endsAt>Date.now())){toast('Ein Trank dieser Kategorie ist bereits aktiv.');return;}item.count--;state.active[id]={type:item.type,bonus:item.bonus,endsAt:Date.now()+item.minutes*60000};persist();shopTab('inventory');toast('Trank aktiviert.');}
function deactivate(id){delete state.active[id];persist();shopTab('inventory');toast('Trank deaktiviert; Restzeit verfällt.');}
function previewSet(id){const set=sets.find(x=>x[0]===id);if(!set)return;$('#modal').classList.add('open');$('#modal').innerHTML=`<div class="modal-box preview-modal"><h2>${safe(set[1])} Set</h2><p>Vollständiges Set mit abgestimmtem Brett sowie weißen und schwarzen Figuren.</p>${setPreviewMarkup(set,true)}<div class="card-actions">${state.ownedSets.includes(id)?`<button class="btn gold" onclick="app.equipSet('${id}')">Ausrüsten</button>`:`<button class="btn gold" onclick="app.buySet('${id}')">Kaufen · ${set[2]} Münzen</button>`}<button class="btn" onclick="app.closeModal()">Schließen</button></div></div>`;}
function closeModal(){const modal=$('#modal');modal.classList.remove('open');modal.replaceChildren();}
function inventory(){shop();shopTab('inventory');}
function devEnvironment(){return ['localhost','127.0.0.1'].includes(location.hostname)&&location.protocol!=='file:'&&new URLSearchParams(location.search).get('dev')==='1';}
function settings(){const dev=devEnvironment();render(`<section class="panel settings-panel"><div class="page-head"><button class="back" onclick="app.menu()">← Zurück</button><h2>Einstellungen</h2></div><div class="setting-row"><span>Sprache</span><select class="field" onchange="app.language(this.value)"><option value="de" ${state.language==='de'?'selected':''}>Deutsch</option><option value="en" ${state.language==='en'?'selected':''}>English</option></select></div><div class="setting-row"><span>Bildschirmdesign</span><select class="field" onchange="app.theme(this.value)"><option value="dark" ${state.theme==='dark'?'selected':''}>Dunkel</option><option value="light" ${state.theme==='light'?'selected':''}>Hell</option></select></div>${toggleRow('sound','Sound',state.sound)}${toggleRow('music','Musik',state.music)}${toggleRow('showCoins','Münzestand anzeigen',state.showCoins)}<section class="panel dev-panel"><h2>Entwicklungsmodus</h2>${dev?`<p class="muted">Lokaler Entwicklungsserver erkannt. Diese Testfunktion wird auf GitHub Pages nicht freigeschaltet.</p><div class="setting-row"><label for="devAmount">Münzen hinzufügen</label><input id="devAmount" class="field" type="number" min="1" max="1000000000" placeholder="Eigene Anzahl"></div><div class="actions">${[100,500,1000,10000].map(n=>`<button class="btn" onclick="app.devAmount(${n})">${n.toLocaleString('de-DE')}</button>`).join('')} <button class="btn gold" onclick="app.addDevCoins()">Münzen hinzufügen</button></div><h3>Entwicklungsprotokoll</h3>${state.devLog.slice(0,20).map(x=>`<p class="dev-entry">${new Date(x.at).toLocaleString('de-DE')} · +${x.amount.toLocaleString('de-DE')} · Bestand ${x.balance.toLocaleString('de-DE')}</p>`).join('')||'<p class="muted">Noch keine Buchungen.</p>'}`:'<p class="muted">Deaktiviert in der veröffentlichten Version. Testgutschriften sind nur lokal über einen Entwicklungsserver mit ?dev=1 möglich.</p>'}</section></section>`);}
function toggleRow(key,label,value){return `<div class="setting-row"><span>${label}</span><div role="switch" aria-checked="${value}" class="toggle ${value?'on':''}" onclick="app.toggle('${key}')"></div></div>`;}
function setTheme(theme){state.theme=theme;persist();if($('#themeChoice'))$('#themeChoice').value=theme;}
function toggle(key){state[key]=!state[key];persist();settings();}
function setLanguage(lang){state.language=lang;persist();toast(lang==='en'?'Language saved.':'Sprache gespeichert.');}
function setDevAmount(amount){const input=$('#devAmount');if(input)input.value=amount;}
function addDevCoins(){if(!devEnvironment()){toast('Entwicklungsmodus ist hier deaktiviert.');return;}const amount=Number($('#devAmount')?.value);if(!Number.isSafeInteger(amount)||amount<1||amount>1e9){toast('Gib eine ganze Zahl zwischen 1 und 1.000.000.000 ein.');return;}state.coins+=amount;state.devLog.unshift({at:Date.now(),amount,balance:state.coins});state.devLog=state.devLog.slice(0,200);persist();settings();toast(`+${amount.toLocaleString('de-DE')} Testmünzen.`);}
function profile(){render(`<section class="panel"><div class="page-head"><button class="back" onclick="app.menu()">← Zurück</button><h2>Profil</h2></div><h2>♚ Schachspieler</h2><p>Elo <b class="gold-text">${state.elo}</b> · XP <b class="gold-text">${state.xp}</b> · Level <b class="gold-text">${xpLevel(state.xp)}</b></p><p>Siege ${state.stats.wins} · Niederlagen ${state.stats.losses} · Remis ${state.stats.draws}</p><h3>Ergebnisse</h3>${state.stats.history.slice(0,20).map(x=>`<div class="history-row">${safe(x.bot)} · ${safe(x.result)} · Elo ${x.delta>=0?'+':''}${x.delta} · +${x.coins} Münzen</div>`).join('')||'<p class="muted">Noch keine Bot-Partien.</p>'}</section>`);}

Object.assign(window,{app:{menu,shop,settings,profile,inventory,mode:setMode,bot:setBot,color:setColor,start,undo,navigate,promote,closeModal,shopTab,buySet,equipSet,buyPotion,buyCustom,activate,deactivate,previewSet,theme:setTheme,toggle,language:setLanguage,devAmount:setDevAmount,addDevCoins}});
updateHeader();menu();
