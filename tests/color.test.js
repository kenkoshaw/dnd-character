import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hexToHsv, hsvToHex, typedColor, savedColors, savedKey } from '../js/color.js';

test('a colour survives the way to hue, strength and brightness and back', () => {
  for (const hex of ['#000000', '#ffffff', '#ff0000', '#20ff60', '#3060ff', '#808080', '#101010', '#ff702e', '#d78aff', '#ff0001'])
    assert.equal(hsvToHex(hexToHsv(hex)), hex);
  assert.deepEqual(hexToHsv('#00ff00'), { h: 120, s: 1, v: 1 });
  assert.deepEqual(hexToHsv('#808080').s, 0);
});

test('typedColor: with or without #, any case; anything else is null', () => {
  assert.equal(typedColor(' 20FF60 '), '#20ff60');
  assert.equal(typedColor('#20ff60'), '#20ff60');
  for (const bad of ['', '#20f', 'green', '#20ff6g']) assert.equal(typedColor(bad), null);
});

test('savedColors: in the order they were saved, leaving out what is no colour', () => {
  assert.equal(savedKey('#20FF60'), 'c20ff60');
  assert.deepEqual(savedColors({ c20ff60: 30, cff0000: 10, 'c"><b>': 5, c112233: 20 }), ['#ff0000', '#112233', '#20ff60']);
  assert.deepEqual(savedColors(null), []);
});
