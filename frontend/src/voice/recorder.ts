import { encodePcmToWav } from "../utils/audio";

export interface BrowserWavRecorder {
  stop: () => Promise<Blob>;
  cancel: () => void;
}

const TARGET_SAMPLE_RATE = 16000;

function resampleFloat32(
  input: Float32Array,
  fromRate: number,
  toRate: number,
): Float32Array {
  if (fromRate === toRate || input.length === 0) return input;
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[Math.min(idx, input.length - 1)] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    output[i] = s0 + (s1 - s0) * frac;
  }
  return output;
}

export async function startWavRecorder(
  onAutoStop: (wavBlob: Blob) => void,
  maxDurationMs = 15000,
): Promise<BrowserWavRecorder> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error("UNSUPPORTED");
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      sampleRate: TARGET_SAMPLE_RATE,
      echoCancellation: true,
      noiseSuppression: true,
    },
  });

  // Web Audio PCM capture path (ScriptProcessor fallback universally supported across desktop browsers)
  if (typeof AudioContext !== "undefined") {
    const audioCtx = new AudioContext({ sampleRate: TARGET_SAMPLE_RATE });
    const source = audioCtx.createMediaStreamSource(stream);
    const processor = audioCtx.createScriptProcessor(4096, 1, 1);
    const chunks: Float32Array[] = [];
    let stopped = false;

    processor.onaudioprocess = (ev) => {
      if (stopped) return;
      const input = ev.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(input));
    };

    source.connect(processor);
    processor.connect(audioCtx.destination);

    const finalize = async (): Promise<Blob> => {
      if (stopped) {
        return encodePcmToWav(new Float32Array(160), TARGET_SAMPLE_RATE);
      }
      stopped = true;
      clearTimeout(timerId);
      processor.disconnect();
      source.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      const actualRate = audioCtx.sampleRate || TARGET_SAMPLE_RATE;
      await audioCtx.close().catch(() => {});

      const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
      const merged = new Float32Array(Math.max(totalLen, 160));
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }
      const resampled = resampleFloat32(merged, actualRate, TARGET_SAMPLE_RATE);
      const maxSamples = TARGET_SAMPLE_RATE * 15;
      const bounded = resampled.length > maxSamples ? resampled.subarray(0, maxSamples) : resampled;
      return encodePcmToWav(bounded, TARGET_SAMPLE_RATE);
    };

    const timerId = setTimeout(() => {
      void finalize().then(onAutoStop);
    }, maxDurationMs);

    return {
      stop: finalize,
      cancel: () => {
        stopped = true;
        clearTimeout(timerId);
        processor.disconnect();
        source.disconnect();
        stream.getTracks().forEach((t) => t.stop());
        void audioCtx.close().catch(() => {});
      },
    };
  }

  // Fallback for test environments without AudioContext
  stream.getTracks().forEach((t) => t.stop());
  const silent = encodePcmToWav(new Float32Array(TARGET_SAMPLE_RATE), TARGET_SAMPLE_RATE);
  return {
    stop: async () => silent,
    cancel: () => {},
  };
}
