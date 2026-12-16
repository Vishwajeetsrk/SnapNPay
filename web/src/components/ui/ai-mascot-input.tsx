"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  PiArrowUpBold,
  PiBrainFill,
  PiCaretDownBold,
  PiCheckBold,
  PiFileBold,
  PiGlobeBold,
  PiImageBold,
  PiMagnifyingGlassBold,
  PiMicrophoneBold,
  PiMicrophoneFill,
  PiPaperclipBold,
  PiSlidersBold,
  PiSparkleFill,
  PiXBold,
} from "react-icons/pi";

export const OpenAiIcon = ({ size = 16, className = "" }: { size?: number; className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z" />
  </svg>
);

export const AnthropicIcon = ({ size = 16, className = "" }: { size?: number; className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M17.3041 3.541h-3.6718l6.696 16.918H24Zm-10.6082 0L0 20.459h3.7442l1.3693-3.5527h7.0052l1.3693 3.5528h3.7442L10.5363 3.5409Zm-.3712 10.2232 2.2914-5.9456 2.2914 5.9456Z" />
  </svg>
);

export const GeminiIcon = ({ size = 16, className = "" }: { size?: number; className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81" />
  </svg>
);

export const MistralIcon = ({ size = 16, className = "" }: { size?: number; className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M17.143 3.429v3.428h-3.429v3.429h-3.428V6.857H6.857V3.43H3.43v13.714H0v3.428h10.286v-3.428H6.857v-3.429h3.429v3.429h3.429v-3.429h3.428v3.429h-3.428v3.428H24v-3.428h-3.43V3.429z" />
  </svg>
);

export const OpenRouterIcon = ({ size = 16, className = "" }: { size?: number; className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <circle cx="6" cy="12" r="2.5" />
    <circle cx="18" cy="6" r="2.5" />
    <circle cx="18" cy="18" r="2.5" />
    <path d="M8.5 11.1 15.5 7M8.5 12.9 15.5 17" />
  </svg>
);

export type RobotEmotion = "reading" | "thinking";

export interface ReasoningLevel {
  id: string;
  label: string;
  desc: string;
  multiplier: number;
}

export interface AIModel {
  id: string;
  name: string;
  provider: string;
  providerKey?: "CLAUDE" | "GEMINI" | "OPENAI" | "OPENROUTER" | "SYSTEM";
  available?: boolean;
  statusLabel?: string;
  supportsVision?: boolean;
  tag?: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  badgeColor: string;
  accentColor: string;
  reasoningTitle: string;
  defaultLevel: string;
  levels: ReasoningLevel[];
}

export interface AttachedFile {
  name: string;
  isImage: boolean;
  file?: File;
  textContent?: string;
}

export interface ChatSubmitData {
  prompt: string;
  model: AIModel;
  effort: string;
  useWebSearch: boolean;
  attachedFile: AttachedFile | null;
}

export interface AiMascotInputProps {
  /** Callback fired when user submits a message */
  onSubmit?: (data: ChatSubmitData) => void | Promise<void>;
  /** Cancel active request when stop is clicked */
  onCancel?: () => void;
  /** Open Providers tab / key setup dialog */
  onOpenProviders?: () => void;
  /** Notify parent when user picks an AI model/provider from droplist */
  onModelSelect?: (model: AIModel) => void;
  /** Controlled active model ID */
  selectedModelId?: string;
  /** Notify parent when reasoning/agent mode effort changes */
  onEffortChange?: (effortId: string, model: AIModel) => void;
  /** Optional controlled thinking/processing state */
  isProcessing?: boolean;
  /** Optional controlled prompt text */
  value?: string;
  /** Optional change handler for controlled prompt text */
  onChange?: (value: string) => void;
  /** Disable the entire input */
  disabled?: boolean;
  /** Initial or default placeholder */
  placeholder?: string;
  /** Welcome title displayed initially */
  title?: string;
  /** Welcome subtitle */
  subtitle?: string;
  /** Whether to show the welcome banner */
  showWelcome?: boolean;
  /** Available AI models (grouped smoothly into Available vs Needs Setup) */
  models?: AIModel[];
  /** Default selected model ID */
  defaultModelId?: string;
  /** Toggle voice input */
  enableVoice?: boolean;
  /** Toggle live web search chip */
  enableWebSearch?: boolean;
  /** Toggle file attachments */
  enableAttachments?: boolean;
  /** Hint/banner note inside composer (e.g. receipt OCR note) */
  attachmentNote?: string;
  /** Compact mode / extra controls shown on left toolbar */
  toolbarExtra?: React.ReactNode;
  /** Extra CSS classes for the inner input card */
  className?: string;
  /** Extra CSS classes for the outer wrapper */
  containerClassName?: string;
}

export const DEFAULT_AI_MODELS: AIModel[] = [
  {
    id: "gemini-2.5-flash",
    name: "Gemini 2.5 Flash",
    provider: "Gemini",
    providerKey: "GEMINI",
    available: true,
    statusLabel: "Available",
    supportsVision: true,
    tag: "Fast • Vision",
    icon: GeminiIcon,
    badgeColor: "text-blue-600",
    accentColor: "#3b82f6",
    reasoningTitle: "Agent Mode",
    defaultLevel: "DIAGNOSE",
    levels: [
      { id: "DIAGNOSE", label: "Diagnose", desc: "Find out what is wrong safely", multiplier: 1.8 },
      { id: "FIX", label: "Fix", desc: "Prepare an approval-gated repair", multiplier: 2.6 },
      { id: "VERIFY", label: "Verify", desc: "Check Sheets, Drive & health", multiplier: 2.2 },
      { id: "EXPLAIN", label: "Explain", desc: "Explain clearly in simple words", multiplier: 1.8 },
    ],
  },
  {
    id: "claude-sonnet-4-20250514",
    name: "Claude Sonnet 4",
    provider: "Anthropic",
    providerKey: "CLAUDE",
    available: false,
    statusLabel: "Add Key",
    supportsVision: true,
    tag: "Balanced",
    icon: AnthropicIcon,
    badgeColor: "text-amber-600",
    accentColor: "#d97706",
    reasoningTitle: "Agent Mode",
    defaultLevel: "DIAGNOSE",
    levels: [
      { id: "DIAGNOSE", label: "Diagnose", desc: "Find out what is wrong safely", multiplier: 1.8 },
      { id: "FIX", label: "Fix", desc: "Prepare an approval-gated repair", multiplier: 2.6 },
      { id: "VERIFY", label: "Verify", desc: "Check Sheets, Drive & health", multiplier: 2.2 },
      { id: "EXPLAIN", label: "Explain", desc: "Explain clearly in simple words", multiplier: 1.8 },
    ],
  },
  {
    id: "gpt-4o-mini",
    name: "GPT-4o Mini",
    provider: "OpenAI",
    providerKey: "OPENAI",
    available: false,
    statusLabel: "Add Key",
    supportsVision: true,
    tag: "Fast",
    icon: OpenAiIcon,
    badgeColor: "text-emerald-600",
    accentColor: "#10a37f",
    reasoningTitle: "Agent Mode",
    defaultLevel: "DIAGNOSE",
    levels: [
      { id: "DIAGNOSE", label: "Diagnose", desc: "Find out what is wrong safely", multiplier: 1.8 },
      { id: "FIX", label: "Fix", desc: "Prepare an approval-gated repair", multiplier: 2.6 },
      { id: "VERIFY", label: "Verify", desc: "Check Sheets, Drive & health", multiplier: 2.2 },
      { id: "EXPLAIN", label: "Explain", desc: "Explain clearly in simple words", multiplier: 1.8 },
    ],
  },
  {
    id: "openrouter/auto",
    name: "OpenRouter Auto",
    provider: "OpenRouter",
    providerKey: "OPENROUTER",
    available: false,
    statusLabel: "Add Key",
    supportsVision: true,
    tag: "Router",
    icon: OpenRouterIcon,
    badgeColor: "text-slate-700",
    accentColor: "#142847",
    reasoningTitle: "Agent Mode",
    defaultLevel: "DIAGNOSE",
    levels: [
      { id: "DIAGNOSE", label: "Diagnose", desc: "Find out what is wrong safely", multiplier: 1.8 },
      { id: "FIX", label: "Fix", desc: "Prepare an approval-gated repair", multiplier: 2.6 },
      { id: "VERIFY", label: "Verify", desc: "Check Sheets, Drive & health", multiplier: 2.2 },
      { id: "EXPLAIN", label: "Explain", desc: "Explain clearly in simple words", multiplier: 1.8 },
    ],
  },
];

interface ISpeechRecognitionEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      [index: number]: {
        transcript: string;
      };
    };
  };
}

interface ISpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: ISpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => ISpeechRecognitionInstance;

export function RobotBeta({
  emotion,
  textLength = 0,
  isListening = false,
}: {
  emotion: RobotEmotion;
  textLength?: number;
  isListening?: boolean;
}) {
  const [isBlinking, setIsBlinking] = useState(false);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (reduceMotion) return;
    const interval = setInterval(() => {
      if (emotion !== "thinking") {
        setIsBlinking(true);
        setTimeout(() => setIsBlinking(false), 140);
      }
    }, 2800 + Math.random() * 2200);
    return () => clearInterval(interval);
  }, [emotion, reduceMotion]);

  const eyeOffset = reduceMotion ? 0 : Math.sin(textLength * 0.45) * 6;

  const getSideEarStyle = () => {
    if (isListening) {
      return "bg-red-500 shadow-[0_0_10px_#ef4444,0_0_18px_rgba(239,68,68,0.7)] animate-pulse";
    }
    if (emotion === "thinking") {
      return "bg-amber-400 shadow-[0_0_8px_#facc15]";
    }
    return "bg-emerald-500 shadow-[0_0_8px_#10b981]";
  };

  return (
    <motion.div
      className="relative flex flex-col items-center justify-center select-none px-2.5 pt-2"
      animate={
        reduceMotion
          ? undefined
          : { y: emotion === "thinking" ? [0, -5, 0] : [0, -2, 0] }
      }
      transition={{
        y: { duration: 2.2, repeat: Infinity, ease: "easeInOut" },
      }}
    >
      <div className="relative w-20 flex justify-between px-2 -mb-2 z-0">
        <div className="w-3.5 h-4 bg-slate-300 border-2 border-[#142847]/15 rounded-tl-xl" />
        <div className="w-3.5 h-4 bg-slate-300 border-2 border-[#142847]/15 rounded-tr-xl" />
      </div>

      <div className="relative flex items-center justify-center">
        <div className={`absolute -left-1.5 w-1 h-5 rounded-l-xs transition-all duration-300 ${getSideEarStyle()}`} />
        <div className={`absolute -right-1.5 w-1 h-5 rounded-r-xs transition-all duration-300 ${getSideEarStyle()}`} />

        <div className="z-10 w-[88px] h-[58px] rounded-xl bg-slate-100 border-2 border-[#142847]/15 flex items-center justify-center p-1.5 shadow-[0_3px_10px_rgba(20,40,71,0.08)]">
          <div className="relative w-full h-full bg-[#09121f] rounded-lg flex items-center justify-center gap-3.5 overflow-hidden shadow-[inset_0_2px_5px_rgba(0,0,0,0.95)]">
            <div className="relative z-10 flex items-center justify-center gap-3.5">
              <EyeLED emotion={emotion} isBlinking={isBlinking} offsetX={eyeOffset} />
              <EyeLED emotion={emotion} isBlinking={isBlinking} offsetX={eyeOffset} />
            </div>

            <div
              className="absolute inset-0 pointer-events-none z-20"
              style={{
                backgroundImage: "linear-gradient(rgba(0, 0, 0, 0) 50%, rgba(0, 0, 0, 0.65) 50%)",
                backgroundSize: "100% 4px",
              }}
            />
            <div className="absolute inset-0 pointer-events-none z-20 shadow-[inset_0_0_8px_rgba(0,0,0,0.9)]" />
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export function EyeLED({
  emotion,
  isBlinking,
  offsetX,
}: {
  emotion: RobotEmotion;
  isBlinking: boolean;
  offsetX: number;
}) {
  const isThinking = emotion === "thinking";
  const reduceMotion = useReducedMotion();

  if (isBlinking && !isThinking) {
    return <div className="w-2.5 h-1 rounded-xs bg-emerald-400 shadow-[0_0_6px_#10b981]" />;
  }

  if (isThinking) {
    return (
      <motion.div
        className="w-2.5 h-3.5 rounded-xs bg-amber-300 shadow-[0_0_10px_#facc15,0_0_18px_rgba(250,204,21,0.4)]"
        animate={reduceMotion ? undefined : { y: [-1, -3, -1] }}
        transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
      />
    );
  }

  return (
    <motion.div
      className="w-2.5 h-4.5 rounded-xs bg-emerald-400 shadow-[0_0_12px_#34d399,0_0_20px_rgba(52,211,153,0.45)]"
      animate={{ x: offsetX }}
      transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 300, damping: 25 }}
    />
  );
}

