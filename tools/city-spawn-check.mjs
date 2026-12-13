// Exercise the single city start screen at both bookmarked spawns; optionally delay street tiles.
import {launch,openPage} from './headless.mjs';
const slow=process.argv.includes('--slow');
const {browser,context}=await launch();
try{
  for(const id of ['marine-drive','patna-junction']){
    const {page,errors}=await openPage(context,'?debug&q=low&mode=custom&hour=15&weather=monsoon&intro=0&loc='+id);
    let delayed=0,navigations=0;
    page.on('framenavigated',frame=>{if(frame===page.mainFrame())navigations++});
    if(slow)await page.route(/-?\d+_-?\d+_[0-9a-f]+\.bin\.gz/,async route=>{
      delayed++;
      await new Promise(resolve=>setTimeout(resolve,5000));
      await route.fallback();
    });
    const start=performance.now();
    await page.locator('#playCity').click();
    await page.waitForFunction(()=>window.__game && !document.getElementById('loading'),null,{timeout:120000});
    const result=await page.evaluate(()=>{
      const g=window.__game,actor=g.mode==='car'?g.car:g.walker;
      return {mode:g.mode,world:g.world.unifiedCity,ready:g.world.streetTiles.coreReady(g.camera.position,actor),
        pickerHidden:document.querySelector('#start').classList.contains('hidden')};
    });
    console.log(JSON.stringify({id,navigations,delayed,elapsedMs:performance.now()-start,...result,errors}));
    if(navigations || errors.length || !result.world || !result.ready || !result.pickerHidden ||
       result.mode!==(id==='marine-drive'?'car':'foot') || (slow && !delayed))process.exitCode=1;
    await page.close();
  }
}finally{await browser.close()}
