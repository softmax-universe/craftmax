//! Nearest-first parceling for `clear_area` Actor programs.
use super::program::{
    MAX_AREA_PARCELS, MAX_PARCEL_CELLS, best_parcel_dims, max_clear_parcel_cells,
};
use serde_json::{Value, json};

pub(super) fn slice_clear_area_parcels(
    params: &Value,
) -> std::result::Result<Vec<(String, Value)>, &'static str> {
    slice_clear_area_parcels_with_cap_from(params, max_clear_parcel_cells(), None)
}

pub(super) fn slice_clear_area_parcels_from(
    params: &Value,
    from_pos: Option<(f64, f64, f64)>,
) -> std::result::Result<Vec<(String, Value)>, &'static str> {
    slice_clear_area_parcels_with_cap_from(params, max_clear_parcel_cells(), from_pos)
}

#[cfg(test)]
pub(super) fn slice_clear_area_parcels_with_cap(
    params: &Value,
    parcel_cap: i64,
) -> std::result::Result<Vec<(String, Value)>, &'static str> {
    slice_clear_area_parcels_with_cap_from(params, parcel_cap, None)
}

pub(super) fn slice_clear_area_parcels_with_cap_from(
    params: &Value,
    parcel_cap: i64,
    from_pos: Option<(f64, f64, f64)>,
) -> std::result::Result<Vec<(String, Value)>, &'static str> {
    let coord = |k: &str| params[k].as_i64().ok_or("missing_coord");
    let (x1, x2) = (coord("x")?, coord("x2")?);
    let (y1, y2) = (coord("y")?, coord("y2")?);
    let (z1, z2) = (coord("z")?, coord("z2")?);
    let floor_y = coord("floor_y")?;
    let min_x = x1.min(x2);
    let max_x = x1.max(x2);
    let min_y = y1.min(y2).max(floor_y.saturating_add(1));
    let max_y = y1.max(y2);
    let min_z = z1.min(z2);
    let max_z = z1.max(z2);
    if min_x < -30_000_000
        || max_x > 30_000_000
        || min_z < -30_000_000
        || max_z > 30_000_000
        || y1.min(y2) < -2048
        || max_y > 2047
        || floor_y < -2048
        || floor_y > 2047
    {
        return Err("invalid_region");
    }
    let blocks = params.get("blocks").cloned();
    if blocks
        .as_ref()
        .is_some_and(|v| !v.is_null() && !v.is_array())
    {
        return Err("invalid_blocks");
    }
    if min_y > max_y {
        return Ok(vec![]);
    }
    let span_x = max_x - min_x + 1;
    let span_y = max_y - min_y + 1;
    let span_z = max_z - min_z + 1;
    if span_x <= 0
        || span_y <= 0
        || span_z <= 0
        || span_x.saturating_mul(span_y).saturating_mul(span_z) > 262_144
    {
        return Err("invalid_region");
    }
    let mut parcels = Vec::new();
    let push_parcel = |parcels: &mut Vec<(String, Value)>,
                       x1: i64,
                       y1: i64,
                       z1: i64,
                       x2: i64,
                       y2: i64,
                       z2: i64|
     -> std::result::Result<(), &'static str> {
        let mut args = json!({"x": x1, "y": y1, "z": z1, "x2": x2, "y2": y2, "z2": z2, "floor_y": floor_y, "include_crafted": true});
        if let Some(filter) = blocks.as_ref().filter(|v| v.is_array()) {
            args["blocks"] = filter.clone();
        }
        parcels.push(("mc.clear_area".to_string(), args));
        if parcels.len() > MAX_AREA_PARCELS {
            return Err("too_many_parcels");
        }
        Ok(())
    };
    let axis_tiles = |lo: i64, hi: i64, step: i64, rev: bool| {
        let mut v = Vec::new();
        let mut c = lo;
        while c <= hi {
            let e = (c + step - 1).min(hi);
            v.push((c, e));
            c = e + 1;
        }
        if rev {
            v.reverse();
        }
        v
    };
    let rev_x =
        from_pos.is_some_and(|(px, _, _)| (px - max_x as f64).abs() < (px - min_x as f64).abs());
    let rev_z =
        from_pos.is_some_and(|(_, _, pz)| (pz - max_z as f64).abs() < (pz - min_z as f64).abs());
    if span_y <= 1 || (span_y == 2 && parcel_cap <= MAX_PARCEL_CELLS) {
        let (chunk_x, chunk_z) = best_parcel_dims(span_x, span_z, parcel_cap);
        let x_tiles = axis_tiles(min_x, max_x, chunk_x, rev_x);
        let z_tiles = axis_tiles(min_z, max_z, chunk_z, rev_z);
        for y in (min_y..=max_y).rev() {
            for &(cx, ex) in &x_tiles {
                for &(cz, ez) in &z_tiles {
                    push_parcel(&mut parcels, cx, y, cz, ex, y, ez)?;
                }
            }
        }
    } else {
        // Multi-layer clears traverse localized serpentine column stacks top-to-bottom
        // starting from the corner nearest the helper so tunnels dig forward.
        let tile_max = if parcel_cap > MAX_PARCEL_CELLS { 8 } else { 12 };
        let (tile_x, tile_z) =
            best_parcel_dims(span_x.min(tile_max), span_z.min(tile_max), parcel_cap);
        for (row, (cx, ex)) in axis_tiles(min_x, max_x, tile_x, rev_x)
            .into_iter()
            .enumerate()
        {
            for (cz, ez) in axis_tiles(min_z, max_z, tile_z, (row % 2 == 1) ^ rev_z) {
                let slice_h = (parcel_cap / ((ex - cx + 1) * (ez - cz + 1)))
                    .clamp(1, if parcel_cap > MAX_PARCEL_CELLS { 32 } else { 6 });
                let mut top_y = max_y;
                while top_y >= min_y {
                    let bot_y = top_y.saturating_sub(slice_h - 1).max(min_y);
                    push_parcel(&mut parcels, cx, bot_y, cz, ex, top_y, ez)?;
                    top_y = bot_y - 1;
                }
            }
        }
    }
    Ok(parcels)
}
