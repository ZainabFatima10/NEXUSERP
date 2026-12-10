// src/pages/portal/CustomerPortal.tsx
//
// VEMA as a real voice agent: tapping the mic starts a guided, spoken
// call — VEMA greets the customer, listens, reads the transcript back for
// confirmation, files the ticket, speaks the result, and asks whether to
// log anything else. Typing remains as a silent fallback (same review
// panel, no speech). See VEMA_PIPELINE.md for the underlying pipeline.
import Lottie, { hasLottie } from "@/components/Lottie";
import ThemeToggle from "@/components/ThemeToggle";
import { useEffect, useRef, useState } from "react";
import {
  Mic, Send, Loader2, LogOut, Volume2, Ticket as TicketIcon,
  Check, RotateCcw, X, Trash2, PhoneOff, Bot,
} from "lucide-react";
import { LogoMark } from "@/components/Logo";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import {
  submitChatComplaint, submitVoiceComplaint, transcribeVoiceComplaint,
  deleteComplaint, getMyComplaints, Complaint, ragQuery, previewComplaint,
} from "@/services/api";
import { ticketTitle } from "@/lib/ticketTitle";

interface ConversationTurn {
  id: string;
  role: "customer" | "vema";
  text: string;
  ticketCode?: string;
  severity?: string;
  ticketCategory?: string;
  ticketTitle?: string;
  status?: string;
  audioBase64?: string | null;
}

// A complaint the customer has drafted (spoken or typed) but not yet
// submitted — they review / edit / re-record it first.
interface Draft {
  text: string;
  source: "voice" | "chat";
}

const severityStyle: Record<string, string> = {
  critical: "bg-destructive/10 text-destructive",
  medium: "bg-warning/10 text-warning",
  small: "bg-muted text-muted-foreground",
};

const severityBorder: Record<string, string> = {
  critical: "border-l-destructive",
  medium: "border-l-warning",
  small: "border-l-border",
};

const statusLabel: Record<string, string> = {
  auto_resolved: "Resolved automatically",
  resolved: "Resolved",
  escalated: "With a Customer Representative",
  open: "Open",
};

// Statuses the customer can still withdraw a complaint from (matches the backend).
const isDeletable = (status: string) => status === "open" || status === "auto_resolved";

// ─── Voice-agent helpers (module scope — no component state needed) ─────────

// Short affirmations/negations VEMA listens for during a spoken confirm.
// Word-boundary matched (padded with spaces) so "no" doesn't match "know".
const AFFIRM_WORDS = ["yes", "yeah", "yep", "yup", "sure", "correct", "submit", "confirm", "ok", "okay", "right"];
const AFFIRM_PHRASES = ["go ahead", "send it", "that's right", "sounds good", "file it"];
const NEGATE_WORDS = ["no", "nope", "wrong", "cancel", "stop", "incorrect", "nah"];
const NEGATE_PHRASES = ["try again", "not right", "redo it", "start over", "that's wrong"];

// Joins the original complaint with a follow-up answer into one cleanly
// punctuated sentence instead of two raw utterances glued together (which
// read like "...not working.. I live in F-11." — a literal double period
// and an obvious dialogue seam). This is what gets spoken back in the
// confirm step and submitted; the ticket's stored description is further
// cleaned up server-side by classify_complaint()'s summary (see
// vema_orchestrator.create_ticket).
function joinWithFollowup(original: string, followupAnswer: string): string {
  const trimmedOriginal = original.trim().replace(/[.!?]+$/, "");
  const trimmedAnswer = followupAnswer.trim().replace(/[.!?]+$/, "");
  return `${trimmedOriginal}. ${trimmedAnswer}.`;
}

// Most speech engines treat a short all-caps token like "VEMA" as an
// acronym and spell it out letter by letter. Feeding speech a normal-cased
// version makes it read as a word instead — the visible chat text keeps
// "VEMA" everywhere; only what's actually sent to the speech engine changes.
function toSpeechFriendly(text: string): string {
  return text.replace(/\bVEMA\b/g, "Vema");
}

// Only ever checked AFTER routeMessage has already classified an utterance
// as smalltalk/Q&A (never a complaint) — so unlike detectIntent's bare "no",
// it's safe to include short decline words here without any risk of a real
// complaint ("no electricity", "nothing works") being mistaken for the
// customer trying to end the call.
const DONE_TALKING_WORDS = ["nothing", "nope", "bye", "goodbye"];
const DONE_TALKING_PHRASES = [
  "that's all", "that's it", "no thanks", "no thank you", "nothing else",
  "never mind", "nevermind", "bye bye", "i'm done", "im done", "that is all",
];

function isDoneTalking(raw: string): boolean {
  const padded = ` ${raw.toLowerCase().replace(/[^a-z0-9\s']/g, " ")} `;
  return DONE_TALKING_WORDS.some((w) => padded.includes(` ${w} `)) || DONE_TALKING_PHRASES.some((p) => padded.includes(p));
}

function detectIntent(raw: string): "yes" | "no" | "unclear" {
  const padded = ` ${raw.toLowerCase().replace(/[^a-z0-9\s']/g, " ")} `;
  const hasWord = (list: string[]) => list.some((w) => padded.includes(` ${w} `));
  const hasPhrase = (list: string[]) => list.some((p) => padded.includes(p));
  const yes = hasWord(AFFIRM_WORDS) || hasPhrase(AFFIRM_PHRASES);
  const no = hasWord(NEGATE_WORDS) || hasPhrase(NEGATE_PHRASES);
  if (yes && !no) return "yes";
  if (no && !yes) return "no";
  return "unclear";
}

// A short tone marking "you can talk now" — cheap Web Audio beep, no assets.
function playBeep() {
  try {
    const Ctx = window.AudioContext
      || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.2);
    osc.onended = () => ctx.close();
  } catch {
    // best-effort only — a missing beep never blocks the call
  }
}

