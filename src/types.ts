/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type CourtLevel = 'Superior' | 'Appellate';
export type UserRole = 'Attorney' | 'Student' | 'Litigant' | 'Paralegal';
export type Side = 'Appellant' | 'Respondent' | 'Petitioner' | 'Moving' | 'Opposing';
export type ScenarioType = 'Oral Argument' | 'Motion Hearing' | 'Evidentiary' | 'Settlement' | 'Appellate' | 'Demurrer' | 'Summary Judgment' | 'Suppression';
export type Complexity = 'Beginner' | 'Intermediate' | 'Advanced' | 'Expert';

export interface UserProfile {
  role: UserRole;
  side: Side;
  scenarioType: ScenarioType;
  complexity: Complexity;
  focusAreas: string[];
}

export interface CaseBasics {
  parties: string;
  court: string;
  posture: string;
  orderChallenged: string;
  facts: string[];
  legalIssues: string[];
  requestedRelief: string;
  authorities?: string;
  standardOfReview?: string;
  userArguments?: string;
}

export interface Speaker {
  id: 'judge' | 'opposing' | 'clerk' | 'coach' | 'user';
  name: string;
  role: string;
  color: string;
  voiceSettings: {
    pitch: number;
    rate: number;
    lang: string;
  };
}

export interface TranscriptEntry {
  id: string;
  timestamp: number;
  speakerId: Speaker['id'];
  text: string;
  type: 'speech' | 'objection' | 'ruling' | 'coaching' | 'system';
  metadata?: any;
}

export interface ScoringRubric {
  organization: number;
  authority: number;
  standardOfReview: number;
  recordUsage: number;
  responsiveness: number;
  objectionHandling: number;
  professionalism: number;
  composure: number;
  concessions: number;
}

export interface SimulationState {
  phase: 'orientation' | 'intake' | 'briefing' | 'courtroom' | 'debrief';
  courtLevel: CourtLevel;
  location: string;
  userProfile: UserProfile | null;
  caseBasics: CaseBasics | null;
  prepReport: {
    opposingArguments: { argument: string; strategy: string }[];
    potentialObjections: { objection: string; response: string }[];
    judgeQuestions: { question: string; tip: string }[];
  } | null;
  transcript: TranscriptEntry[];
  currentSpeakerId: Speaker['id'] | null;
  isRecording: boolean;
  isVoiceEnabled: boolean;
  playbackSpeed: number;
  scores: ScoringRubric | null;
}
