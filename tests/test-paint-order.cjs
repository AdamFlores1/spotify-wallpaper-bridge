'use strict';
// Real-Chromium paint-order regression (2026-11-15 review round; extended after the
// packet review): a fake DOM can only check node insertion order — it cannot check what
// actually paints on top, which is exactly how the covered-UI bug slipped through. This
// harness runs the real template in real Chromium against a stand-in Spotify root
// (tests/paint-harness.html) and probes PIXELS:
//   1. Spotify content (the magenta card) stays above the wallpaper while Still is active,
//      the cleared .Root surface really clears (wallpaper shows through it), and the
//      wallpaper shows where the stand-in client has no surface at all.
//   2. A React-style reorder (#main moved in front of the layers) really does invert the
//      raster order — the bug state is proven, not assumed — and the mount's paint-order
//      verification repairs it (asserted directly, so a regression FAILs fast instead of
//      dying in a waitForFunction timeout).
//   3. Off plus stop() removes every injected node, the style sheet and the body class,
//      and the page returns to the stand-in client's own pixels.
//   4. A nested app root (mount anchors on #main's parentNode) keeps the raster order,
//      and a reorder inside the wrapper is repaired by the wrapper-anchored observer
//      within the debounce window — not one 3 s pass later (round-3 review).
//   5. A client whose app root never appears (review round 3, bug 3) never activates;
//      the grace keys on elapsed time (round-3 review: driven here by jumping the
//      harness clock), after which it stays resident and inert with a status note and
//      an exported wait reason ('app root missing'), and recovers in pixels when a root
//      returns via the debounced MutationObserver (round-2 review).
// Boundary, stated honestly: this proves raster order in the harness, not inside the real
// Spotify client — that stays the owner's INSTALL-SPOTIFY.cmd + visual check. Still mode
// only; the canvas layer group's relative order is asserted structurally (DOM), and its
// raster behavior rests on the same body-child ordering the probes verify.
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const TOL=14;
(async()=>{
  const template=fs.readFileSync(path.join(__dirname,'..','desktop','spotify-wallpaper-bridge.js.template'),'utf8');
  const source=template.replace('__SWB_TOKEN_JSON__',JSON.stringify('k'.repeat(64)));
  const failures=[];
  const check=(name,ok,detail)=>{console.log((ok?'ok   ':'FAIL ')+name+(detail?' — '+detail:''));if(!ok)failures.push(name);};
  const close=(got,want)=>want.every((v,i)=>Math.abs(got[i]-v)<=TOL);
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  const sample=async pts=>{
    const shot=await page.screenshot({animations:'disabled'});
    return await page.evaluate(async arg=>{
      const img=new Image();img.src=arg.url;await img.decode();
      const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
      const out={};
      for(const p of arg.pts){const d=ctx.getImageData(p.x,p.y,1,1).data;out[p.name]=[d[0],d[1],d[2]];}
      return out;
    },{url:'data:image/png;base64,'+shot.toString('base64'),pts});
  };
  const PROBE=[{name:'card',x:200,y:150},{name:'root',x:200,y:310},{name:'cleared',x:700,y:80}];
  const layerIds=['swb-proto-video','swb-proto-still','swb-proto-tint','swb-proto-album','swb-proto-canvasbg','swb-proto-canvas','swb-proto-scrim','swb-proto-focal','swb-proto-controls'];
  // The helper is not running here: both endpoints are stubbed at the network layer. The
  // green SVG stands in for the helper's still rendition; brightness(.65) (the default dim)
  // turns #00a600 into about rgb(0,108,0). The .Root surface's own color is #3a3a3a, the
  // card's is #ff00ff, the body's is #123456.
  await page.route('**/v1/state*',route=>route.fulfill({status:200,contentType:'application/json',
    headers:{'Access-Control-Allow-Origin':'*'},
    body:JSON.stringify({status:'Live ready',revision:'r1',color:'#456789',mediaUrl:null,
      stillUrl:'http://127.0.0.1:47691/v1/still?key='+'k'.repeat(64)})}));
  await page.route('**/v1/still*',route=>route.fulfill({status:200,contentType:'image/svg+xml',
    headers:{'Access-Control-Allow-Origin':'*'},
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="1280" height="720" fill="#00a600"/></svg>'}));
  const safeReason=()=>page.evaluate(()=>{const a=window.__spotifyWallpaperBridge;return a&&a.safeMode?a.reason:null;});
  // Activation waits for the controls OR a safe mode: a template that fails its mount
  // removes the controls, so waiting for them alone would die in a 15 s timeout instead
  // of failing here with the safe-mode reason (packet review round 2).
  const activateStill=async()=>{
    await page.addScriptTag({content:source});
    await page.waitForFunction(()=>{const a=window.__spotifyWallpaperBridge;
      return !!document.getElementById('swb-proto-controls')||(a&&a.safeMode);},null,{timeout:15000});
    let reason=await safeReason();
    if(reason)throw new Error('template entered safe mode before activation: '+reason);
    await page.evaluate(()=>{[...document.querySelectorAll('#swb-proto-controls button')].find(b=>b.textContent==='Still').click();});
    await page.waitForFunction(()=>{const a=window.__spotifyWallpaperBridge;
      return document.body.classList.contains('swb-proto-active')||(a&&a.safeMode);},null,{timeout:15000});
    reason=await safeReason();
    if(reason)throw new Error('template entered safe mode during activation: '+reason);
    await page.waitForTimeout(150); // let the background image decode and paint settle
  };
  // ---- 1+2: paint order, bug state, repair ------------------------------------------------
  await page.goto('file:///'+path.join(__dirname,'paint-harness.html').split(path.sep).join('/'));
  await activateStill();
  let px=await sample(PROBE);
  check('still stays under Spotify content (card keeps its color)',
    close(px.card,[255,0,255]),'card '+JSON.stringify(px.card));
  check('the cleared .Root surface really clears (wallpaper shows through it)',
    close(px.root,[0,108,0]),'root '+JSON.stringify(px.root));
  check('wallpaper shows where the stand-in client has no surface',
    close(px.cleared,[0,108,0]),'cleared '+JSON.stringify(px.cleared));
  // Bug state: move #main in front of every layer (what a React reorder can do) and prove
  // the inversion is actually visible before claiming the repair works. Sample right
  // away: the observer's 150 ms debounce has not fired, so the repaired order cannot
  // have applied yet.
  await page.evaluate(()=>{const m=document.getElementById('main');document.body.insertBefore(m,document.body.firstChild);});
  px=await sample(PROBE);
  check('the reorder really inverts the raster order (bug state reproduced)',
    close(px.card,[0,108,0])&&close(px.root,[0,108,0])&&close(px.cleared,[0,108,0]),
    'card '+JSON.stringify(px.card)+' root '+JSON.stringify(px.root)+' cleared '+JSON.stringify(px.cleared));
  // The repair: run the captured 3 s mount timer; the order verification re-places the
  // layers before #main. Asserted directly — no waitForFunction, so a regression fails
  // here with a clear message instead of a 15 s timeout.
  await page.evaluate(()=>window.__mountTimer.fn());
  const repaired=await page.evaluate(ids=>{
    const main=document.getElementById('main');
    if(!main)return 'main missing';
    const got=[...document.body.children].map(c=>c.id);
    if(got.slice(0,9).join(',')!==ids.join(','))return 'layer order: '+got.slice(0,9).join(',');
    if(got[9]!=='main')return 'main is not right after the layers: '+got.join(',');
    if(!ids.every((id,i)=>{const el=document.getElementById(id);return el&&!!(main.compareDocumentPosition(el)&2);}))return 'order walk invariant broken';
    return null;
  },layerIds);
  check('the mount order verification restores the decided DOM order',!repaired,repaired||undefined);
  await page.waitForTimeout(100); // let the repaired order paint
  px=await sample(PROBE);
  check('the repaired raster order is verified in pixels (card above, wallpaper below)',
    close(px.card,[255,0,255])&&close(px.root,[0,108,0])&&close(px.cleared,[0,108,0]),
    'card '+JSON.stringify(px.card)+' root '+JSON.stringify(px.root)+' cleared '+JSON.stringify(px.cleared));
  // ---- 3: Off + stop removes everything injected -------------------------------------------
  await page.evaluate(()=>{[...document.querySelectorAll('#swb-proto-controls button')].find(b=>b.textContent==='Off').click();});
  await page.waitForFunction(()=>!document.body.classList.contains('swb-proto-active'),null,{timeout:15000});
  await page.evaluate(()=>window.__spotifyWallpaperBridge.stop());
  const stopped=await page.evaluate(()=>document.querySelectorAll('[id^=swb-proto-]').length===0&&
    !document.body.classList.contains('swb-proto-active')&&
    !document.body.classList.contains('swb-proto-color')&&
    window.__spotifyWallpaperBridge===undefined);
  check('stop removes every injected node and the body class',stopped);
  px=await sample(PROBE);
  check('the page returns to the stand-in client pixels (card, .Root and body colors back)',
    close(px.card,[255,0,255])&&close(px.root,[58,58,58])&&close(px.cleared,[18,52,86]),
    'card '+JSON.stringify(px.card)+' root '+JSON.stringify(px.root)+' cleared '+JSON.stringify(px.cleared));
  // ---- 4: nested app root (mount anchors on #main's parentNode) -----------------------------
  await page.goto('file:///'+path.join(__dirname,'paint-harness.html').split(path.sep).join('/')+'?nested=1');
  await activateStill();
  const nested=await page.evaluate(()=>{
    const w=document.getElementById('swb-test-wrapper');
    return {wrapper:!!w,
      // video keeps its body prepend (tree-first); the rest ride inside #main's parent.
      videoFirst:document.body.firstElementChild&&document.body.firstElementChild.id==='swb-proto-video',
      wrapperFirst:w&&w.firstElementChild&&w.firstElementChild.id==='swb-proto-still',
      safeMode:!!(window.__spotifyWallpaperBridge&&window.__spotifyWallpaperBridge.safeMode)};
  });
  check('nested #main mounts without safe mode (video on body, layers in #main\'s parent)',
    nested.wrapper&&nested.videoFirst&&nested.wrapperFirst&&!nested.safeMode,JSON.stringify(nested));
  px=await sample(PROBE);
  check('nested mount keeps the raster order (card above, wallpaper below)',
    close(px.card,[255,0,255])&&close(px.root,[0,108,0])&&close(px.cleared,[0,108,0]),
    'card '+JSON.stringify(px.card)+' root '+JSON.stringify(px.root)+' cleared '+JSON.stringify(px.cleared));
  // Round-3 review finding 3: the observer also watches #main's own parent, so a reorder
  // INSIDE the wrapper is repaired by the debounced wrapper-anchored mount — a template
  // that only watches body's children would leave the inversion until the 3 s pass.
  await page.evaluate(()=>{
    const w=document.getElementById('swb-test-wrapper');
    const m=document.getElementById('main');
    w.insertBefore(m,w.firstElementChild); // #main jumps in front of the wrapper's layers
  });
  px=await sample(PROBE);
  check('a reorder inside the wrapper really inverts the raster order (bug state)',
    close(px.card,[0,108,0])&&close(px.root,[0,108,0])&&close(px.cleared,[0,108,0]),
    'card '+JSON.stringify(px.card)+' root '+JSON.stringify(px.root)+' cleared '+JSON.stringify(px.cleared));
  await page.waitForTimeout(400); // observer debounce (150 ms) + wrapper-anchored mount + paint
  px=await sample(PROBE);
  check('the wrapper-anchored observer repairs the nested order in pixels (no 3 s pass needed)',
    close(px.card,[255,0,255])&&close(px.root,[0,108,0])&&close(px.cleared,[0,108,0]),
    'card '+JSON.stringify(px.card)+' root '+JSON.stringify(px.root)+' cleared '+JSON.stringify(px.cleared));
  // ---- 5: missing app root waits, alive and inert (round-2 review) ----------------------------
  await page.goto('file:///'+path.join(__dirname,'paint-harness.html').split(path.sep).join('/')+'?nomain=1');
  await page.addScriptTag({content:source});
  await page.waitForFunction(()=>!!document.getElementById('swb-proto-controls'),null,{timeout:15000});
  await page.evaluate(()=>{[...document.querySelectorAll('#swb-proto-controls button')].find(b=>b.textContent==='Still').click();});
  await page.waitForTimeout(400); // poster loads and would activate — if the gate were open
  const gated=await page.evaluate(()=>{const a=window.__spotifyWallpaperBridge||{};
    return {active:document.body.classList.contains('swb-proto-active'),
      still:document.getElementById('swb-proto-still').style.display,
      safe:!!a.safeMode,wait:!!a.rootWait};});
  check('without #main the wallpaper never activates, even with a verified poster',
    !gated.active&&gated.still!=='block'&&!gated.safe&&!gated.wait,JSON.stringify(gated));
  for(let i=0;i<7;i++)await page.evaluate(()=>window.__mountTimer.fn());
  // The placement and its debounced echo already ran, so these are missing-root passes
  // nine and beyond — and none of them may enter the wait: the grace keys on elapsed
  // time, not on pass counts (round-3 review).
  const grace=await page.evaluate(()=>{const a=window.__spotifyWallpaperBridge||{};
    return !a.safeMode&&!a.rootWait&&!document.body.classList.contains('swb-proto-active');});
  check('the grace window tolerates a slow client start (no wait state, no activation)',grace);
  // Jump the clock 31 s past the start of the missing-root stretch: the next pass enters
  // the wait — nothing activates, the layers stay hidden, the page stays stock.
  await page.evaluate(()=>{window.__clockOffset=31000;window.__mountTimer.fn();});
  px=await sample(PROBE);
  const res=await page.evaluate(()=>{
    const out=window.__spotifyWallpaperBridge||{};
    return {safe:!!out.safeMode,wait:!!out.rootWait,reason:out.reason||null,
      nodes:document.querySelectorAll('[id^=swb-proto-]').length,
      active:document.body.classList.contains('swb-proto-active'),
      says:document.getElementById('swb-proto-controls').textContent.includes('Waiting for Spotify')};
  });
  // In the nomain page the card (inside #main) is gone too: stock is the body color at
  // both probes.
  const stock=close(px.card,[18,52,86])&&close(px.cleared,[18,52,86]);
  check('a root that never appears stays resident, inert and says why (no safe mode, no activation)',
    res.wait&&res.reason==='app root missing'&&!res.safe&&!res.active&&res.nodes>0&&res.says&&stock,
    JSON.stringify(res)+' card '+JSON.stringify(px.card)+' cleared '+JSON.stringify(px.cleared));
  // The root comes back (a login screen gave way to the main view): the debounced
  // MutationObserver fires the mount, the root verifies, the wait ends, and the still
  // activates — asserted in pixels, not just in class state.
  await page.evaluate(()=>{
    const root=document.createElement('div');root.id='main';
    root.innerHTML='<div id="main-card"></div>'+
      '<div class="Root" style="position:absolute;left:20px;top:250px;width:360px;height:130px;background:#3a3a3a"></div>';
    document.body.appendChild(root);});
  await page.waitForTimeout(500); // debounce (150 ms) + mount + paint
  px=await sample(PROBE);
  const recovered=await page.evaluate(()=>{const a=window.__spotifyWallpaperBridge||{};
    return {wait:!!a.rootWait,reason:a.reason||null,safe:!!a.safeMode,
      active:document.body.classList.contains('swb-proto-active')};});
  check('the returned root re-activates the wallpaper in pixels (card above, wallpaper below)',
    !recovered.wait&&!recovered.reason&&!recovered.safe&&recovered.active&&
    close(px.card,[255,0,255])&&close(px.root,[0,108,0])&&close(px.cleared,[0,108,0]),
    JSON.stringify(recovered)+' card '+JSON.stringify(px.card)+' root '+JSON.stringify(px.root)+' cleared '+JSON.stringify(px.cleared));
  await browser.close();
  if(failures.length){console.error('FAIL: '+failures.join('; '));process.exit(1);}
  console.log('PASS: real-Chromium paint order, cleared-surface probe, reorder repair, nested anchor, missing-root wait+recovery, Off restore');
})().catch(e=>{console.error(e);process.exit(1);});
