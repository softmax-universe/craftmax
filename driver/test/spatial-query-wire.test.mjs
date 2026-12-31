import test from 'node:test';
import assert from 'node:assert/strict';
import {validateParams, validateResult} from '../src/schema.mjs';

const pos = {x: 1, y: 64, z: 2};
const params = args => validateParams('mc.query', {body: 'h_7f3a9c2e', deadline_s: 5, args}).ok;
const result = evidence => validateResult('mc.query', {status: 'done', code: 'queried', note: '', evidence}).ok;

test('spatial query args accept bounded forms and reject cross-query fields', () => {
  for (const ok of [
    {what: 'heightmap'},
    {what: 'heightmap', center: {x: 1, z: 2}, radius: 12, pad_width: 16, pad_depth: 1, prefer: 'near_water', avoid_crafted: false},
    {what: 'can_reach', to: pos},
    {what: 'can_reach', from: pos, to: pos, mode: 'walk', max_steps: 512},
    {what: 'voxel_projection', min: pos, max: pos},
    {what: 'voxel_projection', min: pos, max: pos, slice_y: 64},
  ]) assert.equal(params(ok), true, JSON.stringify(ok));
  for (const bad of [
    {what: 'heightmap', radius: 0}, {what: 'heightmap', radius: 13}, {what: 'heightmap', pad_width: 17},
    {what: 'heightmap', prefer: 'wet'}, {what: 'heightmap', center: pos}, {what: 'heightmap', to: pos},
    {what: 'can_reach'}, {what: 'can_reach', to: pos, max_steps: 15}, {what: 'can_reach', to: pos, mode: 'fly'},
    {what: 'can_reach', to: pos, radius: 3}, {what: 'voxel_projection', min: pos},
    {what: 'voxel_projection', min: pos, max: pos, mode: 'walk'},
    {what: 'structure', radius: 3}, {what: 'structure', to: pos}, {what: 'inventory', min: pos},
    {what: 'nearest_blocks', max_steps: 20},
    {what: 'voxel_projection', min: pos, max: pos, slice_y: 64.5},
    {what: 'inventory', slice_y: 64},
  ]) assert.equal(params(bad), false, JSON.stringify(bad));
});

test('spatial query evidence is exclusive per what', () => {
  const hm = {what: 'heightmap', origin: {x: -1, z: -1}, radius: 1, truncated: false,
    heights: [[64, 64, 65], [64, 64, 64], [63, 64, 64]], surfaces: ['NNW', 'NNN', 'CNU'],
    suggested_pad: {x: 0, y: 64, z: 0, flatness_delta: 1, water_adjacent: true}};
  assert.equal(result(hm), true);
  assert.equal(result({...hm, surfaces: ['NNX']}), false);
  assert.equal(result({...hm, reachable: true}), false);
  assert.equal(result({what: 'can_reach', reachable: true, steps: 0}), true);
  assert.equal(result({what: 'can_reach', reachable: false, truncated: true}), true);
  assert.equal(result({what: 'can_reach', reachable: true, heights: []}), false);
  assert.equal(result({what: 'can_reach', steps: 3}), false);
  const vp = {what: 'voxel_projection', truncated: false, legend: {'#': 'minecraft:stone'}, top_view: ['#'], side_view: ['#']};
  assert.equal(result(vp), true);
  const slice = {...vp, bounds: {min: pos, max: pos}, slice_y: 64, slice_view: ['#']};
  assert.equal(result(slice), true);
  assert.equal(result({...slice, slice_y: undefined}), false);
  assert.equal(result({...slice, slice_view: undefined}), false);
  assert.equal(result({...vp, bounds: null}), true);
  assert.equal(result({...slice, slice_view: ['x'.repeat(25)]}), false);
  assert.equal(result({...slice, slice_view: Array(25).fill('#')}), false);
  assert.equal(result({what: 'clear_path', clear: true, slice_y: 64}), false);
  assert.equal(result({...vp, legend: undefined}), false);
  assert.equal(result({...vp, steps: 1}), false);
  assert.equal(result({what: 'clear_path', clear: true, top_view: []}), false);
  assert.equal(result({what: 'clear_path', clear: true}), true);
});
