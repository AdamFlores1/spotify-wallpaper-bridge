'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
// Layering regression: the real Spotify main-view scroll child and playlist gradients
// must be cleared only while a Bridge visual mode is active (never in Off).
// Resolved from this file's own directory so the suite runs from any working directory.
const TEMPLATE_PATH=path.join(__dirname,'..','desktop','spotify-wallpaper-bridge.js.template');
const template=fs.readFileSync(TEMPLATE_PATH,'utf8');
for(const selector of ['.main-view-container__scroll-node-child',
  '.main-entityHeader-backgroundColor','.main-entityHeader-overlay',
  '.main-actionBarBackground-background','.main-yourLibraryX-libraryContainer',
  '.main-nowPlayingView-nowPlayingView']){
  assert.ok(template.includes(selector),'missing Spotify inner background selector: '+selector);
}
assert.match(template,/body:is\(\.swb-proto-active,\.swb-proto-color\)/,
  'background overrides must remain scoped to enabled modes');
assert.match(template,/body\.swb-proto-color #main\{/, 'Color mode needs a visible gradient');
// Any ID inside an :is() list raises that whole rule's specificity above the translucent side-panel rule.
assert.ok(!/:is\([^)]*#/.test(template), 'no ID selector may appear anywhere inside an :is() list');
for(const bad of [':is(#main,.a)',':is(.a,#main,.b)',':is(.a,#main)']) assert.ok(/:is\([^)]*#/.test(bad),'guard must flag an ID at any position: '+bad);
assert.match(template,/body:is\(\.swb-proto-active,\.swb-proto-color\) #main\{background-color:transparent/, '#main needs its own scoped clearing rule');
// Probe-derived full clear (Chrome/151 desktop build): structural + ID clearing, Spotify's own
// ambient video hidden, popups restored solid, and a persisted dim slider for readability.
for(const sel of [
  ':is(.Root,.Root__top-container){background-color:transparent',
  ':is(div,section,main,aside,nav,header,footer){background-color:transparent',
  'body:is(.swb-proto-active,.swb-proto-color) #main-view,',
  'body:is(.swb-proto-active,.swb-proto-color) #Desktop_LeftSidebar_Id,',
  'body:is(.swb-proto-active,.swb-proto-color) #Desktop_PanelContainer_Id,',
  'body:is(.swb-proto-active,.swb-proto-color) #global-nav-bar',
  '.main-contextMenu-menu,[data-testid="dialog-root"]',
  '[data-testid$="-menu" i]','[data-testid$="-modal" i]','[data-testid$="-dialog" i]',
  '[data-testid$="-tooltip" i]','[data-testid$="-popover" i]']){
  assert.ok(template.includes(sel),'missing probe-derived selector: '+sel);
}
// Popup-solid nets must name containers, not buttons: this build's real testids include
// context-menu-button, menu-button, modal-trigger, dialog-copy-link and dialog-description,
// which the former [data-testid*="family" i] substring nets overpainted with a solid box.
for(const bad of ['[data-testid*="menu" i]','[data-testid*="modal" i]','[data-testid*="dialog" i]','[data-testid*="tooltip" i]']){
  assert.ok(!template.includes(bad),'popup nets must not substring-match (overpaints real buttons): '+bad);
}
// The side-panel veil was dead code (the structural rule out-specifies it; the owner chose
// the fully clear look) and must not come back silently.
assert.ok(!template.includes('rgba(9,11,16'), 'the dead side-panel veil must stay deleted');
// The blanket video/canvas hide blanked video podcasts (picture gone, audio playing); only
// the panel-anchored rule may hide media.
assert.ok(!template.includes(':is(.Root,.Root__top-container) :is(video,canvas)'),
  'no blanket video/canvas hide: video podcasts must keep their picture');
assert.ok(template.includes('#Desktop_PanelContainer_Id :is(video,canvas){visibility:hidden'),
  'the panel Canvas video must stay hidden');
// Playback/volume scrubber bars are restored (owner decision): seeking stays readable. The
// restore must repeat the structural rule's ancestors — a bare-class restore (0,3,1) loses to
// the structural clear (0,3,2) and stays dead (caught by the Chromium computed-style test).
assert.ok(template.includes(':is(.Root,.Root__top-container) .e-101040-progress-bar{background-color:var(--background-tinted-base'),
  'the scrubber track must be restored at ancestor-scoped specificity');
assert.ok(template.includes(':is(.Root,.Root__top-container) .e-101040-progress-bar__indicator{background-color:var(--progress-bar-color'),
  'the scrubber fill must be restored at ancestor-scoped specificity');
// Menus rendered inside the right panel need their own ID-anchored solid net, because the
// panel clearing rules carry an ID and would beat the generic net.
assert.ok(template.includes('#Desktop_PanelContainer_Id :is(\n      .main-contextMenu-menu,[data-testid="dialog-root"]'),
  'popups inside the panel need the ID-anchored solid net');
// Stacking: Spotify mounts modal dialogs (.ReactModalPortal) and context menus (tippy) as
// direct body children with no z-index, relying on DOM order to paint them above the app.
// The extension must never give #main a positive z-index (that sank the dialogs UNDER the
// app: transparent "Edit details", clicks landing on the tracklist — owner report, verified
// live), and no wallpaper layer may exceed z-index 0; ordering comes from DOM order.
assert.ok(!/z-index:2(?!1)/.test(template.replace('#swb-proto-controls{position:fixed;right:16px;bottom:103px;z-index:2147483646','')),
  'no positive z-index on #main or the layers: body-mounted portals must paint above the app');
assert.ok(template.includes('body.swb-proto-active #main{position:relative!important;z-index:0}'),
  '#main stays a stacking context at z-index 0 (contains negative-z pseudo-elements, defers to body portals)');
assert.ok(template.includes('#swb-proto-tint{position:fixed;inset:0;z-index:0;'),
  'the tint layer sits at z-index 0 (DOM order, not z numbers, decides layering)');
// The Immersive focal copy must never share the album layer's blur: a blurred focal is
// invisible against the blurred fill and the style loses its crisp center (owner report).
assert.ok(!/#swb-proto-album,#swb-proto-focal\{[^}]*filter:blur/.test(template),
  'the focal must not inherit the album blur rule');
assert.ok(template.includes('#swb-proto-focal{filter:none}'),
  'the focal is explicitly unfiltered');
assert.ok(template.includes('#swb-proto-album{filter:blur(22px);transform:scale(1.09);transition:filter .45s ease}'),
  'the album keeps its base blur/scale/transition');
// The control panel is a single straight row (owner request): no wrap, no narrow max-width,
// and the status label must be the flexible element that ellipsizes.
assert.ok(!template.includes('flex-wrap:wrap'), 'the control panel must stay on one line (no wrap)');
assert.ok(!template.includes('max-width:330px'), 'the old narrow panel cap must stay removed');
assert.ok(template.includes('max-width:calc(100vw - 32px)'), 'the panel still respects the window edge');
assert.ok(template.includes('min-width:0;max-width:170px'), 'the status label shrinks first (ellipsis)');
assert.ok(template.includes('input[type=range]'),'the dim slider needs range styling');
assert.ok(template.includes("window.localStorage.getItem('swb-dim')")&&template.includes("window.localStorage.setItem('swb-dim'"),
  'the dim choice must persist via guarded localStorage');
// Panel clearing must not depend on container ancestry: the client update can move the panel
// out of .Root__top-container, so the panel is also anchored on its own stable ID. Spotify
// paints the panel through a ::before overlay, so pseudo-elements must be cleared too.
for(const sel of ['body:is(.swb-proto-active,.swb-proto-color) #Desktop_PanelContainer_Id::before',
  'body:is(.swb-proto-active,.swb-proto-color) #Desktop_PanelContainer_Id ::before',
  'body:is(.swb-proto-active,.swb-proto-color) #Desktop_PanelContainer_Id ::after',
  'body:is(.swb-proto-active,.swb-proto-color) #Desktop_PanelContainer_Id :is(div,section,main,aside,nav,header,footer){background-color:transparent',
  'body:is(.swb-proto-active,.swb-proto-color) #Desktop_PanelContainer_Id :is(video,canvas){visibility:hidden']){
  assert.ok(template.includes(sel),'missing panel-anchored selector: '+sel);
}
const source=fs.readFileSync(TEMPLATE_PATH,'utf8')
  .replace('__SWB_TOKEN_JSON__',JSON.stringify('a'.repeat(64)));
class Element {
  constructor(tag){
    this.tag=tag;this.children=[];this.handlers={};this.isConnected=false;this.parentNode=null;this.src='';this.style={
      setProperty(k,v){this[k]=v;},removeProperty(k){delete this[k];}
    };
    this.classes=new Set();this.classList={
      add:x=>this.classes.add(x),remove:x=>this.classes.delete(x),
      toggle:(x,enabled)=>{if(enabled)this.classes.add(x);else this.classes.delete(x);}
    };
  }
  appendChild(x){this.children.push(x);x.isConnected=true;x.parentNode=this;return x;}
  prepend(x){this.children.unshift(x);x.isConnected=true;x.parentNode=this;return x;}
  insertBefore(x,ref){const i=this.children.indexOf(ref);this.children.splice(i<0?this.children.length:i,0,x);x.isConnected=true;x.parentNode=this;return x;}
  remove(){
    // Splice from the parent: the mount paint-order walk reads parentNode chains, so a
    // removed node must really leave the tree for the walk to stay accurate.
    if(this.parentNode){const i=this.parentNode.children.indexOf(this);if(i>=0)this.parentNode.children.splice(i,1);}
    this.isConnected=false;this.parentNode=null;
  }
  setAttribute(k,v){this[k]=v;}
  addEventListener(k,v){this.handlers[k]=v;}
  pause(){this.paused=true;}
  play(){this.paused=false;return this.playImpl ? this.playImpl() : Promise.resolve();}
  load(){}
  removeAttribute(k){delete this[k];}
  compareDocumentPosition(other){
    // Minimal DOM shape for the mount paint-order walk: the result describes `other`
    // relative to `this` — bit 2 (PRECEDING) when other comes first in tree order.
    if(other===this)return 0;
    if(!this.isConnected||!other.isConnected)return 1;
    const chain=n=>{const p=[];for(let c=n;c;c=c.parentNode)p.push(c);return p;}; // leaf..root
    const a=chain(this),b=chain(other);
    if(b.includes(this))return 10;  // other is an ancestor of this: CONTAINS|PRECEDING
    if(a.includes(other))return 20; // other is a descendant of this: CONTAINED_BY|FOLLOWING
    let ia=a.length-1,ib=b.length-1;
    while(ia>0&&ib>0&&a[ia-1]===b[ib-1]){ia--;ib--;}
    const common=a[ia];
    const idxA=common.children.indexOf(a[ia-1]),idxB=common.children.indexOf(b[ib-1]);
    return idxB<idxA?2:4;
  }
}
let body=new Element('body'),head=new Element('head'),images=[];
// A live #main from the start: activation is fail-closed on a verified app root (review
// round 3), so the main flow must run in the shape the real client has.
const mainEl=new Element('div');mainEl.id='main';body.appendChild(mainEl);
const document={head,body,hidden:false,listeners:{},querySelector:null,
  // #main plus whatever the extension registered in head (the style sheet reachability
  // check looks it up by id and must find it).
  getElementById:id=>id==='main'?mainEl:(head.children.find(c=>c.id===id)||null),
  createElement:tag=>{
  const el=new Element(tag);if(tag==='img')images.push(el);return el;
},addEventListener(k,fn){this.listeners[k]=fn;},removeEventListener(k){delete this.listeners[k];}};
let initial,returnError=false,forbid=false;
const store=new Map();
const localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{store.set(k,String(v));}};
let state={status:'Live ready',revision:'r1',color:'#456789',mediaUrl:'http://127.0.0.1:47691/v1/media?key=abc',stillUrl:'http://127.0.0.1:47691/v1/still?key=abc'};
let intervals=[];
const context={document,window:{localStorage},AbortController,setInterval:fn=>(intervals.push(fn),intervals.length),clearInterval(){},
  setTimeout(fn){if(!initial)initial=fn;return 1;},clearTimeout(){},
  fetch:async()=>{if(returnError)throw Error('offline');if(forbid)return {ok:false,status:403,json:async()=>({})};return {ok:true,json:async()=>state};}};
vm.runInNewContext(source,context,{filename:'spotify-wallpaper-bridge.js'});
const tick=async()=>{await intervals[1]();await new Promise(resolve=>setImmediate(resolve));};
(async()=>{
  initial();await new Promise(resolve=>setImmediate(resolve));
  const [video,still,tint,album,canvasBg,canvas,scrim,focal,controls]=body.children;
  // Paint order is DOM order at z-index 0: video < still < tint < album < canvasbg < canvas < scrim < focal < controls < #main.
  assert.deepEqual(body.children.map(c=>c.id),['swb-proto-video','swb-proto-still','swb-proto-tint','swb-proto-album','swb-proto-canvasbg','swb-proto-canvas','swb-proto-scrim','swb-proto-focal','swb-proto-controls','main'],
    'wallpaper layers must mount in the decided DOM order (album < canvasbg < canvas < scrim < focal)');
  const active=()=>body.classes.has('swb-proto-active');
  const label=controls.children[0];
  const click=name=>{const button=controls.children.find(b=>b.textContent===name);assert.ok(button,'missing '+name);button.onclick();};
  // Dim slider: defaults to 65%, dims video and still identically, persists the choice.
  const slider=controls.children.find(c=>c.tag==='input');
  assert.ok(slider,'a dim slider must exist next to the mode buttons');
  assert.equal(slider.value,'65','the default dim must be 65%');
  assert.equal(video.style.filter,'brightness(0.65)');
  assert.equal(still.style.filter,'brightness(0.65)');
  assert.equal(canvas.style.filter,'brightness(0.65)','the dim slider drives the canvas layer too');
  assert.equal(canvasBg.style.filter,'blur(28px) brightness(0.65)','the ambient canvas copy is blurred hard and dims with the wallpaper');
  slider.value='40';slider.oninput();
  assert.equal(video.style.filter,'brightness(0.4)','the slider must dim the wallpaper immediately');
  assert.equal(still.style.filter,'brightness(0.4)','the poster must dim identically');
  assert.equal(canvas.style.filter,'brightness(0.4)','the canvas must dim identically');
  assert.equal(canvasBg.style.filter,'blur(28px) brightness(0.4)','the ambient copy dims identically');
  assert.equal(store.get('swb-dim'),'40','the dim choice must persist');
  slider.value='99';slider.oninput();
  assert.equal(video.style.filter,'brightness(0.99)');
  slider.value='500';slider.oninput();
  assert.equal(video.style.filter,'brightness(1)','values above 100 must not over-brighten');
  assert.equal(active(),false,'a URL is not proof that the media is playable');
  assert.equal(video.style.display,'none');
  assert.equal(still.style.display,'none');
  assert.equal(images.length,1,'poster must preload');
  images[0].onload();
  assert.equal(active(),true,'verified poster provides safe fallback');
  assert.equal(still.style.display,'block');
  video.handlers.playing();
  assert.equal(video.style.display,'block');
  assert.equal(still.style.display,'none','poster must not ghost over video');
  video.error={code:4,message:'Media load rejected by URL safety check'};
  video.handlers.error();
  assert.equal(still.style.display,'block','failed video should fall back to verified poster');
  assert.match(label.textContent,/Media load rejected by URL safety check/);
  video.handlers.waiting();video.handlers.stalled();
  assert.match(label.textContent,/Media load rejected by URL safety check/,'a stalled event cannot hide the error');
  // A play() rejection must include video.error.message and remain sticky.
  video.playImpl=()=>Promise.reject({name:'NotSupportedError'});
  video.handlers.playing(); // A real playing event clears the previously sticky error.
  click('Off');click('Live');
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(label.textContent,/NotSupportedError/);
  assert.match(label.textContent,/Media load rejected/);
  video.playImpl=()=>Promise.resolve();
  returnError=true;await tick();
  assert.equal(active(),false,'helper disconnect must restore opaque Spotify');
  assert.equal(body.classes.has('swb-proto-color'),false);
  returnError=false;await tick();
  assert.equal(active(),true,'recovery restores available still without revision change');
  click('Still');assert.equal(still.style.display,'block');
  click('Color');assert.equal(active(),false);assert.equal(body.classes.has('swb-proto-color'),true);
  click('Off');assert.equal(video.src,undefined,'Off must release the video resource');
  assert.equal(active(),false);
  // No still and no video must never leave Spotify transparent.
  state={status:'Detection unavailable',revision:'r2',color:'#000000',mediaUrl:null,stillUrl:null};
  click('Live');await tick();
  assert.equal(active(),false,'no media means no transparency');
  click('Still');assert.equal(active(),false,'Still mode without image must be safe');
  // Image error must not make background transparent.
  state={status:'Preparing video',revision:'r3',mediaUrl:null,stillUrl:'http://127.0.0.1/still'};
  await tick();images.at(-1).onerror();assert.equal(active(),false);
  // A new wallpaper must be refreshed even if endpoint path remains constant.
  state={status:'Live ready',revision:'r4',mediaUrl:'http://127.0.0.1/media?key=a',stillUrl:'http://127.0.0.1/still?key=a'};
  click('Live');await tick();images.at(-1).onload();video.handlers.playing();
  const original=video.src;
  state={...state,revision:'r5'};await tick();
  assert.notEqual(video.src,original,'new revision reloads same media endpoint');
  assert.equal(active(),false,'new rendition must be proven playable or have a loaded still');
  images.at(-1).onload();assert.equal(active(),true);
  // A helper that responds HTTP 200 but reports unavailable detection is not media-ready.
  state={...state,status:'Detection unavailable'};await tick();
  assert.equal(active(),false,'detector unavailable must not leave a transparent UI');
  // Status suffix (behavioural): only Unsupported or 'Scene preview' carry a type, and never free text.
  const labelNow=()=>label.textContent;
  state={status:'Live ready',revision:'r6',color:'#111111',mediaUrl:null,stillUrl:null,type:'Scene preview'};
  await tick();assert.match(labelNow(),/\(Scene preview\)/,'a Scene preview must be labelled');
  state={...state,revision:'r7',type:'Video'};await tick();
  assert.doesNotMatch(labelNow(),/\(Video\)/,'a plain Video carries no suffix');
  state={status:'Unsupported wallpaper',revision:'r8',color:'#111111',mediaUrl:null,stillUrl:null,type:'Scene'};
  await tick();assert.match(labelNow(),/Unsupported wallpaper \(Scene\)/);
  assert.equal(active(),false,'Unsupported must still leave Spotify opaque');
  state={...state,revision:'r9',type:'<img src=x onerror=1>'};await tick();
  assert.doesNotMatch(labelNow(),/[<>=]/,'free text from the helper must never reach the label');
  // A rejected key (HTTP 403) is reported as such, not as a connection problem; both stay opaque.
  forbid=true;await tick();
  assert.match(labelNow(),/rejected the key/);assert.equal(active(),false);
  returnError=true;forbid=false;await tick();
  assert.match(labelNow(),/Helper unavailable/,'a connection failure keeps its own message');
  returnError=false;await tick();
  // ---- Album Art Backdrop (internal id 'album-art') ----
  // Opt-in fifth mode: cover from this client's own player data, helper-independent,
  // fail-safe without a verified cover, and never showing an unrelated old album as current.
  click('Art');
  assert.equal(active(),false,'Art without a verified cover must leave Spotify opaque');
  assert.equal(album.style.display,'none');
  assert.equal(scrim.style.display,'none');
  assert.equal(focal.style.display,'none');
  assert.match(label.textContent,/Art: waiting for cover/);
  const artInputs=controls.children.filter(c=>c.tag==='input');
  assert.equal(artInputs.length,3,'Art adds blur and darkness sliders alongside the dim slider');
  const [,blurS,darkS]=artInputs;
  assert.equal(blurS.value,'22','Ambient starts at the approved 22px blur');
  assert.equal(darkS.value,'45','Ambient starts at the approved 45% darkness');
  assert.equal(album.style.filter,'blur(22px) brightness(1)','the dim slider composes with the blur');
  // DOM fallback first: without the Spicetify API, the bottom-bar cover feeds the backdrop.
  document.querySelector=()=>({src:'https://i.scdn.co/image/ab67616d00004851aaaaaaaaaaaaaaaa'});
  await tick();
  const domImg=images.at(-1);
  assert.equal(domImg.src,'https://i.scdn.co/image/ab67616d0000b273aaaaaaaaaaaaaaaa',
    'a 64px DOM cover is rewritten to the 640px variant per the client\'s own size map');
  domImg.onload();
  assert.equal(active(),true,'a verified DOM cover unlocks Art even with the helper unavailable');
  assert.equal(album.style.display,'block');
  assert.equal(scrim.style.background,'rgba(0,0,0,0.450)');
  assert.equal(focal.style.display,'none','Ambient shows no crisp focal layer');
  // The client API takes priority once it appears (the wrapper may initialize late).
  let songchange=null,removed=0;
  context.window.Spicetify={Player:{data:{item:{uri:'spotify:track:one',metadata:{image_xlarge_url:'https://i.scdn.co/image/ab67616d0000b2731111111111111111'}}},
    addEventListener:(k,fn)=>{if(k==='songchange')songchange=fn;},removeEventListener:()=>{removed++;}}};
  await tick();
  assert.equal(typeof songchange,'function','the verified songchange event must be bound');
  const apiImg=images.at(-1);
  assert.equal(apiImg.src,'https://i.scdn.co/image/ab67616d0000b2731111111111111111','metadata artwork is preferred over the DOM fallback');
  assert.equal(active(),false,'the old cover is cleared while the replacement preloads');
  apiImg.onload();
  assert.equal(album.style.backgroundImage,'url("https://i.scdn.co/image/ab67616d0000b2731111111111111111")');
  assert.equal(active(),true);
  // Track change: the new artwork must verify before it shows; stale loads are discarded.
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:two',metadata:{image_large_url:'https://i.scdn.co/image/ab67616d000048512222222222222222'}}};
  songchange();
  const swapImg=images.at(-1);
  assert.equal(swapImg.src,'https://i.scdn.co/image/ab67616d0000b2732222222222222222','a 64px metadata URL is upgraded to 640px');
  assert.notEqual(album.style.backgroundImage,'url("https://i.scdn.co/image/ab67616d0000b2732222222222222222")','old art must not ghost as current');
  swapImg.onload();
  assert.equal(album.style.backgroundImage,'url("https://i.scdn.co/image/ab67616d0000b2732222222222222222")');
  assert.equal(active(),true);
  // Sliders live-edit the backdrop, persist per style, and reset only the current style.
  blurS.value='0';blurS.oninput();
  assert.equal(album.style.filter,'blur(0px) brightness(1)','blur is live-editable');
  darkS.value='20';darkS.oninput();
  assert.equal(scrim.style.background,'rgba(0,0,0,0.200)','darkness is live-editable');
  let prefs=JSON.parse(store.get('swb-album'));
  assert.equal(prefs.ambient.blur,0);
  assert.equal(prefs.ambient.darkness,20);
  assert.equal(prefs.style,'ambient');
  const styleBtn=controls.children.find(b=>typeof b.textContent==='string'&&b.textContent.startsWith('Style'));
  assert.ok(styleBtn,'Art needs an Ambient/Immersive style toggle');
  styleBtn.onclick();
  assert.match(styleBtn.textContent,/Immersive/);
  assert.equal(focal.style.display,'block','Immersive shows the crisp focal cover');
  assert.equal(blurS.value,'22','switching styles restores that style\'s saved blur');
  assert.equal(darkS.value,'45','switching styles restores that style\'s saved darkness');
  assert.match(scrim.style.background,/radial-gradient/,'Immersive darkens with a localized vignette');
  assert.equal(album.classes.has('swb-proto-motion'),true,'subtle motion is on by default');
  blurS.value='40';blurS.oninput();
  styleBtn.onclick();
  assert.match(styleBtn.textContent,/Ambient/);
  assert.equal(focal.style.display,'none');
  assert.equal(blurS.value,'0','the per-style preference survives the style round trip');
  blurS.ondblclick();
  assert.equal(blurS.value,'22','reset restores the approved default blur for this style');
  assert.equal(darkS.value,'45','reset restores the approved default darkness for this style');
  prefs=JSON.parse(store.get('swb-album'));
  assert.equal(prefs.ambient.blur,22);assert.equal(prefs.ambient.darkness,45);
  assert.equal(prefs.immersive.blur,40,'reset must not delete the other style\'s preference');
  // ---- Canvas Backdrop: animated canvas over the static cover fallback ------------------
  // The canvas keys live in the same metadata the cover uses; only VIDEO types on the
  // Spotify canvas host (canvaz.scdn.co) animate, everything else keeps the static cover.
  // This client build cannot decode the canvas H.264 itself (verified live 2026-11-14), so
  // the validated URL is relayed to the helper's /v1/canvas endpoint, which re-validates the
  // same shape and answers with a WebM rendition from its process memory.
  const relayFor=u=>'http://127.0.0.1:47691/v1/canvas?key='+'a'.repeat(64)+'&src='+encodeURIComponent(u);
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:six',
    metadata:{image_xlarge_url:'https://i.scdn.co/image/ab67616d0000b2736666666666666666666666666',
      'canvas.type':'VIDEO_LOOPING_RANDOM','canvas.fileId':'feedfacefeedface',
      'canvas.url':'https://canvaz.scdn.co/upload/artist/a/video/b.cnvs.mp4'}}};
  songchange();
  const canvasImg=images.at(-1);
  assert.equal(canvas.src,relayFor('https://canvaz.scdn.co/upload/artist/a/video/b.cnvs.mp4'),'a VIDEO canvas on the Spotify host is relayed through the helper');
  assert.equal(canvas.style.display,'none','the canvas is hidden until the replacement actually plays');
  canvas.handlers.playing();
  assert.equal(canvas.style.display,'block','a playing canvas becomes the animated backdrop');
  assert.equal(active(),true,'canvas motion keeps the wallpaper active even while the new cover preloads');
  assert.equal(album.style.display,'none','the album wash is not required while the canvas plays');
  assert.equal(scrim.style.display,'block','the darkness scrim still applies above the canvas');
  assert.equal(focal.style.display,'none','Ambient shows no focal layer');
  assert.match(label.textContent,/Art: Canvas motion/);
  canvasImg.onload();
  assert.equal(album.style.display,'block','the static cover stays mounted beneath the canvas as fallback');
  assert.equal(canvas.style.display,'block');
  // Fit is the default presentation: the sharp copy letterboxes (contain) and the blurred
  // ambient copy fills the sides; the mirror only ever plays the verified rendition.
  assert.equal(canvas.classes.has('swb-proto-fit'),true,'Fit is the default canvas presentation');
  assert.equal(canvasBg.style.display,'block','the ambient copy fills the letterbox bars in Fit');
  assert.equal(canvasBg.src,canvas.src,'the ambient mirror plays the same verified rendition');
  assert.equal(canvasBg.paused,false,'the ambient copy plays with the sharp loop');
  // Immersive + playing canvas: the crisp cover shrinks into its corner only while the
  // canvas actually plays (owner request); Ambient keeps hiding the focal layer.
  styleBtn.onclick();
  assert.match(styleBtn.textContent,/Immersive/);
  assert.equal(focal.style.display,'block');
  assert.equal(focal.classes.has('swb-proto-corner'),true,'a playing canvas moves the crisp cover into the corner');
  styleBtn.onclick();
  assert.equal(focal.style.display,'none','Ambient shows no focal layer, corner class or not');
  // The Fill toggle: the sharp copy returns to the full-window crop and the ambient copy
  // goes idle; the choice persists under its own key, separate from the cover prefs.
  const fitBtn=controls.children.find(b=>b.textContent==='Fit');
  assert.ok(fitBtn,'Art needs a Fit/Fill presentation toggle');
  fitBtn.onclick();
  assert.equal(fitBtn.textContent,'Fill');
  assert.equal(canvas.classes.has('swb-proto-fit'),false,'Fill restores the full-window crop');
  assert.equal(canvasBg.style.display,'none','the ambient copy is idle in Fill (the canvas covers everything)');
  assert.equal(canvasBg.paused,true,'the ambient copy pauses in Fill instead of decoding unseen');
  assert.deepEqual(JSON.parse(store.get('swb-canvas')),{version:1,fill:true,on:true},'the Fill choice persists under swb-canvas (the switch defaults to on)');
  fitBtn.onclick();
  assert.equal(fitBtn.textContent,'Fit');
  assert.equal(canvasBg.style.display,'block','toggling back to Fit resumes the warm ambient source');
  assert.equal(canvasBg.src,canvas.src);
  // ---- Canvas on/off switch (v0.2.7 review round): an opt-out toggle on the Art row -----
  // Off releases the loop and its mirror immediately and stops every canvas query — a
  // track change while off must not even ask the client's GraphQL endpoint. On re-resolves
  // the current track right away instead of waiting for the next one.
  const canvasBtn=controls.children.find(b=>b.textContent==='Canvas on');
  assert.ok(canvasBtn,'Art needs a Canvas on/off switch');
  assert.equal(canvasBtn.style.display,'','the canvas switch belongs to the Art row');
  canvasBtn.onclick();
  assert.equal(canvasBtn.textContent,'Canvas off','the switch label tracks the state');
  assert.deepEqual(JSON.parse(store.get('swb-canvas')),{version:1,fill:false,on:false},'the off choice persists with the canvas payload');
  assert.equal(canvas.src,undefined,'switching the canvas off releases the loop at once');
  assert.equal(canvasBg.src,undefined,'switching the canvas off releases the ambient mirror too');
  assert.equal(canvasBg.style.display,'none');
  assert.equal(canvas.style.display,'none');
  assert.equal(focal.classes.has('swb-proto-corner'),false,'the crisp cover returns to center when the canvas is off');
  let gqlOffRequests=[];
  context.window.Spicetify.GraphQL={Definitions:{canvas:{name:'canvas'}},
    Request:async(def,vars)=>{gqlOffRequests.push(vars.trackUri);
      return {data:{trackUnion:{canvas:{type:'VIDEO_LOOPING_RANDOM',url:'https://canvaz.scdn.co/upload/artist/a/video/a.cnvs.mp4'}}}};}};
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:sixb',
    metadata:{image_xlarge_url:'https://i.scdn.co/image/ab67616d0000b2737777777777777777777777777'}}};
  songchange();
  await tick();
  assert.deepEqual(gqlOffRequests,[],'no canvas query runs while the canvas is switched off');
  assert.equal(canvas.src,undefined,'the canvas stays released while off');
  images.at(-1).onload();
  assert.equal(active(),true,'the static cover fallback keeps the wallpaper alive while the canvas is off');
  canvasBtn.onclick();
  assert.equal(canvasBtn.textContent,'Canvas on');
  assert.deepEqual(JSON.parse(store.get('swb-canvas')),{version:1,fill:false,on:true},'the on choice persists');
  await tick();
  assert.equal(canvas.src,relayFor('https://canvaz.scdn.co/upload/artist/a/video/a.cnvs.mp4'),'switching on re-resolves the current track');
  canvas.handlers.playing();
  assert.equal(canvas.style.display,'block','a switched-on canvas animates again');
  assert.equal(canvasBg.style.display,'block','the ambient mirror returns in Fit');
  // Remove the query stub again: the following pre-existing blocks rely on the query being
  // absent (their release path is then synchronous and asserted without a tick).
  context.window.Spicetify.GraphQL=undefined;
  // Ambient mirror phase guard: a visible drift snaps the mirror back, but never issues a
  // second seek while the mirror is still seeking (the seeking-stutter class of bugs).
  canvas.currentTime=5;canvasBg.currentTime=4;
  await tick();
  assert.equal(canvasBg.currentTime,5,'a visible drift snaps the mirror back into phase');
  canvas.currentTime=9;canvasBg.seeking=true;
  await tick();
  assert.equal(canvasBg.currentTime,5,'no new seek is issued while the mirror is already seeking');
  canvasBg.seeking=false;
  // An IMAGE/GIF canvas (or any non-VIDEO type) must not animate the backdrop.
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:seven',
    metadata:{image_xlarge_url:'https://i.scdn.co/image/ab67616d0000b2737777777777777777777777777',
      'canvas.type':'IMAGE','canvas.url':'https://canvaz.scdn.co/upload/artist/a/video/c.cnvs.jpg'}}};
  songchange();
  assert.equal(canvas.src,undefined,'a non-VIDEO canvas releases the loop');
  assert.equal(canvas.style.display,'none');
  assert.equal(canvasBg.src,undefined,'the ambient mirror is released with the sharp loop');
  assert.equal(focal.classes.has('swb-proto-corner'),false,'no canvas means the cover returns to center');
  images.at(-1).onload();
  assert.equal(active(),true,'the static cover fallback keeps the wallpaper alive without a canvas');
  // A canvas URL off the Spotify canvas host is rejected like a missing canvas.
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:eight',
    metadata:{image_xlarge_url:'https://i.scdn.co/image/ab67616d0000b2738888888888888888888888888',
      'canvas.type':'VIDEO_LOOPING_RANDOM','canvas.url':'https://evil.example/video/x.cnvs.mp4'}}};
  songchange();
  assert.equal(canvas.src,undefined,'a foreign host is rejected, never loaded');
  images.at(-1).onload();
  assert.equal(active(),true);
  // The client's own canvas query is the fallback when metadata is silent: a Track
  // response with a canvas loads it, "no canvas" keeps the static cover.
  let gqlRequests=[];
  context.window.Spicetify.GraphQL={Definitions:{canvas:{name:'canvas'}},
    Request:async(def,vars)=>{gqlRequests.push(vars.trackUri);
      return {data:{trackUnion:{__typename:'Track',canvas:vars.trackUri==='spotify:track:nine'
        ?{type:'VIDEO_LOOPING_RANDOM',url:'https://canvaz.scdn.co/upload/artist/a/video/d.cnvs.mp4'}:null}}};}};
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:nine',
    metadata:{image_xlarge_url:'https://i.scdn.co/image/ab67616d0000b2739999999999999999999999999'}}};
  await tick();
  assert.deepEqual(gqlRequests,['spotify:track:nine'],'a silent metadata canvas asks the client query once');
  assert.equal(canvas.src,relayFor('https://canvaz.scdn.co/upload/artist/a/video/d.cnvs.mp4'));
  canvas.handlers.playing();
  assert.match(label.textContent,/Art: Canvas motion/);
  // A failing query behaves like "no canvas" and the static cover stays in charge.
  context.window.Spicetify.GraphQL.Request=async()=>{throw Error('offline');};
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:ten',
    metadata:{image_xlarge_url:'https://i.scdn.co/image/ab67616d0000b273aaaaaaaaaaaaaaaaaaaaaaaa'}}};
  songchange();
  await tick();
  assert.equal(canvas.src,undefined,'a failed query releases the canvas instead of wedging');
  images.at(-1).onload();
  assert.equal(active(),true,'static cover fallback after query failure');
  // A canvas that fails to play is retried after ~15 polls (like a failed cover) without
  // hammering the CDN, and the static cover covers the gap.
  let plays=0;
  canvas.playImpl=()=>{plays++;return Promise.reject({name:'NotSupportedError'});};
  context.window.Spicetify.GraphQL.Request=async()=>({data:{trackUnion:{__typename:'Track',canvas:null}}});
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:eleven',
    metadata:{image_xlarge_url:'https://i.scdn.co/image/ab67616d0000b273bbbbbbbbbbbbbbbbbbbbbbbb',
      'canvas.type':'VIDEO_LOOPING_RANDOM','canvas.url':'https://canvaz.scdn.co/upload/artist/a/video/e.cnvs.mp4'}}};
  songchange();
  await tick();
  assert.equal(canvas.src,relayFor('https://canvaz.scdn.co/upload/artist/a/video/e.cnvs.mp4'));
  const playsAfterFirst=plays;
  for(let i=0;i<13;i++)await tick();
  assert.equal(plays,playsAfterFirst,'no re-attempt before ~15 polls');
  await tick();await tick();
  assert.equal(plays,playsAfterFirst+1,'the failed loop is retried after ~15 polls');
  canvas.playImpl=null;
  images.at(-1).onload();
  // An unavailable canvas query must be re-probed by the ~15-tick retry: the definition can
  // register late (early client start), and losing the canvas for the whole track until the
  // next track change would be avoidable.
  const gqlAtTwelve=relayFor('https://canvaz.scdn.co/upload/artist/a/video/f.cnvs.mp4');
  context.window.Spicetify.GraphQL=undefined;
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:twelve',
    metadata:{image_xlarge_url:'https://i.scdn.co/image/ab67616d0000b273cccccccccccccccccccccccc'}}};
  songchange();
  assert.equal(canvas.src,undefined,'an unavailable canvas query releases the loop like "no canvas"');
  context.window.Spicetify.GraphQL={Definitions:{canvas:{name:'canvas'}},
    Request:async()=>({data:{trackUnion:{canvas:{type:'VIDEO_LOOPING_RANDOM',url:'https://canvaz.scdn.co/upload/artist/a/video/f.cnvs.mp4'}}}})};
  for(let i=0;i<16;i++)await tick();
  assert.equal(canvas.src,gqlAtTwelve,'a late-registered canvas query is re-probed by the retry path');
  // Retry discipline (review round): at most 3 attempts per track with a growing backoff
  // (15/30/60 polls). After the third attempt the client's query is left alone for the
  // rest of the track; the budget resets on the next track change.
  let gqlCount=0;
  canvas.playImpl=()=>Promise.reject({name:'NotSupportedError'});
  context.window.Spicetify.GraphQL={Definitions:{canvas:{name:'canvas'}},
    Request:async()=>{gqlCount++;return {data:{trackUnion:{canvas:{type:'VIDEO_LOOPING_RANDOM',url:'https://canvaz.scdn.co/upload/artist/a/video/0.cnvs.mp4'}}}};}};
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:fourteen',metadata:{}}};
  songchange();
  await tick();
  assert.equal(gqlCount,1,'a new track resolves its canvas exactly once');
  const countAfterFirst=gqlCount;
  for(let i=0;i<14;i++)await tick();
  assert.equal(gqlCount,countAfterFirst,'no re-probe before the first backoff window closes');
  await tick();
  assert.equal(gqlCount,countAfterFirst+1,'retry 1 fires after 15 polls');
  for(let i=0;i<29;i++)await tick();
  assert.equal(gqlCount,countAfterFirst+1,'no re-probe before the second backoff window closes');
  await tick();
  assert.equal(gqlCount,countAfterFirst+2,'retry 2 fires after 30 more polls');
  for(let i=0;i<59;i++)await tick();
  assert.equal(gqlCount,countAfterFirst+2,'no re-probe before the third backoff window closes');
  await tick();
  assert.equal(gqlCount,countAfterFirst+3,'retry 3 fires after 60 more polls');
  for(let i=0;i<80;i++)await tick();
  assert.equal(gqlCount,countAfterFirst+3,'the cap holds: no fourth attempt for this track');
  // A canvas that plays and THEN errors must re-enter the retry path instead of wedging
  // silently until the next track (the old handler only recorded failures while a load
  // was still pending).
  canvas.playImpl=null;
  let gqlFifteen=0;
  context.window.Spicetify.GraphQL={Definitions:{canvas:{name:'canvas'}},
    Request:async()=>{gqlFifteen++;return {data:{trackUnion:{canvas:{type:'VIDEO_LOOPING_RANDOM',url:'https://canvaz.scdn.co/upload/artist/a/video/1.cnvs.mp4'}}}};}};
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:fifteen',metadata:{}}};
  songchange();
  await tick();
  assert.equal(canvas.src,relayFor('https://canvaz.scdn.co/upload/artist/a/video/1.cnvs.mp4'));
  assert.equal(gqlFifteen,1);
  canvas.handlers.playing();
  assert.equal(canvas.style.display,'block');
  canvas.handlers.error();
  assert.equal(canvas.style.display,'none','a mid-track canvas failure falls back to the static cover');
  for(let i=0;i<14;i++)await tick();
  assert.equal(gqlFifteen,1,'a mid-track error waits out the backoff before re-probing');
  await tick();
  assert.equal(gqlFifteen,2,'a mid-track error re-enters the capped retry path');
  // A GraphQL failure is itself a retryable failure now: the query is re-probed under the
  // same cap/backoff instead of treating the track as canvas-less for good.
  let gqlSixteen=0;
  context.window.Spicetify.GraphQL={Definitions:{canvas:{name:'canvas'}},
    Request:async()=>{gqlSixteen++;throw Error('offline');}};
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:sixteen',metadata:{}}};
  songchange();
  await tick();
  assert.equal(canvas.src,undefined,'a failed query releases the canvas');
  assert.equal(gqlSixteen,1);
  for(let i=0;i<14;i++)await tick();
  assert.equal(gqlSixteen,1,'a failed query waits out the backoff too');
  await tick();
  assert.equal(gqlSixteen,2,'a failed query is re-probed by the capped retry');
  // ---- Off while a canvas query is in flight must not leave a stray loading canvas ----
  // (review round 3, bug 1): the toggle invalidates the in-flight continuation (canvasSeq),
  // the continuation itself checks the switch, and every later refresh releases any source
  // that still raced onto the element. The label must never disagree with the element.
  // BEHAVIORAL coverage (packet review round 2): the assertion below runs after a
  // microtask-only flush, BEFORE any poll, so the off-branch release in refreshCanvas
  // cannot mask a broken guard — removing the canvasSeq bump, the continuation's
  // canvasOn check or loadCanvas's null-guard makes this fail at once.
  let inflight=true,releaseInFlight=null,gqlInflightQ=0;
  const gqlAnswer={data:{trackUnion:{canvas:{type:'VIDEO_LOOPING_RANDOM',
    url:'https://canvaz.scdn.co/upload/artist/a/video/2.cnvs.mp4'}}}};
  context.window.Spicetify.GraphQL={Definitions:{canvas:{name:'canvas'}},
    Request:async()=>{gqlInflightQ++;return inflight?new Promise(res=>{releaseInFlight=()=>{inflight=false;res(gqlAnswer);};}):Promise.resolve(gqlAnswer);}};
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:seventeen',
    metadata:{image_xlarge_url:'https://i.scdn.co/image/ab67616d0000b2736666666666666666666666666'}}};
  songchange();
  await new Promise(r=>setImmediate(r)); // let the query actually start
  assert.equal(gqlInflightQ,1,'the new track resolved with exactly one query');
  assert.equal(canvas.src,undefined,'a pending query has not set a source yet');
  canvasBtn.onclick(); // the switch is on → turns off while the query is in flight
  assert.equal(canvasBtn.textContent,'Canvas off');
  assert.equal(canvas.src,undefined,'a switched-off canvas has no source while the query is pending');
  releaseInFlight();
  await new Promise(r=>setImmediate(r)); // flush ONLY microtasks — no poll has run
  assert.equal(canvas.src,undefined,'the late answer must not reach a switched-off canvas, even before any poll');
  assert.equal(gqlInflightQ,1,'a dropped answer triggers no new query while off');
  assert.equal(canvas.style.display,'none');
  await tick();
  assert.equal(canvas.src,undefined,'later polls keep the switched-off canvas released, never resurrect it');
  assert.equal(gqlInflightQ,1,'no query while off');
  canvasBtn.onclick(); // on again: the same track re-resolves with a fresh query
  await tick();
  assert.equal(canvas.src,relayFor('https://canvaz.scdn.co/upload/artist/a/video/2.cnvs.mp4'),'switching on re-resolves the current track');
  assert.equal(gqlInflightQ,2,'re-enabling issued exactly one new query');
  canvas.handlers.playing();
  assert.equal(canvas.style.display,'block');
  context.window.Spicetify.GraphQL=undefined; // restore for the following blocks
  // A play-briefly-then-error loop must not defeat the cap (review round 3, bug 4): every
  // brief play resets the backoff budget, but the absolute per-track attempt counter does
  // not reset on playing — the cycling canvas stops after 8 attempts (9 queries including
  // the initial resolve) instead of retrying forever with one helper request per cycle.
  canvas.playImpl=null;
  let gqlSeventeen=0;
  context.window.Spicetify.GraphQL={Definitions:{canvas:{name:'canvas'}},
    Request:async()=>{gqlSeventeen++;return {data:{trackUnion:{canvas:{type:'VIDEO_LOOPING_RANDOM',url:'https://canvaz.scdn.co/upload/artist/a/video/3.cnvs.mp4'}}}};}};
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:seventeenb',metadata:{}}};
  songchange();
  await tick();
  assert.equal(gqlSeventeen,1);
  for(let cycle=0;cycle<12;cycle++){
    canvas.handlers.playing();
    canvas.handlers.error();
    for(let i=0;i<15;i++)await tick();
  }
  assert.ok(gqlSeventeen<=9,'the absolute per-track cap bounds the retries even when every play is brief (got '+gqlSeventeen+')');
  assert.equal(canvas.style.display,'none','a capped track keeps the static cover');
  context.window.Spicetify.GraphQL=undefined;
  // The single-row panel hides the wallpaper-only controls while Art is active, and the
  // status label keeps its full text available on hover.
  const nextB=controls.children.find(b=>b.textContent==='Next'),retryB=controls.children.find(b=>b.textContent==='Retry');
  assert.ok(nextB&&retryB,'Next and Retry buttons must exist');
  assert.equal(nextB.style.display,'none','Next is a wallpaper control: hidden in Art mode');
  assert.equal(retryB.style.display,'none','Retry is a wallpaper control: hidden in Art mode');
  assert.equal(label.title,label.textContent,'the ellipsized status keeps its full text on hover');
  // Cover-less track: an unrelated old album must never stay as if current.
  document.querySelector=()=>null;
  context.window.Spicetify.Player.data={item:null};
  songchange();
  assert.equal(active(),false,'a cover-less track drops the backdrop instead of keeping stale art');
  assert.equal(album.style.display,'none');
  assert.match(label.textContent,/Art: waiting for cover/);
  // Spotify image URIs are accepted and converted to i.scdn.co https URLs (the field values
  // are not guaranteed to be https in every item shape); small sizes still upgrade to 640px.
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:three',metadata:{image_url:'spotify:image:ab67616d00004851cafecafecafecafecafecafe'}}};
  await tick();
  const uriImg=images.at(-1);
  assert.equal(uriImg.src,'https://i.scdn.co/image/ab67616d0000b273cafecafecafecafecafecafe','a spotify:image URI is converted and upgraded');
  uriImg.onload();
  assert.equal(active(),true);
  // A transient total failure retries after ~15 polls instead of wedging on 'waiting for
  // cover' until the next track, and never hammers the CDN on every poll.
  const failedCount=images.length;
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:four',metadata:{image_large_url:'https://i.scdn.co/image/ab67616d00004851ffffffffffffffffffffffff'}}};
  songchange();
  images.at(-1).onerror(); // the upgraded 640px candidate fails
  assert.equal(images.length,failedCount+2,'the original URL is tried after the upgraded one fails');
  images.at(-1).onerror(); // the original fails too: total failure
  assert.equal(active(),false,'all candidates failing leaves Spotify opaque');
  await tick();
  assert.equal(images.length,failedCount+2,'no immediate re-attempt after a total failure');
  for(let i=0;i<15;i++)await tick();
  assert.equal(images.length,failedCount+3,'the failed artwork is retried after ~15 polls');
  images.at(-1).onload();
  assert.equal(active(),true,'recovery after a transient failure');
  // Cover work pauses while Spotify is hidden and resumes on the next visible poll.
  document.hidden=true;
  context.window.Spicetify.Player.data={item:{uri:'spotify:track:five',metadata:{image_xlarge_url:'https://i.scdn.co/image/ab67616d0000b2735555555555555555555555555'}}};
  const beforeHidden=images.length;
  await tick();
  assert.equal(images.length,beforeHidden,'no cover preload while Spotify is hidden');
  document.hidden=false;
  await tick();
  assert.equal(images.length,beforeHidden+1,'the cover preloads once visible again');
  images.at(-1).onload();
  assert.equal(active(),true);
  click('Off');
  assert.equal(canvas.src,undefined,'Off must release the canvas resource too');
  assert.equal(canvasBg.src,undefined,'Off must release the ambient mirror too');
  assert.equal(canvas.style.display,'none');
  assert.equal(nextB.style.display,'','wallpaper controls return outside Art mode');
  assert.equal(retryB.style.display,'','wallpaper controls return outside Art mode');
  assert.equal(JSON.parse(store.get('swb-mode')).mode,'Off','a mode click persists only the mode id');
  // Collapse toggle: the chevron is the row's last control; toggling flips the chevron and
  // aria state, marks the row, and persists the choice.
  const collapseBtn=controls.children.at(-1);
  assert.equal(collapseBtn.id,'swb-proto-collapse','the collapse toggle is the last control in the row');
  assert.equal(collapseBtn.textContent,'‹','the row starts expanded');
  assert.equal(collapseBtn['aria-expanded'],'true');
  collapseBtn.onclick();
  assert.equal(controls.classes.has('swb-proto-collapsed'),true,'collapsing marks the row');
  assert.equal(collapseBtn.textContent,'›','the collapsed row shows the expand chevron');
  assert.equal(collapseBtn['aria-expanded'],'false','aria tracks the visible state');
  assert.equal(JSON.parse(store.get('swb-ui')).collapsed,true,'the collapsed choice is persisted');
  assert.equal(JSON.parse(store.get('swb-ui')).version,1);
  collapseBtn.onclick();
  assert.equal(controls.classes.has('swb-proto-collapsed'),false,'expanding restores the row');
  assert.equal(collapseBtn['aria-expanded'],'true');
  assert.equal(JSON.parse(store.get('swb-ui')).collapsed,false);
  video.src='http://127.0.0.1:47691/v1/media?rev=stop-test';
  context.window.__spotifyWallpaperBridge.stop();
  assert.equal(body.children.filter(x=>x.isConnected&&typeof x.id==='string'&&x.id.startsWith('swb-proto-')).length,0,
    'stop removes the injected nodes (Spotify\'s own #main stays)');
  assert.equal(mainEl.isConnected,true);
  assert.equal(video.src,undefined,'stop releases the video source via the shared releaseMedia');
  assert.equal(Object.keys(document.listeners).length,0);
  assert.equal(removed,1,'stop must detach the songchange listener');
  console.log('PASS: safe layering, validated image, playback errors, fallback, reconnect, URL revisions, modes, album-art, cleanup');
})().catch(e=>{console.error(e);process.exitCode=1;});
// ---- fresh-VM checks: persistence and safe mode in clean environments -------------------
// The main flow runs the template once with one storage state; these blocks start a fresh
// context per case so a stored value can be seeded (and corrupted) freely.
function freshVm(opts){
  opts=opts||{};
  const store=new Map();
  if(opts.mode!==undefined)store.set('swb-mode',opts.mode);
  if(opts.ui!==undefined)store.set('swb-ui',opts.ui);
  const body=new Element('body'),head=new Element('head'),images=[];
  if(opts.dropPrepend)body.prepend=()=>{};
  const idMap=new Map();
  const doc={head,body,hidden:false,querySelector:null,listeners:{},
    createElement:tag=>{const el=new Element(tag);if(tag==='img')images.push(el);return el;},
    addEventListener(k,fn){this.listeners[k]=fn;},removeEventListener(k){delete this.listeners[k];}};
  if(opts.getElementById===true){
    head.appendChild=x=>{if(x&&x.id)idMap.set(x.id,x);x.isConnected=true;head.children.push(x);return x;};
    doc.getElementById=id=>idMap.get(id)||null;
  }else if(typeof opts.getElementById==='function'){
    doc.getElementById=opts.getElementById;
  }
  // An already-mounted Spotify app root: the layers must be inserted before it (late-mount case).
  if(opts.mainInBody){
    const mainEl=new Element('div');mainEl.id='main';
    body.appendChild(mainEl);
    if(opts.getElementById===true)idMap.set('main',mainEl);
  }
  // A nested app root: #main is not a direct body child (the mount anchors on its parent).
  if(opts.nestedMain){
    const wrapper=new Element('div');wrapper.id='swb-test-wrapper';
    body.appendChild(wrapper);
    const mainEl=new Element('div');mainEl.id='main';
    wrapper.appendChild(mainEl);
    if(opts.getElementById===true)idMap.set('main',mainEl);
  }
  // A fake MutationObserver (the real one only exists in browsers): the test drives the
  // captured callback manually; the template's debounce resolves synchronously here
  // because this VM's setTimeout runs its callback at once.
  const moInstances=[];let moClass=null;
  if(opts.mutationObserver){
    const MOC=function(cb){this.cb=cb;moInstances.push(this);};
    MOC.prototype.observe=function(){};
    MOC.prototype.disconnect=function(){};
    moClass=MOC;
  }
  const warnings=[];const timers={clearedInt:false,clearedOut:false,cleared:[]};const capturedIntervals=[];
  // A fake Date makes the time-based root-wait grace (round-3 review) deterministic. The
  // start is nonzero on purpose: 0 is the template's "unset" sentinel for mainMissingSince,
  // so a clock parked at 0 could never begin a missing-root stretch.
  const clock={now:1000};let fetchCount=0;
  // The helper's /v1/state payload, mutable per test (e.g. to carry wallpaperChangedAt).
  const statePayload=opts.state||{status:'Live ready',revision:'r1',color:'#456789',
    mediaUrl:'http://127.0.0.1:47691/v1/media?key=a',stillUrl:'http://127.0.0.1:47691/v1/still?key=a'};
  const ctx={document:doc,
    window:{localStorage:{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{store.set(k,String(v));}}},
    AbortController,
    Date:{now:()=>clock.now},
    setInterval:fn=>(capturedIntervals.push(fn),capturedIntervals.length),
    clearInterval(id){timers.clearedInt=true;timers.cleared.push(id);},
    setTimeout(fn){fn();return 1;},clearTimeout(){timers.clearedOut=true;},
    fetch:async()=>{fetchCount++;return {ok:true,json:async()=>statePayload};},
    console:{warn:m=>warnings.push(String(m)),error(){},log(){}}};
  if(moClass)ctx.MutationObserver=moClass;
  return {ctx,store,body,head,images,doc,warnings,timers,intervals:capturedIntervals,idMap,
    moInstances:opts.mutationObserver?moInstances:null,clock,fetches:()=>fetchCount,state:statePayload};
}
const controlsOf=m=>m.body.children.find(c=>c.id==='swb-proto-controls');
// A stored known mode is restored at init; clicking a mode persists it; an unknown, corrupt
// or wrong-version value falls back to Live.
{
  const m=freshVm({mode:JSON.stringify({version:1,mode:'Still'})});
  vm.runInNewContext(source,m.ctx,{filename:'swb-mode-restore.js'});
  const btns=controlsOf(m).children;
  assert.equal(btns.find(b=>b.textContent==='Still')['aria-pressed'],'true','a stored mode is restored at init');
  assert.equal(btns.find(b=>b.textContent==='Live')['aria-pressed'],'false');
  btns.find(b=>b.textContent==='Off').onclick();
  assert.deepEqual(JSON.parse(m.store.get('swb-mode')),{version:1,mode:'Off'},'a mode click persists only the mode id');
}
for(const seed of ['{"broken',JSON.stringify({version:1,mode:'h4x'}),JSON.stringify({version:2,mode:'Off'}),JSON.stringify({version:1,mode:7})]){
  const m=freshVm({mode:seed});
  vm.runInNewContext(source,m.ctx,{filename:'swb-mode-invalid.js'});
  const btns=controlsOf(m).children;
  assert.equal(btns.find(b=>b.textContent==='Live')['aria-pressed'],'true','an unknown or corrupt stored mode falls back to Live: '+seed);
}
// A stored collapsed state is applied at init; toggling persists both directions.
{
  const m=freshVm({ui:JSON.stringify({version:1,collapsed:true})});
  vm.runInNewContext(source,m.ctx,{filename:'swb-collapse-restore.js'});
  const collapse=controlsOf(m).children.at(-1);
  assert.equal(collapse.id,'swb-proto-collapse','the collapse toggle is the row\'s last control');
  assert.equal(collapse.textContent,'›','the stored collapsed state shows the expand chevron');
  assert.equal(collapse['aria-expanded'],'false');
  assert.equal(controlsOf(m).classes.has('swb-proto-collapsed'),true,'the stored collapsed state is applied at init');
  collapse.onclick();
  assert.equal(controlsOf(m).classes.has('swb-proto-collapsed'),false);
  assert.equal(JSON.parse(m.store.get('swb-ui')).collapsed,false,'the expanded choice is stored');
}
// Safe mode: a layer that fails to attach, or a style the DOM cannot find, fails inert -
// timers cleared, document listener detached, nodes removed, Spotify stock, reason exported.
{
  const m=freshVm({dropPrepend:true});
  vm.runInNewContext(source,m.ctx,{filename:'swb-safemode-connect.js'});
  const out=m.ctx.window.__spotifyWallpaperBridge;
  assert.equal(out.safeMode,true,'a layer that fails to attach fails into safe mode');
  assert.equal(out.reason,'injected element not connected');
  assert.equal(typeof out.stop,'function','safe mode exports a no-op stop');
  out.stop();
  assert.equal(m.timers.clearedInt&&m.timers.clearedOut,true,'safe mode clears the timers');
  assert.equal(Object.keys(m.doc.listeners).length,0,'safe mode detaches the document listener');
  assert.equal(m.body.children.filter(x=>x.isConnected).length,0,'safe mode removes the injected nodes');
  assert.equal(m.body.classes.has('swb-proto-active'),false,'safe mode leaves Spotify stock');
  assert.equal(m.warnings.length,1,'safe mode warns exactly once');
  assert.match(m.warnings[0],/^\[SWB\] safe mode: injected element not connected$/);
}
{
  const m=freshVm({getElementById:()=>null});
  vm.runInNewContext(source,m.ctx,{filename:'swb-safemode-style.js'});
  const out=m.ctx.window.__spotifyWallpaperBridge;
  assert.equal(out.safeMode,true,'a style the DOM cannot find fails into safe mode');
  assert.equal(out.reason,'style element unreachable');
  assert.equal(m.body.classes.has('swb-proto-color'),false,'safe mode never applies the mode class');
}
// A healthy DOM (getElementById sees the injected style sheet) must mount normally - the
// safe-mode check must not false-positive.
{
  const m=freshVm({getElementById:true});
  vm.runInNewContext(source,m.ctx,{filename:'swb-healthy.js'});
  const out=m.ctx.window.__spotifyWallpaperBridge;
  assert.equal(out.safeMode,undefined,'a healthy environment never enters safe mode');
  assert.equal(typeof out.stop,'function','the real stop remains exported');
  assert.equal(m.body.children.filter(x=>x.isConnected).length,9,'all layers attach in a healthy environment');
}
// Late first mount: if Spotify's #main already exists when the layers mount, they must be
// inserted BEFORE it — paint order is DOM order at z-index 0, and layers after #main would
// paint the backdrop and its scrim over Spotify's content (invisible to the connectivity
// checks, so this is asserted structurally here).
{
  const m=freshVm({getElementById:true,mainInBody:true});
  vm.runInNewContext(source,m.ctx,{filename:'swb-late-mount.js'});
  const out=m.ctx.window.__spotifyWallpaperBridge;
  assert.equal(out.safeMode,undefined,'a late mount must not false-positive safe mode');
  assert.deepEqual(m.body.children.map(c=>c.id),
    ['swb-proto-video','swb-proto-still','swb-proto-tint','swb-proto-album','swb-proto-canvasbg','swb-proto-canvas','swb-proto-scrim','swb-proto-focal','swb-proto-controls','main'],
    'layers mount in order before an already-present #main');
}
// v0.2.7 review round: React can reorder its tree at any time, so every mount pass verifies
// the paint ORDER (each layer must precede #main in document order), not just attachment,
// and repairs a wrong order once in place.
{
  const m=freshVm({getElementById:true,mainInBody:true});
  vm.runInNewContext(source,m.ctx,{filename:'swb-mount-order.js'});
  const mainEl=m.body.children.find(c=>c.id==='main');
  // Simulate the reorder: #main is moved in front of every injected layer.
  m.body.children.splice(m.body.children.indexOf(mainEl),1);
  m.body.children.unshift(mainEl);
  m.intervals[0](); // the 3 s mount timer
  const ids=m.body.children.map(c=>c.id);
  assert.equal(ids.at(-1),'main','a reordered #main is re-placed after the injected layers');
  assert.deepEqual(ids.slice(0,9),
    ['swb-proto-video','swb-proto-still','swb-proto-tint','swb-proto-album','swb-proto-canvasbg','swb-proto-canvas','swb-proto-scrim','swb-proto-focal','swb-proto-controls'],
    'the repair preserves the decided layer order');
  assert.equal(m.ctx.window.__spotifyWallpaperBridge.safeMode,undefined,'a repairable order never fails into safe mode');
}
// If the repair cannot hold (a client that swallows re-insertion), the extension must fail
// inert instead of painting over Spotify — safe mode, with its own reason.
{
  const m=freshVm({getElementById:true,mainInBody:true});
  vm.runInNewContext(source,m.ctx,{filename:'swb-mount-order-unrepairable.js'});
  m.body.insertBefore=()=>{}; // the client now swallows the repair's re-insertion
  const mainEl=m.body.children.find(c=>c.id==='main');
  m.body.children.splice(m.body.children.indexOf(mainEl),1);
  m.body.children.unshift(mainEl);
  // Live media on the layers before the failure: safe mode must release the sources too,
  // not just detach the nodes (review round 3, bug 2).
  const vid=m.body.children.find(c=>c.id==='swb-proto-video');
  const cvs=m.body.children.find(c=>c.id==='swb-proto-canvas');
  const cbg=m.body.children.find(c=>c.id==='swb-proto-canvasbg');
  vid.src='http://127.0.0.1:47691/v1/media?rev=r1';
  cvs.src='http://127.0.0.1:47691/v1/canvas?src=https%3A%2F%2Fcanvaz.scdn.co%2Fupload%2Fartist%2Fa%2Fvideo%2F4.cnvs.mp4';
  cbg.src=cvs.src;
  m.intervals[0]();
  const out=m.ctx.window.__spotifyWallpaperBridge;
  assert.equal(out.safeMode,true,'an unrepairable paint order fails into safe mode');
  assert.equal(out.reason,'paint order unrepairable');
  assert.equal(m.body.classes.has('swb-proto-active'),false,'safe mode leaves Spotify stock');
  assert.equal(m.body.children.filter(x=>x.isConnected&&typeof x.id==='string'&&x.id.startsWith('swb-proto-')).length,0,
    'safe mode removes the injected nodes (and only the injected nodes — #main stays)');
  assert.equal(vid.src,undefined,'safe mode releases the detached video source');
  assert.equal(cvs.src,undefined,'safe mode releases the detached canvas source');
  assert.equal(cbg.src,undefined,'safe mode releases the detached mirror source');
}
// Nested app root: the mount anchors on #main's own parentNode, so a client build that
// nests #main deeper than body still gets the layers immediately before it. The video
// layer keeps its body prepend (tree-first), the rest ride inside #main's parent.
{
  const m=freshVm({getElementById:true,nestedMain:true});
  vm.runInNewContext(source,m.ctx,{filename:'swb-mount-nested.js'});
  const out=m.ctx.window.__spotifyWallpaperBridge;
  assert.equal(out.safeMode,undefined,'a nested #main must not fail into safe mode');
  assert.equal(m.body.children[0].id,'swb-proto-video');
  const wrapper=m.body.children[1];
  assert.equal(wrapper.id,'swb-test-wrapper');
  assert.deepEqual(wrapper.children.map(c=>c.id),
    ['swb-proto-still','swb-proto-tint','swb-proto-album','swb-proto-canvasbg','swb-proto-canvas','swb-proto-scrim','swb-proto-focal','swb-proto-controls','main'],
    'the remaining layers mount inside #main\'s own parent, immediately before it');
}
// Review round 3, bug 3 (design revised after packet review round 2): activation is
// fail-closed on a live, order-verified #main, but a root that never appears no longer
// kills the session — safe mode adds no safety over the mainOk gate while adding a
// failure mode. The extension stays resident and inert: hidden layers, one slow mount
// pass every 10 s, no helper poll, and the panel says what it is waiting for. The grace
// is TIME-based (round-3 review): observer-driven passes must not shorten the ~30 s a
// slow client start deserves.
// (Async: the poll continuation that creates the poster image needs a microtask flush.)
(async()=>{
  const m=freshVm({getElementById:true}); // getElementById exists, but no #main anywhere
  vm.runInNewContext(source,m.ctx,{filename:'swb-nomain.js'});
  await new Promise(r=>setImmediate(r));
  const active=()=>m.body.classes.has('swb-proto-active');
  assert.equal(active(),false,'no #main means no activation');
  m.images[0].onload(); // the poster verifies — still not enough without the root
  await m.intervals[1]();
  assert.equal(active(),false,'a verified poster cannot activate without a verified app root');
  const video=m.body.children.find(c=>c.id==='swb-proto-video');
  assert.notEqual(video.paused,false,'a hidden video is not played without a verified root');
  // Twelve consecutive missing passes at a frozen clock: a pass-counting grace would have
  // entered the wait long before (the old trigger fired at 10 passes) — the wait must key
  // on elapsed time instead.
  const fetchesAtStart=m.fetches();
  for(let i=0;i<12;i++)m.intervals[0]();
  assert.equal(m.ctx.window.__spotifyWallpaperBridge.rootWait,undefined,
    'the grace is time-based: any number of missing passes at a frozen clock stays inside the grace');
  assert.equal(active(),false);
  assert.equal(m.fetches(),fetchesAtStart,'grace-window mount passes never touch the helper');
  // 31 s of missing root later, the next pass enters the wait.
  m.clock.now+=31000;
  m.intervals[0]();
  const out=m.ctx.window.__spotifyWallpaperBridge;
  assert.equal(out.safeMode,undefined,'a missing app root no longer kills the session');
  assert.equal(out.rootWait,true,'the extension stays resident and waits for the root');
  assert.equal(out.reason,'app root missing','the wait reason is exported for diagnostics');
  assert.ok(m.timers.cleared.includes(1)&&m.timers.cleared.includes(2),
    'enterRootWait clears the mount cadence (id 1) and the helper poll (id 2)');
  assert.equal(m.intervals.length,3,'the wait replaces both timers with the single slow root check (no doubles)');
  assert.equal(video.paused,true,'the wait leaves the hidden video paused');
  // The wait is inert: slow root-check passes run, but nothing may fetch or play while
  // nothing can be shown (round-3 review: the poll count stays 0, the video stays paused).
  m.intervals[2]();m.intervals[2]();
  assert.equal(m.fetches(),fetchesAtStart,'the poll count stays 0 during the wait');
  assert.equal(video.paused,true,'the video stays paused across wait passes');
  assert.ok(m.body.children.some(x=>x.isConnected&&typeof x.id==='string'&&x.id.startsWith('swb-proto-')),
    'the injected nodes stay mounted while waiting (fail inert, not fail gone)');
  assert.equal(active(),false);
  // Recovery: the client's root shows up (a login screen gave way to the main view).
  // The slow root-check pass finds it, verifies the order, ends the wait, restores the
  // normal cadence, and the verified still activates with the media replaying.
  const root=new Element('div');root.id='main';m.body.appendChild(root);
  m.idMap.set('main',root); // the fake getElementById resolves from this map
  await m.intervals[2](); // the slow root-check pass (mount/poll/root are intervals 0/1/2)
  const api=m.ctx.window.__spotifyWallpaperBridge;
  assert.equal(api.rootWait,undefined,'the wait ends when a verified root is live again');
  assert.equal(api.reason,undefined);
  assert.equal(api.safeMode,undefined,'recovery never fails into safe mode');
  assert.equal(active(),true,'the verified still activates once the root is verified');
  assert.equal(m.intervals.length,5,'exitRootWait restores both timers exactly once');
  assert.equal(video.paused,false,'recovery replays the video from its kept source');
  await m.intervals[4](); // the restored poll timer
  assert.equal(m.fetches(),fetchesAtStart+1,'polling resumes after recovery');
})().catch(e=>{console.error(e);process.exit(1);});
// Round-3 review, wait-state test gap 2: a canvas resolved while the root was missing must
// be quiesced during the wait — paused, source kept, no GraphQL re-fetch — and recovery
// must replay the kept source instead of re-asking the client's query endpoint.
(async()=>{
  const m=freshVm({getElementById:true,mode:JSON.stringify({version:1,mode:'album-art'})});
  let gql=0;
  m.ctx.window.Spicetify={Player:{data:{item:{uri:'spotify:track:waitcanvas',metadata:{}}},
    addEventListener(){},removeEventListener(){}},
    GraphQL:{Definitions:{canvas:{name:'canvas'}},
      Request:async()=>{gql++;return {data:{trackUnion:{canvas:{type:'VIDEO_LOOPING_RANDOM',
        url:'https://canvaz.scdn.co/upload/artist/a/video/9.cnvs.mp4'}}}};}}};
  vm.runInNewContext(source,m.ctx,{filename:'swb-nomain-canvas.js'});
  await new Promise(r=>setImmediate(r));
  const canvas=m.body.children.find(c=>c.id==='swb-proto-canvas');
  await m.intervals[1](); // the poll resolves the canvas even without a verified root
  await new Promise(r=>setImmediate(r)); // the GraphQL answer lands a few microtasks later
  const relay='http://127.0.0.1:47691/v1/canvas?key='+'a'.repeat(64)
    +'&src='+encodeURIComponent('https://canvaz.scdn.co/upload/artist/a/video/9.cnvs.mp4');
  assert.equal(gql,1,'the track resolves its canvas exactly once');
  assert.equal(canvas.src,relay,'the resolved loop sits on the hidden canvas layer');
  assert.notEqual(canvas.paused,false,'a hidden canvas is not played without a verified root');
  // The wait: the canvas is paused, its source kept, and nothing re-asks the endpoint.
  m.clock.now+=31000;
  m.intervals[0](); // the wait-entering pass
  assert.equal(m.ctx.window.__spotifyWallpaperBridge.rootWait,true,'the wait is active');
  assert.equal(canvas.paused,true,'the wait pauses the canvas');
  m.intervals[2]();m.intervals[2]();m.intervals[2](); // slow root-check passes
  await new Promise(r=>setImmediate(r));
  assert.equal(gql,1,'no canvas re-fetch during the wait');
  assert.equal(canvas.paused,true,'the canvas stays paused across wait passes');
  assert.equal(canvas.src,relay,'the source is kept for the recovery replay');
  // Recovery: the root is back — the same loop replays, and the next poll for the same
  // track must not re-resolve it.
  const root=new Element('div');root.id='main';m.body.appendChild(root);
  m.idMap.set('main',root);
  await m.intervals[2]();
  assert.equal(m.ctx.window.__spotifyWallpaperBridge.rootWait,undefined,'the wait ends on the verified root');
  assert.equal(canvas.paused,false,'recovery replays the kept canvas source');
  await m.intervals[4](); // the restored poll: same track
  await new Promise(r=>setImmediate(r));
  assert.equal(gql,1,'recovery replays without re-asking the query endpoint');
})().catch(e=>{console.error(e);process.exit(1);});
// v0.2.8 phase sync: the helper stamps wallpaperChangedAt when it OBSERVES a wallpaper
// transition mid-session (within one detection poll of when Wallpaper Engine started the
// item). On the video's next real load the extension seeks its copy to (now - anchor) %
// duration, so after every rotation/Next click the copy lands near the desktop's phase.
// No anchor - the session's first wallpaper, an old helper, a future-dated value - plays
// from zero.
(async()=>{
  const m=freshVm({getElementById:true,mainInBody:true,
    state:{status:'Live ready',revision:'r2',color:'#456789',wallpaperChangedAt:26000,
      mediaUrl:'http://127.0.0.1:47691/v1/media?key=a',stillUrl:'http://127.0.0.1:47691/v1/still?key=a'}});
  vm.runInNewContext(source,m.ctx,{filename:'swb-phase-seek.js'});
  await new Promise(r=>setImmediate(r));
  const video=m.body.children.find(c=>c.id==='swb-proto-video');
  assert.equal(video.src,'http://127.0.0.1:47691/v1/media?key=a&rev=r2','the revision drives the video source');
  m.clock.now=31000; // the copy loads 5 s after the transition was observed
  video.duration=180;video.currentTime=0;
  video.handlers['loadedmetadata']();
  assert.equal(video.currentTime,5,'the copy seeks to (now - anchor) % duration');
  // A later revision WITHOUT an anchor (e.g. the session's first wallpaper after a helper
  // restart) must not seek: the stale anchor is dropped at the revision change.
  delete m.state.wallpaperChangedAt;
  m.state.revision='r3';
  await m.intervals[1]();
  await new Promise(r=>setImmediate(r));
  video.duration=3;
  video.handlers['loadedmetadata']();
  assert.equal(video.currentTime,5,'a revision without an anchor plays from zero (no stale seek)');
  // A wrap across the loop end: 30 s after a 3 s loop started -> position 0.
  m.state.revision='r4';m.state.wallpaperChangedAt=1000;
  await m.intervals[1]();
  await new Promise(r=>setImmediate(r));
  video.handlers['loadedmetadata']();
  assert.equal(video.currentTime,0,'an offset beyond the loop length wraps into the loop');
  // A future-dated anchor (clock-skew protection) must not seek backwards.
  video.currentTime=-1; // sentinel: only a real seek would move it off this
  m.state.revision='r5';m.state.wallpaperChangedAt=99000;
  await m.intervals[1]();
  await new Promise(r=>setImmediate(r));
  video.handlers['loadedmetadata']();
  assert.equal(video.currentTime,-1,'a future-dated anchor never seeks backwards');
  // Review finding 1: a pause/resume must re-align, because loadedmetadata never fires
  // again. Hide/show is the daily case (Chromium pauses a covered window).
  m.state.revision='r6';m.state.wallpaperChangedAt=26000;delete m.state.sourceDurationSec;
  await m.intervals[1]();
  await new Promise(r=>setImmediate(r));
  m.clock.now=31000;video.duration=180;video.currentTime=0;video.readyState=4;
  video.handlers['loadedmetadata']();
  assert.equal(video.currentTime,5,'the reload lands at the phase (baseline)');
  m.doc.hidden=true;m.doc.listeners['visibilitychange']();
  assert.equal(video.paused,true,'hiding Spotify pauses the copy');
  m.clock.now=35300; // 4.3 s hidden
  m.doc.hidden=false;m.doc.listeners['visibilitychange']();
  assert.equal(video.currentTime,9.3,'a hide/show resume re-seeks to the current desktop phase');
  // A Live→Still→Live round trip is the same class of pause: the playhead must not resume stale.
  video.currentTime=9.3;
  const btns=controlsOf(m).children;
  btns.find(b=>b.textContent==='Still').onclick();
  assert.equal(video.paused,true,'Still pauses the copy');
  m.clock.now=40600; // 5.3 s in Still
  btns.find(b=>b.textContent==='Live').onclick();
  assert.equal(video.currentTime,14.6,'a Live round trip re-seeks to the current desktop phase');
  // A drift of <=0.5 s is a loop-wrap artefact, not a seek trigger: no stutter on resume.
  video.currentTime=15.0;
  m.clock.now=41100; // target 15.1, circular distance 0.1
  m.doc.hidden=true;m.doc.listeners['visibilitychange']();
  m.doc.hidden=false;m.doc.listeners['visibilitychange']();
  assert.equal(video.currentTime,15.0,'a resume within 0.5 s of phase issues no seek');
})().catch(e=>{console.error(e);process.exit(1);});
// Review finding 3: the offset is reduced modulo the SOURCE duration, not the retimed
// copy's. A 3.00 s source proxied to a 3.04 s copy is 2.64 s (not 0) after 30 s if the
// copy duration is used - the two players would visibly disagree at the seek itself.
(async()=>{
  const m=freshVm({getElementById:true,mainInBody:true,
    state:{status:'Live ready',revision:'rs1',color:'#456789',wallpaperChangedAt:27000,
      sourceDurationSec:3.0,phaseSyncable:true,
      mediaUrl:'http://127.0.0.1:47691/v1/media?key=a',stillUrl:'http://127.0.0.1:47691/v1/still?key=a'}});
  vm.runInNewContext(source,m.ctx,{filename:'swb-phase-srcdur.js'});
  await new Promise(r=>setImmediate(r));
  const video=m.body.children.find(c=>c.id==='swb-proto-video');
  m.clock.now=57000; // 30 s after the anchor
  video.duration=3.04;video.currentTime=1.5;video.readyState=4;
  video.handlers['loadedmetadata']();
  assert.equal(video.currentTime,0,'the seek reduces modulo the source duration (30 % 3.00 = 0), not the copy duration (30 % 3.04 = 2.64)');
  // An old helper publishes no sourceDurationSec: the copy duration fallback still works.
  delete m.state.sourceDurationSec;m.state.revision='rs2';
  await m.intervals[1]();
  await new Promise(r=>setImmediate(r));
  video.duration=3;video.currentTime=1;
  video.handlers['loadedmetadata']();
  assert.equal(video.currentTime,0,'without sourceDurationSec the copy duration is the fallback');
  // The explicit phaseSyncable flag wins over the type string: a helper that says a
  // Video is not phase-syncable must not be sought (and a Scene preview that says it is,
  // is) - a display label is not a contract (review finding 4).
  m.state.revision='rs3';m.state.phaseSyncable=false;m.state.type='Video';
  await m.intervals[1]();
  await new Promise(r=>setImmediate(r));
  video.duration=180;video.currentTime=-1;
  video.handlers['loadedmetadata']();
  assert.equal(video.currentTime,-1,'phaseSyncable=false skips the seek even for a Video label');
  m.state.revision='rs4';m.state.phaseSyncable=true;m.state.type='Scene preview';m.state.wallpaperChangedAt=26000;
  m.clock.now=31000;
  await m.intervals[1]();
  await new Promise(r=>setImmediate(r));
  video.handlers['loadedmetadata']();
  assert.equal(video.currentTime,5,'phaseSyncable=true takes the seek even for a Scene preview label');
})().catch(e=>{console.error(e);process.exit(1);});
// v0.2.8 scene handling: a Scene preview is the scene's short square preview excerpt (the
// helper serves nothing else for scenes). The owner chose to keep it looping after trying
// the one-shot freeze built for the cycling complaint - motion over calm. The phase seek
// is skipped: the desktop plays the real scene animation there, so there is no phase to
// match. A Video item on a later revision takes the seek again. The explicit snapshot
// flag is absent here on purpose: the type-string fallback must cover an old helper.
(async()=>{
  const m=freshVm({getElementById:true,mainInBody:true,
    state:{status:'Live ready',type:'Scene preview',revision:'rv1',wallpaperChangedAt:26000,
      mediaUrl:'http://127.0.0.1:47691/v1/media?key=a',stillUrl:'http://127.0.0.1:47691/v1/still?key=a'}});
  vm.runInNewContext(source,m.ctx,{filename:'swb-scene-once.js'});
  await new Promise(r=>setImmediate(r));
  const video=m.body.children.find(c=>c.id==='swb-proto-video');
  assert.equal(video.loop,true,'a Scene preview keeps looping (owner choice: motion over freeze)');
  m.clock.now=31000;video.duration=180;
  video.currentTime=-1; // sentinel: only a real seek would move it off this
  video.handlers['loadedmetadata']();
  assert.equal(video.currentTime,-1,'a Scene preview skips the phase seek');
  m.state.type='Video';m.state.revision='rv2';
  await m.intervals[1]();
  await new Promise(r=>setImmediate(r));
  video.handlers['loadedmetadata']();
  assert.equal(video.currentTime,5,'a Video wallpaper takes the phase seek');
})().catch(e=>{console.error(e);process.exit(1);});
// A root that disappears mid-session deactivates on the next mount pass (up to 3 s; the
// debounced MutationObserver closes that window in real clients) and re-activates once a
// root is live and order-verified again — no covered-UI window beyond that, no wait
// state for a single missing pass.
(async()=>{
  const m=freshVm({getElementById:true,mainInBody:true});
  vm.runInNewContext(source,m.ctx,{filename:'swb-main-disappears.js'});
  await new Promise(r=>setImmediate(r));
  const active=()=>m.body.classes.has('swb-proto-active');
  m.images[0].onload();
  await m.intervals[1]();
  assert.equal(active(),true,'with a live root the verified still activates');
  const mainEl=m.body.children.find(c=>c.id==='main');
  mainEl.remove(); // React re-rooted; the new root is not live yet
  m.intervals[0]();
  assert.equal(active(),false,'a missing root deactivates on the next mount pass');
  assert.equal(m.ctx.window.__spotifyWallpaperBridge.safeMode,undefined,'one missing pass is inside the grace');
  assert.equal(m.ctx.window.__spotifyWallpaperBridge.rootWait,undefined,'one missing pass does not enter the wait state');
  m.body.appendChild(mainEl); // the root comes back
  m.intervals[0]();
  assert.equal(active(),true,'activation resumes once the root is live and verified again');
  assert.equal(m.ctx.window.__spotifyWallpaperBridge.safeMode,undefined,'a recovered root never fails into safe mode');
})().catch(e=>{console.error(e);process.exit(1);});
// The debounced MutationObserver closes the up-to-3 s blind window between a body-level
// re-root/reorder and the next mount pass (packet review round 2): the observer fires
// the mount immediately — in this VM the debounce resolves synchronously, so the
// assertions need no timer flush.
(async()=>{
  const m=freshVm({getElementById:true,mainInBody:true,mutationObserver:true});
  vm.runInNewContext(source,m.ctx,{filename:'swb-mo.js'});
  await new Promise(r=>setImmediate(r));
  const mo=m.moInstances[0];
  assert.ok(mo,'the observer is installed when MutationObserver exists');
  const active=()=>m.body.classes.has('swb-proto-active');
  m.images[0].onload();
  await m.intervals[1]();
  assert.equal(active(),true,'with a live root the verified still activates');
  // React reorder: #main moves in front of every layer — the raster order is now wrong.
  const mainEl=m.body.children.find(c=>c.id==='main');
  m.body.children.splice(m.body.children.indexOf(mainEl),1);
  m.body.children.unshift(mainEl);
  mo.cb([{type:'childList'}]);
  const layers=m.body.children.filter(c=>typeof c.id==='string'&&c.id.startsWith('swb-proto-'));
  assert.ok(layers.every(el=>!!(mainEl.compareDocumentPosition(el)&2)),
    'the observer-triggered mount repaired the order without waiting for the 3 s pass');
  assert.equal(m.ctx.window.__spotifyWallpaperBridge.safeMode,undefined);
  assert.equal(active(),true);
  // Root vanishes: the observer-triggered mount deactivates immediately too.
  mainEl.remove();
  mo.cb([{type:'childList'}]);
  assert.equal(active(),false,'a re-root deactivates on the observer-triggered mount, not a full mount interval later');
  assert.equal(m.ctx.window.__spotifyWallpaperBridge.rootWait,undefined,'a single missing pass stays inside the grace');
})().catch(e=>{console.error(e);process.exit(1);});
// Canvas presentation preference: a stored Fill is restored at init; corrupt or
// wrong-version values fall back to Fit, and the payload stays boolean-only.
{
  const m=freshVm({});
  m.store.set('swb-canvas',JSON.stringify({version:1,fill:true}));
  vm.runInNewContext(source,m.ctx,{filename:'swb-canvas-fill.js'});
  const fitB=controlsOf(m).children.find(b=>b.textContent==='Fill');
  assert.ok(fitB,'a stored Fill choice is restored at init');
  assert.equal(fitB['aria-pressed'],'false','aria-pressed tracks the Fit presentation');
  assert.ok(controlsOf(m).children.find(b=>b.textContent==='Canvas on'),'a legacy canvas pref without an on flag defaults to on');
}
for(const seed of ['{"broken',JSON.stringify({version:2,fill:true}),JSON.stringify({version:1,fill:'yes'})]){
  const m=freshVm({});
  m.store.set('swb-canvas',seed);
  vm.runInNewContext(source,m.ctx,{filename:'swb-canvas-invalid.js'});
  assert.ok(controlsOf(m).children.find(b=>b.textContent==='Fit'),'a corrupt stored canvas pref falls back to Fit: '+seed);
}
// The Canvas on/off switch: a stored off is honored at init (the switch shows the off
// state; a fresh session has nothing to release, so the label is the proof).
{
  const m=freshVm({});
  m.store.set('swb-canvas',JSON.stringify({version:1,fill:true,on:false}));
  vm.runInNewContext(source,m.ctx,{filename:'swb-canvas-off.js'});
  assert.ok(controlsOf(m).children.find(b=>b.textContent==='Canvas off'),'a stored canvas-off choice is restored at init');
}
// v0.2.5/0.2.6: the status suffix carries only a short alphabetic type, only for Unsupported or Scene preview.
assert.match(template,/replace\(\/\[\^A-Za-z \]\/g,''\)\.slice\(0,14\)/,'helper type must be reduced to a short alphabetic label');
assert.match(template,/s\.status==='Unsupported wallpaper' \|\| typeLabel==='Scene preview'/,'suffix must apply only to Unsupported or Scene preview');
assert.ok((template.match(/statusSuffix=''/g)||[]).length>=6,'helper-message overwrites must clear the suffix');
assert.ok(template.includes("connected=s.status!=='Detection unavailable' && s.status!=='Unsupported wallpaper'"),'fail-safe: Unsupported must still leave Spotify opaque');
// v2.6.1 Album Art Backdrop: opt-in fifth mode ('album-art'), client-sourced cover only,
// live-editable blur/darkness with per-style persistence and per-style reset.
assert.ok(template.includes("['album-art','Art']"),'Art must be a top-level mode button with the album-art internal id');
for(const marker of ['#swb-proto-album','#swb-proto-scrim','#swb-proto-focal','@keyframes swb-proto-drift',
  '@media (prefers-reduced-motion:reduce)',"blurSlider.max='50'","darkSlider.max='100'","blurSlider.step='1'","darkSlider.step='1'",
  "window.localStorage.getItem('swb-album')","window.localStorage.setItem('swb-album'",
  "p.addEventListener('songchange'",'div[data-testid="now-playing-widget"] img','data-testid="cover-art-container"',
  'image_xlarge_url','0000b273',
  // Spotify image URIs must be accepted and converted, not silently rejected by an https-only check.
  "startsWith('spotify:image:')",
  // Failed cover loads must be retried periodically instead of wedging on 'waiting for cover'.
  'coverFailed','coverRetryTicks>=15',
  // Cover work must pause while Spotify is hidden.
  'if(document.hidden)return;']){
  assert.ok(template.includes(marker),'missing album-art marker: '+marker);
}
const saveBody=template.slice(template.indexOf('function saveAlbumPrefs'),template.indexOf('function applyAlbumStyle'));
assert.ok(saveBody.length>0&&saveBody.length<700,'saveAlbumPrefs must stay small');
assert.ok(!/(uri|cover|track)/i.test(saveBody),'album persistence must never include track or artwork data');
// v0.2.7 Canvas Backdrop: client-side acquisition only (player metadata first, the client's
// own registered canvas query as fallback), VIDEO-only animation on the Spotify canvas
// host, static cover fallback, and Off releasing the loop.
for(const marker of ['#swb-proto-canvas','canvaz.scdn.co','/v1/canvas?key=',
  "canvas.addEventListener('playing'","canvas.addEventListener('error'",
  "addEventListener('songchange',onSongchange)",'g.Definitions.canvas',
  'fetchCanvasViaGraphQL','validCanvasUrl','lastCanvasTrack','canvasRetryTicks>=(15<<',
  // v0.2.7 canvas presentation (Fit/Fill + ambient mirror + playing-cover corner):
  '#swb-proto-canvasbg',"id+'-canvasbg'",'#swb-proto-canvas.swb-proto-fit{object-fit:contain}',
  '#swb-proto-focal.swb-proto-corner','filter:blur(28px)','syncCanvasAmbient',
  "window.localStorage.getItem('swb-canvas')","window.localStorage.setItem('swb-canvas'"]){
  assert.ok(template.includes(marker),'missing canvas marker: '+marker);
}
// v0.2.7 review round: capped per-track retry with backoff, the Canvas on/off switch, the
// ambient-mirror seeking guard, and the mount paint-order walk with one rebuild attempt.
for(const marker of ['canvasRetryCount<3','canvasRetryTicks>=(15<<','canvasRetryCount++;',
  'savedCanvas.on!==false','canvasOn','Canvas on','canvasBtn.onclick',
  '!canvasBg.seeking','mainEl.compareDocumentPosition(el)&2',"'paint order unrepairable'",
  'layers.every(ordered)']){
  assert.ok(template.includes(marker),'missing review-round marker: '+marker);
}
// Review round 3 (post-Claude packet): fail-closed activation on the verified root, safe
// mode releasing media sources, the switch-aware canvas continuation, and the absolute
// per-track attempt cap that a play-briefly-then-error loop cannot reset. Bug 1's guards
// have NO text markers here on purpose (packet review round 2): their coverage is the
// behavioral off-while-in-flight test above, which fails the moment any guard is
// weakened — text markers only proved the words were present, not the behavior. The
// round-3 wait-state markers name the time-based grace, the nested-root anchor watch,
// and the shared hidden-media gate; their behavior is covered by the wait tests above.
for(const marker of ['mainOk','mainMissingSince>=30000',"'app root missing'",'releaseMedia();',
  'canvasAttempts<8','canvasAttempts++;','canvasAttempts=0;',
  'enterRootWait','exitRootWait','rootWait=true','Waiting for Spotify','MutationObserver','moScheduled',
  'moSyncAnchor','rootWaiting||!mainOk']){
  assert.ok(template.includes(marker),'missing review-round-3 marker: '+marker);
}
assert.ok(!/#swb-proto-canvas\{[^}]*filter:blur/.test(template),
  'the canvas renders sharp: blur exists only for the static cover wash and the ambient copy');
