//! Live Factory transport: committed guest proposal -> offline trial -> skills admission.
use crate::{Result, daemon::Api, skills::Skill, telemetry::Shared};
use serde_json::{Value, json};
use std::{
    path::Path,
    sync::{Arc, atomic::AtomicBool},
    time::Duration,
};
use tokio::{io::AsyncWriteExt, process::Command};

pub(crate) async fn run(
    api: &Api,
    action: &Value,
    args: &Value,
    t: &Shared,
    paused: &Arc<AtomicBool>,
    root: &Path,
) -> Value {
    match invoke(api, action, args, t, paused, root).await {
        Ok(value) => value,
        Err(error) => json!({"source":"factory","result":{"status":"failed","reason":error}}),
    }
}
async fn trial(artifact: &Value, profile: &Value, params: &Value) -> Result<Value> {
    let mut child = Command::new("node")
        .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("skill-runtime.mjs"))
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut stdin = child.stdin.take().ok_or("trial stdin absent")?;
    stdin
        .write_all(
            format!(
                "{}\n",
                json!({"kind":"start","input":{"trial":true,"artifact":artifact,
        "primitives":profile["primitives"],"params":params}})
            )
            .as_bytes(),
        )
        .await
        .map_err(|e| e.to_string())?;
    drop(stdin);
    let output = tokio::time::timeout(Duration::from_secs(5), child.wait_with_output())
        .await
        .map_err(|_| "trial deadline exceeded")?
        .map_err(|e| e.to_string())?;
    if !output.status.success() || output.stdout.len() > 65536 {
        return Err("trial subprocess failed".into());
    }
    let message: Value = serde_json::from_slice(&output.stdout).map_err(|e| e.to_string())?;
    Ok(message["outcome"].clone())
}
async fn invoke(
    api: &Api,
    action: &Value,
    args: &Value,
    t: &Shared,
    paused: &Arc<AtomicBool>,
    root: &Path,
) -> Result<Value> {
    // Factory is provisioned with this immutable target profile. Live support is
    // checked separately before admission; offline trials never touch Fabric.
    let profile: Value = serde_json::from_str(include_str!("../minecraft-target.json"))
        .map_err(|e| e.to_string())?;
    let (goal, name) = request_identity(args)?;
    let ticket = &coglet_runtime::digest(action["id"].to_string().as_bytes())[..32];
    let mut feedback: Option<Value> = None;
    for attempt in 0..2 {
        let ticket = if attempt == 0 {
            ticket.to_owned()
        } else {
            coglet_runtime::digest(format!("factory-trial-repair:{ticket}").as_bytes())[..32]
                .to_owned()
        };
        let mut request = json!({"ticket":ticket,"goal":goal,"skill_name":name,"target":"memory/skills","expires_at":1000000000u64});
        if let Some(value) = &feedback {
            request["trial_feedback"] = value.clone();
        }
        let mut result = api.factory_step(request, false).await?;
        // Guest may reconsider or repair a malformed provider reply. Bound all
        // rounds; the one behavioral repair below remains a separate ticket.
        for _ in 0..3 {
            if result["slot"]["outcome"]["status"] != "pending" {
                break;
            }
            let mut llm = result["records"]
                .as_array()
                .into_iter()
                .flatten()
                .flat_map(|r| r["llm_requests"].as_array().into_iter().flatten())
                .last()
                .cloned()
                .ok_or("Factory did not stage a model request")?;
            llm["factory_action"] = action.clone();
            let (r, req, shared, p, model) = (
                root.to_owned(),
                llm.clone(),
                t.clone(),
                paused.clone(),
                api.settings.active().planner_model,
            );
            let text = tokio::task::spawn_blocking(move || {
                crate::product_loop::model(&r, &req, &shared, &p, model)
            })
            .await
            .map_err(|e| e.to_string())??;
            result = api
                .factory_step(json!({"request_id":llm["id"],"output":{"text":text}}), true)
                .await?;
        }
        let patch = &result["slot"]["outcome"]["patch"];
        if patch["kind"] != "script" {
            return Err("Factory did not propose an executable skill (deferred)".into());
        }
        let code = patch["code"].as_str().ok_or("Factory code absent")?;
        let required_ops: Vec<String> = profile["primitives"]
            .as_object()
            .ok_or("target primitives absent")?
            .keys()
            .cloned()
            .collect();
        let mut recipe = patch.clone();
        recipe["id"] = json!(format!("factory/{name}"));
        let skill = Skill {
            recipe,
            required_ops,
        };
        let ops = t.lock().map_err(|_| "inspection poisoned")?.product["active"]["advertised_ops"]
            .clone();
        if !skill.supported(&ops) {
            return Err("Factory target required_ops unavailable".into());
        }
        let report = trial(
            patch,
            &profile,
            &args.get("params").cloned().unwrap_or(json!({})),
        )
        .await?;
        if report["ok"] == true {
            return api.install_skill(skill, code.to_owned()).await;
        }
        if attempt != 0 || !patch["repaired_from"].is_null() {
            return Err(format!("skill trial failed: {}", report["error"]));
        }
        // The committed slot's proposal identity is derived by Factory itself.
        let proposal_id = result["records"]
            .as_array()
            .into_iter()
            .flatten()
            .flat_map(|r| r["logs"].as_array().into_iter().flatten())
            .find_map(|log| log["fields"]["proposal_id"].as_str())
            .ok_or("Factory proposal identity absent")?;
        feedback = Some(
            json!({"proposal_id":proposal_id,"digest":patch["digest"],"diagnostics":report["error"].as_str().unwrap_or("trial failed")}),
        );
    }
    Err("Factory trial bound exceeded".into())
}
fn request_identity(args: &Value) -> Result<(&str, String)> {
    let goal = args["requested_capability"]
        .as_str()
        .ok_or("factory requested_capability required")?;
    let title = args["title"].as_str().ok_or("factory title required")?;
    let mut name = title
        .to_ascii_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("_");
    name.truncate(80);
    if name.is_empty() {
        return Err("factory skill name required".into());
    }
    Ok((goal, name))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn product_factory_contract_resolves_without_legacy_fields() {
        let args = json!({"title":"Build a bridge!","requested_capability":"Build a bridge over water",
            "user_intent":"cross river","why_missing":"no installed skill","target_coglet":"memory/skills"});
        let (goal, name) = request_identity(&args).unwrap();
        assert_eq!(goal, "Build a bridge over water");
        assert_eq!(name, "build_a_bridge");
        assert!(request_identity(&json!({"title":"!!!","requested_capability":"build"})).is_err());
    }
}
