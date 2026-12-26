import {test} from 'node:test'; import assert from 'node:assert/strict';
import {blockOrder} from '../lib/genie.js';
test('order gate',()=>{const c={confirmation_id:'a'};
  assert.ok(blockOrder('order it for me',c,new Set()));
  assert.ok(blockOrder('yes',c,new Set(['a'])));
  assert.ok(blockOrder('yes',{...c,acknowledged_total:2400},new Set()));
  assert.equal(blockOrder('yes',c,new Set()),null);
  assert.equal(blockOrder('yes',{...c,acknowledged_total:544},new Set()),null);});