// Picked randomly each time so VEMA doesn't repeat the exact same line on
// every call/turn — purely cosmetic variety, no LLM round-trip needed for
// these structural moments (keeps call latency low and never fails).
// Browser speech recognition (Chrome/Edge/Safari) — the fallback when the
// server's speech-to-text is unavailable, so a voice call keeps working.
type BrowserRecognition = {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
};
function getBrowserRecognition(): (new () => BrowserRecognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserRecognition; webkitSpeechRecognition?: new () => BrowserRecognition;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

// A specific, actionable message for whatever stopped the voice call —
// a real permission problem is only one of the possible causes.
function voiceErrorTitle(err: unknown): string {
  const name = (err as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Microphone access is blocked for this site. Allow it in your browser's site settings, then try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone was found on this device.";
  if (name === "NotReadableError") return "Your microphone is in use by another app. Close it and try again.";
  const status = (err as { status?: number } | null)?.status;
  if (status === 401) return "Your session has expired. Please sign in again.";
  return (err as Error | null)?.message || "Voice is unavailable right now. Please type your complaint instead.";
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

const GREETINGS = [
  "Hi, I'm VEMA, your electricity complaint assistant. Tell me what's wrong after the tone.",
  "Hello! I'm VEMA. Go ahead and tell me what's going on, after the tone.",
  "Hi there, this is VEMA. What can I help you report today? Go ahead after the tone.",
];
const RETRY_GREETINGS = [
  "Sure, go ahead — tell me again after the tone.",
  "No problem, try again after the tone.",
  "Okay, go ahead and tell me once more after the tone.",
];
const DIDNT_CATCH = [
  "I didn't catch anything. Please try again.",
  "Hmm, I didn't hear anything that time — go ahead and try again.",
  "Sorry, I missed that. Could you try again?",
];
const CONFIRM_TEMPLATES = (text: string) => [
  `You said: "${text}". Say submit to file this complaint, or try again to redo it.`,
  `Just to confirm — "${text}". Shall I go ahead and file this, or would you like to try again?`,
  `Here's what I've got: "${text}". Say submit if that's right, or try again if I misheard something.`,
];
const TRY_AGAIN_ACK = [
  "No problem — let's try again.",
  "Sure, let's give it another go.",
  "Okay, let's redo that.",
];
const SUBMIT_FAILED = [
  "Sorry, something went wrong filing that complaint. Let's try again.",
  "Hmm, that didn't go through — let's try that again.",
];
// Asked once, after the complaint is complete and before it's filed.
const ANYTHING_ELSE_BEFORE_FILING = "Before I file this, is there anything else I can help you with?";
const ANYTHING_ELSE_CHAT_HINT =
  " Type anything you'd like to add below, or press Submit complaint to file it.";
const ADDED_TO_COMPLAINT = "Thanks, I've added that to your complaint.";
const GO_AHEAD = "Sure, go ahead.";
// After a ticket is filed: offer to log a separate problem.
const ANOTHER_COMPLAINT = [
  "Would you like to report a different problem? Say yes or no.",
  "Is there another problem you'd like to report? Just say yes or no.",
];
const GOODBYE = [
  "Thanks for calling NEXUS. Have a good day.",
  "Thanks for reaching out to NEXUS — take care!",
  "Alright, thanks for calling. Have a great day.",
];
// Non-electrical messages are declined and redirected. After OFF_TOPIC_LIMIT
// of them in one session VEMA ends the session for SESSION_LOCK_MS.
const OUT_OF_SCOPE = [
  "I'm sorry, I can only help with electricity-related matters such as power outages, billing, meters and connections. For anything else, please contact the relevant service. Is there an electricity issue I can help you with?",
  "Sorry, that's outside what I can help with. I handle complaints and questions about your electricity service only, like outages, bills or meters. Is there anything like that I can help with?",
];
const OFF_TOPIC_WARNING =
  " Please note: if the next message isn't about your electricity service, I'll have to end this session.";
const SESSION_ENDED =
  "I'm ending this session because the last few messages weren't about your electricity service. You can start a new conversation in a few minutes. For other matters, please contact the relevant service.";
const OFF_TOPIC_LIMIT = 3;
const SESSION_LOCK_MS = 5 * 60 * 1000;
const SESSION_LOCK_KEY = "vema_session_locked_until";

// ─── VEMA voice orb — a state-driven avatar shown during a call, replacing
// the plain status dot with something that actually reads as "alive":
// pulsing rings while speaking/listening, a spinner while thinking, calm
// otherwise. Reuses the app's existing pulse-node/fade-in keyframes rather
// than inventing new animation primitives.
type OrbState = "idle" | "speaking" | "listening" | "thinking";

function VemaOrb({ state }: { state: OrbState }) {
  const ringColor =
    state === "speaking" ? "bg-primary" : state === "listening" ? "bg-destructive" : "";
  const coreClass =
    state === "speaking"
      ? "bg-primary text-primary-foreground"
      : state === "listening"
      ? "bg-destructive text-destructive-foreground"
      : "bg-muted text-muted-foreground";

  if (state === "listening" && hasLottie("voice-wave")) {
    return <Lottie name="voice-wave" className="w-14 h-14 flex-shrink-0" />;
  }

  return (
    <div className="relative w-14 h-14 flex items-center justify-center flex-shrink-0">
      {ringColor && (
        <>
          <span className={`absolute inset-0 rounded-full ${ringColor} opacity-40 animate-pulse-node`} />
          <span
            className={`absolute inset-0 rounded-full ${ringColor} opacity-25 animate-pulse-node`}
            style={{ animationDelay: "0.6s" }}
          />
        </>
      )}
      <div className={`relative w-10 h-10 rounded-full flex items-center justify-center transition-colors duration-300 ${coreClass}`}>
        {state === "thinking" ? <Loader2 size={18} className="animate-spin" /> : <Bot size={18} />}
      </div>
    </div>
  );
}

const CustomerPortal = () => {
  const { user, logout } = useAuth();
  const { toast } = useToast();

  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [message, setMessage] = useState("");
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [callActive, setCallActive] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [submittingDraft, setSubmittingDraft] = useState(false);
  const [routing, setRouting] = useState(false); // classifying a message before deciding Q&A vs. complaint
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [tickets, setTickets] = useState<Complaint[]>([]);
  const [micSupported, setMicSupported] = useState(true);
  const [lockedUntil, setLockedUntil] = useState<number | null>(() => {
    const v = Number(localStorage.getItem(SESSION_LOCK_KEY) || 0);
    return v > Date.now() ? v : null;
  });
  const offTopicStrikesRef = useRef(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const autoStopTimerRef = useRef<number | null>(null);
  const vadFrameRef = useRef<number | null>(null);
  const callTokenRef = useRef(0); // bumped to invalidate any in-flight call loop
  const browserRecRef = useRef<BrowserRecognition | null>(null);
  const useBrowserSttRef = useRef(false); // switched on if server speech-to-text fails mid-call
  const scrollRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setMicSupported(typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia);
  }, []);

  const loadTickets = () => {
    getMyComplaints()
      .then((res) => setTickets(res.tickets))
      .catch(() => {});
  };

  useEffect(() => { loadTickets(); }, []);
  // Lift the off-topic session lock once it expires.
  useEffect(() => {
    if (!lockedUntil) return;
    const t = window.setTimeout(() => {
      localStorage.removeItem(SESSION_LOCK_KEY);
      setLockedUntil(null);
      offTopicStrikesRef.current = 0;
      setTurns([]);
    }, Math.max(0, lockedUntil - Date.now()));
    return () => window.clearTimeout(t);
  }, [lockedUntil]);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [turns, draft]);
  useEffect(() => {
    if (draft) draftRef.current?.focus();
  }, [draft]);
  // Never leave the mic or a spoken sentence running if the customer navigates away.
  useEffect(() => () => cancelActiveCallLoop(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const pushTurn = (turn: ConversationTurn) => setTurns((prev) => [...prev, turn]);

  // ─── Speech I/O ─────────────────────────────────────────────────────────────
  const speak = (text: string): Promise<void> =>
    new Promise((resolve) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window) || !text) {
        resolve();
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(toSpeechFriendly(text));
      utter.rate = 1;
      utter.pitch = 1;
      utter.lang = "en-US";
      const finish = () => { setSpeaking(false); resolve(); };
      utter.onstart = () => setSpeaking(true);
      utter.onend = finish;
      utter.onerror = finish;
      window.speechSynthesis.speak(utter);
    });

  // Records one clip, stopping automatically once the customer pauses after
  // speaking — no manual "Done" tap needed. Voice-activity detection via the
  // Web Audio API: watches the mic's RMS volume in real time, and once real
  // speech has been heard, a sustained quiet stretch (SILENCE_MS) ends the
  // clip. maxMs stays as a hard safety cap in case VAD never triggers (e.g.
  // constant background noise never dips below the threshold).
  const SILENCE_RMS_THRESHOLD = 0.02;
  const SILENCE_MS = 1400;
  const MIN_SPEECH_MS = 300;

  const recordOnce = (maxMs: number): Promise<Blob> =>
    new Promise((resolve, reject) => {
      navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
        const recorder = new MediaRecorder(stream);
        const chunks: Blob[] = [];
        recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };

        const AudioCtx = window.AudioContext
          || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        const audioCtx = AudioCtx ? new AudioCtx() : null;
        let speechStart: number | null = null;
        let silenceStart: number | null = null;

        if (audioCtx) {
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 2048;
          source.connect(analyser);
          const data = new Uint8Array(analyser.fftSize);

          const checkVolume = () => {
            analyser.getByteTimeDomainData(data);
            let sumSquares = 0;
            for (let i = 0; i < data.length; i++) {
              const v = (data[i] - 128) / 128;
              sumSquares += v * v;
            }
            const rms = Math.sqrt(sumSquares / data.length);
            const now = performance.now();

            if (rms > SILENCE_RMS_THRESHOLD) {
              if (speechStart === null) speechStart = now;
              silenceStart = null;
            } else if (speechStart !== null && now - speechStart > MIN_SPEECH_MS) {
              if (silenceStart === null) silenceStart = now;
              else if (now - silenceStart > SILENCE_MS) {
                if (recorder.state === "recording") recorder.stop();
                return;
              }
            }
            vadFrameRef.current = requestAnimationFrame(checkVolume);
          };
          vadFrameRef.current = requestAnimationFrame(checkVolume);
        }

        recorder.onstop = () => {
          if (vadFrameRef.current !== null) { cancelAnimationFrame(vadFrameRef.current); vadFrameRef.current = null; }
          if (audioCtx) audioCtx.close().catch(() => {});
          stream.getTracks().forEach((t) => t.stop());
          setRecording(false);
          if (autoStopTimerRef.current) { window.clearTimeout(autoStopTimerRef.current); autoStopTimerRef.current = null; }
          resolve(new Blob(chunks, { type: "audio/webm" }));
        };
        mediaRecorderRef.current = recorder;
        recorder.start();
        setRecording(true);
        autoStopTimerRef.current = window.setTimeout(() => {
          if (recorder.state === "recording") recorder.stop();
        }, maxMs);
      }).catch((err) => {
        setRecording(false);
        reject(err);
      });
    });

  // Listens through the browser's own speech recognition (no upload).
  const listenWithBrowser = (maxMs: number): Promise<string> =>
    new Promise((resolve, reject) => {
      const Ctor = getBrowserRecognition();
      if (!Ctor) { reject(new Error("Voice is unavailable right now. Please type your complaint instead.")); return; }
      const rec = new Ctor();
      rec.lang = "en-US";
      rec.interimResults = false;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      let text = "";
      let settled = false;
      const timer = window.setTimeout(() => { try { rec.stop(); } catch { /* already stopped */ } }, maxMs);
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        browserRecRef.current = null;
        setRecording(false);
        fn();
      };
      rec.onresult = (e) => {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) text += e.results[i][0].transcript + " ";
        }
      };
      rec.onerror = (e) => {
        if (e.error === "no-speech" || e.error === "aborted") return; // onend resolves with what was heard
        const name = e.error === "not-allowed" || e.error === "service-not-allowed" ? "NotAllowedError" : "BrowserSpeechError";
        finish(() => reject(Object.assign(new Error("Voice recognition failed. Please try again or type your complaint."), { name })));
      };
      rec.onend = () => finish(() => resolve(text.trim()));
      browserRecRef.current = rec;
      setRecording(true);
      try {
        rec.start();
      } catch (err) {
        finish(() => reject(err));
      }
    });

  // One spoken turn -> text. Server speech-to-text first. If that service is
  // down, the rest of the call switches to the browser's recognizer and ""
  // is returned so the caller asks the customer to repeat. Only real
  // microphone problems (and an expired session) are thrown.
  const captureSpeech = async (maxMs: number, isCurrent: () => boolean): Promise<string> => {
    if (useBrowserSttRef.current) return listenWithBrowser(maxMs);
    const blob = await recordOnce(maxMs);
    if (!isCurrent()) return "";
    setTranscribing(true);
    try {
      const res = await transcribeVoiceComplaint(blob);
      return res.transcript.trim();
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 400) return ""; // the clip had no intelligible speech
      if (status === 401 || status === 403) throw err;
      if (getBrowserRecognition()) {
        useBrowserSttRef.current = true;
        return "";
      }
      throw err;
    } finally {
      setTranscribing(false);
    }
  };

  // Stops whatever the call loop is mid-way through, without narrating it.
  function cancelActiveCallLoop() {
    callTokenRef.current += 1;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    if (mediaRecorderRef.current?.state === "recording") {
      try { mediaRecorderRef.current.stop(); } catch { /* already stopped */ }
    }
    if (browserRecRef.current) {
      try { browserRecRef.current.abort(); } catch { /* already stopped */ }
      browserRecRef.current = null;
    }
    if (autoStopTimerRef.current) { window.clearTimeout(autoStopTimerRef.current); autoStopTimerRef.current = null; }
    setSpeaking(false);
    setRecording(false);
    setTranscribing(false);
    setCallActive(false);
  }

  // ─── RAG intent routing — Q&A/smalltalk answered directly, no ticket filed ──
  // Returns the RAG reply if this turn was answered directly (no complaint
  // should be filed), or null if it should proceed into the complaint flow
  // (either genuinely a complaint, or routing failed — fails open so a
  // customer's message is never silently dropped).
  const routeMessage = async (text: string): Promise<{ reply: string; offTopic: boolean; smalltalk: boolean } | null> => {
    setRouting(true);
    try {
      const res = await ragQuery(text);
      if (res.intent === "complaint_intake") return null;
      return { reply: res.reply, offTopic: !!res.off_topic, smalltalk: res.intent === "smalltalk" };
    } catch {
      return null;
    } finally {
      setRouting(false);
    }
  };

  // ─── Off-topic limit ────────────────────────────────────────────────────────
  // Returns what VEMA says: a polite decline + redirect, a warning on the
  // last allowed one, or the session-ended message (ended=true), which locks
  // the chat and voice call for SESSION_LOCK_MS.
  const registerOffTopic = (): { message: string; ended: boolean } => {
    offTopicStrikesRef.current += 1;
    const strikes = offTopicStrikesRef.current;
    if (strikes >= OFF_TOPIC_LIMIT) {
      const until = Date.now() + SESSION_LOCK_MS;
      localStorage.setItem(SESSION_LOCK_KEY, String(until));
      setLockedUntil(until);
      setDraft(null);
      return { message: SESSION_ENDED, ended: true };
    }
    const decline = pick(OUT_OF_SCOPE);
    return { message: strikes === OFF_TOPIC_LIMIT - 1 ? decline + OFF_TOPIC_WARNING : decline, ended: false };
  };

  // ─── "Is there anything else I can help you with?" (asked before filing) ────
  // Decides what the customer's answer means: nothing more (file it), more
  // detail for this complaint (append it), a question VEMA can answer from
  // its knowledge base (answer, then file), "yes" with nothing else yet
  // (ask them to go ahead), or something non-electrical (decline).
  type AnythingElse =
    | { kind: "file" } | { kind: "go_ahead" } | { kind: "append"; text: string }
    | { kind: "answer"; reply: string } | { kind: "off_topic" };
  const interpretAnythingElse = async (reply: string): Promise<AnythingElse> => {
    const text = reply.trim();
    if (!text || isDoneTalking(text) || detectIntent(text) === "no") return { kind: "file" };
    if (detectIntent(text) === "yes" && text.split(/\s+/).length <= 3) return { kind: "go_ahead" };
    const routed = await routeMessage(text);
    if (routed) {
      if (routed.offTopic) return { kind: "off_topic" };
      if (routed.smalltalk) return { kind: "file" };
      return { kind: "answer", reply: routed.reply };
    }
    try {
      setRouting(true);
      const preview = await previewComplaint(text);
      if (!preview.in_scope) return { kind: "off_topic" };
    } catch {
      /* fail open: keep the customer's words with the complaint */
    } finally {
      setRouting(false);
    }
    return { kind: "append", text };
  };

  // ─── Ticket submission (shared by the voice call and the typed/manual path) ─
  const doSubmit = async (text: string, source: "voice" | "chat") => {
    if (source === "voice") {
      const res = await submitVoiceComplaint(text);
      return {
        replyText: res.reply_text, ticketCode: res.ticket_code, status: res.status,
        classification: res.classification as { severity?: string; category?: string; title?: string },
        audioBase64: res.reply_audio_base64,
      };
    }
    const res = await submitChatComplaint(text);
    return {
      replyText: res.reply_text, ticketCode: res.ticket_code, status: res.status,
      classification: res.classification as { severity?: string; category?: string; title?: string },
      audioBase64: null as string | null,
    };
  };

  // ─── Guided voice call ──────────────────────────────────────────────────────
  const runCall = async (skipGreeting = false) => {
    const myToken = ++callTokenRef.current;
    const isCurrent = () => callTokenRef.current === myToken;
    setCallActive(true);

    const opener = skipGreeting ? pick(RETRY_GREETINGS) : pick(GREETINGS);
    pushTurn({ id: crypto.randomUUID(), role: "vema", text: opener });
    await speak(opener);
    if (!isCurrent()) return;

    while (isCurrent()) {
      // --- capture the complaint ---
      playBeep();
      let transcript = "";
      try {
        transcript = await captureSpeech(20000, isCurrent);
      } catch (err) {
        if (isCurrent()) toast({ title: voiceErrorTitle(err), variant: "destructive" });
        setTranscribing(false);
        if (isCurrent()) setCallActive(false);
        return;
      } finally {
        setTranscribing(false);
      }
      if (!isCurrent()) return;

      if (!transcript) {
        const msg = pick(DIDNT_CATCH);
        pushTurn({ id: crypto.randomUUID(), role: "vema", text: msg });
        await speak(msg);
        if (!isCurrent()) return;
        continue;
      }

      pushTurn({ id: crypto.randomUUID(), role: "customer", text: transcript });

      const routed = await routeMessage(transcript);
      if (!isCurrent()) return;
      if (routed?.offTopic) {
        const { message: msg, ended } = registerOffTopic();
        pushTurn({ id: crypto.randomUUID(), role: "vema", text: msg });
        await speak(msg);
        if (ended) break;
        if (!isCurrent()) return;
        continue;
      }
      const directReply = routed?.reply ?? null;
      if (directReply !== null) {
        // Not a complaint. If it also reads like a decline/goodbye ("nothing,
        // thanks", "bye"), end the call instead of repeating the generic
        // smalltalk prompt and leaving the customer stuck in a loop.
        if (isDoneTalking(transcript)) {
          const bye = pick(GOODBYE);
          pushTurn({ id: crypto.randomUUID(), role: "vema", text: bye });
          await speak(bye);
          break;
        }
        // A genuine question or smalltalk — answer directly and keep
        // listening, no draft/confirm/ticket for this turn.
        pushTurn({ id: crypto.randomUUID(), role: "vema", text: directReply });
        await speak(directReply);
        if (!isCurrent()) return;
        continue;
      }

      // --- optional one clarifying follow-up before drafting (never blocks:
      // any preview failure just skips straight to the draft+confirm step
      // with the transcript as-is) ---
      let enrichedTranscript = transcript;
      try {
        setRouting(true);
        const preview = await previewComplaint(transcript);
        setRouting(false);
        if (!isCurrent()) return;

        if (!preview.in_scope) {
          // Not an electricity-service complaint at all — decline politely
          // and keep listening, no draft/confirm/ticket for this turn.
          const { message: decline, ended } = registerOffTopic();
          pushTurn({ id: crypto.randomUUID(), role: "vema", text: decline });
          await speak(decline);
          if (ended) break;
          if (!isCurrent()) return;
          continue;
        }

        if (preview.followup_question) {
          pushTurn({ id: crypto.randomUUID(), role: "vema", text: preview.followup_question });
          await speak(preview.followup_question);
          if (!isCurrent()) return;

          playBeep();
          let followupAnswer = "";
          try {
            followupAnswer = await captureSpeech(8000, isCurrent);
          } catch {
            followupAnswer = "";
          } finally {
            setTranscribing(false);
          }
          if (!isCurrent()) return;

          if (followupAnswer) {
            pushTurn({ id: crypto.randomUUID(), role: "customer", text: followupAnswer });
            enrichedTranscript = joinWithFollowup(transcript, followupAnswer);
          }
        }
      } catch {
        setRouting(false);
      }
      if (!isCurrent()) return;

      // --- one last "anything else?" before filing ---
      let sessionEnded = false;
      for (let round = 0; round < 2; round++) {
        const ask = round === 0 ? ANYTHING_ELSE_BEFORE_FILING : GO_AHEAD;
        pushTurn({ id: crypto.randomUUID(), role: "vema", text: ask });
        await speak(ask);
        if (!isCurrent()) return;
        playBeep();
        let extra = "";
        try {
          extra = await captureSpeech(10000, isCurrent);
        } catch {
          extra = "";
        } finally {
          setTranscribing(false);
        }
        if (!isCurrent()) return;
        if (extra) pushTurn({ id: crypto.randomUUID(), role: "customer", text: extra });
        const outcome = await interpretAnythingElse(extra);
        if (!isCurrent()) return;
        if (outcome.kind === "go_ahead" && round === 0) continue;
        if (outcome.kind === "append") {
          enrichedTranscript = joinWithFollowup(enrichedTranscript, outcome.text);
          pushTurn({ id: crypto.randomUUID(), role: "vema", text: ADDED_TO_COMPLAINT });
          await speak(ADDED_TO_COMPLAINT);
        } else if (outcome.kind === "answer") {
          pushTurn({ id: crypto.randomUUID(), role: "vema", text: outcome.reply });
          await speak(outcome.reply);
        } else if (outcome.kind === "off_topic") {
          const { message: msg, ended } = registerOffTopic();
          pushTurn({ id: crypto.randomUUID(), role: "vema", text: msg });
          await speak(msg);
          sessionEnded = ended;
        }
        break;
      }
      if (sessionEnded) break;
      if (!isCurrent()) return;

      setDraft({ text: enrichedTranscript, source: "voice" });

      // --- confirm loop: read it back, listen for yes / try again ---
      let decision: "yes" | "no" | "unclear" = "unclear";
      for (let attempt = 0; attempt < 2 && decision === "unclear"; attempt++) {
        const confirmMsg = pick(CONFIRM_TEMPLATES(enrichedTranscript));
        pushTurn({ id: crypto.randomUUID(), role: "vema", text: confirmMsg });
        await speak(confirmMsg);
        if (!isCurrent()) return;

        playBeep();
        let reply = "";
        try {
          reply = await captureSpeech(6000, isCurrent);
        } catch {
          reply = "";
        } finally {
          setTranscribing(false);
        }
        if (!isCurrent()) return;

        pushTurn({ id: crypto.randomUUID(), role: "customer", text: reply || "(no response)" });
        decision = detectIntent(reply);
      }

      if (decision === "yes") {
        setSubmittingDraft(true);
        try {
          const result = await doSubmit(enrichedTranscript, "voice");
          pushTurn({
            id: crypto.randomUUID(), role: "vema", text: result.replyText,
            ticketCode: result.ticketCode, severity: result.classification?.severity,
            ticketCategory: result.classification?.category, ticketTitle: result.classification?.title,
            status: result.status, audioBase64: result.audioBase64,
          });
          setDraft(null);
          loadTickets();
          setSubmittingDraft(false);
          if (!isCurrent()) return;
          await speak(result.replyText);
        } catch {
          setSubmittingDraft(false);
          const msg = pick(SUBMIT_FAILED);
          pushTurn({ id: crypto.randomUUID(), role: "vema", text: msg });
          await speak(msg);
          if (!isCurrent()) return;
          continue;
        }
      } else {
        // Declined to submit (or the confirm reply was unclear twice) —
        // VEMA just said "let's try again", so actually give them that:
        // loop straight back to listening for a fresh attempt. Falling
        // through to "anything else?" here was a pre-existing bug — that
        // question only makes sense after a ticket was actually filed,
        // and asking it here could end the call before the customer ever
        // got to redo their complaint.
        setDraft(null);
        const msg = pick(TRY_AGAIN_ACK);
        pushTurn({ id: crypto.randomUUID(), role: "vema", text: msg });
        await speak(msg);
        if (!isCurrent()) return;
        continue;
      }
      if (!isCurrent()) return;

      // --- ask whether to log another complaint (only reached after an
      // actual successful submission, above) ---
      offTopicStrikesRef.current = 0;
      const followMsg = pick(ANOTHER_COMPLAINT);
      pushTurn({ id: crypto.randomUUID(), role: "vema", text: followMsg });
      await speak(followMsg);
      if (!isCurrent()) return;

      playBeep();
      let more = "";
      try {
        more = await captureSpeech(5000, isCurrent);
      } catch {
        more = "";
      } finally {
        setTranscribing(false);
      }
      if (!isCurrent()) return;

      pushTurn({ id: crypto.randomUUID(), role: "customer", text: more || "(no response)" });
      if (detectIntent(more) !== "yes") {
        const bye = pick(GOODBYE);
        pushTurn({ id: crypto.randomUUID(), role: "vema", text: bye });
        await speak(bye);
        break;
      }
    }

    if (isCurrent()) setCallActive(false);
  };

  const startCall = () => {
    if (callActive || lockedUntil) return;
    if (!micSupported) {
      toast({ title: "Microphone access is required to talk to VEMA", variant: "destructive" });
      return;
    }
    runCall();
  };

  const endCall = () => {
    if (!callActive) return;
    cancelActiveCallLoop();
    setDraft(null);
    pushTurn({ id: crypto.randomUUID(), role: "vema", text: "Call ended." });
  };

  // ─── Draft (review-before-submit) — shared by voice call and typed chat ────
  const stageChatDraft = async () => {
    const text = message.trim();
    if (!text || submittingDraft || routing || lockedUntil) return;
    if (draft && draft.source !== "chat") return;
    setMessage("");

    // A draft is waiting: this is the answer to "anything else?"
    if (draft) {
      pushTurn({ id: crypto.randomUUID(), role: "customer", text });
      const outcome = await interpretAnythingElse(text);
      if (outcome.kind === "file") {
        await confirmDraft(false);
      } else if (outcome.kind === "go_ahead") {
        pushTurn({ id: crypto.randomUUID(), role: "vema", text: GO_AHEAD });
      } else if (outcome.kind === "append") {
        setDraft((d) => (d ? { ...d, text: joinWithFollowup(d.text, outcome.text) } : d));
        pushTurn({ id: crypto.randomUUID(), role: "vema", text: `${ADDED_TO_COMPLAINT} Press Submit complaint to file it.` });
      } else if (outcome.kind === "answer") {
        pushTurn({ id: crypto.randomUUID(), role: "vema", text: `${outcome.reply} Your complaint is ready below — press Submit complaint to file it.` });
      } else {
        pushTurn({ id: crypto.randomUUID(), role: "vema", text: registerOffTopic().message });
      }
      return;
    }

    const routed = await routeMessage(text);
    if (routed?.offTopic) {
      pushTurn({ id: crypto.randomUUID(), role: "customer", text });
      pushTurn({ id: crypto.randomUUID(), role: "vema", text: registerOffTopic().message });
      return;
    }
    const directReply = routed?.reply ?? null;
    if (directReply !== null) {
      // A question or smalltalk, not a complaint — answer directly, skip
      // the review-before-submit panel entirely (nothing was ever staged,
      // so there's no draft to discard).
      pushTurn({ id: crypto.randomUUID(), role: "customer", text });
      pushTurn({ id: crypto.randomUUID(), role: "vema", text: directReply });
      return;
    }

    // Reads as a complaint — but check it's actually in scope (an
    // electricity-service issue) before even opening the review panel.
    // Any preview failure fails open to the normal draft flow, same
    // principle as the voice call's equivalent check.
    try {
      setRouting(true);
      const preview = await previewComplaint(text);
      setRouting(false);
      if (!preview.in_scope) {
        pushTurn({ id: crypto.randomUUID(), role: "customer", text });
        pushTurn({ id: crypto.randomUUID(), role: "vema", text: registerOffTopic().message });
        return;
      }
    } catch {
      setRouting(false);
    }

    setDraft({ text, source: "chat" });
    pushTurn({ id: crypto.randomUUID(), role: "customer", text });
    pushTurn({ id: crypto.randomUUID(), role: "vema", text: ANYTHING_ELSE_BEFORE_FILING + ANYTHING_ELSE_CHAT_HINT });
  };

  // echoCustomer=false when the customer's words are already in the
  // conversation (a typed chat complaint is shown as soon as it's staged).
  const confirmDraft = async (echoCustomer = true) => {
    if (!draft) return;
    const text = draft.text.trim();
    if (!text) {
      toast({ title: "Please enter your complaint before submitting", variant: "destructive" });
      return;
    }
    const wasOnCall = callActive;
    if (wasOnCall) cancelActiveCallLoop();
    setSubmittingDraft(true);
    if (echoCustomer && draft.source !== "chat") pushTurn({ id: crypto.randomUUID(), role: "customer", text });
    try {
      const result = await doSubmit(text, draft.source);
      offTopicStrikesRef.current = 0;
      pushTurn({
        id: crypto.randomUUID(), role: "vema", text: result.replyText,
        ticketCode: result.ticketCode, severity: result.classification?.severity,
            ticketCategory: result.classification?.category, ticketTitle: result.classification?.title,
        status: result.status, audioBase64: result.audioBase64,
      });
      setDraft(null);
      loadTickets();
      if (wasOnCall) await speak(result.replyText);
    } catch (err: unknown) {
      toast({ title: err instanceof Error ? err.message : "Failed to submit complaint", variant: "destructive" });
    } finally {
      setSubmittingDraft(false);
    }
  };

  const discardDraft = () => {
    if (submittingDraft) return;
    if (callActive) cancelActiveCallLoop();
    setDraft(null);
  };

  const reRecord = () => {
    if (submittingDraft) return;
    if (callActive) cancelActiveCallLoop();
    setDraft(null);
    if (micSupported) runCall(true);
  };

  // ─── Delete an existing ticket ─────────────────────────────────────────────
  const handleDelete = async (t: Complaint) => {
    if (deletingId) return;
    if (!window.confirm(`Withdraw complaint ${t.ticket_code}? This permanently removes it and its history.`)) return;
    setDeletingId(t.id);
    try {
      const res = await deleteComplaint(t.id);
      toast({ title: res.message });
      setTickets((prev) => prev.filter((x) => x.id !== t.id));
    } catch (err: unknown) {
      toast({ title: err instanceof Error ? err.message : "Could not withdraw complaint", variant: "destructive" });
    } finally {
      setDeletingId(null);
    }
  };

  const inputsDisabled = recording || transcribing || submittingDraft || routing || callActive || !!lockedUntil
    || (!!draft && draft.source !== "chat");

  const orbState: OrbState = speaking
    ? "speaking"
    : recording
    ? "listening"
    : transcribing || routing || submittingDraft
    ? "thinking"
    : "idle";

  const callStatusText = speaking
    ? "VEMA is speaking…"
    : recording
    ? "Listening…"
    : transcribing
    ? "Transcribing…"
    : routing
    ? "Thinking…"
    : submittingDraft
    ? "Filing your complaint…"
    : "One moment…";

  return (
    <div className="h-screen overflow-hidden bg-background flex flex-col">
      <header className="h-16 flex-shrink-0 flex items-center justify-between px-4 sm:px-6 border-b border-border bg-card/80 backdrop-blur-md">
        <div className="flex items-center gap-2">
          <LogoMark size={28} />
          <div>
            <p className="font-heading font-bold text-sm leading-tight">NEXUS ERP</p>
            <p className="text-[10px] text-muted-foreground leading-tight">Customer Portal</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <span className="text-sm text-muted-foreground hidden sm:inline">{user?.name}</span>
          <button onClick={logout} className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <LogOut size={16} /> Logout
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Conversation */}
        <main className="flex-1 flex flex-col min-h-0">
          <div ref={scrollRef} className="flex-1 overflow-y-auto scroll-thin p-4 sm:p-6 space-y-4">
            {turns.length === 0 && !draft && !callActive && (
              <div className="h-full flex flex-col items-center justify-center text-center text-muted-foreground gap-3 py-16 animate-fade-in">
                <Lottie name="module-voice" icon={Mic} compact className="w-28 mb-1" />
                <p className="font-medium text-foreground">Talk to VEMA, or type your complaint</p>
                <p className="text-sm max-w-sm">
                  Tap the microphone for a guided voice call — VEMA will ask what's wrong,
                  read back what it heard, and file the ticket once you confirm. You can also
                  just type below.
                </p>
              </div>
            )}
            {turns.map((t) => (
              <div
                key={t.id}
                className={`flex items-end gap-2 animate-slide-up ${t.role === "customer" ? "justify-end" : "justify-start"}`}
              >
                {t.role === "vema" && (
                  <div className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
                    <Bot size={14} />
                  </div>
                )}
                <div
                  className={`max-w-[85%] sm:max-w-[70%] rounded-2xl px-4 py-2.5 text-sm ${
                    t.role === "customer" ? "bg-primary text-primary-foreground" : "glass-card"
                  }`}
                >
                  <p>{t.text}</p>
                  {t.ticketCode && (t.ticketCategory || t.ticketTitle) && (
                    <div className="mt-2 pt-2 border-t border-border">
                      {t.ticketCategory && <p className="text-[11px] font-semibold text-primary">{t.ticketCategory}</p>}
                      {t.ticketTitle && <p className="text-xs font-medium">{t.ticketTitle}</p>}
                    </div>
                  )}
                  {t.ticketCode && (
                    <div className={`flex items-center gap-2 flex-wrap ${t.ticketCategory || t.ticketTitle ? "mt-1.5" : "mt-2 pt-2 border-t border-border"}`}>
                      <span className="flex items-center gap-1 text-[11px] font-mono opacity-80">
                        <TicketIcon size={11} /> {t.ticketCode}
                      </span>
                      {t.severity && (
                        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${severityStyle[t.severity] || ""}`}>
                          {t.severity}
                        </span>
                      )}
                      {t.status && (
                        <span className="text-[10px] opacity-70">{statusLabel[t.status] || t.status}</span>
                      )}
                    </div>
                  )}
                  {t.audioBase64 && (
                    <button
                      onClick={() => new Audio(`data:audio/wav;base64,${t.audioBase64}`).play()}
                      className="flex items-center gap-1 text-[11px] mt-2 opacity-80 hover:opacity-100"
                    >
                      <Volume2 size={12} /> Play reply
                    </button>
                  )}
                </div>
                {t.role === "customer" && (
                  <div className="w-7 h-7 rounded-full bg-muted text-foreground flex items-center justify-center flex-shrink-0 text-[11px] font-semibold">
                    {(user?.name?.[0] || "U").toUpperCase()}
                  </div>
                )}
              </div>
            ))}
            {transcribing && (
              <div className="flex items-end gap-2 justify-start animate-fade-in">
                <div className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
                  <Bot size={14} />
                </div>
                <div className="glass-card px-4 py-2.5 flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 size={14} className="animate-spin" /> Transcribing…
                </div>
              </div>
            )}
            {routing && !callActive && (
              <div className="flex items-end gap-2 justify-start animate-fade-in">
                <div className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
                  <Bot size={14} />
                </div>
                <div className="glass-card px-4 py-2.5 flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 size={14} className="animate-spin" /> Thinking…
                </div>
              </div>
            )}
          </div>

          {/* In-call panel — the orb is the visual focus, replacing a plain status dot */}
          {callActive && (
            <div className="flex-shrink-0 border-t border-border p-4 bg-gradient-to-b from-primary/[0.06] to-transparent flex items-center gap-4">
              <VemaOrb state={orbState} />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-foreground">{callStatusText}</p>
                <p className="text-xs text-muted-foreground">Talking with VEMA</p>
              </div>
              <button
                onClick={endCall}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-destructive text-destructive-foreground text-xs font-medium"
              >
                <PhoneOff size={13} /> End Call
              </button>
            </div>
          )}

          {/* Review-before-submit panel */}
          {draft && (
            <div className="flex-shrink-0 border-t border-border p-4 bg-muted/20">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  {draft.source === "voice" ? "Review your transcribed complaint" : "Review your complaint"}
                </p>
                <span className="text-[11px] text-muted-foreground">Edit anything below before submitting</span>
              </div>
              <textarea
                ref={draftRef}
                value={draft.text}
                onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                rows={3}
                disabled={submittingDraft}
                className="w-full px-3 py-2 rounded-lg bg-background border border-border text-foreground text-sm focus:outline-none focus:border-primary focus:ring-4 focus:ring-primary/15 resize-y disabled:opacity-60"
              />
              <div className="flex items-center gap-2 mt-2 flex-wrap">
                <button
                  onClick={() => confirmDraft()}
                  disabled={!draft.text.trim() || submittingDraft}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-primary text-primary-foreground text-sm font-medium disabled:opacity-40"
                >
                  {submittingDraft ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                  Submit complaint
                </button>
                {draft.source === "voice" && micSupported && (
                  <button
                    onClick={reRecord}
                    disabled={submittingDraft}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-muted text-foreground text-sm hover:bg-muted/70 disabled:opacity-40"
                  >
                    <RotateCcw size={15} /> Re-record
                  </button>
                )}
                <button
                  onClick={discardDraft}
                  disabled={submittingDraft}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-full text-sm text-muted-foreground hover:text-foreground disabled:opacity-40"
                >
                  <X size={15} /> Discard
                </button>
              </div>
            </div>
          )}

          {/* Input bar — typed complaints, or start the voice call */}
          {lockedUntil && (
            <div className="flex-shrink-0 border-t border-border p-4 text-sm text-muted-foreground text-center">
              VEMA ended this session. You can start a new conversation at{" "}
              {new Date(lockedUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.
            </div>
          )}
          {!lockedUntil && (!draft || draft.source === "chat") && !callActive && (
            <div className="flex-shrink-0 border-t border-border p-4 flex items-center gap-2">
              {micSupported && !draft && (
                <button
                  onClick={startCall}
                  disabled={submittingDraft}
                  className="flex-shrink-0 w-11 h-11 rounded-full flex items-center justify-center transition-colors disabled:opacity-50 bg-primary text-primary-foreground hover:opacity-90"
                  aria-label="Talk to VEMA — start a voice call"
                  title="Talk to VEMA"
                >
                  <Mic size={18} />
                </button>
              )}
              <input
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && stageChatDraft()}
                placeholder={draft ? "Anything else? Type it here, or press Submit complaint" : "Describe your complaint…"}
                disabled={inputsDisabled}
                className="flex-1 px-4 py-2.5 rounded-full bg-muted/50 border border-border text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary focus:ring-4 focus:ring-primary/15 text-sm disabled:opacity-60"
              />
              <button
                onClick={stageChatDraft}
                disabled={!message.trim() || inputsDisabled}
                className="flex-shrink-0 w-11 h-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center disabled:opacity-40"
                aria-label="Review message"
              >
                <Send size={16} />
              </button>
            </div>
          )}
        </main>

        {/* Ticket history sidebar */}
        <aside className="lg:w-80 flex-shrink-0 border-t lg:border-t-0 lg:border-l border-border p-4 space-y-3 overflow-y-auto scroll-thin">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Your Tickets</p>
          {tickets.length === 0 && (
            <p className="text-sm text-muted-foreground">No tickets yet — log a complaint to get started.</p>
          )}
          {tickets.map((t) => (
            <div key={t.id} className={`glass-card p-3 border-l-2 animate-slide-up ${severityBorder[t.severity] || "border-l-border"}`}>
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-xs font-mono text-muted-foreground">{t.ticket_code}</span>
                <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${severityStyle[t.severity]}`}>
                  {t.severity}
                </span>
              </div>
              <p className="text-[11px] font-semibold text-primary">{t.category}</p>
              <p className="text-sm font-medium text-foreground line-clamp-2">{ticketTitle(t)}</p>
              <div className="flex items-center justify-between gap-2 mt-1.5">
                <p className="text-[11px] text-muted-foreground">{statusLabel[t.status] || t.status}</p>
                {isDeletable(t.status) && (
                  <button
                    onClick={() => handleDelete(t)}
                    disabled={deletingId === t.id}
                    aria-label={`Withdraw complaint ${t.ticket_code}`}
                    className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-destructive disabled:opacity-40 transition-colors"
                  >
                    {deletingId === t.id
                      ? <Loader2 size={12} className="animate-spin" />
                      : <Trash2 size={12} />}
                    Withdraw
                  </button>
                )}
              </div>
            </div>
          ))}
        </aside>
      </div>
    </div>
  );
};

export default CustomerPortal;
