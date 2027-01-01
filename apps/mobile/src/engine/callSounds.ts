// Short, local-only cues on the communication output. The two sweeps share a soft attack
// and decay but travel in opposite directions, so an answer and a hangup sound distinct.
export type CallCue = 'calling' | 'pickup' | 'hangup';

const RATE = 16_000;

const duration = { calling: 960, pickup: 205, hangup: 275 };

export const HANGUP_MS = duration.hangup;

const waves = new Map<CallCue, Uint8Array>();

/** One pulse or sweep, 16-bit mono PCM. iOS reads the WAV, Android plays the samples directly. */
export function callWave(cue: CallCue): Uint8Array {
  const cached = waves.get(cue);

  if (cached) return cached;

  const samples = (RATE * duration[cue]) / 1000;
  const bytes = new Uint8Array(44 + samples * 2);
  const wav = new DataView(bytes.buffer);
  wav.setUint32(0, 0x52494646); // RIFF
  wav.setUint32(4, bytes.length - 8, true);
  wav.setUint32(8, 0x57415645); // WAVE
  wav.setUint32(12, 0x666d7420); // fmt
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true);
  wav.setUint32(24, RATE, true);
  wav.setUint32(28, RATE * 2, true);
  wav.setUint16(32, 2, true);
  wav.setUint16(34, 16, true);
  wav.setUint32(36, 0x64617461); // data
  wav.setUint32(40, samples * 2, true);

  const calling = cue === 'calling';
  const attack = RATE * (calling ? 0.075 : 0.012);
  const release = RATE * (calling ? 0.16 : 0.09);
  let phase = 0;

  for (let i = 0; i < samples; i++) {
    const progress = i / samples;
    const edge = Math.min(1, i / attack, (samples - 1 - i) / release);
    const fade = Math.sin((edge * Math.PI) / 2) ** 2;
    const glide = 1 - (1 - progress) ** 3;
    const frequency = cue === 'pickup' ? 485 + 305 * glide : 615 - 265 * glide;
    phase += (2 * Math.PI * frequency) / RATE;
    const time = (i * 2 * Math.PI) / RATE;

    const sample = calling
      ? 0.085 * (Math.sin(425 * time) + 0.42 * Math.sin(440 * time))
      : 0.165 * Math.exp(-1.6 * progress) * (Math.sin(phase) + 0.12 * Math.sin(phase * 2));

    wav.setInt16(44 + i * 2, Math.round(32767 * sample * fade), true);
  }

  waves.set(cue, bytes);

  return bytes;
}
