/**
 * AudioWorkletProcessor that mixes incoming channels to mono and posts 2048-sample frames
 * to the Offscreen Document for 16kHz downsampling and VAD/Live streaming.
 */
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  abstract process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean;
}

declare function registerProcessor(name: string, processorCtor: new () => AudioWorkletProcessor): void;

class LingoDubPcmProcessor extends AudioWorkletProcessor {
  private buffer = new Float32Array(2048);
  private offset = 0;

  override process(inputs: Float32Array[][]): boolean {
    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }

    const ch0 = input[0];
    const ch1 = input[1];
    if (!ch0) return true;

    for (let i = 0; i < ch0.length; i++) {
      const sample = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
      this.buffer[this.offset++] = sample;
      if (this.offset >= this.buffer.length) {
        const chunk = this.buffer.slice();
        this.port.postMessage(chunk, [chunk.buffer]);
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor('lingodub-pcm-processor', LingoDubPcmProcessor);
