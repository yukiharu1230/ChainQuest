(()=>{'use strict';
const $=id=>document.getElementById(id), TEST_MODE=new URLSearchParams(location.search).get('test')==='1' && ['localhost','127.0.0.1'].includes(location.hostname), AUTO=TEST_MODE?'chainquest_test_auto_v1':'chainquest_auto_v1',MANUAL=TEST_MODE?'chainquest_test_manual_v1':'chainquest_manual_v1';
const TYPES={equipment:'装備',items:'アイテム',guests:'ゲスト',skills:'スキル'};

// Resolve site-root asset paths under the GitHub Pages project prefix.
// Local editor/server paths remain relative to the game directory.
const cqAssetUrl=path=>{
 if(typeof path!=='string'||!path)return path;
 if(/^(?:https?:|data:|blob:|\/\/)/i.test(path))return path;
 const clean=path.replace(/^\/+/, '');
 if(!/^(?:assets|data|css|js)\//i.test(clean))return path;
 return new URL(clean,document.baseURI).href;
};
// The editor can store common image paths with a leading slash.
const cqImageUrl=path=>cqAssetUrl(path);
const cqClampVolume=n=>Math.max(0,Math.min(1,Number(n)||0));
let cqAudioContext=null;
const cqAudioNodes=new WeakMap(),cqSEPlayers=new Map();
function cqResumeAudio(){try{const C=window.AudioContext||window.webkitAudioContext;if(!cqAudioContext&&C)cqAudioContext=new C();if(cqAudioContext&&cqAudioContext.state!=='running')cqAudioContext.resume().catch(()=>{});}catch{}}
function cqSetAudio(audio,value){value=cqClampVolume(value);let node=cqAudioNodes.get(audio);if(!node&&cqAudioContext){try{const gain=cqAudioContext.createGain();const source=cqAudioContext.createMediaElementSource(audio);source.connect(gain);gain.connect(cqAudioContext.destination);node={gain,source,value,connected:true};cqAudioNodes.set(audio,node);audio.volume=1;}catch{}}if(node){if(!node.connected){node.source.connect(node.gain);node.gain.connect(cqAudioContext.destination);node.connected=true;}node.value=value;node.gain.gain.value=value;}else audio.volume=value;}
function cqDisconnectAudio(audio){const node=cqAudioNodes.get(audio);if(node?.connected){node.source.disconnect();node.gain.disconnect();node.connected=false;}}
function cqGetAudio(audio){return audio?(cqAudioNodes.get(audio)?.value??audio.volume):0;}
const cqSERegistered=new WeakSet();
function cqSetSE(audio,level=1){cqSEPlayers.set(audio,level);cqSetAudio(audio,seVolume*level);if(!cqSERegistered.has(audio)){cqSERegistered.add(audio);const cleanup=()=>{cqSEPlayers.delete(audio);cqDisconnectAudio(audio);};audio.addEventListener('ended',cleanup);audio.addEventListener('error',cleanup);}}
function cqRefreshSE(){for(const [audio,level] of cqSEPlayers){if(audio.paused||audio.ended){cqSEPlayers.delete(audio);cqDisconnectAudio(audio);}else cqSetAudio(audio,seVolume*level);}}
for(const event of ['pointerdown','touchend','click','keydown'])document.addEventListener(event,cqResumeAudio,{capture:true,passive:true});
let voiceVolume=cqClampVolume(Number(localStorage.getItem('cq-voice-volume')??100)/100);
const cqVoiceLevel=individual=>cqClampVolume(voiceVolume*cqClampVolume(individual));
const cqVoicePlayers=new Map();
function cqPlayVoice(audio,individual=1){
 const level=cqClampVolume(individual);
 cqSetAudio(audio,cqVoiceLevel(level));
 cqVoicePlayers.set(audio,level);
 const cleanup=()=>{cqVoicePlayers.delete(audio);cqDisconnectAudio(audio);};
 audio.addEventListener('ended',cleanup,{once:true});
 audio.addEventListener('error',cleanup,{once:true});
 audio.play().catch(()=>{cleanup();audio.dispatchEvent(new Event("cq-play-failed"));});
 return audio;
}
function cqSetVoiceVolume(percent){
 voiceVolume=cqClampVolume(Number(percent)/100);
 localStorage.setItem('cq-voice-volume',String(Math.round(voiceVolume*100)));
 for(const [audio,individual] of cqVoicePlayers){if(audio.ended||audio.paused){cqVoicePlayers.delete(audio);cqDisconnectAudio(audio);continue}cqSetAudio(audio,cqVoiceLevel(individual))}
}

let state=null,screen='title',busy=false,bubbleTimer=null,voice=null,shopType='items',pickType=null;
let recallOriginal=null;
const recallEventAudio=new Set();
let catalog={equipment:[],items:[],guests:[],skills:[],enemies:[],scenarios:[],events:[]};let collectionConfig={portrait:'',background:'',requests:[],voices:{},shopSE:{},shopRandomVoices:{}};let collectionTab='all',collectionSelected=null;let characterRows=[];
// Stage 58: music controller; retains playback position for each track across battles.
const music={settings:{home:'',adventure:'',battle:''},volume:0.5,muted:false,active:null,tracks:new Map(),fadeToken:0,unlocked:false,eventOverride:null,fadeMs:500,keepAfterEvent:false,eventVolume:1};
try{const saved=JSON.parse(localStorage.getItem('chainquest_bgm_settings')||'{}');music.volume=Math.max(0,Math.min(1,Number(saved.volume??0.5)));music.muted=!!saved.muted}catch{}
// Resolve common BGM volume by the currently playing scene, not by file path.
// Multiple slots may reference the same MP3 but have different volumes.
function musicCommonSlot(){
 if(!state||['title','select'].includes(screen))return null;
 if(screen==='battle')return battle?.ended||!battle||battle?.enemy?.bgm?null:'battle';
 if(music.eventOverride!==null)return null;
 if(['novel','adventure'].includes(screen)||state.adventure&&screen!=='home'&&screen!=='shop'&&screen!=='status'&&screen!=='items-page'){
  const scenario=item('scenarios',state.adventure?.scenarioId);
  return musicPath(scenario?.bgm)?null:'adventure';
 }
 return 'home';
}
function musicOutputVolume(path){
 if(screen!=='battle'&&music.eventOverride!==null)return (music.muted?0:music.volume)*music.eventVolume;
 if(screen==='battle'&&!battle?.ended&&path&&path===musicPath(battle?.enemy?.bgm))return (music.muted?0:music.volume)*Math.max(0,Math.min(1,Number(battle.enemy.bgmVolume??100)/100));
 let specific=1;
 const slot=musicCommonSlot();
 if(slot&&path===musicPath(music.settings[slot])){
  specific=Math.max(0,Math.min(1,Number(commonAssets.bgmVolume?.[slot]??100)/100));
 }else if(state?.adventure){
  const scenario=item('scenarios',state.adventure.scenarioId);
  if(path&&path===musicPath(scenario?.bgm))specific=Math.max(0,Math.min(1,Number(scenario?.bgmVolume??100)/100));
 }
 return (music.muted?0:music.volume)*specific;
}
const musicPath=p=>typeof p==='string'&&/^assets\/audio\/bgm\/[a-zA-Z0-9_-]+\.mp3$/.test(p)?p:'';
function musicSave(){try{localStorage.setItem('chainquest_bgm_settings',JSON.stringify({volume:music.volume,muted:music.muted}))}catch{}}
function musicTarget(){if(finalPageActive)return '';if(!state||['title','select'].includes(screen))return '';if(screen==='battle'){if(!battle||battle.ended)return ''; // 勝敗時はBGMを停止し、共通SEのみ再生
return musicPath(battle?.enemy?.bgm)||musicPath(music.settings.battle)}if(music.eventOverride!==null)return music.eventOverride;if(['novel','adventure'].includes(screen)||state.adventure&&screen!=='home'&&screen!=='shop'&&screen!=='status'&&screen!=='items-page'){const scenario=item('scenarios',state.adventure?.scenarioId);return musicPath(scenario?.bgm)||musicPath(music.settings.adventure)}return musicPath(music.settings.home)}
// Recover only the currently requested track; never revive an intentionally stopped BGM.
function musicResume(track,path){
 if(!track||!music.unlocked||music.active!==path||musicTarget()!==path)return;
 track.loop=true;
 if(track.ended){try{track.currentTime=0}catch{}}
 if(track.error){try{track.load()}catch{}}
 if(track.paused)track.play().catch(()=>{});
}
function musicWatchdog(){
 const target=musicTarget();
 if(target!==music.active){musicSync();return}if(!target)return;
 if(music.fading&&performance.now()<(music.fadeDeadline||0))return;
 if(music.fading){music.fadeToken++;music.fading=false;for(const [path,t] of music.tracks)if(path!==target)t.pause();}
 const track=music.tracks.get(target);
 if(track){cqSetAudio(track,musicOutputVolume(target));musicResume(track,target)}
}
function musicSync(){
 const target=musicTarget(),previous=music.active;
 if(previous===target){const active=music.tracks.get(target);if(active){musicResume(active,target);if(!music.fading)cqSetAudio(active,musicOutputVolume(target))}return}
 const token=++music.fadeToken;music.active=target;music.fading=true;
 let next=target?music.tracks.get(target):null;
 if(target&&!next){next=new Audio(cqAssetUrl(target));next.loop=true;next.preload='auto';music.tracks.set(target,next);const track=next;track.addEventListener('ended',()=>musicResume(track,target))}
 const old=previous?music.tracks.get(previous):null;
 const oldVolume=cqGetAudio(old);
 // A track that was fading out can become the next target again before its pause.
 if(next){next.loop=true;cqSetAudio(next,0);}
 if(next&&music.unlocked)next.play().catch(e=>console.error('[ChainQuest BGM] 再生失敗',target,e));
 const duration=Math.max(0,Math.min(10000,Number(music.fadeMs??500))),started=performance.now();
 music.fadeDeadline=started+duration+1000;
 function step(now){if(token!==music.fadeToken)return;const ratio=duration===0?1:Math.max(0,Math.min(1,(now-started)/duration));
  if(old&&old!==next)cqSetAudio(old,Math.max(0,oldVolume*(1-ratio)));
  if(next)cqSetAudio(next,musicOutputVolume(target)*ratio);
  if(ratio<1){requestAnimationFrame(step);return}
  if(old&&old!==next)old.pause();
  // Prevent canceled crossfades from leaving extra tracks playing or the target paused.
  for(const [path,track] of music.tracks)if(path!==target&&!track.paused)track.pause();
  for(const [path,track] of music.tracks){if(path!==target){track.pause();cqDisconnectAudio(track);track.removeAttribute('src');track.load();music.tracks.delete(path);}}
  music.fading=false;
  if(next){cqSetAudio(next,musicOutputVolume(target));if(music.unlocked&&next.paused)next.play().catch(e=>console.warn('BGM復帰失敗',target,e))}
 }
 requestAnimationFrame(step);
}
// Event music must take precedence over the scenario track for the entire event.
function eventBgmStep(step){
 const action=String(step.action||'play').toLowerCase();
 const fade=Number(step.fadeMs??500);
 music.fadeMs=Number.isFinite(fade)?Math.max(0,Math.min(10000,fade)):500;
 if(action==='restore'){
  music.eventOverride=null;music.keepAfterEvent=false;music.eventVolume=1;
 }else if(action==='stop'){
  music.eventOverride='';music.keepAfterEvent=!!step.keepAfterEvent;
 }else{
  const path=musicPath(step.path);
  if(!path){console.warn('イベントBGMのパスが不正です',step.path);return}
  music.eventOverride=path;music.keepAfterEvent=!!step.keepAfterEvent;
  music.eventVolume=Math.max(0,Math.min(1,Number(step.volume??100)/100));
 }
 // Event BGM is triggered while the user is already playing; start it immediately.
 music.unlocked=true;
 console.info('[ChainQuest BGM] イベント切替', {action,target:music.eventOverride,volume:music.eventVolume,fadeMs:music.fadeMs});
 musicSync();
}
function restoreEventBgm(force=false){
 if(music.eventOverride===null)return;
 // Scenario events always return to the scenario music, even if keepAfterEvent was checked.
 if(music.keepAfterEvent&&!force&&!state?.adventure)return;
 music.eventOverride=null;music.keepAfterEvent=false;music.eventVolume=1;
 music.fadeMs=0;musicSync();
 console.info('[ChainQuest BGM] イベント終了・シナリオ復帰', {target:musicTarget(),scenarioId:state?.adventure?.scenarioId});
 music.fadeMs=500;
}
function eventSeStep(step){const path=String(step.path||'');if(!/^assets\/(?:audio\/)?se\/[\w.-]+\.mp3$/.test(path)){console.warn('イベントSEのパスが不正です',path);return}try{const audio=new Audio(path);if(recallOriginal){recallEventAudio.add(audio);audio.addEventListener('ended',()=>recallEventAudio.delete(audio),{once:true})}cqSetSE(audio,Number(step.volume??100)/100);audio.play().catch(()=>{})}catch(e){console.warn('イベントSEの再生失敗',e)}}
function musicUnlock(){music.unlocked=true;musicSync()}
setInterval(()=>{musicWatchdog();for(const a of cqSEPlayers.keys())if(a.paused||a.ended){cqSEPlayers.delete(a);cqDisconnectAudio(a);}for(const a of cqVoicePlayers.keys())if(a.paused||a.ended){cqVoicePlayers.delete(a);cqDisconnectAudio(a);}},3000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){cqResumeAudio();musicWatchdog()}});
window.addEventListener('focus',()=>{cqResumeAudio();musicWatchdog()});
window.addEventListener('pageshow',()=>{cqResumeAudio();musicWatchdog()});
// A browser may require a fresh gesture after suspending audio.
for(const event of ['pointerdown','touchend','click','keydown'])document.addEventListener(event,()=>{music.unlocked=true;musicWatchdog()});

document.addEventListener('pointerdown',musicUnlock,{once:true});document.addEventListener('keydown',musicUnlock,{once:true});
fetch('data/bgm.json',{cache:'no-store'}).then(r=>r.ok?r.json():{}).then(v=>{music.settings={...(v||{}),...Object.fromEntries(Object.entries(commonAssets.bgm||{}).filter(([,p])=>!!p))};musicSync()}).catch(e=>console.warn('BGM設定読込失敗',e));
// Stage 65: common visual/audio configuration. Individual scenario/enemy BGM takes precedence.
const commonAssets={images:{},bgm:{},bgmVolume:{},se:{},seMaster:70};let counterDefinitions=[];fetch('data/counters.json',{cache:'no-store'}).then(r=>r.ok?r.json():[]).then(rows=>{counterDefinitions=Array.isArray(rows)?rows:[]}).catch(()=>{});let seVolume=Math.max(0,Math.min(1,Number(localStorage.getItem('cq-se-volume')??70)/100));
const commonImg=(key,fallback)=>commonAssets.images?.[key]||fallback;
const cqBattleSEPool=new Map(),cqBattleSEKeys=new Set(['damage','heal','buff','debuff','defend','skill','skillFail']);
function cqBattleSE(path){let audio=cqBattleSEPool.get(path);if(audio){if(!audio.paused&&!audio.ended)return new Audio(path);try{audio.currentTime=0}catch{}return audio;}if(cqBattleSEPool.size>=7)return new Audio(path);audio=new Audio(path);audio.preload='auto';cqBattleSEPool.set(path,audio);return audio;}
function commonSE(key){const row=commonAssets.se?.[key];if(!row?.path)return;try{const audio=screen==='battle'&&cqBattleSEKeys.has(key)?cqBattleSE(row.path):new Audio(row.path);cqSetSE(audio,(Number(commonAssets.seMaster??70)/100)*Number(row.volume??100)/100);audio.play().catch(e=>{cqSEPlayers.delete(audio);cqDisconnectAudio(audio);console.warn('共通SE再生失敗',key,row.path,e)})}catch(e){console.warn('共通SE再生失敗',key,e)}}
// Common random voices play concurrently with existing SE (B setting).
// An active voice is not interrupted by a subsequent trigger.
let randomVoiceAudio=null;
function randomVoice(key){
 const setting=commonAssets.randomVoices?.[key];
 if(!setting||!Array.isArray(setting.paths)||!setting.paths.length)return;
 const chance=Math.max(0,Math.min(100,Number(setting.chance??100)));
 if(Math.random()*100>=chance)return;
 if(randomVoiceAudio&&!randomVoiceAudio.paused&&!randomVoiceAudio.ended){
  // 結果ボイスは直前の攻撃・スキルボイスに妨げられないよう優先する。
  if(key==='victory'||key==='defeat'){
   randomVoiceAudio.pause();randomVoiceAudio.currentTime=0;randomVoiceAudio=null;
  }else return;
 }
 const paths=setting.paths.filter(p=>/^assets\/(?:voices|audio\/se)\/[\w.-]+\.mp3$/i.test(p));
 if(!paths.length)return;
 try{
  const audio=new Audio(paths[Math.floor(Math.random()*paths.length)]);
  randomVoiceAudio=audio;
  cqPlayVoice(audio,Number(setting.volume??100)/100);
  const release=()=>{if(randomVoiceAudio===audio)randomVoiceAudio=null};
  audio.addEventListener('ended',release,{once:true});
  audio.addEventListener('error',release,{once:true});
  
 }catch(e){console.warn('ランダムボイス再生失敗',key,e)}
}
// 共通の決定・キャンセル音。戦闘コマンドには専用SEがあるため重複させない。
document.addEventListener('click',event=>{const button=event.target.closest('button');if(!button||screen==='battle'||button.disabled)return;const key=/戻る|閉じる|キャンセル|CANCEL|BACK/i.test(button.textContent||'')?'cancel':'confirm';commonSE(key)},true);
// Backgrounds: explicit Editor settings take priority; a missing file falls back
// to the next candidate. Probe the real image, not merely the presence of a path.
let discoveredBackgrounds={scenarios:{},enemies:{}};
const backgroundProbeCache=new Map();
function backgroundCandidates(...paths){return [...new Set(paths.filter(p=>typeof p==='string'&&p.trim()).map(p=>p.trim()))]}
function scenarioBackground(row,kind){return row?.[kind]||discoveredBackgrounds.scenarios[row?.id]?.[kind]||''}
function enemyBattleBackground(row){return row?.battleBackground||discoveredBackgrounds.enemies[row?.id]?.battleBackground||''}
// Performance phase 2: bounded lookahead, without delaying gameplay.
const cqWarmImages=new Map();
let cqWarmActive=0;
function warmImage(path){
 if(typeof path!=='string'||!/^assets\/[^?#]+\.(png|jpe?g|webp)$/i.test(path)||cqWarmImages.has(path)||cqWarmActive>=2)return;
 cqWarmActive++;
 const img=new Image();img.decoding='async';cqWarmImages.set(path,img);
 const finish=()=>{cqWarmActive--;img.onload=img.onerror=null;while(cqWarmImages.size>8)cqWarmImages.delete(cqWarmImages.keys().next().value);};
 img.onload=finish;img.onerror=()=>{cqWarmImages.delete(path);finish()};img.src=path;
}
function warmEnemy(row){if(!row)return;warmImage(String(row.image||row.asset||'').replace(/^\/+/,''));warmImage(enemyBattleBackground(row));}
function warmNovelLine(line){if(!line)return;
 const expression=(path,n)=>typeof path==='string'&&n!=null&&Number.isInteger(Number(n))?path.replace(/_\d{2}(?=\.png$)/i,'_'+String(Math.max(0,Number(n))).padStart(2,'0')):path;
 warmImage(expression(line.standImage||line.image,line.standExpression));
 for(const stand of (line.stands||[]).slice(0,3))if(stand)warmImage(expression(stand.image,stand.expression));
 if(!line.hidePortrait&&line.expression!=null&&Number.isInteger(Number(line.expression)))warmImage('assets/characters/noka'+String(Math.max(0,Number(line.expression))).padStart(2,'0')+'.png');
}
function warmEventSteps(ev,index=0){if(!ev)return;warmImage(ev.eventBackground);for(const st of (ev.steps||[]).slice(index,index+4)){if(st.type==='BATTLE')warmEnemy(item('enemies',st.enemyId));else if(st.type==='CHANGE_BACKGROUND')warmImage(st.path);else if(st.type==='NOVEL')warmNovelLine(st.lines?.[0]||st);}}
function warmAdventureArea(c,run){if(!c||!run)return;const area=scenarioAreas(c,run.difficulty)[run.area+(run.areaResolved?1:0)];if(!area)return;warmEventSteps(item('events',area.eventId));warmEnemy(item('enemies',area.enemyId));}
function probeBackground(path){
 if(backgroundProbeCache.has(path))return backgroundProbeCache.get(path);
 const result=new Promise(resolve=>{const img=new Image();img.onload=()=>resolve(true);img.onerror=()=>resolve(false);img.src=new URL(path,location.href).href});
 backgroundProbeCache.set(path,result);return result;
}
const backgroundRequestTokens={adventure:0,battle:0};
async function setVerifiedBackground(id,paths){
 const node=$(id);if(!node)return;
 const token=++backgroundRequestTokens[id];
 for(const path of backgroundCandidates(...paths)){
  if(!await probeBackground(path)){
   console.warn('[ChainQuest 背景] 画像を読み込めません:',id,path);
   continue;
  }
  if(token!==backgroundRequestTokens[id])return;
  node.style.backgroundImage=`url("${path.replaceAll('"','%22')}")`;
  node.style.backgroundPosition='center';node.style.backgroundSize='cover';
  node.classList.remove('scenario-blurred-backdrop');
  if(id==='adventure')node.classList.remove('scenario-run-backdrop');
  console.info('[ChainQuest 背景] 表示:',id,path);return;
 }
 if(token!==backgroundRequestTokens[id])return;
 node.style.removeProperty('background-image');
 node.classList.remove('scenario-blurred-backdrop','scenario-run-backdrop');
 console.warn('[ChainQuest 背景] 表示可能な画像がありません:',id,paths);
}
// GitHub Pages serves static files only. Keep the local Editor API when available.
const chainQuestStaticHosting=location.hostname.endsWith('.github.io');
async function refreshScenarioBackgrounds(){
 if(chainQuestStaticHosting){
  // GitHub Pages: do not scan for optional ID-named background files.
  // Explicit backgrounds from the JSON data are used by applyCommonImages();
  // missing individual backgrounds fall back to the configured common image.
  discoveredBackgrounds={scenarios:{},enemies:{}};
  return;
 }
 try{const r=await fetch('/api/scenario-backgrounds',{cache:'no-store'});if(!r.ok)return;
 discoveredBackgrounds=await r.json();if(state){renderAdventure();applyCommonImages()}
 }catch(e){console.warn('背景画像の自動検出に失敗',e)}
}
if(!chainQuestStaticHosting)refreshScenarioBackgrounds();
function activeEventBackground(){
 const eventId=state?.eventProgress?.id;
 const ev=eventId?item('events',eventId):null;
 const scenario=state?.adventure?item('scenarios',state.adventure.scenarioId):null;
 return state?.eventProgress?.backgroundOverride||ev?.eventBackground||scenarioBackground(scenario,'adventureBackground')||scenario?.image||'';
}
function applyEventBackground(){
 const node=$('novel');if(!node)return;
 // Keep the final event backdrop visible until the transition away from the novel screen completes.
 // Clearing eventProgress before go('home') previously exposed the shared novel background for a frame.
 if(screen==='novel'&&!state?.eventProgress)return;
 const path=state?.eventProgress?activeEventBackground():'';
 if(path){node.style.backgroundImage=`url("${path.replaceAll('"','%22')}")`;node.style.backgroundPosition='center';node.style.backgroundSize='cover'}
 else if(commonAssets.images?.novel){node.style.backgroundImage=`url("${commonAssets.images.novel.replaceAll('"','%22')}")`}
 else node.style.removeProperty('background-image');
}
function applyCommonImages(){
 const scenario=state?.adventure?item('scenarios',state.adventure.scenarioId):null;
 const adventureNode=$('adventure');
 if(adventureNode){
  if(state?.adventure){
   setVerifiedBackground('adventure',[
    scenario?.adventureBackground,
    discoveredBackgrounds.scenarios[scenario?.id]?.adventureBackground,
    commonAssets.images?.['select-scenario']
   ]);
  }else{
   ++backgroundRequestTokens.adventure;
   adventureNode.classList.remove('scenario-run-backdrop');
   const path=commonAssets.images?.['select-scenario']||'';
   adventureNode.style.backgroundImage=path?`url("${path.replaceAll('"','%22')}")`:'';
  }
 }
 const enemy=battle?.enemy;
 setVerifiedBackground('battle',[
  enemy?.battleBackground,
  discoveredBackgrounds.enemies[enemy?.id]?.battleBackground,
  scenario?.battleBackground,
  discoveredBackgrounds.scenarios[scenario?.id]?.battleBackground,
  commonAssets.images?.battle
 ]);
 // Novel background is exclusively managed by applyEventBackground().
 // Do not reset it to the common image while leaving an OP/event.
 for(const key of ['title','select','home','status','shop','items-page']){
  const node=$(key);if(!node)continue;
  const path=commonAssets.images?.[key]||'';
  if(path){node.style.backgroundImage=`url("${path.replaceAll('"','%22')}")`;node.style.backgroundPosition='center';node.style.backgroundSize='cover'}
  else node.style.removeProperty('background-image');
 }
 applyEventBackground();
 applyCollectionBackground();
 const homeButtons={save:document.getElementById('save'),shop:document.querySelector('#home [data-go=shop]'),adventure:document.querySelector('#home [data-go=adventure]'),status:document.querySelector('#home [data-go=status]'),items:document.querySelector('#home [data-go=items-page]'),collection:document.querySelector('#home [data-go=collection]')};
 for(const [key,node] of Object.entries(homeButtons)){if(!node)continue;const src=commonAssets.images?.['homeButton_'+key];const existing=node.querySelector('.custom-button-art');if(existing&&existing.getAttribute('src')===src)continue;existing?.remove();node.classList.remove('has-button-image');if(src){const im=document.createElement('img');im.className='custom-button-art';im.alt='';im.src=src;im.onload=()=>node.classList.add('has-button-image');im.onerror=()=>{im.remove();node.classList.remove('has-button-image')};node.append(im)}}
 const noka=document.querySelector('#status .status-art img');if(noka&&commonAssets.images?.noka){const frame=noka.closest('.status-art');frame?.classList.remove('missing-art');noka.hidden=false;noka.onerror=()=>{noka.hidden=true;frame?.classList.add('missing-art')};noka.onload=()=>{noka.hidden=false;frame?.classList.remove('missing-art')};noka.src=commonAssets.images.noka}
 const mini=$('hero'),miniSrc=commonAssets.images?.homeMiniNoka;if(mini&&(!miniSrc||mini.querySelector('img')?.getAttribute('src')!==miniSrc)){mini.querySelector('img')?.remove();mini.classList.toggle('mini-noka',!!miniSrc);if(miniSrc){const im=document.createElement('img');im.src=miniSrc;im.alt='前田ノカ';im.onerror=()=>{im.remove();mini.classList.remove('mini-noka')};mini.append(im)}}
 const shopNode=document.querySelector('#shop .shop-npc');
 if(shopNode){const src=shopPortraitType==='B'?(shopExpression||commonAssets.images?.shopNpcB||commonAssets.images?.shopNpc):commonAssets.images?.shopNpc;const pos=collectionConfig.shopPortraitSettings||{};const settings=pos[shopPortraitType]||{};shopNode.style.setProperty('--portrait-x',`${Number(settings.x)||0}px`);shopNode.style.setProperty('--portrait-scale',`${Math.max(25,Math.min(250,Number(settings.scale)||100))/100}`);swapPortraitImage(shopNode,src,'shop-portrait-layer');}
 for(const [selector,key] of [['#gacha-art-equipment','shopGachaEquipment'],['#gacha-art-skills','shopGachaSkills']]){const node=document.querySelector(selector);if(!node)continue;const src=commonAssets.images?.[key];const existing=node.querySelector('.common-custom-art');if(existing&&existing.getAttribute('src')===src)continue;existing?.remove();if(src){const im=document.createElement('img');im.className='common-custom-art';im.alt='';im.src=src;im.onload=()=>node.classList.add('custom-art-ready');im.onerror=()=>{im.remove();node.classList.remove('custom-art-ready')};node.append(im)}else node.classList.remove('custom-art-ready')}

}
function swapPortraitImage(node,src,cls){
 const wanted=String(src||'');
 if(node.dataset.portraitWanted===wanted)return;
 node.dataset.portraitWanted=wanted;
 const token=String((Number(node.dataset.portraitGeneration)||0)+1);
 node.dataset.portraitGeneration=token;
 const clear=()=>node.querySelectorAll('.'+cls).forEach(im=>im.remove());
 if(!wanted){clear();node.classList.remove('custom-art-ready');return}
 const incoming=new Image();
 incoming.className=cls;incoming.dataset.src=wanted;incoming.alt='';
 const show=()=>{
  if(node.dataset.portraitGeneration!==token)return;
  // Do not retain the preceding portrait beneath the new one.
  clear();
  incoming.style.transition='none';incoming.style.opacity='0';
  node.append(incoming);node.classList.add('custom-art-ready');
  requestAnimationFrame(()=>{
   if(node.dataset.portraitGeneration!==token)return;
   // Force the initial opacity to be committed before the 0.1s fade.
   void incoming.offsetWidth;
   incoming.style.transition='opacity .1s linear';incoming.style.opacity='1';
  });
 };
 incoming.onload=show;
 incoming.onerror=()=>{if(node.dataset.portraitGeneration===token)node.dataset.portraitWanted=''};
 incoming.src=wanted;
 if(incoming.complete&&incoming.naturalWidth>0)show();
}
function prepareShopPortraitEntry(){
 const node=document.querySelector('#shop .shop-npc');
 if(!node)return;
 // Clear previous visit's layers while the outgoing screen is still visible.
 node.querySelectorAll('.shop-portrait-layer').forEach(im=>im.remove());
 node.dataset.portraitWanted='';
 node.dataset.portraitGeneration=String((Number(node.dataset.portraitGeneration)||0)+1);
 node.classList.remove('custom-art-ready');
}
function commonImgSrc(path){if(path==='assets/ui/coin.png')return cqImageUrl(commonImg('coin',path));if(path==='assets/ui/medicine.png')return cqImageUrl(commonImg('medicine',path));return cqImageUrl(path)}
document.getElementById('voice-volume')?.addEventListener('input',e=>cqSetVoiceVolume(e.target.value));if(document.getElementById('voice-volume'))document.getElementById('voice-volume').value=Math.round(voiceVolume*100);
document.getElementById('se-volume')?.addEventListener('input',e=>{seVolume=Number(e.target.value)/100;localStorage.setItem('cq-se-volume',e.target.value);cqRefreshSE()});if(document.getElementById('se-volume'))document.getElementById('se-volume').value=Math.round(seVolume*100);
fetch('data/common_assets.json',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(v=>{if(!v)return;Object.assign(commonAssets,v);for(const key of ['home','adventure','battle','victory','defeat'])if(v.bgm?.[key])music.settings[key]=v.bgm[key];applyCommonImages();refreshSharedBackButtons();if(state)renderAdventure();musicSync()}).catch(()=>{});
let collectionExpression=null,collectionExpressionTimer=null,collectionExpressionAudio=null,collectionExpressionSerial=0;
let shopExpression=null,shopExpressionTimer=null,shopExpressionAudio=null,shopExpressionSerial=0;
function resetShopExpression(){shopExpressionSerial++;if(shopExpressionTimer!==null){clearTimeout(shopExpressionTimer);shopExpressionTimer=null}if(shopExpressionAudio){shopExpressionAudio.pause();shopExpressionAudio=null}shopExpression=null;if(screen==='shop')applyCommonImages()}
let shopPortraitType='A';
function playShopAudio(path,onFinish,isVoice=false){
 if(!/^assets\/(?:voices|audio\/se)\/[\w./-]+\.mp3$/i.test(path||''))return null;
 try{const audio=new Audio(cqAssetUrl(path));for(const event of ['ended','error','cq-play-failed'])audio.addEventListener(event,onFinish,{once:true});if(isVoice)cqPlayVoice(audio);else{cqSetSE(audio);audio.play().catch(onFinish)}return audio}catch{return null}
}
function shopExpressionVoice(key){
 if(screen!=='shop')return;
 resetShopExpression();const serial=shopExpressionSerial;
 shopExpression=shopPortraitType==='B'?(collectionConfig.shopExpressions?.[key]||null):null;
 if(shopExpression)applyCommonImages();
 const finish=()=>{if(serial!==shopExpressionSerial)return;shopExpression=null;shopExpressionAudio=null;if(shopExpressionTimer!==null){clearTimeout(shopExpressionTimer);shopExpressionTimer=null}if(screen==='shop')applyCommonImages()};
 const choose=arr=>Array.isArray(arr)&&arr.length?arr[Math.floor(Math.random()*arr.length)]:'';
 const fixed=collectionConfig.shopSE?.[key]||'';
 const voice=choose(collectionConfig.shopRandomVoices?.[key])||choose(collectionConfig.voices?.[key]);
 const se=playShopAudio(fixed,()=>{},false);
 const spoken=playShopAudio(voice,finish,true);
 shopExpressionAudio=spoken||se;
 if(!spoken){if(se){for(const event of ['ended','error','cq-play-failed'])se.addEventListener(event,finish,{once:true});shopExpressionTimer=setTimeout(finish,2000)}else shopExpressionTimer=setTimeout(finish,2000)}
}
function resetCollectionExpression(){
 collectionExpressionSerial++;
 if(collectionExpressionTimer!==null){clearTimeout(collectionExpressionTimer);collectionExpressionTimer=null}
 if(collectionExpressionAudio){collectionExpressionAudio.pause();collectionExpressionAudio=null}
 collectionExpression=null;
 if(screen==='collection')renderCollection();
}
function collectionExpressionVoice(key){
 if(screen!=='collection')return;
 resetCollectionExpression();
 const serial=collectionExpressionSerial;
 const configured=collectionConfig.expressions?.[key]||'';
 if(configured){collectionExpression=configured;renderCollection()}
 const paths=collectionConfig.voices?.[key]||[];
 const path=Array.isArray(paths)&&paths.length?paths[Math.floor(Math.random()*paths.length)]:'';
 const finish=()=>{if(serial!==collectionExpressionSerial)return;collectionExpressionAudio=null;collectionExpression=null;if(collectionExpressionTimer!==null){clearTimeout(collectionExpressionTimer);collectionExpressionTimer=null}if(screen==='collection')renderCollection()};
 // SEがない場合・再生できない場合は2秒後に通常表情へ戻す。
 if(!/^assets\/(?:voices|audio\/se)\/[\w.-]+\.mp3$/i.test(path)){collectionExpressionTimer=setTimeout(finish,2000);return}
 try{
  const audio=new Audio(cqAssetUrl(path));collectionExpressionAudio=audio;
  audio.addEventListener('ended',finish,{once:true});
  for(const event of ['error','cq-play-failed'])audio.addEventListener(event,()=>{if(serial===collectionExpressionSerial){clearTimeout(collectionExpressionTimer);collectionExpressionTimer=setTimeout(finish,2000)}},{once:true});
  cqPlayVoice(audio);
 }catch(e){collectionExpressionTimer=setTimeout(finish,2000)}
}
// Collection voices are handled separately by the collection expression player.
fetch('data/characters.json',{cache:'no-store'}).then(r=>r.ok?r.json():[]).then(rows=>{characterRows=Array.isArray(rows)?rows:[];if(state&&screen==='collection')renderCollection()}).catch(console.warn);
fetch('data/collection.json',{cache:'no-store'}).then(r=>r.ok?r.json():{}).then(v=>{collectionConfig=v||collectionConfig;applyCollectionBackground();if(state)renderCollection()}).catch(()=>{});
let battle=null;
let battleLocked=false;const BATTLE_DELAY={startup:530,result:820,between:620,guestSupport:900,guestLead:550,victory:850};const sleep=ms=>new Promise(r=>setTimeout(r,ms));const battleAudio=new Audio();
let bookSelected=null;const DIFFICULTIES=['EASY','NORMAL','HARD'];const DIFF_STATS={EASY:{hp:.75,atk:.75,def:.75,spd:1},NORMAL:{hp:1,atk:1,def:1,spd:1},HARD:{hp:1.5,atk:1.3,def:1.3,spd:1.2}};
let homeDialogueRows=[];
fetch('data/home_dialogues.json',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(data=>{const rows=Array.isArray(data)?data:data?.dialogues;homeDialogueRows=Array.isArray(rows)?rows:[]}).catch(e=>console.warn('ホーム台詞読込失敗',e));
function homeDialogueEligible(row){
 if(!row||typeof row.id!=='string'||!row.id||typeof row.text!=='string'||!row.text.trim()||!Number.isFinite(Number(row.weight??10))||!(Number(row.weight??10)>0))return false;
 switch(row.type||'normal'){
 case 'normal':return true;
 case 'guest':return !!row.targetId&&equippedGuestIds().includes(row.targetId);
 case 'scenario':{const record=state?.scenarios?.[row.targetId];return !!record&&(Number(record.clears)>0||Object.values(record.difficulties||{}).some(r=>Number(r?.clears)>0));}
 default:return false;
 }
}
// A weighted draw without replacement. Normal, guest and cleared-world lines
// share one cycle; a new eligible ID can join the current cycle immediately.
function pickHomeDialogue(){
 if(!state)return null;
 const eligible=homeDialogueRows.filter(homeDialogueEligible);
 if(!eligible.length)return null;
 const history=state.homeDialogue??={};
 const known=new Set(homeDialogueRows.map(row=>row?.id));
 const seen=new Set(Array.isArray(history.seen)?history.seen.filter(id=>known.has(id)):[]);
 let rows=eligible.filter(row=>!seen.has(row.id));
 if(!rows.length){
  seen.clear();
  const alternatives=eligible.filter(row=>row.id!==history.last);
  rows=alternatives.length?alternatives:eligible;
 }
 let roll=Math.random()*rows.reduce((sum,row)=>sum+Number(row.weight??10),0);
 let chosen=rows[rows.length-1];
 for(const row of rows){roll-=Number(row.weight??10);if(roll<0){chosen=row;break}}
 seen.add(chosen.id);
 history.seen=[...seen];history.last=chosen.id;
 return chosen;
}


function fit(){const s=Math.min(innerWidth/1920,innerHeight/1080);$('stage').style.transform=`scale(${s})`;}addEventListener('resize',fit);fit();
const SLOT_UNLOCK_COST={equipment:30,item:30,guest:30};
function slotCost(kind){return Math.max(0,Math.floor(Number(commonAssets.slotUnlockCosts?.[kind]??SLOT_UNLOCK_COST[kind])||0))}
function fresh(){return {version:1,player:{level:1,hp:10,maxHp:10,atk:1,def:1,spd:1,coins:10,medicine:0},inventory:{equipment:[],items:[],guests:[],skills:[]},equipped:{equipment:null,item:null,guest:null,equipment2:null,item2:null,guest2:null,skills:[null,null,null]},flags:{},counters:{save:{},scenario:{}},eventDrawPools:{save:{},scenario:{}},scenarios:{},homeDialogue:{pending:null},adventure:null,battle:null,novel:null,upgrades:{hp:0,atk:0,def:0,spd:0},slotUnlocks:{equipment:false,item:false,guest:false},redeemedCodes:[],shopUnlocks:{},collectionReports:{},achievements:{},collectionBook:{equipment:[],items:[],skills:[],guests:[]},itemLevels:{},bookmarksUnlocked:{},guestAffection:{},guestEventsDone:{},pendingGuestEvent:null,pendingGuestEvents:[],eventProgress:null,eventBattlePending:false}}
// Stage 41: defensive save validation and last-known-good backup per slot.
const saveBackupKey=key=>key+'_backup';
const safeRecord=o=>o&&typeof o==='object'&&!Array.isArray(o);
const safeCount=(n,fallback=0)=>Number.isFinite(Number(n))?Math.max(0,Math.floor(Number(n))):fallback;
function normalize(s){
 if(!safeRecord(s)||s.version!==1||!safeRecord(s.player)||!Number.isFinite(s.player.level)||s.player.level<1)return null;
 const defaults=fresh();
 s.favorites=safeRecord(s.favorites)?s.favorites:{};
 for(const k of Object.keys(TYPES))s.favorites[k]=Array.isArray(s.favorites[k])?[...new Set(s.favorites[k].filter(x=>typeof x==='string'))]:[];
 for(const k of ['level','maxHp','hp','atk','def','spd','coins','medicine'])s.player[k]=safeCount(s.player[k],defaults.player[k]);
 s.player.level=Math.max(1,s.player.level);s.player.maxHp=Math.max(1,s.player.maxHp);s.player.hp=Math.min(s.player.maxHp,s.player.hp);
 s.inventory=safeRecord(s.inventory)?s.inventory:{};
 for(const k of Object.keys(TYPES))s.inventory[k]=Array.isArray(s.inventory[k])?[...new Set(s.inventory[k].filter(x=>typeof x==='string'))]:[];
 s.collectionBook=safeRecord(s.collectionBook)?s.collectionBook:{};
 for(const k of ['equipment','items','skills','guests'])s.collectionBook[k]=Array.isArray(s.collectionBook[k])?[...new Set(s.collectionBook[k].filter(id=>typeof id==='string'))]:[];
 s.equipped=safeRecord(s.equipped)?s.equipped:{};
 for(const k of ['equipment','item','guest','equipment2','item2','guest2'])if(typeof s.equipped[k]!=='string')s.equipped[k]=null;
 s.slotUnlocks=safeRecord(s.slotUnlocks)?s.slotUnlocks:{};for(const k of ['equipment','item','guest'])s.slotUnlocks[k]=s.slotUnlocks[k]===true;
 s.equipped.skills=Array.isArray(s.equipped.skills)?s.equipped.skills.slice(0,3).map(x=>typeof x==='string'?x:null):[];
 while(s.equipped.skills.length<3)s.equipped.skills.push(null);
 for(const k of ['flags','scenarios','homeDialogue','upgrades','itemLevels','bookmarksUnlocked','guestAffection','guestEventsDone','shopUnlocks','collectionReports'])if(!safeRecord(s[k]))s[k]=structuredClone(defaults[k]);
 s.counters=safeRecord(s.counters)?s.counters:{save:{},scenario:{}};for(const scope of ['save','scenario']){if(!safeRecord(s.counters[scope]))s.counters[scope]={};for(const [id,value] of Object.entries(s.counters[scope])){if(!id.trim()||!Number.isFinite(Number(value)))delete s.counters[scope][id];else s.counters[scope][id]=Math.max(0,Math.floor(Number(value)))}}
 s.redeemedCodes=Array.isArray(s.redeemedCodes)?[...new Set(s.redeemedCodes.filter(x=>typeof x==='string'))]:[];for(const k of ['hp','atk','def','spd'])s.upgrades[k]=safeCount(s.upgrades[k]);
 for(const [k,v] of Object.entries(s.guestAffection))s.guestAffection[k]=Math.min(20,safeCount(v));
 if(!safeRecord(s.adventure))s.adventure=null;
 if(s.adventure){s.adventure.uses=safeRecord(s.adventure.uses)?s.adventure.uses:{};s.adventure.coins=safeCount(s.adventure.coins);s.adventure.area=safeCount(s.adventure.area);s.adventure.pendingTrapDamage=safeCount(s.adventure.pendingTrapDamage);}
 if(!safeRecord(s.eventProgress))s.eventProgress=null;
 s.achievements=safeRecord(s.achievements)?s.achievements:{};for(const k of ['seconds','battles','wins','losses','coins','medicine','gacha','chests','adventures','maxDamage','hpOneWin'])s.achievements[k]=safeCount(s.achievements[k]);
 const pendingTitles=s.titles?.pending, unreadTitles=s.titles?.unread ?? pendingTitles;
 s.titles={unlocked:[...new Set(Array.isArray(s.titles?.unlocked)?s.titles.unlocked.filter(x=>typeof x==='string'):[])],equipped:typeof s.titles?.equipped==='string'?s.titles.equipped:null};if(!s.titles.unlocked.includes(s.titles.equipped))s.titles.equipped=null;
 s.titles.pending=[...new Set(Array.isArray(pendingTitles)?pendingTitles.filter(id=>s.titles.unlocked.includes(id)):[])];
 s.titles.unread=[...new Set(Array.isArray(unreadTitles)?unreadTitles.filter(id=>s.titles.unlocked.includes(id)):[])];
 s.loadoutPresets=Array.from({length:5},(_,i)=>{const p=s.loadoutPresets?.[i];return safeRecord(p)&&safeRecord(p.equipped)?{name:String(p.name||`セット${i+1}`).slice(0,24),equipped:p.equipped,...(p.titleId===null||typeof p.titleId==='string'?{titleId:p.titleId}:{})}:null});
 s.eventBattlePending=!!s.eventBattlePending;
 return s;
}
function parseSave(raw){if(!raw)return null;try{return normalize(JSON.parse(raw))}catch{return null}}
function load(key){
 try{const primary=parseSave(localStorage.getItem(key));if(primary)return primary;
 const backup=parseSave(localStorage.getItem(saveBackupKey(key)));if(backup){backup.recoveredFromBackup=true;return backup}
 return null}catch{return null}
}
function write(key){
 if(!state||!saveSafe())return false;
 try{
  const old=localStorage.getItem(key);
  // Never overwrite a valid backup with a damaged primary save.
  if(parseSave(old))localStorage.setItem(saveBackupKey(key),old);
  syncCollectionBook(); unlockTitles();
  const snapshot=JSON.stringify({...state,adventure:null,battle:null,novel:null,eventProgress:null,eventBattlePending:false,eventBattlePendingPortrait:false,pendingGuestEvent:null,pendingGuestEvents:[],recoveredFromBackup:false,savedAt:new Date().toISOString(),location:'ホーム'});
  if(!parseSave(snapshot))throw Error('invalid save');
  localStorage.setItem(key,snapshot);return true;
 }catch(e){notice('保存に失敗しました。ブラウザの保存領域をご確認ください。');return false}
}
function syncCollectionBook(){
 if(!state)return false;
 if(!safeRecord(state.collectionBook))state.collectionBook={};
 let changed=false;
 for(const kind of ['equipment','items','skills','guests']){
  const existing=Array.isArray(state.collectionBook[kind])?state.collectionBook[kind]:[];
  const known=new Set(existing);
  for(const id of state.inventory?.[kind]||[])if(typeof id==='string'&&!known.has(id)){known.add(id);changed=true}
  state.collectionBook[kind]=[...known];
 }
 // Weapon-exclusive skills enter the encyclopedia as soon as the weapon
 // reaches the level that unlocks them. This does not grant the skill.
 const skillKnown=new Set(state.collectionBook.skills);
 for(const weaponId of state.inventory?.equipment||[]){
  const weapon=item('equipment',weaponId);
  if(!weapon)continue;
  const weaponLv=ownedLevel('equipment',weaponId);
  for(const spec of weapon.weaponSkills||[]){
   if(!spec?.skillId||!catalog.skills?.some(skill=>skill.id===spec.skillId))continue;
   if(weaponSkillLevel(spec,weaponLv)>0&&!skillKnown.has(spec.skillId)){
    skillKnown.add(spec.skillId);
    changed=true;
   }
  }
 }
 state.collectionBook.skills=[...skillKnown];
 return changed;
}
// Only stable home/base state may be persisted. Never capture in-flight events or battles.
function saveSafe(){return !recallOriginal&&!!state&&!state.adventure&&!state.eventProgress&&!state.eventBattlePending&&!battle&&!state.battle&&screen!=='battle'&&screen!=='novel'&&['home','shop','status','items-page','collection','adventure','select'].includes(screen)}

function recordTitleDamage(n){if(!state||(!battle?.inAdventure&&!(TEST_MODE&&battle))||recallOriginal||state.eventProgress?.recall)return;state.achievements??={};state.achievements.maxDamage=Math.max(state.achievements.maxDamage||0,Math.max(0,Number(n)||0));}
function titleCollectionCounts(){const rows=catalog.titles||[],owned=new Set(state?.titles?.unlocked||[]);return [rows.filter(r=>owned.has(r.id)).length,rows.length];}
// Draft guests remain editable, but never block public completion goals.
function completionGuestRows(){return (catalog.guests||[]).filter(row=>row.excludeFromCompletion!==true);}
function titleProgress(row,cache={}){
 if(row.condition.type==='allTitles'){
  const prereq=Array.isArray(row.condition.requiredIds)?[...new Set(row.condition.requiredIds.filter(id=>id!==row.id))]:[];
  const acquired=cache.titleIds??=new Set(state.titles?.unlocked||[]);
  const current=prereq.filter(id=>acquired.has(id)).length;
  return {current,goal:prereq.length,complete:prereq.length>0&&current===prereq.length};
 }
 if(row.condition.type==='playerLevel'){
  const current=Number(state.player.level)||0,goal=row.condition.value;
  return {current,goal,complete:current>=goal};
 }
 if(row.condition.type==='finalWithoutMeteor'){
  const complete=!!state.flags?.['C007:withoutMeteor:clear'];
  const current=complete?10:FINAL_LEGACY_BOSSES.filter(id=>finalBookCleared('withoutMeteor',id)).length;
  return {current,goal:10,complete};
 }
 const {type,value,target}=row.condition;const a=state.achievements||{}, f=state.flags||{};
 if(type==='counter'){const n=Number(state.counters?.save?.[target]||0);return {current:n,goal:value,complete:value>0&&n>=value};}
 if(type==='wallet'){const n=Number(state.player.coins||0);return {current:n,goal:value,complete:n>=value};}
 if(!['all','collection','requests','guest','affectionHalf','affectionMax','allAffection','scenario'].includes(type)){const n=Number(a[type]||0);return {current:n,goal:value,complete:value>0&&n>=value};}
 const known=k=>{const all=(k==='guests'?completionGuestRows():(catalog[k]||[])).filter(r=>k!=='skills'||!/^K(?:[2-9]\d{2}|\d{4,})$/i.test(r.id));const ids=new Set([...(state.collectionBook?.[k]||[]),...(state.inventory?.[k]||[])]);return [all.filter(r=>ids.has(r.id)||f['obtained:'+r.id]).length,all.length]};
 const getRequests=()=>cache.requests??=(function(){const req=(collectionConfig.requests||[]).filter(r=>r.enabled!==false);return [req.filter(r=>state.collectionReports?.[r.id]).length,req.length]})();
 const getRecalls=()=>cache.recall??=(function(){const recall=new Set();for(const c of catalog.scenarios||[])for(const d of scenarioDifficulties(c))for(const area of scenarioAreas(c,d)){const ev=item('events',area.eventId);if(area.mode==='EVENT'&&ev?.steps?.some(x=>x.type==='NOVEL'))recall.add(ev.id)}return [[...recall].filter(id=>f['event-viewed:'+id]).length,recall.size]})();
 const pair=k=>k==='requests'?getRequests():k==='recall'?getRecalls():['equipment','items','skills','guests'].includes(k)?(cache[k]??=known(k)):[0,0];
 const guestRows=cache.completionGuests??=completionGuestRows();
 const aff=guestRows.map(g=>Number(state.guestAffection?.[g.id]||0));
 let n=0,goal=value;
 if(type==='all'){[n,goal]=pair(target);}
 else if(type==='collection'){const p=[...['requests','recall','equipment','items','skills','guests'].map(pair),[characterRows.filter(characterUnlocked).length,characterRows.length]];const total=p.reduce((s,x)=>s+x[1],0);n=total?100*p.reduce((s,x)=>s+x[0],0)/total:0;}
 else if(type==='requests')n=getRequests()[0];
 else if(type==='guest')n=Number(state.guestAffection?.[target]||0);
 else if(type==='affectionHalf')n=aff.filter(x=>x>=10).length;
 else if(type==='affectionMax'||type==='allAffection'){n=aff.filter(x=>x>=20).length;if(type==='allAffection')goal=aff.length;}
 else if(type==='scenario'){if(target==='C007')n=Number(state.scenarios?.C007?.difficulties?.HARD?.clears||0);else{const ids=['C001','C002','C003','C004','C005','C006'];const ds=target==='legacy'?['EASY','NORMAL','HARD']:[target];goal=ids.length*ds.length;n=ids.reduce((s,id)=>s+ds.filter(d=>state.scenarios?.[id]?.difficulties?.[d]?.clears>0).length,0);}}
 else n=Number(a[type]||0);
 return {current:n,goal,complete:goal>0&&n>=goal};
}
function queueTitleNotice(id){(state.titles.pending??=[]).push(id);(state.titles.unread??=[]).push(id);}
function unlockTitles(){if(!state||recallOriginal||!saveSafe())return [];state.titles??={unlocked:[],equipped:null};const added=[],cache={};const rows=catalog.titles||[];for(const batch of [rows.filter(r=>r.condition?.type!=='allTitles'),rows.filter(r=>r.condition?.type==='allTitles')]){for(const row of batch){if(!state.titles.unlocked.includes(row.id)&&titleProgress(row,cache).complete){state.titles.unlocked.push(row.id);queueTitleNotice(row.id);added.push(row.id);}}}return added;}

function auto(){if(saveSafe())write(AUTO)}
// Pending notifications belong to the save, not to a transient screen or battle.
function renderTitleNotification(){
 const box=$('title-unlock-notice');if(!box)return;
 const pending=state?.titles?.pending||[];
 const rows=pending.map(id=>catalog.titles?.find(r=>r.id===id)).filter(Boolean);
 const visible=screen==='home'&&saveSafe()&&!busy&&!document.querySelector('.modal.open, #reward-modal.open, #modal.open, #picker.open')&&rows.length>0;
 box.hidden=!visible;if(!visible)return;
 const batch=rows.slice(0,3);$('title-unlock-text').textContent=batch.map(r=>`[${r.rank}] ${r.name}`).join(' ／ ')+(rows.length>3?`　ほか${rows.length-3}件`:'');
 $('title-unlock-confirm').onclick=()=>{if(screen!=='home'||!saveSafe())return;const old=state.titles.pending;const ids=new Set(batch.map(r=>r.id));state.titles.pending=old.filter(id=>!ids.has(id));if(!write(AUTO))state.titles.pending=old;renderTitleNotification();};
}
setInterval(renderTitleNotification,350);

// Portable backup includes both normal save slots and their recovery snapshots.
async function exportSaves(){
 const slots={};for(const [name,key] of [['auto',AUTO],['manual',MANUAL]]){
  const main=load(key),backup=parseSave(localStorage.getItem(saveBackupKey(key)));
  if(main)slots[name]={save:main,backup:backup||null};
 }
 if(!Object.keys(slots).length){notice('バックアップできるセーブデータがありません。');return}
 const data={format:'chainquest-save-backup',version:1,exportedAt:new Date().toISOString(),testMode:TEST_MODE,slots};
 if(!crypto?.subtle){notice('この環境では暗号化できません（localhost または HTTPS で起動してください）。');return}
 // Password-free encrypted container. The bundled key is not a tamper-proof secret.
 let envelope;
 try{const iv=crypto.getRandomValues(new Uint8Array(12));const key=await portableBackupKey();const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(data)));envelope={format:'chainquest-obfuscated-backup',version:2,cipher:'AES-256-GCM',iv:toB64(iv),data:toB64(new Uint8Array(cipher))}}catch{notice('バックアップの暗号化に失敗しました。');return}
 const url=URL.createObjectURL(new Blob([JSON.stringify(envelope)],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download='ChainQuest_backup_'+new Date().toISOString().slice(0,10)+'.cqsave';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
}
function toB64(bytes){let s='';for(const x of bytes)s+=String.fromCharCode(x);return btoa(s)}
function fromB64(str){return Uint8Array.from(atob(str),c=>c.charCodeAt(0))}
async function portableBackupKey(){const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('ChainQuest|portable|backup|v2|client-side'));return crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])}
async function backupKey(password,salt){const raw=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:250000,hash:'SHA-256'},raw,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
async function importSaves(file){
 if(!file)return;
 try{
  if(file.size>5*1024*1024)throw Error('ファイルが大きすぎます。');
  let data=JSON.parse(await file.text());
  if(data?.format==='chainquest-obfuscated-backup'){
   if(!crypto?.subtle)throw Error('読み込みにはlocalhostまたはHTTPSが必要です。');
   if(data.version!==2||data.cipher!=='AES-256-GCM')throw Error('未対応のバックアップ形式です。');
   try{const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:fromB64(data.iv)},await portableBackupKey(),fromB64(data.data));data=JSON.parse(new TextDecoder().decode(plain))}catch{throw Error('バックアップが破損しているか、形式が正しくありません。')}
  }
  if(data?.format==='chainquest-encrypted-backup'){
   if(!crypto?.subtle)throw Error('暗号化バックアップの読み込みにはlocalhostまたはHTTPSが必要です。');
   if(data.version!==1||data.iterations!==250000||data.cipher!=='AES-256-GCM')throw Error('未対応の暗号化形式です。');
   const password=prompt('バックアップのパスワードを入力してください');if(password===null)return;
   try{const key=await backupKey(password,fromB64(data.salt));const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:fromB64(data.iv)},key,fromB64(data.data));data=JSON.parse(new TextDecoder().decode(plain))}catch{throw Error('パスワードが違うか、ファイルが破損しています。')}
  }
  if(data?.format!=='chainquest-save-backup'||data.version!==1||!safeRecord(data.slots))throw Error('ChainQuestのバックアップファイルではありません。');
  if(!!data.testMode!==TEST_MODE)throw Error('通常データとテストデータは相互に読み込めません。');
  const imports=[];
  for(const [name,key] of [['auto',AUTO],['manual',MANUAL]]){
   const entry=data.slots[name];if(!entry)continue;
   const restored=parseSave(JSON.stringify(entry.save));
   if(!restored)throw Error(name+'のセーブデータが不正です。');
   const backup=entry.backup==null?null:parseSave(JSON.stringify(entry.backup));
   if(entry.backup!=null&&!backup)throw Error(name+'の予備データが不正です。');
   imports.push({name,key,restored,backup});
  }
  if(!imports.length)throw Error('読み込めるセーブデータがありません。');
  modal('バックアップを読み込みますか？ 現在の同じセーブ枠は上書きされます。',()=>{
   try{
    // Stage all data before modifying storage, so a quota failure does not silently erase old saves.
    const old=new Map();for(const {key} of imports)for(const k of [key,saveBackupKey(key)])old.set(k,localStorage.getItem(k));
    try{for(const {key,restored,backup} of imports){localStorage.setItem(key,JSON.stringify({...restored,recoveredFromBackup:false}));if(backup)localStorage.setItem(saveBackupKey(key),JSON.stringify(backup));else localStorage.removeItem(saveBackupKey(key))}}
    catch(e){for(const [k,v] of old){if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v)}throw e}
    state=null;renderSaves();notice('バックアップを読み込みました。セーブ枠を選択してください。',3000);
   }catch{notice('読み込みに失敗しました。保存領域を確認してください。',3500)}
  });
 }catch(e){notice('読み込み不可：'+e.message,3500)}
}
$('save-export').onclick=exportSaves;
$('save-import').onclick=()=>$('save-import-file').click();
$('save-import-file').onchange=e=>{const file=e.target.files?.[0];e.target.value='';importSaves(file)};

function escape(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
const cqCatalogIndexes=new WeakMap();
function item(k,id){const rows=catalog[k];let index=rows&&cqCatalogIndexes.get(rows);if(rows&&!index){index=new Map();for(const row of rows)if(!index.has(row.id))index.set(row.id,row);cqCatalogIndexes.set(rows,index);}const raw=index?.get(id);if(!raw||!['equipment','guests','skills'].includes(k))return raw;const lv=state?.itemLevels?.[k+':'+id]||1;const override=raw.levels?.[lv]||raw.levels?.[String(lv)]||{};return {...raw,...override,id:raw.id,name:raw.name,rank:raw.rank,levels:raw.levels}}
const UPGRADE_COST={C:[3,5],B:[5,8],A:[8,12],S:[12,18]};
let itemCategory='equipment',itemSelected=null;
function ownedLevel(k,id){return state.itemLevels?.[k+':'+id]||1}
function isFavorite(kind,id){return !!state?.favorites?.[kind]?.includes(id)}
function favoriteOrder(kind,ids){return [...ids].sort((a,b)=>Number(isFavorite(kind,b))-Number(isFavorite(kind,a))||String(a).localeCompare(String(b),undefined,{numeric:true,sensitivity:'base'}))}
function favoriteRow(root,b,kind,id,refresh){
 if(!id){root.append(b);return}
 const wrap=document.createElement('div');wrap.className='favorite-row';
 const star=document.createElement('button');star.type='button';star.className='favorite-star';star.textContent=isFavorite(kind,id)?'★':'☆';star.setAttribute('aria-label',isFavorite(kind,id)?'お気に入り解除':'お気に入り登録');star.setAttribute('aria-pressed',String(isFavorite(kind,id)));
 star.onclick=ev=>{ev.stopPropagation();if(!saveSafe())return;state.favorites??={};const ids=state.favorites[kind]??=[];if(ids.includes(id))state.favorites[kind]=ids.filter(x=>x!==id);else ids.push(id);auto();refresh()};
 wrap.append(b,star);root.append(wrap);
}
function renderItemPage(){if(!state)return;const tabs=$('item-tabs'),list=$('item-owned-list'),detail=$('item-detail');if(!tabs)return;tabs.replaceChildren();list.replaceChildren();for(const [kind,label] of Object.entries(TYPES)){const b=document.createElement('button');b.className='small-btn'+(kind===itemCategory?' selected':'');b.textContent=label;b.onclick=()=>{itemCategory=kind;itemSelected=null;renderItemPage()};tabs.append(b)}const ids=favoriteOrder(itemCategory,state.inventory[itemCategory]||[]);if(!ids.length){list.textContent='所持アイテムがありません';detail.textContent='';return}if(!ids.includes(itemSelected))itemSelected=ids[0];for(const id of ids){const row=item(itemCategory,id);if(!row)continue;const b=document.createElement('button');b.className='pick-entry'+(id===itemSelected?' selected':'');b.textContent=(row.name||id)+(['equipment','guests','skills'].includes(itemCategory)?'  Lv.'+ownedLevel(itemCategory,id):'');b.onclick=()=>{itemSelected=id;renderItemPage()};favoriteRow(list,b,itemCategory,id,renderItemPage)}const row=item(itemCategory,itemSelected);if(!row){detail.textContent='';return}detail.replaceChildren();if(itemCategory!=='skills'){const art=document.createElement('div');art.className='item-detail-art';art.innerHTML=imgHTML(itemCategory,row);detail.append(art)}const title=document.createElement('h3');const canUpgrade=itemCategory!=='items';const lv=canUpgrade?ownedLevel(itemCategory,row.id):0;title.textContent=(itemCategory==='equipment'?'['+(row.rank||'C')+'] ':'')+(row.name||row.id)+(canUpgrade?'  Lv.'+lv:'');detail.append(title);if(itemCategory==='equipment'&&row.cvEnabled&&String(row.cvText||'').trim()){const cv=document.createElement('div');cv.className='equipment-cv';cv.textContent='CV:'+row.cvText;detail.append(cv)}const desc=document.createElement('p');desc.className='item-description';appendSignedText(desc,itemCategory==='skills'?skillLevelDescription(row):row.description||'');detail.append(desc);appendCompactDetails(detail,itemCategory,row);if(itemCategory==='guests'){const h=document.createElement('div');h.innerHTML=affectionHearts(row.id);detail.append(h)}const equip=document.createElement('button');equip.className='btn';equip.textContent='装備する';equip.onclick=()=>{if(itemCategory==='skills'){const root=$('picker-list');root.replaceChildren();$('picker-detail').replaceChildren();$('picker-detail').hidden=true;$('picker-confirm').hidden=true;$('picker-title').textContent='装備するスキル枠を選択';$('picker-close').onclick=()=>{$('picker').classList.remove('open')};for(let i=0;i<3;i++){const b=document.createElement('button');b.className='pick-entry';b.textContent=`スキル${i+1}：${item('skills',state.equipped.skills[i])?.name||'未設定'}`;b.onclick=()=>{if(state.equipped.skills.some((x,j)=>j!==i&&x===row.id)){notice('同じスキルは複数枠に設定できません');return}state.equipped.skills[i]=row.id;$('picker').classList.remove('open');auto();update();notice('装備しました',325)};root.append(b)}$('picker').classList.add('open');return}const slots=pickerSlotDefs(itemCategory);
 const applyItemSlot=(index)=>{for(const slot of slots){if(slot.index!==index&&pickerSlotId(itemCategory,slot.index)===row.id)setPickerSlot(itemCategory,slot.index,null)}setPickerSlot(itemCategory,index,row.id);$('picker').classList.remove('open');auto();update();notice('装備しました',325)};
 if(slots.length===1){applyItemSlot(slots[0].index);return}
 const root=$('picker-list'),detailPanel=$('picker-detail');root.replaceChildren();detailPanel.replaceChildren();
 $('picker-title').textContent='装備する枠を選択';
 for(const slot of slots){const b=document.createElement('button');b.className='pick-entry';const current=item(itemCategory,pickerSlotId(itemCategory,slot.index));b.textContent=`${slot.label}：${current?.name||'未装備'}`;b.onclick=()=>applyItemSlot(slot.index);root.append(b)}
 $('picker-confirm').hidden=true;detailPanel.hidden=true;
 $('picker-close').onclick=()=>{$('picker').classList.remove('open')};$('picker').classList.add('open')};detail.append(equip);if(canUpgrade){const rank=String(row.rank||'C').toUpperCase(),cost=(UPGRADE_COST[rank]||UPGRADE_COST.C)[lv-1];const up=document.createElement('button');up.className='btn';if(lv>=3)up.textContent='Lv.3';else{up.textContent='強化 ';const med=commonAssets.images?.medicine;if(med){const icon=document.createElement('img');icon.src=cqImageUrl(med);icon.alt='おくすり';icon.className='upgrade-medicine-icon';up.append(icon)}else up.append(' 💊');up.append(' ×'+cost)};up.disabled=lv>=3||state.player.medicine<cost||!!state.adventure;up.onclick=()=>modal(`${row.name}を
Lv.${lv+1}に強化しますか？
（おくすり×${cost}）`,()=>{if(state.player.medicine<cost||ownedLevel(itemCategory,row.id)!==lv)return;state.player.medicine-=cost;achievementAdd("medicine",cost);state.itemLevels[itemCategory+':'+row.id]=lv+1;auto();update();renderItemPage();const eventId=itemCategory==='equipment'&&lv+1===3?row.level3EventId:null;const eventKey='equipmentLv3:'+row.id;if(eventId&&!state.flags[eventKey]&&catalog.events.some(e=>e.id===eventId)){state.flags[eventKey]=true;auto();notifyDialog('強化成功',`${row.name} Lv.${lv+1}`,null,()=>runEvent(eventId,{returnTo:'items-page'}))}else notifyDialog('強化成功',`${row.name} Lv.${lv+1}`)});detail.append(up);if(state.adventure){const hint=document.createElement('p');hint.textContent='冒険中は強化できません';detail.append(hint)}}}

function affectionHearts(id){const count=Math.min(10,Math.floor((state.guestAffection?.[id]||0)/2));return `<div class="affection-hearts" aria-label="好感度"><span>好感度</span>${Array.from({length:5},(_,i)=>{const n=Math.max(0,Math.min(2,count-i*2));const f=n===2?'heart_full.png':n===1?'heart_half.png':'heart_empty.png';const src=commonImg(n===2?'heartFull':n===1?'heartHalf':'heartEmpty','assets/ui/'+f);return `<span class="heart-image"><img src="${src}" alt="" onerror="this.style.display='none'">${n===2?'♥':n===1?'◐':'♡'}</span>`}).join('')}</div>`}
let guestAffectionAudio=null;
function playGuestAffectionVoice(guestId){
 if(guestAffectionAudio){guestAffectionAudio.pause();guestAffectionAudio=null}
 const cfg=item('guests',guestId)?.affectionVoice;
 if(!cfg||!Array.isArray(cfg.paths)||!cfg.paths.length)return;
 if(Math.random()*100>=Math.max(0,Math.min(100,Number(cfg.chance??100))))return;
 const paths=cfg.paths.filter(p=>/^assets\/(?:voices|audio\/se)\/[\w.-]+\.mp3$/i.test(p));
 if(!paths.length)return;
 const audio=new Audio(paths[Math.floor(Math.random()*paths.length)]);
 guestAffectionAudio=audio;cqPlayVoice(audio,Number(cfg.volume??100)/100);
 audio.onended=()=>{if(guestAffectionAudio===audio)guestAffectionAudio=null};
 
}
// ゲストスキルの専用ボイスは、ノカの共通ランダムボイスとは別チャンネルで再生。
const guestSkillVoiceAudio={auto:null,manual:null};
function playGuestSkillVoice(guestId,kind){
 const cfg=item('guests',guestId)?.[kind==='auto'?'autoSkillVoice':'manualSkillVoice'];
 if(!cfg||!Array.isArray(cfg.paths))return;
 const paths=cfg.paths.filter(p=>/^assets\/(?:voices|audio\/se)\/[\w.-]+\.mp3$/i.test(p));
 if(!paths.length||Math.random()*100>=Math.max(0,Math.min(100,Number(cfg.chance??100))))return;
 const prior=guestSkillVoiceAudio[kind];if(prior&&!prior.paused&&!prior.ended)return;
 try{const audio=new Audio(paths[Math.floor(Math.random()*paths.length)]);guestSkillVoiceAudio[kind]=audio;
 cqPlayVoice(audio,Number(cfg.volume??100)/100);
 const release=()=>{if(guestSkillVoiceAudio[kind]===audio)guestSkillVoiceAudio[kind]=null};
 audio.onended=release;audio.onerror=release;
 }catch(err){console.warn('ゲストスキルボイス再生失敗',guestId,kind,err)}
}
// アイテム装備中の冒険クリア好感度補正。他の好感度操作には影響しない。
function itemAffectionMultiplier(row){const n=Number(row?.affectionGainMultiplier??1);return Number.isInteger(n)&&n>=1&&n<=20?n:1;}
function equippedAffectionMultiplier(){return Math.max(1,...equippedItemIds().map(id=>itemAffectionMultiplier(item('items',id))))}
function itemAffectionDescription(row){const n=itemAffectionMultiplier(row);return n>1?`装備中：冒険クリア時のゲスト好感度獲得量×${n}（最大倍率のみ適用）`:'';}
function grantAffection(){const gains=[];state.pendingGuestEvents??=[];const multiplier=equippedAffectionMultiplier();for(const id of new Set(equippedGuestIds())){const old=state.guestAffection[id]||0;if(old>=20)continue;const next=Math.min(20,old+multiplier);state.guestAffection[id]=next;const guest=item('guests',id);if(next===20&&!state.guestEventsDone[id]){state.guestEventsDone[id]=true;state.pendingGuestEvents.push({guestId:id,eventId:guest?.affectionEventId||null,name:guest?.name||'ゲスト'})}gains.push({id,name:guest?.name||'ゲスト',level:next,bonus:old<10&&next>=10,hearts:affectionHearts(id)})}return gains}
function nextGuestAffectionEvent(){const pending=state?.pendingGuestEvents?.shift();if(!pending)return false;auto();if(pending.eventId&&runEvent(pending.eventId,{returnTo:'adventure',guestChain:true}))return true;notifyDialog('ゲスト専用イベント解放',`${pending.name}の専用イベントが解放されました。`,null,()=>nextGuestAffectionEvent());return true}
function equippedIds(key){return [state?.equipped?.[key],state?.slotUnlocks?.[key]?state?.equipped?.[key+'2']:null].filter(Boolean)}
function equippedGuestIds(){return equippedIds('guest')}
function equippedEquipmentIds(){return equippedIds('equipment')}
function equippedItemIds(){return equippedIds('item')}
function guestBondUnlocked(){return equippedGuestIds().some(id=>Number(state.guestAffection?.[id]||0)>=10)}
function guestBondActive(id){return Number(state?.guestAffection?.[id]||0)>=10}
function guestStats(row){
 if(!row||!guestBondActive(row.id))return row;
 const b=row.affectionBonus||{}, result={...row};
 for(const key of ['hpBonus','atkBonus','defBonus','spdBonus','accuracyBonus','criticalRateBonus','trapDisarm','trapResist','dropRateBonus','chestRateBonus'])result[key]=(Number(row[key])||0)+(Number(b[key])||0);
 result.statusResistances={...row.statusResistances};
 for(const [key,value] of Object.entries(b.statusResistances||{}))result.statusResistances[key]=(Number(result.statusResistances[key])||0)+(Number(value)||0);
 return result;
}
function equippedGuestStats(){return equippedGuestIds().map(id=>guestStats(item('guests',id))).filter(Boolean)}
function activeTitle(){const id=state?.titles?.equipped;return id&&state.titles.unlocked.includes(id)?catalog.titles?.find(r=>r.id===id):null;}
function titleBonus(type,target=null){return (activeTitle()?.effects||[]).filter(e=>e.type===type&&(!e.target||e.target===target)).reduce((n,e)=>n+(Number(e.amount)||0),0);}
// Integer rewards: probabilistic rounding preserves the advertised percentage in expectation.
function titleCoins(n){const extra=Math.max(0,n*titleBonus('coins')/100);return n+Math.floor(extra)+(extra%1>0&&Math.random()<extra%1?1:0);}
function bonus(stat){const field=(stat==='maxHp'?'hp':stat)+'Bonus';return [...equippedEquipmentIds().map(id=>item('equipment',id)),...equippedGuestStats()].reduce((sum,row)=>sum+(Number(row?.[field])||0),0)}
function effective(stat){return Math.max(stat==='maxHp'?1:0,Number(state.player[stat]||0)+bonus(stat)+titleBonus(stat))}
function upgradeCost(stat){const n=stat==='hp'?state.upgrades.hp:state.player.level-1;const cost=Math.max(1,Math.floor(n/5)+1);return stat==='hp'?cost:Math.max(1,Math.ceil(cost/2))}
// Render only the visible screen. Hidden lists are rebuilt on entry by go().
function update(){
 if(screen==='title'||!state){$('continue').disabled=!load(AUTO)&&!load(MANUAL);return}
 syncCollectionBook();
 if(screen==='home'){$('coin').innerHTML=currencyHTML();const button=$('collection-home-button');if(button)button.hidden=!collectionUnlocked();renderBookmarkHomeGuide();}
 else if(screen==='status')renderStatus();
 else if(screen==='shop'){renderShop();renderGacha()}
 else if(screen==='items-page')renderItemPage();
 else if(screen==='adventure'){renderAdventure();if(TEST_MODE&&!state.adventure)renderEnemyPicker()}
 else if(screen==='collection')renderCollection();
 refreshSharedBackButtons();
}
function coinIconHTML(n){return `<span class="inline-coin"><img src="${commonImgSrc('assets/ui/coin.png')}" alt="" onerror="this.style.display='none'">${n}</span>`}
function currencyHTML(){const p=state.player;const fmt=n=>String(Math.max(0,Math.floor(Number(n)||0))).padStart(3,'0');return `<span class="currency-entry"><img src="${commonImgSrc('assets/ui/coin.png')}" onerror="this.style.display='none'" alt="">×${fmt(p.coins)}</span><span class="currency-entry"><img src="${commonImgSrc('assets/ui/medicine.png')}" onerror="this.style.display='none'" alt="">×${fmt(p.medicine)}</span>`}
// Stage 60: reward SE. S-rank equipment uses the special sound; other rewards use normal.
const rewardSE={normal:'',sRank:''};
fetch('data/reward_se.json',{cache:'no-store'}).then(r=>r.ok?r.json():{}).then(v=>{rewardSE.normal=v.normal||'';rewardSE.sRank=v.sRank||''}).catch(()=>{});
function playRewardSE(row){randomVoice('reward');if(commonAssets.se?.rewardNormal?.path||commonAssets.se?.rewardS?.path){commonSE(String(row?.rank||'').toUpperCase()==='S'?'rewardS':'rewardNormal');return}const rank=String(row?.rank||'').toUpperCase();const path=rank==='S'?rewardSE.sRank:rewardSE.normal;if(!/^assets\/audio\/se\/[a-zA-Z0-9_-]+\.mp3$/.test(path||''))return;const audio=new Audio(path);cqSetSE(audio,0.8);audio.play().catch(()=>{});}
let rewardAfterClose=null;function notifyDialog(title,message,artPath,onClose=null){rewardAfterClose=onClose;const box=$('reward-modal');$('reward-kind').textContent=title;$('reward-name').textContent=message;const art=$('reward-art');art.replaceChildren();art.classList.remove('reward-small-icon');art.hidden=!artPath;if(artPath){const img=document.createElement('img');img.src=artPath;img.alt='';img.onerror=()=>{art.textContent='画像未登録'};art.append(img)}box.classList.add('open');if(/獲得/.test(title))playRewardSE(null);$('reward-close').focus()}
function hideBubble(){
 clearTimeout(bubbleTimer);bubbleTimer=null;$('bubble').hidden=true;
 if(voice){const audio=voice;voice=null;audio.pause();audio.currentTime=0;cqVoicePlayers.delete(audio);cqDisconnectAudio(audio)}
}
let queuedScreen=null;function go(id,options={}){if(!$(id))return;if(id!=='battle'&&typeof cqFxClear==='function')cqFxClear();if(!state?.eventProgress)clearEventDarkWait();if(!state?.eventProgress)clearEventStepImage();if(busy){queuedScreen={id,options};return}busy=true;warmImage(commonAssets.images?.[id]);if(id==='shop'){document.activeElement?.blur?.();shopPortraitType=Math.random()<0.5?'A':'B';shopExpression=null;prepareShopPortraitEntry()}hideBubble();$('fade').classList.add('on');setTimeout(()=>{if(id==='shop')applyCommonImages();document.querySelectorAll('.screen').forEach(e=>e.classList.toggle('active',e.id===id));screen=id;if(id==='home'&&!state?.eventProgress){music.eventOverride=null;music.keepAfterEvent=false;music.eventVolume=1;}if(id==='shop')shopExpressionVoice('shopEnter');else if(shopExpression!==null||shopExpressionAudio)resetShopExpression();if(id==='collection'){if(!options.recallReturn)collectionExpressionVoice('collectionEnter')}else if(collectionExpression!==null||collectionExpressionAudio)resetCollectionExpression();$('bgm-settings').hidden=true;update();musicSync();if(state&&id!=='title'&&id!=='select')auto();applyCommonImages();refreshSharedBackButtons();if(id==='collection'&&options.recallReturn)restoreRecallView(options.recallReturn);$('fade').classList.remove('on');setTimeout(()=>{busy=false;if(queuedScreen){const next=queuedScreen;queuedScreen=null;if(next.id!==screen||next.options.recallReturn)go(next.id,next.options)}},170)},170)}
function notice(message,duration=1400){const box=$('notice');box.textContent=message;box.classList.add('open');clearTimeout(notice.timer);notice.timer=setTimeout(()=>box.classList.remove('open'),duration)}
function showReward(kind,row){const box=$('reward-modal');$('reward-kind').textContent=kind==='equipment'?'装備を獲得！':'スキルを獲得！';$('reward-name').textContent=row.name||'名称未設定';const art=$('reward-art');art.replaceChildren();art.classList.remove('reward-small-icon');art.hidden=kind!=='equipment';if(kind==='equipment'){const p=row.image||row.asset;if(typeof p==='string'&&/^assets\/(items|equipment)\/[\w.-]+\.(png|jpg|jpeg|webp)$/i.test(p)){const img=document.createElement('img');img.src=p;img.alt=row.name||'獲得した装備';img.onerror=()=>{art.textContent='画像未登録'};art.append(img)}else art.textContent='画像未登録'}box.classList.add('open');playRewardSE(row);$('reward-close').focus()}
$('reward-close').onclick=e=>{e.stopPropagation();$('reward-modal').classList.remove('open');const next=rewardAfterClose;rewardAfterClose=null;if(next)next()};
// Stage 59: story reward presentation, reusing the gacha reward dialog.
function eventRewardPopup(type,st,done){
 if(st.showReward===false){done();return}
 const kind={GIVE_ITEM:'items',GIVE_GUEST:'guests',GIVE_SKILL:'skills',GIVE_EQUIPMENT:'equipment'}[type];
 const row=kind?item(kind,st.id||st.itemId):null;
 const count=Math.max(0,Math.floor(Number(st.amount)||0));
 const title={GIVE_ITEM:'アイテムを獲得！',GIVE_GUEST:'ゲストを獲得！',GIVE_SKILL:'スキルを獲得！',GIVE_EQUIPMENT:'装備を獲得！',GIVE_COIN:'コインを獲得！',GIVE_MEDICINE:'おくすりを獲得！'}[type];
 if(!title||(!row&&kind)||(!kind&&!count)){done();return}
 rewardAfterClose=done;
 $('reward-kind').textContent=title;
 $('reward-name').textContent=kind?(type==='GIVE_GUEST'?`${row.name||row.id}がアンロックされた。`:(row.name||row.id)):`× ${count}`;
 if(st.chestText){
  const note=document.createElement('span');note.style.cssText='display:block;font-size:26px;line-height:1.4;margin-top:14px;color:#ffdfa5';note.textContent=st.chestText;
  $('reward-name').append(note);
 }
 const art=$('reward-art');art.replaceChildren();art.hidden=type==='GIVE_SKILL';art.classList.toggle('reward-small-icon',!kind);
 if(kind&&type!=='GIVE_SKILL')art.innerHTML=imgHTML(kind,row);
 else if(!kind){const icon=document.createElement('img');icon.src=commonImgSrc(type==='GIVE_COIN'?'assets/ui/coin.png':'assets/ui/medicine.png');icon.alt='';icon.onerror=()=>{art.textContent=type==='GIVE_COIN'?'コイン':'おくすり'};art.append(icon)}
 $('reward-modal').classList.add('open');playRewardSE(row);$('reward-close').focus();
}
function acquisitionQueue(entries,done=()=>{}){
 const queue=entries.slice();
 const next=()=>{if(!queue.length){done();return}const entry=queue.shift();eventRewardPopup(entry.type,entry,next)};
 next();
}
function modal(message,fn){$('modal-text').textContent=message;$('modal').classList.add('open');$('confirm').onclick=()=>{$('modal').classList.remove('open');fn()};$('cancel').onclick=()=>{$('modal').classList.remove('open')}}
$('new').onclick=()=>{const start=()=>{localStorage.removeItem(AUTO);localStorage.removeItem(MANUAL);localStorage.removeItem(saveBackupKey(AUTO));localStorage.removeItem(saveBackupKey(MANUAL));state=fresh();applyInitialLoadout();const intro=commonAssets.openingEventId;if(intro&&item('events',intro)){if(!runEvent(intro,{returnTo:'home'}))go('home')}else go('home')};if(load(AUTO)||load(MANUAL))modal('オート・手動セーブを両方削除して、新しいゲームを開始しますか？',start);else start()};
$('continue').onclick=()=>{renderSaves();go('select')};
function renderSaves(){const root=$('save-list');root.replaceChildren();for(const [label,key] of [['AUTO SAVE',AUTO],['MANUAL SAVE',MANUAL]]){const s=load(key),b=document.createElement('button');b.className='btn save-entry';b.disabled=!s;if(s){const date=s.savedAt?new Date(s.savedAt).toLocaleString('ja-JP'):'日時不明';b.replaceChildren();const line=document.createElement('span');line.className='save-entry-line';const level=document.createElement('span');level.textContent=`${label}　Lv.${s.player.level}`;line.append(level);for(const [icon,count,name] of [['coin.png',s.player.coins,'コイン'],['medicine.png',s.player.medicine,'おくすり']]){const currency=document.createElement('span');currency.className='save-entry-currency';const pic=document.createElement('img');pic.src=commonImgSrc('assets/ui/'+icon);pic.alt=name;pic.onerror=()=>{pic.style.display='none';currency.setAttribute('aria-label',name+' '+count)};const value=document.createElement('span');value.textContent='×'+String(Math.max(0,Math.floor(Number(count)||0))).padStart(3,'0');currency.append(pic,value);line.append(currency)}b.append(line);const info=document.createElement('span');info.className='save-entry-info';info.textContent=`${s.location||'ホーム'}　|　${date}${s.recoveredFromBackup?'　【バックアップから復旧】':''}`;b.append(info);b.onclick=()=>{state=s;state.adventure=null;state.battle=null;state.novel=null;state.eventProgress=null;state.eventBattlePending=false;state.eventBattlePendingPortrait=false;state.pendingGuestEvent=null;state.pendingGuestEvents=[];battle=null;go('home');}}else b.textContent=`${label}　―　データなし`;root.append(b)}}
$('save').onclick=()=>{if(!saveSafe()||screen!=='home'){notice('手動セーブはホーム画面で行ってください。');return}modal('現在のデータを手動セーブ枠に保存しますか？',()=>{if(write(MANUAL))notice('手動セーブしました。')})};
$('home-title-return').onclick=()=>{if(busy||screen!=='home'||!saveSafe())return;modal('オートセーブしてタイトルに戻りますか？',()=>{if(busy||screen!=='home'||!saveSafe())return;syncCollectionBook();if(!write(AUTO))return;go('title')})};
document.querySelectorAll('[data-go]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.go)));
// Auto speech and clicking Noka use the same draw history and existing bubble.
const HOME_DIALOGUE_INTERVAL={min:15000,max:25000};
let homeDialogueDue=0;
function scheduleHomeDialogue(){
 homeDialogueDue=performance.now()+HOME_DIALOGUE_INTERVAL.min+Math.random()*(HOME_DIALOGUE_INTERVAL.max-HOME_DIALOGUE_INTERVAL.min);
}
function homeDialogueReady(){
 return screen==='home'&&!busy&&!document.hidden&&saveSafe()
  &&$('bgm-settings').hidden&&!document.querySelector('.modal.open')
  &&$('title-unlock-notice').hidden;
}
function speakHomeDialogue(){
 if(!homeDialogueReady())return false;
 const line=pickHomeDialogue();scheduleHomeDialogue();if(!line)return false;
 hideBubble();$('bubble').textContent=line.text;$('bubble').hidden=false;
 const wait=Math.max(5000,Array.from(line.text).length*100);
 const started=performance.now();
 const path=typeof line.voice==='string'?line.voice.replace(/^\//,''):'';
 const resolved=path&&!path.includes('/')?'assets/voices/'+path:path;
 if(/^assets\/(?:voices|audio\/se)\/[\w./-]+\.mp3$/i.test(resolved)){
  const audio=new Audio(cqAssetUrl(resolved));voice=audio;
  // Keep text readable even if the recording is short/unavailable.
  const finish=()=>{if(voice===audio){clearTimeout(bubbleTimer);bubbleTimer=setTimeout(hideBubble,Math.max(0,wait-(performance.now()-started)))}};
  for(const event of ['ended','error','cq-play-failed'])audio.addEventListener(event,finish,{once:true});
  bubbleTimer=setTimeout(hideBubble,Math.max(wait,60000)); // stalled media cannot block idle speech forever
  cqPlayVoice(audio,Number(line.voiceVolume??100)/100);
 }else bubbleTimer=setTimeout(hideBubble,wait);
 return true;
}
$('hero').onclick=()=>speakHomeDialogue();
function tickHomeDialogue(){
 if(!homeDialogueReady()){
  homeDialogueDue=0;
  if(!$('bubble').hidden)hideBubble();
  return;
 }
 if(!homeDialogueDue){scheduleHomeDialogue();return}
 if(performance.now()>=homeDialogueDue&&$('bubble').hidden)speakHomeDialogue();
}
setInterval(tickHomeDialogue,250);
document.addEventListener('visibilitychange',tickHomeDialogue);

async function refreshCatalog(){
 const results=await Promise.all([...Object.keys(TYPES),'enemies','scenarios','events','titles'].map(async k=>{
  const useApi=!chainQuestStaticHosting&&['scenarios','enemies'].includes(k);
  const urls=useApi?[`/api/data/${k}`,`data/${k}.json`]:[`data/${k}.json`];
  for(const url of urls){
   try{
    const r=await fetch(`${url}?t=${Date.now()}`,{cache:'no-store'});
    if(!r.ok)throw Error(`HTTP ${r.status}`);
    const rows=await r.json();
    if(!Array.isArray(rows))throw Error('JSON配列ではありません');
    return [k,rows];
   }catch(e){
    if(url===urls[urls.length-1])console.warn('データ読込失敗',k,url,e);
    else console.warn('ローカルAPIが利用できないためJSONへ切り替え',k,e);
   }
  }
  return [k,[]];
 }));
 catalog=Object.fromEntries(results);
 await refreshScenarioBackgrounds();
 if(state)update();
 musicSync();
}
function imgHTML(k,row){
 const folder=k==='equipment'||k==='items'?'items':k==='guests'?'guests':'ui';
 const explicit=String(row.image||row.asset||'').replace(/^\/+/, '');
 const paths=[];
 if(explicit){paths.push(explicit);if(!explicit.startsWith('assets/'))paths.push('assets/'+explicit);}
 if(row.id)for(const ext of ['png','jpg','webp'])paths.push(`assets/${folder}/${row.id}.${ext}`);
 if(!paths.length)return '<span class="no-image">NO IMAGE</span>';
 // Images saved by the Editor can use either an explicit asset path or the conventional ID filename.
 const escaped=paths.map(x=>JSON.stringify(x)).join(',');
 return `<img src="${escape(paths[0])}" alt="" data-fallbacks="${escape(JSON.stringify(paths))}" onerror="cqImageFallback(this)">`;
}
window.cqImageFallback=function(img){
 let paths=[];try{paths=JSON.parse(img.dataset.fallbacks||'[]')}catch(_){return}
 const index=Number(img.dataset.fallbackIndex||0)+1;
 if(index>=paths.length){img.replaceWith(document.createTextNode('NO IMAGE'));return}
 img.dataset.fallbackIndex=String(index);img.src=paths[index];
}
// Stage 76: persistent unlocks. Legacy records remain available unless explicitly gated.
function collectionUnlocked(){return Number(state?.scenarios?.C001?.difficulties?.NORMAL?.clears||0)>0}
function collectionAvailable(r){const id=r.unlockScenario||'C001';return Number(state?.scenarios?.[id]?.difficulties?.NORMAL?.clears||0)>0}
function collectionTargets(r){return (Array.isArray(r.equipmentIds)?r.equipmentIds:[r.equipmentId]).filter(Boolean)}
function collectionOwned(r){const ids=collectionTargets(r);return ids.length>0&&ids.every(id=>!!state?.flags?.['obtained:'+id]||!!state?.inventory?.equipment?.includes(id))}
function collectionRows(){return (collectionConfig.requests||[]).filter(r=>r.enabled!==false&&collectionAvailable(r)).sort((a,b)=>(Number(a.order)||0)-(Number(b.order)||0)||String(a.id).localeCompare(String(b.id)))}
function applyCollectionBackground(){const node=$('collection');if(!node)return;const path=collectionConfig.background||'';if(path){node.style.backgroundImage=`url("${path.replaceAll('\"','%22')}")`;node.style.backgroundPosition='center';node.style.backgroundSize='cover'}else node.style.removeProperty('background-image')}
function renderCollectionPortrait(){const portrait=$('collection-portrait');if(portrait){const path=collectionExpression||collectionConfig.portrait||'';portrait.style.backgroundImage='none';swapPortraitImage(portrait,path,'collection-portrait-layer');const height=Math.max(30,Math.min(200,Number(collectionConfig.portraitHeight)||100));const x=Math.max(-500,Math.min(500,Number(collectionConfig.portraitX)||0));const bottom=Math.max(-300,Math.min(300,Number(collectionConfig.portraitBottom)||0));portrait.style.backgroundSize=`auto ${height}%`;portrait.style.left=`calc(3% + ${x}px)`;portrait.style.bottom=`${bottom}px`}}
function spendHomeCoins(n){state.player.coins-=n;if(n>0&&!recallOriginal&&!state.adventure&&!state.eventProgress){achievementAdd('coinsSpent',n);state.achievements.homeSpent=1;}}
function recordFrugalDeparture(){const a=state.achievements??={};a.zeroStreak=state.player.coins===0&&a.homeSpent>0?(a.zeroStreak||0)+1:0;a.homeSpent=0;}
function achievementAdd(key,n=1){if(!state||recallOriginal||state.eventProgress?.recall)return;state.achievements??={};state.achievements[key]=(state.achievements[key]||0)+Math.max(0,Number(n)||0)}
function achievementTime(){const n=Math.floor(state?.achievements?.seconds||0);return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':')}
let achievementClock=performance.now(),achievementOwner=null,achievementRemainder=0,achievementSaveClock=0;
setInterval(()=>{const now=performance.now(),elapsed=Math.min(1500,now-achievementClock);achievementClock=now;if(state!==achievementOwner){achievementOwner=state;achievementRemainder=0;return}if(!state||document.hidden||recallOriginal||['title','select'].includes(screen)||(battle&&!battle.inAdventure))return;achievementRemainder+=elapsed;const seconds=Math.floor(achievementRemainder/1000);if(seconds){achievementRemainder-=seconds*1000;achievementAdd('seconds',seconds);if(screen==='collection'&&collectionPage==='achievements'&&$('achievement-time'))$('achievement-time').textContent=achievementTime();achievementSaveClock+=seconds;if(achievementSaveClock>=30&&saveSafe()){achievementSaveClock=0;auto()}}},1000);
window.addEventListener('pagehide',()=>{if(!TEST_MODE&&saveSafe())auto()});
function renderAchievementStats(){const p=state.player,a=state.achievements||{},root=$('achievement-pane');const rows=[];const progress=(label,n,total)=>`<div class="ach-row"><span>${label}</span><strong>${n} / ${total}　${total?(100*n/total).toFixed(1):'0.0'}%</strong><progress value="${n}" max="${total||1}"></progress></div>`;let cleared=0;for(const d of DIFFICULTIES){const n=catalog.scenarios.filter(c=>scenarioDifficulties(c).includes(d)&&state.scenarios?.[c.id]?.difficulties?.[d]?.clears>0).length;cleared+=n;rows.push(progress(d,n,catalog.scenarios.filter(c=>scenarioDifficulties(c).includes(d)).length))}const collections=[];for(const [k,label] of [['guests','ゲスト'],['items','アイテム'],['equipment','装備'],['skills','スキル']]){const all=(k==='guests'?completionGuestRows():catalog[k]).filter(r=>k!=='skills'||!/^K(?:[2-9]\d{2}|\d{4,})$/i.test(r.id));const known=new Set([...(state.collectionBook?.[k]||[]),...(state.inventory?.[k]||[])]);collections.push([label,all.filter(r=>known.has(r.id)||state.flags?.['obtained:'+r.id]).length,all.length])}collections.push(['人物',characterRows.filter(characterUnlocked).length,characterRows.length]);const req=(collectionConfig.requests||[]).filter(r=>r.enabled!==false);collections.push(['依頼',req.filter(r=>state.collectionReports?.[r.id]).length,req.length]);const recall=new Set();for(const c of catalog.scenarios)for(const d of scenarioDifficulties(c))for(const area of scenarioAreas(c,d)){const ev=item('events',area.eventId);if(area.mode==='EVENT'&&ev?.steps?.some(x=>x.type==='NOVEL'))recall.add(ev.id)}collections.push(['回想',[...recall].filter(id=>state.flags?.['event-viewed:'+id]).length,recall.size]);collections.push(['称号',...titleCollectionCounts()]);const total=collections.reduce((n,r)=>n+r[2],0),got=collections.reduce((n,r)=>n+r[1],0);const clears=Object.values(state.scenarios||{}).reduce((n,r)=>n+Number(r.clears||0),0);root.innerHTML=`<h3>前田ノカ　Lv.${p.level}</h3><div class="ach-grid"><span>プレイ時間 <b id="achievement-time">${achievementTime()}</b></span><span aria-hidden="true"></span><span>最大HP <b>${effective('maxHp')}</b></span><span>攻撃 <b>${effective('atk')}</b></span><span>防御 <b>${effective('def')}</b></span><span>素早さ <b>${effective('spd')}</b></span><span>コイン <b>${p.coins}</b></span><span>おくすり <b>${p.medicine}</b></span></div><h3>シナリオ進捗</h3>${progress('総合',cleared,catalog.scenarios.reduce((n,c)=>n+scenarioDifficulties(c).length,0))}${rows.join('')}<h3>収集記録</h3>${progress('総合',got,total)}${collections.map(r=>progress(...r)).join('')}<h3>累計冒険記録</h3><div class="ach-grid">${[['戦闘','battles'],['勝利','wins'],['敗北','losses'],['獲得コイン','coins'],['おくすり使用','medicine'],['ガチャ','gacha'],['宝箱開封','chests']].map(([l,k])=>`<span>${l} <b>${a[k]||0}</b></span>`).join('')}<span>シナリオクリア <b>${clears}</b></span></div>`}

let achievementPage=0;
function renderAchievements(){
 const art=$('achievement-art'),root=$('achievement-pane');
 art.querySelector('.achievement-loadout')?.remove();
 const loadout=document.createElement('div');loadout.className='achievement-loadout';
 for(const suffix of ['', '2'])for(const [key,kind,label] of [['equipment','equipment','武器'],['item','items','アイテム'],['guest','guests','ゲスト']]){
  const card=document.createElement('div');card.className='ach-loadout-card';
  if(suffix&&!state.slotUnlocks?.[key]){card.classList.add('locked');loadout.append(card);continue;}
  const row=item(kind,state.equipped?.[key+suffix]);
  card.innerHTML=`<small>${label}${suffix?'②':'①'}</small><div class="ach-loadout-image">${row?imgHTML(kind,row):'―'}</div><div class="ach-card-name">${row?escape(row.name||row.id):'未装備'}</div>`;loadout.append(card);
 }
 const badge=document.createElement('div');badge.className='ach-equipped-title';const equippedTitle=activeTitle();badge.dataset.rank=equippedTitle?.rank||'';badge.textContent='装備称号：'+(equippedTitle?`[${equippedTitle.rank}] ${equippedTitle.name}`:'なし');loadout.append(badge);
 art.append(loadout);
 if(!achievementPage){renderAchievementStats();const body=document.createElement('div');body.className='ach-stats-body';while(root.firstChild)body.append(root.firstChild);root.append(body);}
 else{
  root.replaceChildren();const title=document.createElement('h3');title.textContent='ゲスト好感度';root.append(title);
  const grid=document.createElement('div');grid.className='ach-guest-grid';
  const guests=catalog.guests.filter(g=>state.inventory.guests.includes(g.id)).sort((a,b)=>a.id.localeCompare(b.id));
  for(const g of guests){const card=document.createElement('div');card.className='ach-guest-card';card.innerHTML=`<div class="ach-guest-image">${imgHTML('guests',g)}</div><div class="ach-card-name">${escape(g.name||g.id)}</div><div class="ach-bond">♥ ${Number(state.guestAffection?.[g.id]||0)*5} / 100</div>`;grid.append(card);}
  if(!guests.length){const empty=document.createElement('p');empty.textContent='取得済みのゲストはいません。';grid.append(empty);}root.append(grid);
 }
 const nav=document.createElement('div');nav.className='ach-page-nav';
 for(const [label,page] of [['◀',0],['▶',1]]){const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=achievementPage===page;b.onclick=()=>{achievementPage=page;renderAchievements()};if(page===1){const count=document.createElement('span');count.textContent=`${achievementPage+1} / 2`;nav.append(count);}nav.append(b);}root.append(nav);
}
function renderCollection(){if(!state)return;syncCollectionBook();const ach=collectionPage==='achievements';$('collection').classList.toggle('achievement-mode',ach);$('achievement-pane').hidden=!ach;$('achievement-art').hidden=!ach;$('collection-portrait').hidden=ach;if(ach){for(const id of ['collection-requests-pane','collection-book-pane','collection-recall-pane','collection-report'])$(id).hidden=true;syncCollectionModeButtons();renderAchievements();return}renderCollectionPortrait();$('collection-report').hidden=collectionPage!=='requests';$('collection-recall-pane').hidden=collectionPage!=='recall';if(collectionPage==='recall'){renderRecall();return}if(collectionPage==='book'){renderCollectionBook();return}const bookPane=$('collection-book-pane'),requestsPane=$('collection-requests-pane');if(bookPane)bookPane.hidden=true;if(requestsPane)requestsPane.hidden=false;syncCollectionModeButtons();applyCollectionBackground();const homeButton=$('collection-home-button');if(homeButton)homeButton.hidden=!collectionUnlocked();const list=$('collection-list');if(!list)return;const rows=collectionRows(),reported=rows.filter(r=>state.collectionReports?.[r.id]).length;$('collection-progress').textContent=`達成状況 ${reported} / ${rows.length}`;document.querySelectorAll('[data-collection-tab]').forEach(b=>b.classList.toggle('active',b.dataset.collectionTab===collectionTab));const filtered=rows.filter(r=>collectionTab==='all'||(collectionTab==='done'?!!state.collectionReports?.[r.id]:!state.collectionReports?.[r.id]));if(!filtered.some(r=>r.id===collectionSelected))collectionSelected=filtered[0]?.id||null;list.replaceChildren();for(const r of filtered){const b=document.createElement('button');b.classList.toggle('active',r.id===collectionSelected);b.textContent=(state.collectionReports?.[r.id]?'✓ ':collectionOwned(r)?'！ ':'○ ')+(r.title||r.name||r.id);b.onclick=()=>{collectionSelected=r.id;renderCollection()};list.append(b)}if(!filtered.length)list.textContent='表示する依頼はありません。';const row=rows.find(r=>r.id===collectionSelected);const detail=$('collection-detail');detail.replaceChildren();if(row){const title=document.createElement('h3');title.textContent=row.title||row.name;const desc=document.createElement('p');desc.textContent=String(row.description||'').replace(/^(?:[\t ]*\r?\n)+|(?:\r?\n[\t ]*)+$/g,'');const target=document.createElement('p');const targets=collectionTargets(row);target.textContent='対象装備：'+(targets.length?targets.map(id=>{const owned=!!state?.flags?.['obtained:'+id]||!!state?.inventory?.equipment?.includes(id);return (owned?'✓ ':'○ ')+(row.hideItemName&&!owned?'？？？':item('equipment',id)?.name||id)}).join(' ／ '):'未設定');const reward=document.createElement('p');reward.textContent='報酬：'+(Number(row.rewardCoins)||0)+'コイン';const status=document.createElement('p');status.textContent=state.collectionReports?.[row.id]?'達成済み':collectionOwned(row)?'報告待ち！':'未達成';detail.append(desc,target,reward,status)}else detail.textContent='依頼を選択してください。';const possible=rows.filter(r=>!state.collectionReports?.[r.id]&&collectionOwned(r));$('collection-report').disabled=!possible.length;$('collection-report').textContent=possible.length?`まとめて報告（${possible.length}件）`:'まとめて報告'}
let recallView=null;
function captureRecallView(){const root=$('collection-recall-pane');return {open:[...root.querySelectorAll('details[open]')].map(el=>el.dataset.scenarioId),scrollTop:root.scrollTop,scrollLeft:root.scrollLeft};}
function restoreRecallView(view){const root=$('collection-recall-pane');const open=new Set(view.open);root.querySelectorAll('details').forEach(el=>{el.open=open.has(el.dataset.scenarioId)});root.scrollTop=view.scrollTop;root.scrollLeft=view.scrollLeft;}
function renderRecall(){
 $('collection-requests-pane').hidden=true;$('collection-book-pane').hidden=true;syncCollectionModeButtons();
 const root=$('collection-recall-pane');root.replaceChildren();
 for(const c of [...catalog.scenarios].sort((a,b)=>a.id.localeCompare(b.id))){
  const group=document.createElement('details');group.dataset.scenarioId=c.id;const title=document.createElement('summary');title.textContent=c.name;group.append(title);let count=0;
  for(const d of scenarioDifficulties(c)){const section=document.createElement('div');const label=document.createElement('h3');label.textContent=d;section.append(label);let n=0;
   scenarioAreas(c,d).forEach((a,i)=>{const ev=item('events',a.eventId);if(a.mode!=='EVENT'||!ev?.steps?.some(x=>x.type==='NOVEL')||!state.flags?.['event-viewed:'+ev.id])return;
    const b=document.createElement('button');b.className='pick-entry';b.textContent=`エリア ${i+1}：${ev.name||ev.id}`;b.onclick=()=>startRecall(ev,c,d);section.append(b);n++;count++});if(n)group.append(section);
  }if(count)root.append(group);
 }if(!root.children.length)root.textContent='回想できるイベントはまだありません。';
}
function startRecall(ev,c,d){if(recallOriginal||state.eventProgress||busy)return;recallView=captureRecallView();recallOriginal=state;$('recall-exit').hidden=false;state=structuredClone(state);state.adventure=null;novelResetHistory();$('novel-stage-art').replaceChildren();clearEventStepImage();restoreEventBgm(true);state.eventProgress={id:ev.id,index:0,returnTo:'collection',recall:true,scenarioId:c.id,difficulty:d};advanceEvent()}
function finishRecall(){if(!recallOriginal)return;
 $('recall-exit').hidden=true;novelInputSuspended=true;novelOnComplete=null;novelChoiceEventNext=null;novelSteps=[];novelIndex=0;
 clearNovelDialogueForTransition();clearEventStepImage(true);clearEventDarkWait();eventVisualFxToken++;
 document.querySelectorAll('.event-color-flash-overlay').forEach(el=>el.remove());
 $('stage').getAnimations().forEach(a=>a.cancel());
 novelStopVoice();novelResetHistory();for(const audio of recallEventAudio){audio.pause();audio.currentTime=0}recallEventAudio.clear();
 state=recallOriginal;recallOriginal=null;restoreEventBgm();collectionPage='recall';const view=recallView;recallView=null;go('collection',{recallReturn:view||{open:[],scrollTop:0,scrollLeft:0}});
}
$('recall-exit').onclick=finishRecall;
let collectionPage='requests' ,collectionBookKind='equipment',collectionBookSelected=null;
function syncCollectionModeButtons(){document.querySelectorAll('[data-collection-mode]').forEach(b=>b.classList.toggle('active',b.dataset.collectionMode===collectionPage))}
function characterUnlocked(row){return row.unlockMode==='initial'||(row.unlockMode==='event'&&!!row.eventId&&!!state?.flags?.['event-viewed:'+row.eventId])}
// Derive acquisition hints from live catalog data, without changing inventory or unlocks.
function acquisitionHints(kind,row){
 const hints=new Set();let hidden=false;
 const add=(label,visible=true)=>{if(visible)hints.add(label);else hidden=true};
 const id=row.id;
 const channel=kind==='items'?'shop':'gacha';
 if((kind==='items'||(['equipment','skills'].includes(kind)&&Number(row.gachaWeight??10)>0&&!(kind==='skills'&&row.excludeFromGacha===true)))&&row.availability?.[channel]?.type!=='none'){
  const r=row.availability?.[channel],t=r?.type||'always';
  const unlocked=!!state.shopUnlocks?.[id+':'+channel]||t==='always'||(t==='event'&&(state.flags?.[r.eventId]||state.flags?.['event:'+r.eventId]))||(t==='scenario_clear'&&Number(state.scenarios?.[r.scenarioId]?.difficulties?.[r.difficulty||'EASY']?.clears)>0)||(t==='item'&&(state.flags?.['obtained:'+r.itemId]||Object.values(state.inventory||{}).some(a=>Array.isArray(a)&&a.includes(r.itemId))));
  add(kind==='items'?'アイテムショップ':kind==='skills'?'スキルガチャ':'装備ガチャ',unlocked);
 }
 const enemyMatches=new Set((catalog.enemies||[]).filter(e=>(e.drops||[]).some(x=>x.kind===kind&&x.id===id&&Number(x.chance)>0)).map(e=>e.id));
 const grantType={equipment:'GIVE_EQUIPMENT',items:'GIVE_ITEM',skills:'GIVE_SKILL'}[kind];
 for(const c of catalog.scenarios||[])for(const [i,d] of scenarioDifficulties(c).entries()){
  const visible=scenarioUnlocked(c)&&(i===0||!!bookProgress(c)[scenarioDifficulties(c)[i-1]]?.clears),prefix=`${c.name||c.id} / ${d}`;
  const events=new Set(),enemies=new Set();
  const collect=x=>{if(x?.eventId)events.add(x.eventId);if(x?.enemyId)enemies.add(x.enemyId)};
  for(const a of scenarioAreas(c,d)){collect(a);for(const x of a.battleCandidates||[])if(Number(x.chance)>0)collect(x);for(const x of a.randomCandidates||[])if(Number(x.weight)>0)collect(x)}
  for(const x of c.commonEventPools?.[d]?.candidates||[])if(Number(x.weight)>0)collect(x);
  for(const x of c.chestEvents||[])if(Number(x.weight)>0&&(!Array.isArray(x.difficulties)||x.difficulties.includes(d)))collect(x);
  for(const eid of events){const ev=item('events',eid);if(!ev)continue;if(ev.afterOnceMode==='event'&&ev.afterOnceEventId)events.add(ev.afterOnceEventId);
   for(const s of ev.steps||[]){if(s.type==='BATTLE'&&s.enemyId)enemies.add(s.enemyId);if(s.type===grantType&&s.id===id)add(prefix+'：イベント報酬',visible);if(s.type==='TREASURE'&&(s.rewards||[]).some(x=>x.kind===kind&&x.id===id&&Number(x.weight??1)>0))add(prefix+'：宝箱',visible)}
  }
  for(const eid of enemies)if(enemyMatches.has(eid))add(prefix+'：敵ドロップ（'+(item('enemies',eid)?.name||eid)+'）',visible);
  if((c.firstClearRewards?.[d]?.[kind]||[]).includes(id))add(prefix+'：初回クリア報酬',visible);
  if((c.repeatClearRewards?.[d]?.[kind]||[]).includes(id))add(prefix+'：クリア報酬',visible);
 }
 if(kind==='skills')for(const w of catalog.equipment||[])if((w.weaponSkills||[]).some(s=>s.skillId===id))add('武器専用スキル：'+w.name,!!state.collectionBook?.equipment?.includes(w.id));
 if(hidden)hints.add('？？？（未解放の入手先）');
 return [...hints];
}
function appendAcquisitionHints(root,kind,row){
 if(!['equipment','items','skills'].includes(kind))return;
 const title=document.createElement('h3');title.textContent='入手先';root.append(title);
 const hints=acquisitionHints(kind,row);for(const hint of hints.length?hints:['入手先情報なし']){const p=document.createElement('p');p.className='collection-book-stat';p.textContent=hint;root.append(p)}
}

function renderCollectionBook(){if(syncCollectionBook())write(AUTO);
 const requests=$('collection-requests-pane'),pane=$('collection-book-pane');if(!pane)return;
 requests.hidden=true;pane.hidden=false;syncCollectionModeButtons();
 const kinds={equipment:'装備',items:'アイテム',skills:'スキル',characters:'人物'};
 const progress=$('collection-book-progress');progress.replaceChildren();
 let total=0,owned=0;
 for(const [kind,label] of Object.entries(kinds)){
  const rows=kind==='characters'?characterRows:(kind==='skills'?(catalog.skills||[]).filter(r=>!/^K(?:[2-9]\d{2}|\d{4,})$/i.test(String(r.id||''))):(catalog[kind]||[])),known=new Set(kind==='characters'?characterRows.filter(characterUnlocked).map(r=>r.id):(state.collectionBook?.[kind]||[]));
  const count=rows.filter(r=>known.has(r.id)).length;total+=rows.length;owned+=count;
  const button=document.createElement('button');button.className='collection-book-category'+(collectionBookKind===kind?' active':'');
  button.textContent=`${label} ${count} / ${rows.length}`;button.onclick=()=>{collectionBookKind=kind;collectionBookSelected=null;renderCollectionBook()};progress.append(button);
 }
 $('collection-book-total').textContent=`総合収集率 ${total?((owned/total)*100).toFixed(1):'0.0'}%（${owned} / ${total}）`;
 const list=$('collection-book-list'),detail=$('collection-book-detail');list.replaceChildren();detail.replaceChildren();
 const rows=[...(collectionBookKind==='characters'?characterRows:(collectionBookKind==='skills'?(catalog.skills||[]).filter(r=>!/^K(?:[2-9]\d{2}|\d{4,})$/i.test(String(r.id||''))):(catalog[collectionBookKind]||[])))].sort((a,b)=>{const idA=String(a.id||''),idB=String(b.id||'');const nA=/^[A-Za-z]+(\d+)$/.exec(idA),nB=/^[A-Za-z]+(\d+)$/.exec(idB);return nA&&nB?Number(nA[1])-Number(nB[1])||idA.localeCompare(idB):idA.localeCompare(idB,undefined,{numeric:true})}),known=new Set(collectionBookKind==='characters'?characterRows.filter(characterUnlocked).map(r=>r.id):(state.collectionBook?.[collectionBookKind]||[]));
 if(!rows.some(r=>r.id===collectionBookSelected))collectionBookSelected=rows[0]?.id||null;
 rows.forEach((row,i)=>{const got=known.has(row.id),b=document.createElement('button');b.className='collection-book-entry'+(row.id===collectionBookSelected?' active':'');b.textContent=`No.${(/^[ISK](\d+)$/i.exec(String(row.id||''))?.[1] || String(row.id||'').replace(/^[A-Za-z]+/,'') || String(i+1)).padStart(3,'0')}  ${got?(row.name||row.id):'？？？'}`;b.onclick=()=>{collectionBookSelected=row.id;renderCollectionBook()};list.append(b)});
 if(!rows.length){list.textContent='登録データがありません';detail.textContent='Editorで登録すると図鑑に追加されます。';return}
 const row=rows.find(r=>r.id===collectionBookSelected);if(!row)return;
 if(!known.has(row.id)){detail.textContent='？？？\n未解放';appendAcquisitionHints(detail,collectionBookKind,row);return}
 const layout=document.createElement('div');layout.className='collection-book-layout';
 const info=document.createElement('div');info.className='collection-book-info';
 const title=document.createElement('h3');title.textContent=row.name||row.id;info.append(title);
 if(collectionBookKind==='characters'){const cv=document.createElement('p');cv.textContent='CV：'+(row.cv||'未設定');info.append(cv)}
 const description=document.createElement('p');description.className='collection-book-description';appendSignedText(description,collectionBookKind==='skills'?skillLevelDescription(item('skills',row.id)||row):row.description||'説明なし');info.append(description);
 const fields=[['rank','ランク'],['hpBonus','HP'],['atkBonus','攻撃'],['defBonus','防御'],['spdBonus','素早さ'],['power','威力'],['cost','コスト'],['price','価格'],['successRate','成功率']];
 for(const [key,label] of fields){if(['equipment','items'].includes(collectionBookKind)&&['hpBonus','atkBonus','defBonus','spdBonus'].includes(key))continue;const value=row[key];if(value===undefined||value===null||value==='')continue;if(typeof value==='number'&&value===0)continue;if(typeof value==='string'&&value.trim()!==''&&Number(value)===0)continue;const line=document.createElement('p');line.className='collection-book-stat';line.textContent=`${label}：${value}`;info.append(line)}
 if(['equipment','items'].includes(collectionBookKind))appendCompactDetails(info,collectionBookKind,item(collectionBookKind,row.id)||row);
 appendAcquisitionHints(info,collectionBookKind,row);
 if(collectionBookKind==='skills'){layout.classList.add('collection-book-layout--no-art');layout.append(info)}
 else{const art=document.createElement('div');art.className='collection-book-art';if(collectionBookKind==='characters'){if(row.image){const pic=document.createElement('img');pic.src=row.image;pic.alt=row.name||'';art.append(pic)}}else art.innerHTML=imgHTML(collectionBookKind,row);layout.append(info,art)}
 detail.append(layout);
}
document.querySelectorAll('[data-collection-mode]').forEach(b=>b.onclick=()=>{collectionPage=b.dataset.collectionMode;achievementPage=0;renderCollection()});
document.querySelectorAll('[data-collection-tab]').forEach(b=>b.onclick=()=>{collectionTab=b.dataset.collectionTab;collectionSelected=null;renderCollection()});
$('collection-report').onclick=()=>{if(!state||!collectionUnlocked())return;const rows=collectionRows().filter(r=>!state.collectionReports?.[r.id]&&collectionOwned(r));if(!rows.length)return;let coins=0;for(const r of rows){state.collectionReports[r.id]=true;coins+=Math.max(0,Math.floor(Number(r.rewardCoins)||0))}coins=titleCoins(coins);state.player.coins+=coins;achievementAdd("coins",coins);collectionExpressionVoice('report');auto();update();acquisitionQueue(coins?[{type:'GIVE_COIN',amount:coins}]:[],()=>notice(`${rows.length}件を報告！ ${coins}コイン獲得`))};
function rewardUnlocked(row,channel){for(const ids of Object.values(state.inventory||{}))if(Array.isArray(ids))for(const id of ids)state.flags['obtained:'+id]=true;const rule=row.availability?.[channel];if(!rule||rule.type==='always')return true;if(rule.type==='none')return false;const key=row.id+':'+channel;state.shopUnlocks??={};if(state.shopUnlocks[key])return true;let yes=false;if(rule.type==='event')yes=!!state.flags?.[rule.eventId]||!!state.flags?.['event:'+rule.eventId];if(rule.type==='scenario_clear')yes=Number(state.scenarios?.[rule.scenarioId]?.difficulties?.[rule.difficulty||'EASY']?.clears||0)>0;if(rule.type==='item')yes=!!state.flags?.['obtained:'+rule.itemId]||Object.values(state.inventory).some(a=>Array.isArray(a)&&a.includes(rule.itemId));if(yes)state.shopUnlocks[key]=true;return yes}
function renderShop(){if(!state)return;$('shop-coin').innerHTML=currencyHTML();const root=$('shop-list');root.replaceChildren();const rows=[...catalog.items].filter(row=>!state.inventory.items.includes(row.id)&&rewardUnlocked(row,'shop')).sort((a,b)=>Number(isWorldBookmark(b))-Number(isWorldBookmark(a)));if(!rows.length){root.innerHTML='<p class="empty">売り切れ</p>';return}for(const row of rows){const owned=state.inventory.items.includes(row.id),price=Math.max(0,Number(row.price)||0);const wrap=document.createElement('article');wrap.className='shop-row';wrap.classList.toggle('shop-row-bookmark',isWorldBookmark(row));const detail=document.createElement('div');detail.className='product-detail';detail.innerHTML=`<div class="product-heading"><strong>${escape(row.name||'名称未設定')}</strong><span class="product-price">${coinIconHTML(price)}</span></div><p class="product-description">${escape([row.description||'',itemAffectionDescription(row)].filter(Boolean).join('\n'))}</p>`;const art=document.createElement('div');art.className='product-art';art.innerHTML=imgHTML('items',row);wrap.append(art,detail);const b=document.createElement('button');b.className='small-btn';b.textContent=owned?'所持済み':price>state.player.coins?'コイン不足':'購入';b.disabled=owned||price>state.player.coins;b.onclick=()=>{if(state.inventory.items.includes(row.id))return;if(state.player.coins<price){notice('コインが不足しています');return}spendHomeCoins(price);shopExpressionVoice('purchase');if(row.bookmark||catalog.scenarios.some(c=>c.unlock?.type==='bookmark'&&c.unlock.itemId===row.id)){grantBookmark(row,true)}else{state.inventory.items.push(row.id);auto();acquisitionQueue([{type:'GIVE_ITEM',id:row.id}])}update()};wrap.append(b);root.append(wrap)}}
function gachaCandidates(kind){return catalog[kind].filter(row=>!state.inventory[kind].includes(row.id)&&Number(row.gachaWeight??10)>0&&rewardUnlocked(row,'gacha')&&(kind!=='skills'||row.excludeFromGacha!==true))}
const RANK_BASE={C:35,B:15,A:8,S:2},MEDICINE_BASE=40;
function equipGachaPool(){const groups={C:[],B:[],A:[],S:[]};for(const row of gachaCandidates('equipment')){const rank=String(row.rank||'C').toUpperCase();groups[groups[rank]?rank:'C'].push(row)}const missing=Object.keys(groups).filter(r=>!groups[r].length).reduce((sum,r)=>sum+RANK_BASE[r],0);const present=Object.keys(groups).filter(r=>groups[r].length);const extra=missing*.3;const denominator=present.reduce((sum,r)=>sum+RANK_BASE[r],0);const chances={medicine:MEDICINE_BASE+missing*.7};for(const r of Object.keys(groups))chances[r]=groups[r].length?RANK_BASE[r]+(denominator?extra*RANK_BASE[r]/denominator:0):0;if(!present.length)chances.medicine=100;return {groups,chances}}
function weightedPick(rows){const sum=rows.reduce((a,x)=>a+Math.max(0,Number(x.gachaWeight??10)),0);let r=Math.random()*sum;for(const row of rows){r-=Math.max(0,Number(row.gachaWeight??10));if(r<0)return row}return rows[rows.length-1]}
function renderGacha(){if(!state)return;for(const kind of ['equipment','skills']){const left=gachaCandidates(kind).length,button=$('gacha-'+kind);button.disabled=state.player.coins<2||(kind==='skills'&&left===0);$('gacha-'+kind+'-status').textContent=kind==='equipment'?`装備候補：${left}種類${state.player.coins<2?' ／ コイン不足':''}`:left?`排出候補：${left}種類${state.player.coins<2?' ／ コイン不足':''}`:'在庫なし'}}
function rollGacha(kind){if(!state||state.player.coins<2)return;if(kind==='equipment'){const {groups,chances}=equipGachaPool();let roll=Math.random()*100,rank='medicine';for(const key of ['medicine','C','B','A','S']){roll-=chances[key];if(roll<0){rank=key;break}}spendHomeCoins(2);achievementAdd("gacha");shopExpressionVoice('gacha');if(rank==='medicine'){state.player.medicine++;auto();update();notifyDialog('おくすりを獲得！','おくすり ×1',commonImgSrc('assets/ui/medicine.png'));return}const selected=weightedPick(groups[rank]);if(!selected){state.player.medicine++;auto();update();notifyDialog('おくすりを獲得！','おくすり ×1',commonImgSrc('assets/ui/medicine.png'));return}state.inventory.equipment.push(selected.id);auto();update();showReward(kind,selected);return}const choices=gachaCandidates(kind);if(!choices.length){renderGacha();return}const selected=weightedPick(choices);spendHomeCoins(2);achievementAdd("gacha");shopExpressionVoice('gacha');state.inventory[kind].push(selected.id);auto();update();showReward(kind,selected)}
$('gacha-equipment').onclick=()=>rollGacha('equipment');$('gacha-skills').onclick=()=>rollGacha('skills');
function cleanPreset(eq){const out={skills:[null,null,null]};for(const [kind,key] of [['equipment','equipment'],['items','item'],['guests','guest'],['skills','skills']]){const seen=new Set();const valid=id=>{if(!id||seen.has(id)||!state.inventory[kind].includes(id)||!item(kind,id))return null;seen.add(id);return id};if(kind==='skills')out.skills=out.skills.map((_,i)=>valid(eq.skills?.[i]));else{out[key]=valid(eq[key]);out[key+'2']=state.slotUnlocks[key]?valid(eq[key+'2']):null}}return out}
// Old presets lack titleId and leave the currently equipped title untouched.
function presetTitle(id){return typeof id==='string'&&state.titles?.unlocked.includes(id)?item('titles',id):null}
function applyPreset(p){
 const oldEquipped=state.equipped,oldTitle=state.titles.equipped;
 state.equipped=cleanPreset(p.equipped);
 if(p.titleId===null)state.titles.equipped=null;
 else if(presetTitle(p.titleId))state.titles.equipped=p.titleId;
 if(write(AUTO))return true;
 state.equipped=oldEquipped;state.titles.equipped=oldTitle;return false;
}
let presetSelected=0,presetPreview=false;
function openPresets(){if(screen!=='status'||!saveSafe())return;state.loadoutPresets??=Array(5).fill(null);const root=$('preset-list');root.replaceChildren();const make=(tag,cls,text)=>{const e=document.createElement(tag);e.className=cls||'';if(text!==undefined)e.textContent=text;return e};const button=(label,fn,disabled=false)=>{const e=make('button','small-btn',label);e.type='button';e.disabled=disabled;e.onclick=fn;return e};const current=cleanPreset(state.equipped),same=p=>p&&JSON.stringify(cleanPreset(p.equipped))===JSON.stringify(current)&&(p.titleId===undefined||p.titleId===(activeTitle()?.id??null));const nav=make('nav','preset-nav');for(let i=0;i<5;i++){const p=state.loadoutPresets[i];const e=button(`${String(i+1).padStart(2,'0')}  ${p?.name||'未登録'}${same(p)?' ◆ 使用中':''}`,()=>{presetSelected=i;presetPreview=false;openPresets()});e.classList.toggle('selected',i===presetSelected);nav.append(e)}root.append(nav);const p=state.loadoutPresets[presetSelected],preview=presetPreview||!p,eq=preview?current:cleanPreset(p.equipped);const pane=make('div','preset-pane');const head=make('div','preset-head');const name=make('input','preset-name');name.maxLength=24;name.value=p?.name||`セット${presetSelected+1}`;name.setAttribute('aria-label','セット名');head.append(name,button('名前変更',()=>{if(!p||!saveSafe())return;p.name=name.value.trim()||`セット${presetSelected+1}`;auto();openPresets()},!p));pane.append(head);const hint=make('div','preset-hint',preview?'現在の装備（登録プレビュー）':'保存済みの装備');pane.append(hint);const grid=make('div','preset-grid');const detail=make('div','preset-detail','装備を選択すると詳細を表示します');for(const [kind,key,label,count] of [['equipment','equipment','武器',2],['items','item','アイテム',2],['guests','guest','ゲスト',2],['skills','skills','スキル',3]]){const group=make('div','preset-group');group.append(make('div','preset-label',label));const cards=make('div','preset-cards');for(let i=0;i<count;i++){const locked=kind!=='skills'&&i===1&&!state.slotUnlocks[key],id=kind==='skills'?eq.skills[i]:eq[key+(i?'2':'')],row=item(kind,id);const card=make('button','preset-card');card.type='button';card.disabled=!row;card.dataset.rank=row?.rank||'';const art=make('div','preset-art');if(row&&(kind!=='skills'||row.image||row.asset))art.innerHTML=imgHTML(kind,row);else art.textContent=locked?'🔒':row?'✦':'—';card.append(art,make('div','preset-card-name',locked?'未解放':row?.name||'空き枠'));if(row&&kind!=='items')card.append(make('div','preset-lv','Lv.'+ownedLevel(kind,id)));card.onclick=()=>{detail.replaceChildren(make('strong','',row.name));const desc=make('p');appendSignedText(desc,kind==='skills'?skillLevelDescription(row):row.description||'');if(desc.textContent)detail.append(desc);appendCompactDetails(detail,kind,row)};cards.append(card)}group.append(cards);grid.append(group)}const titleId=preview?(activeTitle()?.id??null):p.titleId;
 const title=presetTitle(titleId),titleRow=make('div','preset-title-row');
 titleRow.append(make('span','preset-label','称号'));
 const titleText=title?`[${title.rank}] ${title.name}`:titleId===undefined?'未記録（今の称号を維持）':titleId===null?'なし':'使用できません（今の称号を維持）';
 if(title){const pick=button(titleText,()=>{detail.replaceChildren();appendSignedText(detail,[title.name,title.effectText,title.description].filter(Boolean).join(' / '))});titleRow.append(pick)}
 else titleRow.append(make('span','',titleText));
 pane.append(grid,titleRow,detail);const actions=make('div','preset-actions');actions.append(button(preview?'保存済みを表示':'現在の装備を確認',()=>{presetPreview=!preview;openPresets()},!p),button(p?'上書き登録':'登録',()=>{if(!saveSafe())return;const fn=()=>{if(!saveSafe())return;state.loadoutPresets[presetSelected]={name:name.value.trim()||`セット${presetSelected+1}`,equipped:cleanPreset(state.equipped),titleId:activeTitle()?.id??null};presetPreview=false;auto();openPresets();notice('セットを保存しました')};if(p)modal('現在の装備で上書きしますか？',fn);else fn()}),button('適用',()=>{if(!p||!saveSafe())return;if(!applyPreset(p))return;update();$('preset-modal').classList.remove('open');notice('セットを適用しました')},!p),button('削除',()=>modal('セットを削除しますか？',()=>{if(!saveSafe())return;state.loadoutPresets[presetSelected]=null;presetPreview=false;auto();openPresets()}),!p));pane.append(actions);root.append(pane);$('preset-modal').classList.add('open')}

let titleSelected=null;
function renderTitleUnreadCount(){
 const badge=$('titles-new-count'),button=$('titles-open');
 const unread=new Set(state?.titles?.unread||[]);
 const n=(catalog.titles||[]).filter(r=>unread.has(r.id)).length;
 badge.textContent=n?String(n):'';badge.hidden=!n;
 button.setAttribute('aria-label',n?`称号（新着 ${n}件）`:'称号');
}
function viewTitle(id){
 titleSelected=id;
 const old=state.titles.unread||[];
 if(old.includes(id)){
  state.titles.unread=old.filter(x=>x!==id);
  if(!write(AUTO))state.titles.unread=old;
 }
 renderTitles();
}
function titleClue(row,owned,cache){
 const c=row.condition, fallback=row.conditionText||'';
 if(owned)return fallback;
 if(c.type==='guest'){
  const known=state.inventory?.guests?.includes(c.target)||state.collectionBook?.guests?.includes(c.target)||state.flags?.['obtained:'+c.target];
  if(!known)return '対象ゲストを仲間にして、好感度を'+Math.min(100,Number(c.value)*5)+'まで上げる（加入後に対象名を表示）';
 }
 if(row.id==='T064'&&c.type==='counter'&&c.target==='counter_2')return '月影の森 HARD・エリア9。助けを求められたら、助ける以外の選択肢を選ぶ。';
 if((c.type==='scenario'&&c.target==='C007')||c.type==='finalWithoutMeteor'){
  const finalWorld=item('scenarios','C007');
  cache.finalWorldOpen??=!!finalWorld&&scenarioUnlocked(finalWorld);
  if(!cache.finalWorldOpen){
   const opening='既存6世界を全難易度でクリアして、最後の冒険の書を解放する。';
   return opening+(c.type==='finalWithoutMeteor'?' 解放後、指定のゲストを連れずに全10戦に勝利してクリア。':(Number(c.value)>1?` 解放後、その冒険を${c.value}回クリア。`:' 解放後、その冒険をクリア。'));
  }
  if(c.type==='finalWithoutMeteor'){
   const meteorKnown=state.inventory?.guests?.includes('G015')||state.collectionBook?.guests?.includes('G015')||state.flags?.['obtained:G015'];
   if(!meteorKnown)return '神の書架で、指定のゲストを両枠とも外して全10戦に勝利しクリア（対象名は加入後に表示。再挑戦可）。';
  }
 }
 return fallback;
}
// Merge legacy guest categories at presentation time; saved titles and authoring data are unchanged.
function titleCategory(row){return row.category==='ゲスト固有称号'?'ゲスト・好感度系':row.category}
function renderTitles(){
 if(screen!=='status'||!saveSafe())return;
 syncCollectionBook();if(unlockTitles().length)auto();
 const rows=catalog.titles||[],owned=new Set(state.titles?.unlocked||[]),equipped=state.titles?.equipped,cat=$('titles-category'),filter=$('titles-filter'),rank=$('titles-rank');
 const categories=['すべて',...new Set(rows.map(titleCategory))],prev=cat.value;
 const make=(tag,t,cls='')=>{const e=document.createElement(tag);e.textContent=t;e.className=cls;return e};
 cat.replaceChildren(...categories.map(v=>{const o=make('option',v==='すべて'?'全カテゴリ':v);o.value=v;return o}));cat.value=categories.includes(prev)?prev:'すべて';
 $('titles-current').textContent=`装着中：${rows.find(r=>r.id===equipped)?.name||'なし'}　　獲得 ${rows.filter(r=>owned.has(r.id)).length} / ${rows.length}`;
 const unread=new Set(state.titles?.unread||[]);
 renderTitleUnreadCount();
 const inCategory=r=>cat.value==='すべて'||titleCategory(r)===cat.value;
 const inScope=r=>inCategory(r)&&(rank.value==='all'||r.rank===rank.value);
 const visible=rows.filter(r=>inScope(r)&&(filter.value==='all'||(filter.value==='new'?unread.has(r.id):owned.has(r.id)===(filter.value==='owned'))));
 // Keep the detail open while reading a row removes it from the New filter.
 const viewed=filter.value==='new'?rows.find(r=>r.id===titleSelected&&owned.has(r.id)&&inScope(r)):null;
 if(!viewed&&!visible.some(r=>r.id===titleSelected))titleSelected=visible[0]?.id||null;
 const list=$('titles-list'),scroll=list.scrollTop;list.replaceChildren();
 for(const r of visible){const secret=(r.hidden||['A','S'].includes(r.rank))&&!owned.has(r.id),b=make('button',`${r.rank}　${secret?'？？？':r.name}${r.id===equipped?'　◆ 装着中':owned.has(r.id)?'　✓':''}`,'title-row');b.dataset.rank=r.rank;b.classList.toggle('selected',r.id===titleSelected);b.classList.toggle('locked',!owned.has(r.id));if(unread.has(r.id)){b.append(make('span','NEW','title-new-badge'));}b.onclick=()=>viewTitle(r.id);list.append(b)}
 if(!visible.length)list.append(make('p','該当する称号はありません。'));list.scrollTop=scroll;
 const detail=$('titles-detail');detail.replaceChildren();const r=viewed||visible.find(r=>r.id===titleSelected);if(!r)return;
 const secret=(r.hidden||['A','S'].includes(r.rank))&&!owned.has(r.id),got=owned.has(r.id);detail.append(make('h3',secret?'？？？':r.name),make('p',`${r.rank}ランク ／ ${titleCategory(r)}`));
 if(!secret&&r.description)detail.append(make('p',r.description));
 detail.append(make('h4','獲得条件'),make('p',titleClue(r,got,{})));
 const progress=titleProgress(r);let n=progress.current,g=progress.goal;
 if(r.condition.type==='guest'){n*=5;g*=5}
 if(r.id==='T064'&&r.condition.type==='counter'&&r.condition.target==='counter_2'){n=progress.complete?1:0;g=1}
 const fmt=v=>Number.isInteger(v)?String(v):v.toFixed(1);
 const elapsed=v=>{const minutes=Math.floor(v/60),hours=Math.floor(minutes/60);return(hours?`${hours}時間`:'')+(minutes%60||!hours?`${minutes%60}分`:'');};
 const label=r.condition.type==='seconds'?`${elapsed(n)} / ${elapsed(g)}`:`${fmt(n)} / ${fmt(g)}${r.condition.type==='collection'?' %':''}`;
 detail.append(make('p',`進捗：${label}`));
 const bar=document.createElement('progress');bar.setAttribute('aria-label','称号の達成進捗');bar.max=g||1;bar.value=Math.min(n,g||1);
 const effect=make('p','');appendSignedText(effect,secret?'？？？':r.effectText||'なし');
 detail.append(bar,make('h4','装着効果'),effect);
 const b=make('button',got?(equipped===r.id?'称号を外す':'称号を装着'):'未獲得','btn');b.disabled=!got;b.onclick=()=>{if(screen!=='status'||!saveSafe()||!state.titles.unlocked.includes(r.id))return;const old=state.titles.equipped;state.titles.equipped=old===r.id?null:r.id;if(!write(AUTO)){state.titles.equipped=old;return}renderStatus();renderTitles();notice(state.titles.equipped?'称号を装着しました':'称号を外しました')};detail.append(b);
}
$('titles-open').onclick=()=>{if(screen!=='status'||!saveSafe())return;titleSelected=$('titles-filter').value==='new'?null:(state.titles?.equipped||null);renderTitles();$('titles-modal').classList.add('open')};
$('titles-close').onclick=()=>$('titles-modal').classList.remove('open');
$('titles-category').onchange=$('titles-filter').onchange=$('titles-rank').onchange=()=>{titleSelected=null;renderTitles()};
$('preset-open').onclick=()=>{presetPreview=false;openPresets()};$('preset-close').onclick=()=>$('preset-modal').classList.remove('open');

function renderStatus(){if(!state)return;renderTitleUnreadCount();const p=state.player;$('status-level').innerHTML=`<span>Lv.${p.level}</span><span class="status-coin-balance">${coinIconHTML(String(p.coins).padStart(3,'0'))}</span>`;const title=activeTitle();if(title){const badge=document.createElement("button");badge.type="button";badge.className="status-title-badge";badge.dataset.rank=title.rank;badge.textContent=title.name;badge.title=title.name;badge.setAttribute("aria-label",`装着称号：${title.name}。称号変更を開く`);badge.onclick=()=>{$("titles-category").value="すべて";$("titles-filter").value="all";$("titles-rank").value="all";$("titles-open").click()};$("status-level").insertBefore(badge,$("status-level").lastElementChild)}const stats=$('stats');stats.replaceChildren();for(const [k,label] of [['hp','最大HP'],['atk','攻撃'],['def','防御'],['spd','素早さ']]){const cost=upgradeCost(k),row=document.createElement('div');row.className='stat-row';const val=k==='hp'?`${effective('maxHp')} / ${effective('maxHp')}`:`${effective(k)}${bonus(k)?`（装備補正 ${bonus(k)>0?'+':''}${bonus(k)}）`:''}`;row.innerHTML=`<span>${label}</span><strong>${val}</strong><span class="cost">${coinIconHTML(cost)}</span>`;const b=document.createElement('button');b.className='small-btn';b.textContent='＋';b.disabled=p.coins<cost;b.classList.toggle('unaffordable',p.coins<cost);b.onclick=()=>{if(p.coins<cost)return;spendHomeCoins(cost);p.level++;if(k==='hp'){p.maxHp+=3;p.hp+=3;state.upgrades.hp++}else{p[k]++ ;state.upgrades[k]++}auto();update()};row.append(b);stats.append(row)}
const slots=$('slots');slots.replaceChildren();for(const [kind,label,index] of [['equipment','装備①',-1],['equipment','装備②',-2],['items','アイテム①',-1],['items','アイテム②',-2],['guests','ゲスト①',-1],['guests','ゲスト②',-2],['skills','スキル①',0],['skills','スキル②',1],['skills','スキル③',2]]){const key=kind==='items'?'item':kind==='guests'?'guest':kind;const second=index===-2,unlocked=!second||state.slotUnlocks[key],id=index>=0?state.equipped.skills[index]:(unlocked?state.equipped[key+(second?'2':'')]:null),record=item(kind,id);const b=document.createElement('button');b.className='slot';b.innerHTML=second&&!unlocked?`<span>${label}</span>${commonAssets.images?.slotLocked?`<img class="locked-slot-art" alt="" src="${escape(commonAssets.images.slotLocked)}">`:''}<strong>解放 ${slotCost(key)}コイン</strong>`:index<0?(record?`<div class="slot-image">${imgHTML(kind,record)}</div>`:`<span>${label}</span><strong>未設定</strong>`):`<span>${label}</span><strong>${escape(record?.name||'未設定')}${record&&kind==='skills'?'  Lv.'+ownedLevel(kind,id):''}</strong>`;b.onclick=()=>{if(second&&!unlocked){const cost=slotCost(key);if(state.player.coins<cost){notice('コインが不足しています');return}modal(`${label}を${cost}コインで解放しますか？`,()=>{if(state.player.coins<cost)return;spendHomeCoins(cost);state.slotUnlocks[key]=true;auto();update()});return}openPicker(kind,index)};slots.append(b)}}
// Player-facing labels. Internal IDs remain unchanged in the catalog and editor.
const DETAIL_EFFECT_NAMES={random_stat_down:'攻撃力・防御力のどちらかを低下',enemy_action_seal:'敵の行動を封じる',heal:'HP回復',regen_heal:'継続HP回復',damage:'ダメージ',attack_multiplier:'攻撃力倍率ダメージ',stat_up:'能力値上昇',stat_down:'能力値低下',damage_multiplier:'与ダメージ増加率',damage_reduction:'被ダメージ軽減率',guest_auto_rate_up:'ゲスト自動スキル発動率アップ',crit:'クリティカル',extra_attack:'追加攻撃',extra_turn:'追加行動',accuracy:'命中率補正',poison:'毒',paralysis:'麻痺',burn:'火傷',blind:'暗闇',silence:'沈黙',curse:'呪い',sleep:'眠り',confusion:'混乱',cleanse:'状態異常解除',dispel_buff:'強化効果解除',dispel_debuff:'弱体効果解除',dispel_all:'能力変化解除',armor_pierce:'防御貫通',armor_pierce_percent:'防御貫通（％）',lifesteal:'吸収',action_immunity:'攻撃・スキル無効化',bonus_coins:'勝利時追加コイン',restore_item_uses:'アイテム使用回数回復',reflect_damage:'ダメージ反射',hp_cost:'HP消費（最大HP％）',revenge_attack:'残HP依存攻撃',restore_skill_uses:'スキル回数回復',last_stand:'HP1で耐える（冒険中1回）',dropRateBonus:'ドロップ率補正',chestRateBonus:'宝箱発見率補正',trapDisarm:'罠解除率補正',steal_coins:'コイン強奪',steal_item:'敵のドロップアイテムを盗む',
 heal_bonus:'受けるHP回復量',shorten_buff:'強化効果の残り時間を短縮',double_normal:'通常攻撃を追加',
 normal_drain:'通常攻撃でHP吸収',random_luck:'ランダムにHP回復・攻撃力上昇・防御力上昇',
 restore_guest_uses:'ゲストスキル使用回数回復',steal_bonus:'アイテム窃盗成功率',trap_damage_cut:'罠ダメージ軽減',
 trapResist:'罠耐性',maxHp:'最大HP',atk:'攻撃力',def:'防御力',spd:'素早さ',resist:'状態異常耐性',
 chest:'宝箱発見率',coins:'コイン獲得量',guest:'ゲストの能力補正'};
const DETAIL_STATUS_NAMES={poison:'毒',paralysis:'麻痺',burn:'火傷',blind:'暗闇',silence:'沈黙',curse:'呪い',sleep:'眠り',confusion:'混乱'};
const DETAIL_SIGNED_TYPES=new Set(['stat_up','stat_down','accuracy','damage_multiplier','damage_reduction','guest_auto_rate_up','crit','armor_pierce','armor_pierce_percent','heal_bonus','steal_bonus','dropRateBonus','chestRateBonus','trapDisarm','trapResist']);
const DETAIL_PERCENT_TYPES=new Set(['accuracy','damage_multiplier','damage_reduction','guest_auto_rate_up','crit','armor_pierce_percent','heal_bonus','normal_drain','trap_damage_cut','steal_bonus','reflect_damage','hp_cost','random_luck','dropRateBonus','chestRateBonus','trapDisarm','trapResist']);
const DETAIL_COUNT_UNITS={extra_turn:'回',restore_item_uses:'回',restore_skill_uses:'回',restore_guest_uses:'回',shorten_buff:'ターン',bonus_coins:'枚'};
const DETAIL_NEUTRAL_AMOUNTS=new Set(['heal','regen_heal','damage','normal_drain','trap_damage_cut','reflect_damage','hp_cost','random_luck','lifesteal']);
const DETAIL_STATS={hp:'HP',maxHp:'最大HP',atk:'攻撃力',def:'防御力',spd:'素早さ',accuracy:'命中率',crit:'会心率'};
function effectName(type){return Object.hasOwn(DETAIL_EFFECT_NAMES,type)?DETAIL_EFFECT_NAMES[type]:'詳細未設定の効果'}
function authoredEffectText(e){
 for(const value of [e?.description,e?.name,e?.label]){
  if(typeof value!=='string'||!value.trim())continue;
  const text=value.trim();
  if(Object.hasOwn(DETAIL_EFFECT_NAMES,text))return DETAIL_EFFECT_NAMES[text];
  if(/^[a-z][a-z0-9_]*$/i.test(text))continue; // A bare internal token is not display copy.
  return text;
 }
 return '';
}
function detailEffectText(e){
 if(typeof e==='string')return Object.hasOwn(DETAIL_EFFECT_NAMES,e)||/^[a-z][a-z0-9_]*$/i.test(e.trim())?effectName(e.trim()):e;
 if(!e||typeof e!=='object')return '';
 const type=e.type,amount=Number(e.amount),chance=Number(e.chance),duration=Number(e.duration);
 const custom=authoredEffectText(e);
 if(type==='random_stat_down')return '攻撃力か防御力をランダムに'+Math.abs(amount)+(e.amountMode==='percent'?'％':'')+'低下（ターン開始時・発動率'+(e.chance??100)+'％・'+(e.duration||2)+'ターン・重複なし）';
 if(type==='enemy_action_seal')return '敵の行動を1ターン封じる（通常行動消費なし・追加行動スキル併用不可）';
 if(Object.hasOwn(DETAIL_STATUS_NAMES,type)){
  let label=(e.target==='enemy'?'敵':'自分')+'に'+DETAIL_STATUS_NAMES[type];
  const details=[];
  if(custom&&custom!==DETAIL_STATUS_NAMES[type])details.push(custom);
  if(Number.isFinite(chance)&&chance<100)details.push('発動率'+Math.max(0,chance)+'％');
  details.push('付与率'+(Number.isFinite(Number(e.inflictChance??100))?Math.max(0,Math.min(100,Number(e.inflictChance??100))):100)+'％');
  details.push((Number.isFinite(duration)&&duration>0?Math.floor(duration):3)+'ターン');
  if((type==='burn'||type==='poison')&&amount>0)details.push('毎ターンHP'+amount+(e.amountMode==='percent'?'％':'')+'ダメージ');
  return label+'（'+details.join('・')+'）';
 }
 if(custom)return custom;
 let name=effectName(type),extra='',displayAmount=amount;
 if(type==='stat_down'||type==='hp_cost')displayAmount=-Math.abs(amount);
 if(type==='stat_up'||type==='stat_down')name+='（'+(Object.hasOwn(DETAIL_STATS,e.stat)?DETAIL_STATS[e.stat]:'能力')+'）';
 if(type==='cleanse')name+='（'+(e.cleanseType==='all'?'すべて':Object.hasOwn(DETAIL_STATUS_NAMES,e.cleanseType)?DETAIL_STATUS_NAMES[e.cleanseType]:'対象の状態異常')+'）';
 if(type==='attack_multiplier'||type==='revenge_attack'){
  if(Number.isFinite(amount))name=type==='revenge_attack'?'残りHPに応じて威力上昇（基礎倍率×'+amount+'）':'攻撃力×'+amount+'のダメージ';
  if(Number(e.armorPiercePercent)>0)extra+='・防御'+Number(e.armorPiercePercent)+'％貫通';
 }else if(type==='extra_attack'){
  name='追加攻撃：通常攻撃の'+(e.amount??100)+'％ × '+(e.attackCount||1)+'回';
 }else if(type==='double_normal'){
  name='通常攻撃が2回になる';
 }else if(type==='action_immunity'){
  name=({attack:'通常攻撃',skill:'スキル',both:'通常攻撃・スキル'})[e.immunityKind]||'通常攻撃・スキル';
  name+='を無効化';
  if(Number(e.charges??e.amount)>0)extra+='・'+Math.floor(Number(e.charges??e.amount))+'回まで';
 }else if(Object.hasOwn(DETAIL_COUNT_UNITS,type)||DETAIL_SIGNED_TYPES.has(type)||DETAIL_NEUTRAL_AMOUNTS.has(type)){
  const unit=DETAIL_COUNT_UNITS[type]||(DETAIL_PERCENT_TYPES.has(type)||e.amountMode==='percent'?'％':'');
  if(Number.isFinite(displayAmount)&&displayAmount!==0){
   const prefix=displayAmount>0&&(DETAIL_SIGNED_TYPES.has(type)||['extra_turn','bonus_coins','restore_item_uses','restore_skill_uses','restore_guest_uses'].includes(type))?'+':'';
   extra+=' '+prefix+displayAmount+unit;
  }
 }
 const context=[];
 if(type==='armor_pierce'||type==='armor_pierce_percent'){
  if(e.pierceScope==='attack')context.push('今回の攻撃のみ');
  else if(e.trigger==='passive')context.push('常時');
 }else if(e.trigger==='passive'&&!['bonus_coins','last_stand'].includes(type))context.push('常時');
 if(e.trigger==='battle_start')context.push('戦闘開始時');
 if(e.trigger==='turn_start')context.push('ターン開始時');
 if(e.trigger==='after_player_action')context.push('自分の行動後');
 if(Number.isFinite(chance)&&chance>=0&&chance<100)context.push('発動率'+chance+'％');
 if(Number.isFinite(duration)&&duration>0&&!Object.hasOwn(DETAIL_COUNT_UNITS,type)&&!(e.pierceScope==='attack'&&['armor_pierce','armor_pierce_percent'].includes(type)))context.push(duration+'ターン');
 return name+extra+(context.length?'（'+context.join('・')+'）':'');
}
// Color explicitly signed amounts; unsigned rates, durations and levels stay neutral.
function appendSignedText(root,text){
 const value=String(text??'');
 const signed=/(?<![0-9０-９.．+\-−＋－])([+\-−＋－][0-9０-９]+(?:[.．][0-9０-９]+)?(?:\s*[%％])?)/g;
 let i=0;
 for(const m of value.matchAll(signed)){
  root.append(value.slice(i,m.index));
  const span=document.createElement('span');
  span.className='cq-modifier '+(/[+\uFF0B]/.test(m[0][0])?'cq-effect-positive':'cq-effect-negative');
  span.textContent=m[0];root.append(span);i=m.index+m[0].length;
 }
 root.append(value.slice(i));
}
const CQ_DETAIL_STATS=[['hpBonus','HP'],['atkBonus','攻撃'],['defBonus','防御'],['spdBonus','素早さ'],['accuracyBonus','命中率'],['criticalRateBonus','クリティカル率']];
const CQ_DETAIL_BONUSES=[['trapDisarm','罠解除'],['trapResist','罠耐性'],['dropRateBonus','ドロップ率'],['chestRateBonus','宝箱率']];
function appendDetailModifiers(root,entries,prefix=''){
 if(!entries.length)return;
 const p=document.createElement('p');p.className='cq-detail-modifiers';p.append(prefix);
 entries.forEach(([label,n,unit],i)=>{
  const part=document.createElement('span');part.className='cq-modifier '+(n>0?'cq-effect-positive':'cq-effect-negative');
  part.textContent=label+(n>0?'+':'')+n+unit+(i<entries.length-1?'、':'');
  p.append(part);
 });
 root.append(p);
}
function appendCompactDetails(root,kind,row){
 if(!row)return;
 if(kind==='guests')row=guestStats(row);
 if(kind==='items'){const text=itemAffectionDescription(row);if(text){const p=document.createElement('p');p.textContent=text;root.append(p)}}
 const modifiers=(fields,unit)=>fields.map(([key,label])=>[label,Number(row[key]),unit(key)]).filter(([,n])=>Number.isFinite(n)&&n!==0);
 appendDetailModifiers(root,modifiers(CQ_DETAIL_STATS.filter(([k])=>k!=='criticalRateBonus'||['equipment','guests'].includes(kind)),k=>['accuracyBonus','criticalRateBonus'].includes(k)?'%':''));
 appendDetailModifiers(root,modifiers(CQ_DETAIL_BONUSES,()=>'%'));
 appendDetailModifiers(root,Object.entries(row.statusResistances||{}).map(([key,n])=>[(Object.hasOwn(DETAIL_STATUS_NAMES,key)?DETAIL_STATUS_NAMES[key]:'その他の状態異常'),Number(n),'%']).filter(([,n])=>Number.isFinite(n)&&n!==0),'耐性：');
 appendSpecialSkills(root,kind,row);
 const addEffects=(label,list)=>{if(!list.length)return;const p=document.createElement('p');p.append(label);list.forEach((e,i)=>{if(i)p.append('、');appendPresentedEffect(p,e)});root.append(p)};
 addEffects(kind==='guests'?'特性：':'効果：',(Array.isArray(row.effects)?row.effects:[]).filter(detailEffectText));
 if(kind==='guests'&&guestBondActive(row.id))addEffects('絆の効果：',(row.affectionBonus?.effects||[]).filter(detailEffectText));
 if(kind==='skills'){
  const p=document.createElement('p');p.textContent='成功率：'+(row.successRate??100)+'%、冒険中：'+(row.usesPerAdventure??1)+'回';root.append(p);
 }
}
function appendPresentedEffect(root,e){
 const label=detailEffectText(e);
 if(!label)return;
 const span=document.createElement('span'),type=e?.type,amount=Number(e?.amount),enemy=e?.target==='enemy';
 if(Object.hasOwn(DETAIL_STATUS_NAMES,type)){
  // Enemy status effects are informational, not positive or negative player modifiers.
  if(!enemy)span.className='cq-effect-negative';
  span.textContent=label;
 }else{
  const polarity=type==='stat_down'||type==='hp_cost'?-1:DETAIL_SIGNED_TYPES.has(type)&&Number.isFinite(amount)?Math.sign(amount):0;
  if(polarity&&amount!==0)span.className=polarity>0?'cq-effect-positive':'cq-effect-negative';
  if(enemy&&['stat_up','stat_down','accuracy','heal','regen_heal','cleanse','dispel_buff','dispel_debuff','dispel_all'].includes(type))span.append('敵に：');
  if(polarity)span.append(label);else appendSignedText(span,label);
 }
 root.append(span);
}
function guestSkillAtLevel(base,lv){
 let skill={...base};
 for(let n=2;n<=Math.min(3,lv);n++){
  const override=base.levels?.[n]||{};
  skill={...skill,...override,effects:Array.isArray(override.effects)?override.effects:skill.effects};
 }
 return skill;
}
function appendSpecialSkills(root,kind,row){
 const skills=[];
 if(kind==='equipment'){
  const lv=ownedLevel(kind,row.id);
  for(const spec of row.weaponSkills||[]){
   const base=(catalog.skills||[]).find(s=>s.id===spec.skillId);
   if(!base)continue;
   const current=weaponSkillLevel(spec,lv);
   const first=[1,2,3].find(n=>weaponSkillLevel(spec,n)>0);
   const level=current||(first?weaponSkillLevel(spec,first):1),patch=base.levels?.[level]||{};
   skills.push({data:{...base,...patch,effects:Array.isArray(patch.effects)?patch.effects:base.effects},name:base.name||spec.skillId,level:current||level,locked:!current,unlock:first,passive:base.skillType==='passive'});
  }
 }
 if(kind==='guests'){
  const lv=ownedLevel(kind,row.id),seen=new Set();
  for(const [base,passive] of [[row.activeSkill||row.manualSkill,false],[row.passiveSkill,true]]){
   if(!base||!base.name||seen.has(base.name))continue;
   seen.add(base.name);
   const unlock=Number(base.unlockLevel??1),locked=lv<unlock;
   skills.push({data:guestSkillAtLevel(base,locked?unlock:lv),name:base.name,locked,unlock,passive});
  }
 }
 if(!skills.length)return;
 const p=document.createElement('p');p.className='picker-special-skill';p.append('スキル：');
 skills.forEach((skill,i)=>{
  if(i)p.append('、');
  const button=document.createElement('button');button.type='button';button.className='cq-skill-detail-trigger';
  button.textContent=skill.name;
  button.addEventListener('pointerenter',e=>{if(e.pointerType!=='touch')showSkillDetail(button,skill)});
  button.addEventListener('pointerleave',()=>scheduleSkillDetailHide(button));
  button.addEventListener('focus',()=>showSkillDetail(button,skill));
  button.addEventListener('blur',()=>scheduleSkillDetailHide(button));
  button.addEventListener('click',()=>showSkillDetail(button,skill));
  p.append(button);
  if(skill.locked)p.append('（未解放）');else if(skill.level)p.append(' Lv.'+skill.level);
 });
 root.append(p);
}
let skillDetailBox=null,skillDetailAnchor=null,skillDetailTimer=0;
function hideSkillDetail(){
 clearTimeout(skillDetailTimer);
 if(skillDetailAnchor)skillDetailAnchor.removeAttribute('aria-describedby');
 skillDetailAnchor=null;
 if(skillDetailBox)skillDetailBox.hidden=true;
}
function scheduleSkillDetailHide(anchor){
 clearTimeout(skillDetailTimer);
 skillDetailTimer=setTimeout(()=>{if(anchor===skillDetailAnchor&&!skillDetailBox?.matches(':hover'))hideSkillDetail()},170);
}
function showSkillDetail(anchor,spec){
 clearTimeout(skillDetailTimer);
 if(skillDetailAnchor===anchor&&skillDetailBox&&!skillDetailBox.hidden)return;
 hideSkillDetail();
 if(!skillDetailBox){
  skillDetailBox=document.createElement('div');skillDetailBox.id='cq-skill-detail';skillDetailBox.hidden=true;skillDetailBox.setAttribute('role','tooltip');
  skillDetailBox.addEventListener('pointerenter',()=>clearTimeout(skillDetailTimer));
  skillDetailBox.addEventListener('pointerleave',()=>scheduleSkillDetailHide(skillDetailAnchor));
  document.body.append(skillDetailBox);
 }
 const box=skillDetailBox,skill=spec.data;
 box.replaceChildren();
 const add=(tag,value,cls='')=>{const el=document.createElement(tag);if(cls)el.className=cls;if(value)appendSignedText(el,value);box.append(el);return el};
 add('strong',spec.name+(spec.level?' Lv.'+spec.level:''));
 if(spec.locked)add('p',spec.unlock?'未解放：本体Lv.'+spec.unlock+'で解放':'未解放（解放レベル未設定）','cq-skill-note');
 const desc=skillLevelDescription(skill);
 if(desc)add('p',desc);
 for(const e of skill.effects||[])appendPresentedEffect(add('p',null,'cq-skill-effect'),e);
 for(const group of skill.randomEffectGroups||[])for(const option of group.options||[]){
  if(!(Number(option.probability)>0)||!option.effect)continue;
  const line=add('p','抽選 '+option.probability+'％：','cq-skill-effect');appendPresentedEffect(line,option.effect);
 }
 if(!spec.passive)add('p','成功率：'+(skill.successRate??100)+'% ／ 冒険中 '+(skill.usesPerAdventure??1)+'回','cq-skill-note');
 const rect=anchor.getBoundingClientRect();
 box.hidden=false;skillDetailAnchor=anchor;anchor.setAttribute('aria-describedby',box.id);
 const bounds=box.getBoundingClientRect(),offset=8;
 box.style.left=Math.max(offset,Math.min(rect.left,innerWidth-bounds.width-offset))+'px';
 box.style.top=Math.max(offset,rect.bottom+offset+bounds.height<=innerHeight?rect.bottom+offset:rect.top-offset-bounds.height)+'px';
}
document.addEventListener('pointerdown',e=>{if(skillDetailAnchor&&!skillDetailAnchor.contains(e.target)&&!skillDetailBox.contains(e.target))hideSkillDetail()});
document.addEventListener('keydown',e=>{if(e.key==='Escape')hideSkillDetail()});
document.addEventListener('scroll',e=>{if(skillDetailAnchor&&e.target!==skillDetailBox)hideSkillDetail()},true);
window.addEventListener('resize',hideSkillDetail);
new MutationObserver(()=>{
 if(skillDetailAnchor&&(!skillDetailAnchor.isConnected||!skillDetailAnchor.getClientRects().length||getComputedStyle(skillDetailAnchor).visibility==='hidden'))hideSkillDetail();
}).observe($('stage'),{subtree:true,childList:true,attributes:true,attributeFilter:['class','hidden']});
// Skill description tokens refer to the EFFECT ORDER at the currently equipped skill level.
// Missing effects remain visible as tokens to make authoring mistakes discoverable.
function expandSkillDescriptionTokens(description,row){
 const effects=Array.isArray(row?.effects)?row.effects:[];
 return String(description||'').replace(/\{(効果|確率|ターン)([1-9]\d*)\}|\{(使用回数|命中率)\}/g,(token,kind,index,stat)=>{
  if(stat==='使用回数')return String(row?.usesPerAdventure??0);
  if(stat==='命中率')return String(row?.accuracyBonus??0);
  const effect=effects[Number(index)-1];
  if(!effect)return token;
  const value=kind==='効果'?(String(effect.amount??'')+(effect.amountMode==='percent'?'％':'')):kind==='確率'?effect.chance:(effect.duration??effect.turns);
  return value===undefined||value===null||value===''?token:String(value);
 });
}
function skillLevelDescription(row){
 if(/\{(?:効果|確率|ターン)[1-9]\d*\}|\{(?:使用回数|命中率)\}/.test(String(row?.description||'')))return expandSkillDescriptionTokens(row.description,row);

 const description=String(row?.description||'');
 if(!description||!row?.id)return description;
 const base=catalog.skills?.find(x=>x.id===row.id);
 if(!base)return description;
 const original=(base.effects||[]).filter(e=>e.type==='heal'&&(e.trigger||'on_use')==='on_use');
 const current=(row.effects||[]).filter(e=>e.type==='heal'&&(e.trigger||'on_use')==='on_use');
 if(original.length!==1||current.length!==1)return description;
 const before=Number(original[0].amount),after=Number(current[0].amount);
 if(!Number.isFinite(before)||!Number.isFinite(after)||before===after)return description;
 // Only replace the healing amount in a recognized HP recovery phrase, not unrelated numbers.
 return description.replace(new RegExp('(HP(?:を|が|\\s*)\\s*)'+before+'(\\s*(?:回復|ポイント回復))'),(_,prefix,suffix)=>prefix+after+suffix);
}
function pickerSlotDefs(kind){
 if(kind==='skills')return [0,1,2].map(i=>({index:i,label:`スキル${'①②③'[i]}`,key:null}));
 const key=kind==='items'?'item':kind==='guests'?'guest':kind;
 return [{index:-1,label:TYPES[kind]+'①',key},{index:-2,label:TYPES[kind]+'②',key}].filter(x=>x.index===-1||state.slotUnlocks[key]);
}
function pickerSlotId(kind,index){
 if(kind==='skills')return state.equipped.skills[index]||null;
 const key=kind==='items'?'item':kind==='guests'?'guest':kind;
 return state.equipped[key+(index===-2?'2':'')]||null;
}
function setPickerSlot(kind,index,id){
 if(kind==='skills')state.equipped.skills[index]=id;
 else {const key=kind==='items'?'item':kind==='guests'?'guest':kind;state.equipped[key+(index===-2?'2':'')]=id;}
}
function pickerComparison(kind,oldId,newId){
 if(!['equipment','guests'].includes(kind)||oldId===newId)return [];
 const before=kind==='guests'?guestStats(item(kind,oldId)):item(kind,oldId),after=kind==='guests'?guestStats(item(kind,newId)):item(kind,newId),result=[];
 for(const [field,label] of [['hpBonus','最大HP'],['atkBonus','攻撃'],['defBonus','防御'],['spdBonus','素早さ'],['accuracyBonus','命中率'],...(['equipment','guests'].includes(kind)?[['criticalRateBonus','クリティカル率']]:[])]){
  const oldVal=Number(before?.[field])||0,newVal=Number(after?.[field])||0,diff=newVal-oldVal;
  if(diff)result.push(`${label}：${oldVal>=0?'+':''}${oldVal} → ${newVal>=0?'+':''}${newVal}（${diff>0?'+':''}${diff}）`);
 }
 return result;
}
function openPicker(kind,index){
 pickType={kind,index};$('picker-title').textContent=`${TYPES[kind]}を選択`;
 $('picker').classList.add('open');
 const root=$('picker-list'),detail=$('picker-detail');root.replaceChildren();detail.replaceChildren();detail.hidden=false;$('picker-confirm').hidden=false;
 let chosen=pickerSlotId(kind,index),target=index,step='choose';
 // Match the collection book: sort by internal ID, not acquisition order.
 const sortedIds=favoriteOrder(kind,new Set(state.inventory[kind]||[]));
 const choices=[null,...sortedIds];
 const buttons=[];
 let previewId;
 const show=(id)=>{
  if(previewId===id&&detail.firstChild)return;
  previewId=id;detail.scrollTop=0;
  const row=item(kind,id);detail.replaceChildren();
  if(row&&kind!=='skills'){const art=document.createElement('div');art.className='picker-art';art.innerHTML=imgHTML(kind,row);detail.append(art)}
  const title=document.createElement('h3');title.textContent=row?row.name+(['equipment','guests','skills'].includes(kind)?'  Lv.'+ownedLevel(kind,id):''):'外す／未設定';detail.append(title);
  const copy=document.createElement('div');copy.className='picker-description';
  const desc=row?(kind==='skills'?skillLevelDescription(row):row.description||''):'装備を外します。';
  if(desc){const p=document.createElement('p');appendSignedText(p,desc);copy.append(p)}
  appendCompactDetails(copy,kind,row);
  detail.append(copy);
 };
 for(const id of choices){const row=item(kind,id);if(id&&!row)continue;
  const b=document.createElement('button');b.className='pick-entry';b.textContent=id?(row.name||id)+(['equipment','guests','skills'].includes(kind)?'  Lv.'+ownedLevel(kind,id):''):'外す／未設定';
  b.onmouseenter=()=>{if(step==='choose')show(id)};
  b.onclick=()=>{if(step!=='choose')return;chosen=id;buttons.forEach(x=>x.classList.toggle('selected',x===b));show(id)};
  buttons.push(b);favoriteRow(root,b,kind,id,()=>{const scroll=root.scrollTop;openPicker(kind,index);root.scrollTop=scroll});
 }
 const initial=choices.indexOf(chosen);if(buttons[Math.max(0,initial)])buttons[Math.max(0,initial)].classList.add('selected');show(chosen);
 const confirm=$('picker-confirm');confirm.textContent='この装備に変更';
 const apply=()=>{
  if(chosen){for(const slot of pickerSlotDefs(kind))if(slot.index!==index&&pickerSlotId(kind,slot.index)===chosen)setPickerSlot(kind,slot.index,null)}
  setPickerSlot(kind,index,chosen);$('picker').classList.remove('open');auto();update();
 };
 // The clicked status slot is the destination; no extra slot selection or replacement confirmation.
 for(const b of buttons){const original=b.onclick;b.onclick=()=>{original();apply()}}
 confirm.onclick=apply;
 $('picker-close').onclick=()=>{$('picker').classList.remove('open')};
}


/* Stage 10: basic scenario/area loop (FIXED battles only; full event engine later). */
function scenarioDifficulties(c){return Array.isArray(c.enabledDifficulties)?DIFFICULTIES.filter(d=>c.enabledDifficulties.includes(d)):DIFFICULTIES}
function scenarioUnlocked(c){const u=c.unlock||{};if(u.type==='always'||!u.type)return true;if(u.type==='all_clear')return (u.scenarioIds||[]).length>0&&u.scenarioIds.every(id=>DIFFICULTIES.every(d=>Number(state.scenarios?.[id]?.difficulties?.[d]?.clears||0)>0));if(u.type==='bookmark')return !!state.bookmarksUnlocked[c.id]||state.inventory.items.includes(u.itemId);return false}
function bookmarkWorlds(row){return catalog.scenarios.filter(c=>c.unlock?.type==='bookmark'&&c.unlock.itemId===row?.id)}
function bookmarkShopItems(){return catalog.items.filter(row=>row.bookmark||bookmarkWorlds(row).length)}
// Only bookmarks that actually unlock a world are highlighted;
 // some legacy consumables also carry the generic bookmark flag.
function isWorldBookmark(row){return bookmarkWorlds(row).length>0}
function pendingWorldBookmarks(){
 if(!state)return [];
 return catalog.items.filter(row=>!state.inventory.items.includes(row.id)&&
   bookmarkWorlds(row).some(c=>!scenarioUnlocked(c))&&rewardUnlocked(row,'shop'));
}
function renderBookmarkHomeGuide(){
 const home=$('home');if(!home)return;
 let box=$('world-bookmark-guide');
 const pending=pendingWorldBookmarks();
 if(!pending.length){if(box)box.hidden=true;return}
 if(!box){
  box=document.createElement('button');box.id='world-bookmark-guide';box.type='button';
  const icon=document.createElement('span');icon.className='world-bookmark-icon';icon.setAttribute('aria-hidden','true');
  const copy=document.createElement('span');copy.className='world-bookmark-copy';
  const heading=document.createElement('strong');heading.textContent='ショップに新しい栞が入荷！';
  const hint=document.createElement('span');hint.textContent='栞を手に入れて、次の世界へ行こう！';
  copy.append(heading,hint);
  const action=document.createElement('span');action.className='world-bookmark-action';action.textContent='ショップへ ›';
  box.append(icon,copy,action);box.onclick=()=>{if(screen==='home'&&pendingWorldBookmarks().length)go('shop')};
  home.append(box);
 }
 box.hidden=false;
}
function grantBookmark(row,purchased=false){if(!row||state.inventory.items.includes(row.id))return false;const worlds=bookmarkWorlds(row).filter(c=>!scenarioUnlocked(c));state.inventory.items.push(row.id);for(const c of bookmarkWorlds(row))state.bookmarksUnlocked[c.id]=true;auto();const announce=()=>{if(worlds.length)notifyDialog('新しい冒険の書が解放！',worlds.map(c=>`「${c.name||c.id}」`).join('、')+'が冒険の書に追加されました。',row.image||'assets/ui/bookmark_icon.png')};if(purchased)acquisitionQueue([{type:'GIVE_ITEM',id:row.id}],announce);return true}
function bookProgress(c){const r=state.scenarios[c.id]||{};return r.difficulties||{EASY:{clears:r.clears||0}}}
function scenarioAreas(c,d){let areas=(c.areas||[]).map(a=>({...a}));for(const difficulty of DIFFICULTIES){const direct=c.difficultyAreas?.[difficulty];if(Array.isArray(direct)&&direct.length)areas=direct.map(a=>({...a}));const patch=c.difficultyAreaOverrides?.[difficulty]||{};for(const [idx,override] of Object.entries(patch)){const n=Number(idx)-1;if(Number.isInteger(n)&&n>=0&&n<areas.length)areas[n]={...areas[n],...override}}if(difficulty===d)break}return areas}
// Difficulty coefficients are absolute per difficulty, not cumulative. Invalid values fall back safely.
function scenarioStats(c,d){
 const difficulty=DIFFICULTIES.includes(d)?d:'EASY';
 const defaults=DIFF_STATS[difficulty];
 const overrides=c?.difficultyStats?.[difficulty]||{};
 const scale={};
 for(const key of ['hp','atk','def','spd']){
  const value=Number(overrides[key]);
  scale[key]=overrides[key]!==undefined&&overrides[key]!==null&&overrides[key]!==''&&Number.isFinite(value)&&value>0?Math.min(20,value):defaults[key];
 }
 return scale;
}
function scaledEnemyStats(enemy,scale){
 const hp=Math.max(1,Math.ceil(enemyNumber(enemy,['hp','maxHp'],10)*scale.hp));
 return {hp,atk:Math.max(1,Math.ceil(enemyNumber(enemy,['atk','attack'],2)*scale.atk)),def:Math.max(0,Math.floor(enemyNumber(enemy,['def','defense'],0)*scale.def)),spd:Math.max(1,Math.ceil(enemyNumber(enemy,['spd','speed'],1)*scale.spd))};
}
const bookDifficultyChoice={};
// Keep the adventure-start button alive across stage/difficulty redraws.
let persistentAdventureStart=null;
// Shared visual buttons retain their original click handlers and accessible labels.
function applySharedButtonArt(button,key){
 if(!button)return;
 const path=commonAssets.images?.[key];
 const old=button.querySelector(':scope > .cq-shared-button-image');
 if(!path){old?.remove();button.classList.remove('cq-shared-button');if(button.classList.contains('book-start'))button.textContent=button.dataset.cqButtonLabel||'冒険開始';return}
 if(old?.dataset.path===path){button.classList.add('cq-shared-button');return;}
 // Apply sizing/positioning before insertion so the native image cannot flash at full size.
 old?.remove();button.classList.add('cq-shared-button');
 if(button.classList.contains('book-start')){button.setAttribute('aria-label',button.dataset.cqButtonLabel||'冒険開始');button.replaceChildren()}
 const img=document.createElement('img');img.className='cq-shared-button-image';img.dataset.path=path;img.alt='';
 img.style.visibility='hidden';
 img.onload=()=>{if(img.isConnected)img.style.visibility='visible'};
 img.onerror=()=>{if(img.isConnected){img.remove();button.classList.remove('cq-shared-button');if(button.classList.contains('book-start'))button.textContent=button.dataset.cqButtonLabel||'冒険開始'}};
 button.append(img);
 img.src=cqImageUrl(path);
}
function refreshSharedBackButtons(){
 document.querySelectorAll('.screen.active button').forEach(b=>{
  if(b.classList.contains('book-start'))return;
  const label=(b.dataset.cqButtonLabel||b.textContent||'').trim();
  if(!b.dataset.cqButtonLabel)b.dataset.cqButtonLabel=label;
  if(/^(戻る|← 戻る|◀ 戻る|戻る ◀|もどる)$/.test(label))applySharedButtonArt(b,'buttonBack');
 });
}
function renderAdventure(){if(!state)return;const root=$('scenario-list'),active=$('run-panel'),select=$('scenario-panel');if(!root||!active)return;
 const run=state.adventure;active.hidden=!run;select.hidden=!!run;$('adventure-back').hidden=!!run;
 // The background is selected by applyCommonImages(), including load-error fallback.
 applyCommonImages();
 if(run){const c=item('scenarios',run.scenarioId);warmAdventureArea(c,run);$('run-title').textContent=(c?.name||run.scenarioId)+' / '+(run.difficulty||'EASY');$('run-area').textContent=`AREA ${Math.min(run.area+1,run.areaCount)} / ${run.areaCount}`;$('run-coins').replaceChildren(document.createTextNode('獲得 '));const coinImage=document.createElement('img');coinImage.src=commonImgSrc('assets/ui/coin.png');coinImage.alt='コイン';coinImage.className='run-coin-image';coinImage.onerror=()=>{coinImage.replaceWith(document.createTextNode('コイン'))};$('run-coins').append(coinImage,document.createTextNode(` ×${run.coins}`));$('run-notice').textContent=c?.adventurePrompts?.[run.difficulty]??'エリアを進めて戦闘に挑戦しましょう。';$('run-next').disabled=false;$('run-next').textContent=run.areaResolved?(run.area+1>=run.areaCount?'クリア処理中':'次へ進む'):'先に進む';return}
 const worlds=catalog.scenarios.filter(scenarioUnlocked).sort((a,b)=>String(a.id??'').localeCompare(String(b.id??''),undefined,{numeric:true,sensitivity:'base'}));if(!worlds.some(c=>c.id===bookSelected))bookSelected=worlds[0]?.id||null;
 // Detach before clearing the book, then reattach the SAME button and loaded image.
 // This prevents a fresh image-load/visibility cycle on every selection.
 if(persistentAdventureStart?.isConnected)persistentAdventureStart.remove();
 root.replaceChildren();const list=document.createElement('div');list.className='book-world-list';for(const c of worlds){const b=document.createElement('button');b.className='book-world'+(c.id===bookSelected?' selected':'');b.textContent=c.name||c.id;b.onclick=()=>{bookSelected=c.id;renderAdventure()};list.append(b)}root.append(list);
 const c=worlds.find(c=>c.id===bookSelected);const book=document.createElement('div');book.className='adventure-book';if(commonAssets.images?.['select-scenario'])book.style.setProperty('background-image',`url("${commonAssets.images['select-scenario']}")`,'important');root.append(book);if(!c){book.innerHTML='<p>冒険の書にはまだページがありません。</p>';return}
 const left=document.createElement('div');left.className='book-left-page';const right=document.createElement('div');right.className='book-right-page';book.append(left,right);
 const progress=bookProgress(c);left.innerHTML='<h3>難易度選択</h3>';const difficulties=scenarioDifficulties(c);let chosen=difficulties.includes(bookDifficultyChoice[c.id])?bookDifficultyChoice[c.id]:difficulties[0];
 const start=persistentAdventureStart||(persistentAdventureStart=document.createElement('button'));
 start.classList.add('book-start');
 if(!start.dataset.cqButtonLabel){start.textContent='冒険開始';start.dataset.cqButtonLabel='冒険開始'}
 // Updates artwork only if the configured image path has actually changed.
 applySharedButtonArt(start,'buttonAdventureStart');
 for(let i=0;i<difficulties.length;i++){const d=difficulties[i],cleared=!!progress[d]?.clears,available=i===0||!!progress[difficulties[i-1]]?.clears;const b=document.createElement('button');b.className='book-difficulty'+(d===chosen?' selected':'');b.disabled=!available;b.textContent=d+(cleared?'  ✓':'');if(!available){const lock=commonAssets.images?.slotLocked;if(lock){const im=document.createElement('img');im.src=cqImageUrl(lock);im.alt='未解放';im.className='difficulty-lock-image';b.append(im)}else b.append('  🔒')}b.onclick=()=>{bookDifficultyChoice[c.id]=d;renderAdventure()};left.append(b)}
 start.disabled=!!c.developmentLocked;start.onclick=()=>{if(c.developmentLocked||!scenarioUnlocked(c))return;const d=chosen;const index=difficulties.indexOf(d);if(index<0||(index>0&&!progress[difficulties[index-1]]?.clears))return;const count=Math.max(1,Math.floor(scenarioAreas(c,d).length||Number(c.areaCount)||1));state.flags??={};state.flags['scenario-viewed:'+c.id]=true;recordFrugalDeparture();achievementAdd('adventures');state.adventure={scenarioId:c.id,difficulty:d,area:0,areaCount:count,areaResolved:false,mediAccompanied:equippedGuestIds().includes(THEO_RECRUITMENT.mediId),hp:effective('maxHp'),coins:0,pendingTrapDamage:0,uses:{}};counterStore('scenario');state.counters.scenario={};for(const row of counterDefinitions.filter(x=>x.scope==='scenario'))state.counters.scenario[row.id]=row.initial||0;if(state.eventDrawPools)state.eventDrawPools.scenario={};auto();restoreEventBgm(true);music.unlocked=true;const previousFade=music.fadeMs;music.fadeMs=0;musicSync();music.fadeMs=previousFade;renderAdventure();randomVoice('departure')};left.append(start);if(c.developmentLocked){const hint=document.createElement('p');hint.textContent='準備中';left.append(hint)}
 if(difficulties.every(d=>progress[d]?.clears)){const badge=document.createElement('p');badge.className='book-allclear';badge.textContent='ALL CLEAR';left.append(badge)}
 const art=document.createElement('div');art.className='book-world-art';const image=c.worldImage||c.asset||`assets/backgrounds/world${String(c.id).replace(/\D/g,'').padStart(3,'0')}.png`;const im=document.createElement('img');im.src=image;im.alt=c.name||'';im.style.transform=`translate(${Number(c.illustrationX)||0}px,${Number(c.illustrationY)||0}px) scale(${Math.max(.3,Math.min(4,(Number(c.illustrationScale)||100)/100))})`;im.onerror=()=>{im.remove();art.textContent='挿絵未設定'};art.append(im);right.append(art);const title=document.createElement('h3');title.textContent=c.name||c.id;title.classList.add('book-centered-text');right.append(title);const desc=document.createElement('p');desc.className='book-centered-text book-world-description';desc.textContent=c.description||'';desc.style.whiteSpace='pre-wrap';desc.style.color='#17253c';desc.style.fontWeight='700';desc.style.webkitTextStroke='0.35px rgba(255,255,255,.95)';desc.style.textShadow='0 1px 0 #fff, 1px 0 0 #fff, -1px 0 0 #fff, 0 -1px 0 #fff, 0 2px 3px rgba(255,255,255,.85)';desc.style.background='none';desc.style.border='none';desc.style.borderRadius='0';desc.style.padding='4px 10px';desc.style.boxSizing='border-box';desc.style.maxWidth='calc(100% - 20px)';desc.style.margin='12px auto';desc.style.lineHeight='1.8';desc.style.fontSize='clamp(14px, 1.3vw, 17px)';desc.style.overflowWrap='anywhere';right.append(desc)

}
// Stage 40: reward grants are idempotent for unique inventory entries.
function applyScenarioRewards(rewards,presentation=[]){
 const summary=[];if(!rewards||typeof rewards!=='object')return summary;
 for(const [key,label] of [['coins','コイン'],['medicine','おくすり']]){
  const raw=Math.max(0,Math.floor(Number(rewards[key])||0));const count=key==='coins'?titleCoins(raw):raw;
  if(count){if(key==='coins'){state.player.coins+=count;achievementAdd("coins",count);}else state.player.medicine+=count;summary.push(`${label}×${count}`);presentation.push({type:key==='coins'?'GIVE_COIN':'GIVE_MEDICINE',amount:count})}
 }
 for(const [key,label] of [['items','アイテム'],['equipment','装備'],['guests','ゲスト'],['skills','スキル']]){
  for(const id of Array.isArray(rewards[key])?rewards[key]:[]){
   const row=item(key,id);if(!row||state.inventory[key].includes(id))continue;
   presentation.push({type:{items:'GIVE_ITEM',equipment:'GIVE_EQUIPMENT',guests:'GIVE_GUEST',skills:'GIVE_SKILL'}[key],id});
   if(key==='items'&&(row.bookmark||catalog.scenarios.some(w=>w.unlock?.type==='bookmark'&&w.unlock.itemId===id))){
    // Unlock immediately, but show the bookmark notification after the clear message.
    state.inventory.items.push(id);
    for(const world of catalog.scenarios.filter(w=>w.unlock?.type==='bookmark'&&w.unlock.itemId===id))state.bookmarksUnlocked[world.id]=true;
    summary.push(`${row.name||label}（冒険の書を解放）`);
   }else{state.inventory[key].push(id);summary.push(row.name||label)}
  }
 }
 return summary;
}
let finalPageActive=false;
function showFinalPage(done){
 const card=document.createElement('dialog');
 card.setAttribute('aria-label','ChainQuest　終幕');
 card.style.cssText='position:fixed;inset:0;margin:auto;padding:0;border:0;width:100%;height:100%;max-width:none;max-height:none;overflow:hidden;background:#faf6ff url("assets/backgrounds/V150_ending.jpg") center/cover no-repeat;color:#39284e;box-sizing:border-box';
 card.innerHTML=`<button type="button" aria-label="終幕を閉じてホームへ" style="all:unset;cursor:pointer;display:grid;place-content:center;text-align:center;width:100%;height:100%;background:radial-gradient(ellipse at center,#fffdfaec,transparent 72%);font-family:Georgia,'Yu Mincho','Hiragino Mincho ProN',serif">
 <span style="font-size:clamp(32px,min(10vw,13vh),86px);letter-spacing:.055em;line-height:1.4">ChainQuest</span>
 <span aria-hidden="true" style="display:flex;align-items:center;justify-content:center;gap:14px;margin:2.5vh 0;color:#94682b"><i style="width:29%;height:1px;background:linear-gradient(90deg,transparent,#ba945b)"></i>✧<i style="width:29%;height:1px;background:linear-gradient(90deg,#ba945b,transparent)"></i></span>
 <span style="font-size:clamp(14px,min(4vw,4vh),25px);letter-spacing:.12em">最後まで読んでくれて、ありがとう。</span>
 </button>`;
 document.body.append(card);
 let closing=false;
 const close=()=>{
  if(closing)return;
  closing=true;
  card.style.transition='opacity 700ms ease';
  card.style.opacity='0';
  setTimeout(()=>{if(card.open)card.close();card.remove();finalPageActive=false;musicSync();done()},720);
 };
 card.addEventListener('cancel',e=>{e.preventDefault();close()});
 if(card.showModal)card.showModal();
 else{card.setAttribute('open','');card.style.zIndex='2147483647'}
 setTimeout(()=>card.addEventListener('click',close),900);
 setTimeout(close,5700);
 for(const [i,part] of [...card.querySelectorAll('span')].entries()){
  part.animate?.([{opacity:0},{opacity:1}],{duration:1150,delay:300+i*650,fill:'both',easing:'ease-in-out'});
 }
}

const THEO_RECRUITMENT={mediId:'G001',guestId:'G016',required:3,counter:'theo.mediClears'};
function recordTheoRecruitment(run,presentation){
 const {guestId,required,counter}=THEO_RECRUITMENT;
 if(run.mediAccompanied!==true||recallOriginal||state.eventProgress?.recall||
    !item('guests',guestId)||state.inventory.guests.includes(guestId))return null;
 const counts=counterStore('save');
 const current=Math.min(required,safeCount(counts[counter])+1);
 counts[counter]=current;
 if(current===required&&eventStepGrant('guests',guestId)){
  presentation.push({type:'GIVE_GUEST',id:guestId});
 }
 return current;
}

function finishAdventure(clear){const run=state.adventure;if(!run)return;
 if(clear){
  // Only prior verified victories may substitute for a skipped book.
  if(run.scenarioId==='C007'&&!recallOriginal&&!state.eventProgress?.recall&&!equippedGuestIds().includes('G015')
    &&run.withoutMeteorFirst&&run.withoutMeteorSecond
    &&FINAL_LEGACY_BOSSES.every(id=>finalBookCleared('withoutMeteor',id))){
   state.flags['C007:withoutMeteor:clear']=true;
  }
  const conditionWorldsBefore=new Set(catalog.scenarios.filter(c=>c.unlock?.type==='all_clear'&&scenarioUnlocked(c)).map(c=>c.id));
  const bookmarkShopBefore=new Set(bookmarkShopItems().filter(row=>!state.inventory.items.includes(row.id)&&rewardUnlocked(row,'shop')).map(row=>row.id));
  state.player.coins+=run.coins;achievementAdd("coins",run.coins);
  const record=state.scenarios[run.scenarioId]||{clears:0};record.clears=(record.clears||0)+1;record.difficulties??={};
  const diff=DIFFICULTIES.includes(run.difficulty)?run.difficulty:'EASY';record.difficulties[diff]??={clears:0};
  const previousClears=Math.max(0,Math.floor(Number(record.difficulties[diff].clears)||0));const first=previousClears===0;record.difficulties[diff].clears=previousClears+1;state.scenarios[run.scenarioId]=record;
  const c=item('scenarios',run.scenarioId);
  const rewards=first?c?.firstClearRewards?.[diff]:c?.repeatClearRewards?.[diff];
  const presentation=[];const summary=applyScenarioRewards(rewards,presentation);if(!finalPageActive){commonSE('scenarioClear');randomVoice('clear');}const affections=grantAffection();
  const mediClears=recordTheoRecruitment(run,presentation);
  const unlocked=summary.some(x=>x.includes('冒険の書を解放'));
  const newlyAvailableBookmarks=bookmarkShopItems().filter(row=>!state.inventory.items.includes(row.id)&&!bookmarkShopBefore.has(row.id)&&rewardUnlocked(row,'shop'));
  const newWorlds=catalog.scenarios.filter(c=>c.unlock?.type==='all_clear'&&scenarioUnlocked(c)&&!conditionWorldsBefore.has(c.id));
  const guestNext=()=>{const show=(index)=>{if(index>=affections.length){nextGuestAffectionEvent();return}const affection=affections[index];playGuestAffectionVoice(affection.id);notifyDialog(affection.bonus?'好感度ボーナス解放':'好感度アップ',affection.bonus?`${affection.name}の好感度ボーナスが解放されました。`:`${affection.name}との絆が深まりました。`,null,()=>show(index+1))};show(0)};
  const afterClear=()=>{
   const afterBookmarkAnnouncement=()=>{if(newWorlds.length){notifyDialog('新しい冒険の書が解放！',newWorlds.map(c=>c.name).join('、'),null,guestNext);return}if(affections.length)commonSE('affectionUp');if(unlocked)notifyDialog('冒険の書','冒険の書に新たなページが解放されました。',null,guestNext);else guestNext()};
   if(newlyAvailableBookmarks.length){
    const show=(index)=>{if(index>=newlyAvailableBookmarks.length){afterBookmarkAnnouncement();return}const row=newlyAvailableBookmarks[index];notifyDialog('ショップに新しい栞が追加！',`「${row.name||row.id}」がショップに追加されました。`,row.image||row.asset||'assets/ui/bookmark_icon.png',()=>show(index+1))};
    show(0);
   }else afterBookmarkAnnouncement();
  };
  const message=[...(run.coins>0?[`冒険中の獲得：コイン×${run.coins}`]:[]),...(summary.length?[(first?'初回クリア報酬：':'周回クリア報酬：')+summary.join('、')]:[]),...(mediClears===null?[]:[`メディ同行クリア：${mediClears} / ${THEO_RECRUITMENT.required}`])].join('\n')||'シナリオをクリアしました！';
  const results=()=>notifyDialog('シナリオクリア！',message,null,()=>acquisitionQueue(presentation,afterClear));
  if(finalPageActive)showFinalPage(results);else setTimeout(results,550);
 }else{const reward=Math.ceil(run.coins/2);state.player.coins+=reward;achievementAdd('coins',reward);notice(`敗北……冒険中のコイン${run.coins}枚のうち、半分の${reward}枚を持ち帰った。（端数切り上げ）`,3200);}
 state.adventure=null;state.player.hp=effective('maxHp');battle=null;go('home');
}
// Stage 63: exploration modifiers and gated drops.
function explorationBonus(key){let sum=0;for(const [kind,ids] of [['equipment',equippedEquipmentIds()],['items',equippedItemIds()],['guests',equippedGuestIds()]])for(const id of ids){const row=kind==='guests'?guestStats(item(kind,id)):item(kind,id);sum+=Number(row?.[key])||0}for(const row of equippedSkillChoices())if(row.skillType==='passive')for(const e of row.effects||[])if(e.type===key&&e.trigger==='passive')sum+=Number(e.amount)||0;return Math.max(-100,Math.min(200,sum))}
function dropCondition(rule){if(!rule||!rule.id)return false;switch(rule.type){case 'equipment':return equippedEquipmentIds().includes(rule.id);case 'item':return equippedItemIds().includes(rule.id);case 'guest':return equippedGuestIds().includes(rule.id);case 'skill':return (state.equipped.skills||[]).includes(rule.id)||weaponSkillChoices().some(x=>x.id===rule.id);case 'flag':return !!state.flags?.[rule.id];default:return false}}
function dropUnlocked(conditions){if(!conditions||!Array.isArray(conditions.rules)||!conditions.rules.length)return true;return conditions.operator==='OR'?conditions.rules.some(dropCondition):conditions.rules.every(dropCondition)}
function bonusVictoryCoins(){
 let bonus=0;const rows=[...equippedEquipmentIds().map(id=>item('equipment',id)),...equippedItemIds().map(id=>item('items',id)),...equippedGuestIds().flatMap(id=>{const g=item('guests',id);return guestBondActive(id)?[g,g?.affectionBonus]:[g]}),...equippedSkillChoices()];
 for(const row of rows)for(const effect of row?.effects||[]){if(effect.type!=='bonus_coins'||!['passive','always','on_battle_start','battle_start'].includes(effect.trigger||'passive'))continue;if(Math.random()*100<Math.max(0,Math.min(100,Number(effect.chance??100))))bonus+=Math.max(0,Math.floor(Number(effect.amount)||0))}
 return bonus;
}
// Stage 124: one successful theft per enemy instance; failure permits another attempt.
// Each drop retains its original chance. Owned uniques are misses, never rerolled.
function itemPassiveAmount(type){return equippedItemIds().flatMap(id=>item('items',id)?.effects||[]).filter(e=>e.type===type&&e.trigger==='passive').reduce((n,e)=>n+(Number(e.amount)||0),0)}
function stealEnemyDrop(){
 if(!battle||battle.ended)return '盗める敵がいない。';
 if(battle.stealSucceeded)return 'この敵からはもう盗めない！';
 const enemy=battle.enemy;
 // Distinguish an unsuccessful steal roll from an enemy with no obtainable drops.
 const hasStealableDrop=(enemy.drops||[]).some(d=>{
  if(!dropUnlocked(d.conditions))return false;
  if(d.kind==='medicine')return true;
  if(!['equipment','items','guests','skills'].includes(d.kind))return false;
  return !!item(d.kind,d.id)&&!state.inventory[d.kind].includes(d.id);
 });
 if(!hasStealableDrop)return '何も持っていなかった。';
 for(const d of enemy.drops||[]){
  if(!dropUnlocked(d.conditions))continue;
  const chance=Math.max(0,Math.min(100,(Number(d.chance)||0)+itemPassiveAmount("steal_bonus")));
  if(Math.random()*100>=chance)continue;
  if(d.kind==='medicine'){
   state.player.medicine++;battle.stealSucceeded=true;
   battle.rewardDrops??=[];battle.rewardDrops.push({kind:'stolen',name:'おくすり',image:commonImgSrc('assets/ui/medicine.png')});auto();
   return `${enemy.name||'敵'}からおくすりを盗んだ！`;
  }
  if(!['equipment','items','guests','skills'].includes(d.kind))continue;
  const row=item(d.kind,d.id);
  if(!row||state.inventory[d.kind].includes(d.id))continue;
  state.inventory[d.kind].push(d.id);battle.stealSucceeded=true;
  battle.rewardDrops??=[];battle.rewardDrops.push({kind:'stolen',name:row.name||d.id,image:row.image||row.asset||'',rank:row.rank||''});auto();
  return `${enemy.name||'敵'}から${row.name||d.id}を盗んだ！`;
 }
 return '盗めなかった！';
}
function battleDrops(enemy,run){const gained=[];for(const d of enemy.drops||[]){if(!dropUnlocked(d.conditions))continue;const chance=Math.min(100,Math.max(0,Number(d.chance)||0)*(1+explorationBonus('dropRateBonus')/100));if(Math.random()*100>=chance)continue;if(d.kind==='coins'){const amount=titleCoins(Math.max(0,Math.floor(Number(d.amount)||0)));if(amount){run.coins+=amount;gained.push(`${amount}コイン`);battle.rewardDrops??=[];battle.rewardDrops.push({kind:"coins",name:`${amount}コイン`,image:commonImgSrc("assets/ui/coin.png")})}continue}if(d.kind==='medicine'){state.player.medicine++;gained.push('おくすり');battle.rewardDrops??=[];battle.rewardDrops.push({name:'おくすり',image:commonImgSrc('assets/ui/medicine.png')});continue}const row=item(d.kind,d.id);if(!row)continue;if(!state.inventory[d.kind].includes(d.id)){state.inventory[d.kind].push(d.id);gained.push(row.name||d.id);battle.rewardDrops??=[];battle.rewardDrops.push({name:row.name||d.id,image:row.image||row.asset||'',rank:row.rank||''})}}return gained}
// Stage 120: a single source of truth for repeat restrictions, including scenario picks.
function eventAvailable(eventId){
 const ev=item('events',eventId);
 if(!ev||!Array.isArray(ev.steps)||!ev.steps.length)return false;
 if(ev.repeatMode==='once')return !state.flags?.['event:'+eventId];
 if(ev.repeatMode==='until_complete')return !state.flags?.['event-complete:'+eventId];
 return true;
}
function randomChestEvent(scenario,area){
 const difficulty=state.adventure?.difficulty;
 const chests=(scenario?.chestEvents||[]).filter(x=>!Array.isArray(x.difficulties)||x.difficulties.includes(difficulty));
 const entries=[...chests,...(area?.randomCandidates||[])];
 const candidates=entries.filter(x=>Number(x.weight)>0&&(x.enemyId?item('enemies',x.enemyId):eventAvailable(x.eventId)));
 const normal=Math.max(0,Number(area.normalWeight??90));
 const bonus=Math.max(0,1+explorationBonus('chestRateBonus')/100);
 const chestIds=new Set(chests.map(x=>x.eventId));
 const weighted=x=>Number(x.weight)*(chestIds.has(x.eventId)?bonus:1);
 const total=normal+candidates.reduce((a,x)=>a+weighted(x),0);
 if(total<=0)return null;
 const chestWeight=candidates.filter(x=>chestIds.has(x.eventId)).reduce((n,x)=>n+weighted(x),0);
 const base=chestWeight/total, chance=chestWeight?Math.min(1,Math.max(0,base+titleBonus('chest')/100)):0;
 let roll=Math.random()*total;
 if(titleBonus('chest')&&base>0&&base<1){const u=roll/total;const chest=u<chance;const group=candidates.filter(x=>chestIds.has(x.eventId)===chest);let r=(chest?u/chance:(u-chance)/(1-chance))*(chest?chestWeight:total-chestWeight);if(!chest){r-=normal;if(r<0)return null;}for(const x of group){r-=weighted(x);if(r<0)return x.enemyId?{kind:'enemy',id:x.enemyId}:{kind:'event',id:x.eventId};}return null;}
 if(roll<normal)return null;
 roll-=normal;
 for(const row of candidates){roll-=weighted(row);if(roll<0)return row.enemyId?{kind:'enemy',id:row.enemyId}:{kind:'event',id:row.eventId}}
 return null;
}
function pickAreaBattle(area){
 const candidates=Array.isArray(area?.battleCandidates)&&area.battleCandidates.length?area.battleCandidates:(area?.enemyId?[{enemyId:area.enemyId,chance:area.mode==='FIXED'?100:area.battleChance??90}]:[]);
 let roll=Math.random()*100;
 for(const row of candidates){const chance=Math.max(0,Number(row.chance)||0);roll-=chance;if(roll<0)return item('enemies',row.enemyId)}
 return null;
}
// A consumed one-time fixed event can fall back to the area's normal encounter draw.
// Replacement events must be available; never recurse into another consumed event.
function restoreFinalEventCompletion(run,area){
 if(run.area+1!==run.areaCount||area?.mode!=='EVENT')return;
 const ev=item('events',area.eventId);
 if(!ev||!['once','until_complete'].includes(ev.repeatMode)||!ev.steps?.some(st=>st.type==='SCENARIO_CLEAR'))return;
 if(!(Number(state.scenarios?.[run.scenarioId]?.difficulties?.[run.difficulty]?.clears)>0)||!state.flags?.['event-viewed:'+ev.id])return;
 state.flags['event:'+ev.id]=true;
 if(ev.repeatMode==='until_complete')state.flags['event-complete:'+ev.id]=true;
}
function resolvedAreaEvent(eventId){
 const seen=new Set();let id=eventId;
 while(id&&!seen.has(id)){
  seen.add(id);
  if(eventAvailable(id))return {kind:'event',id};
  const ev=item('events',id);
  if(!ev||!['once','until_complete'].includes(ev.repeatMode)||!(ev.repeatMode==='until_complete'?state.flags?.['event-complete:'+id]:state.flags?.['event:'+id]))return {kind:'skip'};
  const mode=ev.afterOnceMode||'random';
  if(mode==='skip')return {kind:'skip'};
  if(mode==='event'){id=ev.afterOnceEventId;continue}
  return {kind:'random'};
 }
 return {kind:'skip'};
}
// Difficulty-specific shared event draw, independent of each area's random exploration table.
// 3% of eligible common-event draws, independent of pool weights and treasure bonuses.
const GAMBIC_ENCOUNTER={eventId:'V900',difficulty:'HARD',chance:0.03,worlds:new Set(['C001','C002','C003','C004','C005','C006'])};
function drawCommonEvent(scenario,difficulty){
 const run=state?.adventure,spec=GAMBIC_ENCOUNTER;
 if(run&&scenario&&run.scenarioId===scenario.id&&difficulty===spec.difficulty&&spec.worlds.has(scenario.id)&&!run.gambicEncountered&&eventAvailable(spec.eventId)&&Math.random()<spec.chance){
  run.gambicEncountered=true;
  return {kind:'event',id:spec.eventId};
 }
 const pool=scenario?.commonEventPools?.[difficulty]||{};
 const manual=(pool.candidates||[]).filter(x=>Number(x.weight)>0&&(x.enemyId?item('enemies',x.enemyId):eventAvailable(x.eventId)));
 // Treasure events configured in the scenario's Reward/Chest tab also participate in common draws.
 // A manually listed event is not entered twice; its chest configuration takes precedence.
 const chestEntries=(scenario?.chestEvents||[]).filter(x=>Number(x.weight)>0&&(!Array.isArray(x.difficulties)||x.difficulties.includes(difficulty))&&eventAvailable(x.eventId));
 const chestIds=new Set(chestEntries.map(x=>x.eventId));
 const candidates=[...manual.filter(x=>!chestIds.has(x.eventId)),...chestEntries];
 const bonus=Math.max(0,1+explorationBonus('chestRateBonus')/100);
 const weighted=x=>Number(x.weight)*(chestIds.has(x.eventId)?bonus:1);
 const empty=Math.max(0,Number(pool.emptyWeight)||0);
 const total=empty+candidates.reduce((n,x)=>n+weighted(x),0);
 if(total<=0)return null;
 const chestWeight=candidates.filter(x=>chestIds.has(x.eventId)).reduce((n,x)=>n+weighted(x),0);
 const base=chestWeight/total, chance=chestWeight?Math.min(1,Math.max(0,base+titleBonus('chest')/100)):0;
 let roll=Math.random()*total;
 if(titleBonus('chest')&&base>0&&base<1){const u=roll/total;const chest=u<chance;const group=candidates.filter(x=>chestIds.has(x.eventId)===chest);let r=(chest?u/chance:(u-chance)/(1-chance))*(chest?chestWeight:total-chestWeight);if(!chest){r-=empty;if(r<0)return null;}for(const x of group){r-=weighted(x);if(r<0)return x.enemyId?{kind:'enemy',id:x.enemyId}:{kind:'event',id:x.eventId};}return null;}
 if(roll<empty)return null;
 roll-=empty;
 for(const row of candidates){roll-=weighted(row);if(roll<0)return row.enemyId?{kind:'enemy',id:row.enemyId}:{kind:'event',id:row.eventId}}
 return null;
}
function runCommonEventArea(scenario,difficulty){
 const selected=drawCommonEvent(scenario,difficulty);
 if(selected?.kind==='enemy'){const enemy=item('enemies',selected.id);if(enemy){auto();startBattle(enemy,true);return}}
 if(selected?.kind==='event'&&runEvent(selected.id,{returnTo:'adventure',areaEvent:true}))return;
 const run=state.adventure;if(!run)return;
 run.areaResolved=true;auto();renderAdventure();
 $('run-notice').textContent='何事もなく先に進んだ！';
}
function drawConsumedAreaEvent(scenario,area){
 runCommonEventArea(scenario,state.adventure?.difficulty);
}
function skipUnavailableAreaEvent(){
 const run=state.adventure;if(!run)return;
 run.areaResolved=true;auto();renderAdventure();
 notice('発生可能なイベントがないため、このエリアを通過しました。');
}
$('run-next').onclick=()=>{const run=state?.adventure;if(!run||battleLocked||state.eventProgress?.id===GAMBIC_ENCOUNTER.eventId)return;if(run.areaResolved){if(run.area+1>=run.areaCount){finishAdventure(true);return}run.area++;run.areaResolved=false}if(state.eventProgress){advanceEvent();return}const c=item('scenarios',run.scenarioId);const area=scenarioAreas(c,run.difficulty)[run.area];const enemy=item('enemies',area?.enemyId);if(area?.mode==='CHANCE_BATTLE'||area?.mode==='FIXED'){const picked=pickAreaBattle(area);if(picked){auto();startBattle(picked,true);return}run.areaResolved=true;auto();renderAdventure();$('run-notice').textContent='何事もなく先に進んだ！';return}if(area?.mode==='COMMON_EVENT'){auto();runCommonEventArea(c,run.difficulty);return}if(area?.mode==='RANDOM'){const chest=randomChestEvent(c,area);if(chest){auto();if(chest.kind==='enemy'){const picked=item('enemies',chest.id);if(picked)startBattle(picked,true);else skipUnavailableAreaEvent()}else if(!runEvent(chest.id,{returnTo:'adventure',areaEvent:true}))skipUnavailableAreaEvent();return}if(area.enemyId){auto();startBattle(enemy,true);return}if(area.eventId&&eventAvailable(area.eventId)){auto();runEvent(area.eventId,{returnTo:'adventure',areaEvent:true});return}run.areaResolved=true;auto();renderAdventure();return}auto();if(area?.mode==='EVENT'||area?.eventId){restoreFinalEventCompletion(run,area);const next=resolvedAreaEvent(area.eventId);if(next.kind==='event'){if(!runEvent(next.id,{returnTo:'adventure',areaEvent:true}))skipUnavailableAreaEvent()}else if(next.kind==='random')drawConsumedAreaEvent(c,area);else skipUnavailableAreaEvent();return}if(enemy){startBattle(enemy,true)}else{run.areaResolved=true;auto();renderAdventure();$('run-notice').textContent='このエリアには戦闘がありません。'}};
$('run-return').onclick=()=>modal(`帰還しますか？\n冒険中のコインは全額（${Math.max(0,state.adventure?.coins||0)}枚）持ち帰れます。`,()=>{const run=state.adventure;if(!run)return;state.player.coins+=Math.max(0,run.coins);achievementAdd("coins",Math.max(0,run.coins));state.adventure=null;state.player.hp=effective('maxHp');auto();go('home');randomVoice('return')});
/* Stage 6: isolated battle test. No rewards or adventure progress are changed. */
function renderEnemyPicker(){const root=$('enemy-picker');if(!root)return;root.replaceChildren();if(!catalog.enemies.length){root.textContent='敵が未登録です。Editorの「敵」で登録してください。';return}for(const e of catalog.enemies){const b=document.createElement('button');b.className='btn';b.textContent=e.name||e.id;b.onclick=()=>startBattle(e,false);root.append(b)}}
function enemyNumber(e,keys,fallback){for(const k of keys){if(e[k]!==undefined&&Number.isFinite(Number(e[k])))return Math.max(0,Number(e[k]))}return fallback}

// Tower of Bonds visual feedback, adapted to ChainQuest's fixed 1920x1080 stage.
// Battle objects remain unmodified. All transient DOM and timers are isolated.
const cqFxState=new WeakMap();let cqFxGeneration=0;
function cqFxData(){if(!battle)return null;let f=cqFxState.get(battle);if(!f){f={next:{self:0,enemy:0},critical:{self:false,enemy:false}};cqFxState.set(battle,f)}return f}
function cqFxCritical(attacker){try{const f=cqFxData();if(f)f.critical[attacker==='enemy'?'self':'enemy']=true;}catch{}}
function cqFxClear(){try{cqFxGeneration++;$('cq-battle-fx')?.remove();}catch{}}
function cqFxEmit(side,kind,label,critical=false,guard=false){
 try{
  const b=battle,stage=$('battle'),f=cqFxData();if(!b||!stage||!f)return;
  if(!stage.classList.contains('active'))return;
  const generation=cqFxGeneration,now=performance.now(),at=kind==='cast'?now:Math.min(now+480,Math.max(now,f.next[side]||0));
  const spread=kind!=='cast'&&at>now+10?((Math.round((at-now)/125)%2)?-1:1):0;
  if(kind!=='cast')f.next[side]=at+125;
  function paint(){
   if(generation!==cqFxGeneration||battle!==b||!stage.classList.contains('active'))return;
   try{
    let layer=$('cq-battle-fx');if(!layer){layer=document.createElement('div');layer.id='cq-battle-fx';layer.setAttribute('aria-hidden','true');stage.append(layer)}
    const base=stage.getBoundingClientRect(),w=stage.clientWidth||1920,h=stage.clientHeight||1080;
    if(!base.width||!base.height)return;
    const art=$('battle-enemy-art'),target=side==='enemy'?(art?.querySelector('img')||art):$('battle-player-hp');
    const r=target?.getBoundingClientRect();
    let x=r?(r.left-base.left+r.width*.5)*w/base.width:w*.5,
        y=r?(r.top-base.top+r.height*(side==='enemy'?.46:0))*h/base.height:h*.5;
    if(side==='self')y-=55;
    x+=spread*58;y+=Math.abs(spread)*20;
    x=Math.max(155,Math.min(w-155,x));y=Math.max(130,Math.min(h-260,y));
    const make=(cls,txt,px=x,py=y)=>{const node=document.createElement('div');node.className=cls;node.style.left=px+'px';node.style.top=py+'px';if(txt!==undefined)node.textContent=String(txt);layer.append(node);setTimeout(()=>node.remove(),720);return node;};
    if(kind==='cast'){make('cqfx-skill-name',label,w*.5,100);return}
    let tone=kind,mark='';
    if(kind==='damage'){tone=critical?'critical':(side==='enemy'?'hit':'hurt');mark=critical?'critical':(side==='enemy'?'slash':'enemy-strike')}
    else if(kind==='dot'){tone=side==='enemy'?'hit':'hurt';mark='pulse'}
    else if(kind==='heal'||kind==='buff'){mark='heal'}
    else if(kind==='guard'||kind==='resist'||kind==='cleanse'){mark='guard'}
    else if(kind==='status'||kind==='debuff'){mark='pulse'}
    else if(kind==='charge'){mark='charge'}
    if(side==='self'&&kind==='damage')make('cqfx-hurt-edge',undefined,0,0);
    if(mark)make('cqfx-mark cqfx-'+mark);
    const pop=make('cqfx-word cqfx-'+tone,label,x,y-18);
    if(critical||guard){const sub=document.createElement('span');sub.className='cqfx-extra';sub.textContent=critical?'CRITICAL':'GUARD';pop.prepend(sub)}
   }catch{}
  }
  if(at>now+1)setTimeout(paint,at-now);else paint();
 }catch{}
}
function cqFxHit(side,n,guard=false,dot=false){try{const f=cqFxData(),critical=!!f?.critical[side];if(f)f.critical[side]=false;cqFxEmit(side,n>0?(dot?'dot':'damage'):'guard',String(n),critical&&n>0,guard&&n>0)}catch{}}
function cqFxHeal(side,n){if(n>0)cqFxEmit(side,'heal','+'+n)}

let enemyFlashTimer;
function flashEnemy(){const art=$('battle-enemy-art');if(!art)return;clearTimeout(enemyFlashTimer);art.classList.toggle('enemy-hit-alternate');art.classList.add('enemy-hit-flash');enemyFlashTimer=setTimeout(()=>art.classList.remove('enemy-hit-flash'),440)}
function guestMessage(template,guest,skill,effects=""){return String(template||'').replaceAll('{guest}',guest||'ゲスト').replaceAll('{skill}',skill||'スキル').replaceAll('{effects}',effects)}
// Display battle messages sequentially without delaying damage calculation or rescue logic.
const LOG_WAIT=620, LOG_FINAL_WAIT=1100;
function battleLogIdle(b){return new Promise(resolve=>{const poll=()=>{if(b!==battle||(!b.logBusy&&!b.logQueue.length))resolve();else setTimeout(poll,80)};poll()})}
// Keep the original one-line layout. Mouse wheel navigates the latest six messages.
function renderBattleLog(b,msg){
 const root=$('battle-log');if(!root||b!==battle)return;
 b.visibleLogs??=[];b.visibleLogs.push(msg);
 if(b.visibleLogs.length>6)b.visibleLogs.shift();
 // Preserve the user's position while reading earlier messages.
 if(b.logHistoryOffset>0)b.logHistoryOffset=Math.min(b.logHistoryOffset+1,b.visibleLogs.length-1);
 showBattleLogLine(b);
}
function showBattleLogLine(b){
 const root=$('battle-log');if(!root||b!==battle)return;
 const history=b.visibleLogs||[];
 const offset=Math.min(b.logHistoryOffset||0,Math.max(0,history.length-1));
 root.textContent=history[history.length-1-offset]||'';
 root.title=offset?`過去のログ (${offset}件前) — ホイール下で最新に戻る`:'ホイール上で過去5件のログを表示';
}
async function drainBattleLog(b){
 if(b.logBusy)return;b.logBusy=true;drawBattle();
 while(b===battle&&b.logQueue.length){
  const msg=b.logQueue.shift();renderBattleLog(b,msg);
  await sleep(b.ended?LOG_FINAL_WAIT:LOG_WAIT);
 }
 b.logBusy=false;
 if(b===battle){drawBattle();if(b.ended)showBattleContinue(b)}
}
function logBattle(msg){
 if(!battle)return;
 // Multiple effect messages must not disappear in the same frame.
 const lines=String(msg).split(/\n/).filter(Boolean);
 for(const line of lines){battle.log.push(line);battle.logQueue.push(line)}
 battle.log=battle.log.slice(-30);drainBattleLog(battle);
}
$('battle-log').addEventListener('wheel',event=>{
 if(!battle?.visibleLogs?.length)return;
 event.preventDefault();
 const max=Math.min(5,battle.visibleLogs.length-1);
 battle.logHistoryOffset=Math.max(0,Math.min(max,(battle.logHistoryOffset||0)+(event.deltaY<0?1:-1)));
 showBattleLogLine(battle);
},{passive:false});
function showBattleContinue(b){
 if(b!==battle||!b.ended||b.logBusy||b.logQueue.length)return;
 const btn=$('battle-return');btn.hidden=true;btn.disabled=false;if(b.autoContinueQueued)return;b.autoContinueQueued=true;setTimeout(()=>{if(b!==battle||!b.ended)return;if(battleLocked||b.logBusy||b.logQueue.length){b.autoContinueQueued=false;showBattleContinue(b);return}btn.click()},350);
}
function battleDamage(atk,def){return def>=atk*3?0:Math.max(1,Math.floor(atk-def))}
const FINAL_LEGACY_BOSSES=['E122','E116','E117','E118','E119','E120','E121','E123'];
// The forest variants occupy one book chapter. Keep pre-update E116 records valid.
const FINAL_FOREST_EMPRESS='E116',FINAL_FOREST_QUEEN='E126';
const finalBookSlot=id=>id===FINAL_FOREST_QUEEN?FINAL_FOREST_EMPRESS:id;
function finalBookCleared(kind,id){
 const slot=finalBookSlot(id),has=enemyId=>!!state.flags?.[`C007:${kind}:${enemyId}`];
 return has(slot)||(slot===FINAL_FOREST_EMPRESS&&has(FINAL_FOREST_QUEEN));
}
function finalForestEncounter(e,run){
 if(run?.scenarioId!=='C007'||e.id!==FINAL_FOREST_EMPRESS||counterValue('counter_2','save')===100)return e;
 return item('enemies',FINAL_FOREST_QUEEN)||e;
}
function finalBossDefeated(id){return finalBookCleared('defeated',id);}
function startBattle(e,inAdventure=false,confirmed=false){if(!state)return;
 if(inAdventure)e=finalForestEncounter(e,state.adventure);
 if(inAdventure&&state.adventure?.scenarioId==='C007'&&FINAL_LEGACY_BOSSES.includes(finalBookSlot(e.id))&&finalBossDefeated(e.id)&&!confirmed){
  const run=state.adventure, progress=state.eventProgress;
  if($('modal').classList.contains('open'))return;
  const yes=$('confirm'),no=$('cancel'),oldYes=yes.textContent,oldNo=no.textContent;
  const close=()=>{$('modal').classList.remove('open');yes.textContent=oldYes;no.textContent=oldNo;};
  $('modal-text').textContent='この物語は、すでに読み終えている。';yes.textContent='本を開く';no.textContent='開かない';$('modal').classList.add('open');
  yes.onclick=()=>{close();if(state.adventure===run&&state.eventProgress===progress)startBattle(e,true,true);};
  no.onclick=()=>{close();if(state.adventure!==run||state.eventProgress!==progress)return;if(progress&&state.eventBattlePending){const step=item('events',progress.id)?.steps?.[progress.index];state.eventBattlePending=false;progress.index=Number.isInteger(step?.onWin)?step.onWin:progress.index+1;advanceEvent();}else{run.areaResolved=true;renderAdventure();$('run-notice').textContent='本を開かず、先へ進んだ。';}};
  return;
 }
if(inAdventure||TEST_MODE)achievementAdd("battles");if(state.eventBattlePending&&state.eventProgress)state.eventBattlePendingPortrait=true;const difficulty=inAdventure?(state.adventure?.difficulty||'EASY'):'NORMAL';const scenario=inAdventure?item('scenarios',state.adventure?.scenarioId):null;const scale=scenario?scenarioStats(scenario,difficulty):DIFF_STATS.NORMAL;const scaled=scaledEnemyStats(e,scale);const hp=scaled.hp;typeof cqFxClear==='function'&&cqFxClear();battleLocked=false;for(const id of ['battle-player-hp','battle-enemy-hp'])$(id).replaceChildren();$('battle-log').replaceChildren();$('battle-return').hidden=true;battle={visibleLogs:[],logHistoryOffset:0,logQueue:[],logBusy:false,inAdventure,uses:inAdventure?state.adventure.uses:{},buffs:[],statuses:[],regens:[],selection:null,enemy:e,enemyHP:hp,enemyMaxHP:hp,enemyATK:scaled.atk,enemyDEF:scaled.def,enemySPD:scaled.spd,playerHP:effective('maxHp'),playerMaxHP:effective('maxHp'),guard:false,enemyGuard:false,enemyTurn:0,round:0,stolenCoins:{wallet:0,run:0},stealSucceeded:false,ended:false,log:[]};if(inAdventure&&state.adventure){const pending=safeCount(state.adventure.pendingTrapDamage);battle.playerHP=Math.max(1,battle.playerMaxHP-pending);state.adventure.pendingTrapDamage=0;auto()}musicSync();$('battle-enemy-art').style.setProperty('--cq-enemy-offset-y',`${Math.max(-300,Math.min(300,Number(e.imageOffsetY)||0))}px`);$('battle-enemy-art').style.setProperty('--cq-enemy-scale',`${Math.max(25,Math.min(250,Number(e.imageScale)||100))/100}`);$('battle-enemy-art').classList.remove('enemy-defeated','enemy-hit-flash');$('battle-enemy-art').innerHTML=imgHTML('enemies',e);$('battle-enemy-art').style.removeProperty('--enemy-status-mask');const enemyImage=$('battle-enemy-art').querySelector('img');if(enemyImage){const maskPath=enemyImage.getAttribute('src');if(maskPath)$('battle-enemy-art').style.setProperty('--enemy-status-mask',`url("${maskPath.replaceAll('\"','%22')}")`)}logBattle(`${e.name||e.id} が現れた！`);for(const row of [...equippedSkillChoices(),...weaponSkillChoices()].filter(x=>x.skillType==='passive')){const msgs=[...processEffects(row,'passive',row.name),...processEffects(row,'battle_start',row.name)];if(msgs.length)msgs.forEach(msg=>logBattle(`${row.name}：${msg}`))}for(const [kind,ids] of [['equipment',equippedEquipmentIds()],['items',equippedItemIds()]])for(const id of ids){const row=item(kind,id);if(row){const msgs=processEffects(row,'battle_start',row.name,kind==='equipment');if(msgs.length)msgs.forEach(logBattle)}}for(const id of equippedGuestIds()){const guest=item('guests',id);if(!guest)continue;const start=[...processGuestAutoEffects(guest,'battle_start',guest.name)];if(Number(state.guestAffection?.[id]||0)>=10)start.push(...processGuestAutoEffects(guest.affectionBonus,'battle_start',guest.name+'の絆',guest.id));if(start.length)start.forEach(logBattle)}if(!endCheck()){drawBattle();go('battle')}}

function battleEffectRows(side){
 const rows=[];
 if(side==='enemy'&&battle.ghostHouseActive)rows.push({name:'ゴーストハウス',value:'行動不能',time:'1T',neutral:true});
 const labels={guest_auto_rate_up:'ゲスト自動発動率',double_normal:'通常攻撃追加',normal_drain:'通常攻撃HP吸収',reflect_damage:'ダメージ反射',heal_bonus:'被回復量'};
 const percent=['damage_multiplier','damage_reduction','armor_pierce_percent','normal_drain','reflect_damage','heal_bonus'];
 const points=['accuracy','crit','guest_auto_rate_up'];
 function add(stat,amount,time,source=''){
  const n=Number(amount)||0;
  rows.push({name:labels[stat]||buffLabel(stat),value:stat==='double_normal'?'追加攻撃あり':`${n>0?'+':''}${n}${percent.includes(stat)?'%':points.includes(stat)?'pt':''}`,time,source,bad:n<0});
 }
 for(const b of battle.buffs.filter(x=>x.target===side)){
  if(b.stat==='action_immunity')rows.push({name:'無効化バリア',value:({attack:'通常攻撃',skill:'スキル',both:'通常攻撃・スキル'})[b.immunityKind]||'攻撃',time:`${b.duration}T${b.charges!=null?' / 残り'+b.charges+'回':''}`});
  else add(b.stat,b.amount,`${b.duration}T`,b.strongestOnly&&strongestTimedBuff(side,b.stat)!==b?'重複中・効果なし':b.randomStatDown?'トリックオアトリート（重複なし）':'');
 }
 for(const x of battle.statuses.filter(x=>x.target===side)){
  const value= x.type==='poison'||x.type==='burn'?`HP ${x.amountMode==='percent'?x.rawAmount+'%':x.amount} ダメージ${x.type==='burn'?' / 与ダメージ−20%':''}`:x.type==='paralysis'?`行動不能 ${x.skipChance??50}%`:x.type==='blind'?'命中率−30pt':x.type==='curse'?'回復量半減':x.type==='silence'?'スキル使用不可':x.type==='sleep'?'行動不能':x.type==='confusion'?`混乱 ${x.amount}%`:'状態異常';
  rows.push({name:STATUS_NAMES[x.type]||'状態異常',value,time:`${x.duration}T`,bad:side==='self',neutral:side==='enemy'});
 }
 for(const r of battle.regens.filter(x=>x.target===side))rows.push({name:'継続回復',value:`HP ${r.amount}${r.amountMode==='percent'?'%':''}`,time:`残り${r.remaining}回`});
 if(side==='self'){
  for(const stat of ['atk','def','spd','accuracy','crit','damage_multiplier','damage_reduction','armor_pierce','armor_pierce_percent','guest_auto_rate_up','normal_drain','double_normal','reflect_damage','heal_bonus']){const n=gearPassiveBonus(stat);if(n)add(stat,n,'常時','装備効果（合計）');}
  for(const e of conditionalPassiveEntries())add(e.stat,e.amount,'条件成立中',e.name);
 }
 return rows;
}
let battleEffectSide=null;
function showBattleEffects(side){if(!battle||battle.ended||screen!=='battle'||battleLocked||battle.logBusy||battle.logQueue.length)return;battleEffectSide=side;refreshBattleEffects();$('battle-effects-modal').classList.add('open');}
function refreshBattleEffects(){if(!battle||!battleEffectSide)return;const side=battleEffectSide,root=$('battle-effects-list');$('battle-effects-title').textContent=(side==='self'?'前田ノカ':battle.enemy.name||'敵')+' の効果';root.replaceChildren();const rows=battleEffectRows(side);if(!rows.length)root.textContent='現在、表示対象の効果はありません。';for(const r of rows){const line=document.createElement('div');line.className='battle-effect-row'+(r.neutral?'':r.bad?' negative':' positive');for(const t of [r.name+(r.source?'（'+r.source+'）':''),r.value,r.time]){const span=document.createElement('span');span.textContent=t;line.append(span)}root.append(line)}}
function attachBattleEffectButton(id,side){const caption=$(id).querySelector('.hp-caption');let b=caption.querySelector('.battle-effect-button');if(!b){b=document.createElement('button');b.type='button';b.className='battle-effect-button';b.setAttribute('aria-label','強化・弱体効果の詳細');b.onclick=()=>showBattleEffects(side);caption.append(b)}const text='効果 '+battleEffectRows(side).length+'件';if(b.textContent!==text)b.textContent=text;b.disabled=!!battle.ended;}

function renderHP(id,label,current,max){const pct=Math.max(0,Math.min(100,Math.round(current/Math.max(1,max)*100)));const root=$(id);if(!root.querySelector('.hp-fill'))root.innerHTML=`<div class="hp-caption">${id==='battle-player-hp'?'<strong>前田ノカ</strong>':''}<span></span></div><div class="hp-track"><div class="hp-fill"></div></div>`;const text=root.querySelector('.hp-caption > span'),value=`${current} / ${max}`,fill=root.querySelector('.hp-fill');if(text.textContent!==value)text.textContent=value;if(fill.style.width!==pct+'%')fill.style.width=pct+'%';}
function drawBattle(){if(!battle)return;syncConditionalPassiveLogs();const enemyArt=$('battle-enemy-art');enemyArt.classList.toggle('enemy-defeated',battle.enemyHP<=0&&battle.koHideReady===true);enemyArt.classList.toggle('enemy-poisoned',battle.statuses.some(x=>x.target==='enemy'&&x.type==='poison'));for(const kind of ['burn','blind','silence','curse','sleep','confusion'])enemyArt.classList.toggle('enemy-'+kind,statusOn('enemy',kind));enemyArt.classList.toggle('enemy-paralyzed',battle.statuses.some(x=>x.target==='enemy'&&x.type==='paralysis'));$('battle-enemy-name').textContent=battle.enemy.name||battle.enemy.id;renderHP('battle-enemy-hp','敵 HP',battle.enemyHP,battle.enemyMaxHP);renderHP('battle-player-hp','前田ノカ HP',battle.playerHP,battle.playerMaxHP);attachBattleEffectButton('battle-player-hp','self');attachBattleEffectButton('battle-enemy-hp','enemy');if($('battle-effects-modal').classList.contains('open'))refreshBattleEffects();$('battle-return').hidden=true;const locked=battleLocked||battle.ended||battle.logBusy||battle.logQueue.length;for(const id of ['battle-attack','battle-defend','battle-item','battle-skill'])$(id).disabled=locked}
function playSE(path,volume=100){if(typeof path!=='string'||!/^assets\/(?:audio\/)?se\/[\w.-]+\.mp3$/i.test(path))return;try{battleAudio.pause();battleAudio.currentTime=0;battleAudio.src=path;cqSetSE(battleAudio,Number(volume??100)/100);battleAudio.play().catch(e=>console.warn('SE再生失敗',path,e));}catch(e){console.warn('SE再生失敗',path,e)}}
function actionSE(kind,row,action){if(kind==='attack'){for(const id of equippedEquipmentIds()){const weapon=item('equipment',id);const se=weapon?.attackSe||weapon?.se;if(se)return se;}return '';}if(kind==='enemy')return action?.se||row?.attackSe||row?.se||'';return row?.useSe||row?.se||''}
function scaledEffectAmount(e,side,stat){
 const raw=Number(e?.amount)||0;
 if(e?.amountMode!=='percent'||!['heal','damage','stat_up','stat_down','poison','burn'].includes(e?.type))return raw;
 const base=stat?Math.max(0,side==='enemy'?Number(battle?.['enemy'+stat.toUpperCase()])||0:Number(effective(stat))||0):Math.max(0,side==='enemy'?Number(battle?.enemyMaxHP)||0:Number(battle?.playerMaxHP)||0);
 const value=Math.floor(base*Math.abs(raw)/100);
 return Math.sign(raw)*(raw!==0?Math.max(1,value):0);
}
function numberEffect(e,defaultValue=0){const n=Number(e?.amount);return Number.isFinite(n)?n:defaultValue}
const STATUS_NAMES={poison:'毒',paralysis:'麻痺',burn:'火傷',blind:'暗闇',silence:'沈黙',curse:'呪い',sleep:'眠り',confusion:'混乱'};
function statusOn(side,type){return !!battle?.statuses?.some(x=>x.target===side&&x.type===type)}
function statusResist(side,type){const rows=side==='enemy'?[battle.enemy]:[...equippedEquipmentIds().map(id=>item('equipment',id)),...equippedItemIds().map(id=>item('items',id)),...equippedGuestStats()];return Math.max(0,Math.min(100,rows.reduce((sum,row)=>sum+Number(row?.statusResistances?.[type]||0),0)+(side==='self'?titleBonus('resist'):0)))}
function statusMiss(side,type,resisted=false){
 const subject=side==='enemy'?(battle.enemy?.name||'敵'):'ノカ';if(resisted)typeof cqFxEmit==='function'&&cqFxEmit(side,'resist','RESIST');
 return resisted?subject+'は'+STATUS_NAMES[type]+'に抵抗した！':subject+'に'+STATUS_NAMES[type]+'はかからなかった。';
}
function statusApply(side,type,e,report=logBattle){const failed=null;if(!(Number(e.amount)>0)){report(statusMiss(side,type));return failed}if(Math.random()*100>=Math.max(0,Math.min(100,Number(e.inflictChance??100)))){report(statusMiss(side,type));return failed}if(Math.random()*100<statusResist(side,type)){report(statusMiss(side,type,true));return null}const duration=Math.max(1,Math.floor(Number(e.duration)||3));const old=battle.statuses.find(x=>x.target===side&&x.type===type);if(old){old.duration=Math.max(old.duration,duration);old.fresh=true;if(type==='confusion')old.amount=Math.max(1,Math.min(100,Number(e.amount)||50));if(type==='paralysis')old.skipChance=Math.max(0,Math.min(100,Number(e.skipChance??50)));if(type==='poison'||type==='burn'){old.amount=Math.max(1,Math.floor(scaledEffectAmount(e,side)));old.amountMode=e.amountMode||'fixed';old.rawAmount=Number(e.amount)||1}}else battle.statuses.push({fresh:true,target:side,type,amount:type==='poison'||type==='burn'?Math.max(1,Math.floor(scaledEffectAmount(e,side))):Math.max(1,Number(e.amount)||1),amountMode:e.amountMode||'fixed',rawAmount:Number(e.amount)||1,skipChance:Number(e.skipChance??50),duration});typeof cqFxEmit==='function'&&cqFxEmit(side,'status',STATUS_NAMES[type]);return `${side==='enemy'?'敵は':''}${STATUS_NAMES[type]}状態になった！`}
function wakeOnDamage(side,amount){if(!(Number(amount)>0)||!battle?.statuses)return '';const before=battle.statuses.length;battle.statuses=battle.statuses.filter(x=>!(x.target===side&&x.type==='sleep'));return before!==battle.statuses.length?`${side==='enemy'?(battle.enemy?.name||'敵')+'は':''}目を覚ました！`:''}
function cleanseStatus(side,e){const kinds=e.cleanseType==='all'?Object.keys(STATUS_NAMES):[e.cleanseType||'poison'];const removed=battle.statuses.filter(x=>x.target===side&&kinds.includes(x.type));battle.statuses=battle.statuses.filter(x=>!removed.includes(x));if(removed.length)typeof cqFxEmit==='function'&&cqFxEmit(side,'cleanse','解除');return removed.length?`${side==='enemy'?'敵の':''}${removed.map(x=>STATUS_NAMES[x.type]).join('・')}が治った！`:'解除する状態異常がない。'}
function statusDamageMultiplier(side){return statusOn(side,'burn')?.8:1}
function statusHitPenalty(side){return statusOn(side,'blind')?-30:0}
function statusHealAmount(side,amount){const boosted=side==='self'?Math.floor(amount*Math.max(0,1+(gearPassiveBonus('heal_bonus')+titleBonus('heal'))/100)):amount;return statusOn(side,'curse')?Math.floor(boosted/2):boosted}
function hasExtraTurnEffect(row){return [...(row?.effects||[]),...(row?.randomEffectGroups||[]).flatMap(g=>(g.options||[]).map(o=>o.effect))].some(e=>e?.type==='extra_turn'&&(e.trigger||'on_use')==='on_use')}
function isGhostHouse(row){return !!row?.guestManual&&(row.effects||[]).some(e=>e.type==='enemy_action_seal'&&(e.trigger||'on_use')==='on_use')}
function canUseGhostHouse(row){return isGhostHouse(row)&&!battle.pendingOrder&&!battle.ghostHouseActive&&!statusOn('self','silence')&&!statusOn('self','sleep')&&remainingUses(row,'guest_skill')>0}
function blockedRoundSkill(row){
 return isGhostHouse(row)?!canUseGhostHouse(row):!!battle.ghostHouseActive&&hasExtraTurnEffect(row);
}
// This is a pre-command, not a player action: defer initiative, triggers, and the turn counter until the normal command.
async function useGhostHouse(row){
 if(!battle||battle.ended||battleLocked||!canUseGhostHouse(row))return;
 battleLocked=true;
 try{
  consumeUse(row,'guest_skill');
  battle.ghostHouseActive=true;
  battle.selection=null;
  commonSE('skill');randomVoice('skill');playGuestSkillVoice(row.guestId,'manual');playSE(actionSE('guest_skill',row),row.seVolume??100);
  typeof cqFxEmit==='function'&&cqFxEmit('self','cast',row.name||row.id);typeof cqFxEmit==='function'&&cqFxEmit('enemy','status','行動封じ');const message='このターン、敵の行動を封じた！';
  logBattle(guestMessage(row.successMessage||'{guest}の{skill}！ {effects}',row.guestName,row.name,message));
  logBattle('コマンドを選択してください。');
  if(battle.inAdventure&&state.adventure){state.adventure.uses=battle.uses;auto();}
 }finally{battleLocked=false;drawBattle();}
}
function onlyExtraTurn(row){const effects=[...(row?.effects||[]).filter(e=>(e.trigger||'on_use')==='on_use'),...(row?.randomEffectGroups||[]).flatMap(g=>(g.options||[]).map(o=>o.effect)).filter(Boolean)];return effects.length>0&&effects.every(e=>e.type==='extra_turn')}
function grantExtraTurns(target,amount){if(!battle||battle.ended)return null;const who=target==='enemy'?'e':'p';if(who==='p'&&battle.ghostHouseActive)return 'ゴーストハウス中は追加行動スキルを発動できない！';if(battle.extraTurnGranted?.[who])return 'このターンは追加行動を再発動できない！';const n=Math.min(3,Math.max(1,Math.floor(Number(amount)||1)));battle.extraTurnGranted??={p:false,e:false};battle.extraTurnGranted[who]=true;const order=battle.pendingOrder||[];if(who==='p')battle.pendingOrder=order.filter(x=>x!=='p');else battle.pendingOrder=order.filter(x=>x!=='e');battle.pendingOrder.unshift(...Array(n).fill(who));return `${who==='p'?'前田ノカ':'敵'}は直後に${n}回追加行動できる！`}
// Keep individual durations for positive, timed, player-side buffs.
const EXCLUSIVE_TIMED_BUFF_STATS=new Set(['atk','def','spd','accuracy','crit','damage_multiplier','damage_reduction','armor_pierce','armor_pierce_percent','guest_auto_rate_up','double_normal','normal_drain','reflect_damage']);
function strongestTimedBuff(side,stat){
 let best=null;
 for(const b of battle.buffs){
  if(!b.strongestOnly||b.target!==side||b.stat!==stat)continue;
  if(!best||b.amount>best.amount||b.amount===best.amount&&b.duration+Number(!!b.fresh)>best.duration+Number(!!best.fresh))best=b;
 }
 return best;
}
function timedBattleBonus(side,stat){
 let other=0,strongest=0,otherDown=0,randomDown=0;
 for(const b of battle.buffs){
  if(b.target!==side||b.stat!==stat)continue;
  if(b.randomStatDown)randomDown=Math.max(randomDown,-b.amount);
  else if(b.strongestOnly)strongest=Math.max(strongest,b.amount);
  else {other+=b.amount;if(b.amount<0)otherDown-=b.amount;}
 }
 return other+strongest-Math.max(0,randomDown-otherDown);
}
function addTimedBuff(entry,message){
 if(entry.target==='self'&&entry.amount>0&&EXCLUSIVE_TIMED_BUFF_STATS.has(entry.stat))entry.strongestOnly=true;
 battle.buffs.push(entry);
 if(entry.strongestOnly&&strongestTimedBuff(entry.target,entry.stat)!==entry)
  return `${buffLabel(entry.stat)}の強化は、同等以上の効果が優先されている！`;
 return message?message():buffStartMessage(entry.target,entry.stat,entry.amount);
}
function buffOwner(side){return side==='enemy'?'敵':''}
function buffSubject(side){return side==='enemy'?'敵の':''}
function buffLabel(stat){return ({atk:'攻撃力',def:'防御力',spd:'素早さ',accuracy:'命中率',damage_multiplier:'与えるダメージ',damage_reduction:'受けるダメージ',crit:'会心率',armor_pierce:'防御貫通',armor_pierce_percent:'防御貫通（％）',action_immunity:'攻撃無効化',guest_auto_rate_up:'ゲスト自動スキル発動率',double_normal:'通常攻撃追加',normal_drain:'通常攻撃HP吸収',reflect_damage:'ダメージ反射',heal_bonus:'受けるHP回復量'})[stat]||'効果'}
// 同一処理内の複数能力変化はSEを種類ごとにまとめる。
const pendingBuffSE=new Set();
function queueBuffSE(amount){if(!amount)return;const key=amount<0?'debuff':'buff';if(pendingBuffSE.has(key))return;pendingBuffSE.add(key);queueMicrotask(()=>{pendingBuffSE.delete(key);commonSE(key)})}
function buffStartMessage(side,stat,amount){
 if(['atk','def','spd','accuracy','crit','damage_multiplier','damage_reduction','armor_pierce'].includes(stat))queueBuffSE(Number(amount)||0);
 const owner=buffOwner(side),subject=buffSubject(side),n=Number(amount)||0;
 if(stat==='action_immunity')typeof cqFxEmit==='function'&&cqFxEmit(side,'guard','BARRIER');else if(n)typeof cqFxEmit==='function'&&cqFxEmit(side,n<0?'debuff':'buff',buffLabel(stat)+(n<0?' ↓':' ↑'));
 if(stat==='damage_multiplier'){const multiplier=Math.max(0,1+n/100);return `${subject}与えるダメージが${Number(multiplier.toFixed(2))}倍になった！`;}
 if(stat==='damage_reduction')return `${subject}受けるダメージが${Math.abs(n)}%${n<0?'増加':'軽減'}した！`;
 if(stat==='accuracy'||stat==='crit')return `${subject}${buffLabel(stat)}が${Math.abs(n)}%${n<0?'低下':'上昇'}した！`;
 if(stat==='armor_pierce'||stat==='armor_pierce_percent')return `${subject}防御貫通効果が付与された！`;
 if(stat==='guest_auto_rate_up')return `ゲスト自動スキル発動率が${Math.abs(n)}ポイント${n<0?'低下':'上昇'}した！`;
 if(stat==='action_immunity')return `${owner?owner+'は':''}無効化バリアを展開した！`;
 return `${subject}${buffLabel(stat)}が${Math.abs(n)}${n<0?'低下':'上昇'}した！`;
}
// ログ専用：重複・最強効果の優先を考慮し、強化と弱体を個別に集計する。
// 実際の能力補正・効果時間・付与処理は変更しない。
function timedBuffLogStrength(side,stat){
 let up=0,down=0,strongest=0,randomDown=0;
 for(const b of battle.buffs){
  if(b.target!==side||b.stat!==stat)continue;
  const amount=Number(b.amount)||0;
  if(stat==='action_immunity')up++;
  else if(b.randomStatDown)randomDown=Math.max(randomDown,-amount);
  else if(b.strongestOnly)strongest=Math.max(strongest,amount);
  else if(amount>0)up+=amount;
  else down-=amount;
 }
 return {up:up+strongest,down:Math.max(down,randomDown)};
}
function timedBuffEndLabel(stat,kind){
 if(stat==='action_immunity')return '無効化バリア';
 if(stat==='damage_reduction')return kind==='up'?'被ダメージ軽減':'被ダメージ増加';
 return buffLabel(stat);
}
function timedBuffEndMessages(side,prior){
 const groups={up:{full:[],partial:[]},down:{full:[],partial:[]}};
 for(const [stat,before] of prior){
  const after=timedBuffLogStrength(side,stat);
  for(const kind of ['up','down']){
   // 実効値が変化しない重複効果の終了は通知しない。
   if(after[kind]>=before[kind])continue;
   groups[kind][after[kind]>0?'partial':'full'].push(timedBuffEndLabel(stat,kind));
  }
 }
 const messages=[],subject=buffSubject(side);
 for(const [kind,label] of [['up','強化'],['down','弱体']]){
  const {full,partial}=groups[kind],parts=[];
  if(full.length)parts.push(`${subject}${[...new Set(full)].join('・')}の${label}効果が切れた！`);
  if(partial.length)parts.push(`${subject}${[...new Set(partial)].join('・')}の${label}効果が一部終了した。`);
  if(parts.length)messages.push(parts.join(' '));
 }
 return messages;
}
// 攻撃限定の貫通は効果処理の間だけ保持し、既存バフには触れない。
function withPierceScope(fn){const b=battle,previous=b.actionPierce;b.actionPierce=[];try{return fn()}finally{b.actionPierce=previous}}
function applyPierce(e,side){const stat=e.type,amount=Number(e.amount)||0;if(e.pierceScope==='attack'&&battle.actionPierce){battle.actionPierce.push({target:side,stat,amount});return `今回の攻撃に防御貫通${amount}${stat==='armor_pierce_percent'?'％':''}！`;}if(e.pierceScope==='attack')return null;return addTimedBuff({fresh:true,target:side,stat,amount,duration:Math.max(1,Math.floor(Number(e.duration)||1))})}
function piercedDefense(attacker,defender,extraPercent=0){return Math.max(0,combatStat(defender,'def')*(1-Math.min(100,Math.max(0,battleBonus(attacker,'armor_pierce_percent')+Number(extraPercent||0)))/100)-battleBonus(attacker,'armor_pierce'))}
function applyEffect(e,source,report){if(!e||Math.random()*100>=Math.max(0,Math.min(100,Number(e.chance??100)))){if(report&&e&&STATUS_NAMES[e.type])report(statusMiss(e.target,e.type));return null}const target=e.target==='enemy'?'enemy':'self';const type=e.type;const rawAmount=scaledEffectAmount(e,target,['stat_up','stat_down'].includes(type)?(e.stat||'atk'):null);const amount=['accuracy','stat_up','stat_down','damage_multiplier','damage_reduction','crit','armor_pierce','guest_auto_rate_up'].includes(type)?rawAmount:Math.max(0,rawAmount);if(type==='shorten_buff'){let n=0;for(const b of battle.buffs)if(b.target===target&&(b.amount>0||b.stat==='action_immunity')){b.duration-=Math.floor(amount);n++;}battle.buffs=battle.buffs.filter(b=>b.duration>0);return `強化効果${n}件の時間を短縮した！`;}
 if(['double_normal','normal_drain'].includes(type)){if(amount<=0)battle.buffs=battle.buffs.filter(b=>!(b.target==='self'&&b.stat===type&&!b.strongestOnly));return addTimedBuff({fresh:true,target:'self',stat:type,amount,duration:Math.max(1,Number(e.duration)||1)},()=> '特殊効果が発動した！');}
 if(type==='random_luck'){const roll=Math.floor(Math.random()*3);return applyEffect({...e,type:roll===0?'heal':'stat_up',amountMode:'percent',stat:roll===1?'atk':'def',chance:100},source);}
 if(type==='restore_guest_uses'){const r=guestManualChoices().find(r=>remainingUses(r,'guest_skill')<Number(r.usesPerAdventure));if(!r)return '回復できるゲストスキルがない。';const n=Math.min(Math.floor(amount),Number(r.usesPerAdventure)-remainingUses(r,'guest_skill'));battle.uses['guest_skill:'+r.id]=remainingUses(r,'guest_skill')+n;return `${r.name}の使用回数が${n}回復した！`;}
 if(type==='reflect_damage'){return addTimedBuff({fresh:true,target:'self',stat:type,amount:Math.min(100,amount),duration:Math.max(1,Number(e.duration)||1)},()=>`反射率${amount}％の効果を得た！`);}
 if(type==='hp_cost'){const cost=Math.floor(battle.playerMaxHP*amount/100);battle.playerHP=Math.max(1,battle.playerHP-cost);return `HPを${cost}消費した！`;}
 if(type==='restore_skill_uses'){const candidates=equippedSkillChoices().filter(r=>r.skillType!=='passive'&&r.id!==battle.selection?.id&&!(r.effects||[]).some(x=>x.type==='restore_skill_uses')&&remainingUses(r,'skill')<Number(r.usesPerAdventure||0));const r=candidates[0];if(!r)return '回復できるスキルがない。';const n=Math.min(Math.floor(amount),Number(r.usesPerAdventure)-remainingUses(r,'skill'));battle.uses['skill:'+r.id]=remainingUses(r,'skill')+n;return `${r.name}の使用回数が${n}回復した！`;}
 if(type==='restore_item_uses'){
 const id=battle.selection?.restoreItemId,selected=id?item('items',id):null;
 if(!selected||!equippedItemIds().includes(id))return '対象アイテムが選択されていません。';
 const count=Math.max(0,Math.floor(Number(e.amount)||0));
 const key='item:'+id;battle.uses[key]=remainingUses(selected,'item')+count;
 return `${selected.name||id}の残り使用回数が${count}回増えた！`;
 }if(['last_stand','dropRateBonus','chestRateBonus','trapDisarm'].includes(type))return null;if(type==='steal_item')return stealEnemyDrop();if(type==='bonus_coins')return null;
 if(type==='guest_auto_rate_up'){
  const duration=Math.max(1,Math.floor(Number(e.duration)||1));
  const key=String(battle.currentEffectSourceId||source||'unknown');
  // 同じアイテム／スキルの再使用は効果量を重複させず、持続時間を更新する。
  battle.buffs=battle.buffs.filter(b=>!(b.stat==='guest_auto_rate_up'&&b.sourceKey===key));
  return addTimedBuff({fresh:true,target:'self',stat:'guest_auto_rate_up',amount:Number(e.amount)||0,duration,sourceKey:key},()=>{
   queueBuffSE(Number(e.amount)||0);
   return `ゲスト自動スキル発動率が${Math.abs(Number(e.amount)||0)}ポイント${Number(e.amount)<0?'低下':'上昇'}！（${duration}ターン）`;
  });
 }
 if(type==='action_immunity'){const duration=Math.max(1,Math.floor(Number(e.duration)||1));const charges=Math.max(0,Math.floor(Number(e.charges??e.amount??0)));battle.buffs.push({fresh:true,target,stat:'action_immunity',immunityKind:['attack','skill','both'].includes(e.immunityKind)?e.immunityKind:'both',charges:charges||null,duration});return buffStartMessage(target,'action_immunity',0);}if(type==='extra_turn')return grantExtraTurns(target,amount);if(['dispel_buff','dispel_debuff','dispel_all'].includes(type)){const old=battle.buffs.length;battle.buffs=battle.buffs.filter(b=>b.target!==target||type==='dispel_buff'&&b.amount<=0||type==='dispel_debuff'&&b.amount>=0);return `${target==='enemy'?'敵の':''}能力変化を${old-battle.buffs.length}件解除した！`}if(type==='cleanse'){const msg=cleanseStatus(target,e);if(!msg.includes('解除する'))commonSE('cleanse');return msg}if(STATUS_NAMES[type]){const msg=statusApply(target,type,e,report);if(msg?.includes('状態になった'))commonSE(type);return msg}if(type==='regen_heal'){
  // 使用ターンを1回目とし、残りは次のプレイヤー行動開始時に回復する。
  const turns=Math.max(1,Math.floor(Number(e.duration)||1));
  const heal=Math.max(0,Math.floor(scaledEffectAmount({...e,type:'heal'},target)));
  if(target==='enemy'){
   const before=battle.enemyHP;battle.enemyHP=Math.min(battle.enemyMaxHP,battle.enemyHP+statusHealAmount('enemy',heal));
   if(turns>1)battle.regens.push({target,amount:Number(e.amount)||0,amountMode:e.amountMode||'fixed',remaining:turns-1});
   commonSE('heal');typeof cqFxHeal==='function'&&cqFxHeal('enemy',battle.enemyHP-before);return `敵のHPが${battle.enemyHP-before}回復した。`;
  }
  const before=battle.playerHP;battle.playerHP=Math.min(battle.playerMaxHP,battle.playerHP+statusHealAmount('self',heal));
  if(turns>1)battle.regens.push({target,amount:Number(e.amount)||0,amountMode:e.amountMode||'fixed',remaining:turns-1});
  commonSE('heal');typeof cqFxHeal==='function'&&cqFxHeal('self',battle.playerHP-before);return `HPが${battle.playerHP-before}回復した。`;
 }if(type==='attack_multiplier'||type==='revenge_attack'){
 const multiplier=Math.max(0,Number(e.amount)||0)*(type==='revenge_attack'?1+(1-battle.playerHP/battle.playerMaxHP):1);
 const attacker=target==='enemy'?'self':'enemy',defender=target;
 const atk=combatStat(attacker,'atk')*multiplier;
 const def=Math.max(0,combatStat(defender,'def')*(1-Math.min(100,Math.max(0,battleBonus(attacker,'armor_pierce_percent')+Number(e.armorPiercePercent||0)))/100)-battleBonus(attacker,'armor_pierce'));
 let damage=adjustedDamage(battleDamage(atk,def),attacker,defender);
 damage=skillCriticalDamage(damage,attacker);
 if(target==='enemy'){
  if(battle.enemyGuard)damage=Math.ceil(damage/2);
  typeof cqFxHit==='function'&&cqFxHit('enemy',damage,battle.enemyGuard);battle.enemyGuard=false;recordTitleDamage(damage);battle.enemyHP=Math.max(0,battle.enemyHP-damage);
  if(damage>0){commonSE('damage');flashEnemy();const wake=wakeOnDamage('enemy',damage);if(wake)logBattle(wake)}
  return `敵に${damage}ダメージ！`;
 }
 if(battle.guard)damage=Math.ceil(damage/2);
 typeof cqFxHit==='function'&&cqFxHit('self',damage,battle.guard);battle.playerHP=Math.max(0,battle.playerHP-damage);
 if(damage>0){commonSE('damage');const wake=wakeOnDamage('self',damage);if(wake)logBattle(wake)}
 return `前田ノカに${damage}ダメージ！`;
}if(type==='heal'){commonSE('heal');if(target==='enemy'){const before=battle.enemyHP;battle.enemyHP=Math.min(battle.enemyMaxHP,battle.enemyHP+statusHealAmount('enemy',amount));typeof cqFxHeal==='function'&&cqFxHeal('enemy',battle.enemyHP-before);return `敵のHPが${battle.enemyHP-before}回復した。`}const before=battle.playerHP;battle.playerHP=Math.min(battle.playerMaxHP,battle.playerHP+statusHealAmount('self',amount));typeof cqFxHeal==='function'&&cqFxHeal('self',battle.playerHP-before);return `HPが${battle.playerHP-before}回復した。`;}if(type==='damage'){const d=skillCriticalDamage(amount,target==='enemy'?'self':'enemy');typeof cqFxHit==='function'&&cqFxHit(target,d);if(d>0)commonSE('damage');if(target==='enemy'){flashEnemy();recordTitleDamage(d);battle.enemyHP=Math.max(0,battle.enemyHP-d);const wake=wakeOnDamage('enemy',d);return `敵に${d}ダメージ！${wake?' '+wake:''}`;}battle.playerHP=Math.max(0,battle.playerHP-d);const wake=wakeOnDamage('self',d);return `前田ノカに${d}ダメージ！${wake?' '+wake:''}`;}if(type==='accuracy'){return addTimedBuff({fresh:true,target,stat:'accuracy',amount,duration:Math.max(1,Math.floor(Number(e.duration)||1))});}if(type==='armor_pierce'||type==='armor_pierce_percent'){if(e.trigger==='passive'&&battle.currentEffectSourceId&&equippedEquipmentIds().includes(battle.currentEffectSourceId))return null;return applyPierce(e,target);}if(type==='damage_reduction'||type==='damage_multiplier'||type==='crit'){const stat=type,duration=Math.max(1,Math.floor(Number(e.duration)||1));return addTimedBuff({fresh:true,target,stat,amount,duration});}if(type==='lifesteal'){flashEnemy();const dealt=Math.min(battle.enemyHP,skillCriticalDamage(amount));battle.enemyHP-=dealt;typeof cqFxHit==='function'&&cqFxHit('enemy',dealt);const wake=wakeOnDamage('enemy',dealt);if(wake)logBattle(wake);const before=battle.playerHP;battle.playerHP=Math.min(battle.playerMaxHP,battle.playerHP+dealt);typeof cqFxHeal==='function'&&cqFxHeal('self',battle.playerHP-before);return `敵に${dealt}ダメージ、HPを${battle.playerHP-before}吸収！`;}if(type==='extra_attack'){
 const count=Math.max(1,Math.min(20,Math.floor(Number(e.attackCount??1)||1)));
 const percent=Math.max(0,Number(e.amount??100));
 const hits=[];
 for(let i=0;i<count&&battle.enemyHP>0;i++){
  const normal=adjustedDamage(battleDamage(combatStat('self','atk'),piercedDefense('self','enemy')),'self','enemy');
  const d=skillCriticalDamage(Math.max(0,Math.floor(normal*percent/100)));
  recordTitleDamage(d);battle.enemyHP=Math.max(0,battle.enemyHP-d);typeof cqFxHit==='function'&&cqFxHit('enemy',d);
  if(d>0){flashEnemy();commonSE('damage')}
  const wake=wakeOnDamage('enemy',d);if(wake)logBattle(wake);
  hits.push(`${d}ダメージ`);
 }
 return `追加攻撃！ ${hits.join('、')}！`;
 }if(type==='random_stat_down'){
  const stat=Math.random()<.5?'atk':'def';
  const down=Math.abs(scaledEffectAmount({...e,type:'stat_down'},target,stat));
  if(!down)return null;
  const duration=Math.max(1,Math.floor(Number(e.duration)||2));
  const old=battle.buffs.find(b=>b.randomStatDown&&b.target===target&&b.stat===stat);
  if(old){old.amount=-Math.max(-old.amount,down);old.duration=Math.max(old.duration,duration);}
  else battle.buffs.push({fresh:false,target,stat,amount:-down,duration,randomStatDown:true});
  return buffStartMessage(target,stat,-down);
 }if(type==='stat_down'){const stat=e.stat||'atk',duration=Math.max(1,Math.floor(Number(e.duration)||1));if(!['atk','def','spd'].includes(stat))return 'この能力低下は未対応です。';battle.buffs.push({fresh:true,target,stat,amount:-Math.abs(amount),duration});return buffStartMessage(target,stat,-Math.abs(amount));}if(type==='stat_up'){const stat=e.stat||'atk',duration=Math.max(1,Math.floor(Number(e.duration)||1));if(!['atk','def','spd'].includes(stat))return 'この能力上昇はまだ未対応です。';return addTimedBuff({fresh:true,target,stat,amount,duration});}return `${source}の効果は現在使用できません。`}
function randomSkillEffects(row,source,executor){const messages=[];for(const group of row?.randomEffectGroups||[]){let roll=Math.random()*100;for(const option of group.options||[]){roll-=Math.max(0,Number(option.probability)||0);if(roll<0){const e=option.effect;if(e&&(e.trigger||'on_use')==='on_use'&&!battle?.preemptiveEffects?.has(e)){const message=executor?executor(e):applyEffect(e,source,m=>messages.push(m));if(message)messages.push(message)}break}}}return messages}
function guestAutoRateBonus(id){
 if(!battle)return 0;
 let amount=0;
 for(const id of equippedEquipmentIds()){
  const gear=item('equipment',id);
  for(const e of gear?.effects||[]){
   if(e.type==='guest_auto_rate_up'&&['passive','always'].includes(e.trigger||'passive'))amount+=Number(e.amount)||0;
  }
 }
 amount+=timedBattleBonus('self','guest_auto_rate_up');
 return amount+titleBonus('guest',id)+itemPassiveAmount('guest_auto_rate_up')+conditionalPassiveBonus('self','guest_auto_rate_up');
}
function processGuestAutoEffects(row,trigger,source,id=row?.id){return withPierceScope(()=>processGuestAutoEffectsScoped(row,trigger,source,id))}
function processGuestAutoEffectsScoped(row,trigger,source,id){
 const messages=[];
 const bonus=guestAutoRateBonus(id);
 for(const e of orderedPierceEffects(row?.effects||[])){
  if((e.trigger||'on_use')!==trigger||battle?.preemptiveEffects?.has(e))continue;
  // ゲスト自動スキルの発動判定だけに補正を適用する。状態異常付与率は変更しない。
  const base=Math.max(0,Math.min(100,Number(e.chance??100)));
  if(Math.random()*100>=Math.min(100,base+bonus))continue;
  const result=applyEffect({...e,chance:100},source);
  if(result)messages.push(result);
 }
 return messages;
}
function orderedPierceEffects(effects){return [...effects.filter(e=>e.pierceScope==='attack'&&['armor_pierce','armor_pierce_percent'].includes(e.type)),...effects.filter(e=>!(e.pierceScope==='attack'&&['armor_pierce','armor_pierce_percent'].includes(e.type)))]}
function processEffects(row,trigger,source,isEquipment=false){let messages=[];for(const e of orderedPierceEffects(row?.effects||[])){if((e.trigger||'on_use')!==trigger||battle?.preemptiveEffects?.has(e))continue;const previous=battle?.currentEffectSourceId;if(battle)battle.currentEffectSourceId=row?.id||source;try{const result=applyEffect(e,source,trigger==="on_use"?m=>messages.push(m):undefined);if(result){if(isEquipment){messages.push(`${row.name||row.id||'装備'}の効果が発動！`);if(typeof e.voice==='string'&&/^assets\/voices\/[\w./-]+\.mp3$/i.test(e.voice)){try{cqPlayVoice(new Audio(e.voice),Math.max(0,Math.min(100,Number(e.voiceVolume??100)))/100)}catch(err){console.warn('Equipment effect voice failed',err)}}}messages.push(result)}}finally{if(battle)battle.currentEffectSourceId=previous}}return messages}
function guestManualChoices(){return equippedGuestIds().flatMap(id=>{const guest=item('guests',id);if(!guest)return[];const base=guest.activeSkill||guest.manualSkill;const lv=ownedLevel('guests',id);if(!base||lv<Number(base.unlockLevel??1))return[];const active=guestSkillAtLevel(base,lv);if(!Array.isArray(active.effects)||!active.effects.some(e=>(e.trigger||'on_use')==='on_use'))return[];return [{...active,guestId:id,id:'guest-'+id,name:active.name||'ゲストスキル',guestName:guest.name||id,usesPerAdventure:active.usesPerAdventure??1,guestManual:true}]})}
function weaponSkillLevel(spec,weaponLv){
 if(spec?.skillLevels){const value=Number(spec.skillLevels[weaponLv]??spec.skillLevels[String(weaponLv)]??0);return Number.isInteger(value)?Math.max(0,Math.min(3,value)):0;}
 return weaponLv>=Number(spec?.unlockLevel||1)?1:0; // 旧データとの互換性
}
function weaponSkillChoices(){return equippedEquipmentIds().flatMap(id=>{const weapon=item('equipment',id),lv=ownedLevel('equipment',id);return (weapon?.weaponSkills||[]).map(x=>{const skillLv=weaponSkillLevel(x,lv);if(!skillLv)return null;const raw=catalog.skills?.find(s=>s.id===x.skillId);if(!raw)return null;const level=raw.levels?.[skillLv]||raw.levels?.[String(skillLv)]||{};return {...raw,...level,effects:Array.isArray(level.effects)?level.effects:raw.effects,id:'weapon-'+id+'-'+raw.id,name:raw.name,rank:raw.rank,weaponSkill:true,weaponName:weapon.name,skillLevel:skillLv}}).filter(Boolean)})}
function equippedSkillChoices(){return state.equipped.skills.map(id=>item('skills',id)).filter(Boolean)}
function skillIsAttack(row){return [...(row?.effects||[]),...(row?.randomEffectGroups||[]).flatMap(g=>(g.options||[]).map(o=>o.effect).filter(Boolean))].some(e=>(e.trigger||'on_use')==='on_use'&&['damage','attack_multiplier','revenge_attack','extra_attack','lifesteal'].includes(e.type)&&e.target!=='self')}
function skillCriticalDamage(damage,side='self'){
 const rate=Math.max(0,Math.min(1,.05+((side==='self'?equipmentCriticalRateBonus():0)+battleBonus(side,'crit'))/100));
 if(damage>0&&Math.random()<rate){typeof cqFxCritical==='function'&&cqFxCritical(side);logBattle(side==='enemy'?'敵の会心の一撃！':'会心の一撃！');return Math.ceil(damage*1.5)}
 return damage;
}
function equipmentCriticalRateBonus(){return titleBonus('crit')+[...equippedEquipmentIds().map(id=>item('equipment',id)),...equippedGuestStats()].reduce((sum,row)=>sum+(Number(row?.criticalRateBonus)||0),0)}
function accuracyBonus(side){if(side==='enemy')return Number(battle.enemy.accuracyBonus||0)+battleBonus('enemy','accuracy');return [...equippedEquipmentIds().map(id=>item('equipment',id)),...equippedItemIds().map(id=>item('items',id)),...equippedGuestStats(),...equippedSkillChoices()].reduce((sum,row)=>sum+(Number(row?.accuracyBonus)||0),0)+battleBonus('self','accuracy')}
function hitCheck(rate){return Math.random()*100<Math.max(0,Math.min(100,rate))}
function remainingUses(row,kind){const key=kind+':'+row.id;return battle.uses[key]??Math.max(0,Math.floor(Number(row.usesPerAdventure??1)))}
function consumeUse(row,kind){const key=kind+':'+row.id;battle.uses[key]=remainingUses(row,kind)-1}
// Continuous skill modifiers: never inserted into timed buffs or saved state.
function gearPassiveBonus(stat){
 if(!battle)return 0;
 return equippedEquipmentIds().flatMap(id=>item('equipment',id)?.effects||[]).filter(e=>e.trigger==='passive'&&e.target!=='enemy'&&(e.type==='stat_up'?e.stat:e.type)===stat).reduce((sum,e)=>sum+(e.type==='stat_up'?scaledEffectAmount(e,'self',stat):Number(e.amount)||0),0);
}
function conditionalPassiveEntries(){
 if(!battle||battle.ended)return [];
 const entries=[];
 for(const row of [...equippedSkillChoices(),...weaponSkillChoices(),...equippedItemIds().map(id=>({...item('items',id),skillType:'passive'})),...equippedEquipmentIds().map(id=>({...item('equipment',id),skillType:'passive'}))]){
  if(row.skillType!=='passive')continue;
  for(const [index,e] of (row.effects||[]).entries()){
   if(e.trigger!=='conditional_passive'||e.target==='enemy')continue;
   const stat=e.type==='stat_up'?e.stat:e.type;
   if(!['atk','def','spd','accuracy','crit','damage_multiplier','damage_reduction','armor_pierce','guest_auto_rate_up'].includes(stat))continue;
   const hp=e.conditionSide==='enemy'?battle.enemyHP:battle.playerHP;
   const max=e.conditionSide==='enemy'?battle.enemyMaxHP:battle.playerMaxHP;
   const threshold=Number(e.hpThreshold??30);
   if(!(max>0&&hp>0&&Number.isFinite(threshold)&&threshold>=0&&threshold<=100))continue;
   if(!(e.hpComparison==='gte'?hp*100>=max*threshold:hp*100<=max*threshold))continue;
   const amount=e.type==='stat_up'?scaledEffectAmount(e,'self',stat):Number(e.amount)||0;
   entries.push({key:row.id+':'+index,name:row.name,stat,amount});
  }
 }
 return entries;
}
function conditionalPassiveBonus(side,stat){return side==='self'?conditionalPassiveEntries().filter(e=>e.stat===stat).reduce((sum,e)=>sum+e.amount,0):0}
function syncConditionalPassiveLogs(){
 if(!battle||battle.ended)return;
 const next=new Map(conditionalPassiveEntries().map(e=>[e.key,e.name]));
 const prev=battle.conditionalPassiveActive||new Map();
 battle.conditionalPassiveActive=next;
 for(const [key,name] of next)if(!prev.has(key))logBattle(`${name}：条件付き効果が発動！`);
 for(const [key,name] of prev)if(!next.has(key))logBattle(`${name}：条件付き効果が解除された。`);
}
function combatStat(side,stat){const base=side==='enemy'?battle['enemy'+stat.toUpperCase()]:effective(stat);return Math.max(0,base+battleBonus(side,stat))}
function battleBonus(side,stat){return timedBattleBonus(side,stat)+(battle.actionPierce||[]).filter(b=>b.target===side&&b.stat===stat).reduce((sum,b)=>sum+b.amount,0)+conditionalPassiveBonus(side,stat)+(side==='self'?gearPassiveBonus(stat):0)}
// Stage 77 continuation: action-type immunity. Charges are consumed per incoming action,
// not per turn, so speed-based double actions and turn order are handled consistently.
function immunityKind(type){return type==='attack'?'attack':'skill'}
function blockIncoming(target,type){
 const kind=immunityKind(type);
 const buff=battle.buffs.find(b=>b.target===target&&b.stat==='action_immunity'&&(!b.immunityKind||b.immunityKind==='both'||b.immunityKind===kind));
 if(!buff)return false;
 if(Number.isFinite(buff.charges)&&buff.charges>0){buff.charges--;if(buff.charges<=0)battle.buffs.splice(battle.buffs.indexOf(buff),1)}
 typeof cqFxEmit==='function'&&cqFxEmit(target,'guard','GUARD');logBattle(`${target==='enemy'?'敵は':''}${kind==='attack'?'通常攻撃':'スキル'}を無効化した！`);
 return true;
}
function adjustedDamage(raw,attacker,defender){let d=Math.max(0,Number(raw)||0);d*=statusDamageMultiplier(attacker);const mult=battleBonus(attacker,'damage_multiplier');if(mult)d*=Math.max(0,1+mult/100);const reduction=battleBonus(defender,'damage_reduction');if(reduction)d*=Math.max(0,1-reduction/100);return Math.max(0,Math.floor(d))}
// HP0で発動する装備中アイテム。冒険内の使用回数を消費する（所持品は消えない）。
function tryAutoRescue(){
 if(!battle||battle.ended||battle.playerHP>0)return false;
 for(const id of equippedEquipmentIds()){const row=item('equipment',id);if(!row?.effects?.some(e=>e.type==='last_stand'&&e.trigger==='passive'))continue;const key='gearLastStand:'+id;battle.gearRescues??=new Set();if(battle.gearRescues.has(key))continue;battle.gearRescues.add(key);battle.playerHP=1;typeof cqFxEmit==='function'&&cqFxEmit('self','guard','踏みとどまった');logBattle(`${row.name}：HP1で踏みとどまった！`);return true;}
 for(const row of equippedSkillChoices()){if(row.skillType!=='passive'||!row.effects?.some(e=>e.type==='last_stand')||remainingUses({...row,usesPerAdventure:1},'skill')<=0)continue;consumeUse({...row,usesPerAdventure:1},'skill');battle.playerHP=1;typeof cqFxEmit==='function'&&cqFxEmit('self','guard','踏みとどまった');logBattle(`${row.name}：HP1で踏みとどまった！`);return true;}
 const rows=equippedItemIds().map(id=>item('items',id)).filter(Boolean);
 for(const kind of ['substitute','revive']){
  for(const row of rows){if(row.autoRescue!==kind||remainingUses(row,'item')<=0)continue;
   consumeUse(row,'item');
   const heal=Math.max(1,Math.floor(row.rescueHpMode==='percent'?battle.playerMaxHP*(Number(row.rescueHp)||1)/100:Number(row.rescueHp)||1));
   battle.playerHP=Math.min(battle.playerMaxHP,kind==='substitute'?heal:heal);typeof cqFxEmit==='function'&&cqFxEmit('self','heal',kind==='substitute'?'踏みとどまった':'復活 +'+battle.playerHP);
   logBattle(kind==='substitute'?`${row.name}が身代わりになった！ HP${battle.playerHP}で踏みとどまった！`:`${row.name}が自動発動！ HP${battle.playerHP}で復活した！`);
   return true;
  }
 }
 return false;
}
// Resolve player KO first, including automatic revive/substitute items. A simultaneous KO
// counts as defeat only if the player is still at 0 HP after rescue opportunities.
function endCheck(){
 if(!battle||battle.ended)return !!battle?.ended;
 if(battle.playerHP<=0){
  if(!tryAutoRescue()){endBattle(false);return true}
 }
 if(battle.enemyHP<=0){endBattle(true);return true}
 syncConditionalPassiveLogs();
 return false;
}
function tickRegens(target){
 const messages=[];
 for(const regen of [...(battle.regens||[])]){
  if(regen.target!==target)continue;
  const max=target==='enemy'?battle.enemyMaxHP:battle.playerMaxHP;
  const amount=Math.max(0,Math.floor(regen.amountMode==='percent'?max*regen.amount/100:regen.amount));
  if(target==='enemy'){
   const before=battle.enemyHP;battle.enemyHP=Math.min(max,before+statusHealAmount('enemy',amount));
   typeof cqFxHeal==='function'&&cqFxHeal('enemy',battle.enemyHP-before);messages.push(`敵のHPが${battle.enemyHP-before}回復した。`);
  }else{
   const before=battle.playerHP;battle.playerHP=Math.min(max,before+statusHealAmount('self',amount));
   typeof cqFxHeal==='function'&&cqFxHeal('self',battle.playerHP-before);messages.push(`HPが${battle.playerHP-before}回復した。`);
  }
  commonSE('heal');
  regen.remaining--;
  if(regen.remaining<=0){battle.regens.splice(battle.regens.indexOf(regen),1);messages.push(`${target==='enemy'?'敵の':''}継続回復の効果が終了した。`)}
 }
 return messages;
}
function tickStatuses(target){const msg=[];for(const x of [...battle.statuses]){if(x.target!==target)continue;if(x.type==='poison'||x.type==='burn'){const tickAmount=x.amountMode==='percent'?Math.max(1,Math.floor((target==='enemy'?battle.enemyMaxHP:battle.playerMaxHP)*Math.max(0,Number(x.rawAmount)||0)/100)):x.amount;if(target==='enemy')battle.enemyHP=Math.max(0,battle.enemyHP-tickAmount);else battle.playerHP=Math.max(0,battle.playerHP-tickAmount);typeof cqFxHit==='function'&&cqFxHit(target,tickAmount,false,true);commonSE(x.type==='poison'?'poisonTick':'burnTick');msg.push(`${target==='enemy'?'敵は':''}${STATUS_NAMES[x.type]}で${tickAmount}ダメージ。`)}if(x.fresh){x.fresh=false;continue}x.duration--;if(x.duration<=0){battle.statuses.splice(battle.statuses.indexOf(x),1);msg.push(`${target==='enemy'?'敵の':''}${STATUS_NAMES[x.type]}が切れた。`)}}const expired=[];
 for(const b of battle.buffs){
  if(b.target!==target)continue;
  if(b.fresh){b.fresh=false;continue}
  if(--b.duration<=0)expired.push(b);
 }
 if(expired.length){
  const prior=new Map([...new Set(expired.map(b=>b.stat))].map(stat=>[stat,timedBuffLogStrength(target,stat)]));
  const removed=new Set(expired);
  battle.buffs=battle.buffs.filter(b=>!removed.has(b));
  msg.push(...timedBuffEndMessages(target,prior));
 }
 return msg;
}
async function pauseBattle(ms){drawBattle();await sleep(ms)}
async function doPlayerAction(action,first){if(action==='defend'){commonSE('defend');battle.guard=true;typeof cqFxEmit==='function'&&cqFxEmit('self','guard','GUARD');logBattle('防御した。');return}if(action==='item'||action==='skill'||action==='guest_skill'||action==='weapon_skill'){const row=battle.selection;if(!row)return;if(battle.extraTurnGranted?.p&&onlyExtraTurn(row)){logBattle('このターンは追加行動を再発動できない！');return}if(action!=='item'&&statusOn('self','silence')){logBattle('沈黙していてスキルを使えない！');return}commonSE('skill');randomVoice(action==='item'?'item':'skill');if(action==='guest_skill')playGuestSkillVoice(row.guestId,'manual');playSE(actionSE(action,row),row.seVolume??100);typeof cqFxEmit==='function'&&cqFxEmit('self','cast',row.name||row.id);logBattle(`${row.name||row.id}を使用！`);await pauseBattle(BATTLE_DELAY.startup);const successRate=Math.max(0,Math.min(100,Number(row.successRate??100)+(skillIsAttack(row)?accuracyBonus('self')+statusHitPenalty('self')+(row.weaponSkill?Number(row.accuracyBonus||0):0):0)));const succeeded=battle.preemptiveEffects?battle.preemptiveSuccess:Math.random()*100<successRate;const blocked=succeeded&&skillIsAttack(row)&&blockIncoming('enemy','skill');const msgs=succeeded&&!blocked?withPierceScope(()=>[...processEffects(row,'on_use',row.name||row.id),...randomSkillEffects(row,row.name||row.id)]):[];consumeUse(row,action);battle.preemptiveEffects=null;delete battle.preemptiveSuccess;const successText=blocked?'敵はスキルを無効化した！':action==='guest_skill'&&row.successMessage?guestMessage(row.successMessage,row.guestName,row.name,msgs.join(' ')):(msgs.join(' ')||'効果が発動した。');const failText=action==='guest_skill'&&row.failureMessage?guestMessage(row.failureMessage,row.guestName,row.name):`${row.name||row.id}は失敗した！`;if(!succeeded){typeof cqFxEmit==='function'&&cqFxEmit('self','neutral','MISS');commonSE('skillFail');}logBattle(succeeded?successText:failText);endCheck();return}commonSE('attack');randomVoice('attack');playSE(actionSE('attack'),item('equipment',equippedEquipmentIds().find(id=>{const w=item('equipment',id);return w?.attackSe||w?.se}))?.seVolume??100);logBattle('攻撃！');await pauseBattle(BATTLE_DELAY.startup);playerAttack();if(!battle.ended&&battleBonus('self','double_normal')>0)playerAttack();if(battle.ended)return;for(const id of equippedEquipmentIds()){const effects=processEffects(item('equipment',id),'on_attack','装備',true);effects.forEach(logBattle);}if(!endCheck())doGuestReactiveEffects('on_attack');endCheck()}
// Stage 57: fixed / periodic enemy action scheduler. One enemy action = one turn.
function scheduledEnemyMove(){
 const turn=battle.enemyTurn; if(battle.enemyScheduledThisRound)return {move:enemyMove(),preparing:false};battle.enemyScheduledThisRound=true;
 const patterns=Array.isArray(battle.enemy.actionPatterns)?battle.enemy.actionPatterns:[];
 const valid=patterns.filter(p=>p&&['fixed','periodic'].includes(p.schedule)&&Number.isInteger(Number(p.turn))&&Number(p.turn)>=1);
 const firing=p=>p.schedule==='fixed'?turn===Number(p.turn):(turn>=Number(p.turn)&&(turn-Number(p.turn))%Math.max(1,Number(p.interval)||1)===0);
 const preparing=p=>p.warning&&p.warning.trim()&&Number(p.prepareTurns||0)>0&&(p.schedule==='fixed'?turn===Number(p.turn)-Number(p.prepareTurns):(turn>=Number(p.turn)-Number(p.prepareTurns)&&(turn-(Number(p.turn)-Number(p.prepareTurns)))%Math.max(1,Number(p.interval)||1)===0));
 // A preparation occupies the action; priority: fixed > periodic > random.
 for(const group of ['fixed','periodic']){
  for(const p of valid.filter(x=>x.schedule===group)){
   if(firing(p))return {move:p,preparing:false};
   if(preparing(p))return {move:p,preparing:true};
  }
 }
 return {move:enemyMove(),preparing:false};
}
function enemyActionEligible(move){
 const hp=100*battle.enemyHP/Math.max(1,battle.enemyMaxHP), playerHp=100*battle.playerHP/Math.max(1,battle.playerMaxHP);
 const c=move.condition||{};
 return (c.hpMin==null||hp>=Number(c.hpMin))&&(c.hpMax==null||hp<=Number(c.hpMax))&&(c.playerHpMax==null||playerHp<=Number(c.playerHpMax))&&(c.turnMin==null||battle.enemyTurn>=Number(c.turnMin))&&(!Number(c.maxUses)||(battle.enemyActionUses?.get(move)||0)<Number(c.maxUses));
}
function enemyMove(){const moves=Array.isArray(battle.enemy.actions)?battle.enemy.actions.filter(x=>x&&['attack','guard','heal','poison','paralysis','burn','blind','silence','curse','sleep','confusion','skill','steal_coins','escape','force_end'].includes(x.type)&&Number(x.weight??1)>0&&enemyActionEligible(x)):[];if(!moves.length)return {type:'attack'};const total=moves.reduce((n,x)=>n+Number(x.weight??1),0);let roll=Math.random()*total;for(const move of moves){roll-=Number(move.weight??1);if(roll<0)return move}return moves[moves.length-1]}
async function enemySkill(move,name){
 const skill=catalog.skills?.find(x=>x.id===move.skillId);if(!skill){logBattle(`${name}は技を繰り出そうとしたが失敗した！`);return}
 const attack=[...(skill.effects||[]),...(skill.randomEffectGroups||[]).flatMap(g=>(g.options||[]).map(o=>o.effect).filter(Boolean))].some(e=>(e.trigger||'on_use')==='on_use'&&['damage','attack_multiplier','extra_attack','lifesteal'].includes(e.type)&&e.target!=='enemy'),chance=Math.max(0,Math.min(100,Number(skill.successRate??100)+(attack?accuracyBonus('enemy')+statusHitPenalty('enemy'):0)));
 if(statusOn('enemy','silence')){logBattle(`${name}は沈黙していてスキルを使えない！`);return}if(Math.random()*100>=chance){commonSE('skillFail');logBattle(skill.failureMessage||`${skill.name}は失敗した！`);return}
 const messages=[];
 if(attack&&blockIncoming('self','skill'))return;
 function executeEnemyEffect(effect){if((effect.trigger||'on_use')!=='on_use')return null;if(Math.random()*100>=Number(effect.chance??100)){if(STATUS_NAMES[effect.type])messages.push(statusMiss(effect.target,effect.type));return null}
 const before=messages.length;
  const target=effect.target==='enemy'?'enemy':'self'; // enemy skill: self=player, enemy=enemy
  if(effect.type==='armor_pierce'||effect.type==='armor_pierce_percent'){
   // 防御貫通は攻撃者に付く効果。敵スキルの対象がノカでも、敵自身に付与する。
   const msg=applyPierce(effect,'enemy');if(msg)messages.push(msg);
  }else if(effect.type==='attack_multiplier'){
   const multiplier=Math.max(0,Number(effect.amount)||0);
   const defender=target==='enemy'?'enemy':'self';
   const attacker=defender==='self'?'enemy':'self';
   const atk=combatStat(attacker,'atk')*multiplier;
   const def=piercedDefense(attacker,defender,effect.armorPiercePercent);
   let damage=adjustedDamage(battleDamage(atk,def),attacker,defender);
   damage=skillCriticalDamage(damage,attacker);
   if(defender==='self'){
    if(battle.guard)damage=Math.ceil(damage/2);
    typeof cqFxHit==='function'&&cqFxHit('self',damage,battle.guard);battle.playerHP=Math.max(0,battle.playerHP-damage);
    if(damage>0)commonSE('damage');
    const wake=wakeOnDamage('self',damage);if(wake)messages.push(wake);
    messages.push(`前田ノカに${damage}ダメージ！`);
   }else{
    if(battle.enemyGuard)damage=Math.ceil(damage/2);
    typeof cqFxHit==='function'&&cqFxHit('enemy',damage,battle.enemyGuard);battle.enemyGuard=false;recordTitleDamage(damage);battle.enemyHP=Math.max(0,battle.enemyHP-damage);
    if(damage>0){commonSE('damage');flashEnemy()}
    const wake=wakeOnDamage('enemy',damage);if(wake)messages.push(wake);
    messages.push(`敵に${damage}ダメージ！`);
   }
  }else if(effect.type==='steal_coins'){messages.push(stealBattleCoins(effect))}else if(effect.type==='action_immunity'){const side=target==='enemy'?'enemy':'self';battle.buffs.push({fresh:true,target:side,stat:'action_immunity',immunityKind:['attack','skill','both'].includes(effect.immunityKind)?effect.immunityKind:'both',charges:Math.max(0,Math.floor(Number(effect.charges??effect.amount)||0))||null,duration:Math.max(1,Math.floor(Number(effect.duration)||1))});messages.push(buffStartMessage(side,'action_immunity',0))}else if(effect.type==='extra_turn'){messages.push(grantExtraTurns(target==='enemy'?'enemy':'self',effect.amount));}
  else if(effect.type==='damage'||effect.type==='extra_attack'||effect.type==='lifesteal'){
   const base=Math.max(0,scaledEffectAmount(effect,target==='enemy'?'enemy':'self'));let damage=effect.type==='extra_attack'?battleDamage(combatStat('enemy','atk'),piercedDefense('enemy','self')):base;
   damage=adjustedDamage(Math.floor(damage),'enemy','self');damage=skillCriticalDamage(damage,'enemy');if(battle.guard)damage=Math.ceil(damage/2);typeof cqFxHit==='function'&&cqFxHit('self',damage,battle.guard);
   battle.playerHP=Math.max(0,battle.playerHP-damage);if(damage>0)commonSE('damage');const wake=wakeOnDamage('self',damage);if(wake)messages.push(wake);messages.push(`前田ノカに${damage}ダメージ！`);
   if(effect.type==='lifesteal'){const beforeHeal=battle.enemyHP;battle.enemyHP=Math.min(battle.enemyMaxHP,battle.enemyHP+damage);typeof cqFxHeal==='function'&&cqFxHeal('enemy',battle.enemyHP-beforeHeal);commonSE('heal');}
  }else if(effect.type==='heal'){const n=Math.max(0,scaledEffectAmount(effect,'enemy'));const beforeHeal=battle.enemyHP;battle.enemyHP=Math.min(battle.enemyMaxHP,battle.enemyHP+statusHealAmount('enemy',n));typeof cqFxHeal==='function'&&cqFxHeal('enemy',battle.enemyHP-beforeHeal);commonSE('heal');messages.push(`${name}はHPを回復した！`)}
  else if(STATUS_NAMES[effect.type]){{const statusMessage=statusApply(target==='enemy'?'enemy':'self',effect.type,effect,m=>messages.push(m));if(statusMessage){commonSE(effect.type);messages.push(statusMessage)}}}else if(effect.type==='cleanse'){commonSE('cleanse');messages.push(cleanseStatus(target==='enemy'?'enemy':'self',effect))}
  else if(effect.type==='stat_up'||effect.type==='stat_down'||effect.type==='accuracy'){const stat=effect.type==='accuracy'?'accuracy':effect.stat||'atk';if(!['atk','def','spd','accuracy'].includes(stat))return null;const direction=effect.type==='stat_down'?-1:1;const amount=(direction<0?-Math.abs(scaledEffectAmount(effect,target==='enemy'?'enemy':'self',stat)):scaledEffectAmount(effect,target==='enemy'?'enemy':'self',stat));battle.buffs.push({fresh:true,target:target==='enemy'?'enemy':'self',stat,amount,duration:Math.max(1,Number(effect.duration)||1)});messages.push(buffStartMessage(target,stat,amount))}
 return messages.length>before?messages.slice(before).join(' '):null;
 }
 withPierceScope(()=>{for(const effect of orderedPierceEffects(skill.effects||[]))executeEnemyEffect(effect);
 randomSkillEffects(skill,name,executeEnemyEffect);});
 const template=skill.successMessage||'';logBattle(template?template.replaceAll('{skill}',skill.name).replaceAll('{effects}',messages.join(' ')).replaceAll('{guest}',name):`${name}の${skill.name}！ ${messages.join(' ')||'効果が発動した。'}`);
}
async function doEnemyAction(scheduled=null){const {move,preparing}=scheduled||scheduledEnemyMove();const name=battle.enemy.name||'敵';if(checkSpecialBattleEnd('enemy'))return;if(preparing){typeof cqFxEmit==='function'&&cqFxEmit('enemy','charge','CHARGE');logBattle(move.warning);playSE(move.prepareSe,Math.max(0,Math.min(100,Number(move.prepareSeVolume??100))));await pauseBattle(Math.max(700,BATTLE_DELAY.result));return}battle.enemyActionUses??=new Map();battle.enemyActionUses.set(move,(battle.enemyActionUses.get(move)||0)+1);// Action-specific voice: play once when the actual action starts, not during preparation.
 if(typeof move.voice==='string'&&/^assets\/voices\/[\w./-]+\.mp3$/i.test(move.voice)){
  try{cqPlayVoice(new Audio(move.voice),Math.max(0,Math.min(100,Number(move.voiceVolume??100)))/100)}catch(e){console.warn('Enemy action voice could not start',e)}
 }
 const enemyUsedSkill=move.type==='skill'?catalog.skills?.find(x=>x.id===move.skillId):null;const enemyActionSe=enemyUsedSkill?(enemyUsedSkill.useSe||enemyUsedSkill.se||actionSE('enemy',battle.enemy,move)):actionSE('enemy',battle.enemy,move);const enemyActionSeVolume=enemyUsedSkill&&((enemyUsedSkill.useSe||enemyUsedSkill.se))?enemyUsedSkill.seVolume??100:move?.seVolume??battle.enemy?.seVolume??100;if(enemyUsedSkill){typeof cqFxEmit==='function'&&cqFxEmit('enemy','cast',enemyUsedSkill.name||enemyUsedSkill.id);if(!enemyActionSe)commonSE('skill');}playSE(enemyActionSe,enemyActionSeVolume);logBattle(`${name}の行動！`);await pauseBattle(BATTLE_DELAY.startup);const hpBefore=battle.playerHP;if(move.type==='skill')await enemySkill(move,name);else if(move.type==='steal_coins'){logBattle(stealBattleCoins(move))}else if(move.type==='escape'){specialBattleEnd('escape',move)}else if(move.type==='force_end'){specialBattleEnd('special',move)}else if(move.type==='guard'){battle.enemyGuard=true;typeof cqFxEmit==='function'&&cqFxEmit('enemy','guard','GUARD');logBattle(`${name}は身を守った！`)}else if(move.type==='heal'){const n=Math.max(0,Math.floor(Number(move.amount)||0));const before=battle.enemyHP;battle.enemyHP=Math.min(battle.enemyMaxHP,battle.enemyHP+statusHealAmount('enemy',n));typeof cqFxHeal==='function'&&cqFxHeal('enemy',battle.enemyHP-before);logBattle(`${name}はHPを${battle.enemyHP-before}回復した！`)}else if(STATUS_NAMES[move.type]){const msg=applyEffect({type:move.type,target:'self',amount:move.amount??1,duration:move.duration??3,chance:100,skipChance:move.skipChance??50},name);if(msg)logBattle(`${name}の特殊攻撃！ ${msg}`)}else{enemyAttack()}if(!battle.ended&&battle.playerHP<hpBefore){const reflected=Math.floor((hpBefore-battle.playerHP)*Math.min(100,Math.max(0,battleBonus('self','reflect_damage')))/100);if(reflected>0){battle.enemyHP=Math.max(0,battle.enemyHP-reflected);typeof cqFxHit==='function'&&cqFxHit('enemy',reflected,false,true);flashEnemy();logBattle(`${reflected}ダメージを反射した！`);}for(const id of equippedEquipmentIds()){const armor=item('equipment',id);processEffects(armor,'on_hit',armor?.name||'装備',true).forEach(logBattle);if(endCheck())break;}if(!battle.ended)doGuestReactiveEffects('on_hit');}endCheck()}
// ゲストのターン開始時自動効果。Lv別の効果は item() で解決済み。
function doGuestReactiveEffects(trigger){
 if(!battle||battle.ended)return;
 for(const id of equippedGuestIds()){
  const guest=item('guests',id);if(!guest)continue;
  const source=guest.name||'ゲスト';
  const effects=[...processGuestAutoEffects(guest,trigger,source),...(Number(state.guestAffection?.[id]||0)>=10?processGuestAutoEffects(guest.affectionBonus,trigger,source+'の絆',guest.id):[])];
  if(!effects.length)continue;
  playGuestSkillVoice(id,'auto');playSE(actionSE('guest',guest));
  logBattle(guest.supportMessage?guestMessage(guest.supportMessage,source,'支援',effects.join(' ')):`${source}の支援！ ${effects.join(' ')}`);
  if(endCheck())break;
 }
}
function doGuestTurnStart(){
 if(!battle||battle.ended)return;
 for(const id of equippedGuestIds()){
  const guest=item('guests',id);
  if(!guest)continue;
  const source=guest.name||'ゲスト';
  const effects=[...processGuestAutoEffects(guest,'turn_start',source),
   ...(Number(state.guestAffection?.[id]||0)>=10?processGuestAutoEffects(guest.affectionBonus,'turn_start',source+'の絆',guest.id):[])];
  if(!effects.length)continue;
  playGuestSkillVoice(id,'auto');
  playSE(actionSE('guest',guest));
  logBattle(guest.supportMessage?guestMessage(guest.supportMessage,source,'支援',effects.join(' ')):`${source}の支援！ ${effects.join(' ')}`);
  if(endCheck())break;
 }
}
async function doGuestSupport(){if(battle.ended)return;for(const id of equippedGuestIds()){const guest=item('guests',id);if(!guest)continue;await pauseBattle(BATTLE_DELAY.guestLead);if(battle.ended)return;const effects=[...processGuestAutoEffects(guest,'after_player_action',guest.name||'ゲスト'),...(Number(state.guestAffection?.[id]||0)>=10?processGuestAutoEffects(guest.affectionBonus,'after_player_action',(guest.name||'ゲスト')+'の絆',guest.id):[])];if(effects.length){playGuestSkillVoice(id,'auto');playSE(actionSE('guest',guest));logBattle(guest.supportMessage?guestMessage(guest.supportMessage,guest.name,'支援',effects.join(' ')):`${guest.name||'ゲスト'}の支援！ ${effects.join(' ')}`);endCheck();await pauseBattle(BATTLE_DELAY.guestSupport)}}}
async function selectAction(kind){if(!battle||battle.ended||battleLocked)return;if(kind==='attack'||kind==='defend'){battle.selection=null;await takeTurn(kind);return}const rows=kind==='item'?equippedItemIds().map(id=>item('items',id)).filter(x=>x&&x.useContext!=='event'&&Array.isArray(x.effects)&&x.effects.some(e=>(e.trigger||'on_use')==='on_use')):[...equippedSkillChoices().filter(x=>x.skillType!=='passive'&&Array.isArray(x.effects)&&x.effects.some(e=>(e.trigger||'on_use')==='on_use')),...weaponSkillChoices().filter(x=>x.skillType!=='passive'&&Array.isArray(x.effects)&&x.effects.some(e=>(e.trigger||'on_use')==='on_use')),...guestManualChoices()];const available=rows.filter(row=>remainingUses(row,row.guestManual?'guest_skill':row.weaponSkill?'weapon_skill':kind)>0&&!(battle.extraTurnGranted?.p&&onlyExtraTurn(row)));if(!available.length){logBattle(kind==='item'?'使用できるアイテムがありません。':'使用できるスキルがありません。');return}const root=$('combat-choice-list');root.replaceChildren();$('combat-choice-title').textContent=kind==='item'?'アイテムを選択':'スキルを選択';for(const row of available){const b=document.createElement('button');b.className='pick-entry';b.textContent=row.weaponSkill?`${row.name} Lv.${row.skillLevel} / 残り${remainingUses(row,'weapon_skill')}回`:row.guestManual?`${row.name} / ${row.guestName} / 残り${remainingUses(row,'guest_skill')}回`:`${row.name}（残り${remainingUses(row,kind)}回）`;if(blockedRoundSkill(row)){b.disabled=true;b.textContent+=isGhostHouse(row)?(statusOn('self','silence')||statusOn('self','sleep')?'（状態異常により使用不可）':'（ターン開始前のみ）'):'（ゴーストハウス使用中）';}b.onclick=()=>{if(battleLocked||battle.ended||blockedRoundSkill(row))return;if(isGhostHouse(row)){$('combat-choice').classList.remove('open');useGhostHouse(row);return;}if(row.guestManual&&(row.effects||[]).some(effect=>effect.type==='restore_item_uses')){
 const options=equippedItemIds().map(id=>item('items',id)).filter(x=>x&&x.useContext!=='event'&&x.effects?.some(e=>(e.trigger||'on_use')==='on_use'));
 if(!options.length){logBattle('使用回数を増やせる戦闘アイテムがありません。');return}
 root.replaceChildren();$('combat-choice-title').textContent='使用回数を増やすアイテムを選択';
 for(const target of options){const card=document.createElement('button');card.className='pick-entry restore-item-card';if(target.image){const img=document.createElement('img');img.src=cqImageUrl(target.image);img.alt='';img.onerror=()=>img.remove();card.append(img)}const label=document.createElement('span');label.textContent=`${target.name}（残り${remainingUses(target,'item')}回）`;card.append(label);card.onclick=()=>{if(battleLocked||battle.ended)return;row.restoreItemId=target.id;$('combat-choice').classList.remove('open');battle.selection=row;takeTurn('guest_skill')};root.append(card)}
 const back=document.createElement('button');back.className='pick-entry';back.textContent='キャンセル';back.onclick=()=>selectAction(kind);root.append(back);return;
 }$('combat-choice').classList.remove('open');battle.selection=row;takeTurn(row.guestManual?'guest_skill':row.weaponSkill?'weapon_skill':kind)};root.append(b)}$('combat-choice').classList.add('open')}
$('battle-effects-close').onclick=()=>{battleEffectSide=null;$('battle-effects-modal').classList.remove('open')};
$('combat-choice-close').onclick=()=>$('combat-choice').classList.remove('open');
function stealBattleCoins(effect){
 const wallet=Math.max(0,Math.floor(Number(state.player.coins)||0));
 const run=battle.inAdventure&&state.adventure?Math.max(0,Math.floor(Number(state.adventure.coins)||0)):0;
 const total=wallet+run;const rate=Math.max(0,Math.min(100,Number(effect.percent??effect.amount??0)));
 const requested=effect.stealMode==='percent'?Math.floor(total*rate/100):Math.max(0,Math.floor(Number(effect.amount)||0));
 let left=Math.min(total,requested);const fromRun=Math.min(run,left);left-=fromRun;const fromWallet=Math.min(wallet,left);
 if(fromRun)state.adventure.coins-=fromRun;state.player.coins-=fromWallet;
 if(effect.stealMode!=='instant'){battle.stolenCoins.run+=fromRun;battle.stolenCoins.wallet+=fromWallet;}
 auto();return `${battle.enemy.name||'敵'}は${fromRun+fromWallet}コインを奪った！${effect.stealMode==='instant'?'（返還なし）':''}`;
}
function returnStolenCoins(){const held=battle?.stolenCoins;if(!held)return 0;const sum=held.wallet+held.run;state.player.coins+=held.wallet;if(state.adventure)state.adventure.coins+=held.run;else state.player.coins+=held.run;held.wallet=0;held.run=0;return sum;}
function specialBattleEnd(kind,config={}){
 if(!battle||battle.ended)return;
 battle.ghostHouseActive=false;battle.ended=true;const stolen=(battle.stolenCoins?.wallet||0)+(battle.stolenCoins?.run||0);
 if(config.returnStolen===true)returnStolenCoins();
 const coins=Math.max(0,Math.floor(Number(config.rewardCoins)||0));
 if(coins){if(battle.inAdventure&&state.adventure)state.adventure.coins+=coins;else {state.player.coins+=coins;}}
 const message=config.message|| (kind==='escape'?`${battle.enemy.name||'敵'}は逃走した！`:'戦闘が終了した。');
 logBattle(`${message}${stolen&&config.returnStolen!==true?` 奪われた${stolen}コインは戻らなかった。`:''}${coins?` 報酬：${coins}コイン。`:''}`);
 battle.pendingOrder=null;auto();drawBattle();
 if(battle.inAdventure&&state.adventure){
  state.adventure.uses=battle.uses;
  setTimeout(()=>{if(!battle?.ended)return;const pending=!!state.eventBattlePending;const event=state.eventProgress;
   battle=null;state.eventBattlePending=false;musicSync();
   if(pending&&event){const st=item('events',event.id)?.steps?.[event.index];const branch=kind==='escape'?st?.onEscape:st?.onSpecial;
    if(Number.isInteger(branch))event.index=branch;else event.index++;
    auto();advanceEvent();return;
   }
   state.adventure.areaResolved=true;auto();go('adventure');
  },1100);
 }else{setTimeout(()=>{if(!battle?.ended)return;const pending=!!state.eventBattlePending;const event=state.eventProgress;battle=null;state.eventBattlePending=false;musicSync();if(pending&&event){const st=item('events',event.id)?.steps?.[event.index];const branch=kind==='escape'?st?.onEscape:st?.onSpecial;event.index=Number.isInteger(branch)?branch:event.index+1;auto();advanceEvent();}else go('home')},1100);}
}
function checkSpecialBattleEnd(phase){
 if(!battle||battle.ended)return false;const cfg=battle.enemy.specialEnd;
 // An absent/empty specialEnd must never end an ordinary battle.
 if(!cfg||cfg.enabled!==true)return false;
 const turn=Math.max(1,Math.floor(Number(cfg.turn)||1));
 let matches=false;
 if(cfg.condition==='enemy_hp')matches=battle.enemyHP<=battle.enemyMaxHP*Math.max(0,Number(cfg.threshold)||0)/100;
 else if(cfg.condition==='player_hp')matches=battle.playerHP<=battle.playerMaxHP*Math.max(0,Number(cfg.threshold)||0)/100;
 else matches=phase==='enemy'&&battle.enemyTurn>=turn;
 if(!matches)return false;
 if(cfg.condition!=='enemy_hp'&&cfg.condition!=='player_hp'&&phase!=='enemy')return false;
 if(Math.random()*100>=Math.max(0,Math.min(100,Number(cfg.chance??100))))return false;
 if(cfg.result==='victory'){endBattle(true);return true}
 if(cfg.result==='defeat'){endBattle(false);return true}
 specialBattleEnd(cfg.result==='escape'?'escape':'special',cfg);return true;
}
function endBattle(win){
 if(battle.ended)return;
 if(battle.inAdventure||TEST_MODE){achievementAdd(win?"wins":"losses");if(win&&battle.playerHP===1)achievementAdd("hpOneWin");}
 battle.ghostHouseActive=false;battle.ended=true;battle.victory=win;if(win){const finishedBattle=battle;setTimeout(()=>{if(battle===finishedBattle){battle.koHideReady=true;$('battle-enemy-art').classList.remove('enemy-hit-flash');$('battle-enemy-art').classList.add('enemy-defeated');}},760);}commonSE(win?'victory':'defeat');randomVoice(win?'victory':'defeat');musicSync();
 const returned=win?returnStolenCoins():0;
 if(battle.inAdventure && state.adventure){
  const run=state.adventure;run.hp=effective('maxHp');run.uses=battle.uses;
  if(win&&battle.enemyHP<=0&&run.scenarioId==='C007'&&!recallOriginal&&!state.eventProgress?.recall){state.flags??={};state.flags['C007:defeated:'+battle.enemy.id]=true;
  if(!equippedGuestIds().includes('G015')){
   const id=battle.enemy.id;
   if(FINAL_LEGACY_BOSSES.includes(finalBookSlot(id)))state.flags['C007:withoutMeteor:'+id]=true;
   if(id==='E124')run.withoutMeteorFirst=true;
   if(id==='E125')run.withoutMeteorSecond=true;
  }
  // Keep the battle and adventure on the same fresh pool through takeTurn's finally.
  battle.uses=run.uses={};run.pendingTrapDamage=0;
  battle.playerHP=battle.playerMaxHP;
  battle.gearRescues?.clear();
  battle.statuses=[];battle.buffs=[];battle.regens=[];
  logBattle('HPとすべての使用回数が回復した！');}
  if(win&&battle.enemyHP<=0&&!state.eventProgress?.recall){const id=String(battle.enemy.killCounterId||'').trim();const def=counterDefinitions.find(row=>row.id===id);const amount=Number(battle.enemy.killCounterAmount??1);if(def&&Number.isSafeInteger(amount)&&amount>0)changeCounter({counterId:id,scope:def.scope,operation:'add',amount});}
  if(win){const hasCoinDrop=(battle.enemy.drops||[]).some(d=>d.kind==='coins');const coinChance=hasCoinDrop?0:Math.max(0,Math.min(100,Number(battle.enemy.coinDropChance??100)));const coinDropped=Math.random()*100<coinChance;const reward=coinDropped?titleCoins(Math.max(0,Math.floor(Number(battle.enemy.coinReward??1)||0))):0;const extra=titleCoins(bonusVictoryCoins());run.coins+=reward+extra;if(!state.eventBattlePending)run.areaResolved=true;const drop=Math.max(0,Math.min(100,Number(battle.enemy.medicineDropChance??3)));const gotMedicine=Math.random()*100<Math.min(100,drop*(1+explorationBonus('dropRateBonus')/100));if(gotMedicine){state.player.medicine++;battle.rewardDrops??=[];battle.rewardDrops.push({name:'おくすり',image:commonImgSrc('assets/ui/medicine.png')});}const drops=battleDrops(battle.enemy,run);logBattle(`勝利！ ${coinDropped?`${reward}コインを獲得！`:(hasCoinDrop?"":"コインのドロップなし。")}${extra?` 追加報酬＋${extra}コイン！`:''}${gotMedicine?' おくすり×1を入手！':''}${drops.length?' ドロップ：'+drops.join('、'):''}`)}
  else logBattle('敗北…');
  auto();drawBattle();
 }else{logBattle(win?'勝利！ （単独戦闘テスト）':'敗北… （単独戦闘テスト）');drawBattle()}
}
function playerAttack(){if(blockIncoming('enemy','attack'))return;if(!hitCheck(100+accuracyBonus('self')+statusHitPenalty('self'))){typeof cqFxEmit==='function'&&cqFxEmit('enemy','neutral','MISS');logBattle('攻撃は外れた！');return}let d=battleDamage(combatStat('self','atk'),Math.max(0,combatStat('enemy','def')*(1-Math.min(100,Math.max(0,battleBonus('self','armor_pierce_percent')))/100)-battleBonus('self','armor_pierce')));d=adjustedDamage(d,'self','enemy');if(Math.random()<Math.max(0,Math.min(1,.05+(equipmentCriticalRateBonus()+battleBonus('self','crit'))/100))&&d>0){d=Math.ceil(d*1.5);typeof cqFxCritical==='function'&&cqFxCritical('self');logBattle('会心の一撃！')}if(battle.enemyGuard)d=Math.ceil(d/2);typeof cqFxHit==='function'&&cqFxHit('enemy',d,battle.enemyGuard);battle.enemyGuard=false;const dealt=Math.min(battle.enemyHP,d);recordTitleDamage(d);battle.enemyHP=Math.max(0,battle.enemyHP-d);const drain=Math.floor(dealt*Math.min(100,Math.max(0,battleBonus('self','normal_drain')))/100);if(drain>0){const before=battle.playerHP;battle.playerHP=Math.min(battle.playerMaxHP,battle.playerHP+statusHealAmount('self',drain));typeof cqFxHeal==='function'&&cqFxHeal('self',battle.playerHP-before);logBattle(`HPを${battle.playerHP-before}吸収した！`);}if(d>0){const wake=wakeOnDamage('enemy',d);if(wake)logBattle(wake)}// 武器の攻撃SEとは別チャンネルで、命中してダメージを与えた際の共通SEも再生する。
if(d>0)commonSE('damage');flashEnemy();logBattle(`攻撃！ ${d}ダメージ。`);if(battle.enemyHP>0&&dealt>0){for(const id of equippedEquipmentIds()){const row=item('equipment',id);processEffects(row,'on_attack',row?.name||'装備',true).forEach(logBattle);if(battle.enemyHP<=0)break;}}if(battle.enemyHP===0)endBattle(true)}
function enemyAttack(){if(blockIncoming('self','attack'))return;if(!hitCheck(Number(battle.enemy.accuracy??100)+accuracyBonus('enemy')+statusHitPenalty('enemy'))){typeof cqFxEmit==='function'&&cqFxEmit('self','neutral','MISS');logBattle(`${battle.enemy.name||'敵'}の攻撃は外れた！`);return}let d=battleDamage(combatStat('enemy','atk'),piercedDefense('enemy','self'));d=adjustedDamage(d,'enemy','self');if(Math.random()<(.05+battleBonus('enemy','crit')/100)&&d>0){d=Math.ceil(d*1.5);typeof cqFxCritical==='function'&&cqFxCritical('enemy');logBattle('敵の会心の一撃！')}if(battle.guard)d=Math.ceil(d/2);typeof cqFxHit==='function'&&cqFxHit('self',d,battle.guard);battle.playerHP=Math.max(0,battle.playerHP-d);if(d>0){const wake=wakeOnDamage('self',d);if(wake)logBattle(wake)}if(d>0)commonSE('damage');logBattle(`${battle.enemy.name||'敵'}の攻撃！ ${d}ダメージ。`);if(battle.playerHP===0&&!tryAutoRescue())endBattle(false)}
// コマンド選択時点で受け身系効果を有効化する（後攻でも先攻の攻撃に間に合う）。
// 攻撃など他の効果は従来どおり本人の行動順に実行する。
const PREEMPTIVE_DEFENSE=new Set(['action_immunity','damage_reduction','stat_up']);
function prepareDefensiveEffects(action){
 battle.preemptiveEffects=null;
 if(!['item','skill','guest_skill','weapon_skill'].includes(action))return;
 const row=battle.selection;
 if(!row||action!=='item'&&statusOn('self','silence'))return;
 if(battle.extraTurnGranted?.p&&onlyExtraTurn(row))return;
 const candidates=(row.effects||[]).filter(e=>(e.trigger||'on_use')==='on_use'&&e.target!=='enemy'&&(e.type==='action_immunity'||e.type==='damage_reduction'||e.type==='stat_up'&&e.stat==='def'));
 if(!candidates.length)return;
 // 行動自体の成功判定を先に一度だけ行い、後から再抽選しない。
 const successRate=Math.max(0,Math.min(100,Number(row.successRate??100)+(skillIsAttack(row)?accuracyBonus('self')+statusHitPenalty('self')+(row.weaponSkill?Number(row.accuracyBonus||0):0):0)));
 battle.preemptiveSuccess=Math.random()*100<successRate;
 battle.preemptiveEffects=new Set(candidates);
 if(battle.preemptiveSuccess){for(const effect of candidates){const msg=applyEffect(effect,row.name||row.id);if(msg)logBattle(`${row.name||row.id}：${msg}`)}}
}
// 装備中の状態異常解除アイテムは、状態異常を受けた次の自分の行動開始時に自動使用する。
// 眠り・麻痺中でも使用でき、通常の行動回数は消費しない。
function autoCleanseEquippedItems(){
 if(!battle||battle.ended||!battle.statuses.some(s=>s.target==='self'))return;
 const rows=equippedItemIds().map(id=>item('items',id)).filter(Boolean);
 for(const row of rows){
  if(row.useContext==='event'||remainingUses(row,'item')<=0)continue;
  const effects=(row.effects||[]).filter(e=>e.trigger==='auto_status'&&e.type==='cleanse'&&e.target!=='enemy');
  const applicable=effects.some(e=>battle.statuses.some(s=>s.target==='self'&&(e.cleanseType==='all'||(e.cleanseType||'poison')===s.type)));
  if(!applicable)continue;
  // 発動判定に失敗した場合も使用回数を消費する（通常使用と同じ）。
  consumeUse(row,'item');
  commonSE('skill');randomVoice('item');playSE(actionSE('item',row),row.seVolume??100);
  logBattle(`${row.name||row.id}が自動発動！`);
  const messages=[...processEffects(row,'auto_status',row.name||row.id),...processEffects(row,'on_use',row.name||row.id)];
  if(messages.length)messages.forEach(logBattle);
  else logBattle(`${row.name||row.id}は発動しなかった！`);
  if(battle.ended||!battle.statuses.some(s=>s.target==='self'))break;
 }
}
// A fast protagonist receives another independent command before the enemy can act.
async function takeTurn(action){
 if(!battle||battle.ended||battleLocked)return;
 if(['item','skill','guest_skill','weapon_skill'].includes(action)&&blockedRoundSkill(battle.selection))return;
 battleLocked=true;
 // 防御は素早さに関係なくコマンド確定時から有効。
 if(action==='defend')battle.guard=true;
 prepareDefensiveEffects(action);
 if(!battle.pendingOrder){
  autoCleanseEquippedItems();for(const msg of tickRegens('self'))logBattle(msg);
  for(const msg of tickRegens('enemy'))logBattle(msg);
  for(const id of equippedEquipmentIds()){const row=item('equipment',id);processEffects(row,'turn_start',row?.name||'装備',true).forEach(logBattle);if(endCheck())break;}
  if(!battle.ended)for(const row of [...equippedSkillChoices(),...weaponSkillChoices()].filter(x=>x.skillType==='passive')){processEffects(row,'turn_start',row.name).forEach(logBattle);if(endCheck())break;}
  if(!battle.ended)doGuestTurnStart();if(endCheck()){battleLocked=false;drawBattle();return;}
  battle.enemyTurn++;battle.enemyScheduledThisRound=false;
  const pspd=combatStat('self','spd'),espd=combatStat('enemy','spd');
  const pfirst=pspd===espd?Math.random()<.5:pspd>espd;
  const pcount=pspd>=espd*2&&pspd>0?2:1,ecount=espd>=pspd*2&&espd>0?2:1;
  battle.pendingOrder=pfirst?[...Array(pcount).fill('p'),...Array(ecount).fill('e')]:[...Array(ecount).fill('e'),...Array(pcount).fill('p')];
  battle.extraTurnGranted={p:false,e:false};
 }
 try{
  let acted=false;
  while(battle?.pendingOrder?.length&&!battle.ended){
   const who=battle.pendingOrder.shift();

   await pauseBattle(BATTLE_DELAY.between);
   const sleeping=statusOn(who==='p'?'self':'enemy','sleep');
   const paralysis=battle.statuses.find(x=>x.target===(who==='p'?'self':'enemy')&&x.type==='paralysis');
   if(who==='e'&&battle.ghostHouseActive){
    const scripted=(battle.enemy.actionPatterns||[]).some(p=>['escape','force_end'].includes(p.type)&&((p.schedule==='fixed'&&Number(p.turn)===battle.enemyTurn)||(p.schedule==='periodic'&&battle.enemyTurn>=Number(p.turn)&&(battle.enemyTurn-Number(p.turn))%Math.max(1,Number(p.interval)||1)===0)));
    const scheduled=scripted&&!battle.enemyScheduledThisRound?scheduledEnemyMove():null;
    if(scheduled&&!scheduled.preparing&&['escape','force_end'].includes(scheduled.move?.type))await doEnemyAction(scheduled);
    else {if(checkSpecialBattleEnd('enemy'))break;logBattle((battle.enemy?.name||'敵')+'はゴーストハウスで動けない！');}
   }else if(sleeping){logBattle(`${who==='p'?'前田ノカ':(battle.enemy?.name||'敵')}は眠っていて動けない！`);if(who==='p')acted=true;}
   else if(paralysis&&Math.random()*100<paralysis.skipChance){logBattle(`${who==='p'?'前田ノカ':'敵'}は麻痺で動けない！`);if(who==='p')acted=true;}
   else if(statusOn(who==='p'?'self':'enemy','confusion')&&Math.random()*100<Math.min(100,battle.statuses.find(x=>x.target===(who==='p'?'self':'enemy')&&x.type==='confusion').amount)){
    const side=who==='p'?'self':'enemy';const damage=battleDamage(combatStat(side,'atk'),combatStat(side,'def'));
    if(who==='p'){acted=true;battle.playerHP=Math.max(0,battle.playerHP-damage);}else{recordTitleDamage(damage);battle.enemyHP=Math.max(0,battle.enemyHP-damage);if(damage)flashEnemy();}
    typeof cqFxHit==='function'&&cqFxHit(side,damage,false,true);if(commonAssets.se?.confusionSelfAttack?.path)commonSE('confusionSelfAttack');else if(damage)commonSE('damage');logBattle(`${who==='p'?'前田ノカ':battle.enemy.name||'敵'}は混乱して自分を攻撃した！ ${damage}ダメージ！`);
   }else if(who==='p'){
    if(acted){battle.pendingOrder.unshift('p');break;}
    acted=true;
    await doPlayerAction(action);
    if(!battle.ended){for(const id of equippedEquipmentIds()){const row=item('equipment',id);processEffects(row,'after_player_action',row?.name||'装備',true).forEach(logBattle);if(endCheck())break;}if(!battle.ended)await doGuestSupport();}
   }else await doEnemyAction();
   if(battle.ended)break;
   if(checkSpecialBattleEnd('hp'))break;
   await pauseBattle(BATTLE_DELAY.result);
   endCheck();
   // Do not auto-attack on a second action: return to command selection.
   if(who==='p'&&action==='defend'){battle.pendingOrder=battle.pendingOrder.filter(x=>x!=='p')}
   if(who==='p'&&battle.pendingOrder[0]==='p'&&!battle.ended){
    logBattle('追加行動！ コマンドを選択してください。');
    break;
   }
  }
  if(battle&&!battle.ended&&!battle.pendingOrder.length){for(const target of ['self','enemy'])tickStatuses(target).forEach(logBattle);endCheck();battle.preemptiveEffects=null;delete battle.preemptiveSuccess;battle.guard=false;battle.enemyGuard=false;battle.pendingOrder=null;battle.ghostHouseActive=false;battle.extraTurnGranted={p:false,e:false}}
 }finally{
  if(battle){battle.preemptiveEffects=null;delete battle.preemptiveSuccess;}
  battleLocked=false;
  if(battle?.inAdventure&&state.adventure){state.adventure.hp=effective('maxHp');state.adventure.uses=battle.uses;auto()}
  drawBattle();if(battle?.ended)showBattleContinue(battle);
 }
}

/* Stage 18: data-driven event sequence. Step JSON is edited in Editor. */
// Stage 77: initial loadout and repeatable events, kept independent from existing saves.
function applyInitialLoadout(){const initial=commonAssets.initialLoadout||{};for(const key of ['coins','medicine'])state.player[key]=Math.max(0,Math.floor(Number(initial[key])||0));for(const kind of ['equipment','items','guests','skills'])for(const id of (initial[kind]||[])){if(item(kind,id)&&!state.inventory[kind].includes(id))state.inventory[kind].push(id)}for(const [slot,id] of Object.entries(initial.equipped||{})){if(slot in state.equipped&&typeof state.equipped[slot]!=='object'&&state.inventory[{equipment:'equipment',equipment2:'equipment',item:'items',item2:'items',guest:'guests',guest2:'guests'}[slot]]?.includes(id))state.equipped[slot]=id}auto()}
function restoreEventSkillUses(st){
 if(!state?.adventure||state.eventProgress?.recall)return [];
 const uses=state.adventure.uses??={};
 const rows=[...(state.inventory.skills||[]).map(id=>({row:item('skills',id),kind:'skill',baseId:id})),...weaponSkillChoices().map(row=>({row,kind:'weapon_skill',baseId:row.id.split('-').pop()})),...guestManualChoices().map(row=>({row,kind:'guest_skill',baseId:null}))];
 const restored=[],seen=new Set();
 for(const {row,kind,baseId} of rows){
  if(!row||row.skillType==='passive'||(st.target==='specified'&&baseId!==st.skillId))continue;
  const key=kind+':'+row.id,max=Math.floor(Number(row.usesPerAdventure??1));
  if(seen.has(key)||!Number.isFinite(max)||max<=0||!Object.prototype.hasOwnProperty.call(uses,key))continue;
  seen.add(key);const old=Number(uses[key]);if(!Number.isFinite(old)||old<0||old>=max)continue;
  const amount=st.mode==='full'?max:Math.max(0,Math.floor(Number(st.amount)||0));
  const next=Math.min(max,old+amount);if(next<=old)continue;
  uses[key]=next;restored.push(`${row.name||row.id}：${old} → ${next} 回`);
 }
 return restored;
}
function eventUses(){if(!state.adventure)return state.eventUses??={};return state.adventure.uses??={}}
function eventItemRemaining(row){const uses=eventUses();return uses['item:'+row.id]??Math.max(0,Math.floor(Number(row.usesPerAdventure??1)))}
function spendEventItem(row){const uses=eventUses();uses['item:'+row.id]=eventItemRemaining(row)-1;auto()}
function eventPayment(cost){if(!cost)return true;const coins=Math.max(0,Math.floor(Number(cost.coins)||0)),medicine=Math.max(0,Math.floor(Number(cost.medicine)||0));if(state.player.coins<coins||state.player.medicine<medicine)return false;const row=cost.itemId?item('items',cost.itemId):null;if(cost.itemId&&(!row||!equippedItemIds().includes(row.id)||eventItemRemaining(row)<Math.max(1,Number(cost.itemUses)||1)))return false;state.player.coins-=coins;state.player.medicine-=medicine;achievementAdd("medicine",medicine);if(row)for(let i=0;i<Math.max(1,Number(cost.itemUses)||1);i++)spendEventItem(row);auto();update();return true}
function eventRandomReward(step,done,chestText=''){
 const candidates=(Array.isArray(step.rewards)?step.rewards:[]).filter(r=>{
  if(!Number.isFinite(Number(r.weight))||Number(r.weight)<=0)return false;
  if(r.kind==='coin')return Number(r.amount)>0;
  if(!['items','equipment'].includes(r.kind)||!item(r.kind,r.id))return false;
  return !state.inventory[r.kind]?.includes(r.id);
 });
 let total=candidates.reduce((n,r)=>n+Number(r.weight),0);
 if(!total){notice([chestText,step.emptyText||'何も見つからなかった……。'].filter(Boolean).join(' '),3200);done();return}
 let roll=Math.random()*total,selected=candidates[candidates.length-1];for(const r of candidates){roll-=Number(r.weight);if(roll<0){selected=r;break}}
 if(selected.kind==='coin'){
  const amount=titleCoins(Math.max(1,Math.floor(Number(selected.amount)||1)));state.player.coins+=amount;achievementAdd("coins",amount);auto();update();eventRewardPopup('GIVE_COIN',{amount,chestText},done);return;
 }
 const type=selected.kind==='items'?'GIVE_ITEM':'GIVE_EQUIPMENT';
 if(eventStepGrant(selected.kind,selected.id)){auto();update();eventRewardPopup(type,{id:selected.id,chestText},done)}else{notice([chestText,step.emptyText||'何も見つからなかった……。'].filter(Boolean).join(' '),3200);done()}
}
function treasureEvent(step,progress){
 const rank=Math.max(0,Math.min(4,Math.floor(Number(step.keyRank)||0)));
 const artKey=['chestNoKey','chestC','chestB','chestA','chestS'][rank];
 const keys=rank?equippedItemIds().map(id=>item('items',id)).filter(x=>x&&Number(x.keyRank)>=rank&&eventItemRemaining(x)>0):[];
 const shade=document.createElement('div');shade.className='cq-treasure-overlay';
 const card=document.createElement('div');card.className='cq-treasure-card';shade.append(card);
 const heading=document.createElement('h3');heading.textContent=step.foundText||'宝箱を発見した！';card.append(heading);
 const src=commonAssets.images?.[artKey];if(src){const img=document.createElement('img');img.src=cqImageUrl(src);img.alt='宝箱';img.className='cq-treasure-image';card.append(img)}
 const info=document.createElement('p');info.textContent=rank&&!keys.length?'対応する鍵を持っていない。':'開けますか？';card.append(info);
 const buttons=document.createElement('div');buttons.className='cq-treasure-buttons';card.append(buttons);
 const button=(label,fn)=>{const b=document.createElement('button');b.type='button';b.className='btn';b.textContent=label;b.onclick=fn;buttons.append(b);return b};
 const close=()=>shade.remove();
 const skip=()=>{close();progress.skippedTreasure=true;progress.index=item('events',progress.id)?.steps?.length||0;notice('宝箱を開けずに先へ進んだ。',1800);auto();advanceEvent()};
 const open=(key)=>{close();achievementAdd("chests");if(key)spendEventItem(key);commonSE('chestOpen');const notes=[step.openText||'宝箱を開けた！'];
  const sources=[['equipment',equippedEquipmentIds()],['items',equippedItemIds()],['guests',equippedGuestIds()]];let disarm=equippedSkillChoices().filter(r=>r.skillType==='passive').flatMap(r=>r.effects||[]).filter(e=>e.type==='trapDisarm'&&e.trigger==='passive').reduce((n,e)=>n+(Number(e.amount)||0),0),resist=0;for(const [kind,ids] of sources)for(const id of ids){const row=kind==='guests'?guestStats(item(kind,id)):item(kind,id);disarm+=Number(row?.trapDisarm)||0;resist+=Number(row?.trapResist)||0}
  const chance=Math.max(0,Math.min(100,disarm-Math.max(0,Number(step.trapDifficulty)||0)));
  const trap=Number(step.trapChance)>0;
  if(trap&&Math.random()*100<chance)notes.push('宝箱の罠を解除した！');else if(trap&&Math.random()*100<Math.max(0,Math.min(100,Number(step.trapChance)||0))){commonSE('chestTrap');if(Math.random()*100<Math.min(100,resist))notes.push('罠耐性で被害を防いだ！');else{const damage=Math.max(0,Math.floor((Number(step.trapDamage)||0)*(1-Math.min(100,Math.max(0,itemPassiveAmount("trap_damage_cut")))/100)));if(state.adventure){state.adventure.pendingTrapDamage=safeCount(state.adventure.pendingTrapDamage)+damage;notes.push(`罠が発動！ 次の戦闘開始時に${damage}ダメージを受けた状態になる。`)}else{notes.push('罠が発動！！　ダメージ！')}}}
  const proceed=()=>{if(Number.isInteger(step.onSuccess))progress.index=step.onSuccess;auto();advanceEvent()};if(Array.isArray(step.rewards)&&step.rewards.length)eventRandomReward(step,proceed,notes.join('\n'));else{notice(notes.join(' '),3000);proceed()}};
 if(!rank)button('開ける',()=>open(null));else if(keys.length===1)button('鍵を使って開ける',()=>open(keys[0]));else for(const key of keys)button(key.name+'で開ける',()=>open(key));
 button('見送る',skip);$('stage').append(shade);commonSE('chestFound');randomVoice('chest');return false;
}
function eventStepGrant(kind,id){const row=item(kind,id);if(!row||state.inventory[kind]?.includes(id))return false;if(kind==='items'&&(row.bookmark||catalog.scenarios.some(c=>c.unlock?.type==='bookmark'&&c.unlock.itemId===id)))return grantBookmark(row);state.inventory[kind].push(id);return true}
function runEvent(eventId,opts={}){if(state?.eventProgress)return false;novelResetHistory();$('novel-stage-art').replaceChildren();novelRestoreStandsAfterBattle=false;if(state)state.eventBattlePendingPortrait=false;clearEventStepImage();restoreEventBgm(true);const ev=item('events',eventId);if(!ev||!Array.isArray(ev.steps)||!ev.steps.length)return false;if(!eventAvailable(eventId))return false;state.flags??={};state.flags['event-viewed:'+eventId]=true;state.eventProgress={id:eventId,index:0,returnTo:opts.returnTo||'adventure',areaEvent:!!opts.areaEvent,guestChain:!!opts.guestChain,scenarioId:opts.areaEvent?state.adventure?.scenarioId:null,areaIndex:opts.areaEvent?state.adventure?.area:null};auto();advanceEvent();return true}
// Stage 34: typed flag comparisons; old equals:true/false remains compatible.
// These built-in condition keys are derived from save data, not event flags.
function eventConditionValue(key){
 switch(key){
  case '@sub:normal':
   return ['C001','C002','C003','C004','C005','C006'].filter(id=>Number(state.scenarios?.[id]?.difficulties?.NORMAL?.clears)>0).length;
  case '@sub:spd':return effective('spd');
  case '@sub:items':{
   const known=new Set([...(state.collectionBook?.items||[]),...(state.inventory?.items||[])]);
   return (catalog.items||[]).filter(row=>known.has(row.id)).length;
  }
  case '@sub:bond':
   return (catalog.guests||[]).filter(row=>state.inventory?.guests?.includes(row.id)&&Number(state.guestAffection?.[row.id])>=20).length;
  default:return state.flags?.[key];
 }
}
function flagMatches(actual,step){
 const expected=step.equals??true,operator=step.operator||'eq';
 if(operator==='exists')return actual!==undefined;
 if(operator==='not_exists')return actual===undefined;
 if(operator==='eq')return actual===expected;
 if(operator==='ne')return actual!==expected;
 if(!['gt','gte','lt','lte'].includes(operator))return false;
 if(actual===undefined||actual===null||typeof actual==='boolean'||typeof expected==='boolean')return false;
 if(String(actual).trim()===''||String(expected).trim()==='')return false;
 const a=Number(actual),b=Number(expected);
 if(!Number.isFinite(a)||!Number.isFinite(b))return false;
 return operator==='gt'?a>b:operator==='gte'?a>=b:operator==='lt'?a<b:a<=b;
}
// Stage 79: named event counters. Scenario values are reset on each new adventure.
function counterStore(scope){
 state.counters??={save:{},scenario:{}};
 state.counters.save??={};state.counters.scenario??={};
 return scope==='scenario'?state.counters.scenario:state.counters.save;
}
function counterValue(id,scope){return Number(counterStore(scope)[id]??(typeof counterDefinitions!=='undefined'?counterDefinitions:[]).find(x=>x.id===id&&x.scope===(scope==='scenario'?'scenario':'save'))?.initial??0)}
function changeCounter(step){
 const id=String(step.counterId||'').trim();if(!id)return;
 const store=counterStore(step.scope);
 const amount=Number(step.amount??1);if(!Number.isFinite(amount))return;
 const current=counterValue(id,step.scope);
 const op=step.operation||'add';
 const next=op==='set'?amount:op==='subtract'?current-amount:current+amount;
 store[id]=Math.max(0,Math.floor(next));auto();
}
function checkCounter(step){
 const actual=counterValue(String(step.counterId||''),step.scope);
 return flagMatches(actual,{operator:step.operator||'gte',equals:Number(step.value??1)});
}
// Stage 85: independent weighted draws and persistent without-replacement draws.
// Draw pools are stored separately from event counters, so re-encountering an event
// does not silently reset a partially used deck.
function eventDrawStore(scope){
 state.eventDrawPools??={save:{},scenario:{}};
 state.eventDrawPools.save??={};state.eventDrawPools.scenario??={};
 return scope==='scenario'?state.eventDrawPools.scenario:state.eventDrawPools.save;
}
function eventRandomBranch(step,progress){
 const outcomes=Array.isArray(step.outcomes)?step.outcomes:[];
 const valid=outcomes.filter(x=>Number.isSafeInteger(Number(x.weight))&&Number(x.weight)>0&&Number.isInteger(x.next));
 const total=valid.reduce((n,x)=>n+Number(x.weight),0);
 if(!total||!Number.isSafeInteger(total)){notice('乱数分岐の設定が不正です。');return false}
 let roll=Math.floor(Math.random()*total),chosen=valid[valid.length-1];
 for(const row of valid){roll-=Number(row.weight);if(roll<0){chosen=row;break}}
 progress.index=chosen.next;auto();return true;
}
function eventDrawBranch(step,progress){
 const id=String(step.poolId||'').trim();
 const outcomes=Array.isArray(step.outcomes)?step.outcomes:[];
 const valid=outcomes.filter(x=>Number.isSafeInteger(Number(x.weight))&&Number(x.weight)>0&&Number.isInteger(x.next));
 const total=valid.reduce((n,x)=>n+Number(x.weight),0);
 if(!id||!total||!Number.isSafeInteger(total)){notice('くじ引きの設定が不正です。');return false}
 const store=eventDrawStore(step.scope),key=progress.id+':'+id;
 const signature=JSON.stringify(valid.map(x=>[x.weight,x.next]));
 let pool=store[key];
 if(!pool||pool.signature!==signature||!Array.isArray(pool.remaining)||pool.remaining.length!==valid.length){pool={signature,remaining:valid.map(x=>Number(x.weight))};store[key]=pool}
 let left=pool.remaining.reduce((n,x)=>n+x,0);
 if(left<=0){
  if(step.onEmpty==='stop'){if(Number.isInteger(step.emptyNext)){progress.index=step.emptyNext;return true}notice('くじはすべて引き終えました。');return false}
  pool.remaining=valid.map(x=>Number(x.weight));left=total;
 }
 let roll=Math.floor(Math.random()*left),selected=valid.length-1;
 for(let i=0;i<valid.length;i++){roll-=pool.remaining[i];if(roll<0){selected=i;break}}
 pool.remaining[selected]--;progress.index=valid[selected].next;auto();return true;
}
function highLowCardLabel(value){return ['','A','2','3','4','5','6','7','8','9','10','J','Q','K'][value]||'?'}
function highLowCardImage(value){const key='highLowCard'+value;const path=commonAssets.images?.[key];return path?cqImageUrl(path):''}
function playHighLow(step,progress){
 const stepIndex=progress.index-1,key='highlow:'+progress.id+':'+stepIndex;
 progress.highLowPlayed??={};
 if(progress.highLowPlayed[key]){if(Number.isInteger(step.onPlayed))progress.index=step.onPlayed;return true}
 const make=(tag,cls='',label='')=>{const el=document.createElement(tag);el.className=cls;if(label)el.textContent=label;return el};
 const layer=make('div','highlow-overlay');layer.setAttribute('role','dialog');layer.setAttribute('aria-modal','true');
 const panel=make('section','highlow-panel');layer.append(panel);
 const header=make('header','highlow-header');panel.append(header);
 const heading=make('h2','','ハイ＆ロー');heading.id='highlow-heading';header.append(heading);layer.setAttribute('aria-labelledby',heading.id);
 const balance=make('p','highlow-balance');header.append(balance);
 const table=make('div','highlow-table');panel.append(table);
 const footer=make('footer','highlow-footer');panel.append(footer);
 const info=make('p','highlow-message');info.setAttribute('aria-live','polite');footer.append(info);
 const controls=make('div','highlow-controls');footer.append(controls);
 const wagerLabel=make('label','highlow-wager','賭けるコイン');const wager=make('input');wager.type='number';wager.min='1';wager.step='1';wagerLabel.append(wager);controls.append(wagerLabel);
 const limit=Number.isSafeInteger(step.maxWager)&&step.maxWager>0?step.maxWager:Infinity;
 const btn=(label,cls='')=>{const b=make('button',cls,label);b.type='button';controls.append(b);return b};
 const start=btn('カードを引く','highlow-main');
 const high=btn('▲ HIGH','highlow-main');
 const low=btn('▼ LOW','highlow-main');
 const leave=btn('見送る','highlow-leave');
 const backdrop=String(step.background||activeEventBackground()||'');
 if(backdrop)layer.style.backgroundImage='linear-gradient(180deg,#100c20aa 0%,#100c2030 32%,#100c2030 55%,#100c20ec 100%),url('+JSON.stringify(cqImageUrl(backdrop))+')';
 document.body.append(layer);
 progress.highLowOffers??={};
 const pending=progress.highLowOffers[key];
 let first=Number.isInteger(pending?.first)&&pending.first>=2&&pending.first<=12?pending.first:0;
 let amount=first?pending.amount:0,finished=false,closed=false;
 function showBalance(){balance.textContent='所持コイン：'+state.player.coins}
 function setMode(mode){const ready=mode==='ready',drawn=mode==='drawn';wagerLabel.hidden=start.hidden=!ready;high.hidden=low.hidden=!drawn;leave.hidden=drawn}
 function card(value,caption,hidden=false){
  const slot=make('div','highlow-slot');const el=make('div','highlow-card'+(hidden?' highlow-back':''));
  el.append(make('span','highlow-rank',hidden?'✦':highLowCardLabel(value)));
  if(!hidden){const src=highLowCardImage(value);if(src){const im=make('img');im.alt=highLowCardLabel(value);im.onload=()=>el.classList.add('has-art');im.onerror=()=>im.remove();im.src=src;el.append(im)}}
  slot.append(el,make('span','highlow-caption',caption));return slot
 }
 function show(left,right){table.replaceChildren(card(left,'基準カード',!left),card(right||0,'次のカード',!right))}
 function close(){
  if(closed)return;closed=true;layer.remove();
  if(state?.eventProgress===progress){auto();update();advanceEvent()}
 }
 function chooseMode(){setMode('drawn');show(first);info.textContent='次は上か、下か。賭けるコイン：'+amount;high.focus()}
 function skip(){
  if(first||finished||closed||state?.eventProgress!==progress)return;
  delete progress.highLowOffers[key];
  progress.index=Number.isInteger(step.onSkip)?step.onSkip:stepIndex+1;close()
 }
 leave.onclick=()=>{if(finished)close();else skip()};
 layer.addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(finished)close();else skip()}
  if(e.key==='Tab'){const targets=[...controls.querySelectorAll('button,input')].filter(el=>!el.disabled&&!el.closest('[hidden]'));const a=targets[0],b=targets.at(-1);if(e.shiftKey&&document.activeElement===a){e.preventDefault();b?.focus()}else if(!e.shiftKey&&document.activeElement===b){e.preventDefault();a?.focus()}}
 });
 start.onclick=()=>{
  if(first||finished||closed||state?.eventProgress!==progress)return;
  const raw=wager.value.trim(),n=Number(raw),cap=Math.min(limit,state.player.coins);
  if(!/^\d+$/.test(raw)||!Number.isSafeInteger(n)||n<1||n>cap){info.textContent='1〜'+cap+'コインの範囲で指定してください。';return}
  amount=n;first=2+Math.floor(Math.random()*11);
  progress.highLowOffers[key]={first,amount};
  // advanceEvent has already reset the cursor to the pending HIGH_LOW step.
  auto();chooseMode()
 };
 function decide(pick){
  if(finished||closed||!first||state?.eventProgress!==progress)return;
  const n=Math.floor(Math.random()*12)+1,second=n>=first?n+1:n;
  const win=pick==='H'?second>first:second<first;
  const multiplier=Math.max(1,Number(step.multiplier)||2);
  const profit=win?Math.floor(amount*(multiplier-1)):-amount;
  finished=true;state.player.coins=Math.max(0,state.player.coins+profit);progress.highLowPlayed[key]=true;delete progress.highLowOffers[key];
  const counter=win?step.winCounterId:step.loseCounterId;if(counter)changeCounter({counterId:counter,scope:win?step.winCounterScope:step.loseCounterScope,operation:'add',amount:1});
  const jump=win?step.onWin:step.onLose;progress.index=Number.isInteger(jump)?jump:stepIndex+1;auto();
  show(first,second);table.classList.add('highlow-reveal');panel.dataset.result=win?'win':'lose';showBalance();
  info.textContent=(win?'勝利！':'敗北')+'　'+(profit>=0?'+':'−')+Math.abs(profit)+'コイン';
  setMode('result');leave.textContent='結果を確認して進む';leave.focus()
 }
 high.onclick=()=>decide('H');low.onclick=()=>decide('L');
 showBalance();
 if(first&&Number.isSafeInteger(amount)&&amount>=1&&amount<=state.player.coins){chooseMode()}
 else{
  first=0;amount=0;delete progress.highLowOffers[key];setMode('ready');show(0);
  const cap=Math.min(limit,state.player.coins);wager.max=String(cap);wager.value=String(Math.min(5,cap));
  info.textContent=cap<1?'コインがないので、この勝負は見送れます。':'1〜'+cap+'コインで一発勝負。同じ数字は出ません。';
  wager.disabled=start.disabled=cap<1;(cap<1?leave:wager).focus()
 }
 return false
}

// イベント画像は背景と立ち絵の間に表示し、手順をまたいで保持する。
function clearEventStepImage(immediate=false){
 const layers=[...document.querySelectorAll('.event-step-image-overlay')];
 $('stage')?.classList.remove('event-image-visible');
 for(const layer of layers){
  if(immediate){layer.remove();continue}
  layer.classList.add('event-step-image-leaving');
  layer.style.pointerEvents='none';layer.removeAttribute('tabindex');
  setTimeout(()=>layer.remove(),650);
 }
}
// Remove event novel stands by their displayed position. Noka's portrait is separate.
function clearEventNovelStands(target){
 const stage=$('novel-stage-art');if(!stage)return;
 const positions=target==='stands'?['left','center','right']:[target];
 for(const slot of [...stage.querySelectorAll('.novel-stand')]){
  if(positions.includes(slot.dataset.position))slot.remove();
 }
}
function showEventStepImage(step,progress){
 if((step.imageAction||'show')==='hide'){clearEventStepImage(true);return false}
 clearEventStepImage(true);
 // 画像だけの手順でもノベル画面を開く。以前は非表示画面内に
 // 画像が生成され、クリック後にイベントが終わるとホームへ戻っていた。
 if(screen!=='novel'){
  $('novel-stage-art').replaceChildren();
  applyEventBackground();
  go('novel');
 }
 const stage=$('stage'),novel=$('novel');
 const overlay=document.createElement('div');overlay.className='event-step-image-overlay';overlay.setAttribute('aria-label','イベント画像');
 const picture=document.createElement('img');picture.className='event-step-image';picture.alt='イベント画像';picture.src=String(step.path||'');picture.style.transform=`translate(calc(-50% + ${Number(step.x)||0}px),calc(-50% + ${Number(step.y)||0}px)) scale(${Math.max(.25,Math.min(2.5,(Number(step.scale)||100)/100))})`;
 overlay.append(picture);novel.append(overlay);stage.classList.add('event-image-visible');
 requestAnimationFrame(()=>requestAnimationFrame(()=>overlay.classList.add('event-step-image-shown')));
 let finished=false,timer=null,hint=null;
  // The image is deliberately behind dialogue/portraits. Their click handlers
  // would otherwise advance the PREVIOUS NOVEL (and finish the event) instead
  // of advancing this image step. Intercept the click in capture phase.
  const interceptImageInput=e=>{
   if(e.target.closest?.("#novel-auto"))return;
   if(finished||state?.eventProgress!==progress||!overlay.isConnected){removeImageInput();return}
   if(e.type==='keydown'&&!['Enter',' '].includes(e.key))return;
   e.preventDefault();e.stopImmediatePropagation();
   if((step.advance||'click')!=='auto')done();
  };
  novel.addEventListener('click',interceptImageInput,true);
  novel.addEventListener('keydown',interceptImageInput,true);
  const removeImageInput=()=>{
   novel.removeEventListener('click',interceptImageInput,true);
   novel.removeEventListener('keydown',interceptImageInput,true);
  };
 // Screen transitions are asynchronous. Never consume the image click while the
 // novel screen is still queued: otherwise the next NOVEL step can be skipped.
 const done=()=>{
  if(finished||state?.eventProgress!==progress||screen!=='novel'||busy)return;
  finished=true;if(timer!==null)clearTimeout(timer);
   removeImageInput();
  overlay.style.pointerEvents='none';overlay.removeAttribute('tabindex');hint?.remove();
  // Advance on the next task, after the image's click/keydown dispatch has ended.
  setTimeout(()=>{if(state?.eventProgress===progress){auto();advanceEvent()}},0);
 };
 const activate=()=>{
  if(finished||state?.eventProgress!==progress||!overlay.isConnected)return;
  if(screen!=='novel'||busy){setTimeout(activate,50);return}
  if((step.advance||'click')==='auto')timer=setTimeout(done,Math.max(100,Math.min(3600000,Number(step.seconds||3)*1000)));
  else{
   overlay.tabIndex=0;
   hint=document.createElement('span');hint.className='event-step-image-hint';hint.textContent='クリックして次へ ▼';overlay.append(hint);
   overlay.focus({preventScroll:true});
  }
 };
 overlay.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();if((step.advance||'click')!=='auto')done()});
 overlay.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();if((step.advance||'click')!=='auto')done()}});
 activate();
 picture.onerror=()=>{notice('イベント画像を読み込めませんでした');done();clearEventStepImage(true)};
 return true;
}
// Event-only full-screen fade. A separate overlay avoids changing the screen transition fade.
let eventDarkWaitToken=0;
function clearEventDarkWait(){
 eventDarkWaitToken++;
 document.querySelectorAll('.event-dark-wait-overlay').forEach(layer=>layer.remove());
}
function runEventDarkWait(step,progress){
 clearEventDarkWait();
 const token=eventDarkWaitToken;
 const seconds=(value,fallback)=>Math.max(0,Math.min(60,Number.isFinite(Number(value))?Number(value):fallback));
 const fadeOut=seconds(step.fadeOutSeconds,0.5)*1000;
 const hold=seconds(step.holdSeconds,2)*1000;
 const fadeIn=seconds(step.fadeInSeconds,0.5)*1000;
 const overlay=document.createElement('div');
 overlay.className='event-dark-wait-overlay';
 overlay.style.opacity='0';
 overlay.style.transition='none';
 overlay.setAttribute('aria-hidden','true');
 document.getElementById('stage').append(overlay);
 const valid=()=>eventDarkWaitToken===token&&state?.eventProgress===progress;
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 (async()=>{
  // Commit the initial transparent state before animating.
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  if(!valid())return;
  overlay.style.transition=`opacity ${fadeOut}ms linear`;
  overlay.style.opacity='1';
  await wait(fadeOut);
  if(!valid())return;
  if(step.revealBackground){progress.backgroundOverride=step.revealBackground;applyEventBackground()}
  await wait(hold);
  if(!valid())return;
  overlay.style.transition=`opacity ${fadeIn}ms linear`;
  overlay.style.opacity='0';
  await wait(fadeIn);
  if(!valid())return;
  overlay.remove();
  advanceEvent();
 })();
}
// Event visual effects: isolated from scene transition effects.
let eventVisualFxToken=0;
function runEventVisualFx(step,progress){
 const token=++eventVisualFxToken,stage=document.getElementById('stage');
 if(!stage){advanceEvent();return}
 const clamp=(v,f,max)=>Math.max(0,Math.min(max,Number.isFinite(Number(v))?Number(v):f));
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const valid=()=>eventVisualFxToken===token&&state?.eventProgress===progress;
 const flashes=[];let animation=null;
 const flash=async(prefix='')=>{
  const color=String(step[prefix+'Color']||'#ffffff');
  const safeColor=/^#[0-9a-fA-F]{6}$/.test(color)?color:'#ffffff';
  const opacity=clamp(step[prefix+'Opacity'],80,100)/100;
  const on=clamp(step[prefix+'OnSeconds'],0.1,60)*1000;
  const off=clamp(step[prefix+'OffSeconds'],0.3,60)*1000;
  const count=Math.floor(clamp(step[prefix+'Count'],1,10));
  const overlay=document.createElement('div');overlay.className='event-color-flash-overlay';overlay.style.backgroundColor=safeColor;stage.append(overlay);flashes.push(overlay);
  for(let i=0;i<count&&valid();i++){
   overlay.style.opacity=String(opacity);await sleep(on);if(!valid())break;
   overlay.style.transition=`opacity ${off}ms linear`;overlay.style.opacity='0';await sleep(off);
   overlay.style.transition='none';
  }
 };
 (async()=>{
  try{
   if(step.type==='COLOR_FLASH')await flash();
   else{
    const duration=clamp(step.seconds,0.5,60)*1000;
    const strength=clamp(step.strength,10,40);
    const direction=['horizontal','vertical','all'].includes(step.direction)?step.direction:'all';
    const interval=step.speed==='slow'?100:step.speed==='normal'?65:35;
    const frames=[];
    for(let t=0;t<duration;t+=interval){const a=(t/interval)*2.399963;const decay=1-t/Math.max(1,duration);const x=direction==='vertical'?0:Math.cos(a)*strength*decay;const y=direction==='horizontal'?0:Math.sin(a)*strength*decay;frames.push({transform:`translate(${x.toFixed(2)}px,${y.toFixed(2)}px)`,offset:t/Math.max(1,duration)})}
    frames.push({transform:'translate(0px,0px)',offset:1});
    animation=stage.animate(frames,{duration:Math.max(1,duration),iterations:1,easing:'linear'});
    if(step.flashEnabled)await Promise.all([animation.finished.catch(()=>{}),flash('flash')]);
    else await animation.finished.catch(()=>{});
   }
  }finally{
   flashes.forEach(el=>el.remove());if(animation)animation.cancel();
   if(valid())advanceEvent();
  }
 })();
}
function advanceEvent(){const progress=state?.eventProgress;if(!progress)return;const ev=item('events',progress.id);if(!ev){clearEventStepImage();state.eventProgress=null;restoreEventBgm();auto();return}const steps=ev.steps||[];let safety=0;while(state.eventProgress&&progress.index<steps.length&&safety++<200){const st=steps[progress.index++],type=String(st.type||'').toUpperCase();auto();if(progress.recall){if(type==='BATTLE'){if(Number.isInteger(st.onWin))progress.index=st.onWin;continue}if(type==='EVENT_END'||type==='SCENARIO_CLEAR'){finishRecall();return}if(type==='PAY'){if(Number.isInteger(st.onSuccess))progress.index=st.onSuccess;continue}if(!['CHANGE_BACKGROUND','NOVEL','SHOW_IMAGE','PLAY_SE','CHANGE_BGM','DARK_WAIT','COLOR_FLASH','SCREEN_SHAKE','WAIT','JUMP_EVENT','RANDOM_BRANCH','DRAW_BRANCH','CHECK_CONDITION','COUNTER_CHECK','COUNTER_CHANGE','SET_FLAG'].includes(type))continue;}if(type==='JUMP_EVENT'){const destination=Number(st.next);if(!Number.isInteger(st.next)||destination<0||destination>=steps.length){notice('ジャンプ先の手順が見つかりません。');progress.index--;auto();return}progress.jumpCount=(progress.jumpCount||0)+1;if(progress.jumpCount>50){notice('イベント内ジャンプ回数の上限に達しました。');if(progress.recall){finishRecall();return}state.eventProgress=null;restoreEventBgm();auto();go(progress.returnTo||'adventure');return}progress.index=destination;auto();continue}else if(type==='RANDOM_BRANCH'||type==='DRAW_BRANCH'){const ok=type==='RANDOM_BRANCH'?eventRandomBranch(st,progress):eventDrawBranch(st,progress);if(!ok){progress.index--;auto();return}}else if(type==='PLAY_SE'){eventSeStep(st)}else if(type==='CHANGE_BACKGROUND'){progress.backgroundOverride=String(st.path||'');applyEventBackground();auto()}else if(type==='CHANGE_BGM'){eventBgmStep(st)}else if(type==='DARK_WAIT'){novelInputSuspended=true;runEventDarkWait(st,progress);return}else if(type==='COLOR_FLASH'||type==='SCREEN_SHAKE'){novelInputSuspended=true;runEventVisualFx(st,progress);return}else if(type==='WAIT'){novelInputSuspended=true;const ms=Math.max(0,Math.min(60000,Number(st.seconds??1)*1000||0));setTimeout(()=>{if(state?.eventProgress===progress)advanceEvent()},ms);return}else if(type==='SHOW_IMAGE'){novelInputSuspended=true;auto();if((st.imageAction||'show')==='hide'){if(['left','center','right','stands'].includes(st.hideTarget))clearEventNovelStands(st.hideTarget);else clearEventStepImage(true);const ms=Math.max(0,Math.min(60000,Number(st.hideWaitSeconds??0)*1000||0));if(ms>0){setTimeout(()=>{if(state?.eventProgress===progress)advanceEvent()},ms);return}}else if(showEventStepImage(st,progress))return}else if(type==='TREASURE'){if(!treasureEvent(st,progress)){auto();return}}else if(type==='RANDOM_REWARD'){eventRandomReward(st,()=>{auto();advanceEvent()});return}else if(type==='HIGH_LOW'){if(!playHighLow(st,progress)){progress.index--;auto();return}}else if(type==='PAY'){if(!eventPayment(st)){if(Number.isInteger(st.onFailure))progress.index=st.onFailure;else{notice('支払いに必要なものが足りません。');progress.index--;auto();return}}else if(Number.isInteger(st.onSuccess))progress.index=st.onSuccess}else if(type==='NOVEL'){progress.index--;auto();const lines=Array.isArray(st.lines)?st.lines:(st.text?[{speaker:st.speaker??'',text:st.text,expression:st.expression,standImage:st.standImage,voice:st.voice}]:[]);if(lines.length){novelPlay(lines,{returnTo:progress.returnTo,onComplete:()=>{if(Number.isInteger(novelChoiceEventNext)){progress.index=novelChoiceEventNext;novelChoiceEventNext=null}else progress.index++;auto();advanceEvent()}});return}else{progress.index++;auto()}}else if(type==='GIVE_COIN'||type==='GIVE_MEDICINE'){
 const raw=Math.max(0,Math.floor(Number(st.amount)||0));const count=type==='GIVE_COIN'?titleCoins(raw):raw;state.player[type==='GIVE_COIN'?'coins':'medicine']+=count;if(type==='GIVE_COIN')achievementAdd('coins',count);auto();update();
 if(count&&st.showReward!==false){eventRewardPopup(type,st,()=>setTimeout(advanceEvent,280));return}
 }else if(['GIVE_ITEM','GIVE_GUEST','GIVE_SKILL','GIVE_EQUIPMENT'].includes(type)){
 const kind={GIVE_ITEM:'items',GIVE_GUEST:'guests',GIVE_SKILL:'skills',GIVE_EQUIPMENT:'equipment'}[type];
 const granted=eventStepGrant(kind,st.id||st.itemId);auto();update();
 if(granted&&st.showReward!==false){eventRewardPopup(type,st,()=>setTimeout(advanceEvent,280));return}
 }else if(type==='RESTORE_SKILL_USES'){const restored=restoreEventSkillUses(st);if(restored.length)auto();
  if(st.announce!==false&&state.adventure){
   const summary=restored.length>6?restored.slice(0,5).concat('ほか'+(restored.length-5)+'件'):restored;
   notifyDialog(summary.length?'スキルの使用回数が回復！':'スキルの使用回数',summary.length?summary.join('\n'):'使用回数が減っているスキルはありません。',null,()=>{
    if(state?.eventProgress===progress)advanceEvent();
   });
   return;
  }
 }else if(type==='EVENT_COMPLETE'){state.flags['event-complete:'+progress.id]=true;auto()}else if(type==='CHANGE_AFFECTION'){const id=String(st.guestId||'');if(item('guests',id)){state.guestAffection??={};const old=Math.max(0,Math.min(20,Number(state.guestAffection[id])||0));const amount=Math.max(0,Math.floor(Number(st.amount)||0));const value=st.operation==='set'?amount:st.operation==='subtract'?old-amount:old+amount;state.guestAffection[id]=Math.max(0,Math.min(20,value));auto();update()}}else if(type==='CHANGE_HP'){state.player.hp=Math.min(effective('maxHp'),Math.max(0,(state.player.hp||0)+(Number(st.amount)||0)))}else if(type==='SET_FLAG'){if(st.key)state.flags[st.key]=st.value??true}else if(type==='COUNTER_CHANGE'){changeCounter(st)}else if(type==='COUNTER_CHECK'){const ok=checkCounter(st);if(ok&&Number.isInteger(st.onTrue))progress.index=st.onTrue;else if(!ok&&Number.isInteger(st.onFalse))progress.index=st.onFalse}else if(type==='CHECK_CONDITION'){const ok=st.flag?flagMatches(eventConditionValue(st.flag),st):false;if(!ok&&Number.isInteger(st.onFalse))progress.index=st.onFalse;else if(ok&&Number.isInteger(st.onTrue))progress.index=st.onTrue}else if(type==='EVENT_END'||type==='SCENARIO_CLEAR'){if(type==='EVENT_END'&&st.complete===true)state.flags['event-complete:'+progress.id]=true;if(type==='SCENARIO_CLEAR'&&state.adventure){state.flags['event:'+progress.id]=true;if(ev.repeatMode==='until_complete')state.flags['event-complete:'+progress.id]=true;finalPageActive=progress.id==='V150'&&state.adventure.scenarioId==='C007'&&!state.scenarios?.C007?.clears;
state.eventProgress=null;restoreEventBgm();auto();finishAdventure(true);return}break}else if(type==='BATTLE'){progress.index--;auto();const enemy=item('enemies',st.enemyId);if(enemy){state.eventBattlePending=true;auto();startBattle(enemy,!!state.adventure);return}else{notice('イベントで指定された敵が見つかりません。');progress.index--;auto();return}}}if(progress.recall){finishRecall();return}clearEventStepImage();const completed=state.eventProgress;if(completed&&(ev.repeatMode!=='until_complete'||state.flags['event-complete:'+completed.id]))state.flags['event:'+completed.id]=true;state.eventProgress=null;if(completed?.areaEvent&&(ev.repeatMode!=='until_complete'||state.flags['event-complete:'+completed.id])&&state.adventure?.scenarioId===completed.scenarioId&&state.adventure.area===completed.areaIndex){state.adventure.areaResolved=true;auto();if(state.adventure.area+1>=state.adventure.areaCount){finishAdventure(true);return}state.adventure.area++;state.adventure.areaResolved=false;auto();}if(completed?.skippedTreasure&&completed.areaEvent&&ev.repeatMode==='until_complete'&&!state.flags['event-complete:'+completed.id]&&state.adventure?.scenarioId===completed.scenarioId&&state.adventure.area===completed.areaIndex){state.adventure.areaResolved=true;auto();if(state.adventure.area+1>=state.adventure.areaCount){finishAdventure(true);return}state.adventure.area++;state.adventure.areaResolved=false;auto();}restoreEventBgm();auto();go(completed?.returnTo||'adventure');update();if(completed?.guestChain)setTimeout(()=>nextGuestAffectionEvent(),200)}

// Stage 17: standalone novel renderer. Event integration will call ChainQuestNovel.play(steps, options).
let novelLastRenderedAt=0;const NOVEL_MIN_READ_MS=420;
let novelSteps=[],novelIndex=0,novelReturn='adventure',novelExpression=0,novelVoice=null,novelOnComplete=null,novelChoiceEventNext=null;
let novelAutoEnabled=localStorage.getItem('cq-novel-auto')==='1',novelAutoTimer=null,novelAutoReady=false,novelAutoReadMs=420;
function novelAutoCancel(){clearTimeout(novelAutoTimer);novelAutoTimer=null;novelAutoReady=false;novelAutoReadMs=420}
function novelAutoSchedule(){
 clearTimeout(novelAutoTimer);novelAutoTimer=null;
 if(!novelAutoEnabled||!novelAutoReady||novelHistoryOpen||novelInputSuspended||!$('novel-choices').hidden)return;
 const steps=novelSteps,index=novelIndex;
 novelAutoTimer=setTimeout(()=>{novelAutoTimer=null;if(!novelAutoEnabled||!novelAutoReady||novelSteps!==steps||novelIndex!==index||screen!=='novel'||novelInputSuspended||novelHistoryOpen)return;if(busy){novelAutoSchedule();return}novelAdvance()},Math.max(350,novelAutoReadMs-(Date.now()-novelLastRenderedAt)));
}
function novelAutoButton(){const b=$('novel-auto');b.textContent='AUTO: '+(novelAutoEnabled?'ON':'OFF');b.setAttribute('aria-pressed',String(novelAutoEnabled));}
$('novel-auto').onclick=()=>{novelAutoEnabled=!novelAutoEnabled;localStorage.setItem('cq-novel-auto',novelAutoEnabled?'1':'0');novelAutoButton();novelAutoSchedule()};
novelAutoButton();
function novelStopVoice(){novelAutoCancel();if(novelVoice){novelVoice.pause();novelVoice.currentTime=0;novelVoice=null}}
// Dialogue backlog is session-only: never saved into the game state.
let novelHistory=[],novelHistoryOpen=false,novelHistoryAudio=null,novelHistoryLastKey='';
function novelStopHistoryAudio(){if(novelHistoryAudio){novelHistoryAudio.pause();novelHistoryAudio.currentTime=0;novelHistoryAudio=null}}
function novelResetHistory(){novelStopHistoryAudio();novelHistory=[];novelHistoryLastKey='';novelToggleHistory(false)}
function novelToggleHistory(open){novelHistoryOpen=!!open;const pane=$('novel-history');if(!pane)return;pane.hidden=!novelHistoryOpen;if(novelHistoryOpen){novelRenderHistory();pane.focus()}else {novelStopHistoryAudio();novelAutoSchedule()}}
function novelRenderHistory(){const list=$('novel-history-list');if(!list)return;list.replaceChildren();for(const entry of novelHistory){const row=document.createElement('div');row.className='novel-history-entry';const speaker=document.createElement('strong');speaker.textContent=entry.speaker||' ';const body=document.createElement('span');body.textContent=entry.text;row.append(speaker,body);if(entry.voice&&/^assets\/voices\/[\w./-]+\.mp3$/i.test(entry.voice)){const play=document.createElement('button');play.type='button';play.className='novel-history-play';play.textContent='▶ 音声を再生';play.onclick=()=>{novelStopHistoryAudio();novelStopVoice();novelHistoryAudio=new Audio(entry.voice);cqPlayVoice(novelHistoryAudio,entry.volume)};row.append(play)}list.append(row)}list.scrollTop=list.scrollHeight}

function novelArt(node,path,fallback){node.replaceChildren();if(!path){node.textContent=fallback||'';return}const img=document.createElement('img');img.alt='';img.src=path;img.onerror=()=>{node.replaceChildren();node.textContent=fallback||'NO IMAGE'};node.append(img)}
// Crossfade expression changes without removing the standing portrait or its placement.
// Custom stand offsets and scales were authored in the original PNG pixel space.
// Keep the smaller textures and size the layout box before the first paint.
const novelStandDesignSizes=new Map([["assets/characters/03candy_00.png",[1254,1254]],
["assets/characters/03cherry_00.png",[1254,1254]],
["assets/characters/04ageha_00.png",[1254,1254]],
["assets/characters/04boss_00.png",[1254,1254]],
["assets/characters/04king_00.png",[1254,1254]],
["assets/characters/04koucho_00.png",[1254,1254]],
["assets/characters/04koucho_01.png",[1254,1254]],
["assets/characters/04mobu_00.png",[1254,1254]],
["assets/characters/04mobu_01.png",[1254,1254]],
["assets/characters/04mobu_02.png",[1254,1254]],
["assets/characters/04nisekami_00.png",[1254,1254]],
["assets/characters/04sinigami_00.png",[1254,1254]],
["assets/characters/05ayaka01_00.png",[1254,1254]],
["assets/characters/05kamiyui01_00.png",[1254,1254]],
["assets/characters/05nisekami_00.png",[1254,1254]],
["assets/characters/05syuten01_00.png",[1254,1254]],
["assets/characters/06ebi_00.png",[1254,1254]],
["assets/characters/06eto_00.png",[1254,1254]],
["assets/characters/06rioneru_00.png",[1254,1254]],
["assets/characters/07fabra_00.png",[1254,1254]],
["assets/characters/ant_00.png",[1254,1254]],
["assets/characters/biru_00.png",[1254,1254]],
["assets/characters/csyou_00.png",[1254,1254]],
["assets/characters/general_00.png",[1254,1254]],
["assets/characters/guest001_00.png",[1254,1254]],
["assets/characters/guest002_00.png",[1254,1254]],
["assets/characters/guest003_00.png",[1312,1199]],
["assets/characters/ichigo_00.png",[1254,1254]],
["assets/characters/ichigo_01.png",[1254,1254]],
["assets/characters/ichigoj_00.png",[1254,1254]],
["assets/characters/metora_00.png",[1254,1254]],
["assets/characters/nigapiyo_00.png",[1254,1254]],
["assets/characters/nigapiyo_01.png",[1254,1254]],
["assets/characters/sakuru_00.png",[1254,1254]],
["assets/characters/sousi_00.png",[1254,1254]],
["assets/characters/tosu_00.png",[1254,1254]],
["assets/characters/yukiharu_07.png",[1254,1254]],
["assets/enemies/E001.png",[1254,1254]],
["assets/enemies/E002.png",[1254,1254]],
["assets/enemies/E003.png",[1254,1254]],
["assets/enemies/E004.png",[1254,1254]],
["assets/enemies/E005.png",[1254,1254]],
["assets/enemies/E006.png",[1254,1254]],
["assets/enemies/E007.png",[1254,1254]],
["assets/enemies/E008.png",[1254,1254]],
["assets/enemies/E009.png",[1254,1254]],
["assets/enemies/E010.png",[1254,1254]],
["assets/enemies/E011.png",[1254,1254]],
["assets/enemies/E012.png",[1254,1254]],
["assets/enemies/E013.png",[1254,1254]],
["assets/enemies/E014.png",[1254,1254]],
["assets/enemies/E015.png",[1254,1254]],
["assets/enemies/E016.png",[1254,1254]],
["assets/enemies/E017.png",[1254,1254]],
["assets/enemies/E018.png",[1254,1254]],
["assets/enemies/E019.png",[1254,1254]],
["assets/enemies/E020.png",[1254,1254]],
["assets/enemies/E021.png",[1254,1254]],
["assets/enemies/E022.png",[1254,1254]],
["assets/enemies/E023.png",[1254,1254]],
["assets/enemies/E024.png",[1254,1254]],
["assets/enemies/E025.png",[1254,1254]],
["assets/enemies/E026.png",[1254,1254]],
["assets/enemies/E027.png",[1254,1254]],
["assets/enemies/E028.png",[1254,1254]],
["assets/enemies/E029.png",[1254,1254]],
["assets/enemies/E030.png",[1254,1254]],
["assets/enemies/E031.png",[1254,1254]],
["assets/enemies/E032.png",[1254,1254]],
["assets/enemies/E033.png",[1254,1254]],
["assets/enemies/E034.png",[1254,1254]],
["assets/enemies/E035.png",[1254,1254]],
["assets/enemies/E036.png",[1254,1254]],
["assets/enemies/E037.png",[1254,1254]],
["assets/enemies/E038.png",[1254,1254]],
["assets/enemies/E039.png",[1254,1254]],
["assets/enemies/E040.png",[1254,1254]],
["assets/enemies/E041.png",[1254,1254]],
["assets/enemies/E042.png",[1254,1254]],
["assets/enemies/E043.png",[1254,1254]],
["assets/enemies/E044.png",[1254,1254]],
["assets/enemies/E045.png",[1254,1254]],
["assets/enemies/E046.png",[1254,1254]],
["assets/enemies/E047.png",[1254,1254]],
["assets/enemies/E048.png",[1254,1254]],
["assets/enemies/E049.png",[1254,1254]],
["assets/enemies/E050.png",[1254,1254]],
["assets/enemies/E051.png",[1254,1254]],
["assets/enemies/E052.png",[1254,1254]],
["assets/enemies/E053.png",[1254,1254]],
["assets/enemies/E054.png",[1254,1254]],
["assets/enemies/E055.png",[1254,1254]],
["assets/enemies/E056.png",[1254,1254]],
["assets/enemies/E057.png",[1254,1254]],
["assets/enemies/E058.png",[1254,1254]],
["assets/enemies/E059.png",[1254,1254]],
["assets/enemies/E060.png",[1254,1254]],
["assets/enemies/E061.png",[1254,1254]],
["assets/enemies/E062.png",[1254,1254]],
["assets/enemies/E063.png",[1254,1254]],
["assets/enemies/E064.png",[1254,1254]],
["assets/enemies/E065.png",[1254,1254]],
["assets/enemies/E066.png",[1254,1254]],
["assets/enemies/E067.png",[1254,1254]],
["assets/enemies/E068.png",[1254,1254]],
["assets/enemies/E069.png",[1254,1254]],
["assets/enemies/E070.png",[1254,1254]],
["assets/enemies/E071.png",[1254,1254]],
["assets/enemies/E072.png",[1254,1254]],
["assets/enemies/E073.png",[1254,1254]],
["assets/enemies/E074.png",[1254,1254]],
["assets/enemies/E076.png",[1254,1254]],
["assets/enemies/E077.png",[1254,1254]],
["assets/enemies/E078.png",[1254,1254]],
["assets/enemies/E079.png",[1254,1254]],
["assets/enemies/E080.png",[1254,1254]],
["assets/enemies/E081.png",[1254,1254]],
["assets/enemies/E082.png",[1254,1254]],
["assets/enemies/E083.png",[1254,1254]],
["assets/enemies/E084.png",[1254,1254]],
["assets/enemies/E085.png",[1254,1254]],
["assets/enemies/E086.png",[1254,1254]],
["assets/enemies/E087.png",[1254,1254]],
["assets/enemies/E088.png",[1254,1254]],
["assets/enemies/E089.png",[1254,1254]],
["assets/enemies/E090.png",[1254,1254]],
["assets/enemies/E091.png",[1254,1254]],
["assets/enemies/E092.png",[1254,1254]],
["assets/enemies/E093.png",[1254,1254]],
["assets/enemies/E094.png",[1254,1254]],
["assets/enemies/E095.png",[1254,1254]],
["assets/enemies/E096.png",[1254,1254]],
["assets/enemies/E097.png",[1254,1254]],
["assets/enemies/E098.png",[1254,1254]],
["assets/enemies/E099.png",[1254,1254]],
["assets/enemies/E100.png",[1254,1254]],
["assets/enemies/E101.png",[1254,1254]],
["assets/enemies/E103.png",[1254,1254]],
["assets/enemies/E104.png",[1254,1254]],
["assets/enemies/E105.png",[1254,1254]],
["assets/enemies/E106.png",[1254,1254]],
["assets/enemies/E107.png",[1254,1254]],
["assets/enemies/E108.png",[1254,1254]],
["assets/enemies/E109.png",[1254,1254]],
["assets/enemies/E110.png",[1254,1254]],
["assets/enemies/E111.png",[1254,1254]],
["assets/enemies/E112.png",[1254,1254]],
["assets/enemies/E113.png",[1254,1254]],
["assets/enemies/E114.png",[1254,1254]],
["assets/enemies/E115.png",[1254,1254]],
["assets/enemies/E122.png",[1254,1254]],
["assets/enemies/E123.png",[1254,1254]],
["assets/enemies/E124.png",[1254,1254]],
["assets/enemies/E125.png",[1254,1254]],
["assets/enemies/E149.png",[1254,1254]],
["assets/items/S040.png",[1254,1254]]]);
function sizeNovelStand(img,path){
 const size=novelStandDesignSizes.get(path.split(/[?#]/,1)[0].replace(/^\.?\//,''));
 img.style.width=size?size[0]+'px':'max-content';
 img.style.height=size?size[1]+'px':'auto';
}
function novelFadeStandExpression(slot,img,newPath){
 const oldPath=img.getAttribute('src')||'';
 if(!newPath||newPath===oldPath)return;
 const token=String((Number(slot.dataset.expressionFadeToken)||0)+1);
 slot.dataset.expressionFadeToken=token;
 slot.querySelectorAll('.novel-expression-fade-overlay').forEach(el=>el.remove());
 const overlay=img.cloneNode(false);
 overlay.classList.add('novel-expression-fade-overlay');
 overlay.removeAttribute('id');
 overlay.style.position='absolute';overlay.style.pointerEvents='none';
 overlay.style.opacity='1';overlay.style.transition='opacity 50ms ease-in-out';
 const parent=img.parentElement;
 if(getComputedStyle(parent).position==='static')parent.style.position='relative';
 // Preserve the original image's layout box and CSS transform exactly.
 // Copying the transformed bounding rect and then disabling transform causes
 // object-fit/zoom to reflow visibly during the fade.
 overlay.style.inset='auto';
 overlay.style.left=`${img.offsetLeft}px`;
 overlay.style.top=`${img.offsetTop}px`;
 overlay.style.width=`${img.offsetWidth}px`;
 overlay.style.height=`${img.offsetHeight}px`;
 overlay.style.maxWidth=getComputedStyle(img).maxWidth;
 overlay.style.maxHeight=getComputedStyle(img).maxHeight;
 overlay.style.transform=getComputedStyle(img).transform;
 overlay.style.transformOrigin=getComputedStyle(img).transformOrigin;
 overlay.style.objectFit=getComputedStyle(img).objectFit;
 overlay.style.objectPosition=getComputedStyle(img).objectPosition;
 overlay.style.animation='none';
 const next=new Image();
 next.onload=()=>{
  if(slot.dataset.expressionFadeToken!==token||!img.isConnected)return;
  img.onerror=null;
  if(slot.classList.contains('stand-custom-position'))sizeNovelStand(img,newPath);
  img.src=newPath;
  parent.append(overlay);
  requestAnimationFrame(()=>requestAnimationFrame(()=>{if(slot.dataset.expressionFadeToken===token)overlay.style.opacity='0'}));
  setTimeout(()=>overlay.remove(),90);
 };
 next.onerror=()=>{};
 next.src=newPath;
}
// Crossfade Noka's equal-size expression images without changing the displayed image layout.
function novelFadeNokaExpression(face,img,newPath){
 const oldPath=img.getAttribute('src')||'';
 if(!newPath||newPath===oldPath)return;
 const token=String((Number(face.dataset.expressionFadeToken)||0)+1);
 face.dataset.expressionFadeToken=token;
 face.querySelectorAll('.novel-expression-fade-overlay').forEach(el=>el.remove());
 const next=new Image();
 next.onload=()=>{
  if(face.dataset.expressionFadeToken!==token||!img.isConnected)return;
  const parent=img.parentElement;
  const computed=getComputedStyle(img);
  const parentComputed=getComputedStyle(parent);
  if(parentComputed.position==='static')parent.style.position='relative';
  // Overlay the NEW expression on the existing image; never animate geometry.
  const overlay=img.cloneNode(false);
  overlay.classList.add('novel-expression-fade-overlay');
  overlay.removeAttribute('id');
  overlay.src=newPath;
  overlay.onerror=null;
  overlay.style.position='absolute';
  overlay.style.inset='auto';
  overlay.style.left=`${img.offsetLeft}px`;
  overlay.style.top=`${img.offsetTop}px`;
  overlay.style.width=`${img.offsetWidth}px`;
  overlay.style.height=`${img.offsetHeight}px`;
  overlay.style.maxWidth='none';
  overlay.style.maxHeight='none';
  overlay.style.margin='0';
  overlay.style.boxSizing='border-box';
  overlay.style.transform=computed.transform;
  overlay.style.transformOrigin=computed.transformOrigin;
  overlay.style.objectFit=computed.objectFit;
  overlay.style.objectPosition=computed.objectPosition;
  overlay.style.animation='none';
  overlay.style.transition='none';
  overlay.style.opacity='0';
  overlay.style.pointerEvents='none';
  parent.append(overlay);
  requestAnimationFrame(()=>{
   if(face.dataset.expressionFadeToken!==token){overlay.remove();return}
   overlay.style.transition='opacity 50ms ease-in-out';
   requestAnimationFrame(()=>{if(face.dataset.expressionFadeToken===token)overlay.style.opacity='1'});
  });
  setTimeout(()=>{
   if(face.dataset.expressionFadeToken===token&&img.isConnected){img.onerror=null;img.src=newPath}
   overlay.remove();
  },90);
 };
 next.onerror=()=>{};
 next.src=newPath;
}
function novelApplySpeakerHighlight(step){
 const selected=Array.isArray(step?.speakerPositions)?step.speakerPositions.filter(p=>['left','center','right'].includes(p)):[];
 const stage=$('novel-stage-art');if(!stage)return;
 for(const slot of stage.querySelectorAll('.novel-stand')){
  // Filter the portrait image, not the slot: the slot's entrance/exit animations use opacity.
  const img=slot.querySelector('img');if(!img)continue;
  const speaking=selected.length>0&&selected.includes(slot.dataset.position)&&!slot.classList.contains('stand-exiting');
  slot.style.zIndex=speaking?'2':'1';
  img.style.filter=!selected.length||selected.includes(slot.dataset.position)?'brightness(1)':'brightness(.5)';
 }
}
function novelRender(){
 novelLastRenderedAt=Date.now();
 const step=novelSteps[novelIndex];if(!step){novelEnd();return}
 warmNovelLine(novelSteps[novelIndex+1]);
 if(state?.eventProgress)warmEventSteps(item('events',state.eventProgress.id),state.eventProgress.index+1);
 novelStopVoice();if(step.expression!==undefined&&step.expression!==null){const n=Number(step.expression);if(Number.isInteger(n)&&n>=0)novelExpression=n}
 const shared=step.genericDialogueId?(commonAssets.genericDialogues||[]).find(x=>x.id===step.genericDialogueId):null;
 $('novel-speaker').textContent=shared ? (shared.speaker??'') : (step.speaker??'');$('novel-text').textContent=shared?.text||step.text||'';
 const historyKey=String(state?.eventProgress?.id||'standalone')+':'+String(state?.eventProgress?.index??'')+':'+novelIndex;
 if(historyKey!==novelHistoryLastKey){novelHistoryLastKey=historyKey;novelHistory.push({speaker:$('novel-speaker').textContent,text:$('novel-text').textContent,voice:shared?.voice||step.voice||'',volume:Math.max(0,Math.min(1,Number(shared?.voiceVolume??step.voiceVolume??100)/100))})} 
 const face=$('novel-face');
 const facePath=step.hidePortrait?'':`assets/characters/noka${String(novelExpression).padStart(2,'0')}.png`;
 const currentFace=face.querySelector('img:not(.novel-expression-fade-overlay)');
 if(facePath&&currentFace&&currentFace.getAttribute('src')!==facePath){
  novelFadeNokaExpression(face,currentFace,facePath);
 }else if(!currentFace||!facePath){
  face.dataset.expressionFadeToken=String((Number(face.dataset.expressionFadeToken)||0)+1);
  novelArt(face,facePath,step.hidePortrait?'':'NO IMAGE');
 }

 // Optional event-stand expression: guest001_00.png + standExpression:2 -> guest001_02.png.
 let standPath=step.standImage||step.image||'';
 if(standPath&&step.standExpression!==undefined&&step.standExpression!==null&&Number.isInteger(Number(step.standExpression))){
  const suffix=String(Math.max(0,Number(step.standExpression))).padStart(2,'0');
  standPath=standPath.replace(/_\d{2}(?=\.png$)/i,'_'+suffix);
 }
 const stageArt=$('novel-stage-art');
 // Stage 30: retain existing stands, replace a specific position, or dismiss a stand.
 // Legacy keepStands=true without new stand data keeps the entire composition.
 const retained=!!step.keepStands||(Array.isArray(step.standExpressionChanges)&&step.standExpressionChanges.length>0)||(!!novelRestoreStandsAfterBattle&&!step.hidePortrait&&!step.standImage&&!step.image&&!(Array.isArray(step.stands)&&step.stands.length)&&!(Array.isArray(step.exitStands)&&step.exitStands.length));
 novelRestoreStandsAfterBattle=false;
 const standAnimation=step.standAnimation==='none'?'none':'fade';
 const exits=Array.isArray(step.exitStands)?step.exitStands:[];
 const validPos=p=>['left','center','right'].includes(p);
 if(!retained){
   // Keep outgoing portraits in the DOM long enough for the exit fade.
   for(const slot of [...stageArt.querySelectorAll('.novel-stand')]){
    if(standAnimation==='none'){slot.remove();continue}
    slot.classList.add('stand-exiting');
    setTimeout(()=>slot.remove(),650);
   }
  }
 for(const pos of exits){
  if(!validPos(pos))continue;
  for(const slot of [...stageArt.querySelectorAll('.novel-stand')]){
   if(slot.dataset.position===pos){if(standAnimation==='none'){slot.remove()}else{slot.classList.add('stand-exiting');setTimeout(()=>slot.remove(),650)}}
  }
 }
 const stands=Array.isArray(step.stands)?step.stands:(standPath?[{image:standPath,position:step.standPosition||'center'}]:[]);
 for(const stand of stands.slice(0,3)){
  if(!stand||typeof stand.image!=='string'||!stand.image)continue;
  const pos=validPos(stand.position)?stand.position:'center';
  let path=stand.image;
  if(stand.expression!==undefined&&stand.expression!==null&&Number.isInteger(Number(stand.expression))){
   path=path.replace(/_\d{2}(?=\.png$)/i,'_'+String(Math.max(0,Number(stand.expression))).padStart(2,'0'));
  }
  const current=[...stageArt.querySelectorAll('.novel-stand')].find(old=>old.dataset.position===pos);
  // Identical image in the same position: keep it without replaying its entrance animation.
  if(current&&current.querySelector('img')?.getAttribute('src')===path&&!current.classList.contains('stand-exiting')&&Number(current.dataset.scale||100)===Number(stand.scale??100)&&Number(current.dataset.offsetX||0)===Number(stand.offsetX||0)&&Number(current.dataset.offsetY||0)===Number(stand.offsetY||0))continue;
  for(const old of [...stageArt.querySelectorAll('.novel-stand')]){
   if(old.dataset.position===pos&&!old.classList.contains('stand-exiting')){if(standAnimation==='none')old.remove();else{old.classList.add('stand-exiting');setTimeout(()=>old.remove(),650)}}
  }
  const slot=document.createElement('div');slot.className='novel-stand';slot.dataset.position=pos;slot.dataset.scale=String(stand.scale??100);slot.dataset.offsetX=String(stand.offsetX||0);slot.dataset.offsetY=String(stand.offsetY||0);if(stand.scale!==undefined||stand.offsetX!==undefined||stand.offsetY!==undefined){slot.classList.add('stand-custom-position');slot.style.left=`calc(50% + ${Number(stand.offsetX)||0}px)`;slot.style.right='auto';slot.style.bottom=`${Number(stand.offsetY)||0}px`;slot.style.width='0';slot.style.height='0'}
  if(standAnimation==='none')slot.classList.add('stand-instant');
  const image=document.createElement('img');image.alt='';image.src=path;image.onerror=()=>slot.remove();if(slot.classList.contains('stand-custom-position')){sizeNovelStand(image,path);image.style.maxWidth='none';image.style.maxHeight='none';image.style.transform=`translateX(-50%) scale(${Math.max(0.01,Number(stand.scale??100)/100)})`;image.style.transformOrigin='center bottom'}slot.append(image);stageArt.append(slot);
 }
 // Reuse the existing portrait at each position, changing only its expression image.
 for(const change of (Array.isArray(step.standExpressionChanges)?step.standExpressionChanges:[])){
  if(!change||!validPos(change.position)||!Number.isInteger(Number(change.expression))||Number(change.expression)<0)continue;
  const slot=[...stageArt.querySelectorAll('.novel-stand')].find(el=>el.dataset.position===change.position&&!el.classList.contains('stand-exiting'));
  const img=slot?.querySelector('img');if(!img)continue;
  const currentPath=img.getAttribute('src')||'';
  if(!/_\d{2}(?=\.png(?:$|\?))/i.test(currentPath))continue;
  const newPath=currentPath.replace(/_\d{2}(?=\.png(?:$|\?))/i,'_'+String(Number(change.expression)).padStart(2,'0'));
  if(newPath!==currentPath)novelFadeStandExpression(slot,img,newPath);
 }
 novelApplySpeakerHighlight(step);
 const choices=$('novel-choices');choices.replaceChildren();const list=Array.isArray(step.choices)?step.choices:[];choices.hidden=!list.length;
 for(const choice of list){const b=document.createElement('button');b.textContent=choice.text||'選択';b.onclick=()=>{if(choice.cost&&!state.eventProgress?.recall&&!eventPayment(choice.cost)){notice('コイン・おくすり・アイテムが足りません。');return}if(choice.completeEvent&&state?.eventProgress)state.flags['event-complete:'+state.eventProgress.id]=true;if(Number.isInteger(choice.eventNext)&&state?.eventProgress&&choice.eventNext>=0&&choice.eventNext<(item('events',state.eventProgress.id)?.steps||[]).length){novelChoiceEventNext=choice.eventNext;novelEnd();return}if(typeof choice.next==='number'&&choice.next>=0&&choice.next<novelSteps.length){novelIndex=choice.next;novelRender()}else{novelIndex++;novelRender()}};choices.append(b)}
 const voicePath=shared?.voice||step.voice;
 const textWait=()=>{novelAutoReadMs=Math.max(1000,Array.from($('novel-text').textContent||'').length*100);novelAutoReady=true;novelAutoSchedule()};
 if(voicePath&&typeof voicePath==='string'&&/^assets\/voices\/[\w./-]+\.mp3$/i.test(voicePath)){novelVoice=new Audio(voicePath);const audio=novelVoice;audio.addEventListener('ended',()=>{if(novelVoice!==audio)return;novelAutoReady=true;novelAutoSchedule()},{once:true});for(const event of ['error','cq-play-failed'])audio.addEventListener(event,()=>{if(novelVoice===audio)textWait()},{once:true});cqPlayVoice(audio,Number(shared?.voiceVolume??step.voiceVolume??100)/100)}else textWait();
}
function novelAdvance(){if(novelHistoryOpen||novelInputSuspended||!$('novel-choices').hidden||Date.now()-novelLastRenderedAt<NOVEL_MIN_READ_MS)return;novelIndex++;novelRender()}
function clearNovelDialogueForTransition(){
 novelAutoCancel();
 // Keep the scene and portraits intact; only stale dialogue must disappear.
 const speaker=$('novel-speaker'),text=$('novel-text');
 if(speaker)speaker.textContent='';
 if(text)text.textContent='';
 const choices=$('novel-choices');
 if(choices){choices.replaceChildren();choices.hidden=true;}
}
function novelEnd(){if(novelInputSuspended)return;novelToggleHistory(false);novelInputSuspended=true;clearNovelDialogueForTransition();novelStopVoice();$('novel-choices').hidden=true;const done=novelOnComplete;novelOnComplete=null;if(typeof done==='function'){done()}else if(!state?.eventProgress)go(novelReturn)}
let novelInputSuspended=false;
let novelRestoreStandsAfterBattle=false;
function novelPlay(steps,options={}){
 if(!Array.isArray(steps)||!steps.length)return false;
 // Consecutive NOVEL steps in the same event stay on the novel screen.
 // Keep the stand DOM so keepStands and expression-only changes can reuse it.
 const continuingEventNovel=screen==='novel'&&!!state?.eventProgress;
 // Prevent the previous line from flashing during the screen fade after a battle.
 clearNovelDialogueForTransition();
 novelInputSuspended=false;
 novelSteps=steps;novelIndex=0;
 if(!continuingEventNovel)novelExpression=0;
 novelChoiceEventNext=null;
 novelReturn=options.returnTo||screen||'adventure';novelOnComplete=options.onComplete||null;
 // Preserve the existing stand composition across an event battle.
 // Explicit stand changes in the next step still take precedence.
 novelRestoreStandsAfterBattle=!continuingEventNovel&&!!state?.eventProgress&&!!state.eventBattlePendingPortrait;
 if(!continuingEventNovel&&!novelRestoreStandsAfterBattle)$('novel-stage-art').replaceChildren();
 if(novelRestoreStandsAfterBattle)state.eventBattlePendingPortrait=false;
 applyEventBackground();
 if(continuingEventNovel){novelRender();}
 else{const progress=state?.eventProgress,stepsAtStart=novelSteps;go('novel');setTimeout(()=>{if(state?.eventProgress===progress&&novelSteps===stepsAtStart)novelRender()},320);}
 return true;
}
$('novel-dialogue').addEventListener('wheel',e=>{if(e.deltaY<0||novelHistoryOpen){e.preventDefault();if(!novelHistoryOpen)novelToggleHistory(true);else $('novel-history-list').scrollTop+=e.deltaY}}, {passive:false});
$('novel-history-close').onclick=()=>novelToggleHistory(false);
$('novel-history').addEventListener('wheel',e=>e.stopPropagation());
$('novel-dialogue').onclick=novelAdvance;$('novel-dialogue').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();novelAdvance()}};
// Normal novel playback has no exit button; recall has its own stage-level control.
window.ChainQuestNovel={play:novelPlay};
$('battle-attack').onclick=()=>selectAction('attack');$('battle-defend').onclick=()=>selectAction('defend');$('battle-item').onclick=()=>selectAction('item');$('battle-skill').onclick=()=>selectAction('skill');
// Present every earned drop in order. The inventory was already updated by
// endBattle, so this queue only controls presentation (never grants twice).
let battleDropPresentationActive=false;
function showBattleDropRewards(drops,done){
 const queue=Array.isArray(drops)?drops.map(reward=>({...reward})):[];
 if(!queue.length){done();return;}
 battleDropPresentationActive=true;
 let index=0;
 const showNext=()=>{
  if(index>=queue.length){
   battleDropPresentationActive=false;
   done();
   return;
  }
  const reward=queue[index++];
  // Each reward waits for its own Close action before advancing.
  notifyDialog(reward.kind==='coins'?'コインを獲得！':reward.kind==='stolen'?'盗んだアイテムを獲得！':'ドロップアイテムを獲得！',reward.name||'アイテム',reward.image||'',showNext);
 };
 showNext();
}
$('battle-return').onclick=()=>{
 if(battleDropPresentationActive||!battle?.ended||battle.logBusy||battle.logQueue.length)return;
 if(!battle.rewardDropsShown&&battle.victory&&battle.rewardDrops?.length){
  battle.rewardDropsShown=true;
  const rewards=battle.rewardDrops.slice();
  showBattleDropRewards(rewards,()=>{
   // Leave the battle only after the final reward was explicitly closed.
   if(battle?.ended)$('battle-return').click();
  });
  return;
 }
 const win=battle.victory,adventure=battle.inAdventure;
 battleAudio.pause();battle=null;musicSync();
 // イベント内の戦闘は冒険外のイベントテストでもイベント進行を優先する。
 if(state?.eventBattlePending&&state.eventProgress&&(win||Number.isInteger(item('events',state.eventProgress.id)?.steps?.[state.eventProgress.index]?.onLose))){
  const ev=state.eventProgress,step=item('events',ev.id)?.steps?.[ev.index];state.eventBattlePending=false;
  ev.index=win?(Number.isInteger(step?.onWin)?step.onWin:ev.index+1):step.onLose;auto();setTimeout(advanceEvent,600);
 }else if(!adventure){
  // 敗北時の分岐が未設定ならイベントテストを終了する。
  if(state?.eventBattlePending){state.eventBattlePending=false;state.eventProgress=null;clearEventStepImage();restoreEventBgm();auto();go('home')}
  else go(TEST_MODE?'home':'adventure');
 }else if(win){if(state?.adventure?.areaResolved&&state.adventure.area+1>=state.adventure.areaCount)finishAdventure(true);else go('adventure')}
 else{state.eventProgress=null;restoreEventBgm();state.eventBattlePending=false;finishAdventure(false)}
};

// Stage 9: developer-only test environment; never enabled in the published game.
if(TEST_MODE){
  $('test-tools').hidden=false;$('enemy-test').hidden=false;
  $('test-banner').hidden=false;
  $('test-coins').onclick=()=>{if(!state)return;state.player.coins+=20;auto();update();$('test-feedback').textContent='テスト用に20コインを付与しました。';};
  $('test-guest').onclick=()=>{if(!state)return;const candidates=catalog.guests.filter(g=>!state.inventory.guests.includes(g.id));if(!candidates.length){$('test-feedback').textContent='未所持のゲストがありません。Editorでゲストを登録してください。';return;}const g=candidates[0];state.inventory.guests.push(g.id);state.equipped.guest=g.id;auto();update();$('test-feedback').textContent=`${g.name||g.id} を取得し、装備しました。`;};
  $('test-titles').onclick=()=>{if(!saveSafe())return;state.titles??={unlocked:[],equipped:null};for(const row of catalog.titles||[]){if(!state.titles.unlocked.includes(row.id)){state.titles.unlocked.push(row.id);queueTitleNotice(row.id);}}auto();go('home');};
  $('test-gambic').onclick=()=>{
    if(!saveSafe()||!TEST_MODE)return;
    runEvent(GAMBIC_ENCOUNTER.eventId,{returnTo:'adventure'});
  };
  $('test-novel').onclick=()=>novelPlay([{speaker:'前田ノカ',expression:0,text:'ここから冒険が始まるんだね。'},{speaker:'前田ノカ',expression:3,text:'えっ、何か聞こえた……？'},{speaker:'案内人',expression:1,text:'前田ノカ、準備はいい？'}],{returnTo:'adventure'});
    const testParams=new URLSearchParams(location.search);
    const encodedConfig=testParams.get('battleConfig');
    if(encodedConfig){
      (async()=>{try{
        await refreshCatalog();
        const cfg=JSON.parse(encodedConfig);
        const enemy=catalog.enemies.find(e=>e.id===cfg.enemyId);
        if(!enemy)throw Error('敵が見つかりません');
        {
          state=fresh();
          const clamp=(v,min,max,fallback)=>{const n=Number(v);return Number.isFinite(n)?Math.max(min,Math.min(max,Math.floor(n))):fallback};
          state.player.level=clamp(cfg.level,1,999,1);
          for(const key of ['maxHp','atk','def','spd'])state.player[key]=clamp(cfg[key],key==='maxHp'?1:0,999999,state.player[key]);
          state.player.coins=clamp(cfg.coins,0,999999999,0);
          state.player.medicine=clamp(cfg.medicine,0,999999999,0);
          state.inventory.equipment=catalog.equipment.map(x=>x.id);
          state.inventory.items=catalog.items.map(x=>x.id);
          state.inventory.guests=catalog.guests.map(x=>x.id);
          state.inventory.skills=catalog.skills.map(x=>x.id);
          const selections=[['equipment','equipment'],['equipment2','equipment'],['item','items'],['item2','items'],['guest','guests'],['guest2','guests']];
          for(const [slot,kind] of selections){const id=cfg[slot];state.equipped[slot]=typeof id==='string'&&catalog[kind].some(x=>x.id===id)?id:null;}
          for(const key of ['equipment','item','guest'])state.slotUnlocks[key]=true;
          state.equipped.skills=Array.from({length:3},(_,i)=>{const id=cfg.skills?.[i];return catalog.skills.some(x=>x.id===id)?id:null});
          for(const kind of ['equipment','guests','skills'])for(const row of catalog[kind])state.itemLevels[kind+':'+row.id]=clamp(cfg[`${kind}Level`],1,3,1);
          state.player.hp=clamp(cfg.hp,1,effective('maxHp'),effective('maxHp'));
          go('home');startBattle(enemy,false);
          if(battle){battle.playerHP=state.player.hp;drawBattle();}
        }
      }catch(err){console.error('戦闘テスト設定の読み込み失敗:',err);notice('戦闘テスト開始失敗：'+err.message);}
      })();
    }
    const battleToTest=new URLSearchParams(location.search).get('battle');
  if(!encodedConfig&&battleToTest)refreshCatalog().then(()=>{if(!catalog.enemies.some(enemy=>enemy.id===battleToTest)){notice('敵が見つかりません：'+battleToTest);return;} state=fresh();state.inventory.equipment=catalog.equipment.map(x=>x.id);state.inventory.items=catalog.items.map(x=>x.id);state.inventory.guests=catalog.guests.map(x=>x.id);state.inventory.skills=catalog.skills.map(x=>x.id);state.equipped.equipment=state.inventory.equipment[0]||null;state.equipped.item=state.inventory.items[0]||null;state.equipped.guest=state.inventory.guests[0]||null;state.equipped.skills=state.inventory.skills.slice(0,3);state.player.hp=effective('maxHp');go('home');startBattle(item('enemies',battleToTest),false)}).catch(err=>notice('戦闘テスト開始失敗：'+err.message));
    const eventToTest=new URLSearchParams(location.search).get('event');
    if(eventToTest&&!encodedConfig&&!battleToTest){
      // イベント一覧は非同期取得されるため、取得前に存在判定しない。
      refreshCatalog().then(()=>{
        const ev=catalog.events.find(row=>String(row.id)===eventToTest);
        if(!ev){notice('テスト対象のイベントが見つかりません：'+eventToTest);return;}
        if(!Array.isArray(ev.steps)||!ev.steps.length){notice('イベントに実行できるステップがありません：'+(ev.name||eventToTest));return;}
        state=fresh();
        state.player.coins=999;
        state.player.medicine=99;
        // イベントテスト専用の仮ステータス。通常プレイ・保存データには反映しない。
        for(const stat of ['maxHp','atk','def','spd'])state.player[stat]=100;
        state.player.hp=100;
        state.inventory.items=catalog.items.map(x=>x.id);
        state.equipped.item=state.inventory.items[0]||null;
        state.equipped.item2=state.inventory.items[1]||null;
        state.slotUnlocks.item=true;
        // テスト対象は常に初回状態で開始し、既存セーブに影響させない。
        if(!state.flags)state.flags={};
        delete state.flags['event:'+eventToTest];
        delete state.flags['event-complete:'+eventToTest];
        go('home');
        if(!runEvent(eventToTest,{returnTo:'home'}))notice('イベントテストを開始できませんでした：'+(ev.name||eventToTest));
      }).catch(err=>{console.error('イベントテスト開始失敗:',err);notice('イベントテスト開始失敗：'+err.message)});
    }
$('test-reset').onclick=()=>modal('テスト用セーブを初期化しますか？（通常のセーブには影響しません）',()=>{localStorage.removeItem(AUTO);localStorage.removeItem(MANUAL);localStorage.removeItem(saveBackupKey(AUTO));localStorage.removeItem(saveBackupKey(MANUAL));state=fresh();auto();update();$('test-feedback').textContent='テストデータを初期化しました。';});
}
$('bgm-volume').value=String(Math.round(music.volume*100));$('bgm-mute').checked=music.muted;$('bgm-volume').oninput=e=>{music.volume=Number(e.target.value)/100;musicSave();musicSync()};$('bgm-mute').onchange=e=>{music.muted=e.target.checked;musicSave();musicSync()};$('bgm-settings-open').onclick=()=>{$('bgm-settings').hidden=false};$('bgm-settings-close').onclick=()=>{$('bgm-settings').hidden=true};refreshCatalog().finally(()=>update());

// Keyword redemption belongs inside the game closure: state, catalog and
// notification helpers are intentionally private to this scope.
let keywordClaimBusy=false;
async function redeemKeyword(){
 if(keywordClaimBusy||$('reward-modal').classList.contains('open'))return;
 keywordClaimBusy=true;try{await redeemKeywordInternal()}finally{keywordClaimBusy=false}
}
async function redeemKeywordInternal(){
 const input=$('shop-keyword');
 if(!input||!state){notice('ゲームを開始してから入力してください');return;}
 const code=input.value.trim().toUpperCase();
 if(!code){notifyDialog('キーワード特典','キーワードを入力してください。');return;}
 let entries;
 try{
  const response=await fetch('data/keywords.json?t='+Date.now(),{cache:'no-store'});
  if(!response.ok)throw new Error('HTTP '+response.status);
  entries=await response.json();
  if(!Array.isArray(entries))throw new Error('キーワードデータの形式が不正です');
 }catch(err){console.error('キーワード読込失敗',err);notifyDialog('キーワード特典','キーワードデータを読み込めませんでした。');return;}
 const entry=entries.find(x=>x&&x.enabled!==false&&String(x.keyword||'').trim().toUpperCase()===code);
 if(!entry){notifyDialog('キーワード特典','キーワードが違います。');return;}
 state.redeemedCodes??=[];
 if(state.redeemedCodes.includes(entry.id)){notifyDialog('キーワード特典','この特典は受け取り済みです。');return;}
 const r=entry.rewards||{},rewards=[],presentation=[];
 const amounts={};
 for(const key of ['coins','medicine'])amounts[key]=Math.max(0,Math.min(100000,Math.floor(Number(r[key])||0)));
 const acquisitions={};
 for(const kind of ['items','equipment','guests','skills']){
  acquisitions[kind]=[];
  for(const id of Array.isArray(r[kind])?r[kind]:[]){
   const row=item(kind,id);
   if(row&&!state.inventory[kind].includes(id)&&!acquisitions[kind].includes(id))acquisitions[kind].push(id);
  }
 }
 for(const key of ['coins','medicine'])if(amounts[key]){
  state.player[key]+=amounts[key];
  if(key==='coins')achievementAdd('coins',amounts[key]);
  presentation.push({type:key==='coins'?'GIVE_COIN':'GIVE_MEDICINE',amount:amounts[key]});
  rewards.push((key==='coins'?'コイン':'おくすり')+' ×'+amounts[key]);
 }
 for(const kind of ['items','equipment','guests','skills'])for(const id of acquisitions[kind]){
  state.inventory[kind].push(id);rewards.push(item(kind,id).name||id);
  if(kind==='items')for(const world of bookmarkWorlds(item(kind,id)))state.bookmarksUnlocked[world.id]=true;
  presentation.push({type:{items:'GIVE_ITEM',equipment:'GIVE_EQUIPMENT',guests:'GIVE_GUEST',skills:'GIVE_SKILL'}[kind],id});
 }
 // Claim once per save even when the reward was already owned.
 state.redeemedCodes.push(entry.id);
 auto();update();input.value='';
 acquisitionQueue(presentation,()=>notifyDialog('キーワード特典',rewards.length?'特典を受け取りました！\n'+rewards.join('、'):'特典を受け取りました！\n（所持済みの報酬です）'));
}
$('shop-keyword-claim')?.addEventListener('click',redeemKeyword);
$('shop-keyword')?.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();redeemKeyword();}});
})();

