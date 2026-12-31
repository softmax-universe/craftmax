//! Host-local skills projection. Bundled packs are defaults, committed memory
//! records are the authority for live additions; blobs and outcomes aren't inboxes.
use super::*;
use coglet_memory::index::Index;
use serde::{Deserialize, Serialize};
use std::fs;
use std::{
    collections::{BTreeMap, BTreeSet},
    io::Write,
    path::PathBuf,
};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub(crate) struct Skill {
    pub recipe: Value,
    pub required_ops: Vec<String>,
}
impl Skill {
    pub fn id(&self) -> &str {
        self.recipe["id"].as_str().unwrap_or("")
    }
    pub fn digest(&self) -> &str {
        self.recipe["digest"].as_str().unwrap_or("")
    }
    pub fn supported(&self, ops: &Value) -> bool {
        self.required_ops.iter().all(|op| {
            ops.as_array().map_or_else(
                || {
                    !matches!(
                        op.as_str(),
                        "mc.fill_area" | "mc.clear_area" | "mc.blueprint"
                    )
                },
                |ops| ops.iter().any(|advertised| advertised == op),
            )
        })
    }
}
#[derive(Clone, Default, Serialize, Deserialize)]
pub(crate) struct Outcomes {
    pub done: u64,
    pub failed: u64,
}
#[derive(Clone)]
pub(crate) struct Store {
    root: PathBuf,
    bundled: BTreeMap<String, Skill>,
    pub skills: BTreeMap<String, Skill>,
    outcomes: BTreeMap<String, Outcomes>,
    terms: BTreeMap<String, Vec<String>>,
}
fn io(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn hash(digest: &str) -> Result<&str> {
    let hash = digest
        .strip_prefix("sha256:")
        .ok_or("skill digest algorithm absent")?;
    if hash.len() != 64
        || !hash
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return Err("invalid skill digest".into());
    }
    Ok(hash)
}
fn atomic(path: &Path, bytes: &[u8], replace: bool) -> Result<()> {
    let parent = path.parent().ok_or("blob parent absent")?;
    fs::create_dir_all(parent).map_err(io)?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent).map_err(io)?;
    tmp.write_all(bytes).map_err(io)?;
    tmp.as_file().sync_all().map_err(io)?;
    if replace {
        tmp.persist(path).map_err(io)?;
    } else if let Err(err) = tmp.persist_noclobber(path) {
        if err.error.kind() != std::io::ErrorKind::AlreadyExists {
            return Err(io(err));
        }
    }
    fs::File::open(parent)
        .and_then(|f| f.sync_all())
        .map_err(io)?;
    Ok(())
}
fn terms(text: &str) -> Vec<String> {
    text.split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_ascii_lowercase())
        .collect()
}
const BUNDLED_ASSETS: &[(&str, &[u8])] = include!(concat!(env!("OUT_DIR"), "/bundled_skills.rs"));

