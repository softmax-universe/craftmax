use super::*;

#[derive(Default)]
pub(super) struct Progress {
    pub(super) completed: u64,
}

impl Progress {
    pub(super) fn observe(&mut self, op: &str, args: &Value, receipt: &Value) {
        let inner = receipt_result(receipt);
        let evidence = &inner["evidence"];
        if op != "mc.clear_area" {
            self.completed = evidence["completed"]
                .as_u64()
                .or_else(|| {
                    evidence["changed"]
                        .as_array()
                        .map(|cells| cells.len() as u64)
                })
                .unwrap_or(0);
            return;
        }
        let bounds: Option<Vec<_>> = ["x", "y", "z", "x2", "y2", "z2"]
            .iter()
            .map(|key| args[key].as_i64())
            .collect();
        let Some(bounds) = bounds else { return };
        let volume = (0..3).try_fold(1u64, |volume, axis| {
            volume.checked_mul(bounds[axis].abs_diff(bounds[axis + 3]).checked_add(1)?)
        });
        let Some(volume) = volume.filter(|volume| *volume <= 2000) else {
            return;
        };
        let Some(changed) = evidence["changed"].as_array() else {
            return;
        };
        if changed.len() as u64 > volume
            || evidence["completed"].as_u64() != Some(changed.len() as u64)
        {
            return;
        }
        let mut cleared = std::collections::HashSet::new();
        for cell in changed {
            let pos: Option<Vec<_>> = ["x", "y", "z"]
                .iter()
                .map(|axis| cell["pos"][axis].as_i64())
                .collect();
            let Some(pos) = pos else { continue };
            let from = cell["from"].as_str();
            let valid_from = from.is_some_and(|block| {
                block
                    .split_once(':')
                    .is_some_and(|(namespace, name)| !namespace.is_empty() && !name.is_empty())
                    && !matches!(
                        block,
                        "minecraft:air" | "minecraft:cave_air" | "minecraft:void_air"
                    )
            });
            let filter_allows = args.get("blocks").is_none_or(|filter| {
                filter
                    .as_array()
                    .is_some_and(|blocks| blocks.contains(&cell["from"]))
            });
            if cell["to"] != "minecraft:air"
                || !valid_from
                || !filter_allows
                || !(0..3).all(|axis| {
                    (bounds[axis].min(bounds[axis + 3])..=bounds[axis].max(bounds[axis + 3]))
                        .contains(&pos[axis])
                })
                || args["floor_y"]
                    .as_i64()
                    .is_some_and(|floor| pos[1] <= floor)
            {
                continue;
            }
            cleared.insert((pos[0], pos[1], pos[2]));
        }
        self.completed = self.completed.saturating_add(cleared.len() as u64);
    }
}
