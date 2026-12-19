import { useRef, type FormEvent } from "react";
import { api } from "../api";
import { useWorkspaceStore } from "../store/useWorkspaceStore";
import { encodePcmToWav } from "../utils/audio";
import { MIC_ERRORS } from "../utils/copy";

export function CommandBar() {
  const askInput = useWorkspaceStore((s) => s.askInput);
  const askLoading = useWorkspaceStore((s) => s.askLoading);
  const runId = useWorkspaceStore((s) => s.runId);
  const result = useWorkspaceStore((s) => s.result);
  const isRecording = useWorkspaceStore((s) => s.isRecording);
  const isSpeaking = useWorkspaceStore((s) => s.isSpeaking);
  const isMuted = useWorkspaceStore((s) => s.isMuted);

  const setAskInput = useWorkspaceStore((s) => s.setAskInput);
  const submitAsk = useWorkspaceStore((s) => s.submitAsk);
  const setRecording = useWorkspaceStore((s) => s.setRecording);
  const setSpeaking = useWorkspaceStore((s) => s.setSpeaking);
  const toggleMute = useWorkspaceStore((s) => s.toggleMute);
  const setStatusMessage = useWorkspaceStore((s) => s.setStatusMessage);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const recordTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitAsk();
  };

  const stopRecording = () => {
    if (recordTimerRef.current) {
      clearTimeout(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    setRecording(false);
  };

  const handleSpeakClick = async () => {
    if (isRecording) {
      stopRecording();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatusMessage(MIC_ERRORS.unsupported);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        void (async () => {
          try {
            const rawBlob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
            let wavBlob: Blob = rawBlob;
            if (typeof AudioContext !== "undefined" && typeof rawBlob.arrayBuffer === "function") {
              try {
                const arrayBuf = await rawBlob.arrayBuffer();
                const ctx = new AudioContext({ sampleRate: 16000 });
                const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
                wavBlob = encodePcmToWav(decoded.getChannelData(0), decoded.sampleRate);
                await ctx.close();
              } catch {
                wavBlob = rawBlob;
              }
            }
            const transcript = await api.transcribeVoice(wavBlob);
            if (transcript.text.trim()) {
              setAskInput(transcript.text.trim());
              inputRef.current?.focus();
              setStatusMessage("Voice question ready. Review and press Ask.");
            }
          } catch {
            setStatusMessage(MIC_ERRORS.failed);
          }
        })();
      };

      recorder.start();
      setRecording(true);
      setStatusMessage("Listening…");
      recordTimerRef.current = setTimeout(() => {
        stopRecording();
      }, 15000);
    } catch {
      setRecording(false);
      setStatusMessage(MIC_ERRORS.denied);
    }
  };

  const stopPlayback = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  };

  const handleReadAloud = async () => {
    if (isSpeaking) {
      stopPlayback();
      return;
    }
    if (isMuted) {
      setStatusMessage("Audio is muted. Unmute to read aloud.");
      return;
    }
    if (!runId || !result) {
      setStatusMessage("Run a comparison first to read the summary aloud.");
      return;
    }
    setSpeaking(true);
    try {
      const wav = await api.speakRun(runId);
      const url = URL.createObjectURL(wav);
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setSpeaking(false);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setSpeaking(false);
      };
      await audio.play();
      setStatusMessage("Reading summary aloud.");
    } catch {
      // Fallback to browser speechSynthesis
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        const utterance = new SpeechSynthesisUtterance(result.spoken_summary);
        utterance.onend = () => setSpeaking(false);
        utterance.onerror = () => setSpeaking(false);
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utterance);
        setStatusMessage("Reading summary aloud.");
      } else {
        setSpeaking(false);
        setStatusMessage("Audio playback is not available in this browser.");
      }
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="shrink-0 px-3 py-2 bg-dark-surface border-t border-dark-border flex items-center gap-2"
    >
      <div className="flex-1 min-w-0 relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          value={askInput}
          maxLength={200}
          onChange={(e) => setAskInput(e.target.value)}
          placeholder="Ask about these studies…"
          aria-label="Ask about these studies"
          className="w-full h-8 px-3 rounded-sm bg-dark-bg border border-dark-border text-dark-text placeholder:text-dark-muted text-xs focus:border-google-blue"
        />
      </div>

      <button
        type="submit"
        disabled={askLoading || askInput.trim().length === 0}
        className="h-8 px-3 rounded-sm bg-primary hover:bg-primary-hover disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-medium transition-colors whitespace-nowrap"
      >
        {askLoading ? "Asking…" : "Ask"}
      </button>

      <button
        type="button"
        onClick={() => void handleSpeakClick()}
        aria-pressed={isRecording}
        className={`h-8 px-2.5 rounded-sm border text-xs font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 ${
          isRecording
            ? "bg-status-danger/20 border-status-danger text-[#FF8A80]"
            : "bg-dark-surface-2 border-dark-border text-dark-text hover:bg-dark-border/40"
        }`}
      >
        <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="currentColor" aria-hidden="true">
          <path d="M10 2a2.5 2.5 0 00-2.5 2.5v5a2.5 2.5 0 005 0v-5A2.5 2.5 0 0010 2z" />
          <path d="M4.5 9.5a.75.75 0 011.5 0 4 4 0 008 0 .75.75 0 011.5 0 5.5 5.5 0 01-4.75 5.45V17h2a.75.75 0 010 1.5h-5.5a.75.75 0 010-1.5h2v-2.05A5.5 5.5 0 014.5 9.5z" />
        </svg>
        <span>{isRecording ? "Listening…" : "Speak"}</span>
      </button>

      <button
        type="button"
        onClick={() => void handleReadAloud()}
        disabled={!result || isMuted}
        aria-pressed={isSpeaking}
        className="h-8 px-2.5 rounded-sm bg-dark-surface-2 border border-dark-border text-dark-text hover:bg-dark-border/40 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-medium transition-colors whitespace-nowrap"
      >
        {isSpeaking ? "Stop audio" : "Read aloud"}
      </button>

      <button
        type="button"
        onClick={toggleMute}
        aria-label={isMuted ? "Unmute audio" : "Mute audio"}
        aria-pressed={isMuted}
        className={`h-8 w-8 rounded-sm border flex items-center justify-center transition-colors shrink-0 ${
          isMuted
            ? "bg-dark-surface-2 border-status-warning text-status-warning"
            : "bg-dark-surface-2 border-dark-border text-dark-muted hover:text-dark-text"
        }`}
      >
        {isMuted ? (
          <svg viewBox="0 0 20 20" className="w-4 h-4" fill="currentColor" aria-hidden="true">
            <path d="M9.383 3.076A1 1 0 0110 4v12a1 1 0 01-1.707.707L4.586 13H2a1 1 0 01-1-1V8a1 1 0 011-1h2.586l3.707-3.707a1 1 0 011.09-.217zM12.293 7.293a1 1 0 011.414 0L15 8.586l1.293-1.293a1 1 0 111.414 1.414L16.414 10l1.293 1.293a1 1 0 01-1.414 1.414L15 11.414l-1.293 1.293a1 1 0 01-1.414-1.414L13.586 10l-1.293-1.293a1 1 0 010-1.414z" />
          </svg>
        ) : (
          <svg viewBox="0 0 20 20" className="w-4 h-4" fill="currentColor" aria-hidden="true">
            <path d="M9.383 3.076A1 1 0 0110 4v12a1 1 0 01-1.707.707L4.586 13H2a1 1 0 01-1-1V8a1 1 0 011-1h2.586l3.707-3.707a1 1 0 011.09-.217zM14.657 2.929a1 1 0 011.414 0A9.972 9.972 0 0119 10a9.972 9.972 0 01-2.929 7.071 1 1 0 01-1.414-1.414A7.971 7.971 0 0017 10c0-2.21-.894-4.208-2.343-5.657a1 1 0 010-1.414z" />
          </svg>
        )}
      </button>
    </form>
  );
}