impl Store {
    pub fn open() -> Result<Self> {
        let root = std::env::var_os("CRAFTMAX_SKILLS_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                PathBuf::from(std::env::var_os("HOME").unwrap_or_default())
                    .join(".local/share/craftmax/skills")
            });
        let source = std::env::var_os("CRAFTMAX_BUNDLED_SKILLS_DIR").map(PathBuf::from);
        Self::with_source(root, source.as_deref())
    }
    fn with_source(root: PathBuf, source: Option<&Path>) -> Result<Self> {
        match source {
            Some(source) => Self::at(root, source),
            None => Self::load(
                root,
                BUNDLED_ASSETS.iter().filter_map(|(name, bytes)| {
                    (name.starts_with("packs/") && name.ends_with(".json"))
                        .then(|| Ok(bytes.to_vec()))
                }),
                |id| {
                    let name = format!("{id}.js");
                    BUNDLED_ASSETS
                        .iter()
                        .find(|(path, _)| *path == name)
                        .map(|(_, bytes)| bytes.to_vec())
                        .ok_or_else(|| format!("bundled skill code absent: {id}"))
                },
            ),
        }
    }
    pub(crate) fn at(root: PathBuf, source: &Path) -> Result<Self> {
        let mut packs = fs::read_dir(source.join("packs"))
            .map_err(io)?
            .collect::<std::io::Result<Vec<_>>>()
            .map_err(io)?;
        packs.sort_by_key(|entry| entry.path());
        Self::load(
            root,
            packs.into_iter().filter_map(|pack| {
                (pack.path().extension().is_some_and(|ext| ext == "json"))
                    .then(|| fs::read(pack.path()).map_err(io))
            }),
            |id| fs::read(source.join(format!("{id}.js"))).map_err(io),
        )
    }
    fn load(
        root: PathBuf,
        packs: impl IntoIterator<Item = Result<Vec<u8>>>,
        code: impl Fn(&str) -> Result<Vec<u8>>,
    ) -> Result<Self> {
        let mut bundled = BTreeMap::new();
        for pack in packs {
            let pack: Value = serde_json::from_slice(&pack?).map_err(io)?;
            for row in pack["skills"].as_array().ok_or("skills pack rows absent")? {
                let skill: Skill = serde_json::from_value(
                    json!({"recipe":row["recipe"],"required_ops":row["required_ops"]}),
                )
                .map_err(io)?;
                // Resolve code by the catalog ID, not arbitrary pack-supplied paths.
                let id = skill.id();
                if !id.split('/').all(|p| {
                    !p.is_empty()
                        && p.bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
                }) {
                    return Err("invalid bundled skill id".into());
                }
                Self::blobs(&root, &skill, &code(id)?)?;
                bundled.insert(id.to_owned(), skill);
            }
        }
        let outcomes = match fs::read(root.join("outcomes.json")) {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(io)?,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => BTreeMap::new(),
            Err(err) => return Err(io(err)),
        };
        let mut store = Self {
            root,
            skills: bundled.clone(),
            bundled,
            outcomes,
            terms: BTreeMap::new(),
        };
        store.reindex();
        Ok(store)
    }
    fn blobs(root: &Path, skill: &Skill, code: &[u8]) -> Result<()> {
        let hash = hash(skill.digest())?;
        if coglet_runtime::digest(code) != hash {
            return Err("skill code digest mismatch".into());
        }
        atomic(&root.join(format!("blobs/{hash}.js")), code, false)?;
        atomic(
            &root.join(format!("blobs/{hash}.schema.json")),
            &serde_json::to_vec(&skill.recipe["params_schema"]).map_err(io)?,
            false,
        )?;
        // Metadata is auxiliary: a committed memory record must reference it
        // before it becomes visible, so interrupted admission leaves inert blobs.
        atomic(
            &root.join(format!("blobs/{hash}.skill.json")),
            &serde_json::to_vec(skill).map_err(io)?,
            false,
        )
    }
    pub fn admit_blobs(&self, skill: &Skill, code: &[u8]) -> Result<()> {
        Self::blobs(&self.root, skill, code)
    }
    pub fn refresh(&mut self, index: &Index) -> Result<()> {
        let snapshot: Value =
            serde_json::from_slice(&index.encode().map_err(|e| format!("index: {e:?}"))?)
                .map_err(io)?;
        let mut next = self.bundled.clone();
        for record in snapshot["records"]
            .as_array()
            .ok_or("index records absent")?
        {
            let id = record["id"].as_str().ok_or("skill id absent")?;
            let text = record["text"].as_str().ok_or("skill text absent")?;
            let digest = text
                .rsplit_once("digest=")
                .ok_or("skill digest absent")?
                .1
                .trim();
            let hash = hash(digest)?;
            let mut skill: Skill = serde_json::from_slice(
                &fs::read(self.root.join(format!("blobs/{hash}.skill.json"))).map_err(io)?,
            )
            .map_err(io)?;
            if skill.digest() != digest {
                return Err("skill metadata digest mismatch".into());
            }
            skill.recipe["id"] = json!(id);
            if let Some(original) = id.strip_prefix("local/") {
                next.remove(original);
            }
            next.insert(id.to_owned(), skill);
        }
        self.skills = next;
        self.reindex();
        Ok(())
    }
    fn reindex(&mut self) {
        self.terms = self
            .skills
            .iter()
            .map(|(id, s)| {
                (
                    id.clone(),
                    terms(&format!(
                        "{id} {}",
                        s.recipe["description"].as_str().unwrap_or("")
                    )),
                )
            })
            .collect();
    }
    pub fn summary(&self) -> String {
        let mut categories: BTreeMap<&str, usize> = BTreeMap::new();
        for id in self.skills.keys() {
            *categories
                .entry(id.split('/').next().unwrap_or("other"))
                .or_default() += 1;
        }
        loop {
            let summary =
                json!({"skills":{"total":self.skills.len(),"categories":categories}}).to_string();
            if summary.len() <= 512 {
                return summary;
            }
            // Total is always exact. Drop the largest category name if the
            // finite Tier 0 summary cannot represent every category.
            let key = categories.keys().max_by_key(|k| k.len()).copied().unwrap();
            categories.remove(key);
        }
    }
    pub fn read(&self, id: &str, ops: &Value) -> Result<Value> {
        let skill = self.skills.get(id).ok_or("unknown skill")?;
        if !skill.supported(ops) {
            return Err("skill required_ops unavailable".into());
        }
        // Read paths are in-memory, with no durable query/event writes.
        Ok(
            json!({"source":"memory/skills","result":{"status":"done","evidence":{"skills":[skill]}}}),
        )
    }
    pub fn code(&self, id: &str, ops: &Value) -> Result<(Skill, String)> {
        let skill = self.skills.get(id).ok_or("unknown skill")?;
        if !skill.supported(ops) {
            return Err("skill required_ops unavailable".into());
        }
        let hash = hash(skill.digest())?;
        let code = fs::read(self.root.join(format!("blobs/{hash}.js"))).map_err(io)?;
        if coglet_runtime::digest(&code) != hash {
            return Err("skill blob digest mismatch".into());
        }
        let schema: Value = serde_json::from_slice(
            &fs::read(self.root.join(format!("blobs/{hash}.schema.json"))).map_err(io)?,
        )
        .map_err(io)?;
        if schema != skill.recipe["params_schema"] {
            return Err("skill blob schema mismatch".into());
        }
        Ok((skill.clone(), String::from_utf8(code).map_err(io)?))
    }
    pub fn search(&self, query: &str, ops: &Value) -> Value {
        self.search_filtered(query, "", 8, ops)
    }
    pub fn search_filtered(&self, query: &str, prefix: &str, limit: usize, ops: &Value) -> Value {
        let query: BTreeSet<String> = terms(query).into_iter().take(16).collect();
        let n = self.terms.len().max(1) as f64;
        let avg = self.terms.values().map(Vec::len).sum::<usize>().max(1) as f64 / n;
        let mut scored: Vec<(f64, &str)> = self
            .skills
            .iter()
            .filter(|(id, s)| id.starts_with(prefix) && s.supported(ops))
            .filter_map(|(id, _)| {
                let document = &self.terms[id];
                let mut score = 0.;
                for term in &query {
                    let matches = |s: &String| s == term || s.starts_with(term);
                    let tf = document.iter().filter(|s| matches(s)).count() as f64;
                    if tf == 0. {
                        continue;
                    }
                    let df = self
                        .terms
                        .values()
                        .filter(|doc| doc.iter().any(matches))
                        .count() as f64;
                    let idf = (1. + (n - df + 0.5) / (df + 0.5)).ln();
                    score +=
                        idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * document.len() as f64 / avg));
                }
                if score == 0. && !query.is_empty() {
                    return None;
                }
                let outcome = self.outcomes.get(id).cloned().unwrap_or_default();
                score *= (outcome.done as f64 + 2.) / (outcome.failed as f64 + 2.);
                Some((score, id.as_str()))
            })
            .collect();
        scored.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| a.1.cmp(b.1)));
        let skills: Vec<Value> = scored
            .into_iter()
            .take(limit.clamp(1, 8))
            .map(|(_, id)| serde_json::to_value(&self.skills[id]).unwrap())
            .collect();
        json!({"source":"memory/skills","result":{"status":"done","evidence":{"skills":skills}}})
    }
    pub fn outcome(&mut self, id: &str, done: bool) -> Result<()> {
        let mut next = self.outcomes.clone();
        let counter = next.entry(id.into()).or_default();
        if done {
            counter.done = counter.done.saturating_add(1);
        } else {
            counter.failed = counter.failed.saturating_add(1);
        }
        atomic(
            &self.root.join("outcomes.json"),
            &serde_json::to_vec(&next).map_err(io)?,
            true,
        )?;
        self.outcomes = next;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    // behavior: companion.bundled-skills-portable
    #[test]
    fn embedded_bundles_load_without_source_tree() {
        let dir = tempfile::tempdir().unwrap();
        // An absent source cannot be opened by the filesystem-only test API.
        let absent = dir.path().join("deleted-worktree/skills");
        assert!(!absent.exists());
        assert!(Store::with_source(dir.path().join("override"), Some(&absent)).is_err());
        let store = Store::with_source(dir.path().join("embedded"), None).unwrap();
        let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../skills");
        let disk = Store::at(dir.path().join("disk"), &source).unwrap();
        // Enumerate the actual pack registry, not a fixed sample or count.
        assert!(!disk.skills.is_empty());
        assert_eq!(
            serde_json::to_value(&store.skills).unwrap(),
            serde_json::to_value(&disk.skills).unwrap()
        );
        let ops: BTreeSet<_> = disk
            .skills
            .values()
            .flat_map(|skill| skill.required_ops.iter().cloned())
            .collect();
        let ops = serde_json::to_value(ops).unwrap();
        for id in disk.skills.keys() {
            assert_eq!(
                store.code(id, &ops).unwrap().1,
                disk.code(id, &ops).unwrap().1
            );
        }
    }
    #[test]
    fn bundled_search_is_or_prefix_weighted_and_outcomes_survive_restart() {
        let dir = tempfile::tempdir().unwrap();
        let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../skills");
        let mut store = Store::at(dir.path().to_owned(), &source).unwrap();
        let ops = json!([
            "mc.query",
            "mc.goto",
            "mc.place",
            "mc.fill_area",
            "mc.clear_area",
            "mc.dig"
        ]);
        let found = store.search("bridg utterlymissing", &ops);
        assert!(
            found["result"]["evidence"]["skills"]
                .as_array()
                .unwrap()
                .iter()
                .any(|s| s["recipe"]["id"] == "architecture/build_bridge")
        );
        assert!(store.summary().len() <= 512);
        store.outcome("architecture/build_bridge", true).unwrap();
        let reopened = Store::at(dir.path().to_owned(), &source).unwrap();
        assert_eq!(reopened.outcomes["architecture/build_bridge"].done, 1);
        let (skill, _) = reopened.code("architecture/build_bridge", &ops).unwrap();
        fs::write(
            dir.path()
                .join(format!("blobs/{}.js", hash(skill.digest()).unwrap())),
            "tampered",
        )
        .unwrap();
        assert!(reopened.code("architecture/build_bridge", &ops).is_err());
        // Never overwrite a pre-existing content-addressed blob at restart.
        let reopened = Store::at(dir.path().to_owned(), &source).unwrap();
        assert!(reopened.code("architecture/build_bridge", &ops).is_err());
    }
}
