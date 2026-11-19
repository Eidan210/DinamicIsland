'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function harness() {
  const elements=new Map(),timers=new Map();let callback,closePanel,sequence=0;
  function element(id) {
    if(!elements.has(id)) {
      const classes=new Set(),attrs={},values={};
      elements.set(id,{dataset:{},textContent:'',attrs,values,style:{setProperty:(key,value)=>values[key]=value},setAttribute:(key,value)=>attrs[key]=value,ownerSVGElement:{setAttribute:(key,value)=>attrs['svg:'+key]=value},classList:{add:name=>classes.add(name),remove:name=>classes.delete(name),contains:name=>classes.has(name)}});
    }
    return elements.get(id);
  }
  const state={volume:{level:.5,muted:false},settings:{volumeIndicator:true},isExpanded:false};
  const context={state,$:element,setText:(el,value)=>{if(el.textContent!==value)el.textContent=value;},describeOutput:()=>({kind:'airpods',name:'AirPods Pro 2',icon:'i-airpods-pro-2'}),onAudioChange(){},onPanelChange:fn=>closePanel=fn,window:{notch:{volume:{onChange:fn=>callback=fn}}},showVolume(){},updateShape(){},setTimeout:fn=>{timers.set(++sequence,fn);return sequence;},clearTimeout:id=>timers.delete(id)};
  const code=fs.readFileSync(require.resolve('../renderer/modules/volume.js'),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'');
  vm.runInNewContext(code+'\ninitVolume();globalThis.load=loadInitialVolume;',context);
  return {state,element,timers,change:value=>callback(value),load:context.load,close:()=>closePanel(false)};
}

test('volume clamps invalid ranges, keeps mute independent from the stored level and uses the AirPods aspect ratio',()=>{
  const h=harness();h.load({level:4});assert.equal(h.state.volume.level,1);
  assert.equal(h.element('volume-value').textContent,'100%');
  h.change({level:.68,muted:true});assert.equal(h.element('volume').values['--volume'],'0');
  assert.equal(h.element('volume-value').textContent,'Silencio');assert.equal(h.state.volume.level,.68);
  h.change({level:.68,muted:false});assert.equal(h.element('volume-value').textContent,'68%');
  assert.equal(h.element('volume-device-icon').attrs['svg:viewBox'],'0 0 568 716');
  h.change({level:-3});assert.equal(h.state.volume.level,0);
  h.change({level:NaN});assert.equal(h.state.volume.level,0);
});

test('rapid volume changes share one expiry and closing the panel clears its accessible indicator',()=>{
  const h=harness();h.state.isExpanded=true;
  for(const level of [.1,.3,.6,.8,.96])h.change({level,muted:false});
  assert.equal(h.element('topbar-volume-value').textContent,'96%');
  assert.equal(h.element('topbar-volume').attrs['aria-valuenow'],'96');
  assert.equal(h.element('topbar-volume').attrs['aria-hidden'],'false');
  assert.equal(h.timers.size,1);
  h.close();assert.equal(h.timers.size,0);
  assert.equal(h.element('topbar-volume').attrs['aria-hidden'],'true');
  assert.equal(h.element('topbar').classList.contains('is-volume'),false);
});
