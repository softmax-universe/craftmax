import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NativeManyBodies } from '../native-many-bodies.mjs';
import { areaBox } from '../native-parcels.mjs';

test('uncertain parcel collision bounds do not inherit parcel size eligibility', () => {
  const parcels = new NativeManyBodies({ brain: {}, workers: () => [] });
  const held = { x: 4, x2: 5, y: 64, y2: 64, z: 7, z2: 7 };
  parcels.reservations = [{ assignment: { parcel: { region: { min: [4,64,7], max: [6,65,8] } } } }];
  const expanded = { ...held, x2: 100 };
  assert.equal(areaBox('mc.fill_area', expanded), undefined, 'still not eligible for partitioning');
  for (const op of ['mc.fill_area', 'mc.clear_area']) {
    assert.equal(parcels.admitEffect('Pip', op, expanded), undefined);
    assert.equal(parcels.admitEffect('Pip', op, { ...expanded, hollow: true }), undefined);
    assert.equal(parcels.admitEffect('Pip', op, { ...expanded, x: 100, x2: 4 }), undefined);
    assert.ok(parcels.admitEffect('Pip', op, { ...expanded, z: 8, z2: 8 }));
  }
  parcels.reservations = [];
  assert.ok(parcels.admitEffect('Pip', 'mc.fill_area', expanded));
});
