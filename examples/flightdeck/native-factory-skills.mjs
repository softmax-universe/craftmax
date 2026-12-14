import { generateSkill, hash, canonical } from './factory-skills.mjs';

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
      try { recipe = await (this.factoryWorker ?? generateSkill)(this.modelPort,ticket,details,catalog,this.factoryGrounding); }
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
      // Freeze the complete candidate before the first await. A worker cannot
      // substitute a different recipe after rehearsal admission.
      const {try_prediction: prediction, ...skill} = structuredClone(recipe);
      recipe = skill;
      const gate = command => this.brain ? this.brain.use(host => { this.check(epoch); return host.gate(command); }) : this.host.gate(command);
      let admission;
      try { admission = prediction && await gate({op:'gate.admit',recipe,prediction}); }
      catch { admission = null; }
      this.check(epoch);
      if (admission?.approved !== true) {
        await this.factory(ticket,{op:'failed',reason:'gate_admission_failed'});
        this.requestMemory.update(request.id,'waiting_for_capability'); continue;
      }
      await this.factory(ticket,{op:'trial'});
      // Only the authenticated host can deliver this patch. The guest validates the
      // entire recipe and installed primitive schemas before committing any memory.
      const previous = this.installedRecipes.get(recipe.id) ?? '';
      const trace = [];
      const observe = result => {
        const journal = result?.committed?.journal;
        trace.push({episode:ticket,step:trace.length,policy_version:prediction.policy_version,
          observation:{files:journal?.output_files ?? {}}});
      };
      await this.run(async () => observe(await this.native('product', source, 'factory.patch',
        {recipe_json:canonical(recipe),trial:true},ticket)),epoch);
      this.check(epoch);
      let score;
      try {
        await this.run(async () => observe(await this.native('product', source, 'factory.check',{},ticket)),epoch);
        score = await gate({op:'gate.score',prediction,trace});
      } catch (error) {
        this.check(epoch); // Stop/custody loss must not dispatch a rollback.
      }
      this.check(epoch);
      if (!score?.verdict?.Passed) {
        await this.run(() => this.native('product', source, 'factory.rollback',
          {recipe_id:recipe.id,previous_json:previous},ticket),epoch);
        this.check(epoch);
        await this.factory(ticket,{op:'failed',reason:'live_prediction_failed_rolled_back'});
        this.requestMemory.update(request.id,'waiting_for_capability'); continue;
      }
      await this.run(() => this.native('product', source, 'factory.commit',{},ticket),epoch);
      this.check(epoch);
      this.requestMemory.install({...recipe,ticket_id:ticket,status:'ready'});
      this.installedRecipes.set(recipe.id, JSON.stringify(recipe));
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