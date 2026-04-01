/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Mic, MicOff, Volume2, VolumeX, Play, RotateCcw, 
  Settings, FileText, BarChart3, Scale, AlertCircle,
  ChevronRight, ChevronLeft, Send, Gavel, ShieldAlert, ShieldCheck,
  Info, Download, Copy, CheckCircle2, XCircle, HelpCircle, MessageSquare, ChevronDown
} from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { 
  SimulationState, UserProfile, CaseBasics, TranscriptEntry, 
  ScoringRubric, Speaker, CourtLevel 
} from './types';
import { 
  SPEAKERS, CA_COUNTIES, APPELLATE_DISTRICTS, 
  SCENARIO_TYPES, COMPLEXITY_LEVELS, DISCLAIMER_TEXT, 
  BOUNDARY_STATEMENT, COMMON_OBJECTIONS, RESPONSE_TIPS
} from './constants';
import { useVoice } from './hooks/useVoice';
import { courtroomAI } from './services/gemini';
import ReactMarkdown from 'react-markdown';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export default function App() {
  const [state, setState] = useState<SimulationState>({
    phase: 'orientation',
    courtLevel: 'Superior',
    location: '',
    userProfile: null,
    caseBasics: null,
    prepReport: null,
    transcript: [],
    currentSpeakerId: null,
    isRecording: false,
    isVoiceEnabled: true,
    playbackSpeed: 1.0,
    scores: null
  });

  const [showDisclaimer, setShowDisclaimer] = useState(true);
  const [activeTab, setActiveTab] = useState<'courtroom' | 'transcript' | 'practice' | 'settings'>('courtroom');
  const [userInput, setUserInput] = useState('');
  const [isDeliberating, setIsDeliberating] = useState(false);
  const [showCoach, setShowCoach] = useState(true);
  const [showMap, setShowMap] = useState(true);
  const [showObjections, setShowObjections] = useState(false);

  const { 
    isSupported, isRecording, transcript: voiceTranscript, 
    isSpeaking, startRecording, stopRecording, speak, cancelSpeech 
  } = useVoice();

  const transcriptEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (voiceTranscript) {
      setUserInput(voiceTranscript);
    }
  }, [voiceTranscript]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [state.transcript]);

  const addTranscriptEntry = useCallback((entry: Omit<TranscriptEntry, 'id' | 'timestamp'>) => {
    const newEntry: TranscriptEntry = {
      ...entry,
      id: Math.random().toString(36).substring(7),
      timestamp: Date.now()
    };
    setState(prev => ({
      ...prev,
      transcript: [...prev.transcript, newEntry]
    }));
    return newEntry;
  }, []);

  const playPCM = useCallback((base64Data: string, sampleRate: number = 24000) => {
    try {
      const binaryString = atob(base64Data);
      const len = binaryString.length;
      const bytes = new Int16Array(len / 2);
      for (let i = 0; i < len; i += 2) {
        // Assume little-endian PCM
        bytes[i / 2] = (binaryString.charCodeAt(i + 1) << 8) | binaryString.charCodeAt(i);
      }

      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const audioBuffer = audioCtx.createBuffer(1, bytes.length, sampleRate);
      const channelData = audioBuffer.getChannelData(0);

      for (let i = 0; i < bytes.length; i++) {
        // Normalize to [-1.0, 1.0]
        channelData[i] = bytes[i] / 32768;
      }

      const source = audioCtx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(audioCtx.destination);
      source.start();
    } catch (err) {
      console.error("Error playing PCM audio:", err);
    }
  }, []);

  const handleSpeak = useCallback(async (text: string, speakerId: Speaker['id']) => {
    if (!state.isVoiceEnabled) return;

    // For judge and clerk, use natural AI voices
    if (speakerId === 'judge' || speakerId === 'clerk') {
      try {
        const voiceName = speakerId === 'judge' ? 'Zephyr' : 'Kore';
        const base64Audio = await courtroomAI.generateSpeech(text, voiceName);
        if (base64Audio) {
          playPCM(base64Audio);
          return;
        }
      } catch (error) {
        console.error("AI Speech failed, falling back to browser TTS:", error);
      }
    }

    // Fallback to browser TTS for other speakers or if AI speech fails
    speak(text, speakerId, state.playbackSpeed);
  }, [state.isVoiceEnabled, state.playbackSpeed, speak, playPCM]);

  const handleAIStep = async (input: string) => {
    if (!input.trim()) return;
    
    setIsDeliberating(true);
    addTranscriptEntry({ speakerId: 'user', text: input, type: 'speech' });
    setUserInput('');
    stopRecording();

    try {
      const aiResponse = await courtroomAI.getResponse(state, input);
      
      setIsDeliberating(false);
      
      // Handle ruling if any
      if (aiResponse.ruling) {
        addTranscriptEntry({ 
          speakerId: 'judge', 
          text: aiResponse.ruling, 
          type: 'ruling' 
        });
        handleSpeak(aiResponse.ruling, 'judge');
      }

      // Main response
      addTranscriptEntry({ 
        speakerId: aiResponse.speakerId, 
        text: aiResponse.text, 
        type: 'speech' 
      });
      handleSpeak(aiResponse.text, aiResponse.speakerId);

      // Coaching
      if (aiResponse.coaching) {
        addTranscriptEntry({ 
          speakerId: 'coach', 
          text: aiResponse.coaching, 
          type: 'coaching',
          metadata: { alternativePhrasing: aiResponse.alternativePhrasing }
        });
        // Only speak coaching if explicitly opted in? Let's stick to text for now unless toggled.
      }

    } catch (error) {
      console.error(error);
      setIsDeliberating(false);
    }
  };

  const renderValue = (value: any) => {
    if (typeof value === 'object' && value !== null) {
      if (value.appellant && value.respondent) {
        return `${value.appellant} v. ${value.respondent}`;
      }
      return JSON.stringify(value);
    }
    return value;
  };

  const startSimulation = async () => {
    setState(prev => ({ ...prev, phase: 'courtroom' }));
    
    // Initial Clerk Call
    const partiesText = renderValue(state.caseBasics?.parties);
    const clerkText = `All rise. Department ${Math.floor(Math.random() * 100)} of the ${state.location} ${state.courtLevel} Court is now in session, the Honorable Judge presiding. Calling the case of ${partiesText || 'People v. Doe'}. Counsel, please state your appearances.`;
    
    addTranscriptEntry({ speakerId: 'clerk', text: clerkText, type: 'speech' });
    handleSpeak(clerkText, 'clerk');
  };

  // Views
  const renderOrientation = () => (
    <div className="max-w-2xl mx-auto space-y-8 p-12 wood-grain gold-trim rounded-2xl shadow-2xl relative overflow-hidden">
      <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-gold to-transparent opacity-50" />
      <div className="text-center space-y-6 relative z-10">
        <div className="w-24 h-24 mx-auto bg-gold/10 rounded-full flex items-center justify-center border border-gold/30 shadow-inner">
          <Scale className="w-12 h-12 text-gold animate-pulse" />
        </div>
        <div className="space-y-2">
          <h1 className="text-5xl font-serif font-bold text-white tracking-tighter">CALCOURT</h1>
          <p className="text-gold/80 font-bold uppercase tracking-[0.4em] text-[10px]">Official Simulation Environment</p>
        </div>
        <div className="h-px w-32 mx-auto bg-gradient-to-r from-transparent via-gold/50 to-transparent" />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <button 
          onClick={() => setState(prev => ({ ...prev, courtLevel: 'Superior' }))}
          className={cn(
            "p-6 rounded-xl border transition-all text-left space-y-2",
            state.courtLevel === 'Superior' ? "bg-amber-500/20 border-amber-500 text-white" : "bg-white/5 border-white/10 text-gray-400 hover:bg-white/10"
          )}
        >
          <h3 className="font-bold">Superior Court</h3>
          <p className="text-sm opacity-70">Trial-level motion practice, evidentiary hearings, and local rules.</p>
        </button>
        <button 
          onClick={() => setState(prev => ({ ...prev, courtLevel: 'Appellate' }))}
          className={cn(
            "p-6 rounded-xl border transition-all text-left space-y-2",
            state.courtLevel === 'Appellate' ? "bg-amber-500/20 border-amber-500 text-white" : "bg-white/5 border-white/10 text-gray-400 hover:bg-white/10"
          )}
        >
          <h3 className="font-bold">Court of Appeal</h3>
          <p className="text-sm opacity-70">Appellate arguments, standard of review, and record-bound focus.</p>
        </button>
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium text-gray-400">Jurisdiction</label>
        <select 
          className="w-full bg-white/5 border border-white/10 rounded-lg p-3 text-white outline-none focus:ring-2 focus:ring-amber-500"
          value={state.location}
          onChange={(e) => setState(prev => ({ ...prev, location: e.target.value }))}
        >
          <option value="" disabled>Select County or District</option>
          {(state.courtLevel === 'Superior' ? CA_COUNTIES : APPELLATE_DISTRICTS).map(loc => (
            <option key={loc} value={loc} className="bg-slate-900">{loc}</option>
          ))}
        </select>
      </div>

      <button 
        disabled={!state.location}
        onClick={() => setState(prev => ({ ...prev, phase: 'intake' }))}
        className="w-full py-4 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2"
      >
        Continue to Intake <ChevronRight className="w-5 h-5" />
      </button>
    </div>
  );

  const renderIntake = () => (
    <div className="max-w-4xl mx-auto space-y-8 p-8 wood-grain gold-trim rounded-2xl shadow-2xl">
      <div className="flex items-center gap-4 border-b border-white/10 pb-4">
        <FileText className="w-8 h-8 text-amber-500" />
        <h2 className="text-2xl font-serif font-bold text-white">Session Intake</h2>
      </div>

      <div className="grid grid-cols-2 gap-8">
        <div className="space-y-6">
          <h3 className="text-lg font-bold text-white/80">User Profile</h3>
          <div className="space-y-4">
            <div>
              <label className="text-xs uppercase tracking-wider text-gray-500 font-bold">Role</label>
              <select 
                className="w-full bg-white/5 border border-white/10 rounded-lg p-2 text-white mt-1"
                onChange={(e) => setState(prev => ({ ...prev, userProfile: { ...prev.userProfile!, role: e.target.value as any } }))}
              >
                <option value="Attorney">Practicing Attorney</option>
                <option value="Student">Law Student</option>
                <option value="Litigant">Self-Represented Litigant</option>
              </select>
            </div>
            <div>
              <label className="text-xs uppercase tracking-wider text-gray-500 font-bold">Complexity</label>
              <div className="flex gap-2 mt-1">
                {COMPLEXITY_LEVELS.map(lvl => (
                  <button 
                    key={lvl}
                    onClick={() => setState(prev => ({ ...prev, userProfile: { ...prev.userProfile!, complexity: lvl as any } }))}
                    className={cn(
                      "flex-1 py-2 text-xs rounded border transition-all",
                      state.userProfile?.complexity === lvl ? "bg-amber-500 border-amber-500 text-white" : "border-white/10 text-gray-400 hover:bg-white/5"
                    )}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <h3 className="text-lg font-bold text-white/80">Scenario</h3>
          <div className="space-y-4">
            <div>
              <label className="text-xs uppercase tracking-wider text-gray-500 font-bold">Type</label>
              <select 
                className="w-full bg-white/5 border border-white/10 rounded-lg p-2 text-white mt-1"
                onChange={(e) => setState(prev => ({ ...prev, userProfile: { ...prev.userProfile!, scenarioType: e.target.value as any } }))}
              >
                {SCENARIO_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs uppercase tracking-wider text-gray-500 font-bold">Your Specific Arguments (Optional)</label>
              <textarea 
                className="w-full bg-white/5 border border-white/10 rounded-lg p-2 text-white mt-1 min-h-[100px] resize-none"
                placeholder="Describe the specific arguments you plan to make..."
                onChange={(e) => setState(prev => ({ 
                  ...prev, 
                  caseBasics: prev.caseBasics ? { ...prev.caseBasics, userArguments: e.target.value } : { 
                    parties: '', court: '', posture: '', orderChallenged: '', facts: [], legalIssues: [], requestedRelief: '', userArguments: e.target.value 
                  } 
                }))}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="pt-8 flex gap-4">
        <button 
          onClick={() => setState(prev => ({ ...prev, phase: 'orientation' }))}
          className="flex-1 py-3 border border-white/10 text-white rounded-xl hover:bg-white/5 transition-colors"
        >
          Back
        </button>
        <button 
          onClick={async () => {
            setIsDeliberating(true);
            const scenario = await courtroomAI.generateScenario(state.courtLevel, state.location, state.userProfile, state.caseBasics?.userArguments);
            const updatedScenario = { ...scenario, userArguments: state.caseBasics?.userArguments };
            const prepReport = await courtroomAI.generatePrepReport(updatedScenario);
            setState(prev => ({ 
              ...prev, 
              caseBasics: updatedScenario, 
              prepReport,
              phase: 'briefing' 
            }));
            setIsDeliberating(false);
          }}
          className="flex-[2] py-3 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2"
        >
          {isDeliberating ? "Generating Scenario & Prep Report..." : "Generate Scenario & Prep Report"} <Play className="w-5 h-5" />
        </button>
      </div>
    </div>
  );

  const renderBriefing = () => (
    <div className="max-w-5xl mx-auto space-y-8 p-10 wood-grain gold-trim rounded-2xl shadow-2xl">
      <div className="flex items-center justify-between border-b border-gold/20 pb-6">
        <div className="flex items-center gap-4">
          <div className="p-3 bg-gold/10 rounded-full border border-gold/20">
            <Info className="w-8 h-8 text-gold" />
          </div>
          <div>
            <h2 className="text-3xl font-serif font-bold text-white tracking-tight">Pre-Session Briefing</h2>
            <p className="text-[10px] text-gold/60 uppercase font-bold tracking-widest">Review Case Record & Strategy</p>
          </div>
        </div>
        <span className="px-4 py-1.5 bg-gold/10 border border-gold/30 text-gold rounded-full text-[10px] font-bold uppercase tracking-[0.2em]">
          {state.courtLevel} Court
        </span>
      </div>

      <div className="grid grid-cols-3 gap-6">
        <div className="col-span-2 space-y-6">
          <div className="bg-white/5 p-6 rounded-xl border border-white/10 space-y-4">
            <h3 className="text-amber-500 font-bold uppercase text-xs tracking-widest">Case Summary</h3>
            <div className="space-y-4 text-gray-300">
              <p><strong className="text-white">Parties:</strong> {renderValue(state.caseBasics?.parties)}</p>
              <p><strong className="text-white">Posture:</strong> {renderValue(state.caseBasics?.posture)}</p>
              <p><strong className="text-white">Facts:</strong></p>
              <ul className="list-disc list-inside space-y-1 text-sm">
                {state.caseBasics?.facts?.map((f, i) => <li key={i}>{f}</li>)}
              </ul>
            </div>
          </div>
        </div>
        
        <div className="space-y-6">
          <div className="bg-amber-500/10 p-6 rounded-xl border border-amber-500/30 space-y-4">
            <h3 className="text-amber-500 font-bold uppercase text-xs tracking-widest">Argument Map</h3>
            <div className="space-y-4 text-sm">
              <div>
                <p className="text-white font-bold">Issue</p>
                <p className="text-gray-400">{state.caseBasics?.legalIssues?.[0] || 'No issues identified'}</p>
              </div>
              <div>
                <p className="text-white font-bold">Standard</p>
                <p className="text-gray-400">{renderValue(state.caseBasics?.standardOfReview) || 'Abuse of Discretion'}</p>
              </div>
              <div>
                <p className="text-white font-bold">Relief</p>
                <p className="text-gray-400">{renderValue(state.caseBasics?.requestedRelief)}</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Prep Report Section */}
      {state.prepReport && (
        <div className="bg-white/5 border border-white/10 rounded-xl p-6 space-y-6">
          <h3 className="text-xl font-serif text-amber-500 flex items-center gap-2">
            <ShieldCheck className="w-6 h-6" /> Prep Report: Strategic Analysis
          </h3>
          <div className="grid md:grid-cols-3 gap-6">
            <div className="space-y-4">
              <h4 className="text-sm font-bold uppercase tracking-widest text-gray-400 flex items-center gap-2">
                <div className="w-2 h-2 bg-amber-500 rounded-full" /> Opposing Arguments
              </h4>
              <div className="space-y-4">
                {state.prepReport.opposingArguments?.map((item, i) => (
                  <div key={i} className="bg-white/5 p-3 rounded-lg border border-white/5">
                    <p className="text-sm text-white font-medium mb-2">{item.argument}</p>
                    <div className="pl-3 border-l-2 border-amber-500/30">
                      <p className="text-[10px] text-amber-500 font-bold uppercase mb-1">Strategy</p>
                      <p className="text-xs text-gray-400 italic">{item.strategy}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="space-y-4">
              <h4 className="text-sm font-bold uppercase tracking-widest text-gray-400 flex items-center gap-2">
                <div className="w-2 h-2 bg-red-500 rounded-full" /> Potential Objections
              </h4>
              <div className="space-y-4">
                {state.prepReport.potentialObjections?.map((item, i) => (
                  <div key={i} className="bg-white/5 p-3 rounded-lg border border-white/5">
                    <p className="text-sm text-white font-medium mb-2">{item.objection}</p>
                    <div className="pl-3 border-l-2 border-red-500/30">
                      <p className="text-[10px] text-red-500 font-bold uppercase mb-1">Response</p>
                      <p className="text-xs text-gray-400 italic">{item.response}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="space-y-4">
              <h4 className="text-sm font-bold uppercase tracking-widest text-gray-400 flex items-center gap-2">
                <div className="w-2 h-2 bg-blue-500 rounded-full" /> Judicial Scrutiny
              </h4>
              <div className="space-y-4">
                {state.prepReport.judgeQuestions?.map((item, i) => (
                  <div key={i} className="bg-white/5 p-3 rounded-lg border border-white/5">
                    <p className="text-sm text-white font-medium mb-2">{item.question}</p>
                    <div className="pl-3 border-l-2 border-blue-500/30">
                      <p className="text-[10px] text-blue-500 font-bold uppercase mb-1">Tip</p>
                      <p className="text-xs text-gray-400 italic">{item.tip}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <button 
        onClick={startSimulation}
        className="w-full py-4 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2 text-lg"
      >
        Enter Courtroom <Scale className="w-6 h-6" />
      </button>
    </div>
  );

  const renderCourtroom = () => (
    <div className="h-full flex flex-col gap-4 courtroom-bg p-4 rounded-2xl">
      {/* Header Info */}
      <div className="wood-grain gold-trim p-4 rounded-xl flex items-center justify-between shadow-2xl">
        <div className="flex items-center gap-4">
          <div className="p-2 bg-gold/20 rounded-lg">
            <Gavel className="w-6 h-6 text-gold" />
          </div>
          <div>
            <h2 className="text-white font-serif font-bold text-lg tracking-tight">{renderValue(state.caseBasics?.parties)}</h2>
            <p className="text-[10px] text-gold/70 uppercase font-bold tracking-[0.2em]">{state.location} {state.courtLevel} Court • Dept {Math.floor(Math.random() * 100)}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button 
            onClick={() => setState(prev => ({ ...prev, isVoiceEnabled: !prev.isVoiceEnabled }))}
            className={cn("p-2 rounded-lg transition-colors", state.isVoiceEnabled ? "text-gold bg-gold/10" : "text-gray-500 bg-white/5")}
          >
            {state.isVoiceEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
          </button>
          <button 
            onClick={() => setShowCoach(!showCoach)}
            className={cn("px-3 py-1.5 rounded-lg text-xs font-bold transition-colors relative", showCoach ? "bg-gold text-white" : "bg-white/5 text-gray-500")}
          >
            COACH {showCoach ? 'ON' : 'OFF'}
            {state.prepReport && (
              <span className="absolute -top-1 -right-1 w-2 h-2 bg-red-500 rounded-full animate-ping" />
            )}
          </button>
        </div>
      </div>

      {/* Strategic HUD */}
      {state.prepReport && (
        <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
          {state.prepReport.potentialObjections.map((obj, i) => (
            <div key={i} className="group relative flex-shrink-0">
              <div className="flex items-center gap-2 px-3 py-1.5 bg-red-500/10 border border-red-500/20 rounded-full cursor-help hover:bg-red-500/20 transition-all">
                <ShieldAlert className="w-3 h-3 text-red-500" />
                <span className="text-[10px] font-bold text-red-400 uppercase tracking-tight whitespace-nowrap">Hurdle {i+1}</span>
              </div>
              <div className="absolute top-full left-0 mt-2 w-64 p-3 bg-slate-900 border border-red-500/30 rounded-xl shadow-2xl opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50">
                <p className="text-[10px] font-bold text-red-500 uppercase mb-1">Potential Objection</p>
                <p className="text-xs text-white font-medium mb-2">{obj.objection}</p>
                <div className="pt-2 border-t border-white/10">
                  <p className="text-[9px] font-bold text-gray-500 uppercase mb-1">Suggested Response</p>
                  <p className="text-[11px] text-gray-400 italic leading-snug">{obj.response}</p>
                </div>
              </div>
            </div>
          ))}
          {state.prepReport.judgeQuestions.map((q, i) => (
            <div key={i} className="group relative flex-shrink-0">
              <div className="flex items-center gap-2 px-3 py-1.5 bg-blue-500/10 border border-blue-500/20 rounded-full cursor-help hover:bg-blue-500/20 transition-all">
                <HelpCircle className="w-3 h-3 text-blue-500" />
                <span className="text-[10px] font-bold text-blue-400 uppercase tracking-tight whitespace-nowrap">Scrutiny {i+1}</span>
              </div>
              <div className="absolute top-full left-0 mt-2 w-64 p-3 bg-slate-900 border border-blue-500/30 rounded-xl shadow-2xl opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50">
                <p className="text-[10px] font-bold text-blue-500 uppercase mb-1">Judicial Question</p>
                <p className="text-xs text-white font-medium mb-2">{q.question}</p>
                <div className="pt-2 border-t border-white/10">
                  <p className="text-[9px] font-bold text-gray-500 uppercase mb-1">Preparation Tip</p>
                  <p className="text-[11px] text-gray-400 italic leading-snug">{q.tip}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex-1 flex gap-4 min-h-0">
        {/* Left: Argument Map */}
        <AnimatePresence>
          {showMap && (
            <motion.div 
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="w-64 wood-grain gold-trim rounded-xl p-4 overflow-y-auto hidden lg:block shadow-xl"
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xs font-bold text-gold uppercase tracking-widest">Argument Map</h3>
                {state.prepReport && (
                  <div className="flex items-center gap-1 px-1.5 py-0.5 bg-red-500/10 border border-red-500/20 rounded text-[8px] text-red-500 font-bold animate-pulse">
                    <ShieldAlert className="w-2 h-2" /> STRATEGIC ALERTS
                  </div>
                )}
              </div>
              <div className="space-y-6 text-sm">
                {state.caseBasics?.legalIssues?.map((issue, i) => (
                  <div key={i} className="space-y-1">
                    <p className="text-white font-bold">Issue {i+1}</p>
                    <p className="text-gray-400 text-xs leading-relaxed">{issue}</p>
                  </div>
                ))}
                <div className="pt-4 border-t border-white/10">
                  <p className="text-white font-bold mb-1">Standard</p>
                  <p className="text-gray-400 text-xs">{renderValue(state.caseBasics?.standardOfReview) || 'De Novo'}</p>
                </div>

                {state.prepReport && (
                  <div className="pt-4 border-t border-white/10 space-y-4">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="w-3 h-3 text-red-500" />
                      <h3 className="text-[10px] font-bold text-red-500 uppercase tracking-widest">Strategic Cues</h3>
                    </div>
                    <div className="space-y-3">
                      <p className="text-[9px] text-gray-500 uppercase font-bold tracking-tighter">Potential Hurdles</p>
                      {state.prepReport.potentialObjections.map((obj, i) => (
                        <div key={i} className="group relative">
                          <div className="flex items-start gap-2 p-2 bg-red-500/5 border border-red-500/10 rounded-lg hover:bg-red-500/10 transition-colors cursor-help">
                            <AlertCircle className="w-3 h-3 text-red-500/50 mt-0.5" />
                            <p className="text-[10px] text-gray-300 leading-tight">{obj.objection}</p>
                          </div>
                          <div className="absolute left-full ml-2 top-0 w-48 p-2 bg-slate-900 border border-red-500/30 rounded-lg shadow-2xl opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50">
                            <p className="text-[9px] font-bold text-red-500 uppercase mb-1">Suggested Response</p>
                            <p className="text-[10px] text-gray-400 italic leading-snug">{obj.response}</p>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-3">
                      <p className="text-[9px] text-gray-500 uppercase font-bold tracking-tighter">Judicial Scrutiny</p>
                      {state.prepReport.judgeQuestions.map((q, i) => (
                        <div key={i} className="group relative">
                          <div className="flex items-start gap-2 p-2 bg-blue-500/5 border border-blue-500/10 rounded-lg hover:bg-blue-500/10 transition-colors cursor-help">
                            <HelpCircle className="w-3 h-3 text-blue-500/50 mt-0.5" />
                            <p className="text-[10px] text-gray-300 leading-tight">{q.question}</p>
                          </div>
                          <div className="absolute left-full ml-2 top-0 w-48 p-2 bg-slate-900 border border-blue-500/30 rounded-lg shadow-2xl opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50">
                            <p className="text-[9px] font-bold text-blue-500 uppercase mb-1">Preparation Tip</p>
                            <p className="text-[10px] text-gray-400 italic leading-snug">{q.tip}</p>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-3">
                      <p className="text-[9px] text-gray-500 uppercase font-bold tracking-tighter">Common Objections</p>
                      <div className="flex flex-wrap gap-1">
                        {COMMON_OBJECTIONS.slice(0, 6).map((obj) => (
                          <button
                            key={obj.label}
                            onClick={() => handleAIStep(`Objection, your Honor. ${obj.label}. ${obj.code}.`)}
                            className="px-1.5 py-0.5 bg-white/5 border border-white/10 rounded text-[8px] text-gray-400 hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/30 transition-colors"
                            title={`${obj.code}: ${obj.description}`}
                          >
                            {obj.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Center: Transcript & Input */}
        <div className="flex-1 flex flex-col gap-4 min-w-0">
          <div className="flex-1 bg-black/40 backdrop-blur-sm border border-white/5 rounded-xl overflow-y-auto p-6 space-y-6 font-mono text-sm relative shadow-inner">
            {state.transcript.map((entry) => (
              <div key={entry.id} className={cn(
                "flex flex-col gap-1",
                entry.speakerId === 'user' ? "items-end" : "items-start"
              )}>
                <div className="flex items-center gap-2 mb-1">
                  <span className={cn("text-[10px] font-bold uppercase tracking-tighter", SPEAKERS[entry.speakerId].color)}>
                    {SPEAKERS[entry.speakerId].name}
                  </span>
                  <span className="text-[10px] text-gray-600">{new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
                <div className={cn(
                  "max-w-[85%] p-4 rounded-2xl border",
                  entry.speakerId === 'user' ? "bg-emerald-900/20 border-emerald-500/30 text-emerald-100 rounded-tr-none" : 
                  entry.speakerId === 'coach' ? "bg-amber-900/20 border-amber-500/30 text-amber-100 italic rounded-tl-none" :
                  entry.speakerId === 'judge' ? "bg-blue-900/20 border-blue-500/30 text-blue-100 rounded-tl-none" :
                  "bg-white/5 border-white/10 text-gray-200 rounded-tl-none"
                )}>
                  <ReactMarkdown>{entry.text}</ReactMarkdown>
                </div>
              </div>
            ))}
            {isDeliberating && (
              <div className="flex items-center gap-2 text-gray-500 italic animate-pulse">
                <Gavel className="w-4 h-4" />
                <span>The Court is deliberating...</span>
              </div>
            )}
            <div ref={transcriptEndRef} />
          </div>

          {/* Input Area */}
          <div className="wood-grain gold-trim p-4 rounded-xl space-y-4 relative shadow-2xl">
            <div className="flex gap-2 relative">
              <div className="relative">
                <button 
                  onClick={() => setShowObjections(!showObjections)}
                  className={cn(
                    "px-4 py-2 border rounded-lg text-xs font-bold transition-colors flex items-center gap-2",
                    showObjections ? "bg-red-500 text-white border-red-400" : "bg-red-900/40 border-red-500/50 text-red-500 hover:bg-red-900/60"
                  )}
                >
                  <ShieldAlert className="w-4 h-4" /> OBJECTION CUES
                </button>
                
                <AnimatePresence>
                  {showObjections && (
                    <motion.div 
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 10 }}
                      className="absolute bottom-full left-0 mb-2 w-64 bg-slate-900 border border-red-500/30 rounded-xl shadow-2xl p-2 z-50 max-h-80 overflow-y-auto"
                    >
                      <div className="p-2 border-b border-white/10 mb-2">
                        <p className="text-[10px] font-bold text-red-500 uppercase tracking-widest">Common California Objections</p>
                      </div>
                      {COMMON_OBJECTIONS.map((obj) => (
                        <button
                          key={obj.label}
                          onClick={() => {
                            handleAIStep(`Objection, your Honor. ${obj.label}. ${obj.code}.`);
                            setShowObjections(false);
                          }}
                          className="w-full text-left p-2 hover:bg-red-500/10 rounded-lg transition-colors group"
                        >
                          <div className="flex justify-between items-center">
                            <span className="text-sm font-bold text-white group-hover:text-red-400">{obj.label}</span>
                            <span className="text-[9px] text-gray-500">{obj.code}</span>
                          </div>
                          <p className="text-[10px] text-gray-400 leading-tight mt-1">{obj.description}</p>
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <div className="relative">
                <select 
                  className="px-4 py-2 bg-blue-900/40 border border-blue-500/50 text-blue-500 rounded-lg text-xs font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-all appearance-none pr-10 cursor-pointer hover:bg-blue-900/60"
                  onChange={(e) => {
                    if (e.target.value) {
                      setUserInput(e.target.value);
                      e.target.value = ""; // Reset selection
                    }
                  }}
                >
                  <option value="" className="bg-slate-900">RESPONSE TIPS</option>
                  {Object.entries(RESPONSE_TIPS).map(([category, tips]) => (
                    <optgroup key={category} label={category === 'objection' ? 'RESPONDING TO OBJECTION' : category === 'judge' ? 'RESPONDING TO JUDGE' : 'GENERAL'} className="bg-slate-900 text-gray-500 text-[10px]">
                      {tips.map((tip) => (
                        <option key={tip.label} value={tip.text} className="bg-slate-900 text-white text-xs">
                          {tip.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-blue-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              <button 
                onClick={() => handleAIStep("Request clarification, your Honor.")}
                className="px-4 py-2 bg-gray-800 border border-gray-600 text-gray-400 rounded-lg text-xs font-bold hover:bg-gray-700 transition-colors"
              >
                CLARIFY
              </button>
              <button 
                onClick={() => handleAIStep("I concede that point, your Honor.")}
                className="px-4 py-2 bg-gray-800 border border-gray-600 text-gray-400 rounded-lg text-xs font-bold hover:bg-gray-700 transition-colors"
              >
                CONCEDE
              </button>
            </div>

            {/* Quick Objection Bar */}
            <div className="flex gap-2 mb-2 overflow-x-auto no-scrollbar py-1">
              <p className="text-[9px] font-bold text-gray-500 uppercase tracking-widest flex items-center gap-1 border-r border-white/10 pr-2">
                <ShieldAlert className="w-3 h-3" /> Quick Objections
              </p>
              {COMMON_OBJECTIONS.slice(0, 8).map((obj) => (
                <button
                  key={obj.label}
                  onClick={() => handleAIStep(`Objection, your Honor. ${obj.label}. ${obj.code}.`)}
                  className="px-2 py-1 bg-red-500/5 border border-red-500/20 rounded-lg text-[10px] text-red-400 hover:bg-red-500/20 transition-all whitespace-nowrap"
                  title={obj.description}
                >
                  {obj.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <textarea 
                value={userInput}
                onChange={(e) => setUserInput(e.target.value)}
                placeholder="Speak or type your argument..."
                className="w-full bg-white/5 border border-white/10 rounded-xl p-4 pr-32 text-white outline-none focus:ring-2 focus:ring-amber-500 min-h-[100px] resize-none"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleAIStep(userInput);
                  }
                }}
              />
              <div className="absolute bottom-4 right-4 flex items-center gap-2">
                <button 
                  onClick={isRecording ? stopRecording : startRecording}
                  className={cn(
                    "p-3 rounded-full transition-all relative group",
                    isRecording ? "bg-red-500 text-white animate-pulse" : "bg-amber-500 text-white hover:bg-amber-400"
                  )}
                >
                  {isRecording ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
                  {isRecording && (
                    <span className="absolute -top-10 left-1/2 -translate-x-1/2 bg-red-500 text-white text-[10px] px-2 py-1 rounded whitespace-nowrap">
                      RECORDING...
                    </span>
                  )}
                </button>
                <button 
                  onClick={() => handleAIStep(userInput)}
                  disabled={!userInput.trim() || isDeliberating}
                  className="p-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-full transition-all"
                >
                  <Send className="w-6 h-6" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Coach Panel */}
        <AnimatePresence>
          {showCoach && (
            <motion.div 
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="w-80 wood-grain gold-trim rounded-xl p-4 overflow-y-auto hidden xl:block shadow-xl"
            >
              <div className="flex items-center gap-2 mb-4">
                <Info className="w-4 h-4 text-gold" />
                <h3 className="text-xs font-bold text-gold uppercase tracking-widest">Precision Coaching</h3>
              </div>
              <div className="space-y-6">
                {state.transcript.filter(t => t.speakerId === 'coach').slice(-3).reverse().map((coachEntry, i) => (
                  <div key={i} className="bg-amber-500/5 border border-amber-500/10 p-4 rounded-lg space-y-3">
                    <div className="text-amber-100 text-xs leading-relaxed italic">
                      <ReactMarkdown>{coachEntry.text}</ReactMarkdown>
                    </div>
                    {coachEntry.metadata?.alternativePhrasing && (
                      <div className="pt-2 border-t border-amber-500/10">
                        <p className="text-[10px] text-amber-500 font-bold uppercase mb-1">Alternative Formulation</p>
                        <p className="text-[11px] text-amber-200/70">"{coachEntry.metadata.alternativePhrasing}"</p>
                      </div>
                    )}
                  </div>
                ))}
                {state.transcript.filter(t => t.speakerId === 'coach').length === 0 && (
                  <p className="text-gray-500 text-xs italic text-center py-8">Coaching insights will appear here as you argue.</p>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );

  const renderTranscript = () => (
    <div className="h-full flex flex-col gap-4">
      <div className="bg-slate-900/80 backdrop-blur border border-white/10 p-4 rounded-xl flex items-center justify-between">
        <h2 className="text-xl font-serif font-bold text-white">Full Session Transcript</h2>
        <div className="flex gap-2">
          <button className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-white rounded-lg text-sm transition-colors">
            <Copy className="w-4 h-4" /> Copy
          </button>
          <button className="flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-sm transition-colors">
            <Download className="w-4 h-4" /> Download .txt
          </button>
        </div>
      </div>
      <div className="flex-1 bg-slate-900/30 border border-white/10 rounded-xl overflow-y-auto p-8 space-y-8">
        {state.transcript.map((entry) => (
          <div key={entry.id} className="grid grid-cols-[120px_1fr] gap-8 border-b border-white/5 pb-8 last:border-0">
            <div className="space-y-1">
              <p className={cn("text-xs font-bold uppercase tracking-widest", SPEAKERS[entry.speakerId].color)}>
                {SPEAKERS[entry.speakerId].name}
              </p>
              <p className="text-[10px] text-gray-600">{new Date(entry.timestamp).toLocaleTimeString()}</p>
              <span className="inline-block px-2 py-0.5 bg-white/5 text-gray-500 rounded text-[9px] uppercase font-bold">
                {entry.type}
              </span>
            </div>
            <div className="text-gray-300 font-mono text-sm leading-relaxed">
              <ReactMarkdown>{entry.text}</ReactMarkdown>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  const renderPracticePlan = () => (
    <div className="h-full overflow-y-auto space-y-8 pb-8">
      <div className="bg-slate-900/80 backdrop-blur border border-white/10 p-8 rounded-xl space-y-8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <BarChart3 className="w-8 h-8 text-amber-500" />
            <h2 className="text-2xl font-serif font-bold text-white">Performance Analytics</h2>
          </div>
          <button 
            onClick={async () => {
              setIsDeliberating(true);
              const scores = await courtroomAI.getFinalScore(state);
              setState(prev => ({ ...prev, scores }));
              setIsDeliberating(false);
            }}
            className="px-6 py-2 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-lg transition-colors"
          >
            {isDeliberating ? 'Calculating...' : 'Generate Final Report'}
          </button>
        </div>

        {state.scores ? (
          <div className="grid grid-cols-2 gap-12">
            <div className="space-y-6">
              <h3 className="text-amber-500 font-bold uppercase text-xs tracking-widest">Scoring Rubric</h3>
              <div className="space-y-4">
                {Object.entries(state.scores).filter(([k]) => typeof state.scores?.[k as keyof ScoringRubric] === 'number').map(([key, val]) => (
                  <div key={key} className="space-y-2">
                    <div className="flex justify-between text-xs">
                      <span className="text-gray-400 capitalize">{key.replace(/([A-Z])/g, ' $1')}</span>
                      <span className="text-white font-bold">{val as number}/10</span>
                    </div>
                    <div className="h-2 bg-white/5 rounded-full overflow-hidden">
                      <motion.div 
                        initial={{ width: 0 }}
                        animate={{ width: `${(val as number) * 10}%` }}
                        className="h-full bg-amber-500"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="space-y-8">
              <div className="bg-emerald-500/10 border border-emerald-500/20 p-6 rounded-xl space-y-4">
                <div className="flex items-center gap-2 text-emerald-500">
                  <CheckCircle2 className="w-5 h-5" />
                  <h4 className="font-bold uppercase text-xs tracking-widest">Key Strengths</h4>
                </div>
                <ul className="text-sm text-emerald-100/80 space-y-2 list-disc list-inside">
                  <li>Strong articulation of the standard of review.</li>
                  <li>Effective handling of the foundation objection.</li>
                  <li>Clear, logical roadmap presented at opening.</li>
                </ul>
              </div>
              <div className="bg-red-500/10 border border-red-500/20 p-6 rounded-xl space-y-4">
                <div className="flex items-center gap-2 text-red-500">
                  <XCircle className="w-5 h-5" />
                  <h4 className="font-bold uppercase text-xs tracking-widest">Prioritized Improvements</h4>
                </div>
                <ul className="text-sm text-red-100/80 space-y-2 list-disc list-inside">
                  <li>Avoid vague "fairness" arguments; cite specific authority.</li>
                  <li>Improve record citations during bench questioning.</li>
                  <li>Maintain composure when interrupted by the Court.</li>
                </ul>
              </div>
            </div>
          </div>
        ) : (
          <div className="py-20 text-center space-y-4">
            <BarChart3 className="w-16 h-16 mx-auto text-gray-700" />
            <p className="text-gray-500">Complete your argument to see your performance metrics.</p>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-gray-200 flex flex-col font-sans selection:bg-amber-500/30">
      {/* Disclaimer Modal */}
      <AnimatePresence>
        {showDisclaimer && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          >
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="max-w-xl w-full bg-slate-900 border border-white/10 rounded-2xl p-8 shadow-2xl space-y-6"
            >
              <div className="flex items-center gap-4 text-amber-500">
                <ShieldAlert className="w-10 h-10" />
                <h2 className="text-2xl font-serif font-bold">Mandatory Legal Disclaimer</h2>
              </div>
              <div className="space-y-4 text-gray-300 leading-relaxed">
                <p className="font-bold text-white">TRAINING SIMULATOR ONLY — NOT LEGAL ADVICE.</p>
                <p>This application is designed for educational and training purposes for legal professionals and students. It does not provide legal advice, nor does it create an attorney-client relationship.</p>
                <p>Verify all rules, statutes, and case law with current authorities. California legal procedures are complex and subject to change by jurisdiction and court level.</p>
              </div>
              <button 
                onClick={() => setShowDisclaimer(false)}
                className="w-full py-4 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl transition-colors"
              >
                I UNDERSTAND AND AGREE
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <main className="flex-1 flex flex-col max-w-7xl mx-auto w-full p-4 md:p-8 min-h-0">
        {state.phase === 'orientation' && renderOrientation()}
        {state.phase === 'intake' && renderIntake()}
        {state.phase === 'briefing' && renderBriefing()}
        
        {state.phase === 'courtroom' && (
          <div className="flex-1 flex flex-col min-h-0 gap-6">
            {/* Navigation Tabs */}
            <div className="flex gap-1 bg-white/5 p-1 rounded-xl w-fit self-center">
              {[
                { id: 'courtroom', icon: Scale, label: 'Live Courtroom' },
                { id: 'transcript', icon: FileText, label: 'Transcript' },
                { id: 'practice', icon: BarChart3, label: 'Practice Plan' },
                { id: 'settings', icon: Settings, label: 'Settings' }
              ].map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as any)}
                  className={cn(
                    "flex items-center gap-2 px-6 py-2 rounded-lg text-sm font-medium transition-all",
                    activeTab === tab.id ? "bg-amber-500 text-white shadow-lg" : "text-gray-400 hover:text-white hover:bg-white/5"
                  )}
                >
                  <tab.icon className="w-4 h-4" />
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex-1 min-h-0">
              {activeTab === 'courtroom' && renderCourtroom()}
              {activeTab === 'transcript' && renderTranscript()}
              {activeTab === 'practice' && renderPracticePlan()}
              {activeTab === 'settings' && (
                <div className="max-w-2xl mx-auto bg-slate-900/50 border border-white/10 rounded-xl p-8 space-y-8">
                  <h2 className="text-2xl font-serif font-bold text-white">Simulation Settings</h2>
                  <div className="space-y-6">
                    <div className="space-y-4">
                      <h3 className="text-xs font-bold text-amber-500 uppercase tracking-widest">Voice Profiles</h3>
                      {Object.values(SPEAKERS).map(s => (
                        <div key={s.id} className="flex items-center justify-between p-4 bg-white/5 rounded-lg border border-white/5">
                          <div className="flex items-center gap-3">
                            <div className={cn("w-2 h-2 rounded-full", s.color.replace('text', 'bg'))} />
                            <span className="text-sm font-bold text-white">{s.name}</span>
                          </div>
                          <div className="flex items-center gap-4">
                            <div className="flex flex-col gap-1">
                              <span className="text-[10px] text-gray-500 uppercase">Pitch</span>
                              <input type="range" min="0.5" max="1.5" step="0.1" defaultValue={s.voiceSettings.pitch} className="w-24 accent-amber-500" />
                            </div>
                            <div className="flex flex-col gap-1">
                              <span className="text-[10px] text-gray-500 uppercase">Rate</span>
                              <input type="range" min="0.5" max="1.5" step="0.1" defaultValue={s.voiceSettings.rate} className="w-24 accent-amber-500" />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Persistent Footer Disclaimer */}
      <footer className="bg-slate-950 border-t border-white/10 p-3 text-center">
        <p className="text-[10px] text-gray-500 uppercase tracking-widest leading-relaxed">
          {DISCLAIMER_TEXT}
        </p>
      </footer>
    </div>
  );
}
