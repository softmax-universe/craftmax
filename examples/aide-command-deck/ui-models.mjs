// Model controls share the deck's text-only rendering and same-origin transport.
const presets = ['openrouter/anthropic/claude-sonnet-5.5','openrouter/anthropic/claude-haiku-4.5','openrouter/google/gemini-3-flash-preview','openrouter/openai/gpt-5.4-mini'];
const modelControl = (name,label) => `<label for="${name}-preset">${label}</label>
  <select id="${name}-preset">${presets.map(model=>`<option value="${model}">${model}</option>`).join('')}<option value="custom">Custom model…</option></select>
  <label id="${name}-custom-label" for="${name}-custom" hidden>Custom model</label><input id="${name}-custom" type="text" maxlength="512" placeholder="provider/model" hidden>`;
export const modelsHTML = `<section id="panel-settings" class="panel" role="tabpanel" aria-labelledby="tab-settings" hidden>
  <h2>Model settings</h2><p>Choose models for Pip's Speaker and Factory / Builder. Apply when work is idle; Paper stays running.</p>
  <form id="model-settings" class="model-settings">
  ${modelControl('speaker-model','Speaker model')}
  <label for="speaker-thinking">Speaker thinking</label><select id="speaker-thinking"><option value="off">Off</option><option value="low">Low</option><option value="medium">Medium</option></select>
  ${modelControl('factory-model','Factory / Builder model')}
  <button id="settings-apply" type="submit">Apply</button><p id="settings-status" role="status" aria-live="polite"></p>
  </form></section>`;
export const modelsStyles = `
#inspector-dock:has(#panel-settings:not([hidden])) {min-height:180px}
.model-settings {display:grid;grid-template-columns:minmax(140px,1fr) minmax(0,3fr);gap:12px;max-width:850px;padding:16px}
.model-settings select,.model-settings input {width:100%;min-width:0;padding:10px;background:var(--panel,#161d28);color:inherit;border:1px solid #465265;border-radius:6px}
.model-settings [hidden] {display:none}
.model-settings p {grid-column:1/-1}
@media(max-width:600px){.model-settings{grid-template-columns:1fr}}
`;
export const modelsScript = String.raw`
  let modelDirty = false, modelSaving = false, modelLoading = false, modelEdit = 0, modelState = 0, modelSelection = 0;
  function observeModels(value) {
    if(['speaker_model','factory_model','speaker_thinking'].some(key=>Object.prototype.hasOwnProperty.call(object(value),key) && value[key]!==object(overview.status)[key]))modelSelection++;
  }
  const modelPresets = ${JSON.stringify(presets)};
  function showCustom(name) {
    const custom = $(name + '-preset').value === 'custom';
    $(name + '-custom').hidden = !custom;
    $(name + '-custom-label').hidden = !custom;
  }
  function renderModels(value) {
    if(value === undefined){modelState++;value=object(overview.status);}
    if(modelDirty || modelSaving)return;
    for(const [name,key] of [['speaker-model','speaker_model'],['factory-model','factory_model']]) {
      if(typeof value[key] !== 'string')continue;
      $(name + '-preset').value = modelPresets.includes(value[key]) ? value[key] : 'custom';
      $(name + '-custom').value = value[key]; showCustom(name);
    }
    if(['off','low','medium'].includes(value.speaker_thinking))$('speaker-thinking').value=value.speaker_thinking;
  }
  async function loadModels() {
    if(modelLoading || modelSaving || modelDirty)return;modelLoading=true;
    const requestedEdit=modelEdit, requestedState=modelState;
    const current=()=>requestedEdit===modelEdit && requestedState===modelState && !modelSaving && !modelDirty;
    try {
      const response = await fetch('/api/settings');const value = JSON.parse(await response.text());
      if(!current())return;
      if(!response.ok || value.error)throw Error(value.error || 'Could not load settings');
      renderModels(value);$('settings-status').textContent='Current workspace models loaded.';
    } catch(error) {if(current())$('settings-status').textContent=error.message;}
    finally {modelLoading=false;}
  }
  for(const name of ['speaker-model','factory-model']) {
    $(name+'-preset').addEventListener('change',()=>{modelDirty=true;modelEdit++;showCustom(name);});
    $(name+'-custom').addEventListener('input',()=>{modelDirty=true;modelEdit++;});
  }
  $('speaker-thinking').addEventListener('change',()=>{modelDirty=true;modelEdit++;});
  $('model-settings').addEventListener('submit',async event=>{
    event.preventDefault();if(modelSaving)return;
    const selected=name=>($(name+'-preset').value==='custom'?$(name+'-custom').value:$(name+'-preset').value).trim();
    const value={speaker_model:selected('speaker-model'),factory_model:selected('factory-model'),speaker_thinking:$('speaker-thinking').value};
    if(!value.speaker_model || !value.factory_model){$('settings-status').textContent='Enter a nonempty model for both Speaker and Factory.';return;}
    const submittedEdit=++modelEdit, submittedSelection=modelSelection; // Invalidate earlier loads even after Apply settles.
    modelSaving=true;$('settings-apply').disabled=true;$('settings-status').textContent='Applying models…';
    try {
      const applied=await post('/api/settings',value);
      if(modelSelection===submittedSelection)overview.status={...object(overview.status),...applied};
      modelDirty=modelEdit!==submittedEdit;
      renderIdentity();$('settings-status').textContent='Models applied. Subsequent turns use these settings.';
    } catch(error) {$('settings-status').textContent='Not applied: '+error.message;}
    finally {modelSaving=false;$('settings-apply').disabled=false;renderModels();}
  });
`;
