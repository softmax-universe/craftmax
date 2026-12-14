import { generateSkill, hash } from './factory-skills.mjs';
import { scriptMetadata } from './minecraft-script.mjs';

export async function processFactory(epoch, source) {
    // Serialized after the owner turn. A queued ticket stays visible during generation.
    const requests = this.requestMemory?.snapshot().requests.filter(r => r.status === 'waiting_for_factory' &&
      (r.id === this.turnCorrelation || !this.brain?.turns.has(r.id))) ?? [];
    for (const request of requests) {
      this.check(epoch);
      const ticket = request.factory_ticket_id;
      const record = await this.factory(ticket,{op:'result'});
      if (record.state !== 'queued') continue;
      const details = JSON.parse(record.request.goal);
      await this.factory(ticket,{op:'building'});
      const catalog = this.factoryCatalog ?? {skills:[]};
      let recipe;
      const abort = this.abort = new AbortController();
      const port = {submitCapability:input => {
        this.check(epoch);
        const submit = host => host.submitCapability(input,{modelPort:this.modelPort,signal:abort.signal});
        return this.brain ? this.brain.use(submit) : submit(this.host);
      }};
      try { recipe = await (this.factoryWorker ?? generateSkill)(port,ticket,details,catalog,this.factoryGrounding); }
      catch {
        this.check(epoch);
        await this.factory(ticket,{op:'failed',reason:'skill_generation_failed'});
        this.tel('guestEvent', {guest:'factory',from:'product',kind:'factory.generate',ok:false,error:'skill_generation_failed',correlation_id:ticket});
        this.requestMemory.update(request.id,'waiting_for_capability'); continue;
      }
      this.check(epoch);
      if (!recipe) {
        await this.factory(ticket,{op:'failed',reason:'requires_new_primitive_or_world_capability'});
        this.requestMemory.update(request.id,'waiting_for_capability'); continue;
      }
      await this.factory(ticket,{op:'trial'});
      // Only the authenticated host can deliver this patch. The guest validates the
      // entire recipe and installed primitive schemas before committing any memory.
      const metadata = recipe.kind === 'script' ? scriptMetadata(recipe) : recipe;
      await this.run(() => this.native('product', source, 'factory.patch',
        {recipe_json:JSON.stringify(metadata)},ticket),epoch);
      this.check(epoch);
      this.requestMemory.install({...recipe,ticket_id:ticket,status:'ready'});
      this.installedRecipes.set(recipe.id, JSON.stringify(metadata));
      await this.factory(ticket,{op:'done',completion:{candidate:hash(recipe),proposal_sha256:hash(recipe),reports_sha256:hash({ticket,installed:true})}});
      this.requestMemory.update(request.id,request.id === this.turnCorrelation ? 'active' : 'completed',{resolution:'skill_ready',skill_id:recipe.id});
      this.onAction('factory.patch', {body:this.body,ticket,skill:recipe.id,message_id:request.id,status:'applied'});
      await this.run(() => this.native('face', source, 'face.say',
        {text:`The ${details.requested_capability} skill is ready.`},request.id),epoch);
      // Historical tickets may be installed, but must never revive an old owner goal.
      if (request.id !== this.turnCorrelation) continue;
      await this.run(() => this.native('product', source, 'user.steer',
        {text:`Factory installed ${recipe.id}. Use it now to finish the original request: ${request.text}`},request.id),epoch);
    }
  }