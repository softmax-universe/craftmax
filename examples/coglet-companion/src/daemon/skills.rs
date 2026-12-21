//! Skills and product outcome submission through the existing owner mailbox.
use super::*;

impl Api {
    pub(crate) async fn factory_step(&self, request: Value, reply: bool) -> Result<Value> {
        self.submit(Command::FactoryStep { request, reply }).await
    }
    pub(crate) async fn install_skill(
        &self,
        skill: crate::skills::Skill,
        code: String,
    ) -> Result<Value> {
        self.submit(Command::SkillInstall { skill, code }).await
    }

    pub(crate) async fn product_event(
        &self,
        source: &str,
        kind: &str,
        correlation: Value,
        payload: Value,
    ) -> Result<Value> {
        let (reply, rx) = oneshot::channel();
        let work = Work {
            command: Command::ProductEvent {
                source: source.into(),
                kind: kind.into(),
                correlation,
                payload,
            },
            reply,
        };
        if kind == "world.observation" {
            self.tx.send_latest_obs(work)?;
        } else {
            self.tx.send_outcome(work)?;
        }
        rx.await
            .map_err(|_| "daemon owner exited; effects uncertain")?
    }

    pub(crate) async fn try_product_event(
        &self,
        source: &str,
        kind: &str,
        correlation: Value,
        payload: Value,
    ) -> Result<Value> {
        let (reply, rx) = oneshot::channel();
        let work = Work {
            command: Command::ProductEvent {
                source: source.into(),
                kind: kind.into(),
                correlation,
                payload,
            },
            reply,
        };
        if kind == "world.observation" {
            self.tx.send_latest_obs(work)?;
        } else {
            self.tx.send_outcome(work)?;
        }
        rx.await
            .map_err(|_| "daemon owner exited; effects uncertain")?
    }
}
