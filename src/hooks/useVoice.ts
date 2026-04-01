import { useState, useEffect, useCallback, useRef } from 'react';
import { Speaker } from '../types';
import { SPEAKERS } from '../constants';

export function useVoice() {
  const [isSupported, setIsSupported] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [isSpeaking, setIsSpeaking] = useState(false);
  
  const recognitionRef = useRef<any>(null);
  const synthRef = useRef<SpeechSynthesis | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        recognitionRef.current = new SpeechRecognition();
        recognitionRef.current.continuous = true;
        recognitionRef.current.interimResults = true;
        recognitionRef.current.lang = 'en-US';
        setIsSupported(true);
      }
      synthRef.current = window.speechSynthesis;
    }
  }, []);

  const startRecording = useCallback(() => {
    if (recognitionRef.current) {
      setTranscript('');
      recognitionRef.current.onresult = (event: any) => {
        let interimTranscript = '';
        let finalTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const text = event.results[i]?.[0]?.transcript.toLowerCase().trim() || '';
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i]?.[0]?.transcript || '';
            
            // Check for stop commands
            if (text === 'stop' || text === 'done') {
              stopRecording();
              return;
            }
          } else {
            interimTranscript += event.results[i]?.[0]?.transcript || '';
          }
        }
        setTranscript(finalTranscript || interimTranscript);
      };
      recognitionRef.current.start();
      setIsRecording(true);
    }
  }, []);

  const stopRecording = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      setIsRecording(false);
    }
  }, []);

  const speak = useCallback((text: string, speakerId: keyof typeof SPEAKERS, speed: number = 1.0) => {
    if (!synthRef.current) return;
    
    // Cancel any ongoing speech
    synthRef.current.cancel();

    const speaker = SPEAKERS[speakerId];
    const utterance = new SpeechSynthesisUtterance(`${speaker.name}: ${text}`);
    
    // Try to find a good voice
    const voices = synthRef.current.getVoices();
    const preferredVoice = voices.find(v => v.lang.startsWith('en')) || voices?.[0];
    
    if (preferredVoice) {
      utterance.voice = preferredVoice;
    }
    utterance.pitch = speaker.voiceSettings.pitch;
    utterance.rate = speaker.voiceSettings.rate * speed;
    utterance.lang = speaker.voiceSettings.lang;

    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);

    synthRef.current.speak(utterance);
  }, []);

  const cancelSpeech = useCallback(() => {
    if (synthRef.current) {
      synthRef.current.cancel();
      setIsSpeaking(false);
    }
  }, []);

  return {
    isSupported,
    isRecording,
    transcript,
    isSpeaking,
    startRecording,
    stopRecording,
    speak,
    cancelSpeech
  };
}