export function AiMascotInput({
  onSubmit,
  onCancel,
  onOpenProviders,
  onModelSelect,
  selectedModelId,
  onEffortChange,
  isProcessing: controlledProcessing,
  value: controlledValue,
  onChange: onControlledChange,
  disabled = false,
  placeholder = "Ask SnapNPay AI anything…",
  title = "How can I help?",
  subtitle = "Ask about expenses, Sheets, Drive, users, errors, or system health",
  showWelcome = false,
  models = DEFAULT_AI_MODELS,
  defaultModelId = "gemini-2.5-flash",
  enableVoice = true,
  enableWebSearch = false,
  enableAttachments = true,
  attachmentNote,
  toolbarExtra,
  className = "",
  containerClassName = "",
}: AiMascotInputProps) {
  const reduceMotion = useReducedMotion();
  const [internalPrompt, setInternalPrompt] = useState("");
  const [internalSending, setInternalSending] = useState(false);
  const [useWebSearch, setUseWebSearch] = useState(false);
  const [modelSearch, setModelSearch] = useState("");
  const [localHint, setLocalHint] = useState("");

  const isControlledValue = controlledValue !== undefined;
  const promptText = isControlledValue ? controlledValue : internalPrompt;

  const handlePromptChange = (val: string) => {
    if (onControlledChange) onControlledChange(val);
    if (!isControlledValue) setInternalPrompt(val);
  };

  const preferredAvailable = useMemo(
    () => models.find((m) => m.id === defaultModelId) || models.find((m) => m.available) || models[0] || DEFAULT_AI_MODELS[0],
    [models, defaultModelId],
  );
  const [localSelectedModelId, setLocalSelectedModelId] = useState<string>(preferredAvailable.id);
  const effectiveModelId = selectedModelId || localSelectedModelId;
  const selectedModel = useMemo(
    () => models.find((m) => m.id === effectiveModelId) || preferredAvailable,
    [models, effectiveModelId, preferredAvailable],
  );

  const [modelEfforts, setModelEfforts] = useState<Record<string, string>>(() => {
    const initialMap: Record<string, string> = {};
    models.forEach((m) => {
      initialMap[m.id] = m.defaultLevel;
    });
    return initialMap;
  });

  const [isModelMenuOpen, setIsModelMenuOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [attachedFile, setAttachedFile] = useState<AttachedFile | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const sendTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recognitionRef = useRef<ISpeechRecognitionInstance | null>(null);
  const isListeningRef = useRef(false);
  const hasReceivedSpeechRef = useRef(false);
  const basePromptRef = useRef("");
  const simIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const isSending = controlledProcessing !== undefined ? controlledProcessing : internalSending;

  const stopListening = () => {
    isListeningRef.current = false;
    setIsListening(false);
    if (simIntervalRef.current) {
      clearInterval(simIntervalRef.current);
      simIntervalRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop errors
      }
      recognitionRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (sendTimeoutRef.current) clearTimeout(sendTimeoutRef.current);
      stopListening();
    };
  }, []);

  useEffect(() => {
    if (!isModelMenuOpen) {
      setModelSearch("");
      return;
    }
    const handleClickOutside = (e: MouseEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setIsModelMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsModelMenuOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [isModelMenuOpen]);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      const scrollH = textareaRef.current.scrollHeight;
      const newHeight = Math.max(54, Math.min(scrollH, 240));
      textareaRef.current.style.height = `${newHeight}px`;
    }
  }, [promptText]);

  const runSimulatedSpeech = () => {
    if (disabled) return;
    if (simIntervalRef.current) {
      clearInterval(simIntervalRef.current);
      simIntervalRef.current = null;
    }
    setLocalHint("Browser microphone voice recognition is unavailable here; use your keyboard or a Chrome/Edge voice session.");
  };

  const startListening = () => {
    if (disabled) return;
    setLocalHint("");
    hasReceivedSpeechRef.current = false;

    const windowWithSpeech =
      typeof window !== "undefined"
        ? (window as unknown as {
            SpeechRecognition?: SpeechRecognitionConstructor;
            webkitSpeechRecognition?: SpeechRecognitionConstructor;
          })
        : {};

    const SpeechRecognitionClass = windowWithSpeech.SpeechRecognition || windowWithSpeech.webkitSpeechRecognition;

    if (!SpeechRecognitionClass) {
      runSimulatedSpeech();
      return;
    }

    setIsListening(true);
    isListeningRef.current = true;
    basePromptRef.current = promptText ? promptText.trim() + " " : "";

    try {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }

      const recognition = new SpeechRecognitionClass();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US";

      recognition.onstart = () => {
        setIsListening(true);
        isListeningRef.current = true;
      };

      recognition.onresult = (event: ISpeechRecognitionEvent) => {
        hasReceivedSpeechRef.current = true;
        let transcript = "";
        for (let i = 0; i < event.results.length; i++) {
          const item = event.results[i];
          if (item && item[0]) {
            transcript += item[0].transcript;
          }
        }
        if (transcript) {
          handlePromptChange(basePromptRef.current + transcript);
        }
      };

      recognition.onerror = (event: { error: string }) => {
        if (event.error === "no-speech") return;
        stopListening();
        setLocalHint(`Voice dictation stopped (${event.error}).`);
      };

      recognition.onend = () => {
        if (isListeningRef.current && hasReceivedSpeechRef.current) {
          try {
            recognition.start();
          } catch {
            stopListening();
          }
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      runSimulatedSpeech();
    }
  };

  const toggleListening = () => {
    if (disabled) return;
    if (isListening) stopListening();
    else startListening();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    const file = e.target.files?.[0];
    if (file) {
      const isImg = file.type.startsWith("image/");
      if (isImg) {
        setLocalHint("To OCR receipt photos, ask to 'Check pending receipt bills' or click AI Check Receipt in All Expenses.");
        e.target.value = "";
        return;
      }
      const textContent = await file.text().catch(() => "");
      setLocalHint("");
      setAttachedFile({
        name: file.name,
        isImage: false,
        file,
        textContent: textContent.slice(0, 150000),
      });
    }
    e.target.value = "";
  };

  const isTyping = promptText.length > 0 || attachedFile !== null || isListening;
  const currentEmotion: RobotEmotion = isSending ? "thinking" : "reading";

  const currentEffortId = modelEfforts[selectedModel.id] || selectedModel.defaultLevel;
  const currentEffortObj =
    selectedModel.levels.find((l) => l.id === currentEffortId) || selectedModel.levels[0];

  const handleSelectEffort = (levelId: string) => {
    setModelEfforts((prev) => ({
      ...prev,
      [selectedModel.id]: levelId,
    }));
    onEffortChange?.(levelId, selectedModel);
  };

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    const list = q
      ? models.filter((m) =>
          `${m.name} ${m.provider} ${m.tag || ""} ${m.id}`.toLowerCase().includes(q),
        )
      : models;
    return {
      available: list.filter((m) => m.available !== false),
      unavailable: list.filter((m) => m.available === false),
    };
  }, [models, modelSearch]);

  const handleSend = async () => {
    if (disabled || (!promptText.trim() && !attachedFile) || isSending) return;
    stopListening();
    setLocalHint("");

    const submitData: ChatSubmitData = {
      prompt: promptText.trim(),
      model: selectedModel,
      effort: currentEffortId,
      useWebSearch,
      attachedFile,
    };

    if (onSubmit) {
      setInternalSending(true);
      try {
        await onSubmit(submitData);
      } finally {
        setInternalSending(false);
        if (!isControlledValue) setInternalPrompt("");
        setAttachedFile(null);
      }
    } else {
      setInternalSending(true);
      const multiplier = currentEffortObj?.multiplier || 2.2;
      const finalDuration = useWebSearch ? Math.round(multiplier * 1000) + 600 : Math.round(multiplier * 1000);
      sendTimeoutRef.current = setTimeout(() => {
        setInternalSending(false);
        if (!isControlledValue) setInternalPrompt("");
        setAttachedFile(null);
        sendTimeoutRef.current = null;
      }, finalDuration);
    }
  };

  const handleCancel = () => {
    stopListening();
    if (sendTimeoutRef.current) {
      clearTimeout(sendTimeoutRef.current);
      sendTimeoutRef.current = null;
    }
    setInternalSending(false);
    onCancel?.();
  };

  const availableCount = models.filter((m) => m.available !== false).length;

  return (
    <div className={`relative w-full flex flex-col items-center ${containerClassName}`}>
      <AnimatePresence>
        {showWelcome && !isTyping && (
          <motion.div
            key="welcome-header"
            initial={reduceMotion ? false : { opacity: 0, y: -6, height: 0 }}
            animate={{ opacity: 1, y: 0, height: "auto" }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -6, height: 0, transition: { duration: 0.2 } }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="mb-3 flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-3 text-center sm:text-left select-none w-full"
          >
            <motion.div layoutId={reduceMotion ? undefined : "robot-mascot-container"} className="shrink-0">
              <RobotBeta emotion="reading" textLength={0} isListening={isListening} />
            </motion.div>

            <div>
              <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-[#142847]">
                {title}
              </h2>
              {subtitle && (
                <p className="text-xs sm:text-sm text-slate-500 font-medium mt-0.5">
                  {subtitle}
                </p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div
        className="relative w-full"
        animate={reduceMotion ? undefined : { paddingTop: isTyping ? 66 : 0 }}
        transition={{ type: "spring", stiffness: 320, damping: 26 }}
      >
        {isTyping && (
          <motion.div
            layoutId={reduceMotion ? undefined : "robot-mascot-container"}
            transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 320, damping: 26 }}
            className="absolute top-0 right-4 sm:right-6 z-20 pointer-events-none"
          >
            <RobotBeta
              emotion={currentEmotion}
              textLength={promptText.length}
              isListening={isListening}
            />
          </motion.div>
        )}

        <div
          className={`relative z-10 w-full p-3.5 sm:p-4 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-[0_10px_32px_rgba(20,40,71,0.06)] transition-all duration-200 focus-within:border-[#142847]/40 focus-within:shadow-[0_14px_38px_rgba(20,40,71,0.10)] ${disabled ? "opacity-60 cursor-not-allowed" : ""} ${className}`}
        >
          {attachedFile && (
            <div className="flex items-center gap-2 mb-2 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 w-fit text-xs font-semibold text-[#142847]">
              {attachedFile.isImage ? (
                <PiImageBold className="text-sky-600" size={15} />
              ) : (
                <PiFileBold className="text-[#142847]" size={15} />
              )}
              <span className="truncate max-w-44">{attachedFile.name}</span>
              <button
                type="button"
                onClick={() => setAttachedFile(null)}
                disabled={disabled}
                aria-label="Remove attachment"
                className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center border-0 bg-transparent hover:text-rose-600 rounded-full transition-colors cursor-pointer"
              >
                <PiXBold size={12} />
              </button>
            </div>
          )}

          {(localHint || attachmentNote) && (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11.5px] font-medium text-amber-900">
              <span>{localHint || attachmentNote}</span>
              {localHint ? (
                <button
                  type="button"
                  onClick={() => setLocalHint("")}
                  aria-label="Dismiss hint"
                  className="border-0 bg-transparent text-amber-900 cursor-pointer p-1"
                >
                  <PiXBold size={12} />
                </button>
              ) : null}
            </div>
          )}

          <div className="relative w-full">
            <textarea
              ref={textareaRef}
              value={promptText}
              onChange={(e) => handlePromptChange(e.target.value)}
              disabled={disabled}
              aria-label={placeholder}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={
                isListening
                  ? "Listening to your voice… Speak now"
                  : isSending
                    ? "Analyzing SnapNPay workspace…"
                    : placeholder
              }
              className="w-full bg-transparent border-0 resize-none outline-none focus:outline-none font-medium text-[15px] text-[#142847] placeholder:text-slate-400 leading-relaxed max-h-60 overflow-y-auto transition-[height] duration-150"
              style={{ minHeight: "54px" }}
            />
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between pt-2.5 border-t border-slate-200/80 gap-2 min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2 relative min-w-0 flex-wrap sm:flex-nowrap">
              {/* Available AI Provider + Model Droplist */}
              <div ref={modelMenuRef} className="relative shrink-0 max-w-full">
                <button
                  type="button"
                  onClick={() => setIsModelMenuOpen((prev) => !prev)}
                  disabled={disabled}
                  aria-haspopup="listbox"
                  aria-expanded={isModelMenuOpen}
                  className="flex min-h-[44px] items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100/90 hover:bg-slate-200/70 border border-slate-200 text-xs font-bold text-[#142847] transition-all cursor-pointer max-w-[235px] sm:max-w-[290px] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      selectedModel.available !== false ? "bg-emerald-500" : "bg-amber-400"
                    }`}
                    title={selectedModel.available !== false ? "Connected & Ready" : "API Key Needed"}
                  />
                  <selectedModel.icon size={15} className={`${selectedModel.badgeColor} shrink-0`} />
                  <span className="truncate whitespace-nowrap">{selectedModel.name}</span>

                  <span
                    className={`hidden sm:inline-flex px-1.5 py-0.5 rounded-md text-[10px] font-bold tracking-tight shrink-0 whitespace-nowrap ${
                      selectedModel.available !== false
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-900"
                    }`}
                  >
                    {selectedModel.available !== false ? "Available" : "Setup"}
                  </span>

                  <PiCaretDownBold
                    size={12}
                    className={`text-slate-500 transition-transform shrink-0 ${isModelMenuOpen ? "rotate-180" : ""}`}
                  />
                </button>

                <AnimatePresence>
                  {isModelMenuOpen && !disabled && (
                    <motion.div
                      initial={reduceMotion ? false : { opacity: 0, y: 8, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={reduceMotion ? undefined : { opacity: 0, y: 8, scale: 0.97 }}
                      transition={{ duration: 0.15 }}
                      className="absolute bottom-full mb-2 left-0 z-40 w-[min(340px,calc(100vw-2.5rem))] p-2.5 rounded-2xl bg-white border border-slate-200 shadow-[0_18px_45px_rgba(20,40,71,0.16)]"
                    >
                      <div className="px-1.5 py-1 text-[11px] uppercase tracking-wider text-slate-500 font-bold flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[#142847]">
                          <PiSparkleFill size={12} className="text-emerald-600" />
                          Available AI ({availableCount})
                        </span>
                        {onOpenProviders ? (
                          <button
                            type="button"
                            onClick={() => {
                              setIsModelMenuOpen(false);
                              onOpenProviders();
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-bold normal-case tracking-normal text-[#142847] hover:bg-slate-100 cursor-pointer"
                          >
                            <PiSlidersBold size={11} /> Manage Keys
                          </button>
                        ) : null}
                      </div>

                      {models.length > 5 && (
                        <div className="relative my-1.5">
                          <PiMagnifyingGlassBold
                            size={13}
                            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                          />
                          <input
                            type="text"
                            value={modelSearch}
                            onChange={(e) => setModelSearch(e.target.value)}
                            placeholder="Search available AI models…"
                            aria-label="Search available AI models"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-[#142847] placeholder:text-slate-400 focus:border-[#142847]/40 focus:bg-white focus:outline-none"
                          />
                        </div>
                      )}

                      <div className="max-h-[220px] overflow-y-auto space-y-1 pr-0.5">
                        {filteredModels.available.length === 0 && filteredModels.unavailable.length === 0 ? (
                          <div className="px-2 py-4 text-center text-xs text-slate-500">
                            No matching AI models found.
                          </div>
                        ) : null}

                        {filteredModels.available.length > 0 && (
                          <div className="space-y-0.5">
                            {filteredModels.available.map((model) => {
                              const isSelected = selectedModel.id === model.id;
                              const Icon = model.icon;
                              return (
                                <button
                                  key={`${model.providerKey || model.provider}-${model.id}`}
                                  type="button"
                                  onClick={() => {
                                    setLocalSelectedModelId(model.id);
                                    onModelSelect?.(model);
                                    setIsModelMenuOpen(false);
                                  }}
                                  className={`w-full min-h-[44px] flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs transition-colors cursor-pointer border-0 ${
                                    isSelected
                                      ? "bg-emerald-50/90 text-[#142847] font-bold ring-1 ring-emerald-200"
                                      : "bg-transparent hover:bg-slate-50 text-slate-700 font-medium"
                                  }`}
                                >
                                  <div className="flex min-w-0 items-center gap-2.5">
                                    <Icon size={16} className={`${model.badgeColor} shrink-0`} />
                                    <div className="min-w-0 text-left">
                                      <div className="truncate font-semibold text-[#142847] flex items-center gap-1.5">
                                        <span className="truncate">{model.name}</span>
                                        {model.tag ? (
                                          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-600">
                                            {model.tag}
                                          </span>
                                        ) : null}
                                      </div>
                                      <div className="text-[10.5px] text-emerald-700 font-semibold flex items-center gap-1">
                                        <span>{model.provider}</span>
                                        <span>•</span>
                                        <span>{model.statusLabel || "Connected"}</span>
                                      </div>
                                    </div>
                                  </div>
                                  {isSelected && <PiCheckBold size={14} className="text-emerald-600 shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {filteredModels.unavailable.length > 0 && (
                          <div className="pt-1.5 mt-1 border-t border-slate-100">
                            <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              Needs API Key (Not Configured)
                            </div>
                            <div className="space-y-0.5">
                              {filteredModels.unavailable.map((model) => {
                                const Icon = model.icon;
                                return (
                                  <button
                                    key={`${model.providerKey || model.provider}-${model.id}`}
                                    type="button"
                                    onClick={() => {
                                      setLocalSelectedModelId(model.id);
                                      onModelSelect?.(model);
                                      setIsModelMenuOpen(false);
                                    }}
                                    className="w-full min-h-[40px] flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs bg-transparent hover:bg-slate-50 text-slate-500 border-0 cursor-pointer"
                                  >
                                    <div className="flex min-w-0 items-center gap-2.5">
                                      <Icon size={15} className="text-slate-400 shrink-0" />
                                      <div className="min-w-0 text-left">
                                        <div className="truncate font-semibold text-slate-700">{model.name}</div>
                                        <div className="text-[10px] text-slate-400">
                                          {model.provider} • Add key in Providers
                                        </div>
                                      </div>
                                    </div>
                                    <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                                      Add Key
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>

                      {selectedModel.levels.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-slate-200/80">
                          <div className="px-1.5 pb-1.5 flex items-center justify-between">
                            <span className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                              {selectedModel.reasoningTitle}
                            </span>
                            <span className="text-[10.5px] font-bold text-[#142847]">
                              {currentEffortObj.label}
                            </span>
                          </div>
                          <div
                            className="grid gap-1 p-1 rounded-xl bg-slate-100"
                            style={{
                              gridTemplateColumns: `repeat(${selectedModel.levels.length}, minmax(0, 1fr))`,
                            }}
                          >
                            {selectedModel.levels.map((lvl) => {
                              const isActive = currentEffortId === lvl.id;
                              return (
                                <button
                                  key={lvl.id}
                                  type="button"
                                  onClick={() => handleSelectEffort(lvl.id)}
                                  className={`min-h-[34px] rounded-lg text-[11px] font-bold transition-all cursor-pointer border-0 text-center ${
                                    isActive
                                      ? "bg-white text-[#142847] shadow-xs"
                                      : "bg-transparent text-slate-600 hover:text-[#142847]"
                                  }`}
                                >
                                  {lvl.label}
                                </button>
                              );
                            })}
                          </div>
                          <div className="px-1.5 pt-1 text-[10.5px] text-slate-500 leading-tight">
                            {currentEffortObj.desc}
                          </div>
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {enableAttachments && (
                <>
                  <input
                    type="file"
                    ref={fileInputRef}
                    accept=".csv,.json,.md,.txt,.log,image/*"
                    onChange={(e) => void handleFileChange(e)}
                    disabled={disabled}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={disabled}
                    title="Attach workbook export (.csv, .json, .log)"
                    aria-label="Attach workbook export or log"
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-600 bg-transparent border-0 hover:text-[#142847] hover:bg-slate-100 transition-all cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <PiPaperclipBold size={17} />
                  </button>
                </>
              )}

              {enableWebSearch && (
                <button
                  type="button"
                  onClick={() => setUseWebSearch((prev) => !prev)}
                  disabled={disabled}
                  title={useWebSearch ? "Deep check enabled" : "Enable deep workspace lookup"}
                  className={`flex min-h-[44px] items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs transition-all cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-50 ${
                    useWebSearch
                      ? "bg-emerald-50 text-emerald-800 font-semibold border border-emerald-200"
                      : "bg-transparent border-0 text-slate-600 hover:text-[#142847] hover:bg-slate-100 font-medium"
                  }`}
                >
                  <PiGlobeBold size={15} className={`shrink-0 ${useWebSearch ? "text-emerald-700" : ""}`} />
                  <span>{useWebSearch ? "Deep check on" : "Deep check"}</span>
                </button>
              )}

              {toolbarExtra}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <AnimatePresence>
                {isListening && (
                  <motion.div
                    initial={reduceMotion ? false : { opacity: 0, scale: 0.85, x: 6 }}
                    animate={{ opacity: 1, scale: 1, x: 0 }}
                    exit={reduceMotion ? undefined : { opacity: 0, scale: 0.85, x: 6 }}
                    transition={{ duration: 0.18 }}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/25 shrink-0 h-9"
                    title="Voice dictation active"
                  >
                    {[4, 8, 12, 7, 5].map((h, i) => (
                      <motion.span
                        key={i}
                        className="w-1 bg-rose-500 rounded-full"
                        animate={reduceMotion ? { height: `${h}px` } : { height: ["4px", `${h + 8}px`, "4px"] }}
                        transition={{ duration: 0.45, repeat: Infinity, ease: "easeInOut", delay: i * 0.08 }}
                      />
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>

              {enableVoice && (
                <button
                  type="button"
                  onClick={toggleListening}
                  disabled={disabled}
                  title={isListening ? "Stop voice input" : "Dictate with voice"}
                  aria-label={isListening ? "Stop voice input" : "Dictate with voice"}
                  className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl transition-all duration-200 cursor-pointer shrink-0 border-0 ${
                    isListening
                      ? "bg-rose-600 text-white animate-pulse"
                      : "bg-transparent text-slate-600 hover:text-[#142847] hover:bg-slate-100"
                  }`}
                >
                  {isListening ? <PiMicrophoneFill size={17} /> : <PiMicrophoneBold size={17} />}
                </button>
              )}

              <button
                type="button"
                onClick={isSending ? handleCancel : () => void handleSend()}
                disabled={disabled || (!isSending && !promptText.trim() && !attachedFile)}
                title={isSending ? "Click to stop" : "Send message"}
                aria-label={isSending ? "Stop active AI request" : "Send message"}
                className={`w-11 h-11 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer shrink-0 border-0 ${
                  isSending
                    ? "bg-amber-100 border border-amber-300 text-amber-800 hover:bg-amber-200"
                    : promptText.trim() || attachedFile
                      ? "bg-[#142847] text-white hover:bg-[#1c3150] shadow-sm"
                      : "bg-slate-200 text-slate-400 cursor-not-allowed"
                }`}
              >
                {isSending ? (
                  <PiBrainFill className={reduceMotion ? "" : "animate-spin"} size={18} />
                ) : (
                  <PiArrowUpBold size={17} />
                )}
              </button>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

export default AiMascotInput;
