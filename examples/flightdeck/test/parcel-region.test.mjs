import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NativeParcels, areaBox } from '../native-parcels.mjs';

test('uncertain parcel collision bounds do not inherit parcel size eligibility', () => {
  const parcels = new NativeParcels({ workers: () => [], changed() {} });
  parcels.active.set('Dot', {});
  const held = { x: 4, x2: 5, y: 64, y2: 64, z: 7, z2: 7 };
  assert.ok(parcels.admitEffect('Dot', 'mc.fill_area', held));
  const expanded = { ...held, x2: 100 };
  assert.equal(areaBox('mc.fill_area', expanded), undefined, 'still not eligible for partitioning');
  for (const op of ['mc.fill_area', 'mc.clear_area']) {
    assert.equal(parcels.admitEffect('Pip', op, expanded), undefined);
    assert.equal(parcels.admitEffect('Pip', op, { ...expanded, hollow: true }), undefined);
    assert.equal(parcels.admitEffect('Pip', op, { ...expanded, x: 100, x2: 4 }), undefined);
    assert.ok(parcels.admitEffect('Pip', op, { ...expanded, z: 8, z2: 8 }));
  }
  parcels.recovered('Dot');
  assert.ok(parcels.admitEffect('Pip', 'mc.fill_area', expanded));
});
