import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildServiceWsUrl,
  downsampleToInt16,
  isRelayRequestSignal,
  normalizeHostHeader,
  RELAY_SAMPLE_RATE,
  RELAY_SIGNAL_PAYLOAD,
  upsampleInt16ToFloat32,
} from './voiceProtocol';
import { isOriginAllowed } from '../server/verifyIdCore';

test('downsampleToInt16 preserves and clamps same-rate samples', () => {
  const input = new Float32Array([-2, -0.5, 0, 0.5, 2]);
  const out = downsampleToInt16(input, RELAY_SAMPLE_RATE, RELAY_SAMPLE_RATE);
  assert.equal(out.length, 5);
  assert.equal(out[0], -32768);
  assert.equal(out[1], -16384);
  assert.equal(out[2], 0);
  assert.equal(out[3], 16383);
  assert.equal(out[4], 32767);
});

test('downsampleToInt16 converts 48kHz to 16kHz cleanly', () => {
  const input = new Float32Array(4800).fill(0.25);
  const out = downsampleToInt16(input, 48_000, RELAY_SAMPLE_RATE);
  assert.equal(out.length, 1600);
  assert.ok(out[0] > 8000 && out[0] < 8300);
});

test('upsampleInt16ToFloat32 converts 16kHz Int16 to 48kHz Float32 and handles odd byteLength', () => {
  const pcm = new Int16Array([0, 16384, 16384, -16384, -16384, 0]);
  const { samples, peak } = upsampleInt16ToFloat32(pcm.buffer, 16_000, 48_000);
  assert.equal(samples.length, 18);
  assert.ok(peak > 0.48 && peak <= 0.51);

  const odd = new Uint8Array([0, 0, 0x00, 0x40, 0xff]);
  const res = upsampleInt16ToFloat32(odd.buffer, 16_000, 16_000);
  assert.equal(res.samples.length, 2);
});

test('isRelayRequestSignal only matches relay sync payload', () => {
  assert.equal(isRelayRequestSignal(RELAY_SIGNAL_PAYLOAD), true);
  assert.equal(isRelayRequestSignal('[{"candidate":"candidate:1 1 udp 2122260223 192.168.1.2 50000 typ host"}]'), false);
  assert.equal(isRelayRequestSignal('not-json'), false);
  assert.equal(isRelayRequestSignal(''), false);
});

test('normalizeHostHeader strips default ports and lowercases', () => {
  assert.equal(normalizeHostHeader('Example.COM:443'), 'example.com');
  assert.equal(normalizeHostHeader('Example.COM:80, proxy.internal'), 'example.com');
  assert.equal(normalizeHostHeader('localhost:3000'), 'localhost:3000');
});

test('buildServiceWsUrl respects current host and optional overrides', () => {
  assert.equal(
    buildServiceWsUrl('/ws-voice', { room: 'r1', uid: 'u1' }, { protocol: 'https:', host: 'app.example.com' }),
    'wss://app.example.com/ws-voice?room=r1&uid=u1'
  );
  assert.equal(
    buildServiceWsUrl(
      '/ws-voice',
      { room: 'r1', uid: 'u1' },
      { protocol: 'https:', host: 'pages.example.com', rawWsUrl: 'wss://api.example.com/ws' }
    ),
    'wss://api.example.com/ws-voice?room=r1&uid=u1'
  );
});

test('isOriginAllowed handles reverse-proxy forwarded host ports and blocks untrusted origins', () => {
  assert.equal(
    isOriginAllowed('https://ais-pre-abc.run.app', 'localhost:3000', 'ais-pre-abc.run.app:443'),
    true
  );
  assert.equal(
    isOriginAllowed('https://ais-pre-abc.run.app', 'ais-pre-abc.run.app'),
    true
  );
  assert.equal(
    isOriginAllowed('https://evil.example', 'localhost:3000', 'ais-pre-abc.run.app'),
    false
  );
});
