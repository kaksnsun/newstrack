import test from 'node:test';
import assert from 'node:assert/strict';
import {landGeometry} from '../src/paper-globe.js';
test('paper continent meshes follow sphere radius and retain a physical lower coast edge',()=>{
 const radius=2.13,depth=.025,g=landGeometry([[[[0,0],[0,20],[24,20],[24,0],[0,0]]]],radius,depth);
 const p=g.attributes.position,n=g.attributes.normal;let raised=0,lower=0;
 assert.ok(p.count>30);assert.ok(p.array.every(Number.isFinite));assert.ok(n.array.every(Number.isFinite));
 for(let i=0;i<p.count;i++){const r=Math.hypot(p.getX(i),p.getY(i),p.getZ(i));assert.ok(r>=radius-depth-1e-5&&r<=radius+1e-5);if(Math.abs(r-radius)<1e-5)raised++;if(Math.abs(r-(radius-depth))<1e-5)lower++;}
 assert.ok(raised>0&&lower>0);g.dispose();
});