assert.ok(!/#swb-proto-canvas\{[^}]*object-fit:contain/.test(template),
  'the base canvas rule stays Fill; Fit is the class toggle, not the default rule');
assert.ok(!/#swb-proto-canvasbg\{[^}]*filter:blur\(0\)/.test(template),
  'the ambient copy keeps its hard blur');
assert.ok(!/#swb-proto-canvas\{[^}]*animation/.test(template),
  'the canvas is already motion; it must not gain the drift animation');
// v0.2.7 review round 2: mode persistence, control-row collapse (opt-in), and safe-mode
// mount verification. Persistence stays preference-only and versioned: the mode id and the
// collapse boolean, never any track, cover or wallpaper data.
for(const marker of [
  "window.localStorage.getItem('swb-mode')","window.localStorage.setItem('swb-mode'",
  "JSON.parse(window.localStorage.getItem('swb-mode')||'null')",
  "JSON.stringify({version:1,mode})",
  "['Live','Color','Still','album-art','Off'].includes(savedMode.mode)",
  '#swb-proto-collapse',
  '#swb-proto-controls.swb-proto-collapsed>*:not(#swb-proto-collapse){display:none!important}',
  "window.localStorage.getItem('swb-ui')","window.localStorage.setItem('swb-ui'",
  "JSON.stringify({version:1,collapsed})",
  "setAttribute('aria-expanded',String(!collapsed))",
  'enterSafeMode','safeMode:true,reason',
  "typeof document.getElementById==='function'&&!document.getElementById(id+'-style')",
  "console.warn('[SWB] safe mode: '+reason)",
]){
  assert.ok(template.includes(marker),'missing v0.2.7 hardening marker: '+marker);
}
// v0.2.8 phase sync: the helper stamps the moment it observed the transition and the
// extension seeks the copy's loop to match the desktop's phase on every real load AND on
// every resume (review finding 1). The offset is reduced modulo the source duration
// (finding 3), and phaseSyncable is an explicit contract rather than a display string
// (finding 4). Scene previews are the exception: they keep looping (owner choice, motion
// over the tried one-shot freeze) but never seek.
for(const marker of ['wallpaperChangedAt','wallpaperStartAt','alignPhase','loopDistance',
  'sourceDurationSec','phaseSyncable','video.paused&&video.readyState>=1',
  "addEventListener('loadedmetadata',alignPhase)","'Scene preview'"]){
  assert.ok(template.includes(marker),'missing v0.2.8 phase-sync marker: '+marker);
}
assert.ok(!/#swb-proto-collapse[^}]*:is\(/.test(template),
  'the collapse rule must hide via the class, not an :is() list');
