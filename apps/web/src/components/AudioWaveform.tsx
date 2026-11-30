"use client";

import { useEffect, useRef } from "react";

/**
 * Live Web Audio API waveform canvas driven by an active MediaStream (real mic)
 * or subtle active pulse when recording from a remote Watch/audio file.
 */
export function AudioWaveform({
  stream,
  active,
}: {
  stream: MediaStream | null;
  active: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let audioCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let dataArray: Uint8Array<ArrayBuffer> | null = null;

    if (active && stream) {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        audioCtx = new AudioCtx();
        const src = audioCtx.createMediaStreamSource(stream);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        dataArray = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      } catch {
        analyser = null;
      }
    }

    let phase = 0;
    const render = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const bars = 28;
      const gap = 4;
      const barW = (w - gap * (bars - 1)) / bars;

      if (analyser && dataArray) {
        analyser.getByteFrequencyData(dataArray);
      }

      for (let i = 0; i < bars; i++) {
        let ratio = 0.12;
        if (active) {
          if (analyser && dataArray) {
            ratio = Math.max(0.14, dataArray[i % dataArray.length] / 255);
          } else {
            ratio = 0.22 + 0.35 * Math.abs(Math.sin(phase + i * 0.45));
          }
        }
        const barH = Math.max(4, ratio * (h - 6));
        const x = i * (barW + gap);
        const y = (h - barH) / 2;
        ctx.fillStyle = active ? "#0c6b68" : "#cbd5e1";
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, 3);
        ctx.fill();
      }

      phase += 0.08;
      if (active) rafId = requestAnimationFrame(render);
    };

    render();

    return () => {
      cancelAnimationFrame(rafId);
      audioCtx?.close().catch(() => {});
    };
  }, [stream, active]);

  return (
    <canvas
      ref={canvasRef}
      width={280}
      height={40}
      className="h-10 w-full max-w-[280px]"
      aria-label={active ? "Live audio waveform" : "Idle audio meter"}
    />
  );
}
